import { accessibility } from '@kit.AccessibilityKit';
import { DesktopLogStage } from './DesktopLogExport';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopSessionLogDialog {
  @Prop sessionId: string = '';
  @Prop @Watch('syncAnnouncement') stage: DesktopLogStage = DesktopLogStage.PREPARING;
  @Prop @Watch('syncAnnouncement') problem: string = '';
  @State private closeHovered: boolean = false;
  onClose: (sessionId: string) => void = (_sessionId: string): void => {};
  private announcedStage: string = '';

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

  /** 日志导出结果：失败（role="alert"）立即播报标题+原因；已保存（role="status"）不打断播报。 */
  private syncAnnouncement(): void {
    if (this.stage !== DesktopLogStage.FAILED && this.stage !== DesktopLogStage.SAVED) {
      this.announcedStage = '';
      return;
    }
    const failed = this.stage === DesktopLogStage.FAILED;
    const key = (failed ? 'f:' : 's:') + (failed ? this.problem : '');
    if (key === this.announcedStage) { return; }
    this.announcedStage = key;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const title = this.getUIContext().getHostContext()?.resourceManager.getStringSync(this.title().id) ?? '';
    const message = failed && this.problem.length > 0 ? title + ' ' + this.problem : title;
    if (message === '') { return; }
    try {
      const event = new accessibility.EventInfo(
        failed ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  // WebUI dsh-session-log-export Dialog.tsx:35-44：关闭与标题栏关闭钮同义，均按发起会话 dismiss。
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onClose(this.sessionId); });
  }

  build() {
    Column({ space: 14 }) {
      Row({ space: 10 }) {
        if (this.stage === DesktopLogStage.PREPARING) {
          LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary'))
        }
        Text(this.title()).key('desktopLogDialogTitle').fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter(this.closeHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).accessibilityText($r('app.string.a11y_close_session_log'))
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.onClose(this.sessionId); })
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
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
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.title())
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
