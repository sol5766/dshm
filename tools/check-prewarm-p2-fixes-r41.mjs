#!/usr/bin/env node
/**
 * R41-1 门禁：预热/停放 P2 收口 + 残留 R39-1 #5/#8。
 *
 * 受检矩阵：
 *   DORMANT     透明预热 / 停放 / 暖池停放状态贯穿 SettingsPane：domainPanelDormantNow 同时看 overlay 休眠与
 *               暖池停放；onDomainPanelVisibility(true) 在休眠期（含缩放/旋转重发）不得置 true；
 *               syncOverlayDormant 进出都驱动域轮询闸门；可见 open / bindSheet 恢复不依赖 everVisible。
 *   PREWARM-POLL 透明预热期把 domainPanelVisible 置 false 并清域刷新 / 1vp 武装 / 兜底；由既有
 *               active: this.domainPanelVisible 与 hiddenPollActive: sharedSettingsProbeServing() 停掉域槽 /
 *               域注册表 / 隐藏 C 轮询（R39-1 #5）。requestDomainRefresh / scheduleDomainRegistryArm 均带休眠闸门。
 *   PREWARM-KEEP 停表不伤预热：canPrewarm* 不得按 overlayDormant 拒绝（仅暖池停放拒绝），pause 不得撤销 / 卸载 C。
 *   MODAL-RESCHEDULE 账号引导 / 外部目录 / 插件壳关闭后安全补排空闲预热；资格仍保留三者互斥（R40-3 P2-2）。
 *   STALE-SNAPSHOT prewarm/parked 快照失配释放旧透明树后不得在同一 tick 再置 mounted=true，回退 bindSheet 全新打开
 *               （R39-1 #8）。
 *   CONFIRMED   R39-2 confirmed 硬门禁 / fail-closed / 零第三方 0 预热不回退。
 *   REGRESSION  R39 隔离 / R38 overlay / R28 暖池停放锚点不回退。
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

function after(text, head, len) {
  const a = text.indexOf(head);
  return a < 0 ? '' : text.slice(a, a + len);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

export function judge(data) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const wsCode = stripComments(ws);
  const paneCode = stripComments(pane);

  const visibilityFn = methodSlice(pane, 'private onDomainPanelVisibility(visible: boolean): void {');
  const dormantFn = methodSlice(pane, 'private domainPanelDormantNow(): boolean {');
  const pauseFn = methodSlice(pane, 'private pauseDomainPollingForDormancy(): void {');
  const resumeFn = methodSlice(pane, 'private resumeDomainPollingAfterDormancy(): void {');
  const syncDormantFn = methodSlice(pane, 'private syncOverlayDormant(): void {');
  const overlayDormantFn = methodSlice(pane, 'private overlayDormantNow(): boolean {');
  const parkedChangedFn = methodSlice(pane, 'private onPoolParkedChanged(): void {');
  const requestFn = methodSlice(pane, 'private requestDomainRefresh(): void {');
  const armFn = methodSlice(pane, 'private scheduleDomainRegistryArm(): void {');
  const canPluginFn = methodSlice(pane, 'private canPrewarmPluginSurface(): boolean {');
  const canSharedFn = methodSlice(pane, 'private canPrewarmSharedSettingsSurface(): boolean {');
  const servingFn = methodSlice(pane, 'private sharedSettingsProbeServing(): boolean {');
  const paneScheduleFn = methodSlice(pane, 'private schedulePluginSurfacePrewarm(): void {');

  const eligibleFn = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  const wsScheduleFn = methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {');
  const mountPrewarmFn = methodSlice(ws, 'private mountSettingsOverlayPrewarm(): void {');
  const acceptFn = methodSlice(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {');
  const tryOpenFn = methodSlice(ws, 'private tryOpenVisibleSettingsOverlay(): boolean {');
  const onboardingFn = methodSlice(ws, 'private showAccountOnboarding(view: DesktopOnboardingView): void {');
  const externalDirCloseFn = methodSlice(ws, 'private closeExternalDirectory(): void {');
  const pluginShellCloseFn = methodSlice(ws, 'private closePluginShellOverlay(): void {');
  const openSettingsFn = methodSlice(ws, 'private async openSettings(section: string = \'\'): Promise<void> {');

  // ── DORMANT：休眠态贯穿 SettingsPane，停放/预热可见回调不复活 ──────────────────────────
  need('DORMANT', dormantFn.includes('return this.overlayDormantNow() || this.settingsSurfacePoolParkingNow();'),
    'domainPanelDormantNow 必须同时包含 overlay 休眠与暖池停放实时判据');
  const visGuard = visibilityFn.indexOf('if (this.domainPanelDormantNow()) { return; }');
  const visEver = visibilityFn.indexOf('this.domainPanelEverVisible = true;');
  need('DORMANT', visGuard >= 0 && visEver >= 0 && visGuard < visEver,
    'onDomainPanelVisibility(true) 必须在置 everVisible / domainPanelVisible 前拦截透明预热/停放（缩放/旋转重发不得复活轮询）');
  const syncPause = syncDormantFn.indexOf('this.pauseDomainPollingForDormancy();');
  const syncResume = syncDormantFn.indexOf('this.resumeDomainPollingAfterDormancy();');
  need('DORMANT', syncDormantFn.includes('if (dormant) {') && syncPause >= 0 && syncResume > syncPause,
    'syncOverlayDormant 必须在 dormant=true 时暂停域轮询、false 时恢复');
  need('DORMANT', pauseFn.includes('if (this.domainPanelVisible) { this.domainPanelVisible = false; }') &&
    pauseFn.includes('this.cancelDomainRefresh();') &&
    pauseFn.includes('this.cancelDomainRegistryArm();') &&
    pauseFn.includes('this.cancelSharedDomainFallback();') &&
    pauseFn.includes('this.syncSharedSettingsProbePresence();'),
    'pauseDomainPollingForDormancy 必须置 domainPanelVisible=false 并清域刷新 / 武装 / 兜底 / 在场');
  need('DORMANT', resumeFn.indexOf('if (this.domainPanelDormantNow()) { return; }') >= 0 &&
    resumeFn.includes('this.domainPanelVisible = true;') &&
    resumeFn.includes('this.syncSharedSettingsProbePresence();') &&
    resumeFn.includes('if (!wasActive && this.domainPaneAppeared) {') &&
    resumeFn.includes('this.requestDomainRefresh();') &&
    resumeFn.includes('this.schedulePluginSurfacePrewarm();'),
    'resumeDomainPollingAfterDormancy 必须在非休眠时才恢复 active / 在场 / 补拍 / 预热排程');
  need('DORMANT', parkedChangedFn.includes('if (this.domainPanelVisible) { this.domainPanelVisible = false; }') &&
    parkedChangedFn.includes('if (!this.domainPanelVisible && this.domainPanelEverVisible) { this.domainPanelVisible = true; }') &&
    parkedChangedFn.includes('if (!this.overlayDormantNow() && !this.domainPanelVisible) { this.domainPanelVisible = true; }') &&
    parkedChangedFn.includes('if (this.overlayDormantNow()) {\n      if (this.domainPanelVisible) { this.domainPanelVisible = false; }'),
    'onPoolParkedChanged 必须保留 R39 停放锚点、overlay 休眠已解除时直接恢复 active（R40-3 #5），且 overlay 仍休眠不得复活');
  need('DORMANT', requestFn.indexOf('if (this.domainPanelDormantNow()) { return; }') >= 0 &&
    requestFn.indexOf('if (this.domainPanelDormantNow()) { return; }') < requestFn.indexOf('this.domainRefreshTimer = setTimeout(') &&
    (requestFn.match(/if \(this\.domainPanelDormantNow\(\)\) \{ return; \}/g) ?? []).length >= 2,
    'requestDomainRefresh 入口与 timer 回调都必须拦截透明休眠期');
  const armGuard = armFn.indexOf('if (this.domainPanelDormantNow()) { return; }');
  need('DORMANT', armGuard >= 0 && armGuard < armFn.indexOf('this.domainRegistryArmTimer = setTimeout(') &&
    (armFn.match(/if \(this\.domainPanelDormantNow\(\)\) \{ return; \}/g) ?? []).length >= 2,
    'scheduleDomainRegistryArm 入口与 1vp 武装回调都必须拦截透明休眠期');
  need('DORMANT', overlayDormantFn.includes('const signal: string | undefined = AppStorage.get<string>(SETTINGS_OVERLAY_DORMANT_KEY);') &&
    overlayDormantFn.indexOf('if (signal !== undefined)') >= 0 &&
    overlayDormantFn.indexOf('if (signal !== undefined)') < overlayDormantFn.indexOf('settingsOverlayDormantForOwner(this.overlayDormantSignal, owner)'),
    'overlayDormantNow 必须优先读取 AppStorage 权威值，避免旧真值回灌');

  // ── PREWARM-POLL：透明预热期域槽 / 域注册表 / 隐藏 C 轮询也停表（R39-1 #5） ───────────
  need('PREWARM-POLL', syncPause >= 0 && pauseFn.includes('if (this.domainPanelVisible) { this.domainPanelVisible = false; }'),
    '透明预热（overlayDormant=true 且非暖池停放）必须经 pause 把 domainPanelVisible 置 false，否则域槽与隐藏 C 仍轮询');
  need('PREWARM-POLL', pane.includes('active: this.domainPanelVisible,') &&
    pane.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    servingFn.includes('if (!this.domainPanelVisible) { return false; }') &&
    !paneCode.includes('active: this.domainSlotActive()'),
    '域槽 active / 隐藏 C hiddenPollActive 必须继续受 domainPanelVisible 统一闸门控制');
  need('PREWARM-POLL', pane.includes("@StorageProp('dshSettingsOverlayDormant') @Watch('onOverlayDormantChanged') private overlayDormantSignal: string = '';") &&
    pane.includes('private onOverlayDormantChanged(): void {\n    this.syncOverlayDormant();\n  }') &&
    pauseFn.includes('this.cancelDomainRefresh();') &&
    pauseFn.includes('this.cancelDomainRegistryArm();'),
    'SettingsPane 必须订阅 overlay 透明休眠信号并在变化时经 pause 清掉域刷新 / 武装定时器');

  // ── PREWARM-KEEP：停表不得阻断 C 预热加载（overlayDormant 与 poolParked 区分） ──────────
  need('PREWARM-KEEP', canPluginFn.length > 0 && canSharedFn.length > 0 &&
    canPluginFn.includes('if (this.settingsSurfacePoolParkingNow()) { return false; }') &&
    canSharedFn.includes('if (this.settingsSurfacePoolParkingNow()) { return false; }') &&
    !stripComments(canPluginFn).includes('overlayDormantNow') &&
    !stripComments(canSharedFn).includes('overlayDormantNow'),
    'canPrewarm* 只能按暖池停放拒绝预热；透明 overlay 预热期仍必须允许 C 加载');
  need('PREWARM-KEEP', pauseFn.length > 0 &&
    !stripComments(pauseFn).includes('cancelPluginSurfacePrewarm') &&
    !stripComments(pauseFn).includes('suspendUnusedPrewarmSurface') &&
    !stripComments(pauseFn).includes('disposeSharedSettingsProbe') &&
    !stripComments(pauseFn).includes('pluginSurfaceMounted = false'),
    'pauseDomainPollingForDormancy 不得撤销 / 卸载 C 或取消 C 预热加载');
  need('PREWARM-KEEP', pane.includes('this.schedulePluginSurfacePrewarm();') &&
    paneScheduleFn.includes('if (!this.pluginCompatibleConfirmed) { return; }') &&
    !stripComments(paneScheduleFn).includes('overlayDormantNow'),
    'SettingsPane 透明预热期仍必须保留 confirmed 后 C 预热排程');

  // ── MODAL-RESCHEDULE：更高模态关闭后安全补排预热（R40-3 P2-2） ─────────────────────────
  need('MODAL-RESCHEDULE', eligibleFn.includes('if (this.accountOnboarding.visible || this.externalDirectoryOpen() || this.pluginShellVisible()) { return false; }'),
    'settingsOverlayPrewarmEligible 必须继续排除账号引导 / 外部目录 / 插件壳');
  const onboardingAssign = onboardingFn.indexOf('this.accountOnboarding = view;');
  const onboardingLog = onboardingFn.indexOf("this.prewarmTimingLog('prewarm.opportunity', 'reason=onboarding-closed');");
  const onboardingSchedule = onboardingFn.indexOf('this.scheduleSettingsOverlayPrewarm();');
  need('MODAL-RESCHEDULE', onboardingFn.includes('const previous = this.accountOnboarding.visible;') &&
    onboardingFn.includes('if (previous && !view.visible) {') &&
    onboardingAssign >= 0 && onboardingLog > onboardingAssign && onboardingSchedule > onboardingLog,
    '账号引导关闭（visible true→false）后必须先落新状态再补排空闲预热');
  const extClear = externalDirCloseFn.indexOf('this.externalDirectoryVisit = 0;');
  const extLog = externalDirCloseFn.indexOf("this.prewarmTimingLog('prewarm.opportunity', 'reason=external-dir-closed');");
  const extSchedule = externalDirCloseFn.indexOf('this.scheduleSettingsOverlayPrewarm();');
  need('MODAL-RESCHEDULE', extClear >= 0 && extLog > extClear && extSchedule > extLog,
    '外部目录关闭清 visit 后必须补排空闲预热');
  const shellClear = pluginShellCloseFn.indexOf("this.pluginShellTarget = '';");
  const shellLog = pluginShellCloseFn.indexOf("this.prewarmTimingLog('prewarm.opportunity', 'reason=plugin-shell-closed');");
  const shellSchedule = pluginShellCloseFn.indexOf('this.scheduleSettingsOverlayPrewarm();');
  need('MODAL-RESCHEDULE', pluginShellCloseFn.includes('if (this.pluginShellTarget.length === 0) { return; }') &&
    shellClear >= 0 && shellLog > shellClear && shellSchedule > shellLog,
    '插件壳目标清空后必须补排空闲预热');
  need('MODAL-RESCHEDULE', wsScheduleFn.indexOf('if (!this.settingsOverlayPrewarmEligible()) { return; }') >= 0 &&
    mountPrewarmFn.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }'),
    'schedule / mount 必须继续先过资格闸门，模态关闭补排不得绕过更高层互斥');

  // ── STALE-SNAPSHOT：失配快照释放后不得同 tick 再挂（R39-1 #8） ─────────────────────────
  const staleRelease = tryOpenFn.indexOf("this.releaseSettingsOverlay('not-eligible');");
  const staleElse = tryOpenFn.lastIndexOf('} else {', staleRelease);
  const staleReturn = tryOpenFn.indexOf('return false;', staleRelease);
  const stalePrewarmReported = tryOpenFn.indexOf('const prewarmReported: boolean = this.settingsSharedProbeReported;');
  const staleSegment = staleRelease >= 0 && staleReturn >= 0 ? tryOpenFn.slice(staleRelease, staleReturn) : '';
  need('STALE-SNAPSHOT', staleRelease >= 0 && staleElse >= 0 && staleReturn > staleRelease &&
    stalePrewarmReported > staleReturn && !staleSegment.includes('settingsOverlayMounted = true'),
    'prewarm/parked 快照失配释放后必须在同一分支 return false 回退 bindSheet，不得同 tick 再置 mounted=true 复用旧树');
  need('STALE-SNAPSHOT', openSettingsFn.includes('if (this.tryOpenVisibleSettingsOverlay()) { return; }') &&
    openSettingsFn.includes("this.releaseSettingsOverlay('replaced');") &&
    !openSettingsFn.includes('settingsOverlayMounted = true'),
    'openSettings 必须保留 overlay 优先 + 失配释放后幂等清理并回退 bindSheet 全新打开');

  // ── CONFIRMED：R39-2 硬门禁 / fail-closed / 零第三方 0 预热 ───────────────────────────
  need('CONFIRMED', eligibleFn.includes('if (!this.compatibleClientPlugins) { return false; }') &&
    eligibleFn.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }'),
    'settingsOverlayPrewarmEligible 必须同时保留零第三方与 confirmed 硬门禁');
  need('CONFIRMED', !/compatibleClientPluginsConfirmed\s*=\s*true/.test(wsCode) &&
    acceptFn.includes('const confirmed: boolean = this.compatibleAcceptConfirmed && next;') &&
    acceptFn.includes('if (next && !confirmed) { this.releaseSettingsOverlay(\'not-eligible\'); }'),
    '不得放宽 confirmed 口径或删除 unconfirmed 释放');
  need('CONFIRMED', wsScheduleFn.indexOf('settingsOverlayPrewarmEligible()') >= 0 &&
    wsScheduleFn.indexOf('settingsOverlayPrewarmEligible()') < wsScheduleFn.indexOf('setTimeout(') &&
    paneScheduleFn.includes('if (!this.pluginCompatible) { return; }') &&
    (paneScheduleFn.match(/if \(!this\.pluginCompatibleConfirmed\) \{ return; \}/g) ?? []).length >= 2 &&
    paneScheduleFn.indexOf('if (!this.pluginCompatibleConfirmed) { return; }') < paneScheduleFn.indexOf('setTimeout('),
    '工作台 / SettingsPane 排程都必须先过 confirmed + 零第三方硬门禁（入口与到点复核）');
  need('CONFIRMED', ws.includes('compatibleClientPlugins: this.compatibleClientPlugins && this.compatibleClientPluginsConfirmed,'),
    '设置面参数 compatibleClientPlugins 必须仍与 confirmed 合取');

  // ── REGRESSION：R39 隔离 / R38 overlay / R28 暖池锚点 ────────────────────────────────
  need('REGRESSION', overlay.includes('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)') &&
    overlay.includes('.focusable(this.overlayVisible())') &&
    !/HitTestMode\.None/.test(stripComments(overlay)) &&
    !/\.enabled\s*\(/.test(stripComments(overlay)),
    'R39 overlay 透明态 BLOCK_DESCENDANTS / focusable(visible) 隔离回退');
  need('REGRESSION', pane.includes('.hitTestBehavior(this.overlayDormant ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)') &&
    pane.includes('.focusable(!this.overlayDormant)') &&
    !/\.hitTestBehavior\(this\.overlayDormant \? HitTestMode\.None/.test(paneCode),
    'R39 SettingsPane 根休眠隔离回退');
  need('REGRESSION', sliceCount(ws, 'this.settingsOverlayMounted = true;') === 2 &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    ws.includes('this.publishSettingsOverlayDormantState(true);\n      this.settingsOverlayMounted = true;'),
    'R38 overlay 单挂载点 / 单 C 锚点回退');
  need('REGRESSION', parkedChangedFn.includes('this.cancelDomainRefresh();') &&
    parkedChangedFn.includes('this.cancelPluginSurfacePrewarm();') &&
    parkedChangedFn.includes('this.cancelSharedDomainFallback();') &&
    parkedChangedFn.includes('this.syncSharedSettingsProbePresence();'),
    'R28 暖池停放停表锚点回退');
  need('REGRESSION', pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;') &&
    pool.includes('export const SETTINGS_OVERLAY_PREWARM_DELAY_MS: number = 1200;'),
    'R28 45s 暖池 / R38 1.2s 兜底常量回退');

  return fails;
}

function sliceCount(text, needle) {
  return text.split(needle).length - 1;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧停放复活轮询：可见回调不再判断透明预热/停放',
      expect: /\[DORMANT\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '      if (this.domainPanelDormantNow()) { return; }\n      this.domainPanelEverVisible = true;',
        '      this.domainPanelEverVisible = true;') }),
    },
    {
      name: '旧预热期轮询：透明预热进入休眠不暂停域槽',
      expect: /\[PREWARM-POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    if (dormant) {\n      this.pauseDomainPollingForDormancy();\n      return;\n    }',
        '    if (dormant) {\n      return;\n    }') }),
    },
    {
      name: '旧预热隐藏 C 轮询仍活：pause 不把 domainPanelVisible 置 false',
      expect: /\[PREWARM-POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '  private pauseDomainPollingForDormancy(): void {\n    if (this.domainPanelVisible) { this.domainPanelVisible = false; }',
        '  private pauseDomainPollingForDormancy(): void {\n    void this.domainPanelVisible;') }),
    },
    {
      name: '旧停表伤预热：canPrewarm 用 overlayDormant 拒绝 C 预热',
      expect: /\[PREWARM-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    if (this.pluginSectionRows().length > 0) { return false; }\n    if (this.settingsSurfacePoolParkingNow()) { return false; }',
        '    if (this.pluginSectionRows().length > 0) { return false; }\n    if (this.overlayDormantNow()) { return false; }\n    if (this.settingsSurfacePoolParkingNow()) { return false; }') }),
    },
    {
      name: '旧停放恢复不回退：暖池恢复仍依赖 everVisible 导致 0 尺寸首帧后槽不复活',
      expect: /\[DORMANT\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    if (!this.overlayDormantNow() && !this.domainPanelVisible) { this.domainPanelVisible = true; }\n',
        '') }),
    },
    {
      name: '旧 modal 关闭不重排：账号引导关闭后不补排',
      expect: /\[MODAL-RESCHEDULE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (previous && !view.visible) {\n      // R40-1：更高模态（账号引导）关闭后补排空闲预热，避免 timer 被资格拒绝后漏排。\n      this.prewarmTimingLog('prewarm.opportunity', 'reason=onboarding-closed');\n      this.scheduleSettingsOverlayPrewarm();\n    }\n",
        '') }),
    },
    {
      name: '旧 modal 关闭不重排：外部目录关闭后不补排',
      expect: /\[MODAL-RESCHEDULE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "      // R40-1：更高模态（外部目录）关闭后补排空闲预热，避免 timer 被资格拒绝后漏排。\n      this.prewarmTimingLog('prewarm.opportunity', 'reason=external-dir-closed');\n      this.scheduleSettingsOverlayPrewarm();\n",
        '') }),
    },
    {
      name: '旧 modal 关闭不重排：插件壳关闭后不补排',
      expect: /\[MODAL-RESCHEDULE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    // R40-1：插件壳浮层关闭后补排空闲预热（资格含 !pluginShellVisible；不满足自动拒绝）。\n    this.prewarmTimingLog('prewarm.opportunity', 'reason=plugin-shell-closed');\n    this.scheduleSettingsOverlayPrewarm();\n",
        '') }),
    },
    {
      name: '旧 stale 快照：释放后同 tick 继续 mounted=true 复用旧树',
      expect: /\[STALE-SNAPSHOT\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "          // 返回 false 交由 openSettings 的 bindSheet 回退（先幂等 release('replaced')）全新打开。\n          return false;\n",
        '') }),
    },
    {
      name: '旧 confirmed 放宽：工作台资格去掉 confirmed 硬门禁',
      expect: /\[CONFIRMED\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    if (!this.compatibleClientPluginsConfirmed) { return false; }\n',
        '') }),
    },
    {
      name: '旧 confirmed 放宽：SettingsPane 排程去掉 confirmed 门禁',
      expect: /\[CONFIRMED\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "    // R39-2：预热隐藏 C 必须真实清单确认有第三方；legacy fail-open 只放行功能 UI。\n    if (!this.pluginCompatibleConfirmed) { return; }\n",
        '') }),
    },
    {
      name: '旧隔离回退：overlay 透明态退回 HitTestMode.None',
      expect: /\[REGRESSION\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)',
        '.hitTestBehavior(HitTestMode.None)') }),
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
      console.error(`BASELINE FAIL prewarm-p2-fixes-r41：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL prewarm-p2-fixes-r41：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R41-1 停放/预热 P2 收口 + R39-1 #5/#8（休眠态贯穿域槽/隐藏C停表、C预热保留、三模态关闭补排、stale 快照回退、confirmed/隔离不回退）');
  }
}