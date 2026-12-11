const ACK_WINDOW_MS = 30_000;
const WEBRTC_LEASE_MS = 300_000;
const RENEW_INTERVAL_MS = 25_000;
const MAX_IN_FLIGHT_REQUESTS = 16;
const REJECTED_ACK_RETRY_COOLDOWN_MS = 5_000;
/** A connection authorization deadline; socket activity alone never renews it. */
export class ControlLease {
    connectionId;
    ticket;
    request;
    expired;
    options;
    confirmed = false;
    stopped = false;
    inFlight = new Map();
    latestSent;
    deadline;
    sequence = 0;
    timer;
    lastRequest = -Infinity;
    lastRejectedRetryMono = -Infinity;
    retrying = false;
    constructor(connectionId, ticket, request, expired, options) {
        this.connectionId = connectionId;
        this.ticket = ticket;
        this.request = request;
        this.expired = expired;
        this.options = options;
    }
    start() {
        this.timer = setInterval(() => this.tick(), 1_000);
        // Bound first confirmation too, but it never permits detached operation.
        this.deadline = { mono: performance.now() + WEBRTC_LEASE_MS, wall: Date.now() + WEBRTC_LEASE_MS };
        this.tick(true);
    }
    valid() {
        if (this.stopped)
            return false;
        const d = this.deadline;
        if (d && (performance.now() >= d.mono || Date.now() >= d.wall)) {
            this.stop();
            this.expired();
            return false;
        }
        return true;
    }
    remainingMs() {
        if (!this.confirmed || this.stopped || !this.deadline)
            return undefined;
        return Math.max(0, Math.min(this.deadline.mono - performance.now(), this.deadline.wall - Date.now()));
    }
    canDetach() { return this.confirmed && this.valid(); }
    recoveryTicket() { return this.canDetach() ? this.ticket : undefined; }
    tick(force = false) {
        if (!this.valid())
            return;
        const mono = performance.now();
        const wall = Date.now();
        // A recovered control socket needs its own request. On the same socket,
        // keep the latest pending ID for the entire window in which its ACK is valid.
        if (!force && this.latestSent && mono - this.latestSent.mono < ACK_WINDOW_MS && wall - this.latestSent.wall < ACK_WINDOW_MS)
            return;
        if (!force && mono - this.lastRequest < RENEW_INTERVAL_MS)
            return;
        const sent = { id: String(++this.sequence), mono, wall };
        this.lastRequest = mono;
        try {
            this.request({ connectionId: this.connectionId, requestId: sent.id, ticket: this.ticket });
            this.recordInFlight(sent);
        }
        catch { /* Keep the existing deadline while control is unavailable. */ }
    }
    acknowledge(ack) {
        if (!this.valid()) {
            this.reportRejected({
                reason: 'lease-inactive',
                connectionId: ack.connectionId,
                requestId: ack.requestId,
                leaseMs: ack.leaseMs,
            });
            return;
        }
        if (ack.connectionId !== this.connectionId) {
            this.reportRejected({
                reason: 'connection-mismatch',
                connectionId: ack.connectionId,
                requestId: ack.requestId,
                remainingMs: this.remainingMs(),
            });
            return;
        }
        if (ack.leaseMs !== WEBRTC_LEASE_MS) {
            this.removeInFlight(ack.requestId);
            this.reportRejected({
                reason: 'invalid-lease-ms',
                connectionId: this.connectionId,
                requestId: ack.requestId,
                leaseMs: ack.leaseMs,
                remainingMs: this.remainingMs(),
            });
            return;
        }
        if (typeof ack.ticket !== 'string' || ack.ticket.length === 0) {
            this.removeInFlight(ack.requestId);
            this.reportRejected({
                reason: 'invalid-ticket',
                connectionId: this.connectionId,
                requestId: ack.requestId,
                leaseMs: ack.leaseMs,
                remainingMs: this.remainingMs(),
            });
            return;
        }
        const sent = this.inFlight.get(ack.requestId);
        if (!sent) {
            this.reportRejected({
                reason: 'unknown-request-id',
                connectionId: this.connectionId,
                requestId: ack.requestId,
                leaseMs: ack.leaseMs,
                remainingMs: this.remainingMs(),
            });
            this.retryAfterRejection();
            return;
        }
        const monoAge = performance.now() - sent.mono;
        const wallAge = Date.now() - sent.wall;
        // Late replies cannot create a fresh five-minute window.
        if (monoAge >= ACK_WINDOW_MS || wallAge >= ACK_WINDOW_MS) {
            this.removeInFlight(sent.id);
            this.reportRejected({
                reason: 'late-ack',
                connectionId: this.connectionId,
                requestId: ack.requestId,
                leaseMs: ack.leaseMs,
                ageMs: Math.round(Math.max(monoAge, wallAge)),
                remainingMs: this.remainingMs(),
            });
            this.retryAfterRejection();
            return;
        }
        // Prune this request and any older in-flight entries so an older ACK arriving
        // later can never overwrite a newer confirmed ticket or deadline.
        for (const [id, entry] of this.inFlight) {
            if (entry.mono <= sent.mono)
                this.inFlight.delete(id);
        }
        if (this.latestSent && !this.inFlight.has(this.latestSent.id)) {
            this.latestSent = undefined;
        }
        const wasConfirmed = this.confirmed;
        this.ticket = ack.ticket;
        this.confirmed = true;
        const nextMono = sent.mono + WEBRTC_LEASE_MS;
        const nextWall = sent.wall + WEBRTC_LEASE_MS;
        this.deadline = wasConfirmed && this.deadline
            ? { mono: Math.max(this.deadline.mono, nextMono), wall: Math.max(this.deadline.wall, nextWall) }
            : { mono: nextMono, wall: nextWall };
    }
    stop() {
        this.stopped = true;
        clearInterval(this.timer);
        this.timer = undefined;
        this.latestSent = undefined;
        this.inFlight.clear();
    }
    recordInFlight(sent) {
        this.inFlight.set(sent.id, sent);
        this.latestSent = sent;
        while (this.inFlight.size > MAX_IN_FLIGHT_REQUESTS) {
            const oldest = this.inFlight.keys().next().value;
            if (oldest === undefined)
                break;
            this.inFlight.delete(oldest);
        }
    }
    removeInFlight(requestId) {
        this.inFlight.delete(requestId);
        if (this.latestSent?.id === requestId) {
            this.latestSent = undefined;
        }
    }
    retryAfterRejection() {
        if (this.retrying || !this.valid())
            return;
        const mono = performance.now();
        if (mono - this.lastRequest < REJECTED_ACK_RETRY_COOLDOWN_MS)
            return;
        if (mono - this.lastRejectedRetryMono < REJECTED_ACK_RETRY_COOLDOWN_MS)
            return;
        this.lastRejectedRetryMono = mono;
        this.retrying = true;
        try {
            this.tick(true);
        }
        finally {
            this.retrying = false;
        }
    }
    reportRejected(event) {
        try {
            this.options?.onAckRejected?.(event);
        }
        catch {
            /* diagnostic hooks must not affect lease state */
        }
    }
}
//# sourceMappingURL=control-lease.js.map