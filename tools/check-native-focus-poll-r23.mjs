#!/usr/bin/env node
/**
 * 门禁 R23-2（插件原生面焦点 / hover 与 900ms 轮询收口）：
 *
 * 1. `DesktopNativePluginSurface.ets` 原生壳 9 个 Button 全部接入统一
 *    `.focusBox(desktopFocusBox()).focusOnTouch(false)`；保留既有几何 / 材质 / 禁用态。
 * 2. 原生菜单「返回 / 原版菜单」兜底行（Row.focusable(true)）补齐与同卡菜单行一致的
 *    自绘 hover / focus 底色（menuHover / menuFocus）与统一 focusBox；保留行为 / 读屏。
 * 3. 插件 surface 的 900ms snapshotScript 轮询：仅槽位 / 设置测量面在 READY 且快照连续
 *    一致后退避到 `POLL_IDLE_MS` 低频心跳（仍用 setInterval 持续刷新真实槽位，不停止读取）；
 *    内容变化 / 可见性恢复 / 重启 / 失败立即复位；保留 R22-3 epoch 重启与 R20/R22 行为。
 * 4. R21 自绘 hover 复位：NativePluginSurface.sectionHover 在重启 / 失败 / 卸载 / 分区变化时清空；
 *    CordisControl 折叠入口 hovered / hoveredAction 在关闭 / 卸载时清空。
 * 5. `DesktopCordisControl.ets` 面板入口钮、`DesktopPluginSettings.ets` 问号帮助钮补
 *    `focusBox(desktopFocusBox())` 且保留 `focusOnTouch(false)` 与既有几何。
 *
 * 不改现有 gate / gates.yml；用法：node tools/check-native-focus-poll-r23.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  settings: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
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

function countOf(text, needle) {
  if (!needle) return 0;
  return text.split(needle).length - 1;
}

/** 纯判定：t = { surface, cordis, settings }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  const cordis = (t.cordis ?? '').replace(/\r\n/g, '\n');
  const settings = (t.settings ?? '').replace(/\r\n/g, '\n');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');
  need(cordis.length > 0, '✗ 缺少 DesktopCordisControl.ets');
  need(settings.length > 0, '✗ 缺少 DesktopPluginSettings.ets');

  // ── 1. 原生壳 9 个 Button：统一 focusBox + focusOnTouch(false) ────────────
  {
    need(surface.includes("import { desktopFocusBox } from './DesktopFocus';"),
      '✗ surface：缺少 desktopFocusBox 导入');
    const starts = [];
    const re = /\bButton\(\$r\(|\bButton\(\{/g;
    let match;
    while ((match = re.exec(surface)) !== null) starts.push(match.index);
    need(starts.length === 9, `✗ surface：原生壳 Button 数量应为 9，实际 ${starts.length}`);
    const missingFocusBox = [];
    const missingTouch = [];
    for (let i = 0; i < starts.length; i++) {
      const blank = surface.indexOf('\n\n', starts[i]);
      const next = i + 1 < starts.length ? starts[i + 1] : surface.length;
      const end = blank >= 0 && blank < next ? blank : next;
      const seg = surface.slice(starts[i], end);
      if (!seg.includes('.focusBox(desktopFocusBox())')) missingFocusBox.push(i + 1);
      if (!seg.includes('.focusOnTouch(false)')) missingTouch.push(i + 1);
    }
    need(missingFocusBox.length === 0,
      `✗ surface：Button #${missingFocusBox.join(',')} 缺统一 focusBox(desktopFocusBox())`);
    need(missingTouch.length === 0,
      `✗ surface：Button #${missingTouch.join(',')} 缺 focusOnTouch(false)`);
    for (const key of ['desktopNativePluginAssistantEmptyClose', 'desktopNativePluginShellRetry',
      'desktopNativePluginShellClose', 'desktopNativePluginSurfaceRetry',
      'desktopNativePluginSurfaceReload', 'desktopNativePluginDockTabMenu']) {
      need(surface.includes(`.key('${key}')`), `✗ surface：原生壳按钮锚点回退 ${key}`);
    }
    need(surface.includes(".key(this.backButtonId())"), '✗ surface：主关闭钮 key 回退');
    need(surface.includes(".key('desktopNativePluginSurfaceSection-' + row.id)"),
      '✗ surface：分区导航钮 key 回退');
  }

  // ── 2. 原生菜单「返回 / 原版菜单」兜底行 ───────────────────────────────────
  {
    const rows = [
      ['返回行', 'desktopNativePluginMenuBack', 'desktop_native_plugin_menu_back',
        "this.backMenu();"],
      ['原版菜单行', 'desktopNativePluginOriginalMenu', 'desktop_native_plugin_original_menu',
        "this.onShowOriginalMenu();"],
    ];
    for (const [label, id, res, click] of rows) {
      const seg = slice(surface, `.id('${id}')`, [`.onClick((): void => { ${click} })`]);
      need(seg !== undefined, `✗ surface：找不到${label}`);
      if (seg === undefined) continue;
      need(seg.includes(`.backgroundColor(this.menuHover === '${id}' ||\n      this.menuFocus === '${id}' ?`),
        `✗ surface：${label}缺 menuHover / menuFocus 自绘底色`);
      need(seg.includes("$r('app.color.desktop_surface_hover') : Color.Transparent"),
        `✗ surface：${label} hover / focus 底色令牌回退`);
      need(seg.includes(`this.menuHover = '${id}';`) &&
        seg.includes(`this.menuFocus = '${id}';`) &&
        seg.includes('.onHover((hovered: boolean): void => {') &&
        seg.includes('.onFocus((): void => {') &&
        seg.includes('.onBlur((): void => {'),
        `✗ surface：${label}自绘 hover / focus 事件回退`);
      need(seg.includes('.focusable(true)'), `✗ surface：${label}失去 focusable(true)`);
      need(seg.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
        `✗ surface：${label}缺统一 focusBox / focusOnTouch(false)`);
      need(seg.includes(`.accessibilityText($r('app.string.${res}'))`),
        `✗ surface：${label}读屏名回退`);
      need(surface.includes(`.id('${id}')`), `✗ surface：${label} id 锚点回退`);
    }
  }

  // ── 3. R21 自绘 hover 复位（sectionHover / Cordis hovered / hoveredAction） ─
  {
    const disappear = slice(surface, 'aboutToDisappear(): void {', ['private launchChanged(): void {']);
    need(disappear !== undefined && disappear.includes("this.sectionHover = '';"),
      '✗ surface：aboutToDisappear 未复位 sectionHover（卸载后 hover 残留）');
    const restart = slice(surface, 'private restart(): void {', ['if (!this.alive) {']);
    need(restart !== undefined && restart.includes("this.sectionHover = '';"),
      '✗ surface：restart 未复位 sectionHover（离区返回后 hover 残留）');
    const fail = slice(surface, 'private fail(): void {', ['private text(res: Resource): string {']);
    need(fail !== undefined && fail.includes("this.sectionHover = '';"),
      '✗ surface：fail 未复位 sectionHover');
    const sectionsChanged = slice(surface, 'if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {',
      ['const moved: boolean']);
    need(sectionsChanged !== undefined && sectionsChanged.includes("this.sectionHover = '';"),
      '✗ surface：设置分区目录变化时未复位 sectionHover');

    const cordisDisappear = slice(cordis, 'aboutToDisappear(): void {', ['/** SDK 无 live region']);
    need(cordisDisappear !== undefined && cordisDisappear.includes('this.hovered = false;') &&
      cordisDisappear.includes("this.hoveredAction = '';"),
      '✗ cordis：卸载时未复位自绘 hover');
    const cordisClose = slice(cordis, 'private closePanel(): void {', ['private panelWidth(): number {']);
    need(cordisClose !== undefined && cordisClose.includes("if (this.hoveredAction !== '') { this.hoveredAction = ''; }"),
      '✗ cordis：关闭面板时未复位 hoveredAction');
  }

  // ── 4. Cordis 折叠入口 / 设置问号帮助钮焦点环 ────────────────────────────
  {
    need(cordis.includes("import { desktopFocusBox } from './DesktopFocus';"),
      '✗ cordis：缺少 desktopFocusBox 导入');
    const toggle = slice(cordis, ".key('desktopCordisToggle')", ['onClick((): void => {']);
    need(toggle !== undefined && toggle.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ cordis：折叠入口钮缺统一 focusBox');
    need(toggle !== undefined && toggle.includes('.hoverEffect(HoverEffect.None)') &&
      toggle.includes('.onHover((hovered: boolean): void => { this.hovered = hovered; })'),
      '✗ cordis：折叠入口钮自绘 hover 策略回退');
    need(toggle !== undefined && toggle.includes(".accessibilityText($r('app.string.desktop_cordis_title'))") &&
      toggle.includes('.accessibilitySelected(this.opened)'),
      '✗ cordis：折叠入口钮读屏语义回退');

    need(settings.includes("import { desktopFocusBox } from './DesktopFocus';"),
      '✗ settings：缺少 desktopFocusBox 导入');
    const help = slice(settings, 'private LimitHelp(field: string, label: ResourceStr) {',
      ['private fieldInvalidText(']);
    need(help !== undefined, '✗ settings：找不到 LimitHelp()');
    if (help !== undefined) {
      need(help.includes('.width(24).height(24).padding(0).borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)'),
        '✗ settings：问号帮助钮缺统一 focusBox 或几何 / focusOnTouch 回退');
      need(help.includes(".key('pluginSettingHelp-' + field)"), '✗ settings：问号帮助钮 key 回退');
      need(help.includes("$r('app.string.desktop_plugin_settings_help_label'"),
        '✗ settings：问号帮助钮读屏名回退');
    }
  }

  // ── 5. 900ms snapshotScript 轮询：稳态槽位面降频 + 复位 ───────────────────
  {
    need(surface.includes('const POLL_MS: number = 900;'), '✗ surface：POLL_MS 900 锚点回退');
    const idleMatch = surface.match(/const POLL_IDLE_MS: number = (\d+);/);
    const roundsMatch = surface.match(/const POLL_STABLE_ROUNDS: number = (\d+);/);
    need(idleMatch !== null && Number(idleMatch[1]) > 900 && Number(idleMatch[1]) <= 15000,
      '✗ surface：缺少合理的 POLL_IDLE_MS 稳态低频周期（须 > 900 且 <= 15000）');
    need(roundsMatch !== null && Number(roundsMatch[1]) >= 1,
      '✗ surface：缺少 POLL_STABLE_ROUNDS 稳态计数阈值');
    for (const field of ['private pollIdleMode: boolean = false;',
      'private pollStableRounds: number = 0;', "private lastPollText: string = '';"]) {
      need(surface.includes(field), `✗ surface：缺少轮询稳态字段 ${field}`);
    }

    const start = slice(surface, 'private startPolling(): void {', ['private async poll(): Promise<void> {']);
    need(start !== undefined, '✗ surface：找不到 startPolling()');
    if (start !== undefined) {
      need(start.includes('const delay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;'),
        '✗ surface：startPolling 未按稳态切换 POLL_IDLE_MS / POLL_MS（旧固定 900ms 轮询）');
      need(start.includes('this.timer = setInterval((): void => {') &&
        start.includes('}, delay);'),
        '✗ surface：startPolling 仍须以 setInterval 持续心跳（不能停止刷新真实槽位）');
      need(start.includes('const currentDelay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;') &&
        start.includes('if (currentDelay !== delay) { this.startPolling(); }'),
        '✗ surface：稳态切换后未按当前周期重排定时器（降频不生效 / 唤醒不回 900ms）');
    }

    const poll = slice(surface, 'private async poll(): Promise<void> {', ['private consume(text: string, moveAck: number = 0): void {']);
    need(poll !== undefined, '✗ surface：找不到 poll()');
    if (poll !== undefined) {
      need(poll.includes('this.consume(text, moveAck);'), '✗ surface：poll 未消费快照');
      need(poll.includes('const steadySurface: boolean =') &&
        poll.includes("this.mode === 'plugin-manager-slot'") &&
        poll.includes("this.mode === 'settings'") &&
        poll.includes("this.mode === 'general-extensions'") &&
        poll.includes("this.mode === 'sidebar-slot'") &&
        poll.includes("this.mode === 'sidebar-footer'"),
        '✗ surface：稳态降频未限定在槽位 / 设置测量面');
      need(poll.includes('this.surfaceState === STATE_READY'), '✗ surface：稳态降频未要求 READY');
      need(poll.includes("text.replace(/\"revision\":-?\\d+/g, '\"revision\":0')"),
        '✗ surface：稳态比较未归一 revision 易变字段（会永不降频）');
      need(poll.includes('if (this.pollStableRounds >= POLL_STABLE_ROUNDS) { this.pollIdleMode = true; }'),
        '✗ surface：快照连续一致后未进入低频（旧持续 900ms）');
      need(poll.includes('this.lastPollText = sample;') && poll.includes('this.pollStableRounds = 0;') &&
        poll.includes('this.pollIdleMode = false;'),
        '✗ surface：快照变化 / 非稳态时未复位回 900ms');
    }

    const visFrom = surface.indexOf('.onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {');
    const visTo = visFrom >= 0 ? surface.indexOf('\n    })', visFrom) : -1;
    const vis = visFrom >= 0 && visTo > visFrom ? surface.slice(visFrom, visTo) : undefined;
    need(vis !== undefined, '✗ surface：找不到 onVisibleAreaChange');
    if (vis !== undefined) {
      need(countOf(vis, 'this.pollIdleMode = false;') >= 2 &&
        countOf(vis, 'this.pollStableRounds = 0;') >= 2 &&
        countOf(vis, "this.lastPollText = '';") >= 2,
        '✗ surface：可见性切换未复位轮询稳态');
    }
    need(surface.includes('this.stop();') && surface.includes('this.startPolling();'),
      '✗ surface：可见性停止 / 恢复轮询回退');

    const restart = slice(surface, 'private restart(): void {', ['if (!this.alive) {']);
    need(restart !== undefined && restart.includes('this.pollIdleMode = false;') &&
      restart.includes('this.pollStableRounds = 0;') && restart.includes("this.lastPollText = '';"),
      '✗ surface：restart 未复位轮询稳态（重载后沿用旧低频 / 旧快照）');
    const fail = slice(surface, 'private fail(): void {', ['private text(res: Resource): string {']);
    need(fail !== undefined && fail.includes('this.pollIdleMode = false;') &&
      fail.includes('this.pollStableRounds = 0;') && fail.includes("this.lastPollText = '';"),
      '✗ surface：fail 未复位轮询稳态');
    const disappear = slice(surface, 'aboutToDisappear(): void {', ['private launchChanged(): void {']);
    need(disappear !== undefined && disappear.includes('this.pollIdleMode = false;'),
      '✗ surface：aboutToDisappear 未复位轮询稳态');

    // R22-3 epoch 重启 / R20 管理器槽位契约保留
    need(surface.includes("pluginEpochChanged(): void {") &&
      surface.includes('this.managerSlotReloadPending = true;') &&
      surface.includes('this.restart();'),
      '✗ surface：R22-3 pluginEpoch 重启逻辑回退');
    need(surface.includes('const PLUGIN_RELOAD_DEBOUNCE_MS: number = 600;'),
      '✗ surface：R22-3 重载防抖回退');
  }

  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) throw new Error('缺少前置文件：' + path);
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  const errors = judge(files);

  if (process.argv.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length > 0) failures.push(...errors);
    const clone = () => ({
      surface: files.surface.replace(/\r\n/g, '\n'),
      cordis: files.cordis.replace(/\r\n/g, '\n'),
      settings: files.settings.replace(/\r\n/g, '\n'),
    });
    const rep = (value, from, to) => value.split(from).join(to);
    const expectFail = (name, mutated, checkChanged) => {
      mutationCount++;
      if (checkChanged && !checkChanged) {
        failures.push(name + '（变异未命中当前源码）');
        console.log(`  FAIL  变异未命中：${name}`);
        return;
      }
      const found = judge(mutated);
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };

    // 旧缺 focusBox：原生壳按钮
    {
      const m = clone();
      const from = ".key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)";
      const to = ".key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION).focusOnTouch(false)";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧缺 focusBox：AssistantEmptyClose 关闭钮', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = ".fontColor($r('sys.color.font_primary'))\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick((): void => { this.reload(); })";
      const to = ".fontColor($r('sys.color.font_primary'))\n              .onClick((): void => { this.reload(); })";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧缺 focusBox：失败卡重试钮', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = ".key('desktopNativePluginSurfaceReload').height(32).fontSize(Fs.CAPTION)\n          .padding({ left: 8, right: 8 }).borderRadius(Radius.S)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)";
      const to = ".key('desktopNativePluginSurfaceReload').height(32).fontSize(Fs.CAPTION)\n          .padding({ left: 8, right: 8 }).borderRadius(Radius.S)\n          .focusOnTouch(false)";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧缺 focusBox：SurfaceReload 刷新钮', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .accessibilitySelected(this.selected === row.id)";
      const to = "              .focusBox(desktopFocusBox())\n              .accessibilitySelected(this.selected === row.id)";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧缺 focusOnTouch：分区导航钮', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "    .focusBox(desktopFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.backMenu(); })";
      const to = "    .onClick((): void => { this.backMenu(); })";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧缺 focusBox：原生菜单返回行', m, m.surface !== before);
    }
    // 旧无 hover / focus 底色：返回行 / 原版菜单行
    {
      const m = clone();
      const from = "    // R23-2：与同卡菜单行一致的自绘 hover / focus 底色（menuHover / menuFocus），补统一焦点环。\n    .backgroundColor(this.menuHover === 'desktopNativePluginMenuBack' ||\n      this.menuFocus === 'desktopNativePluginMenuBack' ?\n      $r('app.color.desktop_surface_hover') : Color.Transparent)\n";
      const before = m.surface;
      m.surface = rep(m.surface, from, '');
      expectFail('旧无 hover：原生菜单返回行缺自绘底色', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "    .backgroundColor(this.menuHover === 'desktopNativePluginOriginalMenu' ||\n      this.menuFocus === 'desktopNativePluginOriginalMenu' ?\n      $r('app.color.desktop_surface_hover') : Color.Transparent)\n";
      const before = m.surface;
      m.surface = rep(m.surface, from, '');
      expectFail('旧无 hover：原生菜单原版菜单行缺自绘底色', m, m.surface !== before);
    }
    // 旧轮询：固定 900ms
    {
      const m = clone();
      const from = "    // R23-2：槽位 / 设置测量面快照稳定后退避到低频心跳；内容变化或可见性恢复立即回 900ms。\n    const delay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;\n    this.timer = setInterval((): void => {\n      this.poll().then((): void => {\n        if (!this.alive || this.timer < 0) { return; }\n        // 任何路径改变稳态（含直接 poll / 预选复位）都在下一拍按当前目标周期重排定时器。\n        const currentDelay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;\n        if (currentDelay !== delay) { this.startPolling(); }\n      }).catch((): void => {});\n    }, delay);";
      const to = "    this.timer = setInterval((): void => {\n      this.poll().catch((): void => {});\n    }, POLL_MS);";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧轮询：startPolling 固定 900ms', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "        const sample: string = text.replace(/\"revision\":-?\\d+/g, '\"revision\":0');";
      const to = "        const sample: string = text;";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧轮询：稳态比较不归一 revision', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "          if (this.pollStableRounds >= POLL_STABLE_ROUNDS) { this.pollIdleMode = true; }";
      const before = m.surface;
      m.surface = rep(m.surface, from, '');
      expectFail('旧轮询：稳定后不进入低频', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "        // R23-2：可见性恢复立即退出低频心跳并复位稳定计数，首拍按 900ms 重新确认槽位。\n        this.pollIdleMode = false;\n        this.pollStableRounds = 0;\n        this.lastPollText = '';\n";
      const before = m.surface;
      m.surface = rep(m.surface, from, '');
      expectFail('旧可见性：恢复可见不复位稳态', m, m.surface !== before);
    }
    // 旧 sectionHover 残留
    {
      const m = clone();
      const from = "    this.sections = [];\n    this.sectionHover = '';\n    this.presetSectionSent = '';";
      const to = "    this.sections = [];\n    this.presetSectionSent = '';";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧 hover 残留：restart 未复位 sectionHover', m, m.surface !== before);
    }
    {
      const m = clone();
      const from = "      this.sections = snapshot.sections;\n      this.sectionHover = '';\n      this.reportSettingsSections();";
      const to = "      this.sections = snapshot.sections;\n      this.reportSettingsSections();";
      const before = m.surface;
      m.surface = rep(m.surface, from, to);
      expectFail('旧 hover 残留：分区目录变化未复位 sectionHover', m, m.surface !== before);
    }
    // Cordis 折叠入口 focusBox / hover 复位
    {
      const m = clone();
      const from = "      .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText($r('app.string.desktop_cordis_title'))";
      const to = "      .focusOnTouch(false).accessibilityText($r('app.string.desktop_cordis_title'))";
      const before = m.cordis;
      m.cordis = rep(m.cordis, from, to);
      expectFail('旧缺 focusBox：Cordis 折叠入口钮', m, m.cordis !== before);
    }
    {
      const m = clone();
      const from = "    // R21-3 收口：面板关闭 / 卸载后自绘动作 hover 不残留。\n    if (this.hoveredAction !== '') { this.hoveredAction = ''; }\n";
      const before = m.cordis;
      m.cordis = rep(m.cordis, from, '');
      expectFail('旧 hover 残留：Cordis 关闭面板未复位 hoveredAction', m, m.cordis !== before);
    }
    {
      const m = clone();
      const from = "    this.hovered = false;\n    this.hoveredAction = '';\n";
      const before = m.cordis;
      m.cordis = rep(m.cordis, from, '');
      expectFail('旧 hover 残留：Cordis 卸载未复位 hover', m, m.cordis !== before);
    }
    // 问号帮助钮缺 focusBox
    {
      const m = clone();
      const from = ".borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)\n      .accessibilityText($r('app.string.desktop_plugin_settings_help_label',";
      const to = ".borderRadius(Radius.S).focusOnTouch(false)\n      .accessibilityText($r('app.string.desktop_plugin_settings_help_label',";
      const before = m.settings;
      m.settings = rep(m.settings, from, to);
      expectFail('旧缺 focusBox：设置问号帮助钮', m, m.settings !== before);
    }

    if (failures.length > 0) {
      console.error(`✗ native-focus-poll-r23 --self-test 失败（${failures.length}）：`);
      for (const item of failures) console.error('  ' + item);
      process.exit(1);
    }
    console.log(`PASS native-focus-poll-r23 --self-test（基线 0 问题 + ${mutationCount} 个旧行为变异体全部判红）`);
    return;
  }

  if (errors.length > 0) {
    console.error('✗ native-focus-poll-r23 未通过：');
    for (const item of errors) console.error('  ' + item);
    process.exit(1);
  }
  console.log('PASS native-focus-poll-r23（原生面 9 钮焦点环 + 菜单兜底行 hover/focus + 稳态降频轮询 + hover 复位）');
}

main();