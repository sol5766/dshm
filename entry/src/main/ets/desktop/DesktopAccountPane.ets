import { LengthMetrics } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { getNumber, getRecord, getString } from 'connection';
import { copyText, openExternalUrl } from 'platform';
import { desktopAccountLocale, desktopAccountMetadata } from './DesktopAccountClient';
import { desktopAccountAuthorizeLink, desktopAccountCallbackAllowed } from './DesktopAccountAuthorization';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopLoadingOutline } from './DesktopLoadingOutline';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

const FALLBACK_DELAY_MS: number = 600;
const POLL_INTERVAL_MS: number = 2000;

export type DesktopAccountSignOutImpact = 'idle' | 'running' | 'unknown';

export async function readDesktopAccountSignOutImpact(host: DesktopHostActions): Promise<DesktopAccountSignOutImpact> {
  try {
    const result = await host.call('account/hasRunningAccountTasks');
    if (result.ok && typeof result.value === 'boolean') { return result.value === true ? 'running' : 'idle'; }
  } catch (_) {}
  return 'unknown';
}

@Component
export struct DesktopAccountPane {
  host?: DesktopHostActions;
  @Prop signOutMode: boolean = false;
  @Prop initialSignOutImpact: DesktopAccountSignOutImpact | '' = '';
  @Prop callbackOrigin: string = '';
  @Prop appearance: string = 'system';
  @Prop localePreference: string = 'system';
  @Prop @Watch('dismissRequested') dismissRequest: number = 0;
  onClose: () => void = (): void => {};
  onAddKey: () => void = (): void => {};
  onState: (state: Object) => void = (_state: Object): void => {};

  @State @Watch('feedbackChanged') private status: string = '';
  @State @Watch('feedbackChanged') private phase: string = '';
  @State private attemptId: string = '';
  @State private authorize: string = '';
  @State private expiresAt: number = 0;
  @State private errorCode: string = '';
  @State private busy: boolean = false;
  @State @Watch('feedbackChanged') private failure: string = '';
  @State private localSignInFailed: boolean = false;
  @State private fallbackFailed: boolean = false;
  @State private browserFailure: boolean = false;
  @State private copyResult: string = '';
  @State private authorizationAvailable: boolean = false;
  @State private signOutImpact: DesktopAccountSignOutImpact | '' = '';
  @State @Watch('feedbackChanged') private signOutFailed: boolean = false;
  @State @Watch('feedbackChanged') private stateReadFailed: boolean = false;
  @State @Watch('feedbackChanged') private retryingState: boolean = false;
  @State private outlinedHovered: string = '';
  @State private retryStateHovered: boolean = false;
  @State private confirmSignOutHovered: boolean = false;
  @State private signInHovered: boolean = false;

  private signOutImpactChecking: boolean = false;
  private escapeHeld: boolean = false;
  private active: boolean = false;
  private successClosed: boolean = false;
  private actionStarted: boolean = false;
  private stateRevision: number = 0;
  private accountRevision: number = 0;
  private watchRevision: number = 0;
  private watchReady: boolean = false;
  private watchEnds: number = 0;
  private polling: boolean = false;
  private retryPending: boolean = false;
  private stateReadRequest: number = 0;
  private launchedAttempt: string = '';
  private launchAttempt: string = '';
  private pollTimer: number = -1;
  private copyTimer: number = -1;
  private authorizationTimer: number = -1;
  private copyRequest: number = 0;
  private browserRequest: number = 0;
  private stopWatch?: () => void;
  private lastFeedback: string = '';

  /** 登录/退出失败、等待态单次动态播报（SDK 无 live region，用官方 announce 事件）。 */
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

  private announceFeedback(key: string, message: ResourceStr): void {
    if (key === this.lastFeedback) { return; }
    this.lastFeedback = key;
    this.announce(message);
  }

  private feedbackChanged(): void {
    if (this.failure) { this.announceFeedback('failure:' + this.failure, this.failure); return; }
    if (this.signOutFailed) {
      this.announceFeedback('signout', $r('app.string.desktop_account_sign_out_failed'));
      return;
    }
    if (this.stateUnconfirmed()) {
      this.announceFeedback(this.retryingState ? 'state-retry' : 'state-failed',
        this.retryingState ? $r('app.string.desktop_account_settings_loading') :
          $r('app.string.desktop_account_sign_out_failed'));
      return;
    }
    if (this.phase === 'failed') {
      this.announceFeedback('phase-failed', $r('app.string.desktop_account_login_failed'));
      return;
    }
    if (this.phase === 'expired') {
      this.announceFeedback('phase-expired', $r('app.string.desktop_account_login_expired'));
      return;
    }
    if (this.waitingForSignIn()) {
      this.announceFeedback('waiting', $r('app.string.desktop_account_login_waiting'));
      return;
    }
    if (this.status.length === 0 && !this.signOutMode) {
      this.announceFeedback('loading', $r('app.string.desktop_account_settings_loading'));
      return;
    }
    this.lastFeedback = '';
  }

  aboutToAppear(): void {
    this.active = true;
    if (this.signOutMode) { this.signOutImpact = this.initialSignOutImpact; }
    // 首屏 status 仍为空时不会触发 @Watch：挂载即检查一次，让「加载中」初始态也被播报
    //（WebUI AccountSection.tsx:153-156,180 role="status" 首帧即输出 loading）。
    this.feedbackChanged();
    this.connectWatch();
    this.schedulePoll(FALLBACK_DELAY_MS);
  }

  aboutToDisappear(): void {
    this.active = false;
    this.stateReadRequest++;
    this.retryingState = false;
    this.retryPending = false;
    this.watchRevision++;
    this.stopWatch?.();
    this.stopWatch = undefined;
    clearTimeout(this.pollTimer);
    clearTimeout(this.authorizationTimer);
    this.invalidateAuthorizationFeedback();
    this.authorizationAvailable = false;
    this.lastFeedback = '';
  }

  private dismissRequested(): void { if (this.active) { this.dismiss(); } }

  private connectWatch(): void {
    const host = this.host;
    if (!this.active || host === undefined || this.stopWatch !== undefined) { return; }
    const revision = ++this.watchRevision;
    const ended = (): void => {
      if (!this.active || revision !== this.watchRevision) { return; }
      this.watchRevision++;
      this.stopWatch = undefined;
      this.watchReady = false;
      // A composite host can end the watch immediately on every attach; the first
      // termination still falls back at once, later ones wait a full poll interval
      // so the ended callback cannot spin a zero-delay loop with poll's reattach.
      this.watchEnds++;
      this.schedulePoll(this.watchEnds > 1 ? POLL_INTERVAL_MS : 0);
    };
    this.stopWatch = host.watch('account/watch', {}, {
      onItem: (frame: Object): void => {
        if (!this.active || revision !== this.watchRevision) { return; }
        const state = getRecord(frame, 'state');
        if (state === undefined) { return; }
        this.watchReady = true;
        this.watchEnds = 0;
        clearTimeout(this.pollTimer);
        this.accept(state, getString(frame, 'type') === 'credentials-changed');
      },
      onError: ended,
      onEnd: ended
    });
  }

  private schedulePoll(delay: number = POLL_INTERVAL_MS): void {
    clearTimeout(this.pollTimer);
    if (this.active && !this.watchReady && !this.retryingState && this.host !== undefined) {
      this.pollTimer = setTimeout((): void => { this.poll(); }, delay);
    }
  }

  private async poll(): Promise<void> {
    const host = this.host;
    if (!this.active || this.watchReady || host === undefined) { return; }
    if (this.polling || this.busy || this.retryingState) { this.schedulePoll(); return; }
    this.connectWatch();
    const revision = this.stateRevision;
    this.polling = true;
    const result = await host.call('account/getState').catch((): undefined => undefined);
    this.polling = false;
    const pendingRetry = this.retryPending;
    this.retryPending = false;
    if (pendingRetry) {
      // A retry clicked while this poll was in flight runs once, on this result.
      if (this.active && host === this.host) { this.retryState(); }
      return;
    }
    if (!this.active || this.watchReady || host !== this.host) { return; }
    if (revision === this.stateRevision && !this.busy && !this.retryingState) {
      if (result?.ok === true) {
        this.accept(result.value);
        // accept ignores an unusable value, so a successful read that still leaves no
        // state must surface the retry path instead of silently staying unconfirmed.
        // A previously confirmed state keeps its current behavior on a transient bad read.
        if (this.signOutMode && this.status.length === 0) { this.stateReadFailed = true; }
      } else if (this.signOutMode) { this.stateReadFailed = true; }
      else { this.fallbackFailed = true; }
    }
    this.schedulePoll();
  }

  private async retryState(): Promise<void> {
    const host = this.host;
    if (!this.active || host === undefined || this.retryingState || this.busy || this.status.length > 0) { return; }
    if (this.polling) {
      // Defer to the in-flight poll so the retry never reads in parallel with it.
      this.retryPending = true;
      return;
    }
    this.retryPending = false;
    clearTimeout(this.pollTimer);
    const revision = this.stateRevision;
    const request = ++this.stateReadRequest;
    this.retryingState = true;
    const result = await host.call('account/getState').catch((): undefined => undefined);
    // Drop a stale result before it touches state: unmount owns the flag itself,
    // a newer request owns it next, and a rebound host must not inherit this one.
    if (!this.active || request !== this.stateReadRequest) { return; }
    if (host !== this.host) {
      this.retryingState = false;
      this.schedulePoll();
      return;
    }
    this.retryingState = false;
    if (revision === this.stateRevision && !this.busy) {
      if (result?.ok === true) {
        this.accept(result.value);
        if (this.status.length === 0) { this.stateReadFailed = true; }
      } else { this.stateReadFailed = true; }
    }
    this.schedulePoll(0);
  }

  private accept(value?: Object, credentialsChanged: boolean = false): void {
    const status = getString(value, 'status');
    if (value === undefined || (status !== 'signed-out' && status !== 'credential-stored')) { return; }
    const previous = this.status;
    this.stateRevision++;
    this.status = status;
    this.fallbackFailed = false;
    this.stateReadFailed = false;
    const attempt = getRecord(value, 'attempt');
    const nextId = getString(attempt, 'id') ?? '';
    const nextUrl = getString(attempt, 'authorizeUrl') ?? '';
    if (this.attemptId !== nextId || this.authorize !== nextUrl) {
      this.invalidateAuthorizationFeedback();
    }
    this.attemptId = nextId;
    this.authorize = nextUrl;
    this.phase = getString(attempt, 'phase') ?? '';
    this.expiresAt = getNumber(attempt, 'expiresAt') ?? 0;
    this.errorCode = getString(attempt, 'errorCode') ?? '';
    this.refreshAuthorizationAvailability();
    if (!previous || credentialsChanged) { this.failure = ''; }
    this.onState(value);
    if (credentialsChanged || previous !== status) {
      this.accountRevision++;
      if (credentialsChanged || previous.length > 0) {
        this.signOutImpact = '';
        this.signOutFailed = false;
      }
    }
    if (this.signOutMode !== (status === 'credential-stored')) {
      this.finish();
      return;
    }
    if (this.signOutMode) {
      if (!this.signOutImpact) { this.prepareSignOut(); }
    } else {
      if (!this.actionStarted) {
        this.actionStarted = true;
        this.signIn(true);
      }
      this.openOwnedAttempt();
    }
  }

  private finish(): void {
    if (this.successClosed) { return; }
    this.successClosed = true;
    this.launchAttempt = '';
    this.onClose();
  }

  private clientMetadata(): Record<string, Object> {
    return desktopAccountMetadata(desktopAccountLocale(this.localePreference));
  }

  private activeAttempt(): boolean {
    return this.phase === 'initializing' || this.phase === 'waiting-browser' ||
      this.phase === 'exchanging' || this.phase === 'committing';
  }

  private darkScheme(): boolean {
    const system = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
      resourceManager.ColorMode.DARK;
    return this.appearance === 'dark' || (this.appearance === 'system' && system);
  }

  private currentLink(): string {
    if (this.phase !== 'waiting-browser' || (this.expiresAt > 0 && Date.now() >= this.expiresAt)) { return ''; }
    return desktopAccountAuthorizeLink(this.authorize, this.darkScheme());
  }

  private invalidateAuthorizationFeedback(): void {
    this.copyRequest++;
    this.browserRequest++;
    clearTimeout(this.copyTimer);
    this.copyResult = '';
    this.browserFailure = false;
  }

  private refreshAuthorizationAvailability(): void {
    clearTimeout(this.authorizationTimer);
    const available = this.active && this.currentLink() !== '';
    if (this.authorizationAvailable && !available) { this.invalidateAuthorizationFeedback(); }
    this.authorizationAvailable = available;
    if (available && this.expiresAt > 0) {
      const remaining = Math.max(1, Math.min(2147483647, this.expiresAt - Date.now()));
      this.authorizationTimer = setTimeout((): void => { this.refreshAuthorizationAvailability(); }, remaining);
    }
  }

  private openOwnedAttempt(): void {
    if (!this.launchAttempt || this.launchAttempt !== this.attemptId || this.launchedAttempt === this.attemptId ||
      !this.authorizationAvailable) { return; }
    this.launchedAttempt = this.attemptId;
    this.openAuthorization();
  }

  private async openAuthorization(): Promise<void> {
    if (!this.active || this.busy) { return; }
    const link = this.currentLink();
    if (!link) { this.refreshAuthorizationAvailability(); return; }
    const request = ++this.browserRequest;
    const opened = await openExternalUrl(link).catch((): boolean => false);
    if (this.active && request === this.browserRequest && this.currentLink() === link) { this.browserFailure = !opened; }
  }

  private async copyAuthorization(): Promise<void> {
    if (!this.active || this.busy) { return; }
    const link = this.currentLink();
    if (!link) { this.refreshAuthorizationAvailability(); return; }
    const request = ++this.copyRequest;
    const copied = await copyText(link).catch((): boolean => false);
    if (!this.active || request !== this.copyRequest || this.currentLink() !== link) { return; }
    this.copyResult = copied ? 'copied' : 'failed';
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout((): void => { this.copyResult = ''; }, 2000);
  }

  private async signIn(joinActive: boolean = false): Promise<void> {
    const host = this.host;
    if (host === undefined || this.busy || this.status !== 'signed-out' || this.phase === 'committing') { return; }
    if (!desktopAccountCallbackAllowed(this.callbackOrigin)) {
      this.failure = this.getUIContext().getHostContext()?.resourceManager
        .getStringSync($r('app.string.desktop_account_invalid_callback').id) ?? '';
      return;
    }
    this.busy = true;
    this.failure = '';
    this.localSignInFailed = false;
    this.fallbackFailed = false;
    this.invalidateAuthorizationFeedback();
    this.launchAttempt = '';
    if (!joinActive && this.activeAttempt() && this.attemptId) {
      const attempt = this.attemptId;
      const revision = this.stateRevision;
      const cancelled = await host.call('account/cancelSignIn', { 'attemptId': attempt }).catch((): undefined => undefined);
      if (!this.active) { return; }
      if (cancelled?.ok !== true) {
        this.localSignInFailed = true;
        this.busy = false;
        return;
      }
      const returned = getRecord(cancelled.value, 'attempt');
      // A reconnected watch may repeat this same attempt while its cancellation is in flight.
      const cancelledCurrent = this.status === 'signed-out' && this.attemptId === attempt && this.phase !== 'committing' &&
        getString(cancelled.value, 'status') === 'signed-out' && getString(returned, 'id') === attempt &&
        getString(returned, 'phase') === 'cancelled';
      if (revision === this.stateRevision || cancelledCurrent) { this.accept(cancelled.value); }
      if (this.status !== 'signed-out' || this.activeAttempt()) { this.busy = false; return; }
    }
    const revision = this.stateRevision;
    const watchRevision = this.watchRevision;
    const result = await host.call('account/startSignIn', {
      'client': this.clientMetadata(), 'callbackOrigin': this.callbackOrigin, 'loginSource': 'desktop'
    }).catch((): undefined => undefined);
    if (!this.active) { return; }
    this.busy = false;
    if (result?.ok === true) {
      const returned = getRecord(result.value, 'attempt');
      this.launchAttempt = getString(returned, 'id') ?? '';
      // The start acknowledgement can advance an initializing echo for the same attempt and watch.
      const sameAttemptReady = watchRevision === this.watchRevision && this.status === 'signed-out' &&
        this.phase === 'initializing' && this.attemptId !== '' && this.attemptId === this.launchAttempt &&
        getString(result.value, 'status') === 'signed-out' && getString(returned, 'phase') === 'waiting-browser' &&
        (getString(returned, 'authorizeUrl') ?? '') !== '';
      if (revision === this.stateRevision || sameAttemptReady) { this.accept(result.value); }
      else { this.openOwnedAttempt(); }
    } else { this.localSignInFailed = true; }
    this.schedulePoll(0);
  }

  private async changeAccount(endpoint: string, body: Record<string, Object>): Promise<void> {
    const host = this.host;
    if (host === undefined || this.busy ||
      (endpoint === 'account/signOut' && (!this.signOutImpact || this.status !== 'credential-stored'))) { return; }
    this.busy = true;
    this.failure = '';
    this.localSignInFailed = false;
    this.signOutFailed = false;
    this.invalidateAuthorizationFeedback();
    this.launchAttempt = '';
    const revision = this.stateRevision;
    const result = await host.call(endpoint, body).catch((): undefined => undefined);
    if (!this.active) { return; }
    this.busy = false;
    if (result?.ok) {
      if (revision === this.stateRevision) { this.accept(result.value); }
      this.finish();
    } else {
      if (endpoint === 'account/signOut') {
        this.signOutFailed = true;
        if (!this.signOutImpact) { this.prepareSignOut(); }
      } else { this.localSignInFailed = true; }
      this.schedulePoll(0);
    }
  }

  private async prepareSignOut(): Promise<void> {
    if (this.busy || this.signOutImpactChecking || this.status !== 'credential-stored' || this.host === undefined) { return; }
    const revision = this.accountRevision;
    this.signOutImpactChecking = true;
    const impact = await readDesktopAccountSignOutImpact(this.host);
    if (!this.active) { return; }
    this.signOutImpactChecking = false;
    if (this.status !== 'credential-stored') { return; }
    if (revision !== this.accountRevision) { this.prepareSignOut(); return; }
    this.failure = '';
    this.signOutImpact = impact;
  }

  private dismiss(): void {
    if (this.busy || this.phase === 'committing') { return; }
    if (this.signOutMode) { this.finish(); return; }
    if (this.status === 'signed-out' && this.attemptId && this.activeAttempt()) {
      this.changeAccount('account/cancelSignIn', { 'attemptId': this.attemptId });
    } else { this.finish(); }
  }

  private handleDialogKey(event: KeyEvent): boolean {
    if (!this.active || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
    event.stopPropagation();
    if (event.type === KeyType.Up) { this.escapeHeld = false; }
    else if (event.type === KeyType.Down && !this.escapeHeld) {
      this.escapeHeld = true;
      this.dismiss();
    }
    return true;
  }

  private failedSignIn(): boolean {
    return this.phase === 'failed' || this.failure.length > 0 || this.localSignInFailed || this.fallbackFailed;
  }

  private waitingForSignIn(): boolean { return (this.busy || this.activeAttempt()) && !this.failedSignIn(); }

  private signOutEnabled(): boolean {
    return !this.busy && !this.stateUnconfirmed() && this.status === 'credential-stored' && !!this.signOutImpact;
  }

  private signInEnabled(): boolean {
    return !this.busy && this.status === 'signed-out' && this.phase !== 'committing' &&
      (!this.activeAttempt() || this.failedSignIn());
  }

  private accountTitle(): Resource {
    if (this.signOutMode) { return $r('app.string.desktop_account_sign_out'); }
    if (this.failedSignIn()) { return $r('app.string.desktop_account_login_failed'); }
    if (this.waitingForSignIn()) { return $r('app.string.desktop_account_login_waiting'); }
    if (this.phase === 'expired') { return $r('app.string.desktop_account_login_expired'); }
    return $r('app.string.desktop_account_login_title');
  }

  private loginDescription(): Resource {
    if (this.failedSignIn()) {
      const hostNoResponse = this.phase === 'failed' && this.errorCode === 'no-response' &&
        !this.failure && !this.localSignInFailed && !this.fallbackFailed;
      return hostNoResponse ? $r('app.string.desktop_account_no_response') : $r('app.string.desktop_account_retry_description');
    }
    if (this.phase === 'expired') { return $r('app.string.desktop_account_login_again'); }
    return this.status.length === 0 ? $r('app.string.desktop_account_settings_loading') : $r('app.string.desktop_account_login_description');
  }

  @Builder
  private Outlined(label: Resource, id: string, enabled: () => boolean, action: () => void) {
    // WebUI dsh-client-ui-settings-account/src/client/SignInDialog.module.css:10-12
    // `.primaryButton,.secondaryButton{min-width:72;height:36;border-radius:var(--dsw-radius-md)=12}`；
    // `.secondaryButton`（:12）：padding 0 14、--dsh-button-outline-color=border-l2（SignInDialog.module.css）；
    // Button.module.css:18-21,56-66：disabled .4、0.5 内描边、hover interactive-bg-hover。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
      Text(label).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
        .fontColor($r('app.color.desktop_surface_label_primary'))
    }.key(id)
      .height(36).borderRadius(Radius.M).padding({ left: 14, right: 14, top: 0, bottom: 0 })
      .constraintSize({ minWidth: 72 })
      .backgroundColor(this.outlinedHovered === id && enabled() ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
      .opacity(enabled() ? 1 : 0.4)
      .onHover((hovered: boolean): void => {
        if (hovered && enabled()) { this.outlinedHovered = id; }
        else if (this.outlinedHovered === id) { this.outlinedHovered = ''; }
      })
      .enabled(enabled()).focusOnTouch(false).focusBox(desktopFocusBox())
      .onClick(action).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
  }

  private stateUnconfirmed(): boolean { return this.stateReadFailed && this.status.length === 0; }

  @Builder
  private ConfirmSignOut() {
    Text(this.signOutImpact === 'running' ? $r('app.string.desktop_account_sign_out_running') :
      this.signOutImpact === 'idle' ? $r('app.string.desktop_account_sign_out_idle') : $r('app.string.desktop_account_sign_out_unknown'))
      .key('desktopAccountSignOutImpact').fontSize(Fs.SECONDARY).lineHeight(22).width('100%')
    if (this.stateUnconfirmed()) {
      Text(this.retryingState ? $r('app.string.desktop_account_settings_loading') :
        $r('app.string.desktop_account_sign_out_failed')).key('desktopAccountSignOutStateText')
        .fontSize(Fs.SECONDARY).lineHeight(22).width('100%')
    } else if (this.signOutFailed) {
      Text($r('app.string.desktop_account_sign_out_failed')).key('desktopAccountSignOutError')
        .fontSize(Fs.SECONDARY).lineHeight(22).width('100%')
    }
    this.SignOutActions()
  }

  @Builder
  private SignOutActions() {
    Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End,
      space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
      this.Outlined($r('app.string.desktop_account_quota_cancel'), 'desktopAccountCancelSignOut', (): boolean => !this.busy,
        (): void => { this.dismiss(); })
      if (this.stateUnconfirmed()) {
        // 同 SignInDialog.module.css:10-12：主按钮 r12；SignOutDialog primaryButton：pad 0 16、weight 500、hover、disabled .4。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text($r('app.string.desktop_account_sign_out_retry')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }
          .key('desktopAccountRetryState').constraintSize({ minWidth: 72, maxWidth: '100%' }).height(36).borderRadius(Radius.M)
          .padding({ left: 16, right: 16, top: 0, bottom: 0 })
          .backgroundColor(this.retryStateHovered && !this.busy && !this.retryingState ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
          .opacity(!this.busy && !this.retryingState ? 1 : 0.4)
          .onHover((hovered: boolean): void => { this.retryStateHovered = hovered; })
          .enabled(!this.busy && !this.retryingState).focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.retryState(); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text($r('app.string.desktop_account_sign_out')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
      }.key('desktopAccountConfirmSignOut')
        .height(36).borderRadius(Radius.M).padding({ left: 16, right: 16, top: 0, bottom: 0 })
        .constraintSize({ minWidth: 72, maxWidth: '100%' })
        .backgroundColor(this.confirmSignOutHovered && this.signOutEnabled() ?
          $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
        .opacity(this.signOutEnabled() ? 1 : 0.4)
        .onHover((hovered: boolean): void => { this.confirmSignOutHovered = hovered; })
        .enabled(!this.busy && !this.stateUnconfirmed() && this.status === 'credential-stored' &&
          !!this.signOutImpact).focusOnTouch(false).focusBox(desktopFocusBox()).onClick((): void => {
          this.changeAccount('account/signOut', { 'client': this.clientMetadata() });
        }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  @Builder
  private BrowserHint() {
    Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start, alignItems: ItemAlign.Center }) {
      Text($r('app.string.desktop_account_browser_prompt')).fontSize(Fs.SECONDARY).lineHeight(22)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text(this.copyResult === 'copied' ? $r('app.string.desktop_account_link_copied') :
          this.copyResult === 'failed' ? $r('app.string.desktop_account_copy_failed') : $r('app.string.desktop_account_copy_link'))
          .fontSize(Fs.SECONDARY).lineHeight(22).decoration({ type: TextDecorationType.Underline })
      }.key('desktopAccountCopyLoginLink').height(22).padding(0).borderRadius(2)
        .enabled(!this.busy && this.authorizationAvailable).focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.copyAuthorization(); }).hoverEffect(HoverEffect.Auto)
      Text($r('app.string.desktop_account_browser_description')).fontSize(Fs.SECONDARY).lineHeight(22)
    }.width('100%')
    if (this.browserFailure && this.authorizationAvailable) {
      Button($r('app.string.desktop_account_open_browser'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopAccountOpenBrowser').fontSize(Fs.SECONDARY).height(32).enabled(!this.busy)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.openAuthorization(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    }
  }

  @Builder
  private WaitingButton() {
    // 同 SignInDialog.module.css:10-12：主按钮（含等待态）r12。
    Stack() {
      Button($r('app.string.desktop_account_continue_in_browser'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopAccountSignIn').fontColor(Color.Transparent)
        .width('100%').height('100%').borderRadius(Radius.M).backgroundColor(Color.Transparent)
        .enabled(false).focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_account_continue_in_browser')).hoverEffect(HoverEffect.Auto)
      DesktopLoadingOutline({ tint: $r('app.color.desktop_surface_label_primary_foreground') })
    }.width(72).height(36).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_action_fill'))
  }

  @Builder
  private Login() {
    if (this.waitingForSignIn()) {
      this.BrowserHint()
    } else { Text(this.loginDescription()).fontSize(Fs.SECONDARY).lineHeight(22) }
    Row({ space: 8 }) {
      Blank()
      if (this.busy || this.activeAttempt()) {
        this.Outlined($r('app.string.desktop_account_quota_cancel'), 'desktopAccountCancelSignIn',
          (): boolean => !this.busy && this.phase !== 'committing' && !!this.attemptId, (): void => { this.dismiss(); })
      } else {
        this.Outlined($r('app.string.desktop_account_add_key'), 'desktopAccountAddKey', (): boolean => !this.busy, this.onAddKey)
      }
      if (this.waitingForSignIn()) {
        this.WaitingButton()
      } else {
        // 同 SignInDialog.module.css:10-12：主按钮 r12；`.primaryButton`（:11）pad 0 16、weight 500；hover/disabled .4。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(this.failedSignIn() || this.phase === 'expired' ?
            $r('app.string.desktop_account_retry') : $r('app.string.desktop_account_sign_in'))
            .fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }.key('desktopAccountSignIn')
          .constraintSize({ minWidth: 72 }).height(36).borderRadius(Radius.M)
          .padding({ left: 16, right: 16, top: 0, bottom: 0 })
          .backgroundColor(this.signInHovered && this.signInEnabled() ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
          .opacity(this.signInEnabled() ? 1 : 0.4)
          .onHover((hovered: boolean): void => { this.signInHovered = hovered; })
          .enabled(!this.busy && this.status === 'signed-out' && this.phase !== 'committing' &&
            (!this.activeAttempt() || this.failedSignIn()))
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.signIn(); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }
    }.width('100%')
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Text(this.accountTitle()).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopAccountDialogClose').width(28).height(28).padding(0)
          .accessibilityText($r('app.string.a11y_close_account_dialog'))
          .enabled(!this.busy && this.phase !== 'committing').focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.dismiss(); }).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      if (this.signOutMode) {
        if (this.signOutImpact) { this.ConfirmSignOut() }
        else {
          Text($r('app.string.desktop_account_settings_loading')).fontSize(Fs.SECONDARY).lineHeight(22)
          this.SignOutActions()
        }
      } else { this.Login() }
      if (this.failure) { Text(this.failure).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')) }
      if (this.browserFailure && this.authorizationAvailable) {
        Text($r('app.string.desktop_account_browser_unavailable')).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label'))
      }
    }.padding(24).width('100%').alignItems(HorizontalAlign.Start)
      .focusable(true).defaultFocus(true).onKeyEvent((event: KeyEvent): boolean => this.handleDialogKey(event))
  }
}
