#!/usr/bin/env node
/**
 * R36 门禁（继承 R31-2 契约并同步方案 B 单宿主共享）：
 * 插件接口 WebUI 支零第三方门禁 + 与常驻 C 共用唯一整页宿主（0 冷启 / 0 reload / serial 不递增）。
 *
 * 受检契约：
 *   #1 ZERO      pluginCompatible=false 时插件接口 WebUI 支不得挂载任何原版整页宿主（走原生接口或空态）。
 *   #2 SINGLE    SettingsPane 只保留 1 个 DesktopNativePluginSurface 挂载点（唯一常驻 C），
 *                pluginInterfaceSection 的 WebUI 支不得再挂第二份宿主，只保留 R35 chips/reload 工具条。
 *                常驻 C 仍按 !pluginPrewarmSuspended + pluginCompatible 门禁，接口 WebUI 支通过同一 C 列
 *                渲染 pluginInterfaceSection（header + toolbar），不加外层布局 / 不隐藏预热 overlay。
 *   #2 POLL      共享设置面判据（serving / coversDomainRegistry / scheduleSharedDomainFallback）统一按同一 C
 *                是否已挂载且未被撤销判定，不再有接口支独立宿主 / 独立早退。
 *   #2 SHARED    同一 C 贯穿插件分区与接口 WebUI 支：hostKind 只区分 ''/'original'，切换接口 WebUI ↔ 插件分区
 *                不替换实例、不递增 sharedProbeInstanceSerial；进入接口 WebUI 用 notePluginInterfaceWebSelected
 *                复用同一 C（首次新建才递增）。
 *   R25/R26/R28/R29 普通第三方分区（plugin-section:*）C 挂载 / presetSection / 显隐 / 焦点 / 回调 / 暖池 /
 *                实例子代次锚点保持不变；pluginSectionActive 保持仅 plugin-section:* 语义。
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
  const noteInterfaceFn = slice(pane, 'private notePluginInterfaceWebSelected(): void {', '\n  }', 'noteInterface');
  const pluginActiveFn = slice(pane, 'private pluginSectionActive(): boolean {', '\n  }', 'pluginActive');
  const originalActiveFn = slice(pane, 'private pluginOriginalSurfaceActive(): boolean {', '\n  }', 'originalActive');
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

  // ── #1 ZERO：零第三方不挂插件接口 WebUI 整页宿主；唯一挂载点在常驻 C ────────────
  need('ZERO',
    webActive.includes('if (!this.desktopShortcuts) { return false; }') &&
    webActive.includes('if (!this.pluginCompatible) { return false; }') &&
    webActive.includes('if (this.section !== DESKTOP_NATIVE_PLUGIN_SECTION) { return false; }') &&
    webActive.includes('return !this.useNativePluginFields();'),
    'pluginInterfaceWebSurfaceActive 未按「桌面 + 第三方 + 插件接口 + 非原生字段」收口（零第三方可绕过）');
  need('ZERO',
    interfaceBuilder.includes('} else if (this.pluginCompatible) {') &&
    !/}\s*else\s*{\s*DesktopNativePluginSurface/.test(interfaceBuilder),
    'pluginInterfaceSection 的 WebUI 支仍是无条件 else（零第三方仍挂载 / 冷启原版整页宿主）');
  need('ZERO',
    !interfaceBuilder.includes('DesktopNativePluginSurface({') &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/embeddedSettingsHost:\s*true/g) ?? []).length === 1,
    'SettingsPane 整页宿主挂载点必须恰好 1 处（唯一常驻 C 同时承接插件分区与接口 WebUI，禁止第二宿主）');

  // ── #2 SINGLE：唯一 C 共享，不恢复 R31-2 互斥卸载 / 不新增隐藏预热 ─────────────
  need('SINGLE',
    originalBuilder.includes('if (!this.pluginPrewarmSuspended) {\n    Stack() {') &&
    originalBuilder.includes('if (this.pluginCompatible) {') &&
    originalBuilder.includes('if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }') &&
    !originalBuilder.includes('if (!this.pluginInterfaceWebSurfaceActive()) {') &&
    (originalBuilder.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1,
    '常驻 C 必须作为唯一宿主在接口 WebUI 支内联接口 chrome 并保持原挂载（不得恢复旧互斥卸载 / 第二宿主）');
  need('SINGLE',
    !interfaceBuilder.includes('Visibility.None') &&
    !interfaceBuilder.includes('Visibility.Hidden') &&
    !interfaceBuilder.includes('.overlay(') &&
    !interfaceBuilder.includes('.enabled(false)') &&
    !pane.includes('prewarmOverlay') &&
    !interfaceBuilder.includes('sharedSettingsProbe: true,'),
    '插件接口 WebUI 支不得新增隐藏预热（Visibility.None/Hidden/overlay）/ enabled(false) / 第二份共享探针宿主');
  need('SINGLE',
    originalBuilder.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    originalBuilder.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),') &&
    originalBuilder.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)') &&
    originalBuilder.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)') &&
    originalBuilder.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')") &&
    originalActiveFn.includes('return this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive();') &&
    !pluginActiveFn.includes('pluginInterfaceWebSurfaceActive'),
    '唯一 C 的预设分区 / 显隐 / 命中 / a11y 未按 pluginOriginalSurfaceActive() 驱动，或污染 pluginSectionActive 语义');

  // ── #2 POLL：共享探针统一按同一 C 判据，不再有接口支独立早退 ───────────────────
  need('POLL',
    originalBuilder.includes('sharedSettingsProbe: true,') &&
    originalBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    originalBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    originalBuilder.includes('onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean): void => {') &&
    originalBuilder.includes('this.acceptSharedDomainRegistry(rows, available);') &&
    originalBuilder.includes('poolParked: this.poolParkedNow(),'),
    '唯一常驻 C 未接共享探针 / hiddenPollActive / 共享补拍 / 域注册表回调 / poolParked');
  need('POLL',
    servingFn.includes('if (!this.domainPanelVisible) { return false; }') &&
    !servingFn.includes('pluginInterfaceWebSurfaceActive') &&
    servingFn.includes('if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return false; }'),
    'sharedSettingsProbeServing 必须统一按同一 C 是否挂载且未撤销判定（不得保留接口支独立早退）');
  need('POLL',
    coversFn.includes('if (this.sharedDomainRegistryMissing) { return false; }') &&
    !coversFn.includes('pluginInterfaceWebSurfaceActive') &&
    coversFn.includes('if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }') &&
    coversFn.includes('this.canPrewarmSharedSettingsSurface()) { return true; }'),
    'sharedSettingsProbeCoversDomainRegistry 必须统一按同一 C 三态 / 不保留接口支早退');
  need('POLL',
    fallbackFn.includes('if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return; }') &&
    !fallbackFn.includes('pluginInterfaceWebSurfaceActive') &&
    fallbackFn.includes('this.sharedDomainRegistryMissing = true;'),
    'scheduleSharedDomainFallback 必须按同一 C 挂载状态收口放行 B 兜底（不得保留接口支特殊分支）');

  // ── #2 SHARED：同一实例贯穿，不递增 serial，接口进入复用同一 C ─────────────────
  need('SHARED',
    pane.includes("@State @Watch('onPluginInterfaceNativeChanged') private pluginInterfaceNative: boolean = true;") &&
    pane.includes('private sharedProbeHostKindActive: string = \'\';') &&
    !hostKindFn.includes("'interface'") &&
    !hostKindFn.includes('pluginInterfaceWebSurfaceActive') &&
    hostKindFn.includes("if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }") &&
    !hostSyncFn.includes('sharedProbeInstanceSerial') &&
    !hostSyncFn.includes("'interface'") &&
    hostSyncFn.includes('this.syncSharedSettingsProbePresence();'),
    '共享宿主种类必须只区分同一常驻 C（不得恢复 interface 种类或切换时递增 serial）');
  need('SHARED',
    prewarmSyncFn.includes('this.syncSharedProbeHostInstance();') &&
    prewarmSyncFn.includes('this.notePluginInterfaceWebSelected();') &&
    prewarmSyncFn.includes('this.schedulePluginSurfacePrewarm();') &&
    !prewarmSyncFn.includes('this.suspendUnusedPrewarmSurface();') &&
    !prewarmSyncFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()') &&
    nativeChangedFn.includes('this.syncSharedProbeHostInstance();') &&
    nativeChangedFn.includes('this.notePluginInterfaceWebSelected();') &&
    nativeChangedFn.includes('this.syncSharedSettingsProbePresence();') &&
    nativeChangedFn.includes('this.requestDomainRefresh();'),
    '分区 / 分段切换未同步同一 C 生命周期（接口 WebUI 支不得撤销 C / 应有 notePluginInterfaceWebSelected）');
  need('SHARED',
    noteInterfaceFn.includes('if (!this.pluginInterfaceWebSurfaceActive()) { return; }') &&
    noteInterfaceFn.includes('this.pluginSurfaceVisited = true;') &&
    noteInterfaceFn.includes('if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }') &&
    noteInterfaceFn.includes('this.pluginSurfaceMounted = true;') &&
    !noteInterfaceFn.includes('= false'),
    'notePluginInterfaceWebSelected 未复用同一常驻 C（visited / 首次新建 serial / mounted 只进不退）');
  need('SHARED',
    pane.includes('this.syncSharedProbeHostInstance();\n        // R27-1：已挂载 C 的共享面在场重登记') &&
    compatChangedFn.includes('this.syncSharedProbeHostInstance();') &&
    compatChangedFn.includes('this.notePluginSectionSelected(this.section);'),
    'onAppear / onPluginCompatChanged 未同步同一 C 宿主种类');

  // ── WARM：暖池停放停表 / 域注册表结论代次 ──────────────────────────────────
  need('WARM',
    pane.includes("@StorageProp('dshSettingsSurfacePoolParked') @Watch('onPoolSignalChanged') private poolSignal: string = '';") &&
    parkedChangedFn.includes('this.cancelPluginSurfacePrewarm();') &&
    parkedChangedFn.includes('this.cancelSharedDomainFallback();') &&
    parkedChangedFn.includes('this.cancelDomainRefresh();') &&
    parkedChangedFn.includes('this.syncSharedSettingsProbePresence();') &&
    servingFn.includes('if (this.poolParkedNow()) { return false; }') &&
    originalBuilder.includes('poolParked: this.poolParkedNow(),') &&
    disposeProbeFn.includes('if (!this.poolParkedNow()) {') &&
    disposeProbeFn.includes('this.sharedDomainRegistryLive = false;'),
    'R28-1 暖池停放停表 / 保留域注册表结论锚点回退（同一 C 未接 poolParked 或关闭销毁误清）');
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
    originalBuilder.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    originalBuilder.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),') &&
    originalBuilder.includes('sharedSettingsProbe: true,') &&
    originalBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    originalBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    originalBuilder.includes('poolParked: this.poolParkedNow(),') &&
    originalBuilder.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)') &&
    originalBuilder.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)') &&
    originalBuilder.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')") &&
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
    suspendFn.includes('if (this.pluginInterfaceWebSurfaceActive()) { return; }') &&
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
        '} else if (this.pluginCompatible) {\n        // R36：接口 WebUI 正文由同一常驻 C 承接',
        '} else {\n        // R36：接口 WebUI 正文由同一常驻 C 承接') }),
    },
    {
      name: '旧 #2：接口 WebUI 支重新挂载第二份整页宿主',
      expect: /\[ZERO\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        this.pluginInterfaceWebToolbar()\n      } else if (!this.nativePluginFieldsAvailable()) {',
        '        this.pluginInterfaceWebToolbar()\n        DesktopNativePluginSurface({})\n      } else if (!this.nativePluginFieldsAvailable()) {') }),
    },
    {
      name: '旧 #2：常驻 C 恢复按 interface 支互斥卸载',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'if (!this.pluginPrewarmSuspended) {\n    Stack() {',
        'if (!this.pluginPrewarmSuspended) {\n    if (!this.pluginInterfaceWebSurfaceActive()) {\n    Stack() {') }),
    },
    {
      name: '旧 #2：接口 WebUI 支不再复用常驻 C 列内接口 chrome',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }\n', '') }),
    },
    {
      name: '旧 #2：sharedSettingsProbeServing 保留接口支独立早退',
      expect: /\[POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    // R36：插件接口 WebUI 支与插件分区共用同一常驻 C，在场判据统一为 C 是否已挂载且未被撤销。\n',
        "    if (this.pluginInterfaceWebSurfaceActive()) { return true; }\n") }),
    },
    {
      name: '旧 #2：scheduleSharedDomainFallback 保留接口支特殊分支',
      expect: /\[POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '      if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return; }',
        '      if (!this.pluginInterfaceWebSurfaceActive() && (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended)) { return; }') }),
    },
    {
      name: '旧 #2：宿主切换恢复 interface 种类',
      expect: /\[SHARED\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }",
        "    if (this.pluginInterfaceWebSurfaceActive()) { return 'interface'; }\n" +
        "    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }") }),
    },
    {
      name: '旧 #2：宿主切换递增 sharedProbeInstanceSerial',
      expect: /\[SHARED\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    this.sharedProbeHostKindActive = kind;\n    this.syncSharedSettingsProbePresence();',
        '    this.sharedProbeHostKindActive = kind;\n    this.sharedProbeInstanceSerial++;\n    this.syncSharedSettingsProbePresence();') }),
    },
    {
      name: '普通分区被触碰：pluginSectionActive 混入插件接口 WebUI 支',
      expect: /\[ORDINARY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'private pluginSectionActive(): boolean {\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }',
        'private pluginSectionActive(): boolean {\n    if (this.pluginInterfaceWebSurfaceActive()) { return true; }\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }') }),
    },
    {
      name: '旧暖池回退：唯一 C 去掉 poolParked',
      expect: /\[(POLL|WARM)\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        sharedProbeRefresh: this.sharedProbeRefreshToken,\n        poolParked: this.poolParkedNow(),\n        onDomainRegistry:',
        '        sharedProbeRefresh: this.sharedProbeRefreshToken,\n        onDomainRegistry:') }),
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
      console.log('PASS R36 插件接口 WebUI 零第三方门禁 + 与常驻 C 单一宿主共享（0 冷启 / 0 reload / serial 不递增）');
    }
  }
}