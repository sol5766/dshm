import { KeyCode } from '@kit.InputKit';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopPresetViewer {
  @Prop presetName: string = '';
  @Prop yaml: string = '';
  @Prop maxCodeHeight: number = 560;
  @Prop codeFamily: string = 'monospace';
  onClose: () => void = (): void => {};
  /** 关闭钮受控 hover 底：WebUI Modal `.close:hover` = interactive-bg-hover（desktop_surface_hover）。 */
  @State private closeHovered: boolean = false;

  aboutToDisappear(): void {
    this.closeHovered = false;
  }

  build() {
    Column({ space: 16 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_preset_view_title', this.presetName))
          .key('desktopPresetViewerTitle').fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        // WebUI Modal `.close`（Modal.module.css:102-121）：28×28、radius-sm(8)、
        // 透明底、color label-secondary、`:hover` 底 interactive-bg-hover。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('sys.color.font_secondary'))
            .draggable(false).accessibilityLevel('no')
        }.key('desktopPresetViewerHeaderClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.a11y_close_preset_viewer')).onClick(this.onClose)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
      }.width('100%')
      Scroll() {
        Text(this.yaml).key('desktopPresetViewerYaml').fontFamily(this.codeFamily).fontSize(12.5).lineHeight(18.75)
          .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
          .textSelectable(TextSelectableMode.SELECTABLE_FOCUSABLE).draggable(false)
      }.key('desktopPresetViewerScroll').width('100%').constraintSize({ maxHeight: this.maxCodeHeight })
      .fadingEdge(true)
        .scrollable(ScrollDirection.FREE).scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
        .align(Alignment.TopStart).padding(12).clip(true).borderRadius(Radius.L)
        .border({ width: 0.5, color: $r('app.color.workspace_border') })
        .backgroundColor($r('app.color.desktop_settings_surface'))
      Row() {
        Button($r('app.string.desktop_preset_view_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPresetViewerClose').height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_primary')).borderRadius(Radius.M).defaultFocus(true)
          .border({ width: 0.5, color: $r('app.color.workspace_border') }).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
      }.width('100%').justifyContent(FlexAlign.End)
    }.key('desktopPresetViewer').width('100%').padding(24)
      // Modal.tsx:67-69 role="dialog" 带名；初始焦点落在底部关闭钮（defaultFocus(true)）。
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_preset_view_title', this.presetName))
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        event.stopPropagation();
        this.onClose();
        return true;
      })
  }
}
