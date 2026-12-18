import { dialogMaterial } from 'platform';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { LengthMetrics, window } from '@kit.ArkUI';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { getArray, getField, getNumber, getRecord, getString, randomUuid } from 'connection';
import type { RpcResult } from 'connection';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopTimelineRuler } from './DesktopTimelineRuler';
import { DesktopTimelineSharedView, DesktopTimelineViewport, sameDesktopTimelineNavigation,
  sameDesktopTimelineRulerViewport } from './DesktopTimelineViewport';
import type { DesktopTimelineDetailTarget, DesktopTimelineNavigation, DesktopTimelineRulerViewport,
  DesktopTimelineSharedSnapshot } from './DesktopTimelineViewport';
import { desktopTimelineCheckpoint, desktopTimelineCheckpointName, previewDesktopTimelineCheckpoint } from './DesktopTimelineCheckpoint';
import { saveDesktopTimelineCheckpoint } from './DesktopTimelineTransferIO';
import { DesktopTimelineTransferDialog } from './DesktopTimelineTransferDialog';
import { DesktopTimelineRemoveDialog } from './DesktopTimelineRemoveDialog';
import type { DesktopTimelineImportRequest } from './DesktopTimelineTransferDialog';
import { desktopTimelineControlDeadline, desktopTimelinePlayback } from './DesktopTimelineControl';
import type { DesktopTimelinePlayback } from './DesktopTimelineControl';
import { desktopTimelineDiscussionKey, desktopTimelineDiscussionNotice, desktopTimelineDiscussionPayload,
  desktopTimelineOwnAnnotation, TIMELINE_DISCUSSION_LIMIT } from './DesktopTimelineActions';
import type { DesktopTimelineDiscussionTarget, DesktopTimelineNoticeLabels } from './DesktopTimelineActions';
import { EMPTY_TIMELINE_DISCUSSION } from './DesktopTimelineDiscussionDrafts';
import type { DesktopTimelineDiscussionDraft, DesktopTimelineDiscussionDrafts } from './DesktopTimelineDiscussionDrafts';
import { desktopTimelineStatus, emptyDesktopTimelineBrowse, readDesktopTimeline } from './DesktopTimelineModel';
import { desktopTimelinePercent } from './DesktopTimelinePreferences';
import { DesktopTimelineProgressBar } from './DesktopTimelineProgressBar';
import { DesktopTimelineOverview } from './DesktopTimelineOverview';
import { DesktopTimelineTaskMetrics } from './DesktopTimelineTaskMetrics';
import { DesktopTimelinePriorityControl } from './DesktopTimelinePriorityControl';
import { desktopTimelineDuration, desktopTimelinePeriodLabel, desktopTimelineWeight } from './DesktopTimelineMetricsModel';
import { Fs, Radius } from 'appstate';
import type { DesktopTimelineBrowseState, DesktopTimelineLocation, DesktopTimelineParts, DesktopTimelineReport, DesktopTimelineSource, DesktopTimelineTask, DesktopTimelineTree,
  DesktopTimelineView } from './DesktopTimelineModel';

interface TimelineRemoveTarget {
  tree: DesktopTimelineTree;
  annotations: Object[];
}

interface TimelineBackupResult {
  saved: boolean;
  error: string;
}

interface TimelineControlAttempt {
  key: string;
  id: string;
  text: string;
}

interface TimelineTaskContent {
  id: string;
  parent: string;
  title: string;
  description: string;
  note: string;
  details: string;
  priority: string;
  ownPriority: string;
  depth: number;
  children: number;
}

interface TimelineReportContent {
  id: string;
  level: number;
  start: number;
  source: string;
  children: string[];
  uncertainties: string[];
  actions: string[];
}

/**
 * R27-2：任务行/任务详情的实时视图。结构字段沿用创建时对象；所有字段 getter 通过 resolve 读取面板 @State view，
 * 元素更新闭包在求值这些 getter 时登记 view 依赖，进度/状态/单位/历史等实时文字原地刷新而不换行/详情 key。
 */
class TimelineTaskLive implements DesktopTimelineTask {
  private readonly base: DesktopTimelineTask;
  private readonly resolve: () => DesktopTimelineTask | undefined;

  constructor(base: DesktopTimelineTask, resolve: () => DesktopTimelineTask | undefined) {
    this.base = base;
    this.resolve = resolve;
  }

  private current(): DesktopTimelineTask { return this.resolve() ?? this.base; }
  get id(): string { return this.base.id; }
  get parent(): string { return this.current().parent; }
  get title(): string { return this.current().title; }
  get description(): string { return this.current().description; }
  get note(): string { return this.current().note; }
  get details(): string { return this.current().details; }
  get status(): string { return this.current().status; }
  get priority(): string { return this.current().priority; }
  get ownPriority(): string { return this.current().ownPriority; }
  get share(): number { return this.current().share; }
  get unitsDone(): number { return this.current().unitsDone; }
  get unitsTotal(): number { return this.current().unitsTotal; }
  get progress(): number { return this.current().progress; }
  get parts(): DesktopTimelineParts { return this.current().parts; }
  get depth(): number { return this.current().depth; }
  get children(): number { return this.current().children; }
  get history(): Object[] { return this.current().history; }
}

/** R27-2：报告行/报告详情/标尺块的实时视图（同上，getter 读取面板/标尺当前状态，供文本原地刷新）。 */
class TimelineReportLive implements DesktopTimelineReport {
  private readonly base: DesktopTimelineReport;
  private readonly resolve: () => DesktopTimelineReport | undefined;

  constructor(base: DesktopTimelineReport, resolve: () => DesktopTimelineReport | undefined) {
    this.base = base;
    this.resolve = resolve;
  }

  private current(): DesktopTimelineReport { return this.resolve() ?? this.base; }
  get id(): string { return this.base.id; }
  get level(): number { return this.current().level; }
  get start(): number { return this.current().start; }
  get end(): number { return this.current().end; }
  get workMs(): number | undefined { return this.current().workMs; }
  get savedPeriod(): number | undefined { return this.current().savedPeriod; }
  get toolCount(): number { return this.current().toolCount; }
  get source(): string { return this.current().source; }
  get children(): string[] { return this.current().children; }
  get progress(): string[] { return this.current().progress; }
  get uncertainties(): string[] { return this.current().uncertainties; }
  get actions(): string[] { return this.current().actions; }
}

const TIMELINE_DETAIL_BACK_ID: string = 'desktopTimelineDetailBack';
const TIMELINE_TABPANEL_ID: string = 'desktopTimelineTabpanel';

const DESKTOP_TL_TAB_COUNT_FONT = 9.75; // token-exempt: WebUI .timeline-tab-count .75em
const DESKTOP_TL_TAB_COUNT_LINE = 10; // token-exempt: WebUI .timeline-tab-count line-height 1
const DESKTOP_TL_REPORT_TIME_FONT = 10.4; // token-exempt: WebUI .timeline-report-link time .8em
const DESKTOP_TL_REPORT_TIME_LINE = 16; // token-exempt: WebUI .8em * 1.5 ≈ 15.6
// 任务树（WebUI timeline.css:149-152）：每级 ul 的 margin-inline-start 11 + border-inline-start 1.5 + padding-inline-start 12 = 24.5；
// 顶层 ul 也参与，.timeline-task padding 4 → 行内容起点 28.5 + 24.5*depth，竖线在 11 + 24.5*k，横杈从竖线右缘 12.5 + 24.5*depth 起长 12。
const DESKTOP_TL_TREE_STEP = 24.5; // token-exempt: WebUI timeline.css:149 11 + 1.5 + 12
const DESKTOP_TL_TREE_CONTENT_BASE = 4; // token-exempt: WebUI .timeline-task padding 4；顶层 ul.timeline-tasks 无缩进（R14 V-01）
const DESKTOP_TL_TREE_LINE_BASE = 11; // token-exempt: WebUI timeline.css:149 嵌套 ul border-inline-start 位置（仅 depth>=1）
const DESKTOP_TL_TREE_BRANCH_BASE = 12.5; // token-exempt: WebUI timeline.css:151 横杈起点 = 11 + 1.5
const DESKTOP_TL_EM78_FONT = 10.14; // token-exempt: WebUI timeline.css:162,166 .78em * 13
const DESKTOP_TL_PERCENT_MIN_WIDTH = 45; // token-exempt: WebUI timeline.css:166 min-width 8ch ≈ 45px
const DESKTOP_TL_H2_FONT = 13.65; // token-exempt: WebUI timeline.css:230 h2 1.05em * 13
const DESKTOP_TL_MUTED_FONT = 11.05; // token-exempt: WebUI timeline.css:67,229 .85em * 13
const DESKTOP_TL_META_FONT = 10.4; // token-exempt: WebUI timeline.css:279 .timeline-report-meta .8em * 13
// R22-2：虚拟化列表返回焦点归还。恢复滚动落定后再等待行挂载，仍未挂载时对目标行 scrollToIndex 并继续逐帧重试。
const TIMELINE_FOCUS_WAIT_FRAMES = 2; // token-exempt: 焦点归还等待帧数（非视觉）
const TIMELINE_FOCUS_MAX_FRAMES = 30; // token-exempt: 焦点归还重试上限帧数（非视觉）

/**
 * R20 任务 E（R15 P-12）：时间线长列表懒加载数据源（沿用项目 DesktopTranscriptListSource 的 IDataSource 增量通知模式）。
 * 只按 key 公共前后缀发 ADD/DELETE/CHANGE，整表换树/换视图时回退 RELOAD；items 顺序与内容由调用方（visibleTasks / report.children）决定。
 */
function timelineListOperations(previousKeys: string[], keys: string[]): DataOperation[] {
  if (previousKeys.length === 0 && keys.length === 0) { return []; }
  if (previousKeys.length === 0 || keys.length === 0) { return [{ type: DataOperationType.RELOAD }]; }
  let first = 0;
  const shared = Math.min(previousKeys.length, keys.length);
  while (first < shared && previousKeys[first] === keys[first]) { first++; }
  let oldEnd = previousKeys.length;
  let newEnd = keys.length;
  while (oldEnd > first && newEnd > first && previousKeys[oldEnd - 1] === keys[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const removed = oldEnd - first;
  const inserted = newEnd - first;
  if (removed === 0 && inserted === 0) { return []; }
  if (removed === 0) { return [{ type: DataOperationType.ADD, index: first, count: inserted }]; }
  if (inserted === 0) { return [{ type: DataOperationType.DELETE, index: first, count: removed }]; }
  if (removed === inserted) {
    const operations: DataOperation[] = [];
    for (let index = first; index < newEnd; index++) {
      if (previousKeys[index] !== keys[index]) {
        operations.push({ type: DataOperationType.CHANGE, index: index, key: keys[index] });
      }
    }
    return operations;
  }
  return [{ type: DataOperationType.RELOAD }];
}

/** 主任务树懒加载数据源：List + LazyForEach 只挂载可视窗口 + cachedCount 行，折叠/换树走增量通知。 */
class TimelineTaskListSource implements IDataSource {
  private items: DesktopTimelineTask[] = [];
  private keys: string[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.items.length; }
  getData(index: number): DesktopTimelineTask { return this.items[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  reset(items: DesktopTimelineTask[], keys: string[]): void {
    const previousKeys = this.keys;
    this.items = items;
    this.keys = keys;
    const operations = timelineListOperations(previousKeys, keys);
    if (operations.length === 0) { return; }
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDatasetChange(operations); });
  }
}

/** 报告详情子报告列表懒加载数据源：子报告默认折叠，展开后按稳定键只构建可视 + 缓存行。 */
class TimelineReportListSource implements IDataSource {
  private items: string[] = [];
  private keys: string[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.items.length; }
  getData(index: number): string { return this.items[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  reset(items: string[], keys: string[]): void {
    const previousKeys = this.keys;
    this.items = items;
    this.keys = keys;
    const operations = timelineListOperations(previousKeys, keys);
    if (operations.length === 0) { return; }
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDatasetChange(operations); });
  }
}

@Component
export struct DesktopTimelinePane {
  host?: DesktopHostActions;
  draftBook?: DesktopTimelineDiscussionDrafts;
  sharedView: DesktopTimelineSharedView = new DesktopTimelineSharedView();
  viewportMemory: DesktopTimelineViewport = new DesktopTimelineViewport();
  @Prop sessionId: string = '';
  @Prop occurrenceId: string = '';
  @Prop @Watch('openingChanged') opening?: DesktopTimelineSource = undefined;
  @Prop @Watch('applyLocation') location?: DesktopTimelineLocation = undefined;
  @Prop @Watch('activeChanged') active: boolean = false;
  @Prop writable: boolean = false;
  @Prop running: boolean = false;
  @Prop @Watch('savedBrowseChanged') savedBrowse: DesktopTimelineBrowseState = emptyDesktopTimelineBrowse();
  onBrowse: (session: string, state: DesktopTimelineBrowseState) => void = (): void => {};
  @Prop progressDecimals: number = 2;
  @Prop segmentedProgress: boolean = true;
  @Prop reportsEnabled: boolean = true;
  @Prop linkLost: boolean = false;
  @Prop wheelModifierHeld: boolean = false;
  onRetry: () => void = (): void => {};
  onTaskRoot: (session: string, tree: string) => void = (): void => {};
  onWeb: () => void = (): void => {};
  onLink: (href: string) => void = (): void => {};
  onNotify: (sessionId: string, text: string) => Promise<string> =
    (_sessionId: string, _text: string): Promise<string> => Promise.resolve('unavailable');

  @State private view: DesktopTimelineView = readDesktopTimeline();
  @State private viewRevision: number = 0;
  /**
   * 报告页签计数缓存。
   *
   * 【为什么】原先在 build 里直接 `this.view.reports.filter(...).length`，每帧都要把报告列表
   * 过一遍；报告多的会话里这是白白的 O(n) 重算。`view` 是 @State 对象、加载时整体替换，
   * 所以按**对象身份**缓存即可：换对象就重算一次，同一对象重复 build 不再扫。
   */
  private reportCountView: DesktopTimelineView | undefined = undefined;
  private reportCountValue: number = 0;
  @State private tab: string = 'tasks';
  @State private browse: DesktopTimelineBrowseState = emptyDesktopTimelineBrowse();
  @State private rulerVisited: boolean = false;
  @State private taskTrail: DesktopTimelineDetailTarget[] = [];
  @State private reportTrail: DesktopTimelineDetailTarget[] = [];
  @State private savedRuler?: DesktopTimelineRulerViewport = undefined;
  @State private ready: boolean = false;
  @State private failed: boolean = false;
  @State private editBusy: boolean = false;
  @State private transferStatus: string = '';
  @State private exportBusy: boolean = false;
  @State private removeStale: boolean = false;
  private removeTarget?: TimelineRemoveTarget;
  private transferDialog: number = -1;
  private transferOpening: boolean = false;
  private transferBusy: boolean = false;
  private transferVersion: number = 0;
  @State private actionStatus: string = '';
  @State @Watch('discussionNoticeChanged') private discussionDraft: DesktopTimelineDiscussionDraft = EMPTY_TIMELINE_DISCUSSION;
  private draftKey: string = '';
  private discussionFocus: number = -1;
  /** 最近一次已播报的讨论保存提示，避免同一文案重复播报。 */
  private announcedDiscussionNotice: string = '';
  // R22-2：详情进/退焦点归还（逐帧等待滚动恢复/虚拟行挂载后聚焦，失败明确回退且不抢焦点）。
  private detailFocusToken: number = 0;
  private detailFocusIds: string[] = [];
  private detailFocusFallback: string = '';
  private detailFocusAttempts: number = 0;
  private detailFocusScrollTried: boolean = false;
  /** R23-6：最近一次时间线推送时当前详情可见内容的指纹（无详情时为 ''），用于避免无关推送重建详情。 */
  private detailFingerprint: string = '';
  private stopDraftWatch?: () => void;
  private stopViewWatch?: () => void;
  @State private controlNow: number = 0;
  @State private historyKey: string = '';
  @State private hoveredTask: string = '';
  @State private hoveredReport: string = '';
  @State private hoveredSubReports: boolean = false;
  @State private subReportsOpen: boolean = false;
  @State private hoveredDetailBack: boolean = false;
  @State private acknowledgedControls: Object[] = [];
  private controlTimer: number = -1;
  private controlAttempt?: TimelineControlAttempt;
  private actionScope: string = '';
  private readonly scroll = new Scroller();
  private reportById: Map<string, DesktopTimelineReport> = new Map();
  private taskById: Map<string, DesktopTimelineTask> = new Map();
  private mounted: boolean = false;
  private generation: number = 0;
  private sequence: number = -2;
  private scrollVersion: number = 0;
  private viewportLease: number = 0;
  private scrollMeasured: boolean = false;
  private pendingScroll?: number;
  private scheduledScroll: number = -1;
  // R20 任务 E：主任务树 / 子报告列表的懒加载数据源与派生缓存（稳定 key + List/LazyForEach）。
  private readonly taskListSource: TimelineTaskListSource = new TimelineTaskListSource();
  private taskListView: DesktopTimelineView | undefined = undefined;
  private taskListBrowse: DesktopTimelineBrowseState | undefined = undefined;
  private taskListTree: DesktopTimelineTree | undefined = undefined;
  private readonly taskKeyCache: WeakMap<DesktopTimelineTask, string> = new WeakMap<DesktopTimelineTask, string>();
  private readonly reportListSource: TimelineReportListSource = new TimelineReportListSource();
  private reportListView: DesktopTimelineView | undefined = undefined;
  private reportListTarget: string = '';
  private reportListOpen: boolean = false;
  // R27-2：结构签名未变化（仅进度/状态/时间/计数等实时文字变化）时不再重置数据源/换 key；
  // reportViews 缓存按 id 解析当前 view 的实时报告视图。
  private taskListSignature: string = '\u0000';
  private reportListSignature: string = '\u0000';
  // R27-2：按 (treeId, taskId) 记住已渲染行的 key 与结构，结构未变时即使列表因其他行增删重排也复用旧 key，只重建结构变化的行。
  private readonly taskRowKeys: Map<string, string> = new Map();
  private readonly taskRowKeyStructures: Map<string, string> = new Map();
  private readonly reportRowKeys: Map<string, string> = new Map();
  private readonly reportRowKeyStructures: Map<string, string> = new Map();
  private readonly reportViews: Map<string, DesktopTimelineReport> = new Map();

  aboutToAppear(): void {
    this.mounted = true;
    const session = this.sessionId;
    this.stopDraftWatch = this.draftBook?.watch(session, (key: string, draft: DesktopTimelineDiscussionDraft): void => {
      if (this.mounted && this.active && this.sessionId === session && key === this.draftKey) {
        this.applyDiscussionDraft(key, draft);
      }
    });
    this.savedBrowseChanged();
    this.stopViewWatch = this.sharedView.watch((view: DesktopTimelineSharedSnapshot): void => {
      if (this.mounted && this.sessionId === session) { this.acceptSharedView(view); }
    });
    this.restoreViewport();
    this.openingChanged();
    this.activeChanged();
    this.syncTaskList();
    this.syncReportList();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.stopDraftWatch?.();
    this.stopDraftWatch = undefined;
    this.stopViewWatch?.();
    this.stopViewWatch = undefined;
    this.stopDiscussionFocus();
    this.stopDetailFocus();
    this.closeTransfer();
    this.stop();
  }

  private activeChanged(): void {
    if (this.mounted && this.active) {
      this.restoreViewport();
      this.applyLocation();
      this.scheduleScrollRestore();
      this.scheduleControlTimer();
      this.publishTaskRoot();
    } else {
      this.closeTransfer();
      this.stop();
    }
  }

  private openingChanged(): void {
    if (this.opening !== undefined) { this.accept(this.opening); }
  }

  private accept(source: DesktopTimelineSource): void {
    if (source.sequence <= this.sequence) { return; }
    this.sequence = source.sequence;
    this.view = readDesktopTimeline(source.value);
    const removal = this.removeTarget;
    if (removal !== undefined && !this.sameRemovalTarget(removal)) { this.removeStale = true; }
    const observed = new Set<string>(this.view.annotations.map((row: Object): string => getString(row, 'id') ?? ''));
    this.acknowledgedControls = this.acknowledgedControls.filter((row: Object): boolean =>
      !observed.has(getString(row, 'id') ?? ''));
    this.scheduleControlTimer();
    this.reportById.clear();
    for (const row of this.view.reports) { this.reportById.set(row.id, row); }
    this.taskById.clear();
    for (const tree of this.view.trees) {
      for (const task of tree.tasks) { this.taskById.set(tree.id + '\u0000' + task.id, task); }
    }
    // R31-3（R30-2 审计 #9）：按当前视图重建后的 taskById / reportById 清理已不存在 id 的缓存条目。
    this.pruneTimelineCaches();
    // R23-6：只在当前打开的详情可见内容（正文/讨论）实际变化时递增重建键，无关子树推送不重建详情 ListItem。
    const nextDetailFingerprint = this.detailContentFingerprint();
    if (nextDetailFingerprint !== this.detailFingerprint) {
      this.detailFingerprint = nextDetailFingerprint;
      this.viewRevision++;
    }
    this.ready = true;
    this.failed = false;
    this.applyLocation();
    this.scheduleScrollRestore();
    this.publishTaskRoot();
    this.syncTaskList();
    this.syncReportList();
  }

  private applyLocation(): void {
    const location = this.location;
    if (!this.mounted || !this.active || !this.ready || location === undefined ||
        location.session !== this.sessionId || !this.ownsViewport() ||
        location.revision <= this.sharedView.locationRevision) { return; }
    if (location.tree && !this.view.trees.some((tree: DesktopTimelineTree): boolean => tree.id === location.tree)) { return; }
    const target: DesktopTimelineDetailTarget = { tree: location.tree, id: location.task };
    if (location.task && this.task(target) === undefined) { return; }
    this.stopDetailFocus();
    this.sharedView.locationRevision = location.revision;
    this.saveScroll(this.recordedScrollOffset());
    this.tab = 'tasks';
    if (location.resetReportDetails) { this.reportTrail = []; }
    if (this.browse.tree !== location.tree) {
      this.saveBrowse({ tree: location.tree, folded: this.browse.folded, discussionOpen: this.browse.discussionOpen });
    }
    this.taskTrail = location.task ? [target] : [];
    this.moveScroll(0);
    this.scheduleControlTimer();
    this.publishTaskRoot();
    this.syncTaskList();
    this.syncReportList();
  }

  private stop(): void {
    this.generation++;
    this.stopDetailFocus();
    if (this.controlTimer >= 0) { clearTimeout(this.controlTimer); this.controlTimer = -1; }
  }

  private current(generation: number): boolean {
    return this.mounted && this.active && generation === this.generation;
  }

  private async readBaseline(host: DesktopHostActions, address: Record<string, Object>, generation: number): Promise<void> {
    const result = await host.call('session/projections', address);
    if (!this.current(generation)) { return; }
    const snapshot = getRecord(getRecord(result.value, 'values'), 'timeline');
    const sequence = getNumber(result.value, 'asOfSeq');
    if (!result.ok || sequence === undefined || !Number.isSafeInteger(sequence)) {
      this.failed = true;
      return;
    }
    this.failed = false;
    if (snapshot !== undefined) {
      this.accept({ sequence: sequence, value: snapshot });
    } else if (sequence >= this.sequence) {
      this.sequence = sequence;
      this.view = readDesktopTimeline();
      if (this.removeTarget !== undefined) { this.removeStale = true; }
      this.acknowledgedControls = [];
      this.scheduleControlTimer();
      this.reportById.clear();
      this.taskById.clear();
      // R31-3：空视图 reset 同样清掉已不存在的行 key / live 报告视图缓存。
      this.pruneTimelineCaches();
      this.viewRevision++;
      this.ready = true;
      this.publishTaskRoot();
      this.syncTaskList();
      this.syncReportList();
    }
  }

  private publishTaskRoot(): void {
    if (this.active && this.mounted) {
      this.saveNavigation();
      this.restoreDiscussion();
      const tree = this.tab === 'tasks' && this.taskTrail.length === 0 ? this.selectedTree()?.id ?? '' : '';
      this.onTaskRoot(this.sessionId, tree);
    }
  }

  private savedBrowseChanged(): void {
    if (this.browse === this.savedBrowse) { return; }
    const treeChanged = this.browse.tree !== this.savedBrowse.tree;
    this.browse = this.savedBrowse;
    this.syncTaskList();
    if (treeChanged && this.active && this.ownsViewport()) {
      this.moveScroll(this.viewportMemory.offset(this.scrollSceneKey()));
      this.publishTaskRoot();
    }
  }

  private saveBrowse(state: DesktopTimelineBrowseState): void {
    this.browse = state;
    this.syncTaskList();
    this.onBrowse(this.sessionId, state);
  }

  private selectedTree(): DesktopTimelineTree | undefined {
    return this.view.trees.find((tree: DesktopTimelineTree): boolean => tree.id === (this.browse.tree || this.view.activeTree));
  }

  private treeOptions(): MenuElement[] {
    return this.view.trees.map((tree: DesktopTimelineTree): MenuElement => ({
      value: tree.title, action: (): void => { this.selectTree(tree.id); }
    }));
  }

  private selectTree(id: string): void {
    this.stopDetailFocus();
    if (this.browse.tree !== id) {
      this.saveBrowse({ tree: id, folded: this.browse.folded, discussionOpen: this.browse.discussionOpen });
    }
    this.taskTrail = [];
    this.moveScroll(0);
    this.publishTaskRoot();
  }

  private treeIndex(tree?: DesktopTimelineTree): number {
    return this.view.trees.findIndex((row: DesktopTimelineTree): boolean => row.id === tree?.id);
  }

  private selectAdjacent(index: number): void {
    const tree = this.view.trees[index];
    if (tree !== undefined) { this.selectTree(tree.id); }
  }

  private isFolded(id: string): boolean {
    const tree = this.browse.tree || this.view.activeTree;
    return this.browse.folded.get(tree)?.includes(id) ?? false;
  }

  private setFolded(tree: string, tasks: string[]): void {
    const folded = new Map<string, string[]>(this.browse.folded);
    if (tasks.length === 0) { folded.delete(tree); }
    else { folded.set(tree, tasks); }
    this.saveBrowse({ tree: this.browse.tree, folded: folded, discussionOpen: this.browse.discussionOpen });
  }

  private fold(id: string): void {
    const tree = this.browse.tree || this.view.activeTree;
    const tasks = this.browse.folded.get(tree) ?? [];
    this.setFolded(tree, tasks.includes(id) ? tasks.filter((item: string): boolean => item !== id) : [...tasks, id]);
  }

  private visibleTasks(tree?: DesktopTimelineTree): DesktopTimelineTask[] {
    const rows: DesktopTimelineTask[] = [];
    let collapsedDepth = -1;
    for (const task of tree?.tasks ?? []) {
      if (collapsedDepth >= 0 && task.depth > collapsedDepth) { continue; }
      collapsedDepth = this.isFolded(task.id) ? task.depth : -1;
      rows.push(task);
    }
    return rows;
  }

  /** 主任务行结构键（R27-2）：只含任务增删/顺序/折叠及标题/备注/优先级/层级/子任务数；不含 progress/status 等实时文字。 */
  private taskRowStructureKey(task: DesktopTimelineTask): string {
    return task.id + '\u0001' + task.title + '\u0001' + task.note + '\u0001' + task.priority + '\u0001' +
      task.depth + '\u0001' + task.children;
  }

  private taskListLayoutKey(tree: DesktopTimelineTree | undefined, rows: DesktopTimelineTask[]): string {
    if (tree === undefined) { return ''; }
    return tree.id + '\u0002' + rows.map((task: DesktopTimelineTask): string => this.taskRowStructureKey(task)).join('\u0002');
  }

  private liveTaskRecord(tree: string, id: string): DesktopTimelineTask | undefined {
    // R27-2：读取 @State view 让行/详情内通过代理 getter 求值的元素登记实时刷新依赖。
    if (this.view.trees.length < 0) { return undefined; }
    return this.taskById.get(tree + '\u0000' + id);
  }

  private taskRowView(tree: string, task: DesktopTimelineTask): DesktopTimelineTask {
    const taskId = task.id;
    return new TimelineTaskLive(task, (): DesktopTimelineTask | undefined => this.liveTaskRecord(tree, taskId));
  }

  private taskDetailView(target?: DesktopTimelineDetailTarget): DesktopTimelineTask | undefined {
    if (target === undefined) { return undefined; }
    const treeId = target.tree;
    const taskId = target.id;
    const raw = this.taskById.get(treeId + '\u0000' + taskId);
    if (raw === undefined) { return undefined; }
    return new TimelineTaskLive(raw, (): DesktopTimelineTask | undefined => this.liveTaskRecord(treeId, taskId));
  }

  /** 主任务行稳定 key（与旧 ForEach key 完全一致：内容变化即换 key 重建，未变则复用）。 */
  private taskRowKey(tree: DesktopTimelineTree, task: DesktopTimelineTask): string {
    const cached = this.taskKeyCache.get(task);
    if (cached !== undefined) { return cached; }
    const key = tree.id + ':' + task.id + ':' + task.status + ':' + task.progress + ':' +
      task.title + ':' + task.note + ':' + task.priority + ':' + task.depth + ':' + task.children;
    this.taskKeyCache.set(task, key);
    return key;
  }

  /**
   * 视图 / 浏览态（树、折叠）/ 选中树变化时，把 visibleTasks 增量同步到 List 数据源。
   * R27-2：仅当结构签名（任务增删/顺序/折叠/标题/备注/优先级/层级/子任务数）变化才 reset；
   * 进度/状态/单位等实时 tick 不再换 key，行内文本经 TimelineTaskLive 原地刷新。
   */
  private syncTaskList(): void {
    const tree = this.selectedTree();
    const visible = tree === undefined ? [] : this.visibleTasks(tree);
    const signature = this.taskListLayoutKey(tree, visible);
    if (this.taskListSignature === signature) { return; }
    this.taskListSignature = signature;
    this.taskListView = this.view;
    this.taskListBrowse = this.browse;
    this.taskListTree = tree;
    let rows: DesktopTimelineTask[] = [];
    let keys: string[] = [];
    if (tree !== undefined) {
      const treeId = tree.id;
      for (const task of visible) { rows.push(this.taskRowView(treeId, task)); }
      for (let index = 0; index < visible.length; index++) {
        const raw = visible[index];
        const rowId = treeId + '\u0000' + raw.id;
        const structure = this.taskRowStructureKey(raw);
        const priorKey = this.taskRowKeys.get(rowId);
        if (priorKey !== undefined && this.taskRowKeyStructures.get(rowId) === structure) {
          keys.push(priorKey);
        } else {
          const key = this.taskRowKey(tree, rows[index]);
          this.taskRowKeys.set(rowId, key);
          this.taskRowKeyStructures.set(rowId, structure);
          keys.push(key);
        }
      }
    }
    // R29-3 P2：LazyForEach keyGenerator 以新 proxy 调 taskRowKey；为每个新 proxy 预填最终 keys[index]，
    // 使未变结构行沿用的旧 key 与数据源 keys 逐项一致（否则 keyGenerator 按当前 progress/status 现算
    // 会得到与 keys 不同的 key，进度 tick 后发生结构变更时行被误判 replace/重建、焦点丢失）。
    for (let index = 0; index < rows.length; index++) {
      this.taskKeyCache.set(rows[index], keys[index]);
    }
    this.taskListSource.reset(rows, keys);
  }

  /** 子报告行稳定 key：报告 id + 内容指纹，view 刷新时触发增量 CHANGE / RELOAD。 */
  private reportRowKey(id: string): string {
    const report = this.report(id);
    if (report === undefined) { return id; }
    // R27-2：结构未变行复用旧 key（进度/时间文字变化不换行 key；结构变化才换 key 重建该行）。
    const cached = this.reportRowKeys.get(id);
    if (cached !== undefined && this.reportRowKeyStructures.get(id) === this.reportRowStructureKey(report)) {
      return cached;
    }
    return id + ':' + report.level + ':' + report.start + ':' + report.end + ':' +
      (report.progress[0] ?? '') + ':' + report.children.length;
  }

  /** 子报告结构键（R27-2）：id/层级/开始时间/来源/子报告列表/内容章节；不含进度、结束时间、计数等实时文字。 */
  private reportRowStructureKey(report: DesktopTimelineReport): string {
    return [report.id, report.level, report.start, report.source, report.children.join(','),
      report.uncertainties.join('\u0001'), report.actions.join('\u0001')].join('\u0002');
  }

  /**
   * 报告目标 / 子报告折叠 / 视图变化时同步子报告懒加载数据源。
   * R27-2：只有结构签名变化（目标切换/折叠/子报告列表或内容章节变化）才 reset；进度 tick 不换行 key。
   */
  private syncReportList(): void {
    const targetId = this.tab === 'reports' ? this.target()?.id ?? '' : '';
    const report = targetId ? this.report(targetId) : undefined;
    const open = report !== undefined && this.subReportsOpen && report.children.length > 0;
    const ids = open && report !== undefined ?
      report.children.filter((id: string): boolean => this.report(id) !== undefined) : [];
    const signature = JSON.stringify([targetId, open, ids.map((id: string): string => {
      const row = this.reportById.get(id);
      return row === undefined ? id : this.reportRowStructureKey(row);
    })]);
    if (this.reportListSignature === signature) { return; }
    this.reportListSignature = signature;
    this.reportListView = this.view;
    this.reportListTarget = targetId;
    this.reportListOpen = open;
    // R27-2：为新增/结构变化的子报告行计算并记录新 key；结构未变行由 reportRowKey() 复用旧 key，避免无关行重建。
    for (const id of ids) {
      const raw = this.reportById.get(id);
      if (raw === undefined) { continue; }
      const structure = this.reportRowStructureKey(raw);
      if (this.reportRowKeys.get(id) === undefined || this.reportRowKeyStructures.get(id) !== structure) {
        this.reportRowKeys.set(id, this.reportRowKey(id));
        this.reportRowKeyStructures.set(id, structure);
      }
    }
    this.reportListSource.reset(ids, ids.map((id: string): string => this.reportRowKey(id)));
  }

  private liveReportRecord(id: string): DesktopTimelineReport | undefined {
    // R27-2：读取 @State view 让报告行/详情/标尺文本在进度 tick 时原地刷新而不重建 key。
    if (this.view.reports.length < 0) { return undefined; }
    return this.reportById.get(id);
  }

  private report(id: string): DesktopTimelineReport | undefined {
    // R22-2：reportById 是普通 Map；读取 @State viewRevision 让详情卡等级条/头部等直接查表节点登记视图刷新依赖。
    // R27-2：返回解析当前 view 的实时视图，行/详情内文本 getter 直接登记 view 依赖。
    if (this.viewRevision < 0) { return undefined; }
    const raw = this.reportById.get(id);
    if (raw === undefined) { return undefined; }
    let view = this.reportViews.get(id);
    if (view === undefined) {
      const reportId = id;
      view = new TimelineReportLive(raw, (): DesktopTimelineReport | undefined => this.liveReportRecord(reportId));
      this.reportViews.set(id, view);
    }
    return view;
  }

  private task(target?: DesktopTimelineDetailTarget): DesktopTimelineTask | undefined {
    return this.view.trees.find((tree: DesktopTimelineTree): boolean => tree.id === target?.tree)?.tasks
      .find((task: DesktopTimelineTask): boolean => task.id === target?.id);
  }

  /**
   * R31-3（R30-2 审计 #9）：清理已不存在 id 的 Timeline 派生缓存（taskRowKeys/taskRowKeyStructures/
   * reportRowKeys/reportRowKeyStructures/reportViews）。调用点只在视图索引（taskById/reportById）
   * 重建或清空之后；只删除当前视图中已不存在的条目——进度 tick 时当前任务/报告仍在索引里，
   * 不会清掉其稳定 key 或 live 代理，LazyForEach keyGenerator 与数据源 keys 保持一致、行/详情不重建；
   * 清理后缓存条目数不超过当前视图的任务/报告数。
   */
  private pruneTimelineCaches(): void {
    for (const rowId of this.taskRowKeys.keys()) {
      if (!this.taskById.has(rowId)) {
        this.taskRowKeys.delete(rowId);
        this.taskRowKeyStructures.delete(rowId);
      }
    }
    for (const rowId of this.taskRowKeyStructures.keys()) {
      if (!this.taskById.has(rowId)) { this.taskRowKeyStructures.delete(rowId); }
    }
    for (const id of this.reportRowKeys.keys()) {
      if (!this.reportById.has(id)) {
        this.reportRowKeys.delete(id);
        this.reportRowKeyStructures.delete(id);
      }
    }
    for (const id of this.reportRowKeyStructures.keys()) {
      if (!this.reportById.has(id)) { this.reportRowKeyStructures.delete(id); }
    }
    for (const id of this.reportViews.keys()) {
      if (!this.reportById.has(id)) { this.reportViews.delete(id); }
    }
  }

  private trail(): DesktopTimelineDetailTarget[] { return this.tab === 'tasks' ? this.taskTrail : this.reportTrail; }

  private target(): DesktopTimelineDetailTarget | undefined { return this.trail()[this.trail().length - 1]; }

  private ownsViewport(): boolean {
    return this.viewportLease > 0 && this.viewportMemory.lease === this.viewportLease;
  }

  private restoreViewport(): void {
    if (!this.active || this.ownsViewport()) { return; }
    const memory = this.viewportMemory;
    this.viewportLease = ++memory.lease;
    this.moveScroll(memory.offset(this.scrollSceneKey()));
  }

  private acceptSharedView(view: DesktopTimelineSharedSnapshot): void {
    const ruler = view.ruler;
    if (ruler !== undefined && (this.savedRuler === undefined || !sameDesktopTimelineRulerViewport(this.savedRuler, ruler))) {
      this.savedRuler = ruler;
    }
    const navigation = view.navigation;
    if (sameDesktopTimelineNavigation(this.navigation(), navigation)) { return; }
    this.stopDetailFocus();
    if (this.active && this.ownsViewport()) { this.saveScroll(this.recordedScrollOffset()); }
    this.tab = navigation.tab;
    this.taskTrail = navigation.taskTrail;
    this.reportTrail = navigation.reportTrail;
    if (this.tab === 'reports') { this.rulerVisited = true; }
    this.syncTaskList();
    this.syncReportList();
    if (this.active && this.ownsViewport()) {
      this.moveScroll(this.viewportMemory.offset(this.scrollSceneKey()));
      this.scheduleControlTimer();
      this.publishTaskRoot();
    }
  }

  private saveNavigation(): void {
    if (!this.ownsViewport()) { return; }
    this.sharedView.navigate(this.navigation());
  }

  private navigation(): DesktopTimelineNavigation {
    return { tab: this.tab, taskTrail: this.taskTrail, reportTrail: this.reportTrail };
  }

  private scrollSceneKey(): string {
    const target = this.target();
    return JSON.stringify([this.tab, this.tab === 'tasks' ? this.browse.tree : '', target?.tree ?? '', target?.id ?? '']);
  }

  private detailSceneKey(): string {
    const target = this.target();
    return JSON.stringify([this.viewRevision, this.tab, this.browse.tree, target?.tree ?? '', target?.id ?? '']);
  }

  /**
   * R22-2：报告详情头部/正文重建键（修复 R20-E 虚拟化回归）。
   * ListItem 与 @Builder 按值入参不会因普通 Map 刷新而重建；把 viewRevision 并入重建键，
   * 视图刷新时只重建报告头部文本、正文与讨论项，子报告列表仍由 reportListSource 增量通知，不整表重建。
   */
  private reportDetailKey(): string {
    const target = this.target();
    return JSON.stringify([this.viewRevision, target?.id ?? '']);
  }

  private structuralTask(task: DesktopTimelineTask): TimelineTaskContent {
    return { id: task.id, parent: task.parent, title: task.title, description: task.description, note: task.note,
      details: task.details, priority: task.priority, ownPriority: task.ownPriority, depth: task.depth,
      children: task.children };
  }

  private structuralReport(report: DesktopTimelineReport): TimelineReportContent {
    return { id: report.id, level: report.level, start: report.start, source: report.source,
      children: report.children, uncertainties: report.uncertainties, actions: report.actions };
  }

  /**
   * R23-6（V23-02 / R23-7 N-3）：当前详情可见内容指纹。
   * accept() 只在指纹变化时递增 viewRevision，避免与当前报告/任务无关的时间线推送整块重建正文与讨论；
   * R27-2：指纹只序列化详情结构内容（任务/报告的非实时字段）与目标讨论；
   * 进度/状态/单位/历史/结束时间/耗时/计数等实时文字变化不递增 viewRevision、不换详情 key，由详情内实时文本原地刷新；
   * 无详情（列表/标尺）返回 ''。
   */
  private detailContentFingerprint(): string {
    const target = this.target();
    if (target === undefined) { return ''; }
    if (this.tab === 'tasks') {
      const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === target.tree);
      const liveTask = this.task(target);
      const task: TimelineTaskContent | undefined = liveTask === undefined ? undefined : this.structuralTask(liveTask);
      const parent = liveTask === undefined ? undefined :
        tree?.tasks.find((row: DesktopTimelineTask): boolean => row.id === liveTask.parent);
      const taskRow = task === undefined ? '' : JSON.stringify(task);
      return JSON.stringify([this.tab, target.tree, target.id, tree?.title ?? '', taskRow, parent?.priority ?? '',
        this.targetAnnotations('task', target.tree, target.id)]);
    }
    const liveReport = this.reportById.get(target.id);
    const report: TimelineReportContent | undefined = liveReport === undefined ? undefined : this.structuralReport(liveReport);
    const reportRow = report === undefined ? '' : JSON.stringify(report);
    return JSON.stringify([this.tab, target.id, reportRow, this.targetAnnotations('report', '', target.id)]);
  }

  private recordedScrollOffset(): number {
    if (this.pendingScroll !== undefined) { return this.pendingScroll; }
    try { return this.scroll.currentOffset().yOffset; }
    catch (_) { return this.viewportMemory.offset(this.scrollSceneKey()); }
  }

  private saveScroll(offset: number): void {
    if (!this.ownsViewport() || this.rulerShown() || !Number.isFinite(offset)) { return; }
    this.viewportMemory.remember(this.scrollSceneKey(), Math.max(0, offset));
  }

  private moveScroll(offset: number): void {
    if (this.rulerShown()) {
      // R23-6：标尺不经面板 List 的 Scroller，不挂起滚动恢复（否则返回标尺时 pendingScroll 永不落定，焦点归还一直等待）。
      this.pendingScroll = undefined;
      return;
    }
    this.pendingScroll = Math.max(0, offset);
    this.scrollVersion++;
    this.saveScroll(this.pendingScroll);
    this.scheduleScrollRestore();
  }

  private scheduleScrollRestore(): void {
    if (this.pendingScroll === undefined || !this.scrollMeasured || !this.ready || this.rulerShown() ||
        !this.mounted || !this.active || !this.ownsViewport() || this.scheduledScroll === this.scrollVersion) { return; }
    const revision = this.scrollVersion;
    this.scheduledScroll = revision;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.scheduledScroll === revision) { this.scheduledScroll = -1; }
      const offset = this.pendingScroll;
      if (offset === undefined || revision !== this.scrollVersion || !this.mounted || !this.active ||
          !this.ownsViewport() || !this.scrollMeasured || this.rulerShown()) { return; }
      try {
        this.scroll.scrollTo({ xOffset: 0, yOffset: offset, animation: false });
        this.pendingScroll = undefined;
        this.saveScroll(this.recordedScrollOffset());
      } catch (_) {
        // The next layout of the scroll content can retry if the native scroller is still being attached.
      }
    }));
  }

  private rulerShown(): boolean { return this.tab === 'reports' && this.reportTrail.length === 0; }

  private selectTab(tab: string): void {
    if (tab === this.tab) { return; }
    this.stopDetailFocus();
    this.saveScroll(this.recordedScrollOffset());
    if (tab === 'reports') { this.rulerVisited = true; }
    this.tab = tab;
    this.scheduleControlTimer();
    this.syncReportList();
    this.moveScroll(this.viewportMemory.offset(this.scrollSceneKey()));
    this.publishTaskRoot();
  }

  private pushDetail(tree: string, id: string): void {
    if (this.trail().some((row: DesktopTimelineDetailTarget): boolean => row.id === id && row.tree === tree)) { return; }
    this.saveScroll(this.recordedScrollOffset());
    const target: DesktopTimelineDetailTarget = { tree: tree, id: id };
    if (this.tab === 'tasks') { this.taskTrail = [...this.taskTrail, target]; }
    else { this.reportTrail = [...this.reportTrail, target]; }
    this.syncReportList();
    this.moveScroll(0);
    this.publishTaskRoot();
    this.focusDetailAfterRender([TIMELINE_DETAIL_BACK_ID]);
  }

  private back(): void {
    const closed = this.target();
    this.saveScroll(this.recordedScrollOffset());
    if (this.tab === 'tasks') { this.taskTrail = this.taskTrail.slice(0, -1); }
    else { this.reportTrail = this.reportTrail.slice(0, -1); }
    this.syncReportList();
    this.moveScroll(this.viewportMemory.offset(this.scrollSceneKey()));
    this.publishTaskRoot();
    const ids: string[] = [];
    if (closed !== undefined) {
      if (this.tab === 'tasks') { ids.push('desktopTimelineTask-' + closed.id); }
      else {
        ids.push('desktopTimelineReport-' + closed.id);
        ids.push('desktopTimelineReportChild-' + closed.id);
      }
    }
    ids.push(this.rulerShown() ? this.tabFocusId(this.tab) : TIMELINE_TABPANEL_ID);
    this.focusDetailAfterRender(ids);
  }

  private controlAnnotations(): Object[] {
    return this.acknowledgedControls.length ? this.view.annotations.concat(this.acknowledgedControls) : this.view.annotations;
  }

  private scheduleControlTimer(): void {
    if (this.controlTimer >= 0) { clearTimeout(this.controlTimer); this.controlTimer = -1; }
    this.controlNow = Date.now();
    if (!this.mounted || !this.active || this.tab !== 'tasks') { return; }
    const deadline = desktopTimelineControlDeadline(this.controlAnnotations(), this.controlNow);
    if (!Number.isFinite(deadline)) { return; }
    this.controlTimer = setTimeout((): void => {
      this.controlTimer = -1;
      this.scheduleControlTimer();
    }, Math.max(1, deadline - this.controlNow));
  }

  private playback(scope: DesktopTimelineDiscussionTarget, now: number = this.controlNow): DesktopTimelinePlayback {
    const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === scope.tree);
    return desktopTimelinePlayback(tree, scope, this.controlAnnotations(), now);
  }

  private rememberControl(annotation: Object): void {
    const id = getString(annotation, 'id');
    if (!id || this.view.annotations.some((row: Object): boolean => getString(row, 'id') === id)) { return; }
    const pending = this.acknowledgedControls.filter((row: Object): boolean => getString(row, 'id') !== id);
    this.acknowledgedControls = [...pending.slice(-15), annotation];
    this.scheduleControlTimer();
  }

  private playbackLabel(scope: DesktopTimelineDiscussionTarget, playback: DesktopTimelinePlayback): Resource {
    if (playback.complete) { return $r('app.string.desktop_timeline_done'); }
    if (playback.waiting) {
      return playback.intent === 'pause' ? $r('app.string.desktop_timeline_pause_wait') :
        $r('app.string.desktop_timeline_resume_wait');
    }
    if (playback.retry) {
      return playback.intent === 'pause' ? $r('app.string.desktop_timeline_retry_pause') :
        $r('app.string.desktop_timeline_retry_resume');
    }
    if (playback.intent === 'pause') {
      return scope.kind === 'tree' ? $r('app.string.desktop_timeline_pause_plan') : $r('app.string.desktop_timeline_pause_task');
    }
    return scope.kind === 'tree' ? $r('app.string.desktop_timeline_resume_plan') : $r('app.string.desktop_timeline_resume_task');
  }

  private playbackKey(scope: DesktopTimelineDiscussionTarget): string {
    const state = this.playback(scope);
    const control = getRecord(state.receipt, 'control');
    return desktopTimelineDiscussionKey(scope) + ':' + state.available + ':' + state.complete + ':' + state.intent + ':' +
      state.waiting + ':' + state.retry + ':' + (getString(control, 'delivery') ?? '');
  }

  private async sendControl(scope: DesktopTimelineDiscussionTarget): Promise<void> {
    const host = this.host;
    const state = this.playback(scope, Date.now());
    if (!this.canWrite() || host === undefined || !state.available || state.waiting) { return; }
    const session = this.sessionId;
    const intent = state.intent;
    const key = desktopTimelineDiscussionKey(scope);
    const attemptKey = key + ':' + intent;
    const message = this.resourceText(intent === 'pause' ? $r('app.string.desktop_timeline_pause_request') :
      $r('app.string.desktop_timeline_resume_request'));
    if (this.controlAttempt === undefined || this.controlAttempt.key !== attemptKey || this.controlAttempt.text !== message) {
      this.controlAttempt = { key: attemptKey, id: randomUuid(), text: message };
    }
    const id = this.controlAttempt.id;
    const notify = this.onNotify;
    const labels = this.noticeLabels();
    labels.header = this.resourceText($r('app.string.desktop_timeline_control_title'));
    labels.instructions = this.resourceText($r('app.string.desktop_timeline_control_instructions'));
    const payload: Record<string, Object> = { 'action': 'control', 'sessionId': session,
      'target': desktopTimelineDiscussionPayload(scope), 'id': id, 'intent': intent, 'text': message };
    this.editBusy = true;
    this.actionScope = key;
    this.actionStatus = '';
    const reply = await host.editTimeline(payload);
    const annotation = getRecord(reply.value, 'annotation');
    const control = getRecord(annotation, 'control');
    const target = getRecord(annotation, 'target');
    const dispatch = getField(reply.value, 'dispatch');
    const valid = reply.ok && getString(reply.value, 'action') === 'control' &&
      annotation !== undefined && !!getString(annotation, 'id') && control !== undefined &&
      getString(target, 'tree') === scope.tree && (dispatch === true || dispatch === false) &&
      (dispatch !== true || (desktopTimelineOwnAnnotation(annotation, id, scope, message) &&
        getString(control, 'action') === intent && getString(control, 'delivery') === 'sending' &&
        getField(control, 'outcome') === null));
    if (!valid || annotation === undefined) {
      if (this.mounted) {
        this.actionStatus = reply.error?.message || this.resourceText($r('app.string.desktop_timeline_control_failed'));
        this.editBusy = false;
        await this.refreshEditedTimeline();
      }
      return;
    }
    this.controlAttempt = undefined;
    if (this.mounted) { this.rememberControl(annotation); }
    let deliveryConfirmed = true;
    let notified = true;
    if (dispatch === true) {
      const text = desktopTimelineDiscussionNotice(scope, id, message, getRecord(reply.value, 'context'), labels, true);
      try { notified = (await notify(session, text)).length === 0; } catch (_) { notified = false; }
      const delivery: Record<string, Object> = { 'action': 'delivery', 'sessionId': session, 'id': id,
        'delivery': notified ? 'accepted' : 'unknown' };
      const receipt = await host.editTimeline(delivery);
      deliveryConfirmed = receipt.ok && getString(receipt.value, 'action') === 'delivery';
    }
    if (!this.mounted) { return; }
    if (!deliveryConfirmed || !notified) {
      this.actionStatus = this.resourceText(!deliveryConfirmed ? $r('app.string.desktop_timeline_control_failed') :
        $r('app.string.desktop_timeline_delivery_unknown'));
    }
    await this.refreshEditedTimeline();
    if (this.mounted) { this.editBusy = false; }
  }

  private writeScope(): DesktopTimelineDiscussionTarget | undefined {
    const target = this.target();
    if (target === undefined) { return undefined; }
    if (this.tab === 'reports') {
      return this.report(target.id) === undefined ? undefined : { kind: 'report', tree: '', id: target.id };
    }
    return this.task(target) === undefined ? undefined : { kind: 'task', tree: target.tree, id: target.id };
  }

  private actionKey(): string {
    const scope = this.writeScope();
    return scope === undefined ? '' : desktopTimelineDiscussionKey(scope);
  }

  private canWrite(): boolean {
    return this.mounted && this.active && this.writable && !this.editBusy && !this.exportBusy &&
      this.host !== undefined && !!this.sessionId;
  }

  private applyDiscussionDraft(key: string, draft: DesktopTimelineDiscussionDraft): void {
    this.draftKey = key;
    if (this.discussionDraft !== draft) { this.discussionDraft = draft; }
  }

  /**
   * Annotations.tsx:214-221：保存结果在草稿提示里，成功/未确认是 role="status"，保存失败是 role="alert"。
   * 提示文案变化时播报一次（以文案去重，清空后复位）。
   */
  private discussionNoticeChanged(): void {
    const notice = this.discussionDraft.notice;
    if (notice === this.announcedDiscussionNotice) { return; }
    this.announcedDiscussionNotice = notice;
    if (notice === '') { return; }
    const saved = this.resourceText($r('app.string.desktop_timeline_discussion_saved'));
    const unknown = this.resourceText($r('app.string.desktop_timeline_discussion_notify_unknown'));
    const urgent = notice !== saved && notice !== unknown;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(
        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = notice;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private focusDiscussion(scope: DesktopTimelineDiscussionTarget): void {
    const key = desktopTimelineDiscussionKey(scope);
    this.stopDiscussionFocus();
    this.discussionFocus = setTimeout((): void => {
      this.discussionFocus = -1;
      if (this.canWrite() && key === this.draftKey && this.discussionDraft.open && !this.discussionDraft.busy) {
        try { this.getUIContext().getFocusController().requestFocus(this.discussionFocusId()); } catch (_) {}
      }
    }, 30);
  }

  private stopDiscussionFocus(): void {
    if (this.discussionFocus >= 0) {
      clearTimeout(this.discussionFocus);
      this.discussionFocus = -1;
    }
  }

  private discussionFocusId(): string { return 'desktopTimelineDiscussionText:' + this.occurrenceId; }

  private tabFocusId(id: string): string {
    return id === 'tasks' ? 'desktopTimelineTasksTab' : 'desktopTimelineReportsTab';
  }

  /** WebUI Panel.tsx:139-141：方向键在页签间移动并切换选中，Home/End 落到首/尾页签。 */
  private tabKey(event: KeyEvent, id: string): boolean {
    if (event.type !== KeyType.Down) { return false; }
    const key = event.keyCode;
    const next = key === KeyCode.KEYCODE_DPAD_LEFT || key === KeyCode.KEYCODE_DPAD_RIGHT ?
      (id === 'tasks' ? 'reports' : 'tasks') :
      key === KeyCode.KEYCODE_MOVE_HOME ? 'tasks' : key === KeyCode.KEYCODE_MOVE_END ? 'reports' : '';
    if (!next) { return false; }
    event.stopPropagation();
    this.selectTab(next);
    try { this.getUIContext().getFocusController().requestFocus(this.tabFocusId(next)); } catch (_) {}
    return true;
  }

  private stopDetailFocus(): void {
    this.detailFocusToken++;
    this.detailFocusIds = [];
    this.detailFocusFallback = '';
    this.detailFocusAttempts = 0;
    this.detailFocusScrollTried = false;
  }

  /** 取 back() 候选列表末尾的页签/列表容器兜底 id；仅当目标行已不在数据中才显式聚焦它。 */
  private detailFocusFallbackId(ids: string[]): string {
    if (ids.length === 0) { return ''; }
    const last = ids[ids.length - 1];
    return last === TIMELINE_TABPANEL_ID || last === this.tabFocusId('tasks') ||
      last === this.tabFocusId('reports') ? last : '';
  }

  /** 候选中的虚拟化行 id（任务行 / 标尺报告行 / 报告子行）；返回钮与页签不算行目标。 */
  private detailFocusRowId(ids: string[]): string {
    for (const id of ids) {
      if (id.startsWith('desktopTimelineTask-') || id.startsWith('desktopTimelineReport-') ||
        id.startsWith('desktopTimelineReportChild-')) { return id; }
    }
    return '';
  }

  /** 行目标是否仍在当前列表数据中（区分“尚未挂载”与“已被删除/换树”）。 */
  private detailRowExists(rowId: string): boolean {
    if (rowId.startsWith('desktopTimelineTask-')) {
      const id = rowId.slice('desktopTimelineTask-'.length);
      const tree = this.selectedTree();
      return this.tab === 'tasks' && this.target() === undefined && tree !== undefined &&
        this.visibleTasks(tree).some((task: DesktopTimelineTask): boolean => task.id === id);
    }
    if (rowId.startsWith('desktopTimelineReportChild-')) {
      const id = rowId.slice('desktopTimelineReportChild-'.length);
      const target = this.target();
      const report = target === undefined ? undefined : this.report(target.id);
      return this.tab === 'reports' && target !== undefined && this.subReportsOpen && report !== undefined &&
        report.children.some((child: string): boolean => child === id && this.report(child) !== undefined);
    }
    if (rowId.startsWith('desktopTimelineReport-')) {
      const id = rowId.slice('desktopTimelineReport-'.length);
      // R23-6：标尺报告块已带稳定 .id（DesktopTimelineRuler.ets Block）；需标尺确实已挂载才认为可聚焦。
      return this.tab === 'reports' && this.rulerShown() && this.rulerVisited && this.report(id) !== undefined;
    }
    return false;
  }

  /** 行目标在当前 List 中的项下标（第 0 项为列表头/报告正文）；无列表路径（标尺）返回 -1。 */
  private detailRowIndex(rowId: string): number {
    if (rowId.startsWith('desktopTimelineTask-')) {
      const id = rowId.slice('desktopTimelineTask-'.length);
      const tree = this.selectedTree();
      if (this.tab !== 'tasks' || this.target() !== undefined || tree === undefined) { return -1; }
      const index = this.visibleTasks(tree).findIndex((task: DesktopTimelineTask): boolean => task.id === id);
      return index >= 0 ? index + 1 : -1;
    }
    if (rowId.startsWith('desktopTimelineReportChild-')) {
      const id = rowId.slice('desktopTimelineReportChild-'.length);
      const target = this.target();
      const report = target === undefined ? undefined : this.report(target.id);
      if (this.tab !== 'reports' || !this.subReportsOpen || report === undefined) { return -1; }
      const children = report.children.filter((child: string): boolean => this.report(child) !== undefined);
      const index = children.indexOf(id);
      return index >= 0 ? index + 1 : -1;
    }
    return -1;
  }

  private settleDetailFocus(focusFallback: boolean): void {
    const fallback = this.detailFocusFallback;
    this.stopDetailFocus();
    if (focusFallback && fallback !== '' && this.mounted && this.active) {
      try { this.getUIContext().getFocusController().requestFocus(fallback); } catch (_) {}
    }
  }

  /**
   * WebUI Panel.tsx:86-103,153-197：详情进/退后按候选 id 依次归还焦点（首个存在的组件即命中）。
   * R22-2：R20-E 虚拟化后目标行可能尚未挂载；改逐帧等待滚动恢复与行挂载，仍失败则对目标行 scrollToIndex 后继续重试；
   * 仅当目标行已不在数据中才回退到末尾页签/容器 id，否则停止重试以免抢走用户焦点。
   */
  private focusDetailAfterRender(ids: string[]): void {
    this.stopDetailFocus();
    if (!this.mounted || !this.active) { return; }
    const fallback = this.detailFocusFallbackId(ids);
    this.detailFocusFallback = fallback;
    this.detailFocusIds = fallback === '' ? ids.slice() : ids.slice(0, -1);
    this.scheduleDetailFocusFrame(this.detailFocusIds.length > 0 ? this.detailFocusIds : ids, this.detailFocusToken);
  }

  private scheduleDetailFocusFrame(ids: string[], token: number): void {
    if (!this.mounted || !this.active || token !== this.detailFocusToken) { return; }
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.mounted || !this.active || token !== this.detailFocusToken) { return; }
      this.detailFocusAttempts++;
      if (this.rulerShown()) {
        // R23-6：标尺视图不是面板 List，无滚动恢复/量高等待；直接尝试聚焦标尺报告行（缺失时由 continueDetailFocus 回退页签）。
      } else if (this.pendingScroll !== undefined || !this.scrollMeasured) {
        this.continueDetailFocus(ids, token, false);
        return;
      }
      const controller = this.getUIContext().getFocusController();
      for (const id of ids) {
        try {
          controller.requestFocus(id);
          return;
        } catch (_) {}
      }
      this.continueDetailFocus(ids, token, true);
    }));
  }

  private continueDetailFocus(ids: string[], token: number, missed: boolean): void {
    if (!this.mounted || !this.active || token !== this.detailFocusToken) { return; }
    if (!missed) {
      if (this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES) { this.scheduleDetailFocusFrame(ids, token); }
      else { this.settleDetailFocus(false); }
      return;
    }
    if (this.detailFocusRowId(ids) !== '') {
      let existing = '';
      for (const id of ids) {
        if (this.detailRowExists(id)) { existing = id; break; }
      }
      if (existing === '') {
        // 目标行已被删除/换树：明确回退到 back() 末尾的页签或列表容器（仅此一次）。
        this.settleDetailFocus(this.detailFocusFallback !== '');
        return;
      }
      const index = this.detailRowIndex(existing);
      if (!this.detailFocusScrollTried && index >= 0 && this.detailFocusAttempts >= TIMELINE_FOCUS_WAIT_FRAMES) {
        // 恢复偏移后行仍未挂载（虚拟列表量高钳位/离屏）：滚动到目标索引让其挂载并给出可见反馈。
        this.detailFocusScrollTried = true;
        try { this.scroll.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}
      }
      if (this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES) {
        this.scheduleDetailFocusFrame(ids, token);
      } else if (existing.startsWith('desktopTimelineReport-')) {
        // R23-6：标尺报告行不是虚拟列表行（全量块、带稳定 id）；超限仍不可聚焦（例如暂不在标尺可视时间窗）时回退报告页签，避免焦点丢失。
        this.settleDetailFocus(existing !== '' && this.detailFocusFallback !== '');
      } else {
        // 行仍在数据中但迟迟不可聚焦：不把焦点强行落到列表容器（不抢用户焦点）。
        this.settleDetailFocus(false);
      }
      return;
    }
    if (this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES) {
      this.scheduleDetailFocusFrame(ids, token);
    } else {
      this.settleDetailFocus(false);
    }
  }

  private restoreDiscussion(): void {
    const key = this.actionKey();
    this.applyDiscussionDraft(key, this.draftBook?.read(this.sessionId, key) ?? EMPTY_TIMELINE_DISCUSSION);
  }

  private isDiscussionOpen(scope: DesktopTimelineDiscussionTarget): boolean {
    return this.discussionDraft.open && desktopTimelineDiscussionKey(scope) === this.draftKey;
  }

  private toggleDiscussion(scope: DesktopTimelineDiscussionTarget): void {
    if (!this.canWrite()) { return; }
    const key = desktopTimelineDiscussionKey(scope);
    if (key !== this.draftKey || this.discussionDraft.busy) { return; }
    const draft = this.discussionDraft;
    this.draftBook?.write(this.sessionId, key, {
      open: !draft.open, text: draft.text, id: draft.id, busy: false, notice: draft.notice
    });
    if (!draft.open) { this.focusDiscussion(scope); }
  }

  private editDiscussion(scope: DesktopTimelineDiscussionTarget, value: string): void {
    if (!this.canWrite() || !this.isDiscussionOpen(scope) || this.discussionDraft.busy ||
        value === this.discussionDraft.text) { return; }
    this.draftBook?.write(this.sessionId, this.draftKey, { open: true, text: value, id: '', busy: false, notice: '' });
  }

  private cancelDiscussion(scope: DesktopTimelineDiscussionTarget): void {
    if (!this.isDiscussionOpen(scope) || this.discussionDraft.busy) { return; }
    this.draftBook?.write(this.sessionId, this.draftKey, EMPTY_TIMELINE_DISCUSSION);
  }

  private parentPriority(scope: DesktopTimelineDiscussionTarget): string {
    const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === scope.tree);
    const task = tree?.tasks.find((row: DesktopTimelineTask): boolean => row.id === scope.id);
    return tree?.tasks.find((row: DesktopTimelineTask): boolean => row.id === task?.parent)?.priority ?? '';
  }

  private priorityMenuKey(scope: DesktopTimelineDiscussionTarget): string {
    const task = this.task(this.target());
    return (task?.ownPriority ?? '') + ':' + (task?.priority ?? '') + ':' + this.parentPriority(scope);
  }

  private async refreshEditedTimeline(): Promise<void> {
    const host = this.host;
    if (host !== undefined && this.active && this.mounted) {
      await this.readBaseline(host, { 'sessionId': this.sessionId }, this.generation);
    }
  }

  private async setPriority(scope: DesktopTimelineDiscussionTarget, priority: string | null): Promise<void> {
    const host = this.host;
    const task = this.task(this.target());
    if (!this.canWrite() || host === undefined || this.actionKey() !== desktopTimelineDiscussionKey(scope) ||
      scope.kind !== 'task' || task === undefined ||
      task.ownPriority === (priority ?? '')) { return; }
    this.editBusy = true;
    this.actionStatus = '';
    this.actionScope = desktopTimelineDiscussionKey(scope);
    const payload: Record<string, Object | null> = {
      'action': 'priority', 'sessionId': this.sessionId, 'tree': scope.tree, 'task': scope.id, 'priority': priority
    };
    const reply = await host.editTimeline(payload);
    if (!this.mounted) { return; }
    if (!reply.ok || getString(reply.value, 'action') !== 'priority') {
      this.actionStatus = this.resourceText($r('app.string.desktop_timeline_priority_unconfirmed'));
    }
    await this.refreshEditedTimeline();
    if (this.mounted) { this.editBusy = false; }
  }

  private resourceText(resource: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private noticeLabels(): DesktopTimelineNoticeLabels {
    return {
      header: this.resourceText($r('app.string.desktop_timeline_notice_title')),
      report: this.resourceText($r('app.string.desktop_timeline_report_label')),
      task: this.resourceText($r('app.string.desktop_timeline_task_target')),
      tree: this.resourceText($r('app.string.desktop_timeline_task_tree')),
      progress: this.resourceText($r('app.string.desktop_timeline_report_progress')),
      uncertainties: this.resourceText($r('app.string.desktop_timeline_report_unknowns')),
      actions: this.resourceText($r('app.string.desktop_timeline_report_actions')),
      reference: this.resourceText($r('app.string.desktop_timeline_discussion_reference')),
      instructions: this.resourceText($r('app.string.desktop_timeline_discussion_instructions')),
      message: this.resourceText($r('app.string.desktop_timeline_discussion_message'))
    };
  }

  private async saveDiscussion(scope: DesktopTimelineDiscussionTarget): Promise<void> {
    const host = this.host;
    const drafts = this.draftBook;
    const draft = this.discussionDraft;
    const message = draft.text.trim();
    if (!this.canWrite() || host === undefined || drafts === undefined || !this.isDiscussionOpen(scope) ||
      draft.busy || !message || message.length > TIMELINE_DISCUSSION_LIMIT) { return; }
    const session = this.sessionId;
    const key = desktopTimelineDiscussionKey(scope);
    const id = draft.id || randomUuid();
    const labels = this.noticeLabels();
    const notify = this.onNotify;
    const failed = this.resourceText($r('app.string.desktop_timeline_edit_failed'));
    const saved = this.resourceText($r('app.string.desktop_timeline_discussion_saved'));
    const unconfirmed = this.resourceText($r('app.string.desktop_timeline_discussion_notify_unknown'));
    const payload: Record<string, Object> = {
      'action': 'annotate', 'sessionId': session, 'id': id,
      'target': desktopTimelineDiscussionPayload(scope), 'text': message
    };
    drafts.write(session, key, { open: true, text: draft.text, id: id, busy: true, notice: '' });
    let result: RpcResult | undefined;
    try { result = await host.editTimeline(payload); } catch (_) {}
    const annotation = getRecord(result?.value, 'annotation');
    const pendingReply = getField(annotation, 'reply') === null;
    if (!result?.ok || getString(result.value, 'action') !== 'annotate' ||
      !desktopTimelineOwnAnnotation(annotation, id, scope, message) ||
      (!pendingReply && getRecord(annotation, 'reply') === undefined)) {
      drafts.write(session, key, { open: true, text: draft.text, id: id, busy: false,
        notice: result?.error?.message || failed });
      return;
    }
    let notified = true;
    if (pendingReply) {
      const text = desktopTimelineDiscussionNotice(scope, id, message, getRecord(result.value, 'context'), labels);
      try { notified = (await notify(session, text)).length === 0; } catch (_) { notified = false; }
    }
    drafts.write(session, key, { open: false, text: '', id: '', busy: false, notice: notified ? saved : unconfirmed });
    if (this.mounted && this.sessionId === session) { await this.refreshEditedTimeline(); }
  }

  private playbackHint(state: DesktopTimelinePlayback): Resource {
    if (this.editBusy) { return $r('app.string.desktop_timeline_control_sending'); }
    if (state.waiting) {
      return getString(getRecord(state.receipt, 'control'), 'delivery') === 'unknown' ?
        $r('app.string.desktop_timeline_delivery_unknown') : $r('app.string.desktop_timeline_control_waiting_hint');
    }
    if (state.retry) { return $r('app.string.desktop_timeline_control_unconfirmed_hint'); }
    return $r('app.string.desktop_timeline_control_hint');
  }

  private playbackIcon(state: DesktopTimelinePlayback): Resource {
    if (state.complete) { return $r('app.media.dsh_dock_check'); }
    return state.intent === 'pause' ? $r('app.media.dsh_dock_pause') : $r('app.media.dsh_dock_play');
  }

  @Builder
  private ControlButton(scope: DesktopTimelineDiscussionTarget, state: DesktopTimelinePlayback) {
    if (this.writable && (scope.kind === 'task' || state.available)) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 5 }) {
          Image(this.playbackIcon(state)).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
          Text(this.playbackLabel(scope, state)).fontSize(Fs.CAPTION)
        }
      }.height(30).key(scope.kind === 'task' ? 'desktopTimelineTaskControl' : 'desktopTimelineTreeControl')
        .enabled(this.canWrite() && state.available && !state.waiting)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText(this.playbackLabel(scope, state)).accessibilityDescription(this.playbackHint(state))
        .bindTips(this.playbackHint(state), { appearingTime: 480, enableArrow: false,
          systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial })
        .onClick((): void => { this.sendControl(scope); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
    }
  }

  @Builder
  private TreeControl(scope: DesktopTimelineDiscussionTarget) {
    ForEach([this.playbackKey(scope)], (_key: string): void => {
      this.ControlButton(scope, this.playback(scope))
    }, (key: string): string => key)
    if (this.actionStatus && this.actionScope === desktopTimelineDiscussionKey(scope)) {
      Text(this.actionStatus).key('desktopTimelineTreeControlStatus').width('100%')
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
    }
  }

  @Builder
  private EditFooter(scope?: DesktopTimelineDiscussionTarget) {
    if (scope !== undefined && this.writable) {
      Column({ space: 7 }) {
        if (this.isDiscussionOpen(scope)) {
          Text($r('app.string.desktop_timeline_discussion_add')).width('100%').fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
          TextArea({ text: this.discussionDraft.text, placeholder: $r('app.string.desktop_timeline_discussion_placeholder') })
            .key('desktopTimelineDiscussionText').id(this.discussionFocusId()).height(94).width('100%').fontSize(Fs.COMPACT)
            .maxLength(TIMELINE_DISCUSSION_LIMIT).enabled(this.canWrite() && !this.discussionDraft.busy)
            .accessibilityText($r('app.string.desktop_timeline_discussion_add'))
            .onChange((value: string): void => { this.editDiscussion(scope, value); })
          Row({ space: 6 }) {
            Text($r('app.string.desktop_timeline_count', this.discussionDraft.text.length, TIMELINE_DISCUSSION_LIMIT))
              .fontSize(Fs.CAPTION_XS).fontColor($r('sys.color.font_secondary')).layoutWeight(1)
            Button($r('app.string.desktop_timeline_discussion_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopTimelineDiscussionCancel').height(30).enabled(!this.discussionDraft.busy)
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .onClick((): void => { this.cancelDiscussion(scope); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
            Button($r('app.string.desktop_timeline_save'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopTimelineDiscussionSave').height(30)
              .enabled(this.canWrite() && !this.discussionDraft.busy && this.discussionDraft.text.trim().length > 0)
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .onClick((): void => { this.saveDiscussion(scope); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
          }.width('100%')
        }
        Row({ space: 6 }) {
          if (scope.kind === 'task') {
            ForEach([this.priorityMenuKey(scope)], (_key: string): void => {
              DesktopTimelinePriorityControl({ current: this.task(this.target())?.priority ?? '',
                own: this.task(this.target())?.ownPriority ?? '', inherited: this.parentPriority(scope),
                allowed: this.canWrite(),
                onSelect: (priority: string | null): void => { this.setPriority(scope, priority); } })
            }, (key: string): string => key)
            ForEach([this.playbackKey(scope)], (_key: string): void => {
              this.ControlButton(scope, this.playback(scope))
            }, (key: string): string => key)
          }
          Button($r('app.string.desktop_timeline_discussion_add'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTimelineDiscuss').height(30).enabled(this.canWrite() && !this.discussionDraft.busy)
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .accessibilitySelected(this.isDiscussionOpen(scope)).onClick((): void => { this.toggleDiscussion(scope); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
          if (this.editBusy || this.discussionDraft.busy) {
            LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary'))
          }
        }.width('100%')
        if (this.discussionDraft.notice) {
          Text(this.discussionDraft.notice).key('desktopTimelineDiscussionStatus').width('100%')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
        if (this.actionStatus && this.actionScope === desktopTimelineDiscussionKey(scope)) {
          Text(this.actionStatus).key('desktopTimelineEditStatus').width('100%')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
      }.width('100%').padding({ top: 12 }).alignItems(HorizontalAlign.Start)
        // WebUI .timeline-detail-actions：padding-top 12、0.5px border-l1（R15 V15-01 / D15-07 发丝线走语义令牌）。
        .borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l1'))
    }
  }

  private time(value: number): string { return new Date(value).toLocaleString(); }

  private targetAnnotations(kind: string, tree: string, id: string): Object[] {
    return this.view.annotations.filter((entry: Object): boolean => {
      const target = getRecord(entry, 'target');
      return getString(target, 'kind') === kind && (kind === 'report' ? getString(target, 'report') === id :
        getString(target, 'tree') === tree && (kind !== 'task' || getString(target, 'task') === id));
    });
  }

  @Builder
  private Tab(label: Resource, id: string, key: string, count?: number) {
    // WebUI `timeline.css:70-108`：文字页签（500 字重、selected business-primary）+ 2px 选中底线
    // 压在容器 0.5 border-l1 上；计数为 9.75/10 + 3/5 内距、r5 的 layer1 小药丸。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Stack({ alignContent: Alignment.Bottom }) {
        Row({ space: 6 }) {
          Text(label).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .tab 13/20
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tab === id ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary'))
          if (count !== undefined) {
            Text(String(count)).fontSize(DESKTOP_TL_TAB_COUNT_FONT).lineHeight(DESKTOP_TL_TAB_COUNT_LINE) // token-exempt: WebUI .tabCount 9.75/10
              .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
              .padding({ left: 5, right: 5, top: 3, bottom: 3 }).borderRadius(5) // token-exempt: WebUI .tabCount 3/5 内距 / r5
              .backgroundColor($r('app.color.desktop_surface_layer1'))
              .accessibilityLevel('no')
          }
        }.alignItems(VerticalAlign.Center).padding({ top: 10, bottom: 12 }) // token-exempt: WebUI .tab 10/12 内距
        if (this.tab === id) {
          Row().width('100%').height(2).borderRadius(2) // token-exempt: WebUI 页签选中底线 2px
            .backgroundColor($r('app.color.desktop_state_business_primary')).offset({ y: 1 }) // token-exempt: 压住 0.5 底线 1px
        }
      }
    }
      .key(key).id(key).height(32).layoutWeight(1).focusable(true).tabIndex(this.tab === id ? 0 : -1)
      .height(44).layoutWeight(0) // token-exempt: WebUI 页签 42 + 2px 底线高度
      .padding(0).borderRadius(0).backgroundColor(Color.Transparent) // token-exempt: WebUI 文字页签无底色无圆角
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilitySelected(this.tab === id)
      .onKeyEvent((event: KeyEvent): boolean => this.tabKey(event, id))
      .onClick((): void => { this.selectTab(id); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
  }

  @Builder
  private TaskRow(tree: DesktopTimelineTree, task: DesktopTimelineTask) {
    // WebUI timeline.css:149-152：顶层 ul.timeline-tasks 无缩进/无竖线；每层嵌套 ul 增加 margin-inline-start 11 +
    // border-inline-start 1.5 + padding-inline-start 12（24.5px/级）。行内容起点 4 + 24.5*depth（.timeline-task padding 4）；
    // 竖线仅嵌套层级 k=1..depth 在 x=11+24.5*(k-1)；li:before top:26 长 12、起点 = 横杈 12.5+24.5*(depth-1)；
    // 任务行 gap 6、min-height 52、r12、padding 4、hover bg-layer-1。
    Stack({ alignContent: Alignment.TopStart }) {
      ForEach(this.taskGuides(task.depth), (index: number): void => {
        Row().width(1.5).height('100%').backgroundColor($r('app.color.desktop_timeline_line'))
          .position({ x: DESKTOP_TL_TREE_LINE_BASE + index * DESKTOP_TL_TREE_STEP, y: 0 })
          .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
      }, (index: number): string => String(index))
      if (task.depth > 0) {
        Row().width(12).height(1.5).backgroundColor($r('app.color.desktop_timeline_line'))
          .position({ x: DESKTOP_TL_TREE_BRANCH_BASE + (this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26 })
          .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
      }
      Row({ space: 6 }) {
        if (task.children > 0) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('sys.color.font_secondary'))
              .rotate({ angle: this.isFolded(task.id) ? 0 : 90 }).accessibilityLevel('no')
          }.width(20).height(28).padding(0).key('desktopTimelineFold-' + task.id)
            .focusOnTouch(false).focusBox(desktopFocusBox())
            // WebUI TaskTree.tsx:181-188：aria-expanded={expanded}。
            .accessibilityStateDescription(this.isFolded(task.id) ?
              $r('app.string.desktop_a11y_section_collapsed') : $r('app.string.desktop_a11y_section_expanded'))
            .accessibilityText($r('app.string.desktop_a11y_timeline_fold', task.title)).onClick((): void => { this.fold(task.id); }).hoverEffect(HoverEffect.None)
        } else {
          // WebUI timeline.css:154-158：叶子 20×28 容器；done 为 14px 对勾，其余 6×6 空心环（仅 active 实心）。
          Stack({ alignContent: Alignment.Center }) {
            if (task.status === 'done') {
              Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
                .colorFilter(this.taskDotColor(task.status)).accessibilityLevel('no')
            } else {
              Row().width(6).height(6).borderRadius(Radius.PILL)
                .border({ width: 1, color: this.taskDotColor(task.status) })
                .backgroundColor(task.status === 'active' ? this.taskDotColor(task.status) : Color.Transparent)
                .accessibilityLevel('no')
            }
          }.width(20).height(28)
        }
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Column({ space: 4 }) {
            // WebUI timeline.css:160-161 `.timeline-task-title>span` 不设字号字重 → 继承 .dsh-timeline 13/400。
            Text(task.title).fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal).width('100%')
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            Row({ space: 6 }) {
              // WebUI Tag（Tag.module.css:4-52）+ status.ts:2-8 tone 映射；任务行内 11/16、0 6 内距、999 药丸、500 字重。
              Text(desktopTimelineStatus(task.status)).fontSize(11).lineHeight(16) // token-exempt: WebUI .timeline-task small Tag 11/16
                .fontWeight(FontWeight.Medium).fontColor(this.taskStatusInk(task.status))
                .padding({ left: 6, right: 6 }).borderRadius(Radius.PILL)
                .backgroundColor(this.taskStatusFill(task.status))
              if (task.priority) {
                Text(task.priority).fontSize(Fs.MICRO).fontColor(this.taskPriorityColor(task.priority))
                  .fontWeight(FontWeight.Medium).lineHeight(14.3) // token-exempt: WebUI .timeline-priority-badge line-height 1.3 (11*1.3)
                  .padding({ left: 5, right: 5, top: 1, bottom: 1 }).borderRadius(4) // token-exempt: WebUI .timeline-priority-badge 1px 5px / 4px
                  .backgroundColor(this.taskPriorityBackground(task.priority))
              }
              if (task.note) {
                Text(task.note).fontSize(DESKTOP_TL_EM78_FONT).fontColor($r('sys.color.font_secondary')).layoutWeight(1)
                  .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }.width('100%').alignItems(VerticalAlign.Center)
          }.width('100%').alignItems(HorizontalAlign.Start)
        }.layoutWeight(1).padding(3).borderRadius(Radius.M).key('desktopTimelineTask-' + task.id)
        .id('desktopTimelineTask-' + task.id).focusOnTouch(false).focusBox(desktopFocusBox())
          .padding({ top: 4, bottom: 4, left: 0, right: 0 }) // token-exempt: WebUI .timeline-task-title padding 4px 0
          .accessibilityText(task.title).onClick((): void => { this.pushDetail(tree.id, task.id); }).hoverEffect(HoverEffect.None)
        Row() {
          DesktopTimelineProgressBar({ progress: task.progress, status: task.status, label: task.title, thickness: 4,
            parts: this.segmentedProgress ? task.parts : undefined, decimals: this.progressDecimals,
            progressKey: 'desktopTimelineTaskProgress-' + task.id })
        }.width(40)
        Text(desktopTimelinePercent(task.progress, this.progressDecimals) + '%').fontSize(DESKTOP_TL_EM78_FONT)
          .fontColor($r('sys.color.font_secondary')).constraintSize({ minWidth: DESKTOP_TL_PERCENT_MIN_WIDTH }).textAlign(TextAlign.End)
      }.width('100%').constraintSize({ minHeight: 52 }) // token-exempt: WebUI .timeline-task min-height 52
        .padding({ left: DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP,
          right: 4, top: 4, bottom: 4 })
        .borderRadius(Radius.M)
        .backgroundColor(this.hoveredTask === task.id ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
        .onHover((hovered: boolean): void => {
          if (hovered) { this.hoveredTask = task.id; }
          else if (this.hoveredTask === task.id) { this.hoveredTask = ''; }
        }).hoverEffect(HoverEffect.None)
    }.width('100%')
  }

  private taskIndentLevel(depth: number): number {
    return Math.max(0, Math.min(5, depth));
  }

  private taskGuides(depth: number): number[] {
    const guides: number[] = [];
    const level = this.taskIndentLevel(depth);
    // 仅嵌套层级有竖线：WebUI `.timeline-tasks ul` 只匹配后代 ul，顶层 ul.timeline-tasks 无 border，
    // 故 depth 有 level 条（index 0..level-1 → x=11+24.5*index）。
    for (let index = 0; index < level; index++) { guides.push(index); }
    return guides;
  }

  private taskStatusTone(status: string): string {
    if (status === 'active') { return 'info'; }
    if (status === 'done') { return 'success'; }
    if (status === 'blocked') { return 'warning'; }
    if (status === 'retired') { return 'quiet'; }
    return 'neutral';
  }

  // WebUI Tag.module.css：neutral=bg-module-platform（= composer_selector_fill）+ label-secondary；
  // info/success=10% 状态色；warning=12% warn；quiet=透明底 + label-tertiary。
  private taskStatusInk(status: string): Resource {
    const tone = this.taskStatusTone(status);
    if (tone === 'info') { return $r('app.color.desktop_state_business_primary'); }
    if (tone === 'success') { return $r('app.color.desktop_state_success_primary'); }
    if (tone === 'warning') { return $r('app.color.desktop_state_warn_primary'); }
    if (tone === 'quiet') { return $r('sys.color.font_tertiary'); }
    return $r('sys.color.font_secondary');
  }

  private taskStatusFill(status: string): ResourceColor {
    const tone = this.taskStatusTone(status);
    if (tone === 'info') { return $r('app.color.desktop_state_business_background'); }
    if (tone === 'success') { return $r('app.color.desktop_state_success_background'); }
    if (tone === 'warning') { return $r('app.color.desktop_surface_warn_tint'); }
    if (tone === 'quiet') { return Color.Transparent; }
    return $r('app.color.composer_selector_fill');
  }

  private controlReceiptLabel(entry: Object): Resource {
    const control = getRecord(entry, 'control');
    switch (getString(getRecord(control, 'outcome'), 'status')) {
      case 'applied': return $r('app.string.desktop_timeline_control_applied');
      case 'completed': return $r('app.string.desktop_timeline_done');
      case 'unavailable': return $r('app.string.desktop_timeline_control_unavailable');
      case 'superseded': return $r('app.string.desktop_timeline_control_superseded');
      case 'answered': return $r('app.string.desktop_timeline_control_answered');
      default: return getString(control, 'delivery') === 'unknown' ? $r('app.string.desktop_timeline_delivery_unknown') :
        $r('app.string.desktop_timeline_control_waiting');
    }
  }

  private annotationKey(entry: Object): string {
    const control = getRecord(entry, 'control');
    const reply = getRecord(entry, 'reply');
    return (getString(entry, 'id') ?? '') + ':' + (getString(reply, 'text') ?? '') + ':' +
      (getString(control, 'delivery') ?? '') + ':' + (getString(getRecord(control, 'outcome'), 'status') ?? '');
  }

  private discussionHistory(): Object[] {
    return this.controlAnnotations().slice().reverse().sort((left: Object, right: Object): number =>
      (getNumber(right, 'createdAt') ?? 0) - (getNumber(left, 'createdAt') ?? 0));
  }

  private annotationTargetLabel(entry: Object): ResourceStr {
    const target = getRecord(entry, 'target');
    const kind = getString(target, 'kind');
    if (kind === 'report') {
      const report = this.report(getString(target, 'report') ?? '');
      if (report !== undefined) {
        return $r('app.string.desktop_timeline_discussion_report', report.level + 1,
          desktopTimelinePeriodLabel(report.savedPeriod ?? report.end - report.start),
          this.time(report.start), this.time(report.end));
      }
      return $r('app.string.desktop_timeline_missing_detail');
    }
    const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === getString(target, 'tree'));
    const missing = this.resourceText($r('app.string.desktop_timeline_missing_detail'));
    if (kind === 'tree') { return $r('app.string.desktop_timeline_discussion_tree', tree?.title ?? missing); }
    const task = getArray(tree?.raw, 'tasks')?.find((row: Object): boolean => getString(row, 'id') === getString(target, 'task'));
    return $r('app.string.desktop_timeline_discussion_task', tree?.title ?? '', getString(task, 'title') ?? missing);
  }

  private annotationStatus(entry: Object): Resource {
    if (getRecord(entry, 'control') !== undefined) { return this.controlReceiptLabel(entry); }
    return getRecord(entry, 'reply') === undefined ? $r('app.string.desktop_timeline_discussion_waiting') :
      $r('app.string.desktop_timeline_discussion_replied');
  }

  @Builder
  private Annotation(entry: Object, withTarget: boolean) {
    Column({ space: 6 }) {
      if (withTarget) {
        Text(this.annotationTargetLabel(entry)).width('100%').fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
          .key('desktopTimelineDiscussionTarget-' + (getString(entry, 'id') ?? ''))
      }
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween, alignItems: ItemAlign.Center }) {
        Text(getRecord(entry, 'control') === undefined ? $r('app.string.desktop_timeline_discussion_user') :
          $r('app.string.desktop_timeline_discussion_request')).fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
          .margin({ right: 6 })
        if (getNumber(entry, 'createdAt') !== undefined) {
          Text(this.time(getNumber(entry, 'createdAt') ?? 0)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
            .margin({ right: 6 })
        }
        Text(this.annotationStatus(entry)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
          .key((getRecord(entry, 'control') === undefined ? 'desktopTimelineDiscussionStatus-' :
            'desktopTimelineControlReceipt-') + (getString(entry, 'id') ?? ''))
      }.width('100%')
      if (getString(entry, 'text')) { MarkdownRenderer({ text: getString(entry, 'text') ?? '', onLink: this.onLink }) }
      if (getRecord(entry, 'reply') !== undefined) {
        Column({ space: 5 }) {
          Row({ space: 8 }) {
            Text($r('app.string.desktop_timeline_discussion_agent')).fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
            if (getNumber(getRecord(entry, 'reply'), 'createdAt') !== undefined) {
              Text(this.time(getNumber(getRecord(entry, 'reply'), 'createdAt') ?? 0)).fontSize(Fs.MICRO)
                .fontColor($r('sys.color.font_secondary'))
            }
          }.width('100%')
          MarkdownRenderer({ text: getString(getRecord(entry, 'reply'), 'text') ?? '', onLink: this.onLink })
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 8, top: 4, bottom: 4 })
          .border({ width: { left: 2 }, color: $r('app.color.workspace_timeline_done') })
      }
    }.key('desktopTimelineDiscussionRow-' + (getString(entry, 'id') ?? ''))
      .width('100%').padding(9).alignItems(HorizontalAlign.Start).borderRadius(Radius.S)
      .border({ width: 0.5, color: $r('app.color.workspace_border') })
  }

  @Builder
  private DiscussionRows(entries: Object[], withTarget: boolean) {
    Column({ space: 8 }) {
      ForEach(entries, (entry: Object): void => { this.Annotation(entry, withTarget) },
        (entry: Object): string => this.annotationKey(entry))
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Discussions(kind: string, tree: string, id: string) {
    Column({ space: 7 }) {
      Text($r('app.string.desktop_timeline_discussion_count', this.targetAnnotations(kind, tree, id).length))
        .width('100%').fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      if (this.targetAnnotations(kind, tree, id).length > 0) {
        this.DiscussionRows(this.targetAnnotations(kind, tree, id), false)
      } else {
        Text($r('app.string.desktop_timeline_discussion_empty')).width('100%').fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private SessionDiscussions(reportRoot: boolean) {
    if (this.controlAnnotations().length > 0) {
      Column({ space: 8 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 7 }) {
            Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
              .rotate({ angle: this.browse.discussionOpen ? 90 : 0 }).accessibilityLevel('no')
            Text($r('app.string.desktop_timeline_discussion_history', this.controlAnnotations().length)).fontSize(Fs.COMPACT)
          }
        }.key('desktopTimelineDiscussionHistoryToggle').constraintSize({ minHeight: 30 })
          // WebUI timeline.css:243 `summary`：min-height 30 / padding 4 6 / radius-md 12。
          .padding({ top: 4, bottom: 4, left: 6, right: 6 }).borderRadius(Radius.M)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.saveBrowse({ tree: this.browse.tree, folded: this.browse.folded,
            discussionOpen: !this.browse.discussionOpen }); }).hoverEffect(HoverEffect.Auto)
        if (this.browse.discussionOpen) {
          if (reportRoot) {
            Scroll() {
              this.DiscussionRows(this.discussionHistory(), true)
            }.width('100%').height(185).key('desktopTimelineDiscussionHistory')
            .fadingEdge(true)
          } else {
            Column() {
              this.DiscussionRows(this.discussionHistory(), true)
            }.width('100%').key('desktopTimelineDiscussionHistory')
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 6 })
        .border({ width: { top: 0.5 }, color: $r('app.color.workspace_border') })
    }
  }

  private canImport(): boolean { return this.canWrite() && !this.running; }

  private treeTransferOptions(tree: DesktopTimelineTree): MenuElement[] {
    const items: MenuElement[] = [];
    if (tree.tasks.some((task: DesktopTimelineTask): boolean => task.children > 0)) {
      items.push({ value: $r('app.string.desktop_timeline_expand_branches'),
        action: (): void => { this.setFolded(tree.id, []); } });
      items.push({ value: $r('app.string.desktop_timeline_collapse_branches'), action: (): void => {
        this.setFolded(tree.id, tree.tasks.filter((task: DesktopTimelineTask): boolean => task.children > 0)
          .map((task: DesktopTimelineTask): string => task.id));
      } });
    }
    if (this.writable) {
      items.push({ value: $r('app.string.desktop_timeline_import_tree'), enabled: this.canImport(),
        action: (): void => { this.openTransfer(); } });
    }
    items.push({ value: $r('app.string.desktop_timeline_export_tree'), enabled: !this.exportBusy,
      action: (): void => { this.exportTree(tree.id); } });
    if (this.writable) {
      items.push({ value: $r('app.string.desktop_timeline_remove_tree'), enabled: this.canImport(),
        action: (): void => { this.openTransfer(tree); } });
    }
    return items;
  }

  private async writeBackup(tree: DesktopTimelineTree, notes: Object[], owner: string): Promise<TimelineBackupResult> {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) {
      return { saved: false, error: this.resourceText($r('app.string.desktop_timeline_transfer_export_failed')) };
    }
    try {
      const content = desktopTimelineCheckpoint(tree.raw, notes, owner, Date.now());
      if (content === undefined || previewDesktopTimelineCheckpoint(content) === undefined) {
        return { saved: false, error: this.resourceText($r('app.string.desktop_timeline_transfer_invalid')) };
      }
      return { saved: await saveDesktopTimelineCheckpoint(context, desktopTimelineCheckpointName(tree.title), content), error: '' };
    } catch (error) {
      return { saved: false, error: this.resourceText(error instanceof Error && error.message === 'limit' ?
        $r('app.string.desktop_timeline_transfer_limit') : $r('app.string.desktop_timeline_transfer_export_failed')) };
    }
  }

  private async exportTree(id: string): Promise<void> {
    const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === id);
    if (!this.mounted || !this.active || tree === undefined || this.exportBusy) { return; }
    this.exportBusy = true;
    this.transferStatus = '';
    try {
      const result = await this.writeBackup(tree, this.view.annotations, this.sessionId);
      if (this.mounted) {
        this.transferStatus = result.saved ? this.resourceText($r('app.string.desktop_timeline_transfer_exported')) :
          result.error;
      }
    } finally {
      if (this.mounted) { this.exportBusy = false; }
    }
  }

  private async importTree(owner: string, version: number, request: DesktopTimelineImportRequest): Promise<string> {
    const host = this.host;
    if (!this.canImport() || owner !== this.sessionId || version !== this.transferVersion || host === undefined) {
      return this.resourceText($r('app.string.desktop_timeline_transfer_wait_idle'));
    }
    this.editBusy = true;
    this.transferStatus = '';
    const payload: Record<string, Object> = { 'action': 'import', 'sessionId': owner, 'id': request.id,
      'content': request.content, 'copy': request.copy, 'continue': request.proceed };
    try {
      const result = await host.editTimeline(payload);
      const tree = getString(result.value, 'tree');
      if (!this.mounted || !this.active || this.transferVersion !== version || owner !== this.sessionId) { return ''; }
      if (!result.ok || getString(result.value, 'action') !== 'import' || !tree) {
        return result.error?.message || this.resourceText($r('app.string.desktop_timeline_transfer_failed'));
      }
      this.selectTree(tree);
      this.transferStatus = this.resourceText(request.proceed && getField(result.value, 'notified') !== true ?
        $r('app.string.desktop_timeline_transfer_continue_unknown') : $r('app.string.desktop_timeline_transfer_imported'));
      await this.refreshEditedTimeline();
      return '';
    } finally {
      if (this.mounted) { this.editBusy = false; }
    }
  }

  private sameRemovalTarget(target: TimelineRemoveTarget): boolean {
    const tree = this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === target.tree.id);
    return tree !== undefined && getNumber(tree.raw, 'createdAt') === getNumber(target.tree.raw, 'createdAt');
  }

  private async backupRemoval(owner: string, version: number, target: TimelineRemoveTarget): Promise<string> {
    if (!this.mounted || this.sessionId !== owner || version !== this.transferVersion) {
      return this.resourceText($r('app.string.desktop_timeline_remove_disabled'));
    }
    const latest = !this.removeStale && this.sameRemovalTarget(target) ?
      this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === target.tree.id) : undefined;
    const result = await this.writeBackup(latest ?? target.tree,
      latest === undefined ? target.annotations : this.view.annotations, owner);
    return result.error;
  }

  private async removeTree(owner: string, version: number, target: TimelineRemoveTarget): Promise<string> {
    const host = this.host;
    const id = target.tree.id;
    if (!this.canImport() || this.removeStale || owner !== this.sessionId || version !== this.transferVersion ||
      host === undefined || !this.sameRemovalTarget(target)) {
      return this.resourceText($r('app.string.desktop_timeline_remove_disabled'));
    }
    this.editBusy = true;
    this.transferStatus = '';
    try {
      const payload: Record<string, Object> = { 'action': 'remove', 'sessionId': owner, 'tree': id };
      const reply = await host.editTimeline(payload);
      if (!this.mounted || !this.active || this.sessionId !== owner || version !== this.transferVersion) { return ''; }
      const removed = getField(reply.value, 'removed');
      if (!reply.ok || getString(reply.value, 'action') !== 'remove' || typeof removed !== 'boolean') {
        await this.refreshEditedTimeline();
        return reply.error?.message || this.resourceText($r('app.string.desktop_timeline_remove_failed'));
      }
      if (this.selectedTree()?.id === id) { this.selectTree(''); }
      if (this.browse.folded.has(id)) { this.setFolded(id, []); }
      this.taskTrail = this.taskTrail.filter((row: DesktopTimelineDetailTarget): boolean => row.tree !== id);
      this.acknowledgedControls = this.acknowledgedControls.filter((row: Object): boolean =>
        getString(getRecord(row, 'target'), 'tree') !== id);
      this.scheduleControlTimer();
      this.transferStatus = this.resourceText(removed && getField(reply.value, 'notified') !== true &&
        getField(reply.value, 'draft') !== true ? $r('app.string.desktop_timeline_remove_notice_unknown') :
        $r('app.string.desktop_timeline_removed'));
      await this.refreshEditedTimeline();
      return '';
    } finally {
      if (this.mounted) { this.editBusy = false; }
    }
  }

  @Builder
  private TransferContent(owner: string, version: number, removal?: TimelineRemoveTarget) {
    if (removal !== undefined) {
      DesktopTimelineRemoveDialog({ title: removal.tree.title, disabled: this.running || this.removeStale,
        onBusy: (busy: boolean): void => { if (this.transferVersion === version) { this.transferBusy = busy; } },
        onExport: (): Promise<string> => this.backupRemoval(owner, version, removal),
        onRemove: (): Promise<string> => this.removeTree(owner, version, removal),
        onClose: (): void => { if (this.transferVersion === version) { this.closeTransfer(); } } })
    } else {
      this.ImportContent(owner, version)
    }
  }

  @Builder
  private ImportContent(owner: string, version: number) {
    DesktopTimelineTransferDialog({ running: this.running, progressDecimals: this.progressDecimals,
      readOnly: (): boolean => !this.canImport() || owner !== this.sessionId || version !== this.transferVersion,
      onBusy: (busy: boolean): void => { if (this.transferVersion === version) { this.transferBusy = busy; } },
      onImport: (request: DesktopTimelineImportRequest): Promise<string> => this.importTree(owner, version, request),
      onClose: (): void => { if (this.transferVersion === version) { this.closeTransfer(); } } })
  }

  /** WebUI Modal.module.css:14,40：卡片 `width:min(fixed,100%)`，遮罩左右各 24 → 视口 - 48。 */
  private dialogWidth(fixed: number): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0 && Number.isFinite(rect.width)) {
          return Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48));
        }
      }
    } catch (_) {}
    return fixed;
  }

  private async openTransfer(remove?: DesktopTimelineTree): Promise<void> {
    if (!this.canImport() || this.transferOpening || this.transferDialog >= 0) { return; }
    const owner = this.sessionId;
    const version = ++this.transferVersion;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    this.transferOpening = true;
    this.transferBusy = false;
    const removal: TimelineRemoveTarget | undefined = remove === undefined ? undefined :
      { tree: remove, annotations: this.view.annotations };
    this.removeTarget = removal;
    this.removeStale = removal !== undefined && !this.sameRemovalTarget(removal);
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.TransferContent(owner, version, removal); },
        width: this.dialogWidth(420), alignment: DialogAlignment.Center, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        // WebUI TreeTransfer.tsx（import/remove 共用）渲染在 primitives Modal 内 → Modal.module.css
        // `.dialog{ border-radius: var(--dsw-radius-panel) }` = 28。
        cornerRadius: DESKTOP_RADIUS_PANEL, onWillDismiss: (action): void => { if (!this.transferBusy) { action.dismiss(); } },
        onDidDisappear: (): void => {
          if (version === this.transferVersion) {
            this.transferDialog = -1;
            this.transferBusy = false;
            this.removeTarget = undefined;
            this.transferVersion++;
          }
        }
      });
      if (this.mounted && this.active && this.sessionId === owner && version === this.transferVersion) {
        this.transferDialog = id;
      } else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.mounted && version === this.transferVersion) {
        this.transferStatus = this.resourceText($r('app.string.desktop_timeline_transfer_failed'));
      }
    } finally {
      this.transferOpening = false;
    }
  }

  private closeTransfer(): void {
    if (this.transferDialog < 0 && !this.transferOpening) { return; }
    this.transferVersion++;
    const id = this.transferDialog;
    this.transferDialog = -1;
    this.transferBusy = false;
    this.removeTarget = undefined;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  @Builder
  private TreeArrow(previous: boolean, index: number) {
    Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(previous ? $r('app.media.dsh_browser_chevron_left_outline') : $r('app.media.dsh_browser_chevron_right_outline'))
        .width(18).height(18).supportSvg2(true).accessibilityLevel('no')
    }.width(30).height(30).padding(0).key(previous ? 'desktopTimelineTreePrevious' : 'desktopTimelineTreeNext')
      .enabled(index >= 0 && index < this.view.trees.length)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilityText(previous ? $r('app.string.desktop_timeline_previous_tree') :
        $r('app.string.desktop_timeline_next_tree'))
      .onClick((): void => { this.selectAdjacent(index); }).hoverEffect(HoverEffect.Auto)
  }

  @Builder
  private TreeNavigation(tree?: DesktopTimelineTree) {
    if (this.view.trees.length > 0 && (tree !== undefined || !this.browse.tree)) {
      Row({ space: 4 }) {
        if (this.view.trees.length > 1 || tree === undefined) { this.TreeArrow(true, this.treeIndex(tree) - 1) }
        Column({ space: 2 }) {
          if (tree !== undefined) {
            Button(tree.title, { buttonStyle: ButtonStyleMode.TEXTUAL }).width('100%').key('desktopTimelineTree')
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .bindMenu(this.treeOptions(), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          } else {
            Button($r('app.string.desktop_timeline_choose_tree'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .width('100%').key('desktopTimelineTree').focusOnTouch(false).focusBox(desktopFocusBox())
              .bindMenu(this.treeOptions(), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
          if (this.view.trees.length > 1 || tree === undefined) {
            Text((this.treeIndex(tree) + 1) + ' / ' + this.view.trees.length)
              .key('desktopTimelineTreePosition').fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
          }
        }.layoutWeight(1)
        if (this.view.trees.length > 1 || tree === undefined) { this.TreeArrow(false, this.treeIndex(tree) + 1) }
        if (tree !== undefined) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true)
              .accessibilityLevel('no')
          }.width(30).height(30).padding(0)
            .key('desktopTimelineTreeMenu').accessibilityText($r('app.string.desktop_timeline_tree_options'))
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .bindMenu(this.treeTransferOptions(tree), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)
        }
      }.width('100%')
    }
  }

  // R20 任务 E：任务根列表头（树切换/概览/描述/控制条或空态），作为 List 的首个 ListItem；
  // 内部 Column space 9 与旧外层 Column space 9 完全一致，任务行改由 LazyForEach 承载。
  @Builder
  private TaskListHeader(tree?: DesktopTimelineTree) {
    Column({ space: 9 }) {
      this.TreeNavigation(tree)
      if (tree === undefined) {
        if (this.browse.tree) {
          Text($r('app.string.desktop_timeline_tree_unavailable')).width('100%').fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary'))
          if (this.view.activeTree) {
            Button($r('app.string.desktop_timeline_open_active_tree'), { buttonStyle: ButtonStyleMode.TEXTUAL })
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .onClick((): void => { this.selectTree(''); }).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
        } else {
          Text($r('app.string.desktop_timeline_no_tasks')).width('100%').fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary'))
          Text($r('app.string.desktop_timeline_plan_hint')).width('100%').fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
          if (this.writable) {
            Button($r('app.string.desktop_timeline_import_tree'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopTimelineTreeImport').enabled(this.canImport()).focusOnTouch(false).focusBox(desktopFocusBox())
              .onClick((): void => { this.openTransfer(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
        }
      } else {
        DesktopTimelineOverview({ tree: this.selectedTree(), active: this.active, running: this.running,
          decimals: this.progressDecimals, segmented: this.segmentedProgress })
        if (tree.description) { Text(tree.description).fontSize(Fs.COMPACT).width('100%') }
        this.TreeControl({ kind: 'tree', tree: tree.id, id: '' })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private levelColor(level: number): Resource {
    switch (level) {
      case 0: return $r('app.color.desktop_chart_messages');
      case 1: return $r('app.color.desktop_state_success_primary');
      case 2: return $r('app.color.desktop_state_done_primary');
      case 3: return $r('app.color.desktop_state_warn_primary');
      case 4: return $r('app.color.desktop_state_error_primary');
      default: return $r('app.color.desktop_chart_messages');
    }
  }

  // 报告行 6% 等级底 / 30% 等级描边（timeline.css:266-269 color-mix 精算为静态令牌）。
  private levelBackground(level: number): Resource {
    switch (level) {
      case 1: return $r('app.color.desktop_timeline_report_level1_background');
      case 2: return $r('app.color.desktop_timeline_report_level2_background');
      case 3: return $r('app.color.desktop_timeline_report_level3_background');
      case 4: return $r('app.color.desktop_timeline_report_level4_background');
      default: return $r('app.color.desktop_timeline_report_level0_background');
    }
  }

  private levelBorder(level: number): Resource {
    switch (level) {
      case 1: return $r('app.color.desktop_timeline_report_level1_border');
      case 2: return $r('app.color.desktop_timeline_report_level2_border');
      case 3: return $r('app.color.desktop_timeline_report_level3_border');
      case 4: return $r('app.color.desktop_timeline_report_level4_border');
      default: return $r('app.color.desktop_timeline_report_level0_border');
    }
  }

  // 圆点按 StateDot 语义；done 取 color-mix(state-success-primary 70%, label-primary)。
  private taskDotColor(status: string): Resource {
    if (status === 'active') { return $r('app.color.desktop_state_business_primary'); }
    if (status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }
    if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }
    return $r('app.color.desktop_surface_label_secondary');
  }

  private taskPriorityColor(priority: string): Resource {
    const head = priority.slice(0, 2);
    if (head === 'P0') { return $r('app.color.desktop_state_error_primary'); }
    if (head === 'P1') { return $r('app.color.desktop_state_warn_primary'); }
    if (head === 'P2') { return $r('app.color.desktop_state_business_primary'); }
    return $r('app.color.desktop_surface_label_secondary');
  }

  // WebUI `.timeline-priority-badge` background: color-mix(currentColor 8%, transparent)。
  private taskPriorityBackground(priority: string): Resource {
    const head = priority.slice(0, 2);
    if (head === 'P0') { return $r('app.color.desktop_timeline_priority_error_background'); }
    if (head === 'P1') { return $r('app.color.desktop_timeline_priority_warn_background'); }
    if (head === 'P2') { return $r('app.color.desktop_timeline_priority_business_background'); }
    return $r('app.color.desktop_timeline_priority_secondary_background');
  }

  // WebUI timeline.css:349 `.timeline-report-link:hover`：等级色 12% 混 bg-base（color-mix 精算静态令牌）。
  private levelHover(level: number): Resource {
    switch (level) {
      case 1: return $r('app.color.desktop_timeline_report_level1_hover');
      case 2: return $r('app.color.desktop_timeline_report_level2_hover');
      case 3: return $r('app.color.desktop_timeline_report_level3_hover');
      case 4: return $r('app.color.desktop_timeline_report_level4_hover');
      default: return $r('app.color.desktop_timeline_report_level0_hover');
    }
  }

  @Builder
  private ReportLinkBody(report: DesktopTimelineReport, key: string) {
    // WebUI timeline.css:266-269 `.timeline-report-link`：左 3px 等级色竖条、6% 等级底、30% 等级 0.5 描边、6px 圆点；
    // ReportDetails.tsx:95-108 顺序为 圆点 → 摘要 copy（flex:1 省略）→ 时长 time（.8em）→ chevron 14。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        Circle({ width: 6, height: 6 }).fill(this.levelColor(report.level)).accessibilityLevel('no')
        // WebUI timeline.css:44,266-269：.timeline-report-link 未设字号，继承 .dsh-timeline 13px。
        Text(report.progress[0] || $r('app.string.desktop_timeline_report_label')).layoutWeight(1)
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary')).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(desktopTimelineDuration(report.end - report.start)).fontSize(DESKTOP_TL_REPORT_TIME_FONT)
          .lineHeight(DESKTOP_TL_REPORT_TIME_LINE).fontColor($r('sys.color.font_secondary'))
        Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('sys.color.font_secondary')).accessibilityLevel('no')
      }.width('100%').padding({ left: 10, right: 10, top: 8, bottom: 8 })
    }.width('100%').constraintSize({ minHeight: 38 }).padding(0).borderRadius(Radius.M).key(key).id(key)
      // R14 R-04/P-07：hover 改为按钮自身换底色（与 WebUI .timeline-report-link:hover 等价），
      // 不再用 Stack + onAreaChange 实测高度 + 每行 hover 覆盖层。
      .backgroundColor(this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level))
      .borderWidth({ left: 3, top: 0.5, right: 0.5, bottom: 0.5 })
      .borderColor({ left: this.levelColor(report.level), top: this.levelBorder(report.level),
        right: this.levelBorder(report.level), bottom: this.levelBorder(report.level) })
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredReport = report.id; }
        else if (this.hoveredReport === report.id) { this.hoveredReport = ''; }
      }).hoverEffect(HoverEffect.None)
      .onClick((): void => { this.pushDetail('', report.id); })
  }

  @Builder
  private ReportRow(report: DesktopTimelineReport, key: string) {
    this.ReportLinkBody(report, key)
  }

  @Builder
  private TaskHistory(task: DesktopTimelineTask, key: string) {
    Column({ space: 8 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 7 }) {
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
            .rotate({ angle: this.historyKey === key ? 90 : 0 }).accessibilityLevel('no')
          Text($r('app.string.desktop_timeline_task_history')).fontSize(Fs.COMPACT)
          Text(String(task.history.length)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
        }
      }.key('desktopTimelineTaskHistoryToggle').borderRadius(Radius.M).height(34)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilityStateDescription(this.historyKey === key ?
        $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))
      .onClick((): void => { this.historyKey = this.historyKey === key ? '' : key; }).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
      if (this.historyKey === key) {
        // R27-2：历史条目列表独立子组件，@Prop task 随 view tick 更新；折叠开关留在外层不重建，焦点保持。
        TimelineTaskHistoryList({ task: this.task(this.target()), currentTitle: task.title,
          decimals: this.progressDecimals, onLink: this.onLink })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 9 })
      .border({ width: { top: 0.5 }, color: $r('app.color.workspace_border') })
  }

  @Builder
  private RevisionMetric(label: Resource, value: string, id: string) {
    Column({ space: 3 }) {
      Text(label).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
      Text(value).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).key(id)
    }.padding(8).margin({ right: 6, bottom: 6 }).constraintSize({ minWidth: 92 }).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.workspace_panel')).borderRadius(Radius.S)
  }

  @Builder
  private TaskDetail(task?: DesktopTimelineTask, target?: DesktopTimelineDetailTarget) {
    Column({ space: 9 }) {
      if (task !== undefined && target !== undefined) {
        Row({ space: 8 }) {
          Text(task.title).layoutWeight(1).fontSize(Fs.TITLE_M).fontWeight(FontWeight.Medium)
          Text(desktopTimelineStatus(task.status)).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }.width('100%')
        Text(this.view.trees.find((row: DesktopTimelineTree): boolean => row.id === target.tree)?.title ?? '')
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        if (task.description) { MarkdownRenderer({ text: task.description, onLink: this.onLink }) }
        if (task.note) { MarkdownRenderer({ text: task.note, onLink: this.onLink }) }
        DesktopTimelineTaskMetrics({ task: this.task(target), decimals: this.progressDecimals })
        if (task.details) { MarkdownRenderer({ text: task.details, onLink: this.onLink }) }
        this.Discussions('task', target.tree, target.id)
        this.TaskHistory(task, target.tree + ':' + target.id)
      } else {
        Text($r('app.string.desktop_timeline_missing_detail')).width('100%').fontSize(Fs.COMPACT)
      }
    }.key('desktopTimelineTaskDetail').width('100%').alignItems(HorizontalAlign.Start)
  }

  /** R27-2：报告详情章节行按当前报告实时解析（进度/未知项/行动项文字 tick 原地刷新，不重建详情 key）。 */
  private reportSectionLines(title: Resource, lines: string[]): string[] {
    const target = this.target();
    const live = target === undefined ? undefined : this.liveReportRecord(target.id);
    if (live === undefined) { return lines; }
    if (title.id === $r('app.string.desktop_timeline_report_progress').id) { return live.progress; }
    if (title.id === $r('app.string.desktop_timeline_report_unknowns').id) { return live.uncertainties; }
    if (title.id === $r('app.string.desktop_timeline_report_actions').id) { return live.actions; }
    return lines;
  }

  private reportSectionKey(title: Resource, lines: string[]): string {
    return JSON.stringify([title.id, this.reportSectionLines(title, lines)]);
  }

  @Builder
  private ReportSectionLines(lines: string[]) {
    Column({ space: 6 }) {
          ForEach(lines, (line: string): void => {
            Text('• ' + line).fontSize(Fs.COMPACT).width('100%').copyOption(CopyOptions.LocalDevice)
          }, (line: string, index: number): string => String(index) + ':' + line)
    }.width('100%').padding({ left: 20 })
  }

  @Builder
  private ReportSection(title: Resource, lines: string[], accent: string) {
    // WebUI timeline.css:55-56,277-278：h4 继承 13/500、margin-block 12px 4px；ul padding-inline-start 20、li margin 6px 0。
    // R14 V-17：uncertainties/userActions 标题左侧 3px 强调条（warn/business）+ padding-inline-start 8。
    // R27-2：仅章节文本行随实时内容变化重建（无聚焦节点），详情外层 ForEach key 保持稳定。
    ForEach([this.reportSectionKey(title, lines)], (_sectionKey: string): void => {
      if (this.reportSectionLines(title, lines).length > 0) {
        Column({ space: 0 }) {
          Row({ space: accent ? 8 : 0 }) {
            if (accent) {
              Row().width(3).height(20).borderRadius(1.5) // token-exempt: 3px 宽强调条几何半宽 // radius-exempt: 3px 宽胶囊半宽
                .backgroundColor(accent === 'warn' ? $r('app.color.desktop_state_warn_primary') :
                $r('app.color.desktop_state_business_primary')).accessibilityLevel('no')
            }
            Text(title).fontWeight(FontWeight.Medium).fontSize(Fs.COMPACT).layoutWeight(1)
          }.width('100%').margin({ top: 12, bottom: 4 })
          this.ReportSectionLines(this.reportSectionLines(title, lines))
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
    }, (sectionKey: string): string => sectionKey)
  }

  @Builder
  private ReportDetailHeader() {
    // WebUI DetailHeader.tsx:10-30 + timeline.css:229-231：返回 18px chevron 图标钮（30×30、p5、r12、负 6 外边距）
    // 与标题 h2（1.05em/500、flex:1）、右侧时长（.timeline-muted .85em、secondary）同排；header gap 8、下边距 12。
    // R15 V15-01：header 移入 `.timeline-summary` 卡片内部（空态同样渲染 Details 标题）。
    Row({ space: 8 }) {
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_browser_chevron_left_outline')).width(18).height(18).supportSvg2(true)
          .colorFilter(this.hoveredDetailBack ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
          .accessibilityLevel('no')
      }.key('desktopTimelineDetailBack').id(TIMELINE_DETAIL_BACK_ID).width(30).height(30).padding(5)
        .margin({ left: -6 }).borderRadius(Radius.M)
        .backgroundColor(this.hoveredDetailBack ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_timeline_back'))
        .onHover((hovered: boolean): void => { this.hoveredDetailBack = hovered; }).hoverEffect(HoverEffect.None)
        .onClick((): void => { this.back(); })
      ForEach([this.reportDetailKey()], (_key: string): void => {
        if (this.report(this.target()?.id ?? '') !== undefined) {
          Text($r('app.string.desktop_visual_followup_r12_timeline_rollup_level',
            this.report(this.target()?.id ?? '')!.level + 1)).layoutWeight(1)
            .fontSize(DESKTOP_TL_H2_FONT).fontWeight(FontWeight.Medium)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(desktopTimelineDuration(this.report(this.target()?.id ?? '')!.end -
            this.report(this.target()?.id ?? '')!.start)).fontSize(DESKTOP_TL_MUTED_FONT)
            .fontColor($r('sys.color.font_secondary'))
        } else {
          Text($r('app.string.desktop_workspace_r16_timeline_details')).layoutWeight(1)
            .fontSize(DESKTOP_TL_H2_FONT).fontWeight(FontWeight.Medium)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }, (key: string): string => key)
    }.width('100%').alignItems(VerticalAlign.Center).margin({ bottom: 12 })
  }

  // R20 任务 E（R15 P-12）：报告详情正文作为 List 首个 ListItem；元信息/章节/子报告折叠摘要。
  // 子报告行改由 build() 里报告详情 List 的 LazyForEach(this.reportListSource) 懒加载（默认折叠保持 R12-1 #2）。
  @Builder
  private ReportDetailBody(report: DesktopTimelineReport) {
    // R15 V15-01：卡片外框（padding 16 / r12 / 0.5 hairline / 顶 3px 等级色条）上移到 build() 的 `.timeline-summary` 容器，
    // 与 DetailHeader、页脚同处一卡；本构建器只负责卡片内可滚动正文（WebUI `.timeline-detail-scroll`）。
    Column({ space: 8 }) {
      Text(this.time(report.start) + ' – ' + this.time(report.end)).width('100%')
        .fontColor($r('sys.color.font_secondary')).fontSize(DESKTOP_TL_MUTED_FONT)
      // WebUI ReportDetails.tsx:67-73 + timeline.css:279：单段可换行元信息（.8em、secondary、gap 6px 16px，无 · 分隔符）。
      Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(16), cross: LengthMetrics.vp(6) } }) {
        Text($r('app.string.desktop_timeline_tool_calls', report.toolCount))
          .fontSize(DESKTOP_TL_META_FONT).fontColor($r('sys.color.font_secondary'))
        if (report.savedPeriod !== undefined) {
          Text($r('app.string.desktop_timeline_saved_period', desktopTimelineDuration(report.savedPeriod)))
            .fontSize(DESKTOP_TL_META_FONT).fontColor($r('sys.color.font_secondary'))
        }
        if (report.workMs !== undefined && report.workMs !== report.savedPeriod) {
          Text($r('app.string.desktop_timeline_work_duration', desktopTimelineDuration(report.workMs)))
            .fontSize(DESKTOP_TL_META_FONT).fontColor($r('sys.color.font_secondary'))
        }
      }.width('100%')
      this.ReportSection($r('app.string.desktop_timeline_report_progress'), report.progress, '')
      this.ReportSection($r('app.string.desktop_timeline_report_unknowns'), report.uncertainties, 'warn')
      this.ReportSection($r('app.string.desktop_timeline_report_actions'), report.actions, 'business')
      if (report.children.length > 0) {
        // WebUI ReportDetails.tsx:86-112 `<details>`（无 open 属性 → 默认折叠）+ timeline.css:264（容器上 16 内 10 + 0.5 border-l1）、
        // :243（summary h30、4/6 内距、r12、label-secondary，hover label-primary + interactive-bg-hover）、:265（列表 8px gap）。
        // summary 文本为纯文本「children · n」；保留 12px chevron 作为浏览器默认 marker 的近似（旋转 90° 表展开）。
        Column({ space: 0 }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
                .colorFilter(this.hoveredSubReports ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
                .rotate({ angle: this.subReportsOpen ? 90 : 0 }).accessibilityLevel('no')
              Text($r('app.string.desktop_visual_followup_r12_timeline_child_reports_count', report.children.length))
                .fontSize(Fs.SECONDARY).fontColor(this.hoveredSubReports ? $r('sys.color.font_primary') :
                  $r('sys.color.font_secondary'))
            }.alignItems(VerticalAlign.Center)
          }.key('desktopTimelineChildReportsToggle').constraintSize({ minHeight: 30 })
            .padding({ left: 6, right: 6, top: 4, bottom: 4 }).borderRadius(Radius.M)
            .backgroundColor(this.hoveredSubReports ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .accessibilitySelected(this.subReportsOpen)
            .onHover((hovered: boolean): void => { this.hoveredSubReports = hovered; }).hoverEffect(HoverEffect.None)
            .onClick((): void => { this.subReportsOpen = !this.subReportsOpen; this.syncReportList(); })
        }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 16 }).padding({ top: 10 })
            .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private reportCount(): number {
    if (this.reportCountView !== this.view) {
      this.reportCountView = this.view;
      this.reportCountValue = this.view.reports.filter((row: DesktopTimelineReport): boolean =>
        row.source !== 'no-activity').length;
    }
    return this.reportCountValue;
  }

  build() {
    Column({ space: 8 }) {
      Column({ space: 2 }) {
        Text($r('app.string.desktop_timeline_title')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Bold)
        Text($r('app.string.desktop_timeline_panel_guide')).fontSize(Fs.MICRO)
          .fontColor($r('sys.color.font_secondary'))
      }.key('desktopTimelinePanelHeader').width('100%').alignItems(HorizontalAlign.Start).padding({ bottom: 8 })
      Row() {
        Row({ space: 20 }) {
          this.Tab($r('app.string.desktop_timeline_task_tree'), 'tasks', 'desktopTimelineTasksTab')
          this.Tab($r('app.string.desktop_timeline_report_label'), 'reports', 'desktopTimelineReportsTab',
            this.reportCount())
        }
        Blank()
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_browser_link_outline')).width(16).height(16).supportSvg2(true)
            .accessibilityLevel('no')
        }.width(28).height(30).padding(0).key('desktopTimelineOpenWeb')
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText($r('app.string.desktop_timeline_web_actions')).onClick(this.onWeb).hoverEffect(HoverEffect.Auto)
      }.width('100%').alignItems(VerticalAlign.Bottom)
        .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
        .margin({ bottom: 20 })
      if (this.target() !== undefined && this.tab !== 'reports') {
        Row() {
          Button($r('app.string.desktop_timeline_back'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTimelineDetailBack').id(TIMELINE_DETAIL_BACK_ID).height(32).focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.back(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.COMPACT)
        }.width('100%')
      }
      if (this.failed || this.linkLost) {
        Row({ space: 6 }) {
          Text($r('app.string.desktop_timeline_link_lost')).fontSize(Fs.CAPTION).layoutWeight(1)
          Button($r('app.string.desktop_experiment_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTimelineRetry').focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.onRetry(); this.refreshEditedTimeline(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }.width('100%')
      }
      if (!this.reportsEnabled) {
        Text($r('app.string.desktop_timeline_reports_disabled')).key('desktopTimelineReportsDisabled')
          .width('100%').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
      if (this.view.error) { Text(this.view.error).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')) }
      if (this.transferStatus) {
        Text(this.transferStatus).key('desktopTimelineTransferStatus').width('100%')
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
      if (this.rulerVisited) {
        DesktopTimelineRuler({ host: this.host, active: this.active && this.rulerShown(), reports: this.view.reports,
          wheelModifierHeld: this.wheelModifierHeld,
          savedViewport: this.savedRuler,
          onViewport: (value: DesktopTimelineRulerViewport): void => {
            if (this.active && this.ownsViewport()) { this.sharedView.setRuler(value); }
          },
          onOpen: (id: string): void => { this.pushDetail('', id); } })
          .visibility(this.rulerShown() ? Visibility.Visible : Visibility.None).layoutWeight(1)
          // R14 a11y：隐藏的标尺内含可点节点；Visibility.None 仍可能留在无障碍/焦点树里，显式禁用并隐藏子树。
          .enabled(this.rulerShown())
          .accessibilityLevel(this.rulerShown() ? 'auto' : 'no-hide-descendants')
      }
      if (this.rulerShown()) { this.SessionDiscussions(true) }
      if (!this.rulerShown()) {
        if (this.tab === 'reports' && this.target() !== undefined) {
          // R20 任务 E：报告详情卡 List；R15 V15-01：WebUI ReportDetails.tsx:40-143 `<section class="timeline-summary timeline-detail-layout">`
          // 单卡包住 DetailHeader + `.timeline-detail-scroll` + `.timeline-detail-actions` 页脚；
          // timeline.css:273-274 卡片 padding 16 / 0.5 border-l1 / r12，`:has(.timeline-detail-header)` 恒有顶边 3px 等级色条
          // （空态 data-level 未设 → --timeline-level 默认 chart-messages = levelColor(0)）。
          // 报告详情正文改 List + LazyForEach，子报告行只构建可视 + cachedCount 行；
          // 仍复用 this.scroll 作滚动状态/记忆，padding 2/2/12 与旧内层 Column 一致，List space 8 对应旧 Column space 8。
          Column() {
            this.ReportDetailHeader()
            List({ space: 8, scroller: this.scroll }) {
              if (this.report(this.target()?.id ?? '') === undefined) {
                ListItem() {
                  Text($r('app.string.desktop_timeline_missing_detail')).width('100%').fontSize(Fs.COMPACT)
                    .fontColor($r('sys.color.font_secondary'))
                }.width('100%')
              } else {
                // R22-2：@Builder 按值入参不会随普通 Map 刷新；以 viewRevision 重建键恢复正文/进度/子报告计数刷新，子报告 LazyForEach 不重建。
                // R22 任务 13：ForEach 置于 List 层直接生成 ListItem；ListItem 仅允许一个直接子组件（ForEach 会被展开为多子导致编译失败）。
                ForEach([this.reportDetailKey()], (_key: string): void => {
                  ListItem() {
                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)
                  }.width('100%')
                }, (key: string): string => key)
                if (this.subReportsOpen) {
                  LazyForEach(this.reportListSource, (id: string): void => {
                    ListItem() {
                      if (this.report(id) !== undefined) { this.ReportRow(this.report(id)!, 'desktopTimelineReportChild-' + id) }
                    }.width('100%')
                  }, (id: string): string => this.reportRowKey(id))
                }
                ForEach([this.reportDetailKey()], (_key: string): void => {
                  ListItem() {
                    this.Discussions('report', '', this.target()?.id ?? '')
                  }.width('100%')
                }, (key: string): string => key)
              }
            }.key('desktopTimelineDetailViewport').id(TIMELINE_TABPANEL_ID).layoutWeight(1).width('100%').align(Alignment.TopStart)
            .focusable(true).tabIndex(0)
            .padding({ left: 2, right: 2, bottom: 12 })
            .fadingEdge(true)
            .cachedCount(6)
            .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
            .onAreaChange((_old: Area, area: Area): void => {
              this.scrollMeasured = Number(area.height) > 0;
              this.scheduleScrollRestore();
            })
            .onDidScroll((_offset: number, _state: ScrollState): void => {
              if (this.active && this.scrollMeasured && this.pendingScroll === undefined) {
                this.saveScroll(this.recordedScrollOffset());
              }
            })
            .onDisAppear((): void => { this.scrollMeasured = false; })
            if (this.writable && this.actionKey()) {
              ForEach([this.actionKey()], (_key: string): void => { this.EditFooter(this.writeScope()) },
                (key: string): string => key)
            }
          }.key('desktopTimelineReportDetail').layoutWeight(1).width('100%').alignItems(HorizontalAlign.Start)
            .padding(16).borderRadius(Radius.M)
            .border({
              width: { top: 3, left: 0.5, right: 0.5, bottom: 0.5 },
              color: {
                top: this.levelColor(this.report(this.target()?.id ?? '')?.level ?? 0),
                left: $r('app.color.desktop_hairline_l1'), right: $r('app.color.desktop_hairline_l1'),
                bottom: $r('app.color.desktop_hairline_l1')
              }
            })
        } else {
          if (this.target() === undefined) {
            // R20 任务 E（R15 P-12）：任务树根列表改 List + LazyForEach（稳定 key + cachedCount 6），
            // 只构建可视窗口 + 缓存行；List space 9 / 头部 Column space 9 复刻旧外层 Column space 9，树缩进/连接线/折叠/悬停/读屏键全部保留。
            List({ space: 9, scroller: this.scroll }) {
              ListItem() {
                this.TaskListHeader(this.selectedTree())
              }.width('100%')
              if (this.selectedTree() !== undefined) {
                LazyForEach(this.taskListSource, (task: DesktopTimelineTask): void => {
                  ListItem() {
                    this.TaskRow(this.selectedTree()!, task)
                  }.width('100%')
                }, (task: DesktopTimelineTask): string => this.taskRowKey(this.selectedTree()!, task))
              }
              if (this.controlAnnotations().length > 0) {
                ListItem() {
                  this.SessionDiscussions(false)
                }.width('100%')
              }
            }.key('desktopTimelineDetailViewport').id(TIMELINE_TABPANEL_ID).layoutWeight(1).width('100%').align(Alignment.TopStart)
            .focusable(true).tabIndex(0)
            .fadingEdge(true)
            .cachedCount(6)
            .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
            .onAreaChange((_old: Area, area: Area): void => {
              this.scrollMeasured = Number(area.height) > 0;
              this.scheduleScrollRestore();
            })
            .onDidScroll((_offset: number, _state: ScrollState): void => {
              if (this.active && this.scrollMeasured && this.pendingScroll === undefined) {
                this.saveScroll(this.recordedScrollOffset());
              }
            })
            .onDisAppear((): void => { this.scrollMeasured = false; })
          } else {
            Scroll(this.scroll) {
              Column({ space: 9 }) {
                ForEach([this.detailSceneKey()], (_revision: string): void => {
                  this.TaskDetail(this.taskDetailView(this.target()), this.target())
                }, (revision: string): string => revision)
              }.width('100%').alignItems(HorizontalAlign.Start)
                .onAreaChange((_old: Area, area: Area): void => {
                  this.scrollMeasured = Number(area.height) > 0;
                  this.scheduleScrollRestore();
                })
            }.key('desktopTimelineDetailViewport').id(TIMELINE_TABPANEL_ID).layoutWeight(1).width('100%').align(Alignment.TopStart)
            .focusable(true).tabIndex(0)
            .fadingEdge(true)
              .onDidScroll((_offset: number, _state: ScrollState): void => {
                if (this.active && this.scrollMeasured && this.pendingScroll === undefined) {
                  this.saveScroll(this.recordedScrollOffset());
                }
              })
              .onDisAppear((): void => { this.scrollMeasured = false; })
          }
        }
      }
      if (!(this.tab === 'reports' && this.target() !== undefined) && this.writable && this.actionKey()) {
        ForEach([this.actionKey()], (_key: string): void => { this.EditFooter(this.writeScope()) },
          (key: string): string => key)
      }
    }.key('desktopTimelinePane').width('100%').height('100%')
      .padding({ left: 16, right: 16, top: 16, bottom: 16 }).alignItems(HorizontalAlign.Start)
  }
}

/**
 * R27-2：任务历史展开列表。父级把当前 view 的 task 以 @Prop 传入，进度 tick 时只刷新历史条目，
 * 外层任务历史开关（desktopTimelineTaskHistoryToggle）不销毁、焦点保持。
 */
@Component
struct TimelineTaskHistoryList {
  @Prop task?: DesktopTimelineTask = undefined;
  @Prop currentTitle: string = '';
  @Prop decimals: number = 2;
  onLink: (href: string) => void = (): void => {};

  private time(value: number): string { return new Date(value).toLocaleString(); }

  private revisionProgress(row: Object): string {
    const progress = desktopTimelinePercent(getNumber(row, 'progress') ?? 0, this.decimals);
    const previous = getNumber(row, 'previousProgress');
    const before = previous === undefined ? progress : desktopTimelinePercent(previous, this.decimals);
    return before === progress ? progress + '%' : before + '% → ' + progress + '%';
  }

  private historyRevisionKey(): string {
    return this.currentTitle + ':' + JSON.stringify(this.task?.history ?? []);
  }

  @Builder
  private HistoryItems(task: DesktopTimelineTask) {
    if (task.history.length === 0) {
      Text($r('app.string.desktop_timeline_metric_history_empty')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
    }
    ForEach(task.history.slice().reverse(), (row: Object, index: number): void => {
      this.HistoryRevision(task.title, row, index)
    }, (row: Object, index: number): string => String(getNumber(row, 'at') ?? 0) + ':' + index + ':' +
      String(getNumber(row, 'progress') ?? '') + ':' + (getString(row, 'status') ?? ''))
  }

  @Builder
  private HistoryRevision(currentTitle: string, row: Object, index: number) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text(this.time(getNumber(row, 'at') ?? 0)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
        Text(desktopTimelineStatus(getString(row, 'status') ?? 'pending')).fontSize(Fs.MICRO)
          .fontColor($r('sys.color.font_secondary'))
      }.width('100%')
      if (getString(row, 'title') && getString(row, 'title') !== currentTitle) {
        Text(getString(row, 'title') ?? '').fontSize(Fs.COMPACT).width('100%')
      }
      Flex({ wrap: FlexWrap.Wrap }) {
        this.RevisionMetric($r('app.string.desktop_timeline_metric_progress'), this.revisionProgress(row),
          'desktopTimelineTaskHistoryProgress-' + index)
        this.RevisionMetric($r('app.string.desktop_timeline_metric_weight'), desktopTimelineWeight(getNumber(row, 'weight') ?? 1),
          'desktopTimelineTaskHistoryWeight-' + index)
      }.width('100%')
      if (getString(row, 'description')) { MarkdownRenderer({ text: getString(row, 'description') ?? '', onLink: this.onLink }) }
      if (getString(row, 'note')) { MarkdownRenderer({ text: getString(row, 'note') ?? '', onLink: this.onLink }) }
      if (getString(row, 'details')) { MarkdownRenderer({ text: getString(row, 'details') ?? '', onLink: this.onLink }) }
    }.width('100%').padding(9).alignItems(HorizontalAlign.Start).borderRadius(Radius.S)
      .border({ width: 0.5, color: $r('app.color.workspace_border') })
  }

  @Builder
  private RevisionMetric(label: Resource, value: string, id: string) {
    Column({ space: 3 }) {
      Text(label).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
      Text(value).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).key(id)
    }.padding(8).margin({ right: 6, bottom: 6 }).constraintSize({ minWidth: 92 }).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.workspace_panel')).borderRadius(Radius.S)
  }

  build() {
    Column({ space: 8 }) {
      ForEach([this.historyRevisionKey()], (_key: string): void => {
        if (this.task !== undefined) { this.HistoryItems(this.task) }
      }, (key: string): string => key)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
