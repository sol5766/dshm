/** Bound Relay buffering without changing the encrypted frame order. Call from serialized data sends. */
export declare function waitForRelayCapacity(socket: {
    readonly readyState: number;
    readonly bufferedAmount?: number;
}): Promise<void>;
/** Pace negotiated large messages on Relay while retaining the existing socket backpressure. */
export declare function paceRelayFragments(frames: readonly Uint8Array[], isRelay: () => boolean): AsyncGenerator<Uint8Array>;
//# sourceMappingURL=websocket-backpressure.d.ts.map