import { webview } from '@kit.ArkWeb';
import { Fs, Radius } from 'appstate';
import { HostStore } from 'platform';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { desktopSecurityCenterScript } from './DesktopSecurityCenterScript';

const CENTER_WEB = 'desktopSecurityCenterPage';
const CENTER_DISMISS = 'desktopSecurityCenterDismiss';

/**
 * The built-in rescue plugin owns the dialog, its confirmations and its Host requests.
 * The native owner supplies a temporary, isolated page only while the modal is open.
 */
@Component
export struct DesktopSecurityCenter {
  @Prop origin: string = '';
  @Prop visit: number = 0;
  current: (visit: number) => boolean = (): boolean => false;
  close: (visit: number) => void = (): void => {};
  @State private ready: boolean = false;
  @State private failed: boolean = false;
  private alive: boolean = false;
  private committed: boolean = false;
  private deadline: number = -1;
  private phaseTimer: number = -1;
  private delay: number = 200;
  private failureText: Resource = $r('app.string.desktop_security_center_failed');
  private startTimer: number = -1;
  private readonly controller: webview.WebviewController = new webview.WebviewController();

  aboutToAppear(): void {
    this.alive = true;
    this.deadline = setTimeout((): void => { this.fail($r('app.string.desktop_security_center_timeout')); }, 20000);
  }

  aboutToDisappear(): void {
    this.stop();
    // A higher-priority overlay or a revoked owner can remove the page without a plugin close event.
    this.close(this.visit);
  }

  private valid(): boolean {
    return this.alive && !this.failed && this.current(this.visit);
  }

  private stop(): void {
    this.alive = false;
    clearTimeout(this.startTimer);
    clearTimeout(this.phaseTimer);
    clearTimeout(this.deadline);
    try { this.controller.stop(); } catch (_) {}
  }

  private dismiss(): void {
    this.stop();
    this.close(this.visit);
  }

  private fail(text?: Resource): void {
    if (!this.alive) { return; }
    if (text) { this.failureText = text; }
    this.stop();
    this.ready = false;
    this.failed = true;
  }

  private load(): void {
    const url = AppStorage.get<string>('dshHostLaunchUrl') ?? '';
    if (!this.valid() || !HostStore.isLocalOrigin(this.origin) || !url.startsWith(this.origin + '/?token=')) {
      this.fail();
      return;
    }
    try { this.controller.loadUrl(url); } catch (_) { this.fail(); }
  }

  private navigation(url: string): boolean {
    if (!this.valid() || this.committed || !HostStore.isLocalOrigin(this.origin)) { return false; }
    return url === 'about:blank' || url === this.origin + '/' ||
      (url.startsWith(this.origin + '/?token=') && url === AppStorage.get<string>('dshHostLaunchUrl'));
  }

  private intercept(request: WebResourceRequest): WebResourceResponse | null {
    const url = request.getRequestUrl();
    const permitted = request.isMainFrame() ? this.navigation(url) : this.valid() &&
      (url.startsWith(this.origin + '/') || url.startsWith('data:') || url.startsWith('blob:' + this.origin + '/'));
    if (permitted) { return null; }
    const denied = new WebResourceResponse();
    denied.setResponseCode(403);
    denied.setReasonMessage('Forbidden');
    denied.setResponseMimeType('text/plain');
    denied.setResponseData('Forbidden');
    return denied;
  }

  private scripts(): ScriptItem[] {
    const item: ScriptItem = { script: desktopSecurityCenterScript(this.origin), scriptRules: ['*'] };
    return [item];
  }

  // Titles are just wakeups. Read the current top-level state again before exposing any pixels.
  private check(): void {
    if (!this.valid() || !this.committed) { return; }
    const script = `(() => {
      if (self !== top || location.href !== ${JSON.stringify(this.origin)} + '/') return 'failed';
      if (typeof window.__DSHM_CENTER_VIEW_STATE__ !== 'function') {
        ${desktopSecurityCenterScript(this.origin)}
      }
      const state = window.__DSHM_CENTER_VIEW_STATE__?.();
      return state === 'ready' || state === 'closed' || state === 'pending' ? state : 'failed';
    })()`;
    this.controller.runJavaScript(script).then((raw: string): void => {
      if (!this.valid()) { return; }
      // Some ArkWeb builds wrap string results in an extra JSON string.
      const state = raw === '"pending"' ? 'pending' : raw === '"ready"' ? 'ready' :
        raw === '"closed"' ? 'closed' : raw;
      if (state === 'closed') { this.dismiss(); return; }
      if (state === 'pending') {
        // Title notifications can coalesce with the shell's initial title. Stop checking once mounted.
        if (!this.ready) {
          clearTimeout(this.phaseTimer);
          this.phaseTimer = setTimeout((): void => { this.check(); }, this.delay);
          this.delay = Math.min(1600, this.delay * 2);
        }
        return;
      }
      if (state !== 'ready') { this.fail($r('app.string.desktop_security_center_unavailable')); return; }
      if (this.ready) { return; }
      clearTimeout(this.deadline);
      clearTimeout(this.phaseTimer);
      this.ready = true;
      this.startTimer = setTimeout((): void => {
        if (!this.valid()) { return; }
        try { this.getUIContext().getFocusController().requestFocus(CENTER_WEB); } catch (_) {}
      }, 30);
    }).catch((): void => { if (this.valid()) { this.fail(); } });
  }

  private loaded(url: string): void {
    if (!this.valid()) { this.fail(); return; }
    if (url === 'about:blank' && !this.committed) { return; }
    if (this.committed || url !== this.origin + '/') { this.fail(); return; }
    this.committed = true;
    this.check();
  }

  build() {
    Stack() {
      if (!this.failed) {
        Web({ src: 'about:blank', controller: this.controller, incognitoMode: true })
          .onKeyPreIme((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => { this.dismiss(); }))
          .id(CENTER_WEB).width('100%').height('100%').backgroundColor(Color.Transparent)
          .javaScriptAccess(true).domStorageAccess(true).databaseAccess(false)
          .fileAccess(false).geolocationAccess(false).mixedMode(MixedMode.None).multiWindowAccess(false)
          .opacity(this.ready ? 1 : 0).hitTestBehavior(this.ready ? HitTestMode.Default : HitTestMode.None)
          .focusable(this.ready).accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants')
          .runJavaScriptOnDocumentStart(this.scripts())
          .onControllerAttached((): void => {
            this.startTimer = setTimeout((): void => { this.load(); }, 20);
          })
          .onLoadIntercept((event: OnLoadInterceptEvent): boolean =>
            !event.data.isMainFrame() || !this.navigation(event.data.getRequestUrl()))
          .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null =>
            this.intercept(event.request))
          .onPageBegin((event: OnPageBeginEvent): void => {
            if (!this.navigation(event.url)) { this.fail(); }
          })
          .onPageEnd((event: OnPageEndEvent): void => { this.loaded(event.url); })
          .onTitleReceive((event: OnTitleReceiveEvent): void => {
            if (event.title === 'DSHM_CENTER_READY' || event.title === 'DSHM_CENTER_CLOSED' ||
              event.title === 'DSHM_CENTER_FAILED') { this.check(); }
          })
          .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
      }
      if (!this.ready) {
        Column({ space: 12 }) {
          Text($r('app.string.desktop_sidebar_security_center')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.desktop_surface_label_primary'))
          Text(this.failed ? this.failureText : $r('app.string.desktop_security_center_loading'))
            .fontColor($r('app.color.desktop_surface_label_secondary')).fontSize(Fs.SECONDARY)
          Button($r('app.string.desktop_common_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .id(CENTER_DISMISS).hoverEffect(HoverEffect.Auto).height(36).borderRadius(Radius.M).fontSize(Fs.SECONDARY)
            .focusBox(desktopFocusBox()).focusOnTouch(false).defaultFocus(true)
            .onClick((): void => { this.dismiss(); })
        }.padding(24).borderRadius(Radius.L).backgroundColor($r('app.color.desktop_surface_layer2'))
      }
    }.width('100%').height('100%')
      .backgroundColor(this.ready ? Color.Transparent : $r('app.color.desktop_settings_mask'))
      .hitTestBehavior(HitTestMode.Default).accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_sidebar_security_center'))
      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => { this.dismiss(); }))
  }
}
