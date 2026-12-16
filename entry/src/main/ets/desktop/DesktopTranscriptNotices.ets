import { desktopTranscriptRetrySeconds } from './DesktopTranscriptNoticesModel';
import type { DesktopTranscriptFailure, DesktopTranscriptNotice } from './DesktopTranscriptNoticesModel';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopTranscriptNoticeRow {
  @Prop contentMaxWidth: number = 712;
  @Prop @Watch('updateCountdown') notice: DesktopTranscriptNotice | undefined = undefined;
  /** body 档：只用于行高（`24+delta` = body+10）与图标，不直接排字。 */
  @Prop fontSize: number = 13;
  /** 原版 `--dsh-content-font-size-secondary`：重试行 / 轮次错误行的标题与正文都用这一档。 */
  @Prop secondaryFontSize: number = 13;
  @Prop codeFamily: string = 'monospace';
  @State private detailsOpen: boolean = false;
  @State private seconds: number = 1;
  private timer: number = -1;
  private deadline: number = 0;
  private countdownId: string = '';

  aboutToAppear(): void { this.updateCountdown(); }
  aboutToDisappear(): void { this.stopCountdown(); }

  private stopCountdown(): void {
    if (this.timer < 0) { return; }
    clearInterval(this.timer);
    this.timer = -1;
  }

  private tick(): void {
    const remaining = desktopTranscriptRetrySeconds(this.deadline - Date.now());
    if (this.seconds !== remaining) { this.seconds = remaining; }
    if (remaining === 1) { this.stopCountdown(); }
  }

  private updateCountdown(): void {
    const retry = this.notice?.retry;
    if (retry === undefined || this.notice?.retryState !== 'scheduled') {
      this.stopCountdown();
      return;
    }
    const id = `${this.notice.id}:${retry.sequence}:${retry.delayMs}`;
    if (id !== this.countdownId) {
      this.stopCountdown();
      this.countdownId = id;
      // The scheduled delay runs against the UI's clock, which can differ from the host clock.
      this.deadline = Date.now() + retry.delayMs;
    }
    this.tick();
    if (this.seconds > 1 && this.timer < 0) { this.timer = setInterval((): void => this.tick(), 250); }
  }

  private retrySummary(): Resource {
    const retry = this.notice?.retry;
    const maximum = retry?.maximum === undefined ? '∞' : String(retry.maximum);
    const attempt = retry?.number ?? 1;
    const scheduledSeconds = desktopTranscriptRetrySeconds(retry?.delayMs ?? 0);
    if (this.notice?.retryState === 'scheduled') {
      return $r('app.string.desktop_transcript_retry_active', attempt, maximum, this.seconds);
    }
    if (this.notice?.retryState === 'cancelled') {
      return $r('app.string.desktop_transcript_retry_cancelled', attempt, maximum, scheduledSeconds);
    }
    return $r('app.string.desktop_transcript_retry_started', attempt, maximum, scheduledSeconds);
  }

  private reason(failure?: DesktopTranscriptFailure): ResourceStr {
    switch (failure?.code) {
      case 'ACCOUNT_SIGNED_OUT': return $r('app.string.desktop_transcript_failure_signed_out');
      case 'INTERRUPTED': return $r('app.string.desktop_transcript_failure_interrupted');
      case 'ACCOUNT_SIGN_IN_REQUIRED': return $r('app.string.desktop_transcript_failure_sign_in_required');
      case 'QUOTA':
      case 'ACCOUNT_QUOTA': return $r('app.string.desktop_transcript_failure_quota');
      case 'AUTH': return $r('app.string.desktop_transcript_failure_auth');
      default: return failure?.message ?? '';
    }
  }

  private statusTitle(): Resource {
    if (this.notice?.kind === 'turn-max-tokens') { return $r('app.string.desktop_transcript_token_limit'); }
    const code = this.notice?.failure?.code;
    return code === 'ACCOUNT_SIGNED_OUT' || code === 'INTERRUPTED' ?
      $r('app.string.desktop_transcript_task_stopped') : $r('app.string.desktop_transcript_turn_failed');
  }

  private statusMessage(): ResourceStr {
    return this.notice?.kind === 'turn-max-tokens' ? $r('app.string.desktop_transcript_token_limit_hint') :
      this.reason(this.notice?.failure);
  }

  private statusColor(): ResourceColor {
    // MessageItem.module.css:277-279 `.turnErrorTitle` 取 --dsw-alias-state-error-primary。
    return this.notice?.kind === 'turn-max-tokens' ? $r('app.color.desktop_state_warn_primary') :
      $r('app.color.desktop_state_error_primary');
  }

  private statusCode(): string {
    const code = this.notice?.failure?.code ?? '';
    return code === 'INTERRUPTED' ? '' : code;
  }

  /** `.retryDetails` 行高 `18px + delta-secondary`（MessageItem.module.css:250-251）。 */
  private detailsLineHeight(): number {
    return this.secondaryFontSize + 5;
  }

  /** `.turnErrorRow` 行高 `20px + delta-secondary`（MessageItem.module.css:264-265）。 */
  private statusLineHeight(): number {
    return this.secondaryFontSize + 7;
  }

  /**
   * `.retryDetails` 左缩进 `calc(22px + --dsh-content-font-delta)`（MessageItem.module.css:247），
   * 增量取正文（body）档，不是次档；body 默认 14 时缩进 22。
   */
  private retryDetailIndent(): number {
    return 22 + (this.fontSize - 14);
  }

  @Builder
  private Retry() {
    Column({ space: 3 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 7 }) {
          Text(this.retrySummary()).fontSize(this.secondaryFontSize)
            .fontColor(this.notice?.retryState === 'scheduled' ? $r('sys.color.font_secondary') :
              $r('sys.color.font_tertiary'))
          Image(this.detailsOpen ? $r('app.media.dsh_queue_chevron_down_outline') :
            $r('app.media.dsh_browser_chevron_right_outline')).width(9).height(9).supportSvg2(true)
            .accessibilityLevel('no')
        }
      }.key(`desktopTranscriptRetry-${this.notice?.id ?? ''}`)
        .constraintSize({ maxWidth: '100%', minHeight: this.fontSize + 10 })
        .padding({ left: 0, right: 3 }).borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.retrySummary()).accessibilitySelected(this.detailsOpen)
        .onClick((): void => { this.detailsOpen = !this.detailsOpen; }).hoverEffect(HoverEffect.Auto)
      if (this.detailsOpen) {
        Column({ space: 2 }) {
          Text($r('app.string.desktop_transcript_retry_delay', Math.round(this.notice?.retry?.delayMs ?? 0)))
            .fontSize(this.secondaryFontSize).lineHeight(this.detailsLineHeight())
            .fontColor($r('sys.color.font_secondary'))
          Text() {
            Span($r('app.string.desktop_transcript_retry_failure')).fontColor($r('sys.color.font_secondary'))
            Span(this.reason(this.notice?.retry?.failure)).fontColor($r('sys.color.font_tertiary'))
          }.fontSize(this.secondaryFontSize).lineHeight(this.detailsLineHeight()).copyOption(CopyOptions.LocalDevice)
        }.key(`desktopTranscriptRetryDetail-${this.notice?.id ?? ''}`)
          .width('100%').alignItems(HorizontalAlign.Start).padding({ left: this.retryDetailIndent() })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private TerminalStatus() {
    Row({ space: 8 }) {
      // MessageItem.module.css:266-278：首列 10px 内居中 6px 状态点，margin-top 5。
      Stack({ alignContent: Alignment.Center }) {
        Circle({ width: 6, height: 6 }).fill(this.statusColor())
      }.width(10).height(10).margin({ top: 5 }).accessibilityLevel('no')
      Row() {
        // :285-293 标题独立成段：error-primary / 600 / 右 6，消息 label-secondary。
        Text(this.statusTitle()).fontSize(this.secondaryFontSize).lineHeight(this.statusLineHeight())
          .fontWeight(600).fontColor(this.statusColor())
          .margin({ right: 6 }).copyOption(CopyOptions.LocalDevice)
        Text(this.statusMessage()).fontSize(this.secondaryFontSize).lineHeight(this.statusLineHeight())
          .layoutWeight(1).fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
      }.layoutWeight(1).alignItems(VerticalAlign.Top)
      if (this.statusCode().length > 0) {
        Text(this.statusCode()).fontFamily(this.codeFamily).fontSize(Fs.MICRO).lineHeight(16)
          .fontColor($r('sys.color.font_tertiary')).constraintSize({ maxWidth: '30%' })
          .copyOption(CopyOptions.LocalDevice)
      }
    }.key(`desktopTranscriptTerminalNotice-${this.notice?.turn ?? 0}`)
      .width('100%').alignItems(VerticalAlign.Top).padding({ top: 2, bottom: 2 })
  }

  build() {
    Column() {
      if (this.notice?.kind === 'retry') {
        this.Retry()
      } else if (this.notice !== undefined) {
        this.TerminalStatus()
      }
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
  }
}
