import { webview } from '@kit.ArkWeb';
import { Fs } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { externalDirectoryOrigin, externalDirectoryScript } from './DesktopExternalDirectoryScript';

/** One authenticated external page, with no JS proxy, file picker or directory callbacks.
 * Only the stock workspace owner can adopt a selection, via the page's original Peer.
 */
@Component
export struct DesktopExternalDirectory {
  @Prop origin: string = '';
  @Prop visit: number = 0;
  current: (visit: number) => boolean = (): boolean => false;
  close: (visit: number) => void = (): void => {};
  @State private ready: boolean = false;
  @State private failed: boolean = false;
  private readonly page: webview.WebviewController = new webview.WebviewController();
  private timer: number = -1;
  private timeout: number = -1;
  private alive: boolean = false;
  private committed: boolean = false;

  private valid(): boolean {
    return this.alive && !this.failed && this.current(this.visit);
  }

  private stop(): void {
    this.alive = false;
    this.ready = false;
    clearTimeout(this.timer);
    clearTimeout(this.timeout);
    try { this.page.stop(); } catch (_) {}
  }

  aboutToAppear(): void {
    this.alive = true;
    this.timeout = setTimeout((): void => { this.fail(); }, 20000);
  }

  aboutToDisappear(): void { this.stop(); }

  private fail(): void {
    if (!this.alive) { return; }
    this.failed = true;
    this.stop();
  }

  private load(): void {
    if (!this.valid() || !this.origin || externalDirectoryOrigin(this.origin) !== this.origin) {
      this.fail();
      return;
    }
    // The same launch URL already bound to the active Connection. Do not extract or copy its credential.
    try {
      this.page.loadUrl(AppStorage.get<string>('dshHostLaunchUrl') ?? '');
    } catch (_) {
      this.fail();
    }
  }

  private acceptNavigation(href: string): boolean {
    if (!this.valid() || this.committed) { return false; }
    return href === 'about:blank' || href === this.origin + '/' ||
      (href.startsWith(this.origin + '/?token=') && href === AppStorage.get<string>('dshHostLaunchUrl'));
  }

  private intercept(request: WebResourceRequest): WebResourceResponse | null {
    const href = request.getRequestUrl();
    if (this.valid() && (request.isMainFrame() ? this.acceptNavigation(href) :
      (href.startsWith(this.origin + '/') || href.startsWith('data:') || href.startsWith('blob:' + this.origin + '/')))) {
      return null;
    }
    const response = new WebResourceResponse();
    response.setResponseCode(403);
    response.setReasonMessage('Forbidden');
    response.setResponseMimeType('text/plain');
    response.setResponseData('Forbidden');
    return response;
  }

  private scripts(): Array<ScriptItem> {
    const item: ScriptItem = { script: externalDirectoryScript(this.origin), scriptRules: ['*'] };
    return [item];
  }

  private poll(): void {
    if (!this.valid()) { this.fail(); return; }
    const check = `(() => {
      if (location.href !== ${JSON.stringify(this.origin)} + '/') return 'failed';
      const result = globalThis.__DSHM_EXTERNAL_DIRECTORY_STATE__?.();
      return result === 'ready' || result === 'closed' || result === 'pending' ? result : 'failed';
    })()`;
    this.page.runJavaScript(check).then((state: string): void => {
      if (!this.valid()) { this.fail(); return; }
      if (state === 'closed') { this.stop(); this.close(this.visit); return; }
      if (state === 'ready') {
        this.ready = true;
        clearTimeout(this.timeout);
      } else if (state !== 'pending' || this.ready) { this.fail(); return; }
      this.timer = setTimeout((): void => { this.poll(); }, 120);
    }).catch((): void => { this.fail(); });
  }

  build() {
    Column() {
      Row() {
        Text($r('app.string.desktop_experiment_add_workspace')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button($r('app.string.desktop_common_close')).key('desktopExternalDirectoryClose')
          .defaultFocus(true).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.stop(); this.close(this.visit); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding(12)
      Stack() {
        if (!this.failed) {
          Web({ src: 'about:blank', controller: this.page, incognitoMode: true })
            .key('desktopExternalDirectoryPage').width('100%').height('100%')
            .javaScriptAccess(true).domStorageAccess(true).databaseAccess(false)
            .fileAccess(false).geolocationAccess(false).mixedMode(MixedMode.None).multiWindowAccess(false)
            .opacity(this.ready ? 1 : 0).hitTestBehavior(this.ready ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants').clip(true)
            .runJavaScriptOnDocumentStart(this.scripts())
            .onControllerAttached((): void => { this.timer = setTimeout((): void => { this.load(); }, 20); })
            .onLoadIntercept((event: OnLoadInterceptEvent): boolean => {
              return !event.data.isMainFrame() || !this.acceptNavigation(event.data.getRequestUrl());
            })
            .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null =>
              this.intercept(event.request))
            .onPageBegin((event: OnPageBeginEvent): void => {
              if (!this.acceptNavigation(event.url)) { this.fail(); }
            })
            .onPageEnd((event: OnPageEndEvent): void => {
              if (event.url === 'about:blank' && !this.committed) { return; }
              if (this.committed || event.url !== this.origin + '/') { this.fail(); return; }
              this.committed = true;
              this.poll();
            })
            .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
            .onShowFileSelector((event: OnShowFileSelectorEvent): boolean => {
              event.result.handleFileList([]);
              return true;
            })
            .onAlert((event: OnAlertEvent): boolean => { event.result.handleCancel(); return true; })
            .onConfirm((event: OnConfirmEvent): boolean => { event.result.handleCancel(); return true; })
            .onPrompt((event: OnPromptEvent): boolean => { event.result.handleCancel(); return true; })
        }
        if (!this.ready) {
          Text(this.failed ? $r('app.string.desktop_experiment_action_failed') : $r('app.string.desktop_experiment_loading'))
            .fontColor($r('sys.color.font_secondary')).fontSize(Fs.SECONDARY)
        }
      }.layoutWeight(1).width('100%')
    }.width('100%').height('100%').backgroundColor($r('app.color.workspace_canvas'))
      .hitTestBehavior(HitTestMode.Block)
      // Modal.tsx:67-69：role=dialog + aria-modal + aria-label=title；关闭钮承接初始焦点。
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_experiment_add_workspace'))
      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {
        this.stop(); this.close(this.visit);
      }))
  }
}
