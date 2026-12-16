import { desktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import type { DesktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import { desktopWorkspaceActionName, desktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import type { DesktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopWorkspaceRemovalDialog {
  @Prop title: string = '';
  @Prop locale: string = 'en';
  @Prop pending: boolean = false;
  @Prop problem: ResourceStr = '';
  @State private closeHovered: boolean = false;
  onCancel: () => void = (): void => {};
  onConfirm: () => void = (): void => {};

  private labels(): DesktopWorkspaceDialogLabels {
    return desktopWorkspaceDialogLabels(this.locale);
  }

  private menuLabels(): DesktopWorkspaceMenuLabels {
    return desktopWorkspaceMenuLabels(this.locale);
  }

  // WebUI WorkspaceDialogs.tsx:57-61 `closeDelete`：删除进行中忽略关闭。
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (!this.pending) { this.onCancel(); }
    });
  }

  build() {
    Column({ space: 20 }) {
      Row({ space: 8 }) {
        Text(this.menuLabels().deleteWorkspace).key('desktopWorkspaceRemovalTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(500).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .accessibilityLevel('no')
            .fillColor(this.closeHovered && !this.pending ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).enabled(!this.pending)
          .backgroundColor(this.closeHovered && !this.pending ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText(this.labels().close).onClick(this.onCancel)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
      }.width('100%')
      Text(desktopWorkspaceActionName(this.labels().removeDescription, this.title))
        .key('desktopWorkspaceRemovalDescription').fontSize(Fs.SECONDARY).lineHeight(22)
        .fontColor($r('sys.color.font_primary')).width('100%')
      if (this.pending) {
        Row({ space: 8 }) {
          LoadingProgress().width(16).height(16).accessibilityLevel('no')
          Text(this.labels().removePending).key('desktopWorkspaceRemovalPending')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }.width('100%')
      } else if (this.problem) {
        Text(this.problem).key('desktopWorkspaceRemovalProblem')
          .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
      }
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
      }.width('100%').justifyContent(FlexAlign.End)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.menuLabels().deleteWorkspace)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
