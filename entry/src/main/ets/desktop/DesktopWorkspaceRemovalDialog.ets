import { desktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import type { DesktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import { desktopWorkspaceActionName, desktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import type { DesktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopWorkspaceRemovalDialog {
  @Prop title: string = '';
  @Prop locale: string = 'en';
  @Prop pending: boolean = false;
  @Prop problem: ResourceStr = '';
  onCancel: () => void = (): void => {};
  onConfirm: () => void = (): void => {};

  private labels(): DesktopWorkspaceDialogLabels {
    return desktopWorkspaceDialogLabels(this.locale);
  }

  private menuLabels(): DesktopWorkspaceMenuLabels {
    return desktopWorkspaceMenuLabels(this.locale);
  }

  build() {
    Column({ space: 20 }) {
      Row({ space: 8 }) {
        Text(this.menuLabels().deleteWorkspace).key('desktopWorkspaceRemovalTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(500).layoutWeight(1)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .accessibilityLevel('no')
        }.width(28).height(28).padding(0).borderRadius(Radius.S).enabled(!this.pending)
          .accessibilityText(this.labels().close).onClick(this.onCancel).hoverEffect(HoverEffect.Auto)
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
          .fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error')).width('100%')
      }
      Row({ space: 8 }) {
        Button(this.labels().cancel, { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopWorkspaceRemovalCancel').enabled(!this.pending).onClick(this.onCancel).hoverEffect(HoverEffect.Auto)
        // WebUI Modal 的 footer 危险动作是 outline 描边红字，不是实底红。
        Button(this.menuLabels().deleteWorkspace, { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopWorkspaceRemovalConfirm').enabled(!this.pending).onClick(this.onConfirm)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.workspace_status_error'))
          .border({ width: 0.5, color: $r('app.color.workspace_status_error'), radius: 12 })
      }.width('100%').justifyContent(FlexAlign.End)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
  }
}
