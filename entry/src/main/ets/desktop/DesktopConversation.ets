import { util } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { OPEN_LINK_CTX_KEY } from 'platform';
import {
  commandsListEndpoint, commandsListPayload, filePart, fileUploadEndpoint, fileUploadPayload, followSessionAddress,
  followSubagentAddress, imagePart, makeItem,
  projectSessionPage,
  projectFileUpload, projectSessionPrompt, projectWireRecord, promptPayload, PromptMode, queueSteerAction,
  SessionPageValue, sessionCancelPayload,
  sessionFollowPayload, sessionUpdateQueuePayload, Speaker, textPart, TrajectoryItem, TrajectoryKind
} from 'appstate';
import type { FeedbackRow, ModelOption, ModelSelection, PromptContentPart, QueueActionBody } from 'appstate';
import { Connection, ConnectionState, RpcCancellation, getArray, getBoolean, getField, getNumber, getRecord, getString, randomUuid,
  stringifyJson, toStringArray } from 'connection';
import type { RpcResult, StreamSink } from 'connection';
import {
  argsFor, COMMANDS_EXECUTE_ENDPOINT, EVENT_ASSISTANT_ATTEMPT, EVENT_ASSISTANT_MESSAGE, EVENT_STEP_END, EVENT_TURN_END,
  mayChangeSessionTitle, PROJECTION_PERMISSIONS, SESSION_CANCEL_ENDPOINT, SESSION_FOLLOW_ENDPOINT,
  SESSION_OBSERVE_PROJECTIONS_ENDPOINT,
  SESSION_PAGE_ENDPOINT, SESSION_PROMPT_ENDPOINT, SESSION_SELECT_MODEL_ENDPOINT, SESSION_UPDATE_QUEUE_ENDPOINT
} from 'dshcompat';

import { desktopRecallLabels } from './DesktopReferences';
import type { DesktopSkill } from './DesktopSkills';
import { desktopSubagentCatalog, desktopSubagentMode } from './DesktopSubagents';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import { DesktopInteractions } from './DesktopInteractions';
import { desktopPlanMode, desktopSubmittedPlan, DesktopPlanDocument } from './DesktopPlan';
import { DesktopTurnArtifacts, observeDesktopArtifacts } from './DesktopArtifacts';
import { DesktopProcessGroup, DesktopToolLog, desktopToolTranscriptItem, mergeDesktopToolTranscriptItems }
  from './DesktopToolLog';
import type { DesktopToolStep } from './DesktopToolLog';
import type { DesktopCordisCard } from './DesktopCordisCards';
import type { DesktopCordisRuntime } from './DesktopCordisRuntime';
import { DesktopTrajectoryLog } from './DesktopTrajectoryLog';
import { DesktopChatUsageState } from './DesktopChatUsageModel';
import { DEFAULT_DESKTOP_STOP_SEQUENCE_MS } from './DesktopStopSequence';
import { DEFAULT_DESKTOP_TRANSCRIPT_POLICY, DesktopTranscriptTurnTimeline } from './DesktopTranscriptPresentation';
import type { DesktopTranscriptPolicy, DesktopTranscriptTurn } from './DesktopTranscriptPresentation';
import { desktopTranscriptNoticeSequence, DesktopTranscriptNoticeTimeline } from './DesktopTranscriptNoticesModel';
import type { DesktopTranscriptNotice } from './DesktopTranscriptNoticesModel';
import { desktopUserMessageCopyText } from './DesktopUserMessageActionsModel';
import { DesktopCompactionTimeline } from './DesktopCompactionModel';
import type { DesktopCompactionRow } from './DesktopCompactionModel';
import { DesktopContextMessageTimeline } from './DesktopContextMessageModel';
import type { DesktopContextMessage } from './DesktopContextMessageModel';
import { DesktopSessionDirectoryProjection } from './DesktopSessionDirectory';
import { DesktopComposerProjectionState } from './DesktopComposerProjectionState';
import type { DesktopTodoItem } from './DesktopTodoModel';
import type { DesktopContextBreakdown, DesktopContextPressure } from './DesktopContextMeterModel';
import { DesktopQuestionHistory } from './DesktopQuestionHistory';
import type { DesktopQuestionHistoryRow } from './DesktopQuestionHistory';
import type { DesktopChatTurnUsage, DesktopChatUsageSnapshot } from './DesktopChatUsageModel';
import { readDesktopTurnOutline } from './DesktopTurnOutlineModel';
import type { DesktopTurnOutlineEntry } from './DesktopTurnOutlineModel';
import type { DesktopTraceRow } from './DesktopTrajectoryLog';
import { DesktopGoal, DesktopGoalAction, DesktopGoalRef, DesktopGoalState } from './DesktopGoal';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopTimelineValue, readDesktopTimelineActiveTree } from './DesktopTimelineModel';
import type { DesktopTimelineSource, DesktopTimelineTree } from './DesktopTimelineModel';
import { DesktopFeedback } from './DesktopFeedback';
import { DesktopActionCardFenceFilter, DesktopActionCardState, desktopHideActionCardFences } from './DesktopActionCards';
import type { DesktopActionCard } from './DesktopActionCards';
import { DesktopTeamState } from './DesktopTeam';
import type { DesktopTeam } from './DesktopTeam';
import type { DesktopModelCatalog, DesktopModelCatalogResult } from './DesktopModelCatalog';
import { desktopReplyCopyText, DesktopReplyTail, DesktopReplyTimeline } from './DesktopReplyTimeline';
import { DesktopReplyFileVocabulary } from './DesktopReplyFileMentions';
import { DesktopWorkflowTimeline } from './DesktopWorkflowTimeline';
import type { DesktopWorkflowRun } from './DesktopWorkflowTimeline';
import { DesktopPromptQueue, DesktopQueuedPrompt, desktopQueuedPromptPreview, desktopVisiblePromptQueue } from './DesktopPromptQueue';
import { desktopInboxSteering, desktopMergeInboxSteering, DesktopSubmissionEchoes } from './DesktopSubmissionEcho';
import type { DesktopSubmissionEcho } from './DesktopSubmissionEcho';
import { desktopImageMime, desktopMediaAttachment, desktopMessageAttachments } from './DesktopAttachments';
import type { DesktopDraftAttachment, DesktopMediaAttachment } from './DesktopAttachments';
import { commandInvocation, desktopCommandCatalog, DesktopCommand, DesktopCommandRecord, observeDesktopCommand,
  resolveDesktopCommand } from './DesktopCommands';

/** 同一会话/同一投影请求并发打开时共用一次 Host 往返（主窗与停靠窗会各订阅一次）。 */
const projectionInflight: Map<string, Promise<RpcResult>> = new Map();

const STATE_ENDPOINT: string = 'session/state';

/**
 * 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源（跟随应用语言），
 * 取不到时返回空串由调用方回落服务端错误文案。
 */
function desktopChatText(key: Resource): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return '';
}
const PROJECTIONS_ENDPOINT: string = 'session/projections';
const PAGE_MESSAGES: number = 50;
const FOLLOW_OPENING_GRACE_MS: number = 180;
const STREAM_PRESENTATION_INTERVAL_MS: number = 16;

interface DesktopAssistantAttempt {
  id: string;
  startedAfterSeq: number;
  turn: number;
  step: number;
  nextIndex: number;
}

export type DesktopLiveAssistantKind = 'text' | 'reasoning';

interface DesktopAssistantBlockState {
  kind: DesktopLiveAssistantKind;
  text: string;
}

export interface DesktopLiveAssistantBlock extends DesktopAssistantBlockState {
  index: number;
  running: boolean;
}

export interface DesktopLiveAssistantAttempt {
  attemptId: string;
  blocks: DesktopLiveAssistantBlock[];
}

export interface DesktopLiveAssistantCommit {
  attemptId: string;
  sequence: number;
}

interface DesktopLiveAssistantTextCache {
  block: DesktopAssistantBlockState;
  text: string;
}

export type DesktopSettledAssistantBlockKind = DesktopLiveAssistantKind | 'images' | 'other';

export interface DesktopSettledAssistantImage {
  index: number;
  attachment: DesktopMediaAttachment;
}

export interface DesktopSettledAssistantBlock {
  index: number;
  kind: DesktopSettledAssistantBlockKind;
  text: string;
  images?: DesktopSettledAssistantImage[];
  payload?: Object;
}

/** The WebUI reasoning row omits the provider's leading signature metadata. */
export function desktopAssistantReasoningText(text: string): string {
  const opening = '<signature>';
  if (text[0] !== '<') { return text; }
  if (opening.startsWith(text)) { return ''; }
  if (!text.startsWith(opening)) { return text; }
  const closing = '</signature>';
  const end = text.indexOf(closing, opening.length);
  return end < 0 ? '' : text.slice(end + closing.length).replace(/^(?:\r?\n)+/, '');
}

function settledAssistantFallbackText(member: Object): string {
  const type = getString(member, 'type') ?? '';
  const nested = type === 'tool-result' ? getArray(member, 'content') : undefined;
  if (nested !== undefined) {
    return nested.map(settledAssistantFallbackText).filter((text: string): boolean => !!text).join('\n');
  }
  return getString(member, 'text') ?? (type && type !== 'text' ? '[' + type + ']' : '');
}

/** Keep original content indices so a live reasoning disclosure can transfer to its durable block. */
export function projectDesktopSettledAssistant(data: Object | undefined): DesktopSettledAssistantBlock[] | undefined {
  const content = getArray(getRecord(data, 'message'), 'content');
  if (content === undefined) { return undefined; }
  const blocks: DesktopSettledAssistantBlock[] = [];
  for (let index = 0; index < content.length; index++) {
    const member = content[index];
    const type = getString(member, 'type') ?? '';
    const text = getString(member, 'text') ?? '';
    switch (type) {
      case 'text': {
        const display = desktopHideActionCardFences(text);
        if (display.trim()) { blocks.push({ index: index, kind: 'text', text: display }); }
        break;
      }
      case 'reasoning':
      case 'thinking':
      case 'analysis':
      case 'reasoning-text':
      case 'reasoning_text': {
        const display = desktopAssistantReasoningText(text);
        if (display.trim()) { blocks.push({ index: index, kind: 'reasoning', text: display }); }
        break;
      }
      case 'tool-call':
      case 'tool_call':
      case 'tool-use':
      case 'tool_use':
        // Tool calls are already separate transcript rows.
        break;
      case 'image': {
        const attachment = desktopMediaAttachment(getRecord(member, 'attachment'), true);
        if (attachment === undefined) {
          blocks.push({ index: index, kind: 'other', text: '[image]', payload: member });
          break;
        }
        const image: DesktopSettledAssistantImage = { index: index, attachment: attachment };
        const previous = blocks[blocks.length - 1];
        const gallery = previous?.images;
        if (previous !== undefined && gallery !== undefined && previous.index + gallery.length === index) {
          gallery.push(image);
        } else {
          blocks.push({ index: index, kind: 'images', text: '', images: [image] });
        }
        break;
      }
      default: {
        const fallback = settledAssistantFallbackText(member);
        blocks.push({ index: index, kind: 'other', text: fallback, payload: member });
      }
    }
  }
  return blocks;
}

export interface DesktopPermissionOption {
  value: string;
  title: string;
  detail: string;
}

export interface DesktopTranscriptItem {
  id: string;
  sequence: number;
  turn?: number;
  message?: TrajectoryItem;
  assistantBlocks?: DesktopSettledAssistantBlock[];
  interrupted?: boolean;
  userCopyText?: string;
  humanPrompt?: boolean;
  originalUserMessageId?: string;
  notice?: DesktopTranscriptNotice;
  compaction?: DesktopCompactionRow;
  contextMessage?: DesktopContextMessage;
  questionReply?: DesktopQuestionHistoryRow;
  attachments?: DesktopMediaAttachment[];
  referenceLabels?: string[];
  fileMentions?: DesktopReplyFileVocabulary;
  plan?: DesktopPlanDocument;
  artifacts?: DesktopTurnArtifacts;
  process?: DesktopProcessGroup;
  cordis?: DesktopCordisCard;
  command?: DesktopCommandRecord;
  replyTail?: DesktopReplyTail;
  turnUsage?: DesktopChatTurnUsage;
  workflow?: DesktopWorkflowRun;
  inheritedHistory?: boolean;
}

export interface DesktopConversationSnapshot {
  coldPaint?: boolean;
  sessionId: string;
  workingDirectory?: string;
  todos?: DesktopTodoItem[];
  contextPressure?: DesktopContextPressure;
  contextBreakdown?: DesktopContextBreakdown;
  hostHome?: string;
  transcript: DesktopTranscriptItem[];
  turnOutline: DesktopTurnOutlineEntry[];
  chatUsage: DesktopChatUsageSnapshot;
  compactUsage: boolean;
  stopSequenceMs: number;
  transcriptPolicy: DesktopTranscriptPolicy;
  transcriptTurns: DesktopTranscriptTurn[];
  submissionEchoes: DesktopSubmissionEcho[];
  inboxSteering?: DesktopSubmissionEcho[];
  promptSending?: boolean;
  loadTurnHistory: (sequence: number, requested: () => boolean) => Promise<boolean>;
  readTrajectory: () => DesktopTraceRow[];
  readApprovalCommand?: (callId: string) => string | undefined;
  readQuestionHistory?: (callId: string) => DesktopQuestionHistoryRow | undefined;
  trajectoryRevision: number;
  trajectoryHasEarlier: boolean;
  wasPartialHistory: boolean;
  historyPaging: boolean;
  historyError: string;
  historyRepair?: 'loading' | 'failed';
  retryHistoryRepair?: () => void;
  partial: string;
  liveAttempt?: DesktopLiveAssistantAttempt;
  liveAssistantCommit?: DesktopLiveAssistantCommit;
  preparingTool: string;
  loading: boolean;
  hasEarlier: boolean;
  running: boolean;
  runningPaused: boolean;
  runningHolding: boolean;
  runningStartedAt?: number;
  continuationSequence: number;
  historyLoaded: boolean;
  timeline?: DesktopTimelineSource;
  timelineTree?: DesktopTimelineTree;
  timelineLinkLost: boolean;
  timelineCommandOpen: number;
  receivedTurn: number;
  waitingForInput: boolean;
  models: ModelOption[];
  modelsLoading: boolean;
  modelCatalog?: DesktopModelCatalog;
  modelError: ResourceStr;
  permissions: DesktopPermissionOption[];
  permission: string;
  permissionCatalogVersion: number;
  permissionCatalogLoading: boolean;
  permissionCatalogError: string;
  loadPermissionCatalog?: () => void;
  planMode?: boolean;
  goal?: DesktopGoal;
  selection?: ModelSelection;
  error: string;
  commands?: DesktopCommand[];
  commandLoading: boolean;
  commandError: string;
  skills?: DesktopSkill[];
  skillsLoading: boolean;
  skillError: boolean;
  feedbackRows: FeedbackRow[];
  feedbackLoadFailed?: boolean;
  actionCards: Map<number, DesktopActionCard>;
  team?: DesktopTeam;
  teamModelReady: boolean;
  teamModelUsed: boolean;
  queue: DesktopQueuedPrompt[];
  busyEnterSteers: boolean;
  subagent?: DesktopSubagentEntry;
  subagents: DesktopSubagentEntry[];
}

/**
 * 流式高频字段：每帧（16ms）随 chunk 变化的只有这几项。与结构字段分离后经窄通道下发给会话面板，
 * 页面 `@State chat` 仅在结构变化时重写，避免整页依赖每帧重算。
 */
export interface DesktopConversationLiveSnapshot {
  sessionId: string;
  partial: string;
  liveAttempt?: DesktopLiveAssistantAttempt;
  liveAssistantCommit?: DesktopLiveAssistantCommit;
  preparingTool: string;
}

/**
 * R23-5：结构快照里空的 models/permissions 复用同一常量数组，避免每个流式 tick 新建 [] 让
 * 消费者按引用比较时产生无意义的“新数组”；结构与界面行为不变（空数组本来就不可变消费）。
 */
const EMPTY_MODEL_OPTIONS: ModelOption[] = [];
const EMPTY_PERMISSION_OPTIONS: DesktopPermissionOption[] = [];

/**
 * R23-5：同一快照对象、同一组 live 字段时复用上次的窄 live 包装。
 * 流式 tick 只改 partial/liveAttempt/preparingTool 时才需要新包装；结构 tick / 无变化 tick
 * 不再每帧 new 一个与上次等值的包装对象（右坞与主区各自读取时稳定同一引用）。
 */
const desktopLiveSnapshotCache: WeakMap<DesktopConversationSnapshot, DesktopConversationLiveSnapshot> =
  new WeakMap<DesktopConversationSnapshot, DesktopConversationLiveSnapshot>();

export function desktopConversationLiveSnapshot(snapshot: DesktopConversationSnapshot): DesktopConversationLiveSnapshot {
  const cached = desktopLiveSnapshotCache.get(snapshot);
  if (cached !== undefined && cached.sessionId === snapshot.sessionId && cached.partial === snapshot.partial &&
    cached.liveAttempt === snapshot.liveAttempt && cached.liveAssistantCommit === snapshot.liveAssistantCommit &&
    cached.preparingTool === snapshot.preparingTool) {
    return cached;
  }
  const next: DesktopConversationLiveSnapshot = {
    sessionId: snapshot.sessionId, partial: snapshot.partial, liveAttempt: snapshot.liveAttempt,
    liveAssistantCommit: snapshot.liveAssistantCommit, preparingTool: snapshot.preparingTool
  };
  desktopLiveSnapshotCache.set(snapshot, next);
  return next;
}

/** 窄 live 通道同值判定：任一字段（引用或标量）变化才需要通知面板。 */
export function sameDesktopConversationLiveSnapshot(left: DesktopConversationLiveSnapshot | undefined,
  right: DesktopConversationLiveSnapshot | undefined): boolean {
  if (left === right) { return true; }
  if (left === undefined || right === undefined) { return false; }
  return left.sessionId === right.sessionId && left.partial === right.partial &&
    left.liveAttempt === right.liveAttempt && left.liveAssistantCommit === right.liveAssistantCommit &&
    left.preparingTool === right.preparingTool;
}

/**
 * 结构快照是否变化：除 partial / liveAttempt / liveAssistantCommit / preparingTool 外的任一字段变化
 * （引用或标量比较）即视为结构变化。空数组身份在同一投影内可互换（publish 每次会新建空数组字面量）。
 */
export function desktopConversationStructureChanged(previous: DesktopConversationSnapshot | undefined,
  next: DesktopConversationSnapshot): boolean {
  if (previous === undefined) { return true; }
  if (previous.coldPaint !== next.coldPaint || previous.sessionId !== next.sessionId ||
    previous.workingDirectory !== next.workingDirectory || previous.todos !== next.todos ||
    previous.contextPressure !== next.contextPressure || previous.contextBreakdown !== next.contextBreakdown ||
    previous.hostHome !== next.hostHome || previous.transcript !== next.transcript ||
    previous.turnOutline !== next.turnOutline || previous.chatUsage !== next.chatUsage ||
    previous.compactUsage !== next.compactUsage || previous.stopSequenceMs !== next.stopSequenceMs ||
    previous.transcriptPolicy !== next.transcriptPolicy || previous.transcriptTurns !== next.transcriptTurns ||
    previous.submissionEchoes !== next.submissionEchoes || previous.inboxSteering !== next.inboxSteering ||
    previous.promptSending !== next.promptSending || previous.loadTurnHistory !== next.loadTurnHistory ||
    previous.readTrajectory !== next.readTrajectory || previous.readApprovalCommand !== next.readApprovalCommand ||
    previous.readQuestionHistory !== next.readQuestionHistory ||
    previous.trajectoryRevision !== next.trajectoryRevision ||
    previous.trajectoryHasEarlier !== next.trajectoryHasEarlier ||
    previous.wasPartialHistory !== next.wasPartialHistory || previous.historyPaging !== next.historyPaging ||
    previous.historyError !== next.historyError || previous.historyRepair !== next.historyRepair ||
    previous.retryHistoryRepair !== next.retryHistoryRepair || previous.loading !== next.loading ||
    previous.hasEarlier !== next.hasEarlier || previous.running !== next.running ||
    previous.runningPaused !== next.runningPaused || previous.runningHolding !== next.runningHolding ||
    previous.runningStartedAt !== next.runningStartedAt ||
    previous.continuationSequence !== next.continuationSequence ||
    previous.historyLoaded !== next.historyLoaded || previous.timeline !== next.timeline ||
    previous.timelineTree !== next.timelineTree || previous.timelineLinkLost !== next.timelineLinkLost ||
    previous.timelineCommandOpen !== next.timelineCommandOpen || previous.receivedTurn !== next.receivedTurn ||
    previous.waitingForInput !== next.waitingForInput ||
    (previous.models !== next.models && (previous.models.length !== 0 || next.models.length !== 0)) ||
    previous.modelsLoading !== next.modelsLoading || previous.modelCatalog !== next.modelCatalog ||
    previous.modelError !== next.modelError ||
    (previous.permissions !== next.permissions &&
      (previous.permissions.length !== 0 || next.permissions.length !== 0)) ||
    previous.permission !== next.permission ||
    previous.permissionCatalogVersion !== next.permissionCatalogVersion ||
    previous.permissionCatalogLoading !== next.permissionCatalogLoading ||
    previous.permissionCatalogError !== next.permissionCatalogError ||
    previous.loadPermissionCatalog !== next.loadPermissionCatalog || previous.planMode !== next.planMode ||
    previous.goal !== next.goal || previous.selection !== next.selection || previous.error !== next.error ||
    previous.commands !== next.commands || previous.commandLoading !== next.commandLoading ||
    previous.commandError !== next.commandError || previous.skills !== next.skills ||
    previous.skillsLoading !== next.skillsLoading || previous.skillError !== next.skillError ||
    previous.feedbackRows !== next.feedbackRows || previous.feedbackLoadFailed !== next.feedbackLoadFailed ||
    previous.actionCards !== next.actionCards || previous.team !== next.team ||
    previous.teamModelReady !== next.teamModelReady || previous.teamModelUsed !== next.teamModelUsed ||
    previous.queue !== next.queue || previous.busyEnterSteers !== next.busyEnterSteers ||
    previous.subagent !== next.subagent || previous.subagents !== next.subagents) {
    return true;
  }
  return false;
}

interface DraftRequest {
  signature: string;
  id: string;
}

interface DesktopOpeningWindow {
  cursor: number;
  hasMore: boolean;
  records: Object[];
}

interface DesktopHistoryGap {
  first: number;
  before: number;
  failed: boolean;
}

interface DesktopHistoryGapPage {
  records: Object[];
  before: number;
  hasMore: boolean;
}

const PREPARED_FOLLOW_MAX_FRAMES: number = 16;

/** Owns a verified, passive opening until the regular restore selects its session. */
class DesktopPreparedFollow {
  readonly sessionId: string;
  private readonly auth: RpcCancellation;
  private readonly frames: Object[] = [];
  private consumer?: StreamSink;
  private stop?: () => void;
  private unwatch?: () => void;
  private holdTimer: number = -1;
  private replayTimer: number = -1;
  private active: boolean = true;
  readonly discard: () => void = (): void => {
    if (this.consumer === undefined) { this.finish(false); }
  };

  constructor(sessionId: string, auth: RpcCancellation) {
    this.sessionId = sessionId;
    this.auth = auth;
  }

  start(connection: Connection, args: Object): boolean {
    const sink: StreamSink = {
      onItem: (frame: Object): void => { this.receive(frame); },
      onError: (): void => { this.finish(true); },
      onEnd: (): void => { this.finish(true); }
    };
    const stop = connection.openStream(SESSION_FOLLOW_ENDPOINT, args, sink);
    if (!this.active || stop === undefined) { stop?.(); this.finish(false); return false; }
    this.stop = stop;
    this.unwatch = this.auth.watch((): void => { this.finish(true); });
    if (this.active) { this.holdTimer = setTimeout(this.discard, FOLLOW_OPENING_GRACE_MS); }
    return this.active;
  }

  adopt(auth: RpcCancellation | undefined, sink: StreamSink): (() => void) | undefined {
    if (!this.active || this.auth !== auth || this.auth.cancelled) { this.discard(); return undefined; }
    clearTimeout(this.holdTimer);
    this.consumer = sink;
    if (this.frames.length === 0) {
      this.releaseAuthentication();
    } else {
      // Let the selection callback return before projecting an already received history.
      this.replayTimer = setTimeout((): void => {
        while (this.active && this.frames.length > 0) {
          const frame = this.frames.shift();
          if (frame !== undefined) { this.consumer?.onItem(frame); }
        }
        this.replayTimer = -1;
        this.releaseAuthentication();
      }, 0);
    }
    return (): void => { this.finish(false); };
  }

  private receive(frame: Object): void {
    if (!this.active) { return; }
    if (this.consumer !== undefined && this.replayTimer < 0) { this.consumer.onItem(frame); return; }
    if (this.frames.length === 0 &&
      (getString(frame, 'type') !== 'snapshot' || getString(getRecord(frame, 'header'), 'id') !== this.sessionId)) {
      this.finish(true);
      return;
    }
    if (this.frames.length >= PREPARED_FOLLOW_MAX_FRAMES) { this.finish(true); return; }
    this.frames.push(frame);
  }

  private releaseAuthentication(): void {
    this.unwatch?.();
    this.unwatch = undefined;
  }

  private finish(notify: boolean): void {
    if (!this.active) { return; }
    this.active = false;
    clearTimeout(this.holdTimer);
    clearTimeout(this.replayTimer);
    this.frames.length = 0;
    this.releaseAuthentication();
    const sink = this.consumer;
    this.consumer = undefined;
    const stop = this.stop;
    this.stop = undefined;
    stop?.();
    if (notify) { sink?.onEnd(); }
  }
}

export class DesktopConversation {
  private readonly cordis?: DesktopCordisRuntime;
  private readonly connection: Connection;
  private readonly host: DesktopHostActions;
  private readonly interactions: DesktopInteractions;
  private readonly listener: (snapshot: DesktopConversationSnapshot) => void;
  private readonly refreshSessions: () => void;
  private readonly onLiveTurnEnd: (sessionId: string, frame: Object) => void;
  private sessionId: string = '';
  private readonly sessionDirectory = new DesktopSessionDirectoryProjection();
  private readonly composerProjection = new DesktopComposerProjectionState();
  private hostHome?: string;
  private subagent?: DesktopSubagentEntry;
  private subagents: DesktopSubagentEntry[] = [];
  private subagentCatalogSequence: number = -1;
  private generation: number = 0;
  private closed: boolean = false;
  private stopFollow?: () => void;
  private preparedFollow?: DesktopPreparedFollow;
  private followVersion: number = 0;
  private assistantRecoveryVersion: number = -1;
  private openingTimer: number = -1;
  private openingHistoryPending: boolean = false;
  private openingProjectionPending: boolean = false;
  private waitingForFollowSnapshot: boolean = false;
  private openingWindow?: DesktopOpeningWindow;
  private latestPageLoading: boolean = false;
  private fullProjectionCursor: number = -1;
  private timer: number = -1;
  /**
   * R23-5：最近一次发布的快照。结构字段未变时不再每拍分配整份新对象/新数组：
   * - 结构变化：新建快照对象并替换引用（消费者按引用比较可感知）；
   * - 仅 live 字段变化：原位更新该快照对象的 live 字段并复用同一快照引用；
   * - 内容与状态都未变：直接短路，不调用 listener。
   */
  private publishedSnapshot?: DesktopConversationSnapshot;
  /** R23-5：publish 派生数组按输入引用缓存（queue / inboxSteering），输入未变时复用上次数组。 */
  private queueCacheRows?: DesktopQueuedPrompt[];
  private queueCacheEchoes?: DesktopSubmissionEcho[];
  private queueCacheSending?: DesktopQueuedPrompt;
  private queueCache?: DesktopQueuedPrompt[];
  private steeringCachePending?: DesktopSubmissionEcho[];
  private steeringCacheEchoes?: DesktopSubmissionEcho[];
  private steeringCache?: DesktopSubmissionEcho[];
  private transcript: DesktopTranscriptItem[] = [];
  private readonly recallLabels: Map<number, string[]> = new Map();
  private readonly turnArtifacts: Map<number, DesktopTurnArtifacts> = new Map();
  private readonly toolLog: DesktopToolLog = new DesktopToolLog();
  private readApprovalCommand?: (callId: string) => string | undefined;
  private readonly trajectory: DesktopTrajectoryLog = new DesktopTrajectoryLog();
  private readonly chatUsage = new DesktopChatUsageState();
  private compactUsage: boolean = false;
  private stopSequenceMs: number = DEFAULT_DESKTOP_STOP_SEQUENCE_MS;
  private transcriptPolicy: DesktopTranscriptPolicy = DEFAULT_DESKTOP_TRANSCRIPT_POLICY;
  private readonly transcriptTimeline = new DesktopTranscriptTurnTimeline();
  private readonly transcriptNotices = new DesktopTranscriptNoticeTimeline();
  private readonly compactions = new DesktopCompactionTimeline();
  private readonly contextMessages = new DesktopContextMessageTimeline();
  private readonly questionHistory = new DesktopQuestionHistory();
  private readQuestionHistory?: (callId: string) => DesktopQuestionHistoryRow | undefined;
  private turnOutline: DesktopTurnOutlineEntry[] = [];
  private turnOutlineSequence: number = -1;
  private latestTurn: number = 0;
  private latestTurnEvent: number = -1;
  private readonly loadTurnHistory = (sequence: number, requested: () => boolean): Promise<boolean> =>
    this.loadEarlierThrough(sequence, requested);
  private readonly readTrajectory: () => DesktopTraceRow[] = (): DesktopTraceRow[] => this.trajectory.rows();
  private readonly commandRecords: Map<string, DesktopCommandRecord> = new Map();
  private commands?: DesktopCommand[];
  private commandTask?: Promise<DesktopCommand[] | undefined>;
  private commandError: string = '';
  private commandVersion: number = 0;
  private skills?: DesktopSkill[];
  private skillsTask?: Promise<DesktopSkill[] | undefined>;
  private skillError: boolean = false;
  private planMode?: boolean;
  private planAsOf: number = -1;
  private readonly goals: DesktopGoalState = new DesktopGoalState();
  private readonly queue: DesktopPromptQueue = new DesktopPromptQueue();
  private readonly sending: Map<string, DesktopQueuedPrompt> = new Map<string, DesktopQueuedPrompt>();
  private readonly pendingPromptSubmissions: Map<string, string> = new Map<string, string>();
  private readonly echoes = new DesktopSubmissionEchoes();
  private busyEnterSteers: boolean = false;
  private imageBytesLimit?: number;
  private readonly replyTimeline: DesktopReplyTimeline = new DesktopReplyTimeline();
  private readonly workflows: DesktopWorkflowTimeline = new DesktopWorkflowTimeline();
  private readonly actionCards: DesktopActionCardState = new DesktopActionCardState();
  private readonly team: DesktopTeamState = new DesktopTeamState();
  private inheritedSequence: number = -1;
  readonly feedback: DesktopFeedback;
  private modelCatalog?: DesktopModelCatalog;
  private modelRequest?: Promise<DesktopModelCatalogResult>;
  private modelError: ResourceStr = '';
  private modelsLoading: boolean = false;
  private model?: ModelSelection;
  private modelSequence: number = -1;
  private readonly stopModelCatalogWatch: () => void;
  private error: string = '';
  private loading: boolean = false;
  private pageLoading: boolean = false;
  private hasEarlier: boolean = false;
  private wasPartialHistory: boolean = false;
  private historyError: string = '';
  private latestRecord: number = -1;
  private readonly historyGaps: DesktopHistoryGap[] = [];
  private historyGapTask?: Promise<void>;
  private historyGapFollowVersion: number = -1;
  private readonly retryHistoryRepair = (): void => {
    if (this.clearFailedHistoryGaps()) { this.publish(); }
    this.repairHistoryGaps(this.generation);
  };
  private cursor: number = -1;
  private followCursor: number = -1;
  private earliest: number = -1;
  private running: boolean = false;
  private runningPaused: boolean = false;
  private streamPresentationTimer: number = -1;
  private continuationSequence: number = -1;
  private continuationAsOf: number = -1;
  private nextStepHuman: boolean = false;
  private nextStepAsOf: number = -1;
  private nextStepSteering: DesktopSubmissionEcho[] = [];
  private historyLoaded: boolean = false;
  private timeline?: DesktopTimelineSource;
  private timelineSequence: number = -2;
  private timelineTree?: DesktopTimelineTree;
  private timelineLinkLost: boolean = false;
  private stopProjectionStream?: () => void;
  private projectionRetryTimer: number = -1;
  private projectionRetries: number = 0;
  private projectionWatchVersion: number = 0;
  private timelineCommandOpen: number = 0;
  private receivedTurn: number = 0;
  private waitingForInput: boolean = false;
  private assistantAttempt?: DesktopAssistantAttempt;
  private retainedAssistantAttempt?: DesktopAssistantAttempt;
  private liveAssistantOwner: string = '';
  private liveAssistantLastBlock: number = -1;
  private readonly liveAssistantBlocks = new Map<number, DesktopAssistantBlockState>();
  private liveAssistantDirty: boolean = false;
  private liveAssistantView?: DesktopLiveAssistantAttempt;
  private liveAssistantCommit?: DesktopLiveAssistantCommit;
  /** 流式每 tick 只重算变化的 live block：未变块复用上次文本，增长块走增量 action-card 扫描。 */
  private readonly liveAssistantTextCache = new Map<number, DesktopLiveAssistantTextCache>();
  private readonly liveActionCardFilters = new Map<number, DesktopActionCardFenceFilter>();
  private readonly partialActionCardFilter: DesktopActionCardFenceFilter = new DesktopActionCardFenceFilter();
  private readonly pendingAssistantSettlements = new Map<number, Object>();
  private readonly publishedAssistantSettlements = new Map<number, string>();
  private partial: string = '';
  private preparingTool: string = '';
  private permissions: DesktopPermissionOption[] = [];
  private permission: string = '';
  private permissionSequence: number = -1;
  private permissionCatalogVersion: number = 0;
  private permissionCatalogLoading: boolean = false;
  private permissionCatalogError: string = '';
  private loadPermissionCatalog?: () => void;
  private permissionsRequested: boolean = false;
  private permissionSettingGeneration: number = -1;
  private readonly pendingRequests: Map<string, DraftRequest> = new Map<string, DraftRequest>();
  private readonly observeWorkingDirectory: boolean;

  constructor(connection: Connection, listener: (snapshot: DesktopConversationSnapshot) => void,
    refreshSessions: () => void, interactions: DesktopInteractions, host: DesktopHostActions,
    cordis?: DesktopCordisRuntime,
    onLiveTurnEnd: (sessionId: string, frame: Object) => void = (_sessionId: string, _frame: Object): void => {},
    observeWorkingDirectory: boolean = false) {
    this.connection = connection;
    this.host = host;
    this.cordis = cordis;
    this.interactions = interactions;
    this.listener = listener;
    this.refreshSessions = refreshSessions;
    this.onLiveTurnEnd = onLiveTurnEnd;
    this.observeWorkingDirectory = observeWorkingDirectory;
    this.feedback = new DesktopFeedback(host, (): void => this.publish());
    this.stopModelCatalogWatch = host.watchModelCatalog((): void => {
      if (this.sessionId && !this.closed) { this.loadModels(); }
    });
  }

  async loadModels(refresh: boolean = false): Promise<void> {
    if (this.closed) { return; }
    const request = this.host.modelCatalog(refresh);
    if (request === this.modelRequest) { return; }
    const notify = refresh || this.modelRequest !== undefined;
    this.modelRequest = request;
    this.modelsLoading = true;
    this.modelError = '';
    if (notify) { this.publish(); }
    const response = await request;
    if (this.closed || this.modelRequest !== request) { return; }
    this.modelsLoading = false;
    this.modelError = response.problem;
    if (response.catalog !== undefined) { this.modelCatalog = response.catalog; }
    this.publish();
  }

  workingDirectoryFor(sessionId: string): string | undefined {
    return this.sessionId === sessionId ? this.sessionDirectory.value() : undefined;
  }

  prepareOpeningFollow(sessionId: string): (() => void) | undefined {
    const auth = this.connection.getAuthenticatedReadGeneration();
    if (this.closed || this.sessionId || !sessionId || this.preparedFollow !== undefined || auth === undefined) {
      return undefined;
    }
    const args = sessionFollowPayload(followSessionAddress(sessionId), PAGE_MESSAGES, true);
    if (args === undefined) { return undefined; }
    const pending = new DesktopPreparedFollow(sessionId, auth);
    if (!pending.start(this.connection, args)) { return undefined; }
    this.preparedFollow = pending;
    return pending.discard;
  }

  discardPreparedFollow(): void {
    const pending = this.preparedFollow;
    this.preparedFollow = undefined;
    pending?.discard();
  }

  open(sessionId: string, subagent?: DesktopSubagentEntry, preparedOwner?: () => void): void {
    if (this.closed || sessionId === this.sessionId) {
      this.discardPreparedFollow();
      return;
    }
    const pending = this.preparedFollow;
    const prepared = subagent === undefined && pending !== undefined && pending.sessionId === sessionId &&
      pending.discard === preparedOwner ? pending : undefined;
    this.preparedFollow = undefined;
    if (prepared === undefined) { pending?.discard(); }
    const generation = ++this.generation;
    this.loadPermissionCatalog = (): void => {
      if (this.current(generation) && this.permission) { this.loadPermissions(true); }
    };
    this.readApprovalCommand = (callId: string): string | undefined =>
      this.current(generation) ? this.toolLog.approvalCommand(callId) : undefined;
    this.questionHistory.clear();
    this.questionHistory.select(sessionId);
    this.readQuestionHistory = (callId: string): DesktopQuestionHistoryRow | undefined =>
      this.current(generation) ? this.questionHistory.detail(callId) : undefined;
    this.stopWatching();
    this.sessionId = sessionId;
    this.sessionDirectory.clear();
    this.composerProjection.clear();
    this.subagent = subagent;
    this.subagents = [];
    this.subagentCatalogSequence = -1;
    this.feedback.select(sessionId);
    this.actionCards.clear();
    this.team.clear();
    this.interactions.select(sessionId);
    this.transcript = [];
    this.turnOutline = [];
    this.turnOutlineSequence = -1;
    this.chatUsage.clear();
    this.transcriptTimeline.clear();
    this.transcriptNotices.clear();
    this.compactions.clear();
    this.contextMessages.clear();
    this.latestTurn = 0;
    this.latestTurnEvent = -1;
    this.trajectory.clear();
    this.recallLabels.clear();
    this.turnArtifacts.clear();
    this.toolLog.clear();
    this.commandRecords.clear();
    this.replyTimeline.clear();
    this.workflows.clear();
    this.inheritedSequence = -1;
    this.commandVersion++;
    this.commands = undefined;
    this.commandTask = undefined;
    this.commandError = '';
    this.skills = undefined;
    this.skillsTask = undefined;
    this.skillError = false;
    this.planMode = undefined;
    this.planAsOf = -1;
    this.goals.reset();
    this.queue.reset();
    this.imageBytesLimit = undefined;
    this.model = undefined;
    this.modelSequence = -1;
    this.permission = '';
    this.permissionSequence = -1;
    this.cursor = -1;
    this.followCursor = -1;
    this.earliest = -1;
    this.hasEarlier = false;
    this.wasPartialHistory = false;
    this.historyError = '';
    this.latestRecord = -1;
    this.historyGaps.length = 0;
    this.historyGapTask = undefined;
    this.historyGapFollowVersion = -1;
    this.loading = sessionId.length > 0;
    this.pageLoading = false;
    this.latestPageLoading = false;
    this.fullProjectionCursor = -1;
    this.error = '';
    this.running = false;
    this.runningPaused = false;
    this.continuationSequence = -1;
    this.continuationAsOf = -1;
    this.nextStepHuman = false;
    this.nextStepAsOf = -1;
    this.nextStepSteering = [];
    this.historyLoaded = false;
    this.timeline = undefined;
    this.timelineTree = undefined;
    this.timelineLinkLost = false;
    this.projectionRetries = 0;
    this.timelineSequence = -2;
    this.timelineCommandOpen = 0;
    this.receivedTurn = 0;
    this.waitingForInput = false;
    this.clearAssistantAttempt();
    this.liveAssistantCommit = undefined;
    this.publishedAssistantSettlements.clear();
    // R23-5：换会话/重开时丢弃发布缓存，保证首帧按新会话完整发布（与旧行为一致，必通知一次）。
    this.publishedSnapshot = undefined;
    this.queueCacheRows = undefined;
    this.queueCacheEchoes = undefined;
    this.queueCacheSending = undefined;
    this.queueCache = undefined;
    this.steeringCachePending = undefined;
    this.steeringCacheEchoes = undefined;
    this.steeringCache = undefined;
    this.publish();
    if (sessionId.length === 0) {
      return;
    }
    if (prepared !== undefined && !this.current(generation)) { prepared.discard(); return; }
    this.openFollow(generation, prepared);
    this.loadModels();
    this.pollState(generation);
  }

  reconnect(): void {
    this.invalidatePermissions();
    if (!this.closed && this.sessionId && this.stopFollow === undefined) {
      this.openFollow(this.generation);
    }
    if (!this.closed && this.sessionId && this.stopProjectionStream === undefined) {
      this.retryTimeline();
    }
    if (!this.closed && this.sessionId && this.hostHome !== this.connection.getHostHome()) { this.publish(); }
  }

  private openFollow(generation: number, prepared?: DesktopPreparedFollow): void {
    this.openingHistoryPending = true;
    this.openingProjectionPending = true;
    this.openingWindow = undefined;
    const args = sessionFollowPayload(this.address(), PAGE_MESSAGES, true);
    if (args !== undefined) {
      this.waitingForFollowSnapshot = true;
      const version = ++this.followVersion;
      const sink: StreamSink = {
        onItem: (frame: Object): void => {
          if (version === this.followVersion && version !== this.assistantRecoveryVersion && this.current(generation)) {
            this.onFrame(frame);
          }
        },
        onError: (): void => { if (version === this.followVersion) { this.followEnded(generation); } },
        onEnd: (): void => { if (version === this.followVersion) { this.followEnded(generation); } }
      };
      this.stopFollow = prepared?.adopt(this.connection.getAuthenticatedReadGeneration(), sink) ??
        this.connection.openStream(SESSION_FOLLOW_ENDPOINT, args, sink);
    } else {
      prepared?.discard();
    }
    if (this.stopFollow === undefined) {
      this.waitingForFollowSnapshot = false;
      this.readOpeningFallback(generation);
    } else if (this.waitingForFollowSnapshot) {
      this.openingTimer = setTimeout((): void => {
        this.openingTimer = -1;
        this.readOpeningFallback(generation);
      }, FOLLOW_OPENING_GRACE_MS);
    }
  }

  private clearOpeningTimer(): void {
    clearTimeout(this.openingTimer);
    this.openingTimer = -1;
  }

  private readOpeningFallback(generation: number): void {
    if (!this.current(generation) || this.openingTimer >= 0) { return; }
    if (this.openingHistoryPending && !this.pageLoading) {
      this.openingHistoryPending = false;
      this.loadPage(generation, false);
    }
    if (this.openingProjectionPending) {
      this.openingProjectionPending = false;
      this.loadSelection(generation);
    }
  }

  private address(): Object {
    const child = this.subagent;
    return child === undefined ? followSessionAddress(this.sessionId) : followSubagentAddress(child.parentId, child.id, child.mode);
  }

  close(): void {
    this.closed = true;
    this.discardPreparedFollow();
    this.stopModelCatalogWatch();
    this.feedback.select('');
    this.stopWatching();
    this.sessionDirectory.clear();
    this.composerProjection.clear();
    this.pendingRequests.clear();
    this.echoes.clear();
    this.pendingPromptSubmissions.clear();
  }

  loadEarlier(): void {
    if (this.hasEarlier && !this.pageLoading) {
      this.loadPage(this.generation, true);
    }
  }

  private async loadEarlierThrough(sequence: number, requested: () => boolean): Promise<boolean> {
    const generation = this.generation;
    if (sequence < 0 || !this.current(generation) || !requested()) { return false; }
    const gap = this.historyGaps.find((range: DesktopHistoryGap): boolean => sequence >= range.first && sequence < range.before);
    if (gap !== undefined) {
      this.retryHistoryRepair();
      await this.historyGapTask;
      if (!this.current(generation) || (this.historyGaps.includes(gap) && sequence < gap.before)) { return false; }
    }
    while (this.current(generation) && requested() && this.hasEarlier && !this.pageLoading && this.earliest > sequence) {
      const before = this.earliest;
      await this.loadPage(generation, true);
      if (this.earliest >= before) { break; }
    }
    return this.current(generation) && requested() && this.earliest >= 0 && this.earliest <= sequence;
  }

  async upload(sessionId: string, name: string, data: ArrayBuffer,
    mediaType: string, addressedChild?: DesktopSubagentEntry): Promise<DesktopDraftAttachment | string> {
    const current = sessionId === this.sessionId;
    const child = current ? this.subagent : addressedChild;
    if (child?.id === sessionId) {
      if (child.mode !== 'continuable' || (current && !this.historyLoaded)) {
        return this.text($r('app.string.desktop_chat_r14_readonly_subagent'));
      }
      if (!desktopImageMime(mediaType)) { return this.text($r('app.string.desktop_chat_r14_subagent_image_only')); }
      const id = 'child-image-' + randomUuid();
      const base64 = await new util.Base64Helper().encodeToString(new Uint8Array(data));
      return { receiptId: id, name: name, bytes: data.byteLength, mediaType: mediaType,
        picture: { id: id, name: name, bytes: data.byteLength, image: true,
          draftImageSource: `data:${mediaType};base64,${base64}` } };
    }
    if (desktopImageMime(mediaType)) {
      const response = await this.connection.uploadSessionImage(sessionId, data, mediaType, name);
      if (!response.ok) { return this.failure(response, this.text($r('app.string.desktop_chat_r14_image_upload_failed'))); }
      const receiptId = getString(response.value, 'receiptId') ?? '';
      const row = desktopMediaAttachment(getRecord(response.value, 'image'), true);
      if (!receiptId || row === undefined) { return this.text($r('app.string.desktop_chat_r14_image_receipt_invalid')); }
      return { receiptId: receiptId, name: row.name, bytes: row.bytes, mediaType: mediaType, picture: row };
    }
    const base64 = await new util.Base64Helper().encodeToString(new Uint8Array(data));
    const args = fileUploadPayload(sessionId, base64, name);
    const result = args === undefined ? undefined : await this.connection.call(fileUploadEndpoint(), args);
    if (!result?.ok) {
      return this.failure(result, this.text($r('app.string.desktop_chat_r14_attachment_upload_failed')));
    }
    const file = projectFileUpload(result.value);
    if (file === undefined) {
      return this.text($r('app.string.desktop_chat_r14_attachment_receipt_invalid'));
    }
    const attachment: DesktopDraftAttachment = {
      receiptId: file.receiptId, name: file.file.name || name, bytes: file.file.bytes || data.byteLength, mediaType: mediaType
    };
    return attachment;
  }

  imageLimit(sessionId: string): number | undefined {
    return this.sessionId === sessionId ? this.imageBytesLimit : undefined;
  }

  private readImageLimit(values?: Object): void {
    const limits = getRecord(values, 'imageLimits');
    const individual = getNumber(limits, 'maxImageBytes');
    const combined = getNumber(limits, 'maxMessageImageBytes');
    if (individual !== undefined && combined !== undefined && individual > 0 && combined > 0) {
      this.imageBytesLimit = Math.min(individual, combined);
    }
  }

  async send(sessionId: string, text: string, attachments: DesktopDraftAttachment[],
    onExport: (sessionId: string) => Promise<string>, onFeedback: (sessionId: string) => Promise<string>,
    alternateDelivery: boolean): Promise<string> {
    if (sessionId !== this.sessionId) { return this.text($r('app.string.desktop_chat_r14_session_switched')); }
    const child = this.subagent;
    if (child !== undefined && (child.mode !== 'continuable' || !this.historyLoaded)) {
      return this.text($r('app.string.desktop_chat_r14_readonly_subagent'));
    }
    const invocation = commandInvocation(text);
    if (invocation !== undefined) {
      const commands = await this.loadCommands(sessionId);
      if (commands === undefined) {
        return this.commandError || this.text($r('app.string.desktop_chat_r14_commands_unavailable'));
      }
      const command = resolveDesktopCommand(commands, invocation.token);
      if (command !== undefined && (command.hint !== undefined || !invocation.suffix)) {
        if (attachments.length > 0 && !command.attachments) {
          return this.textWith($r('app.string.desktop_chat_r14_command_no_attachments'), invocation.token);
        }
        if (command.kind === 'feedback' && !invocation.suffix) { return onFeedback(sessionId); }
        const result = await this.executeCommand(sessionId, '/' + command.name + invocation.suffix, attachments);
        if (result === '' && command.kind === 'export' && !invocation.suffix) {
          return onExport(sessionId);
        }
        return result;
      }
    }
    const ids = attachments.map((file: DesktopDraftAttachment): string => file.receiptId);
    const busy = sessionId === this.sessionId && this.running;
    const mode = busy && (this.busyEnterSteers !== alternateDelivery) ? PromptMode.STEER : PromptMode.QUEUE;
    const signature = JSON.stringify([mode, text, ...ids]);
    const parts: PromptContentPart[] = [];
    for (const file of attachments) {
      if (child === undefined) {
        parts.push(filePart(file.receiptId));
      } else {
        const prefix = `data:${file.mediaType};base64,`;
        const source = file.picture?.draftImageSource;
        if (!source?.startsWith(prefix) || source.length <= prefix.length) {
          return this.text($r('app.string.desktop_chat_r14_subagent_image_unreadable'));
        }
        parts.push(imagePart(file.mediaType, source.slice(prefix.length), file.name));
      }
    }
    if (text.trim().length > 0) {
      parts.unshift(textPart(text));
    }
    let request = this.pendingRequests.get(sessionId);
    if (request === undefined || request.signature !== signature) {
      request = { signature: signature, id: 'req-' + randomUuid() };
      this.pendingRequests.set(sessionId, request);
    }
    const args = promptPayload(request.id, sessionId, mode, parts, '');
    if (args === undefined && child === undefined) {
      return this.failure(undefined, this.text($r('app.string.desktop_chat_r14_send_unconfirmed')));
    }
    const requestId = request.id;
    this.pendingPromptSubmissions.set(sessionId, requestId);
    const files = attachments.map((attachment: DesktopDraftAttachment): DesktopMediaAttachment =>
      attachment.picture ?? { id: attachment.receiptId, name: attachment.name, bytes: attachment.bytes, image: false });
    if (!busy || mode === PromptMode.STEER) {
      const message = makeItem('submit-' + requestId, TrajectoryKind.MESSAGE, Date.now());
      message.speaker = Speaker.USER;
      message.body = text;
      this.echoes.begin({ sessionId: sessionId, requestId: requestId,
        placement: busy ? 'steering' : 'transcript', message: message, attachments: files });
    }
    const generation = this.generation;
    if (busy && mode === PromptMode.QUEUE) {
      this.sending.set(sessionId, { id: requestId, requestId: requestId, text: text, preview: desktopQueuedPromptPreview(text),
        editable: false, attachments: files, sending: true });
    }
    this.publish();
    if (child !== undefined) {
      let accepted = false;
      try {
        const result = await this.host.call('subagents/prompt', {
          'childSessionId': child.id, 'requestId': requestId, 'delivery': mode, 'content': parts
        });
        if (!result.ok || !getString(result.value, 'messageId')) {
          return this.failure(result, this.text($r('app.string.desktop_chat_r14_send_unconfirmed')));
        }
        accepted = true;
        this.pendingRequests.delete(sessionId);
        if (this.current(generation) && !this.sending.has(sessionId)) { this.loadSelection(generation); }
        return '';
      } finally {
        this.settleSubmission(sessionId, requestId, accepted);
        await this.finishQueuedSubmission(sessionId, requestId, generation, accepted);
      }
    }
    let response: RpcResult | undefined;
    let accepted = false;
    try {
      response = args === undefined ? undefined : await this.connection.call(SESSION_PROMPT_ENDPOINT, args);
      accepted = response?.ok === true && projectSessionPrompt(response.value).accepted;
    } finally {
      this.settleSubmission(sessionId, requestId, accepted);
      await this.finishQueuedSubmission(sessionId, requestId, generation, accepted);
    }
    if (accepted) {
      this.pendingRequests.delete(sessionId);
      return '';
    }
    return this.failure(response, this.text($r('app.string.desktop_chat_r14_send_unconfirmed')));
  }

  private async finishQueuedSubmission(sessionId: string, requestId: string, generation: number,
    accepted: boolean): Promise<void> {
    if (this.sending.get(sessionId)?.requestId !== requestId) { return; }
    try {
      if (accepted && this.current(generation) &&
        !this.queue.rows.some((row: DesktopQueuedPrompt): boolean => row.requestId === requestId)) {
        await this.loadSelection(generation);
      }
    } finally {
      if (this.sending.get(sessionId)?.requestId === requestId) {
        this.sending.delete(sessionId);
        if (this.sessionId === sessionId) { this.publish(); }
      }
    }
  }

  private settleSubmission(sessionId: string, requestId: string, accepted: boolean): void {
    const sending = this.pendingPromptSubmissions.get(sessionId) === requestId;
    if (sending) { this.pendingPromptSubmissions.delete(sessionId); }
    const changed = accepted ? this.echoes.accept(requestId) : this.echoes.retire(requestId);
    if ((sending || changed) && sessionId === this.sessionId && !this.closed) { this.publish(); }
  }

  async updateQueue(sessionId: string, itemId: string, action: QueueActionBody): Promise<string> {
    if (this.sessionId !== sessionId || !this.queue.rows.some((row: DesktopQueuedPrompt): boolean => row.id === itemId)) {
      return this.text($r('app.string.desktop_chat_r14_queue_left'));
    }
    const generation = this.generation;
    const args = sessionUpdateQueuePayload(sessionId, itemId, action);
    const response = args === undefined ? undefined : await this.connection.call(SESSION_UPDATE_QUEUE_ENDPOINT, args);
    if (this.current(generation)) { await this.loadSelection(generation); }
    return response?.ok && getBoolean(response.value, 'accepted') === true ? '' :
      this.failure(response, this.text($r('app.string.desktop_chat_r14_queue_update_failed')));
  }

  async steerQueue(sessionId: string): Promise<string> {
    if (sessionId !== this.sessionId || !this.running) { return ''; }
    const generation = this.generation;
    const queued = this.queue.rows;
    for (const row of queued) {
      const args = sessionUpdateQueuePayload(sessionId, row.id, queueSteerAction());
      const response = args === undefined ? undefined : await this.connection.call(SESSION_UPDATE_QUEUE_ENDPOINT, args);
      if (!this.current(generation)) { return ''; }
      if (!response?.ok || getBoolean(response.value, 'accepted') !== true) {
        await this.loadSelection(generation);
        const code = response?.error?.code;
        return code === 'session/steer-unavailable' || code === 'session/queue-item-not-found' ?
          '' : this.failure(response, this.text($r('app.string.desktop_chat_r14_steer_failed')));
      }
    }
    if (queued.length > 0) { await this.loadSelection(generation); }
    return '';
  }

  setPreferences(steers: boolean, compactUsage: boolean, transcriptPolicy: DesktopTranscriptPolicy,
    stopSequenceMs: number): void {
    const previous = this.transcriptPolicy;
    if (this.busyEnterSteers === steers && this.compactUsage === compactUsage && this.stopSequenceMs === stopSequenceMs &&
      previous.displayMode === transcriptPolicy.displayMode && previous.collapseTiming === transcriptPolicy.collapseTiming &&
      previous.foldedReplies === transcriptPolicy.foldedReplies) { return; }
    this.busyEnterSteers = steers;
    this.compactUsage = compactUsage;
    this.stopSequenceMs = stopSequenceMs;
    this.transcriptPolicy = transcriptPolicy;
    this.publish();
  }

  async exitPlanMode(sessionId: string): Promise<string> {
    if (this.closed || this.sessionId !== sessionId || this.planMode !== true ||
      (this.subagent !== undefined && (this.subagent.mode !== 'continuable' || !this.historyLoaded))) { return ''; }
    return this.executeCommand(sessionId, '/plan off', []);
  }

  async setTeamMode(sessionId: string, enabled: boolean): Promise<string> {
    if (!sessionId || sessionId !== this.sessionId || this.subagent !== undefined || this.team.view === undefined ||
      !this.team.modelReady || this.closed) { return this.text($r('app.string.desktop_chat_r14_team_unavailable')); }
    const generation = this.generation;
    const result = await this.host.call('agentTeams/setEnabled', { 'agentId': sessionId, 'enabled': enabled });
    if (this.current(generation)) { await this.loadSelection(generation); }
    return result.ok ? '' : this.failure(result, this.text($r('app.string.desktop_chat_r14_team_unconfirmed')));
  }

  async mutateGoal(sessionId: string, action: DesktopGoalAction, expected: DesktopGoalRef,
    objective: string): Promise<string> {
    const goal = this.goals.goal;
    if (sessionId !== this.sessionId || goal?.id !== expected.id || goal.revision !== expected.revision) {
      return this.text($r('app.string.desktop_chat_r14_goal_stale'));
    }
    const ref: Record<string, Object> = { 'id': expected.id, 'revision': expected.revision };
    const body: Record<string, Object> = { 'agentId': sessionId, 'ref': ref };
    if (action === DesktopGoalAction.EDIT) {
      const changes: Record<string, Object> = { 'objective': objective.trim() };
      body['request'] = changes;
    }
    const endpoint = `goals/${action}`;
    const args = argsFor(endpoint, body);
    const generation = this.generation;
    const result = args === undefined ? undefined : await this.connection.call(endpoint, args);
    if (this.current(generation)) { await this.loadSelection(generation); }
    return result?.ok ? '' : this.failure(result, this.text($r('app.string.desktop_chat_r14_goal_unconfirmed')));
  }

  observeGoalActivation(frame: Object): void {
    if (this.goals.observeEvent(frame, this.sessionId)) { this.publish(); }
  }

  async readGoalActivation(): Promise<void> {
    const goal = this.goals.goal;
    if (this.closed || goal?.phase !== 'active') { return; }
    const body: Record<string, Object> = { 'agentId': this.sessionId };
    const args = argsFor('goals/get', body);
    if (args === undefined) { return; }
    const version = this.goals.readVersion();
    const generation = this.generation;
    const reply = await this.connection.call('goals/get', args);
    if (reply.ok && this.current(generation) && this.goals.observeRead(version, goal, reply.value)) {
      this.publish();
    }
  }

  async runCommandChoice(sessionId: string, name: string,
    onExport: (sessionId: string) => Promise<string>): Promise<string> {
    const commands = await this.loadCommands(sessionId);
    const command = commands?.find((item: DesktopCommand): boolean => item.name === name);
    if (command === undefined) { return this.commandError || this.text($r('app.string.desktop_chat_r14_command_gone')); }
    const result = await this.executeCommand(sessionId, '/' + command.name, []);
    return result === '' && command.kind === 'export' ? onExport(sessionId) : result;
  }

  downloadLog(sessionId: string, onData: (chunk: ArrayBuffer) => void): Promise<string> {
    return this.connection.downloadSessionArchive(sessionId, onData);
  }

  readMarkdown(sessionId: string): Promise<RpcResult> {
    return this.connection.readSessionMarkdown(sessionId);
  }

  loadCommands(sessionId: string): Promise<DesktopCommand[] | undefined> {
    if (this.closed || !sessionId || sessionId !== this.sessionId) {
      return Promise.resolve(undefined);
    }
    if (this.commands !== undefined) { return Promise.resolve(this.commands); }
    if (this.commandTask !== undefined) { return this.commandTask; }
    const version = this.commandVersion;
    const task = this.fetchCommands(sessionId, version);
    this.commandTask = task;
    this.publish();
    return task;
  }

  invalidateCommands(sessionId?: string): void {
    if (sessionId !== undefined && sessionId !== this.sessionId) { return; }
    if (this.commands === undefined && this.commandTask === undefined && this.commandError.length === 0) { return; }
    this.commandVersion++;
    this.commands = undefined;
    this.commandTask = undefined;
    this.commandError = '';
    this.loadCommands(this.sessionId);
  }

  async loadSkills(sessionId: string): Promise<void> {
    if (this.closed || this.sessionId !== sessionId || this.subagent !== undefined || !this.historyLoaded ||
      this.skills !== undefined || this.skillsTask !== undefined) { return; }
    const generation = this.generation;
    const task = this.host.sessionSkills(sessionId);
    this.skillsTask = task;
    this.skillError = false;
    this.publish();
    const skills = await task;
    if (!this.current(generation) || this.skillsTask !== task) { return; }
    this.skillsTask = undefined;
    this.skills = skills;
    this.skillError = skills === undefined;
    this.publish();
  }

  invalidateSkills(sessionId?: string): void {
    if (sessionId !== undefined && sessionId !== this.sessionId) { return; }
    if (this.skills === undefined && this.skillsTask === undefined && !this.skillError) { return; }
    this.skills = undefined;
    this.skillsTask = undefined;
    this.skillError = false;
    this.loadSkills(this.sessionId);
  }

  private async fetchCommands(sessionId: string, version: number): Promise<DesktopCommand[] | undefined> {
    const args = commandsListPayload(sessionId);
    const reply = await (args === undefined ? Promise.resolve(undefined) : this.connection.call(commandsListEndpoint(), args));
    if (this.closed || this.sessionId !== sessionId || version !== this.commandVersion) {
      return undefined;
    }
    this.commandTask = undefined;
    this.commands = reply?.ok ? desktopCommandCatalog(reply.value) : undefined;
    this.commandError = this.commands === undefined ?
      this.failure(reply, this.text($r('app.string.desktop_chat_r14_commands_unavailable'))) : '';
    this.publish();
    return this.commands;
  }

  private async executeCommand(sessionId: string, line: string, files: DesktopDraftAttachment[]): Promise<string> {
    const attachments = files.map((file: DesktopDraftAttachment): PromptContentPart => filePart(file.receiptId));
    const body: Record<string, Object> = {
      'agentId': sessionId, 'line': line, 'submittedAttachments': attachments
    };
    const args = argsFor(COMMANDS_EXECUTE_ENDPOINT, body);
    const generation = this.generation;
    const response = args === undefined ? undefined : await this.connection.call(COMMANDS_EXECUTE_ENDPOINT, args);
    if (!response?.ok) {
      return this.failure(response, this.text($r('app.string.desktop_chat_r14_command_submit_failed')));
    }
    const result = getRecord(response.value, 'result');
    if (getString(result, 'kind') !== 'success') {
      return getString(result, 'text') || this.text($r('app.string.desktop_chat_r14_command_rejected'));
    }
    if (this.current(generation) && this.sessionId === sessionId) {
      await this.loadSelection(generation);
      if (commandInvocation(line)?.token === 'timeline' && this.current(generation) && this.sessionId === sessionId) {
        this.timelineCommandOpen++;
        this.publish();
      }
    }
    return '';
  }

  async cancel(sessionId: string): Promise<string> {
    if (this.closed || sessionId !== this.sessionId) { return this.text($r('app.string.desktop_chat_r14_session_switched')); }
    const child = this.subagent;
    if (child !== undefined) {
      if (child.mode !== 'continuable' || !this.historyLoaded) {
        return this.text($r('app.string.desktop_chat_r14_readonly_subagent'));
      }
      const result = await this.host.call('subagents/interruptByUser', { 'childSessionId': child.id });
      return result.ok && getBoolean(result.value, 'accepted') === true ? '' :
        this.failure(result, this.text($r('app.string.desktop_chat_r14_stop_unconfirmed')));
    }
    const args = sessionCancelPayload(sessionId);
    const response = args === undefined ? undefined : await this.connection.call(SESSION_CANCEL_ENDPOINT, args);
    return response?.ok && getBoolean(response.value, 'accepted') === true ? '' :
      this.failure(response, this.text($r('app.string.desktop_chat_r14_stop_unconfirmed')));
  }

  private canContinue(): boolean {
    return !this.running && this.historyLoaded && this.subagent === undefined && this.continuationSequence >= 0 &&
      this.queue.rows.length === 0 && !this.nextStepHuman && this.echoes.forSession(this.sessionId).length === 0;
  }

  async continueGeneration(sessionId: string, sequence: number): Promise<string> {
    if (this.closed || sessionId !== this.sessionId || sequence !== this.continuationSequence || !this.canContinue()) {
      return this.text($r('app.string.desktop_chat_r14_continue_unavailable'));
    }
    const generation = this.generation;
    const signature = 'continue:' + sequence;
    let request = this.pendingRequests.get(sessionId);
    if (request?.signature !== signature) {
      request = { signature: signature, id: 'req-' + randomUuid() };
      this.pendingRequests.set(sessionId, request);
    }
    const args = promptPayload(request.id, sessionId, PromptMode.QUEUE, [], '');
    const response = args === undefined ? undefined : await this.connection.call(SESSION_PROMPT_ENDPOINT, args);
    if (response?.ok !== true || !projectSessionPrompt(response.value).accepted) {
      return this.failure(response, this.text($r('app.string.desktop_chat_r14_continue_unconfirmed')));
    }
    this.pendingRequests.delete(sessionId);
    if (this.current(generation) && this.continuationSequence === sequence) {
      this.continuationSequence = -1;
      this.publish();
    }
    return '';
  }

  async selectModel(sessionId: string, selection: ModelSelection): Promise<string> {
    if (!sessionId || this.sessionId !== sessionId || this.closed) {
      return this.text($r('app.string.desktop_chat_r14_action_unavailable'));
    }
    const generation = this.generation;
    const modelSequence = this.modelSequence;
    const request: Record<string, Object> = {
      'sessionId': sessionId, 'provider': selection.provider, 'model': selection.modelId
    };
    if (selection.effort.length > 0) {
      request['reasoningEffort'] = selection.effort;
    }
    const args = argsFor(SESSION_SELECT_MODEL_ENDPOINT, request);
    const response = args === undefined ? undefined : await this.connection.call(SESSION_SELECT_MODEL_ENDPOINT, args);
    if (!response?.ok) {
      return this.failure(response, this.text($r('app.string.desktop_chat_r14_model_switch_failed')));
    }
    if (this.current(generation) && this.modelSequence === modelSequence) {
      this.model = this.readModel(getRecord(response.value, 'selected')) ?? selection;
      this.publish();
    }
    return '';
  }

  private failure(response: RpcResult | undefined, fallback: string): string {
    return response?.error?.message || fallback;
  }

  private text(key: Resource): string {
    return desktopChatText(key);
  }

  private textWith(key: Resource, argument: string): string {
    return this.text(key).replace('%1$s', argument);
  }

  private current(generation: number): boolean {
    return !this.closed && generation === this.generation;
  }

  private stopWatching(): void {
    this.stopSessionProjectionWatch();
    this.stopFollow?.();
    this.stopFollow = undefined;
    this.clearOpeningTimer();
    this.openingHistoryPending = false;
    this.openingProjectionPending = false;
    this.waitingForFollowSnapshot = false;
    this.openingWindow = undefined;
    clearTimeout(this.streamPresentationTimer);
    this.streamPresentationTimer = -1;
    if (this.timer !== -1) {
      clearTimeout(this.timer);
      this.timer = -1;
    }
  }

  private followEnded(generation: number): void {
    if (this.current(generation)) {
      this.stopFollow = undefined;
      this.waitingForFollowSnapshot = false;
      this.clearOpeningTimer();
      if (!this.latestPageLoading) { this.openingWindow = undefined; }
      this.clearAssistantAttempt(false);
      this.runningPaused = true;
      this.readOpeningFallback(generation);
      this.publish();
    }
  }

  private async loadPage(generation: number, earlier: boolean): Promise<void> {
    if (!this.current(generation) || this.pageLoading) { return; }
    this.pageLoading = true;
    this.latestPageLoading = !earlier;
    if (earlier) {
      this.historyError = '';
      this.publish();
    }
    const request: Record<string, Object> = {
      'address': this.address(), 'maxMessages': PAGE_MESSAGES
    };
    if (earlier && this.earliest >= 0) {
      request['beforeSeq'] = this.earliest;
    }
    const args = argsFor(SESSION_PAGE_ENDPOINT, request);
    const result = args === undefined ? undefined : await this.connection.call(SESSION_PAGE_ENDPOINT, args);
    if (!this.current(generation)) {
      return;
    }
    this.pageLoading = false;
    this.latestPageLoading = false;
    if (result?.ok) {
      const page: SessionPageValue = projectSessionPage(result.value);
      this.historyLoaded = true;
      const cursor = getNumber(result.value, 'cursor') ?? -1;
      if (earlier || cursor >= this.cursor) {
        if (!earlier && this.stopFollow === undefined && (this.partial || this.liveAssistantBlocks.size > 0) &&
          page.records.some((record: Object): boolean => {
          const event = getRecord(record, 'event');
          const type = getString(event, 'type');
          return (getNumber(event, 'seq') ?? -1) > this.cursor &&
            (type === EVENT_ASSISTANT_MESSAGE || type === 'turn/start' || type === EVENT_TURN_END);
        })) {
          this.clearAssistantPresentation();
        }
        if (earlier) {
          this.addRecords(page.records, true, page.hasMore);
        } else {
          this.applyLatestWindow(cursor, page.records, page.hasMore, this.waitingForFollowSnapshot);
        }
      }
      this.error = '';
    } else if (this.loading || earlier) {
      this.error = this.failure(result, this.text($r('app.string.desktop_chat_r14_history_read_failed')));
      if (earlier) { this.historyError = this.error; }
    }
    this.loading = false;
    if (!this.waitingForFollowSnapshot) { this.openingWindow = undefined; }
    this.publish();
    this.readOpeningFallback(generation);
  }

  private applyLatestWindow(cursor: number, records: Object[], hasMore: boolean, awaitingCounterpart: boolean): void {
    const prior = this.openingWindow;
    this.openingWindow = awaitingCounterpart ? { cursor: cursor, hasMore: hasMore, records: records } : undefined;
    if (prior !== undefined && prior.cursor === cursor && prior.hasMore === hasMore &&
      this.sameHistoryRecords(prior.records, records)) {
      // A submission receipt can arrive after the first copy of a record.
      for (const record of records) { this.echoes.observe(this.sessionId, getRecord(record, 'event')); }
      return;
    }
    const first = getNumber(getRecord(records[0], 'event'), 'seq') ?? -1;
    if (this.latestRecord >= 0 && first > this.latestRecord + 1) {
      this.historyGaps.push({ first: this.latestRecord + 1, before: first, failed: false });
    }
    this.latestRecord = Math.max(this.latestRecord, getNumber(getRecord(records[records.length - 1], 'event'), 'seq') ?? -1);
    const retainEarlier = this.earliest >= 0 && (first < 0 || first > this.earliest ||
      (first === this.earliest && !this.hasEarlier));
    this.addRecords(records, !this.loading, retainEarlier ? this.hasEarlier : hasMore);
    this.cursor = Math.max(this.cursor, cursor);
    this.repairHistoryGaps(this.generation);
  }

  private clearFailedHistoryGaps(): boolean {
    let changed = false;
    for (const gap of this.historyGaps) {
      if (gap.failed) {
        gap.failed = false;
        changed = true;
      }
    }
    return changed;
  }

  private repairHistoryGaps(generation: number): void {
    if (this.historyGapTask !== undefined || !this.current(generation) ||
      !this.historyGaps.some((gap: DesktopHistoryGap): boolean => !gap.failed)) { return; }
    const task = this.fillHistoryGaps(generation);
    this.historyGapTask = task;
    task.then((): void => {
      if (this.historyGapTask === task) { this.historyGapTask = undefined; }
    });
  }

  private async fillHistoryGaps(generation: number): Promise<void> {
    while (this.current(generation)) {
      const gap = this.historyGaps.find((range: DesktopHistoryGap): boolean => !range.failed);
      if (gap === undefined) { return; }
      const followVersion = this.historyGapFollowVersion;
      const request: Record<string, Object> = {
        'address': this.address(), 'maxMessages': PAGE_MESSAGES, 'beforeSeq': gap.before
      };
      const args = argsFor(SESSION_PAGE_ENDPOINT, request);
      const result = args === undefined ? undefined : await this.connection.call(SESSION_PAGE_ENDPOINT, args);
      if (!this.current(generation)) { return; }
      const page = result?.ok ? this.boundedHistoryPage(result.value, gap) : undefined;
      if (page === undefined) {
        // A healthy replacement stream can arrive while the failed request is in flight.
        if (followVersion !== this.historyGapFollowVersion) { continue; }
        gap.failed = true;
      } else {
        if (this.addRecords(page.records, true, this.hasEarlier)) { this.cordis?.refresh(); }
        gap.before = page.before;
        if (gap.before === gap.first) {
          this.historyGaps.splice(this.historyGaps.indexOf(gap), 1);
        } else if (!page.hasMore) {
          gap.failed = true;
        }
      }
      this.publish();
    }
  }

  private boundedHistoryPage(value: Object | undefined, gap: DesktopHistoryGap): DesktopHistoryGapPage | undefined {
    const records = getArray(value, 'records');
    const hasMore = getBoolean(value, 'hasMore');
    if (records === undefined || hasMore === undefined) { return undefined; }
    let expected = gap.before - 1;
    let start = records.length;
    // Bounded page cursors can point past the page. Check the events themselves.
    while (start > 0 && expected >= gap.first) {
      const sequence = getNumber(getRecord(records[start - 1], 'event'), 'seq');
      if (sequence !== expected) { return undefined; }
      start--;
      expected--;
    }
    if (start === records.length) { return undefined; }
    return { records: records.slice(start), before: expected + 1, hasMore: hasMore };
  }

  private sameHistoryRecords(prior: Object[], records: Object[]): boolean {
    if (prior.length !== records.length) { return false; }
    for (let index = 0; index < records.length; index++) {
      if (prior[index] === records[index]) { continue; }
      const encoded = stringifyJson(prior[index]);
      if (encoded === undefined || encoded !== stringifyJson(records[index])) { return false; }
    }
    return true;
  }

  /** 上一轮投影的 artifacts 快照不可变，files/applied 元素按引用比较（含 callId 变化），用于确认原位变更后是否需要新对象触发面板重载。 */
  private sameDesktopArtifacts(previous: DesktopTurnArtifacts, current: DesktopTurnArtifacts): boolean {
    if (previous.turn !== current.turn || previous.closeSequence !== current.closeSequence ||
      previous.changeSequence !== current.changeSequence || previous.files.length !== current.files.length ||
      previous.applied.length !== current.applied.length || previous.writes.size !== current.writes.size) {
      return false;
    }
    for (let index = 0; index < current.files.length; index++) {
      if (previous.files[index] !== current.files[index]) { return false; }
    }
    for (let index = 0; index < current.applied.length; index++) {
      if (previous.applied[index] !== current.applied[index]) { return false; }
    }
    let sameWrites = true;
    previous.writes.forEach((value: string, key: string): void => {
      if (current.writes.get(key) !== value) { sameWrites = false; }
    });
    return sameWrites;
  }

  private snapshotDesktopArtifacts(row: DesktopTurnArtifacts): DesktopTurnArtifacts {
    const writes: Map<string, string> = new Map<string, string>();
    row.writes.forEach((value: string, key: string): void => { writes.set(key, value); });
    return { turn: row.turn, closeSequence: row.closeSequence, changeSequence: row.changeSequence,
      files: row.files.slice(), applied: row.applied.slice(), writes: writes };
  }

  private addRecords(records: Object[], merge: boolean, hasEarlier: boolean): boolean {
    const result: Map<string, DesktopTranscriptItem> = new Map<string, DesktopTranscriptItem>();
    const previousArtifactItems: Map<number, DesktopTranscriptItem> = new Map<number, DesktopTranscriptItem>();
    const artifactTurns: Set<number> = new Set<number>();
    let cordisResult = false;
    if (merge) {
      this.transcript.forEach((item: DesktopTranscriptItem): void => {
        if (item.artifacts !== undefined) { previousArtifactItems.set(item.artifacts.turn, item); return; }
        if (item.process === undefined && item.command === undefined && item.notice === undefined &&
          item.compaction === undefined && item.contextMessage === undefined && item.questionReply === undefined &&
          item.replyTail === undefined && item.workflow === undefined && item.cordis === undefined && !item.inheritedHistory) {
          result.set(item.id, item);
        }
      });
    } else {
      this.recallLabels.clear();
      this.turnArtifacts.clear();
      this.toolLog.clear();
      this.trajectory.clear();
      this.chatUsage.resetWindow();
      this.transcriptTimeline.clear();
      this.transcriptNotices.clear();
      this.compactions.clear();
      this.contextMessages.clear();
      this.questionHistory.resetRecords();
      this.commandRecords.clear();
      this.replyTimeline.clear();
      this.latestTurn = 0;
      this.latestTurnEvent = -1;
      this.workflows.clear();
      this.inheritedSequence = -1;
    }
    const firstSequence = getNumber(getRecord(records[0], 'event'), 'seq') ?? -1;
    let loadedTurn = firstSequence > this.latestTurnEvent ? this.latestTurn : 0;
    for (const record of records) {
      const seq = getNumber(getRecord(record, 'event'), 'seq') ?? -1;
      if (seq >= 0 && (this.earliest < 0 || seq < this.earliest)) {
        this.earliest = seq;
      }
      const event = getRecord(record, 'event');
      this.echoes.observe(this.sessionId, event);
      const eventType = getString(event, 'type');
      const eventTurn = getNumber(getRecord(event, 'data'), 'turn') ?? 0;
      if (eventType === 'turn/start' && eventTurn > 0) { loadedTurn = eventTurn; }
      if (eventType === EVENT_TURN_END) { loadedTurn = 0; }
      if (seq > this.latestTurnEvent) {
        this.latestTurnEvent = seq;
        this.latestTurn = loadedTurn;
      }
      this.trajectory.observe(record, eventType, seq);
      this.chatUsage.observe(record);
      this.transcriptTimeline.observe(record);
      this.transcriptNotices.observe(record);
      this.compactions.observe(record);
      if (!this.questionHistory.observe(record)) { this.contextMessages.observe(record); }
      if (eventType === EVENT_TURN_END || eventType === 'turn/start') {
        const turn = getNumber(getRecord(event, 'data'), 'turn') ?? 0;
        this.receivedTurn = Math.max(this.receivedTurn, eventType === EVENT_TURN_END ? turn : turn - 1);
      }
      const artifactsTurn = observeDesktopArtifacts(this.turnArtifacts, event);
      if (artifactsTurn > 0) { artifactTurns.add(artifactsTurn); }
      cordisResult = this.toolLog.observe(record) || cordisResult;
      observeDesktopCommand(this.commandRecords, event);
      this.replyTimeline.observe(event);
      this.workflows.observe(event);
      if (getString(event, 'type') === 'session/end-seed' && getBoolean(getRecord(event, 'data'), 'inherited') === true) {
        this.inheritedSequence = Math.max(this.inheritedSequence, seq);
      }
      const plan = desktopSubmittedPlan(event);
      if (plan !== undefined) {
        const id = 'plan:' + plan.callId;
        const previous = result.get(id);
        if (previous === undefined || plan.sequence < previous.sequence) {
          result.set(id, { id: id, sequence: plan.sequence, plan: plan });
        }
        continue;
      }
      let humanPrompt = false;
      if (eventType === 'user/message') {
        const source = getRecord(getRecord(event, 'data'), 'source');
        const kind = getString(source, 'kind');
        if (kind !== undefined && kind !== 'user') {
          const labels = desktopRecallLabels(source);
          if (seq > 0 && labels.length > 0) { this.recallLabels.set(seq - 1, labels); }
          continue;
        }
        humanPrompt = kind === 'user';
      }
      const message = projectWireRecord(record);
      const data = getRecord(event, 'data');
      const attachments = message?.speaker === Speaker.USER ?
        desktopMessageAttachments(data) : [];
      if (message !== undefined && message.kind === TrajectoryKind.MESSAGE && !message.internal && message.speaker !== Speaker.SYSTEM) {
        const assistantBlocks = eventType === EVENT_ASSISTANT_MESSAGE ? projectDesktopSettledAssistant(data) : undefined;
        const interrupted = message.speaker === Speaker.ASSISTANT && getBoolean(data, 'interrupted') === true;
        if (message.speaker === Speaker.ASSISTANT) {
          if (message.body.length > 0 || message.reasoning.length > 0) {
            this.replyTimeline.observe(event, desktopReplyCopyText(data, message.body));
          }
          message.body = desktopHideActionCardFences(message.body);
        }
        const visible = assistantBlocks === undefined ? !!message.body.trim() || !!message.reasoning || attachments.length > 0 :
          assistantBlocks.length > 0;
        if (visible || interrupted) {
          result.set(message.id, { id: message.id, sequence: seq,
            turn: eventTurn || loadedTurn || undefined, message: message, attachments: attachments, assistantBlocks: assistantBlocks,
            interrupted: interrupted,
            humanPrompt: humanPrompt,
            originalUserMessageId: humanPrompt ? getString(data, 'id') : undefined,
            userCopyText: message.speaker === Speaker.USER ? desktopUserMessageCopyText(data) : undefined });
        }
      }
    }
    this.turnArtifacts.forEach((row: DesktopTurnArtifacts): void => {
      if (row.closeSequence >= 0 && (row.files.length > 0 || row.changeSequence >= 0 || row.applied.length > 0)) {
        const id = `artifacts:${this.sessionId}:${row.turn}`;
        const previousItem = merge ? previousArtifactItems.get(row.turn) : undefined;
        if (previousItem !== undefined && !artifactTurns.has(row.turn)) {
          result.set(previousItem.id, previousItem);
          return;
        }
        const previousArtifacts = previousItem?.artifacts;
        const artifacts = previousArtifacts !== undefined && this.sameDesktopArtifacts(previousArtifacts, row) ?
          previousArtifacts : this.snapshotDesktopArtifacts(row);
        if (previousItem !== undefined && previousArtifacts === artifacts) {
          result.set(previousItem.id, previousItem);
        } else {
          result.set(id, { id: id, sequence: row.closeSequence, artifacts: artifacts });
        }
      }
    });
    const processes = this.toolLog.groups();
    this.trajectory.setProcesses(processes);
    for (const process of processes) {
      let pending: DesktopToolStep[] = [];
      for (const step of process.steps) {
        if (step.cordis === undefined) { pending.push(step); continue; }
        this.addProcess(result, process, pending);
        pending = [];
        const id = 'cordis:' + this.sessionId + ':' + step.id;
        result.set(id, { id: id, sequence: step.cordis.sequence, cordis: step.cordis });
      }
      this.addProcess(result, process, pending);
    }
    this.commandRecords.forEach((command: DesktopCommandRecord): void => {
      if (command.sequence >= 0 && command.name && !this.compactions.hasManualCheckpoint(command.id)) {
        const id = `command:${this.sessionId}:${command.id}`;
        result.set(id, { id: id, sequence: command.sequence, command: command });
      }
    });
    for (const checkpoint of this.compactions.rows()) {
      const id = `compaction:${this.sessionId}:${checkpoint.id}`;
      result.set(id, { id: id, sequence: checkpoint.sequence, compaction: checkpoint, turn: checkpoint.turn });
    }
    for (const context of this.contextMessages.rows()) {
      const id = `context:${this.sessionId}:${context.id}`;
      result.set(id, { id: id, sequence: context.sequence, contextMessage: context, turn: context.turn });
    }
    for (const reply of this.questionHistory.rows()) {
      result.set(reply.id, { id: reply.id, sequence: reply.sequence, turn: reply.turn, questionReply: reply });
    }
    const closingMessages: Map<number, number> = new Map();
    for (const replyTail of this.replyTimeline.completed()) {
      const id = `reply:${this.sessionId}:${replyTail.turn}:${replyTail.messageId}`;
      result.set(id, { id: id, sequence: replyTail.endSeq, replyTail: replyTail,
        turnUsage: this.chatUsage.turnUsage(replyTail.turn) });
      closingMessages.set(replyTail.turn, replyTail.messageSeq);
    }
    for (const notice of this.transcriptNotices.notices()) {
      const id = `notice:${this.sessionId}:${notice.id}`;
      result.set(id, { id: id, sequence: desktopTranscriptNoticeSequence(notice, closingMessages.get(notice.turn)),
        turn: notice.turn, notice: notice });
    }
    for (const workflow of this.workflows.runs()) {
      const id = 'workflow:' + workflow.id;
      result.set(id, { id: id, sequence: workflow.sequence, workflow: workflow });
    }
    if (this.inheritedSequence >= 0) {
      result.set('inherited-history', { id: 'inherited-history', sequence: this.inheritedSequence, inheritedHistory: true });
    }
    const ordered = Array.from(result.values()).sort((a: DesktopTranscriptItem, b: DesktopTranscriptItem): number =>
      a.sequence - b.sequence);
    const transcript: DesktopTranscriptItem[] = [];
    for (const current of ordered) {
      if (!mergeDesktopToolTranscriptItems(transcript[transcript.length - 1], current)) {
        current.referenceLabels = current.message?.speaker === Speaker.USER ? this.recallLabels.get(current.sequence) : undefined;
        current.fileMentions = current.turn !== undefined && current.message?.speaker === Speaker.ASSISTANT &&
          current.message.body.includes('`') ?
          this.replyTimeline.fileMentionsForClosing(current.turn, current.sequence) : undefined;
        transcript.push(current);
      }
    }
    this.transcript = transcript;
    this.hasEarlier = hasEarlier;
    this.wasPartialHistory = this.wasPartialHistory || hasEarlier;
    return cordisResult;
  }

  private addProcess(result: Map<string, DesktopTranscriptItem>, group: DesktopProcessGroup,
    steps: DesktopToolStep[]): void {
    const item = desktopToolTranscriptItem(this.sessionId, group, steps);
    if (item !== undefined) { result.set(item.id, item); }
  }

  canForkAt(endSeq: number): boolean {
    return this.replyTimeline.canFork(endSeq);
  }

  private async loadSelection(generation: number): Promise<void> {
    const followVersion = this.followVersion;
    const request: Record<string, Object> = { 'sessionId': this.sessionId };
    const args = argsFor(PROJECTIONS_ENDPOINT, request);
    let sharedProjection = false;
    let pendingProjection: Promise<RpcResult> | undefined = undefined;
    if (args !== undefined) {
      const key: string = PROJECTIONS_ENDPOINT + ':' + stringifyJson(args);
      pendingProjection = projectionInflight.get(key);
      if (pendingProjection === undefined) {
        pendingProjection = this.connection.call(PROJECTIONS_ENDPOINT, args);
        projectionInflight.set(key, pendingProjection);
        const tracked: Promise<RpcResult> = pendingProjection;
        tracked.finally((): void => {
          if (projectionInflight.get(key) === tracked) { projectionInflight.delete(key); }
        });
      } else {
        sharedProjection = true;
      }
    }
    const result = pendingProjection === undefined ? undefined : await pendingProjection;
    if (result?.ok && this.current(generation) && followVersion === this.followVersion) {
      const projectionCursor = getNumber(result.value, 'asOfSeq');
      if (projectionCursor !== undefined && projectionCursor < this.fullProjectionCursor) { return; }
      if (this.model === undefined) {
        this.readProjection(result.value);
        this.publish();
      } else {
        const values = getRecord(result.value, 'values');
        const sequence = projectionCursor ?? -1;
        if (values !== undefined) { this.fullProjectionCursor = Math.max(this.fullProjectionCursor, sequence); }
        const directoryChanged = projectionCursor !== undefined && this.sessionDirectory.observe(values, projectionCursor);
        const timelineChanged = this.readTimeline(values, sequence);
        this.watchSessionProjections(generation);
        const composerChanged = this.composerProjection.observe(values, sequence);
        const continuationChanged = this.readContinuation(values, sequence);
        const subagentsChanged = this.readSubagents(values, sequence);
        const questionsChanged = this.readQuestions(values, sequence);
        this.readImageLimit(getRecord(result.value, 'values'));
        const goalChanged = this.readGoal(result.value);
        const queueChanged = this.readQueue(result.value);
        const cardsChanged = this.actionCards.observe(getRecord(result.value, 'values'), getNumber(result.value, 'asOfSeq') ?? 0);
        const teamChanged = this.team.observe(getRecord(result.value, 'values'), getNumber(result.value, 'asOfSeq') ?? 0);
        const modelChanged = this.observeModel(getRecord(result.value, 'values'), getNumber(result.value, 'asOfSeq') ?? 0);
        const outlineChanged = this.readTurnOutline(getRecord(result.value, 'values'), getNumber(result.value, 'asOfSeq') ?? -1);
        const usageChanged = this.chatUsage.readProjection(getRecord(result.value, 'values'), getNumber(result.value, 'asOfSeq') ?? -1);
        if (this.readPlan(result.value) || goalChanged || queueChanged || questionsChanged || subagentsChanged || cardsChanged || teamChanged ||
          modelChanged || outlineChanged || usageChanged || continuationChanged || timelineChanged || directoryChanged || composerChanged) {
          this.publish();
        }
      }
    }
  }

  private async pollState(generation: number): Promise<void> {
    const request: Record<string, Object> = { 'sessionId': this.sessionId };
    const args = argsFor(STATE_ENDPOINT, request);
    const response = args === undefined ? undefined : await this.connection.call(STATE_ENDPOINT, args);
    if (!this.current(generation)) {
      return;
    }
    if (response?.ok) {
      // A mode command can leave internal messages queued while the agent is idle.
      const active = getBoolean(response.value, 'running') === true;
      const waiting = (getArray(response.value, 'pendingInput')?.length ?? 0) > 0;
      const cursor = getNumber(response.value, 'cursor') ?? -1;
      const currentState = cursor < 0 || cursor >= this.followCursor;
      const resumed = this.stopFollow === undefined && this.runningPaused;
      if (resumed) { this.runningPaused = false; }
      if (currentState && (resumed || active !== this.running || waiting !== this.waitingForInput)) {
        this.running = active;
        this.waitingForInput = waiting;
        this.publish();
      }
      if (this.stopFollow === undefined && cursor > this.cursor && !this.pageLoading) {
        this.loadPage(generation, false);
        this.loadSelection(generation);
      }
    } else if (this.stopFollow === undefined) {
      if (!this.runningPaused) {
        this.runningPaused = true;
        this.publish();
      }
      if (!this.pageLoading) { this.loadPage(generation, false); }
    }
    this.timer = setTimeout((): void => { this.pollState(generation); }, this.running ? 1200 : 3500);
  }

  private readModel(value: Object | undefined): ModelSelection | undefined {
    const provider = getString(value, 'provider') ?? '';
    const model = getString(value, 'model') ?? '';
    if (provider.length === 0 || model.length === 0) {
      return undefined;
    }
    return { provider: provider, modelId: model, effort: getString(value, 'reasoningEffort') ?? '' };
  }

  async selectPermission(sessionId: string, preset: string): Promise<string> {
    if (this.closed || sessionId !== this.sessionId || preset === this.permission ||
      this.permissionSettingGeneration === this.generation ||
      !this.permissions.some((option: DesktopPermissionOption): boolean => option.value === preset)) { return ''; }
    const generation = this.generation;
    const version = this.permissionCatalogVersion;
    const sequence = this.permissionSequence;
    const body: Record<string, Object> = { 'sessionId': sessionId, 'preset': preset };
    const args = argsFor('permissionPresets/set', body);
    if (args === undefined) {
      return this.text($r('app.string.desktop_chat_r14_permission_switch_unsupported'));
    }
    this.permissionSettingGeneration = generation;
    const result = await this.connection.call('permissionPresets/set', args).finally((): void => {
      if (this.permissionSettingGeneration === generation) { this.permissionSettingGeneration = -1; }
    });
    if (!this.current(generation) || version !== this.permissionCatalogVersion) { return ''; }
    if (!result.ok) {
      return result.error?.message ?? this.text($r('app.string.desktop_chat_r14_permission_switch_failed'));
    }
    if (sequence === this.permissionSequence) {
      this.permission = getString(result.value, 'currentValue') ?? preset;
      this.publish();
    }
    return '';
  }

  invalidatePermissions(): void {
    if (this.closed) { return; }
    this.permissionCatalogVersion++;
    this.permissionsRequested = false;
    this.permissionCatalogLoading = false;
    this.permissionCatalogError = '';
    this.permissions = [];
    if (this.sessionId.length === 0) { return; }
    if (this.permission.length > 0) { this.loadPermissions(true); }
    else { this.publish(); }
  }

  private async loadPermissions(reportPending: boolean = false): Promise<void> {
    if (this.closed || this.permissionsRequested) { return; }
    const body: Record<string, Object> = {};
    const args = argsFor('permissionPresets/catalog', body);
    if (args === undefined) {
      this.permissionCatalogError = this.text($r('app.string.desktop_chat_r14_permission_catalog_unsupported'));
      if (reportPending) { this.publish(); }
      return;
    }
    this.permissionsRequested = true;
    this.permissionCatalogLoading = true;
    this.permissionCatalogError = '';
    const version = this.permissionCatalogVersion;
    if (reportPending) { this.publish(); }
    const result = await this.connection.call('permissionPresets/catalog', args);
    if (this.closed || version !== this.permissionCatalogVersion) { return; }
    this.permissionCatalogLoading = false;
    if (!result.ok) {
      this.permissionsRequested = false;
      this.permissionCatalogError = this.failure(result, this.text($r('app.string.desktop_chat_r14_permission_catalog_failed')));
      this.publish();
      return;
    }
    const options: DesktopPermissionOption[] = [];
    for (const row of getArray(result.value, 'options') ?? []) {
      const value = getString(row, 'value') ?? '';
      if (value.length > 0) {
        options.push({ value: value, title: getString(row, 'name') ?? value, detail: getString(row, 'description') ?? '' });
      }
    }
    this.permissions = options;
    this.publish();
  }

  private observePermission(values: Object | undefined, sequence: number): boolean {
    const projection = getField(values, PROJECTION_PERMISSIONS);
    if (projection === undefined ||
      sequence < this.permissionSequence) { return false; }
    this.permissionSequence = sequence;
    const permission = getString(projection, 'currentValue') ?? '';
    const changed = permission !== this.permission;
    this.permission = permission;
    if (permission.length > 0 && !this.permissionCatalogError) { this.loadPermissions(); }
    return changed;
  }

  private readPlan(projection?: Object): boolean {
    const asOf = getNumber(projection, 'asOfSeq') ?? -1;
    if (asOf < this.planAsOf) {
      return false;
    }
    this.planAsOf = asOf;
    const mode = desktopPlanMode(projection);
    const changed = this.planMode !== mode;
    this.planMode = mode;
    return changed;
  }

  private readQuestions(values: Object | undefined, sequence: number): boolean {
    this.interactions.observeQuestions(this.sessionId, values, sequence);
    const previous = this.questionHistory.rows();
    if (!this.questionHistory.observeProjection(values, sequence)) { return false; }
    const rows = this.questionHistory.rows();
    if (rows !== previous) {
      const transcript = this.transcript.filter((item: DesktopTranscriptItem): boolean => item.questionReply === undefined);
      for (const row of rows) {
        transcript.push({ id: row.id, sequence: row.sequence, turn: row.turn, questionReply: row });
      }
      this.transcript = transcript.sort((a: DesktopTranscriptItem, b: DesktopTranscriptItem): number =>
        a.sequence - b.sequence);
    }
    return true;
  }

  private readTurnOutline(values: Object | undefined, sequence: number): boolean {
    if (this.turnOutlineSequence >= 0 && sequence <= this.turnOutlineSequence) { return false; }
    const outline = readDesktopTurnOutline(values);
    if (outline === undefined) { return false; }
    this.turnOutlineSequence = sequence;
    this.turnOutline = outline;
    return true;
  }

  private readTimeline(values: Object | undefined, sequence: number): boolean {
    if (values === undefined || !Number.isSafeInteger(sequence) || sequence <= this.timelineSequence) { return false; }
    return this.acceptTimeline(getRecord(values, 'timeline'), sequence);
  }

  private acceptTimeline(view: Object | undefined, sequence: number): boolean {
    if (sequence <= this.timelineSequence) { return false; }
    this.timelineSequence = sequence;
    if (this.timeline?.value === view) { return false; }
    this.timeline = view === undefined ? undefined : { sequence: sequence, value: view };
    this.timelineTree = readDesktopTimelineActiveTree(view);
    if (view !== undefined) { this.watchSessionProjections(this.generation); }
    return true;
  }

  async removeTimelineDraft(owner: string, id: string): Promise<boolean> {
    if (this.closed || owner !== this.sessionId || this.timelineTree?.id !== id || this.running ||
        this.sending.has(owner) || this.queue.rows.length > 0 || this.latestTurn > 0) { return false; }
    const generation = this.generation;
    const payload: Record<string, Object> = { 'action': 'remove', 'sessionId': owner, 'tree': id, 'draft': true };
    const reply = await this.host.editTimeline(payload);
    if (!this.current(generation)) { return false; }
    const ok = reply.ok && getString(reply.value, 'action') === 'remove' && getBoolean(reply.value, 'draft') === true;
    if (reply.ok) { await this.loadSelection(generation); }
    return ok;
  }

  retryTimeline(): void {
    this.stopSessionProjectionWatch();
    this.projectionRetries = 0;
    this.watchSessionProjections(this.generation);
  }

  private stopSessionProjectionWatch(): void {
    this.projectionWatchVersion++;
    const stop = this.stopProjectionStream;
    this.stopProjectionStream = undefined;
    stop?.();
    if (this.projectionRetryTimer >= 0) { clearTimeout(this.projectionRetryTimer); this.projectionRetryTimer = -1; }
  }

  private watchSessionProjections(generation: number): void {
    if (!this.sessionId || !this.current(generation) ||
        this.stopProjectionStream !== undefined ||
        this.projectionRetryTimer >= 0 || this.projectionRetries > 3) { return; }
    const owner = this.sessionId;
    const version = ++this.projectionWatchVersion;
    const current = (): boolean => this.current(generation) && version === this.projectionWatchVersion;
    const ended = (): void => {
      if (!current()) { return; }
      this.stopSessionProjectionWatch();
      this.timelineLinkLost = this.timeline !== undefined;
      this.projectionRetries++;
      if (this.projectionRetries <= 3) {
        this.projectionRetryTimer = setTimeout((): void => {
          this.projectionRetryTimer = -1;
          this.watchSessionProjections(generation);
        }, 1200 * this.projectionRetries);
      }
      if (this.timelineLinkLost) { this.publish(); }
    };
    const address: Record<string, Object> = { 'sessionId': owner };
    const sink: StreamSink = {
      onItem: (frame: Object): void => {
        if (!current()) { return; }
        if (getString(frame, 'type') === 'ready') {
          this.projectionRetries = 0;
          if (this.timelineLinkLost) { this.timelineLinkLost = false; this.publish(); }
          // The projection stream starts after the opening snapshot. This read covers the intervening events.
          this.loadSelection(generation);
        } else {
          const directoryChanged = this.sessionDirectory.observeDelta(frame);
          const update = desktopTimelineValue(frame);
          const timelineChanged = update !== undefined && this.acceptTimeline(update.value, update.sequence);
          const displayChanged = this.readDisplayProjectionChanges(frame);
          if (directoryChanged || timelineChanged || displayChanged) { this.publish(); }
        }
      },
      onError: ended,
      onEnd: ended
    };
    this.stopProjectionStream = this.host.watch(SESSION_OBSERVE_PROJECTIONS_ENDPOINT, address, sink);
    if (this.stopProjectionStream === undefined) { ended(); }
  }

  private readDisplayProjectionChanges(frame: Object): boolean {
    const sequence = getNumber(frame, 'seq') ?? -1;
    const changes = getArray(frame, 'changes');
    if (!Number.isSafeInteger(sequence) || sequence < 0 || changes === undefined) { return false; }
    let values: Record<string, Object> | undefined;
    for (const change of changes) {
      const key = getString(change, 'key');
      if (key === undefined || (key !== 'todos' && key !== 'actionCards' && key !== 'contextPressure' &&
          key !== 'contextBreakdown' &&
          (!this.observeWorkingDirectory || (key !== 'agentTeam' && key !== 'subagentCatalog')))) { continue; }
      const value = getField(change, 'val');
      if (value === undefined) { continue; }
      if (values === undefined) { values = {}; }
      if (value === null) {
        if (key === 'agentTeam') {
          const disabledTeam: Record<string, Object> = { 'enabled': false };
          values[key] = disabledTeam;
        } else if (key === 'subagentCatalog' || key === 'todos') {
          const emptyList: Object[] = [];
          values[key] = emptyList;
        } else {
          const emptyReading: Record<string, Object> = {};
          values[key] = emptyReading;
        }
      } else {
        values[key] = value;
      }
    }
    if (values === undefined) { return false; }
    const composerChanged = this.composerProjection.observe(values, sequence);
    const cardsChanged = this.actionCards.observe(values, sequence);
    if (!this.observeWorkingDirectory) { return cardsChanged || composerChanged; }
    const catalogChanged = this.readSubagents(values, sequence);
    return this.team.observe(values, sequence) || catalogChanged || cardsChanged || composerChanged;
  }

  private readProjection(projection: Object | undefined): void {
    const values = getRecord(projection, 'values');
    const sequence = getNumber(projection, 'asOfSeq');
    if (sequence !== undefined && sequence < this.fullProjectionCursor) { return; }
    if (values !== undefined && sequence !== undefined) {
      this.fullProjectionCursor = Math.max(this.fullProjectionCursor, sequence);
    }
    if (sequence !== undefined) { this.sessionDirectory.observe(values, sequence); }
    if (sequence !== undefined) { this.readTimeline(values, sequence); }
    this.watchSessionProjections(this.generation);
    this.composerProjection.observe(values, sequence ?? -1);
    this.readQuestions(values, getNumber(projection, 'asOfSeq') ?? -1);
    this.readTurnOutline(values, getNumber(projection, 'asOfSeq') ?? -1);
    this.chatUsage.readProjection(values, getNumber(projection, 'asOfSeq') ?? -1);
    this.readContinuation(values, getNumber(projection, 'asOfSeq') ?? -1);
    this.readPlan(projection);
    this.readGoal(projection);
    this.readQueue(projection);
    this.actionCards.observe(values, getNumber(projection, 'asOfSeq') ?? 0);
    this.team.observe(values, getNumber(projection, 'asOfSeq') ?? 0);
    this.readSubagents(values, getNumber(projection, 'asOfSeq') ?? -1);
    this.readImageLimit(values);
    this.observeModel(values, getNumber(projection, 'asOfSeq') ?? 0);
    this.observePermission(values, sequence ?? -1);
  }

  private observeModel(values: Object | undefined, sequence: number): boolean {
    const projection = getRecord(values, 'modelSelection');
    if (projection === undefined || sequence <= this.modelSequence) { return false; }
    this.modelSequence = sequence;
    this.model = this.readModel(getRecord(projection, Object.keys(projection).includes('next') ? 'next' : 'lastUsed'));
    return true;
  }

  private readSubagents(values: Object | undefined, sequence: number): boolean {
    let changed = false;
    const child = this.subagent;
    const identity = getRecord(values, 'subagent');
    const mode = desktopSubagentMode(getString(identity, 'mode'));
    if (child?.mode === 'unknown' && (mode === 'one-shot' || mode === 'continuable')) {
      this.subagent = { id: child.id, parentId: child.parentId, mode: mode,
        label: child.label || getString(identity, 'label') || '', name: child.name, createdAt: child.createdAt };
      changed = true;
    }
    if (sequence >= 0 && sequence <= this.subagentCatalogSequence) { return changed; }
    const catalog = desktopSubagentCatalog(this.sessionId, values);
    if (catalog === undefined) { return changed; }
    this.subagentCatalogSequence = sequence;
    this.subagents = catalog;
    return true;
  }

  private readGoal(projection?: Object): boolean {
    const changed = this.goals.observeProjection(projection);
    if (changed && !this.goals.goal?.activation) { this.readGoalActivation(); }
    return changed;
  }

  private readQueue(projection?: Object): boolean {
    return this.readInbox(getRecord(projection, 'values'), getNumber(projection, 'asOfSeq') ?? -1);
  }

  private readInbox(values: Object | undefined, sequence: number): boolean {
    const echoesChanged = this.echoes.observeInbox(this.sessionId, values, sequence);
    const inbox = getField(values, 'inbox');
    let nextStepChanged = false;
    if (inbox !== undefined && sequence >= this.nextStepAsOf) {
      this.nextStepAsOf = sequence;
      const human = getArray(inbox, 'next-step')?.some((message: Object): boolean =>
        getString(getRecord(message, 'source'), 'kind') === 'user') ?? false;
      const steering = human ? desktopInboxSteering(this.sessionId, getRecord(values, 'inbox')) : [];
      nextStepChanged = this.nextStepHuman !== human || steering.length > 0 || this.nextStepSteering.length > 0;
      this.nextStepHuman = human;
      this.nextStepSteering = steering;
    }
    return this.queue.observe(values, sequence) || echoesChanged || nextStepChanged;
  }

  private readContinuation(values: Object | undefined, sequence: number): boolean {
    const value = getField(values, 'conversationContinuation');
    if (value === undefined || sequence <= this.continuationAsOf) { return false; }
    this.continuationAsOf = sequence;
    const eligible = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : -1;
    const changed = eligible !== this.continuationSequence;
    this.continuationSequence = eligible;
    return changed;
  }

  private onFrame(frame: Object): void {
    const type = getString(frame, 'type');
    if (type === 'snapshot') {
      if (!this.readFollowSnapshot(frame)) { return; }
    } else if (type === 'projection') {
      const goalChanged = this.goals.observeDelta(frame);
      const changes = getRecord(frame, 'changes');
      const directoryChanged = this.sessionDirectory.observe(changes, getNumber(frame, 'seq') ?? -2);
      const composerChanged = this.composerProjection.observe(changes, getNumber(frame, 'seq') ?? -1);
      const continuationChanged = this.readContinuation(changes, getNumber(frame, 'seq') ?? -1);
      const questionsChanged = this.readQuestions(changes, getNumber(frame, 'seq') ?? -1);
      this.readImageLimit(changes);
      const queueChanged = this.readInbox(changes, getNumber(frame, 'seq') ?? -1);
      const subagentsChanged = this.readSubagents(changes, getNumber(frame, 'seq') ?? -1);
      const cardsChanged = this.actionCards.observe(changes, getNumber(frame, 'seq') ?? 0);
      const teamChanged = this.team.observe(changes, getNumber(frame, 'seq') ?? 0);
      const modelChanged = this.observeModel(changes, getNumber(frame, 'seq') ?? 0);
      const permissionChanged = this.observePermission(changes, getNumber(frame, 'seq') ?? -1);
      const outlineChanged = this.readTurnOutline(changes, getNumber(frame, 'seq') ?? -1);
      const usageChanged = this.chatUsage.readProjection(changes, getNumber(frame, 'seq') ?? -1);
      if (!goalChanged && !queueChanged && !questionsChanged && !subagentsChanged && !cardsChanged && !teamChanged &&
        !modelChanged && !outlineChanged && !usageChanged && !continuationChanged && !directoryChanged &&
        !composerChanged && !permissionChanged) { return; }
      if (goalChanged && !this.goals.goal?.activation) { this.readGoalActivation(); }
    } else if (type === 'event') {
      const event = getRecord(frame, 'event');
      const sequence = getNumber(event, 'seq') ?? -1;
      if (this.pendingAssistantSettlements.has(sequence)) {
        this.recoverAssistantFollow();
        return;
      }
      if (sequence > this.followCursor && this.assistantSettlementMatches(event)) {
        this.pendingAssistantSettlements.set(sequence, frame);
        return;
      }
      this.applyFollowEvent(frame);
    } else if (type === 'assistant-stream') {
      this.onAssistantFrame(getRecord(frame, 'frame'));
      return;
    } else {
      return;
    }
    this.publish();
  }

  private applyFollowEvent(frame: Object): void {
    const event = getRecord(frame, 'event');
    const eventType = getString(event, 'type');
    const sequence = getNumber(event, 'seq') ?? -1;
    if (eventType === EVENT_ASSISTANT_MESSAGE || eventType === EVENT_ASSISTANT_ATTEMPT) {
      this.publishedAssistantSettlements.set(sequence, eventType);
    }
    if (sequence <= this.followCursor) {
      // Late records can enrich history without replaying their live side effects.
      if (this.addRecords([frame], true, this.hasEarlier)) { this.cordis?.refresh(); }
      return;
    }
    this.runningPaused = false;
    this.followCursor = sequence;
    if (eventType === 'tool/call' || eventType === EVENT_TURN_END ||
      (eventType === EVENT_ASSISTANT_MESSAGE && this.assistantAttempt === undefined)) {
      this.preparingTool = '';
    }
    if (eventType?.startsWith('user-question/') || eventType === 'tool/result' || eventType === 'user/message' ||
      eventType === 'plan/mode' || eventType === 'command/done' || eventType === 'goal/change') {
      this.loadSelection(this.generation);
    }
    this.latestRecord = Math.max(this.latestRecord, sequence);
    this.cursor = Math.max(this.cursor, sequence);
    if (this.addRecords([frame], true, this.hasEarlier)) { this.cordis?.refresh(); }
    if (eventType === EVENT_TURN_END || (eventType !== undefined && mayChangeSessionTitle(eventType))) {
      this.refreshSessions();
    }
    if (eventType === 'turn/start') {
      this.error = '';
      this.running = true;
      if (sequence >= this.continuationAsOf) {
        this.continuationAsOf = sequence;
        this.continuationSequence = -1;
      }
    } else if (eventType === EVENT_TURN_END) {
      this.running = false;
      this.waitingForInput = false;
      this.clearAssistantAttempt();
      this.error = '';
      this.onLiveTurnEnd(this.sessionId, frame);
    } else if (eventType === EVENT_STEP_END && this.assistantEventOwner(event, this.retainedAssistantAttempt)) {
      this.retainedAssistantAttempt = undefined;
    } else if (eventType === EVENT_ASSISTANT_MESSAGE && this.assistantAttempt === undefined) {
      this.clearAssistantPresentation();
    }
  }

  private readAssistantAttempt(value: Object | undefined, index: number): DesktopAssistantAttempt | undefined {
    const id = getString(value, 'attemptId') ?? '';
    const started = getNumber(value, 'startedAfterSeq') ?? -2;
    const turn = getNumber(value, 'turn') ?? -1;
    const step = getNumber(value, 'step') ?? -1;
    if (!id || !Number.isSafeInteger(started) || started < -1 || !Number.isSafeInteger(turn) || turn < 0 ||
      !Number.isSafeInteger(step) || step < 0 || !Number.isSafeInteger(index) || index < 0) { return undefined; }
    return { id: id, startedAfterSeq: started, turn: turn, step: step, nextIndex: index };
  }

  private assistantEventOwner(event: Object | undefined, attempt: DesktopAssistantAttempt | undefined): boolean {
    const data = getRecord(event, 'data');
    return attempt !== undefined && getNumber(data, 'turn') === attempt.turn && getNumber(data, 'step') === attempt.step;
  }

  private assistantSettlementMatches(event: Object | undefined): boolean {
    const attempt = this.assistantAttempt;
    const kind = getString(event, 'type');
    return attempt !== undefined && (getNumber(event, 'seq') ?? -1) > attempt.startedAfterSeq &&
      (kind === EVENT_ASSISTANT_ATTEMPT || (kind === EVENT_ASSISTANT_MESSAGE && getString(event, 'surfaceOp') === 'append')) &&
      this.assistantEventOwner(event, attempt);
  }

  private onAssistantFrame(frame: Object | undefined): void {
    const kind = getString(frame, 'type');
    const active = this.assistantAttempt;
    if (kind === 'start') {
      const attempt = this.readAssistantAttempt(frame, 0);
      if (attempt === undefined || active !== undefined || this.retainedAssistantAttempt !== undefined ||
        this.pendingAssistantSettlements.size > 0) {
        this.recoverAssistantFollow();
        return;
      }
      this.runningPaused = false;
      this.running = true;
      this.assistantAttempt = attempt;
      this.clearAssistantPresentation();
      this.liveAssistantOwner = attempt.id;
      this.publish();
      return;
    }
    if ((kind !== 'chunk' && kind !== 'end') || active === undefined || getString(frame, 'attemptId') !== active.id) { return; }
    if (getNumber(frame, 'index') !== active.nextIndex) {
      this.recoverAssistantFollow();
      return;
    }
    if (kind === 'chunk') {
      active.nextIndex++;
      if (this.foldAssistantChunk(getRecord(frame, 'chunk')) && this.streamPresentationTimer < 0) {
        this.streamPresentationTimer = setTimeout((): void => { this.publish(); }, STREAM_PRESENTATION_INTERVAL_MS);
      }
      return;
    }
    this.finishAssistantAttempt(active, getRecord(frame, 'outcome'));
  }

  private foldAssistantChunk(chunk: Object | undefined): boolean {
    const index = getNumber(chunk, 'index') ?? -1;
    const type = getString(chunk, 'type');
    const text = getString(chunk, 'text') ?? '';
    switch (type) {
      case 'block-start':
        return this.updateLiveAssistantBlock(index);
      case 'block-end': {
        const block = getRecord(chunk, 'block');
        const kind = getString(block, 'type');
        const body = getString(block, 'text') ?? '';
        return kind === 'text' || kind === 'reasoning'
          ? this.updateLiveAssistantBlock(index, kind, body) : this.updateLiveAssistantBlock(index);
      }
      case 'text-delta': {
        this.partial += text;
        const changed = this.updateLiveAssistantBlock(index, 'text', text, true);
        return changed || !!text;
      }
      case 'reasoning-delta':
        return this.updateLiveAssistantBlock(index, 'reasoning', text, true);
      case 'tool-call-delta': {
        const changed = this.updateLiveAssistantBlock(index);
        const name = getString(chunk, 'name');
        if (!name || name === this.preparingTool) { return changed; }
        this.preparingTool = name;
        return true;
      }
      default:
        return false;
    }
  }

  private updateLiveAssistantBlock(index: number, kind?: DesktopLiveAssistantKind,
    text: string = '', append: boolean = false): boolean {
    if (!Number.isSafeInteger(index) || index < 0) { return false; }
    const advanced = index > this.liveAssistantLastBlock;
    if (advanced) { this.liveAssistantLastBlock = index; }
    let changed = advanced && this.liveAssistantBlocks.size > 0;
    if (kind === undefined) {
      this.liveAssistantTextCache.delete(index);
      this.liveActionCardFilters.delete(index);
      changed = this.liveAssistantBlocks.delete(index) || changed;
    } else {
      const previous = this.liveAssistantBlocks.get(index);
      const next = append && previous?.kind === kind ? previous.text + text : text;
      if (previous?.kind !== kind || previous?.text !== next) {
        this.liveAssistantBlocks.set(index, { kind: kind, text: next });
        changed = true;
      }
    }
    this.liveAssistantDirty = this.liveAssistantDirty || changed;
    return changed;
  }

  private activeAssistantPresentation(): DesktopLiveAssistantAttempt | undefined {
    if (!this.liveAssistantDirty) { return this.liveAssistantView; }
    this.liveAssistantDirty = false;
    const blocks: DesktopLiveAssistantBlock[] = [];
    const indices = Array.from(this.liveAssistantBlocks.keys()).sort((left: number, right: number): number => left - right);
    const active = this.assistantAttempt?.id === this.liveAssistantOwner;
    for (const index of indices) {
      const block = this.liveAssistantBlocks.get(index);
      if (block === undefined) { continue; }
      const text = this.liveAssistantBlockText(index, block);
      if (text.trim() !== '') {
        blocks.push({ index: index, kind: block.kind, text: text, running: active && index === this.liveAssistantLastBlock });
      }
    }
    this.liveAssistantView = blocks.length > 0 ? { attemptId: this.liveAssistantOwner, blocks: blocks } : undefined;
    return this.liveAssistantView;
  }

  private liveAssistantBlockText(index: number, block: DesktopAssistantBlockState): string {
    const cached = this.liveAssistantTextCache.get(index);
    if (cached !== undefined && cached.block === block) { return cached.text; }
    let text: string;
    if (block.kind === 'reasoning') {
      text = desktopAssistantReasoningText(block.text);
    } else {
      let filter = this.liveActionCardFilters.get(index);
      if (filter === undefined) {
        filter = new DesktopActionCardFenceFilter();
        this.liveActionCardFilters.set(index, filter);
      }
      text = filter.filter(block.text);
    }
    this.liveAssistantTextCache.set(index, { block: block, text: text });
    return text;
  }

  private finishAssistantAttempt(attempt: DesktopAssistantAttempt, outcome: Object | undefined): void {
    const kind = getString(outcome, 'kind');
    const sequence = getNumber(outcome, 'seq') ?? -1;
    const eventType = getString(outcome, 'eventType');
    if (kind === 'abandoned' && this.pendingAssistantSettlements.size === 0) {
      this.clearAssistantAttempt();
      this.publish();
      return;
    }
    if (kind !== 'committed' || (eventType !== EVENT_ASSISTANT_MESSAGE && eventType !== EVENT_ASSISTANT_ATTEMPT)) {
      this.recoverAssistantFollow();
      return;
    }
    const record = this.pendingAssistantSettlements.get(sequence);
    const event = getRecord(record, 'event');
    if (record !== undefined && eventType === getString(event, 'type')) {
      this.pendingAssistantSettlements.delete(sequence);
      this.assistantAttempt = undefined;
      this.clearAssistantPresentation();
      if (eventType === EVENT_ASSISTANT_MESSAGE) {
        this.liveAssistantCommit = { attemptId: attempt.id, sequence: sequence };
        if (getBoolean(getRecord(event, 'data'), 'interrupted') !== true) {
          this.retainedAssistantAttempt = attempt;
        }
      }
      this.applyFollowEvent(record);
      this.publish();
    } else if (this.publishedAssistantSettlements.get(sequence) === eventType && this.pendingAssistantSettlements.size === 0) {
      this.clearAssistantAttempt();
      this.publish();
    } else {
      this.recoverAssistantFollow();
    }
  }

  private recoverAssistantFollow(): void {
    const version = this.followVersion;
    const generation = this.generation;
    if (this.assistantRecoveryVersion === version) { return; }
    this.assistantRecoveryVersion = version;
    Promise.resolve().then((): void => {
      if (!this.current(generation) || this.followVersion !== version) { return; }
      const stop = this.stopFollow;
      this.stopFollow = undefined;
      this.followVersion++;
      this.clearOpeningTimer();
      this.clearAssistantAttempt(false);
      stop?.();
      this.openFollow(generation);
    });
  }

  private clearAssistantAttempt(clearText: boolean = true): void {
    this.assistantAttempt = undefined;
    this.retainedAssistantAttempt = undefined;
    this.pendingAssistantSettlements.clear();
    this.preparingTool = '';
    if (clearText) { this.clearAssistantPresentation(); }
    else if (this.liveAssistantBlocks.size > 0) { this.liveAssistantDirty = true; }
  }

  private clearAssistantPresentation(): void {
    this.partial = '';
    this.preparingTool = '';
    this.liveAssistantOwner = '';
    this.liveAssistantLastBlock = -1;
    this.liveAssistantBlocks.clear();
    this.liveAssistantTextCache.clear();
    this.liveActionCardFilters.clear();
    this.partialActionCardFilter.reset();
    this.liveAssistantDirty = false;
    this.liveAssistantView = undefined;
  }

  private readFollowSnapshot(frame: Object): boolean {
    const session = getString(getRecord(frame, 'header'), 'id');
    if (session && session !== this.sessionId) { return false; }
    this.waitingForFollowSnapshot = false;
    this.clearOpeningTimer();
    const cursor = getNumber(frame, 'cursor');
    const validCursor = cursor !== undefined && Number.isSafeInteger(cursor) && cursor >= -1;
    const liveCursor = validCursor && cursor >= this.followCursor && cursor >= this.cursor;
    const records = getArray(frame, 'records');
    const hasMore = getBoolean(frame, 'hasMore');
    if (validCursor && records !== undefined && hasMore !== undefined) {
      if (cursor >= this.cursor) {
        if (this.historyGapFollowVersion !== this.followVersion) {
          this.historyGapFollowVersion = this.followVersion;
          this.clearFailedHistoryGaps();
        }
        this.applyLatestWindow(cursor, records, hasMore, this.latestPageLoading);
        this.repairHistoryGaps(this.generation);
        this.historyLoaded = true;
        this.loading = false;
        this.error = '';
      }
      if (this.historyLoaded) { this.openingHistoryPending = false; }
      this.followCursor = Math.max(this.followCursor, cursor);
    }
    const projection = getRecord(frame, 'projections');
    const asOf = getNumber(projection, 'asOfSeq');
    if (getRecord(projection, 'values') !== undefined && asOf !== undefined && Number.isSafeInteger(asOf) && asOf >= -1) {
      this.openingProjectionPending = false;
      this.readProjection(projection);
    }
    if (liveCursor) {
      this.runningPaused = false;
      this.publishedAssistantSettlements.clear();
      for (const record of records ?? []) {
        const event = getRecord(record, 'event');
        const kind = getString(event, 'type');
        const sequence = getNumber(event, 'seq') ?? -1;
        if (sequence >= 0 && (kind === EVENT_ASSISTANT_MESSAGE || kind === EVENT_ASSISTANT_ATTEMPT)) {
          this.publishedAssistantSettlements.set(sequence, kind);
        }
      }
      this.readAssistantBaseline(getRecord(frame, 'assistantStream'));
    }
    if (!this.latestPageLoading) { this.openingWindow = undefined; }
    this.readOpeningFallback(this.generation);
    return true;
  }

  private readAssistantBaseline(stream: Object | undefined): void {
    this.clearAssistantAttempt();
    const pending = getRecord(stream, 'activeAttempt');
    const attempt = this.readAssistantAttempt(pending, getNumber(pending, 'nextIndex') ?? -1);
    if (attempt === undefined) { return; }
    this.assistantAttempt = attempt;
    this.liveAssistantOwner = attempt.id;
    for (const entry of getArray(pending, 'stream') ?? []) {
      const kind = getString(entry, 'type');
      const index = getNumber(entry, 'index') ?? -1;
      if (kind === 'text-chunks') {
        const text = toStringArray(getArray(entry, 'texts') ?? []).join('');
        this.partial += text;
        this.updateLiveAssistantBlock(index, 'text', text, true);
      } else if (kind === 'reasoning-chunks') {
        this.updateLiveAssistantBlock(index, 'reasoning', toStringArray(getArray(entry, 'texts') ?? []).join(''), true);
      } else if (kind === 'tool-call-chunks') {
        this.updateLiveAssistantBlock(index);
        this.preparingTool = getString(entry, 'name') || this.preparingTool;
      } else if (kind === 'chunk') {
        this.foldAssistantChunk(getRecord(entry, 'chunk'));
      }
    }
    this.running = true;
  }

  /** R23-5：队列可见行按 (rows, echoes, sending) 引用缓存，输入未变时复用上次数组。 */
  private publishQueue(echoes: DesktopSubmissionEcho[], sending: DesktopQueuedPrompt | undefined): DesktopQueuedPrompt[] {
    const rows = this.queue.rows;
    const cached = this.queueCache;
    if (cached !== undefined && this.queueCacheRows === rows && this.queueCacheEchoes === echoes &&
      this.queueCacheSending === sending) {
      return cached;
    }
    const queue = desktopVisiblePromptQueue(rows, echoes, sending);
    this.queueCacheRows = rows;
    this.queueCacheEchoes = echoes;
    this.queueCacheSending = sending;
    this.queueCache = queue;
    return queue;
  }

  /** R23-5：nextStepSteering 合并结果按 (pending, echoes) 引用缓存；空 pending 恒为 undefined。 */
  private publishInboxSteering(echoes: DesktopSubmissionEcho[]): DesktopSubmissionEcho[] | undefined {
    if (this.nextStepSteering.length === 0) {
      return undefined;
    }
    const cached = this.steeringCache;
    if (this.steeringCachePending === this.nextStepSteering && this.steeringCacheEchoes === echoes) {
      return cached;
    }
    const steering = desktopMergeInboxSteering(this.nextStepSteering, echoes);
    this.steeringCachePending = this.nextStepSteering;
    this.steeringCacheEchoes = echoes;
    this.steeringCache = steering;
    return steering;
  }

  private publish(): void {
    clearTimeout(this.streamPresentationTimer);
    this.streamPresentationTimer = -1;
    if (this.closed) {
      return;
    }
    const selection = this.model ?? this.modelCatalog?.defaultModel;
    const sending = this.sending.get(this.sessionId);
    const submissionEchoes = this.echoes.forSession(this.sessionId);
    const queue = this.publishQueue(submissionEchoes, sending);
    const inboxSteering = this.publishInboxSteering(submissionEchoes);
    const transcriptTurns = this.transcriptTimeline.turns();
    const latestTurn = transcriptTurns[transcriptTurns.length - 1];
    const openTurn = latestTurn !== undefined && latestTurn.startSequence >= 0 && latestTurn.endSequence < 0;
    const connectionState = this.connection.getState();
    this.hostHome = this.connection.getHostHome();
    const workingDirectory = this.sessionDirectory.value();
    const partial = this.partialActionCardFilter.filter(this.partial);
    const liveAttempt = this.activeAssistantPresentation();
    const chatUsage = this.chatUsage.stats();
    const trajectoryRevision = this.trajectory.version();
    const promptSending = this.pendingPromptSubmissions.has(this.sessionId);
    const trajectoryHasEarlier = this.hasEarlier;
    const historyPaging = this.pageLoading && !this.loading;
    const historyRepair: 'loading' | 'failed' | undefined = this.historyGaps.length === 0 ? undefined :
      (this.historyGaps.some((gap: DesktopHistoryGap): boolean => !gap.failed) ? 'loading' : 'failed');
    const hasEarlier = this.hasEarlier && !this.pageLoading;
    const runningPaused = this.runningPaused || connectionState === ConnectionState.CONNECTING ||
      connectionState === ConnectionState.DISCONNECTED;
    const runningStartedAt = openTurn && latestTurn.startTime > 0 ? latestTurn.startTime : undefined;
    const runningHolding = !this.running && openTurn;
    const continuationSequence = this.canContinue() && sending === undefined ? this.continuationSequence : -1;
    const models = this.modelCatalog?.models ?? EMPTY_MODEL_OPTIONS;
    const permissions = this.permission.length > 0 ? this.permissions : EMPTY_PERMISSION_OPTIONS;
    const commandLoading = this.commandTask !== undefined;
    const skillsLoading = this.skillsTask !== undefined;
    const previous = this.publishedSnapshot;
    if (previous !== undefined && previous.coldPaint === undefined && previous.sessionId === this.sessionId &&
      previous.workingDirectory === workingDirectory && previous.hostHome === this.hostHome &&
      previous.todos === this.composerProjection.todos && previous.contextPressure === this.composerProjection.pressure &&
      previous.contextBreakdown === this.composerProjection.breakdown && previous.transcript === this.transcript &&
      previous.turnOutline === this.turnOutline && previous.chatUsage === chatUsage &&
      previous.compactUsage === this.compactUsage && previous.stopSequenceMs === this.stopSequenceMs &&
      previous.transcriptPolicy === this.transcriptPolicy && previous.transcriptTurns === transcriptTurns &&
      previous.submissionEchoes === submissionEchoes && previous.inboxSteering === inboxSteering &&
      previous.promptSending === promptSending && previous.loadTurnHistory === this.loadTurnHistory &&
      previous.readTrajectory === this.readTrajectory && previous.readApprovalCommand === this.readApprovalCommand &&
      previous.readQuestionHistory === this.readQuestionHistory && previous.trajectoryRevision === trajectoryRevision &&
      previous.trajectoryHasEarlier === trajectoryHasEarlier && previous.wasPartialHistory === this.wasPartialHistory &&
      previous.historyPaging === historyPaging && previous.historyError === this.historyError &&
      previous.historyRepair === historyRepair && previous.retryHistoryRepair === this.retryHistoryRepair &&
      previous.loading === this.loading && previous.hasEarlier === hasEarlier && previous.running === this.running &&
      previous.waitingForInput === this.waitingForInput && previous.runningPaused === runningPaused &&
      previous.runningStartedAt === runningStartedAt && previous.runningHolding === runningHolding &&
      previous.continuationSequence === continuationSequence && previous.historyLoaded === this.historyLoaded &&
      previous.timeline === this.timeline && previous.timelineTree === this.timelineTree &&
      previous.timelineLinkLost === this.timelineLinkLost && previous.timelineCommandOpen === this.timelineCommandOpen &&
      previous.receivedTurn === this.receivedTurn &&
      (previous.models === models || (previous.models.length === 0 && models.length === 0)) &&
      previous.modelsLoading === this.modelsLoading && previous.modelCatalog === this.modelCatalog &&
      previous.modelError === this.modelError && previous.selection === selection && previous.error === this.error &&
      (previous.permissions === permissions || (previous.permissions.length === 0 && permissions.length === 0)) &&
      previous.permission === this.permission && previous.permissionCatalogVersion === this.permissionCatalogVersion &&
      previous.permissionCatalogLoading === this.permissionCatalogLoading &&
      previous.permissionCatalogError === this.permissionCatalogError &&
      previous.loadPermissionCatalog === this.loadPermissionCatalog && previous.planMode === this.planMode &&
      previous.goal === this.goals.goal && previous.commands === this.commands &&
      previous.commandLoading === commandLoading && previous.commandError === this.commandError &&
      previous.skills === this.skills && previous.skillsLoading === skillsLoading &&
      previous.skillError === this.skillError && previous.feedbackRows === this.feedback.rows &&
      previous.feedbackLoadFailed === this.feedback.loadFailed && previous.actionCards === this.actionCards.cards &&
      previous.queue === queue && previous.busyEnterSteers === this.busyEnterSteers &&
      previous.team === this.team.view && previous.teamModelReady === this.team.modelReady &&
      previous.teamModelUsed === this.team.lastModelUsed && previous.subagent === this.subagent &&
      previous.subagents === this.subagents) {
      // 结构内容与上次完全一致（引用/标量都相等）：只检查 4 个 live 字段。
      if (previous.partial === partial && previous.liveAttempt === liveAttempt &&
        previous.liveAssistantCommit === this.liveAssistantCommit && previous.preparingTool === this.preparingTool) {
        // R23-5：等值短路——不新建快照/包装，不通知 listener（避免无意义重绘与分配）。
        return;
      }
      // 仅 live 字段变化：复用同一快照对象引用，原位更新 live 切片后通知（窄通道照常驱动面板）。
      previous.partial = partial;
      previous.liveAttempt = liveAttempt;
      previous.liveAssistantCommit = this.liveAssistantCommit;
      previous.preparingTool = this.preparingTool;
      this.listener(previous);
      return;
    }
    const next: DesktopConversationSnapshot = {
      sessionId: this.sessionId, workingDirectory: workingDirectory, hostHome: this.hostHome,
      todos: this.composerProjection.todos, contextPressure: this.composerProjection.pressure,
      contextBreakdown: this.composerProjection.breakdown,
      transcript: this.transcript, partial: partial,
      liveAttempt: liveAttempt, liveAssistantCommit: this.liveAssistantCommit,
      turnOutline: this.turnOutline, loadTurnHistory: this.loadTurnHistory,
      chatUsage: chatUsage, compactUsage: this.compactUsage, stopSequenceMs: this.stopSequenceMs,
      transcriptPolicy: this.transcriptPolicy, transcriptTurns: transcriptTurns,
      submissionEchoes: submissionEchoes, inboxSteering: inboxSteering,
      promptSending: promptSending,
      readTrajectory: this.readTrajectory, trajectoryRevision: trajectoryRevision,
      readApprovalCommand: this.readApprovalCommand,
      readQuestionHistory: this.readQuestionHistory,
      trajectoryHasEarlier: trajectoryHasEarlier, wasPartialHistory: this.wasPartialHistory,
      historyPaging: historyPaging, historyError: this.historyError,
      historyRepair: historyRepair,
      retryHistoryRepair: this.retryHistoryRepair,
      preparingTool: this.preparingTool, loading: this.loading,
      hasEarlier: hasEarlier, running: this.running, waitingForInput: this.waitingForInput,
      runningPaused: runningPaused,
      runningStartedAt: runningStartedAt,
      runningHolding: runningHolding,
      continuationSequence: continuationSequence,
      historyLoaded: this.historyLoaded, timeline: this.timeline, timelineTree: this.timelineTree,
      timelineLinkLost: this.timelineLinkLost, timelineCommandOpen: this.timelineCommandOpen,
      receivedTurn: this.receivedTurn,
      models: models, modelsLoading: this.modelsLoading, modelCatalog: this.modelCatalog,
      modelError: this.modelError, selection: selection, error: this.error,
      permissions: permissions, permission: this.permission,
      permissionCatalogVersion: this.permissionCatalogVersion,
      permissionCatalogLoading: this.permissionCatalogLoading, permissionCatalogError: this.permissionCatalogError,
      loadPermissionCatalog: this.loadPermissionCatalog,
      planMode: this.planMode,
      goal: this.goals.goal,
      commands: this.commands, commandLoading: commandLoading, commandError: this.commandError,
      skills: this.skills, skillsLoading: skillsLoading, skillError: this.skillError,
      feedbackRows: this.feedback.rows, feedbackLoadFailed: this.feedback.loadFailed,
      actionCards: this.actionCards.cards, queue: queue, busyEnterSteers: this.busyEnterSteers,
      team: this.team.view, teamModelReady: this.team.modelReady, teamModelUsed: this.team.lastModelUsed,
      subagent: this.subagent, subagents: this.subagents
    };
    this.publishedSnapshot = next;
    this.listener(next);
  }
}
