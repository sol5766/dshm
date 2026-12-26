import { KeyCode } from '@kit.InputKit';
import { controlMaterial } from 'platform';
import { DESKTOP_GENERAL_SWITCH_RADIUS, desktopGeneralSwitchFocusBox, desktopGeneralSwitchStyle } from './DesktopGeneralSwitch';

export function desktopActivateOnEnter(event: KeyEvent, activate: () => void): boolean {
  const key = event.keyCode;
  if ((key !== KeyCode.KEYCODE_ENTER && key !== KeyCode.KEYCODE_NUMPAD_ENTER) || event.metaKey === 1 ||
    event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
    event.getModifierKeyState?.(['Shift']) === true) { return false; }
  event.stopPropagation();
  if (event.type === KeyType.Up) { activate(); }
  return true;
}

export function desktopPluginEntryStatus(enabled: boolean, phase: string): Resource {
  if (!enabled) { return $r('app.string.desktop_plugin_component_disabled'); }
  switch (phase) {
    case 'active': return $r('app.string.desktop_plugin_runtime_active');
    case 'pending': return $r('app.string.desktop_plugin_runtime_pending');
    case 'loading': return $r('app.string.desktop_plugin_runtime_loading');
    case 'unloading': return $r('app.string.desktop_plugin_runtime_unloading');
    case 'failed': return $r('app.string.desktop_plugin_component_failed');
    default: return $r('app.string.desktop_plugin_runtime_idle');
  }
}

@Component
export struct DesktopPluginEntrySwitch {
  @Prop @Watch('hostEnabledUpdated') hostEnabled: boolean = false;
  @Prop entryId: string = '';
  @Prop title: string = '';
  @Prop controlId: string = '';
  @Prop togglable: boolean = false;
  @Prop busy: boolean = false;
  /** WebUI `RowSwitch` `title`：行被 Host 锁定时解释原因（`managementText({ code: readOnlyReason })`）。 */
  @Prop lockedReason: string = '';
  onToggle: (entryId: string, enabled: boolean) => Promise<boolean | undefined> =
    (_entryId: string, _enabled: boolean): Promise<boolean | undefined> => Promise.resolve(undefined);
  @State private checked: boolean = false;
  @State private inFlight: boolean = false;
  private toggleGeneration: number = 0;

  aboutToAppear(): void {
    this.checked = this.hostEnabled;
  }

  aboutToDisappear(): void {
    this.toggleGeneration++;
    this.inFlight = false;
  }

  private hostEnabledUpdated(): void {
    if (!this.inFlight) { this.checked = this.hostEnabled; }
  }

  private submit(enabled: boolean): void {
    if (this.inFlight || this.busy || this.lockedReason !== '' || !this.togglable || enabled === this.hostEnabled) {
      this.checked = this.hostEnabled;
      return;
    }
    const generation = ++this.toggleGeneration;
    this.inFlight = true;
    this.onToggle(this.entryId, enabled).then((confirmed: boolean | undefined): void => {
      if (generation !== this.toggleGeneration) { return; }
      this.checked = confirmed ?? this.hostEnabled;
      this.inFlight = false;
    }).catch((): void => {
      if (generation !== this.toggleGeneration) { return; }
      this.checked = this.hostEnabled;
      this.inFlight = false;
    });
  }

  build() {
    // rc.4 `Switch.module.css`：36x20、thumb 16、圆角 10/8；未选中轨道 `border-l3`（desktop_hairline_l3），
    // 选中轨道 `brand-primary`（desktop_action_fill）；thumb 选中 `label-primary-foreground`、未选中 `switch-thumb`。
    Toggle({ type: ToggleType.Switch, isOn: $$this.checked }).systemMaterial(controlMaterial()).width(36).height(20)
      .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS).hoverEffect(HoverEffect.None)
      .selectedColor($r('app.color.desktop_action_fill'))
      .switchStyle(desktopGeneralSwitchStyle(this.checked))
      .key(this.controlId)
      .id(this.controlId)
      // WebUI `PluginManagerPage.tsx:254-272` `RowSwitch`：label = `partToggle`「启用组件 {name}」，
      // disabled = busy || locked，锁定原因写在 title。锁定条目保持可见但禁用；
      // `Switch.module.css` `.switch:disabled{cursor:default;opacity:0.5}`：上游 busy 即 disabled，这里保留不切 enabled。
      .accessibilityText($r('app.string.desktop_plugin_component_toggle', this.title))
      .accessibilityDescription(this.lockedReason)
      .enabled(this.togglable && this.lockedReason === '')
      .opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)
      .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
      .onChange((enabled: boolean): void => { this.submit(enabled); })
      .onKeyEvent((event: KeyEvent): boolean =>
        desktopActivateOnEnter(event, (): void => { this.submit(!this.hostEnabled); }))
  }
}
