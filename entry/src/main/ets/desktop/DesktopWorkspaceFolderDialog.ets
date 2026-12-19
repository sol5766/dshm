import { accessibility } from '@kit.AccessibilityKit';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';
@Component
export struct DesktopWorkspaceFolderDialog {
  @Prop @Watch('messageChanged') message: ResourceStr = '';
  @Prop retryEnabled: boolean = true;
  @State private closeHovered: boolean = false;
  onClose: () => void = (): void => {};
  onRetry: () => void = (): void => {};
  private announcedMessage: string = '';

  // WebUI WorkspacePicker.tsx:244-255：Modal 的 onClose 与取消钮同义。
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  private messageText(): string {
    const message = this.message;
    if (message === '') { return ''; }
    if (typeof message === 'string') { return message; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(message.id) ?? '';
  }

  /** WorkspacePicker.tsx:258 `<div role="alert">`：文件夹错误出现/变化时立即播报一次。 */
  private messageChanged(): void {
    const message = this.messageText();
    if (message === this.announcedMessage) { return; }
    this.announcedMessage = message;
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibility',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  build() {
    Column({ space: 20 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_workspace_picker_folder_error')).key('desktopWorkspaceFolderErrorTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1) // token-exempt: WebUI Modal.module.css `.title` 16/24/500，行高与字号成对
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter(this.closeHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).accessibilityText($r('app.string.a11y_close_rename'))
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick(this.onClose)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
      }.width('100%')
      Text(this.message).key('desktopWorkspaceFolderErrorMessage').fontSize(Fs.SECONDARY).lineHeight(22)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
      Row({ space: 8 }) {
        // WebUI WorkspacePicker.tsx:251-254：取消 outline、重试 primary。
        DesktopDialogButton({
          label: $r('app.string.desktop_workspace_picker_cancel'), variant: DesktopDialogButtonVariant.OUTLINE,
          buttonKey: 'desktopWorkspaceFolderErrorCancel', activate: this.onClose
        })
        DesktopDialogButton({
          label: $r('app.string.desktop_workspace_picker_retry'), variant: DesktopDialogButtonVariant.PRIMARY,
          isDisabled: !this.retryEnabled, buttonKey: 'desktopWorkspaceFolderErrorRetry', activate: this.onRetry
        })
      }.width('100%').justifyContent(FlexAlign.End)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_workspace_picker_folder_error'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
