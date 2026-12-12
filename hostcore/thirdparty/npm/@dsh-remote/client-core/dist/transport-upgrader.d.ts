import { type TransportStats, type TransportTier } from '@dsh-remote/protocol';
import { UpgradedRtcDataChannelTransport, type RtcConnectionDetails, type RtcIceServer, type RtcPathMode, type RtcDiagnosticEvent, type RtcPeerConnectionFactory, type SequencedOutboundTransport } from '@dsh-remote/webrtc';
import type { RemoteClientCore } from './index.js';
export interface UpgradeableSecureChannel {
    readonly outboundCounter: number;
    attachIncomingLeg(leg: SequencedOutboundTransport): void;
    markPreviousLegEndCounter?(previousLegEndCounter: number, replacedBy?: SequencedOutboundTransport): void;
    markPreviousLegOutboundDrained?(replacedBy?: SequencedOutboundTransport): void;
    switchOutboundLeg(leg: SequencedOutboundTransport, options?: {
        closePrevious?: boolean;
        drainMs?: number;
    }): Promise<number>;
    detachLeg(leg: SequencedOutboundTransport): Promise<void>;
    relayTrafficBytes?(): {
        sent: number;
        received: number;
    };
}
export interface LiveTransportUpgradeTelemetry {
    attemptId: string;
    from: TransportTier;
    to?: RtcPathMode;
    outcome: 'activated' | 'skipped-not-higher' | 'rejected' | 'failed' | 'aborted';
    durationMs: number;
    relayBytesAtOutcome?: {
        sent: number;
        received: number;
    };
    reason?: string;
}
export interface ClientLiveTransportUpgraderOptions {
    connectionId: string;
    rpc: RemoteClientCore;
    channel: UpgradeableSecureChannel;
    rtcFactory: RtcPeerConnectionFactory;
    fetchIceServers?: (connectionId: string) => Promise<RtcIceServer[]>;
    iceServersTimeoutMs?: number;
    negotiateTimeoutMs?: number;
    activateTimeoutMs?: number;
    onUpgraded?: (mode: RtcPathMode, transport: UpgradedRtcDataChannelTransport) => void;
    onDiagnostic?: (event: RtcDiagnosticEvent) => void;
    onTelemetry?: (telemetry: LiveTransportUpgradeTelemetry) => void;
}
/**
 * Client-side live WebRTC transport upgrader (`remote.transport.upgrade.v1`).
 *
 * Negotiates WebRTC DataChannels over an already-authenticated Noise RPC session
 * and climbs monotonically `Relay -> TURN -> P2P -> LAN` without rotating Noise
 * keys or interrupting open streams.
 */
export declare class ClientLiveTransportUpgrader {
    private readonly options;
    private currentLeg?;
    private activeAttemptId?;
    private activeRtc?;
    private readonly pendingRemoteIce;
    private remoteDescReady;
    private promoting?;
    private closed;
    private unsubscribeEvents?;
    constructor(options: ClientLiveTransportUpgraderOptions);
    get currentMode(): TransportTier;
    get activeTransport(): UpgradedRtcDataChannelTransport | undefined;
    getStats(): TransportStats | undefined;
    connectionDetails(): Promise<RtcConnectionDetails> | undefined;
    promote(options?: {
        preferLan?: boolean;
    }): Promise<boolean>;
    /** Wait up to `windowMs` for an in-flight upgrade so initial reads prefer direct when fast. */
    waitForInitialWindow(windowMs: number): Promise<boolean>;
    private runAttempt;
    close(): Promise<void>;
}
//# sourceMappingURL=transport-upgrader.d.ts.map