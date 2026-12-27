import type { DesktopCompactionRow as DesktopCompactionRowData } from './DesktopCompactionModel';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { Fs, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';
import type { AnimatorOptions, AnimatorResult, Theme } from '@kit.ArkUI';
import { settings } from '@kit.BasicServicesKit';

const PREVIEW_TOOLTIP_DELAY_MS: number = 200;
// 上游 TextShimmer.module.css：1.5s / 0.3s / steps(48,end) / infinite；扫光在 0..66.6667% 走完 -100%→100%。
const SHIMMER_STEPS: number = 48;
const SHIMMER_TRAVEL_STEPS: number = 32;
const SHIMMER_DURATION: number = 1500;
const SHIMMER_DELAY: number = 300;
const SHIMMER_SEPARATOR_GAP: number = 8;
const SHIMMER_SEPARATOR_WIDTH: number = 2;
// 上游 ChatView.module.css 运行态覆盖：基色 label-deep-diving / 扫光 label-deep-diving-shimmer。
// 优先读取浅深资源 desktop_chat_running_label / desktop_chat_running_shimmer，仅解析失败时兜底原静态值。
const FALLBACK_RUNNING_INK: number = 0xFF345EBA;
const FALLBACK_RUNNING_SHIMMER: number = 0xFF243D80;

function shimmerUnit(value: number): number { return Math.min(1, Math.max(0, value)); }

function shimmerIntensity(point: number, start: number, width: number): number {
  const position = (point - start) / width;
  return shimmerUnit(Math.min(position / 0.4, (1 - position) / 0.4));
}

function shimmerColor(base: number, highlight: number, intensity: number): string {
  const amount = shimmerUnit(intensity);
  const r = Math.round(((base >>> 16 & 255) * (1 - amount)) + ((highlight >>> 16 & 255) * amount));
  const g = Math.round(((base >>> 8 & 255) * (1 - amount)) + ((highlight >>> 8 & 255) * amount));
  const b = Math.round(((base & 255) * (1 - amount)) + ((highlight & 255) * amount));
  const color = ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0;
  return '#' + color.toString(16).padStart(8, '0');
}

@Component
export struct DesktopCompactionRow {
  @Prop @Watch('syncPreviewIdentity') row: DesktopCompactionRowData;
  @Prop @Watch('syncPreviewIdentity') previewAvailable: boolean = false;
  @Prop bodySize: number = 14;
  @Prop fontFamily: string = '';
  @Prop codeFamily: string = 'monospace';
  @Prop expanded: boolean = false;
  @StorageProp('dshAppearanceMode') @Watch('refreshShimmerAppearance') private appearance: string = 'system';
  onExpand: () => void = (): void => {};
  onOpenSummary: (summarySequence: number, isCurrent: () => boolean) => Promise<ResourceStr | undefined> =
    async (): Promise<undefined> => undefined;

  @State private opening: boolean = false;
  @State private hovered: boolean = false;
  @State private focused: boolean = false;
  @State private pressing: boolean = false;
  @State private tooltipVisible: boolean = false;
  @State @Watch('failureChanged') private failure: ResourceStr | undefined = undefined;
  @State private titleWidth: number = 0;
  @State private summaryWidth: number = 0;
  @State private shimmerStep: number = -1;
  @State private runningInk: number = FALLBACK_RUNNING_INK;
  @State private runningHighlight: number = FALLBACK_RUNNING_SHIMMER;

  private previewIdentity: string = '';
  private previewGeneration: number = 0;
  private tooltipTimer: number = -1;
  private announcedFailure: string = '';
  private mounted: boolean = false;
  private visible: boolean = false;
  private reducedMotion: boolean = false;
  private observingMotion: boolean = false;
  private animator?: AnimatorResult;
  private paletteReady: boolean = false;
  private readonly motionChanged = (enabled: boolean): void => {
    this.reducedMotion = enabled;
    this.syncShimmer();
  };

  /** CompactionItem.tsx:103 `<p role="alert">`：失败摘要首次出现单次动态播报（SDK 无 live region）。 */
  private failureChanged(): void {
    const value = this.failure;
    if (value === undefined) { this.announcedFailure = ''; return; }
    const key: string = typeof value === 'string' ? 's:' + value : 'r:' + String(value.id);
    if (key === this.announcedFailure) { return; }
    this.announcedFailure = key;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
      else { event.textResourceAnnouncedForAccessibility = value; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  aboutToAppear(): void {
    this.mounted = true;
    this.syncPreviewIdentity();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.visible = false;
    this.stopShimmer();
    this.releaseMotionListener();
    this.paletteReady = false;
    this.previewIdentity = '';
    this.previewGeneration++;
    this.dismissTooltip();
  }

  onWillApplyTheme(_theme: Theme): void {
    if (this.mounted) {
      this.refreshShimmerAppearance();
    }
  }

  private refreshShimmerAppearance(): void {
    this.paletteReady = false;
    if (!this.mounted || !this.running()) { return; }
    Promise.resolve().then((): void => {
      if (this.mounted && this.running()) { this.ensurePalette(); }
    });
  }

  private resolvePaletteColor(resource: Resource, fallback: number): number {
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      if (manager !== undefined) {
        const raw: number = manager.getColorSync(resource.id);
        if (Number.isFinite(raw)) { return (0xFF000000 | (raw & 0xFFFFFF)) >>> 0; }
      }
    } catch (_) {}
    return fallback;
  }

  private ensurePalette(): void {
    if (this.paletteReady) { return; }
    this.paletteReady = true;
    const ink: number = this.resolvePaletteColor($r('app.color.desktop_chat_running_label'), FALLBACK_RUNNING_INK);
    const highlight: number = this.resolvePaletteColor($r('app.color.desktop_chat_running_shimmer'),
      FALLBACK_RUNNING_SHIMMER);
    if (this.runningInk !== ink) { this.runningInk = ink; }
    if (this.runningHighlight !== highlight) { this.runningHighlight = highlight; }
  }

  private ensureMotionListener(): void {
    if (this.observingMotion) { return; }
    try {
      this.reducedMotion = accessibility.isAnimationReduceEnabledSync();
      accessibility.onAnimationReduceStateChange(this.motionChanged);
      this.observingMotion = true;
    } catch (_) {
      this.reducedMotion = false;
    }
  }

  private releaseMotionListener(): void {
    if (!this.observingMotion) { return; }
    try { accessibility.offAnimationReduceStateChange(this.motionChanged); } catch (_) {}
    this.observingMotion = false;
  }

  private motionAllowed(): boolean {
    if (this.reducedMotion) { return false; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return false; }
    try {
      const value = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
        settings.domainName.DEVICE_SHARED);
      return value.length === 0 || Number(value) !== 0;
    } catch (_) { return true; }
  }

  private stopShimmer(): void {
    const animator = this.animator;
    this.animator = undefined;
    if (animator !== undefined) {
      animator.onFrame = (_: number): void => {};
      animator.cancel();
    }
    if (this.shimmerStep !== -1) { this.shimmerStep = -1; }
  }

  private syncShimmer(): void {
    if (!this.mounted || !this.running()) {
      this.visible = false;
      this.releaseMotionListener();
      this.stopShimmer();
      return;
    }
    this.ensurePalette();
    if (!this.visible) {
      this.releaseMotionListener();
      this.stopShimmer();
      return;
    }
    this.ensureMotionListener();
    if (!this.motionAllowed()) {
      this.stopShimmer();
      return;
    }
    if (this.animator !== undefined) { return; }
    const options: AnimatorOptions = { duration: SHIMMER_DURATION, easing: 'linear', delay: SHIMMER_DELAY,
      fill: 'none', direction: 'normal', iterations: -1, begin: 0, end: 1 };
    const animator = this.getUIContext().createAnimator(options);
    this.animator = animator;
    animator.onFrame = (progress: number): void => {
      if (this.animator !== animator) { return; }
      const step = Math.floor(shimmerUnit(progress) * SHIMMER_STEPS);
      const visibleStep = step < SHIMMER_TRAVEL_STEPS ? step : -1;
      if (this.shimmerStep !== visibleStep) { this.shimmerStep = visibleStep; }
    };
    animator.play();
  }

  private shimmerGroupWidth(): number {
    return this.titleWidth + SHIMMER_SEPARATOR_GAP * 2 + SHIMMER_SEPARATOR_WIDTH + this.summaryWidth;
  }

  private shimmerSummaryStart(): number {
    return this.titleWidth + SHIMMER_SEPARATOR_GAP * 2 + SHIMMER_SEPARATOR_WIDTH;
  }

  private sweepStart(width: number): number {
    return width * (2 * this.shimmerStep / SHIMMER_TRAVEL_STEPS - 1);
  }

  private buildShader(start: number, width: number): ShaderStyle {
    const base = this.runningInk;
    const moving = this.running() && this.shimmerStep >= 0;
    const group = this.shimmerGroupWidth();
    if (!moving || width <= 0 || group <= 0) { return new ColorShaderStyle(base); }
    const band = this.sweepStart(group);
    const positions: number[] = [0, 1];
    for (const edge of [0, 0.4, 0.6, 1]) {
      const stop = (band + group * edge - start) / width;
      if (stop > 0 && stop < 1) { positions.push(stop); }
    }
    positions.sort((a: number, b: number): number => a - b);
    const colors: Array<[ResourceColor, number]> = [];
    const highlight = this.runningHighlight;
    for (const position of positions) {
      const shimmer = shimmerIntensity(start + width * position, band, group);
      colors.push([shimmerColor(base, highlight, shimmer), position]);
    }
    const options: LinearGradientOptions = { angle: 105, colors: colors };
    return new LinearGradientStyle(options);
  }

  private titleShader(): ShaderStyle {
    return this.buildShader(0, this.titleWidth);
  }

  private summaryShader(): ShaderStyle {
    return this.buildShader(this.shimmerSummaryStart(), this.summaryWidth);
  }

  private syncPreviewIdentity(): void {
    const identity: string = this.row.id + ':' + String(this.row.summarySequence ?? -1) + ':' +
      String(this.previewAvailable);
    if (identity === this.previewIdentity) {
      this.syncShimmer();
      return;
    }
    this.previewIdentity = identity;
    this.previewGeneration++;
    this.opening = false;
    this.failure = undefined;
    this.hovered = false;
    this.focused = false;
    this.pressing = false;
    this.dismissTooltip();
    this.syncShimmer();
  }

  private canOpen(): boolean {
    return this.previewAvailable && this.row.status === 'landed' && this.row.summarySequence !== undefined;
  }

  private details(): string | undefined {
    const output: string | undefined = this.row.status === 'ended' ? this.row.error ?? this.row.fallbackSummary : undefined;
    return output !== undefined && output.includes('\n') ? output : undefined;
  }

  private title(): Resource {
    return this.row.status === 'landed' && this.row.commandId === undefined
      ? $r('app.string.desktop_compaction_title') : $r('app.string.desktop_compaction_command_title');
  }

  private summary(): ResourceStr {
    if (this.row.status === 'landed') {
      const items: number | undefined = this.row.shadowedItemCount;
      const tokens: number | undefined = this.row.shadowedTokenCount;
      if (items !== undefined && tokens !== undefined) {
        return $r('app.string.desktop_compaction_completed', String(items), String(tokens));
      }
      return this.row.fallbackSummary ?? $r('app.string.desktop_compaction_landed');
    }
    if (this.row.status === 'running') { return $r('app.string.desktop_compaction_running'); }
    if (this.row.status === 'interrupted') { return $r('app.string.desktop_compaction_task_stopped'); }
    return this.row.error ?? this.row.fallbackSummary ?? $r('app.string.desktop_trace_completed');
  }

  private failed(): boolean {
    return this.row.status === 'interrupted' || (this.row.status === 'ended' && this.row.error !== undefined);
  }

  private actionDescription(): Resource {
    if (this.canOpen()) { return $r('app.string.desktop_compaction_open'); }
    return this.expanded ? $r('app.string.desktop_question_collapse') : $r('app.string.desktop_question_expand');
  }

  private running(): boolean {
    return this.row.status === 'running';
  }

  private statusLabel(): Resource | undefined {
    if (this.opening || this.running()) { return $r('app.string.status_running'); }
    return this.failed() ? $r('app.string.desktop_trace_failed') : undefined;
  }

  private dismissTooltip(): void {
    if (this.tooltipTimer !== -1) {
      clearTimeout(this.tooltipTimer);
      this.tooltipTimer = -1;
    }
    this.tooltipVisible = false;
  }

  private syncTooltip(): void {
    if (!this.canOpen() || this.opening || (!this.hovered && !this.focused)) {
      this.dismissTooltip();
    } else if (!this.tooltipVisible && this.tooltipTimer === -1) {
      this.tooltipTimer = setTimeout((): void => {
        this.tooltipTimer = -1;
        this.tooltipVisible = true;
      }, PREVIEW_TOOLTIP_DELAY_MS);
    }
  }

  private async openSummary(): Promise<void> {
    const sequence: number | undefined = this.row.summarySequence;
    if (!this.canOpen() || sequence === undefined || this.opening) { return; }
    const generation: number = ++this.previewGeneration;
    const isCurrent: () => boolean = (): boolean => generation === this.previewGeneration;
    this.opening = true;
    this.failure = undefined;
    this.dismissTooltip();
    try {
      const failure: ResourceStr | undefined = await this.onOpenSummary(sequence, isCurrent);
      if (isCurrent()) { this.failure = failure; }
    } catch (error) {
      if (isCurrent()) {
        this.failure = error instanceof Error ? error.message : $r('app.string.desktop_compaction_read_failed');
      }
    } finally {
      if (isCurrent()) { this.opening = false; }
    }
  }

  private active(): boolean {
    return !this.opening && (this.hovered || this.focused || this.pressing);
  }

  /** WebUI 仅 :hover 升到 label-secondary / 垫 interactive-bg-hover；focus-visible 只换图标。 */
  private hoverActive(): boolean {
    return this.hovered || this.pressing;
  }

  private leadingIcon(): Resource {
    if (this.details() !== undefined && this.expanded) { return $r('app.media.dsh_queue_chevron_down_outline'); }
    if (this.active() && (this.canOpen() || this.details() !== undefined)) {
      return $r('app.media.dsh_browser_chevron_right_outline');
    }
    return $r('app.media.dsh_compaction_api_outline');
  }

  @Builder
  private Header() {
    Row() {
      Row() {
        // CompactionItem/CommandStatusRow：运行与打开态均保留 API 图标。
        Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }.width(this.bodySize + 2).justifyContent(FlexAlign.Center).margin({ right: 6 })
      if (this.running()) {
        // TextShimmer：标题与摘要共用同一条 105° 线性渐变扫光带，基色/亮色取自运行态令牌。
        Text(this.title()).fontSize(desktopSecondaryFontSize(this.bodySize))
          .lineHeight(24 + desktopContentFontDelta(this.bodySize)).fontFamily(this.fontFamily)
          .fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)
          .shaderStyle(this.titleShader())
          .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
            this.visible = visible && ratio > 0;
            this.syncShimmer();
          })
          .onAreaChange((_previous: Area, current: Area): void => {
            const width = Number(current.width);
            if (Math.abs(this.titleWidth - width) > 0.1) { this.titleWidth = width; }
          })
      } else {
        Text(this.title()).fontSize(desktopSecondaryFontSize(this.bodySize))
          .lineHeight(24 + desktopContentFontDelta(this.bodySize)).fontFamily(this.fontFamily)
          .fontColor(this.hoverActive() ? $r('app.color.desktop_surface_label_secondary')
            : $r('app.color.desktop_surface_label_tertiary')).maxLines(1)
      }
      // MessageItem.module.css:170-177 `.compactionSep` 取 --dsw-alias-label-caption。
      Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption')).margin({ left: 8, right: 8 })
        .accessibilityLevel('no')
      if (this.running()) {
        Text(this.summary()).key('desktopCompactionSummary-' + this.row.id)
          .fontSize(desktopSecondaryFontSize(this.bodySize))
          .lineHeight(24 + desktopContentFontDelta(this.bodySize))
          .fontFamily(this.fontFamily).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          .fontColor($r('app.color.desktop_chat_running_label')).shaderStyle(this.summaryShader())
          .onAreaChange((_previous: Area, current: Area): void => {
            const width = Number(current.width);
            if (Math.abs(this.summaryWidth - width) > 0.1) { this.summaryWidth = width; }
          })
      } else {
        Text(this.summary()).key('desktopCompactionSummary-' + this.row.id)
          .fontSize(desktopSecondaryFontSize(this.bodySize))
          .lineHeight(24 + desktopContentFontDelta(this.bodySize))
          .fontFamily(this.fontFamily).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          // 失败摘要取 state-error-primary（CommandStatusRow.module.css:33-36；MessageItem.module.css:277-281）。
          .fontColor(this.failed() ? $r('app.color.desktop_state_error_primary')
            : this.hoverActive() ? $r('app.color.desktop_surface_label_secondary')
              : $r('app.color.desktop_surface_label_tertiary'))
      }
    }.width('100%').height(this.bodySize + 10).alignItems(VerticalAlign.Center)
  }

  @Builder
  private PreviewTooltip() {
    Text($r('app.string.desktop_compaction_open')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
      .padding({ left: 8, right: 8, top: 5, bottom: 5 }).accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  build() {
    Column() {
      if (this.canOpen() || this.details() !== undefined) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Header()
        }.key((this.canOpen() ? 'desktopCompactionOpen-' : 'desktopCompactionDetails-') + this.row.id)
          .width('100%').height(this.bodySize + 10).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.opening).accessibilityGroup(true)
          .accessibilityDescription(this.actionDescription())
          .accessibilitySelected(this.expanded)
          .backgroundColor(!this.opening && this.hoverActive()
            ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => {
            this.hovered = hovered;
            this.syncTooltip();
          })
          .onFocus((): void => {
            this.focused = true;
            this.syncTooltip();
          })
          .onBlur((): void => {
            this.focused = false;
            this.syncTooltip();
          })
          .onTouch((event: TouchEvent): void => {
            this.pressing = event.type === TouchType.Down || event.type === TouchType.Move;
          })
          .onClick((): void => {
            if (this.canOpen()) { this.openSummary(); } else { this.onExpand(); }
          })
          .bindPopup(this.tooltipVisible, { builder: this.PreviewTooltip(), placement: Placement.Top,
            targetSpace: 6, enableArrow: false, focusable: false, mask: false, autoCancel: false,
            systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.dismissTooltip(); } } }).hoverEffect(HoverEffect.None)
      } else {
        this.Header()
      }
      if (this.expanded && this.details() !== undefined) {
        Scroll() {
          // CommandStatusRow.module.css:33-36 `.body[data-error]` 取 state-error-primary。
          Text(this.details()).key('desktopCompactionOutput-' + this.row.id).fontSize(this.bodySize - 2)
            .fontFamily(this.codeFamily).fontColor(this.failed() ? $r('app.color.desktop_state_error_primary') :
              $r('sys.color.font_primary')).width('100%')
            .copyOption(CopyOptions.LocalDevice)
        }.constraintSize({ maxHeight: 260 }).width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 })
        .fadingEdge(true)
          // R55-2 B-02：CommandStatusRow.module.css:38-45 body = margin 4px 0 4px 4px / 0.5 border-l1 /
          // radius-lg(16) / markdown-code-block 底。
          .margin({ left: 4, top: 4, bottom: 4 })
          .borderRadius(Radius.L).backgroundColor($r('app.color.markdown_code_block_fill'))
          .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l1'))
      }
      if (this.failure !== undefined) {
        // CompactionItem.tsx:103 `<p role="alert">` 无错误配色（继承正文 label-primary），不借 state-error-primary。
        Text(this.failure).key('desktopCompactionFailure-' + this.row.id).fontSize(this.bodySize - 1)
          .fontFamily(this.fontFamily).fontColor($r('sys.color.font_primary'))
          .width('100%').accessibilityLevel('yes')
      }
    }.key('desktopCompactionMarker-' + this.row.id).width('100%').padding({ top: 2, bottom: 2 })
      .alignItems(HorizontalAlign.Start).accessibilityStateDescription(this.statusLabel())
  }
}
