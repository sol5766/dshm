export interface ControlLeaseAck {
    connectionId: string;
    requestId: string;
    ticket: string;
    leaseMs: number;
}
export type ControlLeaseAckRejectionReason = 'lease-inactive' | 'connection-mismatch' | 'invalid-lease-ms' | 'invalid-ticket' | 'unknown-request-id' | 'late-ack';
export interface ControlLeaseAckRejectedEvent {
    reason: ControlLeaseAckRejectionReason;
    connectionId: string;
    requestId: string;
    leaseMs?: number;
    ageMs?: number;
    remainingMs?: number;
}
export interface ControlLeaseOptions {
    /** Optional observer for rejected or late ACKs; never receives tickets, credentials, IPs, or payloads. */
    onAckRejected?: (event: ControlLeaseAckRejectedEvent) => void;
}
/** A connection authorization deadline; socket activity alone never renews it. */
export declare class ControlLease {
    readonly connectionId: string;
    private ticket;
    private readonly request;
    private readonly expired;
    private readonly options?;
    private confirmed;
    private stopped;
    private readonly inFlight;
    private latestSent?;
    private deadline?;
    private sequence;
    private timer?;
    private lastRequest;
    private lastRejectedRetryMono;
    private retrying;
    constructor(connectionId: string, ticket: string, request: (payload: {
        connectionId: string;
        requestId: string;
        ticket: string;
    }) => void, expired: () => void, options?: ControlLeaseOptions | undefined);
    start(): void;
    valid(): boolean;
    remainingMs(): number | undefined;
    canDetach(): boolean;
    recoveryTicket(): string | undefined;
    tick(force?: boolean): void;
    acknowledge(ack: ControlLeaseAck): void;
    stop(): void;
    private recordInFlight;
    private removeInFlight;
    private retryAfterRejection;
    private reportRejected;
}
//# sourceMappingURL=control-lease.d.ts.map