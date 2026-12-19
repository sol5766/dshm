import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const FILES = {
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const original = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, read(file)]));

function slice(source, start, ends) {
  const at = source.indexOf(start);
  if (at < 0) return undefined;
  let to = source.length;
  for (const end of ends) {
    const hit = source.indexOf(end, at + start.length);
    if (hit >= 0 && hit < to) to = hit;
  }
  return source.slice(at, to);
}

// A hidden C can spend its whole 12s budget before ArkWeb even allows navigation.
// First visible use must give it a fresh window and retire B, without suppressing real failures.
function replayFirstVisit(settings) {
  const methods = ['notePluginSectionSelected', 'notePluginInterfaceWebSelected',
    'cancelSharedDomainFallback', 'scheduleSharedDomainFallback', 'sharedSettingsProbeCoversDomainRegistry',
    'acceptSharedDomainRegistry', 'prioritizeVisibleSettings', 'onSurfaceDomainMirror']
    .map(name => slice(settings, 'private ' + name + '(', ['\n  }']))
    .filter(Boolean).map(body => body + '\n  }').join('\n');
  const timers = new Map();
  let serial = 0;
  const Page = runInNewContext(stripTypeScriptTypes('(class Page { ' + methods + ' })'), {
    SHARED_DOMAIN_FALLBACK_MS: 12000, clearTimeout: key => timers.delete(key),
    setTimeout(fn, ms) { assert.equal(ms, 12000); timers.set(++serial, fn); return serial; }
  });
  const fire = () => {
    assert.equal(timers.size, 1);
    const [id, fn] = timers.entries().next().value;
    timers.delete(id);
    fn();
  };
  for (const alreadyCovered of [false, true]) {
    const page = Object.assign(new Page(), {
      desktopShortcuts: true, pluginCompatible: true, desktopPluginSurfaceUrl: 'local',
      pluginSurfaceMounted: true, pluginPrewarmSuspended: false, sharedDomainFallbackTimer: -1,
      sharedDomainRegistryLive: false, sharedDomainRegistryMissing: false,
      surfaceDomainMirrorCovered: alreadyCovered, applySurfaceDomainMirror() {},
      surfaceDomainMirrorCoversDomainRegistry() { return this.surfaceDomainMirrorCovered; },
      sharedSettingsProbeServing: () => true
    });
    page.scheduleSharedDomainFallback();
    if (!alreadyCovered) {
      page.surfaceDomainMirrorCovered = true;
      fire();
    }
    assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), true, 'timer overrode validated mirror');
    assert.equal(timers.size, 0, 'verified mirror should not arm a fallback timer');
    page.surfaceDomainMirrorCovered = false;
    page.onSurfaceDomainMirror();
    fire();
    assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), false, 'lost mirror must restore bounded fallback');
  }
  for (const viaInterface of [false, true]) {
    for (const phase of ['pending', 'expired', 'unavailable']) {
      const expire = phase === 'expired';
      const page = Object.assign(new Page(), {
        desktopShortcuts: true, pluginCompatible: true, desktopPluginSurfaceUrl: 'local',
        pluginSurfaceMounted: true, pluginSurfaceVisited: false, pluginPrewarmSuspended: false,
        sharedDomainRegistryLive: false, sharedDomainRegistryMissing: false, sharedDomainFallbackTimer: -1,
        pluginSectionIdOf: () => 'controls', pluginInterfaceWebSurfaceActive: () => true,
        surfaceDomainMirrorCoversDomainRegistry: () => false, cancelPluginSurfacePrewarm() {},
        clearPluginPrewarmSuspension() {}, syncSharedSettingsProbePresence() { this.scheduleSharedDomainFallback(); }
      });
      const visit = () => viaInterface ? page.notePluginInterfaceWebSelected() : page.notePluginSectionSelected('controls');
      page.scheduleSharedDomainFallback();
      const initial = page.sharedDomainFallbackTimer;
      if (phase === 'unavailable') {
        fire();
        page.acceptSharedDomainRegistry([], false);
        visit();
        assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), false, 'explicit no-registry response must keep fallback');
        assert.equal(timers.size, 0);
        continue;
      }
      if (expire) {
        fire();
        assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), false, 'hidden timeout still allows registry fallback');
      }
      visit();
      assert(!timers.has(initial), 'hidden timer must not race visible navigation');
      assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), true, 'registry probe must yield on first visit');
      const armed = page.sharedDomainFallbackTimer;
      visit();
      assert.equal(page.sharedDomainFallbackTimer, armed, 'section changes cannot extend the deadline');
      if (expire) fire();
      else page.acceptSharedDomainRegistry([], false);
      assert.equal(page.sharedSettingsProbeCoversDomainRegistry(), false, 'visible failure still permits fallback');
      assert.equal(timers.size, 0);
    }
  }
}

function judge(src) {
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); };
  const { client, surface, settings, workspace } = src;
  try { replayFirstVisit(settings); } catch (e) { problems.push('首次可见预检：' + e.message); }

  // 1) client.js：设置快照新增 domainRegistry（复用只读注册表摘要，不新开数据通道）。
  const snapshotFn = slice(client, 'function snapshot(ctx) {', ['\n/**', '\nfunction ']);
  need(snapshotFn !== undefined && snapshotFn.includes('domainRegistry: activeMode === MODE_SETTINGS ? domainRegistrySnapshot(ctx) : undefined'),
    'client 设置快照未携带 domainRegistry（或未限定设置模式）');
  const registrySnapshotFn = slice(client, 'function domainRegistrySnapshot(ctx) {', ['\nfunction ', '\n/**']);
  need(registrySnapshotFn !== undefined &&
    registrySnapshotFn.includes('slots.push({ slot, count: entries.length, keys });') &&
    registrySnapshotFn.includes("return { ready: true, slots, error: '' };") &&
    registrySnapshotFn.includes("if (slot === 'connector.account') continue;"),
    'domainRegistrySnapshot 只读槽白名单快照被改动 / 丢失');
  need(!(snapshotFn ?? '').includes('document.') && !(snapshotFn ?? '').includes('querySelector') &&
    !(registrySnapshotFn ?? '').includes('document.') && !(registrySnapshotFn ?? '').includes('querySelector'),
    'client 快照路径不得引入 DOM 读取');

  // 2) DesktopNativePluginSurface：类型、解析白名单、脚本透传、回调与去重。
  need(surface.includes('export interface DesktopNativeDomainRegistrySlot {') &&
    surface.includes('domainRegistry: DesktopNativeDomainRegistrySlot[];') &&
    surface.includes('domainRegistryAvailable: boolean;'),
    'surface 缺少域注册表摘要类型 / 快照字段');
  need(surface.includes('domainRegistry: [], domainRegistryAvailable: false,'),
    'surface 空快照未带域注册表默认值');
  const parseFn = slice(surface, 'export function parseDesktopNativePluginSnapshot(', ['\nexport function ', '\n/**']);
  need(parseFn !== undefined && parseFn.includes("getBoolean(root, 'domainRegistryAvailable')") &&
    parseFn.includes("getArray(root, 'domainRegistry')") &&
    parseFn.includes("const domainWhitelist: string[] = ['settings.header'") &&
    parseFn.includes('connectors.custom') && parseFn.includes('rawDomainSlots.length && domainRegistry.length < 17') &&
    parseFn.includes('keys.length < 64') && parseFn.includes('key.length > 256') && parseFn.includes('rawCount <= 1024'),
    'surface 解析器未按 17 槽白名单 / 项数 / key 上限严格校验域注册表');
  need(surface.includes('domainRegistryAvailable: domainRegistry !== null,') &&
    surface.includes('domainRegistry: domainRegistry === null ? [] : domainRegistry,'),
    'snapshotScript 未透传域注册表摘要');
  need(surface.includes("if (sidebar && domainRegistryMode && value.domainRegistry && typeof value.domainRegistry === \"object\" &&") &&
    surface.includes("value.domainRegistry.ready === true && Array.isArray(value.domainRegistry.slots)"),
    'snapshotScript 未按设置面 / ready 读取 domainRegistry');
  need(surface.includes('onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean) => void =') &&
    surface.includes('if (this.sharedSettingsProbe === true && snapshot.ready) { this.reportDomainRegistry(snapshot); }'),
    'surface 缺少 onDomainRegistry 回调或 consume 接入');
  const reportFn = slice(surface, 'private reportDomainRegistry(snapshot: DesktopNativePluginSnapshot): void {', ['\n  }']);
  need(reportFn !== undefined &&
    reportFn.includes('this.domainRegistryAvailableReported === availableKey && this.domainRegistryReported === key') &&
    reportFn.includes('this.onDomainRegistry(rows, available);'),
    'surface reportDomainRegistry 未做同值去重或未回调');
  need(surface.includes("this.domainRegistryReported = '';") &&
    surface.includes('this.domainRegistryAvailableReported = -1;') &&
    surface.includes("this.forgeReviewReported = -1;\n    // R27-1：域注册表摘要同理：换宿主 / 重载后首份快照必须重新上报。"),
    'surface restart 未重置域注册表上报去重状态');
  need(surface.includes('@Prop sharedSettingsProbe: boolean = false;') &&
    surface.includes("@Prop @Watch('hiddenPollChanged') hiddenPollActive: boolean = false;") &&
    surface.includes("@Prop @Watch('sharedProbeRefreshChanged') sharedProbeRefresh: number = 0;"),
    'surface 缺少共享设置探针 / 隐藏轮询 / 即时补拍 prop');
  need(surface.includes('if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.hiddenPollActive && this.controllerAttached) {') &&
    surface.includes('private hiddenPollChanged(): void {') && surface.includes('private sharedProbeRefreshChanged(): void {'),
    'surface 隐藏态共享面轮询 / 即时补拍未接入 canMeasureDocument');
  need(surface.includes('export interface DesktopSettingsSharedProbeSink {') &&
    surface.includes('export function registerDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {') &&
    surface.includes('export function unregisterDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {') &&
    surface.includes('function desktopSettingsSharedSink(hostUrl: string): DesktopSettingsSharedProbeSink | undefined {') &&
    surface.includes('sink.hostUrl() !== hostUrl'),
    'surface 共享探针 bridge 缺失或未按宿主链接逐字匹配');
  const reportSections = slice(surface, 'private reportSettingsSections(): void {', ['\n  }']);
  need(reportSections !== undefined &&
    reportSections.includes('this.onSections(this.sections);') &&
    reportSections.includes('if (this.sharedSettingsProbe === true) {') &&
    reportSections.includes('reportDesktopSettingsSharedSections(this.launchUrl, this.sections.slice());'),
    'surface reportSettingsSections 未在共享模式直通目录 bridge');
  need(surface.includes('reportDesktopSettingsSharedSidebarSlots(this.launchUrl, slots.slice());') &&
    surface.includes('reportDesktopSettingsSharedSidebarPanelSlots(this.launchUrl, next.slice());') &&
    surface.includes('reportDesktopSettingsSharedForgeReview(this.launchUrl, registered);'),
    'surface 侧栏槽 / 面板行 / Forge 未在共享模式直通 bridge');
  need(surface.includes('if (this.sharedSettingsProbe === true) {\n      reportDesktopSettingsSharedSections') &&
    surface.includes('if (this.sharedSettingsProbe === true) {\n      reportDesktopSettingsSharedSidebarSlots') &&
    surface.includes('if (this.sharedSettingsProbe === true) {\n      reportDesktopSettingsSharedSidebarPanelSlots') &&
    surface.includes('if (this.sharedSettingsProbe === true) {\n      reportDesktopSettingsSharedForgeReview'),
    'surface 共享探针直通未以 sharedSettingsProbe 守卫（旧宿主 / 目录支行为不得变化）');
  need((surface.match(/\.javaScriptProxy\(/g) ?? []).length === 1,
    'surface 不得新增 JS proxy（快照只读字段，不暴露新对象）');

  // 3) SettingsPane：C 覆盖 B、直吃 C 的 domainRegistrations、C 已挂/预热不挂 B、零第三方不挂载。
  need(settings.includes("@StorageProp('dshPluginCompatible') @Watch('onPluginCompatChanged') private pluginCompatible: boolean = false;"),
    'settings 未接入零第三方门禁镜像');
  const registry = slice(settings, 'private settingsDomainRegistry() {', ['private domainChromeRowVisible(): boolean {']);
  need(registry !== undefined &&
    registry.includes('if (this.domainRegistryArmed && this.desktopPluginSurfaceUrl.length > 0) {') &&
    registry.includes('if (this.pluginCompatible && !this.sharedSettingsProbeCoversDomainRegistry()) {') &&
    registry.includes('refreshToken: this.domainRefreshToken,') &&
    registry.includes('onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]): void => {') &&
    registry.includes('this.onDomainProbeSettled(ok, rows);') &&
    registry.includes('.hitTestBehavior(HitTestMode.None)') &&
    registry.includes(".accessibilityLevel('no-hide-descendants')"),
    'settings 独立预检面 B 未按零第三方 / C 覆盖双闸门挂载，或原有 1vp / 回调锚点丢失');
  need(registry !== undefined && registry.includes('!this.sharedSettingsProbeCoversDomainRegistry()'),
    'settings B 挂载条件未按 C 覆盖判据闸门');
  const scheduler = slice(settings, 'private schedulePluginSurfacePrewarm(): void {', ['\n  /** R26-1：取消']);
  need(scheduler !== undefined &&
    scheduler.includes('private schedulePluginSurfacePrewarm(): void {\n    // R27-1：零第三方硬门禁：不预热任何共享设置整页面。\n    if (!this.pluginCompatible) { return; }') &&
    scheduler.includes('if (!this.canPrewarmSharedSettingsSurface()) {') &&
    scheduler.includes('if (!this.canPrewarmPluginSurface()) { return; }') &&
    scheduler.includes('this.pluginPrewarmSuspended = false;\n      if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }\n      // R27-1：共享设置面挂载即向工作台登记在场；若承担域预检则开始收口计时。\n      this.syncSharedSettingsProbePresence();'),
    'settings 空闲预热未接共享设置面 / 零第三方守卫，或未登记共享面在场');
  need(settings.includes('private canPrewarmSharedSettingsSurface(): boolean {') &&
    settings.includes('if (this.pluginSectionRows().length > 0) { return false; }') &&
    settings.includes('private sharedSettingsProbeServing(): boolean {') &&
    settings.includes('private sharedSettingsProbeCoversDomainRegistry(): boolean {') &&
    settings.includes('if (this.sharedDomainRegistryMissing) { return false; }'),
    'settings 共享设置面预热 / 在场 / C 覆盖 B 判据缺失');
  const coversFn = slice(settings, 'private sharedSettingsProbeCoversDomainRegistry(): boolean {', ['\n  }']);
  need(coversFn !== undefined &&
    coversFn.includes('if (!this.pluginCompatible) { return false; }') &&
    coversFn.includes('if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }') &&
    coversFn.includes('if (this.pluginPrewarmTimer >= 0 || this.canPrewarmPluginSurface() ||') &&
    coversFn.includes('this.canPrewarmSharedSettingsSurface()) { return true; }'),
    'settings C 覆盖 B 未覆盖「已挂载 / 已排队预热 / 满足预热条件」三态');
  need(settings.includes('private acceptSharedDomainRegistry(rows: DesktopNativeDomainRegistrySlot[], available: boolean): void {') &&
    settings.includes('this.applyDomainRegistrations(converted);') &&
    settings.includes('this.domainGate.beginProbe(this.domainRegistrySignature());') &&
    settings.includes('this.onDomainProbeSettled(true, converted);'),
    'settings 未把 C 回传的 domainRegistry 转成原生注册表并收口闸门');
  const acceptReg = slice(settings, 'private acceptSharedDomainRegistry(rows: DesktopNativeDomainRegistrySlot[], available: boolean): void {', ['\n  }']);
  need(acceptReg !== undefined && acceptReg.includes('if (!this.pluginCompatible) { return; }') &&
    acceptReg.includes('if (!available) {') && acceptReg.includes('this.sharedDomainRegistryMissing = true;'),
    'settings 未处理 C 缺域注册表 / 零第三方（回退 B 的入口缺失）');
  const requestFn = slice(settings, 'private requestDomainRefresh(): void {', ['private cancelDomainRefresh(): void {']);
  need(requestFn !== undefined &&
    requestFn.includes('if (this.sharedSettingsProbeCoversDomainRegistry()) {\n        this.sharedProbeRefreshToken++;\n        return;\n      }') &&
    requestFn.includes('const action: string = this.domainRefreshAction();\n      if (action !== \'probe\') { return; }\n      this.domainRefreshToken++;'),
    'settings 刷新请求未在 C 覆盖时改走常驻面补拍（或破坏了闸门 / token 语义）');
  need((settings.match(/this\.domainRefreshToken\+\+;/g) ?? []).length === 1,
    'settings domainRefreshToken 递增点不得增加');
  need(settings.includes('const SHARED_DOMAIN_FALLBACK_MS: number = 12000;') &&
    settings.includes('private scheduleSharedDomainFallback(): void {') &&
    settings.includes('this.sharedDomainRegistryMissing = true;') &&
    settings.includes('private cancelSharedDomainFallback(): void {') &&
    settings.includes('private disposeSharedSettingsProbe(): void {') &&
    settings.includes('this.cancelPluginSurfacePrewarm();\n        // R27-1：关闭设置即撤销共享设置面在场标记并复位域预检兜底状态（重开重新走首开序列）。\n        this.disposeSharedSettingsProbe();'),
    'settings 域预检收口 / 关闭销毁复位路径缺失');
  // 插件原版面：同一份 C 挂上共享探针 props，零第三方不挂，不使用 onSections prop。
  const originalBuilder = slice(settings, 'private pluginOriginalSection() {', ['\n  @Builder\n  private pluginInterfaceSection()']);
  need(originalBuilder !== undefined &&
    originalBuilder.includes('if (!this.pluginPrewarmSuspended) {') &&
    originalBuilder.includes('if (this.pluginCompatible) {') &&
    originalBuilder.includes('sharedSettingsProbe: true,') &&
    originalBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    originalBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    originalBuilder.includes('onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean): void => {') &&
    originalBuilder.includes('this.acceptSharedDomainRegistry(rows, available);') &&
    originalBuilder.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    originalBuilder.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),') &&
    originalBuilder.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)') &&
    originalBuilder.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)') &&
    originalBuilder.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')"),
    'settings pluginOriginalSection 未接共享探针回调 / 零第三方闸门，或既有焦点与可见性锚点丢失');
  need(originalBuilder !== undefined && !originalBuilder.includes('onSections') && !originalBuilder.includes('.enabled(') &&
    !originalBuilder.includes('Visibility.Hidden'),
    'settings pluginOriginalSection 不得出现 onSections prop / enabled(false) / Visibility.Hidden');
  need(!settings.includes('onSections'),
    'SettingsPane 不得出现 onSections 字面量（共享回调走 SURF 模块 bridge）');
  const armFn = slice(settings, 'private scheduleDomainRegistryArm(): void {', ['\n  /** 面板销毁']);
  need(armFn !== undefined && armFn.includes('if (!this.pluginCompatible) { return; }') &&
    armFn.includes('this.domainRegistryArmed = true;'),
    'settings 独立预检面武装未受零第三方门禁约束');
  need(settings.includes('if (!this.pluginCompatible) { return; }\n    if (this.pluginSectionIdOf(sectionId).length === 0) { return; }'),
    'settings 真正进入插件分区未受零第三方门禁约束');
  need(settings.includes('reportDesktopSettingsSharedPresence(this.sharedProbePresenceHost, false);') &&
    settings.includes('private syncSharedSettingsProbePresence(): void {'),
    'settings 未向工作台登记 / 撤销共享设置面在场');
  need(settings.includes('if (!this.pluginCompatible) { return; }\n    if (this.pluginSectionIdOf(sectionId).length === 0)') &&
    settings.includes('this.syncSharedSettingsProbePresence();'),
    'settings 插件分区同步路径未更新共享面在场');

  // 4) Workspace：C 在场/首开宽限期不挂 A；缺席/掉落/超时/撤销恢复 A；零第三方 A/C 0 挂；AppStorage 镜像。
  need(workspace.includes('registerDesktopSettingsSharedProbeSink') &&
    workspace.includes('unregisterDesktopSettingsSharedProbeSink') &&
    workspace.includes('this.registerSettingsSharedProbeSink();') &&
    workspace.includes('this.releaseSettingsSharedProbeSink();') &&
    workspace.includes('onSections: (rows: DesktopNativePluginSection[]): void => { this.acceptSettingsSharedProbeSections(rows); },') &&
    workspace.includes('onDomainRegistry') === false,
    'workspace 未登记 / 注销共享设置面 sink，或出现多余回调通道');
  const acceptCompat = slice(workspace, 'private acceptCompatibleClientPlugins(next: boolean): void {', ['\n  }']);
  need(acceptCompat !== undefined && acceptCompat.includes("AppStorage.setOrCreate<boolean>('dshPluginCompatible', next);") &&
    acceptCompat.includes('if (next) { return; }') &&
    acceptCompat.includes("this.shellSlotModes = '';"),
    'workspace 未把零第三方门禁镜像到 AppStorage，或破坏既有清理锚点');
  need(workspace.includes("AppStorage.setOrCreate<boolean>('dshPluginCompatible', false);"),
    'workspace 换宿主复位未同步零第三方镜像');
  const bootstrap = slice(workspace, '@Builder\n  private PluginCatalogBootstrap() {', ['\n  @Builder']);
  need(bootstrap !== undefined && bootstrap.includes('if (!this.settingsSharedCatalogCovered()) {') &&
    bootstrap.includes('DesktopNativePluginSurface({') &&
    bootstrap.includes('hiddenProbeSurface: true,') &&
    bootstrap.includes('onSidebarSlots: (ids: string[]): void => { this.acceptSidebarSlots(ids); },'),
    'workspace 目录自举面 A 未受共享设置面覆盖闸门约束，或原自举锚点丢失');
  need(workspace.includes('private settingsSharedCatalogCovered(): boolean {') &&
    workspace.includes('if (this.settingsSharedProbeFallback) { return false; }') &&
    workspace.includes('return this.settingsSharedProbePresent || !this.settingsSharedProbeFallback;'),
    'workspace 共享设置面目录覆盖判缺失');
  need(workspace.includes('private acceptSettingsSharedProbePresence(hostUrl: string, active: boolean): void {') &&
    workspace.includes('if (active) {\n      this.settingsSharedProbePresent = true;\n      this.settingsSharedProbeFallback = false;') &&
    workspace.includes('this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_FAILOVER_MS);') &&
    workspace.includes('this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_REPORT_MS);') &&
    workspace.includes('this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_FALLBACK_MS);') &&
    workspace.includes('this.settingsSharedProbeFallback = true;') &&
    workspace.includes('const SETTINGS_SHARED_PROBE_FALLBACK_MS: number = 2000;') &&
    workspace.includes('const SETTINGS_SHARED_PROBE_FAILOVER_MS: number = 400;') &&
    workspace.includes('const SETTINGS_SHARED_PROBE_REPORT_MS: number = 8000;'),
    'workspace 缺少共享设置面缺席 / 掉落 / 未回报的 A 兜底恢复路径');
  need(workspace.includes('this.settingsOpen = true;\n    // R27-1：重开设置重新走共享设置面首开窗口（关闭销毁后重开重置，不沿用上一轮在场 / 兜底状态）。\n    this.beginSettingsSharedProbeWindow();'),
    'workspace openSettings 未重置共享设置面首开窗口');
  need(workspace.includes('const sharedProbeReported: boolean = this.settingsSharedProbeReported;') &&
    workspace.includes('if (sharedProbeReported) { this.pluginCatalogBootstrapDone = true; }') &&
    workspace.includes('this.endSettingsSharedProbeWindow();\n    this.settingsSharedProbeReported = false;'),
    'workspace 关闭设置未按 C 是否回报收尾 A / 清理窗口');
  need(workspace.includes('this.beginSettingsSharedProbeWindow();\n    this.rememberLocalPage();') &&
    workspace.includes('this.endSettingsSharedProbeWindow();\n    this.settingsClosingByUser = byUser;') === false &&
    workspace.includes('this.settingsClosingByUser = byUser;\n    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。\n    this.endSettingsSharedProbeWindow();'),
    'workspace closeSettings 未清理共享设置面兜底窗口');
  need(workspace.includes('this.releaseSettingsSharedProbeSink();\n    this.releaseShellInspector(false);'),
    'workspace aboutToDisappear 未注销共享设置面 sink');
  need(workspace.includes('if (!this.settingsOpen || !this.compatibleClientPlugins) { return false; }') &&
    workspace.includes('if (!this.ready || this.hostUrl.length === 0) { return false; }'),
    'workspace 共享设置面覆盖判据未受零第三方 / ready / 宿主链接约束');
  need(workspace.includes('if (this.pluginCatalogBootstrapNeeded()) {\n        this.PluginCatalogBootstrap()\n      }'),
    'workspace 目录自举面调用点锚点丢失');
  return problems;
}

const baseProblems = judge(original);
if (process.argv.includes('--self-test')) {
  let checked = 0;
  const expectRed = (name, mutate, pattern) => {
    checked++;
    const next = { ...original };
    let hit = false;
    for (const [file, from, to] of mutate) {
      if (next[file].includes(from)) {
        next[file] = next[file].split(from).join(to);
        hit = true;
      }
    }
    assert.ok(hit, `self-test 锚点缺失：${name}`);
    const problems = judge(next);
    assert.ok(problems.some((line) => pattern.test(line)), `self-test 未判红：${name}（实际：${problems.join(' | ') || '无'}）`);
  };
  expectRed('已确认的镜像仍排独立预检', [['settings', 'if (this.surfaceDomainMirrorCoversDomainRegistry()) { return; }', '']], /首次可见预检/);
  expectRed('首显未释放隐藏计时', [['settings', '    this.prioritizeVisibleSettings();', '']], /首次可见预检/);
  expectRed('首显未撤销超时预检', [['settings', 'if (this.prewarmRegistryExpired) {', 'if (false) {']], /首次可见预检/);
  expectRed('旧设置首开三份整页并发：恢复 A 常挂', [['workspace',
    'if (!this.settingsSharedCatalogCovered()) {', 'if (true) {']], /目录自举面 A|共享设置面覆盖/);
  expectRed('旧设置首开三份整页并发：恢复 B 常挂', [['settings',
    'if (this.pluginCompatible && !this.sharedSettingsProbeCoversDomainRegistry()) {', 'if (true) {']], /独立预检面 B|双闸门/);
  expectRed('旧无 domainRegistry 回调：client 快照丢字段', [['client',
    'domainRegistry: activeMode === MODE_SETTINGS ? domainRegistrySnapshot(ctx) : undefined', 'domainRegistry: undefined']], /domainRegistry/);
  expectRed('旧无 domainRegistry 回调：surface 不回调', [['surface',
    'if (this.sharedSettingsProbe === true && snapshot.ready) { this.reportDomainRegistry(snapshot); }', '']], /onDomainRegistry|域注册表/);
  expectRed('旧无 domainRegistry 回调：settings 不接回调', [['settings',
    'this.acceptSharedDomainRegistry(rows, available);', '']], /pluginOriginalSection|onDomainRegistry/);
  expectRed('回退缺失：无第三方缺席兜底不放行 A', [['workspace',
    'this.settingsSharedProbeFallback = true;', 'this.settingsSharedProbeFallback = false;']], /兜底恢复|A 兜底/);
  expectRed('回退缺失：C 缺域注册表不放行 B', [['settings',
    'this.sharedDomainRegistryMissing = true;\n      this.cancelSharedDomainFallback();', 'this.sharedDomainRegistryMissing = false;\n      this.cancelSharedDomainFallback();']], /缺域注册表|回退 B/);
  expectRed('零第三方误挂：取消共享面 C 的零第三方条件', [['settings',
    'if (this.pluginCompatible) {\n      Column() {', 'if (true) {\n      Column() {']], /pluginOriginalSection|零第三方/);
  expectRed('零第三方误挂：取消预检面 B 零第三方条件', [['settings',
    'if (this.pluginCompatible && !this.sharedSettingsProbeCoversDomainRegistry()) {', 'if (!this.sharedSettingsProbeCoversDomainRegistry()) {']], /B|零第三方/);
  expectRed('零第三方误挂：取消预热零第三方守卫', [['settings',
    'if (!this.pluginCompatible) { return; }\n    if (this.pluginSurfaceVisited) { return; }', 'if (this.pluginSurfaceVisited) { return; }']], /空闲预热|零第三方/);
  expectRed('零第三方误挂：取消 AppStorage 镜像', [['workspace',
    "AppStorage.setOrCreate<boolean>('dshPluginCompatible', next);", '']], /AppStorage|零第三方/);
  expectRed('宿主失配误转发：bridge 不校验链接', [['surface',
    'if (sink === undefined || hostUrl.length === 0 || sink.hostUrl() !== hostUrl) { return undefined; }', 'if (sink === undefined) { return undefined; }']], /宿主链接/);
  console.log('PASS self-test（' + checked + ' 个预检并发 / 缺回调 / 缺回退 / 零第三方误挂变异全部判红）');
}

if (baseProblems.length > 0) {
  console.error('FAIL settings-shared-probe-r27：');
  for (const line of baseProblems) console.error(' - ' + line);
  process.exit(1);
}

// 首开挂载口径（t0 = 打开设置首帧；t+100 = 首帧后 100ms；t+500 = 预检面武装；t+900 = 空闲预热）。
console.log('PASS settings-shared-probe-r27（设置首开整页并发 3→1：共享设置原版面 C 兼任目录 / 域预检，A/B 保留缺席兜底）');
console.log('  旧 t0：A=目录自举整页 + C 未挂；t+100：A 加载；t+500：B=1vp 域预检整页武装；t+900：C=共享设置原版面预热整页 ⇒ 并发 3 份整页。');
console.log('  新 t0：A 受共享面宽限期闸门抑制，B 未武装，C 待预热；t+100：0 份整页；t+500：B 被 C 覆盖判据抑制；t+900：C 单份整页隐藏预热；');
console.log('  C 回报：目录 / 侧栏槽 / Forge 经 SURF bridge 喂既有 accept 方法，domainRegistry 经 onDomainRegistry 喂 domainRegistrations ⇒ 并发 1 份整页。');
console.log('  兜底：C 未挂 2000ms / 掉落 400ms / 在场未回报 8000ms → A 恢复；C 缺字段 / 不可用 / 挂载 12000ms 未交注册表 / 预热撤销 → B 恢复；零第三方 A/B/C 0 挂 0 轮询。');