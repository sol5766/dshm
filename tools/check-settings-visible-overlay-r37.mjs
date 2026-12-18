#!/usr/bin/env node
/**
 * R37-1 门禁：页面树「仅可见态」settings overlay 承载诊断（R32-3 E1，无隐藏预热）。
 *
 * 受检矩阵：
 *   OVERLAY    DesktopSettingsOverlay.ets 仅可见态：根节点无 visibility(Visibility.None) / 隐藏根 /
 *              HitTestMode.None 常驻 / opacity(0) 常驻 / accessibilityLevel('no-hide-descendants') 常驻 /
 *              enabled(false)；不创建第二 C / 不挂 DesktopNativePluginSurface / 不迁移节点；
 *              承载同一份 buildDesktopSettingsSurface(this.params)（SettingsPane / 方案 B 单 C）。
 *   GLASS      R42-1：面板恢复玻璃质感（THICK tinted systemMaterial 或 backdropBlur + 同色半透明 tint +
 *              发丝描边/阴影回退），不再是不透明实底，也不允许裸 dialogMaterial 透底；
 *              面板尺寸 / 圆角 / 裁切 / 阴影锚点保留。
 *   FOCUS      打开后焦点入口（分区行 → 关闭钮兜底，3 次重试）、DIALOG 角色 + 读屏文本、
 *              Escape（desktopDialogEscapeClose）与遮罩点击关闭、根 focusable + tabIndex(0)；
 *              模态期底层整窗 enabled(false)+no-hide-descendants 隔离（不冻结 ArkWeb，仅命中/读屏隔离）。
 *   SWITCH     DesktopSettingsSurfacePool.ets 导出 DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED（boolean 常量开关，
 *              默认 false 注释说明回退条款）+ SETTINGS_OVERLAY_MOTION_MS(200) + SETTINGS_OVERLAY_CLOSE_SETTLE_MS(80)；
 *              R28-1 45s 暖池常量 / 闸门原样保留。
 *   ROUTE      openSettings 在 settingsOpen = true 之前、bindSheet try 之前优先尝试 overlay：
 *              tryOpenVisibleSettingsOverlay 检查开关 → 页面状态 → 暖池 idle → 尺寸 > 0；
 *              命中返回 true 并完成首开窗口 / 本地页 / 快捷键 / 账号预取登记；异常只复位 overlay 状态返回 false。
 *   FALLBACK   开关关闭 / 状态不满足 / 暖池非 idle / 打开异常 → 回退既有 bindSheet，且不触碰池状态机与已有 C：
 *              overlay 辅助方法不得调用 markParking / park( / takeForReuse / releaseSettingsSurfacePool /
 *              disposeOverlayContent / settingsSurfacePool.clear()；回退后 openSettings 原 R28-1 锚点完整。
 *   CLOSE      closeSettings 优先分流 overlay；关闭动画期间保持可见（closing），动画 + 收口余量后
 *              settingsOverlayMounted = false 卸载整棵子树（不保留隐藏树）→ settingsDismissed 收尾；
 *              关闭即发停表信号、收口清回 false；不 park / 不 dispose / 不 clear 暖池；aboutToDisappear 清理定时器/信号。
 *   MOUNT      build() 仅在 if (this.settingsOverlayMounted) 内挂 DesktopSettingsOverlay（位于隔离容器之外、
 *              外部目录 / 账号引导模态之后），不预热、不常驻；settingsOverlayMounted = true 仅出现在打开方法内。
 *   WARM       R28-1 关闭→45s 重开保活完整保留（45s 常量 / 停放闸门 / 暖实例停放 / 复用 / 释放）；
 *              overlay 打开前若暖池非 idle 直接回退 bindSheet 复用同一份 ComponentContent（不另起冷实例）。
 *   PLANB      R36 方案 B 单 C 共享锚点不破坏：SettingsPane 仅 1 个 DesktopNativePluginSurface 挂载点、
 *              唯一常驻 C 固定兄弟位置、接口 WebUI 共享锚点保留；overlay 文件不含 ComponentContent / Web(。
 *   REFRESH    refreshSettingsSurface 同步 overlay 参数；resizeSettingsSurface 同步 overlay 尺寸 / compact；
 *              openWebFromSettings / openSettingsWebSection 允许 overlay 打开态。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧实现变异臂必须判红。已登记 gates.yml（R37-2 收口）。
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

function methodSlice(text, head) {
  const a = text.indexOf(head);
  if (a < 0) return '';
  const b = text.indexOf('\n  }', a + head.length);
  if (b < 0) return '';
  return text.slice(a, b + 4);
}

/** 去掉注释（门禁只检代码，不把说明里的 "Visibility.None / opacity(0)" 误判成实现）。 */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 70)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function overlayBuildIncludes(overlay, needle) {
  const i = overlay.indexOf('  build() {');
  return i >= 0 && overlay.slice(i).includes(needle);
}

export function judge(data) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);

  // ── OVERLAY / HIDDEN：仅可见态承载 + R38-1 透明预热 / 停放由 overlayVisible() 动态收回 ──────
  need('OVERLAY', overlay.length > 0 && overlay.includes('export struct DesktopSettingsOverlay {'),
    '缺少 DesktopSettingsOverlay 组件');
  need('HIDDEN', !/\.visibility\s*\(/.test(overlayCode) && !/Visibility\./.test(overlayCode),
    'overlay 不得设置 visibility(Visibility.None) 等隐藏根属性（R38-1 透明预热只用 opacity(0) 保持挂载）');
  need('HIDDEN', !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(overlayCode) &&
    !/\.accessibilityLevel\s*\(\s*'no-hide-descendants'\s*\)/.test(overlayCode),
    'overlay 不得常驻 HitTestMode.None / accessibilityLevel(no-hide-descendants) 隐藏态');
  need('HIDDEN', !/\.opacity\s*\(\s*0(\.0*)?\s*\)/.test(overlayCode) && !/\.enabled\s*\(/.test(overlayCode),
    'overlay 不得常驻 opacity(0) 或 enabled(false) 冻结 ArkWeb');
  need('HIDDEN', !/prewarm/i.test(overlayCode) && !/warm/i.test(overlayCode),
    'overlay 组件自身不得包含任何预热（prewarm/warm）逻辑（预热排队 / 定时器归 Workspace）');
  need('HIDDEN', overlay.includes('private overlayVisible(): boolean {\n    return this.shown || this.closing;\n  }') &&
    overlayBuildIncludes(overlay, '.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuildIncludes(overlay, '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)') &&
    !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(overlayCode) &&
    overlayBuildIncludes(overlay, '.focusable(this.overlayVisible())') &&
    overlayBuildIncludes(overlay, '.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayBuildIncludes(overlay, ".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')"),
    '透明预热 / 停放态必须动态 opacity(0) + BLOCK_DESCENDANTS（R39-2，不走旧 HitTestMode.None 穿透）+ 不聚焦 + 不读屏（overlayVisible() 驱动）');
  need('HIDDEN', overlayBuildIncludes(overlay,
    ".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n        .onKeyEvent"),
    '设置面板在透明态也必须同步 no-hide-descendants（读屏兜底）');
  need('MOUNT', (overlay.match(/buildDesktopSettingsSurface\(this\.params\)/g) ?? []).length === 1 &&
    overlay.includes('Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }'),
    'overlay 必须直接承载同一份 buildDesktopSettingsSurface(this.params)');
  need('SINGLE', !/ComponentContent/.test(overlayCode) && !/DesktopNativePluginSurface/.test(overlayCode) &&
    !/\bWeb\s*\(/.test(overlayCode),
    'overlay 不得创建 ComponentContent / 第二 C / 另挂 Web（方案 B 单宿主不变）');
  need('OVERLAY', overlay.includes('export class DesktopSettingsOverlayBridge') &&
    overlay.includes('current(): DesktopSettingsSurfaceParams | undefined') &&
    overlay.includes('update(params: DesktopSettingsSurfaceParams | undefined): void') &&
    overlay.includes('reset(): void'),
    'overlay 参数桥 current/update/reset 缺失');
  need('OVERLAY', overlay.includes("@Prop @Watch('onShownChanged') shown: boolean = false;") &&
    overlay.includes("@Prop @Watch('onClosingChanged') closing: boolean = false;") &&
    overlay.includes("@Prop @Watch('onParamsRevisionChanged') paramsRevision: number = 0;") &&
    overlay.includes('private onParamsRevisionChanged(): void {'),
    'overlay 必须响应 shown / closing / paramsRevision（分区 / 主题 / compact 更新）');

  // ── GLASS：R42-1 恢复沉浸玻璃（tinted THICK 材质 + 半透明 blur 回退；不回退实底/裸透底） ──────
  const overlayBuild = overlay.slice(overlay.indexOf('  build() {'));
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
    '面板尺寸 / 圆角 / 裁切 / 阴影（compact 0 / 常规 28）缺失');
  need('GLASS', overlayBuild.includes('.backgroundColor($r(\'app.color.desktop_settings_mask\'))') &&
    overlayBuild.includes('.accessibilityLevel(\'no\')') &&
    overlayBuild.includes('.onClick((): void => {\n            this.onBackdropClose();\n          })'),
    '遮罩层 / 点击外部关闭缺失');

  // ── FOCUS / A11Y：焦点入口 / 陷阱底层隔离 / Escape / DIALOG ─────────────────────────────
  need('FOCUS', overlay.includes('private scheduleFocus(): void {') &&
    overlay.includes('this.focusAttempts >= 3') &&
    overlay.includes("const primaryKey: string = section.length > 0 ? 'desktopSettingsSection-' + section : 'desktopSettingsClose';") &&
    overlay.includes("this.getUIContext().getFocusController().requestFocus(primaryKey);") &&
    overlay.includes("this.getUIContext().getFocusController().requestFocus('desktopSettingsClose');"),
    '焦点入口（分区行 → 关闭钮兜底 + 3 次重试）锚点缺失');
  need('FOCUS', overlayBuild.includes('.onAppear((): void => {\n      if (this.shown) {\n        this.scheduleFocus();\n        this.animatePanel(true);\n      }\n    })'),
    '挂载后必须触发 scheduleFocus / animatePanel(true)（可见态首帧焦点入口）');
  need('FOCUS', overlayBuild.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    overlayBuild.includes('.accessibilityText($r(\'app.string.desktop_workspace_settings\'))') &&
    overlayBuild.includes('desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });') &&
    overlayBuildIncludes(overlay, '.focusable(this.overlayVisible())') &&
    overlayBuildIncludes(overlay, '.tabIndex(this.overlayVisible() ? 0 : -1)'),
    'DIALOG 读屏角色 / Escape 关闭 / 根节点动态 focusable + tabIndex（可见态 0 / 透明态 -1）缺失');
  need('FOCUS', overlay.includes('private clearFocusTimer(): void {') && overlay.includes('clearTimeout(this.focusTimer)') &&
    overlay.includes('aboutToDisappear(): void {') && overlay.includes('this.clearFocusTimer();'),
    '焦点重试定时器必须可清理且 aboutToDisappear 释放');
  need('FOCUS', ws.includes('private settingsVisibleOverlayModalOpen(): boolean {') &&
    ws.includes("return this.settingsOverlayMounted && (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing');") &&
    ws.includes('        .enabled(!this.settingsVisibleOverlayModalOpen())\n' +
      '        .accessibilityLevel(this.settingsVisibleOverlayModalOpen() ?\n' +
      "          'no-hide-descendants' : 'auto')"),
    'overlay 模态期底层整窗命中 / 读屏隔离链缺失（焦点陷阱依赖底层禁用）');

  // ── SWITCH：常量开关与动效常量 ──────────────────────────────────────────────────────────
  need('SWITCH', pool.includes('export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED: boolean = false;') ||
    pool.includes('export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED: boolean = true;'),
    'pool 必须导出 boolean 常量 DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED');
  need('SWITCH', pool.includes('export const SETTINGS_OVERLAY_MOTION_MS: number = 200;') &&
    pool.includes('export const SETTINGS_OVERLAY_CLOSE_SETTLE_MS: number = 80;'),
    'overlay 动效 / 收口余量常量缺失');
  need('SWITCH', /R37-1[\s\S]{0,900}export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED/.test(pool),
    'overlay 开关必须有 R37-1 注释（默认 bindSheet 回退说明）');
  need('SWITCH', ws.includes('DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED, DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED,') &&
    ws.includes('SETTINGS_OVERLAY_PREWARM_DELAY_MS, SETTINGS_OVERLAY_MOTION_MS, SETTINGS_OVERLAY_CLOSE_SETTLE_MS }') &&
    ws.includes("import { DesktopSettingsOverlay, DesktopSettingsOverlayBridge } from '../desktop/DesktopSettingsOverlay';"),
    'workspace 未接入 overlay 组件 / 开关 / 预热 / 动效常量');

  // ── ROUTE / FALLBACK：openSettings 优先 overlay，失败回退 bindSheet 不碰暖池 ──────────────
  const openSlice = slice(ws, "private async openSettings(section: string = ''): Promise<void> {",
    'private closeSettings(byUser: boolean = false): void {');
  need('ROUTE', openSlice.length > 0 &&
    openSlice.includes("    this.settingsSection = section.length > 0 ? section : 'account';\n" +
      '    // R37-1 / R38-1：页面树 overlay 承载（默认开启；R38-1 起空闲 opacity(0) 预热 + 关闭后透明停放）。\n' +
      '    // 命中时由 overlay 路径完成打开状态登记（含复用已预热 / 停放的同一 overlay 同一 C）；\n' +
      '    // 未启用 / 状态不满足 / 异常时返回 false 继续下方 bindSheet 路径（不产生双 C）。\n' +
      '    if (this.tryOpenVisibleSettingsOverlay()) { return; }\n' +
      '    // R39-2：bindSheet 回退前先释放残留的透明预热 / 停放 overlay，避免双设置树 / 双 C。\n' +
      "    this.releaseSettingsOverlay('replaced');\n" +
      '    this.settingsOpen = true;'),
    'openSettings 必须在 settingsOpen = true 之前优先尝试页面树 overlay（未命中回退 bindSheet）');
  need('ROUTE', openSlice.indexOf('this.tryOpenVisibleSettingsOverlay()') >= 0 &&
    openSlice.indexOf('this.tryOpenVisibleSettingsOverlay()') < openSlice.indexOf('this.takePooledSettingsSurface(ownerEpoch)') &&
    openSlice.indexOf('this.tryOpenVisibleSettingsOverlay()') < openSlice.indexOf('await ui.openBindSheet('),
    'overlay 路由必须位于 bindSheet 暖池复用 / 新建之前');
  const tryOpen = methodSlice(ws, 'private tryOpenVisibleSettingsOverlay(): boolean {');
  need('ROUTE', tryOpen.length > 0 &&
    tryOpen.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED) { return false; }') &&
    tryOpen.includes('if (!this.pageActive || this.switching || this.settingsOpen || this.settingsClosing) { return false; }') &&
    tryOpen.includes('if (this.settingsSurface !== undefined) { return false; }') &&
    tryOpen.includes("if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') { return false; }") &&
    tryOpen.includes('if (!(size.width > 0) || !(size.height > 0)) { return false; }'),
    'overlay 打开前置校验（开关 / 页面状态 / 已开合 / 尺寸）缺失');
  need('ROUTE', tryOpen.includes('this.settingsOverlayState = \'open\';') &&
    tryOpen.includes('this.settingsOverlayMounted = true;') &&
    tryOpen.includes('this.settingsOpen = true;') &&
    tryOpen.includes('this.beginSettingsSharedProbeWindow();') && tryOpen.includes('this.rememberLocalPage();') &&
    tryOpen.includes('this.resetShortcutChord();') && tryOpen.includes('this.syncReading();') &&
    tryOpen.includes('this.data?.accountNotices.refreshForSettings();'),
    'overlay 打开登记不完整（首开窗口 / 本地页 / 快捷键 / 账号通知预取）');
  need('FALLBACK', tryOpen.includes('} catch (_) {\n') &&
    tryOpen.includes('this.resetVisibleSettingsOverlayAfterOpenFailure();\n      return false;'),
    'overlay 打开异常必须复位状态并返回 false 交由 bindSheet 回退');
  const resetFail = methodSlice(ws, 'private resetVisibleSettingsOverlayAfterOpenFailure(): void {');
  need('FALLBACK', resetFail.length > 0 && resetFail.includes('this.settingsOverlayState = \'idle\';') &&
    resetFail.includes('this.settingsOverlayMounted = false;') && resetFail.includes('this.settingsOverlayBridge.reset();'),
    'overlay 打开失败回滚不完整');
  need('FALLBACK', !/settingsSurfacePool\.(mark|park|takeForReuse|beginOpen|clear|release)/.test(resetFail) &&
    !/releaseSettingsSurfacePool|disposeOverlayContent|settingsSurfacePool\.clear\(\)/.test(resetFail),
    'overlay 失败回滚不得触碰暖池状态机 / 已有 C');
  need('FALLBACK', openSlice.includes('this.takePooledSettingsSurface(ownerEpoch)') &&
    openSlice.includes('content.update(this.settingsSurfaceParams());') &&
    openSlice.includes('await ui.openBindSheet(content, this.settingsSheetOptions(content, size));') &&
    openSlice.includes('const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),'),
    '既有 bindSheet 回退路径（暖池复用 / 新建 / 打开）锚点回退');
  const overlayHelpers = [
    tryOpen, resetFail,
    methodSlice(ws, 'private refreshVisibleSettingsOverlayParams(): void {'),
    methodSlice(ws, 'private resizeVisibleSettingsOverlay(): void {'),
    methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {'),
    methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {'),
    methodSlice(ws, 'private resetSettingsOverlayPrewarmAfterFailure(): void {'),
    methodSlice(ws, 'private releaseSettingsOverlay(_reason:'),
    methodSlice(ws, 'private closeVisibleSettingsOverlay(byUser: boolean): void {'),
    methodSlice(ws, 'private finishVisibleSettingsOverlayDismiss(): void {'),
    methodSlice(ws, 'private scheduleSettingsOverlayParkExpiry(): void {'),
    methodSlice(ws, 'private teardownVisibleSettingsOverlay(): void {'),
  ].join('\n');
  need('FALLBACK', !/markParking\(|releaseSettingsSurfacePool\(|disposeOverlayContent\(|settingsSurfacePool\.clear\(|settingsSurfacePool\.takeForReuse\(|settingsSurfacePool\.park\(/.test(overlayHelpers),
    'overlay 辅助路径不得修改 / 释放 / 销毁 R28-1 暖池或已有 ComponentContent');
  need('SINGLE', !/new ComponentContent/.test(overlayHelpers),
    'overlay 路径不得新建第二份 ComponentContent / 第二 C');

  // ── WARM：R28-1 45s 暖池保留 + overlay 与暖池互斥 ───────────────────────────────────────
  need('WARM', pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS: number = 5000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS: number = 120000;') &&
    pool.includes('export class DesktopSettingsSurfacePool {') && pool.includes('takeForReuse()') &&
    pool.includes('shouldKeepDesktopSettingsSurfacePool('),
    'R28-1 45s 暖池常量 / 状态机锚点回退');
  need('WARM', tryOpen.includes("if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }") &&
    tryOpen.includes('R28-1：暖池有停放暖实例'),
    '暖池非 idle 时 overlay 必须回退 bindSheet 复用同一份暖 ComponentContent（不得另起冷实例）');
  const closeSlice = after(ws, 'private closeSettings(byUser: boolean = false): void {', 1600);
  need('CLOSE', closeSlice.includes("if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') {\n" +
      '      this.closeVisibleSettingsOverlay(byUser);\n' +
      '      return;\n' +
      '    }') &&
    closeSlice.indexOf('this.closeVisibleSettingsOverlay(byUser)') < closeSlice.indexOf('const content = this.settingsSurface;'),
    'closeSettings 必须优先分流 overlay 可见态关闭（先于 bindSheet content 判空）');
  need('WARM', closeSlice.includes('this.settingsSurfacePool.markParking()') &&
    closeSlice.includes('this.settingsClosingByUser = byUser;\n    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。\n    this.endSettingsSharedProbeWindow();'),
    'closeSettings 的 R28-1 停放 / R27-1 清理锚点回退');
  const dismissed = after(ws, 'private settingsDismissed(): void {', 5200);
  need('WARM', dismissed.includes('this.settingsSurfacePool.park(content, this.hostUrl, this.settingsOwnerEpoch,') &&
    dismissed.includes('this.settingsSurfacePool.clear();') && dismissed.includes('if (!parked && content !== undefined) {'),
    'settingsDismissed 暖池停放 / 清理锚点回退');
  need('WARM', ws.includes("this.releaseSettingsSurfacePool('background');") &&
    ws.includes("this.releaseSettingsSurfacePool('host-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('owner-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('plugin-change');") &&
    ws.includes("this.releaseSettingsSurfacePool('zero-thirdparty');") &&
    ws.includes("this.releaseSettingsSurfacePool('memory-pressure');") &&
    ws.includes("this.releaseSettingsSurfacePool('destroy');"),
    'R28-1 暖池释放闸门（后台 / 宿主 / owner / 插件 / 零第三方 / 内存 / 销毁）回退');

  // ── CLOSE：关闭动画期间可见 → 收口卸载整棵子树 → settingsDismissed 收尾 ─────────────────
  const closeOverlay = methodSlice(ws, 'private closeVisibleSettingsOverlay(byUser: boolean): void {');
  need('CLOSE', closeOverlay.length > 0 &&
    closeOverlay.includes("if (this.settingsOverlayState !== 'open' || this.settingsClosing) { return; }") &&
    closeOverlay.includes('this.settingsOverlayState = \'closing\';') &&
    closeOverlay.includes('this.settingsOverlayShown = false;') &&
    closeOverlay.includes('this.settingsOverlayClosing = true;') &&
    closeOverlay.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));') &&
    closeOverlay.includes('const duration: number = motionDuration(SETTINGS_OVERLAY_MOTION_MS, this.getUIContext().getHostContext()) +\n      SETTINGS_OVERLAY_CLOSE_SETTLE_MS;') &&
    closeOverlay.includes('this.settingsOverlayCloseTimer = setTimeout((): void => {') &&
    closeOverlay.includes('if (serial !== this.settingsOverlayCloseSerial || this.settingsOverlayState !== \'closing\') { return; }') &&
    closeOverlay.includes('this.finishVisibleSettingsOverlayDismiss();'),
    'overlay 关闭动画 / 单次收口定时器 / 停表信号锚点缺失');
  const finishOverlay = methodSlice(ws, 'private finishVisibleSettingsOverlayDismiss(): void {');
  need('CLOSE', finishOverlay.length > 0 &&
    finishOverlay.includes('!this.settingsOverlayPoisoned && shouldKeepDesktopSettingsSurfacePool({') &&
    finishOverlay.includes("this.settingsOverlayState = 'parked';") &&
    finishOverlay.includes('this.scheduleSettingsOverlayParkExpiry();') &&
    finishOverlay.includes('this.settingsOverlayState = \'idle\';') &&
    finishOverlay.includes('this.settingsOverlayMounted = false;') &&
    finishOverlay.includes('this.settingsOverlayBridge.reset();') &&
    finishOverlay.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    finishOverlay.includes('publishSettingsSurfacePoolCommand(\'\');') &&
    finishOverlay.includes('this.settingsDismissed();'),
    'overlay 收口必须按 R28 闸门决定原位透明停放（45s）或卸载整棵子树、清回停表信号并走 settingsDismissed 收尾');
  need('CLOSE', methodSlice(ws, 'private scheduleSettingsOverlayParkExpiry(): void {')
      .includes('this.releaseSettingsOverlay(\'timeout\');') &&
    methodSlice(ws, 'private scheduleSettingsOverlayParkExpiry(): void {')
      .includes('this.settingsPoolKeepAliveMs()'),
    'overlay 停放 45s 超时必须按 R28 同口径 TTL 释放卸载');
  const destroyAt = ws.indexOf("this.releaseSettingsSurfacePool('destroy');");
  const wsDisappear = destroyAt < 0 ? '' : ws.slice(Math.max(0, destroyAt - 1600), destroyAt + 900);
  need('CLOSE', wsDisappear.includes('this.detachSettingsSurfacePoolMemoryGuard();') &&
    wsDisappear.includes('this.teardownVisibleSettingsOverlay();') &&
    wsDisappear.indexOf('this.teardownVisibleSettingsOverlay();') < wsDisappear.indexOf('this.cancelSidebarAnimation();'),
    'aboutToDisappear 必须清理 overlay 定时器 / 信号');
  need('CLOSE', ws.includes("private openSettingsWebSection(section: string): void {") &&
    slice(ws, 'private openSettingsWebSection(section: string): void {', '\n  }').includes("(this.settingsSurface === undefined && this.settingsOverlayState !== 'open')") &&
    slice(ws, 'private openWebFromSettings(asDefault: boolean): void {', '\n  }').includes("(this.settingsSurface === undefined && this.settingsOverlayState !== 'open')"),
    'overlay 打开态（无 ComponentContent）下 Web 设置入口判空回退');

  // ── MOUNT：仅打开期间挂载（不预热 / 不常驻 / 隔离容器之外） ─────────────────────────────
  const buildStart = ws.indexOf('  build() {\n    // The ability color mode drives the workspace');
  const buildEnd = buildStart < 0 ? -1 : ws.indexOf("\n    }.width('100%').height('100%')", buildStart);
  const wsBuild = buildStart >= 0 && buildEnd > buildStart ? ws.slice(buildStart, buildEnd) : '';
  need('MOUNT', wsBuild.length > 0 &&
    wsBuild.includes('      if (this.settingsOverlayMounted) {\n        DesktopSettingsOverlay({') &&
    wsBuild.includes('bridge: this.settingsOverlayBridge,') &&
    wsBuild.includes('shown: this.settingsOverlayShown,') &&
    wsBuild.includes('closing: this.settingsOverlayClosing,') &&
    wsBuild.includes('paramsRevision: this.settingsOverlayParamsRevision,') &&
    wsBuild.includes('panelCompact: this.settingsOverlayCompact,') &&
    wsBuild.includes('panelWidth: this.settingsOverlayWidth,') &&
    wsBuild.includes('panelHeight: this.settingsOverlayHeight,') &&
    wsBuild.includes('onBackdropClose: (): void => { this.closeSettings(true); }'),
    'build() 必须仅在 settingsOverlayMounted 下挂载 DesktopSettingsOverlay 并传齐 props');
  need('MOUNT', (ws.match(/this\.settingsOverlayMounted = true;/g) ?? []).length === 2 &&
    tryOpen.includes('this.settingsOverlayMounted = true;') &&
    methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {').includes('this.settingsOverlayMounted = true;') &&
    !/settingsOverlayMounted = true/.test(after(ws, 'aboutToAppear(): void {', 2000)),
    'settingsOverlayMounted 只能在空闲预热挂载（R38-1）与打开设置时置真（禁止启动 / 首屏抢挂）');
  const onboardIdx = wsBuild.indexOf('DesktopAccountOnboardingLayer({');
  const extIdx = wsBuild.indexOf('DesktopExternalDirectory({');
  const overlayIdx = wsBuild.indexOf('if (this.settingsOverlayMounted) {');
  const isoIdx = wsBuild.indexOf('.enabled(!this.settingsVisibleOverlayModalOpen())');
  need('MOUNT', onboardIdx >= 0 && extIdx >= 0 && overlayIdx >= 0 && isoIdx > 0 &&
    overlayIdx > isoIdx && overlayIdx < onboardIdx && overlayIdx < extIdx,
    'overlay 必须挂在隔离容器之外、账号引导 / 外部目录更高模态之前（R39-2 z-order 不盖过更高模态）');
  const eligible = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  need('PREWARM', eligible.length > 0 &&
    eligible.includes('!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED || !DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED') &&
    eligible.includes('if (!this.compatibleClientPlugins) { return false; }') &&
    eligible.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }') &&
    eligible.includes('!this.pageActive || !this.pageVisible || !this.ready || this.switching') &&
    eligible.includes('this.accountOnboarding.visible || this.externalDirectoryOpen() || this.pluginShellVisible()') &&
    eligible.includes("this.settingsOverlayState !== 'idle'") &&
    eligible.includes('this.settingsSurface !== undefined') &&
    eligible.includes("this.settingsSurfacePool.stateName() !== 'idle'"),
    'opacity(0) 预热资格缺失（开关 / 真实第三方确认 / 就绪可见 / 更高模态排除 / 空闲 / 无 bindSheet / 暖池 idle）');
  const prewarmMount = methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {');
  need('PREWARM', prewarmMount.length > 0 &&
    prewarmMount.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    prewarmMount.includes('this.settingsOverlayShown = false;') &&
    prewarmMount.includes("this.settingsOverlayState = 'prewarm';") &&
    prewarmMount.includes('this.settingsOverlayMounted = true;') &&
    !prewarmMount.includes('this.settingsOpen = true') && !prewarmMount.includes('this.settingsOpen=true'),
    '预热挂载必须以 opacity(0)（shown=false）非模态预挂同一 overlay，且不得置 settingsOpen');
  const schedule = methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {');
  need('PREWARM', schedule.length > 0 &&
    schedule.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    schedule.includes('SETTINGS_OVERLAY_PREWARM_DELAY_MS') &&
    schedule.includes('serial !== this.settingsOverlayPrewarmSerial') &&
    schedule.includes('this.mountSettingsOverlayPrewarm();'),
    '空闲预热必须按 1.2s 延迟 + 串行号防晚到回调挂载');
  need('PREWARM', after(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {', 1900)
      .includes('if (next) { this.scheduleSettingsOverlayPrewarm(); }') &&
    after(ws, 'onPageShow(): void {', 900).includes('this.scheduleSettingsOverlayPrewarm();') &&
    after(ws, 'private onPluginShellHostReadyChanged(): void {', 1400)
      .includes('this.scheduleSettingsOverlayPrewarm();') &&
    methodSlice(ws, 'private resizeSettingsSurface(): void {').includes('this.scheduleSettingsOverlayPrewarm();'),
    '预热触发点缺失（真实第三方兼容 / 回前台 / ready / 工作台尺寸）');
  need('REFRESH', methodSlice(ws, 'private refreshSettingsSurface(): void {')
    .includes('this.refreshVisibleSettingsOverlayParams();'),
    'refreshSettingsSurface 未同步 overlay 参数（分区 / 主题 / compact / owner 代次）');
  need('REFRESH', after(ws, 'private resizeSettingsSurface(): void {', 400)
    .includes('this.resizeVisibleSettingsOverlay();'),
    'resizeSettingsSurface 未同步 overlay 尺寸 / compact');
  need('REFRESH', methodSlice(ws, 'private refreshVisibleSettingsOverlayParams(): void {')
    .includes('this.settingsOverlayParamsRevision++;') &&
    methodSlice(ws, 'private resizeVisibleSettingsOverlay(): void {')
      .includes('if (previous?.compact !== size.compact) { this.refreshSettingsSurface(); }'),
    'overlay 参数 / compact 变更未触发重渲染');

  // ── PLANB：R36 方案 B 单 C 共享锚点不破坏 ───────────────────────────────────────────────
  need('PLANB', (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/this\.pluginOriginalSection\(\)/g) ?? []).length === 1 &&
    pane.includes('if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }'),
    'SettingsPane 方案 B 单 C 宿主锚点回退（必须仍仅 1 个 DesktopNativePluginSurface 挂载点）');
  need('PLANB', pane.includes('private pluginOriginalSurfaceActive(): boolean {') &&
    pane.includes('private pluginInterfaceWebSurfaceActive(): boolean {') &&
    pane.includes('this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive()') &&
    pane.includes('this.sharedProbeInstanceSerial') &&
    pane.includes('private pluginOriginalPresetSection(): string {'),
    'R36 插件接口 WebUI ↔ 插件分区共享同一 C 的锚点回退');
  need('PLANB', ws.includes('const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),') &&
    (ws.match(/wrapBuilder\(buildDesktopSettingsSurface\)/g) ?? []).length === 1,
    'workspace 建 C 点必须仍只有 bindSheet 路径 1 处（方案 B 不增第二 C）');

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
      name: '旧预热：build() 无条件常驻挂载 overlay（启动即预热）',
      expect: /\[MOUNT\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '      if (this.settingsOverlayMounted) {\n        DesktopSettingsOverlay({',
        '      if (true) {\n        DesktopSettingsOverlay({') }),
    },
    {
      name: '旧 bindSheet 默认：openSettings 去掉 overlay 优先分支（永远 bindSheet）',
      expect: /\[ROUTE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    if (this.tryOpenVisibleSettingsOverlay()) { return; }\n', '') }),
    },
    {
      name: '旧第二 C：overlay 内另挂常驻 C 宿主（破坏方案 B 单 C）',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '        Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }',
        '        Stack() {\n          DesktopNativePluginSurface({})\n          buildDesktopSettingsSurface(this.params)\n        }') }),
    },
    {
      name: '旧第二 C：overlay 打开路径新建 ComponentContent',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '      this.settingsOverlayState = \'open\';',
        '      this.settingsOverlayState = \'open\';\n      const extra = new ComponentContent<DesktopSettingsSurfaceParams>();') }),
    },
    {
      name: '旧焦点：overlay 挂载后不再把焦点送到设置分区 / 关闭钮',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '      if (this.shown) {\n        this.scheduleFocus();\n        this.animatePanel(true);\n      }',
        '      if (this.shown) {\n        this.animatePanel(true);\n      }') }),
    },
    {
      name: '旧焦点：去掉 Escape 关闭（desktopDialogEscapeClose）',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '          desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });',
        '          void event;') }),
    },
    {
      name: '旧暖池：overlay 打开绕过暖池 idle 闸门（暖实例未复用另起冷实例）',
      expect: /\[WARM\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }\n    try {",
        '    try {') }),
    },
    {
      name: '旧暖池：overlay 收口时释放 / 清空 R28-1 暖池',
      expect: /\[FALLBACK\]|\[WARM\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    this.settingsOverlayPoisoned = false;\n    this.settingsDismissed();',
        "    this.releaseSettingsSurfacePool('replaced');\n    this.settingsOverlayPoisoned = false;\n    this.settingsDismissed();") }),
    },
    {
      name: '旧暖池：删掉 45s 保活默认常量',
      expect: /\[WARM\]/,
      mutate: (d) => ({ pool: replaceOnce(d.pool,
        'export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;',
        'export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 900;') }),
    },
    {
      name: '旧方案 B 破坏：SettingsPane 常驻 C 宿主被挂两次',
      expect: /\[PLANB\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '          if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }',
        '          if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }\n          if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }') }),
    },
    {
      name: '旧实底无材质：overlay 面板材质退回 undefined（放弃 R42-1 玻璃回归）',
      expect: /\[GLASS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "  private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));",
        '  private readonly panelMaterial = undefined;') }),
    },
    {
      name: '旧隐藏预热：overlay 根节点加常驻 opacity(0)（R38-1 改为动态透明，静态常驻判红）',
      expect: /\[HIDDEN\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "    .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n    .onKeyEvent",
        "    .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n    .opacity(0)\n    .onKeyEvent") }),
    },
    {
      name: '旧焦点泄漏：overlay 根节点常驻 focusable(true)（透明停放仍可获焦）',
      expect: /\[HIDDEN\]|\[FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    .focusable(this.overlayVisible())',
        '    .focusable(true)') }),
    },
    {
      name: '旧关闭留树：收口卸载分支不再清 mounted（保留隐藏子树）',
      expect: /\[CLOSE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    this.clearSettingsOverlayPrewarmTimer();\n    this.settingsOverlayState = 'idle';\n    this.settingsOverlayMounted = false;",
        "    this.clearSettingsOverlayPrewarmTimer();\n    this.settingsOverlayState = 'idle';") }),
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
    const fails = judge(mutated);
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
      console.error(`BASELINE FAIL settings-visible-overlay-r37：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL settings-visible-overlay-r37：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R37-1 页面树仅可见态 settings overlay 诊断（无隐藏预热 / 不透明实底 / 焦点+Escape+DIALOG / 默认 bindSheet 回退 / 暖池 45s 保留 / 方案 B 单 C / 失败回退不开第二 C）');
  }
}