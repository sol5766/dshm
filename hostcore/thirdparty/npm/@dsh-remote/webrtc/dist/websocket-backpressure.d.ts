export interface RelayCapacityWaitOptions {
    highWaterBytes?: number;
    stallTimeoutMs?: number;
    maxWaitMs?: number;
    pollIntervalMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
}
export interface RelaySendPacerOptions {
    burstBytes?: number;
    bytesPerSecond?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
}
/** Bound Relay buffering without changing the encrypted frame order. Call from serialized data sends. */
export declare function waitForRelayCapacity(socket: {
    readonly readyState: number;
    readonly bufferedAmount?: number;
}, options?: RelayCapacityWaitOptions): Promise<void>;
/** Smooth single-connection Relay bursts via a token bucket so concurrent large responses do not saturate the Relay link. */
export declare class RelaySendPacer {
    private readonly burstBytes;
    private readonly bytesPerSecond;
    private readonly now;
    private readonly customSleep?;
    private tokens;
    private lastRefillAt;
    private closed;
    private readonly waiters;
    constructor(options?: RelaySendPacerOptions);
    close(): void;
    consume(bytes: number, isAlive?: () => boolean): Promise<void>;
}
/** Pace negotiated large messages on Relay while retaining the existing socket backpressure. */
export declare function paceRelayFragments(frames: readonly Uint8Array[], isRelay: () => boolean): AsyncGenerator<Uint8Array>;
//# sourceMappingURL=websocket-backpressure.d.ts.map