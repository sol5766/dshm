import { webview } from '@kit.ArkWeb';
import { KeyCode } from '@kit.InputKit';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { externalDirectoryOrigin, externalDirectoryScript } from './DesktopExternalDirectoryScript';

const EXTERNAL_DIRECTORY_CLOSE_ID: string = 'desktopExternalDirectoryClose';
const EXTERNAL_DIRECTORY_PAGE_ID: string = 'desktopExternalDirectoryPage';
const EXTERNAL_DIRECTORY_FOCUS_DELAY: number = 30;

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
  private focusTimer: number = -1;
  private alive: boolean = false;
  private committed: boolean = false;
  private focusKey: string = EXTERNAL_DIRECTORY_CLOSE_ID;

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
    // defaultFocus(true) 承接初始焦点；再补一次显式请求，保证遮罩层出现后焦点确实进入模态。
    this.focusTimer = setTimeout((): void => {
      this.focusTimer = -1;
      try { this.getUIContext().getFocusController().requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID); } catch (_) {}
    }, EXTERNAL_DIRECTORY_FOCUS_DELAY);
  }

  aboutToDisappear(): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = -1;
    this.stop();
  }

  /**
   * 模态内 Tab 循环：加载期只停留在关闭钮（Web 不可聚焦/不可读）；
   * 就绪后关闭钮与页面互转，页面内未被消费而冒泡到容器的 Tab 也兜回关闭钮，不逃逸到底层。
   */
  private externalDirectoryTabKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_TAB) { return false; }
    const ids: string[] = this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :
      [EXTERNAL_DIRECTORY_CLOSE_ID];
    const shift: boolean = event.getModifierKeyState?.(['Shift']) === true;
    const current: number = ids.indexOf(this.focusKey);
    const next: number = current < 0 ? (shift ? ids.length - 1 : 0) :
      (current + (shift ? ids.length - 1 : 1)) % ids.length;
    try {
      this.getUIContext().getFocusController().requestFocus(ids[next]);
      this.focusKey = ids[next];
    } catch (_) {
      this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID;
    }
    event.stopPropagation();
    return true;
  }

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
          .id(EXTERNAL_DIRECTORY_CLOSE_ID)
          .onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID; })
          .onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))
          .onClick((): void => { this.stop(); this.close(this.visit); }).hoverEffect(HoverEffect.Auto)
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }.width('100%').padding(12)
      Stack() {
        if (!this.failed) {
          Web({ src: 'about:blank', controller: this.page, incognitoMode: true })
            .key('desktopExternalDirectoryPage').id(EXTERNAL_DIRECTORY_PAGE_ID).width('100%').height('100%')
            .javaScriptAccess(true).domStorageAccess(true).databaseAccess(false)
            .fileAccess(false).geolocationAccess(false).mixedMode(MixedMode.None).multiWindowAccess(false)
            .opacity(this.ready ? 1 : 0).hitTestBehavior(this.ready ? HitTestMode.Default : HitTestMode.None)
            .focusable(this.ready).onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_PAGE_ID; })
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
        .onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))
    }.width('100%').height('100%').backgroundColor($r('app.color.workspace_canvas'))
      .hitTestBehavior(HitTestMode.Default)
      // Modal.tsx:67-69：role=dialog + aria-modal + aria-label=title；关闭钮承接初始焦点。
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_experiment_add_workspace'))
      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {
        this.stop(); this.close(this.visit);
      }))
  }
}
