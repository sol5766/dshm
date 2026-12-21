import { MessageEvents, worker } from '@kit.ArkTS';
import { getArray, getBoolean, getField, getNumber } from 'connection';
import { DesktopFileCodeMatch } from './DesktopFileCodePreviewModel';
import { decodeDesktopFileCodeSelectReply, DesktopFileCodeSelectReply } from './DesktopFileCodeSelectionWire';

const WORKER_PATH: string = 'entry/ets/workers/DesktopFileCodeRegexWorker.ets';
const START_TIMEOUT_MS: number = 1500;
const SEARCH_TIMEOUT_MS: number = 350;
const SELECT_SEARCH_TIMEOUT_MS: number = 1000;
const RUN_MATCH_LIMIT: number = 1000;

export type DesktopFileCodeRegexStatus = 'ok' | 'invalid' | 'timeout' | 'unavailable';

export interface DesktopFileCodeRegexOutcome {
  status: DesktopFileCodeRegexStatus;
  matches: DesktopFileCodeMatch[];
  truncated: boolean;
}

export interface DesktopFileCodeSelectOutcome extends DesktopFileCodeRegexOutcome {
  text: string;
}

interface DesktopFileCodeRegexRequest {
  requestId: number;
  source: string;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  mode?: string;
  regexp?: boolean;
}

interface DesktopFileCodeRegexRun {
  requestId: number;
  thread: worker.ThreadWorker;
  selectAll: boolean;
  done: ((result: DesktopFileCodeRegexOutcome) => void) | undefined;
  selectDone: ((result: DesktopFileCodeSelectOutcome) => void) | undefined;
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
    const request: DesktopFileCodeRegexRequest = {
      requestId: requestId, source: source, query: query, matchCase: matchCase, wholeWord: wholeWord
    };
    this.launch(request, false, done, undefined);
  }

  /**
   * 全选场景：只读取并返回选中范围与文本，事件本身绝不写入剪贴板；
   * 复制仅由 UI 在用户显式 Ctrl+C 时执行。
   */
  selectAll(source: string, query: string, matchCase: boolean, wholeWord: boolean, regexp: boolean,
    done: (result: DesktopFileCodeSelectOutcome) => void): void {
    this.cancel();
    const requestId = ++this.nextRequestId;
    const request: DesktopFileCodeRegexRequest = {
      requestId: requestId, source: source, query: query, matchCase: matchCase,
      wholeWord: wholeWord, mode: 'selectAll', regexp: regexp
    };
    this.launch(request, true, undefined, done);
  }

  private launch(request: DesktopFileCodeRegexRequest, selectAll: boolean,
    done: ((result: DesktopFileCodeRegexOutcome) => void) | undefined,
    selectDone: ((result: DesktopFileCodeSelectOutcome) => void) | undefined): void {
    let thread: worker.ThreadWorker;
    try {
      thread = new worker.ThreadWorker(WORKER_PATH, { name: 'dsh-file-code-regex' });
    } catch (_) {
      this.reportUnavailable(selectAll, done, selectDone);
      return;
    }
    const state: DesktopFileCodeRegexRun = {
      requestId: request.requestId,
      thread: thread,
      selectAll: selectAll,
      done: done,
      selectDone: selectDone,
      timer: -1,
      deadline: 0,
      started: false
    };
    this.active = state;
    const unavailable = (): void => { this.finish(state, 'unavailable'); };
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

  private reportUnavailable(selectAll: boolean,
    done: ((result: DesktopFileCodeRegexOutcome) => void) | undefined,
    selectDone: ((result: DesktopFileCodeSelectOutcome) => void) | undefined): void {
    if (selectAll) {
      if (selectDone !== undefined) {
        const outcome: DesktopFileCodeSelectOutcome = {
          status: 'unavailable', matches: [], truncated: false, text: ''
        };
        selectDone(outcome);
      }
      return;
    }
    if (done !== undefined) {
      const outcome: DesktopFileCodeRegexOutcome = {
        status: 'unavailable', matches: [], truncated: false
      };
      done(outcome);
    }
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
    if (this.active !== state) { return; }
    if (data instanceof ArrayBuffer) {
      if (!state.selectAll) { this.finish(state, 'unavailable'); return; }
      this.onSelectMessage(state, data);
      return;
    }
    if (getNumber(data, 'requestId') !== state.requestId) { return; }
    if (Date.now() >= state.deadline) { this.finish(state, 'timeout'); return; }
    if (!state.started && getBoolean(data, 'started') === true) {
      state.started = true;
      this.arm(state, state.selectAll ? SELECT_SEARCH_TIMEOUT_MS : SEARCH_TIMEOUT_MS);
      return;
    }
    if (state.selectAll) { this.finish(state, 'unavailable'); return; }
    const raw = getArray(data, 'matches');
    const truncated = getBoolean(data, 'truncated');
    const invalid = getBoolean(data, 'invalid');
    if (raw === undefined || raw.length > RUN_MATCH_LIMIT ||
      truncated === undefined || invalid === undefined) {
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

  private onSelectMessage(state: DesktopFileCodeRegexRun, data: ArrayBuffer): void {
    if (Date.now() >= state.deadline) { this.finish(state, 'timeout'); return; }
    const reply: DesktopFileCodeSelectReply | undefined = decodeDesktopFileCodeSelectReply(data);
    if (reply === undefined) { this.finish(state, 'unavailable'); return; }
    if (reply.requestId !== state.requestId) { return; }
    if (Date.now() >= state.deadline) { this.finish(state, 'timeout'); return; }
    if (reply.invalid) { this.finish(state, 'invalid', [], false, ''); return; }
    this.finish(state, 'ok', reply.matches, reply.truncated, reply.text);
  }

  private finish(state: DesktopFileCodeRegexRun, status: DesktopFileCodeRegexStatus,
    matches: DesktopFileCodeMatch[] = [], truncated: boolean = false, text: string = ''): void {
    if (this.active !== state) { return; }
    this.cancel();
    if (state.selectAll) {
      const outcome: DesktopFileCodeSelectOutcome = {
        status: status, matches: matches, truncated: truncated, text: text
      };
      const selectDone = state.selectDone;
      if (selectDone !== undefined) { selectDone(outcome); }
      return;
    }
    const done = state.done;
    if (done !== undefined) {
      done({ status: status, matches: matches, truncated: truncated });
    }
  }
}
