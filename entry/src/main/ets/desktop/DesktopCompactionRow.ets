import type { DesktopCompactionRow as DesktopCompactionRowData } from './DesktopCompactionModel';
import { desktopSecondaryFontSize } from './DesktopTheme';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { Fs, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';

const PREVIEW_TOOLTIP_DELAY_MS: number = 200;

@Component
export struct DesktopCompactionRow {
  @Prop @Watch('syncPreviewIdentity') row: DesktopCompactionRowData;
  @Prop @Watch('syncPreviewIdentity') previewAvailable: boolean = false;
  @Prop bodySize: number = 14;
  @Prop fontFamily: string = '';
  @Prop codeFamily: string = 'monospace';
  @Prop expanded: boolean = false;
  onExpand: () => void = (): void => {};
  onOpenSummary: (summarySequence: number, isCurrent: () => boolean) => Promise<ResourceStr | undefined> =
    async (): Promise<undefined> => undefined;

  @State private opening: boolean = false;
  @State private hovered: boolean = false;
  @State private focused: boolean = false;
  @State private pressing: boolean = false;
  @State private tooltipVisible: boolean = false;
  @State @Watch('failureChanged') private failure: ResourceStr | undefined = undefined;

  private previewIdentity: string = '';
  private previewGeneration: number = 0;
  private tooltipTimer: number = -1;
  private announcedFailure: string = '';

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
    this.syncPreviewIdentity();
  }

  aboutToDisappear(): void {
    this.previewIdentity = '';
    this.previewGeneration++;
    this.dismissTooltip();
  }

  private syncPreviewIdentity(): void {
    const identity: string = this.row.id + ':' + String(this.row.summarySequence ?? -1) + ':' +
      String(this.previewAvailable);
    if (identity === this.previewIdentity) { return; }
    this.previewIdentity = identity;
    this.previewGeneration++;
    this.opening = false;
    this.failure = undefined;
    this.hovered = false;
    this.focused = false;
    this.pressing = false;
    this.dismissTooltip();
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
        // CompactionItem/CommandStatusRow：运行与打开态均保留 API 图标；仓库无可复用 TextShimmer，
        // 运行态文字改用其基色 desktop_chat_running_label 作为静态提示，不新建动画/定时器。
        Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }.width(this.bodySize + 2).justifyContent(FlexAlign.Center).margin({ right: 6 })
      Text(this.title()).fontSize(desktopSecondaryFontSize(this.bodySize)).fontFamily(this.fontFamily)
        .fontColor(this.running() ? $r('app.color.desktop_chat_running_label')
          : this.active() ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary')).maxLines(1)
      // MessageItem.module.css:170-177 `.compactionSep` 取 --dsw-alias-label-caption。
      Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption')).margin({ left: 8, right: 8 })
        .accessibilityLevel('no')
      Text(this.summary()).key('desktopCompactionSummary-' + this.row.id)
        .fontSize(desktopSecondaryFontSize(this.bodySize))
        .fontFamily(this.fontFamily).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        // 失败摘要取 state-error-primary（CommandStatusRow.module.css:33-36；MessageItem.module.css:277-281）。
        .fontColor(this.running() ? $r('app.color.desktop_chat_running_label')
          : this.failed() ? $r('app.color.desktop_state_error_primary')
          : this.active() ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary'))
    }.width('100%').height(this.bodySize + 10).alignItems(VerticalAlign.Center)
  }

  @Builder
  private PreviewTooltip() {
    Text($r('app.string.desktop_compaction_open')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
      .padding({ left: 8, right: 8, top: 5, bottom: 5 }).accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  build() {
    Column({ space: 4 }) {
      if (this.canOpen() || this.details() !== undefined) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Header()
        }.key((this.canOpen() ? 'desktopCompactionOpen-' : 'desktopCompactionDetails-') + this.row.id)
          .width('100%').height(this.bodySize + 10).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.opening).accessibilityGroup(true)
          .accessibilityDescription(this.actionDescription())
          .accessibilitySelected(this.expanded)
          .backgroundColor(this.active() ? $r('app.color.workspace_selection') : Color.Transparent)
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
