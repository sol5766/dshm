import { KeyCode } from '@kit.InputKit';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { desktopOpenInAppTitle, desktopOpenInAppDefaultLabel, desktopOpenInAppMoreLabel,
  desktopFileOpenLabel, desktopFileRevealLabel, desktopFileAppsError } from './DesktopOpenInApp';
import type { DesktopDirectoryOpenTarget, DesktopOpenInAppOption } from './DesktopOpenInApp';
import { Fs, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

const DIRECTORY_OPEN_TOOLTIP_DELAY_MS: number = 500;

/** Compact split open control: an icon-only default action plus an optional flat application menu. */
@Component
export struct DesktopDirectoryOpenButton {
  @Prop @Watch('targetChanged') target?: DesktopDirectoryOpenTarget = undefined;
  @Prop @Watch('targetChanged') scope: string = '';
  @Prop prominent: boolean = false;

  @State private menuOpen: boolean = false;
  @State private tooltipVisible: boolean = false;
  @State private tooltipText: string = '';
  @State private pending: boolean = false;

  private disposed: boolean = false;
  private generation: number = 0;
  private preparedKey: string = '';
  private mountedKey: string = '';
  private mountedFile: boolean = false;
  private tooltipTimer: number = -1;
  private restoreOnDismiss: boolean = false;
  private keyboardActive: boolean = false;
  @State private mainHovered: boolean = false;
  @State private mainFocused: boolean = false;
  @State private moreHovered: boolean = false;
  @State private moreFocused: boolean = false;

  aboutToAppear(): void {
    this.disposed = false;
    this.mountedKey = this.targetKey();
    this.mountedFile = this.isFile();
    this.prepare();
  }

  aboutToDisappear(): void {
    this.generation++;
    this.disposed = true;
    this.menuOpen = false;
    this.pending = false;
    this.restoreOnDismiss = false;
    this.releaseKeyboard(false);
    this.cancelTooltip();
  }

  /** The file variant is opt-in: a target that can reveal is always a file target. */
  private isFile(): boolean {
    const target = this.target;
    return target !== undefined && target.onReveal !== undefined;
  }

  private targetKey(): string {
    const target = this.target;
    return this.scope + '\u0000' + (target === undefined ? '' : target.origin + '\u0000' + target.path);
  }

  private resourceText(label: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private moreLabel(): string {
    return this.target === undefined ? this.resourceText($r('app.string.desktop_a11y_open_in_more')) :
      desktopOpenInAppMoreLabel(this.target.locale);
  }

  /** Every delayed callback and focus retry carries the key and generation it was scheduled for. */
  private isCurrent(key: string, generation: number): boolean {
    return !this.disposed && this.generation === generation && this.targetKey() === key;
  }

  private targetChanged(): void {
    const key = this.targetKey();
    const file = this.isFile();
    if (key !== this.mountedKey || file !== this.mountedFile || this.busy()) {
      this.mountedKey = key;
      this.mountedFile = file;
      this.generation++;
      this.menuOpen = false;
      this.pending = false;
      this.restoreOnDismiss = false;
      this.releaseKeyboard(false);
      this.cancelTooltip();
    }
    if (this.target === undefined) { this.preparedKey = ''; }
    this.prepare();
  }

  /** Busy is disabled or a settling gesture; an association refresh is not busy. */
  private busy(): boolean {
    const target = this.target;
    return target === undefined || target.disabled === true || this.pending;
  }

  /** Loading disables the two controls but deliberately does not close a refreshed menu. */
  private isDisabled(): boolean {
    const target = this.target;
    if (this.busy()) { return true; }
    return this.isFile() && target !== undefined && target.loading === true;
  }

  private popupOpen(): boolean {
    if (!this.menuOpen) { return false; }
    return this.isFile() ? this.hasMenu() && !this.busy() : true;
  }

  /** Host icons are resolved lazily; ask once when a target first becomes available. */
  private prepare(): void {
    if (this.isFile()) { return; }
    const target = this.target;
    if (target === undefined || !target.path || this.preparedKey === this.targetKey()) { return; }
    this.preparedKey = this.targetKey();
    target.onPrepare();
  }

  /** More refreshes a file association query; the open menu survives the loading flag. */
  private refreshAssociations(key: string, generation: number): void {
    if (!this.isCurrent(key, generation)) { return; }
    const target = this.target;
    if (target === undefined || target.onPrepare === undefined) { return; }
    target.onPrepare();
  }

  private preferred(): DesktopOpenInAppOption | undefined {
    const target = this.target;
    if (target === undefined) { return undefined; }
    const byId: DesktopOpenInAppOption | undefined =
      target.apps.find((app: DesktopOpenInAppOption): boolean => app.id === target.preferredId);
    if (byId !== undefined || !this.isFile()) { return byId; }
    const bySystem: DesktopOpenInAppOption | undefined =
      target.apps.find((app: DesktopOpenInAppOption): boolean => app.systemDefault === true);
    return bySystem === undefined ? target.apps[0] : bySystem;
  }

  private hasMenu(): boolean {
    const target = this.target;
    if (target === undefined) { return false; }
    if (this.isFile()) {
      return target.loading === true || target.failed === true || target.apps.length >= 1;
    }
    return target.apps.length > 1;
  }

  private isRevealDefault(): boolean {
    const target = this.target;
    return this.isFile() && target !== undefined && this.preferred() === undefined && target.loading !== true;
  }

  private showPrimary(): boolean {
    return this.target !== undefined && (this.isFile() || this.preferred() !== undefined);
  }

  private mainId(): string {
    return (this.isFile() ? 'desktopFileOpenMain-' : 'desktopDirectoryOpenMain-') + this.scope;
  }

  private moreId(): string {
    return (this.isFile() ? 'desktopFileOpenMore-' : 'desktopDirectoryOpenMore-') + this.scope;
  }

  private choiceId(appId: string): string {
    return (this.isFile() ? 'desktopFileOpenChoice-' : 'desktopDirectoryOpenChoice-') + this.scope + '-' + appId;
  }

  private revealId(): string {
    return 'desktopFileOpenReveal-' + this.scope;
  }

  private errorId(): string {
    return 'desktopFileOpenAppsError-' + this.scope;
  }

  private isDefaultChoice(option: DesktopOpenInAppOption): boolean {
    const target = this.target;
    if (target === undefined) { return false; }
    return option.id === target.preferredId;
  }

  private titleText(): string {
    const target = this.target;
    if (target === undefined) { return ''; }
    if (this.isRevealDefault()) { return desktopFileRevealLabel(target.locale); }
    const app = this.preferred();
    if (app === undefined) { return ''; }
    return desktopOpenInAppTitle(target.locale, app.label);
  }

  private primaryIcon(): ResourceStr {
    if (this.isRevealDefault()) { return $r('app.media.dsh_reference_menu_folder_open'); }
    const app = this.preferred();
    if (app === undefined || app.icon === undefined) { return $r('app.media.dsh_reference_menu_right_up'); }
    return app.icon;
  }

  /** 主图标是否为宿主给的彩色位图；默认分支始终是描线 SVG（可整体着前景色）。 */
  private primaryIconIsRaster(): boolean {
    if (this.isRevealDefault()) { return false; }
    const app = this.preferred();
    return app !== undefined && app.icon !== undefined;
  }

  private primaryLabel(): string {
    const target = this.target;
    if (target === undefined) { return ''; }
    return this.isRevealDefault() ? desktopFileRevealLabel(target.locale) : desktopFileOpenLabel(target.locale);
  }

  private revealLabel(): string {
    const target = this.target;
    if (target === undefined) { return ''; }
    return this.isRevealDefault()
      ? desktopOpenInAppDefaultLabel(target.locale, desktopFileRevealLabel(target.locale))
      : desktopFileRevealLabel(target.locale);
  }

  private primaryAccessibilityText(): string {
    return this.isFile() && this.prominent ? '' : this.titleText();
  }

  private syncTooltip(): void {
    if (this.menuOpen || this.isDisabled() || (!this.mainHovered && !this.mainFocused)) { this.cancelTooltip(); return; }
    if (this.tooltipVisible || this.tooltipTimer !== -1) { return; }
    const shortcut = this.target?.shortcut ?? '';
    this.tooltipText = this.titleText() + (shortcut === '' ? '' : ' ' + shortcut);
    const key = this.targetKey();
    const generation = this.generation;
    this.tooltipTimer = setTimeout((): void => {
      this.tooltipTimer = -1;
      if (this.isCurrent(key, generation) && !this.menuOpen) { this.tooltipVisible = true; }
    }, DIRECTORY_OPEN_TOOLTIP_DELAY_MS);
  }

  private cancelTooltip(): void {
    if (this.tooltipTimer !== -1) { clearTimeout(this.tooltipTimer); this.tooltipTimer = -1; }
    this.tooltipVisible = false;
  }

  @Builder
  private OpenTooltip() {
    Text(this.tooltipText).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  private requestChoiceFocusById(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private releaseKeyboard(active: boolean): void {
    if (!this.keyboardActive) { return; }
    this.keyboardActive = false;
    try {
      this.getUIContext().getFocusController().activate(active, true);
    } catch (_) {}
  }

  /** Apps first in host order, then the focusable reveal footer; the disabled error row is never a target. */
  private menuIds(key: string, generation: number): string[] {
    const target = this.target;
    if (!this.isCurrent(key, generation) || target === undefined) { return []; }
    const ids: string[] = [];
    for (const app of target.apps) { ids.push(this.choiceId(app.id)); }
    if (this.isFile() && target.onReveal !== undefined) { ids.push(this.revealId()); }
    return ids;
  }

  /** The popup does not focus its items; retry a few frames, then hold keyboard-active focus. */
  private focusFirstChoice(key: string, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.isCurrent(key, generation) || !this.menuOpen) { return; }
      const ids = this.menuIds(key, generation);
      if (ids.length === 0) { return; }
      if (!this.requestChoiceFocusById(ids[0])) {
        if (attempt < 2) { this.focusFirstChoice(key, generation, attempt + 1); }
        return;
      }
      this.keyboardActive = true;
      try {
        this.getUIContext().getFocusController().activate(true, false);
      } catch (_) {
        this.keyboardActive = false;
      }
    }));
  }

  /** Only an Esc/Back dismissal travels back to the More button; pointer dismissal does not. */
  private restoreMoreFocus(key: string, generation: number, id: string, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.isCurrent(key, generation)) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        if (attempt < 2) { this.restoreMoreFocus(key, generation, id, attempt + 1); }
      }
    }));
  }

  private finishDismiss(key: string, generation: number, moreId: string): void {
    if (!this.isCurrent(key, generation)) { return; }
    this.menuOpen = false;
    const restore = this.restoreOnDismiss;
    this.restoreOnDismiss = false;
    this.releaseKeyboard(restore);
    if (restore) { this.restoreMoreFocus(key, generation, moreId, 0); }
  }

  private markPending(key: string, generation: number): void {
    if (!this.isCurrent(key, generation)) { return; }
    this.pending = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.isCurrent(key, generation)) { this.pending = false; }
    }));
  }

  private open(id: string, remember: boolean, key: string, generation: number): void {
    if (!this.isCurrent(key, generation)) { return; }
    const target = this.target;
    if (target === undefined || target.disabled) { return; }
    if (this.isFile() && target.loading === true) { return; }
    if (!target.apps.some((app: DesktopOpenInAppOption): boolean => app.id === id)) { return; }
    if (this.isFile()) { this.markPending(key, generation); }
    target.onOpen(id, remember);
  }

  private reveal(key: string, generation: number): void {
    if (!this.isCurrent(key, generation) || this.pending) { return; }
    const target = this.target;
    if (target === undefined || target.disabled || target.loading === true) { return; }
    if (target.onReveal === undefined) { return; }
    this.markPending(key, generation);
    target.onReveal();
  }

  private choose(key: string, generation: number, appId: string): void {
    if (!this.menuOpen || !this.isCurrent(key, generation)) { return; }
    this.menuOpen = false;
    this.restoreOnDismiss = false;
    this.releaseKeyboard(false);
    this.open(appId, true, key, generation);
  }

  private chooseReveal(key: string, generation: number): void {
    if (!this.menuOpen || !this.isCurrent(key, generation)) { return; }
    this.menuOpen = false;
    this.restoreOnDismiss = false;
    this.releaseKeyboard(false);
    this.reveal(key, generation);
  }

  private choiceKey(event: KeyEvent, key: string, generation: number, index: number): boolean {
    if (event.type !== KeyType.Down || !this.isCurrent(key, generation)) { return false; }
    const code = event.keyCode;
    if (code === KeyCode.KEYCODE_ESCAPE) {
      this.restoreOnDismiss = true;
      this.menuOpen = false;
      event.stopPropagation();
      return true;
    }
    const ids = this.menuIds(key, generation);
    if (ids.length === 0) { return false; }
    let next = index;
    if (code === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % ids.length; }
    else if (code === KeyCode.KEYCODE_DPAD_UP) { next = (index + ids.length - 1) % ids.length; }
    else if (code === KeyCode.KEYCODE_MOVE_HOME) { next = 0; }
    else if (code === KeyCode.KEYCODE_MOVE_END) { next = ids.length - 1; }
    else { return false; }
    if (!this.requestChoiceFocusById(ids[next])) { return false; }
    event.stopPropagation();
    return true;
  }

  private choiceApps(key: string, generation: number): DesktopOpenInAppOption[] {
    if (!this.isCurrent(key, generation)) { return []; }
    return this.target === undefined ? [] : this.target.apps;
  }

  private hasAppsError(key: string, generation: number): boolean {
    if (!this.isCurrent(key, generation)) { return false; }
    const target = this.target;
    return target !== undefined && target.failed === true;
  }

  private hasRevealChoice(key: string, generation: number): boolean {
    if (!this.isCurrent(key, generation)) { return false; }
    const target = this.target;
    return target !== undefined && target.onReveal !== undefined;
  }

  private choiceLabel(option: DesktopOpenInAppOption): string {
    const target = this.target;
    if (target === undefined) { return option.label; }
    return this.isDefaultChoice(option)
      ? desktopOpenInAppDefaultLabel(target.locale, option.label)
      : option.label;
  }

  private choicePopup(placement: Placement): CustomPopupOptions {
    const key = this.targetKey();
    const generation = this.generation;
    const moreId = this.moreId();
    const options: CustomPopupOptions = {
      builder: (): void => { this.ChoicesMenu(key, generation); },
      placement: placement,
      targetSpace: 4,
      enableArrow: false,
      mask: false,
      autoCancel: true,
      focusable: true,
      radius: DESKTOP_MENU_RADIUS,
      systemMaterial: desktopMenuOptions(placement).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (this.isCurrent(key, generation) && action.reason === DismissReason.PRESS_BACK) {
          this.restoreOnDismiss = true;
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (!this.isCurrent(key, generation)) { return; }
        if (event.isVisible) { this.focusFirstChoice(key, generation, 0); }
        else { this.finishDismiss(key, generation, moreId); }
      }
    };
    return options;
  }

  @Builder
  private ChoicesMenu(key: string, generation: number) {
    Menu() {
      ForEach(this.choiceApps(key, generation), (option: DesktopOpenInAppOption, index: number): void => {
        MenuItem({ content: this.choiceLabel(option),
          startIcon: option.icon ?? $r('app.media.dsh_reference_menu_right_up') })
          .id(this.choiceId(option.id)).key(this.choiceId(option.id))
          .selected(this.isDefaultChoice(option))
          .onKeyPreIme((event: KeyEvent): boolean => this.choiceKey(event, key, generation, index))
          .onChange((): void => { this.choose(key, generation, option.id); })
      }, (option: DesktopOpenInAppOption): string =>
        option.id + ':' + this.choiceLabel(option) + (option.icon ? ':icon' : ''))
      if (this.isFile() && this.hasAppsError(key, generation)) {
        MenuItem({ content: desktopFileAppsError(this.target?.locale ?? ''),
          startIcon: $r('app.media.dsh_reference_menu_folder_open') })
          .id(this.errorId()).key(this.errorId())
          .enabled(false)
      }
      if (this.isFile() && this.hasRevealChoice(key, generation)) {
        MenuItem({ content: this.revealLabel(),
          startIcon: $r('app.media.dsh_reference_menu_folder_open') })
          .id(this.revealId()).key(this.revealId())
          .onKeyPreIme((event: KeyEvent): boolean =>
            this.choiceKey(event, key, generation, this.choiceApps(key, generation).length))
          .onChange((): void => { this.chooseReveal(key, generation); })
      }
    }
    .width(240)
    /*
     * 【2026-12-07】此前整块 `workspace_panel` 底 + 自绘阴影：popup 已挂 `systemMaterial`，
     * 不透明底把沉浸光感盖掉，观感上是"白卡片"。菜单体改为透明 + 16 圆角，
     * 底色/阴影/材质统一交给 popup（`choicePopup`），API<26 时 popup 用默认底色兜底。
     */
    .backgroundColor(Color.Transparent)
    .borderRadius(Radius.L)
  }

  build() {
    Row({ space: 0 }) {
      if (this.showPrimary()) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row() {
            if (this.isFile() && this.target?.loading === true && this.preferred() === undefined) {
              Row()
                .width(this.prominent ? 18 : 13).height(this.prominent ? 18 : 13)
                .borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r('app.color.desktop_surface_hover'))
                .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
            } else {
              if (this.primaryIconIsRaster()) {
                // 宿主注入的应用图标是彩色位图字符串，保持原色（描线 SVG 才整图着色）。
                Image(this.primaryIcon())
                  .width(this.prominent ? 18 : 13).height(this.prominent ? 18 : 13)
                  .supportSvg2(true).draggable(false).accessibilityLevel('no')
              } else {
                Image(this.primaryIcon())
                  .width(this.prominent ? 18 : 13).height(this.prominent ? 18 : 13)
                  // 描线 SVG 用 colorFilter 着色，保留描边与透明孔；fillColor 会把轮廓填实。
                  .colorFilter($r('sys.color.font_primary'))
                  .supportSvg2(true).draggable(false).accessibilityLevel('no')
              }
              if (this.isFile() && this.prominent) {
                Text(this.primaryLabel()).fontSize(Fs.SECONDARY).margin({ left: 6 })
                  .fontColor($r('sys.color.font_primary'))
              }
            }
          }
        }
        .key(this.mainId()).id(this.mainId())
        .width(this.prominent ? 'auto' : 24).height(this.prominent ? 36 : 24)
        .padding(this.prominent ? { left: 9, right: 9 } : 0)
        .borderRadius(this.prominent ? DESKTOP_RADIUS_XS : Radius.S)
        .backgroundColor((this.mainHovered || this.mainFocused) && !this.isDisabled() ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.isDisabled())
        .accessibilityText(this.primaryAccessibilityText())
        .onHover((hovered: boolean): void => { this.mainHovered = hovered; this.syncTooltip(); })
        .onFocus((): void => { this.mainFocused = true; this.syncTooltip(); })
        .onBlur((): void => { this.mainFocused = false; this.syncTooltip(); })
        .onClick((): void => {
          const key = this.targetKey();
          const generation = this.generation;
          if (!this.isCurrent(key, generation) || this.isDisabled()) { return; }
          if (this.isFile()) {
            const app = this.preferred();
            if (app === undefined) { this.reveal(key, generation); }
            else { this.open(app.id, false, key, generation); }
            return;
          }
          const app = this.preferred();
          if (app !== undefined) { this.open(app.id, false, key, generation); }
        })
        .bindPopup(this.tooltipVisible && !this.menuOpen, {
          builder: this.OpenTooltip(), placement: Placement.Bottom, targetSpace: 6, enableArrow: false,
          focusable: false, mask: false, autoCancel: false,
          systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
          onStateChange: (event: PopupStateChangeParam): void => {
            if (!event.isVisible) { this.tooltipVisible = false; }
          }
        }).hoverEffect(HoverEffect.None)

        if (this.hasMenu()) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_queue_chevron_down_outline'))
              .width(this.prominent ? 14 : 13).height(this.prominent ? 14 : 13)
              .colorFilter($r('sys.color.font_secondary'))
              .supportSvg2(true).draggable(false).accessibilityLevel('no')
          }
          .key(this.moreId()).id(this.moreId())
          .width(24).height(this.prominent ? 36 : 24).padding(0)
          .borderRadius(this.prominent ? DESKTOP_RADIUS_XS : Radius.S)
          .backgroundColor((this.moreHovered || this.moreFocused) && !this.isDisabled() ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: { left: DESKTOP_HAIRLINE_BORDER },
            color: this.prominent ? $r('app.color.workspace_border') : $r('app.color.desktop_hairline_l4') })
          .focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.isDisabled())
          .onHover((hovered: boolean): void => { this.moreHovered = hovered; })
          .onFocus((): void => { this.moreFocused = true; })
          .onBlur((): void => { this.moreFocused = false; })
          .accessibilityText(this.moreLabel())
          .onClick((): void => {
            const key = this.targetKey();
            const generation = this.generation;
            if (!this.isCurrent(key, generation) || this.isDisabled()) { return; }
            this.cancelTooltip();
            if (this.menuOpen) { this.menuOpen = false; return; }
            this.generation++;
            this.restoreOnDismiss = false;
            if (this.isFile()) { this.refreshAssociations(key, this.generation); }
            this.menuOpen = true;
          })
          .bindPopup(this.popupOpen(), this.choicePopup(Placement.BottomRight)).hoverEffect(HoverEffect.None)
        }
      }
    }
    .height(this.prominent ? 36 : 24)
      .borderRadius(this.prominent ? 5 : Radius.S)
      .clip(true)
      .border({ width: DESKTOP_HAIRLINE_BORDER,
        color: this.prominent ? $r('app.color.workspace_border') : $r('app.color.desktop_hairline_l4') })
      .backgroundColor(Color.Transparent)
      .visibility(this.showPrimary() ? Visibility.Visible : Visibility.None)
      // R15 a11y F3：外层互斥隐藏（Visibility.None）仍可能留在 Tab/读屏树；显式禁用并隐藏整棵子树。
      .enabled(this.showPrimary())
      .hitTestBehavior(this.showPrimary() ? HitTestMode.Default : HitTestMode.None)
      .accessibilityLevel(this.showPrimary() ? 'auto' : 'no-hide-descendants')
  }
}
