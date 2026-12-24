import { accessibility } from '@kit.AccessibilityKit';
import { window } from '@kit.ArkUI';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';

export const DESKTOP_QUOTA_TOAST_HOLD_MS: number = 3000;
export const DESKTOP_QUOTA_TOAST_FADE_MS: number = 1000;
/** Toast.module.css:23 `max-width: min(640px, calc(100vw - 48px))`。 */
export const DESKTOP_QUOTA_TOAST_MAX_WIDTH: number = 640;
export const DESKTOP_QUOTA_TOAST_VIEWPORT_INSET: number = 48;

@Component
export struct DesktopQuotaToast {
  @Prop message: ResourceStr = $r('app.string.desktop_transcript_failure_quota');
  @Prop fading: boolean = false;
  @Prop showWarningIcon: boolean = true;
  @State private toastMaxWidth: number = DESKTOP_QUOTA_TOAST_MAX_WIDTH;

  aboutToAppear(): void {
    this.updateToastMaxWidth();
    const name: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (name === undefined) { return; }
    const event: accessibility.EventInfo = new accessibility.EventInfo('announceForAccessibility', name, 'common');
    if (typeof this.message === 'string') {
      event.textAnnouncedForAccessibility = this.message;
    } else {
      event.textResourceAnnouncedForAccessibility = this.message;
    }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private updateToastMaxWidth(): void {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (!name) { return; }
      const viewportWidth = ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width);
      if (viewportWidth > 0) {
        this.toastMaxWidth = Math.max(1, Math.min(DESKTOP_QUOTA_TOAST_MAX_WIDTH,
          viewportWidth - DESKTOP_QUOTA_TOAST_VIEWPORT_INSET));
      }
    } catch (_) {}
  }

  build() {
    Row({ space: 10 }) {
      if (this.showWarningIcon) {
        Image($r('app.media.dsh_quota_warning_outline')).key('desktopQuotaToastWarning')
          .width(18).height(18).supportSvg2(true).draggable(false).accessibilityLevel('no')
          // Toast.module.css:44-46 `.icon` color: state-warn-label（亮/暗同色，colorFilter 覆盖 SVG 固有色）。
          .colorFilter($r('app.color.desktop_state_warn_label'))
      }
      Text(this.message).key('desktopQuotaToastMessage').fontSize(Fs.SECONDARY).lineHeight(22)
        // WebUI Toast.module.css:25-33 `background:var(--dsw-alias-toast-bg);color:var(--dsw-alias-toast-label)`：
        // 两种主题都是深色 toast 面 + 反白文字（design-platform.css:300-301 / :452-453）。
        .fontColor($r('app.color.desktop_toast_label')).flexShrink(1)
    }.key('desktopQuotaToast').padding({ left: 16, right: 16, top: 12, bottom: 12 })
      .borderRadius(Radius.L).backgroundColor($r('app.color.desktop_toast_fill')).shadow(ShadowStyle.OUTER_DEFAULT_MD)
      .constraintSize({ maxWidth: this.toastMaxWidth }).hitTestBehavior(HitTestMode.None)
      .accessibilityGroup(true)
      .opacity(this.fading ? 0 : 1).animation({ duration: DESKTOP_QUOTA_TOAST_FADE_MS, curve: Curve.Ease })
      .transition(TransitionEffect.OPACITY.animation({ duration: 160, curve: Curve.EaseOut }))
  }
}

@Component
export struct DesktopAccountQuotaDialog {
  onDismiss: () => void = (): void => {};
  onTopUp: () => void = (): void => {};
  @State private cancelHovered: boolean = false;
  @State private topUpHovered: boolean = false;

  /** WebUI AccountQuotaNotice.tsx:42-47 `Modal onClose={dismiss}`：无修饰 Escape 等同关闭/取消。 */
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onDismiss(); });
  }

  build() {
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_account_quota_title')).key('desktopAccountQuotaTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1)
          .fontColor($r('sys.color.font_primary'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14)
            .draggable(false).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopAccountQuotaClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          // WebUI `Modal.module.css:102-121` 关闭钮 + `focus.css:2-13` 2px business 内缩环。
          .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText($r('app.string.a11y_close_quota_notice'))
          .onClick(this.onDismiss).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ top: 22, bottom: 12 })
      Text($r('app.string.desktop_account_quota_description')).key('desktopAccountQuotaDescription')
        .width('100%').fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary'))
      Row({ space: 8 }) {
        // Button.module.css:1-11 `.button`（radius-md 12、14/22、padding 0 14）+ `:17-19 .md`（36 高）
        // + `:56-65 .outline`（0.5 border-l3、`:66-70 :hover` interactive-bg-hover）。
        Button($r('app.string.desktop_account_quota_cancel'), { type: ButtonType.Normal })
          .key('desktopAccountQuotaCancel').height(36).padding({ left: 14, right: 14 })
          .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.cancelHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onDismiss)
        // Button.module.css:1-25,36-44 `.button.md.primary`：label-primary(button-primary-fill) 底 +
        // label-primary-foreground 字 + hover button-primary-hover；不用系统 EMPHASIZED 蓝。
        Button($r('app.string.desktop_account_quota_top_up'), {
          type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL
        })
          .key('desktopAccountQuotaTopUp').height(36).padding({ left: 14, right: 14 })
          .fontSize(Fs.SECONDARY).borderRadius(Radius.M)
          .backgroundColor(this.topUpHovered ? $r('app.color.desktop_approval_primary_hover') :
            $r('app.color.desktop_surface_label_primary'))
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .onHover((hovered: boolean): void => { this.topUpHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onTopUp).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })
    }.key('desktopAccountQuotaDialog').width('100%').padding({ left: 24, right: 24, bottom: 24 })
      .alignItems(HorizontalAlign.Start).accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}