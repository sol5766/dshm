import { Speaker, ToolState, TrajectoryKind } from 'appstate';
import { getArray, getNumber, getRecord, getString } from 'connection';
import type { DesktopSettledAssistantBlock, DesktopTranscriptItem } from './DesktopConversation';
import type { DesktopProcessGroup, DesktopToolStep } from './DesktopToolLog';
import {
  readDesktopTranscriptCollapseTiming, readDesktopTranscriptFoldedReplies, readDesktopTranscriptMode
} from './DesktopTranscriptPreferencesModel';
import type {
  DesktopTranscriptCollapseTiming, DesktopTranscriptFoldedReplies, DesktopTranscriptMode
} from './DesktopTranscriptPreferencesModel';

export type DesktopTranscriptStepGrouping = 'collapsed' | 'history' | 'none';

export interface DesktopTranscriptPolicy {
  displayMode: DesktopTranscriptMode;
  collapseTiming: DesktopTranscriptCollapseTiming;
  foldedReplies: DesktopTranscriptFoldedReplies;
  stepGrouping: DesktopTranscriptStepGrouping;
  liveProcessDetail: boolean;
  settledReasoningPreview: boolean;
  foldCompletedTurns: boolean;
}

export function readDesktopTranscriptPolicy(chatValue?: Object): DesktopTranscriptPolicy {
  const mode = readDesktopTranscriptMode(getString(chatValue, 'transcriptView'));
  return {
    displayMode: mode,
    collapseTiming: readDesktopTranscriptCollapseTiming(getString(chatValue, 'collapseTiming')),
    foldedReplies: readDesktopTranscriptFoldedReplies(getString(chatValue, 'foldedReplies')),
    stepGrouping: mode === 'verbose' ? 'none' : mode === 'detailed' ? 'history' : 'collapsed',
    liveProcessDetail: mode === 'standard' || mode === 'detailed',
    settledReasoningPreview: mode !== 'compact',
    foldCompletedTurns: mode !== 'verbose'
  };
}

export const DEFAULT_DESKTOP_TRANSCRIPT_POLICY: DesktopTranscriptPolicy = readDesktopTranscriptPolicy();

export interface DesktopTranscriptTurn {
  turn: number;
  startSequence: number;
  endSequence: number;
  startTime: number;
  endTime: number;
  endReason: string;
  inputSequences: number[];
  latestStep: number;
  assistantSequence: number;
  answerSequence: number;
}

function providesFinalReply(data?: Object): boolean {
  const content = getArray(getRecord(data, 'message'), 'content') ?? [];
  if (content.some((block: Object): boolean => getString(block, 'type') === 'tool-call')) { return false; }
  return content.some((block: Object): boolean => {
    const kind = getString(block, 'type');
    if (kind === 'text') { return (getString(block, 'text') ?? '').trim().length > 0; }
    return kind !== undefined && kind !== 'reasoning';
  });
}

/** The host stream can replay or prepend records. Only changed boundaries replace the public snapshot. */
export class DesktopTranscriptTurnTimeline {
  private readonly byTurn: Map<number, DesktopTranscriptTurn> = new Map<number, DesktopTranscriptTurn>();
  private snapshot: DesktopTranscriptTurn[] = [];
  private dirty: boolean = false;

  clear(): void {
    if (this.byTurn.size === 0) { return; }
    this.byTurn.clear();
    this.dirty = true;
  }

  observe(record: Object): void {
    const event = getRecord(record, 'event');
    const type = getString(event, 'type');
    const assistantMessage = type === 'assistant/message' && getString(event, 'surfaceOp') === 'append';
    const stepEvent = assistantMessage || type === 'step/start' || type === 'step/end';
    if (!stepEvent && type !== 'turn/start' && type !== 'turn/end' && type !== 'user/message') { return; }
    const data = getRecord(event, 'data');
    const sequence = getNumber(event, 'seq') ?? -1;
    const turn = getNumber(data, 'turn') ?? -1;
    const step = stepEvent ? (getNumber(data, 'step') ?? -1) : -1;
    if (sequence < 0 || turn < 0 || (stepEvent && step < 0)) { return; }
    const source = getString(getRecord(data, 'source'), 'kind');
    if (type === 'user/message' && source !== undefined && source !== 'user') { return; }

    const previous = this.byTurn.get(turn);
    const current: DesktopTranscriptTurn = {
      turn: turn, startSequence: previous?.startSequence ?? -1, endSequence: previous?.endSequence ?? -1,
      startTime: previous?.startTime ?? -1, endTime: previous?.endTime ?? -1,
      endReason: previous?.endReason ?? '', inputSequences: previous?.inputSequences ?? [],
      latestStep: previous?.latestStep ?? -1, assistantSequence: previous?.assistantSequence ?? -1,
      answerSequence: previous?.answerSequence ?? -1
    };
    const time = getNumber(event, 'time') ?? -1;
    if (type === 'turn/start') {
      if (current.startSequence >= 0 && sequence > current.startSequence) { return; }
      if (sequence === current.startSequence && time === current.startTime) { return; }
      current.startSequence = sequence;
      current.startTime = time;
    } else if (type === 'turn/end') {
      if (sequence < current.endSequence) { return; }
      const reason = getString(getRecord(data, 'reason'), 'kind') ?? '';
      if (sequence === current.endSequence && time === current.endTime && reason === current.endReason) { return; }
      current.endSequence = sequence;
      current.endTime = time;
      current.endReason = reason;
    } else if (type === 'user/message') {
      if (current.inputSequences.includes(sequence)) { return; }
      current.inputSequences = current.inputSequences.concat([sequence]);
    } else {
      if (step < current.latestStep) { return; }
      if (step > current.latestStep) {
        current.latestStep = step;
        current.assistantSequence = -1;
        current.answerSequence = -1;
      } else if (!assistantMessage || sequence <= current.assistantSequence) {
        return;
      }
      if (assistantMessage) {
        current.assistantSequence = sequence;
        current.answerSequence = providesFinalReply(data) ? sequence : -1;
      }
    }
    this.byTurn.set(turn, current);
    this.dirty = true;
  }

  turns(): DesktopTranscriptTurn[] {
    if (this.dirty) {
      this.snapshot = Array.from(this.byTurn.values()).sort((a: DesktopTranscriptTurn, b: DesktopTranscriptTurn): number =>
        a.turn - b.turn);
      this.dirty = false;
    }
    return this.snapshot;
  }
}

export type DesktopTranscriptStatus = 'completed' | 'failed' | 'stopped';

export interface DesktopTranscriptDisclosure {
  turn: number;
  anchorSequence: number;
  status: DesktopTranscriptStatus;
  elapsedMs: number;
  open: boolean;
  canToggle: boolean;
}

export interface DesktopTranscriptRow {
  key: string;
  item?: DesktopTranscriptItem;
  process?: DesktopTranscriptDisclosure;
  turn?: number;
  showReasoning: boolean;
  previewReasoning: boolean;
  groupProcess: boolean;
  liveProcessDetail: boolean;
}

interface TurnPresentation {
  boundary: DesktopTranscriptTurn;
  firstAnchor?: DesktopTranscriptItem;
  lastReply?: DesktopTranscriptItem;
  lastInputSequence: number;
  firstProcessSequence: number;
  protected: boolean;
  hasHiddenContent: boolean;
  grouped: boolean;
  disclosure?: DesktopTranscriptDisclosure;
}

function itemTurn(item: DesktopTranscriptItem): number | undefined {
  return item.turn ?? item.process?.turn ?? item.replyTail?.turn ?? item.artifacts?.turn;
}

function assistant(item: DesktopTranscriptItem): boolean {
  return item.message?.speaker === Speaker.ASSISTANT && item.message?.kind !== TrajectoryKind.ERROR;
}

function userInput(item: DesktopTranscriptItem): boolean {
  return item.message?.speaker === Speaker.USER || item.questionReply !== undefined;
}

// 已结算 item 的正文 / reasoning 存在性只依赖 message 与 assistantBlocks（合并只改 process），按实例缓存重投影不重扫。
const transcriptReplyItems = new WeakMap<DesktopTranscriptItem, boolean>();
const transcriptReplyReasoningItems = new WeakMap<DesktopTranscriptItem, boolean>();

function reply(item: DesktopTranscriptItem): boolean {
  const cached = transcriptReplyItems.get(item);
  if (cached !== undefined) { return cached; }
  const result = assistant(item) && (item.assistantBlocks?.some(block => block.kind === 'images' || block.kind === 'other' ||
    (block.kind === 'text' && block.text.trim().length > 0)) ?? ((item.message?.body.trim().length ?? 0) > 0));
  transcriptReplyItems.set(item, result);
  return result;
}

function hasReasoning(item: DesktopTranscriptItem): boolean {
  const cached = transcriptReplyReasoningItems.get(item);
  if (cached !== undefined) { return cached; }
  const result = assistant(item) && (item.assistantBlocks?.some(block => block.kind === 'reasoning' &&
    block.text.trim().length > 0) ?? ((item.message?.reasoning.length ?? 0) > 0 || item.message?.kind === TrajectoryKind.REASONING));
  transcriptReplyReasoningItems.set(item, result);
  return result;
}

const transcriptReasoningItems = new WeakMap<DesktopTranscriptItem, boolean>();
const transcriptResponseItems = new WeakMap<DesktopTranscriptItem, boolean>();

/** reasoning 块存在性（refreshTranscript 逐行分类一次；按已结算 item 实例缓存，强制重投影不重扫）。 */
export function desktopTranscriptItemHasReasoningBlocks(item: DesktopTranscriptItem | undefined): boolean {
  if (item === undefined) { return false; }
  const cached = transcriptReasoningItems.get(item);
  if (cached !== undefined) { return cached; }
  const blocks = item.assistantBlocks;
  if (blocks === undefined) { return false; }
  let result = false;
  for (let index = 0; index < blocks.length; index++) {
    if (blocks[index].kind === 'reasoning') { result = true; break; }
  }
  transcriptReasoningItems.set(item, result);
  return result;
}

/**
 * 是否属于 assistant response 段（WebUI ChatView.module.css:111-118 / assistant-content.ts:9-15；
 * 原生把 turn-tail 也计为响应）。按 item 实例缓存，行构建上下 margin 只分类一次。
 */
export function desktopTranscriptItemIsResponse(item: DesktopTranscriptItem | undefined): boolean {
  if (item === undefined) { return false; }
  const cached = transcriptResponseItems.get(item);
  if (cached !== undefined) { return cached; }
  let result = item.replyTail !== undefined;
  if (!result) {
    const blocks = item.assistantBlocks;
    if (blocks !== undefined) {
      for (let index = 0; index < blocks.length; index++) {
        const block = blocks[index];
        if (block.kind !== 'reasoning' && (block.kind !== 'text' || block.text.trim().length > 0)) { result = true; break; }
      }
    } else {
      result = item.message?.speaker === Speaker.ASSISTANT && (item.message?.body.trim().length ?? 0) > 0;
    }
  }
  transcriptResponseItems.set(item, result);
  return result;
}

function keepVisible(item: DesktopTranscriptItem): boolean {
  return (item.attachments?.length ?? 0) > 0 || item.plan !== undefined || item.artifacts !== undefined ||
    item.cordis !== undefined || item.command !== undefined || item.workflow !== undefined || item.replyTail !== undefined ||
    item.message?.kind === TrajectoryKind.ERROR || (item.notice !== undefined && item.notice.kind !== 'retry');
}

function needsOpen(step: DesktopToolStep): boolean {
  return step.interrupted || step.error.length > 0 || step.item.toolState === ToolState.PENDING ||
    step.item.toolState === ToolState.RUNNING || step.item.toolState === ToolState.FAILED ||
    step.item.toolState === ToolState.REJECTED || step.item.toolName === 'ask_user_question';
}

function hidesItem(item: DesktopTranscriptItem, turn: TurnPresentation, policy: DesktopTranscriptPolicy): boolean {
  if (keepVisible(item)) { return false; }
  if (item.contextMessage?.kind === 'context') {
    return turn.lastReply === undefined ? item.sequence >= turn.firstProcessSequence : item.sequence < turn.lastReply.sequence;
  }
  if (item.process !== undefined || item.notice?.kind === 'retry') {
    return item.sequence < (turn.lastReply?.sequence ?? Infinity);
  }
  if (!assistant(item) || item === turn.lastReply) { return false; }
  if (!reply(item)) { return hasReasoning(item); }
  return policy.foldedReplies === 'final' && item.sequence < (turn.lastReply?.sequence ?? Infinity);
}

function statusOf(reason: string): DesktopTranscriptStatus {
  if (reason === 'aborted' || reason === 'interrupted') { return 'stopped'; }
  return reason === 'error' ? 'failed' : 'completed';
}

/* 行级增量缓存：稳定前缀的 item / turn / disclosure 在重投影时复用同一 row 对象，稳定 LazyForEach 键与 cell。 */
interface TranscriptProcessOpenMemo {
  process: Object;
  open: boolean;
}

interface TranscriptItemRowMemo {
  closed: boolean;
  disclosure?: DesktopTranscriptDisclosure;
  turn?: number;
  showReasoning: boolean;
  previewReasoning: boolean;
  groupProcess: boolean;
  liveProcessDetail: boolean;
  row: DesktopTranscriptRow;
}

const transcriptProcessOpenItems = new WeakMap<DesktopTranscriptItem, TranscriptProcessOpenMemo>();
const transcriptDisclosureCache = new WeakMap<DesktopTranscriptTurn, DesktopTranscriptDisclosure>();
const transcriptDisclosureRows = new WeakMap<DesktopTranscriptDisclosure, DesktopTranscriptRow>();
const transcriptItemRowCache = new WeakMap<DesktopTranscriptItem, TranscriptItemRowMemo>();

/** process.steps 是否需要保持展开：按 item + process 实例缓存，未变化的进程行不重复扫步骤。 */
function processNeedsOpen(item: DesktopTranscriptItem): boolean {
  const process = item.process;
  if (process === undefined) { return false; }
  const cached = transcriptProcessOpenItems.get(item);
  if (cached !== undefined && cached.process === process) { return cached.open; }
  const open = process.steps.some((step: DesktopToolStep): boolean => needsOpen(step));
  transcriptProcessOpenItems.set(item, { process: process, open: open });
  return open;
}

/**
 * 增量投影检查点：上一轮输入（items / turns / policy / overrides / pending），以及逐项归属、
 * 行偏移、逐轮首末项和全局输入状态。增量路径只在“轮次顺序 + 归属单调”前提成立时复用前缀，
 * 任何不确定情况回退整份投影，输出与 `desktopTranscriptRows` 逐项一致。
 */
export interface DesktopTranscriptRowsState {
  items: DesktopTranscriptItem[];
  turns: DesktopTranscriptTurn[];
  started: DesktopTranscriptTurn[];
  displayMode: string;
  collapseTiming: string;
  foldedReplies: string;
  stepGrouping: DesktopTranscriptStepGrouping;
  liveProcessDetail: boolean;
  settledReasoningPreview: boolean;
  foldCompletedTurns: boolean;
  pending: boolean;
  overridesKey: string;
  rows: DesktopTranscriptRow[];
  owners: number[];
  itemRowEnd: number[];
  turnFirstItem: number[];
  turnLastItem: number[];
  userInputIndices: number[];
  lastInputSequence: number;
  lastInputTurn?: number;
  latestClosedTurn: number;
  monotonic: boolean;
  /** 任一行是「无交付文件且无改动序号」的 artifacts 行（非开发者工具档需过滤）。 */
  hasFilterableArtifacts: boolean;
}

function transcriptOverridesKey(overrides: Map<number, boolean>): string {
  if (overrides.size === 0) { return ''; }
  const keys: number[] = [];
  overrides.forEach((_value: boolean, key: number): void => { keys.push(key); });
  keys.sort((left: number, right: number): number => left - right);
  let result = '';
  for (let index = 0; index < keys.length; index++) {
    result += keys[index] + ':' + (overrides.get(keys[index]) === true ? '1' : '0') + ';';
  }
  return result;
}

function sameTranscriptRowsPolicy(state: DesktopTranscriptRowsState, policy: DesktopTranscriptPolicy): boolean {
  return state.displayMode === policy.displayMode && state.collapseTiming === policy.collapseTiming &&
    state.foldedReplies === policy.foldedReplies && state.stepGrouping === policy.stepGrouping &&
    state.liveProcessDetail === policy.liveProcessDetail &&
    state.settledReasoningPreview === policy.settledReasoningPreview &&
    state.foldCompletedTurns === policy.foldCompletedTurns;
}

function desktopTranscriptStartedTurns(turns: DesktopTranscriptTurn[]): DesktopTranscriptTurn[] {
  let startedSorted = true;
  for (let index = 0; index < turns.length; index++) {
    if (turns[index].startSequence < 0 || (index > 0 && turns[index].startSequence < turns[index - 1].startSequence)) {
      startedSorted = false;
      break;
    }
  }
  const started = startedSorted ? turns :
    turns.filter((row: DesktopTranscriptTurn): boolean => row.startSequence >= 0)
      .sort((a: DesktopTranscriptTurn, b: DesktopTranscriptTurn): number => a.startSequence - b.startSequence);
  return started;
}

/** started 已按 startSequence 升序；返回最后一个 startSequence <= sequence 的下标（-1 表示无）。 */
function transcriptStartedIndex(started: DesktopTranscriptTurn[], sequence: number): number {
  let low = 0;
  let high = started.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (started[middle].startSequence <= sequence) { low = middle + 1; } else { high = middle; }
  }
  return low - 1;
}

/** 与全量逐项扫描等价（要求 items 的 sequence 非递减）：显式 turn 优先，否则按轮次区间归属。 */
function desktopTranscriptItemResolvedTurn(item: DesktopTranscriptItem, started: DesktopTranscriptTurn[]):
  number | undefined {
  const explicit = itemTurn(item);
  if (explicit !== undefined) { return explicit; }
  const index = transcriptStartedIndex(started, item.sequence);
  const range = index < 0 ? undefined : started[index];
  if (range === undefined) { return undefined; }
  if (range.endSequence >= 0 && item.sequence > range.endSequence) { return undefined; }
  return range.turn;
}

/**
 * 投影输入等价判定（只覆盖 desktopTranscriptRows 读取的字段）：
 * 新建但内容等价的 wrapper（回复尾行 / 进程行 / 通知等）仍可复用前缀的轮次聚合与决策；
 * 行对象始终引用新的 item wrapper，避免把旧内容渲染到界面。
 */
function sameTranscriptMessageProjection(a: DesktopTranscriptItem, b: DesktopTranscriptItem): boolean {
  const left = a.message;
  const right = b.message;
  if (left === right) { return true; }
  if (left === undefined || right === undefined) { return false; }
  return left.speaker === right.speaker && left.kind === right.kind && left.body === right.body &&
    left.reasoning === right.reasoning;
}

function sameTranscriptBlocksProjection(left: DesktopSettledAssistantBlock[] | undefined,
  right: DesktopSettledAssistantBlock[] | undefined): boolean {
  if (left === right) { return true; }
  if (left === undefined || right === undefined) { return false; }
  if (left.length !== right.length) { return false; }
  for (let index = 0; index < left.length; index++) {
    const a = left[index];
    const b = right[index];
    if (a === b) { continue; }
    if (a.kind !== b.kind) { return false; }
    if ((a.text.trim().length > 0) !== (b.text.trim().length > 0)) { return false; }
  }
  return true;
}

function sameTranscriptProcessProjection(left: DesktopProcessGroup | undefined,
  right: DesktopProcessGroup | undefined): boolean {
  if (left === right) { return true; }
  if (left === undefined || right === undefined) { return false; }
  if (left.turn !== right.turn || left.version !== right.version ||
    (left.closed === true) !== (right.closed === true)) { return false; }
  if (left.steps.length !== right.steps.length) { return false; }
  for (let index = 0; index < left.steps.length; index++) {
    const a = left.steps[index];
    const b = right.steps[index];
    if (a === b) { continue; }
    if (a.interrupted !== b.interrupted) { return false; }
    if ((a.error.length > 0) !== (b.error.length > 0)) { return false; }
    if (a.item.toolState !== b.item.toolState || a.item.toolName !== b.item.toolName) { return false; }
  }
  return true;
}

function sameTranscriptItem(a: DesktopTranscriptItem, b: DesktopTranscriptItem): boolean {
  if (a === b) { return true; }
  if (a.id !== b.id || a.sequence !== b.sequence || a.turn !== b.turn) { return false; }
  if (!sameTranscriptMessageProjection(a, b)) { return false; }
  if (!sameTranscriptBlocksProjection(a.assistantBlocks, b.assistantBlocks)) { return false; }
  if (((a.attachments?.length ?? 0) > 0) !== ((b.attachments?.length ?? 0) > 0)) { return false; }
  if ((a.plan !== undefined) !== (b.plan !== undefined)) { return false; }
  if ((a.artifacts !== undefined) !== (b.artifacts !== undefined)) { return false; }
  if (a.artifacts?.turn !== b.artifacts?.turn) { return false; }
  if ((a.cordis !== undefined) !== (b.cordis !== undefined)) { return false; }
  if ((a.command !== undefined) !== (b.command !== undefined)) { return false; }
  if ((a.workflow !== undefined) !== (b.workflow !== undefined)) { return false; }
  if ((a.replyTail !== undefined) !== (b.replyTail !== undefined)) { return false; }
  if (a.replyTail?.turn !== b.replyTail?.turn) { return false; }
  if (a.notice?.kind !== b.notice?.kind) { return false; }
  if (a.contextMessage?.kind !== b.contextMessage?.kind) { return false; }
  if ((a.questionReply !== undefined) !== (b.questionReply !== undefined)) { return false; }
  if (!sameTranscriptProcessProjection(a.process, b.process)) { return false; }
  return true;
}

/** 全量投影（增量无法证明前缀安全时的回退路径，同时是差分门禁的真源）。 */
function desktopTranscriptRowsFullState(items: DesktopTranscriptItem[], turns: DesktopTranscriptTurn[],
  policy: DesktopTranscriptPolicy, overrides: Map<number, boolean>, pendingTranscriptInput: boolean,
  overridesKey: string): DesktopTranscriptRowsState {
  const summaries = new Map<number, TurnPresentation>();
  const itemSummaries: Array<TurnPresentation | undefined> = [];
  const started = desktopTranscriptStartedTurns(turns);
  let current = -1;
  let lastInputSequence = -1;
  let lastInputTurn: number | undefined = undefined;
  let latestClosedTurn = -1;
  const turnIndexByNumber = new Map<number, number>();
  const turnFirstItem: number[] = [];
  const turnLastItem: number[] = [];
  let monotonic = true;
  for (let index = 0; index < turns.length; index++) {
    if (index > 0 && turns[index].turn <= turns[index - 1].turn) { monotonic = false; }
    if (!turnIndexByNumber.has(turns[index].turn)) { turnIndexByNumber.set(turns[index].turn, index); }
    turnFirstItem.push(-1);
    turnLastItem.push(-1);
  }
  for (const row of turns) {
    if (row.endSequence >= 0) { latestClosedTurn = Math.max(latestClosedTurn, row.turn); }
    const summary: TurnPresentation = {
      boundary: row, lastInputSequence: -1, firstProcessSequence: Infinity,
      protected: false, hasHiddenContent: false, grouped: false
    };
    for (const sequence of row.inputSequences) {
      summary.lastInputSequence = Math.max(summary.lastInputSequence, sequence);
      if (sequence > lastInputSequence) {
        lastInputSequence = sequence;
        lastInputTurn = row.turn;
      }
    }
    summaries.set(row.turn, summary);
  }
  const owners: number[] = [];
  const userInputIndices: number[] = [];
  let lastSequence = -Infinity;
  let lastOwnerIndex = -1;
  for (let index = 0; index < items.length; index++) {
    const item: DesktopTranscriptItem = items[index];
    if (item.sequence < lastSequence) { monotonic = false; }
    lastSequence = item.sequence;
    while (current + 1 < started.length && started[current + 1].startSequence <= item.sequence) { current++; }
    const range = current < 0 ? undefined : started[current];
    const inRange = range !== undefined && (range.endSequence < 0 || item.sequence <= range.endSequence);
    const turn = itemTurn(item) ?? (inRange ? range?.turn : undefined);
    const summary = turn === undefined ? undefined : summaries.get(turn);
    if (turn !== undefined && summary !== undefined) {
      const turnIndex = turnIndexByNumber.get(turn);
      if (turnIndex !== undefined) {
        if (turnFirstItem[turnIndex] < 0) { turnFirstItem[turnIndex] = index; }
        turnLastItem[turnIndex] = index;
        if (turnIndex < lastOwnerIndex) { monotonic = false; }
        lastOwnerIndex = turnIndex;
      }
      owners.push(turn);
    } else {
      owners.push(-1);
    }
    if (userInput(item)) {
      userInputIndices.push(index);
      if (item.sequence > lastInputSequence) {
        lastInputSequence = item.sequence;
        lastInputTurn = turn;
      }
    }
    itemSummaries.push(summary);
    if (summary === undefined) { continue; }
    if (userInput(item)) {
      summary.lastInputSequence = Math.max(summary.lastInputSequence, item.sequence);
    }
    if (assistant(item) || item.process !== undefined || item.notice?.kind === 'retry' ||
        item.message?.kind === TrajectoryKind.ERROR) {
      summary.firstAnchor = summary.firstAnchor ?? item;
      summary.firstProcessSequence = Math.min(summary.firstProcessSequence, item.sequence);
    }
    const step = summary.boundary;
    if ((step.latestStep < 0 || item.sequence === step.answerSequence) && reply(item)) {
      summary.lastReply = item;
    }
    if (!summary.protected && (item.message?.kind === TrajectoryKind.ERROR ||
        processNeedsOpen(item) === true)) {
      summary.protected = true;
    }
  }

  if (policy.foldCompletedTurns) {
    for (let index = 0; index < items.length; index++) {
      const item: DesktopTranscriptItem = items[index];
      const summary = itemSummaries[index];
      if (summary !== undefined && !summary.hasHiddenContent && !summary.protected &&
          summary.boundary.endSequence >= 0 && (hasReasoning(item) || hidesItem(item, summary, policy))) {
        summary.hasHiddenContent = true;
      }
    }
  }

  const deferCollapse = policy.collapseTiming === 'next-input' && !pendingTranscriptInput;
  summaries.forEach((summary: TurnPresentation, turn: number): void => {
    const row = summary.boundary;
    const closed = row.endSequence >= 0;
    const waitForInput = closed && deferCollapse && (lastInputTurn === turn ||
      (lastInputTurn === undefined && turn === latestClosedTurn && lastInputSequence < row.endSequence));
    summary.grouped = policy.stepGrouping === 'collapsed' ||
      (policy.stepGrouping === 'history' && closed && !waitForInput);
    if (!closed || summary.firstAnchor === undefined) { return; }
    const status = statusOf(row.endReason);
    const hasInterleavedInput = summary.lastInputSequence > summary.firstProcessSequence &&
      summary.lastInputSequence < row.endSequence;
    const canToggle = policy.foldCompletedTurns && status === 'completed' && summary.hasHiddenContent &&
      !summary.protected && !hasInterleavedInput;
    const elapsedMs = row.startTime >= 0 && row.endTime >= row.startTime && status === 'completed' ?
      Math.max(1000, row.endTime - row.startTime) : 0;
    const disclosureOpen = !canToggle || (overrides.get(turn) ?? waitForInput);
    const nextDisclosure: DesktopTranscriptDisclosure = {
      turn: turn, anchorSequence: summary.firstAnchor.sequence, status: status, elapsedMs: elapsedMs,
      open: disclosureOpen, canToggle: canToggle
    };
    const cachedDisclosure = transcriptDisclosureCache.get(row);
    if (cachedDisclosure !== undefined && cachedDisclosure.turn === nextDisclosure.turn &&
      cachedDisclosure.anchorSequence === nextDisclosure.anchorSequence &&
      cachedDisclosure.status === nextDisclosure.status && cachedDisclosure.elapsedMs === nextDisclosure.elapsedMs &&
      cachedDisclosure.open === nextDisclosure.open && cachedDisclosure.canToggle === nextDisclosure.canToggle) {
      summary.disclosure = cachedDisclosure;
    } else {
      transcriptDisclosureCache.set(row, nextDisclosure);
      summary.disclosure = nextDisclosure;
    }
  });

  const rows: DesktopTranscriptRow[] = [];
  const itemRowEnd: number[] = [];
  let hasFilterableArtifacts = false;
  for (let index = 0; index < items.length; index++) {
    const item: DesktopTranscriptItem = items[index];
    if (item.artifacts !== undefined && item.artifacts.files.length === 0 && item.artifacts.changeSequence < 0) {
      hasFilterableArtifacts = true;
    }
    const summary = itemSummaries[index];
    const turn = summary?.boundary.turn;
    const disclosure = summary?.disclosure;
    if (disclosure !== undefined && summary?.firstAnchor === item) {
      let disclosureRow = transcriptDisclosureRows.get(disclosure);
      if (disclosureRow === undefined) {
        disclosureRow = { key: `process-disclosure:${disclosure.turn}`, process: disclosure, turn: turn,
          showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false };
        transcriptDisclosureRows.set(disclosure, disclosureRow);
      }
      rows.push(disclosureRow);
    }
    const folded = disclosure?.open === false;
    if (folded && summary !== undefined && hidesItem(item, summary, policy)) {
      itemRowEnd.push(rows.length);
      continue;
    }
    const closed = (summary?.boundary.endSequence ?? -1) >= 0;
    const showReasoning = !folded;
    const previewReasoning = !closed || policy.settledReasoningPreview;
    const groupProcess = summary?.grouped ?? policy.stepGrouping === 'collapsed';
    const liveProcessDetail = !closed && policy.liveProcessDetail;
    const cachedRow = transcriptItemRowCache.get(item);
    if (cachedRow !== undefined && cachedRow.closed === closed && cachedRow.disclosure === disclosure &&
      cachedRow.turn === turn && cachedRow.showReasoning === showReasoning &&
      cachedRow.previewReasoning === previewReasoning && cachedRow.groupProcess === groupProcess &&
      cachedRow.liveProcessDetail === liveProcessDetail) {
      rows.push(cachedRow.row);
    } else {
      const row: DesktopTranscriptRow = {
        key: item.id, item: item, turn: turn, showReasoning: showReasoning,
        previewReasoning: previewReasoning, groupProcess: groupProcess, liveProcessDetail: liveProcessDetail
      };
      transcriptItemRowCache.set(item, {
        closed: closed, disclosure: disclosure, turn: turn, showReasoning: showReasoning,
        previewReasoning: previewReasoning, groupProcess: groupProcess,
        liveProcessDetail: liveProcessDetail, row: row
      });
      rows.push(row);
    }
    itemRowEnd.push(rows.length);
  }
  return {
    items: items, turns: turns, started: started,
    displayMode: policy.displayMode, collapseTiming: policy.collapseTiming, foldedReplies: policy.foldedReplies,
    stepGrouping: policy.stepGrouping, liveProcessDetail: policy.liveProcessDetail,
    settledReasoningPreview: policy.settledReasoningPreview, foldCompletedTurns: policy.foldCompletedTurns,
    pending: pendingTranscriptInput, overridesKey: overridesKey, rows: rows,
    owners: owners, itemRowEnd: itemRowEnd, turnFirstItem: turnFirstItem, turnLastItem: turnLastItem,
    userInputIndices: userInputIndices, lastInputSequence: lastInputSequence, lastInputTurn: lastInputTurn,
    latestClosedTurn: latestClosedTurn, monotonic: monotonic, hasFilterableArtifacts: hasFilterableArtifacts
  };
}

interface DesktopTranscriptTurnsAggregate {
  count: number;
  closed: number;
  sequence: number;
  turn: number | undefined;
  beforeLast?: DesktopTranscriptTurnsAggregate;
}

const transcriptTurnsAggregateCache = new WeakMap<DesktopTranscriptRowsState, DesktopTranscriptTurnsAggregate>();

/** 仅按 turns 汇总的全局量（与全量循环同序同值），供增量调用复用前缀结果。 */
function desktopTranscriptTurnsAggregate(turns: DesktopTranscriptTurn[], count: number): DesktopTranscriptTurnsAggregate {
  let closed = -1;
  let sequence = -1;
  let turn: number | undefined = undefined;
  for (let index = 0; index < count; index++) {
    const row = turns[index];
    if (row.endSequence >= 0) { closed = Math.max(closed, row.turn); }
    for (const input of row.inputSequences) {
      if (input > sequence) { sequence = input; turn = row.turn; }
    }
  }
  return { count: count, closed: closed, sequence: sequence, turn: turn };
}

function cachedTranscriptTurnsAggregate(state: DesktopTranscriptRowsState): DesktopTranscriptTurnsAggregate {
  const known = transcriptTurnsAggregateCache.get(state);
  if (known !== undefined) { return known; }
  const built = desktopTranscriptTurnsAggregate(state.turns, state.turns.length);
  transcriptTurnsAggregateCache.set(state, built);
  return built;
}

function previousTurnsAggregateBeforeLast(aggregate: DesktopTranscriptTurnsAggregate,
  turns: DesktopTranscriptTurn[]): DesktopTranscriptTurnsAggregate {
  if (aggregate.beforeLast !== undefined) { return aggregate.beforeLast; }
  aggregate.beforeLast = desktopTranscriptTurnsAggregate(turns, Math.max(0, aggregate.count - 1));
  return aggregate.beforeLast;
}

/**
 * 按 turn / 项前缀增量重投影：稳定前缀（引用相同或投影输入等价的 item）所属轮次不重算聚合/折叠/披露，
 * 行对象按引用或同 flags 镜像复用；只有受影响的尾部轮次与项重新分析。任何前提不满足即回退全量，
 * 结果与 `desktopTranscriptRows` 等价（差分门禁校验）。
 */
export function desktopTranscriptRowsIncremental(previous: DesktopTranscriptRowsState | undefined,
  items: DesktopTranscriptItem[], turns: DesktopTranscriptTurn[], policy: DesktopTranscriptPolicy,
  overrides: Map<number, boolean>, pendingTranscriptInput: boolean = false): DesktopTranscriptRowsState {
  const overridesKey = transcriptOverridesKey(overrides);
  const fallback = (): DesktopTranscriptRowsState =>
    desktopTranscriptRowsFullState(items, turns, policy, overrides, pendingTranscriptInput, overridesKey);
  if (previous === undefined || previous.pending !== pendingTranscriptInput ||
      previous.overridesKey !== overridesKey || !sameTranscriptRowsPolicy(previous, policy)) {
    return fallback();
  }
  const minItems = Math.min(previous.items.length, items.length);
  let refEnd = 0;
  while (refEnd < minItems && previous.items[refEnd] === items[refEnd]) { refEnd++; }
  let eqEnd = refEnd;
  while (eqEnd < minItems && sameTranscriptItem(previous.items[eqEnd], items[eqEnd])) { eqEnd++; }
  let turnSame = 0;
  const minTurns = Math.min(previous.turns.length, turns.length);
  while (turnSame < minTurns && previous.turns[turnSame] === turns[turnSame]) { turnSame++; }
  // 输入完全未变（含数组按引用重建但逐项相同）：直接沿用上一轮状态与同一 rows 数组。
  if (items.length === previous.items.length && turns.length === previous.turns.length &&
      refEnd === items.length && turnSame === turns.length) {
    return previous;
  }
  const started = desktopTranscriptStartedTurns(turns);
  let startedSame = 0;
  while (startedSame < previous.started.length && startedSame < started.length &&
    previous.started[startedSame] === started[startedSame]) { startedSame++; }
  if (!previous.monotonic) { return fallback(); }
  // 前缀 turns 与上一轮同引用且上轮单调，只需校验接缝与新增后缀；等价 wrapper 也按严格递增检查。
  for (let index = Math.max(1, turnSame); index < turns.length; index++) {
    if (turns[index].turn <= turns[index - 1].turn) { return fallback(); }
  }
  const turnIndexByNumber = (turn: number): number => {
    let low = 0;
    let high = turns.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const value = turns[middle].turn;
      if (value === turn) { return middle; }
      if (value < turn) { low = middle + 1; } else { high = middle - 1; }
    }
    return -1;
  };
  const previousTurnIndex = (turn: number): number => {
    let low = 0;
    let high = previous.turns.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const value = previous.turns[middle].turn;
      if (value === turn) { return middle; }
      if (value < turn) { low = middle + 1; } else { high = middle - 1; }
    }
    return -1;
  };

  let firstAffectedTurnIndex = turnSame;
  let lastSequence = eqEnd > 0 ? items[eqEnd - 1].sequence : -Infinity;
  const suffixTurns: number[] = [];
  for (let index = eqEnd; index < items.length; index++) {
    const item = items[index];
    if (item.sequence < lastSequence) { return fallback(); }
    lastSequence = item.sequence;
    const resolved = desktopTranscriptItemResolvedTurn(item, started);
    const turnIndex = resolved === undefined ? -1 : turnIndexByNumber(resolved);
    if (turnIndex >= 0 && turnIndex < firstAffectedTurnIndex) { firstAffectedTurnIndex = turnIndex; }
    suffixTurns.push(resolved === undefined ? -1 : resolved);
  }
  for (let index = eqEnd; index < previous.items.length; index++) {
    const owner = previous.owners[index];
    if (owner !== undefined && owner !== -1) {
      const turnIndex = turnIndexByNumber(owner);
      if (turnIndex >= 0 && turnIndex < firstAffectedTurnIndex) { firstAffectedTurnIndex = turnIndex; }
    }
  }

  let prefixClosed = -1;
  let prefixSequence = -1;
  let prefixTurn: number | undefined = undefined;
  if (turnSame > 0) {
    const previousAggregate = cachedTranscriptTurnsAggregate(previous);
    if (turnSame === previous.turns.length) {
      prefixClosed = previousAggregate.closed;
      prefixSequence = previousAggregate.sequence;
      prefixTurn = previousAggregate.turn;
    } else if (turnSame === previous.turns.length - 1) {
      const beforeLast = previousTurnsAggregateBeforeLast(previousAggregate, previous.turns);
      prefixClosed = beforeLast.closed;
      prefixSequence = beforeLast.sequence;
      prefixTurn = beforeLast.turn;
    } else {
      const prefix = desktopTranscriptTurnsAggregate(turns, turnSame);
      prefixClosed = prefix.closed;
      prefixSequence = prefix.sequence;
      prefixTurn = prefix.turn;
    }
  }
  let latestClosedTurn = prefixClosed;
  let turnInputSequence = prefixSequence;
  let turnInputTurn = prefixTurn;
  for (let index = turnSame; index < turns.length; index++) {
    const row = turns[index];
    if (row.endSequence >= 0) { latestClosedTurn = Math.max(latestClosedTurn, row.turn); }
    for (const sequence of row.inputSequences) {
      if (sequence > turnInputSequence) {
        turnInputSequence = sequence;
        turnInputTurn = row.turn;
      }
    }
  }
  let lastInputSequence = turnInputSequence;
  let lastInputTurn = turnInputTurn;
  // 用户输入下标集合未变时直接复用上一轮数组（同样是严格递增的索引表），避免每次整表重建。
  let userInputIndices: number[];
  if (eqEnd >= previous.items.length && eqEnd === items.length) {
    userInputIndices = previous.userInputIndices;
  } else {
    const collected: number[] = [];
    for (const index of previous.userInputIndices) {
      if (index < eqEnd) { collected.push(index); }
    }
    for (let index = eqEnd; index < items.length; index++) {
      if (userInput(items[index])) { collected.push(index); }
    }
    userInputIndices = collected;
  }
  const turnsIdentical = turns.length === previous.turns.length && turnSame === turns.length;
  const inputsUnchanged = userInputIndices.length === previous.userInputIndices.length &&
    (userInputIndices.length === 0 ||
      userInputIndices[userInputIndices.length - 1] === previous.userInputIndices[previous.userInputIndices.length - 1]);
  const startedUnchanged = startedSame === previous.started.length && startedSame === started.length;
  if (!(turnsIdentical && inputsUnchanged && startedUnchanged)) {
    for (const index of userInputIndices) {
      const item = items[index];
      if (item.sequence > lastInputSequence) {
        lastInputSequence = item.sequence;
        lastInputTurn = desktopTranscriptItemResolvedTurn(item, started);
      }
    }
  } else {
    lastInputSequence = previous.lastInputSequence;
    lastInputTurn = previous.lastInputTurn;
  }
  const markTurn = (turn: number | undefined): void => {
    if (turn === undefined) { return; }
    const turnIndex = turnIndexByNumber(turn);
    if (turnIndex >= 0 && turnIndex < firstAffectedTurnIndex) { firstAffectedTurnIndex = turnIndex; }
  };
  const inputStateChanged = previous.lastInputTurn !== lastInputTurn ||
    previous.lastInputSequence !== lastInputSequence || previous.latestClosedTurn !== latestClosedTurn;
  if (inputStateChanged) {
    if (previous.lastInputTurn !== lastInputTurn) {
      markTurn(previous.lastInputTurn);
      markTurn(lastInputTurn);
    }
    if (previous.lastInputTurn === undefined || lastInputTurn === undefined) {
      if (previous.latestClosedTurn >= 0) { markTurn(previous.latestClosedTurn); }
      if (latestClosedTurn >= 0) { markTurn(latestClosedTurn); }
    }
  }

  let firstAffectedItem = eqEnd;
  for (let index = firstAffectedTurnIndex; index < turns.length; index++) {
    const oldIndex = previousTurnIndex(turns[index].turn);
    if (oldIndex < 0) { continue; }
    const oldFirst = previous.turnFirstItem[oldIndex];
    if (oldFirst >= 0 && oldFirst < firstAffectedItem) { firstAffectedItem = oldFirst; }
  }
  // started 变化（轮次 startSequence 前移/插入/移除）一旦落到被复用前缀项的序列范围内，前缀归属不再可靠 → 回退全量。
  if (startedSame < previous.started.length || startedSame < started.length) {
    let minChangedStart = Infinity;
    for (let index = startedSame; index < previous.started.length; index++) {
      minChangedStart = Math.min(minChangedStart, previous.started[index].startSequence);
    }
    for (let index = startedSame; index < started.length; index++) {
      minChangedStart = Math.min(minChangedStart, started[index].startSequence);
    }
    if (firstAffectedItem > 0 && minChangedStart <= items[firstAffectedItem - 1].sequence) { return fallback(); }
  }

  const summaries = new Map<number, TurnPresentation>();
  // 未受影响的轮次前缀严格对应上一轮同下标（turns 前缀同引用顺序一致），直接切片复用。
  const turnFirstItem: number[] = previous.turnFirstItem.slice(0, firstAffectedTurnIndex);
  const turnLastItem: number[] = previous.turnLastItem.slice(0, firstAffectedTurnIndex);
  for (let index = firstAffectedTurnIndex; index < turns.length; index++) {
    turnFirstItem.push(-1);
    turnLastItem.push(-1);
    const row = turns[index];
    const summary: TurnPresentation = {
      boundary: row, lastInputSequence: -1, firstProcessSequence: Infinity,
      protected: false, hasHiddenContent: false, grouped: false
    };
    for (const sequence of row.inputSequences) {
      summary.lastInputSequence = Math.max(summary.lastInputSequence, sequence);
    }
    summaries.set(row.turn, summary);
  }

  // 稳定前缀用原生切片复用（行/归属/行尾下标都是严格前缀），只对等价 wrapper 的项重建引用前缀。
  const stableItems = Math.min(refEnd, firstAffectedItem);
  const stableRowEnd = stableItems === 0 ? 0 : previous.itemRowEnd[stableItems - 1];
  const rows: DesktopTranscriptRow[] = previous.rows.slice(0, stableRowEnd);
  const owners: number[] = previous.owners.slice(0, firstAffectedItem);
  const itemRowEnd: number[] = previous.itemRowEnd.slice(0, firstAffectedItem);
  for (let index = stableItems; index < firstAffectedItem; index++) {
    const item = items[index];
    const begin = index === 0 ? 0 : previous.itemRowEnd[index - 1];
    const end = previous.itemRowEnd[index];
    for (let rowIndex = begin; rowIndex < end; rowIndex++) {
      const oldRow = previous.rows[rowIndex];
      if (oldRow.item === undefined) {
        rows.push(oldRow);
      } else {
        rows.push({ key: item.id, item: item, turn: oldRow.turn, showReasoning: oldRow.showReasoning,
          previewReasoning: oldRow.previewReasoning, groupProcess: oldRow.groupProcess,
          liveProcessDetail: oldRow.liveProcessDetail });
      }
    }
    itemRowEnd.push(rows.length);
  }
  let hasFilterableArtifacts = refEnd > 0 && previous.hasFilterableArtifacts === true;
  for (let index = refEnd; index < items.length; index++) {
    const artifacts = items[index].artifacts;
    if (artifacts !== undefined && artifacts.files.length === 0 && artifacts.changeSequence < 0) {
      hasFilterableArtifacts = true;
    }
  }

  const suffixSummaries: Array<TurnPresentation | undefined> = [];
  for (let index = firstAffectedItem; index < items.length; index++) {
    const item = items[index];
    let owner = -1;
    let summary: TurnPresentation | undefined = undefined;
    if (index < eqEnd) {
      const previousOwner = previous.owners[index];
      if (previousOwner !== -1) {
        summary = summaries.get(previousOwner);
        if (summary === undefined) { return fallback(); }
        owner = previousOwner;
      }
    } else {
      const resolved = suffixTurns[index - eqEnd];
      if (resolved !== -1) {
        const turnIndex = turnIndexByNumber(resolved);
        if (turnIndex >= 0) {
          summary = summaries.get(resolved);
          if (summary === undefined) { return fallback(); }
          owner = resolved;
        }
      }
    }
    if (summary !== undefined) {
      if (userInput(item)) {
        summary.lastInputSequence = Math.max(summary.lastInputSequence, item.sequence);
      }
      if (assistant(item) || item.process !== undefined || item.notice?.kind === 'retry' ||
          item.message?.kind === TrajectoryKind.ERROR) {
        summary.firstAnchor = summary.firstAnchor ?? item;
        summary.firstProcessSequence = Math.min(summary.firstProcessSequence, item.sequence);
      }
      const step = summary.boundary;
      if ((step.latestStep < 0 || item.sequence === step.answerSequence) && reply(item)) {
        summary.lastReply = item;
      }
      if (!summary.protected && (item.message?.kind === TrajectoryKind.ERROR ||
          processNeedsOpen(item) === true)) {
        summary.protected = true;
      }
      const turnIndex = turnIndexByNumber(owner);
      if (turnIndex >= 0) {
        if (turnFirstItem[turnIndex] < 0) { turnFirstItem[turnIndex] = index; }
        turnLastItem[turnIndex] = index;
      }
    }
    suffixSummaries.push(summary);
    owners.push(owner);
  }

  if (policy.foldCompletedTurns) {
    for (let offset = 0; offset < suffixSummaries.length; offset++) {
      const summary = suffixSummaries[offset];
      if (summary === undefined || summary.hasHiddenContent || summary.protected ||
          summary.boundary.endSequence < 0) { continue; }
      const item = items[firstAffectedItem + offset];
      if (hasReasoning(item) || hidesItem(item, summary, policy)) {
        summary.hasHiddenContent = true;
      }
    }
  }

  const deferCollapse = policy.collapseTiming === 'next-input' && !pendingTranscriptInput;
  for (let index = firstAffectedTurnIndex; index < turns.length; index++) {
    const row = turns[index];
    const summary = summaries.get(row.turn);
    if (summary === undefined) { continue; }
    const closed = row.endSequence >= 0;
    const waitForInput = closed && deferCollapse && (lastInputTurn === row.turn ||
      (lastInputTurn === undefined && row.turn === latestClosedTurn && lastInputSequence < row.endSequence));
    summary.grouped = policy.stepGrouping === 'collapsed' ||
      (policy.stepGrouping === 'history' && closed && !waitForInput);
    if (!closed || summary.firstAnchor === undefined) { continue; }
    const status = statusOf(row.endReason);
    const hasInterleavedInput = summary.lastInputSequence > summary.firstProcessSequence &&
      summary.lastInputSequence < row.endSequence;
    const canToggle = policy.foldCompletedTurns && status === 'completed' && summary.hasHiddenContent &&
      !summary.protected && !hasInterleavedInput;
    const elapsedMs = row.startTime >= 0 && row.endTime >= row.startTime && status === 'completed' ?
      Math.max(1000, row.endTime - row.startTime) : 0;
    const disclosureOpen = !canToggle || (overrides.get(row.turn) ?? waitForInput);
    const nextDisclosure: DesktopTranscriptDisclosure = {
      turn: row.turn, anchorSequence: summary.firstAnchor.sequence, status: status, elapsedMs: elapsedMs,
      open: disclosureOpen, canToggle: canToggle
    };
    const cachedDisclosure = transcriptDisclosureCache.get(row);
    if (cachedDisclosure !== undefined && cachedDisclosure.turn === nextDisclosure.turn &&
      cachedDisclosure.anchorSequence === nextDisclosure.anchorSequence &&
      cachedDisclosure.status === nextDisclosure.status && cachedDisclosure.elapsedMs === nextDisclosure.elapsedMs &&
      cachedDisclosure.open === nextDisclosure.open && cachedDisclosure.canToggle === nextDisclosure.canToggle) {
      summary.disclosure = cachedDisclosure;
    } else {
      transcriptDisclosureCache.set(row, nextDisclosure);
      summary.disclosure = nextDisclosure;
    }
  }

  for (let offset = 0; offset < suffixSummaries.length; offset++) {
    const index = firstAffectedItem + offset;
    const item = items[index];
    const summary = suffixSummaries[offset];
    const turn = summary?.boundary.turn;
    const disclosure = summary?.disclosure;
    if (disclosure !== undefined && summary?.firstAnchor === item) {
      let disclosureRow = transcriptDisclosureRows.get(disclosure);
      if (disclosureRow === undefined) {
        disclosureRow = { key: `process-disclosure:${disclosure.turn}`, process: disclosure, turn: turn,
          showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false };
        transcriptDisclosureRows.set(disclosure, disclosureRow);
      }
      rows.push(disclosureRow);
    }
    const folded = disclosure?.open === false;
    if (folded && summary !== undefined && hidesItem(item, summary, policy)) {
      itemRowEnd.push(rows.length);
      continue;
    }
    const closed = (summary?.boundary.endSequence ?? -1) >= 0;
    const showReasoning = !folded;
    const previewReasoning = !closed || policy.settledReasoningPreview;
    const groupProcess = summary?.grouped ?? policy.stepGrouping === 'collapsed';
    const liveProcessDetail = !closed && policy.liveProcessDetail;
    const cachedRow = transcriptItemRowCache.get(item);
    if (cachedRow !== undefined && cachedRow.closed === closed && cachedRow.disclosure === disclosure &&
      cachedRow.turn === turn && cachedRow.showReasoning === showReasoning &&
      cachedRow.previewReasoning === previewReasoning && cachedRow.groupProcess === groupProcess &&
      cachedRow.liveProcessDetail === liveProcessDetail) {
      rows.push(cachedRow.row);
    } else {
      const row: DesktopTranscriptRow = {
        key: item.id, item: item, turn: turn, showReasoning: showReasoning,
        previewReasoning: previewReasoning, groupProcess: groupProcess, liveProcessDetail: liveProcessDetail
      };
      transcriptItemRowCache.set(item, {
        closed: closed, disclosure: disclosure, turn: turn, showReasoning: showReasoning,
        previewReasoning: previewReasoning, groupProcess: groupProcess,
        liveProcessDetail: liveProcessDetail, row: row
      });
      rows.push(row);
    }
    itemRowEnd.push(rows.length);
  }

  let monotonic = true;
  for (let index = Math.max(1, turnSame); index < turns.length; index++) {
    if (turns[index].turn <= turns[index - 1].turn) { monotonic = false; break; }
  }
  if (monotonic) {
    let lastOwnerTurnIndex = -1;
    for (let index = firstAffectedItem - 1; index >= 0; index--) {
      const owner = previous.owners[index];
      if (owner === -1) { continue; }
      const turnIndex = turnIndexByNumber(owner);
      lastOwnerTurnIndex = turnIndex < 0 ? -1 : turnIndex;
      break;
    }
    for (let index = firstAffectedItem; index < items.length; index++) {
      const owner = owners[index];
      if (owner === -1) { continue; }
      const turnIndex = turnIndexByNumber(owner);
      if (turnIndex < 0 || turnIndex < lastOwnerTurnIndex) { monotonic = false; break; }
      lastOwnerTurnIndex = turnIndex;
    }
  }
  const result: DesktopTranscriptRowsState = {
    items: items, turns: turns, started: started,
    displayMode: policy.displayMode, collapseTiming: policy.collapseTiming, foldedReplies: policy.foldedReplies,
    stepGrouping: policy.stepGrouping, liveProcessDetail: policy.liveProcessDetail,
    settledReasoningPreview: policy.settledReasoningPreview, foldCompletedTurns: policy.foldCompletedTurns,
    pending: pendingTranscriptInput, overridesKey: overridesKey, rows: rows,
    owners: owners, itemRowEnd: itemRowEnd, turnFirstItem: turnFirstItem, turnLastItem: turnLastItem,
    userInputIndices: userInputIndices, lastInputSequence: lastInputSequence, lastInputTurn: lastInputTurn,
    latestClosedTurn: latestClosedTurn, monotonic: monotonic, hasFilterableArtifacts: hasFilterableArtifacts
  };
  transcriptTurnsAggregateCache.set(result, {
    count: turns.length, closed: latestClosedTurn, sequence: turnInputSequence, turn: turnInputTurn
  });
  return result;
}

/** Display rows preserve source order and never modify the durable transcript or the user's override map. */
export function desktopTranscriptRows(items: DesktopTranscriptItem[], turns: DesktopTranscriptTurn[],
  policy: DesktopTranscriptPolicy, overrides: Map<number, boolean>, pendingTranscriptInput: boolean = false):
  DesktopTranscriptRow[] {
  return desktopTranscriptRowsFullState(items, turns, policy, overrides, pendingTranscriptInput,
    transcriptOverridesKey(overrides)).rows;
}