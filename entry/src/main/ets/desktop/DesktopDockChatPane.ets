import type { ModelSelection, QueueActionBody, SessionListItem } from 'appstate';
import { SESSION_PROMPT_ENDPOINT } from 'dshcompat';
import type { InputRightSubmitAttachment, InputRightSubmitReference, InputRightSubmitPayload } from 'dshcompat';
import { DesktopConversationPane } from './DesktopConversationPane';
import type { DesktopReplyMedia } from './DesktopReplyMedia';
import { getArray, getNumber, getString, isRecord, parseJson } from 'connection';
import { EMPTY_DESKTOP_DRAFT, sameDesktopDraft, serializeDesktopDraftPrompt } from './DesktopDraftReferences';
import type { DesktopDraftReference } from './DesktopDraftReferences';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopReferenceAction } from './DesktopReferenceActions';
import { desktopReferenceText } from './DesktopReferences';
import type { DesktopFileReferenceOffer } from './DesktopReferenceActions';
import type { DesktopConversation, DesktopConversationLiveSnapshot, DesktopConversationSnapshot } from './DesktopConversation';
import { desktopConversationLiveSnapshot, desktopConversationStructureChanged,
  sameDesktopConversationLiveSnapshot } from './DesktopConversation';
import type { DesktopDockConversation, DesktopWorkspaceData } from './DesktopWorkspaceData';
import type { DesktopDraftAttachment, DesktopMediaAttachment } from './DesktopAttachments';
import type { DesktopComposerDraft } from './DesktopDraftReferences';
import type { DesktopDockChatTarget } from './DesktopRightDock';
import type { DesktopDroppedFiles } from './DesktopAttachmentIntake';
import type { DesktopInteraction, DesktopQuestionAnswer } from './DesktopInteractions';
import type { DesktopQuestionProgress } from './DesktopQuestionDrafts';
import type { DesktopGoalAction, DesktopGoalRef } from './DesktopGoal';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import type { DesktopPlanDocument } from './DesktopPlan';
import type { DesktopChangeTarget } from './DesktopArtifacts';
import { DesktopRating, DesktopRatingFailure } from './DesktopFeedback';
import { DEFAULT_DESKTOP_TYPOGRAPHY } from './DesktopTheme';
import type { DesktopTypography } from './DesktopTheme';
import type { DesktopOpenInAppMenu } from './DesktopOpenInApp';
import type { DesktopCordisWebLocation } from './DesktopWorkspaceHandoff';

export interface DesktopDockChatActions {
  run: (id: string, operation: (id: string) => Promise<string>) => Promise<string>;
  stop: (id: string, conversation: DesktopConversation) => Promise<string>;
  composerActionAllowed: (id: string, endpoint: string) => boolean;
  readDraft: (id: string) => DesktopComposerDraft;
  writeDraft: (id: string, draft: DesktopComposerDraft) => void;
  readAttachments: (id: string) => DesktopDraftAttachment[];
  writeAttachments: (id: string, files: DesktopDraftAttachment[]) => void;
  pickAttachments: (id: string, conversation: DesktopConversation) => Promise<string>;
  dropAttachments: (id: string, conversation: DesktopConversation, files: DesktopDroppedFiles) => Promise<string>;
  pasteAttachments: (id: string, conversation: DesktopConversation) => Promise<string>;
  openMain: (target: DesktopDockChatTarget, title: string) => void;
  openTimeline: (target: DesktopDockChatTarget, title: string, tree: string, task: string) => void;
  openChild: (child: DesktopSubagentEntry, parents: DesktopSubagentEntry[], aside: boolean) => void;
  openParent: (child: DesktopSubagentEntry) => void;
  openImage: (id: string, image: DesktopMediaAttachment) => void;
  openFile: (id: string, path: string, name: string) => void;
  openLink: (href: string) => void;
  openSettledKeyboardLink: (href: string) => void;
  systemFile: (id: string, path: string, name: string, reveal: boolean) => void;
  referenceFile: (id: string, action: DesktopReferenceAction, path: string, name: string) => void;
  openPlan: (id: string, plan: DesktopPlanDocument) => void;
  openPendingPlan: (id: string, plan: DesktopPlanDocument) => void;
  openCompaction: (target: DesktopDockChatTarget, sequence: number, isCurrent: () => boolean) => Promise<ResourceStr | undefined>;
  openChanges: (target: DesktopChangeTarget) => void;
  openModels: () => void;
  openPlugin: (name: string, title: string, description: string) => void;
  openWeb: (id: string, child?: DesktopSubagentEntry, cordis?: DesktopCordisWebLocation) => void;
  copy: (id: string) => void;
  exportLog: (id: string) => Promise<string>;
  feedback: (id: string, conversation: DesktopConversation) => Promise<string>;
  rate: (id: string, messageId: string, rating: DesktopRating, conversation: DesktopConversation) =>
    Promise<DesktopRatingFailure>;
  fork: (id: string, sequence: number, conversation: DesktopConversation) => void;
}

/**
 * R23-5：R22-8 修复——右坞流式 live 每 16ms 变化原本直接写 Dock 的 `@State live`，导致整棵
 * `DesktopDockChatPane.build()`（含几十个内联回调闭包、menuOptions、附件 filter 等）按帧重跑。
 * 现在 live 作为「局部响应式单元」下沉到只承载会话面板的子组件 `DesktopDockConversationHost`：
 * - Dock 收到快照回调时只把新结构快照写入自身 `@State snapshot`（低频），live 经本通道直接推给 Host；
 * - Host 只持 `@State live`，其 build 仅把稳定的 `@Prop`/回调引用交给 `DesktopConversationPane`，
 *   每帧不再分配整份回调闭包，也不再触发 Dock 外壳重建；
 * - Pane/宿主契约不变（`@Prop snapshot` + `@Prop live`），未接通道时仍回退 snapshot 自带 live 字段。
 */
class DesktopDockLiveChannel {
  private sink?: (live: DesktopConversationLiveSnapshot | undefined) => void;

  attach(sink: (live: DesktopConversationLiveSnapshot | undefined) => void): void {
    this.sink = sink;
  }

  detach(sink: (live: DesktopConversationLiveSnapshot | undefined) => void): void {
    if (this.sink === sink) { this.sink = undefined; }
  }

  push(live: DesktopConversationLiveSnapshot | undefined): void {
    const sink = this.sink;
    if (sink !== undefined) { sink(live); }
  }
}

/**
 * R23-5：Host 与 Dock 之间的稳定桥。闭包在 Dock 实例内只创建一次，内部读取 Dock 当前状态
 * （target/binding/actions/draft/attachments/snapshot 等），语义与原 `build()` 内联闭包一致。
 */
interface DesktopDockPaneBridge {
  data: () => DesktopWorkspaceData | undefined;
  replyMedia: () => DesktopReplyMedia | undefined;
  actions: () => DesktopDockChatActions | undefined;
  binding: () => DesktopDockConversation | undefined;
  target: () => DesktopDockChatTarget | undefined;
  title: () => string;
  shown: () => boolean;
  replyForkAllowed: () => boolean;
  draft: () => DesktopComposerDraft;
  attachments: () => DesktopDraftAttachment[];
  snapshot: () => DesktopConversationSnapshot | undefined;
  interactions: () => DesktopInteraction[];
  referenceOffer: () => DesktopFileReferenceOffer | undefined;
  typography: () => DesktopTypography;
  sessionTitleActions: () => MenuElement[];
  sessionOpenInApp: () => DesktopOpenInAppMenu | undefined;
  summaries: () => SessionListItem[];
  sessionId: () => string;
  run: (operation: (binding: DesktopDockConversation, sessionId: string) => Promise<string>) => Promise<string>;
  send: (alternate: boolean) => void;
  inputRightSubmit: (text: string, payloadJson?: string) => boolean;
  stopMessage: () => void;
  changeDraft: (id: string, draft: DesktopComposerDraft) => void;
  reference: (action: DesktopReferenceAction, path: string, name: string) => Promise<void>;
  exportLog: (id: string) => Promise<void>;
  problemText: (key: Resource) => string;
  removeAttachment: (receipt: string) => void;
  settledLinkFocusOwner: () => string;
  settledKeyboardLink: () => (href: string) => void;
  composerActionGuard: () => (id: string, endpoint: string) => boolean;
}

/**
 * R23-5：右坞会话面板的最小响应式宿主。只有 `@State live` 是高频状态；其余 `@Prop` 都是低频
 * 结构/输入变化，既驱动本组件按需重渲染，也保证 `DesktopConversationPane` 收到与旧实现相同的
 * 值。所有回调是实例级稳定箭头（读取 bridge），Host 每帧 build 不再创建闭包。
 */
@Component
struct DesktopDockConversationHost {
  bridge?: DesktopDockPaneBridge;
  liveChannel?: DesktopDockLiveChannel;
  @Prop target: DesktopDockChatTarget | undefined = undefined;
  @Prop title: string = '';
  @Prop directory: string = '';
  @Prop appearance: string = 'system';
  @Prop locale: string = 'system';
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @Prop timelineDecimals: number = 2;
  @Prop timelineSegmented: boolean = true;
  @Prop developerTools: boolean = false;
  @Prop pluginLaunchUrl: string = '';
  @Prop pluginCompatible: boolean = false;
  @Prop pluginEpoch: number = 0;
  @Prop pluginPageVisible: boolean = false;
  @Prop settledLinkFocusOccurrence: string = '';
  @Prop busy: boolean = false;
  @Prop exportingLog: boolean = false;
  @Prop stopping: boolean = false;
  @Prop forking: boolean = false;
  @Prop replyForkAllowed: boolean = false;
  @Prop composerPromptAllowed: boolean = false;
  @Prop composerCancelAllowed: boolean = false;
  @Prop composerUploadAllowed: boolean = false;
  @Prop sessionTitleActions: MenuElement[] = [];
  @Prop sessionOpenInApp: DesktopOpenInAppMenu | undefined = undefined;
  @Prop summaries: SessionListItem[] = [];
  @Prop snapshot: DesktopConversationSnapshot | undefined = undefined;
  @Prop interactions: DesktopInteraction[] = [];
  @Prop draft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  @Prop attachments: DesktopDraftAttachment[] = [];
  @Prop problem: string = '';
  @Prop referenceOffer: DesktopFileReferenceOffer | undefined = undefined;
  @State private live?: DesktopConversationLiveSnapshot = undefined;
  private readonly menuOptions: MenuOptions = desktopMenuOptions(Placement.BottomLeft);

  aboutToAppear(): void {
    this.liveChannel?.attach(this.receiveLive);
  }

  aboutToDisappear(): void {
    this.liveChannel?.detach(this.receiveLive);
  }

  /** 只接受与当前结构快照同会话的 live；切会话的首帧由 snapshot 自带 live 字段兜底。 */
  private readonly receiveLive = (live: DesktopConversationLiveSnapshot | undefined): void => {
    const snapshot = this.snapshot;
    if (live !== undefined && snapshot !== undefined && live.sessionId !== snapshot.sessionId) { return; }
    if (!sameDesktopConversationLiveSnapshot(this.live, live)) { this.live = live; }
  };

  /*
   * 下列取值方法在 build() 中调用：先读本组件 @Prop（ArkUI 记录依赖，变化时触发 Host 重渲染），
   * 再优先返回 Dock bridge 里的原始引用，保证传给 Pane 的对象/数组身份与旧实现一致。
   */
  private paneSnapshot(): DesktopConversationSnapshot | undefined {
    const local = this.snapshot;
    return this.bridge?.snapshot() ?? local;
  }

  private paneInteractions(): DesktopInteraction[] {
    const local = this.interactions;
    return this.bridge?.interactions() ?? local;
  }

  private paneDraft(): DesktopComposerDraft {
    const local = this.draft;
    return this.bridge?.draft() ?? local;
  }

  private paneAttachments(): DesktopDraftAttachment[] {
    const local = this.attachments;
    return this.bridge?.attachments() ?? local;
  }

  private paneReferenceOffer(): DesktopFileReferenceOffer | undefined {
    const local = this.referenceOffer;
    return this.bridge?.referenceOffer() ?? local;
  }

  private paneTypography(): DesktopTypography {
    const local = this.typography;
    return this.bridge?.typography() ?? local;
  }

  private paneSessionTitleActions(): MenuElement[] {
    const local = this.sessionTitleActions;
    return this.bridge?.sessionTitleActions() ?? local;
  }

  private paneSessionOpenInApp(): DesktopOpenInAppMenu | undefined {
    const local = this.sessionOpenInApp;
    return this.bridge?.sessionOpenInApp() ?? local;
  }

  private paneSummaries(): SessionListItem[] {
    const local = this.summaries;
    return this.bridge?.summaries() ?? local;
  }

  /** 只有当前显示的 Dock 且其已挂载目标与会话快照一致时，才向面板报告页面可见。 */
  private panePageVisible(): boolean {
    const bridge = this.bridge;
    const target = this.target;
    if (bridge === undefined || !this.pluginPageVisible || target === undefined || target.id.length === 0) {
      return false;
    }
    return bridge.shown() && bridge.binding() !== undefined && bridge.target()?.id === target.id &&
      bridge.snapshot()?.sessionId === target.id && this.snapshot?.sessionId === target.id;
  }

  private readonly timelineDockToggle = (owner: string, tree: string): void => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge !== undefined && target !== undefined && owner === target.id) {
      bridge.actions()?.openTimeline(target, bridge.title(), tree, '');
    }
  };

  private readonly timelineDockRemove = (owner: string, tree: string): Promise<boolean> =>
    this.bridge?.binding()?.conversation.removeTimelineDraft(owner, tree) ?? Promise.resolve(false);

  private readonly timelineReceipt = (owner: string, tree: string, task: string): void => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge !== undefined && target !== undefined && target.id === owner) {
      bridge.actions()?.openTimeline(target, bridge.title(), tree, task);
    }
  };

  private readonly openMain = (): void => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge !== undefined && target !== undefined) { bridge.actions()?.openMain(target, bridge.title()); }
  };

  private readonly subagent = (child: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
    this.bridge?.actions()?.openChild(child, parents, false);
  };

  private readonly subagentAside = (child: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
    this.bridge?.actions()?.openChild(child, parents, true);
  };

  private readonly subagentParent = (child: DesktopSubagentEntry): void => {
    this.bridge?.actions()?.openParent(child);
  };

  private readonly onDraft = (id: string, draft: DesktopComposerDraft): void => {
    this.bridge?.changeDraft(id, draft);
  };

  private readonly composerActionAllowed = (id: string, endpoint: string): boolean =>
    this.bridge?.composerActionGuard()(id, endpoint) === true;

  private readonly onSend = (alternate: boolean): void => { this.bridge?.send(alternate); };

  private readonly onInputRightSubmit = (text: string, payloadJson?: string): boolean =>
    this.bridge?.inputRightSubmit(text, payloadJson) === true;

  private readonly onStop = (): void => { this.bridge?.stopMessage(); };

  private readonly onContinue = (sequence: number): void => {
    const bridge = this.bridge;
    if (bridge === undefined) { return; }
    if (!bridge.draft().text.trim() && bridge.attachments().length === 0) {
      bridge.run((binding, id): Promise<string> => binding.conversation.continueGeneration(id, sequence));
    }
  };

  private readonly onEarlier = (): void => { this.bridge?.binding()?.conversation.loadEarlier(); };

  private readonly onAddAttachment = (): void => {
    this.bridge?.run((binding, id): Promise<string> =>
      this.bridge?.actions()?.pickAttachments(id, binding.conversation) ?? Promise.resolve(''));
  };

  private readonly onDropAttachments = (files: DesktopDroppedFiles): void => {
    this.bridge?.run((binding, id): Promise<string> =>
      this.bridge?.actions()?.dropAttachments(id, binding.conversation, files) ?? Promise.resolve(''));
  };

  private readonly onPasteAttachments = (): void => {
    this.bridge?.run((binding, id): Promise<string> =>
      this.bridge?.actions()?.pasteAttachments(id, binding.conversation) ?? Promise.resolve(''));
  };

  private readonly onRemoveAttachment = (receipt: string): void => {
    this.bridge?.removeAttachment(receipt);
  };

  private readonly onOpenImage = (row: DesktopMediaAttachment): void => {
    this.bridge?.actions()?.openImage(this.bridge?.target()?.id ?? '', row);
  };

  private readonly onLink = (href: string): void => { this.bridge?.actions()?.openLink(href); };

  private readonly onArtifactFile = (path: string, name: string): void => {
    this.bridge?.actions()?.openFile(this.bridge?.target()?.id ?? '', path, name);
  };

  private readonly onArtifactAction = (path: string, name: string, reveal: boolean): void => {
    this.bridge?.actions()?.systemFile(this.bridge?.target()?.id ?? '', path, name, reveal);
  };

  private readonly onReferenceFileAction = (action: DesktopReferenceAction, path: string, name: string): void => {
    this.bridge?.reference(action, path, name);
  };

  private readonly onPlanPreview = (plan: DesktopPlanDocument): void => {
    this.bridge?.actions()?.openPlan(this.bridge?.target()?.id ?? '', plan);
  };

  private readonly onPlanReviewMounted = (id: string, plan: DesktopPlanDocument): void => {
    const bridge = this.bridge;
    if (bridge !== undefined && bridge.shown() && bridge.binding() !== undefined && bridge.target()?.id === id &&
      bridge.sessionId() === id) {
      bridge.actions()?.openPendingPlan(id, plan);
    }
  };

  private readonly onOpenCompaction = (sequence: number, isCurrent: () => boolean): Promise<ResourceStr | undefined> => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge === undefined || target === undefined) { return Promise.resolve(undefined); }
    return bridge.actions()?.openCompaction(target, sequence, isCurrent) ?? Promise.resolve(undefined);
  };

  private readonly onChanges = (target: DesktopChangeTarget): void => {
    this.bridge?.actions()?.openChanges(target);
  };

  private readonly onDecision = (request: string, allow: boolean): void => {
    this.bridge?.binding()?.interactions.approve(request, allow);
  };

  private readonly onAnswer = (request: string, answers: DesktopQuestionAnswer[]): void => {
    this.bridge?.binding()?.interactions.answer(request, answers);
  };

  private readonly onQuestionProgress = (request: string, progress: DesktopQuestionProgress, engage: boolean): void => {
    this.bridge?.binding()?.interactions.saveQuestion(request, progress, engage);
  };

  private readonly onQuestionHold = (request: string): void => {
    this.bridge?.binding()?.interactions.holdQuestion(request);
  };

  private readonly onQuestionFocus = (request: string, focused: boolean): void => {
    this.bridge?.binding()?.interactions.setQuestionFocus(request, focused);
  };

  private readonly onQuestionClose = (request: string): void => {
    this.bridge?.binding()?.interactions.closeQuestion(request);
  };

  private readonly onQuestionResume = (request: string): void => {
    this.bridge?.binding()?.interactions.reopenQuestion(request);
  };

  private readonly onPlanDecision = (request: string, accept: boolean): void => {
    const interactions = this.bridge?.binding()?.interactions;
    if (interactions !== undefined) {
      if (accept) { interactions.approvePlanReview(request); }
      else { interactions.dismissPlanReview(request); }
    }
  };

  private readonly onPlanResume = (request: string): void => {
    this.bridge?.binding()?.interactions.reopenPlanReview(request);
  };

  private readonly onExitPlanMode = (id: string): Promise<string> => {
    const bridge = this.bridge;
    if (bridge === undefined || bridge.target()?.id !== id) { return Promise.resolve(''); }
    return bridge.binding()?.conversation.exitPlanMode(id) ?? Promise.resolve('');
  };

  private readonly onTeamMode = (id: string, enabled: boolean): Promise<string> => {
    const bridge = this.bridge;
    const result = bridge?.binding()?.conversation.setTeamMode(id, enabled);
    if (result !== undefined) { return result; }
    return Promise.resolve(bridge !== undefined ? bridge.problemText($r('app.string.desktop_dock_chat_unavailable')) : '');
  };

  private readonly onGoalAction = (action: DesktopGoalAction, ref: DesktopGoalRef, objective: string): Promise<string> =>
    this.bridge?.run((binding, id): Promise<string> =>
      binding.conversation.mutateGoal(id, action, ref, objective)) ?? Promise.resolve('');

  private readonly onQueueAction = (session: string, row: string, action: QueueActionBody): Promise<string> => {
    const bridge = this.bridge;
    const result = bridge?.binding()?.conversation.updateQueue(session, row, action);
    if (result !== undefined) { return result; }
    return Promise.resolve(bridge !== undefined ? bridge.problemText($r('app.string.desktop_dock_chat_unavailable')) : '');
  };

  private readonly onSteerQueue = (): void => {
    this.bridge?.run((binding, id): Promise<string> => binding.conversation.steerQueue(id));
  };

  private readonly onLoadModels = (refresh: boolean): void => {
    this.bridge?.binding()?.conversation.loadModels(refresh);
  };

  private readonly onModelsSettings = (): void => { this.bridge?.actions()?.openModels(); };

  private readonly onPluginDetails = (name: string, title: string, description: string): void => {
    this.bridge?.actions()?.openPlugin(name, title, description);
  };

  private readonly onWeb = (): void => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge !== undefined && target !== undefined) { bridge.actions()?.openWeb(target.id, target.subagent); }
  };

  private readonly onCordisWeb = (location: DesktopCordisWebLocation): void => {
    const bridge = this.bridge;
    const target = bridge?.target();
    if (bridge !== undefined && target !== undefined) {
      bridge.actions()?.openWeb(target.id, target.subagent, location);
    }
  };

  private readonly onLoadCommands = (): void => {
    this.bridge?.binding()?.conversation.loadCommands(this.bridge?.target()?.id ?? '');
  };

  private readonly onLoadSkills = (): void => {
    this.bridge?.binding()?.conversation.loadSkills(this.bridge?.target()?.id ?? '');
  };

  private readonly onCommand = (command: string): Promise<string> =>
    this.bridge?.run((binding, id): Promise<string> =>
      binding.conversation.runCommandChoice(id, command, (session: string): Promise<string> =>
        this.bridge?.actions()?.exportLog(session) ?? Promise.resolve(this.bridge !== undefined ?
          this.bridge.problemText($r('app.string.desktop_dock_chat_export_unavailable')) : ''))) ?? Promise.resolve('');

  private readonly onSelectModel = (model: ModelSelection): Promise<string> =>
    this.bridge?.run((binding, id): Promise<string> =>
      binding.conversation.selectModel(id, model)) ?? Promise.resolve('');

  private readonly onPermission = (preset: string): void => {
    this.bridge?.run((binding, id): Promise<string> => binding.conversation.selectPermission(id, preset));
  };

  private readonly onSlashPermission = (preset: string): Promise<string> =>
    this.bridge?.run((binding, id): Promise<string> =>
      binding.conversation.selectPermission(id, preset)) ?? Promise.resolve('');

  private readonly onCopyTranscript = (): void => {
    this.bridge?.actions()?.copy(this.bridge?.target()?.id ?? '');
  };

  private readonly onExportLog = (sessionId: string): void => { this.bridge?.exportLog(sessionId); };

  private readonly onSessionFeedback = (id: string): Promise<string> =>
    this.bridge?.run((binding): Promise<string> =>
      this.bridge?.actions()?.feedback(id, binding.conversation) ?? Promise.resolve(this.bridge !== undefined ?
        this.bridge.problemText($r('app.string.desktop_dock_chat_feedback_unavailable')) : '')) ?? Promise.resolve('');

  private readonly onWarmFeedback = (id: string): void => {
    this.bridge?.binding()?.conversation.feedback.ensure(id);
  };

  private readonly onReplyRating = (id: string, messageId: string, rating: DesktopRating): Promise<DesktopRatingFailure> => {
    const bridge = this.bridge;
    const binding = bridge?.binding();
    if (bridge === undefined || binding === undefined || bridge.target()?.id !== id) {
      return Promise.resolve(DesktopRatingFailure.NONE);
    }
    return bridge.actions()?.rate(id, messageId, rating, binding.conversation) ??
      Promise.resolve(DesktopRatingFailure.NONE);
  };

  private readonly onFork = (id: string, sequence: number): void => {
    const bridge = this.bridge;
    const binding = bridge?.binding();
    if (bridge !== undefined && bridge.replyForkAllowed() && bridge.target()?.id === id && binding !== undefined) {
      bridge.actions()?.fork(id, sequence, binding.conversation);
    }
  };

  build() {
    DesktopConversationPane({
      host: this.bridge?.data()?.actions, cordis: this.bridge?.data()?.cordis, replyMedia: this.bridge?.replyMedia(),
      developerTools: this.developerTools,
      pluginLaunchUrl: this.pluginLaunchUrl, pluginCompatible: this.pluginCompatible,
      pluginEpoch: this.pluginEpoch, pageVisible: this.panePageVisible(),
      snapshot: this.paneSnapshot(), live: this.live, embedded: true,
      sessionTitleActions: this.paneSessionTitleActions(),
      settledLinkFocusOwner: this.bridge?.settledLinkFocusOwner() ?? '',
      settledLinkFocusOccurrence: this.settledLinkFocusOccurrence,
      onSettledKeyboardLink: this.bridge?.settledKeyboardLink(),
      sessionOpenInApp: this.paneSessionOpenInApp(),
      timelineDecimals: this.timelineDecimals, timelineSegmented: this.timelineSegmented,
      onTimelineDockToggle: this.timelineDockToggle,
      onTimelineDockRemove: this.timelineDockRemove,
      onTimelineReceipt: this.timelineReceipt,
      title: this.title, sessionDirectory: this.directory, appearance: this.appearance,
      typography: this.paneTypography(), locale: this.locale,
      sessionSummaries: this.paneSummaries(), interactions: this.paneInteractions(), busy: this.busy,
      stopping: this.stopping, forking: this.forking, replyForkAllowed: this.replyForkAllowed,
      referenceOffer: this.paneReferenceOffer(),
      draft: this.paneDraft(), draftSessionId: this.target?.id ?? '', attachments: this.paneAttachments(),
      commandError: this.problem,
      menuOptions: this.menuOptions,
      onOpenMain: this.openMain,
      onSubagent: this.subagent,
      onSubagentAside: this.subagentAside,
      onSubagentParent: this.subagentParent,
      onDraft: this.onDraft,
      composerPromptAllowed: this.composerPromptAllowed, composerCancelAllowed: this.composerCancelAllowed,
      composerUploadAllowed: this.composerUploadAllowed,
      composerActionAllowed: this.composerActionAllowed,
      onSend: this.onSend,
      onInputRightSubmit: this.onInputRightSubmit,
      onStop: this.onStop,
      onContinue: this.onContinue,
      onEarlier: this.onEarlier,
      onAddAttachment: this.onAddAttachment,
      onDropAttachments: this.onDropAttachments,
      onPasteAttachments: this.onPasteAttachments,
      onRemoveAttachment: this.onRemoveAttachment,
      onOpenImage: this.onOpenImage,
      onLink: this.onLink,
      onArtifactFile: this.onArtifactFile,
      onArtifactAction: this.onArtifactAction,
      onReferenceFileAction: this.onReferenceFileAction,
      onPlanPreview: this.onPlanPreview,
      onPlanReviewMounted: this.onPlanReviewMounted,
      onOpenCompaction: this.onOpenCompaction,
      onChanges: this.onChanges,
      onDecision: this.onDecision,
      onAnswer: this.onAnswer,
      onQuestionProgress: this.onQuestionProgress,
      onQuestionHold: this.onQuestionHold,
      onQuestionFocus: this.onQuestionFocus,
      onQuestionClose: this.onQuestionClose,
      onQuestionResume: this.onQuestionResume,
      onPlanDecision: this.onPlanDecision,
      onPlanResume: this.onPlanResume,
      onExitPlanMode: this.onExitPlanMode,
      onTeamMode: this.onTeamMode,
      onGoalAction: this.onGoalAction,
      onQueueAction: this.onQueueAction,
      onSteerQueue: this.onSteerQueue,
      onLoadModels: this.onLoadModels,
      onModelsSettings: this.onModelsSettings,
      onPluginDetails: this.onPluginDetails,
      onWeb: this.onWeb,
      onCordisWeb: this.onCordisWeb,
      onLoadCommands: this.onLoadCommands,
      onLoadSkills: this.onLoadSkills,
      onCommand: this.onCommand,
      onSelectModel: this.onSelectModel,
      onPermission: this.onPermission,
      onSlashPermission: this.onSlashPermission,
      onCopyTranscript: this.onCopyTranscript,
      exportingLog: this.exportingLog,
      onExportLog: this.onExportLog,
      onSessionFeedback: this.onSessionFeedback,
      onWarmFeedback: this.onWarmFeedback,
      onReplyRating: this.onReplyRating,
      onFork: this.onFork
    })
  }
}

@Component
export struct DesktopDockChatPane {
  data?: DesktopWorkspaceData;
  actions?: DesktopDockChatActions;
  replyMedia?: DesktopReplyMedia;
  @Prop target: DesktopDockChatTarget | undefined = undefined;
  @Prop title: string = '';
  @Prop directory: string = '';
  @Prop appearance: string = 'system';
  @Prop locale: string = 'system';
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @Prop timelineDecimals: number = 2;
  @Prop timelineSegmented: boolean = true;
  @Prop developerTools: boolean = false;
  @Prop pluginLaunchUrl: string = '';
  @Prop pluginCompatible: boolean = false;
  @Prop pluginEpoch: number = 0;
  @Prop pluginPageVisible: boolean = false;
  @Prop @Watch('syncVisibility') shown: boolean = false;
  @Prop settledLinkFocusOccurrence: string = '';
  @Prop busy: boolean = false;
  @Prop exportingLog: boolean = false;
  @Prop stopping: boolean = false;
  @Prop forking: boolean = false;
  @Prop replyForkAllowed: boolean = false;
  @Prop composerPromptAllowed: boolean = false;
  @Prop composerCancelAllowed: boolean = false;
  @Prop composerUploadAllowed: boolean = false;
  @Prop sessionTitleActions: MenuElement[] = [];
  @Prop sessionOpenInApp?: DesktopOpenInAppMenu;
  @Prop summaries: SessionListItem[] = [];
  @State private snapshot?: DesktopConversationSnapshot = undefined;
  @State private interactions: DesktopInteraction[] = [];
  @State private draft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  @State private attachments: DesktopDraftAttachment[] = [];
  @State private problem: string = '';
  @State private referenceOffer?: DesktopFileReferenceOffer = undefined;
  private binding?: DesktopDockConversation;
  private generation: number = 0;
  private readonly liveChannel: DesktopDockLiveChannel = new DesktopDockLiveChannel();
  private paneBridgeCache?: DesktopDockPaneBridge;

  aboutToAppear(): void { this.syncVisibility(); }
  aboutToDisappear(): void { this.release(); }

  private release(): void {
    this.generation++;
    const binding = this.binding;
    this.binding = undefined;
    this.liveChannel.push(undefined);
    binding?.close();
  }

  private syncVisibility(): void {
    const target = this.target;
    if (!this.shown || target === undefined) {
      this.release();
      this.snapshot = undefined;
      this.liveChannel.push(undefined);
      this.referenceOffer = undefined;
      return;
    }
    if (this.binding !== undefined) { return; }
    const generation = ++this.generation;
    this.problem = '';
    this.draft = this.actions?.readDraft(target.id) ?? EMPTY_DESKTOP_DRAFT;
    this.attachments = this.actions?.readAttachments(target.id) ?? [];
    this.binding = this.data?.createDockConversation((snapshot: DesktopConversationSnapshot): void => {
      if (generation !== this.generation || snapshot.sessionId !== target.id) { return; }
      const previousSnapshot = this.snapshot;
      const previous = previousSnapshot?.timelineCommandOpen ?? 0;
      // P-01：结构未变时保持 snapshot 引用不动，只经窄 live 通道驱动面板；结构变了才整快照替换。
      if (previousSnapshot === undefined || previousSnapshot.sessionId !== snapshot.sessionId ||
        desktopConversationStructureChanged(previousSnapshot, snapshot)) {
        this.snapshot = snapshot;
        if (snapshot.timelineCommandOpen > previous) { this.actions?.openTimeline(target, this.title, '', ''); }
      }
      // R23-5：live 推给 Host 局部单元，不写 Dock @State，避免每 16ms 重跑整棵 Dock build。
      this.liveChannel.push(desktopConversationLiveSnapshot(snapshot));
    }, (items: DesktopInteraction[]): void => {
      if (generation === this.generation) { this.interactions = items; }
    });
    this.binding?.conversation.open(target.id, target.subagent);
  }

  private async run(operation: (binding: DesktopDockConversation, sessionId: string) => Promise<string>): Promise<string> {
    const binding = this.binding;
    const id = this.target?.id ?? '';
    const actions = this.actions;
    if (binding === undefined || !id || actions === undefined) { return this.problemText($r('app.string.desktop_dock_chat_unavailable')); }
    const generation = this.generation;
    this.problem = '';
    const problem = await actions.run(id, (session: string): Promise<string> => operation(binding, session));
    if (generation === this.generation) {
      this.problem = problem;
      this.attachments = actions.readAttachments(id);
    }
    return problem;
  }

  private changeDraft(id: string, draft: DesktopComposerDraft): void {
    if (id !== this.target?.id) { return; }
    this.draft = draft;
    this.actions?.writeDraft(id, draft);
  }

  private removeAttachment(receipt: string): void {
    this.attachments = this.attachments.filter((item: DesktopDraftAttachment): boolean => item.receiptId !== receipt);
    this.actions?.writeAttachments(this.target?.id ?? '', this.attachments);
  }

  private async exportLog(id: string): Promise<void> {
    const actions = this.actions;
    const target = this.target;
    if (actions === undefined || target === undefined || target.id !== id || !this.shown ||
      this.snapshot?.sessionId !== id || this.snapshot?.loading !== false || this.exportingLog) { return; }
    const generation = this.generation;
    let issue: string;
    try { issue = await actions.exportLog(id); } catch (_) { issue = this.problemText($r('app.string.desktop_dock_chat_export_unavailable')); }
    if (generation === this.generation && this.actions === actions && this.target?.id === id && issue.length > 0) {
      this.problem = issue;
    }
  }

  private async stopMessage(): Promise<void> {
    const binding = this.binding;
    const id = this.target?.id;
    if (binding === undefined || !id) { return; }
    const issue = await this.actions?.stop(id, binding.conversation);
    if (this.binding === binding && issue) { this.problem = issue; }
  }

  private problemText(key: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(key.id) ?? '';
  }

  /**
   * 右槽独立插件提交（R171/R197 → P1.1）。
   *
   * 准入与目标隔离沿用 R171：宿主绑定、目标会话、可见性、许可、忙碌/停止、加载态、
   * 草稿版本、一次性提交令牌与 endpoint 授权全部一致才受理；迟到回执（stale callback）
   * 重验同一组判据，会话不一致即返回空串，不调用主栏发送钩子、不清草稿、不附带附件。
   *
   * P1.1：右坞本会话暂存的附件与引用片段并入本次独立提交，经宿主既有冻结发送链发出；
   * 成功只清本右坞会话的草稿与已发附件，失败/未知结果保留草稿与附件。主栏草稿、附件与
   * 其他会话一律不触碰。畸形/超限暂存件在此确定性判拒，安全回退到原生发送入口。
   */
  private draftSubmissionWellFormed(draft: DesktopComposerDraft, files: DesktopDraftAttachment[]): boolean {
    for (const file of files) {
      if (file.receiptId === undefined || file.name === undefined ||
        file.receiptId.length === 0 || file.name.length === 0) { return false; }
    }
    for (const reference of draft.references) {
      const start = Number.isFinite(reference.start) ? reference.start : -1;
      const end = Number.isFinite(reference.end) ? reference.end : -1;
      if (start < 0 || end < start || end > draft.text.length) { return false; }
    }
    return true;
  }

  /** 整包载荷解码：空载荷成立；任一外形不符返回 undefined，由调用方判拒。 */
  private decodeRightSubmitPayload(payloadJson?: string): InputRightSubmitPayload | undefined {
    if (payloadJson === undefined || payloadJson.trim().length === 0) {
      return { attachments: [], references: [] };
    }
    const root: Object | undefined = parseJson(payloadJson);
    if (root === undefined) { return undefined; }
    const rawAttachments: Object[] = getArray(root, 'attachments') ?? [];
    const attachments: InputRightSubmitAttachment[] = [];
    for (let i = 0; i < rawAttachments.length; i++) {
      const item: Object | undefined = rawAttachments[i];
      if (!isRecord(item)) { return undefined; }
      const receiptId: string | undefined = getString(item, 'receiptId');
      const name: string | undefined = getString(item, 'name');
      const bytes: number | undefined = getNumber(item, 'bytes');
      const mediaType: string | undefined = getString(item, 'mediaType');
      if (receiptId === undefined || receiptId.trim().length === 0 || receiptId.length > 4096 ||
        name === undefined || name.trim().length === 0 || name.length > 4096 ||
        bytes === undefined || !Number.isFinite(bytes) || bytes < 0 ||
        mediaType === undefined || mediaType.trim().length === 0 || mediaType.length > 256) {
        return undefined;
      }
      attachments.push({ receiptId: receiptId, name: name, bytes: bytes, mediaType: mediaType });
    }
    const rawReferences: Object[] = getArray(root, 'references') ?? [];
    const references: InputRightSubmitReference[] = [];
    for (let i = 0; i < rawReferences.length; i++) {
      const item: Object | undefined = rawReferences[i];
      if (!isRecord(item)) { return undefined; }
      const start: number | undefined = getNumber(item, 'start');
      const end: number | undefined = getNumber(item, 'end');
      const kind: string | undefined = getString(item, 'kind');
      const label: string | undefined = getString(item, 'label');
      if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end) ||
        !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start ||
        kind === undefined || kind.trim().length === 0 ||
        label === undefined || label.trim().length === 0 || label.length > 4096) {
        return undefined;
      }
      references.push({ start: start, end: end, kind: kind, label: label });
    }
    return { attachments: attachments, references: references };
  }

  /** 合并暂存附件与载荷附件：按回执去重，暂存件在前。 */
  private mergeRightSubmitFiles(staged: DesktopDraftAttachment[],
    extra: InputRightSubmitAttachment[]): DesktopDraftAttachment[] {
    const out: DesktopDraftAttachment[] = staged.map((file: DesktopDraftAttachment): DesktopDraftAttachment => ({
      receiptId: file.receiptId, name: file.name, bytes: file.bytes, mediaType: file.mediaType
    }));
    const seen: Set<string> = new Set(staged.map((file: DesktopDraftAttachment): string => file.receiptId));
    for (const item of extra) {
      if (seen.has(item.receiptId)) { continue; }
      seen.add(item.receiptId);
      out.push({ receiptId: item.receiptId, name: item.name, bytes: item.bytes, mediaType: item.mediaType });
    }
    return out;
  }

  /** 合并暂存引用与载荷引用；载荷引用只做有限偏移校验，不回写暂存草稿偏移；同元组去重。 */
  private mergeRightSubmitReferences(staged: DesktopDraftReference[],
    extra: InputRightSubmitReference[]): DesktopDraftReference[] {
    const out: DesktopDraftReference[] = staged.map((reference: DesktopDraftReference): DesktopDraftReference => ({
      start: reference.start, end: reference.end, kind: reference.kind, label: reference.label
    }));
    const seen: Set<string> = new Set(staged.map((reference: DesktopDraftReference): string =>
      `${reference.start}:${reference.end}:${reference.kind}:${reference.label}`));
    for (const item of extra) {
      if (item.start < 0 || item.end < item.start) { continue; }
      const key: string = `${item.start}:${item.end}:${item.kind}:${item.label}`;
      if (seen.has(key)) { continue; }
      seen.add(key);
      out.push({ start: item.start, end: item.end, kind: item.kind, label: item.label });
    }
    return out;
  }

  /** 发送文案：暂存草稿有序序列化（引用片段内联）；暂存为空时退回右槽动作文本。 */
  private rightSubmitPrompt(actionText: string, sentDraft: DesktopComposerDraft): string {
    const serialized: string = serializeDesktopDraftPrompt(sentDraft);
    if (serialized.trim().length > 0) { return serialized; }
    return actionText;
  }

  /** 右槽独立提交：同步校验通过才交给 actions.run；成功只清本右坞会话暂存。 */
  private submitInputRight(text: string, payloadJson?: string): boolean {
    const actions = this.actions;
    const binding = this.binding;
    const target = this.target;
    const snapshot = this.snapshot;
    if (actions === undefined || binding === undefined || target === undefined || snapshot === undefined ||
      target.id.length === 0 || !this.shown || !this.pluginPageVisible || !this.pluginCompatible ||
      this.pluginLaunchUrl.length === 0 || !this.composerPromptAllowed ||
      this.busy || this.stopping ||
      snapshot.sessionId !== target.id || snapshot.loading !== false ||
      text.length > 4096 || text.trim().length === 0 ||
      !actions.composerActionAllowed(target.id, SESSION_PROMPT_ENDPOINT)) {
      return false;
    }
    const payload: InputRightSubmitPayload | undefined = this.decodeRightSubmitPayload(payloadJson);
    if (payload === undefined || !this.draftSubmissionWellFormed(this.draft, this.attachments)) { return false; }

    // 受理时冻结本会话暂存草稿/附件快照；迟到回执比对这份快照，载荷并入项不计入暂存比对。
    const captureDraft: DesktopComposerDraft = {
      text: this.draft.text,
      references: this.draft.references.map((reference: DesktopDraftReference): DesktopDraftReference => ({
        start: reference.start, end: reference.end, kind: reference.kind, label: reference.label
      }))
    };
    const captureFiles: DesktopDraftAttachment[] = this.attachments.map(
      (file: DesktopDraftAttachment): DesktopDraftAttachment => ({
        receiptId: file.receiptId, name: file.name, bytes: file.bytes, mediaType: file.mediaType
      }));
    const sentFiles: DesktopDraftAttachment[] = this.mergeRightSubmitFiles(this.attachments, payload.attachments);
    const sentDraft: DesktopComposerDraft = {
      text: this.draft.text,
      references: this.mergeRightSubmitReferences(this.draft.references, payload.references)
    };
    if (!this.draftSubmissionWellFormed(sentDraft, sentFiles)) { return false; }

    const generation = this.generation;
    const id = target.id;
    const alive = (): boolean => generation === this.generation && this.actions === actions &&
      this.binding === binding && this.target?.id === id && this.shown && this.pluginPageVisible &&
      this.pluginCompatible && this.pluginLaunchUrl.length > 0 &&
      this.snapshot?.sessionId === id && this.snapshot?.loading === false && !this.stopping &&
      sameDesktopDraft(this.draft, captureDraft) &&
      this.attachments.length === captureFiles.length &&
      this.attachments.every((file: DesktopDraftAttachment, index: number): boolean =>
        file.receiptId === captureFiles[index].receiptId) &&
      this.composerPromptAllowed &&
      actions.composerActionAllowed(id, SESSION_PROMPT_ENDPOINT);

    this.problem = '';
    actions.run(id, (session: string): Promise<string> => {
      if (session !== id || !alive()) { return Promise.resolve(''); }
      const prompt: string = this.rightSubmitPrompt(text, sentDraft);
      return binding.conversation.send(id, prompt, sentFiles, actions.exportLog,
        (feedbackSession: string): Promise<string> => actions.feedback(feedbackSession, binding.conversation), false);
    }).then((problem: string): void => {
      const accepted: boolean = problem === '';
      const currentActions = this.actions;
      // 发送完成会刷新会话快照并重建 dock actions 对象；清场必须以当前 actions 写入同一
      // generation/target，不能因 actions 身份变化跳过本坞清场（否则成功发送后草稿残留）。
      if (generation !== this.generation || currentActions === undefined ||
        currentActions.readDraft === undefined || currentActions.writeDraft === undefined ||
        currentActions.writeAttachments === undefined || this.target?.id !== id || !accepted) { return; }
      // 成功只清本右坞会话：草稿清空、本次已发附件移除；主栏与其他会话不触碰。
      // 草稿按受理时冻结的暂存快照比对，载荷并入的引用片段不回写暂存草稿。
      if (sameDesktopDraft(currentActions.readDraft(id), captureDraft)) {
        currentActions.writeDraft(id, EMPTY_DESKTOP_DRAFT);
        this.draft = EMPTY_DESKTOP_DRAFT;
      }
      const sentIds: Set<string> = new Set(sentFiles.map((file: DesktopDraftAttachment): string => file.receiptId));
      currentActions.writeAttachments(id, currentActions.readAttachments(id)
        .filter((file: DesktopDraftAttachment): boolean => !sentIds.has(file.receiptId)));
    });
    return true;
  }

  private send(alternate: boolean): void {
    const sent = this.draft;
    const files = this.attachments;
    const actions = this.actions;
    if (actions === undefined || (!sent.text.trim() && files.length === 0)) { return; }
    this.run(async (binding: DesktopDockConversation, id: string): Promise<string> => {
      const generation = this.generation;
      const result = await binding.conversation.send(id, serializeDesktopDraftPrompt(sent), files, actions.exportLog,
        (session: string): Promise<string> => actions.feedback(session, binding.conversation), alternate);
      if (!result) {
        if (sameDesktopDraft(actions.readDraft(id), sent)) {
          actions.writeDraft(id, EMPTY_DESKTOP_DRAFT);
          if (generation === this.generation) { this.draft = EMPTY_DESKTOP_DRAFT; }
        }
        const sentIds = new Set(files.map((file: DesktopDraftAttachment): string => file.receiptId));
        actions.writeAttachments(id, actions.readAttachments(id)
          .filter((file: DesktopDraftAttachment): boolean => !sentIds.has(file.receiptId)));
      }
      return result;
    });
  }

  private async reference(action: DesktopReferenceAction, path: string, name: string): Promise<void> {
    const id = this.target?.id;
    if (!id || !this.shown) { return; }
    if (action !== DesktopReferenceAction.ADD_TO_CHAT) {
      this.actions?.referenceFile(id, action, path, name);
      return;
    }
    const generation = this.generation;
    const result = await this.data?.actions.call('workspaceFiles/stat', { 'workspaceFileScopeId': id, 'path': path });
    if (generation !== this.generation) { return; }
    const absolute = getString(result?.value, 'absolutePath') ?? '';
    if (result?.ok === true && absolute.startsWith('/') && desktopReferenceText(absolute, false, true)) {
      this.referenceOffer = { sessionId: id, path: absolute };
    } else {
      this.problem = this.problemText($r('app.string.desktop_dock_chat_reference_failed'));
    }
  }

  private dockSettledLinkFocusOwner(): string {
    const target = this.target;
    const snapshot = this.snapshot;
    if (!this.shown || !this.settledLinkFocusOccurrence || this.binding === undefined || this.actions === undefined ||
      target === undefined || !target.id || target.subagent !== undefined || snapshot === undefined || snapshot.subagent !== undefined ||
      snapshot.sessionId !== target.id || snapshot.loading !== false) {
      return '';
    }
    return target.id;
  }

  private dockSettledKeyboardLink(): (href: string) => void {
    const actions = this.actions;
    const binding = this.binding;
    const occurrence = this.settledLinkFocusOccurrence;
    // This callback can be kept from the first, still loading snapshot.
    const owner = this.target?.id ?? '';
    return (href: string): void => {
      if (actions === undefined || !owner || binding !== this.binding ||
        (occurrence && occurrence !== this.settledLinkFocusOccurrence) || this.dockSettledLinkFocusOwner() !== owner) {
        return;
      }
      actions.openSettledKeyboardLink(href);
    };
  }

  private composerActionGuard(): (id: string, endpoint: string) => boolean {
    const actions = this.actions;
    const owner = this.target?.id;
    return (id: string, endpoint: string): boolean => this.shown && this.binding !== undefined &&
      owner === id && this.target?.id === id && this.snapshot?.sessionId === id &&
      actions?.composerActionAllowed(id, endpoint) === true;
  }

  /** R23-5：桥对象只创建一次，闭包读取 Dock 当前字段/状态（对应旧 build 内联闭包捕获的 this）。 */
  private paneBridge(): DesktopDockPaneBridge {
    const cached = this.paneBridgeCache;
    if (cached !== undefined) { return cached; }
    const bridge: DesktopDockPaneBridge = {
      data: (): DesktopWorkspaceData | undefined => this.data,
      replyMedia: (): DesktopReplyMedia | undefined => this.replyMedia,
      actions: (): DesktopDockChatActions | undefined => this.actions,
      binding: (): DesktopDockConversation | undefined => this.binding,
      target: (): DesktopDockChatTarget | undefined => this.target,
      title: (): string => this.title,
      shown: (): boolean => this.shown,
      replyForkAllowed: (): boolean => this.replyForkAllowed,
      draft: (): DesktopComposerDraft => this.draft,
      attachments: (): DesktopDraftAttachment[] => this.attachments,
      snapshot: (): DesktopConversationSnapshot | undefined => this.snapshot,
      interactions: (): DesktopInteraction[] => this.interactions,
      referenceOffer: (): DesktopFileReferenceOffer | undefined => this.referenceOffer,
      typography: (): DesktopTypography => this.typography,
      sessionTitleActions: (): MenuElement[] => this.sessionTitleActions,
      sessionOpenInApp: (): DesktopOpenInAppMenu | undefined => this.sessionOpenInApp,
      summaries: (): SessionListItem[] => this.summaries,
      sessionId: (): string => this.snapshot?.sessionId ?? '',
      run: (operation: (binding: DesktopDockConversation, sessionId: string) => Promise<string>): Promise<string> =>
        this.run(operation),
      send: (alternate: boolean): void => { this.send(alternate); },
      inputRightSubmit: (text: string, payloadJson?: string): boolean =>
        this.submitInputRight(text, payloadJson),
      stopMessage: (): void => { this.stopMessage(); },
      changeDraft: (id: string, draft: DesktopComposerDraft): void => { this.changeDraft(id, draft); },
      reference: (action: DesktopReferenceAction, path: string, name: string): Promise<void> =>
        this.reference(action, path, name),
      exportLog: (id: string): Promise<void> => this.exportLog(id),
      problemText: (key: Resource): string => this.problemText(key),
      removeAttachment: (receipt: string): void => { this.removeAttachment(receipt); },
      settledLinkFocusOwner: (): string => this.dockSettledLinkFocusOwner(),
      settledKeyboardLink: (): (href: string) => void => this.dockSettledKeyboardLink(),
      composerActionGuard: (): (id: string, endpoint: string) => boolean => this.composerActionGuard()
    };
    this.paneBridgeCache = bridge;
    return bridge;
  }

  build() {
    Column() {
      /*
       * 隐藏的聊天标签不建转写树：WebUI 的右坞同样按 `active` 卸载（SidebarRight.tsx:193-195/371），
       * 原生此前 `visibility` 藏着但仍整棵构建 ⇒ N 个标签 = N 棵转写树。
       * `shown` 是 @Prop + @Watch('syncVisibility')，切标签会立刻重建/拆除。
       * R23-5：面板交给只订阅 live 的子组件；本壳的 build 不再随 16ms live 重跑。
       */
      if (this.shown && this.snapshot !== undefined && this.target !== undefined) {
        DesktopDockConversationHost({
          bridge: this.paneBridge(), liveChannel: this.liveChannel,
          target: this.target, title: this.title, directory: this.directory, appearance: this.appearance,
          locale: this.locale, typography: this.typography, timelineDecimals: this.timelineDecimals,
          timelineSegmented: this.timelineSegmented, developerTools: this.developerTools,
          pluginLaunchUrl: this.pluginLaunchUrl, pluginCompatible: this.pluginCompatible,
          pluginEpoch: this.pluginEpoch, pluginPageVisible: this.pluginPageVisible,
          settledLinkFocusOccurrence: this.settledLinkFocusOccurrence, busy: this.busy,
          exportingLog: this.exportingLog, stopping: this.stopping, forking: this.forking,
          replyForkAllowed: this.replyForkAllowed, composerPromptAllowed: this.composerPromptAllowed,
          composerCancelAllowed: this.composerCancelAllowed, composerUploadAllowed: this.composerUploadAllowed,
          sessionTitleActions: this.sessionTitleActions, sessionOpenInApp: this.sessionOpenInApp,
          summaries: this.summaries, snapshot: this.snapshot, interactions: this.interactions,
          draft: this.draft, attachments: this.attachments, problem: this.problem,
          referenceOffer: this.referenceOffer
        })
      } else if (this.shown) {
        LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))
      }
    }.key('desktopDockChat-' + (this.target?.id ?? '')).width('100%').height('100%')
  }
}