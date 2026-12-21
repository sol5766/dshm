import { MessageEvents, worker } from '@kit.ArkTS';
import { getArray, getBoolean, getField, getNumber } from 'connection';
import type { DesktopFileCodeMatch } from './DesktopFileCodePreviewModel';

const WORKER_PATH: string = 'entry/ets/workers/DesktopFileCodeRegexWorker.ets';
const START_TIMEOUT_MS: number = 1500;
const SEARCH_TIMEOUT_MS: number = 350;

export type DesktopFileCodeRegexStatus = 'ok' | 'invalid' | 'timeout' | 'unavailable';

export interface DesktopFileCodeRegexOutcome {
  status: DesktopFileCodeRegexStatus;
  matches: DesktopFileCodeMatch[];
  truncated: boolean;
}

interface DesktopFileCodeRegexRequest {
  requestId: number;
  source: string;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
}

interface DesktopFileCodeRegexRun {
  requestId: number;
  thread: worker.ThreadWorker;
  done: (result: DesktopFileCodeRegexOutcome) => void;
  timer: number;
  deadline: number;
  started: boolean;
}

function readMatch(value: Object): DesktopFileCodeMatch | undefined {
  const row = getNumber(value, 'row');
  const start = getNumber(value, 'start');
  const end = getNumber(value, 'end');
  const endRow = getNumber(value, 'endRow');
  if (row === undefined || start === undefined || end === undefined ||
    !Number.isSafeInteger(row) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
    row < 0 || start < 0 || end < 0 || (endRow === undefined && end < start)) { return undefined; }
  if (getField(value, 'endRow') !== undefined &&
    (endRow === undefined || !Number.isSafeInteger(endRow) || endRow <= row)) { return undefined; }
  const match: DesktopFileCodeMatch = { row: row, start: start, end: end };
  if (endRow !== undefined) { match.endRow = endRow; }
  return match;
}

export class DesktopFileCodeRegexSearch {
  private active?: DesktopFileCodeRegexRun;
  private nextRequestId: number = 0;

  run(source: string, query: string, matchCase: boolean, wholeWord: boolean,
    done: (result: DesktopFileCodeRegexOutcome) => void): void {
    this.cancel();
    const requestId = ++this.nextRequestId;
    let thread: worker.ThreadWorker;
    try {
      thread = new worker.ThreadWorker(WORKER_PATH, { name: 'dsh-file-code-regex' });
    } catch (_) {
      done({ status: 'unavailable', matches: [], truncated: false });
      return;
    }
    const state: DesktopFileCodeRegexRun = {
      requestId: requestId, thread: thread, done: done, timer: -1, deadline: 0, started: false
    };
    this.active = state;
    const unavailable = (): void => { this.finish(state, 'unavailable'); };
    const request: DesktopFileCodeRegexRequest = {
      requestId: requestId, source: source, query: query, matchCase: matchCase, wholeWord: wholeWord
    };
    try {
      thread.onmessage = (event: MessageEvents): void => { this.onMessage(state, event.data); };
      thread.onmessageerror = unavailable;
      thread.onAllErrors = unavailable;
      thread.onerror = unavailable;
      thread.onexit = unavailable;
      this.arm(state, START_TIMEOUT_MS);
      thread.postMessage(request);
    } catch (_) { unavailable(); }
  }

  cancel(): void {
    const state = this.active;
    if (state === undefined) { return; }
    this.active = undefined;
    clearTimeout(state.timer);
    try { state.thread.terminate(); } catch (_) {}
  }

  private arm(state: DesktopFileCodeRegexRun, timeout: number): void {
    clearTimeout(state.timer);
    state.deadline = Date.now() + timeout;
    state.timer = setTimeout((): void => { this.finish(state, 'timeout'); }, timeout);
  }

  private onMessage(state: DesktopFileCodeRegexRun, data: Object): void {
    if (this.active !== state || getNumber(data, 'requestId') !== state.requestId) { return; }
    if (Date.now() >= state.deadline) { this.finish(state, 'timeout'); return; }
    if (!state.started && getBoolean(data, 'started') === true) {
      state.started = true;
      this.arm(state, SEARCH_TIMEOUT_MS);
      return;
    }
    const raw = getArray(data, 'matches');
    const truncated = getBoolean(data, 'truncated');
    const invalid = getBoolean(data, 'invalid');
    if (raw === undefined || raw.length > 1000 || truncated === undefined || invalid === undefined) {
      this.finish(state, 'unavailable');
      return;
    }
    if (invalid) { this.finish(state, 'invalid'); return; }
    const matches: DesktopFileCodeMatch[] = [];
    for (const item of raw) {
      const match = readMatch(item);
      if (match === undefined) { this.finish(state, 'unavailable'); return; }
      matches.push(match);
    }
    this.finish(state, 'ok', matches, truncated);
  }

  private finish(state: DesktopFileCodeRegexRun, status: DesktopFileCodeRegexStatus,
    matches: DesktopFileCodeMatch[] = [], truncated: boolean = false): void {
    if (this.active !== state) { return; }
    this.cancel();
    state.done({ status: status, matches: matches, truncated: truncated });
  }
}
