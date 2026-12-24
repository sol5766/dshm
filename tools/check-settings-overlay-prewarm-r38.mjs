#!/usr/bin/env node
/**
 * R38-1 门禁：页面树 overlay opacity(0) 空闲预热 + 关闭后原位透明停放（R32-3 第二步 E2）。
 *
 * 受检矩阵：
 *   SWITCH    R43 默认回退 bindSheet（沉浸感优先）：DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED=false、
 *             DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED=false、SETTINGS_OVERLAY_PREWARM_DELAY_MS=1200；
 *             overlay / 预热代码保留在开关后，显式置 true 时本矩阵全部约束不变（--self-test 显式启用臂全绿）；
 *             R37 动效常量与 R28-1 45s 暖池常量 / 闸门原样保留。
 *   HIDDEN    透明预热 / 停放只用 opacity(0) 保持挂载 / 布局（不用 Visibility.None / Hidden / enabled(false)）；
 *             根层由 overlayVisible()=shown||closing 动态收回 opacity / hitTest / focusable / tabIndex /
 *             accessibilityLevel，面板同步 no-hide-descendants；overlay 自身无预热 / 轮询逻辑。
 *   PREWARM   真实第三方兼容清单 + 就绪 / 可见 / 前台 + 空闲 1.2s 后挂同一 R37 overlay（shown=false 非模态，
 *             settingsOpen 保持 false）；SettingsPane 内 R26-1 900ms 预热加载同一份 C；零第三方不挂 / 不预热。
 *   OPENREUSE 首开复用同一 overlay / 同一 C（host / owner / plugin 快照匹配），只切 shown/命中/a11y/焦点 +
 *             刷新参数 + 下发分区，不新建整页 / 不重复挂 C；异常卸载 overlay 后回退 bindSheet 且不产生双 C。
 *   EARLY     早点击（预热定时器未到 / 已卸载）直接可见挂载单棵 overlay；开门清预热定时器 + 串行号 +
 *             资格复检，晚到回调不得复活第二棵 / 第二份 C；预热未完成时显示既有加载态。
 *   PARK      关闭即发停表信号（关闭动画期立刻停轮询）；收口按 R28 闸门（含 !poisoned / 同宿主 / 同 owner /
 *             同插件代次 / C 已回报 / 非跳 Web）决定原位透明停放 45s（settingsPoolKeepAliveMs 同口径），
 *             否则整棵卸载并清回停表信号；停放定时器串行号 + 到点 release('timeout') 卸载。
 *   RELEASE   后台 / 换宿主 / owner 变化 / 插件启停升级 / 零第三方 / 内存压力 / 页面销毁释放；
 *             open/closing 期间只作废停放资格（poisoned），不打断可见会话。
 *   ZEROTP    零第三方（compatibleClientPlugins=false）不排队 / 不预热 / 不保留停放树（R25-7 0 预热）。
 *   SINGLE    方案 B 单 C：overlay 路径不新建 ComponentContent / 不挂第二 C；workspace 建 C 点仍仅 bindSheet 1 处。
 *   FOCUS     可见态保留 R37 焦点入口 / 3 次重试 / Escape / 遮罩 / DIALOG；透明态退出 Tab / 读屏 / 命中；
 *             预热门控不请求焦点；settingsVisibleOverlayModalOpen 仅 open/closing（预热 / 停放非模态）。
 *   WARM      overlay 与 R28-1 暖池互斥（暖池非 idle 回退 bindSheet 复用同一 C）；overlay 辅助路径不碰暖池。
 *   GLASS     R42-1：可见态面板保持沉浸玻璃（THICK tinted systemMaterial + backdropBlur 半透明回退），
 *             不是不透明实底、也不是裸 dialogMaterial 透底。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧实现变异臂必须判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pool: 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [k, rel] of Object.entries(FILES)) out[k] = read(rel);
  return out;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function methodSlice(text, head) {
  const a = text.indexOf(head);
  if (a < 0) return '';
  const b = text.indexOf('\n  }', a + head.length);
  if (b < 0) return '';
  return text.slice(a, b + 4);
}

function slice(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return '';
  return text.slice(a, b);
}

function after(text, head, len) {
  const a = text.indexOf(head);
  return a < 0 ? '' : text.slice(a, a + len);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function switchLiteral(pool, name) {
  const m = new RegExp(`export const ${name}: boolean = (true|false);`).exec(pool);
  return m ? m[1] === 'true' : null;
}

export function setOverlaySwitches(pool, value) {
  let out = pool;
  for (const name of ['DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED', 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED']) {
    const re = new RegExp(`(export const ${name}: boolean = )(true|false);`);
    if (!re.test(out)) throw new Error(`开关锚点未命中：${name}`);
    out = out.replace(re, `$1${value};`);
  }
  return out;
}

export function judge(data, options = {}) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);
  const wsCode = stripComments(ws);
  const poolCode = stripComments(pool);
  const overlayBuild = overlay.slice(overlay.indexOf('  build() {'));

  // ── SWITCH：R43 默认 false = bindSheet + R28 暖池（沉浸感优先）；overlay 代码保留在开关后 ──
  const requireDefaultDisabled = options.requireDefaultDisabled !== false;
  const visibleSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED');
  const prewarmSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED');
  need('SWITCH', visibleSwitch !== null && prewarmSwitch !== null &&
    pool.includes('export const SETTINGS_OVERLAY_PREWARM_DELAY_MS: number = 1200;'),
    '两开关必须保留为 boolean 字面量导出，预热延迟保留 1200ms');
  need('SWITCH', !requireDefaultDisabled || (visibleSwitch === false && prewarmSwitch === false),
    'R43 默认两开关必须为 false（默认回退 bindSheet + R28 45s 暖池，沉浸感优先；overlay 保留在开关后）');
  need('SWITCH', pool.includes('export const SETTINGS_OVERLAY_MOTION_MS: number = 200;') &&
    pool.includes('export const SETTINGS_OVERLAY_CLOSE_SETTLE_MS: number = 80;') &&
    /R3[78]-1[\s\S]{0,1200}export const DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED/.test(pool) &&
    /R37-1[\s\S]{0,900}export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED/.test(pool),
    '开关注释（R37-1 / R38-1 回退说明）或 R37 动效常量缺失');
  need('SWITCH', ws.includes('DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED, DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED,') &&
    ws.includes('SETTINGS_OVERLAY_PREWARM_DELAY_MS, SETTINGS_OVERLAY_MOTION_MS, SETTINGS_OVERLAY_CLOSE_SETTLE_MS }'),
    'workspace 未接入 overlay / 预热开关与延迟常量');

  // ── HIDDEN：opacity(0) 保持挂载（无 Visibility.None / Hidden / enabled(false)）动态收回命中焦点读屏 ──
  need('HIDDEN', !/\.visibility\s*\(/.test(overlayCode) && !/Visibility\./.test(overlayCode),
    'overlay 不得使用 visibility()/Visibility.None/Hidden 隐藏根（R38-1 用 opacity(0) 保持挂载 / 布局）');
  need('HIDDEN', !/\.enabled\s*\(/.test(overlayCode),
    'overlay 不得使用 enabled(false)（会冻结内部 ArkWeb 预热加载）');
  need('HIDDEN', !/\.opacity\s*\(\s*0(\.0*)?\s*\)/.test(overlayCode) &&
    !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(overlayCode) &&
    !/\.accessibilityLevel\s*\(\s*'no-hide-descendants'\s*\)/.test(overlayCode) &&
    !/\.focusable\s*\(\s*false\s*\)/.test(overlayCode) &&
    !/\.tabIndex\s*\(\s*-1\s*\)/.test(overlayCode),
    'overlay 不得常驻 opacity(0) / HitTestMode.None / no-hide-descendants / focusable(false) / tabIndex(-1)（必须随 overlayVisible() 动态切换）');
  need('HIDDEN', overlay.includes('private overlayVisible(): boolean {\n    return this.shown || this.closing;\n  }') &&
    overlayBuild.includes('.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuild.includes('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)') &&
    !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(overlayCode) &&
    overlayBuild.includes('.focusable(this.overlayVisible())') &&
    overlayBuild.includes('.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')"),
    'overlay 透明态动态隔离（opacity 0 / BLOCK_DESCENDANTS 阻断全部后代触摸 / 祖先 focusable(false) 阻断后代获焦 / 不进 Tab / 不读屏）缺失');
  need('HIDDEN', overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n        .onKeyEvent"),
    '设置面板透明态需同步 no-hide-descendants');
  need('HIDDEN', !/prewarm/i.test(overlayCode) && !/warm/i.test(overlayCode),
    'overlay 组件自身不得持有预热 / 停放定时器或轮询（统一由 Workspace 状态机管理）');
  const prewarmRelatedCode = stripComments(
    methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {') +
    methodSlice(ws, 'private tryOpenVisibleSettingsOverlay(): boolean {') +
    methodSlice(ws, 'private closeVisibleSettingsOverlay(byUser: boolean): void {'));
  need('HIDDEN', !/Visibility\.(None|Hidden)/.test(prewarmRelatedCode) &&
    !/\.visibility\s*\(/.test(prewarmRelatedCode) &&
    !/\.enabled\s*\(\s*false\s*\)/.test(prewarmRelatedCode),
    'workspace 预热 / 停放 / 打开链路不得出现 Visibility.None/Hidden 或 enabled(false)（只用 overlay 动态透明度）');

  // ── PREWARM：1.2s 空闲预挂（真实第三方 + 就绪可见 + idle）+ R26-1 900ms 预热同 C ────────────
  const eligible = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  need('PREWARM', eligible.length > 0 &&
    eligible.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED || !DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED) { return false; }') &&
    eligible.includes('if (!this.compatibleClientPlugins) { return false; }') &&
    eligible.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }') &&
    eligible.includes('if (!this.pageActive || !this.pageVisible || !this.ready || this.switching) { return false; }') &&
    eligible.includes('if (this.accountOnboarding.visible || this.externalDirectoryOpen() || this.pluginShellVisible()) { return false; }') &&
    eligible.includes('if (this.settingsOpen || this.settingsClosing || this.settingsOverlayState !== \'idle\') { return false; }') &&
    eligible.includes('if (this.settingsSurface !== undefined) { return false; }') &&
    eligible.includes("if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }") &&
    eligible.includes('return size.width > 0 && size.height > 0;'),
    '预热资格（开关 / 真实第三方兼容 / 就绪可见 / 空闲 / 无 bindSheet / 暖池 idle / 尺寸）缺失');
  const schedule = methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {');
  need('PREWARM', schedule.length > 0 &&
    schedule.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    schedule.includes('if (this.settingsOverlayPrewarmTimer !== -1) { return; }') &&
    schedule.includes('this.settingsOverlayPrewarmSerial++;') &&
    schedule.includes('serial !== this.settingsOverlayPrewarmSerial') &&
    schedule.includes('this.mountSettingsOverlayPrewarm();') &&
    schedule.includes('SETTINGS_OVERLAY_PREWARM_DELAY_MS'),
    '空闲预热排队（幂等 / 串行号 / 1.2s 延迟 / 回调重检）缺失');
  const prewarmMount = methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {');
  need('PREWARM', prewarmMount.length > 0 &&
    prewarmMount.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    prewarmMount.includes('this.settingsOverlayParams = params;') &&
    prewarmMount.includes('this.settingsOverlayBridge.update(params);') &&
    prewarmMount.includes('this.settingsOverlayClosing = false;') &&
    prewarmMount.includes('this.settingsOverlayShown = false;') &&
    prewarmMount.includes('this.settingsOverlayHostUrl = this.hostUrl;') &&
    prewarmMount.includes('this.settingsOverlayOwnerEpoch = this.settingsOwnerEpoch;') &&
    prewarmMount.includes('this.settingsOverlayPluginRevision = this.settingsPoolPluginRevision;') &&
    prewarmMount.includes('this.settingsOverlayParamsRevision++;') &&
    prewarmMount.includes("this.settingsOverlayState = 'prewarm';") &&
    prewarmMount.includes('this.settingsOverlayMounted = true;') &&
    !/settingsOpen\s*=\s*true/.test(prewarmMount) &&
    !/new ComponentContent|openBindSheet/.test(prewarmMount),
    '预热挂载必须以 opacity(0) 非模态预挂同一 overlay（shown=false / 快照齐 / 不置 settingsOpen / 不新建整页）');
  need('PREWARM', prewarmMount.includes('this.resetSettingsOverlayPrewarmAfterFailure();') &&
    methodSlice(ws, 'private resetSettingsOverlayPrewarmAfterFailure(): void {')
      .includes('this.settingsOverlayMounted = false;'),
    '预热挂载异常必须只复位 overlay 自身状态（不碰暖池 / 不开设置 / 后续可回退 bindSheet）');
  need('PREWARM', after(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {', 1900)
      .includes('if (next) { this.scheduleSettingsOverlayPrewarm(); }') &&
    after(ws, 'onPageShow(): void {', 900).includes('this.scheduleSettingsOverlayPrewarm();') &&
    after(ws, 'private onPluginShellHostReadyChanged(): void {', 1600)
      .includes('this.scheduleSettingsOverlayPrewarm();') &&
    methodSlice(ws, 'private resizeSettingsSurface(): void {').includes('this.scheduleSettingsOverlayPrewarm();'),
    '预热触发点缺失（第三方兼容清单 / 回前台 / ready / 工作台尺寸）');
  need('PREWARM', pane.includes('const PLUGIN_SURFACE_PREWARM_DELAY_MS: number = 900;') &&
    pane.includes("this.pluginPrewarmTimer = setTimeout((): void => {\n      this.pluginPrewarmTimer = -1;\n      if (!this.pluginCompatible) { return; }") &&
    pane.includes('if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }') &&
    pane.includes('}, PLUGIN_SURFACE_PREWARM_DELAY_MS);'),
    'SettingsPane 内 R26-1 900ms 预热（启动加载同一份 C）锚点回退');
  need('PREWARM', ws.includes('if (this.settingsOverlayMounted) {\n        DesktopSettingsOverlay({') &&
    ws.includes('shown: this.settingsOverlayShown,') && ws.includes('closing: this.settingsOverlayClosing,'),
    'build() 按 settingsOverlayMounted 挂同一 DesktopSettingsOverlay（预热 / 停放保持挂载）');

  // ── OPENREUSE：首开复用同一 overlay 同一 C（不新建整页），异常卸载后回退不开双 C ────────────
  const tryOpen = methodSlice(ws, 'private tryOpenVisibleSettingsOverlay(): boolean {');
  need('OPENREUSE', tryOpen.length > 0 &&
    tryOpen.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED) { return false; }') &&
    tryOpen.includes("if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') { return false; }") &&
    tryOpen.includes("if (this.settingsOverlayState === 'prewarm' || this.settingsOverlayState === 'parked') {") &&
    tryOpen.includes('this.settingsOverlayMounted && this.settingsOverlayHostUrl === this.hostUrl &&') &&
    tryOpen.includes('this.settingsOverlayOwnerEpoch === this.settingsOwnerEpoch &&') &&
    tryOpen.includes('this.settingsOverlayPluginRevision === this.settingsPoolPluginRevision') &&
    tryOpen.includes("this.releaseSettingsOverlay('not-eligible');") &&
    tryOpen.includes("reuseState = this.settingsOverlayState === 'prewarm' ? 'prewarm' : 'parked';"),
    '首开复用预挂 / 停放同一 overlay 的闸门与宿主 / owner / 插件代次校验缺失');
  need('OPENREUSE', tryOpen.includes('this.settingsOverlayShown = true;') &&
    tryOpen.includes("this.settingsOverlayState = 'open';") &&
    tryOpen.includes('this.settingsOverlayMounted = true;') &&
    tryOpen.includes('this.settingsOverlayParamsRevision++;') &&
    tryOpen.includes('this.settingsOpen = true;') &&
    tryOpen.includes('this.beginSettingsSharedProbeWindow();\n      this.rememberLocalPage();'),
    '首开复用登记（opacity→1 / 命中 / a11y / 焦点 / 参数刷新 / 首开窗口）缺失');
  need('OPENREUSE', tryOpen.includes('if (reuseState !== \'idle\') {') &&
    tryOpen.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    tryOpen.includes('this.issueSettingsPoolSelection();') &&
    tryOpen.includes("if (reuseState === 'parked' || prewarmReported) {") &&
    tryOpen.includes('this.acceptSettingsSharedProbePresence(this.hostUrl, true);') &&
    tryOpen.includes('this.noteSettingsSharedProbeReported();'),
    '复用同一 C 必须恢复停表信号 / 目标分区 / 在场与已回报（等效 R28 confirmPooled）');
  need('OPENREUSE', tryOpen.includes('} catch (_) {\n') &&
    tryOpen.includes('this.resetVisibleSettingsOverlayAfterOpenFailure();\n      return false;'),
    'overlay 打开异常必须回滚并回退 bindSheet');
  const resetFail = methodSlice(ws, 'private resetVisibleSettingsOverlayAfterOpenFailure(): void {');
  need('OPENREUSE', resetFail.length > 0 &&
    resetFail.includes('this.clearSettingsOverlayPrewarmTimer();') &&
    resetFail.includes('this.clearSettingsOverlayParkTimer();') &&
    resetFail.includes("this.settingsOverlayState = 'idle';") &&
    resetFail.includes('this.settingsOverlayMounted = false;') &&
    resetFail.includes('this.settingsOverlayBridge.reset();') &&
    resetFail.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    resetFail.includes("publishSettingsSurfacePoolCommand('');") &&
    !/new ComponentContent|openBindSheet|disposeOverlayContent/.test(resetFail),
    'overlay 打开失败回滚不完整（必须卸载 overlay 并清信号，供 bindSheet 回退且不产生双 C）');

  // ── EARLY：早点击 / 晚到预热回调不得出现第二棵 overlay / 第二份 C ────────────────────────────
  need('EARLY', tryOpen.includes('const prewarmReported: boolean = this.settingsSharedProbeReported;\n      this.clearSettingsOverlayPrewarmTimer();') &&
    tryOpen.includes('this.clearSettingsOverlayParkTimer();') &&
    schedule.includes('serial !== this.settingsOverlayPrewarmSerial') &&
    prewarmMount.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    eligible.includes("this.settingsOverlayState !== 'idle'"),
    '早点击 / 晚到回调防护缺失（开门必须清预热定时器 + 回调重检资格 / 串行号）');
  need('EARLY', tryOpen.includes('this.settingsOverlayState === \'open\' || this.settingsOverlayState === \'closing\'') &&
    (ws.match(/this\.settingsOverlayMounted = true;/g) ?? []).length === 2,
    'settingsOverlayMounted 只允许预热挂载 + 打开登记两处置真（不得再出现第二挂载点）');

  // ── PARK：关闭后原位透明停放 45s（停表 / 停轮询 / 同 C 复用 / 超时卸载） ─────────────────────
  const closeOverlay = methodSlice(ws, 'private closeVisibleSettingsOverlay(byUser: boolean): void {');
  need('PARK', closeOverlay.length > 0 &&
    closeOverlay.includes('this.clearSettingsOverlayPrewarmTimer();') &&
    closeOverlay.includes('this.clearSettingsOverlayParkTimer();') &&
    closeOverlay.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));') &&
    closeOverlay.includes("this.settingsOverlayState = 'closing';") &&
    closeOverlay.includes('this.settingsOverlayClosing = true;') &&
    closeOverlay.includes('this.finishVisibleSettingsOverlayDismiss();'),
    '关闭必须立刻发停表信号（关闭动画期停轮询 / 补拍）并进入 closing 收口');
  const finishOverlay = methodSlice(ws, 'private finishVisibleSettingsOverlayDismiss(): void {');
  need('PARK', finishOverlay.length > 0 &&
    finishOverlay.includes('!this.settingsOverlayPoisoned && shouldKeepDesktopSettingsSurfacePool({') &&
    finishOverlay.includes('pooledHostUrl: this.settingsOverlayHostUrl,') &&
    finishOverlay.includes('pooledOwnerEpoch: this.settingsOverlayOwnerEpoch,') &&
    finishOverlay.includes('pooledPluginRevision: this.settingsOverlayPluginRevision,') &&
    finishOverlay.includes('sharedProbeReported: sharedProbeReported,') &&
    finishOverlay.includes('leavingToWeb: this.settingsWebSection.length > 0 || this.settingsWebIntent.length > 0,') &&
    finishOverlay.includes('poolReadyToPark: true'),
    '停放收口必须走 R28 同口径停放闸门（真实第三方 / 前台 / 同宿主 / 同 owner / 同插件代次 / 已回报 / 非 Web）');
  need('PARK', finishOverlay.indexOf('this.settingsDismissed();') > finishOverlay.indexOf('const keepAlive: boolean =') &&
    finishOverlay.indexOf('const keepAlive: boolean =') < finishOverlay.indexOf('if (keepAlive) {') &&
    finishOverlay.includes("this.settingsOverlayState = 'parked';") &&
    finishOverlay.includes('this.settingsOverlayShown = false;') &&
    finishOverlay.includes('this.settingsOverlayClosing = false;') &&
    finishOverlay.includes('this.scheduleSettingsOverlayParkExpiry();') &&
    finishOverlay.includes("this.settingsOverlayState = 'idle';") &&
    finishOverlay.includes('this.settingsOverlayMounted = false;') &&
    finishOverlay.includes('this.settingsOverlayBridge.reset();') &&
    finishOverlay.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    finishOverlay.includes("publishSettingsSurfacePoolCommand('');"),
    '停放必须保留同一 overlay / 同一 C（mounted 不置 false）并停 45s；不满足闸门时整棵卸载并清回信号');
  need('PARK', finishOverlay.includes('this.clearSettingsOverlayCloseTimer();') &&
    finishOverlay.includes('this.clearSettingsOverlayParkTimer();') &&
    finishOverlay.includes('if (this.settingsOverlayState !== \'closing\') { return; }'),
    '收口必须清关闭 / 停放定时器并防重复收口');
  const parkExpiry = methodSlice(ws, 'private scheduleSettingsOverlayParkExpiry(): void {');
  need('PARK', parkExpiry.length > 0 &&
    parkExpiry.includes('this.clearSettingsOverlayParkTimer();') &&
    parkExpiry.includes('const serial: number = this.settingsOverlayParkSerial;') &&
    parkExpiry.includes('serial !== this.settingsOverlayParkSerial || this.settingsOverlayState !== \'parked\'') &&
    parkExpiry.includes("this.releaseSettingsOverlay('timeout');") &&
    parkExpiry.includes('this.settingsPoolKeepAliveMs()'),
    '停放超时必须按 R28 同口径 TTL（settingsPoolKeepAliveMs）串行号守卫后 release("timeout") 卸载');

  // ── RELEASE：后台 / 宿主 / owner / 插件 / 零第三方 / 内存 / 销毁按条件释放；open 中不打断 ─────
  const release = methodSlice(ws, 'private releaseSettingsOverlay(_reason:');
  need('RELEASE', release.length > 0 &&
    release.includes('this.clearSettingsOverlayPrewarmTimer();') &&
    release.includes("if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') {\n      this.settingsOverlayPoisoned = true;\n      return;\n    }") &&
    release.includes("if (this.settingsOverlayState !== 'prewarm' && this.settingsOverlayState !== 'parked') { return; }") &&
    release.includes('this.clearSettingsOverlayParkTimer();') &&
    release.includes('this.clearSettingsOverlayCloseTimer();') &&
    release.includes("this.settingsOverlayState = 'idle';") &&
    release.includes('this.settingsOverlayMounted = false;') &&
    release.includes('this.settingsOverlayBridge.reset();') &&
    release.includes('this.settingsOverlayHostUrl = \'\';') &&
    release.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    release.includes("publishSettingsSurfacePoolCommand('');"),
    'releaseSettingsOverlay 状态机（open 作废停放资格 / prewarm·parked 立即卸载清表清信号）缺失');
  need('RELEASE', after(ws, 'onPageHide(): void {', 900).includes("this.releaseSettingsOverlay('background');") &&
    after(ws, 'private onHostChanged(): void {', 900).includes("this.releaseSettingsOverlay('host-change');") &&
    after(ws, 'private settingsOwnerChanged(): void {', 900).includes("this.releaseSettingsOverlay('owner-change');") &&
    after(ws, 'data.onPluginManagerChanged = (): void => {', 2200).includes("this.releaseSettingsOverlay('plugin-change');") &&
    after(ws, 'private resetCompatibleClientPlugins(): void {', 1200).includes("this.releaseSettingsOverlay('zero-thirdparty');") &&
    ws.includes("this.releaseSettingsOverlay('memory-pressure');") &&
    ws.includes("this.releaseSettingsOverlay('host-change');"),
    '释放条件缺失（后台 / 换宿主 / owner / 插件启停升级 / 零第三方 / 内存压力 / 宿主失联）');
  need('RELEASE', after(ws, 'onPluginShellHostReadyChanged(): void {', 900).includes("this.releaseSettingsOverlay('host-change');"),
    '宿主 ready 掉线必须释放透明预热 / 停放 overlay');
  const teardown = methodSlice(ws, 'private teardownVisibleSettingsOverlay(): void {');
  need('RELEASE', teardown.length > 0 &&
    teardown.includes('this.clearSettingsOverlayCloseTimer();') &&
    teardown.includes('this.clearSettingsOverlayPrewarmTimer();') &&
    teardown.includes('this.clearSettingsOverlayParkTimer();') &&
    teardown.includes("if (this.settingsOverlayState !== 'idle') {") &&
    teardown.includes('this.settingsOverlayMounted = false;') &&
    teardown.includes('this.settingsOverlayBridge.reset();') &&
    teardown.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    after(ws, 'private closeSettings(byUser: boolean = false): void {', 1700)
      .includes("if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') {\n      this.closeVisibleSettingsOverlay(byUser);\n      return;\n    }"),
    '页面销毁 teardown 定时器 / 卸载 / 信号清理缺失，或 closeSettings 未优先分流可见 overlay');
  const destroyAt = ws.indexOf("this.releaseSettingsSurfacePool('destroy');");
  const wsDisappear = destroyAt < 0 ? '' : ws.slice(Math.max(0, destroyAt - 1600), destroyAt + 900);
  need('RELEASE', wsDisappear.includes('this.detachSettingsSurfacePoolMemoryGuard();') &&
    wsDisappear.includes('this.teardownVisibleSettingsOverlay();') &&
    wsDisappear.indexOf('this.teardownVisibleSettingsOverlay();') < wsDisappear.indexOf('this.cancelSidebarAnimation();'),
    'aboutToDisappear 必须在销毁链中调用 teardownVisibleSettingsOverlay');

  // ── ZEROTP：零第三方 0 预热 / 不保留透明停放树（R25-7） ──────────────────────────────────
  need('ZEROTP', eligible.includes('if (!this.compatibleClientPlugins) { return false; }') &&
    after(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {', 1900)
      .includes('if (!next) { this.releaseSettingsOverlay(\'zero-thirdparty\'); }') &&
    after(ws, 'private resetCompatibleClientPlugins(): void {', 1300)
      .includes("this.releaseSettingsOverlay('zero-thirdparty');"),
    '零第三方（compatibleClientPlugins=false）必须不排队 / 不预热 / 立即释放透明停放树');
  need('ZEROTP', after(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {', 1000)
      .indexOf('if (next) { this.scheduleSettingsOverlayPrewarm(); }') >= 0 &&
    after(ws, 'private scheduleSettingsOverlayPrewarm(): void {', 300)
      .includes('if (!this.settingsOverlayPrewarmEligible()) { return; }'),
    '真实第三方兼容清单为真时必须触发空闲预热排队（实际是否挂载由含真实确认门禁的资格判定）');

  // ── SINGLE：方案 B 单 C（overlay 路径不新建 ComponentContent / 不挂第二 C） ─────────────────
  const overlayHelpers = [
    tryOpen, resetFail, eligible, schedule, prewarmMount,
    methodSlice(ws, 'private resetSettingsOverlayPrewarmAfterFailure(): void {'),
    release,
    methodSlice(ws, 'private refreshVisibleSettingsOverlayParams(): void {'),
    methodSlice(ws, 'private resizeVisibleSettingsOverlay(): void {'),
    closeOverlay, finishOverlay, parkExpiry, teardown,
  ].join('\n');
  need('SINGLE', !/ComponentContent/.test(overlayCode) && !/DesktopNativePluginSurface/.test(overlayCode) &&
    !/\bWeb\s*\(/.test(overlayCode),
    'overlay 组件不得创建 ComponentContent / 第二 C / 另挂 Web');
  need('SINGLE', !/new ComponentContent/.test(overlayHelpers) && !/openBindSheet/.test(overlayHelpers) &&
    !/settingsSurface\s*=/.test(overlayHelpers),
    'overlay 预热 / 停放 / 打开路径不得新建 ComponentContent 或挂 bindSheet（不产生双 C）');
  need('SINGLE', (ws.match(/wrapBuilder\(buildDesktopSettingsSurface\)/g) ?? []).length === 1 &&
    (ws.match(/new ComponentContent<DesktopSettingsSurfaceParams>/g) ?? []).length === 1 &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    pane.includes('if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }'),
    '方案 B 单 C 锚点回退（workspace 建 C 点必须仅 bindSheet 1 处；SettingsPane 仅 1 个 C 宿主）');

  // ── FOCUS：可见态 R37 焦点 / Escape / DIALOG 保留；透明态退出焦点；预热门控不抢焦点 ─────────
  need('FOCUS', overlay.includes('private scheduleFocus(): void {') &&
    overlay.includes('this.focusAttempts >= 3') &&
    overlay.includes("const primaryKey: string = section.length > 0 ? 'desktopSettingsSection-' + section : 'desktopSettingsClose';") &&
    overlay.includes('this.getUIContext().getFocusController().requestFocus(primaryKey);') &&
    overlay.includes("this.getUIContext().getFocusController().requestFocus('desktopSettingsClose');") &&
    overlay.includes('private clearFocusTimer(): void {') &&
    overlay.includes('aboutToDisappear(): void {') && overlay.includes('this.clearFocusTimer();'),
    '可见态焦点入口 / 3 次重试 / 定时器清理锚点缺失');
  need('FOCUS', overlayBuild.includes(".accessibilityRole(AccessibilityRoleType.DIALOG)") &&
    overlayBuild.includes(".accessibilityText($r('app.string.desktop_workspace_settings'))") &&
    overlayBuild.includes('desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });') &&
    overlayBuild.includes('.onClick((): void => {\n            this.onBackdropClose();\n          })'),
    'DIALOG 角色 / 读屏文本 / Escape / 遮罩点击缺失');
  need('FOCUS', overlay.includes('private applyPresentation(): void {\n    this.syncParamsFromBridge();\n    if (this.shown) {\n      this.scheduleFocus();\n      this.animatePanel(true);\n      return;\n    }') &&
    overlayBuild.includes('.onAppear((): void => {\n      if (this.shown) {\n        this.scheduleFocus();\n        this.animatePanel(true);\n      }\n    })'),
    '预热门控不得请求焦点（scheduleFocus 只在 shown=true 可见态调用）');
  need('FOCUS', ws.includes('private settingsVisibleOverlayModalOpen(): boolean {') &&
    ws.includes("return this.settingsOverlayMounted && (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing');") &&
    ws.includes('        .enabled(!this.settingsVisibleOverlayModalOpen())\n' +
      '        .accessibilityLevel(this.settingsVisibleOverlayModalOpen() ?\n' +
      "          'no-hide-descendants' : 'auto')"),
    'overlay 模态隔离链缺失或把预热 / 停放误判为模态（底层工作台必须可操作）');
  need('FOCUS', overlayCode.includes('.focusable(this.overlayVisible())') &&
    overlayCode.includes('.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayCode.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')") &&
    !overlayCode.includes('.enabled('),
    '透明停放子树必须退出 Tab / 读屏 / 命中（不得借 enabled(false) 冻结 ArkWeb）');

  // ── WARM：R28-1 45s 暖池保留，与 overlay 互斥；overlay 辅助路径不碰暖池 ────────────────────
  need('WARM', pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS: number = 5000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS: number = 120000;') &&
    pool.includes('export class DesktopSettingsSurfacePool {') && pool.includes('takeForReuse()') &&
    pool.includes('shouldKeepDesktopSettingsSurfacePool('),
    'R28-1 45s 暖池常量 / 状态机锚点回退');
  need('WARM', tryOpen.includes("if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }") &&
    tryOpen.includes('R28-1：暖池有停放暖实例'),
    '暖池非 idle 时 overlay 必须回退 bindSheet 复用同一份暖 C（不得另起冷实例 / 双 C）');
  need('WARM', ws.includes('this.takePooledSettingsSurface(ownerEpoch)') &&
    ws.includes('content.update(this.settingsSurfaceParams());') &&
    ws.includes('await ui.openBindSheet(content, this.settingsSheetOptions(content, size));') &&
    ws.includes('const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),') &&
    ws.includes('this.settingsSurfacePool.markOpen();'),
    '既有 bindSheet + R28-1 暖池复用 / 新建 / 打开锚点回退');
  need('WARM', ws.includes("this.releaseSettingsSurfacePool('background');") &&
    ws.includes("this.releaseSettingsSurfacePool('host-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('owner-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('plugin-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('zero-thirdparty');") &&
    ws.includes("this.releaseSettingsSurfacePool('memory-pressure');") &&
    ws.includes("this.releaseSettingsSurfacePool('destroy');"),
    'R28-1 暖池释放闸门回退');
  need('WARM', !/settingsSurfacePool\.(mark|park|takeForReuse|beginOpen|clear|release)/.test(overlayHelpers) &&
    !/releaseSettingsSurfacePool\(|disposeOverlayContent\(|markParking\(/.test(overlayHelpers),
    'overlay 路径不得修改 / 释放 / 销毁 R28-1 暖池或已有 ComponentContent');

  // ── GLASS：可见态面板保持 R42-1 沉浸玻璃（不回退 R37 实底 / R30 透底） ─────────────────────
  need('GLASS', overlay.includes("private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));") &&
    overlayBuild.includes('.systemMaterial(this.panelMaterial)') &&
    overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_glass_tint'))") &&
    overlayBuild.includes('.backdropBlur(DESKTOP_MENU_BLUR)') &&
    !overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_surface'))") &&
    !/dialogMaterial\s*\(/.test(overlayCode) &&
    !/backgroundColor\s*\([^)]*\?[^)]*:/.test(overlayBuild),
    '可见态 overlay 面板必须走 R42-1 玻璃（settingsGlassMaterial tint + backdropBlur 半透明回退），不得回到不透明实底或裸 dialogMaterial 透底');
  need('GLASS', overlayBuild.includes('.width(this.panelWidth)') && overlayBuild.includes('.height(this.panelHeight)') &&
    overlayBuild.includes('.borderRadius(this.panelRadius())') && overlayBuild.includes('.clip(true)') &&
    overlayBuild.includes('.shadow({') && overlay.includes('return this.panelCompact ? 0 : 28;'),
    '面板尺寸 / 圆角 / 裁切 / 阴影锚点回退');
  need('GLASS', visibleSwitch !== null && prewarmSwitch !== null &&
    wsCode.includes('scheduleSettingsOverlayPrewarm') &&
    eligible.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED || !DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED) { return false; }') &&
    tryOpen.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED) { return false; }'),
    'overlay / 预热代码必须保留在开关后（R43 默认 false 走 bindSheet，显式 true 时仍走 R38 预热 + R42 玻璃）');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧隐藏根：overlay 根节点加 Visibility.None 隐藏',
      expect: /\[HIDDEN\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "    .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n    .onKeyEvent",
        "    .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n    .visibility(Visibility.None)\n    .onKeyEvent") }),
    },
    {
      name: '旧 Visibility.None：workspace 预热辅助路径出现隐藏根属性',
      expect: /\[HIDDEN\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "      this.settingsOverlayState = 'open';\n      this.settingsOverlayMounted = true;",
        "      if (Visibility.None === Visibility.None) { void 0; }\n      this.settingsOverlayState = 'open';\n      this.settingsOverlayMounted = true;") }),
    },
    {
      name: '旧无预热：真实第三方兼容清单为真时不再触发 opacity(0) 空闲预热',
      expect: /\[PREWARM\]|\[ZEROTP\]/,
      mutate: (d) => ({ workspace: d.workspace.split('if (next) { this.scheduleSettingsOverlayPrewarm(); }')
        .join('if (next) { void next; }') }),
    },
    {
      name: '旧早点击重复 C：开门不清预热定时器（晚到回调会再挂一棵）',
      expect: /\[EARLY\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        'const prewarmReported: boolean = this.settingsSharedProbeReported;\n      this.clearSettingsOverlayPrewarmTimer();',
        'const prewarmReported: boolean = this.settingsSharedProbeReported;') }),
    },
    {
      name: '旧停放不停表：关闭不再立刻发停放停表信号（轮询 / 补拍继续跑）',
      expect: /\[PARK\]|\[FOCUS\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));\n    if (byUser) { this.settingsUserCloseEpoch += 1; }',
        '    if (byUser) { this.settingsUserCloseEpoch += 1; }') }),
    },
    {
      name: '旧 second C：overlay 打开路径新建 ComponentContent',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "      this.settingsOverlayState = 'open';\n      this.settingsOverlayMounted = true;",
        "      this.settingsOverlayState = 'open';\n      const extra = new ComponentContent<DesktopSettingsSurfaceParams>();\n      this.settingsOverlayMounted = true;") }),
    },
    {
      name: '旧零第三方预热：预热资格去掉 compatibleClientPlugins 硬门禁',
      expect: /\[PREWARM\]|\[ZEROTP\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (!this.compatibleClientPlugins) { return false; }\n    // R39-2：预热隐藏 C 必须真实清单确认第三方（legacy fail-open 仅放行功能 UI，不预热）。\n    if (!this.compatibleClientPluginsConfirmed) { return false; }\n    if (!this.pageActive || !this.pageVisible || !this.ready || this.switching) { return false; }",
        '    if (!this.pageActive || !this.pageVisible || !this.ready || this.switching) { return false; }') }),
    },
    {
      name: '旧暖池：overlay 打开绕过暖池 idle 闸门（暖实例未复用另起冷实例）',
      expect: /\[WARM\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }\n    try {",
        '    try {') }),
    },
    {
      name: '旧焦点泄漏：overlay 根节点常驻 focusable(true)（透明停放仍可获焦）',
      expect: /\[HIDDEN\]|\[FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    .focusable(this.overlayVisible())',
        '    .focusable(true)') }),
    },
    {
      name: '旧停放超时：45s 到点不释放卸载（保留透明停放树）',
      expect: /\[PARK\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "      this.releaseSettingsOverlay('timeout');",
        '      void serial;') }),
    },
    {
      name: '旧停放不清表：收口停放分支不清停表信号 / 不排超时',
      expect: /\[PARK\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '      this.publishSettingsOverlayDormantState(true);\n      this.scheduleSettingsOverlayParkExpiry();\n',
        '      this.publishSettingsOverlayDormantState(true);\n') }),
    },
    {
      name: '旧卸载漏树：收口卸载分支不再置 mounted=false（留下隐藏根）',
      expect: /\[PARK\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    this.settingsOverlayState = 'idle';\n    this.settingsOverlayMounted = false;\n    this.settingsOverlayShown = false;\n    this.settingsOverlayClosing = false;\n    this.settingsOverlayParams = undefined;",
        "    this.settingsOverlayState = 'idle';\n    this.settingsOverlayShown = false;\n    this.settingsOverlayClosing = false;\n    this.settingsOverlayParams = undefined;") }),
    },
    {
      name: '旧忘记释放：页面进后台不释放透明预热 / 停放 overlay',
      expect: /\[RELEASE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    // R38-1：页面进入后台即卸载透明预热 / 停放 overlay（后台不保活；open/closing 只作废停放资格）。\n    this.releaseSettingsOverlay('background');\n",
        '') }),
    },
    {
      name: '旧停放不停表信号 / 不恢复：复用停放 C 时不恢复在场与已回报（退化为 A 兜底冷启）',
      expect: /\[OPENREUSE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "        if (reuseState === 'parked' || prewarmReported) {\n          this.acceptSettingsSharedProbePresence(this.hostUrl, true);\n          this.noteSettingsSharedProbeReported();\n        }",
        '        void prewarmReported;') }),
    },
    {
      name: '旧实底无材质：可见态面板材质退回 undefined（放弃 R42-1 玻璃回归）',
      expect: /\[GLASS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "  private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));",
        '  private readonly panelMaterial = undefined;') }),
    },
    {
      name: 'R43 旧默认开启：默认开关改回 true（默认路径未回退 bindSheet）',
      expect: /\[SWITCH\]/,
      mutate: (d) => ({ pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用契约：两开关 true 时 overlay 预热 / 玻璃 / 隔离约束全部保持（基线必须全绿）',
      expectGreen: true,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({ pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用回归：开关 true 但根节点 focusable(true) 仍必须判红（强度保留）',
      expect: /\[HIDDEN\]|\[FOCUS\]/,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({
        pool: setOverlaySwitches(d.pool, true),
        overlay: replaceOnce(d.overlay, '    .focusable(this.overlayVisible())', '    .focusable(true)'),
      }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = { overlay: data.overlay, workspace: data.workspace, pool: data.pool, pane: data.pane };
      mutated = { ...base, ...arm.mutate(base) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.overlay !== data.overlay || mutated.workspace !== data.workspace ||
      mutated.pool !== data.pool || mutated.pane !== data.pane;
    const fails = judge(mutated, arm.options);
    if (arm.expectGreen) {
      const green = changed && fails.length === 0;
      console.log(`  ${green ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
      if (!green) {
        bad += 1;
        if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
        else console.log('    显式启用臂竟然判红：' + fails.join(' | '));
      }
      continue;
    }
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  const fails = judge(data);
  if (process.argv.includes('--self-test')) {
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL settings-overlay-prewarm-r38：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL settings-overlay-prewarm-r38：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R38-1 opacity(0) 页面树 overlay 空闲预热 + 关闭后原位透明停放 45s（R43 默认 false 回退 bindSheet + R28 暖池 / overlay 代码保留 / 显式启用时首开复用同一 C·早点击不重复·零第三方 0 预热·焦点·命中·读屏隔离 / 方案 B 单 C）');
  }
}