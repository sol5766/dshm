import { webview } from '@kit.ArkWeb';
import { url } from '@kit.ArkTS';
import { getBoolean, getString, parseJson } from 'connection';
import {
  DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER,
  desktopNativeConversationRegionMode, desktopNativePluginOrigin, desktopNativePluginTarget
} from './DesktopNativePluginSurface';

/**
 * 会话整域回退面宿主（第五轮）。
 *
 * 会话头 / 会话正文在原生是 ArkUI 自绘；第三方插件往这些槽位
 * 注册内容时，原生这边此前只能整页切回 WebUI。本组件把**真实原版**的整段区域挂到原生
 * 同一位置：
 *
 *   · 页面（同源沙箱 ArkWeb，同一个 `launchUrl`）在文档开始只写两样东西：宿主形态
 *     `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` 与**精确**会话 id
 *     `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`；
 *   · 伴生侧按槽位包装（含 `data-slot-item` / `data-slot-children` /
 *     `data-slot-factory-children` 各注册项）的 `data-plugin` 判定"是否有第三方注册"，
 *     命中才让该子树可见；
 *   · 本组件轮询 `snapshot()`，只有 `ready && sessionId === 注入值` 时才露出 Web 并把
 *     `onRegionReady(true, 槽名, 模块)` 交给父级去**收起原生 UI**（顶层替换）；
 *   · 同一份快照还带 `regionBody`：头部探针页据此经 `onRegionBodyRegistered` 让父级
 *     只在正文确有第三方注册时按需再挂一块正文 WebView（空注册不常驻第二块页面）；
 *     该正文信号**不依赖整域 `ready`**：头部仍是 stock、页面报 `region-native-fallback`
 *     时 `ready=false` 但 `regionBody=true` 仍要能按需挂出正文面（仅正文插件正例）；
 *   · 页面报 `region-native-fallback`（槽在屏但仍是 stock 注册）或尚未就绪时恒为
 *     `ready=false`，父级继续画原生 —— 这就是"无插件原生兜底"。
 *
 * 安全边界：只对同源页面开启 JavaScript 与 DOM 存储（与 DesktopSettingsDomainSlot 一致）；
 * 不注册任何 JavaScript 代理、不开放文件 / 数据库 / 定位 / 多窗 / 混合内容能力，权限请求一律拒绝；
 * 主帧只允许与启动地址同源，外源主帧导航一律拒绝。除了当前文档的前置链显示权，不写入其他状态。
 */

/** 未就绪时的轮询周期：插件可能比会话晚上屏，需要较快跟上。 */
const REGION_POLL_MS: number = 600;
/** 已就绪后的轮询周期：停用 / 启用插件时区域要能自己退回原生或重新长出内容。 */
const REGION_SETTLE_MS: number = 1200;
/** R25-7：连续稳定拍数达到后降到稳态心跳（与整壳 surface 的 POLL_IDLE_MS 同档）。 */
const REGION_IDLE_MS: number = 4000;
const REGION_STABLE_ROUNDS: number = 3;
/** 文档开始后等待 controller 再接导航的短暂延迟（与既有插件面同一条纪律）。 */
const REGION_NAVIGATE_DELAY_MS: number = 50;

/** `snapshot()` 归一化结果：字段缺失一律按"未就绪"处理。 */
interface DesktopConversationRegionSnapshot {
  ready: boolean;
  error: string;
  slot: string;
  plugin: string;
  sessionId: string;
  /**
   * 同一份文档里**会话正文**整域是否有第三方注册。会话头探针据此决定要不要
   * 再按需挂第二块正文 WebView —— 未注册会话因此只常驻一块探针页面。
   */
  bodyRegistered: boolean;
}

/** 空快照：未加载 / 形状不认识时使用，绝不抛异常。 */
function emptyDesktopConversationRegionSnapshot(): DesktopConversationRegionSnapshot {
  return { ready: false, error: '', slot: '', plugin: '', sessionId: '', bodyRegistered: false };
}

/**
 * 解析页面 `snapshot()` 的返回文本。
 * @param text - `JSON.stringify(snapshot())` 的结果（页面也可能返回字符串化的对象）。
 * @returns 归一化快照；形状不认识时为空快照。
 */
function parseDesktopConversationRegionSnapshot(text: string): DesktopConversationRegionSnapshot {
  const parsed: Object | undefined = parseJson(text);
  const root: Object | undefined = typeof parsed === 'string' ? parseJson(parsed) : parsed;
  if (root === undefined) {
    return emptyDesktopConversationRegionSnapshot();
  }
  const snapshot: DesktopConversationRegionSnapshot = {
    ready: getBoolean(root, 'ready') ?? false,
    error: getString(root, 'error') ?? '',
    slot: getString(root, 'regionSlot') ?? '',
    plugin: getString(root, 'regionPlugin') ?? '',
    sessionId: getString(root, 'sessionId') ?? '',
    bodyRegistered: getBoolean(root, 'regionBody') ?? false
  };
  return snapshot;
}

/**
 * 快照是否可以露出原版区域：必须已就绪、且会话与注入值逐字一致（空串永不命中）。
 * @param snapshot - 页面快照。
 * @param sessionId - 宿主注入的精确会话 id。
 * @returns 可露出时为 true。
 */
function desktopConversationRegionVisible(snapshot: DesktopConversationRegionSnapshot,
  sessionId: string): boolean {
  return snapshot.ready && sessionId.length > 0 && snapshot.sessionId === sessionId;
}

@Component
export struct DesktopConversationRegionSurface {
  /** 宿主启动链接（已认证）。空串 ⇒ 不加载，恒由原生兜底。 */
  @Prop @Watch('reload') launchUrl: string = '';
  /** 两个整域形态之一；未知值按会话头处理（只影响文案与默认高度）。 */
  @Prop @Watch('reload') mode: string = DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER;
  /** 目标会话；宿主保证非空，空串时本组件恒不就绪。 */
  @Prop @Watch('reload') sessionId: string = '';
  /**
   * R25-7：页面真实可见性（工作台 pageActive && pageVisible）。不可见时停轮询 / 停读快照脚本，
   * 回前台立即补一拍；文档保持挂载以便瞬时恢复，不反复重载 ArkWeb。
   */
  @Prop @Watch('onPageVisibleChanged') pageVisible: boolean = true;
  /** R25-7：插件清单变化代号：启停 / 安装后立即整篇重探，不等稳态低频心跳。 */
  @Prop @Watch('reload') pluginEpoch: number = 0;
  /**
   * 是否确有第三方注册并把区域露出来了：父级据此收起 / 恢复原生 UI。
   * `slot` / `plugin` 只用于日志与门禁读数，不参与布局。
   */
  onRegionReady: (ready: boolean, slot: string, plugin: string) => void =
    (_ready: boolean, _slot: string, _plugin: string): void => {};
  /**
   * 同一份文档里会话正文段是否有第三方注册；只在变化时回调。
   * 会话头探针用它决定要不要按需挂正文面（空注册不挂第二块 WebView）。
   */
  onRegionBodyRegistered: (registered: boolean) => void = (_registered: boolean): void => {};

  @State private visible: boolean = false;
  private target: string = '';
  private origin: string = '';
  private readonly controller: webview.WebviewController = new webview.WebviewController();
  private alive: boolean = false;
  private attached: boolean = false;
  private readyDoc: boolean = false;
  private documentEpoch: number = 0;
  /** 导航代数：与文档代数分离，只有整篇重载或卸载才会递增并撤掉待触发的导航。 */
  private navigateGeneration: number = 0;
  private navigateTimer: number = -1;
  private pollTimer: number = -1;
  /** 上一次上报的模块 id：只在变化时回调父级，避免每拍轮询都触发原生布局。 */
  private reportedPlugin: string = '';
  /** 上一次上报的「正文段有第三方注册」：同样只在变化时回调父级。 */
  private reportedBodyRegistered: boolean = false;
  /** R25-7：连续稳定读数拍数（稳态退避用）；文档重载 / 清单变化 / 可见性切换清零。 */
  private stableRounds: number = 0;

  aboutToAppear(): void {
    this.alive = true;
    this.attached = false;
    this.readyDoc = false;
    this.target = desktopNativePluginTarget(this.launchUrl);
    this.origin = desktopNativePluginOrigin(this.launchUrl);
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.attached = false;
    this.readyDoc = false;
    this.stableRounds = 0;
    this.cancelNavigate();
    this.stopPolling();
    if (this.visible) {
      this.visible = false;
      this.reportedPlugin = '';
      this.onRegionReady(false, '', '');
    }
    this.withdrawBodyRegistration();
  }

  /** 撤回上一次上报的正文注册信号：旧文档失效时立即通知父级收起按需正文面。 */
  private withdrawBodyRegistration(): void {
    if (this.reportedBodyRegistered) {
      this.reportedBodyRegistered = false;
      this.onRegionBodyRegistered(false);
    }
  }

  /** 启动链接 / 形态 / 会话变化：整篇重来一次，旧文档的读数一律作废。 */
  private reload(): void {
    this.documentEpoch++;
    this.cancelNavigate();
    this.readyDoc = false;
    this.stableRounds = 0;
    this.stopPolling();
    this.report(false, '', '');
    this.withdrawBodyRegistration();
    this.target = desktopNativePluginTarget(this.launchUrl);
    this.origin = desktopNativePluginOrigin(this.launchUrl);
    if (this.attached && this.target.length > 0 && this.pageVisible) {
      this.navigate();
    }
  }

  /** R25-7：页面不可见时停掉快照轮询；回前台立刻恢复一次（必要时补导航）。 */
  private onPageVisibleChanged(): void {
    if (!this.alive) { return; }
    if (!this.pageVisible) {
      this.stopPolling();
      return;
    }
    this.stableRounds = 0;
    this.stopPolling();
    if (!this.readyDoc) {
      if (this.attached && this.target.length > 0) { this.navigate(); }
      return;
    }
    this.poll();
  }

  /** 撤掉尚未触发的导航回调：仅整篇重载与卸载调用，文档事件不得撤掉新导航。 */
  private cancelNavigate(): void {
    this.navigateGeneration++;
    if (this.navigateTimer !== -1) {
      clearTimeout(this.navigateTimer);
      this.navigateTimer = -1;
    }
  }

  /**
   * 只在附着后导航；`about:blank` 先落一次，让文档开始脚本在目标文档上生效。
   * 导航代数独立于 documentEpoch：初始 about:blank 的 onPageBegin 递增文档代数时
   * 不得作废这条待执行的导航，否则页面永远停在 about:blank。
   */
  private navigate(): void {
    this.cancelNavigate();
    const generation: number = this.navigateGeneration;
    const target: string = this.target;
    this.navigateTimer = setTimeout((): void => {
      this.navigateTimer = -1;
      if (!this.alive || !this.attached || generation !== this.navigateGeneration || target.length === 0 ||
        !this.acceptDocument(target)) {
        return;
      }
      try {
        this.controller.loadUrl(target);
      } catch (_) {
        // 导航失败保持原生兜底，不输出日志。
      }
    }, REGION_NAVIGATE_DELAY_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer !== -1) {
      clearTimeout(this.pollTimer);
      this.pollTimer = -1;
    }
  }

  /** 上报结论：只在 ready 或模块变化时回调父级。 */
  private report(ready: boolean, slot: string, plugin: string): void {
    const changed: boolean = ready !== this.visible || plugin !== this.reportedPlugin;
    this.visible = ready;
    this.reportedPlugin = plugin;
    if (changed) {
      this.onRegionReady(ready, slot, plugin);
    }
  }

  /** 只接受同一 origin 的 http(s) 主帧。 */
  private acceptDocument(href: string): boolean {
    if (href.length === 0 || this.origin.length === 0) {
      return false;
    }
    try {
      const parsed = url.URL.parseURL(href);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      return parsed.origin === this.origin;
    } catch (_) {
      return false;
    }
  }

  /** 导航闸门：外源主帧一律拒绝；子帧保持页面自己的需要。 */
  private intercept(event: OnLoadInterceptEvent): boolean {
    const href: string = event.data.getRequestUrl();
    if (href === 'about:blank' || href === 'about:srcdoc') {
      return false;
    }
    if (!event.data.isMainFrame()) {
      return false;
    }
    if (this.origin.length === 0) {
      return true;
    }
    try {
      return url.URL.parseURL(href).origin !== this.origin;
    } catch (_) {
      return true;
    }
  }

  /** 文档开始注入：宿主形态 + 精确会话 id（只对顶层文档生效）。 */
  private startScripts(): Array<ScriptItem> {
    const mode: string = JSON.stringify(desktopNativeConversationRegionMode(this.mode) ? this.mode :
      DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER);
    const session: string = JSON.stringify(this.sessionId);
    const script: string = '(function(){try{if(window!==window.top)return;' +
      'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';' +
      'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__=' + session + ';}catch(err){}})();';
    const item: ScriptItem = { script: script, scriptRules: ['*'] };
    return [item];
  }

  /** 两拍交接：先回报正文已就绪，等父组件撤掉 lane；下一次仍就绪才交出前置链。
   * 失去所有权时顺序相反，先通知正文撤回，再让父层恢复原位投影。
   */
  private regionReadScript(): string {
    return `(() => {
      if (window !== window.top || window.location.origin !== ${JSON.stringify(this.origin)}) return "";
      const api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
      let value;
      try { value = api?.snapshot?.(); } catch (_) {}
      if (${this.mode === 'conversation-body'} && globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === 'conversation-body') {
        const session = ${JSON.stringify(this.sessionId)};
        const owns = ${this.visible === true} && session.length > 0 &&
          globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ === session &&
          value?.mode === 'conversation-body' && value.sessionId === session && value.ready === true && !value.error;
        if ((window.__DSHM_BODY_OWNS_BEFORE__ === true) !== owns) {
          window.__DSHM_BODY_OWNS_BEFORE__ = owns;
          window.dispatchEvent(new Event('dshm-body-owner-change'));
        }
      }
      return value ? JSON.stringify(value) : "";
    })()`;
  }

  /** 读一次快照；会话不符 / 形状不认识都按未就绪处理。 */
  private poll(): void {
    if (!this.alive || !this.readyDoc) {
      return;
    }
    // R25-7：不可见时不发 snapshotScript；恢复可见由 onPageVisibleChanged 重新起拍。
    if (!this.pageVisible) {
      return;
    }
    const epoch: number = this.documentEpoch;
    const script: string = this.regionReadScript();
    this.controller.runJavaScript(script).then((text: string): void => {
      if (!this.alive || epoch !== this.documentEpoch || !this.pageVisible) {
        return;
      }
      const previousReady: boolean = this.visible;
      const previousPlugin: string = this.reportedPlugin;
      const previousBody: boolean = this.reportedBodyRegistered;
      const snapshot: DesktopConversationRegionSnapshot = parseDesktopConversationRegionSnapshot(text);
      const ready: boolean = desktopConversationRegionVisible(snapshot, this.sessionId);
      this.report(ready, ready ? snapshot.slot : '', ready ? snapshot.plugin : '');
      // 正文注册信号不依赖整域 ready（头部无插件时页面报 region-native-fallback，
      // 但 regionBody 可以为真）。仍只接受同源有效文档（poll 已保证 alive && readyDoc，
      // readyDoc 仅由同源 onPageEnd 置位、换文档立即作废），且宿主会话 id 非空并与快照逐字相等。
      const bodyRegistered: boolean = this.alive && this.readyDoc && this.origin.length > 0 &&
        this.sessionId.length > 0 && snapshot.sessionId === this.sessionId && snapshot.bodyRegistered;
      if (bodyRegistered !== this.reportedBodyRegistered) {
        this.reportedBodyRegistered = bodyRegistered;
        this.onRegionBodyRegistered(bodyRegistered);
      }
      // R25-7：连续读数一致才进入 4s 稳态心跳；任何变化立刻回到快节奏。
      if (ready === previousReady && (ready ? snapshot.plugin : '') === previousPlugin &&
        bodyRegistered === previousBody) {
        this.stableRounds++;
      } else {
        this.stableRounds = 0;
      }
      if (this.stableRounds >= REGION_STABLE_ROUNDS) {
        this.pollTimer = setTimeout((): void => { this.poll(); }, REGION_IDLE_MS);
      } else {
        this.pollTimer = setTimeout((): void => { this.poll(); }, this.visible ? REGION_SETTLE_MS : REGION_POLL_MS);
      }
    }).catch((): void => {
      if (!this.alive || epoch !== this.documentEpoch || !this.pageVisible) {
        return;
      }
      if (this.stableRounds >= REGION_STABLE_ROUNDS) {
        this.pollTimer = setTimeout((): void => { this.poll(); }, REGION_IDLE_MS);
      } else {
        this.pollTimer = setTimeout((): void => { this.poll(); }, REGION_SETTLE_MS);
      }
    });
  }

  /** R23：探针页此刻是否真实可见/激活。隐藏时除透明与不接命中外还必须退出焦点 / 交互 / 无障碍树，
   * 否则 ArkWeb 默认可聚焦，无插件会话里按 Tab 会停在这块不可见探针上。 */
  private pageActive(): boolean {
    return this.visible && this.target.length > 0;
  }

  build() {
    Column() {
      if (this.target.length > 0) {
        Web({ src: 'about:blank', controller: this.controller, incognitoMode: true })
          .key('desktopConversationRegionPage')
          .width('100%').height('100%')
          .darkMode(WebDarkMode.Auto)
          .forceDarkAccess(false)
          .backgroundColor(Color.Transparent)
          .javaScriptAccess(true)
          .domStorageAccess(true)
          .databaseAccess(false)
          .fileAccess(false)
          .geolocationAccess(false)
          .mixedMode(MixedMode.None)
          .multiWindowAccess(false)
          // 未命中 / 未就绪时整层不可见也不接命中：父级的原生 UI 仍是唯一可见层。
          // R23：同一状态同步焦点 / Tab 序 / 交互 / 无障碍——隐藏探针不再停留 Tab 序列或接收键盘焦点；
          // 真实可见时全部门控恢复，宽度/高度与页面加载、测量链路不变（不改用 visibility/卸载）。
          // R24：不得用 enabled 门控隐藏（如 enabled(pageActive())）——enabled(false) 会连带冻结 ArkWeb 的文档加载与
          // 脚本执行（同仓 2026-12-12 真机结论），探针将永不 onPageEnd / 永不 ready；隐藏态仅靠
          // focusable / tabIndex / opacity / hitTest / accessibility 隔离，页面始终 enabled 以保持加载。
          .focusable(this.pageActive())
          .tabIndex(this.pageActive() ? 0 : -1)
          .opacity(this.pageActive() ? 1 : 0)
          .hitTestBehavior(this.pageActive() ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')
          // 像素裁到父级按真实布局量出的盒内：页面比槽位高时绝不会画到输入区或相邻原生区上。
          .clip(true)
          .runJavaScriptOnDocumentStart(this.startScripts())
          .onControllerAttached((): void => {
            this.attached = true;
            if (!this.alive || this.target.length === 0) {
              return;
            }
            this.navigate();
          })
          .onPageBegin((_event: OnPageBeginEvent): void => {
            // 文档一开始换（含 reload / 会话切换 / 页面内部导航）就退回未命中：
            // 旧文档的 ready 读数、正文注册信号与旧像素都不允许在新文档上继续生效。
            this.documentEpoch++;
            this.readyDoc = false;
            this.stableRounds = 0;
            this.stopPolling();
            this.report(false, '', '');
            this.withdrawBodyRegistration();
          })
          .onPageEnd((event: OnPageEndEvent): void => {
            if (!this.alive || !this.acceptDocument(event.url)) {
              return;
            }
            this.documentEpoch++;
            this.readyDoc = true;
            this.stableRounds = 0;
            this.stopPolling();
            this.poll();
          })
          .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
          .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
      }
    }.width('100%').height('100%').alignItems(HorizontalAlign.Start)
  }
}
