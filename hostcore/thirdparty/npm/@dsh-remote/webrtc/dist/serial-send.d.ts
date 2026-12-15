/** Serialize encryption with transmission, bounded even when the transport stalls. */
export declare class SerialSend {
    private readonly limit;
    private tail;
    private bytes;
    private count;
    constructor(limit?: () => number);
    run(bytes: number, send: () => Promise<void>): Promise<void>;
}
//# sourceMappingURL=serial-send.d.ts.map