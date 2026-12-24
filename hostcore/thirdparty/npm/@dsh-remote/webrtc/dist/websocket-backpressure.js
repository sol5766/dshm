const DEFAULT_RELAY_HIGH_WATER_BYTES = 512 * 1024;
const DEFAULT_RELAY_STALL_TIMEOUT_MS = 15_000;
const DEFAULT_RELAY_MAX_WAIT_MS = 30_000;
const DEFAULT_RELAY_POLL_INTERVAL_MS = 10;
const DEFAULT_RELAY_BURST_BYTES = 384 * 1024;
const DEFAULT_RELAY_BYTES_PER_SECOND = 1024 * 1024;
/** Bound Relay buffering without changing the encrypted frame order. Call from serialized data sends. */
export async function waitForRelayCapacity(socket, options = {}) {
    if (socket.readyState !== 1)
        throw new Error('Relay transport closed');
    const highWaterBytes = options.highWaterBytes ?? DEFAULT_RELAY_HIGH_WATER_BYTES;
    const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_RELAY_STALL_TIMEOUT_MS;
    const maxWaitMs = options.maxWaitMs ?? DEFAULT_RELAY_MAX_WAIT_MS;
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_RELAY_POLL_INTERVAL_MS;
    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const started = now();
    let lastProgressAt = started;
    let lowestBuffered = socket.bufferedAmount ?? 0;
    while ((socket.bufferedAmount ?? 0) > highWaterBytes) {
        if (socket.readyState !== 1)
            throw new Error('Relay transport closed');
        const currentBuffered = socket.bufferedAmount ?? 0;
        const currentNow = now();
        if (currentBuffered < lowestBuffered) {
            lowestBuffered = currentBuffered;
            lastProgressAt = currentNow;
        }
        if (currentNow - lastProgressAt > stallTimeoutMs || currentNow - started > maxWaitMs) {
            throw new Error('Relay consumer is too slow or disconnected');
        }
        await sleep(pollIntervalMs);
    }
    if (socket.readyState !== 1)
        throw new Error('Relay transport closed');
}
/** Smooth single-connection Relay bursts via a token bucket so concurrent large responses do not saturate the Relay link. */
export class RelaySendPacer {
    burstBytes;
    bytesPerSecond;
    now;
    customSleep;
    tokens;
    lastRefillAt;
    closed = false;
    waiters = new Set();
    constructor(options = {}) {
        this.burstBytes = options.burstBytes ?? DEFAULT_RELAY_BURST_BYTES;
        this.bytesPerSecond = options.bytesPerSecond ?? DEFAULT_RELAY_BYTES_PER_SECOND;
        this.now = options.now ?? (() => performance.now());
        this.customSleep = options.sleep;
        this.tokens = this.burstBytes;
        this.lastRefillAt = this.now();
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        const pending = [...this.waiters];
        this.waiters.clear();
        for (const wake of pending)
            wake();
    }
    async consume(bytes, isAlive) {
        const assertAlive = () => {
            if (this.closed || (isAlive !== undefined && !isAlive())) {
                throw new Error('Relay transport closed');
            }
        };
        assertAlive();
        const cost = Math.max(0, bytes);
        if (cost === 0)
            return;
        const refill = () => {
            const current = this.now();
            const elapsedMs = Math.max(0, current - this.lastRefillAt);
            this.lastRefillAt = current;
            this.tokens = Math.min(this.burstBytes, this.tokens + (elapsedMs * this.bytesPerSecond) / 1000);
        };
        refill();
        const target = Math.min(cost, this.burstBytes);
        while (this.tokens < target) {
            const deficit = target - this.tokens;
            const waitMs = Math.max(1, Math.ceil((deficit / this.bytesPerSecond) * 1000));
            if (this.customSleep !== undefined) {
                await this.customSleep(waitMs);
            }
            else {
                await new Promise(resolve => {
                    let settled = false;
                    const finish = () => {
                        if (settled)
                            return;
                        settled = true;
                        clearTimeout(timer);
                        this.waiters.delete(finish);
                        resolve();
                    };
                    const timer = setTimeout(finish, waitMs);
                    timer.unref?.();
                    this.waiters.add(finish);
                });
            }
            assertAlive();
            refill();
        }
        this.tokens -= cost;
    }
}
/** Pace negotiated large messages on Relay while retaining the existing socket backpressure. */
export async function* paceRelayFragments(frames, isRelay) {
    const bytesPerMs = (1024 * 1024) / 1000;
    for (let index = 0; index < frames.length; index += 1) {
        const frame = frames[index];
        const started = performance.now();
        yield frame;
        if (index + 1 < frames.length && isRelay()) {
            const delay = frame.byteLength / bytesPerMs - (performance.now() - started);
            if (delay > 0)
                await new Promise(resolve => setTimeout(resolve, Math.ceil(delay)));
        }
    }
}
//# sourceMappingURL=websocket-backpressure.js.map