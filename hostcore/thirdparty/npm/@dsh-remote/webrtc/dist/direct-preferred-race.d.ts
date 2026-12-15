/** One decision per logical connection; no business data flows before selection. */
export declare class DirectPreferredRace<T> {
    private readonly signal;
    private readonly windowMs;
    readonly result: Promise<{
        attempt: 'direct' | 'turn';
        value: T;
    }>;
    private resolve;
    private reject;
    private settled;
    private windowExpired;
    private directFailed;
    private turnFailed;
    private standby?;
    private windowTimer?;
    private deadlineTimer?;
    private deadlineAt;
    private readonly started;
    private readonly abort;
    constructor(signal: AbortSignal, windowMs?: number, deadlineMs?: number, deferWindow?: boolean);
    /** Preserve each configured RTC budget without allowing repeated events to prolong it. */
    startAttempt(attempt: 'direct' | 'turn', timeoutMs: number): void;
    private armDeadline;
    startWindow(): void;
    ready(attempt: 'direct' | 'turn', value: T): void;
    failed(attempt: 'direct' | 'turn'): void;
    private chooseStandby;
    private finish;
}
//# sourceMappingURL=direct-preferred-race.d.ts.map