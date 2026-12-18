#!/usr/bin/env node
/**
 * 门禁 R25-2（设置页第三方插件分区持久复用）：
 *
 * 背景（设置审计 20261218-r25-settings-plugin-performance-audit Top #1/#5/#6）：
 * · 第三方原版设置分区（`plugin-section:*`）原先住在 `build()` 的 if/else 分支里：
 *   切到原生分区即销毁整棵子树（连同 ArkWeb），再进就是新 WebViewController + 整份
 *   DSH WebUI 冷启；关闭设置重开同样重载；
 * · 导航行 key 混入 `domainIconSignature`：预检注册表到达时 key 变化，整行 ListItem
 *   连同图标槽被销毁重建（焦点 / 悬停 / 槽生命周期一起丢）；
 * · 预检面（1vp 整页 WebUI）与设置面板首帧 / 自举目录面 / 原版正文面同帧拉起。
 *
 * 本门禁要求 SettingsPane.ets：
 * 1. 持久复用（P0）：
 *    · 原版面不再由 `else if (pluginSectionIdOf(section).length > 0)` 分支渲染；
 *    · 常驻面固定挂在 `Flex` 内、位于 `if (this.bodyReady) { … }` 正文路由之外：
 *      `if (this.bodyReady && this.pluginSurfaceMounted) { this.pluginOriginalSection() }`；
 *    · `pluginSurfaceMounted` 是只进不退的惰性闩：首次进入任一 `plugin-section:*` 才置真
 *      （点击导航 / `onSectionChanged` / `onAppear` 三处都记），全文件不得置回 false；
 *    · 常驻面不因分区变化换 key / 重建：builder 内不得出现 `.key(`、按 section 的 `if`；
 *      `presetSection` 仍传 `this.pluginSectionIdOf(this.section)`（A↔B 走页内 select）。
 * 2. 隐藏态隔离（不能占布局 / 读屏 / Tab / 命中，也不能冻结已加载页）：
 *    · `.visibility(… ? Visibility.Visible : Visibility.None)`（不得用 Visibility.Hidden 占位）；
 *    · `hiddenProbeSurface: !this.pluginSectionActive()`（R24 同一机制：内部 ArkWeb
 *      focusable(false) / tabIndex(-1) / no-hide-descendants / hitTestBehavior(None)）；
 *    · 外层 Stack 同步 `hitTestBehavior(None)` 与 `accessibilityLevel('no-hide-descendants')`；
 *    · 禁止 `.enabled(`（R24 F1 真机先例：enabled(false) 会冻结 ArkWeb 文档加载与脚本）。
 * 3. 稳定导航行 key（P1）：
 *    · `desktopNavRowKey(id)` 只返回 `id`，`domainIconSignature` 不再存在；
 *    · rail / strip 两条导航都仍用 `desktopNavRowKey(…)` 生成 ForEach key。
 * 4. 预检面延后武装（P1 部分收敛，首帧不受影响）：
 *    · `DOMAIN_REGISTRY_ARM_DELAY_MS` 窗口内用 setTimeout 延后 `domainRegistryArmed`；
 *    · `settingsDomainRegistry()` 仅在 `domainRegistryArmed && url 非空` 时挂载；
 *    · onAppear / 可见性恢复 / 换宿主（面板出现过之后）排队；onDisAppear 清定时器；
 *    · 保留 R22-1 / R23-4 接线（refreshToken / active / onProbeSettled）。
 * 5. 保留既有路由：
 *    · 原生设置分区仍走 `options()`；插件接口仍走 `pluginInterfaceSection()`；
 *    · `settingsDomainRegistry()` 仍挂在根 Column。
 *
 * 运行时：用确定性模型对比旧/新策略在同一分区序列下的整页挂载次数（旧 3 次、新 1 次），
 * 仅作口径说明；真实结论由静态结构判据锚定。
 *
 * 用法：node tools/check-settings-runtime-r25.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

/** 跳过字符串 / 注释后找与 openIndex 处 `{` 配对的 `}` 下标（找不到返回 -1）。 */
function matchBrace(text, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const nl = text.indexOf('\n', i);
      if (nl < 0) return -1;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return -1;
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === quote) break;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * 旧/新策略的整页挂载次数模型（只数「新 WebViewController + 整份 DSH WebUI 冷启」）：
 * · old：只有停在 plugin-section:* 才挂原版面；离开即销毁，再进即重新挂载（整页加载）；
 *   插件 A↔B 原位 select，不重新挂载。
 * · new：首次进入任一 plugin-section:* 挂一次（惰性闩），面板生命周期内不再销毁/重建；
 *   之后 A↔B / A↔原生 只改 presetSection（原生段回落空串，回到插件分区会补一次页内 select）。
 */
export function simulateSurfaceLifecycle(mode, sequence) {
  let mounted = false;
  let mounts = 0;
  let selects = 0;
  let sent = '';
  for (const step of sequence) {
    const plugin = typeof step === 'string' && step.startsWith('plugin-section:');
    if (mode === 'old') {
      if (plugin) {
        if (!mounted) { mounted = true; mounts++; sent = step; }
        else if (sent !== step) { sent = step; selects++; }
      } else {
        mounted = false;
        sent = '';
      }
    } else {
      if (plugin) {
        if (!mounted) { mounted = true; mounts++; sent = step; }
        else if (sent !== step) { sent = step; selects++; }
      } else {
        // 隐藏不清毁：presetSection 回落到空串，只影响下一次进入插件分区时的页内 select。
        sent = '';
      }
    }
  }
  return { mounts, selects };
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');

  // ── 1. 持久复用：常驻面固定挂载、不再由 If 分支销毁 ──
  need(pane.length > 0, '✗ settings：读不到 SettingsPane.ets');
  need(!pane.includes('} else if (this.pluginSectionIdOf(this.section).length > 0) {'),
    '✗ 旧 If 销毁：原版面仍住在 else-if 分支（切原生分区会销毁整棵子树 / ArkWeb）');
  need(!pane.includes('this.pluginSectionIdOf(this.section).length > 0) {\n              this.pluginOriginalSection()'),
    '✗ 旧 If 销毁：原版面仍在分区条件分支里挂载');

  const build = slice(pane, 'build() {', ['\n  aboutToAppear()']);
  need(build !== undefined, '✗ settings：找不到 build()');
  const flexStart = build ? build.indexOf('Flex({ direction: this.settingsCompact') : -1;
  const flexBody = flexStart >= 0 ? build.slice(flexStart) : '';
  need(flexBody.length > 0, '✗ settings：找不到桌面 / 紧凑共用的正文 Flex');
  let flexEnd = flexBody.indexOf(".layoutWeight(1).width('100%')");
  const flex = flexEnd >= 0 ? flexBody.slice(0, flexEnd) : flexBody;

  if (flex.length > 0) {
    // 正文 if (this.bodyReady) { … } 的闭合位置：常驻面必须挂在这个块之外（同一 Flex 父级）。
    const bodyIf = flex.indexOf('if (this.bodyReady) {');
    const bodyBrace = bodyIf >= 0 ? flex.indexOf('{', bodyIf) : -1;
    const bodyEnd = bodyBrace >= 0 ? matchBrace(flex, bodyBrace) : -1;
    need(bodyIf >= 0 && bodyEnd > bodyBrace, '✗ settings：Flex 内找不到正文 if (this.bodyReady) { … } 路由');
    const bodyText = bodyEnd > bodyBrace ? flex.slice(bodyIf, bodyEnd + 1) : '';
    const afterBody = bodyEnd > 0 ? flex.slice(bodyEnd + 1) : '';
    need(bodyText.includes('if (this.section === DESKTOP_NATIVE_PLUGIN_SECTION) {') &&
      bodyText.includes('this.pluginInterfaceSection()'),
      '✗ settings：插件接口分区路由丢失（DESKTOP_NATIVE_PLUGIN_SECTION）');
    need(bodyText.includes('} else if (!this.pluginSectionActive()) {') && bodyText.includes('this.options()'),
      '✗ settings：原生设置分区不再走 options()（或仍按 pluginSectionIdOf 分支渲染原版面）');
    need(!bodyText.includes('this.pluginOriginalSection()'),
      '✗ 旧 If 销毁：pluginOriginalSection() 仍在正文条件分支内');
    need(/if\s*\(\s*this\.bodyReady\s*&&\s*this\.pluginSurfaceMounted\s*\)\s*\{\s*this\.pluginOriginalSection\(\)\s*\}/.test(afterBody),
      '✗ 常驻原版面未固定挂在正文路由之外的同一 Flex 父级（if (this.bodyReady && this.pluginSurfaceMounted)）');
    need(!/if\s*\(\s*this\.bodyReady\s*&&\s*this\.pluginSurfaceMounted\s*&&/.test(afterBody),
      '✗ 旧每次切原生重建：常驻面挂载条件混入分区 / 可见性（离开插件分区即卸载重建）');
  }

  // 惰性闩：只置真、不复位。
  need(pane.includes('@State private pluginSurfaceMounted: boolean = false;'),
    '✗ 持久复用：缺少惰性闩 @State private pluginSurfaceMounted: boolean = false（默认应不挂载）');
  need(!/this\.pluginSurfaceMounted\s*=\s*false/.test(pane),
    '✗ 旧每次切原生重建：pluginSurfaceMounted 被置回 false（离开原生分区即销毁）');
  const noteFn = slice(pane, 'private notePluginSectionSelected(sectionId: string): void {', ['\n  /**']);
  need(noteFn !== undefined && noteFn.includes('this.pluginSectionIdOf(sectionId).length === 0') &&
    noteFn.includes('this.pluginSurfaceMounted = true;') && !noteFn.includes('= false'),
    '✗ 持久复用：notePluginSectionSelected 未按 plugin-section:* 惰性置真（或会被复位）');
  const activeFn = slice(pane, 'private pluginSectionActive(): boolean {', ['\n  /**']);
  need(activeFn !== undefined && activeFn.includes('return this.pluginSectionIdOf(this.section).length > 0;') &&
    !activeFn.includes('pluginInterfaceWebSurfaceActive'),
    '✗ settings：pluginSectionActive() 口径必须与 plugin-section:* 前缀一致（不得混入接口 WebUI 支）');
  const originalActiveFn = slice(pane, 'private pluginOriginalSurfaceActive(): boolean {', ['\n  /**']);
  need(originalActiveFn !== undefined &&
    originalActiveFn.includes('return this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive();'),
    '✗ R36：插件原始正文面判据必须 = pluginSectionActive() || pluginInterfaceWebSurfaceActive()');

  // 三处进入点都要记惰性闩（点击早于宿主回写、onSectionChanged 兜底、onAppear 覆盖首屏直达）。
  const navCell = slice(pane, 'private desktopNavCell(', ['\n  @Builder']);
  need(navCell !== undefined && /this\.notePluginSectionSelected\(id\);\s*this\.onSelectSection\(id\);/.test(navCell),
    '✗ 持久复用：点击第三方分区导航未先置惰性闩（首次进入会闪空帧 / 迟挂）');
  const requestFn = slice(pane, 'private requestDomainRefresh(): void {', ['private cancelDomainRefresh(): void {']);
  const hiddenGuard = requestFn !== undefined ? requestFn.indexOf('if (!this.domainPanelVisible && this.domainPanelEverVisible) { return; }') : -1;
  need(requestFn !== undefined && requestFn.includes('this.notePluginSectionSelected(this.section);') &&
    hiddenGuard >= 0 && requestFn.indexOf('this.notePluginSectionSelected(this.section);') < hiddenGuard,
    '✗ 持久复用：分区切换（onSectionChanged → requestDomainRefresh）未在隐藏早退前同步常驻面惰性闩');
  const sectionFn = slice(pane, 'private onSectionChanged(): void {', ['/** 可见性变化']);
  need(sectionFn !== undefined && sectionFn.includes('this.requestDomainRefresh();'),
    '✗ 持久复用：onSectionChanged 丢预检刷新');
  const onAppearPart = slice(pane, '.onAppear((): void => {', ['})\n      .onDisAppear']);
  need(onAppearPart !== undefined && onAppearPart.includes('this.notePluginSectionSelected(this.section);'),
    '✗ 持久复用：onAppear 未处理首屏直达第三方分区（惰性闩漏置）');

  // ── 2. 常驻面 builder：不换 key、不按分区重建；隐藏态隔离且不冻结 ──
  const surface = slice(pane, 'private pluginOriginalSection() {', ['\n  @Builder\n  private pluginInterfaceSection()']);
  need(surface !== undefined, '✗ settings：找不到 pluginOriginalSection()');
  if (surface !== undefined) {
    need(surface.includes('DesktopNativePluginSurface({') &&
      surface.includes('presetSection: this.pluginOriginalPresetSection(),'),
      '✗ settings：常驻面未传 presetSection（插件 A↔B 无法原位 select）');
    need(surface.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),'),
      '✗ 隐藏仍可聚焦：隐藏态未用 hiddenProbeSurface 摘掉内部 ArkWeb 的焦点 / Tab / 读屏 / 命中');
    need(surface.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)'),
      '✗ 隐藏仍占布局：隐藏态必须 Visibility.None（Visibility.Hidden 仍占位）');
    need(!surface.includes('Visibility.Hidden'),
      '✗ 隐藏仍占布局：常驻面不得用 Visibility.Hidden 隐藏（仍参与布局挤原生分区）');
    need(surface.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)'),
      '✗ 隐藏仍可命中：外层容器隐藏态未落 hitTestBehavior(None)');
    need(surface.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')"),
      '✗ 隐藏仍可读屏：外层容器隐藏态未落 no-hide-descendants');
    need(!/\.enabled\s*\(/.test(surface),
      '✗ 隐藏冻结 ArkWeb：常驻面不得用 .enabled(false) 隐藏（R24 F1：会冻结文档加载与脚本）');
    need(!surface.includes('.key('),
      '✗ 切分区换 key 重建：常驻面不得随 section 换 key');
    need(!/if\s*\(\s*this\.(section|pluginSectionActive)/.test(surface),
      '✗ 旧 If 销毁：常驻面 builder 内不得按分区条件渲染');
    need(!surface.includes('onSections'),
      '✗ 目录写者回退：设置壳常驻面只读，不得写回目录（onSections）');
  }

  // ── 3. 稳定导航行 key（P1 / R32-2 host 作用域 + 行类别）──
  const navRowKey = slice(pane, 'private desktopNavRowKey(id: string): string {', ['\n  }']);
  need(navRowKey !== undefined && navRowKey.includes('this.desktopNavHostScope()') &&
    navRowKey.includes('this.desktopNavRowKind(id)') && /return\s+id\s*;/.test(navRowKey) === false &&
    !/domainIcon|iconSignature|domainIconReadyIds|domainRegistrations/.test(navRowKey),
    '✗ 旧导航行抖动：desktopNavRowKey 未保持 host 作用域稳定 key（或混入图标槽 / 注册表签名）');
  need(!/private\s+domainIconSignature\s*\(/.test(pane),
    '✗ 旧导航行抖动：domainIconSignature 仍存在（行 key 会随预检到达变化）');
  const keyUses = (pane.match(/this\.desktopNavRowKey\(descriptor\.id\)/g) ?? []).length;
  const pluginKeyUses = (pane.match(/this\.desktopNavRowKey\(PLUGIN_SECTION_ID_PREFIX \+ row\.id\)/g) ?? []).length;
  need(keyUses >= 2 && pluginKeyUses >= 2,
    '✗ 旧导航行抖动：rail / strip（含第三方目录行）未全部改用稳定 desktopNavRowKey');
  need(pane.includes('if (this.domainIconRegistered(id)) {') &&
    pane.includes("domainSlot: 'settings.section.icon'"),
    '✗ 导航行图标槽不再由注册条件分支自增删（稳定 key 依赖它原地切换）');

  // ── 4. 预检面延后武装（首帧不受影响）──
  const delayMatch = pane.match(/const DOMAIN_REGISTRY_ARM_DELAY_MS: number = (\d+);/);
  need(delayMatch !== null, '✗ 预检并发：缺少 DOMAIN_REGISTRY_ARM_DELAY_MS 延后窗口');
  if (delayMatch !== null) {
    const delay = Number(delayMatch[1]);
    need(delay >= 200 && delay <= 2000, '✗ 预检并发：延后窗口应在 200–2000ms（过短压首帧 / 过长拖图标）');
  }
  need(pane.includes('@State private domainRegistryArmed: boolean = false;') &&
    pane.includes('private domainRegistryArmTimer: number = -1;'),
    '✗ 预检并发：缺少预检面延后武装状态 / 定时器字段');
  const registryBuilder = slice(pane, 'private settingsDomainRegistry() {', ['\n  private domainChromeRowVisible(): boolean {']);
  need(registryBuilder !== undefined &&
    registryBuilder.includes('if (this.domainRegistryArmed && this.desktopPluginSurfaceUrl.length > 0) {'),
    '✗ 预检并发：预检面仍在首帧无条件挂载（未按 domainRegistryArmed 延后）');
  need(registryBuilder !== undefined &&
    registryBuilder.includes('refreshToken: this.domainRefreshToken,') &&
    registryBuilder.includes('active: this.domainPanelVisible,') &&
    registryBuilder.includes('onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]): void => {') &&
    registryBuilder.includes('this.onDomainProbeSettled(ok, rows);'),
    '✗ R22-1/R23-4 回退：预检面 refreshToken / active / onProbeSettled 接线丢失');
  const armFn = slice(pane, 'private scheduleDomainRegistryArm(): void {', ['\n  /** 面板销毁']);
  need(armFn !== undefined && armFn.includes('setTimeout((): void => {') &&
    armFn.includes('DOMAIN_REGISTRY_ARM_DELAY_MS') &&
    armFn.includes('this.domainRegistryArmTimer = -1;') &&
    armFn.includes('this.domainRegistryArmed = true;') &&
    armFn.includes('this.desktopPluginSurfaceUrl.length === 0'),
    '✗ 预检并发：scheduleDomainRegistryArm 未用延后定时器武装（或空链接仍挂载）');
  const cancelArm = slice(pane, 'private cancelDomainRegistryArm(): void {', ['\n  /** 当前是否停在']);
  need(cancelArm !== undefined && cancelArm.includes('clearTimeout(this.domainRegistryArmTimer);') &&
    cancelArm.includes('this.domainRegistryArmTimer = -1;'),
    '✗ 预检并发：cancelDomainRegistryArm 未清定时器（面板销毁后仍会武装）');
  need(onAppearPart !== undefined && onAppearPart.includes('this.scheduleDomainRegistryArm();'),
    '✗ 预检并发：onAppear 未排队延后武装预检面');
  const onDisappear = slice(pane, '.onDisAppear((): void => {', ['})\n      .onVisibleAreaChange']);
  need(onDisappear !== undefined && onDisappear.includes('this.cancelDomainRefresh();') &&
    onDisappear.includes('this.cancelDomainRegistryArm();'),
    '✗ 预检并发：onDisAppear 未清延后武装定时器');
  const visFn = slice(pane, 'private onDomainPanelVisibility(visible: boolean): void {', ['/** 注册表内容签名 */']);
  need(visFn !== undefined && visFn.includes('this.scheduleDomainRegistryArm();'),
    '✗ 预检并发：隐藏期间被取消的预检面在恢复可见时未重新排队');
  const urlFn = slice(pane, 'private onPluginSurfaceUrlChanged(): void {', ['\n  private onCatalogChanged(): void {']);
  need(urlFn !== undefined && urlFn.includes('this.domainGate.reset();') &&
    urlFn.includes('if (this.domainPaneAppeared) { this.scheduleDomainRegistryArm(); }'),
    '✗ 预检并发：面板出现过之后换宿主链接未重新排队延后武装');

  // ── 5. 根构建 / 既有接线保留 ──
  need(/build\s*\(\s*\)\s*\{\s*Column\s*\(\s*\)\s*\{/.test(pane),
    '✗ settings：build 根 Column 结构被改（回归）');
  need(pane.includes('this.desktopNavigation()') && pane.includes('this.settingsDomainRegistry()'),
    '✗ settings：导航或预检面根挂载丢失');
  need(pane.includes('aboutToDisappear(): void {\n    this.cancelDomainRefresh();\n  }') &&
    pane.includes('@Prop @Watch(\'onSectionChanged\') section: string = \'settings.general\';'),
    '✗ settings：既有分区 / 销毁生命周期回退');

  // 运行时：模型口径 —— 同一面板生命周期内 A→原生→A→B→原生→B→A。
  const seq = ['plugin-section:A', 'settings.general', 'plugin-section:A', 'plugin-section:B',
    'settings.other', 'plugin-section:B', 'plugin-section:A'];
  const oldRun = simulateSurfaceLifecycle('old', seq);
  const newRun = simulateSurfaceLifecycle('new', seq);
  need(oldRun.mounts === 3, `✗ 模型：旧 If 分支口径应为 3 次整页挂载，实际 ${oldRun.mounts}`);
  need(newRun.mounts === 1, `✗ 模型：新常驻面口径应为 1 次整页挂载，实际 ${newRun.mounts}`);
  need(newRun.mounts < oldRun.mounts, '✗ 模型：新策略未减少整页挂载次数');

  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutatePane(texts, mutator) {
  const next = { ...texts };
  const before = next[FILES.settings];
  const after = mutator(before);
  if (after === undefined || after === before) return undefined;
  next[FILES.settings] = after;
  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  const evidenceSeq = ['plugin-section:A', 'settings.general', 'plugin-section:A', 'plugin-section:B',
    'settings.other', 'plugin-section:B', 'plugin-section:A'];
  const oldRun = simulateSurfaceLifecycle('old', evidenceSeq);
  const newRun = simulateSurfaceLifecycle('new', evidenceSeq);
  console.log('PASS settings-runtime-r25（第三方设置分区常驻复用：旧 If 销毁已撤、隐藏不占位/不聚焦/不冻结、'
    + '导航行稳定 key、预检面首帧后延后武装）');
  console.log(`  模型口径（A→原生→A→B→原生→B→A）：旧整页挂载 ${oldRun.mounts} 次 / 新 ${newRun.mounts} 次；`
    + `页内 select 旧 ${oldRun.selects} 次 / 新 ${newRun.selects} 次`);

  if (process.argv.includes('--self-test')) {
    const S = FILES.settings;
    const mutations = [
      ['旧 If 销毁：原版面放回 else-if 分支（去掉常驻兄弟）', (pane) => {
        const bodyPart = `            } else if (!this.pluginSectionActive()) {
              this.options()
            }
          }
          // R25-2：第三方原版设置分区正文不再住在 if/else 分支里（过去切到原生分区即销毁，
          // 再进任一插件分区就是新 WebViewController + 整份 DSH WebUI 冷启）。
          // 这里固定挂在同一个 Flex 父级：\`pluginSurfaceMounted\` 是只进不退的惰性闩
          // （首次进入任一 plugin-section:* 才为真），分区 A↔B / A↔原生只改 presetSection
          // 与显隐，不换 key、不换实例；隐藏时 Visibility.None 不占布局，Flex 跳过不排。
          if (this.bodyReady && this.pluginSurfaceMounted) {
            this.pluginOriginalSection()
          }`;
        if (!pane.includes(bodyPart)) return undefined;
        return pane.replace(bodyPart, `            } else if (this.pluginSectionIdOf(this.section).length > 0) {
              this.pluginOriginalSection()
            } else {
              this.options()
            }
          }`);
      }, /If 销毁|else-if|旧/],
      ['旧每次切原生重建：常驻面挂载条件混入 pluginSectionActive（离开即卸载）', (pane) =>
        pane.replace('if (this.bodyReady && this.pluginSurfaceMounted) {',
          'if (this.bodyReady && this.pluginSurfaceMounted && this.pluginSectionActive()) {'),
        /旧每次切原生重建|卸载|条件混入/],
      ['旧每次切原生重建：离开分区把惰性闩复位', (pane) =>
        pane.replace('    if (this.pluginSectionIdOf(sectionId).length === 0) { return; }',
          '    if (this.pluginSectionIdOf(sectionId).length === 0) { this.pluginSurfaceMounted = false; return; }'),
        /复位|旧每次切原生重建/],
      ['旧导航行抖动：行 key 混入 domainIconSignature', (pane) => {
        const stable = "private desktopNavRowKey(id: string): string {\n    return this.desktopNavHostScope() + '\\u0000' + this.desktopNavRowKind(id) + '\\u0000' + id;\n  }";
        if (!pane.includes(stable)) return undefined;
        return pane.replace(stable,
          "private desktopNavRowKey(id: string): string {\n    return id + '|' + this.domainIconSignature(id);\n  }");
      }, /导航行抖动/],
      ['隐藏仍可聚焦：去掉 hiddenProbeSurface 闸门', (pane) =>
        pane.replace('        hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),\n', ''),
        /隐藏仍可聚焦|hiddenProbeSurface/],
      ['隐藏仍占布局：Visibility.None 改 Visibility.Hidden', (pane) =>
        pane.replace('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)',
          '.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.Hidden)'),
        /占布局|Hidden/],
      ['隐藏冻结 ArkWeb：加 .enabled(false)', (pane) =>
        pane.replace(".visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)",
          ".visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None).enabled(false)"),
        /enabled|冻结/],
      ['隐藏仍可读屏：去掉外层 no-hide-descendants', (pane) =>
        pane.replace("\n    .accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')", ''),
        /读屏|accessibilityLevel/],
      ['不再惰性：pluginSurfaceMounted 默认 true（打开设置即挂整页）', (pane) =>
        pane.replace('@State private pluginSurfaceMounted: boolean = false;',
          '@State private pluginSurfaceMounted: boolean = true;'),
        /惰性|默认/],
      ['切分区换 key 重建：常驻面挂 .key(this.section)', (pane) =>
        pane.replace("      }).width('100%').height('100%')",
          "      }).width('100%').height('100%').key(this.section)"),
        /换 key|\.key\(/],
      ['预检首帧同帧并发：去掉 domainRegistryArmed 闸门', (pane) =>
        pane.replace('if (this.domainRegistryArmed && this.desktopPluginSurfaceUrl.length > 0) {',
          'if (this.desktopPluginSurfaceUrl.length > 0) {'),
        /预检并发|首帧|domainRegistryArmed/],
    ];
    let failed = 0;
    for (const [name, mutator, pattern] of mutations) {
      const mutated = mutatePane(texts, mutator);
      if (mutated === undefined) {
        failed++;
        console.error(`✗ self-test 变异锚点未命中：${name}`);
        continue;
      }
      const found = judge(mutated);
      if (!found.some((line) => pattern.test(line))) {
        failed++;
        console.error(`✗ self-test 未判红：${name}`);
      }
    }
    if (failed > 0) process.exit(1);
    console.log(`PASS self-test（${mutations.length} 个旧实现 / 回退变异全部判红）`);
  }
}