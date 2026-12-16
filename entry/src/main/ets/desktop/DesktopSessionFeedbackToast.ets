import { accessibility } from '@kit.AccessibilityKit';
import { window } from '@kit.ArkUI';
import { Fs, Radius } from 'appstate';
export interface DesktopSessionFeedbackNotice {
  seat: string;
  token: number;
  draftVersion: number;
  problem: ResourceStr;
  fading: boolean;
}

export const DESKTOP_FEEDBACK_HOLD_MS: number = 3000;
export const DESKTOP_FEEDBACK_FAILURE_HOLD_MS: number = 6000;
/** Toast.module.css:36-39 `dsh-toast-in 160ms ease-out`（opacity 0→1、translateY -6px→0）。 */
export const DESKTOP_FEEDBACK_ENTER_MS: number = 160;
export const DESKTOP_FEEDBACK_ENTER_OFFSET: number = 6;
export const DESKTOP_FEEDBACK_FADE_MS: number = 1000;
/** Toast.module.css:23 `max-width: min(640px, calc(100vw - 48px))`。 */
export const DESKTOP_FEEDBACK_TOAST_MAX_WIDTH: number = 640;
export const DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET: number = 48;

@Component
export struct DesktopSessionFeedbackToast {
  problem: ResourceStr = '';
  message: ResourceStr = '';
  @Prop @Watch('fade') fading: boolean = false;
  @State private noticeOpacity: number = 0;
  @State private noticeOffsetY: number = -DESKTOP_FEEDBACK_ENTER_OFFSET;
  @State private toastMaxWidth: number = DESKTOP_FEEDBACK_TOAST_MAX_WIDTH;

  aboutToAppear(): void {
    this.updateToastMaxWidth();
    this.announceFeedback();
  }

  /**
   * Toast.tsx:75-83 `role="alert"` 等价语义：SDK（API 23）无 accessibilityLiveRegion 属性，
   * 用官方动态播报事件 announceForAccessibility（打断当前播报 = assertive）。
   */
  private announceFeedback(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const text = this.messageText();
    if (!text) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibility',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private updateToastMaxWidth(): void {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (!name) { return; }
      const viewportWidth = ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width);
      if (viewportWidth > 0) {
        this.toastMaxWidth = Math.max(1, Math.min(DESKTOP_FEEDBACK_TOAST_MAX_WIDTH,
          viewportWidth - DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET));
      }
    } catch (_) {}
  }

  private reduceMotion(): boolean {
    try {
      return accessibility.isAnimationReduceEnabledSync();
    } catch (_) {
      return false;
    }
  }

  /** Toast.module.css:36-39 入场：160ms ease-out，透明度 0→1 且上移 -6 → 0；减少动效时跳过位移。 */
  private playEnter(): void {
    if (this.reduceMotion()) {
      this.noticeOpacity = 1;
      this.noticeOffsetY = 0;
      return;
    }
    this.getUIContext().animateTo({
      duration: DESKTOP_FEEDBACK_ENTER_MS, curve: Curve.EaseOut
    }, (): void => {
      this.noticeOpacity = 1;
      this.noticeOffsetY = 0;
    });
  }

  private fade(): void {
    if (this.fading) {
      // 淡出曲线与 WebUI Toast.module.css:37 的 1000ms `ease` 对齐（原 Linear 在 t=0 起步过硬）。
      this.getUIContext().animateTo({ duration: DESKTOP_FEEDBACK_FADE_MS, curve: Curve.Ease }, (): void => {
        this.noticeOpacity = 0;
      });
    }
  }

  private messageText(): string {
    const message = this.message;
    return typeof message === 'string' ? message :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(message.id) ?? '';
  }

  build() {
    Row({ space: 10 }) {
      // Toast.module.css:44-50：预警图标取 warn-label，成功图标取 success-primary（colorFilter 覆盖 SVG 固有色，保证亮/暗两档一致）。
      Image(this.problem ? $r('app.media.dsh_quota_warning_outline') : $r('app.media.dsh_remote_feedback_check'))
        .width(18).height(18).supportSvg2(true).draggable(false)
        .colorFilter(this.problem ? $r('app.color.desktop_state_warn_label') :
          $r('app.color.desktop_state_success_primary'))
        .accessibilityLevel('no')
      Text(this.message).fontSize(Fs.SECONDARY).lineHeight(22).flexShrink(1)
        // Toast.module.css:29-32：深底白字（两主题均为 toast-bg + toast-label），14/22。
        .fontColor($r('app.color.desktop_toast_label'))
    }.key(this.problem ? 'desktopSessionFeedbackWarning' : 'desktopSessionFeedbackRecorded')
      // Toast.module.css:23-25：padding 12px 16px、radius-lg 16、max-width min(640px, 100vw - 48px)。
      .padding({ left: 16, right: 16, top: 12, bottom: 12 })
      .borderRadius(Radius.L).backgroundColor($r('app.color.desktop_toast_fill')).shadow(ShadowStyle.OUTER_DEFAULT_MD)
      .constraintSize({ maxWidth: this.toastMaxWidth }).hitTestBehavior(HitTestMode.None).accessibilityGroup(true)
      .accessibilityText(this.messageText()).opacity(this.noticeOpacity)
      .translate({ y: this.noticeOffsetY })
      .onAppear((): void => { this.playEnter(); })
  }
}