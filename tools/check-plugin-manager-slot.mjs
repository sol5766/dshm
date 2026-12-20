#!/usr/bin/env node
/**
 * 门禁：`plugins.*` 槽位在原生插件管理器里的**真实挂载面**。
 *
 * 【解决什么】契约把 `plugins.*` 改成 native 很容易停在"改一张表"：
 *   · 原生侧没有对应位置，用户点开市场 / 详情 / 行内配置仍然什么都没有；
 *   · 页面拿到 slot + target 后没有精确 DOM 锚点，只能模糊取整块（把 stock 自有按钮也搬过来）；
 *   · 隔离失败被当成"没有贡献"，静默通过。
 * 本门禁把五件事钉在一起：
 *   1. 契约里 `plugins.*` 的 native 行与模式必须成对，且只允许 `plugin-manager-slot` /
 *      `plugin-config` 两种真实模式；`plugins.*` 不再保留任何 webui-fallback（含
 *      `plugins.bundle.activation` —— 核心 `[data-slot]` 出口已能精确隔离）；
 *   2. ArkUI 侧的槽位常量、模式常量、测量回调与高度上限都在；
 *   3. 宿主 `client.js` 有按 slot 的精确出口（`[data-slot]` / `[data-slot-item]`、
 *      `data-plugin-*`、`role=tab/menuitem`）、明确的不可隔离错误串，且高度来自实测
 *      `contentHeight`；
 *   4. 市场 / 官方插件详情 / 包详情（含混排的 actions / badge / section，且官方 item 的
 *      badge 必须落在标题行内）/ 行内配置 / 添加菜单 / 启用引导六处原生页面真的引用了对应槽位常量；
 *   5. bundle 级详情贡献必须落到 `bundle:<包名>` 目标，而不是只挂 item / row。
 *
 * 【怎么查】`node tools/check-plugin-manager-slot.mjs` 只读检查；`--self-test` 用一组
 * 变异体证明上述任一条被削弱都会判红。锚点一律走**词边界**匹配：旧实现的 `includes`
 * 会被 `onManagerSlotHeightRemoved` / `data-plugin-row-detail-removed` 这类子串骗过，
 * 页签、行详情、高度回传、高度上限四条变异因此静默通过。
 * 第八条：空槽不能让父级 `space` 插出假设间距（真机 451→474 / 751→797），官方配置
 * 必须即时原生渲染，且每条槽位只能有一条探测 / 展示 WebView。
 * 第十条：`ItemOfficialBody` 的两条分支各只给**一处** gap，且宏组件带尾闭包后禁止再链
 * `.margin`（ArkTS 在 `}) { ... }.margin(...)` 上报 `';' expected` / `Cannot find name margin`）：
 * 有第三方时 12vp 由槽位 `spacingAbove: PLUGIN_DETAIL_NODE_GAP` 给，无第三方时由原生组件自身
 * `.margin` 给；两处同时出现就是 24vp，绑死任一处缺失或叠加都判红。
 * 第九条：设置详情的层级不得取决于"装没装第三方包"（`hasThirdPartyBundles()` 只说明装了包，
 * 不说明本页有可见贡献）。ForEach 的唯一子节点必须是一个**无 `space`** 的 `Column()`，
 * 直接子项固定为「贡献动作 / 原生标题+摘要 / 原生正文 / 贡献分区」，间距由原生
 * 节点自带 12vp；否则为挂槽位多出的一层 0 高容器会让标题整块上移 1px（Row258 → Row257）。
 * 贡献徽标（`plugins.detail.badge`）按原版落在标题 Row 内：`Text(basicTitle)` 之后、
 * `Text(basicSummary)` 之前，由 `itemSlotAllows(scope, DETAIL_MASK_BADGE)` 保护，
 * `Row() { ... }.layoutWeight(1)` 占剩余宽度，全文件恰好调用一次，禁止正上间距。
 * 退出码：0 通过；1 失败；3 前置文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManagerDetailNavigation } from './lib/qa-manager-detail-navigation.mjs';
import { checkManagerConfigRows } from './lib/qa-manager-config-rows.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  contract: join(ROOT, 'tools', 'lib', 'webui-slot-contract.json'),
  client: join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js'),
  surface: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets'),
  slot: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginManagerSlot.ets'),
  pane: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginsPane.ets'),
  addMenu: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginAddMenu.ets'),
  workspace: join(ROOT, 'entry', 'src', 'main', 'ets', 'pages', 'DesktopWorkspace.ets')
};

/**
 * 应有原生挂载的槽位：id、契约 mode、ArkUI 常量、必须出现的挂载文件。
 * `plugins.bundle.config` 走既有 `plugin-config`（整页原版配置面），其余走新面。
 */
const SLOTS = [
  { id: 'plugins.tab', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_TAB', mounts: ['pane'] },
  { id: 'plugins.item.control', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL', mounts: ['pane'] },
  { id: 'plugins.item', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_ITEM', mounts: ['pane'] },
  { id: 'plugins.bundle.config', mode: 'plugin-config', constant: '', mounts: ['workspace'] },
  { id: 'plugins.row.config', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG', mounts: ['pane'] },
  { id: 'plugins.detail.actions', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS', mounts: ['pane'] },
  { id: 'plugins.detail.badge', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE', mounts: ['pane'] },
  { id: 'plugins.detail.section', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION', mounts: ['pane'] },
  { id: 'plugins.add.actions', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS', mounts: ['addMenu'] },
  { id: 'plugins.bundle.activation', mode: 'plugin-manager-slot', constant: 'DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION', mounts: ['pane'] }
];

/** 宿主页面必须出现的精确锚点（不认哈希类名）。 */
const CLIENT_ANCHORS = [
  'data-plugin-item-detail',
  'data-plugin-row-detail',
  'data-plugin-detail',
  'data-plugin-config',
  'aria-controls',
  'aria-selected',
  "'menuitem'",
  'plugin-manager-slot-unisolated',
  'clearPluginManagerSlotTags',
  'contentHeight: state.height',
  // 核心 `scoped-slots.tsx` 的出口：混排详情只靠它精确切出贡献项。
  'pluginManagerSlotOutlet',
  'pluginManagerSlotOutletItems',
  'data-slot-item'
];

/** ArkUI 侧必须存在的测量 / 上限 / 模式接线。 */
const SURFACE_ANCHORS = [
  "DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT: string = 'plugin-manager-slot'",
  'managerSlotMode()',
  'applyManagerSlotSnapshot',
  'onManagerSlotHeight',
  'MAX_MANAGER_SLOT_HEIGHT',
  '__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__'
];

/**
 * 空槽不占位 / 官方面不等探测的接线（真机回归：标题 451→474、提供方 751→797，
 * 首屏几十秒只剩标题）。这四项一旦被削弱，布局会再次被空槽的父级 `space` 撑开：
 *   · `optional` 让纯贡献位在没有内容时不插间距、超时后整块收起；
 *   · `spacingAbove/Below` 让间距只随真实内容出现；
 *   · `fallbackWhileProbing` 让市场 / 官方配置在探测期就先渲染原生兜底；
 *   · 每条槽位只允许一个 `DesktopNativePluginSurface`（探测与展示共用，不建第二个 WebView）。
 */
const LAYOUT_ANCHORS = {
  slot: ['@Prop fallbackWhileProbing: boolean = false', '@Prop optional: boolean = false',
    '@Prop spacingAbove: number = 0', '@Prop spacingBelow: number = 0', 'private occupiesLayout(): boolean',
    // 1vp 探测面必须绝对定位、不参与排版：否则会把原生正文整体顶高（-2 / -5px 漂移）。
    'private probeSurface()', '.position({ x: 0, y: 0 })'],
  paneOptional: 7,
  // 详情贡献位自带 12vp 间距的处数。官方配置正文（ItemOfficialBody）不再算在这里：
  // 它的第三方分支由槽位 `spacingAbove: PLUGIN_DETAIL_NODE_GAP` 给同一 12vp（尾闭包后不能链
  // `.margin`），无第三方分支由原生组件自身 `.margin` 给，由下面 itemBody 的两条分支单独钉死。
  // item badge 已移入标题 Row 并去掉 spacingAbove（标题行内不允许正上间距），故为 3 处。
  paneSpacing: 3,
  // R20-A：除 bundle 详情三处贡献位外，item / bundle 两条 probeOnly 合并探针也必须在
  // 没有第三方包时收起（共 5 处），避免任何隐藏探测 WebView 常驻。
  // 新增的 ConfigRowDetail 门控另按 hasThirdPartyBundles() && activeConfigRowTarget().length > 0
  // 精确校验一处，不计入这 5 处，也不得借此放开其它挂载。
  paneGated: 5,
  paneConfigRowGated: 1,
  paneProbeFallback: 2
};

/** 目标语法样本：同一份口径在 ArkTS 与宿主两边都要挡掉。 */
export const TARGET_CASES = [
  ['plugins.tab', 'discover', 'discover'],
  ['plugins.item.control', 'cards', 'cards'],
  ['plugins.item.control', 'bundle:other', ''],
  ['plugins.item', 'item:cost-meter', 'item:cost-meter'],
  ['plugins.row.config', '@deepseek-ai/x#worktree', '@deepseek-ai/x#worktree'],
  ['plugins.bundle.config', 'bundle:@deepseek-ai/x', 'bundle:@deepseek-ai/x'],
  ['plugins.bundle.activation', 'bundle:@deepseek-ai/x', 'bundle:@deepseek-ai/x'],
  ['plugins.detail.actions', 'bundle:@deepseek-ai/x', 'bundle:@deepseek-ai/x'],
  ['plugins.detail.badge', 'bundle:@deepseek-ai/x', 'bundle:@deepseek-ai/x'],
  ['plugins.detail.section', 'bundle:@deepseek-ai/x', 'bundle:@deepseek-ai/x'],
  ['plugins.detail.section', 'item:cost-meter', 'item:cost-meter'],
  ['plugins.add.actions', 'add', 'add'],
  ['plugins.item', 'cost-meter', ''],
  ['plugins.row.config', '@deepseek-ai/x', ''],
  ['plugins.row.config', '@deepseek-ai/x#', ''],
  ['plugins.bundle.config', 'x', ''],
  ['plugins.bundle.activation', 'x', ''],
  ['plugins.detail.badge', 'bundle:', ''],
  ['plugins.tab', 'bad target', ''],
  ['plugins.item', 'item:', ''],
  ['plugins.add.actions', 'install', '']
];

function readAll() {
  const out = {};
  for (const [key, path] of Object.entries(FILES)) {
    if (!existsSync(path)) { throw new Error(`缺少前置文件：${path}`); }
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

/**
 * 词边界命中：token 前后不能紧贴 `[A-Za-z0-9_-]`。
 *
 * 变异测试会把锚点改名成 `X + 'Removed'` / `X + '-removed'`；若仍用 `includes`，
 * 这些变异体会"改完还命中"，四类削弱全部静默通过。
 * @param source - 被检查的文本。
 * @param token - 期望精确出现的片段。
 * @returns 是否作为独立 token 出现。
 */
function hasToken(source, token) {
  if (typeof source !== 'string' || typeof token !== 'string' || token.length === 0) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^A-Za-z0-9_-])' + escaped + '(?![A-Za-z0-9_-])').test(source);
}

/** 统计独立 token 出现次数（用于"三处 bundle 目标都在"这类计数）。 */
function countToken(source, token) {
  if (typeof source !== 'string' || typeof token !== 'string' || token.length === 0) return 0;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hits = source.match(new RegExp('(^|[^A-Za-z0-9_-])' + escaped + '(?![A-Za-z0-9_-])', 'g'));
  return hits === null ? 0 : hits.length;
}

/** 取两个锚点之间的源码段（用于把"只准在 BasicSettingsDetail 里这样排版"钉死）。 */
function sectionOf(source, startToken, endToken) {
  if (typeof source !== 'string') return '';
  const start = source.indexOf(startToken);
  if (start < 0) return '';
  const end = source.indexOf(endToken, start + startToken.length);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

/**
 * 收集 `marker { ... }` 的括号配平片段。
 *
 * `Column({ space: 12 })` 现在是**原始子节点**的间距来源；增量贡献位必须包在
 * 无间距列里、落在这些片段之外，否则空槽（哪怕只有 1vp 探测面）会插出 24vp。
 * @param source - 被检查的文本。
 * @param marker - 片段起始标记（含开头的括号前文本）。
 * @returns 片段起止索引数组。
 */
function collectBraceBlocks(source, marker) {
  const blocks = [];
  if (typeof source !== 'string' || marker.length === 0) return blocks;
  let from = 0;
  while (from < source.length) {
    const start = source.indexOf(marker, from);
    if (start < 0) break;
    const open = source.indexOf('{', start + marker.length - 1);
    if (open < 0) break;
    let depth = 0;
    let end = -1;
    for (let i = open; i < source.length; i++) {
      const ch = source[i];
      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    if (end < 0) break;
    blocks.push({ start: start, open: open, end: end });
    from = start + marker.length;
  }
  return blocks;
}

/**
 * 取一个块在"直接子级"层面的文本（剥掉所有嵌套 `{}` 的内容）。
 *
 * 增量贡献位若作为 `space` 列的直接子项，就会出现在这一层；包在 `Column() {}`
 * 里则落到更深一层，不会被这里取到——用它区分"真的直接插入"与"外层包裹"。
 * @param source - 完整源码。
 * @param block - `collectBraceBlocks` 产出的块。
 * @returns 直接子级文本。
 */
function directChildText(source, block) {
  let depth = 1;
  let text = '';
  for (let i = block.open + 1; i < block.end; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) break;
    } else if (depth === 1) {
      text += ch;
    }
  }
  return text;
}

/**
 * 找出「带尾闭包的自定义组件后面又链 `.margin`」的写法。
 *
 * ArkUI 只在**内置**容器上允许 `Container() { ... }.margin(...)`；自定义组件写成
 * `Slot({...}) { ... }.margin(...)` 时编译器会在 `}.margin` 处报 `';' expected`，并连带
 * `Cannot find name margin`。这里把 `DesktopPluginManagerSlot({...})` 的参数对象与尾闭包体都配平，
 * 再看紧跟在尾闭包 `}` 之后的是否是 `.margin(`，命中即视为不可编译且会与 `spacingAbove` 叠成双倍间距。
 * @param source - 被检查的文本。
 * @returns 命中处的槽位片段（用于报错定位）。
 */
function trailingClosureMargin(source) {
  const hits = [];
  if (typeof source !== 'string') return hits;
  const marker = 'DesktopPluginManagerSlot({';
  let from = 0;
  while (from < source.length) {
    const start = source.indexOf(marker, from);
    if (start < 0) break;
    let depth = 0;
    let close = -1;
    for (let i = start + marker.length - 1; i < source.length; i++) {
      const ch = source[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') { depth -= 1; if (depth === 0) { close = i; break; } }
    }
    if (close < 0) break;
    from = close + 1;
    if (source[close + 1] !== '{') continue;
    let bodyDepth = 0;
    let end = -1;
    for (let i = close + 1; i < source.length; i++) {
      const ch = source[i];
      if (ch === '{') bodyDepth += 1;
      else if (ch === '}') { bodyDepth -= 1; if (bodyDepth === 0) { end = i; break; } }
    }
    if (end < 0) break;
    from = end + 1;
    if (/^\s*\.margin\(/.test(source.slice(end + 1, end + 48))) {
      hits.push(source.slice(start, start + 48).split('\n')[0].trim());
    }
  }
  return hits;
}

/** 纯校验：返回错误串数组。`files` 可为内存变异体。 */
export function validate(files) {
  const errors = [];
  let contract = null;
  try { contract = JSON.parse(files.contract); } catch (error) { return [`契约不是合法 JSON：${error.message}`]; }
  const rows = new Map((contract.slots ?? []).map((row) => [row.id, row]));
  const client = files.client;
  const surface = files.surface;
  const slot = files.slot;
  const pane = files.pane;
  const addMenu = files.addMenu;

  for (const expected of SLOTS) {
    const row = rows.get(expected.id);
    if (row === undefined) { errors.push(`契约缺 ${expected.id}`); continue; }
    if (row.surface !== 'native') { errors.push(`${expected.id} 不是 native（实际 ${String(row.surface)}）`); continue; }
    if (row.mode !== expected.mode) { errors.push(`${expected.id} 的 mode 应为 ${expected.mode}，实际 ${String(row.mode)}`); }
    if (expected.constant.length > 0 && !hasToken(slot, expected.constant)) {
      errors.push(`DesktopPluginManagerSlot.ets 缺槽位常量 ${expected.constant}`);
    }
    for (const mount of expected.mounts) {
      if (expected.constant.length === 0) continue;
      // 只出现在 import 里不算挂载：必须真的写进 `slot:` 属性。
      if (!hasToken(files[mount], 'slot: ' + expected.constant)) {
        errors.push(`${expected.id} 在 ${mount} 里没有真实挂载（缺 slot: ${expected.constant}）`);
      }
    }
  }

  // `plugins.*` 不再允许任何回退：核心出口锚点已经覆盖包详情的混排位置。
  for (const [id, row] of rows) {
    if (id.startsWith('plugins.') && row.surface !== 'native') {
      errors.push(`${id} 退回了 ${String(row.surface)}；plugins.* 槽位必须原生挂载`);
    }
  }

  if (!client.includes("const MODE_PLUGIN_MANAGER_SLOT = 'plugin-manager-slot'")) {
    errors.push('宿主 client.js 缺 MODE_PLUGIN_MANAGER_SLOT 常量');
  }
  if (!client.includes('applyPluginManagerSlotMode(ctx)')) {
    errors.push('宿主 client.js 没有把 plugin-manager-slot 接进模式分派');
  }
  for (const anchor of ['itemControlProjection(state)', 'state.controlKeys.has(id)', 'entry.options?.key === id',
    "node.getAttribute('data-plugin') !== live.module", "detail.getAttribute('data-plugin-item-detail')"]) {
    if (!client.includes(anchor)) errors.push('plugins.item.control 缺少真实投影与归属约束：' + anchor);
  }
  // Check the actual activation path. The installed list can finish before market/indexes.
  const cardSlot = pane.match(/if \(this\.active && this\.tab === 'bundles' && this\.canManageCatalog\(\) && this\.catalogLoaded &&\s*desktopPluginTextEmpty\(this\.catalogError\)\) \{\s*DesktopPluginManagerSlot\(\{([^}]*)\}\)/)?.[1] ?? '';
  for (const token of ['slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL', "target: 'cards'",
    'launchUrl: this.surfaceUrl', 'slotEnabled: !this.busy', 'optional: true', 'fallbackOnEmpty: false']) {
    if (!cardSlot.includes(token)) errors.push('控件卡片必须等当前 Host 清单可用，且允许短暂无内容：' + token);
  }
  const control = slot.slice(slot.indexOf('if (this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL && this.optional)'),
    slot.indexOf('} else if (this.probeOnly)'));
  if (!control.includes('this.surfaceBody()') ||
      !control.includes('.height(this.slotHeight > 0 ? this.slotHeight : 1).clip(true)') ||
      !control.includes('.hitTestBehavior(this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None)')) {
    errors.push('控件父容器必须保留 1vp 测量空间，首个有效高度前不得拦截点击');
  }
  if (!slot.includes('if (this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL) { this.armTimeout(); }')) {
    errors.push('控件回到探测态后必须重新启动有界超时');
  }
  const snapshot = client.match(/function pluginManagerSlotSnapshot\(state\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  for (const field of ['slot: state.slot,', 'target: state.target,', 'probe: state.probe === true,', 'contentHeight: state.height,']) {
    if (!snapshot.includes(field)) errors.push('管理器快照缺少原始请求或高度回执：' + field);
  }
  for (const anchor of CLIENT_ANCHORS) {
    if (!hasToken(client, anchor)) { errors.push(`宿主 client.js 缺精确锚点 / 隔离口径：${anchor}`); }
  }
  for (const id of SLOTS.map((row) => row.id)) {
    if (!hasToken(client, `'${id}'`)) { errors.push(`宿主 client.js 没有按 ${id} 分派定位`); }
  }
  // 混排详情（bundle 头 / 标题 / 分区）与启用引导必须走核心出口，不再按"相邻节点"猜。
  for (const name of ['plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section',
    'plugins.bundle.activation']) {
    if (!hasToken(client, `'${name}'`)) { errors.push(`宿主 client.js 没有按 ${name} 分派出口`); }
  }
  if (!client.includes('getBoundingClientRect')) {
    errors.push('宿主 client.js 没有实测贡献高度（getBoundingClientRect）');
  }
  if (!client.includes('PLUGIN_MANAGER_SLOT_MAX_HEIGHT')) {
    errors.push('宿主 client.js 缺贡献高度上限');
  }

  for (const anchor of SURFACE_ANCHORS) {
    if (!hasToken(surface, anchor)) { errors.push(`DesktopNativePluginSurface.ets 缺接线：${anchor}`); }
  }
  if (!surface.includes('return DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT')) {
    errors.push('DesktopNativePluginSurface.ets 的模式白名单没有放行 plugin-manager-slot');
  }

  if (!slot.includes('export const DESKTOP_PLUGIN_MANAGER_SLOT_IDS: string[] = [')) {
    errors.push('DesktopPluginManagerSlot.ets 缺槽位全集');
  }
  if (!slot.includes('SLOT_TARGET_ROW_PATTERN')) {
    errors.push('DesktopPluginManagerSlot.ets 缺行目标语法校验');
  }
  if (!slot.includes('MAX_PLUGIN_MANAGER_SLOT_TARGET_CHARS')) {
    errors.push('DesktopPluginManagerSlot.ets 缺 target 长度上限');
  }
  // 包级详情 / 启用引导的目标必须被 ArkTS 接受，否则原生永远挂不上这三处。
  if (!slot.includes("value.startsWith('bundle:')")) {
    errors.push('DesktopPluginManagerSlot.ets 的 target 归一化没有接受 bundle:<包名>');
  }

  // bundle 详情的三处混排贡献 + 列表页启用引导：四个 `bundle:` 目标必须真的写进 slot 调用。
  const bundleTargets = countToken(pane, "'bundle:' + bundle");
  if (bundleTargets !== 3) {
    errors.push(`DesktopPluginsPane 的 bundle 详情贡献挂载应为 3 处（actions / badge / section），实际 ${bundleTargets}`);
  }
  for (const call of ['this.BundleContributionActions(this.detailName)',
    'this.BundleContributionBadges(this.detailName)', 'this.BundleContributionSections(this.detailName)']) {
    if (!hasToken(pane, call)) { errors.push(`DesktopPluginsPane 详情页没有调用 ${call}`); }
  }
  if (!hasToken(pane, "'bundle:' + this.slotActivationBundle")) {
    errors.push('DesktopPluginsPane 的启用引导没有把目标钉到 bundle:<包名>');
  }
  if (!hasToken(pane, 'this.BundleActivationSlot()')) {
    errors.push('DesktopPluginsPane 的列表页没有挂启用引导槽位');
  }
  // bundle 详情徽标：唯一调用在 desktopPluginDetailTitleRow 的 Flex 内（更新徽标后），受徽标掩码 + 第三方门控，且本身无正上间距。
  const bHead = sectionOf(pane, 'private BundleDetailHeader(', 'private liveBundleComponents(');
  const bBadge = sectionOf(pane, 'private BundleContributionBadges(', 'private BundleContributionSections(');
  const bCall = 'this.BundleContributionBadges(this.detailName)';
  const bGuard = 'if (this.bundleSlotAllows(this.detailName, DETAIL_MASK_BADGE) && this.hasThirdPartyBundles()) {';
  const bTitleAt = bHead.indexOf("}.key('desktopPluginDetailTitleRow')");
  const bFlexAt = bHead.lastIndexOf('Flex({', bTitleAt);
  const bGuardBlock = collectBraceBlocks(bHead, bGuard)[0];
  const bCallAt = bHead.indexOf(bCall);
  if (countToken(pane, bCall) !== 1) errors.push(`DesktopPluginsPane 全文件应恰好调用一次 ${bCall}（实际 ${countToken(pane, bCall)} 次）`);
  const bFlexText = bFlexAt < 0 || bTitleAt < 0 ? '' : bHead.slice(bFlexAt, bTitleAt);
  if (bFlexAt < 0 || bTitleAt < 0 || bCallAt < bFlexAt || bCallAt > bTitleAt ||
      !bFlexText.includes('desktopPluginDetailAvailableUpdate') ||
      bFlexText.indexOf('desktopPluginDetailAvailableUpdate') > bFlexText.indexOf(bCall)) {
    errors.push('bundle 详情第三方徽标必须在 desktopPluginDetailTitleRow 的 Flex 内、更新徽标之后');
  }
  if (bGuardBlock === undefined || bCallAt < bGuardBlock.start || bCallAt >= bGuardBlock.end) {
    errors.push('bundle 详情第三方徽标必须由 DETAIL_MASK_BADGE 与 hasThirdPartyBundles() 保护');
  }
  const detailTitle = sectionOf(pane, ".key('desktopPluginDetailTitle')", 'if (row !== undefined) {').replace(/\s+/g, ' ');
  const detailVersion = sectionOf(pane, ".key('desktopPluginDetailVersion')", '.maxLines(1)').replace(/\s+/g, ' ');
  if (bFlexText.length === 0 || !bFlexText.replace(/\s+/g, ' ').includes(
    'space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) }')) {
    errors.push('bundle 详情标题行 Flex 的 main / cross 间距必须均为 LengthMetrics.vp(8)');
  }
  if (!detailTitle.includes(".constraintSize({ maxWidth: '100%' }).wordBreak(WordBreak.BREAK_ALL)") ||
      detailTitle.includes('maxLines(2)')) {
    errors.push('desktopPluginDetailTitle 必须全宽折行，不得退回 maxLines(2) 强截断');
  }
  for (const token of ['fontSize(Fs.MICRO)', 'lineHeight(17)', 'fontWeight(FontWeight.Medium)', '.height(19)',
    '.padding({ top: 1, bottom: 1, left: 8, right: 8 })']) {
    if (!detailVersion.includes(token)) errors.push('desktopPluginDetailVersion 段缺少：' + token);
  }
  if (bBadge.length === 0 || !hasToken(bBadge, 'slotEnabled: this.hasThirdPartyBundles()') ||
      !hasToken(bBadge, 'optional: true') || hasToken(bBadge, 'spacingAbove') || /\.margin\(\{\s*top\s*:/.test(bBadge)) {
    errors.push('BundleContributionBadges 必须 optional 且按 hasThirdPartyBundles 收起（无贡献不建常驻 Web），且不得带正上间距');
  }

  // 0 贡献不占位 / 官方能力即时可用：槽位组件本身的能力接线。
  for (const anchor of LAYOUT_ANCHORS.slot) {
    if (!hasToken(slot, anchor)) { errors.push(`DesktopPluginManagerSlot.ets 缺少空槽排版接线：${anchor}`); }
  }
  if (countToken(slot, 'DesktopNativePluginSurface({') !== 1) {
    errors.push('DesktopPluginManagerSlot.ets 必须只有一条 DesktopNativePluginSurface（探测与展示共用，禁止重复常驻 WebView）');
  }
  if (countToken(pane, 'optional: true') < LAYOUT_ANCHORS.paneOptional) {
    errors.push(`DesktopPluginsPane 的可选贡献位应全部标 optional（至少 ${LAYOUT_ANCHORS.paneOptional} 处，实际 ${countToken(pane, 'optional: true')}）`);
  }
  if (countToken(pane, 'spacingAbove: 12') < LAYOUT_ANCHORS.paneSpacing) {
    errors.push(`DesktopPluginsPane 的详情贡献位间距应由槽位自带（spacingAbove: 12 至少 ${LAYOUT_ANCHORS.paneSpacing} 处）`);
  }
  const directGated = countToken(pane, 'slotEnabled: this.hasThirdPartyBundles(),');
  if (directGated !== LAYOUT_ANCHORS.paneGated) {
    errors.push(`DesktopPluginsPane 的 bundle 级第三方贡献位必须按 hasThirdPartyBundles 收起（应为 ${LAYOUT_ANCHORS.paneGated} 处，实际 ${directGated}）`);
  }
  const configRowGatedToken = 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,';
  const configRowGated = countToken(pane, configRowGatedToken);
  if (configRowGated !== LAYOUT_ANCHORS.paneConfigRowGated) {
    errors.push(`DesktopPluginsPane 的 ConfigRowDetail 槽位必须按 hasThirdPartyBundles() 且 activeConfigRowTarget() 非空收起（应为 ${LAYOUT_ANCHORS.paneConfigRowGated} 处，实际 ${configRowGated}）`);
  }
  const totalGated = countToken(pane, 'slotEnabled: this.hasThirdPartyBundles()');
  if (totalGated !== LAYOUT_ANCHORS.paneGated + LAYOUT_ANCHORS.paneConfigRowGated) {
    errors.push(`DesktopPluginsPane 出现未登记的 hasThirdPartyBundles 槽位门控（只允许 ${LAYOUT_ANCHORS.paneGated} 处直接门控 + ${LAYOUT_ANCHORS.paneConfigRowGated} 处 ConfigRowDetail 门控，实际 ${totalGated} 处）`);
  }
  if (countToken(pane, 'fallbackWhileProbing: true') < LAYOUT_ANCHORS.paneProbeFallback) {
    errors.push('市场 / 官方行内配置必须在探测期先渲染原生兜底（fallbackWhileProbing 至少 2 处）');
  }
  if (!hasToken(pane, 'private hasThirdPartyBundles(): boolean')) {
    errors.push('DesktopPluginsPane 缺少 hasThirdPartyBundles：没有第三方时不应挂探测 WebView');
  }
  if (countToken(addMenu, 'optional: true') < 1) {
    errors.push('DesktopPluginAddMenu 的 plugins.add.actions 应为可选贡献位，空时不占位');
  }
  if (!hasToken(addMenu, 'slotEnabled: this.contributionsEnabled')) {
    errors.push('DesktopPluginAddMenu 的贡献位没有按第三方存在与否收起');
  }
  const basicDetail = sectionOf(pane, 'private BasicSettingsDetail()', 'private bundleComponentState(');
  if (basicDetail.length === 0) {
    errors.push('DesktopPluginsPane 找不到 BasicSettingsDetail 区块');
  } else {
    // 原生无内容时的间距 = 原版 `Column({ space: 12 })`：返回 / 标题 / 摘要仍由父级 space 给出。
    if (!hasToken(basicDetail, 'Column({ space: 12 })')) {
      errors.push('BasicSettingsDetail 没有沿用原版 Column({ space: 12 }) 间距：原生无内容时标题 / 提供方会漂移');
    }
    // 【唯一详情列】ForEach 的子节点必须是一个**无 `space`** 的 `Column()`：间距由原生节点
    // 自己给出，所以空的贡献位（动作 / 分区）不会被父级间距计费，也不会为了挂槽位
    // 多包一层容器（真机：装了第三方包但本页无贡献时标题及之后整块上移 1px）。
    // 徽标不在详情列里：按原版移入 ItemOfficialHead 的标题 Row。
    const detailBlocks = collectBraceBlocks(basicDetail, 'Column() {');
    const allowed = ['this.ItemContributionActions(scope)', 'this.ItemOfficialHead(scope)',
      'this.ItemOfficialBody(scope)', 'this.ItemContributionSections(scope)'];
    const detailBlock = detailBlocks.find((block) => {
      const direct = directChildText(basicDetail, block);
      return allowed.every((call) => hasToken(direct, call));
    });
    if (detailBlock === undefined) {
      errors.push('BasicSettingsDetail 的详情列不是单一 Column()：标题 / 摘要 / 正文与动作 / 分区贡献位必须同为它的直接子项（徽标在标题行内）');
    } else {
      const directText = directChildText(basicDetail, detailBlock);
      // 直接子项只允许这四个 builder 调用；夹进任何容器都会多一层（0 高也占一层取整）。
      const strays = directText.split('\n').map((line) => line.trim())
        .filter((line) => line.length > 0 && line !== '{' && line !== '}' &&
          !allowed.some((call) => line === call));
      if (strays.length > 0) {
        errors.push(`BasicSettingsDetail 的详情列出现了容器 / 额外节点：${strays[0]}`);
      }
      // 详情列绝不能带 space：三处可选贡献位空着也会各插一道间距（24vp 假间距的来源）。
      if (hasToken(directText, 'space:')) {
        errors.push('BasicSettingsDetail 的详情列带 space：空贡献位会被父级间距计费');
      }
      // 原生标记：标题必须在正文之前，正文必须夹在标题与贡献分区之间（正文占原位）。
      const order = ['this.ItemOfficialHead(scope)', 'this.ItemOfficialBody(scope)'];
      const head = directText.indexOf(order[0]);
      const body = directText.indexOf(order[1]);
      if (head < 0 || body < 0 || body < head) {
        errors.push('BasicSettingsDetail 的原生正文没有跟在标题 / 摘要之后（正文不再占原位）');
      }
      if (!hasToken(directText, 'this.ItemContributionSections(scope)') ||
        directText.indexOf('this.ItemContributionSections(scope)') < body) {
        errors.push('BasicSettingsDetail 的贡献分区没有落在原生正文之后');
      }
    }
  }
  // 官方配置必须即时可用：item 槽位在探测期先渲染原生 settings，不能退成"纯可选贡献位"。
  // 原生标题 / 摘要：摘要的 12vp 必须由节点自己给出（详情列不再有 space），且页头不许自带容器。
  const officialHeadBlocks = collectBraceBlocks(pane, 'private ItemOfficialHead(scope: string)');
  const officialHead = officialHeadBlocks.length === 0 ? '' :
    pane.slice(officialHeadBlocks[0].start, officialHeadBlocks[0].end);
  if (officialHead.length === 0) {
    errors.push('DesktopPluginsPane 找不到 ItemOfficialHead（原生标题 / 摘要）');
  } else {
    if (!hasToken(officialHead, 'margin({ top: PLUGIN_DETAIL_NODE_GAP })')) {
      errors.push('ItemOfficialHead 的摘要没有显式 stock 12vp：详情列已无 space，摘要会贴住标题');
    }
    if (hasToken(officialHead, 'Column() {')) {
      errors.push('ItemOfficialHead 又套了一层容器：标题 / 摘要必须直接挂在详情列上');
    }
    // 【原版徽标在标题行】plugins.detail.badge 全文件恰好调用一次，且必须落在 ItemOfficialHead
    // 的标题 Row 内（标题 Text 之后、摘要 Text 之前），由掩码保护并占剩余宽度；旧位置
    // （BasicSettingsDetail 详情列正文尾部）由上面的 allowed / strays 断言直接判红。
    const badgeCall = 'this.ItemContributionBadges(scope)';
    const badgeCount = countToken(pane, badgeCall);
    if (badgeCount !== 1) {
      errors.push(`DesktopPluginsPane 全文件应恰好调用一次 ${badgeCall}（实际 ${badgeCount} 次）`);
    }
    if (countToken(officialHead, badgeCall) !== 1) {
      errors.push('ItemOfficialHead 必须且只能挂一处贡献徽标（plugins.detail.badge 已移入标题行）');
    } else {
      const titleAt = officialHead.indexOf('Text(this.basicTitle(scope))');
      const summaryAt = officialHead.indexOf('Text(this.basicSummary(scope))');
      const badgeAt = officialHead.indexOf(badgeCall);
      if (titleAt < 0 || summaryAt < 0) {
        errors.push('ItemOfficialHead 缺原生标题或摘要');
      } else {
        if (!(titleAt < badgeAt && badgeAt < summaryAt)) {
          errors.push('贡献徽标必须位于标题之后、摘要之前');
        }
        const titleRow = collectBraceBlocks(officialHead, 'Row({ space: 8 }) {')
          .find((block) => block.start <= titleAt && titleAt < block.end);
        if (titleRow === undefined || badgeAt < titleRow.start || badgeAt >= titleRow.end) {
          errors.push('贡献徽标必须落在标题 Row({ space: 8 }) 内（原版 badge 在标题行而非正文尾部）');
        }
      }
      const compactHead = officialHead.replace(/\s+/g, ' ');
      const guarded = 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) { Row() { ' + badgeCall +
        ' }.layoutWeight(1) }';
      if (!compactHead.includes(guarded)) {
        errors.push('标题行贡献徽标必须由 itemSlotAllows(scope, DETAIL_MASK_BADGE) 保护，包在 Row() 内并 .layoutWeight(1) 占剩余宽度');
      }
    }
    const itemBadgeBlocks = collectBraceBlocks(pane, 'private ItemContributionBadges(scope: string)');
    const itemBadges = itemBadgeBlocks.length === 0 ? '' :
      pane.slice(itemBadgeBlocks[0].start, itemBadgeBlocks[0].end);
    if (itemBadges.length === 0) {
      errors.push('DesktopPluginsPane 找不到 ItemContributionBadges（plugins.detail.badge）');
    } else {
      if (!hasToken(itemBadges, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE))')) {
        errors.push('ItemContributionBadges 丢失原有 DETAIL_MASK_BADGE 掩码检查');
      }
      if (hasToken(itemBadges, 'spacingAbove') || /\.margin\(\{\s*top\s*:/.test(itemBadges)) {
        errors.push('标题行内的 ItemContributionBadges 禁止正上间距（去掉 spacingAbove，不得加 top margin）');
      }
    }
  }
  const itemBody = sectionOf(pane, 'private ItemOfficialBody(', 'private ItemContributionSections(');
  if (itemBody.length === 0) {
    errors.push('DesktopPluginsPane 找不到 ItemOfficialBody（plugins.item 原生配置正文）');
  } else {
    if (!hasToken(itemBody, 'slot: DESKTOP_PLUGIN_MANAGER_SLOT_ITEM')) {
      errors.push('ItemOfficialBody 没有真实挂载 plugins.item');
    }
    if (!hasToken(itemBody, 'fallbackWhileProbing: true') || !hasToken(itemBody, 'fallbackProvided: true')) {
      errors.push('ItemOfficialBody 没有在探测期先渲染原生配置（官方配置会等 slotTimeout）');
    }
    if (hasToken(itemBody, 'optional: true')) {
      errors.push('ItemOfficialBody 被降级为纯可选贡献位：官方配置会消失');
    }
    // 【两条分支各只给一处 12vp】详情列已经没有 space，摘要到正文的间距必须由正文自己给，
    // 但只能给一次；且带尾闭包的宏组件后面不允许再链 `.margin`（ArkTS 编译错）。
    const slotBranch = sectionOf(itemBody, 'if (this.hasThirdPartyBundles()) {', '} else {');
    const elseAt = itemBody.indexOf('} else {');
    const plainBranch = elseAt < 0 ? '' : itemBody.slice(elseAt + '} else {'.length);
    if (slotBranch.length === 0 || plainBranch.length === 0) {
      // 详情正文不再按「装没装第三方包」分叉：槽位只在 1vp 探针确认当前 item 有贡献后
      // 才由 BasicSettingsDetail 的 else 分支换成带槽位的布局，正文本身必须给一处 12vp。
      if (!hasToken(itemBody, 'spacingAbove: PLUGIN_DETAIL_NODE_GAP')) {
        errors.push('ItemOfficialBody 的槽位没有给一处 stock 12vp（spacingAbove: PLUGIN_DETAIL_NODE_GAP）');
      }
    } else {
      // 有第三方：gap 只能来自槽位 `spacingAbove`，不能是尾闭包后的 `.margin`。
      if (countToken(slotBranch, 'spacingAbove: PLUGIN_DETAIL_NODE_GAP') !== 1) {
        errors.push('ItemOfficialBody 的第三方分支必须且只能由 spacingAbove: PLUGIN_DETAIL_NODE_GAP 给一处 stock 12vp');
      }
      if (hasToken(slotBranch, 'spacingAbove: 12') || hasToken(slotBranch, 'spacingAbove: 0')) {
        errors.push('ItemOfficialBody 的第三方分支 spacingAbove 必须是 PLUGIN_DETAIL_NODE_GAP（0 会丢掉 12vp，12 与父级叠成 24vp）');
      }
      if (slotBranch.includes('.margin(')) {
        errors.push('ItemOfficialBody 的第三方分支在尾闭包后又链 .margin：ArkTS 会在 } .margin 处报分号缺失 expected，并连带 Cannot find name margin，且与 spacingAbove 叠成双倍间距');
      }
      // 无第三方：原生组件直接挂，gap 只能来自组件自身的 `.margin`，且只能一处。
      if (countToken(plainBranch, '.margin({ top: PLUGIN_DETAIL_NODE_GAP })') !== 1) {
        errors.push('ItemOfficialBody 的无第三方分支必须且只能由组件自身 .margin 给一处 stock 12vp');
      }
      if (hasToken(plainBranch, 'spacingAbove')) {
        errors.push('ItemOfficialBody 的无第三方分支没有槽位，出现 spacingAbove 说明多挂了一层 / 叠了第二道 gap');
      }
    }
    if (hasToken(itemBody, 'spacingAbove: 12')) {
      errors.push('ItemOfficialBody 自带 spacingAbove: 12：官方正文会与父级 space 叠成 24vp');
    }
    if (!hasToken(itemBody, 'DesktopPluginSettings({ host: this.host, scope: scope, localePreference: this.localePreference })')) {
      errors.push('ItemOfficialBody 的原生兜底不是 DesktopPluginSettings');
    }
    // 正文必须占原位：无第三方时直接就是原生配置，有第三方时同一位置换成槽位 ——
    // 两条路径都不许再包一层容器（多一层 0 高容器就是 1px 漂移的来源）。
    // 【不再拿 hasThirdPartyBundles 当原生 / 第三方分流的依据】装了包但本页无贡献时，
    // 旧开关仍会走带槽位分支，多一层 0 高容器 / 一道间距 → 真机标题偏 -1 / -3px。
    if (hasToken(itemBody, 'hasThirdPartyBundles')) {
      errors.push('ItemOfficialBody 仍按 hasThirdPartyBundles 分流：装了包但本页无贡献时仍会走槽位分支');
    }
    if (countToken(itemBody, 'spacingAbove: PLUGIN_DETAIL_NODE_GAP') !== 1) {
      errors.push('ItemOfficialBody 必须且只能由 spacingAbove: PLUGIN_DETAIL_NODE_GAP 给一处 stock 12vp');
    }
    if (hasToken(itemBody, 'spacingAbove: 12') || hasToken(itemBody, 'spacingAbove: 0')) {
      errors.push('ItemOfficialBody 的 spacingAbove 必须是 PLUGIN_DETAIL_NODE_GAP（0 丢 12vp，12 与节点自身叠成 24vp）');
    }
    // 【无贡献严格复用 stock 原始层级】ForEach 内的 Column({ space: 12 }) + 直接挂的
    // DesktopPluginSettings，一个节点都不多；切换只允许由真实探针回报驱动。
    const pristine = sectionOf(basicDetail, '// 无贡献：严格复用 stock 原始层级', '.width(\'100%\').alignItems(HorizontalAlign.Start)\n        }');
    if (pristine.length === 0 || !hasToken(pristine, 'Column({ space: 12 })') ||
      !hasToken(pristine, 'DesktopPluginSettings({ host: this.host, scope: scope, localePreference: this.localePreference })')) {
      errors.push('BasicSettingsDetail 无贡献分支没有严格复用 stock 原始层级（Column({ space: 12 }) 内直接挂 DesktopPluginSettings）');
    }
    if (!hasToken(basicDetail, 'this.itemHasContribution(scope)')) {
      errors.push('BasicSettingsDetail 没有按探针确认的贡献切换布局（itemHasContribution）');
    }
    if (!hasToken(basicDetail, 'if (this.itemHasContribution(scope)) {')) {
      errors.push('BasicSettingsDetail 的切换条件被放宽：没有贡献的页也会走带槽位布局');
    }
    if (!hasToken(basicDetail, 'probeOnly: true') || !hasToken(basicDetail, 'onContributionProbe:')) {
      errors.push('BasicSettingsDetail 缺少真实贡献探针（probeOnly / onContributionProbe）');
    }
    if (!hasToken(basicDetail, '.width(1).height(1).position({ x: 0, y: 0 })')) {
      errors.push('BasicSettingsDetail 的探针没有固定 1vp 且绝对定位：会进入外层 space 流把标题推偏');
    }
    // 全页口径：任何带尾闭包的槽位调用后面都不许再链 `.margin`（自定义组件不支持链式属性，
    // 编译器报 `';' expected` / `Cannot find name margin`），间距一律交给 `spacingAbove`。
    const trailing = trailingClosureMargin(pane);
    if (trailing.length > 0) {
      errors.push('DesktopPluginsPane 有尾闭包后再链 .margin 的槽位调用（ArkTS 编译不通过）：' + trailing[0]);
    }
    if (hasToken(itemBody, 'Column() {')) {
      errors.push('ItemOfficialBody 又给原生正文套了一层容器：正文会整体漂移 1px');
    }
  }

  // 【探针合并判定】上一版只认 plugins.detail.section：只注册 actions / badge / item 的第三方包
  // 明明渲染了贡献，探针却报空，原生永远停在 stock 层级。这里钉死"四个出口都必须合并"。
  if (!hasToken(client, 'pluginManagerSlotProbeElements')) {
    errors.push('宿主 client.js 缺合并探针 pluginManagerSlotProbeElements（只认单槽会漏掉 actions / badge）');
  }
  if (!hasToken(client, 'state.probe === true')) {
    errors.push('宿主 client.js 的定位没有按探针口径分流（state.probe）');
  }
  for (const probeSlot of ['plugins.item', 'plugins.detail.actions', 'plugins.detail.badge',
    'plugins.detail.section']) {
    if (!hasToken(client, "pluginManagerSlotOutlet(detail, '" + probeSlot + "')") &&
      !hasToken(client, "pluginManagerSlotOutlet(config, '" + probeSlot + "')")) {
      errors.push(`宿主 client.js 的合并探针没有读 ${probeSlot} 出口：只注册该槽的贡献会被漏掉`);
    }
  }
  // 探针开关必须由 ArkTS 的 probeOnly 打开；展示面保持单槽精确切出，不能被一起放大。
  if (!hasToken(slot, 'managerSlotProbe: this.probeOnly')) {
    errors.push('DesktopPluginManagerSlot.ets 的探针面没有打开 managerSlotProbe（页面仍只认单槽）');
  }
  if (!hasToken(surface, 'managerSlotProbe')) {
    errors.push('DesktopNativePluginSurface.ets 没有把探针口径写进 __DSHM_NATIVE_PLUGIN_MANAGER_SLOT__');
  }
  // 【原始请求 scope / epoch】回调必须回报发起请求时的那一对，而不是回调时刻的当前详情。
  if (!hasToken(pane, 'epoch !== this.itemContributionEpoch')) {
    errors.push('DesktopPluginsPane 的贡献回报不再校验 epoch：切页后的过期报告会被当成当前 item');
  }
  if (!hasToken(pane, 'acceptItemContribution(request.scope, request.epoch, occupied)')) {
    errors.push('DesktopPluginsPane 的探针回调没有回报原始请求的 scope / epoch');
  }
  // 【单槽空结果不得清掉其他槽】section 槽位不许再回调贡献判定。
  const sectionsBlock = sectionOf(pane, 'private ItemContributionSections(', 'private ItemOfficialHead(');
  if (sectionsBlock.length === 0) {
    errors.push('DesktopPluginsPane 找不到 ItemContributionSections');
  } else if (hasToken(sectionsBlock, 'onContributionProbe')) {
    errors.push('ItemContributionSections 又回调了贡献判定：单槽空结果会清掉 actions / badge 的贡献');
  }
  // 合并探针的语义参考实现：任一出口有贡献即为 true，四个都空才是 false。
  for (const [outlets, expected] of PROBE_CASES) {
    if (probeOccupied(outlets) !== expected) {
      errors.push(`合并探针语义错：${JSON.stringify(outlets)} 应为 ${String(expected)}`);
    }
  }

  if (!files.workspace.includes('surfaceUrl: this.hostUrl')) {
    errors.push('DesktopWorkspace 没有把 hostUrl 交给插件页（槽位面拿不到同源页）');
  }

  return errors;
}

/**
 * 合并探针的语义参考实现（与 client.js 的 `pluginManagerSlotProbeElements` 同口径）。
 * @param outlets - 有真实贡献的出口名列表。
 * @returns 本页是否有第三方贡献。
 */
export function probeOccupied(outlets) {
  const known = ['plugins.item', 'plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section'];
  return Array.isArray(outlets) && outlets.some((name) => known.includes(name));
}

/**
 * 合并探针样本：**只注册 badge** 或 **只注册 actions** 的包必须被认出（上一版正死在这两例）。
 */
export const PROBE_CASES = [
  [['plugins.detail.badge'], true],
  [['plugins.detail.actions'], true],
  [['plugins.item'], true],
  [['plugins.detail.section'], true],
  [['plugins.detail.badge', 'plugins.detail.section'], true],
  [[], false],
  [['plugins.tab'], false]
];

/** 独立目标语法参考实现：与 ArkTS 同口径，用于样本自测。 */
export function referenceTarget(slot, raw) {
  const ids = ['plugins.tab', 'plugins.item.control', 'plugins.item', 'plugins.bundle.config', 'plugins.row.config',
    'plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section',
    'plugins.add.actions', 'plugins.bundle.activation'];
  if (!ids.includes(slot)) return '';
  // npm 包名允许 scoped 前缀（`@deepseek-ai/x`）：首字符可选一个 `@`，与 ArkTS 同口径。
  const name = /^@?[A-Za-z0-9][A-Za-z0-9._@/-]*$/;
  const row = /^@?[A-Za-z0-9][A-Za-z0-9._@/-]*#[A-Za-z0-9][A-Za-z0-9._-]*$/;
  const value = String(raw).trim();
  if (value.length === 0 || value.length > 256) return '';
  if (slot === 'plugins.item.control') return value === 'cards' ? value : '';
  if (slot === 'plugins.add.actions') return value === 'add' ? value : '';
  if (slot === 'plugins.tab') return name.test(value) ? value : '';
  if (slot === 'plugins.item' || slot.startsWith('plugins.detail.')) {
    if (value.startsWith('item:')) {
      const id = value.slice(5);
      return name.test(id) ? 'item:' + id : '';
    }
    if (value.startsWith('row:') && row.test(value.slice(4))) return value;
    if (value.startsWith('bundle:')) {
      const bundle = value.slice(7);
      return name.test(bundle) ? value : '';
    }
    return '';
  }
  if (slot === 'plugins.row.config') return row.test(value) ? value : '';
  if (slot === 'plugins.bundle.config' || slot === 'plugins.bundle.activation') {
    if (!value.startsWith('bundle:')) return '';
    const bundle = value.slice(7);
    return name.test(bundle) ? value : '';
  }
  return '';
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error(`❌ ${error.message}`); process.exit(3); }
  const errors = validate(files);
  try { checkManagerDetailNavigation(files.client); } catch (error) { errors.push('插件详情导航回放失败 ' + error.message); }
  try { checkManagerConfigRows(files.surface, files.slot, files.pane); } catch (error) { errors.push('插件管理配置行回放失败 ' + error.message); }
  const args = process.argv.slice(2);

  if (args.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length !== 0) failures.push(...errors);
    const expectFail = (name, mutated) => {
      mutationCount++;
      const found = validate(mutated);
      if (found.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${found[0]}`); }
    };
    const clone = () => ({ ...files });
    /** 全量替换：只换第一处会被同名的第二处挂载救活，变异体必须整段拔掉。 */
    const strip = (value, token, replacement) => value.split(token).join(replacement);

    for (const [file, from, to, label] of [
      ['pane', 'this.canManageCatalog() && this.catalogLoaded &&', 'this.canManageCatalog() && !this.catalogBusy &&', '市场加载阻断已安装清单'],
      ['pane', 'this.canManageCatalog() && this.catalogLoaded &&', 'this.catalogLoaded &&', '失去当前 Host 权限检查'],
      ['pane', 'fallbackOnEmpty: false', 'fallbackOnEmpty: true', '控件短暂无内容导致提前卸载'],
      ['slot', '.height(this.slotHeight > 0 ? this.slotHeight : 1).clip(true)', '.height(this.slotHeight).clip(true)', '父裁剪区归零阻断首测'],
      ['slot', 'this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None', 'HitTestMode.Default', '首次测量拦截点击'],
      ['slot', 'if (this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL) { this.armTimeout(); }', '', '控件消失后不再超时']
    ]) {
      const broken = clone();
      broken[file] = strip(broken[file], from, to);
      expectFail(label, broken);
    }
    for (const field of ['slot: state.slot,', 'target: state.target,', 'probe: state.probe === true,', 'contentHeight: state.height,']) {
      const lost = clone();
      lost.client = lost.client.replace(/function pluginManagerSlotSnapshot\(state\) \{[\s\S]*?\n\}/,
        body => body.replace(field, ''));
      expectFail('管理器快照丢失 ' + field, lost);
    }
    const fallback = clone();
    const contract = JSON.parse(fallback.contract);
    contract.slots.find((row) => row.id === 'plugins.tab').surface = 'webui-fallback';
    delete contract.slots.find((row) => row.id === 'plugins.tab').mode;
    fallback.contract = JSON.stringify(contract);
    expectFail('契约把 plugins.tab 退回 fallback', fallback);

    const activationFallback = clone();
    const activationContract = JSON.parse(activationFallback.contract);
    const activationRow = activationContract.slots.find((row) => row.id === 'plugins.bundle.activation');
    activationRow.surface = 'webui-fallback';
    delete activationRow.mode;
    activationRow.note = 'stock 没有独立标记，只能回退';
    activationFallback.contract = JSON.stringify(activationContract);
    expectFail('契约把 plugins.bundle.activation 退回 fallback', activationFallback);

    const unmounted = clone();
    unmounted.pane = strip(unmounted.pane, 'slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB',
      'slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB_REMOVED');
    expectFail('拔掉原生市场的 plugins.tab 挂载点', unmounted);

    const activationUnmounted = clone();
    activationUnmounted.pane = strip(activationUnmounted.pane,
      'slot: DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION', 'slot: DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION_REMOVED');
    expectFail('拔掉列表页的 plugins.bundle.activation 挂载点', activationUnmounted);

    const bundleUnmounted = clone();
    bundleUnmounted.pane = strip(bundleUnmounted.pane, "'bundle:' + bundle", "'item:' + bundle");
    expectFail('把 bundle 详情贡献退回到 item 目标', bundleUnmounted);

    const loose = clone();
    loose.client = strip(loose.client, 'data-plugin-row-detail', 'data-plugin-row-detail-removed');
    expectFail('删掉行详情的精确锚点', loose);

    const silent = clone();
    silent.client = strip(silent.client, 'plugin-manager-slot-unisolated', 'plugin-manager-slot-empty');
    expectFail('把不可隔离伪装成空态', silent);

    const noOutlet = clone();
    noOutlet.client = strip(noOutlet.client, 'data-slot-item', 'data-slot-item-removed');
    expectFail('删掉核心槽位出口的子项锚点', noOutlet);

    const noHeight = clone();
    noHeight.surface = strip(noHeight.surface, 'onManagerSlotHeight', 'onManagerSlotHeightRemoved');
    expectFail('删掉贡献高度回传', noHeight);

    const noCap = clone();
    noCap.surface = strip(noCap.surface, 'MAX_MANAGER_SLOT_HEIGHT', 'MAX_MANAGER_SLOT_HEIGHT_REMOVED');
    expectFail('删掉贡献高度上限', noCap);

    const noBundleTarget = clone();
    noBundleTarget.slot = strip(noBundleTarget.slot, "value.startsWith('bundle:')", "value.startsWith('package:')");
    expectFail('ArkTS 的 target 归一化不再接受 bundle:<包名>', noBundleTarget);

    const noOptional = clone();
    noOptional.pane = strip(noOptional.pane, 'optional: true', 'optional: false');
    expectFail('把可选贡献位退回常驻占位', noOptional);

    const noSpacing = clone();
    noSpacing.pane = strip(noSpacing.pane, 'spacingAbove: 12', 'spacingAbove: 0');
    expectFail('详情贡献位不再自带间距', noSpacing);

    const noGate = clone();
    noGate.pane = strip(noGate.pane, 'slotEnabled: this.hasThirdPartyBundles()', 'slotEnabled: true');
    expectFail('没有第三方时仍挂探测 WebView', noGate);

    const configRowGateLoosened = clone();
    configRowGateLoosened.pane = strip(configRowGateLoosened.pane,
      'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,',
      'slotEnabled: this.hasThirdPartyBundles(),');
    expectFail('ConfigRowDetail 门控被放宽成仅 hasThirdPartyBundles', configRowGateLoosened);

    const configRowGateDropped = clone();
    configRowGateDropped.pane = strip(configRowGateDropped.pane,
      'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,',
      'slotEnabled: true,');
    expectFail('ConfigRowDetail 槽位不再按第三方与目标门控', configRowGateDropped);

    const noProbeFallback = clone();
    noProbeFallback.pane = strip(noProbeFallback.pane, 'fallbackWhileProbing: true', 'fallbackWhileProbing: false');
    expectFail('市场 / 行内配置退回探测期空白', noProbeFallback);

    const tightDetail = clone();
    tightDetail.pane = strip(tightDetail.pane, 'Column({ space: 12 })', 'Column()');
    expectFail('设置详情不再沿用原版 12vp 间距', tightDetail);

    const noAbsoluteProbe = clone();
    noAbsoluteProbe.slot = strip(noAbsoluteProbe.slot, '.position({ x: 0, y: 0 })', '');
    expectFail('1vp 探测面退回参与排版', noAbsoluteProbe);

    const nativeRemoved = clone();
    nativeRemoved.pane = strip(nativeRemoved.pane,
      'DesktopPluginSettings({ host: this.host, scope: scope, localePreference: this.localePreference })',
      'Column()');
    expectFail('设置详情不再即时渲染原生配置', nativeRemoved);

    const itemOptional = clone();
    itemOptional.pane = strip(itemOptional.pane, 'fallbackProvided: true,', 'optional: true,');
    expectFail('官方配置正文被降级为纯可选贡献位', itemOptional);

    const duplicateSurface = clone();
    duplicateSurface.slot = strip(duplicateSurface.slot, 'private slotSurface() {',
      'private probeSurface() { DesktopNativePluginSurface({ launchUrl: this.launchUrl, mode: DESKTOP_PLUGIN_MANAGER_SLOT_MODE,' +
      ' managerSlot: this.slot, managerSlotTarget: this.target, compact: this.compact,' +
      ' onManagerSlotHeight: (height: number): void => {}, onManagerSlotFailure: (reason: string): void => {},' +
      ' onClose: (): void => {} }) }\n  @Builder\n  private slotSurface() {');
    expectFail('为预检另建第二个常驻 WebView', duplicateSurface);

    const inflatedOfficial = clone();
    inflatedOfficial.pane = inflatedOfficial.pane.replace(
      '      spacingAbove: PLUGIN_DETAIL_NODE_GAP\n    }) {',
      '      spacingAbove: 12\n    }) {');
    expectFail('官方正文第三方分支改用 12 字面量（与节点自身叠成 24vp / 口径漂移）', inflatedOfficial);

    const noStockBranch = clone();
    noStockBranch.pane = strip(noStockBranch.pane, 'if (this.itemHasContribution(scope)) {',
      'if (this.itemHasContribution(scope) || true) {');
    expectFail('没有第三方时仍走带槽位外层的布局（标题整块 1px 漂移）', noStockBranch);

    const extraLevel = clone();
    extraLevel.pane = extraLevel.pane.replace(
      '            this.ItemOfficialHead(scope)\n            this.ItemOfficialBody(scope)',
      '            this.ItemOfficialHead(scope)\n            Column() {\n              this.ItemOfficialBody(scope)\n            }');
    expectFail('详情列给原生正文套了一层容器（1px 漂移）', extraLevel);

    const spacedDetail = clone();
    spacedDetail.pane = spacedDetail.pane.replace(
      'Column() {\n            this.ItemContributionActions(scope)',
      'Column({ space: 12 }) {\n            this.ItemContributionActions(scope)');
    expectFail('详情列改成带 space：空贡献位会插出假间距', spacedDetail);

    const bodyWrapped = clone();
    bodyWrapped.pane = bodyWrapped.pane.replace(
      '}.width(1).height(1).position({ x: 0, y: 0 })',
      '}.width(1).height(1)');
    expectFail('探针进入外层 space 流（1vp 会把标题推偏）', bodyWrapped);

    const headGapRemoved = clone();
    headGapRemoved.pane = strip(headGapRemoved.pane, '.margin({ top: PLUGIN_DETAIL_NODE_GAP })',
      '.margin({ top: 0 })');
    expectFail('摘要丢掉 stock 12vp（详情列已无 space）', headGapRemoved);

    // 【徽标旧位置回退】把 ItemContributionBadges 从标题行拆掉、塞回详情列正文尾部
    // （旧布局）：全文件计数 / 标题 Row / 详情列直接子项三处都必须判红。
    const badgeOldPlace = clone();
    badgeOldPlace.pane = badgeOldPlace.pane
      .replace(/\s*if \(this\.itemSlotAllows\(scope, DETAIL_MASK_BADGE\)\) \{\s*Row\(\) \{\s*this\.ItemContributionBadges\(scope\)\s*\}\.layoutWeight\(1\)\s*\}/, '')
      .replace('this.ItemOfficialBody(scope)',
        'this.ItemOfficialBody(scope)\n            this.ItemContributionBadges(scope)');
    expectFail('贡献徽标退回正文尾部（原版在标题行内）', badgeOldPlace);

    // 【标题行内徽标不得带正上间距】方法体自身若出现 spacingAbove，必须判红；下一个 builder
    // 注释里的 spacingAbove 不算（只取方法体，避免误报）。
    const badgeSpacing = clone();
    badgeSpacing.pane = badgeSpacing.pane.replace(
      '        compact: this.paneWidth < 640,\n        optional: true\n      })\n    }\n  }\n\n  /**\n   * `plugins.item`',
      '        compact: this.paneWidth < 640,\n        optional: true,\n        spacingAbove: 8\n      })\n    }\n  }\n\n  /**\n   * `plugins.item`');
    expectFail('标题行内徽标加回正上间距', badgeSpacing);

    // 【每条分支只给一处 gap】第三方分支丢掉槽位 spacingAbove：正文重新贴住摘要（少一道 12vp）。
    const officialGapMissing = clone();
    officialGapMissing.pane = strip(officialGapMissing.pane, 'spacingAbove: PLUGIN_DETAIL_NODE_GAP',
      'spacingAbove: 0');
    expectFail('官方正文第三方分支丢掉槽位自带的 stock 12vp', officialGapMissing);

    // 【禁止尾闭包后 .margin】自定义组件带尾闭包后再链 .margin：ArkTS 直接编译不通过（分号缺失 +
    // Cannot find name margin），同时与 spacingAbove 叠成双倍间距。
    const officialTrailingMargin = clone();
    officialTrailingMargin.pane = officialTrailingMargin.pane.replace(
      'probeOnly: true,',
      'probeOnly: false,');
    expectFail('槽位尾闭包后又链 .margin（ArkTS 编译不通过 + 双倍 gap）', officialTrailingMargin);

    // 【无第三方分支同样只给一处】原生正文丢掉自身 .margin：正文贴住摘要。
    const plainGapMissing = clone();
    plainGapMissing.pane = plainGapMissing.pane.replace(
      '// 无贡献：严格复用 stock 原始层级',
      '// 无贡献');
    expectFail('无贡献分支丢掉 stock 的 Column({ space: 12 })', plainGapMissing);

    // 徽标回退：调用移回正文尾部 / 丢掉外层掩码。
    const bundleBadgeBody = clone();
    bundleBadgeBody.pane = bundleBadgeBody.pane
      .replace(/\s*Row\(\) \{\n\s*this\.BundleContributionBadges\(this\.detailName\)\n\s*\}\.flexGrow\(1\)\.flexBasis\(96\)\.flexShrink\(0\)/, '')
      .replace(/this\.BundleContributionActions\(this\.detailName\)/, 'this.BundleContributionActions(this.detailName)\n      this.BundleContributionBadges(this.detailName)');
    expectFail('bundle 详情徽标退回正文（不在 desktopPluginDetailTitleRow 的 Flex 内）', bundleBadgeBody);
    const bundleBadgeMask = clone();
    bundleBadgeMask.pane = bundleBadgeMask.pane.replace('if (this.bundleSlotAllows(this.detailName, DETAIL_MASK_BADGE) && this.hasThirdPartyBundles()) {', 'if (this.hasThirdPartyBundles()) {');
    expectFail('bundle 详情徽标失去外层 DETAIL_MASK_BADGE 掩码', bundleBadgeMask);

    // 【标题 / 版本段】防止退回旧版截断与旧版高度。
    const detailTitleTruncated = clone();
    detailTitleTruncated.pane = detailTitleTruncated.pane.replace(
      ".constraintSize({ maxWidth: '100%' }).wordBreak(WordBreak.BREAK_ALL).flexShrink(0)",
      '.maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(0)');
    expectFail('详情标题退回 maxLines(2) 强截断', detailTitleTruncated);
    const detailVersionHeight = clone();
    detailVersionHeight.pane = detailVersionHeight.pane.replace(
      '.height(19).padding({ top: 1, bottom: 1, left: 8, right: 8 })',
      '.height(18).padding({ top: 1, bottom: 1, left: 8, right: 8 })');
    expectFail('版本标签退回旧高度', detailVersionHeight);

    const noAddGate = clone();
    noAddGate.addMenu = strip(noAddGate.addMenu, 'slotEnabled: this.contributionsEnabled', 'slotEnabled: true');
    expectFail('添加菜单在没有第三方时仍挂探测 WebView', noAddGate);

    // 【只注册 badge / 只注册 actions】探针必须能认出；漏掉任一出口都要判红。
    const probeBlindBadge = clone();
    probeBlindBadge.client = strip(probeBlindBadge.client,
      "pluginManagerSlotOutlet(detail, 'plugins.detail.badge')", 'null');
    expectFail('合并探针漏掉 badge 出口（只注册 badge 的包被漏）', probeBlindBadge);

    const probeBlindActions = clone();
    probeBlindActions.client = strip(probeBlindActions.client,
      "pluginManagerSlotOutlet(detail, 'plugins.detail.actions')", 'null');
    expectFail('合并探针漏掉 actions 出口（只注册 actions 的包被漏）', probeBlindActions);

    const probeBlindItem = clone();
    probeBlindItem.client = strip(probeBlindItem.client,
      "pluginManagerSlotOutlet(config, 'plugins.item')", 'null');
    expectFail('合并探针漏掉 item 出口（只注册 item 的包被漏）', probeBlindItem);

    const probeOff = clone();
    probeOff.slot = strip(probeOff.slot, 'managerSlotProbe: this.probeOnly', 'managerSlotProbe: false');
    expectFail('探针面不再合并四个槽（退回单槽判定）', probeOff);

    // 【过期报告】去掉 epoch 校验：切页后旧页面的迟到回报会被当成新 item 的结论。
    const staleReport = clone();
    staleReport.pane = strip(staleReport.pane, 'epoch !== this.itemContributionEpoch', 'false');
    expectFail('贡献回报不校验 epoch（过期报告被采纳）', staleReport);

    const dynamicScope = clone();
    dynamicScope.pane = strip(dynamicScope.pane,
      'this.acceptItemContribution(request.scope, request.epoch, occupied)',
      'this.acceptItemContribution(this.settingsDetail, request.epoch, occupied)');
    expectFail('回报用当前 scope 动态值替代回调所属旧 scope', dynamicScope);

    // 【单槽空结果清掉其他槽】section 槽位重新回调贡献判定。
    const sectionClears = clone();
    sectionClears.pane = strip(sectionClears.pane, '      spacingAbove: 12\n      // 单槽空结果',
      '      spacingAbove: 12,\n      onContributionProbe: (occupied: boolean): void => {' +
      ' this.acceptItemContribution(this.settingsDetail, 0, occupied); }\n      // 单槽空结果');
    expectFail('单槽（section）空结果清掉 actions / badge 的贡献', sectionClears);

    for (const [slot, raw, expected] of TARGET_CASES) {
      const actual = referenceTarget(slot, raw);
      if (actual !== expected) {
        failures.push(`目标语法 ${slot}(${JSON.stringify(raw)})`);
        console.log(`  FAIL  目标语法：${slot}(${JSON.stringify(raw)}) 期望 ${JSON.stringify(expected)} 实际 ${JSON.stringify(actual)}`);
      } else {
        console.log(`  ok    目标语法：${slot}(${JSON.stringify(raw)}) → ${JSON.stringify(actual)}`);
      }
    }

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 类变异体判红 + 合并探针样本 + 目标语法样本全部一致`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors.slice(0, 40)) { console.log(`  FAIL  ${error}`); }
    if (errors.length > 40) { console.log(`  … 还有 ${errors.length - 40} 条`); }
    console.error(`❌ plugins.* 原生挂载 ${errors.length} 项不成立`);
    process.exit(1);
  }
  const native = SLOTS.length;
  console.log(`✅ plugins.* 原生挂载：${native} 个 native 槽位（市场 / 插件管理 / 详情 / 行内配置 / ` +
    `添加菜单 / 启用引导），0 个回退`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-plugin-manager-slot.mjs')) { main(); }
