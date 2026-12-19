import { accessibility } from '@kit.AccessibilityKit';
import type { UIContext } from '@kit.ArkUI';
import { DESKTOP_REMOTE_FEEDBACK_FADE_MS, DesktopRemoteFeedbackOutcome } from './DesktopRemoteFeedback';
import type { DesktopRemoteFeedbackAccess, DesktopRemoteFeedbackNotice } from './DesktopRemoteFeedback';
import { Fs, Radius } from 'appstate';

function remoteToastMessage(outcome: DesktopRemoteFeedbackOutcome): Resource {
  switch (outcome) {
    case DesktopRemoteFeedbackOutcome.Copied: return $r('app.string.desktop_remote_connection_copied');
    case DesktopRemoteFeedbackOutcome.CopyFailed: return $r('app.string.desktop_remote_connection_copy_failed');
    case DesktopRemoteFeedbackOutcome.Approved: return $r('app.string.desktop_remote_connection_pairing_approved');
    case DesktopRemoteFeedbackOutcome.Denied: return $r('app.string.desktop_remote_connection_pairing_denied');
    case DesktopRemoteFeedbackOutcome.Unavailable: return $r('app.string.desktop_remote_connection_pairing_unavailable');
    default: return $r('app.string.desktop_remote_connection_pairing_failed');
  }
}

@Component
struct DesktopRemoteFeedbackNoticeRow {
  outcome: DesktopRemoteFeedbackOutcome = DesktopRemoteFeedbackOutcome.PairingFailed;
  fadeAt: number = 0;
  @Prop @Watch('updateFade') fading: boolean = false;
  @State private noticeOpacity: number = 1;

  aboutToAppear(): void {
    if (this.fading) { this.noticeOpacity = this.remainingFade() / DESKTOP_REMOTE_FEEDBACK_FADE_MS; }
  }

  private remainingFade(): number {
    return Math.max(0, Math.min(DESKTOP_REMOTE_FEEDBACK_FADE_MS, this.fadeAt + DESKTOP_REMOTE_FEEDBACK_FADE_MS - Date.now()));
  }

  private updateFade(): void {
    if (this.fading) {
      this.getUIContext().animateTo({ duration: this.remainingFade(), curve: Curve.Linear }, (): void => {
        this.noticeOpacity = 0;
      });
    }
  }

  private success(): boolean {
    return this.outcome === DesktopRemoteFeedbackOutcome.Copied || this.outcome === DesktopRemoteFeedbackOutcome.Approved ||
      this.outcome === DesktopRemoteFeedbackOutcome.Denied;
  }

  build() {
    Row({ space: 10 }) {
      if (this.success()) {
        Image($r('app.media.dsh_remote_feedback_check')).width(18).height(18)
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      } else if (this.outcome === DesktopRemoteFeedbackOutcome.CopyFailed) {
        Image($r('app.media.dsh_quota_warning_outline')).width(18).height(18)
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }
      Text(remoteToastMessage(this.outcome)).fontSize(Fs.SECONDARY).lineHeight(22)
        // R55-2 B-06：Toast.module.css:25-33 深底白字；与配额 / 会话反馈 toast 同域（toast-bg + toast-label）。
        .fontColor($r('app.color.desktop_toast_label')).flexShrink(1)
    }.key('desktopRemoteFeedbackMessage-' + String(this.outcome))
      .padding({ left: 16, right: 16, top: 12, bottom: 12 })
      .borderRadius(Radius.L).backgroundColor($r('app.color.desktop_toast_fill')).shadow(ShadowStyle.OUTER_DEFAULT_MD)
      .constraintSize({ maxWidth: 640 }).hitTestBehavior(HitTestMode.None).accessibilityGroup(true)
      .accessibilityText(remoteToastMessage(this.outcome))
      .opacity(this.noticeOpacity).onAppear((): void => { this.updateFade(); })
  }
}

@Component
export struct DesktopRemoteFeedbackToast {
  @Prop notices: DesktopRemoteFeedbackNotice[] = [];

  private fading(ticket: number): boolean {
    return this.notices.find((notice: DesktopRemoteFeedbackNotice): boolean => notice.ticket === ticket)?.fading ?? false;
  }

  build() {
    Column({ space: 8 }) {
      ForEach(this.notices, (notice: DesktopRemoteFeedbackNotice): void => {
        DesktopRemoteFeedbackNoticeRow({ outcome: notice.outcome, fadeAt: notice.fadeAt, fading: this.fading(notice.ticket) })
      }, (notice: DesktopRemoteFeedbackNotice): string => String(notice.ticket))
    }.width('100%').height('100%').padding({ top: 32, left: 16, right: 16 })
      .alignItems(HorizontalAlign.Center).zIndex(1).hitTestBehavior(HitTestMode.None)
  }
}

@Component
export struct DesktopRemoteFeedbackSheetToast {
  feedback?: DesktopRemoteFeedbackAccess;
  @State private notices: DesktopRemoteFeedbackNotice[] = [];
  private unobserve?: () => void;

  aboutToAppear(): void {
    this.unobserve = this.feedback?.observeNotices((notices: DesktopRemoteFeedbackNotice[]): void => { this.notices = notices; });
  }

  aboutToDisappear(): void {
    this.unobserve?.();
    this.unobserve = undefined;
  }

  build() {
    if (this.notices.length > 0) { DesktopRemoteFeedbackToast({ notices: this.notices }) }
  }
}

export function announceDesktopRemoteFeedback(ui: UIContext, outcome: DesktopRemoteFeedbackOutcome): void {
  const name = ui.getHostContext()?.applicationInfo.name;
  if (name === undefined) { return; }
  const event: accessibility.EventInfo = new accessibility.EventInfo('announceForAccessibility', name, 'common');
  event.textResourceAnnouncedForAccessibility = remoteToastMessage(outcome);
  accessibility.sendAccessibilityEvent(event).catch((): void => {});
}
