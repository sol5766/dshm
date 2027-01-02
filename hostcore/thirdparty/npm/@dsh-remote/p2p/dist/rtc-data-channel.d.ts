import { type RtcAddressFamily, type RtcAddressScope, type RtcCandidateSummary, type RtcCandidateType, type RtcDataChannel, type RtcIceCandidateInit, type RtcIceServer, type RtcPeerConnectionFactory, type RtcStats } from './rtc-adapter.js';
import { type RtcFraming } from './rtc-chunking.js';
export type RtcRole = 'initiator' | 'responder';
export type RtcSelectedTransport = 'lan' | 'p2p' | 'turn';
export type RtcPathMode = 'LAN' | 'P2P' | 'TURN';
export interface RtcTransportStats {
    mode: RtcPathMode | 'Disconnected';
    connected: boolean;
    bytesSent: number;
    bytesReceived: number;
}
export interface RtcSelectedPath {
    transport: RtcSelectedTransport;
    mode: RtcPathMode;
}
export interface RtcPathDetails {
    transport?: RtcSelectedTransport;
    mode?: RtcPathMode;
    relayUrl?: string;
    localCandidateType?: string;
    remoteCandidateType?: string;
    localAddressScope?: RtcAddressScope;
    remoteAddressScope?: RtcAddressScope;
    localAddress?: string;
    remoteAddress?: string;
    remotePort?: number;
    explicitlySelected?: boolean;
    protocol?: string;
    relayProtocol?: string;
    currentRoundTripTimeMs?: number;
    availableOutgoingBitrate?: number;
    bytesSent?: number;
    bytesReceived?: number;
}
export interface RtcConnectionDetails extends RtcPathDetails {
    connectionState: string;
    iceConnectionState: string;
    dataChannelState?: RtcDataChannel['readyState'];
    diagnostics: RtcConnectionDiagnostics;
}
export interface RtcCandidateTelemetry {
    total: number;
    byType: Partial<Record<RtcCandidateType, number>>;
    byFamily: Partial<Record<RtcAddressFamily, number>>;
    byScope: Partial<Record<RtcAddressScope, number>>;
    byProtocol: Record<string, number>;
}
export interface RtcCandidatePairTelemetry {
    total: number;
    nominated: number;
    selected: number;
    byState: Record<string, number>;
    byLocalType: Partial<Record<RtcCandidateType, number>>;
    byRemoteType: Partial<Record<RtcCandidateType, number>>;
    byLocalFamily: Partial<Record<RtcAddressFamily, number>>;
    byRemoteFamily: Partial<Record<RtcAddressFamily, number>>;
    byLocalScope: Partial<Record<RtcAddressScope, number>>;
    byRemoteScope: Partial<Record<RtcAddressScope, number>>;
}
export interface RtcSelectedPathTelemetry {
    transport?: RtcSelectedTransport;
    mode?: RtcPathMode;
    relayUrl?: string;
    localCandidateType?: string;
    remoteCandidateType?: string;
    localAddressScope?: RtcAddressScope;
    remoteAddressScope?: RtcAddressScope;
    protocol?: string;
    relayProtocol?: string;
    currentRoundTripTimeMs?: number;
    availableOutgoingBitrate?: number;
}
export interface RtcConnectionDiagnostics {
    role: RtcRole;
    label?: string;
    connectionState: string;
    iceConnectionState: string;
    iceGatheringState: string;
    candidatePairsCollected: boolean;
    localCandidates: RtcCandidateTelemetry;
    remoteCandidates: RtcCandidateTelemetry;
    candidatePairs: RtcCandidatePairTelemetry;
    filteredLocalCandidates: RtcCandidateTelemetry;
    filteredCandidatePairs: RtcCandidateTelemetry;
    selectedPath?: RtcSelectedPathTelemetry;
}
export type RtcDiagnosticEvent = {
    type: 'local-candidate';
    candidate: RtcCandidateSummary;
    diagnostics: RtcConnectionDiagnostics;
} | {
    type: 'remote-candidate';
    candidate: RtcCandidateSummary;
    action: 'buffered' | 'added' | 'ignored';
    diagnostics: RtcConnectionDiagnostics;
} | {
    type: 'local-candidate-filtered';
    candidate: RtcCandidateSummary;
    reason: string;
    diagnostics: RtcConnectionDiagnostics;
} | {
    type: 'candidate-pair-filtered';
    localCandidate?: RtcCandidateSummary;
    reason: string;
    diagnostics: RtcConnectionDiagnostics;
} | {
    type: 'state-change';
    connectionState: string;
    iceConnectionState: string;
    iceGatheringState: string;
    diagnostics: RtcConnectionDiagnostics;
} | {
    type: 'selected-path';
    selectedPath: RtcSelectedPathTelemetry;
    diagnostics: RtcConnectionDiagnostics;
};
export type RtcSignal = {
    type: 'offer';
    sdp: string;
} | {
    type: 'answer';
    sdp: string;
} | {
    type: 'ice';
    candidate: RtcIceCandidateInit;
};
export interface RtcSendOptions {
    signal?: AbortSignal;
}
export interface RtcDataChannelTransportOptions {
    role: RtcRole;
    iceServers?: RtcIceServer[];
    iceTransportPolicy?: 'all' | 'relay';
    factory: RtcPeerConnectionFactory;
    onSignal: (signal: RtcSignal) => void;
    negotiateTimeoutMs?: number;
    channelLabel?: string;
    /** Use legacy only for peers that reserve the RTCH prefix for multi-part messages. */
    framing?: RtcFraming;
    /**
     * Optional send watchdog for RTC implementations whose `bufferedAmount`
     * reliably returns to zero. Disabled by default because React Native and
     * some werift versions retain a positive value after data was delivered.
     */
    sendTimeoutMs?: number;
    /**
     * High-water mark in bytes for DataChannel send backpressure. When
     * `bufferedAmount` exceeds this threshold, `send()` pauses until the buffer
     * drains to `sendLowWaterBytes`. Set to `0` to disable backpressure.
     * Defaults to 512 KiB.
     */
    sendHighWaterBytes?: number;
    /**
     * Low-water mark in bytes to resume sending after hitting `sendHighWaterBytes`.
     * Defaults to half of `sendHighWaterBytes` (256 KiB by default).
     */
    sendLowWaterBytes?: number;
    /**
     * Maximum time in ms without `bufferedAmount` decreasing while paused on
     * backpressure before failing the transport with `RTC_SEND_TIMEOUT`.
     * Defaults to 15_000.
     */
    sendStallTimeoutMs?: number;
    /**
     * Maximum total time in ms a single backpressure wait may take before failing
     * the transport with `RTC_SEND_TIMEOUT`. Defaults to 30_000.
     */
    sendMaxWaitMs?: number;
    /**
     * Fallback poll interval in ms while waiting for `bufferedAmount` to drop
     * (for RTC backends that do not emit `onbufferedamountlow`). Defaults to 10.
     */
    sendPollIntervalMs?: number;
    /** Human-readable diagnostic label; never logged with sensitive content. */
    label?: string;
    /** Candidate/state telemetry hook. Events never contain SDP, credentials, or payload bytes. */
    onDiagnostic?: (event: RtcDiagnosticEvent) => void;
}
/**
 * Complete WebRTC DataChannel transport state machine.
 *
 * Owns one `RTCPeerConnection` + ordered binary DataChannel for a single
 * connection establishment. It emits offer/answer/trickle-ICE via `onSignal`
 * and consumes the peer's signaling through `handleSignal`; the owner wires
 * those two ends to its signaling service. `connect()` resolves only
 * once the DataChannel reaches `open`.
 */
export declare class RtcDataChannelTransport {
    private readonly pc;
    private readonly role;
    private readonly onSignal;
    private readonly negotiateTimeoutMs;
    private readonly channelLabel;
    private readonly sendTimeoutMs?;
    private readonly sendHighWaterBytes;
    private readonly sendLowWaterBytes;
    private readonly sendStallTimeoutMs;
    private readonly sendMaxWaitMs;
    private readonly sendPollIntervalMs;
    private readonly label?;
    private readonly onDiagnostic?;
    private channel?;
    private readonly remoteCandidates;
    private readonly overlayHosts;
    private remoteDescriptionSet;
    private opening;
    private opened;
    private closed;
    private readonly messageHandlers;
    private readonly closeHandlers;
    private readonly errorHandlers;
    private connectPromise?;
    private openResolve?;
    private openReject?;
    private negotiateTimer?;
    private removeAbort?;
    private watchdogTimer?;
    private sending;
    private readonly sendWaiters;
    private sendDrainCheck?;
    private readonly outgoing;
    private readonly incoming;
    private bytesSent;
    private bytesReceived;
    private selected?;
    private selectedMode?;
    private selectedRelayUrlValue?;
    private selectedPathTelemetry?;
    private readonly localCandidateTelemetry;
    private readonly remoteCandidateTelemetry;
    private candidatePairTelemetry;
    private candidatePairsCollected;
    private readonly filteredLocalCandidateTelemetry;
    private readonly filteredCandidatePairTelemetry;
    private lastBufferedAmount;
    constructor(options: RtcDataChannelTransportOptions);
    /** Begin negotiation; resolves when the DataChannel is open. */
    connect(signal?: AbortSignal): Promise<void>;
    handleSignal(signal: RtcSignal): void;
    send(data: Uint8Array, options?: RtcSendOptions): Promise<void>;
    onMessage(handler: (data: Uint8Array) => void): () => void;
    onClose(handler: () => void): () => void;
    onError(handler: (error: Error) => void): () => void;
    selectedTransport(): RtcSelectedTransport | undefined;
    selectedRelayUrl(): string | undefined;
    selectedPathMode(): RtcPathMode | undefined;
    diagnostics(): RtcConnectionDiagnostics;
    nominatedGlobalIpv6Endpoints(): Promise<Map<string, {
        local: string;
        remotes: Set<string | undefined>;
    }>>;
    connectionDetails(): Promise<RtcConnectionDetails>;
    getStats(): RtcTransportStats;
    /** Idempotent close: releases PeerConnection, DataChannel, timers and listeners. */
    close(): Promise<void>;
    private armAbort;
    private startInitiator;
    private handleOffer;
    private handleAnswer;
    private handleIce;
    private flushRemoteCandidates;
    private adoptChannel;
    private resolveSelectedTransport;
    private shouldRetrySelectedPath;
    private checkConnectionState;
    private failOpenAfterStats;
    private failOpen;
    private clearNegotiation;
    private requireOpenChannel;
    private waitForSendTurn;
    private releaseSendTurn;
    private rejectPendingSends;
    private waitForSendCapacity;
    private armWatchdog;
    private clearWatchdog;
    private refreshStatsDiagnostics;
    private handlePeerDiagnostic;
    private emitStateChange;
    private emitDiagnostic;
}
export declare class RtcConnectError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export declare function detectSelectedTransport(stats: RtcStats): RtcSelectedTransport | undefined;
export declare function detectSelectedPath(stats: RtcStats): RtcSelectedPath | undefined;
export declare function inspectSelectedPath(stats: RtcStats, onGlobalIpv6Pair?: (local: string, port: number, remote: string | undefined) => void): RtcPathDetails;
export declare function inspectCandidatePairs(stats: RtcStats): RtcCandidatePairTelemetry;
