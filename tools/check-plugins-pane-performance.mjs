#!/usr/bin/env node
/**
 * 门禁：PluginsPane 列表缩放与 hover 性能约束（2026-12-16 第 5 轮任务 14）。
 *
 * 背景：第 5 轮性能审计（`dist/acceptance/20261216-r5-perf-audit/report.md`）确认
 * `DesktopPluginsPane.ets` 的三类热路径模式：
 *   1. `runtimeRow(rowId)` 每行 `this.plugins.find(...)` ⇒ 一轮列表构建 O(N²)；
 *   2. `marketCardKey(entry)` 每项 `JSON.stringify([...])`，且 ForEach / hover 各算一遍；
 *   3. hover 处理函数无同值守卫，重复写组件级 `@State` 触发全页重算。
 *
 * WebUI 真源（随包 `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css:434-456`
 *     `.cards{gap:2px}` + `.card{border-radius:var(--dsw-radius-xl)}`（无底色），
 *     `:527-531` `.cardLink:hover{background:var(--dsw-alias-interactive-bg-hover)}`；
 *   · `dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:103-126`
 *     `.cards{gap:2px}` + `.card` 同形，hover 仅在 `@media (hover: hover)` 铺薄纱。
 *
 * 钉什么（行为等价优化，不改 UI 结构 / 排序 / 无障碍）：
 *   A. `runtimeRow` 按 `plugins` 数组身份建 Map 索引（首个匹配语义），仍读取 `this.plugins`
 *      以保留 ArkUI 依赖登记；文件内不再有 `this.plugins.find(`；
 *   B. `runtimeMatches` 按 `(plugins, runtimeFilter)` 身份缓存，一次构建不再重复 filter；
 *   C. `marketCardKey` 改为长度前缀字符串拼接 + 按条目名缓存（随清单替换 / 切源清空），
 *      `marketVersionChoices` / `marketVersionKey` 走按名 Map 索引（不再每卡线性 find）；
 *   D. 四个 hover 处理函数保留指针门与「离开非当前行不清槽」语义，并增加进入同值的
 *      无变化守卫；`onHoverPointer`、`paneWidth`、`runtimeFilter` 写前判等；
 *   E. 既有行为不回退：task 3 的 focusBox/focusOnTouch 接入计数保持（第 6 轮
 *      R6-11/R6-19 新增 3 处后为 39/39，ConfigRowDetail 返回按钮补齐两属性后为 42/42；
 *      R371 起 BundleEnableToggle 开关改用胶囊焦点盒 desktopGeneralSwitchFocusBox()，
 *      通用 focusBox 仍为 42，胶囊焦点盒 1 处，focusOnTouch 合计 43；R484 起
 *      PluginSecondaryMenuRow 弹层行合理新增 1 处零环焦点盒
 *      `.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)`，
 *      通用 focusBox 仍为 42，胶囊焦点盒仍为 1，零环焦点盒 1，focusOnTouch 合计 44），
 *      行 hover 薄纱锚点、DesktopRuntimePluginRow 契约、`Scroll(this.pageScroller)` 结构、
 *      `runtimeMatches` ForEach 与 RuntimeRowItem 活行查找不回退。
 *
 * 用法：
 *   node tools/check-plugins-pane-performance.mjs
 *   node tools/check-plugins-pane-performance.mjs --self-test
 *
 * 退出码：0 通过；1 判红；3 前置文件缺失或自检变异未判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginsPane.ets');
const FOCUS_COUNT = 42;
const SWITCH_FOCUS_COUNT = 1;
// R484：PluginSecondaryMenuRow 弹层行唯一一处零环焦点盒（与 focusOnTouch(false) 成对）。
const ZERO_RING_FOCUS_COUNT = 1;
const ZERO_RING_FOCUS_ROW = '.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)';
const FOCUS_ON_TOUCH_COUNT = FOCUS_COUNT + SWITCH_FOCUS_COUNT + ZERO_RING_FOCUS_COUNT;

/** 取一个方法 / builder 体：从锚点之后第一个 `{` 开始按大括号配平。 */
function block(text, anchor) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = text.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

function checkPane(pane) {
  const errors = [];
  const expect = (condition, message) => { if (!condition) { errors.push(message); } };

  // A. runtimeRow：按数组身份建 Map，不再逐行线性 find。
  expect(/private runtimeRowSource: DesktopPluginRow\[\] \| undefined = undefined;/.test(pane),
    '缺少 runtimeRowSource 数组身份缓存字段');
  expect(/private runtimeRowIndex: Map<string, DesktopPluginRow> = new Map<string, DesktopPluginRow>\(\);/.test(pane),
    '缺少 runtimeRowIndex Map 字段');
  const runtimeRow = block(pane, 'private runtimeRow(');
  expect(runtimeRow.length > 0, '找不到 runtimeRow 方法');
  expect(!/\.find\(/.test(runtimeRow), 'runtimeRow 仍在逐行线性 find（O(N²) 回退）');
  expect(/const rows = this\.plugins;/.test(runtimeRow),
    'runtimeRow 必须读取 this.plugins 以保留 ArkUI 依赖登记（否则行组件停在首次快照）');
  expect(/if \(this\.runtimeRowSource !== rows\)/.test(runtimeRow),
    'runtimeRow 必须按 plugins 数组身份决定是否重建索引');
  expect(/!index\.has\(row\.id\)/.test(runtimeRow),
    'runtimeRow 索引必须保持 find 的首个匹配语义（重复 id 首个生效）');
  expect(/this\.runtimeRowIndex\.get\(rowId\) \?\? emptyRuntimePluginRow\(\)/.test(runtimeRow),
    'runtimeRow 必须走 Map.get 并以空行兜底');
  const rowItem = block(pane, 'private RuntimeRowItem(');
  expect(rowItem.length > 0, '找不到 RuntimeRowItem builder');
  expect(/row: this\.runtimeRow\(rowId\),/.test(rowItem),
    'RuntimeRowItem 必须继续按 rowId 查活行（刷新后不保留旧快照）');
  expect(!/\.find\(/.test(rowItem), 'RuntimeRowItem 不得再包含逐行线性 find');
  const rowsBuilder = block(pane, 'private RuntimeRows(');
  expect(rowsBuilder.includes('ForEach(this.runtimeMatches(),'),
    'RuntimeRows 必须继续由 ForEach(this.runtimeMatches(), …) 渲染');
  expect(!/\.find\(/.test(rowsBuilder), 'RuntimeRows 不得在构建里逐行线性 find');
  expect(pane.includes('Scroll(this.pageScroller)'),
    '列表仍挂在 Scroll(this.pageScroller) 上（滚动锚点 / 回弹 / 二级页返回偏移不可改）');

  // B. runtimeMatches：缓存 + 依赖读取。
  const runtimeMatches = block(pane, 'private runtimeMatches(');
  expect(runtimeMatches.length > 0, '找不到 runtimeMatches 方法');
  expect(/const rows = this\.plugins;/.test(runtimeMatches) && /const filter = this\.runtimeFilter;/.test(runtimeMatches),
    'runtimeMatches 必须读取 this.plugins / this.runtimeFilter（依赖登记不能丢）');
  expect(/if \(this\.runtimeMatchesSource === rows && this\.runtimeMatchesFilter === filter\)/.test(runtimeMatches),
    'runtimeMatches 必须按 (plugins, runtimeFilter) 身份命中缓存');
  expect(/return this\.runtimeMatchRows;/.test(runtimeMatches),
    'runtimeMatches 命中缓存时必须返回缓存的数组');
  expect(/this\.runtimeMatchesSource = rows;/.test(runtimeMatches) &&
    /this\.runtimeMatchesFilter = filter;/.test(runtimeMatches) &&
    /this\.runtimeMatchRows = matched;/.test(runtimeMatches),
    'runtimeMatches 未写回缓存字段');
  expect((runtimeMatches.match(/\.filter\(/g) ?? []).length === 1,
    'runtimeMatches 只保留一处 filter（不得每行/每次重复过滤）');

  // C. marketCardKey：不再 JSON.stringify，长度前缀拼接 + 按名缓存；版本名查找走 Map。
  const keyPart = block(pane, 'private marketKeyPart(');
  expect(keyPart.length > 0, '找不到 marketKeyPart');
  expect(/return text\.length \+ ':' \+ text;/.test(keyPart),
    'marketKeyPart 必须使用长度前缀（避免分隔符碰撞，且不序列化 JSON）');
  const computeKey = block(pane, 'private computeMarketCardKey(');
  expect(computeKey.length > 0, '找不到 computeMarketCardKey');
  expect(!/JSON\.stringify/.test(computeKey), 'computeMarketCardKey 不允许 JSON.stringify');
  for (const field of ['this.source', 'this.marketKeyPart(name)',
    "getString(getRecord(entry, 'installation'), 'status')", 'target?.version', 'target?.spec',
    'this.marketVersionFingerprint(entry)']) {
    expect(computeKey.includes(field), 'computeMarketCardKey 丢失键字段：' + field);
  }
  const cardKey = block(pane, 'private marketCardKey(');
  expect(cardKey.length > 0, '找不到 marketCardKey');
  expect(!/JSON\.stringify/.test(cardKey), 'marketCardKey 不允许 JSON.stringify（应走长度前缀 + 缓存）');
  expect(/this\.marketCardKeys\.get\(cacheKey\)/.test(cardKey) &&
    /this\.marketCardKeys\.set\(cacheKey, key\)/.test(cardKey),
    'marketCardKey 必须按条目名缓存（避免每卡/每次 hover 重算）');
  expect(/this\.source \+ '\\u0000' \+ \(this\.canManageCatalog\(\) \? '1' : '0'\)/.test(cardKey),
    'marketCardKey 缓存键必须带索引源与可管理态，避免跨源 / 跨权限复用');
  expect((pane.match(/this\.marketCardKeys\.clear\(\);/g) ?? []).length >= 2,
    '市场清单替换 / 切源时必须清空 marketCardKeys（行为等价）');
  expect(pane.includes("}, (entry: Object): string => this.marketCardKey(entry))"),
    'Discover 的 ForEach 键必须继续使用 marketCardKey');
  expect(pane.includes('this.rowHoverFill(this.hoveredMarketCard, this.marketCardKey(entry))'),
    'Discover 行 hover 底色锚点被改（check-native-plugin-surface 依赖）');

  const named = block(pane, 'private marketNamedEntry(');
  expect(named.length > 0, '找不到 marketNamedEntry 索引');
  expect(/if \(this\.marketNamedSource !== list\)/.test(named) &&
    /!index\.has\(entryName\)/.test(named) && /this\.marketNamedByName\.get\(name\)/.test(named),
    'marketNamedEntry 必须按 market 数组身份建第一个匹配的 Map 索引');
  const choices = block(pane, 'private marketVersionChoices(');
  expect(choices.length > 0 && /this\.marketNamedEntry\(name\)/.test(choices) && !/\.find\(/.test(choices),
    'marketVersionChoices 必须走 marketNamedEntry，不得每卡线性 find');
  const versionKey = block(pane, 'private marketVersionKey(');
  expect(versionKey.length > 0 && /list === this\.market \? this\.marketNamedEntry\(name\)/.test(versionKey),
    'marketVersionKey 对当前市场清单必须走 marketNamedEntry');

  // D. hover 同值守卫 + 无变化不写 @State。
  for (const [name, field] of [['runtimeRowHover', 'hoveredRuntimeRow'], ['settingsCardHover', 'hoveredSettingsCard'],
    ['marketCardHover', 'hoveredMarketCard'], ['bundleCardHover', 'hoveredBundleCard']]) {
    const body = block(pane, 'private ' + name + '(');
    expect(body.length > 0, '找不到 ' + name);
    expect(/if \(!this\.hoverPointer\) \{ return; \}/.test(body),
      name + ' 必须保留指针模态门（@media (hover: hover)）');
    expect(new RegExp(`if \\(!hovered && this\\.${field} !== id\\) \\{ return; \\}`).test(body),
      name + ' 离开非当前行时不能清掉别人的 hover 槽');
    expect(new RegExp(`if \\(hovered && this\\.${field} === id\\) \\{ return; \\}`).test(body),
      name + ' 进入已悬停的同一行时不得重复写 @State');
  }
  expect(pane.includes('if (this.hoverPointer !== hover) { this.hoverPointer = hover; }'),
    'onHoverPointer 必须写前判等，避免指针每次移动重写 hoverPointer');
  expect(pane.includes('if (width !== this.paneWidth) { this.paneWidth = width; }'),
    'onAreaChange 必须在宽度未变时不写 paneWidth（避免无变化全局重算）');
  expect(pane.includes('if (this.runtimeFilter !== value) { this.runtimeFilter = value; }'),
    '运行条目过滤框 onChange 必须写前判等');
  expect(pane.includes("this.hoveredRuntimeRow = '';") && pane.includes("this.hoveredBundleCard = '';"),
    '离开面板时必须清掉 hover 归属');

  // E. 既有行为 / 门禁锚点不回退。
  expect(pane.includes("return this.hoverPointer && current === id ?\n      $r('app.color.desktop_surface_hover') : Color.Transparent;"),
    'rowHoverFill 锚点被改（check-native-plugin-surface 依赖）');
  // R165：插件卡 hover 底色由 pluginCardFill 包装承接（hover / 按压 / 回退），内部仍复用 rowHoverFill 的薄纱色。
  const cardFill = block(pane, 'private pluginCardFill(');
  expect(cardFill.length > 0, '找不到 pluginCardFill 包装');
  expect((cardFill.match(/return this\.rowHoverFill\(hovered, id\);/g) ?? []).length === 2,
    'pluginCardFill 必须复用 rowHoverFill 计算 hover 薄纱（hover 分支与回退分支）');
  expect(cardFill.includes('if (this.hoverPointer && hovered === id) {') &&
    cardFill.includes('if (pressId === this.pressedPluginCard && !this.busy) {'),
    'pluginCardFill 必须保留指针门 hover 分支与按压态判定');
  expect(!/ForEach|WebView|\.find\(|for \(/.test(cardFill),
    'pluginCardFill 不得引入额外 WebView 或循环');
  expect(pane.includes(".backgroundColor(this.pluginCardFill(this.hoveredBundleCard, row.id, 'bundle:' + row.id))"),
    '插件卡片 hover 锚点被改（check-plugin-surface-visuals 依赖）');
  expect(pane.includes("this.pluginCardFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope), 'basic:' + scope)"),
    '设置卡 hover 锚点被改（check-native-plugin-surface 依赖）');
  const rowStart = pane.indexOf('struct DesktopRuntimePluginRow {');
  const rowEnd = rowStart < 0 ? -1 : pane.indexOf('\n  }\n}\n', rowStart);
  expect(rowStart >= 0 && rowEnd > rowStart, 'DesktopRuntimePluginRow 结构不可提取');
  const runtimeRowStruct = rowStart >= 0 && rowEnd > rowStart ? pane.slice(rowStart, rowEnd) : '';
  expect(runtimeRowStruct.includes(".backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)"),
    'DesktopRuntimePluginRow 透明行 + hover 薄纱锚点被改');
  expect(runtimeRowStruct.includes('.onHover((hovered: boolean): void => { this.onHoverRow(this.row.id, hovered); })'),
    'DesktopRuntimePluginRow onHoverRow 契约被改');
  expect(pane.includes("import { desktopFocusBox } from './DesktopFocus';"),
    'DesktopPluginsPane 必须继续导入共享 focusBox');
  const focusBoxCount = (pane.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length;
  const switchFocusBoxCount = (pane.match(/\.focusBox\(desktopGeneralSwitchFocusBox\(\)\)/g) ?? []).length;
  const focusOnTouchCount = (pane.match(/\.focusOnTouch\(false\)/g) ?? []).length;
  const zeroRingFocusCount = (pane.match(/\.focusBox\(\{ strokeWidth: LengthMetrics\.vp\(0\) \}\)/g) ?? []).length;
  const anyFocusBoxCount = (pane.match(/\.focusBox\(/g) ?? []).length;
  // R484：零环焦点盒只允许 1 处，且必须与 focusOnTouch(false) 成对落在 PluginSecondaryMenuRow 弹层行内；其余 focusBox 不得被零环顶替。
  const secondaryMenuRow = block(pane, 'private PluginSecondaryMenuRow(');
  expect(secondaryMenuRow.length > 0, '找不到 PluginSecondaryMenuRow 弹层行 builder');
  expect(zeroRingFocusCount === ZERO_RING_FOCUS_COUNT && secondaryMenuRow.includes(ZERO_RING_FOCUS_ROW),
    `R484 零环焦点盒回退：零环 focusBox=${zeroRingFocusCount}（期望 ${ZERO_RING_FOCUS_COUNT}），且必须与 focusOnTouch(false) 成对写在 PluginSecondaryMenuRow 弹层行内（${ZERO_RING_FOCUS_ROW}）`);
  expect(anyFocusBoxCount === FOCUS_COUNT + SWITCH_FOCUS_COUNT + ZERO_RING_FOCUS_COUNT,
    `focusBox 接入出现未分类形态：focusBox 总数=${anyFocusBoxCount}（期望 ${FOCUS_COUNT + SWITCH_FOCUS_COUNT + ZERO_RING_FOCUS_COUNT} = ${FOCUS_COUNT} 通用 + ${SWITCH_FOCUS_COUNT} 胶囊 + ${ZERO_RING_FOCUS_COUNT} 零环）`);
  expect(focusBoxCount === FOCUS_COUNT && switchFocusBoxCount === SWITCH_FOCUS_COUNT &&
    focusOnTouchCount === FOCUS_ON_TOUCH_COUNT,
    `task 3 焦点环接入数量回退：focusBox=${focusBoxCount} / switchFocusBox=${switchFocusBoxCount} / focusOnTouch=${focusOnTouchCount}（期望 ${FOCUS_COUNT}/${SWITCH_FOCUS_COUNT}/${FOCUS_ON_TOUCH_COUNT}）`);
  // R371：BundleEnableToggle 开关（WebUI Switch.module.css:28-31 outline-offset:2px + 胶囊圆角）必须保留胶囊焦点盒与 focusOnTouch(false)。
  expect(pane.includes("import { DESKTOP_GENERAL_SWITCH_RADIUS, desktopGeneralSwitchFocusBox } from './DesktopGeneralSwitch';"),
    'DesktopPluginsPane 必须继续导入开关胶囊焦点盒 desktopGeneralSwitchFocusBox');
  expect(pane.includes('.borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS).hoverEffect(HoverEffect.None)'),
    'BundleEnableToggle 开关必须保留胶囊圆角（borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)）');
  expect(pane.includes('.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)'),
    'BundleEnableToggle 开关必须保留胶囊焦点盒 focusBox(desktopGeneralSwitchFocusBox()) 与 focusOnTouch(false)');
  const configRowDetail = block(pane, 'private ConfigRowDetail()');
  expect(configRowDetail.length > 0, '找不到 ConfigRowDetail builder');
  expect(configRowDetail.includes('.key(DESKTOP_WORKTREE_BACK_ID).id(DESKTOP_WORKTREE_BACK_ID).focusBox(desktopFocusBox()).focusOnTouch(false)'),
    'ConfigRowDetail 返回按钮必须同时带 focusBox(desktopFocusBox()) 与 focusOnTouch(false)');

  // 键编码算法自检：长度前缀拼接对含分隔符 / 引号 / 换行的字段无碰撞。
  const keyPartSource = /return text\.length \+ ':' \+ text;/.test(keyPart);
  if (keyPartSource) {
    const encode = (value) => { const text = value ?? ''; return text.length + ':' + text; };
    const key = (parts) => parts.map(encode).join('');
    const samples = [
      ['a:b', 'c'], ['a', 'b:c'], ['a"b', 'c'], ['a\nb', 'c'], ['', ''], ['a\\u0000b', 'c'], ['a', 'b', '']
    ];
    const seen = new Set();
    for (const sample of samples) {
      const encoded = key(sample);
      expect(!seen.has(encoded), '长度前缀键编码发生碰撞：' + JSON.stringify(sample));
      seen.add(encoded);
    }
    expect(key(['a:b', 'c']) !== key(['a', 'b:c']), '长度前缀键编码未区分分隔符边界');
  }

  return errors;
}

if (!existsSync(PANE)) {
  console.error('缺少前置文件：' + PANE);
  process.exit(3);
}

if (process.argv.includes('--self-test')) {
  const source = readFileSync(PANE, 'utf8');
  const arms = [];
  const mutate = (from, to, all = false) => {
    const changed = all ? source.split(from).join(to) : source.replace(from, to);
    if (changed === source) { throw new Error('self-test 锚点不存在：' + from); }
    return changed;
  };
  const add = (name, run, expect) => { arms.push({ name, run, expect }); };

  add('runtimeRow 回到线性 find', () => mutate(
    'return this.runtimeRowIndex.get(rowId) ?? emptyRuntimePluginRow();',
    'return this.plugins.find((row: DesktopPluginRow): boolean => row.id === rowId) ?? emptyRuntimePluginRow();'),
    /线性 find/);
  add('runtimeRow 丢失 plugins 依赖', () => mutate(
    'const rows = this.plugins;\n    if (this.runtimeRowSource !== rows) {\n      const index = new Map<string, DesktopPluginRow>();',
    'const rows: DesktopPluginRow[] = [];\n    if (this.runtimeRowSource !== rows) {\n      const index = new Map<string, DesktopPluginRow>();'),
    /this\.plugins/);
  add('runtimeRow 重复 id 覆盖首个匹配', () => mutate(
    'if (!index.has(row.id)) { index.set(row.id, row); }',
    'index.set(row.id, row);'), /首个匹配/);
  add('runtimeMatches 去掉缓存命中', () => mutate(
    'if (this.runtimeMatchesSource === rows && this.runtimeMatchesFilter === filter) {\n      return this.runtimeMatchRows;\n    }',
    ''), /缓存/);
  add('marketCardKey 回到 JSON.stringify', () => mutate(
    'return this.marketKeyPart(this.source) + this.marketKeyPart(name) +',
    'return JSON.stringify([this.source, name]) +'), /JSON\.stringify/);
  add('marketCardKey 去掉缓存', () => mutate(
    'const cached = this.marketCardKeys.get(cacheKey);',
    'const cached: string | undefined = undefined;'), /缓存/);
  add('marketCardKeys 不再随清单清空', () => mutate('this.marketCardKeys.clear();', '', true), /清空 marketCardKeys/);
  add('marketVersionChoices 回到 find', () => mutate(
    'const entry = this.marketNamedEntry(name);',
    'const entry = this.market.find((item: Object): boolean => getString(item, \'name\') === name);'),
    /marketNamedEntry/);
  add('hover 进入同值守卫丢失', () => mutate(
    'if (hovered && this.hoveredBundleCard === id) { return; }', ''),
    /重复写 @State/);
  add('hover 指针门丢失', () => mutate(
    'private bundleCardHover(id: string, hovered: boolean): void {\n    if (!this.hoverPointer) { return; }',
    'private bundleCardHover(id: string, hovered: boolean): void {'),
    /指针模态门/);
  add('onHoverPointer 写前判等丢失', () => mutate(
    'if (this.hoverPointer !== hover) { this.hoverPointer = hover; }',
    'this.hoverPointer = hover;'), /onHoverPointer/);
  add('paneWidth 写前判等丢失', () => mutate(
    'if (width !== this.paneWidth) { this.paneWidth = width; }',
    'this.paneWidth = width;'), /onAreaChange/);
  add('runtimeFilter 写前判等丢失', () => mutate(
    'if (this.runtimeFilter !== value) { this.runtimeFilter = value; }',
    'this.runtimeFilter = value;'), /过滤框 onChange 必须写前判等/);
  add('RuntimeRowItem 不再查活行', () => mutate(
    'row: this.runtimeRow(rowId),', 'row: emptyRuntimePluginRow(),'), /RuntimeRowItem/);
  add('focusBox 接入回退', () => mutate('.focusBox(desktopFocusBox())', '', true), /焦点环接入数量回退/);
  add('开关丢失胶囊焦点盒（退回通用内缩环）', () => mutate(
    '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)',
    '.focusBox(desktopFocusBox()).focusOnTouch(false)'), /胶囊焦点盒/);
  add('开关胶囊焦点盒缺 focusOnTouch(false)', () => mutate(
    '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)',
    '.focusBox(desktopGeneralSwitchFocusBox())'), /胶囊焦点盒/);
  add('开关胶囊焦点盒被移除', () => mutate(
    '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)'), /胶囊焦点盒/);
  add('ConfigRowDetail 返回按钮缺属性', () => mutate(
    '.focusOnTouch(false)\n        .onFocus((): void => { this.worktreeBackFocused = true; })',
    '\n        .onFocus((): void => { this.worktreeBackFocused = true; })'), /ConfigRowDetail 返回按钮/);
  add('R484 零环弹层行回退通用 focusBox', () => mutate(
    ZERO_RING_FOCUS_ROW, '.focusBox(desktopFocusBox()).focusOnTouch(false)'), /零环焦点盒/);
  add('R484 零环弹层行描边非零', () => mutate(
    ZERO_RING_FOCUS_ROW, '.focusBox({ strokeWidth: LengthMetrics.vp(1) }).focusOnTouch(false)'), /零环焦点盒/);
  add('R484 零环弹层行丢弃 focusBox（保留 focusOnTouch）', () => mutate(
    ZERO_RING_FOCUS_ROW, '.focusOnTouch(false)'), /零环焦点盒/);
  add('R484 零环弹层行缺 focusOnTouch(false)', () => mutate(
    ZERO_RING_FOCUS_ROW, '.focusBox({ strokeWidth: LengthMetrics.vp(0) })'), /焦点环接入数量回退/);
  add('R484 零环焦点盒仅在注释中（不在弹层行内）', () => {
    const without = mutate(ZERO_RING_FOCUS_ROW, '.focusOnTouch(false)');
    return without + '\n// ' + ZERO_RING_FOCUS_ROW + '\n';
  }, /零环焦点盒/);
  add('R484 通用 focusBox 改零环顶数', () => mutate(
    '.focusBox(desktopFocusBox())', '.focusBox({ strokeWidth: LengthMetrics.vp(0) })'), /零环焦点盒/);
  add('rowHoverFill 锚点回退', () => mutate(
    'return this.hoverPointer && current === id ?',
    'return false && current === id ?'), /rowHoverFill/);
  add('插件卡片 pluginCardFill 锚点回退', () => mutate(
    ".backgroundColor(this.pluginCardFill(this.hoveredBundleCard, row.id, 'bundle:' + row.id))",
    '.backgroundColor(this.rowHoverFill(this.hoveredBundleCard, row.id))'),
    /插件卡片 hover 锚点/);
  add('设置卡 pluginCardFill 锚点回退', () => mutate(
    "this.pluginCardFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope), 'basic:' + scope)",
    'this.rowHoverFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope))'),
    /设置卡 hover 锚点/);
  add('pluginCardFill 不再复用 rowHoverFill', () => mutate(
    '    return this.rowHoverFill(hovered, id);\n  }\n',
    '    return Color.Transparent;\n  }\n'), /rowHoverFill/);

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.run();
    } catch (error) {
      console.error(`  ✗ 自检：变异锚点未命中（${arm.name}）：${error instanceof Error ? error.message : String(error)}`);
      bad += 1;
      continue;
    }
    const found = checkPane(mutated);
    const red = found.length > 0 && found.some((message) => arm.expect.test(message));
    console.log(`  ${red ? '✓' : '✗'} ${arm.name} → ${red ? `判红（${found.length} 项）` : '未判红（门禁没牙）'}`);
    if (!red) { bad += 1; }
  }
  const baseline = checkPane(source);
  if (baseline.length > 0) {
    for (const message of baseline) { console.error('  ✗ 基线失败：' + message); }
    process.exit(1);
  }
  if (bad > 0) { process.exit(3); }
  console.log(`PluginsPane 性能门禁 self-test 通过：${arms.length} 个变异体全部判红，基线干净。`);
} else {
  const errors = checkPane(readFileSync(PANE, 'utf8'));
  if (errors.length > 0) {
    for (const message of errors) { console.error('  ✗ ' + message); }
    console.error(`PluginsPane 性能门禁失败（${errors.length} 项）。`);
    process.exit(1);
  }
  console.log('PluginsPane 性能门禁通过：row 索引 / 匹配缓存 / 市场键编码与缓存 / hover 守卫 / 既有锚点不回退。');
}