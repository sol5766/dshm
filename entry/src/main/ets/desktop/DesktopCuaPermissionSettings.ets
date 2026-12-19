import { desktopAccountLocale } from './DesktopAccountClient';
import { DESKTOP_CUA_BUNDLE, DesktopCuaPermissionModel, emptyDesktopCuaPermissionView } from './DesktopCuaPermissionModel';
import type { DesktopCuaGrant, DesktopCuaPermissionView, DesktopCuaPrivilege, DesktopCuaResult } from './DesktopCuaPermissionModel';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopCuaPermissionSettings {
  host?: DesktopHostActions;
  @Prop @Watch('scopeChanged') bundleId: string = '';
  @Prop @Watch('scopeChanged') bundleEnabled: boolean = false;
  @Prop @Watch('scopeChanged') managing: boolean = false;
  @Prop localePreference: string = 'system';
  @StorageProp('dshDesktopVoiceForeground') @Watch('foregroundChanged') private foreground: boolean = true;
  @State @Watch('announceFeedback') private view: DesktopCuaPermissionView = emptyDesktopCuaPermissionView();
  @State @Watch('announceFeedback') private defaultError: ResourceStr = '';
  @State @Watch('announceFeedback') private persistentError: ResourceStr = '';
  private active: boolean = false;
  private model?: DesktopCuaPermissionModel;
  private owner?: DesktopHostActions;
  private lastFeedback: string = '';

  /** PermissionPanel.tsx:89,111,257-258,318 `role="alert"`：失败/错误单次动态播报（SDK 无 live region）。 */
  private announce(message: ResourceStr): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private announceKey(key: string, message: ResourceStr): void {
    if (key === this.lastFeedback) { return; }
    this.lastFeedback = key;
    this.announce(message);
  }

  private announceFeedback(): void {
    if (this.defaultError !== '') {
      this.announceKey(this.feedbackKey(this.defaultError), this.defaultError);
      return;
    }
    if (this.persistentError !== '') {
      this.announceKey(this.feedbackKey(this.persistentError), this.persistentError);
      return;
    }
    const view = this.view;
    if (view.providerError) {
      this.announceKey('provider:' + view.providerError, $r('app.string.desktop_cua_perm_provider_lookup_failed', view.providerError));
      return;
    }
    if (view.systemError) {
      this.announceKey('system:' + view.systemError, $r('app.string.desktop_cua_perm_query_failed', view.systemError));
      return;
    }
    if (view.applicationsError) {
      this.announceKey('apps:' + view.applicationsError, $r('app.string.desktop_cua_perm_applications_failed', view.applicationsError));
      return;
    }
    if (view.iconsError) {
      this.announceKey('icons:' + view.iconsError, $r('app.string.desktop_cua_perm_icons_failed', view.iconsError));
      return;
    }
    this.lastFeedback = '';
  }

  private feedbackKey(value: ResourceStr): string {
    return typeof value === 'string' ? 's:' + value : 'r:' + String(value.id);
  }

  aboutToAppear(): void {
    this.active = true;
    this.scopeChanged();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.clearScope();
  }

  private clearScope(): void {
    this.model?.dispose();
    this.model = undefined;
    this.owner = undefined;
    this.view = emptyDesktopCuaPermissionView();
    this.defaultError = '';
    this.persistentError = '';
    this.lastFeedback = '';
  }

  private scopeChanged(): void {
    if (!this.active) { return; }
    const host = this.host;
    if (host === undefined || this.bundleId !== DESKTOP_CUA_BUNDLE || !this.bundleEnabled) {
      if (this.model !== undefined) { this.clearScope(); }
      return;
    }
    if (this.model !== undefined && this.owner === host) {
      this.model.setManaging(this.managing);
      return;
    }
    this.clearScope();
    const model = new DesktopCuaPermissionModel(host, (view: DesktopCuaPermissionView): void => {
      if (this.active && this.model === model && this.host === host) { this.view = view; }
    });
    this.owner = host;
    this.model = model;
    if (this.managing) { model.setManaging(true); }
    else { model.refresh(); }
  }

  private foregroundChanged(): void {
    if (this.active && this.foreground) { this.model?.refresh(); }
  }

  private busy(): boolean {
    return this.managing || this.view.reading || this.view.acting;
  }

  private configured(defaultPreset: boolean): boolean {
    return defaultPreset ? this.view.preset?.current === 'ptc' : this.view.runtime?.persistent === true;
  }

  private configurationAvailable(defaultPreset: boolean): boolean {
    return defaultPreset ? this.view.preset !== undefined && !this.view.presetError :
      this.view.runtime !== undefined && !this.view.runtimeError;
  }

  private configurationWritable(defaultPreset: boolean): boolean {
    return (defaultPreset ? this.view.preset?.writable : this.view.runtime?.writable) === true;
  }

  private statusDescription(defaultPreset: boolean): Resource {
    if (this.configured(defaultPreset)) {
      return defaultPreset ? $r('app.string.desktop_cua_perm_default_set') :
        $r('app.string.desktop_cua_perm_persistent_set');
    }
    if (!this.configurationAvailable(defaultPreset)) {
      return defaultPreset ? $r('app.string.desktop_cua_perm_default_unavailable') :
        $r('app.string.desktop_cua_perm_persistent_unavailable');
    }
    if (!this.configurationWritable(defaultPreset)) {
      return defaultPreset ? $r('app.string.desktop_cua_perm_default_read_only') :
        $r('app.string.desktop_cua_perm_persistent_read_only');
    }
    return defaultPreset ? $r('app.string.desktop_cua_perm_default_confirm') :
      $r('app.string.desktop_cua_perm_persistent_confirm');
  }

  private async configure(defaultPreset: boolean): Promise<void> {
    const model = this.model;
    if (model === undefined || this.busy() || this.configured(defaultPreset) ||
      !this.configurationAvailable(defaultPreset) || !this.configurationWritable(defaultPreset)) { return; }
    if (defaultPreset) { this.defaultError = ''; }
    else { this.persistentError = ''; }
    const reply = await (defaultPreset ? model.setDefaultPtc() : model.enablePersistentPtc());
    if (!this.active || model !== this.model || reply === undefined || reply.ok) { return; }
    if (defaultPreset) {
      this.defaultError = reply.error ? $r('app.string.desktop_cua_perm_default_failed', reply.error) :
        $r('app.string.desktop_cua_perm_default_not_saved');
    } else {
      this.persistentError = reply.error ? $r('app.string.desktop_cua_perm_persistent_failed', reply.error) :
        $r('app.string.desktop_cua_perm_persistent_not_saved');
    }
  }

  private grant(permission: DesktopCuaPrivilege): boolean | undefined {
    if (this.view.system?.platform !== 'darwin' || this.view.systemError) { return undefined; }
    return permission === 'accessibility' ? this.view.system.accessibility : this.view.system.screenRecording;
  }

  private resultToast(reply: DesktopCuaResult | undefined, model: DesktopCuaPermissionModel, success: Resource): void {
    if (!this.active || model !== this.model || reply === undefined) { return; }
    this.getUIContext().getPromptAction().showToast({
      message: reply.ok ? success : $r('app.string.desktop_cua_perm_failed', reply.error || '—')
    });
  }

  private async changePermission(permission: DesktopCuaPrivilege): Promise<void> {
    const model = this.model;
    if (model === undefined || this.busy()) { return; }
    const request = this.grant(permission) === false;
    const result = await model.changePrivilege(permission, request, desktopAccountLocale(this.localePreference));
    this.resultToast(result, model, request ? $r('app.string.desktop_cua_perm_requested') :
      $r('app.string.desktop_cua_perm_opened'));
  }

  private async changeApplication(id: string, revoke: boolean): Promise<void> {
    const model = this.model;
    if (model === undefined || this.busy()) { return; }
    const result = await model.changeApplication(id, revoke);
    this.resultToast(result, model, revoke ? $r('app.string.desktop_cua_perm_revoked') :
      $r('app.string.desktop_cua_perm_retry_allowed'));
  }

  private windowsStatus(desktop: boolean): Resource {
    const system = this.view.system;
    if (this.view.systemError || system?.sessionLocked === undefined) { return $r('app.string.desktop_cua_perm_unknown'); }
    if (desktop) {
      return system.sessionLocked ? $r('app.string.desktop_cua_perm_locked') : $r('app.string.desktop_cua_perm_available');
    }
    return !system.sessionLocked && system.captureAvailable ? $r('app.string.desktop_cua_perm_available') :
      $r('app.string.desktop_cua_perm_unavailable');
  }

  @Builder
  private BodyText(label: ResourceStr) {
    Text(label).fontSize(Fs.COMPACT).lineHeight(18).fontColor($r('sys.color.font_secondary'))
  }

  @Builder
  private Problem(label: ResourceStr, divider: boolean) {
    // R56 R2-10：PermissionPanel.module.css:61 `.notice` gap 8。
    Row({ space: 8 }) {
      // PermissionPanel.module.css:67 `.panels .error` / :30-35 `.dangerIcon` 取 state-error-primary。
      Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
      // R56 R2-12：outline sm（Button.module.css:28-34 h28/r8 + :56-59 0.5 border-l3）。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text($r('app.string.desktop_cua_perm_retry')).fontSize(Fs.COMPACT)
      }.height(28).backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(!this.busy()).onClick((): void => { this.model?.refresh(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S).fontSize(Fs.COMPACT)
    }.width('100%').padding(16)
      // R51 F09：`.card > * + *` / `.notice` padding16，直接子块之间 0.5 settings-card-stroke。
      .border({ width: { top: divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private Configuration(defaultPreset: boolean) {
    Column({ space: 6 }) {
      Row({ space: 12 }) {
        Column({ space: 4 }) {
          Text(defaultPreset ? $r('app.string.desktop_cua_perm_default_title') :
            $r('app.string.desktop_cua_perm_persistent_title')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
          this.BodyText(defaultPreset ? $r('app.string.desktop_cua_perm_default_body') :
            $r('app.string.desktop_cua_perm_persistent_body'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        // WebUI 主按钮 button-primary-fill / label-primary-foreground（亮 #0F1115/#FFF，暗 #F9FAFB/#0F1115）；
        // 已设置态为 outline（透明底 + 0.5 描边），不再用系统 EMPHASIZED 蓝。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(defaultPreset
            ? (this.configured(true) ? $r('app.string.desktop_cua_perm_default_set') :
              $r('app.string.desktop_cua_perm_default_confirm'))
            : (this.configured(false) ? $r('app.string.desktop_cua_perm_persistent_set') :
              $r('app.string.desktop_cua_perm_persistent_confirm')))
            .fontSize(Fs.COMPACT).fontColor(this.configured(defaultPreset) ? $r('sys.color.font_secondary') :
              $r('app.color.desktop_surface_label_primary_foreground'))
        }.key(defaultPreset ? 'desktopCuaDefaultPtc' : 'desktopCuaPersistentPtc')
          .height(32).constraintSize({ minWidth: 168 })
          .backgroundColor(this.configured(defaultPreset) ? Color.Transparent : $r('app.color.desktop_action_fill'))
          // R56 R2-12：已设置态 outline md（h32/r12 + Button.module.css:56-59 0.5 border-l3）。
          .border({ width: this.configured(defaultPreset) ? 0.5 : 0, color: $r('app.color.desktop_hairline_l3') })
          .accessibilityDescription(this.statusDescription(defaultPreset))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.busy() && !this.configured(defaultPreset) &&
            this.configurationAvailable(defaultPreset) && this.configurationWritable(defaultPreset))
          .onClick((): void => { this.configure(defaultPreset); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.COMPACT)
      }.width('100%')
      if (!this.configured(defaultPreset) && (!this.configurationAvailable(defaultPreset) ||
        !this.configurationWritable(defaultPreset))) {
        Text(defaultPreset
          ? (this.configurationAvailable(true) ? $r('app.string.desktop_cua_perm_default_read_only') :
            $r('app.string.desktop_cua_perm_default_unavailable'))
          : (this.configurationAvailable(false) ? $r('app.string.desktop_cua_perm_persistent_read_only') :
            $r('app.string.desktop_cua_perm_persistent_unavailable')))
          .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
      }
      if (defaultPreset ? this.defaultError !== '' : this.persistentError !== '') {
        Text(defaultPreset ? this.defaultError : this.persistentError).fontSize(Fs.COMPACT)
          .fontColor($r('app.color.desktop_state_error_primary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).constraintSize({ minHeight: 80 })
      // R51 F09：`.permission` padding16 + min-height80（border-box），非首项 0.5 分隔。
      .border({ width: { top: defaultPreset ? 0 : 0.5 }, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private MacDescription(permission: DesktopCuaPrivilege) {
    if (!this.view.systemError && this.view.system?.launchName) {
      Row({ space: 6 }) {
        if (this.view.system?.launchIcon) {
          Image(this.view.system?.launchIcon).width(20).height(20).objectFit(ImageFit.Contain)
        }
        this.BodyText(permission === 'accessibility' ?
          $r('app.string.desktop_cua_perm_accessibility_permission', this.view.system?.launchName ?? '') :
          $r('app.string.desktop_cua_perm_screen_recording_permission', this.view.system?.launchName ?? ''))
      }
    } else {
      this.BodyText(permission === 'accessibility' ? $r('app.string.desktop_cua_perm_accessibility_use') :
        $r('app.string.desktop_cua_perm_screen_recording_use'))
    }
  }

  @Builder
  private MacPermission(permission: DesktopCuaPrivilege) {
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text(permission === 'accessibility' ? $r('app.string.desktop_cua_perm_accessibility') :
          $r('app.string.desktop_cua_perm_screen_recording')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
        this.MacDescription(permission)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      // WebUI PermissionPanel.tsx:210-212 请求钮 `variant="primary"`：button-primary-fill / label-primary-foreground；
        // 已授权/未知态为 outline（透明底 + 0.5 描边），不再用系统 EMPHASIZED 蓝。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 6 }) {
            Text(this.grant(permission) === false ? $r('app.string.desktop_cua_perm_request') :
              (this.grant(permission) === true ? $r('app.string.desktop_cua_perm_granted') :
                $r('app.string.desktop_cua_perm_unknown')))
              .fontSize(Fs.COMPACT).fontColor(this.grant(permission) === false ?
                $r('app.color.desktop_surface_label_primary_foreground') : $r('sys.color.font_primary'))
            if (this.grant(permission) !== false) {
              Image($r('app.media.dsh_account_menu_settings')).width(14).height(14)
                .accessibilityLevel('no')
            }
          }
        }.key('desktopCuaPermission-' + permission).height(32).constraintSize({ minWidth: 168 })
          .backgroundColor(this.grant(permission) === false ? $r('app.color.desktop_action_fill') : Color.Transparent)
          // R56 R2-12：已授权/未知态 outline md（h32/r12 + 0.5 border-l3）。
          .border({ width: this.grant(permission) === false ? 0 : 0.5, color: $r('app.color.desktop_hairline_l3') })
        .accessibilityDescription(this.grant(permission) === false ? $r('app.string.desktop_cua_perm_request') :
          $r('app.string.desktop_cua_perm_settings'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(!this.busy()).onClick((): void => { this.changePermission(permission); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.COMPACT)
    }.width('100%').constraintSize({ minHeight: 80 }).padding(16)
      .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l4') })
      .key('desktopCuaSystem-' + permission)
  }

  @Builder
  private StatusOnly(title: Resource, key: string, state: Resource, detail?: Resource) {
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text(title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
        if (detail !== undefined) { this.BodyText(detail); }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      this.BodyText(state)
    }.width('100%').constraintSize({ minHeight: 80 }).padding(16)
      .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l4') }).key(key)
  }

  @Builder
  private Authorizations() {
    Column({ space: 12 }) {
      // R56 R2-09：PermissionPanel.module.css:54 `.panel h3` 14/20/500。
      Text($r('app.string.desktop_cua_perm_title')).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium) // token-exempt: WebUI PermissionPanel.module.css:54 h3 line-height 20px
      // R51 F08：`.card` min-width0 / r16 / settings-card-fill / 0.5 settings-card-stroke；内距下放到各直接子项。
      Column() {
        this.Configuration(true)
        this.Configuration(false)
        if (this.view.system === undefined && this.view.providerError) {
          Text($r('app.string.desktop_cua_perm_provider_lookup_failed', this.view.providerError)).fontSize(Fs.COMPACT)
            .fontColor($r('app.color.desktop_state_error_primary')).width('100%').padding(16)
            .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l4') })
        }
        if (this.view.systemError) {
          this.Problem($r('app.string.desktop_cua_perm_query_failed', this.view.systemError), true)
        }
        if (this.view.system?.platform === 'darwin') {
          this.MacPermission('accessibility')
          this.MacPermission('screenRecording')
        } else if (this.view.system?.platform === 'windows') {
          this.StatusOnly($r('app.string.desktop_cua_perm_windows_desktop'), 'desktopCuaWindowsDesktop',
            this.windowsStatus(true), $r('app.string.desktop_cua_perm_windows_desktop_use'))
          this.StatusOnly($r('app.string.desktop_cua_perm_windows_capture'), 'desktopCuaWindowsCapture',
            this.windowsStatus(false), $r('app.string.desktop_cua_perm_screen_recording_use'))
        } else {
          this.StatusOnly($r('app.string.desktop_cua_perm_accessibility_use'), 'desktopCuaSystemUnknownInteraction',
            $r('app.string.desktop_cua_perm_unknown'))
          this.StatusOnly($r('app.string.desktop_cua_perm_screen_recording_use'), 'desktopCuaSystemUnknownCapture',
            $r('app.string.desktop_cua_perm_unknown'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start).borderRadius(Radius.L)
        .backgroundColor($r('app.color.desktop_surface_layer2'))
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      if (this.view.system?.platform === 'windows') {
        this.BodyText($r('app.string.desktop_cua_perm_windows_instructions'))
        this.BodyText(this.view.system.elevated ? $r('app.string.desktop_cua_perm_elevated') :
          $r('app.string.desktop_cua_perm_standard_privileges'))
      } else if (this.view.system?.platform === 'darwin') {
        this.BodyText($r('app.string.desktop_cua_perm_permission_hint'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Application(row: DesktopCuaGrant, allowed: boolean, isLast: boolean) {
    Row({ space: 12 }) {
      Row({ space: 8 }) {
        if (this.view.icons.has(row.path)) {
          Image(this.view.icons.get(row.path)).width(32).height(32).objectFit(ImageFit.Contain)
            .accessibilityLevel('no')
        } else { Blank().width(32).height(32); }
        Text(row.name).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).accessibilityDescription(row.path)
      }.layoutWeight(1)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text(allowed ? $r('app.string.desktop_cua_perm_revoke') : $r('app.string.desktop_cua_perm_retry_approval'))
          .fontSize(Fs.COMPACT)
      }.height(28).backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .key((allowed ? 'desktopCuaRevoke-' : 'desktopCuaRetryApproval-') + row.id)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(!this.busy() && (!allowed || this.view.applications?.persistentAvailable === true))
        .onClick((): void => { this.changeApplication(row.id, allowed); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S).fontSize(Fs.COMPACT)
    }.width('100%').padding({ top: 12, bottom: isLast ? 0 : 12 }).key((allowed ? 'desktopCuaAllowed-' : 'desktopCuaBlocked-') + row.id)
  }

  private applicationList(allowed: boolean): DesktopCuaGrant[] {
    return (allowed ? this.view.applications?.allowed : this.view.applications?.blocked) ?? [];
  }

  @Builder
  private ApplicationGroup(allowed: boolean, divider: boolean) {
    Column({ space: 4 }) {
      // R56 R2-09：PermissionPanel.module.css:55 `.panel h4` 13/500 label-secondary。
      Text(allowed ? $r('app.string.desktop_cua_perm_allowed_apps') : $r('app.string.desktop_cua_perm_blocked_apps'))
        .fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_secondary'))
      ForEach(this.applicationList(allowed),
        (row: DesktopCuaGrant, index: number): void => {
          this.Application(row, allowed, index === this.applicationList(allowed).length - 1);
        },
        (row: DesktopCuaGrant): string => row.id)
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16)
      // R51 F09：`.group` padding16 / gap4；分组本身是 `.card` 直接子块，非首项加 0.5 分隔。
      .border({ width: { top: divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private EmptyState(divider: boolean) {
    Column() {
      this.BodyText($r('app.string.desktop_cua_perm_no_apps'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16)
      .border({ width: { top: divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private Applications() {
    Column({ space: 12 }) {
      // R56 R2-09：PermissionPanel.module.css:54 `.panel h3` 14/20/500。
      Text($r('app.string.desktop_cua_perm_applications_title')).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium) // token-exempt: WebUI PermissionPanel.module.css:54 h3 line-height 20px
      // R51 F08：同 Authorizations 卡壳；应用分组的 allowed/blocked 之间由子块 top 分隔线取代旧 Divider。
      Column() {
        if (this.view.applicationsError) {
          this.Problem($r('app.string.desktop_cua_perm_applications_failed', this.view.applicationsError), false)
        }
        if (this.view.iconsError) {
          this.Problem($r('app.string.desktop_cua_perm_icons_failed', this.view.iconsError), this.view.applicationsError !== '');
        }
        if (this.view.applications !== undefined) {
          if (this.view.applications.allowed.length === 0 && this.view.applications.blocked.length === 0) {
            this.EmptyState(this.view.applicationsError !== '' || this.view.iconsError !== '')
          } else {
            if (this.view.applications.allowed.length > 0) {
              this.ApplicationGroup(true, this.view.applicationsError !== '' || this.view.iconsError !== '')
            }
            if (this.view.applications.blocked.length > 0) {
              this.ApplicationGroup(false, this.view.applicationsError !== '' || this.view.iconsError !== '' ||
                this.view.applications.allowed.length > 0)
            }
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).borderRadius(Radius.L)
        .backgroundColor($r('app.color.desktop_surface_layer2'))
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    if (this.bundleEnabled && this.view.supported) {
      Column({ space: 32 }) {
        Column({ space: 6 }) {
          this.BodyText($r('app.string.desktop_cua_perm_preview_notice'))
          if (this.view.windowsProvider) {
            this.BodyText($r('app.string.desktop_cua_perm_windows_helper_build'))
            this.BodyText($r('app.string.desktop_cua_perm_windows_helper_path'))
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
        this.Authorizations()
        this.Applications()
      }.width('100%').alignItems(HorizontalAlign.Start).key('desktopCuaPermissionSettings')
    }
  }
}
