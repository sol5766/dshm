import { webview } from '@kit.ArkWeb';
import { url } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { getString, parseJson } from 'connection';
import { DesktopLocaleCatalog, parseDesktopLocaleCatalog, sameDesktopLocaleCatalog } from './DesktopLocaleCatalog';
import { DESKTOP_LOCALE_PROVIDER_READ, DESKTOP_LOCALE_PROVIDER_SCRIPT } from './DesktopLocaleProviderScript';

// The locale provider boots the selected Host while General settings is open.
// It reads LocaleFace. The Web client still makes its usual startup requests.
const DOMAIN: number = 0xD5D1;
const TAG: string = 'DshLocaleProvider';
const PROBE_SIZE: number = 1;
/** 就绪文档上的采样周期：语言目录只在宿主重载时变，5s 足够跟手，比 1.2s 少 4/5 次跨进程读。 */
const POLL_MS: number = 5000;
/** 连续读不到目录后的退避周期（插件还没挂上 / 快照形状不认时用）。 */
const IDLE_MS: number = 5000;
/** 连续多少次非 live 读数后切到退避周期。 */
const MISS_LIMIT: number = 8;

/** 页面侧 `read()` 返回的 `state` 取值，与脚本里的字符串一一对应。 */
const STATE_LIVE: string = 'live';
const STATE_HIDDEN: string = 'hidden';
const STATE_UNAVAILABLE: string = 'unavailable';

@Component
export struct DesktopLocaleProvider {
  /** 当前设置所连接的 Host 页面地址。 */
  @Prop @Watch('launchChanged') launchUrl: string = '';
  /** 调用方给的世代号；变化即整轮重启，回调里原样带回，旧世代的读数不会混入。 */
  @Prop @Watch('launchChanged') launchGeneration: number = 0;
  /** 每次拿到**内容有变化**的目录时回调；相同内容（revision 会变）不会重复触发。 */
  onCatalog: (catalog: DesktopLocaleCatalog | undefined, generation: number) => void = () => {};

  @State private shellUrl: string = 'about:blank';

  private readonly controller: webview.WebviewController = new webview.WebviewController();
  private alive: boolean = false;
  private hostVisible: boolean = true;
  /** 每次整轮重启 +1：在进行中的异步读数据此作废。 */
  private revision: number = 0;
  /** 每次主文档开始/失败 +1：旧文档的读数据此作废。 */
  private documentEpoch: number = 0;
  private ready: boolean = false;
  private loadFailed: boolean = false;
  private busy: boolean = false;
  private timer: number = -1;
  private misses: number = 0;
  private warnedUnavailable: boolean = false;
  private origin: string = '';
  private lastCatalog: DesktopLocaleCatalog | undefined = undefined;
  private lastGeneration: number = -1;

  aboutToAppear(): void {
    hilog.info(DOMAIN, TAG, 'mount source=web');
    this.alive = true;
    this.restart();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.stop();
    // 双世代同时作废：此刻可能有一次 `runJavaScript` 还在飞。
    this.documentEpoch++;
    this.revision++;
  }

  private launchChanged(): void {
    this.restart();
  }

  /** 解析 `launchUrl`：只接受 http(s)，且不接受内嵌用户名 / 密码。 */
  private resolveTarget(): string {
    const raw: string = this.launchUrl.trim();
    if (raw.length === 0 || raw.length > 16384) {
      return '';
    }
    try {
      const parsed = url.URL.parseURL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return '';
      }
      if (!parsed.hostname || parsed.username || parsed.password) {
        return '';
      }
      return parsed.href;
    } catch (_) {
      return '';
    }
  }

  private restart(): void {
    this.stop();
    this.documentEpoch++;
    this.revision++;
    this.misses = 0;
    this.warnedUnavailable = false;
    this.lastCatalog = undefined;
    this.lastGeneration = -1;
    if (!this.alive) {
      this.ready = false;
      this.origin = '';
      return;
    }
    const target: string = this.resolveTarget();
    if (target.length === 0) {
      this.ready = false;
      this.origin = '';
      this.shellUrl = 'about:blank';
      return;
    }
    let nextOrigin: string = '';
    try {
      nextOrigin = url.URL.parseURL(target).origin;
    } catch (_) {
      this.ready = false;
      this.origin = '';
      this.shellUrl = 'about:blank';
      return;
    }
    // 同一文档（只换了世代号）：不重载页面，就地重启采样。
    // 否则把 src 赋成原值不触发导航，onPageEnd 不会再来，采样会永久停摆。
    if (target === this.shellUrl && nextOrigin === this.origin && this.ready) {
      this.schedule();
      this.sample().catch((): void => {});
      return;
    }
    this.ready = false;
    this.loadFailed = false;
    this.origin = nextOrigin;
    this.shellUrl = target;
  }

  /** 主帧读数只认「与 launchUrl 同源、且不是空页」的文档。 */
  private acceptDocument(href: string): boolean {
    if (this.origin.length === 0 || href === 'about:blank' || href === 'about:srcdoc') {
      return false;
    }
    try {
      return url.URL.parseURL(href).origin === this.origin;
    } catch (_) {
      return false;
    }
  }

  /**
   * 导航闸门：主帧与子帧都只放行同源地址。
   *
   * 比主窗口的 `isExternalNavigation` 更严 —— 这里只是目录探针，不需要侧栏浏览器那种
   * 「子帧外链放行」。跨源 iframe 被拦下只会让 Host 页面少画一块，不影响主文档里的
   * 语言运行时，而少一条跨源导航就少一类说不清的出站请求。
   */
  private handleNavigation(event: OnLoadInterceptEvent): boolean {
    try {
      const target: string = event.data.getRequestUrl();
      if (target === 'about:blank' || target === 'about:srcdoc') {
        return false;
      }
      if (this.origin.length === 0) {
        return true;
      }
      return url.URL.parseURL(target).origin !== this.origin;
    } catch (_) {
      return true;
    }
  }

  private startScripts(): Array<ScriptItem> {
    const script = `if (window.location.origin === ${JSON.stringify(this.origin)}) { ${DESKTOP_LOCALE_PROVIDER_SCRIPT} }`;
    const item: ScriptItem = { script: script, scriptRules: ['*'] };
    return [item];
  }

  private current(run: number, epoch: number): boolean {
    return this.alive && run === this.revision && epoch === this.documentEpoch;
  }

  private parseResult(text: string): Object | undefined {
    const value = parseJson(text);
    return typeof value === 'string' ? parseJson(value) : value;
  }

  private stop(): void {
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  private schedule(): void {
    this.stop();
    if (!this.alive || !this.hostVisible || !this.ready || this.origin.length === 0) {
      return;
    }
    const interval: number = this.misses >= MISS_LIMIT ? IDLE_MS : POLL_MS;
    this.timer = setInterval((): void => { this.sample().catch((): void => {}); }, interval);
  }

  /**
   * 单飞采样：`busy` 保证同一时刻最多一个 `runJavaScript` 在飞。
   *
   * 双世代（revision / documentEpoch）在 `await` 前后各比一次：页面换文档、调用方换
   * Host、组件被销毁，任一发生就丢弃这次结果，绝不让旧文档的目录盖到新页面上。
   */
  private async sample(): Promise<void> {
    if (!this.alive || !this.hostVisible || !this.ready || this.busy) {
      return;
    }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const generation: number = this.launchGeneration;
    this.busy = true;
    try {
      if (!this.acceptDocument(this.controller.getUrl())) { return; }
      const text: string = await this.controller.runJavaScript(DESKTOP_LOCALE_PROVIDER_READ);
      if (!this.current(run, epoch) || !this.hostVisible || !this.acceptDocument(this.controller.getUrl())) {
        return;
      }
      this.consume(text, generation);
    } catch (_) {
      if (this.current(run, epoch)) {
        this.noteMiss();
      }
    } finally {
      // 无条件释放单飞锁：`busy` 只由「唯一在飞的那次读取」自己清除。
      // 若在这里跟着世代走，旧读数作废后锁会永远留在 true，后续采样全部被挡。
      this.busy = false;
    }
  }

  private invalidateCatalog(): void {
    if (this.lastCatalog === undefined) { return; }
    this.lastCatalog = undefined;
    this.onCatalog(undefined, this.launchGeneration);
  }

  private invalidateDocument(failed: boolean): void {
    this.documentEpoch++;
    this.revision++;
    this.ready = false;
    this.loadFailed = failed;
    this.stop();
    this.invalidateCatalog();
  }

  private consume(text: string, generation: number): void {
    const state: string = getString(this.parseResult(text), 'state') ?? '';
    if (state === STATE_HIDDEN) {
      // 页面自称不可见：按缺读退避，**不停表**。
      // 真机复现：通用页向下滚、再滚回顶部后点「重置」，语言行一直停在 English。
      // 停表后只剩「可见性回调或世代变化」能救回来，而滚动裁切时那条回调不保证再来，
      // 目录于是永久冻结在重置前的快照。这里改成退避续采（整个窗口被隐藏时仍由
      // hostVisible 停表）；页面一旦回到可见，下一次 live 读数会把 misses 归零并恢复基频。
      this.noteMiss();
      return;
    }
    if (state === STATE_UNAVAILABLE) {
      this.invalidateCatalog();
      // 本页不会再暴露目录（装载器早已存在 / 脚本被闸门挡掉）：失败关闭，等下一次重启。
      this.stop();
      if (!this.warnedUnavailable) {
        this.warnedUnavailable = true;
        hilog.warn(DOMAIN, TAG, '页面不可观察语言运行时，停止采样（等导航或世代变化）');
      }
      return;
    }
    if (state !== STATE_LIVE) {
      this.invalidateCatalog();
      this.noteMiss();
      return;
    }
    const catalog: DesktopLocaleCatalog | undefined = parseDesktopLocaleCatalog(text);
    if (catalog === undefined) {
      this.noteMiss();
      return;
    }
    if (this.misses > 0) {
      // 从「读不到」回到「读得到」：立刻恢复基频，不用等退避周期走完。
      this.misses = 0;
      this.schedule();
    }
    if (sameDesktopLocaleCatalog(this.lastCatalog, catalog) && this.lastGeneration === generation) {
      return;
    }
    this.lastCatalog = catalog;
    this.lastGeneration = generation;
    this.onCatalog(catalog, generation);
  }

  private noteMiss(): void {
    this.misses++;
    if (this.misses === MISS_LIMIT) {
      // 只在跨过阈值的那一次重建定时器，避免每拍都 clear/setInterval。
      this.schedule();
    }
  }

  /** 窗口可见性（也包含"整个窗口被隐藏/最小化"）。 */
  private hostVisibility(isVisible: boolean): void {
    if (!this.alive || this.hostVisible === isVisible) {
      return;
    }
    this.hostVisible = isVisible;
    if (!isVisible) {
      this.stop();
      return;
    }
    this.schedule();
    this.sample().catch((): void => {});
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Web({ src: this.shellUrl, controller: this.controller, incognitoMode: true })
        .width(PROBE_SIZE)
        .height(PROBE_SIZE)
        .opacity(0)
        .focusable(false)
        .hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no')
        // 常规 Web 启动需要 DOM storage；数据库、文件与地理仍关闭，
        // incognito 将 Cookie 与 DOM storage 限于临时浏览上下文。
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(false)
        .fileAccess(false)
        .geolocationAccess(false)
        .mixedMode(MixedMode.None)
        // 窗口弹窗 / 新窗口 / 文件选择 / 脚本对话框一律就地关死。
        .allowWindowOpenMethod(false)
        .multiWindowAccess(false)
        .javaScriptOnDocumentStart(this.startScripts())
        .onPageBegin((_event: OnPageBeginEvent): void => {
          // 这里刻意**不清** loadFailed：失败页的 onPageEnd 可能晚于下一次 onPageBegin
          // 到达，清零会让它把 ready 又打开。loadFailed 只在 restart 的重载路径重置。
          this.documentEpoch++;
          this.revision++;
          this.ready = false;
          this.stop();
          this.invalidateCatalog();
        })
        .onRenderExited((_event: OnRenderExitedEvent): void => { this.invalidateDocument(true); })
        .onPageEnd((event: OnPageEndEvent): void => {
          if (!this.alive || this.loadFailed || !this.acceptDocument(event.url)) {
            return;
          }
          this.ready = true;
          this.misses = 0;
          this.schedule();
          this.sample().catch((): void => {});
        })
        .onErrorReceive((event: OnErrorReceiveEvent): void => {
          if (!event.request.isMainFrame() || !this.alive) {
            return;
          }
          this.invalidateDocument(true);
          // 退回空页：让下一次同 URL 的重启能真正触发导航（否则 src 未变不会重载）。
          this.shellUrl = 'about:blank';
        })
        .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
          if (!event.request.isMainFrame() || !this.alive || event.response.getResponseCode() < 400) {
            return;
          }
          this.invalidateDocument(true);
          // 退回空页：让下一次同 URL 的重启能真正触发导航（否则 src 未变不会重载）。
          this.shellUrl = 'about:blank';
        })
        .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.handleNavigation(event))
        .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
        .onShowFileSelector((event: OnShowFileSelectorEvent): boolean => {
          event.result.handleFileList([]);
          return true;
        })
        .onAlert((event: OnAlertEvent): boolean => { event.result.handleCancel(); return true; })
        .onConfirm((event: OnConfirmEvent): boolean => { event.result.handleCancel(); return true; })
        .onPrompt((event: OnPromptEvent): boolean => { event.result.handleCancel(); return true; })
    }
    .width(PROBE_SIZE)
    .height(PROBE_SIZE)
    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {
      this.hostVisibility(isVisible);
    })
  }
}
