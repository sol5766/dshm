import { common } from '@kit.AbilityKit';
import { LengthMetrics } from '@kit.ArkUI';
import {
  CLOUD_ACTION_DISABLE, CLOUD_ACTION_ENABLE, CLOUD_ACTION_LOGIN, CLOUD_ACTION_PULL, CLOUD_ACTION_RESTORE,
  CLOUD_ACTION_SIGNOUT, CLOUD_ACTION_UPLOAD, KindStat, TaskProgress, decideCloudAction, dialogMaterial, initialProgress,
  progressRatio, controlMaterial
} from 'platform';
import { DesktopCloudSyncActivity, DesktopCloudSyncOverview, DesktopCloudSyncPort, DesktopCloudPlugin,
  createDesktopCloudSyncPort } from './DesktopCloudSyncPort';
import { DesktopCloudSyncRestore } from './DesktopCloudSyncRestore';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';

const SIGN_IN_FOCUS_ID: string = 'desktopCloudSignIn';

function bytesText(bytes: number): string {
  if (bytes < 1024) { return bytes.toString() + ' B'; }
  if (bytes < 1048576) { return (bytes / 1024).toFixed(1) + ' KB'; }
  if (bytes < 1073741824) { return (bytes / 1048576).toFixed(1) + ' MB'; }
  return (bytes / 1073741824).toFixed(2) + ' GB';
}

function taskTitle(task: string): Resource {
  switch (task) {
    case 'upload': return $r('app.string.desktop_cloud_progress_upload');
    case 'pull': return $r('app.string.desktop_cloud_progress_pull');
    case 'import': return $r('app.string.desktop_cloud_progress_import');
    case 'plugins': return $r('app.string.desktop_cloud_progress_plugins');
    default: return $r('app.string.desktop_cloud_progress');
  }
}

function stageTitle(stage: string): ResourceStr {
  switch (stage) {
    case 'scan': return $r('app.string.desktop_cloud_stage_scan');
    case 'stage_file': return $r('app.string.desktop_cloud_stage_file');
    case 'write_db': return $r('app.string.desktop_cloud_stage_db');
    case 'cloud_sync': return $r('app.string.desktop_cloud_stage_sync');
    case 'verify': return $r('app.string.desktop_cloud_stage_verify');
    case 'discover': return $r('app.string.desktop_cloud_stage_discover');
    case 'fetch_meta': return $r('app.string.desktop_cloud_stage_meta');
    case 'fetch_asset': return $r('app.string.desktop_cloud_stage_asset');
    case 'ready': return $r('app.string.desktop_cloud_stage_ready');
    case 'map_workspace': return $r('app.string.desktop_cloud_stage_map');
    case 'stage': return $r('app.string.desktop_cloud_stage_staging');
    case 'commit': return $r('app.string.desktop_cloud_stage_commit');
    case 'verify_usable': return $r('app.string.desktop_cloud_stage_usable');
    case 'done': return $r('app.string.desktop_cloud_stage_done');
    default: return stage;
  }
}

@Component
export struct DesktopCloudSyncSettings {
  @StorageProp('dshDesktopVoiceForeground') @Watch('syncPolling') private foreground: boolean = true;
  @State private view?: DesktopCloudSyncOverview = undefined;
  @State private progress: TaskProgress = initialProgress('upload');
  @State private busy: boolean = false;
  @State private loginBusy: boolean = false;
  @State private signInHovered: boolean = false;
  @State private running: boolean = false;
  @State @Watch('noticeChanged') private notice: ResourceStr = '';
  @State private noticeError: boolean = false;
  private lastNoticeKey: string = '';
  private port?: DesktopCloudSyncPort;
  private alive: boolean = false;
  private visible: boolean = false;
  private statsInFlight: boolean = false;
  private loginPrompt: boolean = false;
  private loginPromptSeq: number = 0;
  private loginFocusTimer: number = -1;
  private timer: number = -1;
  private observedGeneration: number = -1;
  private restoreDialogId: number = -1;
  private restoreOpening: boolean = false;
  private viewWidth: number = 400;

  aboutToAppear(): void {
    this.alive = true;
    const context = this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
    this.port = context === undefined ? undefined : createDesktopCloudSyncPort(context);
    this.load();
  }

  aboutToDisappear(): void {
    this.alive = false;
    clearTimeout(this.loginFocusTimer);
    this.syncPolling();
    this.closeRestore();
  }

  private load(): void {
    const port = this.port;
    if (!this.alive || port === undefined) { return; }
    this.observedGeneration = port.generation();
    this.view = port.overview();
    this.updateActivity(port.activity());
    this.syncPolling();
    if (!this.view.signedIn || this.statsInFlight) { return; }
    this.statsInFlight = true;
    const generation = port.generation();
    port.refreshStats().then((): void => {
      if (this.alive && port.generation() === generation) { this.view = port.overview(); }
    }).catch((): void => {}).finally((): void => {
      this.statsInFlight = false;
    });
  }

  private updateActivity(activity: DesktopCloudSyncActivity): void {
    this.running = activity.running;
    if (activity.running) {
      const p = activity.progress;
      // Some engine phases update the same object in place. The view owns a snapshot.
      this.progress = {
        task: p.task, stage: p.stage, total: p.total, succeeded: p.succeeded, failed: p.failed, skipped: p.skipped,
        currentUnitId: p.currentUnitId, note: p.note, preparedBytes: p.preparedBytes, finished: p.finished
      };
    }
  }

  private syncPolling(): void {
    if (!this.alive || !this.visible || !this.foreground || this.port === undefined) {
      if (this.timer >= 0) { clearInterval(this.timer); this.timer = -1; }
      return;
    }
    if (this.timer >= 0) { return; }
    this.timer = setInterval((): void => { this.tick(); }, 1500);
    this.tick();
  }

  private tick(): void {
    const port = this.port;
    if (port === undefined) { return; }
    if (port.generation() !== this.observedGeneration) { this.load(); return; }
    if (this.view?.signedIn !== true) { return; }
    const activity = port.activity();
    const finished = this.running && !activity.running;
    this.updateActivity(activity);
    if (finished) { this.load(); }
  }

  private noticeKey(value: ResourceStr): string {
    if (typeof value === 'string') { return 's:' + value; }
    const params = value.params === undefined ? '' : JSON.stringify(value.params);
    return 'r:' + String(value.id) + '|' + params;
  }

  /** notice（含 noticeError 操作失败）变化时单次动态播报（SDK 无 live region）。 */
  private noticeChanged(): void {
    if (this.notice === '') { this.lastNoticeKey = ''; return; }
    const key = this.noticeKey(this.notice);
    if (key === this.lastNoticeKey) { return; }
    this.lastNoticeKey = key;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof this.notice === 'string') { event.textAnnouncedForAccessibility = this.notice; }
      else { event.textResourceAnnouncedForAccessibility = this.notice; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private showNotice(value: ResourceStr, error: boolean = false): void {
    if (!this.alive) { return; }
    const key = this.noticeKey(value) + (error ? '!error' : '');
    const repeated = key === this.lastNoticeKey;
    this.notice = value;
    this.noticeError = error;
    // 同文案连续出现（如重复失败）也要重新播报：清去重标记后重播。
    if (repeated) { this.lastNoticeKey = ''; this.noticeChanged(); }
  }

  private allows(action: string, port: DesktopCloudSyncPort): boolean {
    const state = port.overview();
    const decision = decideCloudAction(action, {
      signedIn: state.signedIn, enabled: state.enabled, running: port.activity().running
    });
    if (!decision.ok) { this.showNotice(decision.message, true); }
    return decision.ok;
  }

  private confirmLogin(): void {
    if (!this.alive || this.loginBusy || this.loginPrompt || this.port === undefined ||
      !this.allows(CLOUD_ACTION_LOGIN, this.port)) { return; }
    const port = this.port;
    const seq = ++this.loginPromptSeq;
    this.loginPrompt = true;
    let accepted = false;
    clearTimeout(this.loginFocusTimer);
    try {
      this.getUIContext().showAlertDialog({
        title: $r('app.string.desktop_cloud_login'),
        message: $r('app.string.desktop_cloud_login_confirm'),
        autoCancel: true, systemMaterial: dialogMaterial(),
        primaryButton: { value: $r('app.string.desktop_cloud_cancel'), action: (): void => {} },
        secondaryButton: {
          value: $r('app.string.desktop_cloud_login_submit'),
          action: (): void => { accepted = true; this.signIn(); }
        },
        onDidDisappear: (): void => {
          if (seq !== this.loginPromptSeq) { return; }
          this.loginPrompt = false;
          if (!accepted) { this.restoreSignInFocus(port, seq); }
        }
      });
    } catch (_) {
      if (seq === this.loginPromptSeq) { this.loginPrompt = false; }
      this.showNotice($r('app.string.desktop_cloud_open_failed'), true);
    }
  }

  /** A cancelled consent left the overlay: put focus back on the trigger, never on system authorization. */
  private restoreSignInFocus(port: DesktopCloudSyncPort, seq: number): void {
    clearTimeout(this.loginFocusTimer);
    this.loginFocusTimer = setTimeout((): void => {
      this.loginFocusTimer = -1;
      if (!this.alive || !this.visible || !this.foreground || this.port !== port ||
        seq !== this.loginPromptSeq || this.loginPrompt ||
        this.loginBusy || this.view === undefined || this.view.signedIn) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(SIGN_IN_FOCUS_ID);
      } catch (_) {}
    }, 30);
  }

  private async signIn(): Promise<void> {
    const port = this.port;
    if (!this.alive || this.loginBusy || port === undefined) { return; }
    this.loginBusy = true;
    this.notice = '';
    try {
      const result = await port.signIn((): void => {
        if (this.alive) { this.view = port.overview(); }
      });
      if (result.kind === 'success') { this.showNotice($r('app.string.desktop_cloud_login_done')); }
      if (result.kind === 'error') { this.showNotice(result.reason || $r('app.string.desktop_cloud_login_failed'), true); }
    } catch (_) {
      this.showNotice($r('app.string.desktop_cloud_login_failed'), true);
    } finally {
      if (this.alive) { this.loginBusy = false; this.load(); }
    }
  }

  private signOut(): void {
    const port = this.port;
    if (!this.alive || port === undefined || !this.allows(CLOUD_ACTION_SIGNOUT, port)) { return; }
    port.signOut();
    this.showNotice($r('app.string.desktop_cloud_signout_done'));
    this.load();
  }

  private async setEnabled(on: boolean): Promise<void> {
    const port = this.port;
    if (!this.alive || this.busy || this.running || port === undefined || on === this.view?.enabled ||
      !this.allows(on ? CLOUD_ACTION_ENABLE : CLOUD_ACTION_DISABLE, port)) { return; }
    this.busy = true;
    try {
      const message = await port.setEnabled(on);
      if (message) { this.showNotice(message, true); }
      else {
        this.showNotice(on ? $r('app.string.desktop_cloud_enabled') : $r('app.string.desktop_cloud_disabled'));
      }
    } catch (_) {
      this.showNotice($r('app.string.desktop_cloud_action_failed'), true);
    } finally {
      if (this.alive) { this.busy = false; this.load(); }
    }
  }

  private async sync(upload: boolean): Promise<void> {
    const port = this.port;
    if (!this.alive || this.busy || port === undefined ||
      !this.allows(upload ? CLOUD_ACTION_UPLOAD : CLOUD_ACTION_PULL, port)) { return; }
    const generation = port.generation();
    this.busy = true;
    this.showNotice(upload ? $r('app.string.desktop_cloud_upload_started') : $r('app.string.desktop_cloud_pull_started'));
    try {
      const result = upload ? port.upload() : port.pull();
      this.tick();
      const message = await result;
      if (generation === port.generation()) {
        if (message) { this.showNotice(message, true); }
        else {
          this.showNotice(upload ? $r('app.string.desktop_cloud_upload_done') : $r('app.string.desktop_cloud_pull_done'));
        }
      }
    } catch (_) {
      if (generation === port.generation()) { this.showNotice($r('app.string.desktop_cloud_action_failed'), true); }
    } finally {
      if (this.alive) { this.busy = false; this.load(); }
    }
  }

  @Builder
  private RestoreContents(port: DesktopCloudSyncPort) {
    DesktopCloudSyncRestore({ port: port, onClose: (): void => { this.closeRestore(); } })
  }

  private async openRestore(): Promise<void> {
    const port = this.port;
    if (!this.alive || this.restoreOpening || this.restoreDialogId >= 0 || port === undefined ||
      !this.allows(CLOUD_ACTION_RESTORE, port)) { return; }
    this.restoreOpening = true;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.RestoreContents(port); },
        alignment: DialogAlignment.Center,
        width: Math.max(180, Math.min(540, this.viewWidth + 24)),
        height: '70%',
        isModal: true, autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL,
        systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => { this.restoreDialogId = -1; this.load(); }
      });
      if (this.alive) { this.restoreDialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      this.showNotice($r('app.string.desktop_cloud_open_failed'), true);
    } finally {
      this.restoreOpening = false;
    }
  }

  private closeRestore(): void {
    if (this.restoreDialogId >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.restoreDialogId);
    }
  }

  private unitText(kind: string, empty: ResourceStr): ResourceStr {
    const unit = this.view?.units.find((row: KindStat): boolean => row.kind === kind);
    if (unit === undefined) { return empty; }
    return unit.count > 0 ? $r('app.string.desktop_cloud_synced_count', unit.count, bytesText(unit.bytes)) :
      $r('app.string.desktop_cloud_unsynced');
  }

  private pluginText(): ResourceStr {
    const state = this.view;
    if (state === undefined || state.pluginCount === 0) { return $r('app.string.desktop_cloud_no_plugins'); }
    const names = state.plugins.map((plugin: DesktopCloudPlugin): string => plugin.name).join(' · ');
    return state.pluginCount > state.plugins.length ?
      $r('app.string.desktop_cloud_plugin_more', names, state.pluginCount - state.plugins.length) : names;
  }

  @Builder
  private Heading(title: ResourceStr) {
    Text(title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
  }

  @Builder
  private Fact(title: ResourceStr, hint: ResourceStr, value: ResourceStr = '', color: ResourceColor = $r('sys.color.font_secondary')) {
    Row({ space: 16 }) {
      Column({ space: 2 }) {
        Text(title).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
        if (hint !== '') { Text(hint).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary')) }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (value !== '') { Text(value).fontSize(Fs.SECONDARY).fontColor(color) }
    }.width('100%').constraintSize({ minHeight: 44 }).padding({ top: 4, bottom: 4 })
  }

  @Builder
  private Scopes() {
    Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(12), cross: LengthMetrics.vp(6) } }) {
      Text($r('app.string.desktop_cloud_scope_sessions')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_cloud_scope_skills')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_cloud_scope_plugins')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_cloud_scope_runtime')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
      Text($r('app.string.desktop_cloud_scope_secrets')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
      Text($r('app.string.desktop_cloud_scope_paths')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }.width('100%')
  }

  @Builder
  private Account() {
    this.Heading($r('app.string.desktop_cloud_account'))
    if (this.view?.signedIn === true) {
      this.Fact(this.view?.displayName ?? '',
        $r('app.string.desktop_cloud_account_label', this.view?.accountLabel ?? ''),
        this.view?.cloudBadge ?? '', this.view?.cloudOk ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_warn_label'))
      Button($r('app.string.desktop_cloud_signout'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopCloudSignOut').fontSize(Fs.COMPACT).height(32).focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.signOut(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    } else {
      this.Fact($r('app.string.desktop_cloud_signed_out'), $r('app.string.desktop_cloud_signed_out_hint'))
      Button(this.loginBusy ? $r('app.string.desktop_cloud_signing_in') : $r('app.string.desktop_cloud_login'),
        { type: ButtonType.Normal })
        .key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID).fontSize(Fs.COMPACT).height(34).enabled(!this.loginBusy)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.confirmLogin(); })
        // WebUI Button.module.css:36-44 primary：label-primary 底（desktop_action_fill）、反色字、hover primary-hover。
        .backgroundColor(this.signInHovered && !this.loginBusy ?
          $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .borderRadius(Radius.M).opacity(this.loginBusy ? 0.4 : 1)
        .onHover((hovered: boolean): void => { this.signInHovered = hovered; })
        .hoverEffect(HoverEffect.None)
    }
  }

  @Builder
  private Progress() {
    Column({ space: 6 }) {
      this.Fact(taskTitle(this.progress.task), this.progress.note, stageTitle(this.progress.stage))
      Progress({ value: progressRatio(this.progress) * 100, total: 100, type: ProgressType.Linear })
        .width('100%').color(this.progress.failed > 0 ? $r('app.color.desktop_state_warn_primary') : $r('app.color.desktop_state_success_primary'))
      Text($r('app.string.desktop_cloud_progress_counts', this.progress.succeeded, this.progress.failed,
        this.progress.skipped, this.progress.succeeded + this.progress.failed + this.progress.skipped,
        this.progress.total)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }.key('desktopCloudProgress').width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Actions() {
    this.Heading($r('app.string.desktop_cloud_sync_section'))
    this.Fact($r('app.string.desktop_cloud_enable'), this.view?.enabled ? $r('app.string.desktop_cloud_enable_hint') :
      $r('app.string.desktop_cloud_disable_hint'), this.view?.enabled ? $r('app.string.desktop_cloud_enabled') :
      $r('app.string.desktop_cloud_disabled'), this.view?.enabled ? $r('app.color.desktop_state_success_primary') : $r('sys.color.font_secondary'))
    Toggle({ type: ToggleType.Switch, isOn: this.view?.enabled === true }).systemMaterial(controlMaterial()).key('desktopCloudToggle')
      .accessibilityText($r('app.string.desktop_cloud_enable'))
      .accessibilityDescription(this.view?.enabled ? $r('app.string.desktop_cloud_enable_hint') :
        $r('app.string.desktop_cloud_disable_hint'))
      .enabled(!this.busy && !this.running)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .onChange((on: boolean): void => { this.setEnabled(on); })
    this.Fact($r('app.string.desktop_cloud_service'), this.view?.cloudText ?? '', this.view?.cloudBadge ?? '',
      this.view?.cloudOk ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_warn_label'))
    Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(6) } }) {
      Button(this.running ? $r('app.string.desktop_cloud_working') : $r('app.string.desktop_cloud_upload'),
        { type: ButtonType.Normal })
        .key('desktopCloudUpload').fontSize(Fs.COMPACT).height(34).enabled(!this.busy && !this.running && this.view?.enabled === true)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.sync(true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      Button(this.running ? $r('app.string.desktop_cloud_working') : $r('app.string.desktop_cloud_pull'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopCloudPull').fontSize(Fs.COMPACT).height(34).enabled(!this.busy && !this.running)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.sync(false); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    }.width('100%')
    Text(this.view?.lastSyncText ? $r('app.string.desktop_cloud_last_sync', this.view?.lastSyncText ?? '') :
      $r('app.string.desktop_cloud_never_synced')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    if (this.running && (this.progress.stage || this.progress.note)) { this.Progress() }
  }

  @Builder
  private Contents() {
    this.Heading($r('app.string.desktop_cloud_contents'))
    this.Fact($r('app.string.desktop_cloud_sessions'), this.unitText('session', $r('app.string.desktop_cloud_sessions_hint')),
      (this.view?.pendingSessions ?? 0) > 0 ? $r('app.string.desktop_cloud_pending', this.view?.pendingSessions ?? 0,
        bytesText(this.view?.pendingBytes ?? 0)) : '—')
    this.Fact($r('app.string.desktop_cloud_skills'), this.unitText('skill', $r('app.string.desktop_cloud_skills_hint')))
    this.Fact($r('app.string.desktop_cloud_plugins'), this.pluginText(),
      this.unitText('plugin_manifest', (this.view?.pluginCount ?? 0) > 0 ?
        $r('app.string.desktop_cloud_plugin_count', this.view?.pluginCount ?? 0) : $r('app.string.desktop_cloud_no_plugins')))
    Button($r('app.string.desktop_cloud_restore'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .key('desktopCloudRestore').height(32).fontSize(Fs.COMPACT).focusOnTouch(false).focusBox(desktopFocusBox())
      .onClick((): void => { this.openRestore(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    this.Scopes()
  }

  build() {
    Column({ space: 9 }) {
      if (this.view === undefined) {
        Text($r('app.string.desktop_cloud_not_ready')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))
      } else {
        if (this.notice !== '') {
          Text(this.notice).key('desktopCloudNotice').fontSize(Fs.COMPACT).width('100%').padding(8).borderRadius(Radius.S)
            .fontColor(this.noticeError ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
            .backgroundColor($r('app.color.workspace_panel'))
            .accessibilityDescription(this.noticeError ?
              this.getUIContext().getHostContext()?.resourceManager
                .getStringSync($r('app.string.desktop_cloud_action_failed').id) ?? '' : '')
        }
        this.Account()
        Divider().color($r('app.color.workspace_border')).margin({ top: 8, bottom: 8 })
        if (this.view.signedIn) {
          this.Actions()
          Divider().color($r('app.color.workspace_border')).margin({ top: 8, bottom: 8 })
          this.Contents()
        } else {
          this.Heading($r('app.string.desktop_cloud_scope_intro'))
          this.Scopes()
        }
      }
    }.key('desktopCloudSync').width('100%').alignItems(HorizontalAlign.Start)
      .onAreaChange((_: Area, next: Area): void => {
        const width = Number(next.width);
        if (Number.isFinite(width) && width > 0) { this.viewWidth = width; }
      })
      .onVisibleAreaChange([0], (visible: boolean): void => { this.visible = visible; this.syncPolling(); })
  }
}
