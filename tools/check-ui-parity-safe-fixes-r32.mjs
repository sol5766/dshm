#!/usr/bin/env node
/**
 * R32-5 门禁：按 R32-4 UI 1:1 审计落地的安全视觉/a11y 小改（只锚定 SettingsPane.ets / IndexContent.ets）。
 *
 * 受检契约：
 *   SEG     #3 插件接口 SegmentedControl：轨道不再 width 100%（只包两段）、两段等宽固定宽、
 *           选中块 0.5 hairline-l4 描边 + elevation-soft 柔光（4 / 16px / #08000000）、
 *           禁用段 opacity 0.4；保留 R25/R26 既有 h28 / r8 / 13-20-500 / padding 0 16 / focusBox / HOVER 自绘。
 *   HEADER  #5 设置 header 两按钮补 focusBox(desktopFocusBox())；「在 WebUI 打开」补自绘 hover wash
 *           （settingsOpenWebHovered + desktop_surface_hover + HoverEffect.None），与关闭钮一致；
 *           两个按钮在 onDisAppear 时重置各自 hover 状态（防止消失后残留 hover wash）。
 *   SCROLL  精简设置导航：desktopNavRail / desktopNavStrip 去掉 .fadingEdge(true) 裁淡，
 *           滚动条使用 5vp + desktop_settings_scroll_thumb（desktopNavRail、desktopNavStrip），
 *           保留原有布局（方向 / 尺寸 / 内边距 / 偏移 / edgeEffect / scrollBar 语义）与焦点滚动接线。
 *   NAV     #6 导航轨/横条第三方分区的真实行下标映射（官方 + 插件锚点 + 本地扩展）；
 *           焦点滚动与 alignNavRail 选中滚动不再落回第一个第三方行 / 直接返回；保留 R32-2 host 作用域 key。
 *   PADDING #7 导航轨顶部 padding 12 → 10；#8 插件接口头部左右 20 → 24（紧凑 16）。
 *   EMPTY   #9 零第三方且无可原生字段：正文居中空态（Fs.COMPACT / font_secondary / hit None），
 *           Web UI 段禁用 + 0.4 不透明度 + 去掉 accessibilitySelected(true)，键盘漫游不聚焦禁用段；
 *           保留 R31-2 零第三方不挂 WebUI 整页宿主的门禁语义。
 *   CAPSULE #4（本文件内安全部分）：SettingsPane 内所有 Button 显式 type: ButtonType.Normal（不再默认胶囊）。
 *
 * 只读源码断言 + 确定性模型 + `--self-test` 逐条注入旧实现/回退变异必须判红。不登记 gates.yml。
 * 用法：node tools/check-ui-parity-safe-fixes-r32.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = 'entry/src/main/ets/view/SettingsPane.ets';
const INDEX = 'entry/src/main/ets/pages/IndexContent.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { pane: read(SETTINGS), index: read(INDEX) };
}

function slice(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return '';
  return text.slice(a, b + end.length);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

/** 列出源码里所有组件 Button(...) 调用的选项参数字面量（跳过 `Button(` 的标识符前缀，如 OutlineButton）。 */
export function buttonOptionArgs(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf('Button(', i)) >= 0) {
    const prev = i > 0 ? text[i - 1] : '';
    if (/[A-Za-z0-9_]/.test(prev)) { i += 'Button('.length; continue; }
    let depth = 1;
    let j = i + 'Button('.length;
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === '(') depth += 1;
      else if (c === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out.push({ pos: i, args: text.slice(i + 'Button('.length, j) });
    i = j + 1;
  }
  return out;
}

export function judge(data) {
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const index = String(data?.index ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── 切片 ─────────────────────────────────────────────────────────────
  const interfaceBuilder = slice(pane, 'private pluginInterfaceSection() {', '\n  /** R32-5：插件接口原生字段正文');
  const seg = slice(pane, 'Row({ space: 2 }) {',
    "}.padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))");
  const headerBeforeDivider = slice(pane, 'private pluginInterfaceSection() {', 'Divider().color($r(\'app.color.desktop_hairline_l2\'))');
  const railFn = slice(pane, 'private desktopNavRail() {', '\n  private alignNavRail(');
  const stripFn = slice(pane, 'private desktopNavStrip() {', '\n  private desktopNavCell(');
  const alignFn = slice(pane, 'private alignNavRail(compact: boolean, extent: number): void {', '\n  }');
  const cellFn = slice(pane, 'private desktopNavCell(id: string, index: number) {', '\n  @Builder\n  tabBar()');
  const rowIndexFn = slice(pane, 'private desktopNavRowIndex(id: string, index: number): number {', '\n  }');
  const selectedIndexFn = slice(pane, 'private desktopNavSelectedIndex(): number {', '\n  }');
  const visibleRows = slice(pane, 'private desktopNavRows(): string[] {', '\n  }');
  const keyFn = slice(pane, 'private desktopNavRowKey(id: string): string {', '\n  }');
  const walkFn = slice(pane, 'private pluginViewTabKey(nativeTab: boolean, event: KeyEvent): boolean {', '\n  }');
  const compatFn = slice(pane, 'private onPluginCompatChanged(): void {', '\n  }');

  // ── SEG：#3 分段控件度量 / 选中块 elevation-soft / 禁用 0.4 ────────────
  need('SEG', pane.includes('const PLUGIN_SEGMENT_WIDTH: number = 120;') &&
    pane.includes('const PLUGIN_SEGMENT_SHADOW_RADIUS: number = 16;') &&
    pane.includes('const PLUGIN_SEGMENT_SHADOW_OFFSET_Y: number = 4;'),
    '缺少分段控件等宽 / elevation-soft 常量（120 / 16 / 4）');
  need('SEG', seg.length > 0 && seg.includes("}.padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))"),
    '分段轨道外框 padding 4 / r12 / interactive-bg-hover 回退');
  need('SEG', !/\.alignItems\(VerticalAlign\.Center\)\s*\n\s*\.width\('100%'\)/.test(pane) &&
    !seg.includes(".width('100%')"),
    '分段轨道仍 width 100% 撑满整列（WebUI .control 为 inline-grid 只包住分段）');
  need('SEG', (seg.match(/\.width\(PLUGIN_SEGMENT_WIDTH\)/g) ?? []).length === 2,
    '两段未按同一固定宽度等宽（WebUI grid-auto-columns:1fr）');
  need('SEG', (seg.match(/\.border\(\{ width: 0\.5, color:/g) ?? []).length === 2 &&
    seg.includes("$r('app.color.desktop_hairline_l4')") &&
    (seg.match(/\.shadow\(/g) ?? []).length === 2 &&
    seg.includes("$r('app.color.desktop_surface_shadow_panel')") &&
    seg.includes('PLUGIN_SEGMENT_SHADOW_RADIUS') && seg.includes('PLUGIN_SEGMENT_SHADOW_OFFSET_Y'),
    '选中块缺 elevation-soft（0.5 hairline-l4 描边 + soft 柔光）');
  need('SEG', seg.includes('.enabled(this.nativePluginFieldsAvailable())') &&
    seg.includes('.opacity(this.nativePluginFieldsAvailable() ? 1 : 0.4)') &&
    seg.includes('.enabled(this.pluginCompatible)') &&
    seg.includes('.opacity(this.pluginCompatible ? 1 : 0.4)'),
    '禁用段缺显式 opacity 0.4（WebUI .tab:disabled）或 Web 段未随 pluginCompatible 禁用');
  need('SEG', seg.includes(".key('desktopPluginViewNative').id('desktopPluginViewNative').height(28)") &&
    seg.includes(".key('desktopPluginViewWeb').id('desktopPluginViewWeb').height(28)") &&
    (seg.match(/\.constraintSize\(\{ minWidth: 72 \}\)\.padding\(\{ left: 16, right: 16 \}\)\.borderRadius\(Radius\.S\)/g) ?? []).length === 2 &&
    (seg.match(/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/g) ?? []).length === 2 &&
    (seg.match(/\.hoverEffect\(HoverEffect\.None\)/g) ?? []).length === 2 &&
    interfaceBuilder.includes('.accessibilityRole(AccessibilityRoleType.TAB_BAR)') &&
    seg.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(true, event))') &&
    seg.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(false, event))'),
    '分段控件 R25/R26 既有高度/圆角/字号保留项、焦点环、hover 或键盘接线回退');

  // ── HEADER：#5 设置 header 两钮 focusBox + 打开 WebUI 自绘 hover ───────
  need('HEADER', index.includes("import { desktopFocusBox } from '../desktop/DesktopFocus';"),
    'IndexContent 未导入共享 desktopFocusBox');
  need('HEADER', index.includes('@State private settingsOpenWebHovered: boolean = false;'),
    '缺少 settingsOpenWebHovered 自绘 hover 状态');
  const openWeb = slice(index, "Row({ space: 6 }) {",
    "accessibilityText($r('app.string.desktop_settings_open_web_section'))");
  need('HEADER', openWeb.length > 0 &&
    openWeb.includes('.focusBox(desktopFocusBox())') &&
    openWeb.includes('.focusOnTouch(false)') &&
    openWeb.includes(".key('desktopSettingsOpenWeb')") &&
    openWeb.includes('.backgroundColor(this.settingsOpenWebHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)') &&
    openWeb.includes('.hoverEffect(HoverEffect.None)') &&
    openWeb.includes('.onHover((hovered: boolean): void => { this.settingsOpenWebHovered = hovered; })'),
    '「在 WebUI 打开」缺 focusBox 或自绘 hover wash / HoverEffect.None');
  const closeBtn = slice(index, "Image($r('app.media.dsh_dock_close'))",
    '.onClick((): void => this.closeDesktopSettings())');
  need('HEADER', closeBtn.length > 0 &&
    closeBtn.includes('.focusBox(desktopFocusBox())') &&
    closeBtn.includes('.focusOnTouch(false)') &&
    closeBtn.includes(".key('desktopSettingsClose')") &&
    closeBtn.includes(".backgroundColor(this.settingsCloseHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)") &&
    closeBtn.includes('.hoverEffect(HoverEffect.None)'),
    '设置关闭钮缺 focusBox 或既有 hover 语义回退');
  need('HEADER', openWeb.includes(".onDisAppear((): void => { this.settingsOpenWebHovered = false; })"),
    '「在 WebUI 打开」按钮消失时未重置 settingsOpenWebHovered（hover wash 残留）');
  need('HEADER', closeBtn.includes(".onDisAppear((): void => { this.settingsCloseHovered = false; })"),
    '设置关闭钮消失时未重置 settingsCloseHovered（hover wash 残留）');
  
  // ── NAV：#6 第三方分区真实行下标映射 + R32-2 key 不回退 ────────────────
  need('NAV', visibleRows.includes('this.pluginSectionRows()') && visibleRows.includes('PLUGIN_SECTION_ID_PREFIX + row.id'),
    '导航未合并第三方目录');
  need('NAV', rowIndexFn.includes('this.desktopNavRows()') && rowIndexFn.includes('rows.indexOf(id)') &&
    selectedIndexFn.includes('this.desktopNavRowIndex(this.section, -1)'), '实际选中或聚焦下标未使用统一行序');
  need('NAV', (pane.match(/initialIndex: Math.max\(0, this\.desktopNavSelectedIndex\(\)\)/g) ?? []).length === 2 &&
    pane.includes('this.alignNavRail(false, Number(area.height))') &&
    pane.includes('this.alignNavRail(true, Number(area.width))') &&
    alignFn.includes('compact !== this.settingsCompact') && alignFn.includes('this.navAlignedFor === alignment') &&
    alignFn.includes('${compact}:${Math.round(extent)}:${selected}:${this.section}'),
    '列表重建必须定位当前分区，只按滚动轴尺寸变化重新对齐');
  need('NAV', alignFn.length > 0 && alignFn.includes('const selected: number = this.desktopNavSelectedIndex();') &&
    !alignFn.includes('this.sections.findIndex'),
    'alignNavRail 仍只查官方 sections（第三方分区选中时不滚动）');
  need('NAV', cellFn.includes("requestFocus('desktopSettingsSection-' + id)") &&
    cellFn.includes(".key('desktopSettingsSection-' + id)"), '插件菜单关闭后应恢复到点击的导航行');
  need('NAV', cellFn.length > 0 &&
    cellFn.includes('.onFocus((): void => { this.desktopNavScroller.scrollToIndex(this.desktopNavRowIndex(id, index), false, ScrollAlign.AUTO); })') &&
    !cellFn.includes('scrollToIndex(index, false'),
    'desktopNavCell 焦点滚动仍用未映射 index（第三方行永远滚到第一个第三方行）');
  need('NAV', (pane.match(/ForEach\(this\.desktopNavRows\(\),/g) ?? []).length === 2 &&
    (pane.match(/this\.desktopNavRowKey\(id\)\)/g) ?? []).length === 2 &&
    (pane.match(/this\.desktopNavCell\(id, index\)/g) ?? []).length === 2,
    'rail 与 strip 必须共享同一份可见行目录、焦点和行 key');
  need('NAV', keyFn.length > 0 &&
    keyFn.includes("return this.desktopNavHostScope() + '\\u0000' + this.desktopNavRowKind(id) + '\\u0000' + id;"),
    'R32-2 设置导航 key host 作用域 / 行类别回退');
  try { verifyNavResize(pane); } catch (error) { fails.push('[NAV] ' + error.message); }

  // ── SCROLL：精简设置导航滚动条（去 fadingEdge 裁淡 + 5vp thumb + 布局/焦点保留） ──
  need('SCROLL', railFn.length > 0 && stripFn.length > 0 &&
    !railFn.includes('.fadingEdge(true)') && !stripFn.includes('.fadingEdge(true)'),
    '导航轨/横条仍保留 .fadingEdge(true) 裁淡');
  const thumbOk = (fn) => /\.scrollBarWidth\((?:5|DESKTOP_SCROLLBAR_WIDTH)\)/.test(fn) &&
    fn.includes("$r('app.color.desktop_settings_scroll_thumb')");
  need('SCROLL', thumbOk(railFn),
    '导航轨滚动条未使用 5vp + desktop_settings_scroll_thumb（SettingsRoot scrollbar）');
  need('SCROLL', stripFn.includes('.scrollBar(BarState.Off)') && !stripFn.includes('.scrollBar(BarState.On)'),
    '窄窗横向导航未隐藏滚动条（WebUI <768 .navList scrollbar-width:none）');
  need('SCROLL', railFn.includes('.listDirection(Axis.Vertical)') &&
    railFn.includes(".width('100%')") && railFn.includes('.layoutWeight(1)') &&
    railFn.includes('.padding({ left: 12, right: 12, top: 10 })') &&
    railFn.includes('.edgeEffect(EdgeEffect.None).scrollBar(BarState.Auto)') &&
    railFn.includes('this.alignNavRail(false, Number(area.height))') &&
    stripFn.includes('.listDirection(Axis.Horizontal)') &&
    stripFn.includes(".width('100%').height(66)") &&
    stripFn.includes('.padding({ top: 12, bottom: 14 })') &&
    stripFn.includes('.contentStartOffset(16).contentEndOffset(16)') &&
    stripFn.includes('.edgeEffect(EdgeEffect.None).scrollBar(BarState.Off)') &&
    stripFn.includes('this.alignNavRail(true, Number(area.width))'),
    '导航轨/横条去掉 fadingEdge 后原有布局/滚动对齐锚点回退');

  // ── PADDING：#7 导航轨 top 10 / #8 插件接口头部左右 24 ────────────────
  need('PADDING', railFn.length > 0 && railFn.includes('.padding({ left: 12, right: 12, top: 10 })') &&
    !railFn.includes('top: 12 })'),
    '导航轨顶部内边距不是 WebUI 的 10（SettingsRoot.module.css:146）');
  need('PADDING', interfaceBuilder.length > 0 &&
    interfaceBuilder.includes('.padding({ left: this.settingsCompact ? 16 : 24, right: this.settingsCompact ? 16 : 24, top: 12, bottom: 12 })') &&
    !interfaceBuilder.includes('left: this.settingsCompact ? 16 : 20'),
    '插件接口头部左右内边距不是 24（紧凑 16）');

  // ── EMPTY：#9 零第三方/无可原生字段安全空态 + Web 段禁用 ──────────────
  need('EMPTY', headerBeforeDivider.length > 0 && !headerBeforeDivider.includes('desktop_plugin_fields_empty'),
    '空态提示仍挤在插件接口头部（与分段头混排）');
  need('EMPTY', interfaceBuilder.includes('} else if (!this.nativePluginFieldsAvailable()) {') &&
    interfaceBuilder.includes("Text($r('app.string.desktop_plugin_fields_empty'))") &&
    interfaceBuilder.includes('.fontSize(Fs.COMPACT).lineHeight(20)') &&
    interfaceBuilder.includes("$r('sys.color.font_secondary')") &&
    interfaceBuilder.includes('.textAlign(TextAlign.Center)') &&
    interfaceBuilder.includes('.justifyContent(FlexAlign.Center)') &&
    interfaceBuilder.includes('.hitTestBehavior(HitTestMode.None)') &&
    !interfaceBuilder.includes("$r('sys.color.font_tertiary')"),
    '零第三方/无可原生字段缺正文居中空态（或仍是头部三级字口径）');
  need('EMPTY', seg.includes('.enabled(this.pluginCompatible)') &&
    seg.includes('.opacity(this.pluginCompatible ? 1 : 0.4)') &&
    seg.includes('.accessibilitySelected(this.pluginCompatible && !this.useNativePluginFields())'),
    '零第三方时 Web UI 段仍可点 / 仍标记 accessibilitySelected(true)');
  need('EMPTY', walkFn.length > 0 && walkFn.includes('const webEnabled = this.pluginCompatible;') &&
    walkFn.includes('if (webEnabled) { targetNative = false; }') &&
    walkFn.includes('if (nativeEnabled) { targetNative = true; }') &&
    !walkFn.includes('KEYCODE_MOVE_END) { targetNative = false; }'),
    '分段方向键 / Home / End 仍会聚焦已禁用的 Web 段');
  need('EMPTY', compatFn.length > 0 && compatFn.includes('if (!this.pluginInterfaceNative) { this.pluginInterfaceNative = true; }'),
    '零第三方回落时未把停在 Web 段的 pluginInterfaceNative 复位（过渡帧正文空白）');
  need('EMPTY', interfaceBuilder.includes('} else if (this.pluginCompatible) {') &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    !/}\s*else\s*{\s*DesktopNativePluginSurface/.test(interfaceBuilder) &&
    slice(pane, 'private pluginInterfaceWebSurfaceActive(): boolean {', '\n  }').includes('if (!this.pluginCompatible) { return false; }'),
    '零第三方不挂 WebUI 整页宿主 / 单一常驻 C 契约回退（R36 共享宿主门禁语义）');

  // ── CAPSULE：#4（本文件内）所有 Button 显式 ButtonType.Normal ─────────
  const buttons = buttonOptionArgs(pane);
  const capsules = buttons.filter((b) => !b.args.includes('type: ButtonType.Normal'));
  need('CAPSULE', buttons.length >= 6 && capsules.length === 0,
    `SettingsPane 仍有 ${capsules.length} 个默认胶囊 Button（缺 type: ButtonType.Normal）`);
  need('CAPSULE', pane.includes("Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })") &&
    pane.includes("Button($r('app.string.settings_compatibility_default'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })"),
    '兼容模式两动作钮未显式 ButtonType.Normal');

  return fails;
}

function verifyNavResize(source) {
  const cell = slice(source, 'private desktopNavCell(', '\n  }');
  const click = slice(cell, '.onClick((): void => {', '\n      })');
  const handler = click.slice(click.indexOf('{') + 1, click.lastIndexOf('}'));
  const methods = ['pluginSectionRows', 'decodePluginSectionPart', 'pluginSectionLabel', 'desktopNavRows', 'desktopNavSelectedIndex', 'desktopNavRowIndex', 'alignNavRail', 'applySettingsPoolCommand']
    .map(name => slice(source, 'private ' + name + '(', '\n  }')).join('\n');
  const domainSource = read('entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets');
  const desktopDomainSectionId = runInNewContext(stripTypeScriptTypes('(' +
    slice(domainSource, 'function desktopDomainSectionId(', '\n}') + ')'), { desktopPluginSectionId: () => '' });
  const Nav = runInNewContext(stripTypeScriptTypes('(class Nav { ' + methods + ' click(id: string) {' + handler + '} })'),
    { ScrollAlign: { AUTO: 'auto' }, parseSettingsSurfacePoolCommand: signal => signal, desktopDomainSectionId,
      PLUGIN_SECTION_ID_PREFIX: 'plugin-section:', PLUGIN_SECTIONS_VERSION_PREFIX: 'v2|', DESKTOP_REMOTE_CONNECTION: 'remote-connection' });
  const nav = new Nav();
  const calls = [];
  nav.parsedPluginLabels = new Map();
  nav.pluginSectionsJson = 'v2|first=First&last=Last';
  nav.desktopNavScroller = { scrollToIndex(...args) { calls.push(args); } };
  nav.pluginSectionIdOf = id => id.startsWith('plugin-section:') ? id.slice('plugin-section:'.length) : '';
  nav.sections = [{ id: 'general' }, { id: 'models' }];
  nav.section = 'plugin-section:last';
  nav.settingsCompact = false;
  nav.alignNavRail(false, 500);
  nav.alignNavRail(false, 500.1);
  nav.settingsCompact = true;
  nav.alignNavRail(false, 400); // previous list's late callback
  nav.alignNavRail(true, 0);
  nav.alignNavRail(true, 500);
  nav.alignNavRail(true, 500);
  nav.alignNavRail(true, 350);
  nav.pluginSectionsJson = 'v2|last=Last&first=First';
  nav.alignNavRail(true, 350);
  nav.settingsCompact = false;
  nav.alignNavRail(false, 500);
  nav.section = 'models';
  nav.alignNavRail(false, 500);
  nav.section = 'plugin-section:missing';
  nav.alignNavRail(false, 500);
  nav.settingsPoolOwner = () => 'owner';
  nav.poolCommandAppliedSerial = 0;
  nav.notePluginSectionSelected = () => {};
  nav.onSelectSection = section => { nav.section = section; };
  nav.poolCommandSignal = { serial: 1, section: 'general' };
  nav.applySettingsPoolCommand();
  nav.applySettingsPoolCommand();
  nav.poolCommandSignal = { serial: 2, section: 'plugin-section:first' };
  nav.applySettingsPoolCommand();
  nav.poolCommandSignal = { serial: 3, section: 'plugin-section:first' };
  nav.applySettingsPoolCommand();
  const targets = [];
  nav.getUIContext = () => ({ getFocusController: () => ({ requestFocus: key => targets.push(key) }) });
  nav.click('general');
  nav.click('plugin-section:last');
  assert.deepEqual(targets, ['desktopSettingsSection-plugin-section:last']);
  assert.equal(nav.section, 'plugin-section:last');
  nav.getUIContext = () => { throw Error('window closing'); };
  nav.click('plugin-section:first');
  assert.equal(nav.section, 'plugin-section:first');
  assert.deepEqual(calls, [3, 3, 3, 2, 2, 1, 0, 3, 3].map(index => [index, false, 'auto']));

  // The old desktop order places local tools before presets. Real slot anchors interleave
  // plugin contributions while preserving their relative order and every local destination.
  nav.sections = ['settings.general', 'settings.models', 'remote-connection', 'settings.plugins',
    'settings.plugin-inventory', 'settings.native-plugin-interfaces', 'dshm-cloud-sync',
    'settings.core', 'settings.presets', 'settings.skills', 'settings.device', 'settings.about'].map(id => ({ id }));
  nav.pluginSectionsJson = 'v2|test%3Da%26b=Name%3DA%26B=dshm-cloud-sync&last=Last&last=Duplicate';
  const expected = ['settings.general', 'settings.models', 'settings.presets', 'plugin-section:test=a&b',
    'dshm-cloud-sync', 'settings.skills', 'plugin-section:last', 'remote-connection', 'settings.plugins',
    'settings.plugin-inventory', 'settings.native-plugin-interfaces', 'settings.core', 'settings.device', 'settings.about'];
  const visible = nav.desktopNavRows();
  assert.deepEqual(Array.from(visible), expected);
  assert.equal(nav.desktopNavRows(), visible, 'stable inputs should reuse the visible index');
  assert.equal(nav.pluginSectionLabel('plugin-section:test=a&b'), 'Name=A&B');
  for (const [i, id] of expected.entries()) {
    nav.section = id;
    assert.equal(nav.desktopNavSelectedIndex(), i, id + ' selected');
    assert.equal(nav.desktopNavRowIndex(id, 1), i, id + ' stale position');
  }
  nav.poolCommandSignal = { serial: 4, section: 'plugin-section:last' };
  nav.applySettingsPoolCommand();
  assert.deepEqual(calls.at(-1), [6, false, 'auto']);
  nav.pluginSectionsJson = 'v2|a=One=remote-connection&b=Two=dshm-cloud-sync&c=Three=dshm-cloud-sync';
  assert.deepEqual(Array.from(nav.desktopNavRows()).slice(2, 8),
    ['settings.presets', 'plugin-section:a', 'remote-connection', 'plugin-section:b', 'plugin-section:c', 'dshm-cloud-sync']);
  nav.sections = nav.sections.filter(row => row.id !== 'dshm-cloud-sync');
  assert.equal(nav.desktopNavRowIndex('settings.skills', -1), 7);
  nav.pluginSectionsJson = 'v2|a=Legacy&b=Unknown=other';
  assert.deepEqual(Array.from(nav.desktopNavRows()).slice(3, 7),
    ['settings.skills', 'plugin-section:a', 'plugin-section:b', 'remote-connection']);
  nav.pluginSectionsJson = 'old=Ignore';
  assert.equal(nav.desktopNavRows().length, nav.sections.length);
  assert.equal(nav.desktopNavRowIndex('plugin-section:a', -1), -1);
}

function selfTest(data) {
  const arms = [
    {
      name: '旧默认 Capsule：兼容模式打开钮去掉 ButtonType.Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })",
        "Button($r('app.string.settings_compatibility_open'), { buttonStyle: ButtonStyleMode.EMPHASIZED })") }),
    },
    {
      name: '旧宽度：分段轨道恢复 width 100%',
      expect: /\[SEG\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '          .accessibilityRole(AccessibilityRoleType.TAB_BAR)\n          .alignItems(VerticalAlign.Center)',
        "          .accessibilityRole(AccessibilityRoleType.TAB_BAR)\n          .alignItems(VerticalAlign.Center)\n        .width('100%')") }),
    },
    {
      name: '旧宽度：两段不等宽（去掉 Web 段固定 width）',
      expect: /\[SEG\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "            .constraintSize({ minWidth: 72 }).padding({ left: 16, right: 16 }).borderRadius(Radius.S)\n            .width(PLUGIN_SEGMENT_WIDTH)\n            // R32-5 #9：零第三方时 Web UI 支不可用",
        "            .constraintSize({ minWidth: 72 }).padding({ left: 16, right: 16 }).borderRadius(Radius.S)\n            // R32-5 #9：零第三方时 Web UI 支不可用") }),
    },
    {
      name: '旧选中块无 elevation-soft：原生段去掉描边 + 柔光',
      expect: /\[SEG\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "            .border({ width: 0.5, color: this.useNativePluginFields() ?\n              $r('app.color.desktop_hairline_l4') : Color.Transparent })\n            .shadow(this.useNativePluginFields() ?\n              { radius: PLUGIN_SEGMENT_SHADOW_RADIUS, color: $r('app.color.desktop_surface_shadow_panel'),\n                offsetX: 0, offsetY: PLUGIN_SEGMENT_SHADOW_OFFSET_Y } : undefined)\n", '') }),
    },
    {
      name: '旧禁用段无 0.4：Web 段去掉 opacity',
      expect: /\[(SEG|EMPTY)\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '            .enabled(this.pluginCompatible)\n            .opacity(this.pluginCompatible ? 1 : 0.4)\n',
        '            .enabled(this.pluginCompatible)\n') }),
    },
    {
      name: '旧缺 hover：设置 header「在 WebUI 打开」去掉自绘 hover wash',
      expect: /\[HEADER\]/,
      mutate: (d) => ({ ...d, index: replaceOnce(d.index,
        "                .backgroundColor(this.settingsOpenWebHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)\n                .stateEffect(false).hoverEffect(HoverEffect.None)\n                .focusBox(desktopFocusBox()).focusOnTouch(false).key('desktopSettingsOpenWeb')\n                .onHover((hovered: boolean): void => { this.settingsOpenWebHovered = hovered; })\n                .onDisAppear((): void => { this.settingsOpenWebHovered = false; })\n",
        "                .focusOnTouch(false).key('desktopSettingsOpenWeb')\n") }),
    },
    {
      name: '旧缺 reset：在 WebUI 打开按钮去掉 onDisAppear 重置',
      expect: /\[HEADER\]/,
      mutate: (d) => ({ ...d, index: replaceOnce(d.index,
        "                .onDisAppear((): void => { this.settingsOpenWebHovered = false; })\n",
        '') }),
    },
    {
      name: '旧缺 reset：设置关闭钮去掉 onDisAppear 重置',
      expect: /\[HEADER\]/,
      mutate: (d) => ({ ...d, index: replaceOnce(d.index,
        "            .onDisAppear((): void => { this.settingsCloseHovered = false; })\n",
        '') }),
    },
    {
      name: '旧淡出：导航轨恢复 .fadingEdge(true)',
      expect: /\[SCROLL\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "    }.key('desktopSettingsNavRail')\n      .listDirection(Axis.Vertical)",
        "    }.key('desktopSettingsNavRail')\n      .fadingEdge(true)\n      .listDirection(Axis.Vertical)") }),
    },
    {
      name: '旧淡出：导航横条恢复 .fadingEdge(true)',
      expect: /\[SCROLL\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "    }.key('desktopSettingsNavStrip')\n      .listDirection(Axis.Horizontal)",
        "    }.key('desktopSettingsNavStrip')\n      .fadingEdge(true)\n      .listDirection(Axis.Horizontal)") }),
    },
    {
      name: '旧滚动条：导航轨去掉 5vp thumb',
      expect: /\[SCROLL\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "      .edgeEffect(EdgeEffect.None).scrollBar(BarState.Auto)\n      .scrollBarWidth(5)\n      .scrollBarColor($r('app.color.desktop_settings_scroll_thumb'))\n",
        "      .edgeEffect(EdgeEffect.None).scrollBar(BarState.Auto)\n") }),
    },
    {
      name: '旧滚动条：窄窗导航横条回 BarState.On',
      expect: /\[SCROLL\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "      .edgeEffect(EdgeEffect.None).scrollBar(BarState.Off)\n",
        "      .edgeEffect(EdgeEffect.None).scrollBar(BarState.On)\n") }),
    },
    {
      name: '旧宽度：导航滚动条宽度不是 5vp',
      expect: /\[SCROLL\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "      .scrollBarWidth(5)\n",
        "      .scrollBarWidth(8)\n") }),
    },
    {
      name: '旧缺 focusBox：设置关闭钮去掉 focusBox(desktopFocusBox())',
      expect: /\[HEADER\]/,
      mutate: (d) => ({ ...d, index: replaceOnce(d.index,
        '.focusBox(desktopFocusBox()).focusOnTouch(false).key(\'desktopSettingsClose\')',
        '.focusOnTouch(false).key(\'desktopSettingsClose\')') }),
    },
    {
      name: '目录丢失官方分区位置',
      expect: /\[NAV\]/,
      mutate: d => ({ ...d, pane: replaceOnce(d.pane, "anchors.indexOf(row.before ?? '')", '-1') }),
    },
    {
      name: '可见行丢失本地扩展',
      expect: /\[NAV\]/,
      mutate: d => ({ ...d, pane: replaceOnce(d.pane, 'next.concat(extra)', 'next') }),
    },
    {
      name: '目录变化仍复用过期行',
      expect: /\[NAV\]/,
      mutate: d => ({ ...d, pane: replaceOnce(d.pane, 'this.navSourcePlugins === plugins', 'true') }),
    },
    {
      name: '插件导航焦点回退到第一行',
      expect: /\[NAV\]/,
      mutate: d => ({ ...d, pane: replaceOnce(d.pane, "requestFocus('desktopSettingsSection-' + id)", "requestFocus('desktopSettingsSection-general')") }),
    },
    {
      name: '旧错索引：desktopNavCell onFocus 回 scrollToIndex(index)',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '.onFocus((): void => { this.desktopNavScroller.scrollToIndex(this.desktopNavRowIndex(id, index), false, ScrollAlign.AUTO); })',
        '.onFocus((): void => { this.desktopNavScroller.scrollToIndex(index, false, ScrollAlign.AUTO); })') }),
    },
    {
      name: '紧凑布局误用横向导航的高度',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane, 'this.alignNavRail(true, Number(area.width))',
        'this.alignNavRail(true, Number(area.height))') }),
    },
    {
      name: '相同分区切换布局时遗漏重新定位',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane, 'this.navAlignedFor === alignment',
        'this.navAlignedFor === this.section') }),
    },
    {
      name: '旧错索引：alignNavRail 回只查官方 sections.findIndex',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        'const selected: number = this.desktopNavSelectedIndex();',
        'const selected: number = this.sections.findIndex((descriptor: PanelDescriptor): boolean => descriptor.id === this.section);') }),
    },
    {
      name: '旧错索引：desktopNavRowIndex 回退为直接用 index',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '    return rows[index] === id ? index : rows.indexOf(id);',
        '    return index;') }),
    },
    {
      name: 'R32-2 key 回退：desktopNavRowKey 回 return id',
      expect: /\[NAV\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "return this.desktopNavHostScope() + '\\u0000' + this.desktopNavRowKind(id) + '\\u0000' + id;",
        'return id;') }),
    },
    {
      name: '旧 padding：导航轨顶部回 12',
      expect: /\[PADDING\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '.padding({ left: 12, right: 12, top: 10 })',
        '.padding({ left: 12, right: 12, top: 12 })') }),
    },
    {
      name: '旧 padding：插件接口头部左右回 20',
      expect: /\[PADDING\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '.padding({ left: this.settingsCompact ? 16 : 24, right: this.settingsCompact ? 16 : 24, top: 12, bottom: 12 })',
        '.padding({ left: this.settingsCompact ? 16 : 20, right: this.settingsCompact ? 16 : 20, top: 12, bottom: 12 })') }),
    },
    {
      name: '旧空态：空态提示回头部小字、正文空 → 去掉正文空态',
      expect: /\[EMPTY\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '      } else if (!this.nativePluginFieldsAvailable()) {\n'
        + '        // R32-5 #9：零第三方且没有可原生呈现的字段——原先只在头部挤一行小字、正文整块空白，\n'
        + '        // 且 Web UI 段仍可点。改为正文居中空态（与 C 的 generalExtensionsEmpty 同形态），\n'
        + '        // Web 段已在上方禁用 + 0.4 不透明度，不再出现“可点但无变化”的伪页签。\n'
        + '        Column() {\n'
        + "          Text($r('app.string.desktop_plugin_fields_empty'))\n"
        + '            .fontSize(Fs.COMPACT).lineHeight(20)\n'
        + "            .fontColor($r('sys.color.font_secondary'))\n"
        + '            .textAlign(TextAlign.Center)\n'
        + '            .padding({ left: 24, right: 24 })\n'
        + '        }.width(\'100%\').layoutWeight(1).justifyContent(FlexAlign.Center)\n'
        + '        .hitTestBehavior(HitTestMode.None)\n',
        '      }') }),
    },
    {
      name: '旧零第三方 Web 段仍可点：去掉 enabled(pluginCompatible) 与 accessibilitySelected 守卫',
      expect: /\[(SEG|EMPTY)\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '            .enabled(this.pluginCompatible)\n            .opacity(this.pluginCompatible ? 1 : 0.4)\n            .accessibilitySelected(this.pluginCompatible && !this.useNativePluginFields())',
        '            .opacity(this.pluginCompatible ? 1 : 0.4)\n            .accessibilitySelected(!this.useNativePluginFields())') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.mutate(data);
    } catch (error) {
      console.log(`  FAIL 自检：${arm.name}（锚点未命中：${error instanceof Error ? error.message : String(error)}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.pane !== data.pane || mutated.index !== data.index;
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
      bad += 1;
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
      console.error(`BASELINE FAIL ui-parity-safe-fixes-r32：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL ui-parity-safe-fixes-r32：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R32-5 UI 1:1 安全视觉修复（分段控件等宽/elevation-soft/禁用 0.4、header focusBox+hover、导航行下标映射、padding 10/24、零第三方空态/禁用、SettingsPane 显式 Normal 按钮）');
    }
  }
}