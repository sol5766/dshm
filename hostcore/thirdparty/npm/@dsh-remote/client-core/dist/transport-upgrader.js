import { transportTierRank, transportUpgradeIceSchema, wireFromTransportTier, } from '@dsh-remote/protocol';
import { RtcDataChannelTransport, UpgradedRtcDataChannelTransport, } from '@dsh-remote/webrtc';
let nextUpgradeSeq = 1;
function createAttemptId() {
    return `upg_${Date.now().toString(36)}_${(nextUpgradeSeq++).toString(36)}`;
}
/**
 * Client-side live WebRTC transport upgrader (`remote.transport.upgrade.v1`).
 *
 * Negotiates WebRTC DataChannels over an already-authenticated Noise RPC session
 * and climbs monotonically `Relay -> TURN -> P2P -> LAN` without rotating Noise
 * keys or interrupting open streams.
 */
export class ClientLiveTransportUpgrader {
    options;
    currentLeg;
    activeAttemptId;
    activeRtc;
    pendingRemoteIce = [];
    remoteDescReady = false;
    promoting;
    closed = false;
    unsubscribeEvents;
    constructor(options) {
        this.options = options;
        this.unsubscribeEvents = options.rpc.onEvent(event => {
            if (this.closed || event.event !== 'remote.transport.upgrade.ice')
                return;
            const parsed = transportUpgradeIceSchema.safeParse(event.data);
            if (!parsed.success || parsed.data.attemptId !== this.activeAttemptId)
                return;
            if (!this.remoteDescReady || this.activeRtc === undefined) {
                if (this.pendingRemoteIce.length < 64)
                    this.pendingRemoteIce.push(parsed.data.candidate);
                return;
            }
            this.activeRtc.handleSignal({ type: 'ice', candidate: parsed.data.candidate });
        });
    }
    get currentMode() {
        return this.currentLeg?.mode ?? 'Relay';
    }
    get activeTransport() {
        return this.currentLeg;
    }
    getStats() {
        return this.currentLeg?.getStats();
    }
    connectionDetails() {
        return this.currentLeg?.connectionDetails();
    }
    promote(options = {}) {
        if (this.closed)
            return Promise.resolve(false);
        if (this.currentMode === 'LAN')
            return Promise.resolve(false);
        if (this.promoting !== undefined)
            return this.promoting;
        const run = this.runAttempt(options.preferLan === true).finally(() => {
            if (this.promoting === run)
                this.promoting = undefined;
        });
        this.promoting = run;
        return run;
    }
    /** Wait up to `windowMs` for an in-flight upgrade so initial reads prefer direct when fast. */
    async waitForInitialWindow(windowMs) {
        if (this.currentMode !== 'Relay')
            return true;
        const inFlight = this.promoting ?? this.promote();
        if (windowMs <= 0)
            return false;
        let timer;
        try {
            return await Promise.race([
                inFlight,
                new Promise(resolve => {
                    timer = setTimeout(() => resolve(false), windowMs);
                    timer.unref?.();
                }),
            ]);
        }
        finally {
            if (timer !== undefined)
                clearTimeout(timer);
        }
    }
    async runAttempt(preferLan) {
        const startedAt = Date.now();
        const fromMode = this.currentMode;
        const attemptId = createAttemptId();
        this.activeAttemptId = attemptId;
        this.pendingRemoteIce.length = 0;
        this.remoteDescReady = false;
        const emitTelemetry = (outcome, extra = {}) => {
            try {
                this.options.onTelemetry?.({
                    attemptId,
                    from: fromMode,
                    outcome,
                    durationMs: Math.max(0, Date.now() - startedAt),
                    relayBytesAtOutcome: this.options.channel.relayTrafficBytes?.(),
                    ...extra,
                });
            }
            catch {
                // Telemetry handler failures must not affect transport state.
            }
        };
        let iceServers = [];
        if (!preferLan && this.options.fetchIceServers !== undefined) {
            try {
                iceServers = await withTimeout(this.options.fetchIceServers(this.options.connectionId), this.options.iceServersTimeoutMs ?? 4_000);
            }
            catch {
                iceServers = [];
            }
        }
        if (this.closed) {
            emitTelemetry('aborted');
            return false;
        }
        const localIceQueue = [];
        let offerSent = false;
        let offerResolve;
        const offerCreated = new Promise(resolve => { offerResolve = resolve; });
        const rtc = new RtcDataChannelTransport({
            role: 'initiator',
            factory: this.options.rtcFactory,
            iceServers,
            negotiateTimeoutMs: this.options.negotiateTimeoutMs ?? 6_000,
            onDiagnostic: this.options.onDiagnostic,
            onSignal: signal => {
                if (this.closed || this.activeAttemptId !== attemptId)
                    return;
                if (signal.type === 'offer') {
                    offerResolve?.(signal.sdp);
                    return;
                }
                if (signal.type === 'ice') {
                    if (!offerSent) {
                        if (localIceQueue.length < 64)
                            localIceQueue.push(signal.candidate);
                    }
                    else {
                        void this.options.rpc.rpc('remote.transport.upgrade.ice', { attemptId, candidate: signal.candidate }, undefined, 5_000).catch(() => undefined);
                    }
                }
            },
        });
        this.activeRtc = rtc;
        let attachedLeg;
        let committed = false;
        try {
            const openPromise = rtc.connect();
            // Prevent unhandled rejection if offer RPC fails before awaiting openPromise.
            openPromise.catch(() => undefined);
            const offerSdp = await withTimeout(offerCreated, 5_000);
            if (this.closed)
                throw new Error('Upgrader closed.');
            const answer = await this.options.rpc.rpc('remote.transport.upgrade.offer', { attemptId, sdp: offerSdp }, undefined, 8_000);
            offerSent = true;
            for (const candidate of localIceQueue.splice(0)) {
                void this.options.rpc.rpc('remote.transport.upgrade.ice', { attemptId, candidate }, undefined, 5_000).catch(() => undefined);
            }
            if (typeof answer?.sdp !== 'string' || answer.sdp.length === 0) {
                throw new Error('Invalid upgrade answer.');
            }
            rtc.handleSignal({ type: 'answer', sdp: answer.sdp });
            this.remoteDescReady = true;
            for (const candidate of this.pendingRemoteIce.splice(0)) {
                rtc.handleSignal({ type: 'ice', candidate });
            }
            await openPromise;
            if (this.closed)
                throw new Error('Upgrader closed.');
            let detectedMode;
            for (let i = 0; i < 6; i += 1) {
                const details = await rtc.connectionDetails().catch(() => undefined);
                detectedMode = details?.mode;
                if (detectedMode === 'LAN')
                    break;
                if (!preferLan && detectedMode !== undefined)
                    break;
                if (i < 5)
                    await new Promise(resolve => setTimeout(resolve, 40));
            }
            if (detectedMode !== undefined && transportTierRank(detectedMode) <= transportTierRank(this.currentMode)) {
                void this.options.rpc.rpc('remote.transport.upgrade.abort', { attemptId }, undefined, 3_000).catch(() => undefined);
                await rtc.close().catch(() => undefined);
                emitTelemetry('skipped-not-higher', { to: detectedMode });
                return false;
            }
            const candidateWire = detectedMode !== undefined ? wireFromTransportTier(detectedMode) : undefined;
            const provisionalMode = detectedMode ?? 'P2P';
            const upgraded = new UpgradedRtcDataChannelTransport(rtc, provisionalMode, wireFromTransportTier(provisionalMode));
            // Attach inbound leg BEFORE telling the Host to activate.
            this.options.channel.attachIncomingLeg(upgraded);
            attachedLeg = upgraded;
            const activation = await this.options.rpc.rpc('remote.transport.upgrade.activate', {
                attemptId,
                ...(candidateWire !== undefined ? { transport: candidateWire } : {}),
            }, undefined, this.options.activateTimeoutMs ?? 8_000);
            if (activation?.activated !== true) {
                attachedLeg = undefined;
                await this.options.channel.detachLeg(upgraded);
                emitTelemetry('rejected');
                return false;
            }
            if (this.closed || !upgraded.getStats().connected) {
                void this.options.rpc.rpc('remote.transport.upgrade.abort', { attemptId }, undefined, 3_000).catch(() => undefined);
                attachedLeg = undefined;
                await this.options.channel.detachLeg(upgraded);
                emitTelemetry('aborted');
                return false;
            }
            const authoritativeMode = activation.mode === 'LAN' || activation.mode === 'P2P' || activation.mode === 'TURN'
                ? activation.mode
                : provisionalMode;
            if (authoritativeMode !== upgraded.mode) {
                upgraded.updateMode(authoritativeMode, wireFromTransportTier(authoritativeMode));
            }
            // Atomically retire the previous outbound leg FIRST so no further frames
            // can be written to it and its close callback cannot fail the channel.
            const finalOldLegCounter = await this.options.channel.switchOutboundLeg(upgraded, { closePrevious: true });
            if (this.closed) {
                attachedLeg = undefined;
                emitTelemetry('aborted');
                return false;
            }
            // Irreversible switchover point: activeOutbound is now `upgraded`. Never
            // abort, detach, or close `upgraded` in the pre-switch catch handler below.
            committed = true;
            attachedLeg = undefined;
            this.currentLeg = upgraded;
            if (typeof activation.previousLegEndCounter === 'number') {
                this.options.channel.markPreviousLegEndCounter?.(activation.previousLegEndCounter, upgraded);
            }
            // Notify the Host of the true final frame count sent on the retired leg
            // over the newly active DataChannel; two-phase Hosts commit `adoptRtc` and
            // return their own `previousLegEndCounter` and `drained` status here.
            void this.options.rpc.rpc('remote.transport.upgrade.drain', { attemptId, previousLegEndCounter: finalOldLegCounter }, undefined, 5_000).then(res => {
                if (this.closed)
                    return;
                if (typeof res?.previousLegEndCounter === 'number') {
                    this.options.channel.markPreviousLegEndCounter?.(res.previousLegEndCounter, upgraded);
                }
                if (res?.drained === true) {
                    this.options.channel.markPreviousLegOutboundDrained?.(upgraded);
                }
            }).catch(() => undefined);
            try {
                this.options.onUpgraded?.(authoritativeMode, upgraded);
            }
            catch {
                // Caller callback errors must not roll back a committed outbound switchover.
            }
            emitTelemetry('activated', { to: authoritativeMode });
            return true;
        }
        catch (error) {
            if (committed)
                return true;
            const detached = attachedLeg;
            attachedLeg = undefined;
            void this.options.rpc.rpc('remote.transport.upgrade.abort', { attemptId }, undefined, 3_000).catch(() => undefined);
            if (detached !== undefined) {
                await this.options.channel.detachLeg(detached).catch(() => undefined);
            }
            else {
                await rtc.close().catch(() => undefined);
            }
            emitTelemetry(this.closed ? 'aborted' : 'failed', { reason: error instanceof Error ? error.name : 'Error' });
            return false;
        }
        finally {
            if (this.activeAttemptId === attemptId) {
                this.activeAttemptId = undefined;
                this.activeRtc = undefined;
                this.pendingRemoteIce.length = 0;
            }
        }
    }
    async close() {
        if (this.closed)
            return;
        this.closed = true;
        this.unsubscribeEvents?.();
        this.unsubscribeEvents = undefined;
        const active = this.activeRtc;
        this.activeRtc = undefined;
        if (active !== undefined)
            await active.close().catch(() => undefined);
        const leg = this.currentLeg;
        this.currentLeg = undefined;
        if (leg !== undefined)
            await leg.close().catch(() => undefined);
    }
}
async function withTimeout(promise, timeoutMs) {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Operation timed out.')), timeoutMs);
                timer.unref?.();
            }),
        ]);
    }
    finally {
        if (timer !== undefined)
            clearTimeout(timer);
    }
}
//# sourceMappingURL=transport-upgrader.js.map