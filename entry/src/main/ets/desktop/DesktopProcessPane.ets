// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { DiffLineKind, patchTargetPath, toolKindOf, ToolKind, ToolState, toolSummaryOf, Fs, Radius } from 'appstate';
import type { DiffLine } from 'appstate';
import { getString, parseJson } from 'connection';
import { DesktopProcessGroup, DesktopToolStep } from './DesktopToolLog';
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

export interface DesktopProcessQuestionPanel {
  label: Resource;
  queued?: DesktopQuestionHistoryRow;
}

interface DesktopProcessHeaderView {
  activity: string;
  label: string;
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
  @Prop group: DesktopProcessGroup | undefined = undefined;
  @Prop expanded: boolean = false;
  @Prop grouped: boolean = true;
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
   */
  onStepAreaChange: (callId: string, x: number, y: number, width: number, height: number) => void =
    (_callId: string, _x: number, _y: number, _width: number, _height: number): void => {};
  onFile: (path: string, name: string) => void = (_path: string, _name: string): void => {};
  onOpenQuestion: (id: string) => boolean = (_id: string): boolean => false;
  @State private hoveredRow: string = '';
  @State private groupHovered: boolean = false;

  /** ChatGroupSeat.module.css:13,23-27：组头默认 label-tertiary，hover 才升 secondary。 */
  private groupInk(): ResourceColor {
    return this.groupHovered ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary');
  }

  /** WebUI DisclosureRow：行默认 label-tertiary，hover 才升到 secondary，100ms 过渡。 */
  private rowInk(row: DesktopToolStep): ResourceColor {
    return this.hoveredRow === row.id ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary');
  }

  /** 失败/中止的行由色泽表达状态，摘要不再追加可见状态词（ToolRow.module.css:166-173）。 */
  private summaryInk(row: DesktopToolStep): ResourceColor {
    if (row.questionExit?.interrupted) { return $r('sys.color.warning'); }
    if (row.item.toolState === ToolState.FAILED || row.item.toolState === ToolState.REJECTED) {
      return $r('app.color.desktop_state_error_primary');
    }
    return this.rowInk(row);
  }

  /** 直接切状态：animateTo 逐帧重建整行会让 14px SVG 反复解码，指针在行间移动时闪。 */
  private setRowHover(id: string, active: boolean): void {
    const next = active ? id : '';
    if (this.hoveredRow !== next) { this.hoveredRow = next; }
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

  private statusText(row: DesktopToolStep): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync(this.stateResource(row).id);
  }

  private titleText(row: DesktopToolStep): string {
    if (!this.structuredQuestion(row)) {
      /*
       * 原版 WebUI 的编辑行是「编辑 <文件名>」（对照读数：`编辑 qa-patch-webui.txt`）。
       * `apply_patch` 的参数里没有文件路径，路径只能从补丁头解析，所以这里与摘要
       * 共用同一份解析（`patchTargetPath`）；解析不到就退回工具名。
       */
      const kind = this.kind(row);
      const target = kind === ToolKind.EDIT || kind === ToolKind.WRITE ? patchTargetPath(row.item.toolArgs) : '';
      if (target.length > 0) {
        const label: string = this.kindLabel(ToolKind.EDIT);
        return label.length > 0 ? label + ' ' + desktopFileName(target) : desktopFileName(target);
      }
      return row.item.toolName;
    }
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync($r('app.string.desktop_question_tool_title').id);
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
   * ChatGroupSeat.tsx:114-119 + processActivity()：一次遍历得到 leading 类别与标题。
   * 关闭组取计数首位类别（并列保留首次出现），进行中组取最新运行工具类别，否则 thinking。
   */
  private processHeader(): DesktopProcessHeaderView {
    const steps: DesktopToolStep[] = this.group?.steps ?? [];
    const counts: Map<string, number> = new Map<string, number>();
    const order: string[] = [];
    let edited: boolean = steps.length > 0;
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
      const kind: ToolKind = this.kind(step);
      if (kind !== ToolKind.EDIT && kind !== ToolKind.WRITE) { edited = false; }
      if (!step.interrupted && step.item.toolState === ToolState.RUNNING &&
        (running === undefined || step.sequence >= running.sequence)) { running = step; }
    }
    let top: string = 'thinking';
    let topCount: number = 0;
    for (let i = 0; i < order.length; i++) {
      const count: number = counts.get(order[i]) ?? 0;
      if (count > topCount) {
        topCount = count;
        top = order[i];
      }
    }
    const closed: boolean = this.group?.closed === true;
    const runningActivity: string = running === undefined ? '' : desktopProcessActivity(running.item.toolName);
    const activity: string = closed ? top : (running !== undefined ? runningActivity : 'thinking');
    let label: string = '';
    if (!closed && running !== undefined) {
      label = '工具执行中';
      // ChatGroupSeat.tsx:117-118：detailed 且未关闭时，运行摘要与标题同一行（separator = " · "）。
      const detail: string = this.liveProcessDetail ? toolSummaryOf(this.kind(running), running.item.toolArgs) : '';
      if (detail.length > 0) { label = label + ' · ' + detail; }
    } else if (edited) {
      label = this.resourceText($r('app.string.desktop_process_group_edited'));
    } else {
      label = `执行了 ${steps.length} 个工具`;
    }
    return { activity: activity, label: label };
  }

  private resourceText(resource: Resource): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager === undefined ? '' : manager.getStringSync(resource.id);
  }

  private kind(row: DesktopToolStep): ToolKind { return toolKindOf(row.item.toolName); }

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

  private stepSummary(row: DesktopToolStep): ResourceStr {
    const queued = this.questionPanels?.get(row.id)?.queued;
    if (queued !== undefined) {
      const answered = queued.answers.filter((answer: DesktopQuestionHistoryAnswer): boolean =>
        answer.selected.length > 0 || (answer.custom ?? '') !== '').length;
      return $r('app.string.desktop_question_tool_answered_count', answered, queued.answers.length);
    }
    if (row.questionExit === undefined) { return toolSummaryOf(this.kind(row), row.item.toolArgs); }
    return row.questionExit.interrupted ? $r('app.string.desktop_question_tool_interrupted') :
      $r('app.string.desktop_question_tool_cancelled');
  }

  /**
   * 行内摘要：文件编辑行的标题已经是「编辑 <文件名>」，摘要再写一遍文件名只是重复。
   * 原版 WebUI 的编辑行就是**单段**「编辑 qa-patch-webui.txt」，所以这里在重复时留空。
   */
  private stepSummaryOrBlank(row: DesktopToolStep): ResourceStr {
    const summary: ResourceStr = this.stepSummary(row);
    if (typeof summary !== 'string' || summary.length === 0) { return summary; }
    const target = patchTargetPath(row.item.toolArgs);
    return target.length > 0 && summary === desktopFileName(target) ? '' : summary;
  }

  private structuredQuestion(row: DesktopToolStep): boolean {
    return row.questionExit !== undefined || this.questionPanels?.get(row.id)?.queued !== undefined;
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

  @Builder
  private PreviewLine(line: DiffLine, key: string) {
    Row({ space: 4 }) {
      if (line.kind === DiffLineKind.SKIPPED) {
        Text($r('app.string.desktop_process_diff_context', line.skipped)).fontSize(Fs.MICRO).lineHeight(16)
          .fontColor($r('sys.color.font_secondary'))
      } else {
        Text(line.kind === DiffLineKind.ADDED ? '+' : line.kind === DiffLineKind.REMOVED ? '-' : ' ')
          .fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(16).width(13).fontColor(this.diffInk(line.kind))
        Text(line.text).fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(16).layoutWeight(1)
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
            { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key(key + '-Open').height(26).layoutWeight(1).fontSize(Fs.CAPTION).padding(0)
            .onClick((): void => {
              const path = file.moveTo ?? file.path;
              this.onFile(path, desktopFileName(path));
            }).hoverEffect(HoverEffect.Auto)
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
      .backgroundColor($r('app.color.markdown_code_block_fill'))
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
        Button($r('app.string.desktop_process_open_file'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .onClick((): void => { this.open(row); }).hoverEffect(HoverEffect.Auto)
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
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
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
      .onClick((): void => { this.inspect(callId); }).hoverEffect(HoverEffect.Auto)
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_browser_right_up_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.key('desktopTimelineReceiptTree-' + callId).width(32).height(32).padding(0).borderRadius(Radius.S)
      .accessibilityText($r('app.string.desktop_a11y_open_external'))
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
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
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
        .onClick((): void => { this.onTimelineReceipt(receipt.tree, task.id); }).hoverEffect(HoverEffect.Auto)
      }, (task: DesktopTimelineReceiptTask): string => task.id)
      if (receipt.total > receipt.tasks.length) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Text($r('app.string.desktop_timeline_receipt_more', receipt.total - receipt.tasks.length)).fontSize(Fs.CAPTION)
            Image($r('app.media.dsh_browser_right_up_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          }
        }.height(28).onClick((): void => { this.onTimelineReceipt(receipt.tree, ''); }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%').padding(4).borderRadius(Radius.S).alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.workspace_panel'))
  }

  private stepProjected(row: DesktopToolStep): boolean {
    return row.id.length > 0 && this.projectedNodeKeys.length > 0 &&
      this.projectedNodeKeys.includes('9:tool-call' + row.id);
  }

  private stepMinHeight(row: DesktopToolStep): number {
    if (row.id.length === 0 || this.projectedNodeHeights.size === 0) { return 0; }
    const natural = this.projectedNodeHeights.get('9:tool-call' + row.id) ?? 0;
    return Number.isFinite(natural) && natural > 0 ? natural : 0;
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
      this.onStepAreaChange(row.id, Number(area.globalPosition.x), Number(area.globalPosition.y),
        Number(area.width), Number(area.height));
    })
    .onDisAppear((): void => { this.onStepAreaChange(row.id, 0, 0, 0, 0); })
  }

  @Builder
  private QuestionPanelAction(id: string) {
    Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        Image($r('app.media.dsh_question_outline')).width(14).height(14).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
        Text(this.questionActionLabel(id)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
    }.key('desktopProcessQuestionPanel-' + id).height(30).padding({ left: 6, right: 6 }).borderRadius(Radius.S)
      .accessibilityText(this.questionActionLabel(id)).onClick((): void => { this.inspect(id); }).hoverEffect(HoverEffect.Auto)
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

  @Builder
  private GenericStep(row: DesktopToolStep) {
    Column({ space: 3 }) {
      Row({ space: 4 }) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          // DisclosureRow：24+delta 行高、16+delta 图标槽内 14+delta 图形、6 槽后距、
          // 标题/摘要吃 secondary 档（min(body−1, max(13, body−2))）。
          Row({ space: 6 }) {
            Stack({ alignContent: Alignment.Center }) {
              if (!this.structuredQuestion(row)) {
                Image(this.icon(this.kind(row))).width(14 + desktopContentFontDelta(this.bodySize))
                  .height(14 + desktopContentFontDelta(this.bodySize)).supportSvg2(true)
              } else {
                Image($r('app.media.dsh_question_outline')).width(14 + desktopContentFontDelta(this.bodySize))
                  .height(14 + desktopContentFontDelta(this.bodySize)).supportSvg2(true)
                  .draggable(false).accessibilityLevel('no')
              }
            }.width(16 + desktopContentFontDelta(this.bodySize))
            .height(16 + desktopContentFontDelta(this.bodySize)).accessibilityLevel('no')
            Text(this.structuredQuestion(row) ? $r('app.string.desktop_question_tool_title') : this.titleText(row))
              .fontSize(desktopSecondaryFontSize(this.bodySize)).lineHeight(24 + desktopContentFontDelta(this.bodySize))
              .fontColor(this.rowInk(row)).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            // ToolRow.module.css:26-33 的 2×2 分隔点：与 Row space 6 叠加成两侧 8；色取 label-caption。
            Circle().width(2).height(2).fill($r('app.color.desktop_surface_label_caption'))
              .margin({ left: 2, right: 2 }).accessibilityLevel('no')
            Text(this.stepSummaryOrBlank(row)).fontSize(desktopSecondaryFontSize(this.bodySize))
              .lineHeight(24 + desktopContentFontDelta(this.bodySize)).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1).fontColor(this.summaryInk(row))
            Image($r('app.media.dsh_browser_chevron_right_outline')).width(9).height(9).supportSvg2(true)
              .rotate({ angle: this.inspected === row.id ? 90 : 0 })
              .accessibilityLevel('no')
          }.width('100%')
        }.key('desktopProcessStep-' + row.id).padding(0).layoutWeight(1).height(24 + desktopContentFontDelta(this.bodySize))
        .borderRadius(Radius.S)
        .accessibilityText(this.titleText(row) + (this.structuredQuestion(row) ? '' : ' ' + this.statusText(row)))
        .accessibilityDescription(this.inspected === row.id ?
          $r('app.string.desktop_question_collapse') : $r('app.string.desktop_question_expand'))
        .onHover((active: boolean): void => { this.setRowHover(row.id, active); })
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
    // ChatGroupSeat.module.css:5-21,31-50,109-114：gap 6、leading 16+delta 方槽、
    // 活动图标与 chevron 同位（hover/展开时切箭头，不再旋转 180°）、标签 body 字号 24+delta 省略。
    Row({ space: 6 }) {
      Stack({ alignContent: Alignment.Center }) {
        if (this.groupHovered || this.expanded) {
          Image(this.expanded ? $r('app.media.dsh_queue_chevron_up_outline') :
            $r('app.media.dsh_queue_chevron_down_outline'))
            .width(14 + desktopContentFontDelta(this.bodySize))
            .height(14 + desktopContentFontDelta(this.bodySize))
            .supportSvg2(true).fillColor(this.groupInk()).draggable(false).accessibilityLevel('no')
        } else {
          Image(this.processIcon(view.activity)).width(this.processIconSize(view.activity))
            .height(this.processIconSize(view.activity)).supportSvg2(true).fillColor(this.groupInk())
            .draggable(false).accessibilityLevel('no')
        }
      }.width(16 + desktopContentFontDelta(this.bodySize)).height(16 + desktopContentFontDelta(this.bodySize))
      .accessibilityLevel('no')
      Text(view.label).fontSize(this.bodySize).lineHeight(24 + desktopContentFontDelta(this.bodySize))
        .fontColor(this.groupInk()).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  build() {
    Column() {
      if (this.grouped) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.GroupHeader(this.processHeader())
        }.key('desktopProcessGroup-' + (this.group?.id ?? ''))
          // ChatGroupSeat.module.css:10-11,98-100：`.title` 无底线；仅展开时补 8px 底部内距。
          .padding({ left: 0, right: 0, top: 0, bottom: this.expanded ? 8 : 0 })
          .width('100%').height(24 + desktopContentFontDelta(this.bodySize) + (this.expanded ? 8 : 0))
          .borderRadius(Radius.S).accessibilitySelected(this.expanded)
          .onClick(this.onToggle)
          .onHover((active: boolean): void => { if (this.groupHovered !== active) { this.groupHovered = active; } })
          .hoverEffect(HoverEffect.None)
      }
      if (this.expanded || !this.grouped) {
        // ChatGroupSeat.module.css:150-151：组内成员相邻间距 4px；组头到首行由展开态 8px 底内距承担。
        Column({ space: 4 }) {
          ForEach(this.group?.steps ?? [], (row: DesktopToolStep): void => { this.Step(row) },
            (row: DesktopToolStep): string => row.id + (row.timelineRevision === 0 ? '' : ':' + row.timelineRevision) +
              (row.diffRevision === undefined ? '' : ':diff:' + row.diffRevision) +
              (row.skillRevision === undefined ? '' : ':skill:' + row.skillRevision))
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
  }
}
