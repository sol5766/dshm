import { dialogMaterial } from 'platform';
import { window } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { controlMaterial } from 'platform';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { allowsDesktopPermissionDefault, DESKTOP_FULL_ACCESS_PRESET } from './DesktopGeneralHostPreferences';
import { desktopWorkspaceWriteUnavailable } from './DesktopSandboxCapacity';
import type { DesktopPermissionDefaultOption, DesktopPermissionDefaultView } from './DesktopGeneralHostPreferences';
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
    return this.writable && !this.loading && !this.saving && !this.confirming && this.view !== undefined;
  }

  /**
   * 本地化后缀：workspace-write 在 HarmonyOS 上没有沙箱后端（Landlock / bubblewrap 都缺席），
   * 选中后命令与终端一律不可用。菜单里挂上原因并禁用，避免「看着能选、选了就废」。
   */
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
      return this.optionText(match) +
        (desktopWorkspaceWriteUnavailable(match.id) ? this.unavailableSuffix() : '');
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
    const options = desktopMenuOptions(Placement.BottomLeft);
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
        alignment: DialogAlignment.Center, width: this.dialogWidth(440), cornerRadius: 16, autoCancel: true, systemMaterial: material,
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
    Column({ space: 16 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_default_permission_confirm_title')).fontSize(Fs.TITLE_S).lineHeight(24)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_settings_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopDefaultPermissionRiskClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .accessibilityText($r('app.string.desktop_settings_close')).onClick((): void => { this.closeConfirmation(); }).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Text($r('app.string.desktop_default_permission_confirm_description')).fontSize(Fs.SECONDARY).lineHeight(22)
        .width('100%').fontColor($r('sys.color.font_secondary'))
      Row({ space: 8 }) {
        Checkbox({ name: 'desktop-default-permission', group: 'desktop-default-permission-risk' })
          .key('desktopDefaultPermissionRiskAck').select(this.acknowledged)
          .accessibilityText($r('app.string.desktop_default_permission_confirm_ack'))
          .onChange((checked: boolean): void => { this.acknowledged = checked; })
        Text($r('app.string.desktop_default_permission_confirm_ack')).fontSize(Fs.SECONDARY).layoutWeight(1)
          .onClick((): void => { this.acknowledged = !this.acknowledged; })
      }.width('100%')
      Row({ space: 8 }) {
        Button($r('app.string.desktop_default_permission_cancel'), { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopDefaultPermissionRiskCancel').defaultFocus(true).height(36).borderRadius(Radius.M)
          .onClick((): void => { this.closeConfirmation(); }).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_default_permission_confirm_enable'), { buttonStyle: ButtonStyleMode.EMPHASIZED })
          .key('desktopDefaultPermissionRiskConfirm').height(36).borderRadius(Radius.M)
          .enabled(this.acknowledged && this.writable && !this.saving)
          .onClick((): void => { this.confirmFullAccess(); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').justifyContent(FlexAlign.End)
    }.key('desktopDefaultPermissionRisk').width('100%').padding(24)
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        event.stopPropagation();
        this.closeConfirmation();
        return true;
      })
  }

  build() {
    // WebUI PermissionRow.module.css `.row{gap:8px}`：文字列与选择器间距 8px（非 12）。
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_default_permission_title')).fontSize(Fs.SECONDARY).width('100%')
        // `.desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}`——说明行取 12/18 label-tertiary；
        // PermissionRow.tsx:85-92 的错误文案也复用 `.desc`（role=alert），不改成错误红。
        Text(this.problem || (this.currentModeUnavailable() ?
          $r('app.string.desktop_sandbox_workspace_unavailable_desc') :
          $r('app.string.desktop_default_permission_description'))).fontSize(Fs.CAPTION).lineHeight(18)
          .key('desktopDefaultPermissionDescription').width('100%')
          .fontColor($r('sys.color.font_tertiary'))
      }.layoutWeight(1)
      // `.selector{height:36px;padding:0 14px;border-radius:var(--dsw-radius-md)}`：高 36、左右 14。
      Button({ type: ButtonType.Normal,
        buttonStyle: controlMaterial() === undefined ? ButtonStyleMode.TEXTUAL : ButtonStyleMode.NORMAL }) {
        Row({ space: 8 }) {
          Text(this.selectedLabel()).fontSize(Fs.SECONDARY)
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true).accessibilityLevel('no')
        }
      }.key('desktopDefaultPermission').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .systemMaterial(controlMaterial()).enabled(this.canChooseDefault())
        .onClick((): void => { if (this.canChooseDefault()) { this.menuOpen = !this.menuOpen; } })
        .bindMenu(this.menuOpen, desktopSettingsChoiceMenu(this.choices()), this.menuOptions())
    }.width('100%').constraintSize({ minHeight: 44 })
  }
}
