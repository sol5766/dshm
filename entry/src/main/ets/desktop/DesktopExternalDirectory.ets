import { webview } from '@kit.ArkWeb';
import { KeyCode } from '@kit.InputKit';
import { controlMaterial } from 'platform';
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
  @Prop @Watch('scopeChanged') origin: string = '';
  @Prop @Watch('scopeChanged') visit: number = 0;
  current: (visit: number) => boolean = (): boolean => false;
  close: (visit: number) => void = (): void => {};
  @State private ready: boolean = false;
  @State private failed: boolean = false;
  @State private closeHovered: boolean = false;
  private readonly page: webview.WebviewController = new webview.WebviewController();
  private timer: number = -1;
  private timeout: number = -1;
  private focusTimer: number = -1;
  private alive: boolean = false;
  private committed: boolean = false;
  private started: boolean = false;
  private attached: boolean = false;
  private began: boolean = false;
  private loadPending: boolean = false;
  private boundVisit: number = 0;
  private boundOrigin: string = '';
  private pollScript: string = '';
  private epoch: number = 0;
  private focusKey: string = EXTERNAL_DIRECTORY_CLOSE_ID;
  // 会话绑定：visit/origin 必须与已加载页一致。
  // 每次 start/stop 递增 epoch；延迟焦点、超时、轮询 Promise 与页面回调都先校验归属。
  // 复用实例遇到 visit/origin 不一致时由 scopeChanged 停旧页并作废回调。

  private valid(): boolean {
    return this.alive && !this.failed && this.visit === this.boundVisit &&
      this.origin === this.boundOrigin && this.current(this.visit);
  }

  private stop(): void {
    this.alive = false;
    this.ready = false;
    this.attached = false; this.began = false; this.loadPending = false;
    this.epoch++;
    if (this.timer !== -1) { clearTimeout(this.timer); this.timer = -1; }
    if (this.timeout !== -1) { clearTimeout(this.timeout); this.timeout = -1; }
    if (this.focusTimer !== -1) { clearTimeout(this.focusTimer); this.focusTimer = -1; }
    try { this.page.stop(); } catch (_) {}
  }

  aboutToAppear(): void {
    this.started = true;
    this.begin();
    const epoch: number = this.epoch;
    this.focusTimer = setTimeout((): void => {
      if (epoch !== this.epoch || !this.valid()) { return; }
      this.focusTimer = -1;
      try { this.getUIContext().getFocusController().requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID); } catch (_) {}
    }, EXTERNAL_DIRECTORY_FOCUS_DELAY);
  }

  aboutToDisappear(): void {
    this.started = false;
    this.closeHovered = false;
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
    const epoch: number = this.epoch; const visit: number = this.boundVisit; const origin: string = this.boundOrigin;
    this.page.runJavaScript(this.pollScript).then((state: string): void => {
      if (!this.owns(epoch, visit, origin)) { return; }
      if (state === 'closed') { this.stop(); this.close(this.visit); return; }
      if (state === 'ready') {
        if (!this.ready) {
          this.ready = true; if (this.timeout !== -1) { clearTimeout(this.timeout); this.timeout = -1; }
        }
      } else if (state !== 'pending' || this.ready) { this.fail(); return; }
      this.timer = setTimeout((): void => {
        if (this.owns(epoch, visit, origin)) { this.poll(); }
      }, 120);
    }).catch((): void => {
      if (!this.owns(epoch, visit, origin)) { return; }
      this.fail();
    });
  }

  build() {
    Column() {
      Row() {
        Text($r('app.string.desktop_experiment_add_workspace')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button($r('app.string.desktop_common_close')).key('desktopExternalDirectoryClose')
          .defaultFocus(true).focusBox(desktopFocusBox()).focusOnTouch(false)
          .id(EXTERNAL_DIRECTORY_CLOSE_ID)
          .buttonStyle(ButtonStyleMode.TEXTUAL).systemMaterial(controlMaterial())
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; })
          .stateEffect(false)
          .onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID; })
          .onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))
          .onClick((): void => { this.stop(); this.close(this.boundVisit); })
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          .hoverEffect(HoverEffect.None)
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
            .onControllerAttached((): void => {
              if (!this.valid()) { return; }
              this.attached = true;
              this.scheduleLoad();
            })
            .onLoadIntercept((event: OnLoadInterceptEvent): boolean => {
              return !this.valid() || !this.attached || !event.data.isMainFrame() ||
                !this.acceptNavigation(event.data.getRequestUrl());
            })
            .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null =>
              this.intercept(event.request))
            .onPageBegin((event: OnPageBeginEvent): void => {
              if (!this.valid() || !this.attached) { return; }
              if (!this.acceptNavigation(event.url)) { this.fail(); return; }
              if (this.loadPending && event.url !== 'about:blank') { this.began = true; }
            })
            .onPageEnd((event: OnPageEndEvent): void => {
              if (!this.valid() || !this.attached || !this.began) { return; }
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
        this.stop(); this.close(this.boundVisit);
      }))
  }

  private scopeChanged(): void {
    if (!this.started) { return; }
    if (this.visit === this.boundVisit && this.origin === this.boundOrigin) { return; }
    // 复用实例的 visit/origin 与已绑定页面不一致：停止旧页并作废全部回调，不把旧页结果投给新 visit。
    this.stop();
    this.committed = false;
    this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID;
    this.failed = true;
  }

  private owns(epoch: number, visit: number, origin: string): boolean {
    if (this.epoch !== epoch || this.visit !== visit || this.origin !== origin ||
      visit !== this.boundVisit || origin !== this.boundOrigin) {
      return false;
    }
    if (!this.alive || this.failed) { return false; }
    if (!this.current(visit)) {
      // 同轮权限失效：停止仍在加载或已就绪的页并清理定时器，旧轮回调仍静默返回。
      this.fail();
      return false;
    }
    return true;
  }

  private load(): void {
    if (!this.valid() || !this.boundOrigin || externalDirectoryOrigin(this.boundOrigin) !== this.boundOrigin) {
      this.fail();
      return;
    }
    // The same launch URL already bound to the active Connection. Do not extract or copy its credential.
    const launch: string = AppStorage.get<string>('dshHostLaunchUrl') ?? '';
    const prefix: string = this.boundOrigin + '/?token=';
    if (launch.length <= prefix.length || !launch.startsWith(prefix)) {
      this.fail();
      return;
    }
    try {
      this.loadPending = true; this.began = false;
      this.page.loadUrl(launch);
    } catch (_) {
      this.fail();
    }
  }

  private begin(): void {
    if (this.alive) { this.stop(); }
    this.alive = true;
    this.failed = false;
    this.ready = false;
    this.committed = false;
    this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID;
    this.boundVisit = this.visit;
    this.boundOrigin = this.origin;
    this.pollScript = `(() => {
      if (location.href !== ${JSON.stringify(this.boundOrigin)} + '/') return 'failed';
      const result = globalThis.__DSHM_EXTERNAL_DIRECTORY_STATE__?.();
      return result === 'ready' || result === 'closed' || result === 'pending' ? result : 'failed';
    })()`;
    this.epoch++;
    const epoch: number = this.epoch;
    this.timeout = setTimeout((): void => {
      if (this.owns(epoch, this.boundVisit, this.boundOrigin)) {
        this.timeout = -1;
        this.fail();
      }
    }, 20000);
  }

  private scheduleLoad(): void {
    if (!this.valid()) { return; }
    if (this.timer !== -1) { clearTimeout(this.timer); this.timer = -1; }
    const epoch: number = this.epoch;
    const visit: number = this.boundVisit;
    const origin: string = this.boundOrigin;
    this.timer = setTimeout((): void => {
      if (!this.owns(epoch, visit, origin)) { return; }
      this.timer = -1;
      this.load();
    }, 20);
  }
}
