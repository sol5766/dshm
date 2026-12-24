import { getString } from 'connection';
import { resourceManager } from '@kit.LocalizationKit';
import type { DesktopContextMessage } from './DesktopContextMessageModel';
import { DesktopContextMessageBody } from './DesktopContextMessageRow';
import { DEFAULT_DESKTOP_TYPOGRAPHY, desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import type { DesktopTypography } from './DesktopTheme';
import { desktopUserMessageClockParts } from './DesktopUserMessageActionsModel';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopTurnTriggerRow {
  @Prop contentMaxWidth: number = 712;
  @Prop row: DesktopContextMessage | undefined = undefined;
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @StorageProp('dshAppearanceMode') @Watch('refreshAppearance') private appearance: string = 'system';
  @State private expanded: boolean = false;
  @State private hovered: boolean = false;
  @State private dark: boolean = false;
  private active: boolean = false;

  aboutToAppear(): void {
    this.active = true;
    this.refreshAppearance();
  }

  aboutToDisappear(): void { this.active = false; }

  onWillApplyTheme(_theme: Theme): void {
    if (this.active) {
      Promise.resolve().then((): void => { if (this.active) { this.refreshAppearance(); } });
    }
  }

  private refreshAppearance(): void {
    if (this.appearance === 'dark' || this.appearance === 'light') {
      this.dark = this.appearance === 'dark';
      return;
    }
    try {
      this.dark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) {}
  }

  /** TurnTriggerNodeView.module.css:5,9 + design-platform.css:309-310 / 460-461：亮 markdown-code-block，暗 interactive-bg-hover。 */
  private surface(): ResourceColor {
    if (this.hovered) { return this.dark ? $r('app.color.desktop_surface_active') : $r('app.color.desktop_surface_hover'); }
    return this.dark ? $r('app.color.desktop_surface_hover') : $r('app.color.markdown_code_block_fill');
  }

  /** TurnTriggerNodeView.module.css:19,26：header 默认 label-tertiary，hover 升到 label-secondary。 */
  private headerInk(): ResourceColor {
    return this.hovered ? $r('app.color.desktop_surface_label_secondary') :
      $r('app.color.desktop_surface_label_tertiary');
  }

  private compact(): boolean {
    return this.row?.sourceKind === 'retry' && this.row.content.length === 0;
  }

  private childTitle(): Resource {
    switch (getString(this.row?.source, 'stopReason')) {
      case 'completed': return $r('app.string.desktop_turn_trigger_child_completed');
      case 'aborted': return $r('app.string.desktop_turn_trigger_child_stopped');
      case 'error': return $r('app.string.desktop_turn_trigger_child_failed');
      case 'max-tokens': return $r('app.string.desktop_turn_trigger_child_token_limit');
      case 'refusal': return $r('app.string.desktop_turn_trigger_child_refused');
      case '':
      case undefined: return $r('app.string.desktop_turn_trigger_child');
      default: return $r('app.string.desktop_turn_trigger_child_unknown');
    }
  }

  private title(): Resource {
    if (this.compact()) { return $r('app.string.desktop_turn_trigger_continued'); }
    switch (this.row?.sourceKind) {
      case 'goal': return $r('app.string.desktop_turn_trigger_goal');
      case 'agent-message': return $r('app.string.desktop_turn_trigger_agent');
      case 'team-message': return $r('app.string.desktop_turn_trigger_team');
      case 'subagent-settled': return this.childTitle();
      case 'webhook': return getString(this.row?.source, 'provider') === 'github' ?
        $r('app.string.desktop_turn_trigger_github') : $r('app.string.desktop_turn_trigger_webhook');
      case 'schedule': return $r('app.string.desktop_turn_trigger_schedule');
      case 'tool-jobs': return $r('app.string.desktop_turn_trigger_job');
      case 'cordis-host-runner': return $r('app.string.desktop_turn_trigger_plugin');
      default: return $r('app.string.desktop_turn_trigger_requested');
    }
  }

  private icon(): Resource {
    if (this.compact()) { return $r('app.media.dsh_dock_play'); }
    switch (this.row?.sourceKind) {
      case 'goal': return $r('app.media.dsh_dock_goal');
      case 'agent-message': return $r('app.media.dsh_feedback_paper_plane_outline');
      case 'team-message': return $r('app.media.dsh_agent_preset_outline');
      case 'subagent-settled': return $r('app.media.dsh_team_users_outline');
      case 'webhook': return getString(this.row?.source, 'provider') === 'github' ?
        $r('app.media.dsh_session_branch_outline') : $r('app.media.dsh_browser_globe_outline');
      case 'schedule': return $r('app.media.dsh_clock_outline');
      case 'tool-jobs': return $r('app.media.dsh_queue_queue_outline');
      case 'cordis-host-runner': return $r('app.media.dsh_cordis_plugin_outline');
      default: return $r('app.media.dsh_context_injection_outline');
    }
  }

  private time(): ResourceStr {
    const parts = desktopUserMessageClockParts(this.row?.time ?? 0, Date.now());
    if (parts === undefined) { return ''; }
    if (parts.sameDay) { return parts.hourMinute; }
    return parts.sameYear ? $r('app.string.desktop_user_message_clock_md', parts.month, parts.day, parts.hourMinute) :
      $r('app.string.desktop_user_message_clock_ymd', parts.year, parts.month, parts.day, parts.hourMinute);
  }

  @Builder
  private Header() {
    Row({ space: 10 }) {
      Image(this.icon()).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      // TurnTriggerNodeView.module.css:21,24,40：font inherit，行高随 body 增量。
      Text(this.title()).fontSize(this.typography.textSize).lineHeight(24 + desktopContentFontDelta(this.typography.textSize))
        .fontFamily(this.typography.textFamily).fontColor(this.headerInk()).layoutWeight(1)
      Text(this.time()).fontSize(Fs.CAPTION).fontColor(this.headerInk())
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
        .rotate({ angle: this.expanded ? 180 : 0 }).accessibilityLevel('no')
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  build() {
    Column() {
      if (this.compact()) {
        Row({ space: 6 }) {
          Image(this.icon()).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          // TurnTriggerNodeView.module.css:35-38：secondary 字号、20 + delta-secondary 行高。
          Text(this.title()).fontSize(desktopSecondaryFontSize(this.typography.textSize))
            .lineHeight(20 + (desktopSecondaryFontSize(this.typography.textSize) - 13))
            .fontColor($r('app.color.desktop_surface_label_tertiary'))
        }.width('100%').padding({ top: 2, bottom: 2 }).key('desktopContinuation-' + this.row?.id)
      } else if (this.row !== undefined) {
        Column() {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { this.Header() }
            .key('desktopTurnTriggerDisclosure-' + this.row.id).width('100%').borderRadius(Radius.XL)
            .padding({ left: 16, right: 16, top: 12, bottom: 12 })
            .accessibilityText(this.title()).accessibilitySelected(this.expanded).focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.expanded = !this.expanded; }).hoverEffect(HoverEffect.None)
          if (this.expanded) {
            Column({ space: 8 }) {
              Text($r('app.string.desktop_turn_trigger_explanation')).fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
              Scroll() {
                DesktopContextMessageBody({ row: this.row, forceNotice: true,
                  codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily })
              }.width('100%').constraintSize({ maxHeight: 240 }).scrollBar(BarState.Auto)
              .fadingEdge(true)
                .nestedScroll({ scrollForward: NestedScrollMode.SELF_FIRST, scrollBackward: NestedScrollMode.SELF_FIRST })
            }.key('desktopTurnTriggerBody-' + this.row.id)
              .width('100%').alignItems(HorizontalAlign.Start).padding({ left: 40, right: 16, bottom: 12 })
          }
        }.width('100%').borderRadius(Radius.XL)
          // 对齐 WebUI `TurnTriggerNodeView.module.css:1-10` + `design-platform.css:309-310/460-461`：
          // 0.5px l1 发丝 + radius-xl(20)；底色亮 markdown-code-block、暗 interactive-bg-hover；hover 分别换 wash/active。
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
          .backgroundColor(this.surface())
          .onHover((active: boolean): void => { this.hovered = active; }).hoverEffect(HoverEffect.None)
      }
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
  }
}
