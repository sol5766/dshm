import { dialogMaterial } from 'platform';
import { window } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { controlMaterial } from 'platform';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { allowsDesktopPermissionDefault, DESKTOP_FULL_ACCESS_PRESET } from './DesktopGeneralHostPreferences';
import { desktopWorkspaceWriteUnavailable } from './DesktopSandboxCapacity';
import type { DesktopPermissionDefaultOption, DesktopPermissionDefaultView } from './DesktopGeneralHostPreferences';
import { DESKTOP_RADIUS_PANEL, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { Fs, Radius } from 'appstate';

function optionLabel(option: DesktopPermissionDefaultOption): ResourceStr {
  const value = option.id;
  const name = option.name;
  if (value === 'read-only' && (name === value || name === 'Read Only')) {
    return $r('app.string.desktop_default_permission_read_only');
  }
  if (value === 'workspace-write' && (name === value || name === 'Workspace Write')) {
    return $r('app.string.desktop_default_permission_workspace');
  }
  if (value === DESKTOP_FULL_ACCESS_PRESET && (name === value || name === 'Full access')) {
    return $r('app.string.desktop_default_permission_full');
  }
  if (!new RegExp('^[a-z0-9]+(-[a-z0-9]+)*$').test(name)) { return name; }
  return name.split('-').map((word: string): string => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

@Component
export struct DesktopPermissionDefault {
  @Prop view?: DesktopPermissionDefaultView = undefined;
  @Prop @Watch('availabilityChanged') writable: boolean = false;
  @Prop @Watch('availabilityChanged') loading: boolean = false;
  @Prop saving: boolean = false;
  @Prop problem: ResourceStr = '';
  onSelect: (id: string, acknowledged: boolean) => void = (_id: string, _acknowledged: boolean): void => {};
  @State private confirming: boolean = false;
  @State private acknowledged: boolean = false;
  @State private menuOpen: boolean = false;
  @Prop divider: boolean = true;
  @Prop rowGutter: number = 48;
  @State private limitExpanded: boolean = false;
  @State private selectorHovered: boolean = false;
  private readonly selectorMaterial = controlMaterial();
  @State private limitHovered: boolean = false;
  @State private closeHovered: boolean = false;
  @State private cancelHovered: boolean = false;
  @State private confirmHovered: boolean = false;
  private active: boolean = false;
  private dialogId: number = -1;
  private dialogVersion: number = 0;
  aboutToAppear(): void { this.active = true; }

  aboutToDisappear(): void {
    this.active = false;
    this.closeConfirmation();
  }

  private availabilityChanged(): void {
    if (this.writable && !this.loading) { return; }
    this.menuOpen = false;
    if (this.confirming) { this.closeConfirmation(); }
  }

  private canChooseDefault(): boolean {
    return this.writable && !this.loading && !this.saving && !this.confirming && this.view !== undefined && this.view.options.length > 0;
  }

  /** 选择前在菜单标注命令限制，选中后在该行提供完整说明。 */
  private unavailableSuffix(): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_sandbox_menu_workspace_unavailable').id) ?? '';
  }

  private optionText(option: DesktopPermissionDefaultOption): string {
    const label = optionLabel(option);
    if (typeof label === 'string') { return label; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private selectedLabel(): ResourceStr {
    const match = this.view?.options.find((option: DesktopPermissionDefaultOption): boolean => option.id === this.view?.current);
    if (match !== undefined) {
      return this.optionText(match);
    }
    return this.loading ? $r('app.string.desktop_default_permission_loading') : $r('app.string.desktop_default_permission_unavailable');
  }

  /** 当前默认档已经是 workspace-write 时，说明行改成「命令跑不起来」的原因。 */
  private currentModeUnavailable(): boolean {
    return desktopWorkspaceWriteUnavailable(this.view?.current ?? '');
  }

  private choices(): DesktopSettingsChoiceItem[] {
    const view = this.view;
    return (view?.options ?? []).map((option: DesktopPermissionDefaultOption): DesktopSettingsChoiceItem => {
      const unavailable = desktopWorkspaceWriteUnavailable(option.id);
      return {
        key: 'desktopDefaultPermission-' + option.id,
        label: this.optionText(option) + (unavailable ? this.unavailableSuffix() : ''),
        selected: option.id === view?.current,
        action: (): void => {
          this.menuOpen = false;
          if (this.view === view) { this.pick(option.id); }
        }
      };
    });
  }

  private menuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomRight);
    options.onDisappear = (): void => { this.menuOpen = false; };
    return options;
  }

  private pick(id: string): void {
    if (!this.active || !this.canChooseDefault() || id === this.view?.current) { return; }
    if (id === DESKTOP_FULL_ACCESS_PRESET) {
      if (this.view?.options.some((option: DesktopPermissionDefaultOption): boolean => option.id === id) === true) {
        this.openConfirmation();
      }
    } else if (allowsDesktopPermissionDefault(this.view, id, false)) {
      this.onSelect(id, false);
    }
  }

  private closeConfirmation(): void {
    this.dialogVersion++;
    this.confirming = false;
    this.acknowledged = false;
    if (this.dialogId >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.dialogId);
      this.dialogId = -1;
    }
  }

  private confirmFullAccess(): void {
    if (!this.active || !this.confirming || !this.writable || this.loading || this.saving ||
        !allowsDesktopPermissionDefault(this.view, DESKTOP_FULL_ACCESS_PRESET, this.acknowledged)) { return; }
    this.closeConfirmation();
    this.onSelect(DESKTOP_FULL_ACCESS_PRESET, true);
  }

  /** WebUI RiskConfirmation.module.css:2 `width:min(440px,100%)` + Modal.module.css:14 遮罩左右各 24 → 视口 - 48。 */
  private dialogWidth(fixed: number): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0 && Number.isFinite(rect.width)) {
          return Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48));
        }
      }
    } catch (_) {}
    return fixed;
  }

  private async openConfirmation(): Promise<void> {
    const version = ++this.dialogVersion;
    const prompt = this.getUIContext().getPromptAction();
    this.acknowledged = false;
    this.confirming = true;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.Confirmation(); },
        alignment: DialogAlignment.Center, width: this.dialogWidth(440), cornerRadius: DESKTOP_RADIUS_PANEL, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,
        onDidDisappear: (): void => {
          if (version === this.dialogVersion) {
            this.dialogVersion++;
            this.confirming = false;
            this.acknowledged = false;
            this.dialogId = -1;
          }
        }
      });
      if (this.active && version === this.dialogVersion && this.confirming) { this.dialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.dialogVersion) { this.closeConfirmation(); }
    }
  }

  @Builder
  private Confirmation() {
    // 共享 Modal 配方（Modal.module.css:33-48 `.dialog`：padding 0 0 24、radius-panel 28、gap 20；
    // :70-100 header padding 22/24/12、标题 16/24/500 + 18 warning 图标 margin-top 3 + gap 8；
    // :102-121 关闭钮 28×28 r8 label-secondary + hover interactive-bg-hover；
    // :124-150 description 14/22 label-secondary 左右 24、header+body 间距 8；
    // RiskConfirmation.module.css:28-54 勾选行 gap 6 / margin-top 16 / checkbox 14×14 / 14-20 secondary，
    // 按钮 min-width 72 / 136）。
    Column({ space: 0 }) {
      Column({ space: 0 }) {
        Row({ space: 8 }) {
          Row({ space: 8 }) {
            Image($r('app.media.dsh_permission_warning_outline')).width(18).height(18)
              .margin({ top: 3 }).supportSvg2(true).draggable(false)
              .colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')
            Text($r('app.string.desktop_default_permission_confirm_title')).fontSize(Fs.TITLE_S).lineHeight(24)
              .fontWeight(FontWeight.Medium).layoutWeight(1)
          }.layoutWeight(1).alignItems(VerticalAlign.Top)
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          }.key('desktopDefaultPermissionRiskClose').width(28).height(28).padding(0).borderRadius(Radius.S)
            .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText($r('app.string.desktop_settings_close')).onClick((): void => { this.closeConfirmation(); })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.closeHovered = hovered; })
        }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
        Text($r('app.string.desktop_default_permission_confirm_description')).fontSize(Fs.SECONDARY).lineHeight(22)
          .width('100%').fontColor($r('sys.color.font_secondary'))
          .padding({ left: 24, right: 24 }).margin({ top: 8 })
        Row({ space: 6 }) {
          Checkbox({ name: 'desktop-default-permission', group: 'desktop-default-permission-risk' })
            .key('desktopDefaultPermissionRiskAck').select(this.acknowledged)
            .width(14).height(14).padding(0).margin({ top: 3 })
            .accessibilityText($r('app.string.desktop_default_permission_confirm_ack'))
            // WebUI `focus.css:2-13`：勾选框键控焦点环（指针点击不触发）。
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onChange((checked: boolean): void => { this.acknowledged = checked; })
            .onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
          Text($r('app.string.desktop_default_permission_confirm_ack')).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI RiskConfirmation 14/20
            .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
            .onClick((): void => { this.acknowledged = !this.acknowledged; })
        }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 24, right: 24 }).margin({ top: 16 })
      }
      Row({ space: 8 }) {
        // RiskConfirmation.tsx:54-59 `Button variant="outline"| "primary"` md（Button.module.css `.button` 14/22、pad 0 14、r12、
        // `.md` h36、outline 0.5 border-l3 + hover interactive-bg-hover、primary label-primary 底 + foreground 字 + hover primary-hover、disabled .4）。
        Button($r('app.string.desktop_default_permission_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary'))
          .key('desktopDefaultPermissionRiskCancel').defaultFocus(true).height(36).borderRadius(Radius.M)
          .padding({ left: 14, right: 14, top: 0, bottom: 0 })
          .backgroundColor(this.cancelHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .constraintSize({ minWidth: 72 })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })
          .onClick((): void => { this.closeConfirmation(); }).hoverEffect(HoverEffect.None)
        Button($r('app.string.desktop_default_permission_confirm_enable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .key('desktopDefaultPermissionRiskConfirm').height(36).borderRadius(Radius.M)
          .padding({ left: 14, right: 14, top: 0, bottom: 0 })
          .backgroundColor(this.confirmHovered && this.acknowledged && this.writable && !this.saving ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
          .constraintSize({ minWidth: 136 })
          .enabled(this.acknowledged && this.writable && !this.saving)
          .opacity(this.acknowledged && this.writable && !this.saving ? 1 : 0.4)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.confirmHovered = hovered; })
          .onClick((): void => { this.confirmFullAccess(); }).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24 }).margin({ top: 20 })
    }.key('desktopDefaultPermissionRisk').width('100%').padding({ bottom: 24 })
      // Modal.tsx:67-69：role=dialog + aria-modal + aria-label=title（风险确认框，保留现有 Escape/focusable）。
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_default_permission_confirm_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }

  /** WebUI RiskConfirmation.tsx:44-46 `onClose={onCancel}` -> Modal `onClose`；无修饰 Escape 关闭，不触发确认。 */
  private dialogEscape(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
    return desktopDialogEscapeClose(event, (): void => {
      if (this.confirming) { this.closeConfirmation(); }
    });
  }

  build() {
    // WebUI PermissionRow.module.css:3-18 `.row{padding:16px 0;border-bottom:0.5px solid border-l2}` + `.rowText{padding-right:48px}`；
    // `.rowText` 与选择器间距 8px。
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_default_permission_title')).fontSize(Fs.SECONDARY).lineHeight(22).width('100%') // token-exempt: WebUI PermissionRow 标题 14/22
        if (this.problem || !this.currentModeUnavailable()) {
          Text(this.problem || $r('app.string.desktop_default_permission_description')).fontSize(Fs.CAPTION).lineHeight(18)
          .key('desktopDefaultPermissionDescription').width('100%')
          .fontColor($r('sys.color.font_tertiary'))
        }
        if (this.currentModeUnavailable()) {
          this.WorkspaceLimit()
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ right: this.rowGutter })
      Button({ type: ButtonType.Normal,
        buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 12 }) {
          Text(this.selectedLabel()).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
          Image($r('app.media.dsh_settings_selector_chevron')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }
      }.key('desktopDefaultPermission').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .systemMaterial(this.selectorMaterial).enabled(this.canChooseDefault())
        .constraintSize({ maxWidth: '48%' }).stateEffect(false).hoverEffect(HoverEffect.None)
        .backgroundColor(this.selectorHovered && this.canChooseDefault() ? $r('app.color.desktop_surface_hover') :
          $r('app.color.composer_selector_fill'))
        .onHover((hovered: boolean): void => { this.selectorHovered = hovered; })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { if (this.canChooseDefault()) { this.menuOpen = !this.menuOpen; } })
        .bindMenu(this.menuOpen, desktopSettingsChoiceMenu(this.choices()), this.menuOptions()).fontSize(Fs.SECONDARY)
    }.width('100%').padding({ top: 16, bottom: 16 })
      .border({ width: { bottom: this.divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
  }

  @Builder
  private WorkspaceLimit() {
    Button(this.limitExpanded ? $r('app.string.desktop_default_permission_limit_hide') :
      $r('app.string.desktop_default_permission_limit_show'),
      { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .key('desktopPermissionLimit').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_business_primary'))
      .height(24).padding(0).borderRadius(Radius.S)
      .hoverEffect(HoverEffect.None).stateEffect(false)
      .backgroundColor(this.limitHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .onHover((hovered: boolean): void => { this.limitHovered = hovered; })
      .onDisAppear((): void => { this.limitHovered = false; this.limitExpanded = false; })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityStateDescription(this.limitExpanded ?
        $r('app.string.desktop_a11y_workspace_row_expanded') : $r('app.string.desktop_a11y_workspace_row_collapsed'))
      .onClick((): void => { this.limitExpanded = !this.limitExpanded; })
    if (this.limitExpanded) {
      Text($r('app.string.desktop_sandbox_workspace_unavailable_desc')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)
        .fontColor($r('sys.color.font_tertiary')).width('100%')
    }
  }
}
