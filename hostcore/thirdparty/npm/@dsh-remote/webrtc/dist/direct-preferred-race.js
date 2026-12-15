/** One decision per logical connection; no business data flows before selection. */
export class DirectPreferredRace {
    signal;
    windowMs;
    result;
    resolve;
    reject;
    settled = false;
    windowExpired = false;
    directFailed = false;
    turnFailed = false;
    standby;
    windowTimer;
    deadlineTimer;
    deadlineAt;
    started = new Set();
    abort = () => this.finish(undefined, new Error('RTC race aborted'));
    constructor(signal, windowMs = 3_000, deadlineMs = 12_000, deferWindow = false) {
        this.signal = signal;
        this.windowMs = windowMs;
        this.result = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
        this.deadlineAt = Date.now() + deadlineMs;
        this.armDeadline(deadlineMs);
        signal.addEventListener('abort', this.abort, { once: true });
        if (signal.aborted)
            this.abort();
        else if (!deferWindow)
            this.startWindow();
    }
    /** Preserve each configured RTC budget without allowing repeated events to prolong it. */
    startAttempt(attempt, timeoutMs) {
        if (this.settled || this.started.has(attempt))
            return;
        this.started.add(attempt);
        if (attempt === 'direct')
            this.startWindow();
        const deadline = Date.now() + timeoutMs;
        if (deadline > this.deadlineAt) {
            this.deadlineAt = deadline;
            clearTimeout(this.deadlineTimer);
            this.armDeadline(timeoutMs);
        }
    }
    armDeadline(delayMs) {
        this.deadlineTimer = setTimeout(() => {
            this.windowExpired = true;
            if (!this.chooseStandby())
                this.finish(undefined, new Error('RTC race timed out'));
        }, delayMs);
    }
    startWindow() {
        if (this.settled || this.windowTimer !== undefined)
            return;
        this.windowTimer = setTimeout(() => {
            this.windowExpired = true;
            this.chooseStandby();
        }, this.windowMs);
    }
    ready(attempt, value) {
        if (this.settled || (attempt === 'direct' ? this.directFailed : this.turnFailed))
            return;
        if (attempt === 'direct')
            this.finish({ attempt, value });
        else {
            this.standby = value;
            this.chooseStandby();
        }
    }
    failed(attempt) {
        if (this.settled)
            return;
        if (attempt === 'direct')
            this.directFailed = true;
        else {
            this.turnFailed = true;
            this.standby = undefined;
        }
        if (this.directFailed && this.turnFailed)
            this.finish(undefined, new Error('Both RTC attempts failed'));
        else
            this.chooseStandby();
    }
    chooseStandby() {
        if (this.standby === undefined || !(this.windowExpired || this.directFailed))
            return false;
        this.finish({ attempt: 'turn', value: this.standby });
        return true;
    }
    finish(winner, error) {
        if (this.settled)
            return;
        this.settled = true;
        clearTimeout(this.windowTimer);
        clearTimeout(this.deadlineTimer);
        this.signal.removeEventListener('abort', this.abort);
        this.standby = undefined;
        if (winner)
            this.resolve(winner);
        else
            this.reject(error ?? new Error('RTC race failed'));
    }
}
//# sourceMappingURL=direct-preferred-race.js.map