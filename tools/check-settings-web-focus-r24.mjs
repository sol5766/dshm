#!/usr/bin/env node
/**
 * 门禁 R24-3（设置域逐槽 ArkWeb 的焦点 / Tab 序 / 读屏态 —— R23 keyboard audit #8）：
 *
 * 背景：`DesktopSettingsDomainSlot` 逐槽宿主此前只控制 opacity / hitTestBehavior，ArkWeb
 * 无 focusable / enabled / tabIndex / accessibilityLevel 状态门控：
 *   · 加载 / 空态期间 1vp 透明 Web 仍在 Tab 序，键盘焦点会停到不可见 Web；
 *   · `interactive:false` 的展示槽（settings.header）与嵌在导航 Button 内的图标槽
 *     （settings.section.icon）就绪后仍暴露为嵌套焦点停靠 / 读屏节点；
 *   · 面板隐藏（active=false）或被滚出视口（onVisibleAreaChange false）时焦点仍可进入。
 *
 * 本门禁要求：
 * 1. DesktopSettingsDomainSlot.ets（DesktopSettingsDomainSlot）
 *    · `slotInteractiveReady()` = alive && webMounted && interactive && active && slotVisible &&
 *      READY && contentHeight > 0；
 *    · Web `.focusable(this.webFocusable())` / `.tabIndex(this.webTabIndex())` /
 *      `.accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')` 全部按该状态同步
 *      （加载 / 空 / 失败 / 非交互 / 隐藏退出 Tab 与读屏；真实交互槽就绪后恢复）；
 *    · `.enabled(this.webEnabled())` 只在失败 / 卸载后关闭：真机经验 ArkWeb enabled(false) 会冻结
 *      文档加载与脚本执行（DesktopNativePluginSurface.ets:7796-7799），loading / 探针 / 非交互槽
 *      不得禁用，避免阻断高度测量、activeSection 同步与域轮询；
 *    · 槽根 Column 的 accessibilityLevel / hitTestBehavior 与同一状态同步；
 *    · `slotVisible` 为 @State（隐藏 / 恢复时属性可重算），保留 R23-4 三闸门轮询、
 *      R22-1 / R23-14 预检、loading/error 提示与重试语义；
 *    · 不阻断真实域事件、写入、高度测量、预检：保留 width/height(webHeight) / key / 文档开始注入 /
 *      onPageEnd startPolling / 快照轮询与回执链。
 * 2. SettingsPane.ets
 *    · `settings.header` 与 `settings.section.icon` 槽继续 interactive:false；
 *    · 导航图标槽外层 Stack 同步 `.focusable(false)` + `accessibilityLevel('no-hide-descendants')`，
 *      不再作为 Button 内独立焦点 / 读屏节点；
 *    · 所有挂载点继续传 `active: this.domainPanelVisible`；图标兜底与注册判断保留。
 * 3. 运行时（node:vm）：实例化槽验证 loading/ready/empty/error、interactive、active、隐藏
 *    各状态下的 focusable / accessible / tabIndex / enabled / hitTest 实际取值。
 *
 * 用法：
 *   node tools/check-settings-web-focus-r24.mjs
 *   node tools/check-settings-web-focus-r24.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  domain: 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets',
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

function judgeStatic(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const domain = (t.domain ?? '').replace(/\r\n/g, '\n');
  const settings = (t.settings ?? '').replace(/\r\n/g, '\n');
  need(domain.length > 0, '✗ 缺少 DesktopSettingsDomainSlot.ets');
  need(settings.length > 0, '✗ 缺少 SettingsPane.ets');

  const slotStart = domain.indexOf('export struct DesktopSettingsDomainSlot ');
  const probeStart = domain.indexOf('@Component\nstruct DesktopSettingsDomainForegroundProbe');
  const registryStart = domain.indexOf('export struct DesktopSettingsDomainRegistry ');
  need(slotStart >= 0, '✗ domain：找不到 DesktopSettingsDomainSlot');
  need(probeStart > slotStart, '✗ domain：找不到前景探针（结构被改动）');
  need(registryStart > probeStart, '✗ domain：找不到 DesktopSettingsDomainRegistry');
  if (slotStart < 0 || probeStart <= slotStart || registryStart <= probeStart) return problems;
  const slot = domain.slice(slotStart, probeStart);
  const registry = domain.slice(registryStart);

  // ── 1. 状态判据 ──
  need(slot.includes('@State private slotVisible: boolean = true;'),
    '✗ domain：slotVisible 需为 @State（隐藏 / 恢复时焦点与读屏态才能随可见性重算）');
  const ready = slice(slot, 'private slotInteractiveReady(): boolean {', ['\n  }']);
  need(ready !== undefined, '✗ domain：缺少 slotInteractiveReady() 可交互就绪判据');
  if (ready !== undefined) {
    for (const token of ['this.alive', 'this.webMounted()', 'this.interactive', 'this.active',
      'this.slotVisible', 'this.slotState === STATE_READY', 'this.contentHeight > 0']) {
      need(ready.includes(token), `✗ domain：slotInteractiveReady 缺少条件 ${token}（旧无状态控制）`);
    }
  }
  const focusFn = slice(slot, 'private webFocusable(): boolean {', ['\n  }']);
  need(focusFn !== undefined && /return this\.slotInteractiveReady\(\);/.test(focusFn),
    '✗ domain：webFocusable() 未委托 slotInteractiveReady()');
  const accessibleFn = slice(slot, 'private webAccessible(): boolean {', ['\n  }']);
  need(accessibleFn !== undefined && /return this\.slotInteractiveReady\(\);/.test(accessibleFn),
    '✗ domain：webAccessible() 未委托 slotInteractiveReady()');
  const enabledFn = slice(slot, 'private webEnabled(): boolean {', ['\n  }']);
  need(enabledFn !== undefined && enabledFn.includes('return this.alive && this.slotState !== STATE_FAILED;'),
    '✗ domain：webEnabled() 必须只在失败 / 卸载后关闭（不得在 loading / 探针 / interactive:false 禁用冻结 ArkWeb）');
  if (enabledFn !== undefined) {
    need(!enabledFn.includes('slotInteractiveReady') && !enabledFn.includes('this.interactive') &&
      !enabledFn.includes('this.contentHeight') && !enabledFn.includes('this.slotVisible'),
      '✗ domain：webEnabled() 不得跟随交互 / 高度 / 可见性禁用（真机会冻结文档加载与脚本，卡死高度测量）');
  }
  const tabFn = slice(slot, 'private webTabIndex(): number {', ['\n  }']);
  need(tabFn !== undefined && /return this\.webFocusable\(\) \? 0 : -1;/.test(tabFn),
    '✗ domain：webTabIndex() 未按 webFocusable() 静默出 Tab 序');
  const hitFn = slice(slot, 'private webHitTest(): HitTestMode {', ['\n  }']);
  need(hitFn !== undefined && hitFn.includes('if (!this.slotInteractiveReady())') &&
    hitFn.includes('return HitTestMode.Default;'),
    '✗ domain：webHitTest() 未与非交互 / 隐藏态同步');

  // ── 2. Web 属性链 ──
  const web = slice(slot, "Web({ src: 'about:blank', controller: this.controller, incognitoMode: !this.shareStorage })",
    ['\n  build() {']);
  need(web !== undefined, '✗ domain：找不到单槽 ArkWeb');
  if (web !== undefined) {
    need(web.includes('.focusable(this.webFocusable())'),
      '✗ domain：单槽 Web 未同步 focusable（旧仅 opacity/hitTest，ArkWeb 默认可聚焦）');
    need(web.includes('.enabled(this.webEnabled())'),
      '✗ domain：单槽 Web 未同步 enabled 状态门控');
    need(web.includes('.tabIndex(this.webTabIndex())'),
      '✗ domain：单槽 Web 未从 Tab 序列排除（缺状态化 tabIndex）');
    need(web.includes(".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')"),
      '✗ domain：单槽 Web 未同步无障碍态（旧无状态控制，加载 / 非交互槽仍暴露）');
    need(!/\.focusable\(\s*true\s*\)/.test(web) && !/\.accessibilityLevel\(\s*'auto'\s*\)/.test(web),
      '✗ domain：单槽 Web 焦点 / 读屏被写死为常开（旧可聚焦）');
    need(!/\.focusable\(\s*this\.hasVisibleContent\(\)\s*\)/.test(web),
      '✗ domain：focusable 不得只看内容高度而忽略 interactive / active / 可见性');
    // 不阻断真实域事件 / 高度测量 / 预检
    need(web.includes('.width(\'100%\').height(this.webHeight())') && web.includes(".key('desktopSettingsDomainWeb-'"),
      '✗ domain：单槽 Web 尺寸 / key 被改动（可能阻断高度测量或重复重建）');
    need(web.includes('.runJavaScriptOnDocumentStart(this.startScripts())') &&
      web.includes('.onPageEnd((event: OnPageEndEvent): void => {') &&
      web.includes('this.startPolling();') && web.includes('.onErrorReceive(') &&
      web.includes('.onHttpErrorReceive(') && web.includes('this.fail();'),
      '✗ domain：单槽加载 / 脚本注入 / 失败重试链路被破坏');
    need(web.includes('.darkMode(WebDarkMode.Auto)') && web.includes('.javaScriptAccess(true)') &&
      web.includes('.domStorageAccess(true)'),
      '✗ domain：单槽安全 / 域脚本配置回退');
  }

  // ── 3. 槽根 + R23-4 轮询闸门保留 ──
  const build = slot.slice(slot.indexOf('build() {'));
  need(build.includes(".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')"),
    '✗ domain：槽根无障碍态未按同一状态门控（旧仅按 READY+高度暴露，interactive:false 仍暴露）');
  need(!build.includes(".accessibilityLevel(this.slotState === STATE_READY && this.contentHeight > 0"),
    '✗ domain：槽根仍使用旧无状态 accessibilityLevel 表达式');
  need(build.includes('.hitTestBehavior(this.webHitTest())') && build.includes('.opacity(this.webOpacity())'),
    '✗ domain：槽根显隐 / 命中链被改动');
  need(build.includes('.onVisibleAreaChange([0.0, 1.0]') && build.includes('this.onSlotVisibilityChanged(isVisible)'),
    '✗ domain：R23-4 槽根可见性监听回退');
  need(build.includes('DesktopSettingsDomainForegroundProbe({') &&
    build.includes('this.onHostForegroundChanged(foreground)'),
    '✗ domain：R23-4 前景探针回退');
  need(slot.includes("@Prop @Watch('onHostActiveChanged') active: boolean = true;") &&
    slot.includes('return this.alive && this.slotVisible && this.active && this.foreground;'),
    '✗ domain：R23-4 三闸门轮询（可见 + active + 前台）回退');
  need(slot.includes('private slotEverVisible: boolean = false;') &&
    slot.includes('!this.slotEverVisible && (this.slotState !== STATE_READY || this.containerHeight() <= 0)'),
    '✗ domain：R23-4 首帧 / 0 高瞬时 false 保护回退');
  need(slot.includes('private pauseSlotPolling(): void {') &&
    !slice(slot, 'private pauseSlotPolling(): void {', ['\n  }']).includes("this.acceptedRaw = ''"),
    '✗ domain：R23-4 暂停保留去重缓存语义回退');

  // ── 4. R22-1 / R23-14 预检留痕（不阻断预检） ──
  need(domain.includes('export class DesktopDomainRefreshGate') &&
    settings.includes('DesktopDomainRefreshGate'),
    '✗ domain：R23-14 按需刷新闸门缺失');
  need(registry.includes("@Prop @Watch('onRefreshRequested') refreshToken: number = 0;") &&
    registry.includes("@Prop @Watch('onActiveChanged') active: boolean = true;") &&
    registry.includes('private confirmedRows: DesktopSettingsDomainRegistration[] | undefined = undefined;') &&
    registry.includes('onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]) => void'),
    '✗ domain：R22-1 / R23-14 预检信号或收口回执回退');
  need(registry.includes('.focusable(false)') &&
    registry.includes(".accessibilityLevel('no-hide-descendants')"),
    '✗ domain：预检面焦点 / 读屏隔离回退');

  // ── 5. SettingsPane：装饰槽外层与挂载点 ──
  const chunks = settings.split('DesktopSettingsDomainSlot({');
  const slotCalls = chunks.length - 1;
  need(slotCalls > 0, '✗ settings：找不到 DesktopSettingsDomainSlot 挂载点');
  let wired = 0;
  for (let i = 1; i < chunks.length; i++) {
    if (chunks[i].slice(0, 260).includes('active: this.domainPanelVisible,')) wired++;
  }
  need(wired === slotCalls, `✗ settings：${slotCalls} 个槽挂载点未全部传 active（实际 ${wired}）`);
  need(/domainSlot: 'settings\.header', slotHeight: 32, interactive: false/.test(settings),
    '✗ settings：settings.header 展示槽必须保持 interactive:false（否则仍占 Tab / 读屏）');
  need(/domainSlot: 'settings\.section\.icon'[\s\S]{0,260}?slotWidth: 16, slotHeight: 16, interactive: false/.test(settings),
    '✗ settings：settings.section.icon 图标槽必须保持 interactive:false');
  need((settings.match(/domainSlot:\s*'settings\.section\.icon'/g) ?? []).length === 1,
    '✗ settings：settings.section.icon 应恰好 1 处（desktopNavCell 内）');
  // 图标槽外层 Stack 装饰容器隔离
  const iconSlot = slice(settings, "domainSlot: 'settings.section.icon'", ['\n        } else {']);
  need(iconSlot !== undefined, '✗ settings：找不到 desktopNavCell 图标槽挂载块');
  if (iconSlot !== undefined) {
    need(iconSlot.includes('.hitTestBehavior(HitTestMode.None)') &&
      iconSlot.includes('.focusable(false)') &&
      iconSlot.includes(".accessibilityLevel('no-hide-descendants')"),
      '✗ settings：导航图标槽外层 Stack 未声明不可聚焦 / 不进读屏（Button 内嵌套停靠）');
    need(iconSlot.includes('onSlotVisible: (visible: boolean): void => { this.onDomainIconVisible(id, visible); }') &&
      iconSlot.includes('activeSection: desktopDomainSectionId(this.section)'),
      '✗ settings：图标槽可见性回执 / activeSection 接线回退');
  }
  need(settings.includes('private domainIconRegistered(id: string): boolean {') &&
    settings.includes('private domainIconReady(id: string): boolean {'),
    '✗ settings：图标槽注册 / 就绪兜底判据回退');

  return problems;
}

/** 运行时：实例化 DesktopSettingsDomainSlot，验证各状态下焦点 / 读屏 / Tab / enabled / 命中取值。 */
function judgeRuntime(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (t.domain ?? '').replace(/\r\n/g, '\n');
  const start = source.indexOf('export struct DesktopSettingsDomainSlot ');
  const end = source.indexOf('\n  @Builder', start);
  if (start < 0 || end <= start) return ['✗ 运行时：找不到 DesktopSettingsDomainSlot 主体'];
  const consts = (source.slice(0, start).match(/^const\s+[A-Za-z_$][\w$]*\s*(?::[^=\n]+)?=\s*[^;\n]+;/gm) ?? []).join('\n');
  const body = source.slice(start, end).replace('export struct', 'class')
    .replace(/@(State|Prop|Watch\('[^']+'\))\s+/g, '');
  const sandbox = {
    Date: { now: () => 10000 },
    webview: { WebviewController: class {} },
    HitTestMode: { None: 'none', Default: 'default', Transparent: 'transparent' },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    parseDomainSnapshot: () => undefined,
    parseDomainRegistrySnapshot: () => undefined,
  };
  let host;
  try {
    const script = stripTypeScriptTypes(consts + '\n' + body + '\n}\nnew DesktopSettingsDomainSlot()');
    host = runInNewContext(script, sandbox);
  } catch (error) {
    return ['✗ 运行时：无法实例化 DesktopSettingsDomainSlot：' + error.message];
  }
  if (!host || typeof host !== 'object') return ['✗ 运行时：沙箱未返回槽实例'];
  host.registered = true;
  host.domainSlot = 'settings.trigger';
  host.launchUrl = 'https://unit.invalid/';
  host.active = true;
  host.alive = true;
  host.slotVisible = true;
  host.slotEverVisible = true;
  host.interactive = true;
  host.controller = { runJavaScript: () => Promise.resolve('') };

  const state = () => ({
    focus: host.webFocusable(),
    accessible: host.webAccessible(),
    tab: host.webTabIndex(),
    enabled: host.webEnabled(),
    hit: host.webHitTest(),
  });
  const expect = (label, actual, key, want) => {
    if (actual[key] !== want) {
      problems.push(`✗ 运行时：${label} 时 ${key} 应为 ${String(want)}（实际 ${String(actual[key])}）`);
    }
  };

  // loading：1vp 探针不可聚焦 / 不读屏 / 跳过 Tab，但 enabled 必须保持 true（避免冻结加载）
  host.slotState = 'loading';
  host.contentHeight = 0;
  let s = state();
  expect('loading', s, 'focus', false);
  expect('loading', s, 'accessible', false);
  expect('loading', s, 'tab', -1);
  expect('loading', s, 'enabled', true);
  expect('loading', s, 'hit', 'none');

  // READY 非空 + interactive + active + 可见：真实交互槽恢复可聚焦 / 可读 / 占 Tab 0
  host.slotState = 'ready';
  host.contentHeight = 12;
  s = state();
  expect('ready', s, 'focus', true);
  expect('ready', s, 'accessible', true);
  expect('ready', s, 'tab', 0);
  expect('ready', s, 'enabled', true);
  expect('ready', s, 'hit', 'default');

  // READY 空态：收为 0，高 0 不占 Tab / 读屏
  host.contentHeight = 0;
  s = state();
  expect('READY 空态', s, 'focus', false);
  expect('READY 空态', s, 'accessible', false);
  expect('READY 空态', s, 'tab', -1);
  expect('READY 空态', s, 'hit', 'none');

  // interactive:false（header / 图标展示槽）：即使 READY 非空也不占 Tab / 读屏
  host.contentHeight = 12;
  host.interactive = false;
  s = state();
  expect('interactive:false', s, 'focus', false);
  expect('interactive:false', s, 'accessible', false);
  expect('interactive:false', s, 'tab', -1);
  expect('interactive:false', s, 'enabled', true);
  expect('interactive:false', s, 'hit', 'none');
  host.interactive = true;

  // 宿主 active=false（设置面板隐藏 / 模态遮挡）：退出 Tab / 读屏，但不冻结 Web
  host.active = false;
  s = state();
  expect('active=false', s, 'focus', false);
  expect('active=false', s, 'accessible', false);
  expect('active=false', s, 'tab', -1);
  expect('active=false', s, 'enabled', true);
  expect('active=false', s, 'hit', 'none');
  host.active = true;

  // 槽面滚出视口 / 隐藏（onVisibleAreaChange false）：同样退出
  host.onSlotVisibilityChanged(false);
  need(host.slotVisible === false, '✗ 运行时：隐藏时 slotVisible 未置 false');
  s = state();
  expect('隐藏', s, 'focus', false);
  expect('隐藏', s, 'accessible', false);
  expect('隐藏', s, 'tab', -1);
  expect('隐藏', s, 'enabled', true);
  expect('隐藏', s, 'hit', 'none');
  host.onSlotVisibilityChanged(true);
  need(host.slotVisible === true, '✗ 运行时：恢复可见时 slotVisible 未恢复 true');
  s = state();
  expect('恢复可见', s, 'focus', true);
  expect('恢复可见', s, 'accessible', true);
  expect('恢复可见', s, 'tab', 0);

  // 失败态：error 不占 Tab / 读屏，且 enabled 关闭（不挂失败 Web）
  host.fail();
  need(host.slotState === 'failed' && host.contentHeight === 0, '✗ 运行时：fail() 未落 FAILED / 清高度');
  s = state();
  expect('失败', s, 'focus', false);
  expect('失败', s, 'accessible', false);
  expect('失败', s, 'tab', -1);
  expect('失败', s, 'enabled', false);
  expect('失败', s, 'hit', 'none');

  return problems;
}

function judgeAll(t) {
  return [...judgeStatic(t), ...judgeRuntime(t)];
}

function load() {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) {
    texts[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return texts;
}

function mutate(texts, file, from, to) {
  const key = Object.keys(FILES).find((name) => FILES[name] === file) ?? file;
  const src = texts[key];
  if (typeof src !== 'string' || !src.includes(from)) return undefined;
  return { ...texts, [key]: src.split(from).join(to) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judgeAll(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-web-focus-r24（逐槽 ArkWeb 按 loading/ready/empty/error/interactive/可见-active 门控 focusable/tabIndex/accessibility/enabled/hitTest；header/图标槽与图标外层装饰隔离；R22-1/R23-4/R23-14 不回退）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      // 旧无状态控制：Web 无 focusable/enabled/tabIndex/a11y
      ['旧无状态控制：Web 无 focusable/tabIndex/无障碍门控', FILES.domain,
        `      .focusable(this.webFocusable())
      .enabled(this.webEnabled())
      .tabIndex(this.webTabIndex())
      .accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')
`, '', /focusable|tabIndex|无障碍|无状态/],
      // 旧始终可聚焦
      ['旧可聚焦：Web focusable(true)', FILES.domain,
        '.focusable(this.webFocusable())', '.focusable(true)', /focusable|旧可聚焦/],
      ['旧常开读屏：Web accessibilityLevel(auto)', FILES.domain,
        ".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')",
        ".accessibilityLevel('auto')", /无障碍|读屏/],
      ['旧 Tab 序常驻：tabIndex(0)', FILES.domain,
        '.tabIndex(this.webTabIndex())', '.tabIndex(0)', /tabIndex|Tab/],
      ['旧按内容高度聚焦：忽略 interactive / active / 可见', FILES.domain,
        '.focusable(this.webFocusable())', '.focusable(this.hasVisibleContent())', /focusable|interactive/],
      ['旧根无障碍：仅按 READY+高度暴露', FILES.domain,
        ".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')",
        ".accessibilityLevel(this.slotState === STATE_READY && this.contentHeight > 0 ? 'auto' : 'no-hide-descendants')",
        /无障碍|旧/],
      // 判据缺项
      ['判据忽略 interactive（interactive:false 展示槽仍暴露）', FILES.domain,
        'return this.alive && this.webMounted() && this.interactive && this.active && this.slotVisible',
        'return this.alive && this.webMounted() && this.active && this.slotVisible', /interactive|运行时/],
      ['判据忽略 active（面板隐藏仍可聚焦）', FILES.domain,
        'return this.alive && this.webMounted() && this.interactive && this.active && this.slotVisible',
        'return this.alive && this.webMounted() && this.interactive && this.slotVisible', /active|运行时/],
      ['判据忽略 slotVisible（滚出视口仍可聚焦）', FILES.domain,
        'return this.alive && this.webMounted() && this.interactive && this.active && this.slotVisible\n      && this.slotState === STATE_READY && this.contentHeight > 0;',
        'return this.alive && this.webMounted() && this.interactive && this.active\n      && this.slotState === STATE_READY && this.contentHeight > 0;',
        /slotVisible|可见|运行时/],
      ['判据忽略失败态 / 空态高度', FILES.domain,
        '&& this.slotState === STATE_READY && this.contentHeight > 0;',
        '&& this.contentHeight > 0;', /READY|失败|运行时|空态/],
      // enabled 误跟状态（冻结加载 / 探针）
      ['enabled 跟随交互就绪（loading 禁用冻结 ArkWeb 测量）', FILES.domain,
        'return this.alive && this.slotState !== STATE_FAILED;',
        'return this.slotInteractiveReady();', /enabled|冻结|运行时/],
      ['enabled 跟随 interactive:false 禁用', FILES.domain,
        'return this.alive && this.slotState !== STATE_FAILED;',
        'return this.alive && this.interactive && this.slotState !== STATE_FAILED;', /enabled|冻结|interactive/],
      ['失败态仍 enabled(true)', FILES.domain,
        'return this.alive && this.slotState !== STATE_FAILED;',
        'return this.alive;', /enabled|失败/],
      // 隐藏响应性
      ['slotVisible 退回非 @State（隐藏时属性不重算）', FILES.domain,
        '@State private slotVisible: boolean = true;',
        'private slotVisible: boolean = true;', /slotVisible|@State/],
      ['webHitTest 忽略隐藏 / active（旧仅交互+高度）', FILES.domain,
        `    if (!this.slotInteractiveReady()) {
      return HitTestMode.None;
    }`,
        `    if (!this.interactive || this.slotState !== STATE_READY || this.contentHeight <= 0) {
      return HitTestMode.None;
    }`, /webHitTest|命中|运行时/],
      // 不阻断链路
      ['Web 高度测量链路被改（height 固定）', FILES.domain,
        ".width('100%').height(this.webHeight())", ".width('100%').height(1)", /高度|尺寸|webHeight/],
      // SettingsPane
      ['导航图标槽外层缺 focusable/a11y 隔离', FILES.settings,
        `.focusable(false).accessibilityLevel('no-hide-descendants')`, '', /图标|focusable|accessible|读屏/],
      ['header 展示槽失去 interactive:false', FILES.settings,
        "domainSlot: 'settings.header', slotHeight: 32, interactive: false",
        "domainSlot: 'settings.header', slotHeight: 32", /interactive|header/],
      ['导航图标槽失去 interactive:false', FILES.settings,
        'slotWidth: 16, slotHeight: 16, interactive: false',
        'slotWidth: 16, slotHeight: 16', /interactive|settings\.section\.icon|图标/],
      ['设置页槽挂载点缺 active 传参', FILES.settings,
        `              active: this.domainPanelVisible,
              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.launcher'),`,
        `              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.launcher'),`,
        /active|SettingsPane|设置页/],
      // R23-4 / R22-1 / R23-14 不回退
      ['R23-4 回归：轮询闸门忽略可见 / active / 前台', FILES.domain,
        'return this.alive && this.slotVisible && this.active && this.foreground;',
        'return this.alive;', /R23-4|闸门|pollingAllowed/],
      ['R22-1 回归：预检 refreshToken 不再触发', FILES.domain,
        "@Prop @Watch('onRefreshRequested') refreshToken: number = 0;",
        '@Prop refreshToken: number = 0;', /R22-1|refreshToken|预检/],
      ['R23-14 回归：预检收口回执缺失', FILES.domain,
        'onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]) => void =',
        'onProbeDone: (ok: boolean, rows: DesktopSettingsDomainRegistration[]) => void =',
        /R22-1|R23-14|收口|预检/],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = judgeAll(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}