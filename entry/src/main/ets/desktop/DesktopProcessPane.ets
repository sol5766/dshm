// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import type { AnimatorOptions, AnimatorResult, Theme } from '@kit.ArkUI';
import { settings } from '@kit.BasicServicesKit';
import { resourceManager } from '@kit.LocalizationKit';
import { DiffLineKind, patchTargetPath, toolKindOf, ToolKind, ToolState, toolSummaryOf, Fs, Radius } from 'appstate';
import type { DiffLine } from 'appstate';
import { getField, getString, parseJson } from 'connection';
import { motionDuration } from 'platform';
import { DesktopProcessGroup, DesktopToolStep } from './DesktopToolLog';
import { desktopGraphemes } from './DesktopActionCardFold';
import { desktopFileName } from './DesktopArtifacts';
import { desktopTimelineStatus } from './DesktopTimelineModel';
import { desktopTimelinePercent } from './DesktopTimelinePreferences';
import type { DesktopTimelineReceipt, DesktopTimelineReceiptTask } from './DesktopTimelineReceipt';
import { desktopProcessDiff } from './DesktopProcessDiffModel';
import type { DesktopProcessDiffFile, DesktopProcessDiffPreview, DesktopProcessDiffStage } from './DesktopProcessDiffModel';
import { DesktopSkillToolRow } from './DesktopSkillToolRow';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import type { DesktopExitedQuestion, DesktopQuestionExit } from './DesktopQuestionExit';
import type { DesktopQuestionHistoryAnswer, DesktopQuestionHistoryQuestion, DesktopQuestionHistoryRow } from './DesktopQuestionHistory';
import { desktopFocusBox } from './DesktopFocus';

export interface DesktopProcessQuestionPanel {
  label: Resource;
  queued?: DesktopQuestionHistoryRow;
}

interface DesktopProcessHeaderView {
  activity: string;
  label: string;
}

interface DesktopProcessStepPresentation {
  panels: Map<string, DesktopProcessQuestionPanel> | undefined;
  question: boolean;
  kind: ToolKind;
  title: string;
  summary: ResourceStr;
  status: string;
}

/** 分组内层 400vp Scroll 裁剪缓存：原始几何保持不变，clipTop/clipBottom 为相对整行的裁掉量。 */
interface DesktopProcessStepClip {
  x: number;
  y: number;
  width: number;
  height: number;
  contentTop: number;
  contentReady: boolean;
  stableTop: number;
}

const DESKTOP_PROCESS_BODY_MAX_HEIGHT: number = 400;
const DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS: number = 160;
/** process-activity.ts:28-31 `LIVE_TOOL_DETAIL_KEYS` 顺序。 */
const DESKTOP_PROCESS_LIVE_DETAIL_KEYS: string[] = [
  'title', 'description', 'objective', 'task', 'task_name', 'name', 'question', 'questions', 'prompt', 'message',
  'command', 'cmd', 'queries', 'query', 'pattern', 'url', 'uri', 'file_path', 'path', 'target', 'action', 'status'
];
const PROCESS_SHIMMER_STEPS: number = 48;
const PROCESS_SHIMMER_TRAVEL_STEPS: number = 32;
const PROCESS_SHIMMER_DURATION: number = 1500;
const PROCESS_SHIMMER_DELAY: number = 300;
// Shipped WebUI design-platform label-tertiary / label-secondary (same as DesktopReasoningHeader).
const PROCESS_LIGHT_INK: number = 0xFF81858C;
const PROCESS_LIGHT_HOVER_INK: number = 0xFF61666B;
const PROCESS_DARK_INK: number = 0xFFADB2B8;
const PROCESS_DARK_HOVER_INK: number = 0xFFCFD3D6;

function desktopProcessUnit(value: number): number { return Math.min(1, Math.max(0, value)); }

function desktopProcessShimmerIntensity(point: number, start: number, width: number): number {
  const position = (point - start) / width;
  return desktopProcessUnit(Math.min(position / 0.4, (1 - position) / 0.4));
}

/** label-shimmer = neutral 30%（亮）/ 45%（暗）透明叠加；与 DesktopReasoningHeader 同式，不新增颜色令牌。 */
function desktopProcessMixedInk(base: number, dark: boolean, shimmer: number, fade: number): number {
  const opacity = (dark ? 0.45 : 0.30) * shimmer;
  const sourceAlpha = (base >>> 24) / 255 * (1 - opacity);
  const alpha = sourceAlpha + opacity;
  if (alpha <= 0 || fade <= 0) { return 0; }
  const reflection = dark ? opacity * 255 : 0;
  const r = Math.round(((base >>> 16 & 255) * sourceAlpha + reflection) / alpha);
  const g = Math.round(((base >>> 8 & 255) * sourceAlpha + reflection) / alpha);
  const b = Math.round(((base & 255) * sourceAlpha + reflection) / alpha);
  return ((Math.round(alpha * fade * 255) << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

/** WebUI process-activity.ts:38-52 `normalizeLiveToolText`：空白归一 + 160 字素上限。 */
function desktopProcessLiveText(value: string): string {
  const normalized: string = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS) { return normalized; }
  const clusters: string[] = desktopGraphemes(normalized);
  if (clusters.length <= DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS) { return normalized; }
  return clusters.slice(0, DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS - 1).join('').trimEnd() + '…';
}

/** WebUI process-activity.ts:54-61 `normalizeLiveToolDetail`：字符串或全字符串数组（`, ` 连接）。 */
function desktopProcessNormalizeDetail(value: Object | undefined): string {
  if (typeof value === 'string') { return desktopProcessLiveText(value as string); }
  if (Array.isArray(value)) {
    const list: Object[] = value as Object[];
    const parts: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const item: Object = list[i];
      if (typeof item !== 'string') { return ''; }
      parts.push(item as string);
    }
    return desktopProcessLiveText(parts.join(', '));
  }
  return '';
}

/** WebUI process-activity.ts:86-94 `questionDetail`：首个带 question 文本的对象。 */
function desktopProcessQuestionDetail(value: Object | undefined): string {
  if (!Array.isArray(value)) { return ''; }
  const list: Object[] = value as Object[];
  for (let i = 0; i < list.length; i++) {
    const item: Object = list[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) { continue; }
    const detail: string = desktopProcessLiveText(getString(item, 'question') ?? '');
    if (detail.length > 0) { return detail; }
  }
  return '';
}

/**
 * WebUI process-activity.ts:119-128 `liveToolDetail`：按固定键序取首个非空文本。
 * 原生只拿到已派发的 tool/call 参数（无流式 textPrefix / args.closed 中间态），按 closed 处理，
 * 无键命中时回退工具名。
 */
function desktopProcessLiveDetail(toolName: string, rawArgs: string): string {
  const args: Object | undefined = parseJson(rawArgs);
  if (args !== undefined) {
    for (let i = 0; i < DESKTOP_PROCESS_LIVE_DETAIL_KEYS.length; i++) {
      const key: string = DESKTOP_PROCESS_LIVE_DETAIL_KEYS[i];
      const value: Object | undefined = getField(args, key);
      if (value === undefined) { continue; }
      const detail: string = key === 'questions' ? desktopProcessQuestionDetail(value) :
        desktopProcessNormalizeDetail(value);
      if (detail.length > 0) { return detail; }
    }
  }
  return desktopProcessLiveText(toolName);
}

/** processActivity.js:29-35：按出现次数降序，并列保留首次出现顺序（严格 > 扫描）。 */
function desktopProcessRank(order: string[], counts: Map<string, number>): string[] {
  const ranked: string[] = [];
  const remaining: string[] = order.slice();
  while (remaining.length > 0) {
    let best: number = 0;
    for (let i = 1; i < remaining.length; i++) {
      if ((counts.get(remaining[i]) ?? 0) > (counts.get(remaining[best]) ?? 0)) { best = i; }
    }
    ranked.push(remaining[best]);
    remaining.splice(best, 1);
  }
  return ranked;
}

function desktopProcessLowerFirst(label: string): string {
  return label.length > 0 ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

function desktopProcessFill(template: string, first: string, second: string): string {
  return template.split('%1$s').join(first).split('%2$s').join(second);
}

/** WebUI step-process.ts:28-45 `processTitle` 的拼接部分（labels 已是 top 3 的本地化 done 文案）。 */
function desktopProcessComposeTitle(labels: string[], hasMore: boolean, sharedPrefix: string,
  joinTwo: string, comma: string, more: string): string {
  if (labels.length === 0) { return ''; }
  const first: string = labels[0];
  if (labels.length === 1) { return first; }
  if (labels.length === 2) {
    const second: string = labels[1];
    const shared: boolean = sharedPrefix.length > 0 && first.startsWith(sharedPrefix) && second.startsWith(sharedPrefix);
    const tail: string = desktopProcessLowerFirst(shared ? second.slice(sharedPrefix.length) : second);
    return desktopProcessFill(joinTwo, first, tail);
  }
  let title: string = first;
  for (let i = 1; i < labels.length; i++) {
    title = title + comma + desktopProcessLowerFirst(labels[i]);
  }
  return hasMore ? desktopProcessFill(more, title, '') : title;
}

/** WebUI process-activity.ts:9-23 `activity(name)`：工具名 → 组头类别（用于 leading 图标）。 */
function desktopProcessActivity(name: string): string {
  if (name === 'read') { return 'read'; }
  if (name === 'read_image') { return 'readImage'; }
  if (name === 'grep' || name === 'glob' || name.endsWith('_inspect')) { return 'search'; }
  if (name === 'write') { return 'write'; }
  if (name === 'edit' || name === 'apply_patch') { return 'edit'; }
  if (name === 'bash' || name === 'pwsh' || name === 'exec_command' || name === 'write_stdin' ||
    name.startsWith('terminal_')) { return 'commands'; }
  if (name === 'run_code' || name === 'cua_run_code') { return 'code'; }
  if (name === 'web_search') { return 'webSearch'; }
  if (name === 'web_fetch') { return 'webFetch'; }
  if (name === 'subagent' || name.startsWith('subagent_')) { return 'subagents'; }
  if (name === 'todo_write' || name === 'create_goal' || name === 'update_goal' || name === 'get_goal') { return 'plan'; }
  if (name === 'ask_user_question' || name === 'request_user_input') { return 'questions'; }
  return 'tools';
}

@Component
export struct DesktopProcessPane {
  @Prop contentMaxWidth: number = 712;
  @Prop @Watch('syncGroupShimmer') group: DesktopProcessGroup | undefined = undefined;
  @Prop @Watch('onExpandedChange') expanded: boolean = false;
  @Prop @Watch('onGroupedChange') grouped: boolean = true;
  @Prop liveProcessDetail: boolean = false;
  @Prop localOnly: boolean = false;
  @Prop inspected: string = '';
  @Prop questionPanels: Map<string, DesktopProcessQuestionPanel> | undefined = undefined;
  @Prop expandedSkills: string[] = [];
  @Prop projectedNodeKeys: string[] = [];
  @Prop projectedNodeHeights: Map<string, number> = new Map<string, number>();
  @Prop skillInspection: boolean = false;
  @Prop bodySize: number = 14;
  @Prop bodyFamily: string = '';
  @Prop codeSize: number = 11;
  @Prop timelineDecimals: number = 2;
  @Prop codeFamily: string = 'monospace';
  onToggle: () => void = (): void => {};
  onTimelineReceipt: (tree: string, task: string) => void = (): void => {};
  onInspect: (id: string) => void = (_id: string): void => {};
  onSkillToggle: (id: string) => void = (_id: string): void => {};
  onSkillInspect: (id: string) => void = (_id: string): void => {};
  /**
   * 步骤级几何透传（wave7）：每个**具体 tool call** 的根节点用 `onAreaChange` 上报屏幕矩形，
   * 宿主据此在正文原位通道里只定位这一条 tool seat。折叠 / 卸载时回调零尺寸把该条收回。
   * 分组成员展开时附带内层 400vp Scroll 的 clipTop/clipBottom（相对整行裁掉的非负 vp 像素），
   * 无裁剪省略或传 0；完全移出视口按零尺寸撤销。
   */
  onStepAreaChange: (callId: string, x: number, y: number, width: number, height: number,
    clipTop?: number, clipBottom?: number) => void =
    (_callId: string, _x: number, _y: number, _width: number, _height: number,
      _clipTop?: number, _clipBottom?: number): void => {};
  onFile: (path: string, name: string) => void = (_path: string, _name: string): void => {};
  onOpenQuestion: (id: string) => boolean = (_id: string): boolean => false;
  private stepPresentations: WeakMap<DesktopToolStep, DesktopProcessStepPresentation> =
    new WeakMap<DesktopToolStep, DesktopProcessStepPresentation>();
  private projectedKeySource: string[] | undefined = undefined;
  private projectedKeySet: Set<string> = new Set<string>();
  @State private groupHovered: boolean = false;
  @State private groupFocused: boolean = false;
  @State private shimmerStep: number = -1;
  @State private groupLabelWidth: number = 0;
  @State private shimmerDark: boolean = false;
  @StorageProp('dshAppearanceMode') @Watch('refreshShimmerAppearance') private appearance: string = 'system';
  private shimmerMounted: boolean = false;
  private shimmerVisible: boolean = false;
  private shimmerAnimator?: AnimatorResult;
  // 同输入（宽度/步进/墨色/暗色）复用渐变对象，避免 hover 等非步进更新重建着色器。
  private shimmerCacheWidth: number = -1;
  private shimmerCacheStep: number = -2;
  private shimmerCacheInk: number = -1;
  private shimmerCacheDark: boolean = false;
  private shimmerCacheStyle?: ShaderStyle = undefined;
  private bodyScroller: Scroller = new Scroller();
  private clipRows: Map<string, DesktopProcessStepClip> = new Map<string, DesktopProcessStepClip>();
  private clipViewportValid: boolean = false;
  private clipViewportTop: number = 0;
  private clipViewportHeight: number = 0;
  private clipOffset: number = 0;
  private clipGroupId: string = '';

  aboutToAppear(): void {
    this.shimmerMounted = true;
    this.clipGroupId = this.group?.id ?? '';
    this.refreshShimmerAppearance();
  }

  aboutToDisappear(): void {
    this.releaseStepClips();
    this.shimmerMounted = false;
    this.shimmerVisible = false;
    this.stopGroupShimmer();
  }

  private onExpandedChange(): void {
    this.releaseStepClips();
  }

  private onGroupedChange(): void {
    this.releaseStepClips();
  }

  private ensureClipGroup(): void {
    const groupId: string = this.group?.id ?? '';
    if (this.clipGroupId !== groupId) {
      this.clipGroupId = groupId;
      this.releaseStepClips();
    }
  }

  private releaseStepClips(): void {
    if (this.clipRows.size > 0) {
      this.clipRows.forEach((_clip: DesktopProcessStepClip, callId: string): void => {
        this.onStepAreaChange(callId, 0, 0, 0, 0);
      });
      this.clipRows.clear();
    }
    this.clipViewportValid = false;
    this.clipViewportTop = 0;
    this.clipViewportHeight = 0;
    this.clipOffset = 0;
  }

  onWillApplyTheme(_theme: Theme): void {
    // 主题 / 资源配置刷新（含语言切换触发的页面资源重解析）后丢弃行派生文案缓存，下次按新语言重建。
    this.stepPresentations = new WeakMap<DesktopToolStep, DesktopProcessStepPresentation>();
    if (this.shimmerMounted) {
      Promise.resolve().then((): void => { if (this.shimmerMounted) { this.refreshShimmerAppearance(); } });
    }
  }

  private refreshShimmerAppearance(): void {
    if (this.appearance === 'dark' || this.appearance === 'light') {
      this.shimmerDark = this.appearance === 'dark';
      return;
    }
    try {
      this.shimmerDark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) {}
  }

  /** WebUI TextShimmer active = !closed；关闭态立即停表，避免后台/折叠组持续动画。 */
  private groupShimmerActive(): boolean {
    return this.group !== undefined && this.group.closed !== true;
  }

  private shimmerMotionAllowed(): boolean {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return false; }
    try {
      const value = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
        settings.domainName.DEVICE_SHARED);
      return value.length === 0 || Number(value) !== 0;
    } catch (_) { return true; }
  }

  private stopGroupShimmer(): void {
    const animator = this.shimmerAnimator;
    this.shimmerAnimator = undefined;
    if (animator !== undefined) {
      animator.onFrame = (_: number): void => {};
      animator.cancel();
    }
    if (this.shimmerStep !== -1) { this.shimmerStep = -1; }
  }

  private syncGroupShimmer(): void {
    this.ensureClipGroup();
    if (!this.shimmerMounted || !this.shimmerVisible || !this.groupShimmerActive()) {
      this.stopGroupShimmer();
      return;
    }
    if (this.shimmerAnimator !== undefined || !this.shimmerMotionAllowed()) { return; }
    const options: AnimatorOptions = { duration: PROCESS_SHIMMER_DURATION, easing: 'linear', delay: PROCESS_SHIMMER_DELAY,
      fill: 'none', direction: 'normal', iterations: -1, begin: 0, end: 1 };
    const animator = this.getUIContext().createAnimator(options);
    this.shimmerAnimator = animator;
    animator.onFrame = (progress: number): void => {
      if (this.shimmerAnimator !== animator) { return; }
      const rawStep = Math.floor(desktopProcessUnit(progress) * PROCESS_SHIMMER_STEPS);
      const step = rawStep < PROCESS_SHIMMER_TRAVEL_STEPS ? rawStep : -1;
      if (this.shimmerStep !== step) { this.shimmerStep = step; }
    };
    animator.play();
  }

  private processInkNumber(): number {
    if (this.shimmerDark) { return this.groupHovered ? PROCESS_DARK_HOVER_INK : PROCESS_DARK_INK; }
    return this.groupHovered ? PROCESS_LIGHT_HOVER_INK : PROCESS_LIGHT_INK;
  }

  private groupShimmer(): ShaderStyle {
    const width = this.groupLabelWidth;
    const moving = this.groupShimmerActive() && this.shimmerStep >= 0;
    if (!moving || width <= 0) { return new ColorShaderStyle(this.processInkNumber()); }
    const ink = this.processInkNumber();
    const dark = this.shimmerDark;
    const step = this.shimmerStep;
    const cachedStyle: ShaderStyle | undefined = this.shimmerCacheStyle;
    if (cachedStyle !== undefined && this.shimmerCacheWidth === width &&
      this.shimmerCacheStep === step && this.shimmerCacheInk === ink && this.shimmerCacheDark === dark) {
      return cachedStyle;
    }
    const band = width * (2 * step / PROCESS_SHIMMER_TRAVEL_STEPS - 1);
    // edges 升序且 band/width 为常量 ⇒ stop 严格递增，直接按序拼出排序后的断点（无需 sort）。
    const positions: number[] = [0];
    for (const edge of [0, 0.4, 0.6, 1]) {
      const stop = (band + width * edge) / width;
      if (stop > 0 && stop < 1) { positions.push(stop); }
    }
    positions.push(1);
    const colors: Array<[ResourceColor, number]> = [];
    for (const position of positions) {
      const color = desktopProcessMixedInk(ink, dark,
        desktopProcessShimmerIntensity(width * position, band, width), 1);
      colors.push(['#' + color.toString(16).padStart(8, '0'), position]);
    }
    const options: LinearGradientOptions = { angle: 105, colors: colors };
    const style = new LinearGradientStyle(options);
    this.shimmerCacheWidth = width;
    this.shimmerCacheStep = step;
    this.shimmerCacheInk = ink;
    this.shimmerCacheDark = dark;
    this.shimmerCacheStyle = style;
    return style;
  }

  /** ChatGroupSeat.module.css:13,23-27：组头默认 label-tertiary，hover 才升 secondary。 */
  private groupInk(): ResourceColor {
    return this.groupHovered ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary');
  }

  /** 非 hover 基准墨色；行 hover 升档由 DesktopProcessStepRow 的局部状态承担，父层不再共享 hover 状态。 */
  private rowInk(_row: DesktopToolStep): ResourceColor {
    return $r('sys.color.font_tertiary');
  }

  /** 失败/中止的行由色泽表达状态，摘要不再追加可见状态词（ToolRow.module.css:166-173）。 */
  private summaryInk(row: DesktopToolStep): ResourceColor {
    if (row.questionExit?.interrupted) { return $r('app.color.desktop_state_warn_label'); }
    if (row.item.toolState === ToolState.FAILED || row.item.toolState === ToolState.REJECTED) {
      return $r('app.color.desktop_state_error_primary');
    }
    return this.rowInk(row);
  }

  /** 状态词只留给读屏（ToolRow.tsx:461 的 visuallyHidden）。 */
  private stateResource(row: DesktopToolStep): Resource {
    if (row.interrupted) { return $r('app.string.model_tool_state_interrupted'); }
    const state = row.item.toolState;
    if (state === ToolState.PENDING) { return $r('app.string.model_tool_state_pending'); }
    if (state === ToolState.RUNNING) { return $r('app.string.model_tool_state_running'); }
    if (state === ToolState.FAILED) { return $r('app.string.model_tool_state_failed'); }
    if (state === ToolState.REJECTED) { return $r('app.string.model_tool_state_rejected'); }
    return $r('app.string.model_tool_state_success');
  }

  private resolveStatusText(row: DesktopToolStep): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync(this.stateResource(row).id);
  }

  private statusText(row: DesktopToolStep): string {
    return this.stepPresentation(row).status;
  }

  private titleText(row: DesktopToolStep): string {
    return this.stepPresentation(row).title;
  }

  /**
   * 行级派生文案（标题 / 摘要 / 状态 / 类别 / 是否结构化提问）按行对象缓存：
   * 同一轮构建里 titleText / structuredQuestion / stepSummaryOrBlank 会被读取多次，
   * 且 toolSummaryOf / patchTargetPath 都是纯函数；只有 questionPanels 换引用或行对象换新时才重算。
   */
  private stepPresentation(row: DesktopToolStep): DesktopProcessStepPresentation {
    const cached = this.stepPresentations.get(row);
    if (cached !== undefined && cached.panels === this.questionPanels) { return cached; }
    const panels = this.questionPanels;
    const queued = panels?.get(row.id)?.queued;
    const question = row.questionExit !== undefined || queued !== undefined;
    const kind = toolKindOf(row.item.toolName);
    let target = '';
    let targetReady = false;
    let title = row.item.toolName;
    if (question) {
      title = this.resourceText($r('app.string.desktop_question_tool_title'));
    } else if (kind === ToolKind.EDIT || kind === ToolKind.WRITE) {
      target = patchTargetPath(row.item.toolArgs);
      targetReady = true;
      if (target.length > 0) {
        const label: string = this.kindLabel(ToolKind.EDIT);
        title = label.length > 0 ? label + ' ' + desktopFileName(target) : desktopFileName(target);
      }
    }
    let summary: ResourceStr;
    if (queued !== undefined) {
      const answered = queued.answers.filter((answer: DesktopQuestionHistoryAnswer): boolean =>
        answer.selected.length > 0 || (answer.custom ?? '') !== '').length;
      summary = $r('app.string.desktop_question_tool_answered_count', answered, queued.answers.length);
    } else if (row.questionExit === undefined) {
      summary = toolSummaryOf(kind, row.item.toolArgs);
    } else {
      summary = row.questionExit.interrupted ? $r('app.string.desktop_question_tool_interrupted') :
        $r('app.string.desktop_question_tool_cancelled');
    }
    if (typeof summary === 'string' && summary.length > 0) {
      if (!targetReady) {
        target = patchTargetPath(row.item.toolArgs);
        targetReady = true;
      }
      if (target.length > 0 && summary === desktopFileName(target)) { summary = ''; }
    }
    const status = question ? '' : this.resolveStatusText(row);
    const entry: DesktopProcessStepPresentation = {
      panels: panels,
      question: question,
      kind: kind,
      title: title,
      summary: summary,
      status: status
    };
    this.stepPresentations.set(row, entry);
    return entry;
  }

  /** 类别名（与 ToolCard 的徽标同一个资源键，语言随系统）。 */
  private kindLabel(kind: ToolKind): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    if (manager === undefined) { return ''; }
    if (kind === ToolKind.WRITE) { return manager.getStringSync($r('app.string.model_tool_kind_write').id); }
    if (kind === ToolKind.EDIT) { return manager.getStringSync($r('app.string.model_tool_kind_edit').id); }
    if (kind === ToolKind.READ) { return manager.getStringSync($r('app.string.model_tool_kind_read').id); }
    return '';
  }

  /**
   * ChatGroupSeat.tsx:106-119 + processActivity()：一次遍历得到排名类别、最新运行工具与标题。
   * 关闭组取 processTitle（top 3 排名类别，并列保留首次出现）；进行中组取最新运行工具类别
   * （liveProcessDetail 时以 separator 拼入 160 字素归一后的 liveToolDetail）；无运行工具时取
   * thinkingTitle（无类别或仅 context → thinking，否则 thinkingNext + processTitle）。
   */
  private processHeader(): DesktopProcessHeaderView {
    const steps: DesktopToolStep[] = this.group?.steps ?? [];
    const counts: Map<string, number> = new Map<string, number>();
    const order: string[] = [];
    let running: DesktopToolStep | undefined = undefined;
    for (let i = 0; i < steps.length; i++) {
      const step: DesktopToolStep = steps[i];
      const activity: string = desktopProcessActivity(step.item.toolName);
      const prior: number | undefined = counts.get(activity);
      if (prior === undefined) {
        order.push(activity);
        counts.set(activity, 1);
      } else {
        counts.set(activity, prior + 1);
      }
      if (!step.interrupted && step.item.toolState === ToolState.RUNNING &&
        (running === undefined || step.sequence >= running.sequence)) { running = step; }
    }
    const ranked: string[] = desktopProcessRank(order, counts);
    const closed: boolean = this.group?.closed === true;
    let activity: string = 'thinking';
    let label: string = '';
    if (closed) {
      activity = ranked.length > 0 ? ranked[0] : 'thinking';
      label = this.processTitle(ranked);
    } else if (running !== undefined) {
      activity = desktopProcessActivity(running.item.toolName);
      label = this.resourceText(this.activityResource(activity));
      // ChatGroupSeat.tsx:117-118：detailed 且未关闭时，运行摘要与标题同一行（separator）。
      const detail: string = this.liveProcessDetail ?
        desktopProcessLiveDetail(running.item.toolName, running.item.toolArgs) : '';
      if (detail.length > 0) { label = label + this.resourceText($r('app.string.desktop_process_separator')) + detail; }
    } else {
      activity = 'thinking';
      label = this.thinkingTitle(ranked);
    }
    return { activity: activity, label: label };
  }

  /** WebUI step-process.ts:28-45 `processTitle`：top 3 排名类别的 done 文案（无类别 → done.thinking）。 */
  private processTitle(ranked: string[]): string {
    if (ranked.length === 0) { return this.resourceText($r('app.string.desktop_process_done_thinking')); }
    const labels: string[] = [];
    const top: number = ranked.length < 3 ? ranked.length : 3;
    for (let i = 0; i < top; i++) {
      labels.push(this.resourceText(this.doneResource(ranked[i])));
    }
    return desktopProcessComposeTitle(labels, ranked.length > 3,
      this.resourceText($r('app.string.desktop_process_shared_prefix')),
      this.resourceText($r('app.string.desktop_process_join_two')),
      this.resourceText($r('app.string.desktop_process_comma')),
      this.resourceText($r('app.string.desktop_process_more')));
  }

  /** WebUI step-process.ts:53-60 `thinkingTitle`：无类别/仅 context → thinking，否则 thinkingNext(title)。 */
  private thinkingTitle(ranked: string[]): string {
    if (ranked.length === 0 || ranked[0] === 'context') {
      return this.resourceText($r('app.string.desktop_process_thinking'));
    }
    return this.formatResource($r('app.string.desktop_process_thinking_next'), this.processTitle(ranked));
  }

  private doneResource(kind: string): Resource {
    if (kind === 'read') { return $r('app.string.desktop_process_done_read'); }
    if (kind === 'readImage') { return $r('app.string.desktop_process_done_read_image'); }
    if (kind === 'write') { return $r('app.string.desktop_process_done_write'); }
    if (kind === 'search') { return $r('app.string.desktop_process_done_search'); }
    if (kind === 'edit') { return $r('app.string.desktop_process_done_edit'); }
    if (kind === 'commands') { return $r('app.string.desktop_process_done_commands'); }
    if (kind === 'code') { return $r('app.string.desktop_process_done_code'); }
    if (kind === 'webSearch') { return $r('app.string.desktop_process_done_web_search'); }
    if (kind === 'webFetch') { return $r('app.string.desktop_process_done_web_fetch'); }
    if (kind === 'subagents') { return $r('app.string.desktop_process_done_subagents'); }
    if (kind === 'plan') { return $r('app.string.desktop_process_done_plan'); }
    if (kind === 'questions') { return $r('app.string.desktop_process_done_questions'); }
    if (kind === 'tools') { return $r('app.string.desktop_process_done_tools'); }
    if (kind === 'context') { return $r('app.string.desktop_process_done_context'); }
    return $r('app.string.desktop_process_done_thinking');
  }

  private activityResource(activity: string): Resource {
    if (activity === 'read') { return $r('app.string.desktop_process_live_read'); }
    if (activity === 'readImage') { return $r('app.string.desktop_process_live_read_image'); }
    if (activity === 'write') { return $r('app.string.desktop_process_live_write'); }
    if (activity === 'search') { return $r('app.string.desktop_process_live_search'); }
    if (activity === 'edit') { return $r('app.string.desktop_process_live_edit'); }
    if (activity === 'commands') { return $r('app.string.desktop_process_live_commands'); }
    if (activity === 'code') { return $r('app.string.desktop_process_live_code'); }
    if (activity === 'webSearch') { return $r('app.string.desktop_process_live_web_search'); }
    if (activity === 'webFetch') { return $r('app.string.desktop_process_live_web_fetch'); }
    if (activity === 'subagents') { return $r('app.string.desktop_process_live_subagents'); }
    if (activity === 'plan') { return $r('app.string.desktop_process_live_plan'); }
    if (activity === 'questions') { return $r('app.string.desktop_process_live_questions'); }
    if (activity === 'tools') { return $r('app.string.desktop_process_live_tools'); }
    return $r('app.string.desktop_process_thinking');
  }

  private resourceText(resource: Resource): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync(resource.id);
  }

  private formatResource(resource: Resource, first: string): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync(resource.id, first);
  }

  private kind(row: DesktopToolStep): ToolKind { return this.stepPresentation(row).kind; }

  /** ChatGroupSeat.tsx:40-56 PROCESS_ICONS：类别 → leading 图标（复用既有随包媒体资产）。 */
  private processIcon(activity: string): Resource {
    if (activity === 'thinking') { return $r('app.media.dsh_chat_think_outline'); }
    if (activity === 'read' || activity === 'readImage' || activity === 'webFetch') {
      return $r('app.media.dsh_preset_browse');
    }
    if (activity === 'search') { return $r('app.media.dsh_workspace_search_outline'); }
    if (activity === 'edit' || activity === 'write') { return $r('app.media.dsh_dock_edit'); }
    if (activity === 'commands') { return $r('app.media.dsh_compaction_api_outline'); }
    if (activity === 'code') { return $r('app.media.dsh_cordis_code_outline'); }
    if (activity === 'webSearch') { return $r('app.media.dsh_browser_globe_outline'); }
    if (activity === 'subagents') { return $r('app.media.dsh_team_users_outline'); }
    if (activity === 'plan') { return $r('app.media.dsh_plan_mode_icon'); }
    if (activity === 'questions') { return $r('app.media.dsh_question_outline'); }
    if (activity === 'context') { return $r('app.media.dsh_context_injection_outline'); }
    return $r('app.media.dsh_skill_outline');
  }

  /** ChatGroupSeat.module.css:42-50：thinking 图形 16+delta，其余 14+delta。 */
  private processIconSize(activity: string): number {
    return (activity === 'thinking' ? 16 : 14) + desktopContentFontDelta(this.bodySize);
  }

  private icon(kind: ToolKind): Resource {
    if (kind === ToolKind.TERMINAL) { return $r('app.media.dsh_file_type_code'); }
    if (kind === ToolKind.SEARCH) { return $r('app.media.dsh_workspace_search_outline'); }
    if (kind === ToolKind.WRITE || kind === ToolKind.EDIT) { return $r('app.media.dsh_dock_edit'); }
    if (kind === ToolKind.WEB) { return $r('app.media.dsh_browser_link_outline'); }
    return $r('app.media.dsh_file_type_markdown');
  }

  /**
   * 行内摘要：文件编辑行的标题已经是「编辑 <文件名>」，摘要再写一遍文件名只是重复。
   * 原版 WebUI 的编辑行就是**单段**「编辑 qa-patch-webui.txt」，所以这里在重复时留空。
   */
  private stepSummaryOrBlank(row: DesktopToolStep): ResourceStr {
    return this.stepPresentation(row).summary;
  }

  private structuredQuestion(row: DesktopToolStep): boolean {
    return this.stepPresentation(row).question;
  }

  private questionActionLabel(id: string): Resource {
    return this.questionPanels?.get(id)?.label ?? $r('app.string.desktop_question_tool_answer');
  }

  private queuedAnswerValues(row: DesktopQuestionHistoryRow, questionId: string): string[] {
    const answer = row.answers.find((candidate: DesktopQuestionHistoryAnswer): boolean => candidate.id === questionId);
    if (answer === undefined) { return []; }
    return answer.custom ? [...answer.selected, answer.custom] : answer.selected;
  }

  private filePath(row: DesktopToolStep): string {
    const kind = this.kind(row);
    if (kind !== ToolKind.READ && kind !== ToolKind.WRITE && kind !== ToolKind.EDIT) { return ''; }
    const args = parseJson(row.item.toolArgs);
    const direct: string = getString(args, 'file_path') ?? getString(args, 'path') ?? '';
    // apply_patch 的路径只存在于补丁头里（没有 file_path/path 参数）。
    return direct.length > 0 ? direct : patchTargetPath(row.item.toolArgs);
  }

  private open(row: DesktopToolStep): void {
    const path = this.filePath(row);
    if (path) { this.onFile(path, desktopFileName(path)); }
  }

  private inspect(id: string): void {
    if (this.projectedNodeKeys.includes('9:tool-call' + id)) { return; }
    if (this.localOnly || !this.onOpenQuestion(id)) { this.onInspect(id); }
  }

  private filePreviews(row: DesktopToolStep): DesktopProcessDiffPreview[] {
    const pending = row.resultSequence < 0 && !row.interrupted;
    const successful = row.resultSequence >= 0 && row.item.toolState === ToolState.SUCCESS;
    const preview = desktopProcessDiff(row.item.toolName, row.item.toolArgs, pending, successful,
      row.nested === true || row.depth > 0, row.diffMeta);
    return preview === undefined ? [] : [preview];
  }

  private diffTitle(stage: DesktopProcessDiffStage): Resource {
    switch (stage) {
      case 'applied': return $r('app.string.desktop_process_diff_applied');
      case 'written': return $r('app.string.desktop_process_diff_written');
      case 'planned-files': return $r('app.string.desktop_process_diff_files');
      default: return $r('app.string.desktop_process_diff_planned');
    }
  }

  private diffLineBackground(kind: DiffLineKind): ResourceColor {
    if (kind === DiffLineKind.ADDED) { return $r('app.color.desktop_process_diff_add_fill'); }
    if (kind === DiffLineKind.REMOVED) { return $r('app.color.desktop_process_diff_del_fill'); }
    return Color.Transparent;
  }

  /** DiffBlock.module.css:38-56：新增/删除行用状态色文字 + 3px 左色条。 */
  private diffInk(kind: DiffLineKind): ResourceColor {
    if (kind === DiffLineKind.ADDED) { return $r('app.color.desktop_process_diff_add_ink'); }
    if (kind === DiffLineKind.REMOVED) { return $r('app.color.desktop_process_diff_del_ink'); }
    return $r('sys.color.font_secondary');
  }

  private diffBar(kind: DiffLineKind): ResourceColor {
    if (kind === DiffLineKind.ADDED) { return $r('app.color.desktop_process_diff_add_ink'); }
    if (kind === DiffLineKind.REMOVED) { return $r('app.color.desktop_process_diff_del_ink'); }
    return Color.Transparent;
  }

  /** DiffBlock.module.css:5-18 `.body`：markdown-code-block 19px + codeSize 增量（默认 code 11 → 19）。 */
  private diffLineHeight(): number {
    return 19 + this.codeSize - 11;
  }

  @Builder
  private PreviewLine(line: DiffLine, key: string) {
    Row({ space: 4 }) {
      if (line.kind === DiffLineKind.SKIPPED) {
        Text($r('app.string.desktop_process_diff_context', line.skipped)).fontSize(Fs.MICRO).lineHeight(this.diffLineHeight())
          .fontColor($r('sys.color.font_secondary'))
      } else {
        Text(line.kind === DiffLineKind.ADDED ? '+' : line.kind === DiffLineKind.REMOVED ? '-' : ' ')
          .fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(this.diffLineHeight()).width(13).fontColor(this.diffInk(line.kind))
        Text(line.text).fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(this.diffLineHeight()).layoutWeight(1)
          .fontColor(this.diffInk(line.kind)).wordBreak(WordBreak.BREAK_ALL).copyOption(CopyOptions.LocalDevice)
      }
    }.key(key).width('100%').padding({ left: 22, right: 22 })
    .alignItems(VerticalAlign.Top).border({ width: { left: 3 }, color: this.diffBar(line.kind) })
    .backgroundColor(this.diffLineBackground(line.kind))
  }

  @Builder
  private DiffFile(file: DesktopProcessDiffFile, key: string, lineKey: string) {
    Column({ space: 4 }) {
      Row({ space: 6 }) {
        if (file.action === 'delete') {
          Text(file.path).fontSize(Fs.CAPTION).layoutWeight(1).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text($r('app.string.desktop_process_diff_delete')).fontSize(Fs.MICRO)
            .fontColor($r('app.color.desktop_diff_delete_count'))
        } else if (this.localOnly) {
          Text(file.moveTo === undefined ? file.path : file.path + ' → ' + file.moveTo)
            .fontSize(Fs.CAPTION).layoutWeight(1).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        } else {
          Button(file.moveTo === undefined ? file.path : file.path + ' → ' + file.moveTo,
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key(key + '-Open').height(26).layoutWeight(1).fontSize(Fs.CAPTION).padding(0)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              const path = file.moveTo ?? file.path;
              this.onFile(path, desktopFileName(path));
            }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
        }
        if (file.added > 0) {
          Text('+' + file.added.toString()).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_diff_add_count'))
        }
        if (file.removed > 0) {
          Text('-' + file.removed.toString()).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_diff_delete_count'))
        }
      }.width('100%').padding({ left: 22, right: 22 })
      ForEach(file.lines, (line: DiffLine, index: number): void => {
        this.PreviewLine(line, lineKey + index.toString())
      }, (_line: DiffLine, index: number): string => index.toString())
    }.key(key).width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private FileReview(row: DesktopToolStep) {
    ForEach(this.filePreviews(row), (preview: DesktopProcessDiffPreview): void => {
      Column({ space: 4 }) {
        // DiffBlock.tsx:200 用 CodeCard `.card`（CodeCard.module.css:1-8：无描边、radius-lg、markdown-code-block 面）
        // + DiffBlock.module.css:5-18 `.body` padding 6/0/20、`.line` padding 0 22。
        Text(this.diffTitle(preview.stage)).key('desktopProcessDiffStatus-' + row.id).fontSize(Fs.CAPTION)
          .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
          .padding({ left: 22, right: 22 })
        ForEach(preview.files, (file: DesktopProcessDiffFile, index: number): void => {
          this.DiffFile(file, 'desktopProcessDiffFile-' + row.id + '-' + index.toString(),
            'desktopProcessDiffLine-' + row.id + '-' + index.toString() + '-')
        }, (_file: DesktopProcessDiffFile, index: number): string => index.toString())
        if (preview.truncated) {
          Text($r('app.string.desktop_process_diff_truncated')).fontSize(Fs.MICRO)
            .fontColor($r('sys.color.font_secondary'))
        }
      }.key((preview.stage === 'planned-files' ? 'desktopProcessPatchFiles-' : 'desktopProcessDiff-') + row.id)
      .alignItems(HorizontalAlign.Start).width('100%').padding({ top: 6, bottom: 20 }).borderRadius(Radius.L)
      .backgroundColor($r('app.color.markdown_code_block_fill')).margin({ top: 4, bottom: 4, left: 4 })
    }, (preview: DesktopProcessDiffPreview): string => row.id + ':' + preview.stage + ':' + (row.diffRevision ?? 0))
  }

  @Builder
  private Details(row: DesktopToolStep) {
    Column({ space: 4 }) {
      // WebUI ToolRow.module.css:247-268 的 ioCard：两列 grid（max-content + 1fr，gap 14）、
      // 0.5 边、16 圆角、markdown-code-block 面；两段各自 150 上限独立滚动（126 = 150 − 上下 12 内边距，
      // WebUI 的 150 是 border-box 的整段高度），IN/OUT 之间 0.5 分隔。
      Column() {
        if (row.item.toolArgs) {
          Row({ space: 14 }) {
            Text($r('app.string.desktop_process_arguments')).fontSize(Fs.CAPTION)
              // ToolRow.module.css:247-252 `.ioLabel` 取 --dsw-alias-label-caption。
              .fontColor($r('app.color.desktop_surface_label_caption'))
            Scroll() {
              Text(row.item.toolArgs).fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(16)
                .fontColor($r('sys.color.font_secondary')).width('100%').copyOption(CopyOptions.LocalDevice)
            }.layoutWeight(1).constraintSize({ maxHeight: 126 }).scrollBar(BarState.Auto).align(Alignment.TopStart)
            .fadingEdge(true)
          }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 16, right: 16, top: 12, bottom: 12 })
        }
        if (row.item.toolArgs && (row.item.toolOutput || row.error)) {
          Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2')).width('100%')
        }
        if (row.item.toolOutput || row.error) {
          Row({ space: 14 }) {
            Text($r('app.string.desktop_process_result')).fontSize(Fs.CAPTION)
              .fontColor($r('app.color.desktop_surface_label_caption'))
            Scroll() {
              Text(row.item.toolOutput || row.error).fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(16)
                .fontColor(row.item.toolState === ToolState.FAILED || row.item.toolState === ToolState.REJECTED ?
                  $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
                .width('100%').copyOption(CopyOptions.LocalDevice)
            }.layoutWeight(1).constraintSize({ maxHeight: 126 }).scrollBar(BarState.Auto).align(Alignment.TopStart)
            .fadingEdge(true)
          }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 16, right: 16, top: 12, bottom: 12 })
        }
      }.alignItems(HorizontalAlign.Start).width('100%').borderRadius(Radius.L).clip(true)
      // ToolRow.module.css:210 — ioCard 描边取 0.5px border-l1。
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .backgroundColor($r('app.color.markdown_code_block_fill')).margin({ top: 4, bottom: 4, left: 4 })
      if (!this.localOnly && this.filePath(row)) {
        Button($r('app.string.desktop_process_open_file'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.open(row); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
    }.alignItems(HorizontalAlign.Start).width('100%')
  }

  private percent(value: number): string {
    return desktopTimelinePercent(value, this.timelineDecimals) + '%';
  }

  private progressChange(before: number, after: number): string {
    const prior = this.percent(before);
    const current = this.percent(after);
    return prior === current ? current : prior + ' → ' + current;
  }

  private receiptTime(receipt: DesktopTimelineReceipt): string {
    const time = new Date(receipt.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const previous = receipt.previousAt;
    if (previous === undefined || previous > receipt.at) { return time; }
    const resourceManager = this.getUIContext().getHostContext()?.resourceManager;
    if (resourceManager === undefined) { return time; }
    const hoursLabel = resourceManager.getStringSync($r('app.string.desktop_timeline_hours').id);
    const minutesLabel = resourceManager.getStringSync($r('app.string.desktop_timeline_minutes').id);
    const minutes = Math.floor((receipt.at - previous) / 60000);
    const hours = Math.floor(minutes / 60);
    const duration = minutes < 1 ? '< 1 ' + minutesLabel :
      (hours > 0 ? hours + ' ' + hoursLabel + ' ' : '') + (minutes % 60 > 0 ? (minutes % 60) + ' ' + minutesLabel : '');
    return time + ' · ' +
      resourceManager.getStringSync($r('app.string.desktop_timeline_receipt_gap').id, duration.trim());
  }

  @Builder
  private ReceiptIcon(status: string) {
    if (status === 'done' || status === 'active') {
      Image(status === 'done' ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_clock_outline'))
        .width(14).height(14).supportSvg2(true).accessibilityLevel('no')
    } else {
      Row() {
        Circle({ width: 6, height: 6 }).fill($r('sys.color.font_secondary'))
      }.justifyContent(FlexAlign.Center).width(14).accessibilityLevel('no')
    }
  }

  @Builder
  private ReceiptHeader(callId: string, receipt: DesktopTimelineReceipt) {
    Row({ space: 3 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Image($r('app.media.dsh_timeline_icon')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          Text($r('app.string.desktop_timeline_receipt_update')).fontSize(Fs.COMPACT).maxLines(1)
          if (this.inspected !== callId) {
            Text(receipt.title).fontSize(Fs.CAPTION).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1).fontColor($r('sys.color.font_secondary'))
            Text(this.progressChange(receipt.before, receipt.after)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
          } else { Blank() }
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(10).height(10).supportSvg2(true)
            .rotate({ angle: this.inspected === callId ? 90 : 0 }).accessibilityLevel('no')
        }.width('100%')
      }.key('desktopProcessStep-' + callId).padding({ left: 6, right: 6 }).layoutWeight(1).height(34).borderRadius(Radius.S)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onClick((): void => { this.inspect(callId); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_browser_right_up_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.key('desktopTimelineReceiptTree-' + callId).width(32).height(32).padding(0).borderRadius(Radius.S)
      .accessibilityText($r('app.string.desktop_a11y_open_external'))
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onClick((): void => { this.onTimelineReceipt(receipt.tree, ''); }).hoverEffect(HoverEffect.Auto)
    }.width('100%')
  }

  @Builder
  private Receipt(callId: string, receipt: DesktopTimelineReceipt) {
    Column({ space: 4 }) {
      Row({ space: 8 }) {
        Image($r('app.media.dsh_timeline_icon')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        Text(receipt.title).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        Text(this.progressChange(receipt.before, receipt.after)).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      }.width('100%').padding({ left: 8, right: 8, top: 6 })
      Row({ space: 8 }) {
        Text(receipt.branch).fontSize(Fs.MICRO).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1).fontColor($r('sys.color.font_tertiary'))
        Text(this.receiptTime(receipt)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
      }.width('100%').padding({ left: 8, right: 8, bottom: 4 })
      ForEach(receipt.tasks, (task: DesktopTimelineReceiptTask): void => {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 8 }) {
            this.ReceiptIcon(task.status)
            Column({ space: 2 }) {
              Text(task.title).fontSize(Fs.CAPTION).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              if (task.note) {
                Text(task.note).fontSize(Fs.MICRO).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                  .fontColor($r('sys.color.font_tertiary'))
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            if (task.status === 'blocked' || task.status === 'paused' || task.status === 'retired') {
              Text(desktopTimelineStatus(task.status)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
            }
            Text(this.progressChange(task.before, task.after)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
          }.width('100%')
        }.key('desktopTimelineReceiptTask-' + callId + '-' + task.id).width('100%').height(task.note ? 40 : 29)
        .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.onTimelineReceipt(receipt.tree, task.id); }).hoverEffect(HoverEffect.Auto)
      }, (task: DesktopTimelineReceiptTask): string => task.id)
      if (receipt.total > receipt.tasks.length) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Text($r('app.string.desktop_timeline_receipt_more', receipt.total - receipt.tasks.length)).fontSize(Fs.CAPTION)
            Image($r('app.media.dsh_browser_right_up_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          }
        }.height(28).focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => { this.onTimelineReceipt(receipt.tree, ''); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S).fontSize(Fs.COMPACT)
      }
    }.width('100%').padding(4).borderRadius(Radius.S).alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.workspace_panel'))
  }

  private stepProjected(row: DesktopToolStep): boolean {
    if (row.id.length === 0 || this.projectedNodeKeys.length === 0) { return false; }
    // 同一份 projectedNodeKeys 只建一次 Set；逐行 4 次查询由 O(K) 降为 O(1)。
    if (this.projectedKeySource !== this.projectedNodeKeys) {
      const keys: Set<string> = new Set<string>();
      for (let i = 0; i < this.projectedNodeKeys.length; i++) { keys.add(this.projectedNodeKeys[i]); }
      this.projectedKeySet = keys;
      this.projectedKeySource = this.projectedNodeKeys;
    }
    return this.projectedKeySet.has('9:tool-call' + row.id);
  }

  private stepMinHeight(row: DesktopToolStep): number {
    if (row.id.length === 0 || this.projectedNodeHeights.size === 0) { return 0; }
    const natural = this.projectedNodeHeights.get('9:tool-call' + row.id) ?? 0;
    return Number.isFinite(natural) && natural > 0 ? natural : 0;
  }

  private invalidateClipViewport(): void {
    this.clipViewportValid = false;
    this.clipViewportTop = 0;
    this.clipViewportHeight = 0;
    this.clipOffset = 0;
    this.clipRows.forEach((clip: DesktopProcessStepClip, callId: string): void => {
      clip.contentReady = false;
      clip.stableTop = 0;
      this.onStepAreaChange(callId, 0, 0, 0, 0);
    });
  }

  private reportStepArea(callId: string, x: number, y: number, width: number, height: number): void {
    const valid = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height) &&
      width > 0 && height > 0;
    if (!this.grouped) {
      this.clipRows.delete(callId);
      if (valid) {
        this.onStepAreaChange(callId, x, y, width, height);
      } else {
        this.onStepAreaChange(callId, 0, 0, 0, 0);
      }
      return;
    }
    // 分组折叠态绝不发布非零矩形；旧命中立即收回。
    if (!this.expanded) {
      this.clipRows.delete(callId);
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    if (!valid) {
      this.clipRows.delete(callId);
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    let clip: DesktopProcessStepClip | undefined = this.clipRows.get(callId);
    if (clip === undefined) {
      const created: DesktopProcessStepClip = { x: x, y: y, width: width, height: height, contentTop: 0,
        contentReady: false, stableTop: 0 };
      this.clipRows.set(callId, created);
      clip = created;
    } else {
      clip.x = x;
      clip.y = y;
      clip.width = width;
      clip.height = height;
    }
    if (!this.clipViewportValid) {
      // 展开首帧视口尚未量到：撤销旧命中，先记原始几何，等视口恢复后重算。
      clip.contentReady = false;
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    // onDidScroll 可能晚于 onAreaChange：直接用滚动容器的当前 offset，避免双扣。
    const currentOffset: number = this.bodyScroller.currentOffset().yOffset;
    if (!Number.isFinite(currentOffset)) {
      this.clipRows.delete(callId);
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      this.invalidateClipViewport();
      return;
    }
    this.clipOffset = currentOffset;
    clip.contentTop = y - this.clipViewportTop + currentOffset;
    if (!clip.contentReady) {
      clip.stableTop = clip.contentTop;
      clip.contentReady = true;
    }
    this.publishStepClip(callId, clip);
  }

  private measureScrollViewport(area: Area): void {
    const width = Number(area.width);
    const height = Number(area.height);
    const top = Number(area.globalPosition.y);
    const offset: number = this.bodyScroller.currentOffset().yOffset;
    if (!this.grouped || !this.expanded || !Number.isFinite(width) || !Number.isFinite(height) ||
      !Number.isFinite(top) || !Number.isFinite(offset) || !(width > 0) || !(height > 0)) {
      this.invalidateClipViewport();
      return;
    }
    const previousTop: number = this.clipViewportTop;
    const previousValid: boolean = this.clipViewportValid;
    const viewportDelta: number = previousValid ? top - previousTop : 0;
    this.clipViewportTop = top;
    this.clipViewportHeight = height;
    this.clipViewportValid = true;
    this.clipOffset = offset;
    this.clipRows.forEach((clip: DesktopProcessStepClip, callId: string): void => {
      if (!clip.contentReady) {
        clip.contentTop = clip.y - this.clipViewportTop + this.clipOffset;
        clip.contentReady = true;
      } else if (viewportDelta !== 0 &&
        Math.abs((clip.contentTop - clip.stableTop) - viewportDelta) <= 0.5) {
        // 行先于视口上报且已含同一位移：抵消一次，避免叠加外层位移。
        clip.contentTop = clip.stableTop;
      }
      clip.stableTop = clip.contentTop;
      this.publishStepClip(callId, clip);
    });
  }

  private onBodyScroll(): void {
    if (!this.grouped || !this.expanded) { return; }
    const offset: number = this.bodyScroller.currentOffset().yOffset;
    if (!Number.isFinite(offset)) {
      this.invalidateClipViewport();
      return;
    }
    this.clipOffset = offset;
    if (!this.clipViewportValid) { return; }
    this.clipRows.forEach((clip: DesktopProcessStepClip, callId: string): void => {
      if (clip.contentReady) {
        this.publishStepClip(callId, clip);
      }
    });
  }

  private publishStepClip(callId: string, clip: DesktopProcessStepClip): void {
    // 折叠态/视口失效/尺寸非有限时绝不重新发布非零尺寸。
    if (!this.grouped || !this.expanded || !this.clipViewportValid) {
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    const rowStart = clip.contentTop;
    const rowEnd = rowStart + clip.height;
    const viewStart = this.clipOffset;
    const viewEnd = viewStart + this.clipViewportHeight;
    const globalTop = this.clipViewportTop + rowStart - viewStart;
    if (!Number.isFinite(clip.x) || !Number.isFinite(clip.y) || !Number.isFinite(clip.width) ||
      !Number.isFinite(clip.height) || !Number.isFinite(rowStart) || !Number.isFinite(rowEnd) ||
      !Number.isFinite(viewStart) || !Number.isFinite(viewEnd) || !Number.isFinite(globalTop) ||
      !(clip.width > 0) || !(clip.height > 0) || !(this.clipViewportHeight > 0)) {
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    const visibleStart = Math.max(rowStart, viewStart);
    const visibleEnd = Math.min(rowEnd, viewEnd);
    if (visibleEnd <= visibleStart) {
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    const clipTop = visibleStart - rowStart;
    const clipBottom = rowEnd - visibleEnd;
    if (!Number.isFinite(clipTop) || !Number.isFinite(clipBottom)) {
      this.onStepAreaChange(callId, 0, 0, 0, 0);
      return;
    }
    // 当前全局原始顶（不减 clipTop），宽高保持原始测量值，只通过 clipTop/clipBottom 裁剪。
    this.onStepAreaChange(callId, clip.x, globalTop, clip.width, clip.height, clipTop, clipBottom);
  }

  @Builder
  private Step(row: DesktopToolStep) {
    // 外层只负责层级缩进，投影从实际内容左缘开始，嵌套工具也不占用缩进区。
    Column() {
      this.StepContent(row)
    }.width('100%').padding({ left: 8 + Math.min(4, row.depth) * 12 })
  }

  @Builder
  private StepContent(row: DesktopToolStep) {
    Column({ space: 3 }) {
      if (row.skill !== undefined) {
        DesktopSkillToolRow({ view: row.skill, callId: row.id, open: this.expandedSkills.includes(row.id),
          inspectAvailable: this.skillInspection, bodySize: this.bodySize, bodyFamily: this.bodyFamily,
          codeSize: this.codeSize, codeFamily: this.codeFamily,
          onToggle: (): void => { this.onSkillToggle(row.id); }, onInspect: (): void => { this.onSkillInspect(row.id); } })
      } else if (row.timeline !== undefined) {
        this.ReceiptHeader(row.id, row.timeline)
        if (this.inspected === row.id) { this.Receipt(row.id, row.timeline) }
      } else {
        this.GenericStep(row)
      }
    }.width('100%')
    // 只接受父层同步的插件自然高度，不把本行测量值写回下限。撤回后恢复原生高度。
    .constraintSize({ minHeight: this.stepMinHeight(row) })
    // 只让已确认可见的投影接管对应行，Hidden 保留原位测量与列表占位。
    .visibility(this.stepProjected(row) ? Visibility.Hidden : Visibility.Visible)
    .enabled(!this.stepProjected(row))
    .hitTestBehavior(this.stepProjected(row) ? HitTestMode.None : HitTestMode.Default)
    .accessibilityLevel(this.stepProjected(row) ? 'no-hide-descendants' : 'auto')
    // 行被复用 / 折叠 / 卸载时 `.onDisAppear` 带零尺寸，让宿主把该调用的旧矩形收回。
    .onAreaChange((_oldArea: Area, area: Area): void => {
      this.reportStepArea(row.id, Number(area.globalPosition.x), Number(area.globalPosition.y),
        Number(area.width), Number(area.height));
    })
    .onDisAppear((): void => {
      this.clipRows.delete(row.id);
      this.onStepAreaChange(row.id, 0, 0, 0, 0);
    })
  }

  @Builder
  private QuestionPanelAction(id: string) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        Image($r('app.media.dsh_question_outline')).width(14).height(14).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
        Text(this.questionActionLabel(id)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
    }.key('desktopProcessQuestionPanel-' + id).height(30).padding({ left: 6, right: 6 }).borderRadius(Radius.S)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.questionActionLabel(id)).onClick((): void => { this.inspect(id); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.CAPTION)
  }

  @Builder
  private UnansweredQuestions(id: string, outcome: DesktopQuestionExit) {
    Scroll() {
      Column({ space: 16 }) {
        Text(outcome.interrupted ? $r('app.string.desktop_question_tool_interrupted_detail') :
          $r('app.string.desktop_question_tool_cancelled_detail')).key('desktopProcessQuestionVerdict-' + id)
          .width('100%').fontFamily(this.bodyFamily).fontSize(this.bodySize).fontColor($r('sys.color.font_primary'))
        Column({ space: 8 }) {
          ForEach(outcome.questions ?? [], (question: DesktopExitedQuestion): void => {
            Row({ space: 8 }) {
              Text('•').fontSize(this.bodySize).fontColor($r('sys.color.font_tertiary')).accessibilityLevel('no')
              Text(question.prompt).key('desktopProcessUnansweredQuestion-' + id + '-' + question.id)
                .layoutWeight(1).fontFamily(this.bodyFamily).fontSize(this.bodySize)
                .fontColor($r('sys.color.font_tertiary')).copyOption(CopyOptions.LocalDevice)
            }.width('100%').alignItems(VerticalAlign.Top)
          }, (question: DesktopExitedQuestion): string => id + ':' + question.id)
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 6 })
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.key('desktopProcessUnansweredQuestions-' + id).width('100%').constraintSize({ maxHeight: 360 })
    .fadingEdge(true)
      .align(Alignment.TopStart).padding({ left: 20, right: 20, top: 16, bottom: 16 })
      .border({ width: 0.5, color: $r('app.color.workspace_border'), radius: 12 })
      .backgroundColor($r('app.color.workspace_panel'))
  }

  @Builder
  private QueuedQuestionAnswers(row?: DesktopQuestionHistoryRow) {
    if (row !== undefined) {
      Scroll() {
        Column({ space: 16 }) {
          ForEach(row.questions, (question: DesktopQuestionHistoryQuestion): void => {
            Column({ space: 2 }) {
              Text(question.question).key('desktopProcessQueuedPrompt-' + row.callId + '-' + question.id)
                .width('100%').fontFamily(this.bodyFamily).fontSize(this.bodySize).fontColor($r('sys.color.font_tertiary'))
              if (this.queuedAnswerValues(row, question.id).length === 0) {
                Text($r('app.string.desktop_question_tool_unanswered'))
                  .key('desktopProcessQueuedUnanswered-' + row.callId + '-' + question.id)
                  .fontFamily(this.bodyFamily).fontSize(this.bodySize).fontColor($r('sys.color.font_tertiary'))
              } else {
                ForEach(this.queuedAnswerValues(row, question.id), (answer: string, index: number): void => {
                  Text(answer).key('desktopProcessQueuedAnswer-' + row.callId + '-' + question.id + '-' + index)
                    .width('100%').fontFamily(this.bodyFamily).fontSize(this.bodySize)
                    .fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.LocalDevice)
                }, (_answer: string, index: number): string => String(index))
              }
            }.width('100%').alignItems(HorizontalAlign.Start)
          }, (question: DesktopQuestionHistoryQuestion): string => row.callId + ':' + question.id)
        }.width('100%').alignItems(HorizontalAlign.Start)
      }.key('desktopProcessQueuedAnswers-' + row.callId).width('100%').constraintSize({ maxHeight: 360 })
      .fadingEdge(true)
        .align(Alignment.TopStart).padding({ left: 20, right: 20, top: 16, bottom: 16 })
        .border({ width: 0.5, color: $r('app.color.workspace_border'), radius: 12 })
        .backgroundColor($r('app.color.workspace_panel'))
    }
  }

  /** ToolRow.tsx:222 / QuestionToolRow.tsx:24：没有可展开内容时没有展开功能。 */
  private stepExpandable(row: DesktopToolStep): boolean {
    if (row.questionExit !== undefined || this.questionPanels?.has(row.id) === true) { return true; }
    if (row.item.toolArgs.length > 0 || row.item.toolOutput.length > 0 || row.error.length > 0) { return true; }
    return this.filePreviews(row).length > 0;
  }

  @Builder
  private GenericStep(row: DesktopToolStep) {
    Column({ space: 3 }) {
      Row({ space: 4 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          // DisclosureRow：24+delta 行高、16+delta 图标槽内 14+delta 图形、6 槽后距、
          // 标题/摘要吃 secondary 档（min(body−1, max(13, body−2))）。
          // hover 着色在 DesktopProcessStepRow 内部（仅本行 @State），父层不再共享 hoveredRow。
          DesktopProcessStepRow({
            title: this.titleText(row),
            questionTitle: this.structuredQuestion(row),
            summary: this.stepSummaryOrBlank(row),
            summaryInterrupted: row.questionExit?.interrupted === true,
            summaryError: row.item.toolState === ToolState.FAILED || row.item.toolState === ToolState.REJECTED,
            icon: this.structuredQuestion(row) ? $r('app.media.dsh_question_outline') : this.icon(this.kind(row)),
            bodySize: this.bodySize,
            inspected: this.inspected === row.id,
            expandable: this.stepExpandable(row)
          })
        }.key('desktopProcessStep-' + row.id).padding(0).layoutWeight(1).height(24 + desktopContentFontDelta(this.bodySize))
        .borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.titleText(row) + (this.structuredQuestion(row) ? '' : ' ' + this.statusText(row)))
        .accessibilityDescription(this.inspected === row.id ?
          $r('app.string.desktop_question_collapse') : $r('app.string.desktop_question_expand'))
        .onClick((): void => {
          if (this.stepProjected(row)) { return; }
          if (row.questionExit !== undefined || this.questionPanels?.has(row.id)) { this.onInspect(row.id); }
          else { this.inspect(row.id); }
        }).hoverEffect(HoverEffect.None)
        if (!this.localOnly && row.questionExit === undefined && this.questionPanels?.has(row.id)) {
          this.QuestionPanelAction(row.id)
        }
      }.width('100%')
      if (this.inspected === row.id) {
        if (this.questionPanels?.get(row.id)?.queued !== undefined) {
          this.QueuedQuestionAnswers(this.questionPanels?.get(row.id)?.queued)
        } else if (row.questionExit !== undefined && row.questionExit.questions !== undefined) {
          this.UnansweredQuestions(row.id, row.questionExit)
        } else {
          this.FileReview(row)
          this.Details(row)
        }
      }
    }.width('100%')
  }

  @Builder
  private GroupHeader(view: DesktopProcessHeaderView) {
    // ChatGroupSeat.module.css:5-21,31-50,52-96,109-114：gap 6、leading 16+delta 方槽、
    // 活动图标与 chevron 共位叠放只切 opacity（hover / focus-visible / 展开切箭头，不再旋转 180°），
    // 标签 body 字号 24+delta 省略；未关闭组文字走 TextShimmer 流动高光。
    Row({ space: 6 }) {
      Stack({ alignContent: Alignment.Center }) {
        Image(this.processIcon(view.activity)).width(this.processIconSize(view.activity))
          .height(this.processIconSize(view.activity)).supportSvg2(true).colorFilter(this.groupInk())
          .draggable(false).accessibilityLevel('no')
          .opacity(this.groupHovered || this.expanded || this.groupFocused ? 0 : 1)
        Image(this.expanded ? $r('app.media.dsh_queue_chevron_up_outline') :
          $r('app.media.dsh_queue_chevron_down_outline'))
          .width(14 + desktopContentFontDelta(this.bodySize))
          .height(14 + desktopContentFontDelta(this.bodySize))
          .supportSvg2(true).colorFilter(this.groupInk()).draggable(false).accessibilityLevel('no')
          .opacity(this.groupHovered || this.expanded || this.groupFocused ? 1 : 0)
      }.width(16 + desktopContentFontDelta(this.bodySize)).height(16 + desktopContentFontDelta(this.bodySize))
      .accessibilityLevel('no')
      Text(view.label).fontSize(this.bodySize).lineHeight(24 + desktopContentFontDelta(this.bodySize))
        .fontColor(this.groupInk()).shaderStyle(this.groupShimmer())
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        .onAreaChange((_previous: Area, current: Area): void => {
          const width = Number(current.width);
          if (Math.abs(this.groupLabelWidth - width) > 0.1) { this.groupLabelWidth = width; }
        })
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  /** ChatGroupSeat.module.css:150-151：组内成员相邻间距 4px。 */
  @Builder
  private GroupSteps() {
    Column({ space: 4 }) {
      ForEach(this.group?.steps ?? [], (row: DesktopToolStep): void => { this.Step(row) },
        (row: DesktopToolStep): string => row.id + (row.timelineRevision === 0 ? '' : ':' + row.timelineRevision) +
          (row.diffRevision === undefined ? '' : ':diff:' + row.diffRevision) +
          (row.skillRevision === undefined ? '' : ':skill:' + row.skillRevision))
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      if (this.grouped) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.GroupHeader(this.processHeader())
        }.key('desktopProcessGroup-' + (this.group?.id ?? ''))
          // ChatGroupSeat.module.css:10-11,98-100：`.title` 无底线；仅展开时补 8px 底部内距。
          .padding({ left: 0, right: 0, top: 0, bottom: this.expanded ? 8 : 0 })
          .width('100%').height(24 + desktopContentFontDelta(this.bodySize) + (this.expanded ? 8 : 0))
          .borderRadius(Radius.S).accessibilitySelected(this.expanded)
          // focusOnTouch(false) 只让键盘导航触发 onFocus，对应 WebUI `.title:focus-visible` 切箭头。
          .focusOnTouch(false)
          .focusBox(desktopFocusBox())
          .onClick(this.onToggle)
          .onHover((active: boolean): void => { if (this.groupHovered !== active) { this.groupHovered = active; } })
          .onFocus((): void => { if (!this.groupFocused) { this.groupFocused = true; } })
          .onBlur((): void => { if (this.groupFocused) { this.groupFocused = false; } })
          .hoverEffect(HoverEffect.None)
      }
      if (this.expanded || !this.grouped) {
        // ChatGroupSeat.module.css:102-107：分组态组体 max-height 400 + 纵向滚动，展开态(flat)不限高。
        if (this.grouped) {
          Scroll(this.bodyScroller) {
            this.GroupSteps()
          }.key('desktopProcessGroupBody-' + (this.group?.id ?? ''))
            .width('100%').constraintSize({ maxHeight: DESKTOP_PROCESS_BODY_MAX_HEIGHT })
            .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None).align(Alignment.TopStart).fadingEdge(true)
            .onAreaChange((_previous: Area, current: Area): void => {
              this.measureScrollViewport(current);
            })
            .onDidScroll((_xOffset: number, _yOffset: number, _state: ScrollState): void => {
              this.onBodyScroll();
            })
        } else {
          this.GroupSteps()
        }
      }
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
    .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
      this.shimmerVisible = visible && ratio > 0;
      this.syncGroupShimmer();
    })
  }
}

/** 工具行视觉承载：hover 墨色只由本行局部状态驱动，避免组内任一行 hover 重算整组行。 */
@Component
struct DesktopProcessStepRow {
  @Prop title: string = '';
  @Prop questionTitle: boolean = false;
  @Prop summary: ResourceStr = '';
  @Prop summaryInterrupted: boolean = false;
  @Prop summaryError: boolean = false;
  @Prop icon: Resource = $r('app.media.dsh_file_type_markdown');
  @Prop bodySize: number = 14;
  @Prop inspected: boolean = false;
  @Prop expandable: boolean = false;
  @State private hovered: boolean = false;

  /** WebUI DisclosureRow：行默认 label-tertiary，hover 才升到 secondary（只管本行）。 */
  private rowInk(): ResourceColor {
    return this.hovered ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary');
  }

  /** DisclosureRow.tsx:75-85：折叠 hover 图标与 chevron-down 叠放透明度切换，展开只留 chevron-up。 */
  private leadingIconOpacity(): number {
    return !this.expandable || (!this.inspected && !this.hovered) ? 1 : 0;
  }

  private chevronDownOpacity(): number {
    return this.expandable && !this.inspected && this.hovered ? 1 : 0;
  }

  private chevronUpOpacity(): number {
    return this.expandable && this.inspected ? 1 : 0;
  }

  /** DisclosureRow.module.css:82,90：opacity transition 100ms ease，减弱动效归零。 */
  private leadingTransition(): number {
    return motionDuration(100, this.getUIContext().getHostContext());
  }

  /** 失败/中止的行由色泽表达状态，摘要不再追加可见状态词（ToolRow.module.css:166-173）。 */
  private summaryInk(): ResourceColor {
    if (this.summaryInterrupted) { return $r('app.color.desktop_state_warn_label'); }
    if (this.summaryError) { return $r('app.color.desktop_state_error_primary'); }
    return this.rowInk();
  }

  build() {
    Row({ space: 6 }) {
      Stack({ alignContent: Alignment.Center }) {
        Image(this.icon).width(14 + desktopContentFontDelta(this.bodySize))
          .height(14 + desktopContentFontDelta(this.bodySize)).supportSvg2(true)
          .colorFilter(this.rowInk()).draggable(false).accessibilityLevel('no')
          .opacity(this.leadingIconOpacity())
          .animation({ duration: this.leadingTransition(), curve: Curve.Ease })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(14 + desktopContentFontDelta(this.bodySize))
          .height(14 + desktopContentFontDelta(this.bodySize)).supportSvg2(true)
          .colorFilter(this.rowInk()).draggable(false).accessibilityLevel('no')
          .opacity(this.chevronDownOpacity())
          .animation({ duration: this.leadingTransition(), curve: Curve.Ease })
        Image($r('app.media.dsh_queue_chevron_up_outline')).width(14 + desktopContentFontDelta(this.bodySize))
          .height(14 + desktopContentFontDelta(this.bodySize)).supportSvg2(true)
          .colorFilter(this.rowInk()).draggable(false).accessibilityLevel('no')
          .opacity(this.chevronUpOpacity())
          .animation({ duration: this.leadingTransition(), curve: Curve.Ease })
      }.width(16 + desktopContentFontDelta(this.bodySize))
      .height(16 + desktopContentFontDelta(this.bodySize)).accessibilityLevel('no')
      Text(this.questionTitle ? $r('app.string.desktop_question_tool_title') : this.title)
        .fontSize(desktopSecondaryFontSize(this.bodySize)).lineHeight(24 + desktopContentFontDelta(this.bodySize))
        .fontColor(this.rowInk()).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      // ToolRow.module.css:26-33 的 2×2 分隔点：与 Row space 6 叠加成两侧 8；色取 label-caption。
      Circle().width(2).height(2).fill($r('app.color.desktop_surface_label_caption'))
        .margin({ left: 2, right: 2 }).accessibilityLevel('no')
      Text(this.summary).fontSize(desktopSecondaryFontSize(this.bodySize))
        .lineHeight(24 + desktopContentFontDelta(this.bodySize)).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1).fontColor(this.summaryInk())
    }.width('100%')
    .onHover((active: boolean): void => { if (this.hovered !== active) { this.hovered = active; } })
    .hoverEffect(HoverEffect.None)
  }
}
