#!/usr/bin/env node
/**
 * R31-2 门禁：插件接口 WebUI 支零第三方门禁 + 与常驻 C 单宿主互斥（只改 SettingsPane，不触碰普通插件分区 C 路径）。
 *
 * 受检契约：
 *   #1 ZERO      pluginCompatible=false 时插件接口 WebUI 支不得挂载原版整页宿主（走原生接口或空态）；
 *                仅有第三方时才允许 else-if 挂载 DesktopNativePluginSurface。
 *   #2 MUTEX     插件接口 WebUI 支激活时常驻 C 显式卸载（同一时刻至多 1 份整页宿主），
 *                不新增 Visibility.None 预热 / overlay / enabled(false)。
 *   #2 POLL      插件接口 WebUI 支宿主接 sharedSettingsProbe / hiddenPollActive / sharedProbeRefresh /
 *                onDomainRegistry / poolParked（R27-1 共享探针 + R28-1 停放停表），不再出现隐蔽第二份轮询。
 *   #2 SHARED    宿主种类切换时递增 sharedProbeInstanceSerial 并重排共享面在场 / 12s 域预检兜底；
 *                sharedSettingsProbeServing / CoversDomainRegistry / scheduleSharedDomainFallback 同步识别该支。
 *   R25/R26/R28/R29 普通第三方分区（plugin-section:*）C 挂载 / presetSection / 显隐 / 焦点 / 回调 / 暖池 / 实例子代次锚点不变。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧行为变异臂必须判红。不登记 gates.yml。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = 'entry/src/main/ets/view/SettingsPane.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { pane: read(SETTINGS) };
}

function slice(text, start, end, label) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return '';
  return text.slice(a, b + end.length);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 60)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

export function judge(data) {
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  const webActive = slice(pane, 'private pluginInterfaceWebSurfaceActive(): boolean {', '\n  }', 'webActive');
  const interfaceBuilder = slice(pane, 'private pluginInterfaceSection() {', '\n  /**\n   * 插件分区', 'pluginInterfaceSection');
  const originalBuilder = slice(pane, 'private pluginOriginalSection() {',
    '\n  @Builder\n  private pluginInterfaceSection()', 'pluginOriginalSection');
  const servingFn = slice(pane, 'private sharedSettingsProbeServing(): boolean {', '\n  }', 'serving');
  const coversFn = slice(pane, 'private sharedSettingsProbeCoversDomainRegistry(): boolean {', '\n  }', 'covers');
  const fallbackFn = slice(pane, 'private scheduleSharedDomainFallback(): void {', '\n  }', 'fallback');
  const hostKindFn = slice(pane, 'private sharedProbeHostKind(): string {', '\n  }', 'hostKind');
  const hostSyncFn = slice(pane, 'private syncSharedProbeHostInstance(): void {', '\n  }', 'hostSync');
  const nativeChangedFn = slice(pane, 'private onPluginInterfaceNativeChanged(): void {', '\n  }', 'nativeChanged');
  const prewarmSyncFn = slice(pane, 'private syncPluginSurfacePrewarmForSection(): void {', '\n  }', 'prewarmSync');
  const pluginActiveFn = slice(pane, 'private pluginSectionActive(): boolean {', '\n  }', 'pluginActive');
  const noteSelectedFn = slice(pane, 'private notePluginSectionSelected(sectionId: string): void {', '\n  }', 'noteSelected');
  const schedulerFn = slice(pane, 'private schedulePluginSurfacePrewarm(): void {', '\n  /** R26-1：取消', 'scheduler');
  const suspendFn = slice(pane, 'private suspendUnusedPrewarmSurface(): void {', '\n  }', 'suspend');
  const reconcileFn = slice(pane, 'private reconcileSharedDomainRegistryInstance(): void {', '\n  }', 'reconcile');
  const acceptRegFn = slice(pane,
    'private acceptSharedDomainRegistry(rows: DesktopNativeDomainRegistrySlot[], available: boolean): void {',
    '\n  }', 'acceptReg');
  const disposeProbeFn = slice(pane, 'private disposeSharedSettingsProbe(): void {', '\n  }', 'disposeProbe');
  const parkedChangedFn = slice(pane, 'private onPoolParkedChanged(): void {', '\n  }', 'parkedChanged');
  const compatChangedFn = slice(pane, 'private onPluginCompatChanged(): void {', '\n  }', 'compatChanged');

  // ── #1 ZERO：零第三方不挂插件接口 WebUI 整页宿主 ──────────────────────────────
  need('ZERO',
    webActive.includes('if (!this.desktopShortcuts) { return false; }') &&
    webActive.includes('if (!this.pluginCompatible) { return false; }') &&
    webActive.includes('if (this.section !== DESKTOP_NATIVE_PLUGIN_SECTION) { return false; }') &&
    webActive.includes('return !this.useNativePluginFields();'),
    'pluginInterfaceWebSurfaceActive 未按「桌面 + 第三方 + 插件接口 + 非原生字段」收口（零第三方可绕过）');
  need('ZERO',
    interfaceBuilder.includes('} else if (this.pluginCompatible) {') &&
    !/}\s*else\s*\{\s*DesktopNativePluginSurface/.test(interfaceBuilder),
    'pluginInterfaceSection 的 WebUI 支仍是无条件 else（零第三方仍挂载 / 冷启原版整页宿主）');
  need('ZERO',
    (interfaceBuilder.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 2,
    'SettingsPane 整页宿主挂载点必须保持恰好 2 处（C + 受门禁的插件接口 WebUI 支）');

  // ── #2 MUTEX：常驻 C 与插件接口 WebUI 支互斥 ──────────────────────────────────
  need('MUTEX',
    originalBuilder.includes('if (!this.pluginPrewarmSuspended) {\n' +
      '    // R31-2：插件接口 WebUI 支激活时卸载常驻 C（与唯一整页宿主显式互斥；普通插件分区路径不变）。\n' +
      '    if (!this.pluginInterfaceWebSurfaceActive()) {') &&
    originalBuilder.includes('if (this.pluginCompatible) {'),
    '常驻 C 未在插件接口 WebUI 支激活时显式卸载（旧第二份整页同屏并存 / 隐藏 C 继续轮询）');
  need('MUTEX',
    !interfaceBuilder.includes('Visibility.None') &&
    !interfaceBuilder.includes('Visibility.Hidden') &&
    !interfaceBuilder.includes('.overlay(') &&
    !pane.includes('prewarmOverlay') &&
    !interfaceBuilder.includes('.enabled(false)'),
    '插件接口 WebUI 支不得新增隐藏预热（Visibility.None/Hidden/overlay）或 enabled(false) 冻结');

  // ── #2 POLL：插件接口 WebUI 支宿主接管共享探针 / 停放停表 ─────────────────────
  need('POLL',
    interfaceBuilder.includes('sharedSettingsProbe: true,') &&
    interfaceBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    interfaceBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    interfaceBuilder.includes('onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean): void => {') &&
    interfaceBuilder.includes('this.acceptSharedDomainRegistry(rows, available);') &&
    interfaceBuilder.includes('poolParked: this.poolParkedNow(),'),
    '插件接口 WebUI 支宿主未接共享探针 / hiddenPollActive / 共享补拍 / 域注册表回调 / poolParked');
  need('POLL',
    servingFn.includes('if (!this.domainPanelVisible) { return false; }') &&
    servingFn.includes('if (this.pluginInterfaceWebSurfaceActive()) { return true; }') &&
    servingFn.includes('if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return false; }'),
    'sharedSettingsProbeServing 未把插件接口 WebUI 支识别为唯一共享设置面（或破坏 C 判据）');
  need('POLL',
    coversFn.includes('if (this.sharedDomainRegistryMissing) { return false; }') &&
    coversFn.includes('if (this.pluginInterfaceWebSurfaceActive()) { return true; }') &&
    coversFn.includes('if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }'),
    'sharedSettingsProbeCoversDomainRegistry 未覆盖插件接口 WebUI 支 / 破坏 C 三态原锚点');
  need('POLL',
    fallbackFn.includes('if (!this.pluginInterfaceWebSurfaceActive() && (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended)) { return; }') &&
    fallbackFn.includes('this.sharedDomainRegistryMissing = true;'),
    'scheduleSharedDomainFallback 在插件接口 WebUI 支下无法收口放行 B 兜底');

  // ── #2 SHARED / WARM：宿主切换实例代次、R27 在场、R28 暖池与隔离 ───────────────
  need('SHARED',
    pane.includes("@State @Watch('onPluginInterfaceNativeChanged') private pluginInterfaceNative: boolean = true;") &&
    pane.includes('private sharedProbeHostKindActive: string = \'\';') &&
    hostKindFn.includes("if (this.pluginInterfaceWebSurfaceActive()) { return 'interface'; }") &&
    hostKindFn.includes("if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }") &&
    hostSyncFn.includes('const previous: string = this.sharedProbeHostKindActive;') &&
    hostSyncFn.includes("if (kind === 'interface' || previous === 'interface') { this.sharedProbeInstanceSerial++; }") &&
    hostSyncFn.includes('this.syncSharedSettingsProbePresence();'),
    '宿主种类切换未递增实例代次 / 未重排共享设置面在场（插件接口支 ↔ 常驻 C）');
  need('SHARED',
    prewarmSyncFn.includes('this.syncSharedProbeHostInstance();') &&
    prewarmSyncFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()') &&
    prewarmSyncFn.includes('this.cancelPluginSurfacePrewarm();') &&
    prewarmSyncFn.includes('this.suspendUnusedPrewarmSurface();') &&
    prewarmSyncFn.includes('this.schedulePluginSurfacePrewarm();') &&
    nativeChangedFn.includes('this.syncSharedProbeHostInstance();') &&
    nativeChangedFn.includes('this.syncSharedSettingsProbePresence();') &&
    nativeChangedFn.includes('this.requestDomainRefresh();'),
    '分区 / 分段切换未同步宿主互斥与共享探针生命周期');
  need('SHARED',
    pane.includes('this.syncSharedProbeHostInstance();\n        // R27-1：已挂载 C 的共享面在场重登记') &&
    compatChangedFn.includes('this.syncSharedProbeHostInstance();') &&
    compatChangedFn.includes('this.notePluginSectionSelected(this.section);'),
    'onAppear / onPluginCompatChanged 未同步插件接口 WebUI 支宿主种类');
  need('WARM',
    pane.includes("@StorageProp('dshSettingsSurfacePoolParked') @Watch('onPoolSignalChanged') private poolSignal: string = '';") &&
    parkedChangedFn.includes('this.cancelPluginSurfacePrewarm();') &&
    parkedChangedFn.includes('this.cancelSharedDomainFallback();') &&
    parkedChangedFn.includes('this.cancelDomainRefresh();') &&
    parkedChangedFn.includes('this.syncSharedSettingsProbePresence();') &&
    servingFn.includes('if (this.poolParkedNow()) { return false; }') &&
    interfaceBuilder.includes('poolParked: this.poolParkedNow(),') &&
    disposeProbeFn.includes('if (!this.poolParkedNow()) {') &&
    disposeProbeFn.includes('this.sharedDomainRegistryLive = false;'),
    'R28-1 暖池停放停表 / 保留域注册表结论锚点回退（插件接口 WebUI 支未接 poolParked 或关闭销毁误清）');
  need('WARM',
    reconcileFn.includes('if (this.sharedDomainRegistrySerial === this.sharedProbeInstanceSerial) { return; }') &&
    reconcileFn.includes('this.sharedDomainRegistryLive = false;') &&
    reconcileFn.includes('this.cancelSharedDomainFallback();') &&
    acceptRegFn.includes('this.sharedDomainRegistryLive = true;\n    this.sharedDomainRegistrySerial = this.sharedProbeInstanceSerial;'),
    'R29-3 P1 实例子代次核对 / 域注册表结论代次回退');

  // ── ORDINARY：普通第三方插件分区（plugin-section:*）C 路径保持原样 ─────────────
  need('ORDINARY',
    pluginActiveFn.includes('return this.pluginSectionIdOf(this.section).length > 0;') &&
    !pluginActiveFn.includes('pluginInterfaceWebSurfaceActive'),
    'pluginSectionActive 被插件接口 WebUI 支污染（普通插件分区显示 / presetSection 口径被改动）');
  need('ORDINARY',
    originalBuilder.includes('presetSection: this.pluginSectionIdOf(this.section),') &&
    originalBuilder.includes('hiddenProbeSurface: !this.pluginSectionActive(),') &&
    originalBuilder.includes('sharedSettingsProbe: true,') &&
    originalBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    originalBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    originalBuilder.includes('poolParked: this.poolParkedNow(),') &&
    originalBuilder.includes('.visibility(this.pluginSectionActive() ? Visibility.Visible : Visibility.None)') &&
    originalBuilder.includes('.hitTestBehavior(this.pluginSectionActive() ? HitTestMode.Default : HitTestMode.None)') &&
    originalBuilder.includes(".accessibilityLevel(this.pluginSectionActive() ? 'auto' : 'no-hide-descendants')") &&
    !originalBuilder.includes('onSections') &&
    !originalBuilder.includes('.key(') &&
    !originalBuilder.includes('.enabled(') &&
    !originalBuilder.includes('Visibility.Hidden'),
    '普通插件分区常驻 C 的挂载 / presetSection / 焦点 / a11y / 共享探针锚点被改动');
  need('ORDINARY',
    noteSelectedFn.includes('this.pluginSurfaceVisited = true;') &&
    noteSelectedFn.includes('if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }') &&
    noteSelectedFn.includes('this.pluginSurfaceMounted = true;') &&
    !noteSelectedFn.includes('= false') &&
    suspendFn.includes('if (!this.pluginSurfaceMounted) { return; }') &&
    suspendFn.includes('if (this.pluginSurfaceVisited) { return; }') &&
    suspendFn.includes('if (this.settingsSurfacePoolParkingNow()) { return; }') &&
    schedulerFn.includes('this.sharedProbeInstanceSerial++;') &&
    schedulerFn.includes('this.pluginPrewarmSuspended = false;') &&
    schedulerFn.includes('if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }'),
    'R25-2 / R26-1 / R29-3 普通插件分区挂载与惰性闩 / 预热撤销锚点回退');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧 #1：零第三方插件接口 WebUI 支无条件挂整页',
      expect: /\[ZERO\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '} else if (this.pluginCompatible) {\n        // R31-2：仅第三方存在时才允许插件接口 WebUI 支挂载原版整页宿主',
        '} else {\n        // R31-2：仅第三方存在时才允许插件接口 WebUI 支挂载原版整页宿主') }),
    },
    {
      name: '旧 #2：常驻 C 不卸载，与插件接口第二份整页同屏并存',
      expect: /\[MUTEX\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'if (!this.pluginInterfaceWebSurfaceActive()) {\n    Stack() {',
        'if (true) {\n    Stack() {') }),
    },
    {
      name: '旧 #2：插件接口第二份宿主不接 hiddenPollActive',
      expect: /\[POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'shareOriginalWebStorage: true,\n          sharedSettingsProbe: true,\n          hiddenPollActive: this.sharedSettingsProbeServing(),\n',
        'shareOriginalWebStorage: true,\n          sharedSettingsProbe: true,\n') }),
    },
    {
      name: '旧 #2：sharedSettingsProbeServing 不识别插件接口支（隐藏 C 判据错）',
      expect: /\[POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    // R31-2：插件接口 WebUI 支显示时由本分区唯一整页宿主承担共享设置面（常驻 C 同时卸载，互斥）。\n' +
        '    if (this.pluginInterfaceWebSurfaceActive()) { return true; }\n', '') }),
    },
    {
      name: '普通分区被触碰：pluginSectionActive 混入插件接口 WebUI 支',
      expect: /\[ORDINARY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'private pluginSectionActive(): boolean {\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }',
        'private pluginSectionActive(): boolean {\n    if (this.pluginInterfaceWebSurfaceActive()) { return true; }\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }') }),
    },
    {
      name: '旧暖池回退：插件接口 WebUI 支宿主不接 poolParked（停放继续轮询）',
      expect: /\[(POLL|WARM)\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '          sharedProbeRefresh: this.sharedProbeRefreshToken,\n          poolParked: this.poolParkedNow(),\n          onDomainRegistry:',
        '          sharedProbeRefresh: this.sharedProbeRefreshToken,\n          onDomainRegistry:') }),
    },
    {
      name: '旧切换回退：插件接口支 ↔ 常驻 C 切换不递增实例代次',
      expect: /\[SHARED\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "if (kind === 'interface' || previous === 'interface') { this.sharedProbeInstanceSerial++; }",
        'if (false) { this.sharedProbeInstanceSerial++; }') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.pane !== data.pane;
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
  if (process.argv.includes('--self-test')) {
    const base = judge(data);
    if (base.length > 0) {
      for (const fail of base) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL plugin-interface-r31：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL plugin-interface-r31：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R31-2 插件接口 WebUI 零第三方门禁 + 与常驻 C 单宿主互斥（含共享探针 / 暖池停放 / 普通分区路径）');
    }
  }
}
