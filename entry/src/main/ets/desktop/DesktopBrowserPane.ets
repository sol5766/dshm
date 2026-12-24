import { webview } from '@kit.ArkWeb';
import { accessibility } from '@kit.AccessibilityKit';
import { openExternalUrl } from 'platform';
import { Fs, Radius } from 'appstate';
import { DESKTOP_BROWSER_PROBLEM_CREDENTIALS, DESKTOP_BROWSER_PROBLEM_EMPTY,
  DESKTOP_BROWSER_PROBLEM_INVALID, DESKTOP_BROWSER_PROBLEM_SCHEME, DESKTOP_BROWSER_PROBLEM_SELF,
  DesktopBrowserAddress, desktopBrowserAddress, workspaceBrowserRequest } from './DesktopBrowserAddress';
import { DesktopBrowserHistory, desktopBrowserHistory, selectDesktopBrowserHistory, settleDesktopBrowserHistory,
  visitDesktopBrowserHistory } from './DesktopBrowserHistory';
import { desktopFocusBox } from './DesktopFocus';

@Component
struct DesktopBrowserTool {
  icon: Resource = $r('app.media.dsh_browser_globe_outline');
  label: Resource = $r('app.string.desktop_browser_title');
  nodeKey: string = '';
  iconSize: number = 14;
  @Prop usable: boolean = false;
  // WebUI Browser.module.css:72-83 `.addressGo{visibility:hidden}` + `.addressBox:focus-within .addressGo{visibility:visible}`：
  // 用 Visibility.Hidden 而不是 None，保留 28vp 占位，地址文字不会被撑宽。
  @Prop shown: boolean = true;
  @State private hovered: boolean = false;
  activate: () => void = (): void => {};

  // WebUI Browser.module.css:22-47：`.tool` color label-secondary；
  // `@media(hover:hover) .tool:hover:not(:disabled)` → color label-primary + background interactive-bg-hover；
  // `.tool:disabled` → color label-quaternary（原生无 quaternary 令牌，取最接近的 font_tertiary）。
  private iconColor(): ResourceColor {
    if (!this.usable) { return $r('sys.color.font_tertiary'); }
    return this.hovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary');
  }

  build() {
    Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(this.icon).width(this.iconSize).height(this.iconSize).supportSvg2(true)
        .colorFilter(this.iconColor())
        .accessibilityLevel('no')
    }.key(this.nodeKey).width(28).height(28).padding(0).borderRadius(Radius.S)
      .backgroundColor(this.hovered && this.usable ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .hoverEffect(HoverEffect.None)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      // Visibility.Hidden 仍可能被 ArkUI 纳入 Tab 焦点序列；Go 只在 shown && usable 时可聚焦。
      .focusable(this.shown && this.usable)
      .visibility(this.shown ? Visibility.Visible : Visibility.Hidden)
      .onHover((hovered: boolean): void => { this.hovered = hovered && this.usable; })
      .accessibilityText(this.label).enabled(this.usable).onClick(this.activate)
  }
}

@Component
export struct DesktopBrowserPane {
  @Prop address: string = '';
  @Prop savedHistory?: DesktopBrowserHistory = undefined;
  @Prop restore: boolean = false;
  @Prop workspaceOrigin: string = '';
  onNavigated: (href: string, title: string, history: DesktopBrowserHistory) => void =
    (_href: string, _title: string, _history: DesktopBrowserHistory): void => {};
  onPageShortcut: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;
  bindRefresh: (refresh: () => boolean) => (() => void) = (_refresh: () => boolean): (() => void) => () => {};
  @State private source: string = '';
  @State private current: string = '';
  @State private draft: string = '';
  @State private savedAddress: string = '';
  @State @Watch('addressStateChanged') private loading: boolean = false;
  @State @Watch('addressStateChanged') private problem: ResourceStr = '';
  @State private canBack: boolean = false;
  @State private canForward: boolean = false;
  @State private addressFocused: boolean = false;
  @State private restoreHovered: boolean = false;
  private controller: webview.WebviewController = new webview.WebviewController();
  private unbindRefresh?: () => void;
  private history: DesktopBrowserHistory = { entries: [], index: -1 };
  private pendingHistory?: DesktopBrowserHistory;
  private nativeIndex: number = -1;
  private startedHref: string = '';
  private mounted: boolean = false;
  private announcedProblem: string = '';
  private announcedLoading: boolean = false;

  /**
   * BrowserBody.tsx:113-117：失败 `role="alert"`、加载中 `role="status"`。原生只在状态变化时播报一次，
   * 重复的同一错误不重播；清空后复位，下一次失败可以再播。
   */
  private addressStateChanged(): void {
    if (!this.mounted) { return; }
    if (!this.hasProblem()) { this.announcedProblem = ''; }
    else {
      const message = this.problem;
      const key = typeof message === 'string' ? 'text:' + message : 'res:' + message.id;
      if (key !== this.announcedProblem) {
        this.announcedProblem = key;
        this.announce(message);
      }
    }
    if (this.loading && !this.announcedLoading) {
      this.announcedLoading = true;
      this.announce($r('app.string.desktop_browser_loading'));
    } else if (!this.loading) {
      this.announcedLoading = false;
    }
  }

  private announce(message: ResourceStr): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
    else { event.textResourceAnnouncedForAccessibility = message; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  aboutToAppear(): void {
    this.mounted = true;
    this.history = desktopBrowserHistory(this.savedHistory?.entries, this.savedHistory?.index,
      this.address, this.workspaceOrigin);
    this.savedAddress = this.history.entries[this.history.index] ?? '';
    this.unbindRefresh = this.bindRefresh(this.refresh);
    this.draft = this.savedAddress;
    if (this.savedAddress && !this.restore) { this.navigate(this.savedAddress); }
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.pendingHistory = undefined;
    this.unbindRefresh?.();
    this.unbindRefresh = undefined;
  }

  private readonly refresh = (): boolean => {
    if (!this.mounted) { return false; }
    if (!this.source) { return this.restore && !!this.savedAddress && this.navigate(this.savedAddress); }
    try {
      this.controller.refresh();
      return true;
    } catch (_) { return false; }
  };

  private navigate(address: string): boolean {
    if (!this.mounted) { return false; }
    const page = desktopBrowserAddress(address, this.workspaceOrigin);
    this.problem = this.browserProblem(page.problem);
    if (!page.href) { return false; }
    if (this.source && this.current === page.href && this.pendingHistory === undefined) { return this.refresh(); }
    return this.requestNavigation(page, visitDesktopBrowserHistory(this.history, page.href));
  }

  private requestNavigation(page: DesktopBrowserAddress, history: DesktopBrowserHistory, nativeStep: number = 0): boolean {
    this.pendingHistory = history;
    this.startedHref = '';
    this.problem = '';
    this.draft = page.href;
    this.current = page.href;
    this.loading = true;
    try {
      if (!this.source) { this.source = page.href; }
      else if (nativeStep < 0) { this.controller.backward(); }
      else if (nativeStep > 0) { this.controller.forward(); }
      else { this.controller.loadUrl(page.href); }
      return true;
    } catch (_) {
      this.navigationFailed($r('app.string.desktop_browser_page_failed'));
      return false;
    }
  }

  private nativeHistory(): webview.BackForwardList | undefined {
    try {
      const history = this.controller.getBackForwardEntries();
      if (history.currentIndex >= 0 && history.currentIndex < history.size) { return history; }
    } catch (_) {}
    return undefined;
  }

  private moveHistory(direction: number): void {
    if (!this.mounted || !this.source || this.loading) { return; }
    const next = selectDesktopBrowserHistory(this.history, this.history.index + direction);
    if (next === this.history) { return; }
    const page = desktopBrowserAddress(next.entries[next.index], this.workspaceOrigin, false);
    if (!page.href) { return; }
    const native = this.nativeHistory();
    const neighbor = (native?.currentIndex ?? -1) + direction;
    let nativeStep = 0;
    if (native !== undefined && neighbor >= 0 && neighbor < native.size) {
      try {
        const previous = desktopBrowserAddress(native.getItemAtIndex(neighbor).historyUrl, this.workspaceOrigin, false);
        if (previous.href === page.href) { nativeStep = direction; }
      } catch (_) {}
    }
    this.requestNavigation(page, next, nativeStep);
  }

  /** 地址校验的原因代码翻译成文案；未知代码按原文显示。 */
  private browserProblem(code: string): ResourceStr {
    switch (code) {
      case DESKTOP_BROWSER_PROBLEM_EMPTY: return $r('app.string.desktop_browser_problem_empty');
      case DESKTOP_BROWSER_PROBLEM_INVALID: return $r('app.string.desktop_browser_problem_invalid');
      case DESKTOP_BROWSER_PROBLEM_SCHEME: return $r('app.string.desktop_browser_problem_scheme');
      case DESKTOP_BROWSER_PROBLEM_CREDENTIALS: return $r('app.string.desktop_browser_problem_credentials');
      case DESKTOP_BROWSER_PROBLEM_SELF: return $r('app.string.desktop_browser_problem_self');
      default: return code;
    }
  }

  /** 资源与字符串混存，用长度判断是否要显示失败提示。 */
  private hasProblem(): boolean {
    return typeof this.problem === 'string' ? this.problem.length > 0 : true;
  }

  private navigationFailed(problem: ResourceStr): void {
    this.pendingHistory = undefined;
    this.startedHref = '';
    this.loading = false;
    this.problem = problem;
  }

  private finished(href: string): void {
    const page = desktopBrowserAddress(href, this.workspaceOrigin, false);
    if (!this.mounted || !page.href) { return; }
    const pending = this.pendingHistory;
    if (pending !== undefined && pending.entries[pending.index] !== page.href && this.startedHref !== page.href) { return; }
    try {
      const actual = desktopBrowserAddress(this.controller.getUrl(), this.workspaceOrigin, false).href;
      if (actual && actual !== page.href) { return; }
    } catch (_) {}
    const index = this.nativeHistory()?.currentIndex ?? -1;
    if (pending !== undefined) {
      this.history = settleDesktopBrowserHistory(pending, page.href);
    } else if (index >= 0 && this.nativeIndex >= 0) {
      const offset = index - this.nativeIndex;
      const selected = this.history.index + offset;
      if (offset === 0) { this.history = settleDesktopBrowserHistory(this.history, page.href); }
      else if (this.history.entries[selected] === page.href) {
        this.history = selectDesktopBrowserHistory(this.history, selected);
      } else { this.history = visitDesktopBrowserHistory(this.history, page.href); }
    } else {
      this.history = visitDesktopBrowserHistory(this.history, page.href);
    }
    this.nativeIndex = index;
    this.pendingHistory = undefined;
    this.startedHref = '';
    this.loading = false;
    this.current = page.href;
    this.draft = page.href;
    this.canBack = this.history.index > 0;
    this.canForward = this.history.index < this.history.entries.length - 1;
    this.onNavigated(page.href, page.title, this.history);
  }

  private intercept(event: OnLoadInterceptEvent): boolean {
    const href = event.data.getRequestUrl();
    if (href === 'about:blank') { return false; }
    const target = desktopBrowserAddress(href, this.workspaceOrigin, false);
    if (target.href) {
      if (event.data.isMainFrame() && event.data.isRedirect()) { this.startedHref = target.href; }
      return false;
    }
    if (event.data.isMainFrame()) {
      this.navigationFailed(this.browserProblem(target.problem));
    }
    return true;
  }

  private interceptWorkspace(event: OnInterceptRequestEvent): WebResourceResponse | null {
    if (!workspaceBrowserRequest(event.request.getRequestUrl(), this.workspaceOrigin)) { return null; }
    const response = new WebResourceResponse();
    response.setResponseCode(403);
    response.setReasonMessage('Forbidden');
    response.setResponseMimeType('text/plain');
    response.setResponseData('Forbidden');
    return response;
  }

  build() {
    Column() {
      Row({ space: 4 }) {
        DesktopBrowserTool({ icon: $r('app.media.dsh_browser_chevron_left_outline'), label: $r('app.string.desktop_browser_back'),
          nodeKey: 'desktopBrowserBack', iconSize: 14, usable: this.canBack && !this.loading,
          activate: (): void => { this.moveHistory(-1); } })
        DesktopBrowserTool({ icon: $r('app.media.dsh_browser_chevron_right_outline'), label: $r('app.string.desktop_browser_forward'),
          nodeKey: 'desktopBrowserForward', iconSize: 14, usable: this.canForward && !this.loading,
          activate: (): void => { this.moveHistory(1); } })
        DesktopBrowserTool({ icon: $r('app.media.dsh_browser_refresh_outline'), label: $r('app.string.desktop_browser_reload'),
          nodeKey: 'desktopBrowserReload', iconSize: 16, usable: !!this.source || (this.restore && !!this.savedAddress),
          activate: (): void => { this.refresh(); } })
        Row() {
          // WebUI Browser.module.css:60-70 `.address{font:var(--dsw-font-xxs-12);padding:0 34px 0 9px}` → 字号 12；
          // 右侧 34 = Go 钮 28 + 内距 6（原右 3 仅 31）。
          TextInput({ text: this.draft, placeholder: $r('app.string.desktop_browser_address') }).key('desktopBrowserAddress')
            .layoutWeight(1).height(28).fontSize(Fs.CAPTION).padding({ left: 9, right: 6 })
            .backgroundColor(Color.Transparent).enterKeyType(EnterKeyType.Go)
            .onFocus((): void => { this.addressFocused = true; })
            .onBlur((): void => { this.addressFocused = false; })
            .onKeyPreIme((event: KeyEvent): boolean => this.onPageShortcut(event))
            .onChange((text: string): void => { this.draft = text; })
            .onSubmit((): void => { this.navigate(this.draft); })
            // BrowserBody.tsx:93-94：地址 input 有 aria-label；错误态由 addressStateChanged 播报。
            .accessibilityText($r('app.string.desktop_browser_address'))
          // Go 只在地址栏聚焦（或已有输入）时可见，同 Browser.module.css:72-83。
          DesktopBrowserTool({ icon: $r('app.media.dsh_browser_link_outline'), label: $r('app.string.desktop_browser_go'),
            nodeKey: 'desktopBrowserGo', iconSize: 16, usable: !!this.draft.trim(),
            shown: this.addressFocused || this.draft.trim().length > 0,
            activate: (): void => { this.navigate(this.draft); } })
        }.layoutWeight(1).borderRadius(Radius.S)
          // WebUI Browser.module.css:60-70 `background:var(--dsw-alias-bg-layer-1)` + `border:0.5px solid var(--dsw-alias-border-l2)`
          // → 底色 desktop_surface_layer1（bg-layer-1：亮 #FFFFFF / 暗 #232324），描边 desktop_hairline_l2（l2：亮 10% / 暗 12%）。
          .backgroundColor($r('app.color.desktop_surface_layer1'))
          // WebUI Browser.module.css:115-118 `.address:focus{outline:1px solid state-business-primary;outline-offset:-1}`
          // → 聚焦时整圈描边换 desktop_state_business_primary（deepseek-500/400）并加粗到 1（offset -1 即描边压在内缘），失焦回 0.5 l2 发丝线。
          .border({ width: this.addressFocused ? 1 : 0.5,
            color: this.addressFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l2') })
        DesktopBrowserTool({ icon: $r('app.media.dsh_browser_right_up_outline'), label: $r('app.string.desktop_browser_external'),
          nodeKey: 'desktopBrowserExternal', iconSize: 14, usable: !!(this.current || this.savedAddress), activate: (): void => {
            openExternalUrl(this.current || this.savedAddress).then((ok: boolean): void => {
              if (!ok) { this.problem = $r('app.string.desktop_browser_open_failed'); }
            });
          } })
      }.width('100%').padding({ top: 5, bottom: 5, left: 6, right: 6 })
        // WebUI Browser.module.css:11-19 `.toolbar{border-bottom:0.5px solid var(--dsw-alias-border-l3)}`
        // → 工具栏 0.5 底边取 desktop_chrome_divider（border-l3：亮 #1F000000 / 暗 #29FFFFFF；高度 28+5+5=38 已一致）。
        .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_chrome_divider') })
      if (this.hasProblem()) {
        // WebUI Browser.module.css:218-224 `.failure{padding:6px 12px;color:var(--dsw-alias-state-error-primary);
        // font:11px/14px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}`
        // → 11 号、文字 desktop_state_error_primary（亮 #EC1313 / 暗 #F25A5A）、内边距 6·12；
        // 底 desktop_state_error_background（同一错误色 8%：亮 #14EC1313 / 暗 #14F25A5A）。
        Text(this.problem).key('desktopBrowserProblem').fontSize(Fs.MICRO).width('100%')
          .padding({ top: 6, bottom: 6, left: 12, right: 12 })
          .fontColor($r('app.color.desktop_state_error_primary'))
          .backgroundColor($r('app.color.desktop_state_error_background'))
      }
      if (this.source) {
        if (this.loading) {
          Progress({ value: 25, total: 100, type: ProgressType.Linear }).width('100%')
            .accessibilityText($r('app.string.desktop_browser_loading'))
        }
        Web({ src: this.source, controller: this.controller, incognitoMode: true }).key('desktopBrowserPage')
          .width('100%').layoutWeight(1)
          .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
          .onInterceptKeyEvent((event: KeyEvent): boolean => this.onPageShortcut(event))
          .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
          .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null => this.interceptWorkspace(event))
          .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
          .onPageBegin((event: OnPageBeginEvent): void => {
            const page = desktopBrowserAddress(event.url, this.workspaceOrigin, false);
            if (page.href) { this.startedHref = page.href; }
            this.problem = '';
            this.loading = true;
          })
          .onPageEnd((event: OnPageEndEvent): void => { this.finished(event.url); })
          .onErrorReceive((event: OnErrorReceiveEvent): void => {
            if (event.request.isMainFrame()) {
              this.navigationFailed($r('app.string.desktop_browser_page_failed'));
            }
          })
      } else if (this.restore && this.savedAddress) {
        // Browser.module.css:151-188 `.restore{gap:10;padding:24;text-align:center}`：
        // restoreLabel 12/tertiary（margin-top:auto）、restoreTitle 13/500、restoreUrl 12/secondary，末元素 margin-bottom:auto。
        Column({ space: 10 }) {
          Blank()
          Text($r('app.string.desktop_browser_previous')).fontSize(Fs.CAPTION)
            .fontColor($r('app.color.desktop_surface_label_tertiary')).textAlign(TextAlign.Center)
          Text(this.savedAddress).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_secondary'))
            .textAlign(TextAlign.Center).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
          // BrowserBody.tsx:124-126 `Button variant="primary" size="sm"`：Button.module.css `.sm`(h28/r8/12-18/pad 0 10) +
          // `.primary`(label-primary 底/foreground 字/hover primary-hover/disabled .4)。
          Button($r('app.string.desktop_browser_restore'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopBrowserRestore').focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .height(28).borderRadius(Radius.S).padding({ left: 10, right: 10, top: 0, bottom: 0 })
            .backgroundColor(this.restoreHovered ? $r('app.color.desktop_approval_primary_hover') :
              $r('app.color.desktop_action_fill'))
            .onHover((hovered: boolean): void => { this.restoreHovered = hovered; })
            .onClick((): void => { this.navigate(this.savedAddress); }).hoverEffect(HoverEffect.None)
          Blank()
        }.width('100%').layoutWeight(1).alignItems(HorizontalAlign.Center).padding(24)
      } else {
        // Browser.module.css:206-216 `.start{padding:24;color:label-tertiary;font:xs-13}`。
        Column() {
          Text($r('app.string.desktop_browser_start')).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_tertiary'))
            .textAlign(TextAlign.Center)
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center).padding(24)
      }
    }.width('100%').height('100%')
  }
}
