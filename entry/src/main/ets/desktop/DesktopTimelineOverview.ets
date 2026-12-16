import { DesktopTimelineHelp } from './DesktopTimelineHelp';
import type { DesktopTimelineTree } from './DesktopTimelineModel';
import { desktopTimelineStatus } from './DesktopTimelineModel';
import { DESKTOP_TIMELINE_MINUTE, desktopTimelineDuration, desktopTimelineElapsed,
  desktopTimelineEstimate } from './DesktopTimelineMetricsModel';
import { desktopTimelinePercent } from './DesktopTimelinePreferences';
import { DesktopTimelineProgressBar } from './DesktopTimelineProgressBar';
import { Fs, Radius } from 'appstate';

const DESKTOP_TL_OVERVIEW_TITLE_FONT = 12.35; // token-exempt: WebUI timeline-overview .95em=12.35
const DESKTOP_TL_OVERVIEW_TITLE_LINE = 17.3; // token-exempt: WebUI title line-height 1.4
const DESKTOP_TL_OVERVIEW_TAG_LINE = 17; // token-exempt: WebUI Tag 11/17
const DESKTOP_TL_OVERVIEW_PERCENT_LINE = 34; // token-exempt: WebUI strong 28*1.2
const DESKTOP_TL_OVERVIEW_STATS_FONT = 10; // token-exempt: WebUI task-stats .78em=10
const DESKTOP_TL_OVERVIEW_STATS_LINE = 15; // token-exempt: WebUI task-stats line-height 1.5

@Component
export struct DesktopTimelineOverview {
  @Prop @Watch('syncClock') tree?: DesktopTimelineTree = undefined;
  @Prop @Watch('syncClock') active: boolean = false;
  @Prop @Watch('syncClock') running: boolean = false;
  @Prop decimals: number = 2;
  @Prop segmented: boolean = true;
  @State private now: number = 0;
  private timer: number = -1;
  private mounted: boolean = false;

  aboutToAppear(): void { this.mounted = true; this.syncClock(); }

  aboutToDisappear(): void { this.mounted = false; this.stopClock(); }

  private stopClock(): void {
    if (this.timer >= 0) { clearTimeout(this.timer); this.timer = -1; }
  }

  private working(): boolean { return this.running && this.tree?.status === 'active'; }

  private syncClock(): void {
    this.stopClock();
    if (!this.mounted || !this.active || !this.working()) { return; }
    const now = Date.now();
    this.now = now;
    this.timer = setTimeout((): void => { this.syncClock(); }, DESKTOP_TIMELINE_MINUTE - now % DESKTOP_TIMELINE_MINUTE);
  }

  private elapsed(): number {
    return desktopTimelineElapsed(this.tree?.createdAt ?? 0, this.tree?.latestActivityAt ?? 0, this.now, this.working());
  }

  private estimate(): string {
    const estimate = desktopTimelineEstimate(this.elapsed(), this.tree?.progress ?? 0);
    return estimate || this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_timeline_metric_unknown').id) || '–';
  }

  private leafCount(): number {
    const parts = this.tree?.parts;
    return parts === undefined ? 0 : parts.done.leaves + parts.active.leaves + parts.pending.leaves + parts.blocked.leaves;
  }

  private statusInk(): Resource {
    const status = this.tree?.status ?? 'pending';
    if (status === 'active') { return $r('app.color.desktop_state_business_primary'); }
    if (status === 'done') { return $r('app.color.desktop_state_success_primary'); }
    if (status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }
    if (status === 'retired') { return $r('sys.color.font_tertiary'); }
    return $r('sys.color.font_secondary');
  }

  private statusFill(): ResourceColor {
    const status = this.tree?.status ?? 'pending';
    if (status === 'active') { return $r('app.color.desktop_state_business_background'); }
    if (status === 'done') { return $r('app.color.desktop_state_success_background'); }
    if (status === 'blocked') { return $r('app.color.desktop_surface_warn_tint'); }
    if (status === 'retired') { return Color.Transparent; }
    return $r('app.color.composer_selector_fill');
  }

  private statusBackground(): Resource {
    const status = this.tree?.status ?? 'pending';
    if (status === 'active') { return $r('app.color.desktop_timeline_overview_active_background'); }
    if (status === 'done') { return $r('app.color.desktop_timeline_overview_done_background'); }
    if (status === 'blocked') { return $r('app.color.desktop_timeline_overview_blocked_background'); }
    return $r('app.color.desktop_timeline_overview_neutral_background');
  }

  build() {
    Column({ space: 0 }) {
      Row() {
        Text($r('app.string.desktop_timeline_metric_progress')).fontSize(DESKTOP_TL_OVERVIEW_TITLE_FONT)
          .lineHeight(DESKTOP_TL_OVERVIEW_TITLE_LINE) // token-exempt: WebUI timeline-overview .95em
          .fontWeight(FontWeight.Medium)
        Blank()
        Text(desktopTimelineStatus(this.tree?.status ?? 'pending')).fontSize(Fs.MICRO)
          .lineHeight(DESKTOP_TL_OVERVIEW_TAG_LINE) // token-exempt: WebUI Tag 11/17
          .fontWeight(FontWeight.Medium).fontColor(this.statusInk())
          .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
          .backgroundColor(this.statusFill())
      }.width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 16 })
      Row({ space: 14 }) {
        Row() {
          DesktopTimelineProgressBar({ progress: this.tree?.progress ?? 0, status: this.tree?.status ?? 'pending',
            parts: this.segmented ? this.tree?.parts : undefined, decimals: this.decimals,
            progressKey: 'desktopTimelineTreeProgress', animateFlow: this.active })
        }.layoutWeight(1)
        Text() {
          Span(desktopTimelinePercent(this.tree?.progress ?? 0, this.decimals)).fontSize(28) // token-exempt: WebUI strong 28
            .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
          Span('\u200A').fontSize(16).accessibilityLevel('no') // 1px 间距（timeline.css:91）
          Span('%').fontSize(16) // token-exempt: WebUI strong>span 16
            .fontColor($r('sys.color.font_secondary'))
        }.lineHeight(DESKTOP_TL_OVERVIEW_PERCENT_LINE).letterSpacing(-0.84) // token-exempt: WebUI 28*1.2 / -0.03em
      }.width('100%').alignItems(VerticalAlign.Center)
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
        Text($r('app.string.desktop_timeline_metric_leaves', this.tree?.parts?.done.leaves ?? 0, this.leafCount()))
          .key('desktopTimelineTreeLeaves').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)
          .lineHeight(DESKTOP_TL_OVERVIEW_STATS_LINE).fontColor($r('sys.color.font_secondary')).padding({ right: 12 })
        Row({ space: 5 }) {
          Text($r('app.string.desktop_timeline_metric_elapsed', desktopTimelineDuration(this.elapsed())))
            .key('desktopTimelineTreeElapsed').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)
            .lineHeight(DESKTOP_TL_OVERVIEW_STATS_LINE).fontColor($r('sys.color.font_secondary'))
          if (this.working()) {
            Text('·').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)
              .lineHeight(DESKTOP_TL_OVERVIEW_STATS_LINE).fontColor($r('sys.color.font_secondary'))
            Text($r('app.string.desktop_timeline_metric_estimate', this.estimate()))
              .key('desktopTimelineTreeEstimate').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)
              .lineHeight(DESKTOP_TL_OVERVIEW_STATS_LINE).fontColor($r('sys.color.font_secondary'))
            DesktopTimelineHelp({ label: $r('app.string.desktop_timeline_metric_estimate_help'),
              message: $r('app.string.desktop_timeline_metric_estimate_hint'),
              summary: $r('app.string.desktop_timeline_metric_estimate_formula', this.estimate()),
              buttonKey: 'desktopTimelineTreeEstimateHelp', popupKey: 'desktopTimelineTreeEstimatePopup' })
          }
        }
      }.width('100%').margin({ top: 12 })
    }.width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 })
      .alignItems(HorizontalAlign.Start).borderRadius(Radius.M)
      .backgroundColor(this.statusBackground())
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
  }
}
