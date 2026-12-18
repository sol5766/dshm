import { accessibility } from '@kit.AccessibilityKit';
import { curves } from '@kit.ArkUI';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { motionDuration } from 'platform';
import { Fs, Radius } from 'appstate';
import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopPlanModeChip {
  @Prop sessionId: string = '';
  @Prop active: boolean = false;
  @Prop locked: boolean = false;
  onExit: (sessionId: string) => Promise<string> = (_sessionId: string): Promise<string> => Promise.resolve('');
  @State private leaving: boolean = false;
  @State private problem: string = '';
  @State private hovered: boolean = false;
  @State private focused: boolean = false;
  @State private errorHovered: boolean = false;
  private mounted: boolean = false;

  aboutToAppear(): void { this.mounted = true; }

  aboutToDisappear(): void { this.mounted = false; }

  private async exit(): Promise<void> {
    const owner = this.sessionId;
    if (!this.mounted || !owner || !this.active || this.locked || this.leaving) { return; }
    this.leaving = true;
    this.problem = '';
    this.errorHovered = false;
    let failure = '';
    let threw = false;
    try { failure = await this.onExit(owner); }
    catch (error) {
      threw = true;
      failure = error instanceof Error ? error.message : '';
    }
    if (this.mounted && this.sessionId === owner) {
      this.leaving = false;
      this.problem = failure;
      if (threw || failure.length > 0) { this.announceFailure(failure); }
    }
  }

  /**
   * 失败要能被读屏感知（WebUI `PlanModeControl` 把失败放进 `role="status"`）。
   * 有 Host 原文时报原文，没有时报本地化短句；两者都只播一次，不逐帧重复。
   */
  private announceFailure(failure: string): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (failure.length === 0) {
      event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_plan_mode_failure');
    } else {
      event.textAnnouncedForAccessibility = failure;
    }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** Hover paint eases over 100ms so the chip highlight does not jump on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  @Builder
  private ErrorTip() {
    Text(this.problem.length > 0 ? this.problem : $r('app.string.desktop_plan_mode_failure'))
      .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).constraintSize({ maxWidth: 320 })
      .padding({ left: 8, right: 8, top: 5, bottom: 5 }).hitTestBehavior(HitTestMode.None)
  }

  build() {
    Row({ space: 6 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 4 }) {
          Image(!this.locked && !this.leaving && (this.hovered || this.focused) ?
            $r('app.media.dsh_plan_mode_close') : $r('app.media.dsh_plan_mode_icon'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter($r('app.color.desktop_state_business_primary'))
          // `.chip` 行高 20px（PlanModeControl.module.css:22），13/20/500；
          // 前景 state-business-primary，底色 state-business-tertiary 实底（PlanModeControl.module.css:18-34）。
          Text($r('app.string.desktop_plan_mode_label')).fontSize(Fs.COMPACT)
            .lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.desktop_state_business_primary')).accessibilityLevel('no')
        }
      }.key('desktopComposerPlanExit').height(28).constraintSize({ minWidth: 34 }).borderRadius(Radius.S)
        .padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.locked && !this.leaving)
        .backgroundColor(this.hovered && !this.locked && !this.leaving ?
          $r('app.color.desktop_plan_mode_hover') : $r('app.color.desktop_plan_mode_fill'))
        .opacity(this.locked || this.leaving ? 0.6 : 1)
        .accessibilityText($r('app.string.desktop_plan_mode_close'))
        .accessibilityDescription($r('app.string.desktop_plan_mode_info'))
        .onHover((hovered: boolean): void => {
          this.hoverTransition((): void => { this.hovered = hovered; });
        })
        .onFocus((): void => { this.focused = true; }).onBlur((): void => { this.focused = false; })
        .onClick((): void => { this.exit(); }).hoverEffect(HoverEffect.None).fontSize(Fs.COMPACT)
      if (this.problem) {
        Text($r('app.string.desktop_plan_mode_failure')).key('desktopComposerPlanExitError')
          // WebUI 的 .error 是 12/18（PlanModeControl.module.css），原生此前只设了字号。
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_state_error_primary'))
          .accessibilityDescription(this.problem)
          .onHover((hovered: boolean): void => { this.errorHovered = hovered; })
          .bindPopup(this.active && this.errorHovered, { builder: this.ErrorTip(), placement: Placement.Top,
            enableArrow: false, focusable: false, mask: false, systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.errorHovered = false; } } }).hoverEffect(HoverEffect.None)
      }
    }.visibility(this.active ? Visibility.Visible : Visibility.None)
  }
}
