/**
 * BrowserSurfaceHost —— DSHM 内嵌 ArkWeb 浏览器面（三端共享，2026-12-16）。
 *
 * 与宿主 `hostcore/app/dshm-browser-arkweb.cjs` + `/dshm-browser/*` 配套：
 *   · 宿主写 `<DSHM_HOME>/browser-arkweb/cmd-<id>.json`（tool/args/timeoutMs）；
 *   · 未使用时每 1000ms 轮询命令；浏览器面挂载/执行中 120ms，用 ArkWeb WebviewController 执行后写 `ack-<id>.json`；
 *   · 每 5 秒写 `status.json` 心跳（updatedAt/mounted/active/ready/url/title）；
 *   · 通过可见的 ArkWeb 面板覆盖在 WebApp 之上，用户能看到/接管浏览器（关闭按钮仅隐藏，
 *     页面实例保留，后续 browser_* 调用可继续）。
 *
 * 只解释 browser_* 工具白名单：navigate / get_tree / click / type / get_text / network /
 * tabs / select_tab / screenshot / close。不提供任意脚本执行入口；页面内容按不可信数据处理。
 * 组件挂在各端 WebApp 根 Stack 的最后，由平台层统一维护一份实现。
 */
import { webview } from '@kit.ArkWeb';
import { componentSnapshot, window } from '@kit.ArkUI';
import { fileIo as fs } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { image } from '@kit.ImageKit';
import { Fs, Radius } from '../ui/Tokens';

const TAG: string = 'BrowserSurface';
const DOMAIN: number = 0x0000;
const WEB_ID: string = 'dshm-browser-surface-web';
const CMD_POLL_ACTIVE_MS: number = 120;
const CMD_POLL_IDLE_MS: number = 1000;
const STATUS_MS: number = 5000;
const NAV_TIMEOUT_MS: number = 30000;
const EVAL_TIMEOUT_MS: number = 20000;
const MAX_SHOT_WIDTH: number = 1280;
const SHOT_QUALITY: number = 70;
const BRIDGE_PROTOCOL_VERSION: number = 1;

const TREE_SCRIPT: string = `(function(){try{
  var refs = new Map();
  window.__dshmRefs = refs;
  var out = [];
  var count = 0;
  function role(el){
    var r = el.getAttribute && el.getAttribute('role');
    if (r) return r;
    var t = el.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button') return 'button';
    if (t === 'input') {
      var ty = (el.type || 'text').toLowerCase();
      return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'search' ? 'searchbox' : ty === 'submit' ? 'button' : 'textbox';
    }
    if (t === 'textarea') return 'textbox';
    if (t === 'select') return 'combobox';
    if (/^h[1-6]$/.test(t)) return 'heading';
    return '';
  }
  function nameOf(el){
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.placeholder || el.alt || (el.textContent || '').trim().slice(0, 80) || '').trim();
  }
  function visible(el){
    try {
      var s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && el.offsetWidth > 0 && el.offsetHeight > 0;
    } catch (e) { return false; }
  }
  var INTERACTIVE = ['link', 'button', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'heading'];
  function walk(el, depth){
    if (count > 500 || !visible(el)) return;
    var r = role(el);
    if (INTERACTIVE.indexOf(r) >= 0) {
      var id = 'ref_' + (count + 1);
      count += 1;
      refs.set(id, el);
      out.push('  '.repeat(Math.min(depth, 8)) + '[' + id + '] ' + r + ' "' + nameOf(el) + '"');
    }
    if (count > 500) return;
    var children = el.children || [];
    for (var i = 0; i < children.length; i++) walk(children[i], depth + 1);
  }
  if (document.body) walk(document.body, 0);
  return JSON.stringify({ ok: true, tree: out.join('\\n') || '(empty)' });
}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}})()`;

const TEXT_SCRIPT: string = `(function(){try{
  var text = document.body ? document.body.innerText : '';
  return JSON.stringify({ ok: true, text: String(text || '').replace(/\\s+/g, ' ').trim().slice(0, 20000) });
}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}})()`;

const NETWORK_SCRIPT: string = `(function(){try{
  var out = [];
  var entries = [];
  try { entries = performance.getEntriesByType('resource') || []; } catch (e) { entries = []; }
  for (var i = Math.max(0, entries.length - 100); i < entries.length; i++) {
    var e = entries[i];
    out.push({
      name: String(e.name || '').slice(0, 300),
      initiatorType: String(e.initiatorType || ''),
      duration: Math.round(Number(e.duration) || 0),
      transferSize: Math.round(Number(e.transferSize) || 0)
    });
  }
  return JSON.stringify({ ok: true, entries: out });
}catch(e){return JSON.stringify({ok:true,entries:[]});}})()`;

interface BrowserCommand {
  id?: string;
  tool?: string;
  args?: Record<string, Object>;
  timeoutMs?: number;
}

interface StatusRecord {
  protocolVersion: number;
  updatedAt: number;
  mounted: boolean;
  active: boolean;
  ready: boolean;
  url: string;
  title: string;
  loading: boolean;
}

interface AckRecord {
  protocolVersion: number;
  id: string;
  ok: boolean;
  result?: Object;
  error?: string;
}

interface ToolErrorResult {
  ok: boolean;
  error: string;
}

interface NavigateResult {
  ok: boolean;
  tabId: number;
  url: string;
  load: string;
  via: string;
}

interface TabInfo {
  id: number;
  title: string;
  url: string;
  active: boolean;
}

interface TabsResult {
  ok: boolean;
  tabs: TabInfo[];
}

interface SelectTabResult {
  ok: boolean;
  tabId: number;
  active: boolean;
}

interface ScreenshotResult {
  ok: boolean;
  path: string;
  bytes: number;
  width: number;
  height: number;
}

interface CloseResult {
  ok: boolean;
}

function errorMessage(error: Object): string {
  const e = error as Error;
  if (e !== undefined && e !== null && typeof e.message === 'string' && e.message.length > 0) {
    return e.message;
  }
  return String(error);
}

@Component
export struct BrowserSurfaceHost {
  @State mounted: boolean = false;
  @State active: boolean = false;
  @State url: string = '';
  @State title: string = '';
  @State loading: boolean = false;
  private controller: webview.WebviewController = new webview.WebviewController();
  private controllerAttached: boolean = false;
  private pageReady: boolean = false;
  private filesDir: string = '';
  private queueDir: string = '';
  private pollTimer: number = -1;
  private statusTimer: number = -1;
  private busy: boolean = false;
  private initialUrl: string = '';
  private navigateWaiter: ((loaded: boolean) => void) | undefined = undefined;
  private navigateTimer: number = -1;

  aboutToAppear(): void {
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      this.filesDir = ctx.filesDir;
      this.queueDir = `${this.filesDir}/dsh/home/browser-arkweb`;
      this.ensureDir(this.queueDir);
      this.writeStatus();
      this.schedulePoll();
      this.statusTimer = setInterval((): void => {
        this.writeStatus();
      }, STATUS_MS);
      hilog.info(DOMAIN, TAG, 'BrowserSurfaceHost ready dir=%{public}s', this.queueDir);
    } catch (error) {
      hilog.warn(DOMAIN, TAG, 'BrowserSurfaceHost init failed: %{public}s', errorMessage(error));
    }
  }

  aboutToDisappear(): void {
    if (this.pollTimer !== -1) {
      clearTimeout(this.pollTimer);
      this.pollTimer = -1;
    }
    if (this.statusTimer !== -1) {
      clearInterval(this.statusTimer);
      this.statusTimer = -1;
    }
    if (this.navigateTimer !== -1) {
      clearTimeout(this.navigateTimer);
      this.navigateTimer = -1;
    }
    this.resolveNavigate(false);
  }

  build() {
    Stack() {
      if (this.mounted) {
        Column() {
          Row({ space: 8 }) {
            Text(this.loading ? '加载中…' : '应用内浏览器')
              .fontSize(12)
              .fontColor($r('sys.color.font_secondary'))
            Text(this.title.length > 0 ? this.title : this.url)
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            Button($r('app.string.platform_browser_back_to_chat'), { type: ButtonType.Normal })
              .borderRadius(Radius.M)
              .fontSize(Fs.CAPTION)
              .height(32)
              .backgroundColor($r('sys.color.background_secondary'))
              .fontColor($r('sys.color.font_primary'))
              .onClick((): void => {
                this.active = false;
                this.writeStatus();
              })
          }
          .width('100%')
          .padding({ left: 12, right: 12, top: 8, bottom: 8 })
          .backgroundColor($r('sys.color.background_primary'))

          Divider().color($r('sys.color.comp_divider'))
          Web({ src: this.initialUrl, controller: this.controller })
            .javaScriptAccess(true)
            .domStorageAccess(true)
            .fileAccess(false)
            .width('100%')
            .layoutWeight(1)
            .id(WEB_ID)
            .onControllerAttached((): void => {
              this.controllerAttached = true;
              hilog.info(DOMAIN, TAG, 'controller attached');
            })
            .onPageBegin((): void => {
              this.loading = true;
              this.pageReady = false;
              this.writeStatus();
            })
            .onPageEnd((event: OnPageEndEvent): void => {
              this.loading = false;
              this.pageReady = true;
              this.controllerAttached = true;
              if (event.url !== undefined && event.url.length > 0) {
                this.url = event.url;
              }
              this.title = this.title.length > 0 ? this.title : this.url;
              this.resolveNavigate(true);
              this.writeStatus();
            })
            .onTitleReceive((event: OnTitleReceiveEvent): void => {
              if (event.title !== undefined && event.title.length > 0) {
                this.title = event.title;
                this.writeStatus();
              }
            })
        }
        .width('100%')
        .height('100%')
        .backgroundColor($r('sys.color.background_primary'))
      }
    }
    .width('100%')
    .height('100%')
    .visibility(this.active ? Visibility.Visible : Visibility.Hidden)
    .hitTestBehavior(this.active ? HitTestMode.Default : HitTestMode.None)
    .zIndex(100)
  }

  // ————————————————————————— 宿主文件桥 —————————————————————————

  private ensureDir(dir: string): void {
    try {
      if (!fs.accessSync(dir)) {
        fs.mkdirSync(dir, true);
      }
    } catch (error) {
      try {
        fs.mkdirSync(dir, true);
      } catch (ignored) { /* 下轮重试 */ }
    }
  }

  private writeText(path: string, text: string): void {
    const temp: string = `${path}.${Date.now()}.tmp`;
    const file: fs.File = fs.openSync(temp, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(file.fd, text);
    } finally {
      fs.closeSync(file);
    }
    fs.renameSync(temp, path);
  }

  private writeStatus(): void {
    if (this.queueDir.length === 0) {
      return;
    }
    try {
      this.ensureDir(this.queueDir);
      const status: StatusRecord = {
        protocolVersion: BRIDGE_PROTOCOL_VERSION,
        updatedAt: Date.now(),
        mounted: this.mounted,
        active: this.active,
        ready: this.pageReady && this.controllerAttached,
        url: this.url,
        title: this.title,
        loading: this.loading
      };
      this.writeText(`${this.queueDir}/status.json`, JSON.stringify(status));
    } catch (error) {
      // 状态心跳失败不阻塞浏览器
    }
  }

  /** 空闲慢轮询、浏览器挂载或执行命令时快轮询；避免未使用浏览器时每 120ms 扫目录。 */
  private schedulePoll(): void {
    if (this.pollTimer !== -1) {
      return;
    }
    const delay: number = (this.mounted || this.busy) ? CMD_POLL_ACTIVE_MS : CMD_POLL_IDLE_MS;
    this.pollTimer = setTimeout((): void => {
      this.pollTimer = -1;
      this.pollOnce();
      this.schedulePoll();
    }, delay);
  }

  private pollOnce(): void {
    if (this.busy || this.queueDir.length === 0) {
      return;
    }
    let names: string[] = [];
    try {
      names = fs.listFileSync(this.queueDir);
    } catch (error) {
      return;
    }
    let candidate: string = '';
    for (let i = 0; i < names.length; i++) {
      const name: string = names[i];
      if (name.startsWith('cmd-') && name.endsWith('.json')
        && (candidate.length === 0 || name < candidate)) {
        candidate = name;
      }
    }
    if (candidate.length === 0) {
      return;
    }
    const cmdPath: string = `${this.queueDir}/${candidate}`;
    this.busy = true;
    this.consumeCommand(cmdPath).catch((error: Object): void => {
      hilog.warn(DOMAIN, TAG, 'consume command failed: %{public}s', errorMessage(error));
    }).finally((): void => {
      this.busy = false;
    });
  }

  private async consumeCommand(cmdPath: string): Promise<void> {
    let command: BrowserCommand | undefined = undefined;
    try {
      command = JSON.parse(fs.readTextSync(cmdPath)) as BrowserCommand;
    } catch (error) {
      const rawName: string = cmdPath.substring(cmdPath.lastIndexOf('/') + 1);
      const badId: string = rawName.startsWith('cmd-') ? rawName.substring(4, rawName.length - 5) : '';
      if (badId.length > 0) {
        this.writeAck(badId, false, undefined, `malformed command: ${errorMessage(error)}`);
      }
      this.unlinkQuietly(cmdPath);
      return;
    }
    const id: string = typeof command.id === 'string' ? command.id : '';
    if (id.length === 0) {
      this.unlinkQuietly(cmdPath);
      return;
    }
    let result: Object | undefined = undefined;
    let ok: boolean = true;
    let failure: string = '';
    try {
      result = await this.dispatch(command);
    } catch (error) {
      ok = false;
      failure = errorMessage(error);
    }
    this.writeAck(id, ok, result, failure);
    this.unlinkQuietly(cmdPath);
    this.writeStatus();
  }

  private writeAck(id: string, ok: boolean, result: Object | undefined, error: string): void {
    const ack: AckRecord = { protocolVersion: BRIDGE_PROTOCOL_VERSION, id: id, ok: ok };
    if (ok) {
      if (result !== undefined) {
        ack.result = result;
      }
    } else {
      ack.error = error.length > 0 ? error : 'browser command failed';
    }
    try {
      this.writeText(`${this.queueDir}/ack-${id}.json`, JSON.stringify(ack));
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'write ack failed: %{public}s', errorMessage(e));
    }
  }

  private unlinkQuietly(path: string): void {
    try {
      fs.unlinkSync(path);
    } catch (error) {
      // 文件可能已不在
    }
  }

  // ————————————————————————— 工具分发 —————————————————————————

  private async dispatch(command: BrowserCommand): Promise<Object> {
    const tool: string = typeof command.tool === 'string' ? command.tool : '';
    const args: Record<string, Object> = command.args !== undefined && command.args !== null ? command.args : {};
    hilog.info(DOMAIN, TAG, 'browser command tool=%{public}s', tool);
    if (tool === 'navigate') {
      const url: string = typeof args['url'] === 'string' ? args['url'] as string : '';
      if (!/^https?:\/\//.test(url)) {
        throw new Error('navigate: url 必须是 http(s) 绝对地址');
      }
      return await this.opNavigate(url);
    }
    if (tool === 'close') {
      this.active = false;
      this.writeStatus();
      const closeResult: CloseResult = { ok: true };
      return closeResult;
    }
    if (tool === 'tabs') {
      const tab: TabInfo = {
        id: 1,
        title: this.title.length > 0 ? this.title : this.url,
        url: this.url,
        active: true
      };
      const tabsResult: TabsResult = { ok: true, tabs: [tab] };
      return tabsResult;
    }
    if (tool === 'select_tab') {
      const rawId: Object | undefined = args['tabId'];
      const tabId: number = typeof rawId === 'number' ? rawId as number : Number(rawId);
      const result: SelectTabResult = { ok: tabId === 1, tabId: tabId, active: tabId === 1 };
      return result;
    }
    if (tool === 'screenshot') {
      return await this.opScreenshot();
    }
    if (tool === 'get_tree') {
      return await this.evalJson(TREE_SCRIPT);
    }
    if (tool === 'get_text') {
      return await this.evalJson(TEXT_SCRIPT);
    }
    if (tool === 'network') {
      return await this.evalJson(NETWORK_SCRIPT);
    }
    if (tool === 'click') {
      const ref: string = typeof args['ref'] === 'string' ? args['ref'] as string : '';
      if (ref.length === 0) {
        throw new Error('click: ref 不能为空');
      }
      return await this.evalJson(this.clickScript(ref));
    }
    if (tool === 'type') {
      const ref: string = typeof args['ref'] === 'string' ? args['ref'] as string : '';
      const text: string = typeof args['text'] === 'string' ? args['text'] as string : String(args['text'] ?? '');
      if (ref.length === 0) {
        throw new Error('type: ref 不能为空');
      }
      return await this.evalJson(this.typeScript(ref, text));
    }
    if (tool === 'cdp_eval') {
      const expression: string = typeof args['expression'] === 'string' ? args['expression'] as string : '';
      if (expression.length === 0) {
        throw new Error('cdp_eval: expression 不能为空');
      }
      return await this.evalExpression(expression);
    }
    throw new Error(`不支持的浏览器工具：${tool}`);
  }

  private clickScript(ref: string): string {
    const refLiteral: string = JSON.stringify(ref);
    return `(function(){try{
      var ref = ${refLiteral};
      var refs = window.__dshmRefs;
      if (!refs) return JSON.stringify({ ok: false, error: 'no tree yet — call get_tree first' });
      var el = refs.get(ref);
      if (!el) return JSON.stringify({ ok: false, error: 'ref not found: ' + ref });
      try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
      el.click();
      return JSON.stringify({ ok: true, clicked: ref, tag: el.tagName.toLowerCase(), text: (el.textContent || '').trim().slice(0, 60) });
    }catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}})()`;
  }

  private typeScript(ref: string, text: string): string {
    const refLiteral: string = JSON.stringify(ref);
    const textLiteral: string = JSON.stringify(text);
    return `(function(){try{
      var ref = ${refLiteral};
      var value = ${textLiteral};
      var refs = window.__dshmRefs;
      if (!refs) return JSON.stringify({ ok: false, error: 'no tree yet — call get_tree first' });
      var el = refs.get(ref);
      if (!el) return JSON.stringify({ ok: false, error: 'ref not found: ' + ref });
      try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
      try { el.focus(); } catch (e) {}
      try {
        var tag = el.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea') {
          var proto = tag === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
          var desc = Object.getOwnPropertyDescriptor(proto, 'value');
          if (desc && desc.set) desc.set.call(el, value);
          else el.value = value;
        } else if (el.isContentEditable) {
          el.textContent = value;
        } else {
          el.textContent = value;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {
        return JSON.stringify({ ok: false, error: String(e && e.message || e) });
      }
      return JSON.stringify({ ok: true, ref: ref, text: value, tag: el.tagName.toLowerCase() });
    }catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}})()`;
  }

  private async opNavigate(url: string): Promise<Object> {
    this.url = url;
    this.title = url;
    this.loading = true;
    this.active = true;
    this.pageReady = false;
    if (!this.mounted) {
      this.initialUrl = url;
      this.mounted = true;
      this.writeStatus();
      const loaded: boolean = await this.waitForPage(NAV_TIMEOUT_MS);
      if (!loaded) {
        throw new Error('页面加载超时：' + url);
      }
      const result: NavigateResult = { ok: true, tabId: 1, url: this.url, load: 'complete', via: 'arkweb' };
      return result;
    }
    for (let i = 0; i < 50 && !this.controllerAttached; i++) {
      await this.delay(60);
    }
    if (!this.controllerAttached) {
      throw new Error('ArkWeb 控制器尚未就绪，请稍后重试');
    }
    this.writeStatus();
    try {
      this.controller.loadUrl(url);
    } catch (error) {
      throw new Error(`页面导航失败：${errorMessage(error)}`);
    }
    const loaded: boolean = await this.waitForPage(NAV_TIMEOUT_MS);
    if (!loaded) {
      throw new Error('页面加载超时：' + url);
    }
    const result: NavigateResult = { ok: true, tabId: 1, url: this.url, load: 'complete', via: 'arkweb' };
    return result;
  }

  private delay(ms: number): Promise<void> {
    return new Promise<void>((resolve: () => void): void => {
      setTimeout((): void => {
        resolve();
      }, ms);
    });
  }

  private waitForPage(timeoutMs: number): Promise<boolean> {
    this.resolveNavigate(false);
    return new Promise<boolean>((resolve: (loaded: boolean) => void): void => {
      this.navigateWaiter = resolve;
      this.navigateTimer = setTimeout((): void => {
        this.resolveNavigate(false);
      }, timeoutMs);
    });
  }

  private resolveNavigate(loaded: boolean): void {
    if (this.navigateTimer !== -1) {
      clearTimeout(this.navigateTimer);
      this.navigateTimer = -1;
    }
    const waiter: ((loaded: boolean) => void) | undefined = this.navigateWaiter;
    this.navigateWaiter = undefined;
    if (waiter !== undefined) {
      waiter(loaded);
    }
  }

  private async evalJson(script: string): Promise<Object> {
    if (!this.pageReady) {
      throw new Error('浏览器页面尚未就绪：先调用 browser_navigate 打开页面');
    }
    let raw: string = '';
    try {
      raw = await Promise.race<string>([
        this.controller.runJavaScript(script),
        new Promise<string>((_resolve: (value: string) => void, reject: (reason: Object) => void): void => {
          setTimeout((): void => {
            reject(new Error('页面脚本执行超时'));
          }, EVAL_TIMEOUT_MS);
        })
      ]);
    } catch (error) {
      throw new Error(`页面脚本执行失败：${errorMessage(error)}`);
    }
    if (typeof raw !== 'string' || raw.length === 0) {
      throw new Error('页面脚本没有返回结果');
    }
    try {
      return JSON.parse(raw) as Object;
    } catch (error) {
      throw new Error(`页面脚本返回了无法解析的结果：${raw.substring(0, 200)}`);
    }
  }

  private async evalExpression(expression: string): Promise<Object> {
    if (!this.pageReady) {
      throw new Error('浏览器页面尚未就绪');
    }
    const script: string = `(function(){try{var v=(0,eval)(${JSON.stringify(expression)});return JSON.stringify({ok:true,value:v===undefined?null:v});}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}})()`;
    return await this.evalJson(script);
  }

  private async opScreenshot(): Promise<Object> {
    if (!this.mounted || !this.active) {
      throw new Error('浏览器面未显示，无法截图：请先调用 browser_navigate 打开页面并保持应用在前台');
    }
    let pixelMap: image.PixelMap | undefined = undefined;
    let firstError: string = '';
    try {
      pixelMap = await componentSnapshot.get(WEB_ID);
    } catch (error) {
      firstError = errorMessage(error);
    }
    if (pixelMap === undefined) {
      try {
        const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
        const win: window.Window = await window.getLastWindow(ctx);
        pixelMap = await win.snapshot();
      } catch (error) {
        throw new Error(`页面截图失败：${firstError.length > 0 ? firstError : errorMessage(error)}`);
      }
    }
    try {
      const info: image.ImageInfo = await pixelMap.getImageInfo();
      const originalWidth: number = info.size.width;
      if (originalWidth > MAX_SHOT_WIDTH) {
        const scale: number = MAX_SHOT_WIDTH / originalWidth;
        await pixelMap.scale(scale, scale);
      }
      const packer: image.ImagePacker = image.createImagePacker();
      const buffer: ArrayBuffer = await packer.packing(pixelMap, { format: 'image/jpeg', quality: SHOT_QUALITY });
      const finalInfo: image.ImageInfo = await pixelMap.getImageInfo();
      const dir: string = `${this.filesDir}/dsh/home/screenshots`;
      this.ensureDir(dir);
      const path: string = `${dir}/browser-${Date.now()}.jpeg`;
      const file: fs.File = fs.openSync(path, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(file.fd, buffer);
      } finally {
        fs.closeSync(file);
      }
      const result: ScreenshotResult = {
        ok: true,
        path: path,
        bytes: buffer.byteLength,
        width: finalInfo.size.width,
        height: finalInfo.size.height
      };
      return result;
    } finally {
      try {
        await pixelMap.release();
      } catch (error) {
        // 释放失败不影响截图结果
      }
    }
  }
}
