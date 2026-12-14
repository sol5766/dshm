import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';

const DIRECTORY_ROW_HEIGHT: number = 28;
const DIRECTORY_FONT_SIZE: number = 13;
const DIRECTORY_PARENT_MIN_WIDTH: number = 65;
const DIRECTORY_TIP_DELAY: number = 500;

enum DirectoryMenuAnchor {
  CLOSED,
  ROW,
  MORE
}

@Component
export struct DesktopSessionEnvironmentPanel {
  @Prop @Watch('directoryChanged') directoryPath: string = '';
  @Prop directoryLabel: string = '';
  @Prop directoryName: string = '';
  @Prop directoryParent: string = '';
  @Prop canReveal: boolean = false;
  @Prop floatingPanel: boolean = false;
  @Prop appearance: string = 'system';
  @Prop hasPointer: boolean = false;
  onCopy: (path: string) => void = (): void => {};
  onReveal: (path: string) => void = (): void => {};
  onClose?: () => void;

  @State private menuAnchor: DirectoryMenuAnchor = DirectoryMenuAnchor.CLOSED;
  @State private menuOffset: Position = { x: 0, y: 0 };
  @State private showTip: boolean = false;
  @State private hovered: boolean = false;
  @State private labelFocused: boolean = false;
  @State private menuFocused: boolean = false;
  @State private labelWidth: number = 0;
  private labelHovered: boolean = false;
  private tipTimer: number = -1;
  private menuSerial: number = 0;
  private menuPath: string = '';

  aboutToDisappear(): void { this.directoryChanged(); }

  private dark(): boolean {
    return this.appearance === 'dark' || (this.appearance === 'system' &&
      this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode === resourceManager.ColorMode.DARK);
  }

  private shownPath(): string { return this.directoryLabel || this.directoryPath; }

  private shownName(): string { return this.directoryName || this.shownPath(); }

  private showParent(): boolean {
    if (!this.directoryParent || this.labelWidth < DIRECTORY_PARENT_MIN_WIDTH) { return false; }
    const ui = this.getUIContext();
    const nameWidth = ui.getMeasureUtils().measureText({ textContent: this.shownName(), fontSize: DIRECTORY_FONT_SIZE });
    return nameWidth <= ui.vp2px(this.labelWidth - DIRECTORY_PARENT_MIN_WIDTH);
  }

  private directoryChanged(): void {
    this.hideTip();
    this.closeMenu();
  }

  private hideTip(): void {
    clearTimeout(this.tipTimer);
    this.tipTimer = -1;
    this.showTip = false;
  }

  private updateTip(): void {
    this.hideTip();
    if ((this.labelHovered || this.labelFocused) && this.menuAnchor === DirectoryMenuAnchor.CLOSED && this.directoryPath) {
      this.tipTimer = setTimeout((): void => {
        this.tipTimer = -1;
        this.showTip = true;
      }, DIRECTORY_TIP_DELAY);
    }
  }

  private openMenu(anchor: DirectoryMenuAnchor, offset: Position): void {
    if (!this.directoryPath || this.menuAnchor === anchor) { return; }
    this.hideTip();
    this.menuSerial++;
    this.menuPath = this.directoryPath;
    this.menuOffset = offset;
    this.menuAnchor = anchor;
  }

  private closeMenu(): void {
    this.menuSerial++;
    this.menuAnchor = DirectoryMenuAnchor.CLOSED;
    this.menuPath = '';
  }

  private menuEnded(serial: number): void {
    if (serial === this.menuSerial) { this.closeMenu(); }
  }

  private rowMenuOptions(): ContextMenuOptions {
    const menu = desktopMenuOptions(Placement.BottomLeft);
    const serial = this.menuSerial;
    return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, offset: this.menuOffset, systemMaterial: menu.systemMaterial,
      onDisappear: (): void => { this.menuEnded(serial); } };
  }

  private moreMenuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomRight);
    const serial = this.menuSerial;
    options.onDisappear = (): void => { this.menuEnded(serial); };
    return options;
  }

  private handleMouse(event: MouseEvent): void {
    if (event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press || event.action === MouseAction.Release) { event.stopPropagation(); }
    if (event.action === MouseAction.Release) {
      this.openMenu(DirectoryMenuAnchor.ROW, { x: event.x, y: event.y - DIRECTORY_ROW_HEIGHT });
    }
  }

  private handleKeys(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {
      if (this.menuAnchor !== DirectoryMenuAnchor.CLOSED) {
        this.closeMenu();
      } else if (this.floatingPanel && this.onClose !== undefined) {
        this.onClose();
      } else { return false; }
    } else if (event.keyCode === KeyCode.KEYCODE_MENU ||
      (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true)) {
      this.openMenu(DirectoryMenuAnchor.MORE, { x: 0, y: 0 });
    } else { return false; }
    event.stopPropagation();
    return true;
  }

  private selectAction(reveal: boolean): void {
    const path = this.menuPath;
    if (!path || path !== this.directoryPath || (reveal && !this.canReveal)) { return; }
    this.closeMenu();
    if (reveal) { this.onReveal(path); }
    else { this.onCopy(path); }
  }

  @Builder
  private DirectoryMenu() {
    Menu() {
      MenuItem({ content: $r('app.string.desktop_session_working_directory_reveal'),
        startIcon: $r('app.media.dsh_reference_menu_folder_open') })
        .key('desktopSessionWorkingDirectoryReveal').enabled(this.canReveal)
        .onClick((): void => { this.selectAction(true); })
      MenuItem({ content: $r('app.string.desktop_session_working_directory_copy'),
        startIcon: $r('app.media.dsh_session_copy') })
        .key('desktopSessionWorkingDirectoryCopy').onClick((): void => { this.selectAction(false); })
    }
  }

  @Builder
  private PathTip() {
    Column({ space: 2 }) {
      Text($r('app.string.desktop_session_working_directory_label')).fontSize(Fs.CAPTION)
      Text(this.shownPath()).fontSize(Fs.CAPTION)
    }.alignItems(HorizontalAlign.Start).padding(8).constraintSize({ maxWidth: 360 })
  }

  @Builder
  private DirectoryRow() {
    Row({ space: 8 }) {
      Image($r('app.media.dsh_reference_folder')).width(16).height(16).supportSvg2(true).draggable(false)
        .accessibilityLevel('no')
      Row({ space: 0 }) {
        Text(this.shownName()).fontSize(DIRECTORY_FONT_SIZE).lineHeight(20).maxLines(1)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
        if (this.showParent()) {
          Text('·').fontSize(DIRECTORY_FONT_SIZE).padding({ left: 4, right: 4 }).flexShrink(0)
            .fontColor($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
          Text(this.directoryParent).fontSize(DIRECTORY_FONT_SIZE).lineHeight(20).maxLines(1)
            .fontColor($r('app.color.desktop_surface_label_tertiary'))
            .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        }
      }.height(DIRECTORY_ROW_HEIGHT).layoutWeight(1).focusable(true).accessibilityGroup(true)
        .accessibilityDescription($r('app.string.desktop_session_working_directory_label'))
        .onAreaChange((_old: Area, area: Area): void => { this.labelWidth = Number(area.width); })
        .onHover((hovered: boolean): void => { this.labelHovered = hovered; this.updateTip(); })
        .onFocus((): void => { this.labelFocused = true; this.updateTip(); })
        .onBlur((): void => { this.labelFocused = false; this.updateTip(); })
        .onKeyPreIme((event: KeyEvent): boolean => this.handleKeys(event))
        .bindPopup(this.showTip, { builder: this.PathTip(), placement: Placement.Left, targetSpace: 6,
          enableArrow: false, focusable: false, mask: false, autoCancel: false,
          systemMaterial: desktopMenuOptions(Placement.Left).systemMaterial,
          onStateChange: (event): void => { if (!event.isVisible) { this.showTip = false; } } }).hoverEffect(HoverEffect.None)
      Stack() {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).draggable(false)
            .fillColor($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
        }.key('desktopSessionWorkingDirectoryMenu').id('desktopSessionWorkingDirectoryMenu')
          .width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS).focusable(true)
          .opacity(!this.hasPointer || this.hovered || this.labelFocused || this.menuFocused ||
            this.menuAnchor !== DirectoryMenuAnchor.CLOSED ? 1 : 0)
          .accessibilityText($r('app.string.desktop_session_working_directory_actions'))
          .accessibilitySelected(this.menuAnchor !== DirectoryMenuAnchor.CLOSED)
          .onFocus((): void => { this.menuFocused = true; })
          .onBlur((): void => { this.menuFocused = false; })
          .onKeyPreIme((event: KeyEvent): boolean => this.handleKeys(event))
          .onClick((): void => { this.openMenu(DirectoryMenuAnchor.MORE, { x: 0, y: 0 }); })
          .bindMenu(this.menuAnchor === DirectoryMenuAnchor.MORE, this.DirectoryMenu, this.moreMenuOptions()).hoverEffect(HoverEffect.Auto)
      }.width(16).height(24).flexShrink(0)
    }.key('desktopSessionWorkingDirectory').width('100%').height(DIRECTORY_ROW_HEIGHT).borderRadius(Radius.S)
      .padding({ left: 6, right: 6 })
      .backgroundColor(this.hovered || this.menuAnchor !== DirectoryMenuAnchor.CLOSED ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .onHover((hovered: boolean): void => { this.hovered = hovered; })
      .onMouse((event: MouseEvent): void => { this.handleMouse(event); })
      .bindContextMenu(this.menuAnchor === DirectoryMenuAnchor.ROW, this.DirectoryMenu, this.rowMenuOptions()).hoverEffect(HoverEffect.None)
  }

  build() {
    if (this.directoryPath) {
      Column() {
        Row() {
          Text($r('app.string.desktop_session_environment_heading')).fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
            .lineHeight(18).fontColor($r('app.color.desktop_surface_label_secondary'))
        }.height(24).width('100%').padding({ left: 6, right: 6 })
        this.DirectoryRow()
      }.key('desktopSessionEnvironmentPanel').width('100%').padding({ top: 4, bottom: 6 })
    }
  }
}
