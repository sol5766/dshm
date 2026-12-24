#!/usr/bin/env node
/**
 * R36 门禁：方案 B —— 共享同一常驻 C，插件接口 WebUI ↔ 第三方插件分区 0 冷启 / 0 reload。
 *
 * 受检核心矩阵（R33-3 §4.4 / §4.5 静态化）：
 *   SINGLE     SettingsPane 仅有 1 个 DesktopNativePluginSurface 挂载点（唯一常驻 C）：
 *              pluginOriginalSection 内 1 处，pluginInterfaceSection / 其它 builder 无第二宿主。
 *   SHARE      常驻 C 存在位置不变（build 固定兄弟 if (this.bodyReady && this.pluginSurfaceMounted)），
 *              pluginOriginalSection 在同一 C 列内按插件接口 WebUI 支渲染 pluginInterfaceSection（header + toolbar）；
 *              正文路由在 WebUI 支激活时跳过 pluginInterfaceSection，避免两个 Flex 余宽子项 / 不增删外层布局节点。
 *   LAYOUT     pluginInterfaceSection 仅在接口 WebUI 支激活时（由 C 列调用）layoutWeight 0 按内容高度排布，
 *              其余（原生字段 / 零第三方空态）仍为正文路由 Flex 子项 layoutWeight 1。
 *   PRESET     pluginOriginalPresetSection：插件分区→具体 plugin-section id；接口 WebUI 未选 chip→
 *              DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION 哨兵（不锁首分区/不串上次分区），选 chip→selection();
 *              Surface 端 resolvedPresetSection 将 '@first' 解析为当前目录首分区、目录未到达返回 '' 等待 onSections；
 *              文档开始脚本不把哨兵写入 __DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__；applyPresetSection / 握手都走解析值。
 *   SERIAL     同一 C 贯穿：hostKind 无 'interface'，syncSharedProbeHostInstance / 切换回调不递增 sharedProbeInstanceSerial；
 *              进入接口 WebUI 由 notePluginInterfaceWebSelected 复用同一 C（首次新建才递增），不撤销 C。
 *   ZERO       pluginCompatible=false 时唯一 C 不挂载（0 宿主），接口 WebUI 段 / 路由不挂任何整页。
 *   SIGNAL     pluginOriginalSurfaceActive() = pluginSectionActive() || pluginInterfaceWebSurfaceActive() 驱动
 *              hiddenProbeSurface / Visibility / hitTest / a11y；pluginSectionActive 语义保持仅 plugin-section:*。
 *   POLL/WARM  共享探针 serving / covers / fallback 不再有接口支早退；poolParked / 关闭销毁 / 45s 暖池锚点保持。
 *   R35        接口 headers + chips/reload 工具条（同列）保留；唯一 C 接 embeddedRecoveryHost + reloadToken + notice。
 *   NO-BAD     不恢复隐藏 overlay 预热 / Visibility.None 预热第二宿主 / enabled(false) 冻结 / 新 JS proxy / hostcore 改动。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧实现变异臂必须判红。不登记 gates.yml。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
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

function methodSlice(text, head) {
  const a = text.indexOf(head);
  if (a < 0) return '';
  const b = text.indexOf('\n  }', a + head.length);
  if (b < 0) return '';
  return text.slice(a, b + 4);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 70)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

export function judge(data) {
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const surface = String(data?.surface ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  const build = slice(pane, 'build() {', '\n  aboutToAppear()');
  const original = slice(pane, 'private pluginOriginalSection() {', '\n  @Builder\n  private pluginInterfaceSection()');
  const interfaceB = slice(pane, 'private pluginInterfaceSection() {', '\n  /** R32-5：插件接口原生字段正文');
  const webBranch = slice(interfaceB, '} else if (this.pluginCompatible) {', '} else if (!this.nativePluginFieldsAvailable()) {');
  const presetFn = methodSlice(pane, 'private pluginOriginalPresetSection(): string {');
  const originalActiveFn = methodSlice(pane, 'private pluginOriginalSurfaceActive(): boolean {');
  const pluginActiveFn = methodSlice(pane, 'private pluginSectionActive(): boolean {');
  const hostKindFn = methodSlice(pane, 'private sharedProbeHostKind(): string {');
  const hostSyncFn = methodSlice(pane, 'private syncSharedProbeHostInstance(): void {');
  const nativeChangedFn = methodSlice(pane, 'private onPluginInterfaceNativeChanged(): void {');
  const noteInterfaceFn = methodSlice(pane, 'private notePluginInterfaceWebSelected(): void {');
  const prewarmSyncFn = methodSlice(pane, 'private syncPluginSurfacePrewarmForSection(): void {');
  const servingFn = methodSlice(pane, 'private sharedSettingsProbeServing(): boolean {');
  const coversFn = methodSlice(pane, 'private sharedSettingsProbeCoversDomainRegistry(): boolean {');
  const fallbackFn = methodSlice(pane, 'private scheduleSharedDomainFallback(): void {');
  const suspendFn = methodSlice(pane, 'private suspendUnusedPrewarmSurface(): void {');
  const schedulerFn = slice(pane, 'private schedulePluginSurfacePrewarm(): void {', '\n  /** R26-1：取消');
  const noteSelectedFn = methodSlice(pane, 'private notePluginSectionSelected(sectionId: string): void {');
  const canPrewarmFn = methodSlice(pane, 'private canPrewarmPluginSurface(): boolean {');
  const canPrewarmSharedFn = methodSlice(pane, 'private canPrewarmSharedSettingsSurface(): boolean {');
  const webToolbar = slice(pane, 'private pluginInterfaceWebToolbar() {', '\n  /**\n   * 第三方原版设置分区');
  const headerReload = methodSlice(pane, 'private onPluginReloadRequest(): void {');
  const resolvedFn = methodSlice(surface, 'private resolvedPresetSection(): string {');
  const probeFn = slice(surface, 'private async probeSurfaceBridge(', '\n  /** 提前握手和正常 pageEnd');

  // ── SINGLE：唯一常驻 C 挂载点 ───────────────────────────────────────────────
  need('SINGLE',
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/this\.pluginOriginalSection\(\)/g) ?? []).length === 1 &&
    (original.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/embeddedSettingsHost:\s*true/g) ?? []).length === 1 &&
    !interfaceB.includes('DesktopNativePluginSurface({') &&
    !interfaceB.includes('embeddedSettingsHost') &&
    !interfaceB.includes('sharedSettingsProbe: true,') &&
    !interfaceB.includes('onDomainRegistry:'),
    'SettingsPane 必须只有 1 个常驻 C 挂载点；接口 WebUI 支不得再挂第二宿主 / 第二份共享探针');
  need('SINGLE',
    build.includes('if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }') &&
    !build.includes('this.pluginOriginalSection()\n          }\n          if (this.bodyReady') &&
    !pane.includes('} else if (this.pluginSectionIdOf(this.section).length > 0) {'),
    '常驻 C 必须仍固定挂在 build 同一 Flex 父级的兄弟位置（不移动 / 不回到 body 条件分支 / 不增删外层布局节点）');

  // ── SHARE：接口 WebUI 与插件分区共用同一 C（原版面激活 = 并集） ──────────────
  need('SHARE',
    originalActiveFn.includes('return this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive();') &&
    pluginActiveFn.includes('return this.pluginSectionIdOf(this.section).length > 0;') &&
    !pluginActiveFn.includes('pluginInterfaceWebSurfaceActive'),
    'pluginOriginalSurfaceActive 必须 = pluginSectionActive() || pluginInterfaceWebSurfaceActive()，且不污染 pluginSectionActive');
  need('SHARE',
    original.includes('if (!this.pluginPrewarmSuspended) {\n    Stack() {') &&
    original.includes('if (this.pluginCompatible) {') &&
    original.includes('if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }') &&
    !original.includes('if (!this.pluginInterfaceWebSurfaceActive()) {') &&
    original.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),') &&
    original.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)') &&
    original.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)') &&
    original.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')"),
    '唯一常驻 C 必须同时承接插件分区与接口 WebUI（并集显隐/焦点/命中/a11y），不得恢复互斥卸载');
  need('SHARE',
    build.includes('if (this.section === DESKTOP_NATIVE_PLUGIN_SECTION) {') &&
    build.includes('if (!this.pluginInterfaceWebSurfaceActive()) {\n                this.pluginInterfaceSection()\n              }') &&
    build.includes('} else if (!this.pluginSectionActive()) {\n              this.options()\n            }') &&
    !build.slice(build.indexOf('if (this.bodyReady) {'), build.indexOf('// R25-2：第三方原版设置分区正文')).includes('this.pluginOriginalSection()'),
    '正文路由必须在插件接口 WebUI 支跳过独立 pluginInterfaceSection（避免双余宽子项），原生/零第三方分支保持原样');
  need('LAYOUT',
    interfaceB.includes('.layoutWeight(this.pluginInterfaceWebSurfaceActive() ? 0 : 1)') &&
    !/\.alignItems\(VerticalAlign\.Center\)\s*\n\s*\.width\('100%'\)/.test(pane),
    'pluginInterfaceSection 被 C 列内联调用时必须 layoutWeight 0 按内容高度排布（避免挤占 C），且不得新增外层布局');
  need('LAYOUT',
    !original.includes('this.embeddedOriginalToolbar()') && headerReload.includes('!this.pluginSectionActive()') &&
    headerReload.includes('this.pluginReloadRequest.substring(split + 1) === this.section'),
    '标题栏刷新仅送达原分区，接口 WebUI 支保留独立的 chips 和刷新按钮');

  // ── PRESET：首分区哨兵 + 目录到达后选择 ─────────────────────────────────────
  need('PRESET',
    surface.includes("export const DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION: string = '@first';") &&
    pane.includes('DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION') &&
    resolvedFn.includes('if (raw === DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION) {') &&
    resolvedFn.includes('return this.sections.length > 0 ? this.sections[0].id : \'\';') &&
    resolvedFn.includes('return raw;'),
    '首分区哨兵 @first 必须由 Surface resolvedPresetSection 按当前目录解析（目录未到达返回空串等待 onSections）');
  need('PRESET',
    presetFn.includes('if (this.pluginSectionActive()) { return this.pluginSectionIdOf(this.section); }') &&
    presetFn.includes('if (this.pluginInterfaceWebSurfaceActive()) {') &&
    presetFn.includes('if (this.pluginInterfaceSectionId.length === 0) { return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION; }') &&
    presetFn.includes('return this.pluginInterfaceSectionSelection();') &&
    presetFn.includes("return '';"),
    'pluginOriginalPresetSection 必须：插件分区具体 id / 接口 WebUI 首分区哨兵或 chip 选择 / 其它空串（不串上次分区）');
  need('PRESET',
    original.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    surface.includes('const target: string = this.resolvedPresetSection();') &&
    surface.includes('if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || target.length === 0 || target === this.presetSectionSent) {') &&
    surface.includes('this.presetSectionSent = target;') &&
    surface.includes('this.applyPresetSection();\n  }\n\n  private presetSectionChanged'),
    '唯一 C 的 presetSection 必须走 pluginOriginalPresetSection()，Surface 端 applyPresetSection / 目录到达必须走解析值');
  need('PRESET',
    surface.includes('settingsPresetSection.length > 0 && settingsPresetSection !== DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION ?') &&
    !surface.includes('globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__ = ${JSON.stringify(this.presetSection.trim())};'),
    '文档开始脚本不得把 @first 哨兵写入页面全局（等目录到达后由 applyPresetSection 解析下发）');
  need('PRESET',
    probeFn.includes('const preset: string = this.resolvedPresetSection();') &&
    probeFn.includes('preset === this.resolvedPresetSection()') &&
    !probeFn.includes('preset === this.presetSection &&') &&
    probeFn.includes('(!preset || snapshot.sections.some((row: DesktopNativePluginSection): boolean => row.id === preset))'),
    '提前握手必须按 resolvedPresetSection 对账（@first 哨兵不能导致握手永不就绪）');

  // ── SERIAL：同 C 切换不递增实例代次 / 进入接口 WebUI 复用同一 C ───────────────
  need('SERIAL',
    hostKindFn.length > 0 &&
    !hostKindFn.includes("'interface'") &&
    !hostKindFn.includes('pluginInterfaceWebSurfaceActive') &&
    hostKindFn.includes("if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }") &&
    hostSyncFn.length > 0 &&
    !hostSyncFn.includes('sharedProbeInstanceSerial') &&
    !hostSyncFn.includes("'interface'") &&
    hostSyncFn.includes('this.syncSharedSettingsProbePresence();'),
    '共享宿主种类必须只认同一常驻 C；插件接口 WebUI ↔ 插件分区切换不得替换实例 / 递增 sharedProbeInstanceSerial');
  need('SERIAL',
    noteInterfaceFn.includes('if (!this.pluginInterfaceWebSurfaceActive()) { return; }') &&
    noteInterfaceFn.includes('this.pluginSurfaceVisited = true;') &&
    noteInterfaceFn.includes('if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }') &&
    noteInterfaceFn.includes('this.cancelPluginSurfacePrewarm();') &&
    noteInterfaceFn.includes('this.pluginSurfaceMounted = true;') &&
    !noteInterfaceFn.includes('= false'),
    'notePluginInterfaceWebSelected 必须复用同一 C（首次新建才递增 serial / visited / mounted 只进不退 / 不复位）');
  need('SERIAL',
    prewarmSyncFn.includes('this.syncSharedProbeHostInstance();') &&
    prewarmSyncFn.includes('this.notePluginInterfaceWebSelected();') &&
    prewarmSyncFn.includes('this.schedulePluginSurfacePrewarm();') &&
    !prewarmSyncFn.includes('this.suspendUnusedPrewarmSurface();') &&
    !prewarmSyncFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()') &&
    nativeChangedFn.includes('this.syncSharedProbeHostInstance();') &&
    nativeChangedFn.includes('this.notePluginInterfaceWebSelected();') &&
    nativeChangedFn.includes('this.syncSharedSettingsProbePresence();'),
    '分段 / 分区切换必须复用同一 C（不得再撤销 / 暂停接口 WebUI 支 C）');
  need('SERIAL',
    noteSelectedFn.includes('if (this.pluginSectionIdOf(sectionId).length === 0) { return; }') &&
    noteSelectedFn.includes('if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }') &&
    schedulerFn.includes('this.sharedProbeInstanceSerial++;\n      this.pluginPrewarmSuspended = false;\n      if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }') &&
    suspendFn.includes('if (this.pluginInterfaceWebSurfaceActive()) { return; }') &&
    !canPrewarmFn.includes('pluginInterfaceWebSurfaceActive') &&
    !canPrewarmSharedFn.includes('pluginInterfaceWebSurfaceActive'),
    'R25/R26/R29 普通分区挂载 / 首次串行 / 接口支不撤销 / 预热不跳过锚点回退');

  // ── ZERO：零第三方 0 宿主 ───────────────────────────────────────────────────
  need('ZERO',
    original.includes('if (this.pluginCompatible) {') &&
    methodSlice(pane, 'private pluginInterfaceWebSurfaceActive(): boolean {')
      .includes('if (!this.pluginCompatible) { return false; }') &&
    interfaceB.includes('} else if (this.pluginCompatible) {') &&
    !/}\s*else\s*\{\s*DesktopNativePluginSurface/.test(pane) &&
    !pane.includes('} else {\n        DesktopNativePluginSurface({'),
    '零第三方时唯一 C 与接口 WebUI 支均不得挂载任何整页宿主（0 宿主）');

  // ── POLL / WARM：共享探针与暖池锚点 ─────────────────────────────────────────
  need('POLL',
    servingFn.includes('if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return false; }') &&
    !servingFn.includes('pluginInterfaceWebSurfaceActive') &&
    coversFn.includes('if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }') &&
    !coversFn.includes('pluginInterfaceWebSurfaceActive') &&
    fallbackFn.includes('if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return; }') &&
    !fallbackFn.includes('pluginInterfaceWebSurfaceActive'),
    '共享探针 serving / covers / fallback 必须统一按同一 C 判定，不得保留接口支独立早退');
  need('WARM',
    original.includes('poolParked: this.poolParkedNow(),') &&
    servingFn.includes('if (this.poolParkedNow()) { return false; }') &&
    methodSlice(pane, 'private disposeSharedSettingsProbe(): void {').includes('if (!this.poolParkedNow()) {') &&
    pane.includes('this.sharedProbeInstanceSerial++;') &&
    pane.includes('this.sharedDomainRegistrySerial = this.sharedProbeInstanceSerial;') &&
    pane.includes('if (this.sharedDomainRegistrySerial === this.sharedProbeInstanceSerial) { return; }'),
    '暖池停放停表 / 域注册表结论代次 / 45s 复用锚点回退');

  // ── R35：chips / reload / notice 入口保留且作用于同一 C ─────────────────────
  need('R35',
    webBranch.includes('this.pluginInterfaceWebToolbar()') &&
    webToolbar.includes('ForEach(this.pluginSectionRows()') &&
    webToolbar.includes('this.pluginInterfaceSectionId = row.id') &&
    webToolbar.includes("Button($r('app.string.desktop_native_plugin_surface_reload')") &&
    webToolbar.includes('this.pluginReloadToken++') &&
    headerReload.includes('this.pluginReloadToken++') &&
    original.includes('reloadToken: this.pluginReloadToken') &&
    original.includes('embeddedRecoveryHost: true,') &&
    surface.includes('if (this.embeddedRecoveryHost && this.notice.length > 0) {') &&
    surface.includes('if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {'),
    'R35-1 chips / reload / notice / UNAVAILABLE 重试入口必须保留并统一驱动唯一常驻 C');
  need('R35',
    methodSlice(pane, 'private pluginInterfaceSectionSelection(): string {')
      .includes('rows[index].id === this.pluginInterfaceSectionId') &&
    methodSlice(pane, 'private pluginInterfaceSectionSelection(): string {')
      .includes('return rows[0].id;') &&
    methodSlice(pane, 'private pluginInterfaceSectionSwitchable(): boolean {')
      .includes('this.pluginSectionRows().length > 1'),
    '接口 WebUI chips 选择 helper（显式 id / 次日首分区 / >=2 可切）回退');

  // ── NO-BAD：不得恢复旧隐藏预热 / 冻结 / 新增 proxy / 改 hostcore ─────────────
  need('NO-BAD',
    !pane.includes('prewarmOverlay') &&
    !original.includes('Visibility.Hidden') &&
    !original.includes('.overlay(') &&
    !original.includes('.enabled(') &&
    !interfaceB.includes('Visibility.None') &&
    !interfaceB.includes('Visibility.Hidden') &&
    !interfaceB.includes('.overlay(') &&
    !interfaceB.includes('.enabled(false)') &&
    (surface.match(/\.javaScriptProxy\(/g) ?? []).length === 1,
    '不得恢复隐藏 overlay 预热 / Visibility.None 预热第二宿主 / enabled(false) 冻结 / 新增 JS proxy');
  try {
    const client = read('hostcore/plugins/dshm-native-plugin-surface/lib/client.js');
    need('NO-BAD', !client.includes('sharedSettingsProbe') && !client.includes('embeddedRecoveryHost'),
      'hostcore/client.js 不应被本轮改动（仅共享宿主变化）');
  } catch (_) {
    // 文件缺失时不静默放行
    need('NO-BAD', false, '无法读取 hostcore client.js');
  }

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧两宿主：接口 WebUI 支重新挂载第二份 DesktopNativePluginSurface',
      expect: /\[SINGLE\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        this.pluginInterfaceWebToolbar()\n      } else if (!this.nativePluginFieldsAvailable()) {',
        '        this.pluginInterfaceWebToolbar()\n        DesktopNativePluginSurface({})\n      } else if (!this.nativePluginFieldsAvailable()) {') }),
    },
    {
      name: '旧互斥：常驻 C 恢复按接口 WebUI 支卸载',
      expect: /\[SHARE\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'if (!this.pluginPrewarmSuspended) {\n    Stack() {',
        'if (!this.pluginPrewarmSuspended) {\n    if (!this.pluginInterfaceWebSurfaceActive()) {\n    Stack() {') }),
    },
    {
      name: '旧锁死首分区：接口 WebUI 永远传首分区哨兵（chips 选择失效）',
      expect: /\[PRESET\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'if (this.pluginInterfaceSectionId.length === 0) { return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION; }\n      return this.pluginInterfaceSectionSelection();',
        'return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION;') }),
    },
    {
      name: '旧 Surface 不解析哨兵（直接拿 presetSection 当目标）',
      expect: /\[PRESET\]/,
      mutate: (d) => ({ surface: replaceOnce(d.surface,
        'const target: string = this.resolvedPresetSection();',
        'const target: string = this.presetSection;') }),
    },
    {
      name: '旧文档开始脚本泄漏 @first 哨兵到页面全局',
      expect: /\[PRESET\]/,
      mutate: (d) => ({ surface: replaceOnce(d.surface,
        'settingsPresetSection.length > 0 && settingsPresetSection !== DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION ?',
        'settingsPresetSection.length > 0 ?') }),
    },
    {
      name: '旧串行回退：接口 WebUI ↔ 插件分区切换递增 sharedProbeInstanceSerial',
      expect: /\[SERIAL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    this.sharedProbeHostKindActive = kind;\n    this.syncSharedSettingsProbePresence();',
        '    this.sharedProbeHostKindActive = kind;\n    this.sharedProbeInstanceSerial++;\n    this.syncSharedSettingsProbePresence();') }),
    },
    {
      name: '旧宿主种类回退：sharedProbeHostKind 恢复 interface 支',
      expect: /\[SERIAL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }",
        "    if (this.pluginInterfaceWebSurfaceActive()) { return 'interface'; }\n" +
        "    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }") }),
    },
    {
      name: '旧零第三方误挂：唯一 C 去掉 pluginCompatible 门禁',
      expect: /\[ZERO\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '      if (this.pluginCompatible) {\n      Column() {',
        '      if (true) {\n      Column() {') }),
    },
    {
      name: '旧暖池回退：唯一 C 去掉 poolParked',
      expect: /\[WARM\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        sharedProbeRefresh: this.sharedProbeRefreshToken,\n        poolParked: this.poolParkedNow(),\n        onDomainRegistry:',
        '        sharedProbeRefresh: this.sharedProbeRefreshToken,\n        onDomainRegistry:') }),
    },
    {
      name: '标题栏刷新越过原分区',
      expect: /\[LAYOUT\]/,
      mutate: d => ({ ...d, pane: replaceOnce(d.pane, 'this.pluginReloadRequest.substring(split + 1) === this.section', 'true') }),
    },
    {
      name: '旧 reload / chips 入口缺失：接口工具条不更新 reloadToken',
      expect: /\[R35\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '        .onClick((): void => { this.pluginReloadToken++; })\n    }\n    .width(\'100%\').alignItems(VerticalAlign.Center)',
        '        .onClick((): void => { })\n    }\n    .width(\'100%\').alignItems(VerticalAlign.Center)') }),
    },
    {
      name: '旧布局回退：接口 WebUI 支被 C 列调用时仍 layoutWeight 1（挤占 C / 双余宽）',
      expect: /\[LAYOUT\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.layoutWeight(this.pluginInterfaceWebSurfaceActive() ? 0 : 1)',
        '.layoutWeight(1)') }),
    },
    {
      name: '旧共享探针回退：serving 恢复接口支独立 true 早退',
      expect: /\[POLL\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '    // R36：插件接口 WebUI 支与插件分区共用同一常驻 C，在场判据统一为 C 是否已挂载且未被撤销。\n',
        '    if (this.pluginInterfaceWebSurfaceActive()) { return true; }\n') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = { pane: data.pane, surface: data.surface };
      mutated = { ...base, ...arm.mutate(base) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.pane !== data.pane || mutated.surface !== data.surface;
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
      console.error(`BASELINE FAIL settings-shared-host-r36：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL settings-shared-host-r36：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R36 方案 B 共享同一常驻 C（插件接口 WebUI ↔ 插件分区 0 冷启 / 0 reload；单宿主 / 哨兵 / serial / 暖池 / chips-reload / 零第三方）');
  }
}