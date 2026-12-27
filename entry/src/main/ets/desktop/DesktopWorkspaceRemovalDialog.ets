import { accessibility } from '@kit.AccessibilityKit';
import { desktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import type { DesktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import { desktopWorkspaceActionName, desktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import type { DesktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Lh, Radius } from 'appstate';

@Component
export struct DesktopWorkspaceRemovalDialog {
  @Prop title: string = '';
  @Prop locale: string = 'en';
  @Prop @Watch('syncAnnouncement') pending: boolean = false;
  @Prop @Watch('syncAnnouncement') problem: ResourceStr = '';
  @State private closeHovered: boolean = false;
  onCancel: () => void = (): void => {};
  onConfirm: () => void = (): void => {};
  private announcedPending: string = '';
  private announcedProblem: string = '';

  private labels(): DesktopWorkspaceDialogLabels {
    return desktopWorkspaceDialogLabels(this.locale);
  }

  private menuLabels(): DesktopWorkspaceMenuLabels {
    return desktopWorkspaceMenuLabels(this.locale);
  }

  private problemText(): string {
    const problem = this.problem;
    if (problem === '') { return ''; }
    if (typeof problem === 'string') { return problem; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(problem.id) ?? '';
  }

  /** WorkspaceDialogs.tsx:137-138：删除等待 `role="status"`（polite）、失败 `role="alert"`（立即播报）。 */
  private syncAnnouncement(): void {
    const pending = this.pending ? this.labels().removePending : '';
    if (pending !== this.announcedPending) {
      this.announcedPending = pending;
      if (pending !== '') { this.announce(pending, false); }
    }
    const problem = this.problemText();
    if (problem !== this.announcedProblem) {
      this.announcedProblem = problem;
      if (problem !== '') { this.announce(problem, true); }
    }
  }

  private announce(message: string, urgent: boolean): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(
        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  // WebUI WorkspaceDialogs.tsx:57-61 `closeDelete`：删除进行中忽略关闭。
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (!this.pending) { this.onCancel(); }
    });
  }

  build() {
    Column() {
      Column({ space: 12 }) {
        Row({ space: 8 }) {
          Text(this.menuLabels().deleteWorkspace).key('desktopWorkspaceRemovalTitle')
            .fontSize(Fs.TITLE_S).lineHeight(Fs.TITLE_S * Lh.BODY).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
              .accessibilityLevel('no')
              .colorFilter($r('app.color.desktop_surface_label_secondary'))
          }.width(28).height(28).padding(0).borderRadius(Radius.S).enabled(!this.pending)
            .backgroundColor(this.closeHovered && !this.pending ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText(this.labels().close).onClick(this.onCancel)
            .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
        }.width('100%')
        Text(desktopWorkspaceActionName(this.labels().removeDescription, this.title))
          .key('desktopWorkspaceRemovalDescription').fontSize(Fs.SECONDARY).lineHeight(22)
          .fontColor($r('app.color.desktop_surface_label_primary')).width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start)
      // WebUI Modal.module.css：description 后 .body margin-top 20（空 body 也占位）；footer 另隔 20；.renameError 内再 margin-top 8。
      Column() {
        if (this.pending) {
          Row({ space: 8 }) {
            LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
            Text(this.labels().removePending).key('desktopWorkspaceRemovalPending')
              .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
              .fontColor($r('app.color.desktop_surface_label_secondary'))
          }.width('100%')
        } else if (this.problem) {
          Text(this.problem).key('desktopWorkspaceRemovalProblem')
            .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
            .fontColor($r('app.color.desktop_state_error_primary')).width('100%').margin({ top: 8 })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 20 })
      Row({ space: 8 }) {
        DesktopDialogButton({
          label: this.labels().cancel, variant: DesktopDialogButtonVariant.OUTLINE,
          isDisabled: this.pending, buttonKey: 'desktopWorkspaceRemovalCancel', activate: this.onCancel
        })
        // WebUI Modal 的 footer 危险动作是 outline 描边红字，不是实底红（WorkspaceDialogs.tsx:126-133）。
        DesktopDialogButton({
          label: this.menuLabels().deleteWorkspace, variant: DesktopDialogButtonVariant.OUTLINE, dangerText: true,
          isDisabled: this.pending, buttonKey: 'desktopWorkspaceRemovalConfirm', activate: this.onConfirm
        })
      }.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.menuLabels().deleteWorkspace)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
