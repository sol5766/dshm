import { common } from '@kit.AbilityKit';
import { makeItem, projectWireRecord, ToolState, TrajectoryItem, TrajectoryKind } from 'appstate';
import { getArray, getBoolean, getNumber, getRecord, getString, parseJson, stringifyJson } from 'connection';
import { OPEN_LINK_CTX_KEY } from 'platform';
import { desktopCordisAction, desktopCordisCard, desktopCordisRunKey } from './DesktopCordisCards';
import type { DesktopCordisCard } from './DesktopCordisCards';
import { readDesktopTimelineReceipt } from './DesktopTimelineReceipt';
import type { DesktopTimelineReceipt } from './DesktopTimelineReceipt';
import { readDesktopProcessDiffMeta } from './DesktopProcessDiffModel';
import type { DesktopProcessDiffMeta } from './DesktopProcessDiffModel';
import { desktopSkillToolView, readDesktopSkillToolResult } from './DesktopSkillToolModel';
import type { DesktopSkillToolResult, DesktopSkillToolView } from './DesktopSkillToolModel';
import { desktopQuestionExit } from './DesktopQuestionExit';
import type { DesktopQuestionExit } from './DesktopQuestionExit';
import type { DesktopTranscriptItem } from './DesktopConversation';

/** 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源；无资源回落英文。 */
function desktopToolLogText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}

interface ApprovalToolCall {
  sequence: number;
  name: string;
  arguments: string;
}

interface ToolEntry {
  id: string;
  parentId: string;
  turn: number;
  step: number;
  start: number;
  end: number;
  call?: TrajectoryItem;
  result?: TrajectoryItem;
  approvalCall?: ApprovalToolCall;
  approvalResultSequence?: number;
  cordisArgs?: string;
  cordisResult?: Object;
  timeline?: DesktopTimelineReceipt;
  timelineStamp?: string;
  timelineRevision?: number;
  diffMeta?: DesktopProcessDiffMeta;
  diffStamp?: string;
  diffRevision?: number;
  skillArgs?: string;
  skillResult?: DesktopSkillToolResult;
  // A result can arrive ahead of its call when a missing history page is repaired.
  unpairedResult?: Object;
  skillRevision?: number;
  error: string;
  errorCode?: string;
  // Completed ordinary leaf rebuilt by groups(); valid only until an accepted record touches this entry.
  cachedCompletedLeaf?: DesktopProcessGroup;
}

export interface DesktopToolStep {
  id: string;
  sequence: number;
  item: TrajectoryItem;
  depth: number;
  step: number;
  resultSequence: number;
  cordis?: DesktopCordisCard;
  timeline?: DesktopTimelineReceipt;
  timelineRevision: number;
  diffMeta?: DesktopProcessDiffMeta;
  diffRevision?: number;
  skill?: DesktopSkillToolView;
  skillRevision?: number;
  nested?: boolean;
  interrupted: boolean;
  error: string;
  questionExit?: DesktopQuestionExit;
}

export interface DesktopProcessGroup {
  id: string;
  sequence: number;
  turn: number;
  version: string;
  steps: DesktopToolStep[];
  /** 只读派生：该组所属回合是否已收到 turn/end（对应 WebUI group.data.closed）。 */
  closed?: boolean;
}

export function desktopToolTranscriptItem(sessionId: string, group: DesktopProcessGroup,
  steps: DesktopToolStep[]): DesktopTranscriptItem | undefined {
  if (steps.length === 0) { return undefined; }
  const first = steps[0];
  return { id: `process:${sessionId}:${first.id}`, sequence: first.sequence, process: {
    id: first.id, sequence: first.sequence, turn: group.turn, version: group.version, steps: steps,
    closed: group.closed === true
  } };
}

/** Only coalesce adjacent tool groups within the same turn. Callers own the unpublished groups. */
export function mergeDesktopToolTranscriptItems(previous: DesktopTranscriptItem | undefined,
  current: DesktopTranscriptItem): boolean {
  const tail = previous?.process;
  const process = current.process;
  if (tail === undefined || process === undefined || tail.turn !== process.turn) { return false; }
  tail.version += ':' + process.version;
  for (const step of process.steps) { tail.steps.push(step); }
  if (process.closed === true) { tail.closed = true; }
  return true;
}

function renderContent(data?: Object): string {
  return (getArray(data, 'content') ?? []).map((block: Object): string => getString(block, 'text') ?? '')
    .filter((text: string): boolean => text.length > 0).join('\n');
}

function timestamp(row: ToolEntry): number { return row.start >= 0 ? row.start : row.end; }

export class DesktopToolLog {
  private readonly entries: Map<string, ToolEntry> = new Map();
  private readonly closed: Set<number> = new Set();
  private cachedGroups?: DesktopProcessGroup[];

  clear(): void {
    this.entries.clear();
    this.closed.clear();
    this.cachedGroups = undefined;
  }

  approvalCommand(callId: string): string | undefined {
    const entry = this.entries.get(callId);
    const call = entry?.approvalCall;
    if (entry === undefined || entry.parentId || call === undefined ||
      (entry.approvalResultSequence ?? -1) >= call.sequence) { return undefined; }
    const argumentsValue = parseJson(call.arguments);
    const command = getString(argumentsValue, call.name === 'terminal_send' ? 'text' : 'command');
    return command || undefined;
  }

  observe(record: Object): boolean {
    const event = getRecord(record, 'event');
    const data = getRecord(event, 'data');
    const type = getString(event, 'type');
    const turn = getNumber(data, 'turn') ?? 0;
    const step = getNumber(data, 'step') ?? 0;
    if (type === 'turn/end' && turn > 0) {
      if (!this.closed.has(turn)) {
        this.closed.add(turn);
        // 组头图标/详情读 `closed`，缓存组必须重算一次（复用的完成叶子在下面刷新字段）。
        this.cachedGroups = undefined;
      }
      return false;
    }
    const child = type === 'tool/ptc-dispatch' || type === 'tool/ptc-dispatch-start';
    const done = type === 'tool/result' || type === 'tool/ptc-dispatch';
    if (!child && type !== 'tool/call' && type !== 'tool/result') { return false; }
    const seq = getNumber(event, 'seq') ?? -1;
    const resultMessage = getRecord(data, 'message');
    const id = child ? getString(data, 'subCallId') : done ?
      getString(resultMessage, 'toolCallId') || getString(getRecord(resultMessage, 'source'), 'callId') :
      getString(data, 'callId');
    if (!id || seq < 0) { return false; }
    const entry: ToolEntry = this.entries.get(id) ??
      { id: id, parentId: '', turn: 0, step: 0, start: -1, end: -1, error: '' };
    // Any accepted record for this entry can change its reconstructed step, so drop the reusable
    // leaf before mutating. Doing this even for stale duplicates only costs a rebuild.
    entry.cachedCompletedLeaf = undefined;
    const name = getString(data, 'name') ?? '';
    // The approval detail follows the latest append-origin root lifecycle, independent of trace display summaries.
    if (!child) {
      if (done && getString(event, 'surfaceOp') === 'append') {
        entry.approvalResultSequence = Math.max(seq, entry.approvalResultSequence ?? -1);
      } else if (!done && seq > (entry.approvalCall?.sequence ?? -1)) {
        entry.approvalCall = { sequence: seq, name: name, arguments: getString(data, 'arguments') ?? '' };
      }
    }
    const parentId = child ? getString(data, 'parentCallId') ?? '' : '';
    // A child edge makes the referenced parent non-leaf, so its reusable group must also go.
    if (parentId && parentId !== id) {
      const parentEntry = this.entries.get(parentId);
      if (parentEntry !== undefined) { parentEntry.cachedCompletedLeaf = undefined; }
    }
    if (parentId && parentId !== id && parentId !== entry.parentId) {
      entry.parentId = parentId;
      this.cachedGroups = undefined;
    }
    if (turn > 0 && turn !== entry.turn) {
      entry.turn = turn;
      this.cachedGroups = undefined;
    }
    if (step > 0 && step !== entry.step) {
      entry.step = step;
      this.cachedGroups = undefined;
    }
    // Even an older frame can supply placement facts, but its call or result does not replace newer evidence.
    if (done ? entry.end > seq : entry.start >= 0 && seq >= entry.start) { return false; }
    const args = getRecord(data, 'arguments');
    const item = (child ? undefined : projectWireRecord(record)) ??
      makeItem(id, TrajectoryKind.TOOL, getNumber(event, 'time') ?? 0);
    if (name) { item.toolName = name; }
    if (child && args !== undefined) { item.toolArgs = stringifyJson(args) ?? ''; }
    item.callId = id;
    if (done) {
      const error = getRecord(data, 'error');
      const code = getString(error, 'code') ?? '';
      const errorCode = code || undefined;
      const problem = getString(error, 'reason') || getString(error, 'message') || code;
      const failed = getBoolean(child ? data : resultMessage, 'isError') === true || error !== undefined;
      if (item.toolState !== ToolState.REJECTED) {
        item.toolState = failed ? ToolState.FAILED : ToolState.SUCCESS;
      }
      item.toolOutput = renderContent(child ? data : resultMessage) || item.toolOutput;
      const meta = !child && item.toolState === ToolState.SUCCESS ? getRecord(data, 'meta') : undefined;
      const timeline = readDesktopTimelineReceipt(getRecord(meta, 'timeline'));
      const timelineStamp = timeline === undefined ? undefined : stringifyJson(timeline);
      const diffMeta = readDesktopProcessDiffMeta(meta);
      const diffStamp = diffMeta === undefined ? undefined : stringifyJson(diffMeta);
      const previous = entry.result;
      if ((entry.call?.toolName || name) === 'skill') {
        const skill = readDesktopSkillToolResult(data, child);
        this.recordSkillResult(entry, skill);
      } else if (entry.call === undefined) {
        entry.unpairedResult = data;
      }
      const changed = seq !== entry.end || problem !== entry.error || errorCode !== entry.errorCode || previous?.at !== item.at ||
        previous?.toolName !== item.toolName || previous?.toolState !== item.toolState ||
        previous?.toolOutput !== item.toolOutput || timelineStamp !== entry.timelineStamp || diffStamp !== entry.diffStamp;
      if (changed) { this.cachedGroups = undefined; }
      entry.error = problem;
      entry.errorCode = errorCode;
      entry.result = item;
      entry.timeline = timeline;
      if (timelineStamp !== entry.timelineStamp) { entry.timelineRevision = (entry.timelineRevision ?? 0) + 1; }
      entry.timelineStamp = timelineStamp;
      entry.diffMeta = diffMeta;
      if (diffStamp !== entry.diffStamp) { entry.diffRevision = (entry.diffRevision ?? 0) + 1; }
      entry.diffStamp = diffStamp;
      entry.end = seq;
      if (desktopCordisAction(entry.call?.toolName || name) || getString(getRecord(data, 'meta'), 'pluginId')) {
        const previousData = entry.cordisResult;
        if (!changed && previousData !== data && (previousData === undefined || data === undefined ||
            stringifyJson(previousData) !== stringifyJson(data))) {
          this.cachedGroups = undefined;
        }
        entry.cordisResult = data;
      }
    } else {
      this.cachedGroups = undefined;
      item.toolState = ToolState.RUNNING;
      entry.call = item;
      entry.start = seq;
      if (desktopCordisAction(name)) { entry.cordisArgs = getString(data, 'arguments') ?? item.toolArgs; }
      if (name === 'skill') {
        entry.skillArgs = getString(data, 'arguments') ?? item.toolArgs;
        if (entry.end >= 0 && entry.skillResult === undefined) {
          this.recordSkillResult(entry, readDesktopSkillToolResult(entry.unpairedResult, child));
        }
      }
      entry.unpairedResult = undefined;
    }
    this.entries.set(id, entry);
    return done && !!desktopCordisAction(entry.call?.toolName || name);
  }

  private recordSkillResult(entry: ToolEntry, skill: DesktopSkillToolResult): void {
    if (entry.skillResult?.output === skill.output && entry.skillResult.failed === skill.failed &&
      entry.skillResult.interrupted === skill.interrupted) { return; }
    entry.skillResult = skill;
    entry.skillRevision = (entry.skillRevision ?? 0) + 1;
    this.cachedGroups = undefined;
  }

  private step(entry: ToolEntry, depth: number, turn: number, parentStep: number): DesktopToolStep {
    const call = entry.call;
    const result = entry.result;
    const item = makeItem(entry.id, TrajectoryKind.TOOL, call?.at ?? result?.at ?? 0);
    item.toolName = call?.toolName || result?.toolName ||
      desktopToolLogText($r('app.string.desktop_l10n_r21_tool_call_fallback'), 'Tool call');
    item.toolArgs = call?.toolArgs || result?.toolArgs || '';
    item.toolOutput = result?.toolOutput ?? '';
    item.toolState = result?.toolState ?? ToolState.RUNNING;
    item.elapsedMs = result === undefined ? 0 : Math.max(0, result.at - (call?.at ?? result.at));
    const interrupted = result === undefined && this.closed.has(turn);
    const action = desktopCordisAction(item.toolName);
    const cordis = action ? desktopCordisCard(action, entry.id, timestamp(entry), entry.end,
      entry.cordisArgs ?? item.toolArgs, entry.cordisResult, item.toolState, item.toolOutput || entry.error,
      interrupted || getString(getRecord(entry.cordisResult, 'error'), 'code') === 'interrupted') : undefined;
    return { id: entry.id, sequence: timestamp(entry), item: item, depth: depth, step: entry.step || parentStep,
      resultSequence: entry.end,
      interrupted: interrupted, error: entry.error, cordis: cordis,
      questionExit: desktopQuestionExit(item.toolName, entry.errorCode, item.toolArgs),
      timeline: item.toolName === 'timeline_tasks' ? entry.timeline : undefined,
      timelineRevision: entry.timelineRevision ?? 0,
      skill: item.toolName === 'skill' ? desktopSkillToolView(entry.id, entry.skillArgs ?? item.toolArgs,
        entry.skillResult, interrupted) : undefined,
      skillRevision: entry.skillRevision,
      diffMeta: entry.diffMeta, diffRevision: entry.diffRevision, nested: !!entry.parentId };
  }

  groups(): DesktopProcessGroup[] {
    if (this.cachedGroups !== undefined) { return this.cachedGroups; }
    const rows = Array.from(this.entries.values()).sort((a: ToolEntry, b: ToolEntry): number => timestamp(a) - timestamp(b));
    const children: Map<string, ToolEntry[]> = new Map();
    for (const entry of rows) {
      const group = children.get(entry.parentId) ?? [];
      group.push(entry);
      children.set(entry.parentId, group);
    }
    const groups: DesktopProcessGroup[] = [];
    const seen: Set<string> = new Set();
    const runCards: DesktopCordisCard[] = [];
    const latestRuns = new Map<string, number>();
    for (const root of rows) {
      if (root.parentId && this.entries.has(root.parentId)) { continue; }
      const cached = root.cachedCompletedLeaf;
      if (cached !== undefined && root.parentId === '' && root.result !== undefined &&
        !children.has(root.id)) {
        // Completed ordinary leaf: no pending or cordis contribution, so the group is order-safe.
        seen.add(root.id);
        cached.closed = this.closed.has(root.turn);
        groups.push(cached);
        continue;
      }
      const steps: DesktopToolStep[] = [];
      const stamps: string[] = [];
      this.attach(root, 0, root.turn, root.step, children, seen, steps, stamps);
      if (steps.length > 0) {
        const group: DesktopProcessGroup = { id: root.id, sequence: timestamp(root), turn: root.turn,
          version: stamps.join('|'), steps: steps, closed: this.closed.has(root.turn) };
        groups.push(group);
        for (const step of steps) {
          if (step.cordis === undefined) { continue; }
          const key = desktopCordisRunKey(step.cordis);
          if (key) {
            runCards.push(step.cordis);
            latestRuns.set(key, Math.max(latestRuns.get(key) ?? -1, step.resultSequence));
          }
        }
        // Only a completed ordinary leaf is stable: cordis cards are superseded globally at the end.
        if (root.parentId === '' && root.result !== undefined && !children.has(root.id) &&
          steps.length === 1 && steps[0].cordis === undefined) {
          root.cachedCompletedLeaf = group;
        }
      }
    }
    for (const card of runCards) {
      card.superseded = (latestRuns.get(desktopCordisRunKey(card)) ?? -1) > card.resultSequence;
    }
    this.cachedGroups = groups;
    return groups;
  }

  private attach(row: ToolEntry, depth: number, turn: number, parentStep: number,
    children: Map<string, ToolEntry[]>, seen: Set<string>,
    steps: DesktopToolStep[], stamps: string[]): void {
    if (seen.has(row.id) || depth > 24) { return; }
    seen.add(row.id);
    const step = this.step(row, depth, turn, parentStep);
    steps.push(step);
    stamps.push(`${row.id}:${row.start}:${row.end}:${step.interrupted}`);
    if (step.questionExit !== undefined) { stamps.push(step.questionExit.interrupted ? 'ask:aborted' : 'ask:cancelled'); }
    if (step.timelineRevision > 0) { stamps.push(String(step.timelineRevision)); }
    if (step.diffRevision !== undefined && step.diffRevision > 0) { stamps.push('diff:' + step.diffRevision); }
    if (step.skillRevision !== undefined) { stamps.push('skill:' + step.skillRevision); }
    for (const child of children.get(row.id) ?? []) {
      this.attach(child, depth + 1, turn, step.step, children, seen, steps, stamps);
    }
  }
}
