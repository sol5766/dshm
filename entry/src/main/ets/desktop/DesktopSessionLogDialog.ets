import { DesktopLogStage } from './DesktopLogExport';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopSessionLogDialog {
  @Prop sessionId: string = '';
  @Prop stage: DesktopLogStage = DesktopLogStage.PREPARING;
  @Prop problem: string = '';
  onClose: (sessionId: string) => void = (_sessionId: string): void => {};

  private title(): Resource {
    if (this.stage === DesktopLogStage.SAVED) { return $r('app.string.desktop_log_saved_title'); }
    if (this.stage === DesktopLogStage.FAILED) { return $r('app.string.desktop_log_failed_title'); }
    return $r('app.string.desktop_log_preparing_title');
  }

  private description(): ResourceStr {
    if (this.stage === DesktopLogStage.SAVED) { return $r('app.string.desktop_log_saved_description'); }
    if (this.stage === DesktopLogStage.FAILED) { return this.problem; }
    if (this.stage === DesktopLogStage.CHOOSING) { return $r('app.string.desktop_log_choosing_description'); }
    return $r('app.string.desktop_log_preparing_description');
  }

  build() {
    Column({ space: 14 }) {
      Row({ space: 10 }) {
        if (this.stage === DesktopLogStage.PREPARING) {
          LoadingProgress().width(22).height(22).color($r('sys.color.brand'))
        }
        Text(this.title()).key('desktopLogDialogTitle').fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.width(28).height(28).padding(0).borderRadius(Radius.S).accessibilityText($r('app.string.a11y_close_session_log'))
          .onClick((): void => { this.onClose(this.sessionId); }).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Column({ space: 4 }) {
        Text($r('app.string.desktop_log_session', this.sessionId)).key('desktopLogDialogSession')
          .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary')).width('100%')
        Text(this.description()).key('desktopLogDialogProblem').fontSize(Fs.SECONDARY).lineHeight(22)
          .fontColor($r('sys.color.font_secondary')).width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start)
      Row() {
        // WebUI dsh-session-log-export Dialog.tsx:43：单个关闭钮是 primary。
        DesktopDialogButton({
          label: $r('app.string.desktop_log_close'), variant: DesktopDialogButtonVariant.PRIMARY,
          buttonKey: 'desktopLogDialogClose', activate: (): void => { this.onClose(this.sessionId); }
        })
      }.width('100%').justifyContent(FlexAlign.End)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
  }
}
