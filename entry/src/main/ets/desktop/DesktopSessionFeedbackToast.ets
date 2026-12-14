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
export const DESKTOP_FEEDBACK_FADE_MS: number = 1000;

@Component
export struct DesktopSessionFeedbackToast {
  problem: ResourceStr = '';
  message: ResourceStr = '';
  @Prop @Watch('fade') fading: boolean = false;
  @State private noticeOpacity: number = 1;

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
      Image(this.problem ? $r('app.media.dsh_quota_warning_outline') : $r('app.media.dsh_remote_feedback_check'))
        .width(18).height(18).supportSvg2(true).draggable(false).accessibilityLevel('no')
      Text(this.message).fontSize(Fs.SECONDARY).lineHeight(22).flexShrink(1)
        .fontColor($r('sys.color.font_primary'))
    }.key(this.problem ? 'desktopSessionFeedbackWarning' : 'desktopSessionFeedbackRecorded')
      .padding({ left: 16, right: 16, top: 11, bottom: 11 })
      .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_panel')).shadow(ShadowStyle.OUTER_DEFAULT_MD)
      .constraintSize({ maxWidth: 490 }).hitTestBehavior(HitTestMode.None).accessibilityGroup(true)
      .accessibilityText(this.messageText()).opacity(this.noticeOpacity)
  }
}
