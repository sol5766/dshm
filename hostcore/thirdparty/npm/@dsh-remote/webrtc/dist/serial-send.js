const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_COUNT = 256;
const DEFAULT_MAX_CONSECUTIVE_HIGH = 8;
/** Serialize encryption with transmission, bounded even when the transport stalls. */
export class SerialSend {
    maxBytes;
    maxCount;
    maxConsecutiveHigh;
    highQueue = [];
    normalQueue = [];
    bytes = 0;
    count = 0;
    active = false;
    drainScheduled = false;
    consecutiveHigh = 0;
    constructor(config = {}) {
        const options = typeof config === 'function' ? {} : config;
        this.maxBytes = typeof config === 'function' ? config : () => options.maxBytes ?? DEFAULT_MAX_BYTES;
        this.maxCount = options.maxCount ?? DEFAULT_MAX_COUNT;
        this.maxConsecutiveHigh = options.maxConsecutiveHigh ?? DEFAULT_MAX_CONSECUTIVE_HIGH;
    }
    async run(bytes, send, priority = 'normal') {
        const safeBytes = Math.max(0, bytes);
        if (this.bytes + safeBytes > this.maxBytes() || this.count >= this.maxCount) {
            throw new Error('Encrypted send queue exceeds its limit');
        }
        this.bytes += safeBytes;
        this.count += 1;
        return await new Promise((resolve, reject) => {
            const item = { bytes: safeBytes, send, resolve, reject };
            if (priority === 'high')
                this.highQueue.push(item);
            else
                this.normalQueue.push(item);
            this.scheduleDrain();
        });
    }
    scheduleDrain() {
        if (this.active || this.drainScheduled)
            return;
        if (this.highQueue.length === 0 && this.normalQueue.length === 0)
            return;
        this.drainScheduled = true;
        void Promise.resolve().then(() => {
            this.drainScheduled = false;
            void this.drain();
        });
    }
    nextItem() {
        if (this.highQueue.length > 0 && this.normalQueue.length === 0) {
            this.consecutiveHigh = 0;
            return this.highQueue.shift();
        }
        if (this.highQueue.length > 0 && this.normalQueue.length > 0) {
            if (this.consecutiveHigh < this.maxConsecutiveHigh) {
                this.consecutiveHigh += 1;
                return this.highQueue.shift();
            }
            this.consecutiveHigh = 0;
            return this.normalQueue.shift();
        }
        if (this.normalQueue.length > 0) {
            this.consecutiveHigh = 0;
            return this.normalQueue.shift();
        }
        return undefined;
    }
    async drain() {
        if (this.active)
            return;
        this.active = true;
        try {
            for (;;) {
                const item = this.nextItem();
                if (item === undefined)
                    break;
                try {
                    await item.send();
                    this.bytes -= item.bytes;
                    this.count -= 1;
                    item.resolve();
                }
                catch (error) {
                    this.bytes -= item.bytes;
                    this.count -= 1;
                    item.reject(error);
                }
            }
        }
        finally {
            this.active = false;
            if (this.highQueue.length > 0 || this.normalQueue.length > 0) {
                this.scheduleDrain();
            }
        }
    }
}
//# sourceMappingURL=serial-send.js.map