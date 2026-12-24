export type SerialSendPriority = 'high' | 'normal';
export interface SerialSendOptions {
    maxBytes?: number;
    maxCount?: number;
    maxConsecutiveHigh?: number;
}
/** Serialize encryption with transmission, bounded even when the transport stalls. */
export declare class SerialSend {
    private readonly maxBytes;
    private readonly maxCount;
    private readonly maxConsecutiveHigh;
    private readonly highQueue;
    private readonly normalQueue;
    private bytes;
    private count;
    private active;
    private drainScheduled;
    private consecutiveHigh;
    constructor(config?: SerialSendOptions | (() => number));
    run(bytes: number, send: () => Promise<void>, priority?: SerialSendPriority): Promise<void>;
    private scheduleDrain;
    private nextItem;
    private drain;
}
//# sourceMappingURL=serial-send.d.ts.map