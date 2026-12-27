#!/usr/bin/env node
/**
 * R51-2 门禁：通用 `CompatUI v1` 协议 + ArkUI 原生节点渲染器（默认关闭，WebView 回退）。
 *
 * 受检矩阵（只读新文件 + 未接线检查）：
 *   DTO          版本化信封 v1、节点/树/patch/action/ack DTO、五组白名单齐全；
 *                解析错误码（invalid-json / unsupported-version / unknown-kind / secret-value-leak …）齐全。
 *   CAPS         节点 ≤256、options ≤64、字符串 ≤2048、id ≤128、深度 ≤24、容器深度 ≤2、
 *                整树 JSON ≤65536、patch 上限；超限走 unsupported 回退，不静默截断。
 *   MAPPING      `COMPAT_KIND_MAPPING` 表（section/card/list/row/text/heading/divider/switch/select/
 *                text-input/textarea/slider/button/link/radio/notice/loading/error/empty，19 种）与
 *                `CompatNodeView` 的 ArkUI 控件实现一一对应；未知 kind → Unsupported。
 *   RADIO        仅 kind='radio' 支持组（主机 wire 入参 radioGroup → 节点 group，校验
 *                /^rg-[a-z0-9]{1,12}$/），value 必须 boolean；完整树与已合并 patch 同组最多
 *                1 个 true（允许 0），valid 字段/层级校验先于同组互斥，未知 kind 仍回退。
 *   UNSUPPORTED  未知节点 / 超限 / 非法协议产出 `status:'unsupported'` 的 fallback 树（nodes 空），
 *                渲染器有 UnsupportedContent / 状态视图。
 *   FALLBACK     surface 在 unsupported / error 时调用注入的 `onCompatFallback(reason)`；
 *                “在 WebUI 中打开”按钮可再次请求回退；丢弃已消失节点的迟到 action。
 *   DIFF         槽位键 = `id|kind`；刷新时复用 `slotByKey` 中的同一对象并原地 `applyRow`，
 *                ForEach 以 `slot.key` 为键；`@ObjectLink` 只重画本行 → 不重建组件/焦点。
 *   A11Y         每个控件行/交互控件都有 accessibilityText/Description；根行 accessibilityGroup；
 *                secret 值不进读屏文本；装饰图标 accessibilityLevel('no')；可选 a11yLabel
 *                独立覆盖读屏文本（不改变可见 label/description，缺省/移除时回退）。
 *   BUTTON       所有 Button 均为 ButtonType.Normal + 显式 height/fontSize/borderRadius(Radius.M|S)
 *                + desktopFocusBox()+focusOnTouch(false)+accessibilityText；md=36/14、sm=28/12。
 *   ICON         CompatVisual.icon 仅 button 接受白名单三值；16×16 纯图标保留 a11yLabel，
 *                未知/移除图标回退文字；映射 dsh_dock_close/dsh_reference_menu_plus/
 *                dsh_workspace_search_outline。
 *   SCOPE        三文件无 hostcore / javaScriptProxy / WebView / fetch / 定时器 / eval；
 *                仅白名单 import；未接入 SettingsPane / DesktopWorkspace / DesktopNativePluginSurface。
 *   DEFAULT      `COMPAT_UI_MIRROR_DEFAULT_ENABLED = false`；mirrorEnabled 默认取该常量；
 *                无自动启用路径（false 时只渲染空 Column）。
 *
 * 用法：
 *   node tools/check-compat-ui-protocol-r51.mjs
 *   node tools/check-compat-ui-protocol-r51.mjs --self-test
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCompatSlotIdentity, checkCompatSlotIdentityStatic } from './lib/qa-compat-slot-identity.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  view: 'entry/src/main/ets/desktop/CompatNodeView.ets',
  surface: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  settingsPane: 'entry/src/main/ets/view/SettingsPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};

const KIND_CONTROLS = {
  'section': 'Section',
  'card': 'Card',
  'list': 'List',
  'row': 'Row',
  'text': 'Text',
  'heading': 'Heading',
  'divider': 'Divider',
  'switch': 'Switch',
  'select': 'Select',
  'text-input': 'TextInput',
  'textarea': 'Textarea',
  'slider': 'Slider',
  'button': 'Button',
  'link': 'Link',
  'radio': 'Radio',
  'notice': 'Notice',
  'loading': 'Loading',
  'error': 'Error',
  'empty': 'Empty',
};

const EXPECTED_WHITELISTS = {
  COMPAT_TREE_STATUSES: ['loading', 'ready', 'unsupported', 'error'],
  COMPAT_NODE_STATES: ['disabled', 'readOnly', 'invalid', 'loading', 'required'],
  COMPAT_ACTION_TYPES: ['click', 'toggle', 'select', 'edit', 'link', 'retry', 'openOriginal', 'change'],
  COMPAT_SEMANTICS: ['primary', 'secondary', 'danger'],
  COMPAT_CONTAINER_KINDS: ['section', 'card', 'list', 'row'],
  COMPAT_LAYOUT_CONTAINER_KINDS: ['section', 'card', 'list'],
};

const EXPECTED_CAPS = {
  COMPAT_UI_PROTOCOL_VERSION: 1,
  COMPAT_UI_MAX_NODES: 256,
  COMPAT_UI_MAX_OPTIONS: 64,
  COMPAT_UI_MAX_STRING: 2048,
  COMPAT_UI_MAX_TREE_JSON_CHARS: 65536,
  COMPAT_UI_MAX_ID: 128,
  COMPAT_UI_MAX_DEPTH: 24,
  COMPAT_UI_MAX_CONTAINER_DEPTH: 2,
  COMPAT_UI_MAX_PATCH_REMOVED: 256,
  COMPAT_UI_MAX_REASON: 192,
};

const NODE_DTO_FIELDS = [
  'id: string;', 'parentId: string;', 'kind: string;', 'label: string;',
  'description?: string;', 'a11yLabel?: string;', 'value?: boolean | string | number;', 'radioGroup?: string;', 'options?: CompatNodeOption[];',
  'placeholder?: string;', 'state?: string[];', 'visual?: CompatVisual;', 'semantic?: string;', 'action?: string;',
  'secret?: boolean;', 'integerInput?: boolean;', 'min?: number;', 'max?: number;', 'step?: number;',
];

const REQUIRED_CODES = [
  'empty', 'tree-too-large', 'patch-too-large', 'invalid-json', 'unsupported-version', 'invalid-surface',
  'invalid-seq', 'invalid-generation', 'invalid-status', 'string-too-long', 'missing-nodes',
  'too-many-nodes', 'invalid-node', 'invalid-id', 'duplicate-id', 'missing-kind', 'unsupported-node',
  'unknown-kind', 'invalid-parent', 'cycle', 'invalid-state', 'invalid-semantic', 'invalid-action',
  'invalid-options', 'invalid-value', 'missing-options', 'select-value-missing', 'invalid-range',
  'secret-value-leak', 'invalid-secret-flag', 'orphan-node', 'too-deep', 'container-too-deep',
  'missing-upserts', 'too-many-upserts', 'missing-removed', 'too-many-removed', 'invalid-removed',
  'invalid-action-type', 'invalid-node-id', 'invalid-editing-seq',
  'invalid-group', 'missing-label', 'radio-group-multiple-selected',
];

const VIEW_CONTROLS = [
  'Section', 'Card', 'Text', 'Heading', 'Divider', 'Switch', 'Select', 'TextInput', 'Textarea',
  'Slider', 'Button', 'Link', 'Radio', 'Notice', 'Loading', 'Error', 'Empty', 'Unsupported',
];

const IMPORT_ALLOWLIST = {
  protocol: ['connection'],
  view: ['appstate', 'platform', './DesktopFocus', './DesktopSurfaceTokens', './DesktopMenuOptions', './DesktopGeneralSwitch', './CompatUiProtocol'],
  surface: ['@kit.ArkUI', 'appstate', './DesktopFocus', './DesktopSurfaceTokens', './CompatNodeView', './CompatUiProtocol'],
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

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 100)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function sliceBetween(text, startAnchor, endAnchor) {
  const a = text.indexOf(startAnchor);
  if (a < 0) return '';
  const b = text.indexOf(endAnchor, a + startAnchor.length);
  if (b < 0) return text.slice(a);
  return text.slice(a, b + endAnchor.length);
}

function countOf(text, needle) {
  let count = 0;
  let idx = 0;
  while (true) {
    const i = text.indexOf(needle, idx);
    if (i < 0) break;
    count += 1;
    idx = i + needle.length;
  }
  return count;
}

function parseStringArrayConst(text, name) {
  const re = new RegExp(`export const ${name}: string\\[\\] = \\[([^\\]]*)\\];`);
  const m = re.exec(text);
  if (!m) return null;
  const out = [];
  const itemRe = /'([^']*)'/g;
  let it;
  while ((it = itemRe.exec(m[1])) !== null) out.push(it[1]);
  return out;
}

function parseNumberConst(text, name) {
  const re = new RegExp(`export const ${name}: number = ([0-9]+);`);
  const m = re.exec(text);
  return m ? Number(m[1]) : null;
}

function parseKindMapping(protocolCode) {
  const map = new Map();
  const re = /\{\s*kind:\s*'([^']+)',\s*control:\s*CompatControl\.(\w+),\s*arkui:\s*'([^']+)'\s*\}/g;
  let m;
  while ((m = re.exec(protocolCode)) !== null) {
    map.set(m[1], { control: m[2], arkui: m[3] });
  }
  return map;
}

function scanImports(code) {
  const out = [];
  const re = /from\s+'([^']+)'/g;
  let m;
  while ((m = re.exec(code)) !== null) out.push(m[1]);
  return out;
}

function buttonWindows(code) {
  const out = [];
  const re = /(?<![A-Za-z0-9_])Button\s*\(/g;
  const starts = [];
  let m;
  while ((m = re.exec(code)) !== null) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : Math.min(code.length, starts[i] + 1800);
    // A later builder's input or label must not satisfy this button's checks.
    const builderEnd = code.indexOf('\n  }\n', starts[i]);
    out.push(code.slice(starts[i], builderEnd < 0 ? end : Math.min(end, builderEnd)));
  }
  return out;
}

function sameArray(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * 参考模型（把协议里「键→控件」表与渲染行键语义独立复算一遍，避免只靠字符串锚点）：
 *  - 键映射从受检源码 `COMPAT_KIND_MAPPING` 解析后验证；
 *  - 槽位更新与实际 ForEach 键由下方 checkMirror 回放生产方法。
 */
function modelTests(protocolCode, fails) {
  const mapping = parseKindMapping(protocolCode);
  for (const [kind, control] of Object.entries(KIND_CONTROLS)) {
    const entry = mapping.get(kind);
    if (!entry || entry.control !== control) {
      fails.push(`[MODEL] kind 映射失配：${kind} → ${entry ? entry.control : '缺失'}（期望 ${control}）`);
    }
  }
  if (mapping.has('unsupported')) {
    fails.push('[MODEL] COMPAT_KIND_MAPPING 不得包含 unsupported（应经默认分支回退）');
  }
  const unknownControl = mapping.has('canvas') ? mapping.get('canvas').control : 'Unsupported';
  if (unknownControl !== 'Unsupported') {
    fails.push('[MODEL] 未知 kind 应映射为 Unsupported');
  }
}

export function judge(data) {
  const fails = [];
  const protocol = stripComments(data.protocol);
  const view = stripComments(data.view);
  const surface = stripComments(data.surface);
  const settingsPane = stripComments(data.settingsPane);
  const workspace = stripComments(data.workspace);

  // ── DTO ──
  const version = parseNumberConst(protocol, 'COMPAT_UI_PROTOCOL_VERSION');
  if (version !== 1) fails.push(`[DTO] COMPAT_UI_PROTOCOL_VERSION 必须为 1（当前 ${version}）`);
  for (const iface of ['CompatVisual', 'CompatNodeOption', 'CompatNode', 'CompatTree', 'CompatPatch', 'CompatHello',
    'CompatAction', 'CompatAck', 'CompatTreeParseResult', 'CompatPatchParseResult', 'CompatRenderRow',
    'CompatKindMapping']) {
    if (!protocol.includes(`export interface ${iface}`)) fails.push(`[DTO] 缺少接口 ${iface}`);
  }
  const nodeDto = sliceBetween(protocol, 'export interface CompatNode {', '\n}');
  for (const field of NODE_DTO_FIELDS) {
    if (!nodeDto.includes(field)) fails.push(`[DTO] CompatNode 缺字段：${field}`);
  }
  const visualDto = sliceBetween(protocol, 'export interface CompatVisual {', '\n}');
  for (const field of ['icon?: string;', 'disclosureOpen?: boolean;', 'disclosureChevron?: boolean;', 'fieldWidth?: number;']) {
    if (!visualDto.includes(field)) {
      fails.push(`[DTO] CompatVisual 缺字段：${field}`);
    }
  }
  const sanitizeSlice = sliceBetween(protocol, 'export function compatSanitizeVisual(', '\n}');
  const allowAt = sanitizeSlice.indexOf('if (allowIcon) {');
  for (const field of ['disclosureOpen', 'disclosureChevron']) {
    const at = sanitizeSlice.indexOf(`getBoolean(source, '${field}')`);
    if (at < 0 || allowAt < 0 || at < allowAt) {
      fails.push(`[DTO] ${field} 必须仅在按钮 allowIcon 分支解析`);
    }
  }
  for (const [name, expected] of Object.entries(EXPECTED_WHITELISTS)) {
    const actual = parseStringArrayConst(protocol, name);
    if (!sameArray(actual, expected)) {
      fails.push(`[DTO] ${name} 白名单失配（当前 ${JSON.stringify(actual)}）`);
    }
  }
  for (const fn of ['compatParseTree', 'compatParsePatch', 'compatParseAction', 'compatMakeAction',
    'compatMakeAck', 'compatApplyPatch', 'compatFallbackTree', 'compatRenderRows', 'compatRowKey']) {
    if (!new RegExp(`export function ${fn}\\s*\\(`).test(protocol)) fails.push(`[DTO] 缺少导出函数 ${fn}`);
  }
  for (const code of REQUIRED_CODES) {
    if (!protocol.includes(`'${code}'`)) fails.push(`[DTO] 缺少校验错误码 ${code}`);
  }

  // ── CAPS ──
  for (const [name, expected] of Object.entries(EXPECTED_CAPS)) {
    const actual = parseNumberConst(protocol, name);
    if (actual !== expected) fails.push(`[CAPS] ${name} 应为 ${expected}（当前 ${actual}）`);
  }
  const capAnchors = [
    'if (raw.length > COMPAT_UI_MAX_TREE_JSON_CHARS) {',
    'if (rawNodes.length > COMPAT_UI_MAX_NODES) {',
    'if (rawUpserts.length > COMPAT_UI_MAX_NODES) {',
    'if (rawRemoved.length > COMPAT_UI_MAX_PATCH_REMOVED) {',
    'if (list.length > COMPAT_UI_MAX_OPTIONS) {',
    'text.length > COMPAT_UI_MAX_STRING',
    'id.length > COMPAT_UI_MAX_ID',
    'depth > COMPAT_UI_MAX_DEPTH',
    'containerDepth > COMPAT_UI_MAX_CONTAINER_DEPTH',
    'if (merged.length > COMPAT_UI_MAX_NODES) {',
  ];
  for (const anchor of capAnchors) {
    if (!protocol.includes(anchor)) fails.push(`[CAPS] 上限校验缺失：${anchor}`);
  }
  for (const code of ['too-many-nodes', 'tree-too-large', 'too-many-options', 'too-deep', 'container-too-deep',
    'too-many-upserts', 'too-many-removed', 'invalid-id']) {
    if (!protocol.includes(`'${code}'`)) fails.push(`[CAPS] 超限错误码缺失：${code}`);
  }
  if (protocol.includes('slice(0, COMPAT_UI_MAX_NODES)') || protocol.includes('splice(0, COMPAT_UI_MAX_NODES)')) {
    fails.push('[CAPS] 不得静默截断节点数组（应 unsupported 回退）');
  }

  // ── MAPPING ──
  const mapping = parseKindMapping(protocol);
  for (const kind of Object.keys(KIND_CONTROLS)) {
    if (!mapping.has(kind)) fails.push(`[MAPPING] COMPAT_KIND_MAPPING 缺少 kind=${kind}`);
  }
  if (mapping.size !== Object.keys(KIND_CONTROLS).length) {
    fails.push(`[MAPPING] COMPAT_KIND_MAPPING 条目数应为 ${Object.keys(KIND_CONTROLS).length}（当前 ${mapping.size}）`);
  }
  const controlOfSlice = sliceBetween(protocol, 'export function compatControlOf(', '\n}');
  if (!controlOfSlice.includes('COMPAT_KIND_MAPPING') || !controlOfSlice.includes('return CompatControl.Unsupported;')) {
    fails.push('[MAPPING] compatControlOf 必须查表并将未知 kind 落到 CompatControl.Unsupported');
  }
  const fieldSlice = sliceBetween(protocol, 'export function compatControlIsField(', '\n}');
  for (const control of ['Switch', 'Radio', 'Select', 'TextInput', 'Textarea', 'Slider']) {
    if (!fieldSlice.includes(`CompatControl.${control}`)) {
      fails.push(`[MAPPING] compatControlIsField 缺 ${control}`);
    }
  }
  for (const control of VIEW_CONTROLS) {
    if (!view.includes(`CompatControl.${control}`)) {
      fails.push(`[MAPPING] CompatNodeView 未处理 CompatControl.${control}`);
    }
  }
  for (const anchor of ['Toggle({ type: ToggleType.Switch', 'desktopSettingsChoiceMenu(',
    'TextInput({', 'TextArea({', 'Slider({', 'Radio({', 'LoadingProgress()', 'Divider()']) {
    if (!view.includes(anchor)) fails.push(`[MAPPING] 渲染器缺少 ArkUI 控件锚点：${anchor}`);
  }
  const rowsSlice = sliceBetween(protocol, 'export function compatRenderRows(', '\n}');
  if (!rowsSlice.includes("kind === 'row' || kind === 'list'") ||
    !rowsSlice.includes('COMPAT_LAYOUT_CONTAINER_KINDS')) {
    fails.push('[MAPPING] compatRenderRows 必须结构化处理 row/list 与布局容器缩进');
  }
  if (!rowsSlice.includes('cardFirst') || !rowsSlice.includes('cardLast')) {
    fails.push('[MAPPING] compatRenderRows 必须计算 card 分段首尾');
  }

  // ── UNSUPPORTED ──
  const fallbackSlice = sliceBetween(protocol, 'export function compatFallbackTree(', '\n}');
  if (!fallbackSlice.includes("status: 'unsupported'") || !fallbackSlice.includes('nodes: []')) {
    fails.push('[UNSUPPORTED] compatFallbackTree 必须产出 status unsupported 且 nodes 为空');
  }
  const treeFailSlice = sliceBetween(protocol, 'function treeFail(', '\n}');
  if (!treeFailSlice.includes('compatFallbackTree(')) {
    fails.push('[UNSUPPORTED] treeFail 必须复用 compatFallbackTree');
  }
  const parseNodeSlice = sliceBetween(protocol, 'function parseNode(', '\n}\n');
  if (!parseNodeSlice.includes("return nodeFail('unknown-kind', kind);") ||
    !parseNodeSlice.includes("return nodeFail('unsupported-node', id);")) {
    fails.push('[UNSUPPORTED] parseNode 必须拒绝未知 kind / unsupported 节点');
  }
  if (!view.includes('UnsupportedContent') || !view.includes('CompatControl.Unsupported')) {
    fails.push('[UNSUPPORTED] 渲染器缺 Unsupported 占位分支');
  }
  for (const status of ["'loading'", "'unsupported'", "'error'"]) {
    if (!surface.includes(`this.tree.status === ${status}`)) {
      fails.push(`[UNSUPPORTED] surface 缺状态分支 ${status}`);
    }
  }

  // ── FALLBACK ──
  if (!surface.includes('onCompatFallback: (reason: string) => void')) {
    fails.push('[FALLBACK] surface 缺 onCompatFallback 注入回调');
  }
  if (!surface.includes('this.onCompatFallback(reason);') ||
    !surface.includes('this.onCompatFallback(this.fallbackReasonText())')) {
    fails.push('[FALLBACK] surface 必须在 unsupported/error 与“原版打开”时调用 onCompatFallback');
  }
  if (!surface.includes("this.tree.status === 'unsupported' || this.tree.status === 'error'")) {
    fails.push('[FALLBACK] notifyFallback 触发条件缺 unsupported/error');
  }
  if (!surface.includes("desktop_settings_open_web_label")) {
    fails.push('[FALLBACK] surface 缺“原版打开”回退按钮文案');
  }
  if (!surface.includes('if (!this.liveIds.has(nodeId))')) {
    fails.push('[FALLBACK] surface 应丢弃已消失节点的迟到 action');
  }
  if (!surface.includes('onCompatAction: (action: CompatAction, reject?: () => void) => void')) {
    fails.push('[FALLBACK] surface 缺 onCompatAction 注入回调');
  }

  // ── DIFF ──
  if (!view.includes('@Observed') || !view.includes('export class CompatNodeSlot')) {
    fails.push('[DIFF] CompatNodeSlot 必须是 @Observed 类');
  }
  if (!view.includes('@ObjectLink slot: CompatNodeSlot;')) {
    fails.push('[DIFF] CompatNodeView 必须用 @ObjectLink 订阅槽位');
  }
  const applyRowSlice = sliceBetween(view, 'applyRow(row: CompatRenderRow): void {', '\n  }\n}');
  for (const anchor of ['this.control !== row.control', 'this.label !== row.label',
    'this.textValue !== nextText', 'compatSameOptions(this.options, node.options)',
    'compatNodeHasState(node,']) {
    if (!applyRowSlice.includes(anchor)) fails.push(`[DIFF] applyRow 缺原地比较更新锚点：${anchor}`);
  }
  if (!surface.includes('private slotByKey: Map<string, CompatNodeSlot> = new Map<string, CompatNodeSlot>();')) {
    fails.push('[DIFF] surface 缺 slotByKey 槽位索引');
  }
  if (!surface.includes('let slot: CompatNodeSlot | undefined = this.slotByKey.get(key);') ||
    !surface.includes('if (slot === undefined) {') || !surface.includes('slot.applyRow(row);')) {
    fails.push('[DIFF] applyRows 必须复用 slotByKey 中的槽位并原地 applyRow');
  }
  if (!surface.includes('applyRows(compatRenderRows(this.tree))')) {
    fails.push('[DIFF] syncTree 必须走 compatRenderRows → applyRows');
  }
  const applyRowsSlice = sliceBetween(surface, 'private applyRows(rows: CompatRenderRow[]): void {', '\n  }\n');
  if (applyRowsSlice.includes('clearSlots()') || applyRowsSlice.includes('new CompatNodeSlot()')) {
    // new 只允许出现在 slot === undefined 分支内；这里只检查 clearSlots 不得出现
    if (applyRowsSlice.includes('clearSlots()')) {
      fails.push('[DIFF] applyRows 不得清空全部槽位');
    }
  }
  if (!applyRowsSlice.includes('this.slots = next;')) fails.push('[DIFF] applyRows 结构变化时必须更新槽位顺序');
  if (!surface.includes('ForEach(this.slots, (slot: CompatNodeSlot): void => {') ||
    !surface.includes('(slot: CompatNodeSlot): string => slot.key)')) {
    fails.push('[DIFF] ForEach 必须以 slot.key 为稳定键');
  }
  if (!surface.includes('.align(Alignment.TopStart)') || !surface.includes('ForEach(this.lines, (line: CompatLine)') ||
    !surface.includes('(line: CompatLine): string => line.key)') ||
    !surface.includes('wrap: FlexWrap.Wrap') || !surface.includes('this.Control(line.items[0])') ||
    !surface.includes('ForEach(line.groups, (group: CompatInlineGroup)') ||
    !surface.includes('(group: CompatInlineGroup): string => group.items[0].key)') ||
    !surface.includes('ForEach(group.items, (item: CompatNodeSlot)') ||
    !surface.includes('justifyContent: group.spread ? FlexAlign.SpaceBetween : FlexAlign.Start') ||
    !surface.includes('space: { main: LengthMetrics.vp(group.gap), cross: LengthMetrics.vp(group.gap) }') ||
    !surface.includes(".width(LayoutPolicy.wrapContent).constraintSize({ maxWidth: '100%' }).flexGrow(group.grow ? 1 : 0)") ||
    countOf(surface, '(item: CompatNodeSlot): string => item.key)') !== 3) {
    fails.push('[DIFF] structured lines must wrap and use stable item keys');
  }
  if (/ForEach\(this\.slots[^)]*index/.test(surface)) {
    fails.push('[DIFF] ForEach 不得用 index 作为键');
  }
  for (const fail of checkCompatSlotIdentityStatic(surface)) fails.push(fail);
  const keySlice = sliceBetween(protocol, 'export function compatRowKey(', '\n}');
  if (!keySlice.includes('`${node.id}|${node.kind}`')) {
    fails.push('[DIFF] compatRowKey 必须是 id|kind');
  }
  // 同步树：非 ready / 代际变化 / surface 变化才允许 clearSlots
  const syncSlice = sliceBetween(surface, 'private syncTree(): void {', '\n  }\n');
  if (!syncSlice.includes('this.tree.surfaceId !== this.boundSurfaceId || this.tree.generation !== this.boundGeneration')) {
    fails.push('[DIFF] syncTree 必须按 surface/generation 判定代际重置');
  }

  // ── A11Y ──
  if (!view.includes('.accessibilityGroup(true)')) fails.push('[A11Y] 行根节点缺 accessibilityGroup(true)');
  if (countOf(view, '.accessibilityText(') < 9) {
    fails.push(`[A11Y] 渲染器 accessibilityText 覆盖不足（当前 ${countOf(view, '.accessibilityText(')}）`);
  }
  for (const [name, end] of [
    ['SwitchControl', '\n  }\n'],
    ['SelectControl', '\n  }\n'],
    ['TextInputControl', '\n  }\n'],
    ['TextareaControl', '\n  }\n'],
    ['SliderControl', '\n  }\n'],
    ['ButtonContent', '\n  }\n'],
    ['LinkContent', '\n  }\n'],
    ['ErrorContent', '\n  }\n'],
  ]) {
    const head = `private ${name}() {`;
    const a = view.indexOf(head);
    if (a < 0) {
      fails.push(`[A11Y] 缺 @Builder ${name}`);
      continue;
    }
    const b = view.indexOf(end, a + head.length);
    const slice = b < 0 ? view.slice(a) : view.slice(a, b + end.length);
    if (!slice.includes('.accessibilityText(')) fails.push(`[A11Y] ${name} 缺 accessibilityText`);
  }
  const a11ySlice = sliceBetween(view, 'a11yLabel(): string {', '\n  }\n');
  if (!a11ySlice) {
    fails.push('[A11Y] CompatNodeSlot 缺 a11yLabel()');
  } else if (a11ySlice.includes('textValue') || a11ySlice.includes('draft') || a11ySlice.includes('secret')) {
    fails.push('[A11Y] a11yLabel 不得包含输入值/secret 值');
  }
  if (!view.includes(".accessibilityLevel('no')")) {
    fails.push('[A11Y] 装饰图标/进度条缺 accessibilityLevel(no)');
  }
  const fallback = sliceBetween(surface, 'private FallbackState(isError: boolean) {', '\n  }');
  if (!surface.includes("this.FallbackState(this.tree.status === 'error')") ||
    !surface.includes(".accessibilityText(this.tree.title ?? 'loading')") ||
    !fallback.includes(".accessibilityText($r('app.string.desktop_settings_open_web_label'))") ||
    !fallback.includes('.accessibilityText(isError ? (this.tree.title ?? this.fallbackReasonText()) : this.fallbackReasonText())')) {
    fails.push('[A11Y] surface 状态视图/按钮 accessibilityText 不足');
  }
  if (view.includes('accessibilityDescription(this.slot.textValue')) fails.push('[A11Y] 不得把输入值塞进读屏描述');

  // ── BUTTON ──
  // For projected controls, keep checking the exact legacy defaults underneath each bounded override.
  const defaultMetrics = view
    .replace(/\.height\(this\.visualHeight\((\d+)\)\)/g, '.height($1)')
    .replace(/\.fontSize\(this\.visualSize\((Fs\.\w+)\)\)/g, '.fontSize($1)')
    .replace(/\.borderRadius\(this\.visualRadius\((Radius\.\w+)\)\)/g, '.borderRadius($1)');
  const allButtons = [...buttonWindows(defaultMetrics), ...buttonWindows(surface)];
  if (allButtons.length < 6 || !fallback.includes('this.requestOriginal();')) fails.push(`[BUTTON] 预期至少 6 个 Normal 按钮及共享回退操作（当前 ${allButtons.length}）`);
  for (let i = 0; i < allButtons.length; i++) {
    const w = allButtons[i];
    const menu = w.includes('.bindMenu(desktopSettingsChoiceMenu(');
    for (const [needle, label] of [
      ['ButtonType.Normal', 'ButtonType.Normal'],
      ['ButtonStyleMode.', 'ButtonStyleMode'],
      ['.borderRadius(Radius.', 'borderRadius(Radius.M|S)'],
      ['.height(', '显式 height'],
      ['.fontSize(Fs.', '显式 fontSize(token)'],
      ['desktopFocusBox()', 'desktopFocusBox()'],
      ['.focusOnTouch(false)', 'focusOnTouch(false)'],
      ['.accessibilityText(', 'accessibilityText'],
    ]) {
      if (!w.includes(needle)) fails.push(`[BUTTON] 第 ${i + 1} 个 Button 缺 ${label}`);
    }
    if (!/\.borderRadius\(Radius\.(M|S)\)/.test(w)) fails.push(`[BUTTON] 第 ${i + 1} 个 Button 半径必须为 Radius.M|S`);
    if (!/\.height\((36|28|34)\)/.test(w)) {
      fails.push(`[BUTTON] 第 ${i + 1} 个 Button 高度必须为 36(md)|28(sm)|34(select)`);
    }
    const size = w.includes('.height(28)') ? 'CAPTION' : menu ? 'COMPACT' : 'SECONDARY';
    if (!w.includes('.fontSize(Fs.' + size + ')')) {
      fails.push('[BUTTON] 第 ' + (i + 1) + ' 个 Button 字号必须为 Fs.' + size);
    }
    if (w.includes('.height(34)') && (!w.includes('.borderRadius(Radius.M)') || !w.includes('.fontSize(Fs.COMPACT)'))) {
      fails.push(`[BUTTON] 第 ${i + 1} 个 Button（选择器 34）须配 Radius.M + Fs.COMPACT`);
    }
  }
  for (const anchor of ['.height(36)', '.height(28)', '.height(34)', '.borderRadius(Radius.M)', '.borderRadius(Radius.S)',
    'ButtonStyleMode.NORMAL', 'ButtonStyleMode.TEXTUAL']) {
    if (!defaultMetrics.includes(anchor) && !surface.includes(anchor)) fails.push(`[BUTTON] 缺度量锚点 ${anchor}`);
  }
  if (view.includes('ButtonType.Capsule') || view.includes('ButtonType.Circle')) {
    fails.push('[BUTTON] 不得使用 Capsule/Circle 按钮');
  }

  // ── SCOPE ──
  const codeByFile = { protocol, view, surface };
  const forbidden = [
    [/\bhostcore\b/i, 'hostcore'],
    [/javaScriptProxy/i, 'javaScriptProxy'],
    [/WebView/i, 'WebView'],
    [/XMLHttpRequest/, 'XMLHttpRequest'],
    [/\bfetch\s*\(/, 'fetch'],
    [/setInterval\s*\(/, 'setInterval'],
    [/setTimeout\s*\(/, 'setTimeout'],
    [/\beval\s*\(/, 'eval'],
    [/new\s+Function/, 'new Function'],
    [/http:\/\//i, 'http://'],
    [/https:\/\//i, 'https://'],
  ];
  for (const [key, code] of Object.entries(codeByFile)) {
    for (const [re, label] of forbidden) {
      if (re.test(code)) fails.push(`[SCOPE] ${key} 出现禁止内容：${label}`);
    }
    const imports = scanImports(code);
    for (const mod of imports) {
      if (!IMPORT_ALLOWLIST[key].includes(mod)) {
        fails.push(`[SCOPE] ${key} 出现白名单外 import：${mod}`);
      }
    }
    if (!/^import\s/m.test(code)) fails.push(`[SCOPE] ${key} 缺少显式 import（结构异常）`);
  }
  for (const [name, text] of [['SettingsPane', settingsPane], ['DesktopWorkspace', workspace]]) {
    if (text.includes('CompatMirrorSurface') || text.includes('CompatNodeView')) {
      fails.push(`[SCOPE] ${name} 不得接入 CompatMirrorSurface/CompatNodeView（T4 才接线）`);
    }
  }
  if (surface.includes('SettingsPane') || surface.includes('DesktopWorkspace') ||
    surface.includes('DesktopNativePluginSurface')) {
    fails.push('[SCOPE] surface 不得引用 SettingsPane/DesktopWorkspace/DesktopNativePluginSurface');
  }

  // ── DEFAULT ──
  if (!surface.includes('export const COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = false;')) {
    fails.push('[DEFAULT] COMPAT_UI_MIRROR_DEFAULT_ENABLED 必须导出为 false');
  }
  if (!surface.includes("@Prop @Watch('onSourceChanged') mirrorEnabled: boolean = COMPAT_UI_MIRROR_DEFAULT_ENABLED;")) {
    fails.push('[DEFAULT] mirrorEnabled 默认值必须取 COMPAT_UI_MIRROR_DEFAULT_ENABLED');
  }
  if (surface.includes('COMPAT_UI_MIRROR_DEFAULT_ENABLED = true') ||
    surface.includes('COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = true') ||
    /mirrorEnabled\s*(?::\s*boolean)?\s*=\s*true\b/.test(surface) ||
    /mirrorEnabled\s*:\s*true\b/.test(surface) ||
    /enabled\s*:\s*true\b/.test(surface)) {
    fails.push('[DEFAULT] 不得出现自动/硬编码启用（mirrorEnabled/enabled = true）');
  }
  if (!surface.includes('if (!this.mirrorEnabled) {') || !surface.includes('Column() {}')) {
    fails.push('[DEFAULT] mirrorEnabled=false 时必须只渲染空 Column');
  }
  const syncHead = sliceBetween(surface, 'private syncTree(): void {', 'if (this.tree.status !==');
  if (!syncHead.includes('if (!this.mirrorEnabled)')) {
    fails.push('[DEFAULT] syncTree 首段必须检查 mirrorEnabled=false');
  }
  if (syncHead.includes('onCompatFallback') || syncHead.includes('onCompatAction')) {
    fails.push('[DEFAULT] mirrorEnabled=false 分支不得触发任何回调');
  }

  // ── 参考模型测试 ──
  modelTests(protocol, fails);

  return fails;
}

function selfTest() {
  const base = load();
  const baseFails = judge(base);
  if (baseFails.length > 0) {
    console.error('基线不绿，无法进入 self-test：');
    for (const f of baseFails) console.error('  ' + f);
    process.exit(1);
  }
  const visualCases = [
    ['protocol', "visualInteger(source, 'pack', 1, 256)", "visualInteger(source, 'pack', 0, 256)", /wire visual/],
    ['protocol', "visualInteger(source, 'packGap', 0, 32)", "visualInteger(source, 'packGap', 0, 33)", /wire visual/],
    ['protocol', 'if (packSpread !== undefined)', 'if (packSpread)', /wire visual/],
    ['protocol', 'if (packGrow !== undefined)', 'if (packGrow)', /wire visual/],
    ...['pack', 'packGap', 'packSpread', 'packGrow'].map(key =>
      ['protocol', 'left.' + key + ' === right.' + key, 'true', /changed visual/]),
    ['coordinator', 'nativeLayout:true', 'nativeLayout:false', /layout opt-in/],
    ['coordinator', 'node.visual = visual;', '', /wire visual/],
    ['protocol', 'node.visual = visual;', '', /tree visual/],
    ['protocol', "visualInteger(source, 'radius', 0, 24)", "visualInteger(source, 'radius', 0, 25)", /wire visual/],
    ['protocol', 'COMPAT_VISUAL_TONES.indexOf(tone) >= 0', 'true', /wire visual/],
    ['protocol', '(allowIcon && COMPAT_VISUAL_BUTTON_TONES.indexOf(tone) >= 0)',
      'COMPAT_VISUAL_BUTTON_TONES.indexOf(tone) >= 0', /must reject toolbar/],
    ['protocol', "const COMPAT_VISUAL_BUTTON_TONES: string[] = ['toolbar', 'outline'];",
      'const COMPAT_VISUAL_BUTTON_TONES: string[] = [];', /wire visual/],
    ['protocol', "const COMPAT_VISUAL_BUTTON_TONES: string[] = ['toolbar', 'outline'];",
      "const COMPAT_VISUAL_BUTTON_TONES: string[] = ['toolbar'];", /wire visual/],
    ['protocol', 'left.tone === right.tone', 'true', /changed visual/],
    ['protocol', 'if (lightInk !== undefined)', 'if (lightInk)', /wire visual/],
    ['protocol', 'if (placeholderOnly !== undefined)', 'if (placeholderOnly)', /wire visual/],
    ['protocol', 'left.lightInk === right.lightInk', 'true', /changed visual/],
    ['protocol', 'left.placeholderOnly === right.placeholderOnly', 'true', /changed visual/],
    ['protocol', 'if (allowIcon) {', 'if (true) {', /must reject icon/],
    ['protocol', 'COMPAT_VISUAL_ICONS.indexOf(icon) >= 0', 'true', /wire visual/],
    ['protocol', 'left.icon === right.icon &&', 'true &&', /changed visual/],
    ['coordinator', "compatSanitizeVisual(rawVisual, node.kind === 'button', node.kind === 'text-input')",
      "compatSanitizeVisual(rawVisual, true, node.kind === 'text-input')", /must reject (?:icon|toolbar)/],
    ['protocol', "if (disclosureOpen !== undefined) { visual.disclosureOpen = disclosureOpen; accepted = true; }",
      'if (disclosureOpen !== undefined) { accepted = true; }', /wire visual/],
    ['protocol', 'if (visual.disclosureOpen !== undefined && visual.icon === undefined) {',
      'if (true) {', /wire visual/],
    ['protocol', 'left.disclosureOpen === right.disclosureOpen && left.disclosureChevron === right.disclosureChevron &&',
      'true &&', /changed visual/],
    ['protocol', 'if (allowIcon) {', 'if (false) {', /wire visual/]
  ];
  for (const [file, before, after, expected] of visualCases) {
    const runtime = loadRuntime({ ...base, [file]: replaceOnce(base[file], before, after) });
    assert.throws(() => checkVisual(runtime), expected);
  }
  const replayCases = [
    ['surface', 'line.groupInlineItems();', '', /nested inline/],
    ['surface', 'last.items.push(item);', '', /nested inline/],
    ['surface', 'this.grow = slot.visual?.packGrow === true;', 'this.grow = false;', /nested inline/],
    ['surface', 'if (!item.inlineItem()) { return; }', '', /field inside a group/],
    ['surface', 'slot.parentId !== this.items[0].parentId || ', '', /parent boundary/],
    ['surface', 'last.gap !== (style.packGap ?? 0) || ', '', /inconsistent child gap/],
    ['surface', 'this.gap = Math.min(this.gap, slot.visual?.gap ?? this.gap);', '', /nested gap/],
    ['protocol', 'previous.cardLast = false;', 'previous.cardLast = true;', /card boundaries/],
    ['protocol', 'pending.push(kids[j].id);', '', /cascade removal/],
    ['protocol', 'rows.push(row);', 'rows.push(row); rows.forEach(() => {});', /row operations/],
    ['view', 'this.id = node.id;', 'this.id = node.id; this.key = compatRowKey(node);', /generation must change/],
    ['surface', 'if (changed === undefined && current.length === rows.length)', 'if (false)', /value-only patch/],
    ['surface', 'if (layoutChanged) { this.lines = compatLines(current); }', '', /style-only regroup/],
    ['surface', 'previous.append(slot);', '', /inline membership/],
    ['surface', 'line.last = i + 1 === lines.length || line.panel !== lines[i + 1].panel;', 'line.last = true;', /panel edges/],
    ['surface', 'if (this.slotByKey.size > rows.length)', 'if (false)', /stale slot/]
  ];
  for (const [file, before, after, expected] of replayCases) {
    const runtime = loadRuntime({ ...base, [file]: replaceOnce(base[file], before, after) });
    assert.throws(() => checkMirror(runtime), expected);
  }
  const identityRuntimeMutants = [
    () => {
      const runtime = loadRuntime(base);
      const proto = runtime.CompatMirrorSurface.prototype;
      const emit = proto.emitNodeAction;
      proto.emitNodeAction = function (nodeId, type, value, phase, source) {
        if (source !== undefined && !this.slots.includes(source)) {
          return emit.call(this, nodeId, type, value, phase, undefined);
        }
        return emit.call(this, nodeId, type, value, phase, source);
      };
      assert.throws(() => checkMirror(runtime), /old slot callback/);
    },
    () => {
      const replayed = base.surface.replace(/^[ \t]*slot\.key = `\$\{slot\.key\}#\$\{this\.slotSerial\}`;[ \t]*\r?\n/m, '');
      assert.notEqual(replayed, base.surface, 'self-test 锚点未命中：slot.key 实例后缀赋值');
      const runtime = loadRuntime({ ...base, surface: replayed });
      assert.throws(() => checkMirror(runtime), {
        name: 'AssertionError',
        message: 'text-input disabled must allocate a unique instance key'
      });
    },
    () => {
      const forced = replaceOnce(base.coordinator,
        'let watchList: boolean = this.listItemIds.size > 0;', 'let watchList: boolean = true;');
      const runtime = loadRuntime({ ...base, coordinator: forced });
      assert.throws(() => checkCoordinatorReplay(runtime, base),
        /pure tree patch plain value patch: collect scan skipped/);
    }
  ];
  for (const run of identityRuntimeMutants) run();
  const clone = () => ({ ...base });
  const arms = [
    {
      name: 'DTO 版本号改为 2',
      expect: '[DTO]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, 'COMPAT_UI_PROTOCOL_VERSION: number = 1;', 'COMPAT_UI_PROTOCOL_VERSION: number = 2;'); },
    },
    {
      name: 'DTO 删除 a11yLabel 可选字段',
      expect: '[DTO]',
      mutate: (d) => {
        const next = d.protocol.replace(/^[ \t]*a11yLabel\?: string;[^\n]*\n/m, '');
        assert.notEqual(next, d.protocol, 'self-test 锚点未命中：a11yLabel DTO 字段');
        d.protocol = next;
      },
    },
    {
      name: 'DTO 删除 icon 可选字段',
      expect: '[DTO]',
      mutate: (d) => {
        const next = d.protocol.replace(/^[ \t]*icon\?: string;[^\n]*\n/m, '');
        assert.notEqual(next, d.protocol, 'self-test 锚点未命中：icon DTO 字段');
        d.protocol = next;
      },
    },
    {
      name: 'DTO 删除 disclosureOpen 可选字段',
      expect: '[DTO]',
      mutate: (d) => {
        const next = d.protocol.replace(/^[ \t]*disclosureOpen\?: boolean;[^\n]*\n/m, '');
        assert.notEqual(next, d.protocol, 'self-test 锚点未命中：disclosureOpen DTO 字段');
        d.protocol = next;
      },
    },
    {
      name: 'DTO 删除 secret-value-leak 校验',
      expect: '[DTO]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, "return nodeFail('secret-value-leak', id);", "return nodeFail('invalid-value', id);"); },
    },
    {
      name: 'CAPS 节点上限校验失效',
      expect: '[CAPS]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, 'if (rawNodes.length > COMPAT_UI_MAX_NODES) {', 'if (rawNodes.length > 999999) {'); },
    },
    {
      name: 'CAPS 选项上限常量被抬高',
      expect: '[CAPS]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, 'COMPAT_UI_MAX_OPTIONS: number = 64;', 'COMPAT_UI_MAX_OPTIONS: number = 640;'); },
    },
    {
      name: 'MAPPING 删除 slider 映射',
      expect: '[MAPPING]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, "  { kind: 'slider', control: CompatControl.Slider, arkui: 'Slider' },\n", ''); },
    },
    {
      name: 'MAPPING 渲染器漏 Select 分支',
      expect: '[MAPPING]',
      mutate: (d) => { d.view = d.view.split('CompatControl.Select').join('CompatControl.Empty'); },
    },
    {
      name: 'UNSUPPORTED fallback 树伪装成 ready',
      expect: '[UNSUPPORTED]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, "status: 'unsupported',", "status: 'ready',"); },
    },
    {
      name: 'UNSUPPORTED 未知 kind 不再拒绝',
      expect: '[UNSUPPORTED]',
      mutate: (d) => { d.protocol = replaceOnce(d.protocol, "return nodeFail('unknown-kind', kind);", "return nodeFail('invalid-node', id);"); },
    },
    {
      name: 'FALLBACK 不再回调 onCompatFallback(reason)',
      expect: '[FALLBACK]',
      mutate: (d) => { d.surface = replaceOnce(d.surface, 'this.onCompatFallback(reason);', '// no fallback'); },
    },
    {
      name: 'DIFF 刷新时丢弃槽位复用',
      expect: '[DIFF]',
      mutate: (d) => {
        d.surface = replaceOnce(d.surface,
          'let slot: CompatNodeSlot | undefined = this.slotByKey.get(key);',
          'let slot: CompatNodeSlot | undefined = undefined;');
      },
    },
    {
      name: 'DIFF ForEach 键退化为常量',
      expect: '[DIFF]',
      mutate: (d) => { d.surface = replaceOnce(d.surface, '(slot: CompatNodeSlot): string => slot.key)', '(slot: CompatNodeSlot): string => \'k\')'); },
    },
    {
      name: 'DIFF applyRow 改为整槽替换语义（无比较）',
      expect: '[DIFF]',
      mutate: (d) => { d.view = replaceOnce(d.view, 'if (this.label !== row.label) { this.label = row.label; }', 'this.label = row.label;'); },
    },
    {
      name: 'A11Y 去掉全部 accessibilityText',
      expect: '[A11Y]',
      mutate: (d) => { d.view = d.view.split('.accessibilityText(').join('.accessibilityGroup('); },
    },
    {
      name: 'A11Y a11yLabel 泄漏输入值',
      expect: '[A11Y]',
      mutate: (d) => {
        d.view = replaceOnce(d.view,
          'return this.description;\n  }',
          'return this.description + this.textValue;\n  }');
      },
    },
    {
      name: 'BUTTON 小号链接回退到 13',
      expect: '[BUTTON]',
      mutate: d => { d.view = d.view.replace('.height(this.visualHeight(28))\n      .fontSize(this.visualSize(Fs.CAPTION))', '.height(this.visualHeight(28))\n      .fontSize(this.visualSize(Fs.COMPACT))'); }
    },
    {
      name: 'BUTTON 改为 Capsule 按钮',
      expect: '[BUTTON]',
      mutate: (d) => { d.view = d.view.split('ButtonType.Normal').join('ButtonType.Capsule'); },
    },
    {
      name: 'BUTTON 去掉圆角度量',
      expect: '[BUTTON]',
      mutate: (d) => { d.view = d.view.split('Radius.M').join('Radius.XS'); },
    },
    {
      name: 'SCOPE 偷偷 import hostcore',
      expect: '[SCOPE]',
      mutate: (d) => {
        d.surface = replaceOnce(d.surface,
          "import { Fs, Lh, Radius, Sp } from 'appstate';",
          "import { Fs, Lh, Radius, Sp } from 'appstate';\nimport { compatProxy } from 'hostcore';");
      },
    },
    {
      name: 'SCOPE surface 起轮询定时器',
      expect: '[SCOPE]',
      mutate: (d) => {
        d.surface = replaceOnce(d.surface, 'aboutToAppear(): void {',
          'aboutToAppear(): void {\n    setInterval((): void => {}, 1000);');
      },
    },
    {
      name: 'SCOPE 接入 SettingsPane',
      expect: '[SCOPE]',
      mutate: (d) => { d.settingsPane = d.settingsPane + '\n// CompatMirrorSurface\nconst compatMirrorSurface = CompatMirrorSurface;\n'; },
    },
    {
      name: 'DEFAULT 默认开关翻为 true',
      expect: '[DEFAULT]',
      mutate: (d) => {
        d.surface = replaceOnce(d.surface,
          'COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = false;',
          'COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = true;');
      },
    },
    {
      name: 'SLOT 动作热路径退回 slots.indexOf',
      expect: '[SLOT]',
      mutate: (d) => {
        d.surface += '\nclass SlotIdentityIndexProbe { probe(x: CompatNodeSlot): number { return this.slots.indexOf(x); } }\n';
      },
    },
    {
      name: 'SLOT 槽位身份查找不再走 Map',
      expect: '[SLOT]',
      mutate: (d) => { d.surface = d.surface.replace(/:\s*Map\s*</g, ': Array<'); },
    },
  ];
  let failed = 0;
  for (const arm of arms) {
    const data = clone();
    arm.mutate(data);
    const fails = judge(data);
    const hit = fails.some((f) => f.startsWith(arm.expect));
    if (!hit) {
      failed += 1;
      console.error(`SELF-TEST 失败：${arm.name}（期望 ${arm.expect}，实际：${fails.slice(0, 3).join(' | ') || '无失败'}）`);
    }
  }
  if (failed > 0) {
    console.error(`self-test 失败：${failed}/${arms.length} 条变异臂未判红`);
    process.exit(1);
  }
  console.log(`PASS check-compat-ui-protocol-r51 --self-test（基线绿 + ${arms.length} 条静态变异 + ${replayCases.length + visualCases.length + identityRuntimeMutants.length} 条运行时变异全部判红）`);
}

// Run the production parser, row projection, observed slot model and mirror lifecycle.
// Only ArkUI decorators and the declarative build() are omitted in Node.
function loadRuntime(data) {
  const helpers = readFileSync(join(ROOT, 'connection/src/main/ets/protocol/JsonValue.ets'), 'utf8');
  const protocol = replaceOnce(data.protocol.replace(/import \{[^}]+\} from 'connection';/, ''),
    'const rows: CompatRenderRow[] = [];', 'const rows: CompatRenderRow[] = trackedRows([]);');
  const slots = data.view.slice(data.view.indexOf('export class CompatNodeSlot'), data.view.indexOf('@Component'));
  const mirror = data.surface.slice(data.surface.indexOf('export const COMPAT_UI_MIRROR_DEFAULT_ENABLED'),
    data.surface.indexOf('  build() {')).replace('struct CompatMirrorSurface', 'class CompatMirrorSurface')
    .replace(/@Component|@State|@Prop @Watch\('[^']+'\)/g, '') + '\n}';
  // Instrument the real coordinator source so replay asserts deterministic call counts.
  const runtimeCalls = { collectChildIds: 0, treeScanNodes: 0, parentGraphWrites: 0, jsonParse: 0, jsonStringify: 0 };
  const collectAnchor = 'function compatCollectChildIds(rawNodes: Object[]): Set<string> {';
  const treeLoopAnchor = 'for (let i = 0; i < this.tree.nodes.length; i++) {';
  const parentAnchor = 'if (this.listItemIds.size > 0 && removed.size > 0) { parents.set(this.tree.nodes[i].id, parentId); }';
  let coordinator = data.coordinator.replace(/import \{[^}]+\} from '[^']+';/g, '');
  coordinator = replaceOnce(coordinator, collectAnchor, collectAnchor + '\n  runtimeCalls.collectChildIds++;');
  assert.equal(countOf(coordinator, treeLoopAnchor), 2, 'coordinator tree scan anchor count');
  coordinator = coordinator.split(treeLoopAnchor).join(treeLoopAnchor + '\n        runtimeCalls.treeScanNodes++;');
  coordinator = replaceOnce(coordinator, parentAnchor,
    'if (this.listItemIds.size > 0 && removed.size > 0) { runtimeCalls.parentGraphWrites++; parents.set(this.tree.nodes[i].id, parentId); }');
  const source = [helpers, protocol, coordinator, slots, mirror].join('\n').replace(/^export /gm, '');
  // Count array operations instead of timing a threshold sensitive to host load.
  const stats = { reads: 0, writes: 0 };
  const trackedRows = rows => new Proxy(rows, {
    get(target, key) { stats.reads++; return target[key]; },
    set(target, key, value) { stats.writes++; target[key] = value; return true; }
  });
  const countingJson = {
    parse(text, reviver) { runtimeCalls.jsonParse++; return JSON.parse(text, reviver); },
    stringify(value, replacer, space) { runtimeCalls.jsonStringify++; return JSON.stringify(value, replacer, space); }
  };
  return runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) +
    '\n;({compatParseTree, compatParsePatch, compatApplyPatch, compatRenderRows, CompatMirrorSurface, DesktopCompatRuntimeCoordinator, runtimeCalls, stats, compatWireNode, compatSameVisual, desktopCompatSubscribeScript})',
    { trackedRows, stats, runtimeCalls, JSON: countingJson, Sp: { M: 12 } });
}

function checkCoordinatorReplay(runtime, data) {
  const sid = 'compat:replay';
  const base = { v: 1, surfaceId: sid, generation: 1, status: 'ready' };
  const treePush = (rev, nodes) => JSON.stringify({ ...base, type: 'tree', rev, seq: rev, nodes });
  const patchPush = (rev, upserts, removedIds = []) =>
    JSON.stringify({ ...base, type: 'patch', rev, seq: rev, upserts, removedIds });
  const mixed = [
    { id: 'sec1', parentId: '', kind: 'section', label: 'Settings' },
    { id: 'item-a', parentId: 'sec1', kind: 'list-item', label: 'Row A', description: 'row desc' },
    { id: 'sw1', parentId: 'item-a', kind: 'switch', label: 'Enable', checked: true },
    { id: 'item-b', parentId: 'sec1', kind: 'list-item', label: 'Row B' },
    { id: 'f1', parentId: 'item-b', kind: 'text-input', label: 'Name', value: 'alpha' },
    { id: 'n1', parentId: 'item-b', kind: 'notice', text: 'Plain notice' }
  ];
  const plain = [
    { id: 'sec2', parentId: '', kind: 'section', label: 'Plain' },
    { id: 'f2', parentId: 'sec2', kind: 'text-input', label: 'Field', value: 'one' },
    { id: 'n2', parentId: 'sec2', kind: 'notice', text: 'Plain text' },
    { id: 'l2', parentId: 'sec2', kind: 'link', label: 'More' }
  ];
  const mixedOps = [
    { name: 'arm', arm: sid },
    { name: 'mixed tree', raw: treePush(1, mixed) },
    { name: 'mixed value patch', raw: patchPush(2, [{ ...mixed[4], value: 'beta' }]) },
    { name: 'mixed toggle patch', raw: patchPush(3, [{ ...mixed[2], checked: false }]) },
    { name: 'mixed remove child', raw: patchPush(4, [], ['sw1']) },
    { name: 'mixed add child', raw: patchPush(5, [{ id: 'sw2', parentId: 'item-a', kind: 'switch', label: 'Again', checked: true }]) },
    { name: 'mixed new list item', raw: patchPush(6, [{ id: 'item-c', parentId: 'sec1', kind: 'list-item', label: 'Row C' }]) },
    { name: 'mixed child under new', raw: patchPush(7, [{ id: 'tx-c', parentId: 'item-c', kind: 'text', text: 'Inner' }]) },
    { name: 'mixed drop new item', raw: patchPush(8, [], ['item-c']) },
    { name: 'mixed bad upsert', raw: patchPush(9, [null]) },
    { name: 'mixed bad json', raw: '{not-json' },
    { name: 'mixed recover tree', raw: treePush(10, mixed) },
    { name: 'mixed stale patch', raw: patchPush(9, [{ ...mixed[4], value: 'stale' }]) },
    { name: 'mixed unsupported status', raw: JSON.stringify({ ...base, type: 'tree', rev: 11, seq: 11, status: 'unsupported', fallbackReason: 'x' }) }
  ];
  const plainOps = [
    { name: 'arm', arm: sid },
    { name: 'plain tree', raw: treePush(1, plain) },
    { name: 'plain value patch', raw: patchPush(2, [{ ...plain[1], value: 'two' }]) },
    { name: 'plain notice patch', raw: patchPush(3, [{ ...plain[2], text: 'Plain text 2' }]) },
    { name: 'plain remove link', raw: patchPush(4, [], ['l2']) },
    { name: 'plain bad upsert', raw: patchPush(5, [null]) },
    { name: 'plain recover tree', raw: treePush(6, plain) },
    { name: 'plain value patch 2', raw: patchPush(7, [{ ...plain[1], value: 'three' }]) },
    { name: 'plain add list-item', raw: patchPush(8, [{ id: 'item-z', parentId: 'sec2', kind: 'list-item', label: 'Z' }]) },
    { name: 'plain add child to list-item', raw: patchPush(9, [{ id: 'tz', parentId: 'item-z', kind: 'text', text: 'Z child' }]) },
    { name: 'plain remove child', raw: patchPush(10, [], ['tz']) },
    { name: 'plain remove list-item', raw: patchPush(11, [], ['item-z']) }
  ];
  const replay = (rt, ops) => {
    const coordinator = new rt.DesktopCompatRuntimeCoordinator();
    const trace = new Map();
    for (const op of ops) {
      if (op.arm !== undefined) {
        coordinator.armNextGeneration(op.arm);
        continue;
      }
      const before = { ...rt.runtimeCalls };
      const out = coordinator.acceptPush(op.raw);
      const calls = {};
      for (const key of Object.keys(before)) calls[key] = rt.runtimeCalls[key] - before[key];
      trace.set(op.name, {
        calls,
        snapshot: JSON.parse(JSON.stringify({
          ok: out.ok, code: out.code, changed: out.changed, mirrored: out.mirrored, tree: out.tree,
          stats: coordinator.stats(), rev: coordinator.currentRev(), armed: coordinator.isArmed(),
          surfaceId: coordinator.currentSurfaceId(), generation: coordinator.currentGeneration(),
          mirror: coordinator.shouldMirror()
        }))
      });
    }
    return trace;
  };
  // Force watchList=true to emulate the old always-scan path; optimized replay must match it step by step.
  const forcedScanSource = replaceOnce(data.coordinator,
    'let watchList: boolean = this.listItemIds.size > 0;', 'let watchList: boolean = true;');
  const baseline = loadRuntime({ ...data, coordinator: forcedScanSource });
  const compare = (label, ops) => {
    const actual = replay(runtime, ops);
    const expected = replay(baseline, ops);
    for (const op of ops) {
      if (op.arm !== undefined) continue;
      assert.deepEqual(actual.get(op.name).snapshot, expected.get(op.name).snapshot,
        `${label} must match forced-scan baseline at ${op.name}`);
    }
    return { actual, expected };
  };

  const mixedRun = compare('list-item replay', mixedOps);
  const mixedTrace = mixedRun.actual;
  const nodeOf = (step, id) => mixedTrace.get(step).snapshot.tree.nodes.find(node => node.id === id);
  assert.equal(mixedTrace.get('mixed tree').snapshot.mirrored, true, 'mixed tree mirrors');
  assert.equal(mixedTrace.get('mixed remove child').snapshot.ok, true, 'remove child accepted');
  assert.equal(nodeOf('mixed remove child', 'item-a').kind, 'text', 'list-item synthesizes text parent');
  assert.equal(mixedTrace.get('mixed add child').snapshot.ok, true, 'add child accepted');
  assert.equal(nodeOf('mixed add child', 'item-a').kind, 'row', 'list-item synthesizes row parent');
  assert.equal(mixedTrace.get('mixed child under new').snapshot.ok, true, 'new list item child accepted');
  assert.equal(nodeOf('mixed child under new', 'item-c').kind, 'row', 'new list-item parent row');
  assert.equal(nodeOf('mixed child under new', 'tx-c').kind, 'text', 'child node under new list-item');
  assert.equal(mixedTrace.get('mixed drop new item').snapshot.ok, true, 'drop new list item accepted');
  assert.equal(nodeOf('mixed drop new item', 'item-c'), undefined, 'dropped list-item removed');
  assert.equal(mixedTrace.get('mixed bad upsert').snapshot.ok, false, 'bad upsert rejected');
  assert.equal(mixedTrace.get('mixed bad upsert').snapshot.code, 'bad-push:bad-node', 'bad upsert code');
  assert.equal(mixedTrace.get('mixed bad upsert').snapshot.tree.status, 'unsupported', 'bad upsert fallback');
  assert.equal(mixedTrace.get('mixed bad json').snapshot.code, 'bad-push:invalid-json', 'invalid json code');
  assert.equal(mixedTrace.get('mixed recover tree').snapshot.mirrored, true, 'recover mixed tree');
  assert.equal(mixedTrace.get('mixed stale patch').snapshot.code, 'stale-rev', 'stale patch code');
  assert.equal(mixedTrace.get('mixed stale patch').snapshot.changed, false, 'stale patch unchanged');
  assert.equal(mixedTrace.get('mixed unsupported status').snapshot.code, 'remote-fallback', 'unsupported status');
  assert.equal(mixedTrace.get('mixed unsupported status').snapshot.tree.status, 'unsupported', 'unsupported fallback');
  for (const name of ['mixed value patch', 'mixed toggle patch', 'mixed remove child', 'mixed add child',
    'mixed new list item', 'mixed child under new', 'mixed drop new item']) {
    const calls = mixedTrace.get(name).calls;
    assert.equal(calls.collectChildIds, 1, `${name} keeps list scan`);
    assert.ok(calls.treeScanNodes > 0, `${name} keeps tree scan`);
    assert.equal(calls.jsonStringify, 1, `${name} stringifies wire once`);
    // String boundary still goes through JSON.parse twice (envelope + compatParsePatch); never claim otherwise.
    assert.equal(calls.jsonParse, 2, `${name} keeps the second JSON.parse boundary`);
  }
  assert.equal(mixedTrace.get('mixed remove child').calls.parentGraphWrites, mixed.length,
    'parent graph built on removal when list-items exist');
  assert.equal(mixedTrace.get('mixed value patch').calls.parentGraphWrites, 0,
    'parent graph skipped when no node is removed');

  const plainRun = compare('pure-tree replay', plainOps);
  const plainTrace = plainRun.actual;
  const plainBaseline = plainRun.expected;
  assert.equal(plainTrace.get('plain tree').snapshot.mirrored, true, 'plain tree mirrors');
  assert.equal(plainTrace.get('plain value patch').snapshot.ok, true, 'plain value patch accepted');
  assert.deepEqual(plainTrace.get('plain value patch').snapshot.tree.nodes.find(n => n.id === 'f2').value, 'two');
  assert.equal(plainTrace.get('plain notice patch').snapshot.ok, true, 'plain notice patch accepted');
  assert.equal(plainTrace.get('plain remove link').snapshot.ok, true, 'plain remove accepted');
  assert.equal(plainTrace.get('plain remove link').snapshot.tree.nodes.find(n => n.id === 'l2'), undefined);
  assert.equal(plainTrace.get('plain bad upsert').snapshot.code, 'bad-push:bad-node', 'plain bad upsert negative');
  assert.equal(plainTrace.get('plain bad upsert').snapshot.tree.status, 'unsupported', 'plain bad upsert fallback');
  assert.equal(plainTrace.get('plain recover tree').snapshot.mirrored, true, 'plain tree recovery');
  assert.equal(plainTrace.get('plain value patch 2').snapshot.ok, true, 'plain value patch 2 accepted');
  assert.equal(plainTrace.get('plain add list-item').snapshot.ok, true, 'plain add list-item accepted');
  assert.equal(plainTrace.get('plain add list-item').snapshot.tree.nodes.find(n => n.id === 'item-z').kind, 'text',
    'childless new list-item starts as text');
  assert.equal(plainTrace.get('plain add child to list-item').snapshot.ok, true, 'plain list child accepted');
  assert.equal(plainTrace.get('plain add child to list-item').snapshot.tree.nodes.find(n => n.id === 'item-z').kind,
    'row', 'new list-item becomes row with child');
  assert.equal(plainTrace.get('plain remove child').snapshot.tree.nodes.find(n => n.id === 'item-z').kind, 'text',
    'new list-item returns to text after child removal');
  assert.equal(plainTrace.get('plain remove list-item').snapshot.ok, true, 'plain remove list-item accepted');
  assert.equal(plainTrace.get('plain remove list-item').snapshot.tree.nodes.find(n => n.id === 'item-z'), undefined,
    'new list-item removed');
  for (const name of ['plain value patch', 'plain notice patch', 'plain remove link', 'plain bad upsert',
    'plain value patch 2']) {
    const actualCalls = plainTrace.get(name).calls;
    const baselineCalls = plainBaseline.get(name).calls;
    assert.equal(actualCalls.collectChildIds, 0, `pure tree patch ${name}: collect scan skipped`);
    assert.ok(baselineCalls.collectChildIds > 0, `forced-scan baseline ${name}: collect scan present`);
    assert.equal(actualCalls.treeScanNodes, 0, `pure tree patch ${name}: old-tree scans skipped`);
    assert.ok(baselineCalls.treeScanNodes > 0, `forced-scan baseline ${name}: old-tree scans present`);
    assert.equal(actualCalls.parentGraphWrites, 0, `pure tree patch ${name}: parent graph not built`);
    if (name !== 'plain bad upsert') {
      assert.equal(actualCalls.jsonStringify, 1, `pure tree patch ${name}: stringify count`);
      assert.equal(actualCalls.jsonParse, 2, `pure tree patch ${name}: parse count keeps string boundary`);
    }
  }
  assert.equal(plainTrace.get('plain value patch').calls.treeScanNodes, 0);
  assert.equal(plainBaseline.get('plain value patch').calls.treeScanNodes, plain.length * 2,
    'forced-scan baseline scans both old-tree loops');
  for (const name of ['plain add list-item', 'plain add child to list-item', 'plain remove child',
    'plain remove list-item']) {
    const actualCalls = plainTrace.get(name).calls;
    const baselineCalls = plainBaseline.get(name).calls;
    assert.equal(actualCalls.collectChildIds, 1, `${name}: list path scans child ids`);
    assert.equal(baselineCalls.collectChildIds, 1, `${name}: baseline also scans child ids`);
    assert.ok(actualCalls.treeScanNodes > 0, `${name}: list path keeps old-tree scans`);
    assert.equal(actualCalls.jsonStringify, 1, `${name}: stringify once`);
    assert.equal(actualCalls.jsonParse, 2, `${name}: parse twice via string entry`);
  }
  assert.ok(plainTrace.get('plain remove child').calls.parentGraphWrites > 0,
    'parent graph built on tracked list-item removal');
}

function checkCoordinatorBoundaries(runtime) {
  const sid = 'compat:bound';
  const pad = (text, target) => {
    assert.ok(text.length <= target, `fixture length ${text.length} <= ${target}`);
    return text + ' '.repeat(target - text.length);
  };
  const minimalTree = { v: 1, surfaceId: sid, generation: 1, status: 'ready', seq: 1,
    nodes: [{ id: 'base', parentId: '', kind: 'text', label: 'Base' }] };
  const rawTree = JSON.stringify(minimalTree);
  const minimalPatch = { v: 1, surfaceId: sid, generation: 1, seq: 2,
    upserts: [{ id: 'base', parentId: '', kind: 'text', label: 'Changed' }], removedIds: [] };
  const rawPatch = JSON.stringify(minimalPatch);
  // Original string entries stay strict: object inputs are rejected and 65536/65537 are exact.
  assert.equal(runtime.compatParseTree(JSON.parse(rawTree)).code, 'empty', 'string tree API rejects objects');
  assert.equal(runtime.compatParsePatch(JSON.parse(rawPatch)).code, 'empty', 'string patch API rejects objects');
  assert.equal(runtime.compatParseTree(pad(rawTree, 65536)).ok, true, 'string tree exact 65536 accepted');
  assert.equal(runtime.compatParseTree(pad(rawTree, 65537)).code, 'tree-too-large', 'string tree 65537 rejected');
  assert.equal(runtime.compatParsePatch(pad(rawPatch, 65536)).ok, true, 'string patch exact 65536 accepted');
  assert.equal(runtime.compatParsePatch(pad(rawPatch, 65537)).code, 'patch-too-large', 'string patch 65537 rejected');

  const rawPush = JSON.stringify({ ...minimalTree, type: 'tree', rev: 1, seq: 1 });
  const deltas = (before) => {
    const out = {};
    for (const key of Object.keys(before)) out[key] = runtime.runtimeCalls[key] - before[key];
    return out;
  };
  const newCoord = () => {
    const coord = new runtime.DesktopCompatRuntimeCoordinator();
    assert.equal(coord.armNextGeneration(sid), 1, 'fresh generation');
    return coord;
  };
  // Raw push cap remains 96 KiB, checked before JSON.parse.
  const capCoord = newCoord();
  let before = { ...runtime.runtimeCalls };
  const capOut = capCoord.acceptPush(pad(rawPush, 96 * 1024));
  assert.equal(capOut.ok, true, 'raw push exact 96 KiB accepted');
  const capCalls = deltas(before);
  assert.equal(capCalls.jsonParse, 2, 'raw exact 96 KiB parse count');
  assert.equal(capCalls.jsonStringify, 1, 'raw exact 96 KiB stringify count');
  const overCoord = newCoord();
  before = { ...runtime.runtimeCalls };
  const overOut = overCoord.acceptPush(pad(rawPush, 96 * 1024 + 1));
  assert.equal(overOut.ok, false, 'raw push 96 KiB + 1 rejected');
  assert.equal(overOut.code, 'bad-push:push-too-large', 'raw push cap code');
  const overCalls = deltas(before);
  assert.equal(overCalls.jsonParse, 0, 'over raw push rejected before JSON.parse');
  assert.equal(overCalls.jsonStringify, 0, 'over raw push rejected before JSON.stringify');

  // Mapped wire boundary through the real coordinator: exact 65536 accepted, 65537 rejected.
  const sizedTreePush = (target) => {
    const nodes = Array.from({ length: 32 }, (_, i) => ({ id: 'c' + i, parentId: '', kind: 'text', label: '' }));
    const baseWire = { v: 1, surfaceId: sid, seq: 1, generation: 1, status: 'ready', nodes };
    const padChars = target - JSON.stringify(baseWire).length;
    assert.ok(padChars >= 0 && padChars <= nodes.length * 2048, 'tree fixture range');
    const each = Math.floor(padChars / nodes.length);
    const rem = padChars % nodes.length;
    const filled = nodes.map((node, i) => ({ ...node, label: 'x'.repeat(each + (i < rem ? 1 : 0)) }));
    assert.equal(JSON.stringify({ ...baseWire, nodes: filled }).length, target, 'tree fixture exact length');
    return JSON.stringify({ ...baseWire, type: 'tree', rev: 1, seq: 1, nodes: filled });
  };
  const exactTreeCoord = newCoord();
  before = { ...runtime.runtimeCalls };
  const exactTreeOut = exactTreeCoord.acceptPush(sizedTreePush(65536));
  assert.equal(exactTreeOut.ok, true, 'coordinator wire tree exact 65536 accepted');
  assert.equal(exactTreeOut.mirrored, true, 'exact tree mirrored');
  let calls = deltas(before);
  assert.equal(calls.jsonStringify, 1, 'accepted wire tree stringify count');
  assert.equal(calls.jsonParse, 2, 'accepted wire tree still parses twice');
  const overTreeCoord = newCoord();
  before = { ...runtime.runtimeCalls };
  const overTreeOut = overTreeCoord.acceptPush(sizedTreePush(65537));
  assert.equal(overTreeOut.ok, false, 'coordinator wire tree 65537 rejected');
  assert.equal(overTreeOut.code, 'protocol:tree-too-large', 'coordinator wire tree code');
  assert.equal(overTreeOut.tree.status, 'unsupported', 'coordinator wire tree fallback');
  calls = deltas(before);
  assert.equal(calls.jsonStringify, 1, 'rejected wire tree stringify count');
  assert.equal(calls.jsonParse, 1, 'rejected wire tree rejected before inner parse');

  const sizedPatchPush = (target) => {
    const upserts = Array.from({ length: 32 }, (_, i) => ({ id: 'p' + i, parentId: '', kind: 'text', label: '' }));
    const baseWire = { v: 1, surfaceId: sid, seq: 2, generation: 1, upserts, removedIds: [] };
    const padChars = target - JSON.stringify(baseWire).length;
    assert.ok(padChars >= 0 && padChars <= upserts.length * 2048, 'patch fixture range');
    const each = Math.floor(padChars / upserts.length);
    const rem = padChars % upserts.length;
    const filled = upserts.map((node, i) => ({ ...node, label: 'x'.repeat(each + (i < rem ? 1 : 0)) }));
    assert.equal(JSON.stringify({ ...baseWire, upserts: filled }).length, target, 'patch fixture exact length');
    return JSON.stringify({ ...baseWire, type: 'patch', rev: 2, seq: 2, upserts: filled });
  };
  const patchBaseCoord = () => {
    const coord = newCoord();
    assert.equal(coord.acceptPush(rawPush).ok, true, 'patch boundary base tree accepted');
    return coord;
  };
  const exactPatchCoord = patchBaseCoord();
  before = { ...runtime.runtimeCalls };
  const exactPatchOut = exactPatchCoord.acceptPush(sizedPatchPush(65536));
  assert.equal(exactPatchOut.ok, true, 'coordinator wire patch exact 65536 accepted');
  calls = deltas(before);
  assert.equal(calls.jsonStringify, 1, 'accepted wire patch stringify count');
  assert.equal(calls.jsonParse, 2, 'accepted wire patch still parses twice');
  const overPatchCoord = patchBaseCoord();
  before = { ...runtime.runtimeCalls };
  const overPatchOut = overPatchCoord.acceptPush(sizedPatchPush(65537));
  assert.equal(overPatchOut.ok, false, 'coordinator wire patch 65537 rejected');
  assert.equal(overPatchOut.code, 'patch:patch-too-large', 'coordinator wire patch code');
  assert.equal(overPatchOut.tree.status, 'unsupported', 'coordinator wire patch fallback');
  calls = deltas(before);
  assert.equal(calls.jsonStringify, 1, 'rejected wire patch stringify count');
  assert.equal(calls.jsonParse, 1, 'rejected wire patch rejected before inner parse');
}

function checkVisual(runtime) {
  const origin = 'https://fixture.invalid';
  const script = runtime.desktopCompatSubscribeScript(origin, 'settings:fixture', 1);
  let subscription;
  runInNewContext(script, { window: { location: { origin } }, __DSHM_NATIVE_PLUGIN_SURFACE__: {
    mode: 'settings', compatSubscribe: args => { subscription = args; return {}; }
  } });
  assert.equal(subscription.nativeLayout, true, 'layout opt-in');
  const base = { v: 1, surfaceId: 'settings:fixture', seq: 1, generation: 1, status: 'ready' };
  const check = (visual, expected) => {
    const raw = { kind: 'button', id: 'control', label: 'Save', visual };
    const wire = runtime.compatWireNode(raw, false);
    assert.equal(wire.kind, 'button', 'semantic control preserved');
    assert.deepEqual(JSON.parse(JSON.stringify(wire)).visual, expected, 'wire visual');
    const tree = runtime.compatParseTree(JSON.stringify({ ...base, nodes: [raw] }));
    assert.equal(tree.ok, true, 'semantic tree preserved');
    const view = tree.tree.nodes[0];
    assert.deepEqual(JSON.parse(JSON.stringify(view)).visual, expected, 'tree visual');
    const patch = runtime.compatParsePatch(JSON.stringify({ ...base, seq: 2, upserts: [wire], removedIds: [] }));
    assert.equal(patch.ok, true, 'semantic patch preserved');
    const next = runtime.compatApplyPatch(tree.tree, patch.patch).nodes[0];
    assert.ok(runtime.compatSameVisual(expected, next.visual), 'patch visual');
    assert.equal(next.label, 'Save');
  };
  for (const invalid of [null, undefined, {}, 'color:red', [], { css: 'invalid', tone: 'icon', radius: -1 }]) {
    check(invalid, undefined);
  }
  const nested = { row: 1, pack: 256, packGap: 0, packSpread: false, packGrow: true };
  check(nested, nested);
  assert.equal(runtime.compatSameVisual(nested, { ...nested }), true, 'equal visual');
  check({ ...nested, pack: 257, packGap: 0.5, packGrow: 'true' }, { row: 1, packSpread: false });
  const limits = { pack: [1,256], packGap: [0,32], row: [1,256], panel: [1,256], gap: [0,32], space: [0,32], inset: [0,24], rule: [0,24], pad: [0,24],
    radius: [0,24], size: [10,22], weight: [400,700], height: [20,64], maxWidth: [96,720] };
  for (const [key, [min,max]] of Object.entries(limits)) {
    for (const n of [min, max]) check({ [key]: n, stack: false, url: 'invalid' }, { [key]: n, stack: false });
    for (const n of [min-1, max+1, min+0.5, String(min), true, null]) check({ [key]: n, spread: true }, { spread: true });
    assert.equal(runtime.compatSameVisual({ [key]: min }, { [key]: max }), false, 'changed visual');
  }
  for (const tone of ['muted','secondary','badge','primary','ghost','danger','filled','brand']) {
    check({ tone, weight: 500, stack: true, spread: false }, { tone, weight: 500, stack: true, spread: false });
  }
  check({ tone: 'custom', weight: 600, spread: 1, stack: 'true' }, { weight: 600 });
  // R190 stock toolbar tone is button-only; wire/tree/patch round-trip and other kinds ignore it.
  check({ tone: 'toolbar', gap: 6 }, { tone: 'toolbar', gap: 6 });
  assert.equal(runtime.compatSameVisual({ tone: 'toolbar' }, { tone: 'toolbar' }), true, 'equal visual');
  assert.equal(runtime.compatSameVisual({ tone: 'toolbar' }, {}), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ tone: 'toolbar' }, { tone: 'ghost' }), false, 'changed visual');
  // R198 stock outline tone is button-only; wire/tree/patch round-trip and other kinds ignore it.
  check({ tone: 'outline', gap: 6 }, { tone: 'outline', gap: 6 });
  assert.equal(runtime.compatSameVisual({ tone: 'outline' }, { tone: 'outline' }), true, 'equal visual');
  assert.equal(runtime.compatSameVisual({ tone: 'outline' }, {}), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ tone: 'outline' }, { tone: 'ghost' }), false, 'changed visual');
  for (const key of ['lightInk', 'placeholderOnly', 'titleOnly', 'packSpread', 'packGrow', 'neutralTint']) {
    for (const flag of [false, true]) check({ [key]: flag }, { [key]: flag });
    for (const flag of [null, 0, 1, 'false', 'true', {}, []]) check({ [key]: flag, gap: 6 }, { gap: 6 });
    assert.equal(runtime.compatSameVisual({ [key]: false }, {}), false, 'changed visual');
    assert.equal(runtime.compatSameVisual({ [key]: true }, {}), false, 'changed visual');
    assert.equal(runtime.compatSameVisual({ [key]: true }, { [key]: false }), false, 'changed visual');
    assert.equal(runtime.compatSameVisual({ [key]: false }, { [key]: true }), false, 'changed visual');
  }
  for (const value of [20, 21, 50, 89, 90, 99, 100]) {
    check({ disabledOpacity: value, gap: 6 }, { disabledOpacity: value, gap: 6 });
  }
  for (const value of [19, 101, 20.5, 50.5, 89.5, 100.5, '20', '100', true, false, null, undefined]) {
    check({ disabledOpacity: value, gap: 6 }, { gap: 6 });
  }
  assert.equal(runtime.compatSameVisual({ disabledOpacity: 20 }, { disabledOpacity: 20 }), true, 'equal visual');
  assert.equal(runtime.compatSameVisual({ disabledOpacity: 20 }, {}), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ disabledOpacity: 20 }, { disabledOpacity: 21 }), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ disabledOpacity: 20 }, { disabledOpacity: 90 }), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ disabledOpacity: 90 }, { disabledOpacity: 89 }), false, 'changed visual');
  for (const key of ['tone','stack','spread']) {
    assert.equal(runtime.compatSameVisual({ [key]: key === 'tone' ? 'primary' : true }, {}), false, 'changed visual');
  }
  // Optional icon hint: whitelist three keys on ordinary buttons only; wire/tree/patch round-trip.
  const iconBase = { v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready' };
  const iconKeys = ['close-outline', 'plus-outline', 'search-outline'];
  for (const icon of iconKeys) {
    check({ icon }, { icon });
    assert.equal(runtime.compatSameVisual({ icon }, { icon }), true, 'equal visual');
  }
  for (const bad of ['unknown-outline', 'theme-close', 'Close', '', 42, true, null, {}, []]) {
    check({ icon: bad, gap: 6 }, { gap: 6 });
  }
  assert.equal(runtime.compatSameVisual({ icon: 'close-outline' }, { icon: 'plus-outline' }), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ icon: 'close-outline' }, {}), false, 'changed visual');
  const nonButton = { kind: 'link', id: 'other', label: 'Label', visual: { icon: 'close-outline', gap: 6 } };
  const nonButtonWire = runtime.compatWireNode(nonButton, false);
  assert.equal(nonButtonWire.kind, 'link', 'semantic control preserved');
  assert.equal(nonButtonWire.visual?.icon, undefined, 'non-button wire must reject icon');
  assert.equal(nonButtonWire.visual?.gap, 6, 'non-button keeps other visual hints');
  const nonButtonTree = runtime.compatParseTree(JSON.stringify({ ...iconBase, nodes: [nonButton] }));
  assert.equal(nonButtonTree.ok, true, nonButtonTree.code);
  assert.equal(nonButtonTree.tree.nodes[0].visual?.icon, undefined, 'non-button tree must reject icon');
  assert.equal(nonButtonTree.tree.nodes[0].visual?.gap, 6);
  const nonButtonPatch = runtime.compatParsePatch(JSON.stringify({
    ...iconBase, seq: 2, upserts: [nonButton], removedIds: []
  }));
  assert.equal(nonButtonPatch.ok, true, nonButtonPatch.code);
  assert.equal(nonButtonPatch.patch.upserts[0].visual?.icon, undefined, 'non-button patch must reject icon');
  const iconOnly = { kind: 'button', id: 'icon', label: '', a11yLabel: 'Close panel',
    visual: { icon: 'close-outline' } };
  const iconWire = runtime.compatWireNode(iconOnly, false);
  assert.equal(iconWire.label, '', 'icon-only wire label must stay omitted');
  assert.equal(iconWire.a11yLabel, 'Close panel', 'icon-only wire keeps original a11yLabel');
  assert.equal(iconWire.visual.icon, 'close-outline', 'icon-only wire icon');
  // R190/R198 stock toolbar/outline tones are button-only; other kinds ignore them across wire/tree/patch.
  for (const tone of ['toolbar', 'outline']) {
    for (const kind of ['link', 'switch', 'text-input', 'text']) {
      const raw = { kind, id: 'other', label: 'Label', visual: { tone, gap: 6 } };
      const wire = runtime.compatWireNode(raw, false);
      assert.equal(wire.visual?.tone, undefined, kind + ' wire must reject ' + tone);
      assert.equal(wire.visual?.gap, 6, kind + ' keeps other visual hints');
      const tree = runtime.compatParseTree(JSON.stringify({ ...iconBase, nodes: [raw] }));
      assert.equal(tree.ok, true, tree.code);
      assert.equal(tree.tree.nodes[0].visual?.tone, undefined, kind + ' tree must reject ' + tone);
      assert.equal(tree.tree.nodes[0].visual?.gap, 6, kind + ' tree keeps other visual hints');
      const patch = runtime.compatParsePatch(JSON.stringify({ ...iconBase, seq: 2, upserts: [raw], removedIds: [] }));
      assert.equal(patch.ok, true, patch.code);
      assert.equal(patch.patch.upserts[0].visual?.tone, undefined, kind + ' patch must reject ' + tone);
      assert.equal(patch.patch.upserts[0].visual?.gap, 6, kind + ' patch keeps other visual hints');
    }
  }
  // Disclosure hints: boolean summary state and controlled chevron; wire/tree/patch round-trip.
  for (const open of [true, false]) {
    for (const chevron of [true, false]) {
      check({ disclosureOpen: open, disclosureChevron: chevron, gap: 6 },
        { disclosureOpen: open, disclosureChevron: chevron, gap: 6 });
    }
    check({ disclosureOpen: open }, { disclosureOpen: open });
    assert.equal(runtime.compatSameVisual({ disclosureOpen: open }, { disclosureOpen: open, disclosureChevron: true }), false, 'changed visual');
  }
  check({ disclosureChevron: true }, undefined);
  check({ disclosureChevron: true, gap: 6 }, { gap: 6 });
  check({ disclosureOpen: true, icon: 'close-outline', disclosureChevron: true },
    { icon: 'close-outline', disclosureOpen: true });
  for (const bad of [null, 1, 'true', {}, []]) {
    check({ disclosureOpen: bad, gap: 6 }, { gap: 6 });
    check({ disclosureOpen: true, disclosureChevron: bad, gap: 6 }, { disclosureOpen: true, gap: 6 });
  }
  assert.equal(runtime.compatSameVisual({ disclosureOpen: true }, { disclosureOpen: false }), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ disclosureOpen: true }, {}), false, 'changed visual');
  assert.equal(runtime.compatSameVisual({ disclosureOpen: false }, { disclosureOpen: false }), true, 'equal visual');
  for (const kind of ['link', 'switch', 'text-input']) {
    const raw = { kind, id: 'other', label: 'Label', visual: { disclosureOpen: true, disclosureChevron: true, gap: 6 } };
    const wire = runtime.compatWireNode(raw, false);
    assert.equal(wire.visual?.disclosureOpen, undefined, kind + ' wire must reject disclosureOpen');
    assert.equal(wire.visual?.disclosureChevron, undefined, kind + ' wire must reject disclosureChevron');
    assert.equal(wire.visual?.gap, 6);
    const tree = runtime.compatParseTree(JSON.stringify({ ...iconBase, nodes: [raw] }));
    assert.equal(tree.ok, true, tree.code);
    assert.equal(tree.tree.nodes[0].visual?.disclosureOpen, undefined, kind + ' tree must reject disclosureOpen');
    assert.equal(tree.tree.nodes[0].visual?.disclosureChevron, undefined, kind + ' tree must reject disclosureChevron');
    assert.equal(tree.tree.nodes[0].visual?.gap, 6);
    const patch = runtime.compatParsePatch(JSON.stringify({ ...iconBase, seq: 2, upserts: [raw], removedIds: [] }));
    assert.equal(patch.ok, true, patch.code);
    assert.equal(patch.patch.upserts[0].visual?.disclosureOpen, undefined, kind + ' patch must reject disclosureOpen');
    assert.equal(patch.patch.upserts[0].visual?.disclosureChevron, undefined, kind + ' patch must reject disclosureChevron');
    assert.equal(patch.patch.upserts[0].visual?.gap, 6);
  }
}

function checkMirror(runtime) {
  const { compatParseTree, compatParsePatch, compatApplyPatch, compatRenderRows, CompatMirrorSurface, stats } = runtime;
  const base = { v: 1, surfaceId: 'fixture', seq: 1, generation: 1, status: 'ready' };
  const parse = nodes => {
    const result = compatParseTree(JSON.stringify({ ...base, nodes }));
    assert.ok(result.ok, result.code);
    return result.tree;
  };
  const patch = (tree, upserts, removedIds = []) => {
    const update = compatParsePatch(JSON.stringify({ ...base, seq: tree.seq + 1, upserts, removedIds }));
    assert.ok(update.ok, update.code);
    return compatApplyPatch(tree, update.patch);
  };
  const text = (id, parentId = '') => ({ id, kind: 'text', label: id, parentId });
  const nodes = [{ kind: 'card', id: 'a', label: 'Outer' }, text('x', 'a'),
    { kind: 'card', id: 'b', parentId: 'a' }, text('y', 'b'),
    { kind: 'row', id: 'field', parentId: 'a', label: 'Inherited' },
    { kind: 'text-input', id: 'input', parentId: 'field', value: 'old' }, text('tail')];
  const tree = parse(nodes);
  assert.deepEqual(Array.from(compatRenderRows(tree), row => [row.node.id, row.cardFirst, row.cardLast]), [
    ['a', false, false], ['x', true, false], ['y', true, true], ['input', false, true], ['tail', false, false]
  ], 'card boundaries');
  const mirror = new CompatMirrorSurface();
  function show(source) {
    mirror.tree = source;
    mirror.syncTree();
    assert.equal(mirror.slotByKey.size, mirror.slots.length, 'stale slot');
    assert.equal(mirror.liveIds.size, mirror.slots.length);
    for (const slot of mirror.slots) {
      assert.ok(mirror.liveIds.has(slot.id));
      assert.equal(mirror.slotByKey.get(slot.id + '|' + slot.kind), slot);
    }
    return mirror.slots;
  }
  mirror.mirrorEnabled = true;
  const original = show(tree);
  const input = original[3];
  const revision = input.editRevision;
  assert.equal(input.label, 'Inherited');
  const updated = patch(tree, [{ ...nodes[5], value: 'new' }]);
  assert.equal(show(updated), original, 'value-only patch replaced the slots array');
  assert.equal(original[3], input);
  assert.equal(input.textValue, 'new');
  assert.equal(input.editRevision, revision + 1);
  const trimmed = show(patch(updated, [], ['tail']));
  assert.equal(trimmed.length, 4);
  assert.equal(trimmed[3], input);
  const reordered = show(parse([nodes[0], nodes[4], nodes[5], nodes[1], nodes[2], nodes[3]]));
  assert.equal(reordered[1], input);
  assert.equal(input.cardFirst, true);
  assert.equal(input.cardLast, false);
  const next = show({ ...tree, generation: 2 })[3];
  assert.notEqual(next, input);
  assert.notEqual(next.key, input.key, 'generation must change the ForEach key');
  assert.notEqual(show({ ...tree, generation: 2, surfaceId: 'other' })[3].key, next.key, 'surface must change the ForEach key');
  show(tree);
  const replaced = mirror.slots[3];
  const changedKind = show(parse([text('input')]))[0];
  assert.equal(changedKind.kind, 'text');
  assert.notEqual(changedKind, replaced);
  assert.notEqual(changedKind.key, replaced.key);
  assert.equal(show(parse([])).length, 0);
  const reversed = patch(parse([]), nodes.slice().reverse());
  const removed = patch(reversed, [], ['a', 'b', 'a']);
  assert.ok(removed, 'cascade removal');
  assert.deepEqual(Array.from(removed.nodes, n => n.id), ['tail'], 'cascade removal');
  assert.equal(patch(tree, [text('orphan', 'missing')]), undefined);
  assert.equal(patch(tree, [text('x', 'y'), text('y', 'x')]), undefined);
  assert.equal(patch(tree, [{ kind: 'card', id: 'nested', parentId: 'b' }]), undefined);
  const field = { kind: 'text-input', id: 'f', label: 'Name', value: 'Draft', visual: { stack: true, panel: 1 } };
  const group = { row: 1, gap: 8, inset: 16, panel: 1 };
  const styled = parse([
    { ...text('title'), visual: group }, { ...text('badge'), visual: { ...group, tone: 'badge' } },
    field, { ...text('meta'), visual: { panel: 2 } }
  ]);
  show(styled);
  const lines = mirror.lines;
  assert.deepEqual(Array.from(lines, line => line.items.map(slot => slot.id).join(',')),
    ['title,badge', 'f', 'meta'], 'inline membership');
  assert.deepEqual(Array.from(lines, line => [line.first, line.last]),
    [[true, false], [false, true], [true, true]], 'panel edges');
  const draft = mirror.slots[2];
  show(patch(styled, [{ ...field, value: 'Updated' }]));
  assert.equal(mirror.lines, lines, 'value-only patch rebuilt visual lines');
  assert.equal(lines[1].items[0], draft);
  assert.equal(draft.textValue, 'Updated');
  show(patch(styled, [{ ...text('badge'), visual: { panel: 1 } }]));
  assert.equal(mirror.lines.length, 4, 'style-only regroup');
  assert.equal(mirror.slots[2], draft);
  const pair = { stack: true, row: 7, gap: 8 };
  show(parse([{ ...field, visual: pair }, { ...field, id: 'second', visual: pair }]));
  assert.equal(mirror.lines[0].fields, true);
  assert.equal(mirror.lines[0].items.length, 2);
  // The outer title gap and the inner badge gap share a row but remain distinct.
  const entry = { ...field, placeholder: 'Name', visual: { placeholderOnly: true } };
  const button = { id: 'action', kind: 'button', label: 'Save', visual: { tone: 'primary', lightInk: false } };
  const sample = parse([{ ...text('t'), visual: { row: 1, gap: 10 } },
    { ...text('b'), visual: { row: 1, gap: 6, tone: 'badge' } }, entry, button]);
  const projected = show(sample);
  assert.equal(projected[0].visual.gap, 10);
  assert.equal(mirror.lines[0].gap, 6, 'nested gap');
  assert.equal(mirror.lines[0].inlineOffset(projected[0]), 0);
  assert.equal(mirror.lines[0].inlineOffset(projected[1]), 0);
  assert.equal(projected[1].visual.gap, 6);
  assert.equal(projected[2].visual.placeholderOnly, true);
  assert.equal(projected[2].a11yLabel(), 'Name');
  assert.equal(projected[3].visual.lightInk, false);
  const editRevision = projected[2].editRevision;
  show(patch(sample, [{ ...entry, visual: { placeholderOnly: false } },
    { ...button, visual: { ...button.visual, lightInk: true } }]));
  assert.equal(mirror.slots[2], projected[2]);
  assert.equal(mirror.slots[2].editRevision, editRevision);
  assert.equal(mirror.slots[2].visual.placeholderOnly, false);
  assert.equal(mirror.slots[3].visual.lightInk, true);
  // A title and a nested wrapping flex use distinct gaps without inserting fake action nodes.
  const outer = { row: 1, gap: 10 };
  const inner = { ...outer, pack: 2, packGap: 6, packSpread: true, packGrow: true };
  const title = { ...text('heading'), visual: outer };
  const badge = { ...text('tag'), visual: { ...inner, tone: 'badge' } };
  const action = { ...button, visual: inner };
  const nested = parse([title, badge, action]);
  const [,savedBadge,savedAction] = show(nested);
  const savedLine = mirror.lines[0];
  const groups = savedLine.groups;
  assert.equal(groups?.length, 2, 'nested inline count');
  assert.deepEqual([savedLine.gap, savedLine.spread, groups[1].gap, groups[1].spread, groups[1].grow],
    [10, false, 6, true, true], 'nested inline properties');
  assert.equal(groups[1].items[0], savedBadge, 'nested inline slot');
  assert.equal(groups[1].items[1], savedAction, 'nested inline button');
  show(patch(nested, [{ ...action, label: 'Retry' }]));
  assert.equal(mirror.lines[0], savedLine, 'preserve group on label update');
  assert.equal(groups[1].items[1].label, 'Retry');
  show(parse([title, action, badge]));
  assert.equal(mirror.lines[0].groups[1].items[0], savedAction, 'reordered button identity');
  const newStyle = { ...inner, packGap: 9, packGrow: false };
  show(parse([title, { ...badge, visual: newStyle }, { ...action, visual: newStyle }]));
  assert.notEqual(mirror.lines[0].key, savedLine.key, 'nested style needs new line key');
  assert.equal(mirror.lines[0].groups[1].items[0], savedBadge);
  show(parse([title, badge, { ...action, visual: { ...inner, packGap: 7 } }]));
  assert.equal(mirror.lines[0].groups, undefined, 'inconsistent child gap');
  show(parse([title, badge, { ...field, visual: inner }]));
  assert.equal(mirror.lines[0].groups, undefined, 'field inside a group');
  show(parse([title, badge, { ...text('split'), visual: outer }, action]));
  assert.equal(mirror.lines[0].groups, undefined, 'non-contiguous singletons');
  show(parse([{id:'card',kind:'card'}, { ...title, parentId: 'card' }, badge, action]));
  assert.equal(mirror.lines.length, 2, 'parent boundary');
  show(nested);
  assert.equal(mirror.lines.length, 1, 'reparenting without changing ids');
  show(tree);
  assert.equal(mirror.lines.length, 0, 'legacy tree keeps flat projection');
  // Icon-only button keeps the same slot across snapshot, icon change and icon removal.
  const iconOnly = { id: 'icon-action', kind: 'button', label: '', a11yLabel: 'Close panel',
    visual: { icon: 'close-outline' } };
  const iconTree = parse([text('leading'), iconOnly]);
  const iconSlots = show(iconTree);
  const iconSlot = iconSlots[1];
  assert.equal(iconSlot.label, '');
  assert.equal(iconSlot.a11yLabel(), 'Close panel');
  assert.equal(iconSlot.visual.icon, 'close-outline');
  const changedIconTree = patch(iconTree, [{ ...iconOnly, visual: { icon: 'plus-outline' } }]);
  const changedIconSlots = show(changedIconTree);
  assert.equal(changedIconSlots[1], iconSlot, 'icon change must keep slot');
  assert.equal(iconSlot.visual.icon, 'plus-outline');
  assert.equal(iconSlot.a11yLabel(), 'Close panel');
  const removedIconTree = patch(changedIconTree, [
    { id: 'icon-action', kind: 'button', label: 'Add', a11yLabel: 'Add item' }
  ]);
  const removedIconSlots = show(removedIconTree);
  assert.equal(removedIconSlots[1], iconSlot, 'icon removal must keep slot');
  assert.equal(iconSlot.visual, undefined);
  assert.equal(iconSlot.label, 'Add');
  assert.equal(iconSlot.a11yLabel(), 'Add item');
  // Legacy summary tree (no disclosure hints) adopts true/false/removal patches without replacing its slot.
  const legacySummary = { id: 'summary', kind: 'button', label: '▸ Advanced' };
  const summaryTree = parse([text('leading'), legacySummary]);
  const summarySlots = show(summaryTree);
  const summarySlot = summarySlots[1];
  assert.equal(summarySlot.label, '▸ Advanced');
  assert.equal(summarySlot.visual, undefined);
  let summaryState = summaryTree;
  for (const [label, visual] of [
    ['▾ Advanced', { disclosureOpen: true, disclosureChevron: true }],
    ['▸ Advanced', { disclosureOpen: false, disclosureChevron: true }],
    ['▸ Advanced', { disclosureOpen: false, disclosureChevron: false }],
    ['Advanced', undefined]
  ]) {
    summaryState = patch(summaryState, [{ ...legacySummary, label, visual }]);
    const nextSlots = show(summaryState);
    assert.equal(nextSlots, summarySlots, 'disclosure patch replaced the slots array');
    assert.equal(nextSlots[1], summarySlot, 'disclosure patch replaced the slot');
    assert.equal(summarySlot.label, label);
    assert.equal(summarySlot.visual?.disclosureOpen, visual?.disclosureOpen);
    assert.equal(summarySlot.visual?.disclosureChevron, visual?.disclosureChevron);
  }
  checkCompatSlotIdentity(runtime);
  const sizes = [];
  for (const total of [64, 128, 256]) {
    const large = parse([{ kind: 'card', id: 'card' },
      ...Array.from({ length: total - 1 }, (_, i) => text('item' + i, 'card'))]);
    stats.reads = stats.writes = 0;
    const rows = compatRenderRows(large);
    const touches = stats.reads + stats.writes;
    assert.equal(rows.length, total - 1);
    assert.ok(touches <= 10 * total, 'row operations must scale linearly');
    sizes.push(total + ' nodes=' + touches);
  }
  return sizes;
}

// Exercise the production parser and its JSON helpers with actual DOM option values.
function checkSelectOptions({ compatParseTree: parse, compatParsePatch, compatApplyPatch }) {
  const select = (values, value) => parse(JSON.stringify({
    v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready',
    nodes: [{ id: 'mode', kind: 'select', value,
      options: values.map(value => ({ value, label: value || 'Default' })) }],
  }));
  for (const selected of ['', 'manual']) {
    const result = select(['', 'manual'], selected);
    assert.equal(result.ok, true, result.code);
    assert.equal(result.tree.nodes[0].value, selected);
    assert.equal(result.tree.nodes[0].options[0].value, '');
    const update = compatParsePatch(JSON.stringify({
      v: 1, surfaceId: 'settings', seq: 2, generation: 1, removedIds: [],
      upserts: [{ ...result.tree.nodes[0], value: selected ? '' : 'manual' }],
    }));
    assert.equal(update.ok, true, update.code);
    const merged = compatApplyPatch(result.tree, update.patch);
    assert.equal(merged.nodes[0].value, selected ? '' : 'manual');
  }
  for (const values of [['', ''], [undefined], [null], [42], ['x'.repeat(2049)]]) {
    assert.equal(select(values, '').code, 'invalid-options');
  }
  assert.equal(select(['', 'manual'], 'missing').code, 'select-value-missing');
}

// Optional a11yLabel overrides screen-reader text without touching visible label/description.
function checkA11yLabel({ compatParseTree, compatParsePatch, compatApplyPatch, CompatMirrorSurface }) {
  const base = { v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready' };
  const treeOf = (nodes, seq = 1) => compatParseTree(JSON.stringify({ ...base, seq, nodes }));
  const patchOf = (upserts, seq = 2) => compatParsePatch(JSON.stringify({
    ...base, seq, removedIds: [], upserts
  }));
  const visible = {
    id: 'name', kind: 'text-input', label: 'Display name', description: 'Shown on profile',
    value: 'Ada', a11yLabel: 'Profile name field'
  };
  const parsed = treeOf([visible]);
  assert.equal(parsed.ok, true, parsed.code);
  const node = parsed.tree.nodes[0];
  assert.equal(node.label, 'Display name');
  assert.equal(node.description, 'Shown on profile');
  assert.equal(node.a11yLabel, 'Profile name field');
  const mirror = new CompatMirrorSurface();
  mirror.mirrorEnabled = true;
  const show = source => {
    mirror.tree = source;
    mirror.syncTree();
    return mirror.slots;
  };
  const slots = show(parsed.tree);
  const slot = slots[0];
  assert.equal(slot.label, 'Display name');
  assert.equal(slot.description, 'Shown on profile');
  assert.equal(slot.a11yLabel(), 'Profile name field');
  const revision = slot.editRevision;
  const renamed = patchOf([{ ...visible, a11yLabel: 'Profile name, required' }]);
  assert.equal(renamed.ok, true, renamed.code);
  const renamedTree = compatApplyPatch(parsed.tree, renamed.patch);
  assert.ok(renamedTree, 'a11yLabel patch must apply');
  assert.equal(renamedTree.nodes[0].label, 'Display name');
  assert.equal(renamedTree.nodes[0].a11yLabel, 'Profile name, required');
  const sameSlots = show(renamedTree);
  assert.equal(sameSlots, slots, 'a11yLabel-only patch rebuilt slots');
  assert.equal(sameSlots[0], slot, 'a11yLabel-only patch replaced the slot');
  assert.equal(slot.label, 'Display name');
  assert.equal(slot.a11yLabel(), 'Profile name, required');
  assert.equal(slot.editRevision, revision);
  const cleared = patchOf([{ id: visible.id, kind: visible.kind, label: visible.label,
    description: visible.description, value: visible.value }], 3);
  assert.equal(cleared.ok, true, cleared.code);
  const clearedTree = compatApplyPatch(renamedTree, cleared.patch);
  assert.ok(clearedTree, 'patch without a11yLabel must apply');
  assert.equal(clearedTree.nodes[0].a11yLabel, undefined);
  assert.equal(show(clearedTree), slots);
  assert.equal(slot.a11yLabel(), 'Display name。Shown on profile', 'patch removal must fall back');
  assert.equal(slot.label, 'Display name');
  const snapshot = treeOf([
    { id: 'save', kind: 'button', label: 'Save' },
    { id: 'note', kind: 'text', label: '', description: 'Only description' }
  ]);
  assert.equal(snapshot.ok, true, snapshot.code);
  assert.equal(snapshot.tree.nodes[0].a11yLabel, undefined);
  const plain = show(snapshot.tree);
  assert.equal(plain[0].a11yLabel(), 'Save', 'snapshot without a11yLabel must fall back to label');
  assert.equal(plain[1].a11yLabel(), 'Only description', 'snapshot fallback must use description');
  const maxText = 'a'.repeat(2048);
  const maxTree = treeOf([{ id: 'max', kind: 'text', label: 'Max', a11yLabel: maxText }]);
  assert.equal(maxTree.ok, true, maxTree.code);
  assert.equal(maxTree.tree.nodes[0].a11yLabel, maxText);
  for (const bad of [42, true, {}, [], 'b'.repeat(2049)]) {
    const badTree = treeOf([{ id: 'bad', kind: 'text', label: 'Bad', a11yLabel: bad }]);
    const badPatch = patchOf([{ id: 'bad', kind: 'text', label: 'Bad', a11yLabel: bad }]);
    assert.equal(badTree.ok, false, 'tree must reject bad a11yLabel');
    assert.equal(badPatch.ok, false, 'patch must reject bad a11yLabel');
    const descTree = treeOf([{ id: 'bad', kind: 'text', label: 'Bad', description: bad }]);
    const descPatch = patchOf([{ id: 'bad', kind: 'text', label: 'Bad', description: bad }]);
    assert.equal(badTree.code, descTree.code, 'a11yLabel tree rejection must match description');
    assert.equal(badPatch.code, descPatch.code, 'a11yLabel patch rejection must match description');
  }
}

// R188: optional integerInput hint is accepted/cleared only as primitive true on non-secret text-input.
function checkIntegerInput({ compatParseTree, compatParsePatch, compatApplyPatch, CompatMirrorSurface }) {
  const base = { v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready' };
  const treeOf = (node, seq = 1) => compatParseTree(JSON.stringify({ ...base, seq, nodes: [node] }));
  const patchOf = (node, seq = 2) => compatParsePatch(JSON.stringify({ ...base, seq, removedIds: [], upserts: [node] }));
  const field = { id: 'count', kind: 'text-input', label: 'Count', value: '3', min: 0, step: 1 };
  const plain = treeOf(field);
  assert.equal(plain.ok, true, plain.code);
  assert.equal(plain.tree.nodes[0].integerInput, undefined);
  const snapshot = treeOf({ ...field, integerInput: true });
  assert.equal(snapshot.ok, true, snapshot.code);
  assert.equal(snapshot.tree.nodes[0].integerInput, true, 'snapshot must keep primitive true');
  assert.equal(snapshot.tree.nodes[0].value, '3', 'draft stays the original v1 string');
  const enabled = patchOf({ ...field, integerInput: true });
  assert.equal(enabled.ok, true, enabled.code);
  assert.equal(enabled.patch.upserts[0].integerInput, true, 'patch must keep primitive true');
  const enabledTree = compatApplyPatch(plain.tree, enabled.patch);
  assert.equal(enabledTree.nodes[0].integerInput, true);
  assert.equal(enabledTree.nodes[0].value, '3');
  const mirror = new CompatMirrorSurface();
  mirror.mirrorEnabled = true;
  const show = source => { mirror.tree = source; mirror.syncTree(); return mirror.slots; };
  const slots = show(plain.tree);
  const slot = slots[0];
  const revision = slot.editRevision;
  assert.equal(show(snapshot.tree), slots, 'integerInput snapshot must keep slots');
  assert.equal(show(enabledTree), slots, 'integerInput patch must keep slots');
  assert.equal(show(enabledTree)[0], slot, 'integerInput patch must keep the slot');
  for (const cleared of [{ ...field }, { ...field, integerInput: false }]) {
    const off = patchOf(cleared, 3);
    assert.equal(off.ok, true, off.code);
    const offTree = compatApplyPatch(enabledTree, off.patch);
    assert.equal(offTree.nodes[0].integerInput, undefined, 'patch without true must clear integerInput');
    assert.equal(show(offTree), slots, 'clearing integerInput must keep slots');
    assert.equal(show(offTree)[0], slot, 'clearing integerInput must keep the slot');
    assert.equal(slot.editRevision, revision, 'integerInput change must not reset the draft');
  }
  for (const bad of [false, 1, 'true', null, {}, [], [true]]) {
    const badTree = treeOf({ ...field, integerInput: bad });
    const badPatch = patchOf({ ...field, integerInput: bad });
    assert.equal(badTree.ok, true, `snapshot must ignore ${JSON.stringify(bad)}: ${badTree.code}`);
    assert.equal(badPatch.ok, true, `patch must ignore ${JSON.stringify(bad)}: ${badPatch.code}`);
    assert.equal(badTree.tree.nodes[0].integerInput, undefined);
    assert.equal(badPatch.patch.upserts[0].integerInput, undefined);
  }
  for (const other of [{ ...field, id: 'area', kind: 'textarea' }, { ...field, id: 'note', kind: 'text' },
    { ...field, id: 'secret', value: '', secret: true }]) {
    const result = treeOf({ ...other, integerInput: true });
    assert.equal(result.ok, true, result.code);
    assert.equal(result.tree.nodes[0].integerInput, undefined, 'hint only allowed on non-secret text-input');
  }
}

// R189: optional fieldWidth (integer 32..720 vp) only on text-input; visual-only updates keep slots.
function checkFieldWidth({ compatParseTree, compatParsePatch, compatApplyPatch, compatWireNode, compatSameVisual, CompatMirrorSurface }, view) {
  const base = { v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready' };
  const field = { id: 'model', kind: 'text-input', label: 'Model', value: 'v1', visual: { fieldWidth: 52, maxWidth: 200 } };
  const treeOf = (node, seq = 1) => compatParseTree(JSON.stringify({ ...base, seq, nodes: [node] }));
  const patchOf = (node, seq = 2) => compatParsePatch(JSON.stringify({ ...base, seq, removedIds: [], upserts: [node] }));
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const width of [32, 52, 720]) {
    const node = { ...field, visual: { fieldWidth: width, maxWidth: 200 } };
    const tree = treeOf(node);
    assert.equal(tree.ok, true, tree.code);
    assert.deepEqual(plain(tree.tree.nodes[0].visual), { fieldWidth: width, maxWidth: 200 }, 'snapshot fieldWidth');
    const update = patchOf(node);
    assert.equal(update.ok, true, update.code);
    assert.deepEqual(plain(update.patch.upserts[0].visual), { fieldWidth: width, maxWidth: 200 }, 'patch fieldWidth');
    assert.equal(compatWireNode(node, false).visual.fieldWidth, width, 'wire text-input fieldWidth');
    assert.equal(compatApplyPatch(tree.tree, update.patch).nodes[0].visual.fieldWidth, width, 'merged fieldWidth');
  }
  assert.equal(compatSameVisual({ fieldWidth: 32 }, { fieldWidth: 32 }), true, 'equal fieldWidth');
  assert.equal(compatSameVisual({ fieldWidth: 32 }, { fieldWidth: 52 }), false, 'changed fieldWidth');
  assert.equal(compatSameVisual({ fieldWidth: 32 }, {}), false, 'added fieldWidth');
  for (const bad of [31, 721, 52.5, '52', true, null, {}, []]) {
    const node = { ...field, visual: { fieldWidth: bad, maxWidth: 200 } };
    const tree = treeOf(node);
    const update = patchOf(node);
    assert.equal(tree.ok, true, `snapshot must ignore ${JSON.stringify(bad)}: ${tree.code}`);
    assert.equal(update.ok, true, `patch must ignore ${JSON.stringify(bad)}: ${update.code}`);
    assert.deepEqual(plain(tree.tree.nodes[0].visual), { maxWidth: 200 }, 'invalid snapshot fieldWidth');
    assert.deepEqual(plain(update.patch.upserts[0].visual), { maxWidth: 200 }, 'invalid patch fieldWidth');
    assert.equal(compatWireNode(node, false).visual.fieldWidth, undefined, 'invalid wire fieldWidth');
  }
  const otherKinds = [{ ...field, id: 'area', kind: 'textarea' }, { ...field, id: 'note', kind: 'text' },
    { ...field, id: 'btn', kind: 'button' }];
  for (const other of otherKinds) {
    const node = { ...other, visual: { fieldWidth: 52 } };
    const result = treeOf(node);
    assert.equal(result.ok, true, result.code);
    assert.equal(result.tree.nodes[0].visual, undefined, 'fieldWidth only allowed on text-input');
    assert.equal(compatWireNode(node, false).visual, undefined, 'non-text-input wire ignores fieldWidth');
  }
  const leading = { id: 'lead', kind: 'text', label: 'Lead' };
  const trailing = { id: 'tail', kind: 'text', label: 'Tail' };
  const parse = (node, seq = 1) => compatParseTree(JSON.stringify({ ...base, seq, nodes: [leading, node, trailing] }));
  const patchTree = (tree, node) => {
    const update = compatParsePatch(JSON.stringify({ ...base, seq: tree.seq + 1, upserts: [node], removedIds: [] }));
    assert.equal(update.ok, true, update.code);
    return compatApplyPatch(tree, update.patch);
  };
  const mirror = new CompatMirrorSurface();
  mirror.mirrorEnabled = true;
  const show = source => { mirror.tree = source; mirror.syncTree(); return mirror.slots; };
  const snapshot = parse(field);
  assert.equal(snapshot.ok, true, snapshot.code);
  const slots = show(snapshot.tree);
  assert.deepEqual(Array.from(slots, slot => slot.id), ['lead', 'model', 'tail']);
  const slot = slots[1];
  const revision = slot.editRevision;
  const updated = patchTree(snapshot.tree, { ...field, visual: { fieldWidth: 720, maxWidth: 200 } });
  assert.equal(show(updated), slots, 'fieldWidth update must keep slots');
  assert.deepEqual(Array.from(slots, item => item.id), ['lead', 'model', 'tail'], 'fieldWidth update must not reorder');
  assert.equal(slots[1], slot, 'fieldWidth update must keep slot');
  assert.equal(slot.visual.fieldWidth, 720);
  assert.equal(slot.editRevision, revision, 'fieldWidth update must not reset draft');
  const removed = patchTree(updated, { ...field, visual: { maxWidth: 200 } });
  assert.equal(show(removed), slots, 'fieldWidth removal must keep slots');
  assert.equal(slots[1], slot, 'fieldWidth removal must keep slot');
  assert.equal(slot.visual.fieldWidth, undefined);
  assert.equal(slot.editRevision, revision, 'fieldWidth removal must not reset draft');
  const oldWire = treeOf({ ...field, visual: { maxWidth: 200 } });
  assert.deepEqual(plain(oldWire.tree.nodes[0].visual), { maxWidth: 200 }, 'old wire keeps maxWidth unchanged');
  const control = sliceBetween(view, 'private TextInputControl() {', '\n  @Builder\n  private TextareaControl()');
  assert.ok(control.includes(".width('100%')"), 'text-input must keep width 100% to shrink in narrow containers');
  assert.ok(control.includes('.constraintSize({ minWidth: this.textFieldMinWidth(), maxWidth: this.textFieldMaxWidth() })'),
    'text-input must wire fieldWidth minWidth/maxWidth constraints');
}

// Replay slider range/value acceptance against the host rangeFields/rangeValue rules.
function checkSliderRange({ compatParseTree, compatParsePatch, compatApplyPatch }) {
  const node = fields => ({ id: 'volume', kind: 'slider', ...fields });
  const treeOf = fields => compatParseTree(JSON.stringify({
    v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready', nodes: [node(fields)]
  }));
  const patchOf = fields => compatParsePatch(JSON.stringify({
    v: 1, surfaceId: 'settings', seq: 2, generation: 1, removedIds: [], upserts: [node(fields)]
  }));
  const fieldsOf = node => [node.min, node.max, node.step, node.value];
  const assertRejected = (fields, code, label) => {
    const tree = treeOf(fields);
    assert.equal(tree.ok, false, `tree must reject ${label}`);
    assert.equal(tree.code, code, `tree code for ${label}`);
    const patch = patchOf(fields);
    assert.equal(patch.ok, false, `patch must reject ${label}`);
    assert.equal(patch.code, code, `patch code for ${label}`);
  };
  const assertAccepted = (fields, expected, label) => {
    const tree = treeOf(fields);
    assert.equal(tree.ok, true, `tree must accept ${label}: ${tree.code}`);
    assert.deepEqual(fieldsOf(tree.tree.nodes[0]), expected, `tree fields for ${label}`);
    const update = patchOf(fields);
    assert.equal(update.ok, true, `patch must accept ${label}: ${update.code}`);
    assert.deepEqual(fieldsOf(update.patch.upserts[0]), expected, `patch fields for ${label}`);
    const merged = compatApplyPatch(tree.tree, update.patch);
    assert.ok(merged, `patch must apply ${label}`);
    assert.deepEqual(fieldsOf(merged.nodes[0]), expected, `merged fields for ${label}`);
  };
  assertRejected({ min: 0, max: 1, step: 0.3 }, 'invalid-range', 'non-divisible step');
  assertRejected({ min: 0, max: 100001, step: 1 }, 'invalid-range', 'more than 100000 steps');
  assertRejected({ min: 1e8, max: 1e8 + 2, step: 1 }, 'invalid-range', 'float32 min grid collapse');
  assertRejected({ min: 1e8 - 2, max: 1e8, step: 1 }, 'invalid-range', 'float32 max grid collapse');
  assertRejected({ min: 0, max: 10, step: 0 }, 'invalid-range', 'zero step');
  assertRejected({ min: 0, max: 10, step: 1, value: 11 }, 'invalid-value', 'value above max');
  assertRejected({ min: 0, max: 10, step: 1, value: -1 }, 'invalid-value', 'value below min');
  assertRejected({ min: 0, max: 1, step: 0.25, value: 0.3 }, 'invalid-value', 'off-grid value');
  assertAccepted({}, [0, 100, 1, 0], 'default range');
  assertAccepted({ min: -5, max: 5 }, [-5, 5, 1, -5], 'default step and value=min');
  assertAccepted({ min: 0, max: 1, step: 0.1, value: Math.fround(0.3) }, [0, 1, 0.1, 0.3], 'float32 noise snap');
}

// Replay radio wire/group acceptance against the real protocol parser and merged-patch path.
function checkRadioGroup({ compatWireNode, compatParseTree, compatParsePatch, compatApplyPatch }) {
  const base = { v: 1, surfaceId: 'settings', seq: 1, generation: 1, status: 'ready' };
  const radio = (id, fields) => ({ id, kind: 'radio', label: id, ...fields });
  const treeOf = nodes => compatParseTree(JSON.stringify({ ...base, nodes }));
  const patchOf = upserts => compatParsePatch(JSON.stringify({
    ...base, seq: 2, removedIds: [], upserts
  }));
  const assertTreeOk = (nodes, label) => {
    const result = treeOf(nodes);
    assert.equal(result.ok, true, `tree must accept ${label}: ${result.code}`);
    assert.equal(result.tree.status, 'ready');
    return result.tree;
  };
  const assertTreeFails = (nodes, label) => {
    const result = treeOf(nodes);
    assert.equal(result.ok, false, `tree must reject ${label}`);
    assert.equal(result.tree.status, 'unsupported', `fallback status for ${label}`);
  };
  const assertPatchFails = (upserts, label) => {
    const result = patchOf(upserts);
    assert.equal(result.ok, false, `patch must reject ${label}`);
  };
  const rawRadio = { id: 'r1', kind: 'radio', label: 'A', radioGroup: 'rg-a', checked: true };
  const wire = compatWireNode(rawRadio, false);
  assert.ok(wire, 'wire radio must map');
  assert.deepEqual({ kind: wire.kind, radioGroup: wire.radioGroup, value: wire.value },
    { kind: 'radio', radioGroup: 'rg-a', value: true }, 'wire radio fields');
  for (const bad of [
    { ...rawRadio, radioGroup: 'rg-' },
    { ...rawRadio, radioGroup: 'rg-A' },
    { ...rawRadio, radioGroup: 'rg-0123456789abc' },
    { ...rawRadio, radioGroup: undefined },
    { ...rawRadio, checked: 'true' },
    { ...rawRadio, checked: undefined },
    { ...rawRadio, label: '' },
  ]) {
    assert.equal(compatWireNode(bad, false), undefined,
      `wire radio must reject ${JSON.stringify(bad)}`);
  }
  assert.equal(compatWireNode({ id: 'u0', kind: 'checkbox' }, false).kind, 'unsupported',
    'unknown wire kind must fall back');
  const tree = assertTreeOk([
    radio('r1', { radioGroup: 'rg-a', value: true }),
    radio('r2', { radioGroup: 'rg-a', value: false }),
    radio('r3', { radioGroup: 'rg-b', value: false }),
    radio('r4', { radioGroup: 'rg-0123456789ab', value: true }),
  ], 'valid radio groups');
  assert.equal(tree.nodes[0].kind, 'radio');
  assert.equal(tree.nodes[0].radioGroup, 'rg-a');
  assert.equal(tree.nodes[0].value, true);
  assert.equal(tree.nodes[1].value, false);
  assert.equal(tree.nodes[3].radioGroup, 'rg-0123456789ab');
  assertTreeOk([
    radio('z1', { radioGroup: 'rg-zero', value: false }),
    radio('z2', { radioGroup: 'rg-zero', value: false }),
  ], 'zero selected radios in one group');
  assertTreeFails([
    radio('d1', { radioGroup: 'rg-dup', value: true }),
    radio('d2', { radioGroup: 'rg-dup', value: true }),
  ], 'two selected radios in one group');
  const badField = treeOf([
    radio('f1', { radioGroup: 'rg-f', value: true }),
    radio('f2', { radioGroup: 'rg-f', value: true }),
    radio('bad', { radioGroup: 'rg-f', value: 'true' }),
  ]);
  assert.equal(badField.code, 'invalid-value', 'field validation precedes group exclusivity');
  const badParent = treeOf([
    radio('h1', { radioGroup: 'rg-h', value: true }),
    radio('h2', { radioGroup: 'rg-h', value: true }),
    radio('h3', { radioGroup: 'rg-h', value: false, parentId: 'missing' }),
  ]);
  assert.equal(badParent.code, 'orphan-node', 'hierarchy validation precedes group exclusivity');
  for (const group of ['', 'rg-', 'rg-A', 'rg-a_b', 'rg-0123456789abc', 'radio-a', 42]) {
    assertTreeFails([radio('bad', { radioGroup: group, value: false })],
      `group ${JSON.stringify(group)}`);
  }
  for (const value of ['true', 1]) {
    assertTreeFails([radio('bad-value', { radioGroup: 'rg-a', value })],
      `non-boolean value ${JSON.stringify(value)}`);
  }
  assertTreeFails([{ id: 'sw', kind: 'switch', label: 'Switch', value: false, radioGroup: 'rg-a' }],
    'group on switch');
  assertTreeFails([{ id: 'txt', kind: 'text', label: 'Note', radioGroup: 'rg-a' }],
    'group on text');
  const unknown = treeOf([{ id: 'u', kind: 'checkbox', label: 'Unknown', radioGroup: 'rg-a', value: true }]);
  assert.equal(unknown.ok, false, 'unknown kind must still fall back');
  assert.equal(unknown.tree.status, 'unsupported', 'unknown kind fallback status');

  const baseTree = assertTreeOk([
    radio('r1', { radioGroup: 'rg-a', value: true }),
    radio('r2', { radioGroup: 'rg-a', value: false }),
  ], 'base radio group');
  const conflict = patchOf([radio('r2', { radioGroup: 'rg-a', value: true })]);
  assert.equal(conflict.ok, true, `single radio upsert must parse: ${conflict.code}`);
  assert.equal(compatApplyPatch(baseTree, conflict.patch), undefined,
    'merged patch must reject two selected radios in one group');
  const cleared = patchOf([radio('r1', { radioGroup: 'rg-a', value: false })]);
  assert.equal(cleared.ok, true, `clearing radio upsert must parse: ${cleared.code}`);
  const clearedTree = compatApplyPatch(baseTree, cleared.patch);
  assert.ok(clearedTree, 'merged patch must allow zero selected radios in a group');
  assert.deepEqual(Array.from(clearedTree.nodes, node => node.value), [false, false], 'cleared radio values');
  const swapped = patchOf([
    radio('r1', { radioGroup: 'rg-a', value: false }),
    radio('r2', { radioGroup: 'rg-a', value: true }),
  ]);
  assert.equal(swapped.ok, true, `radio swap patch must parse: ${swapped.code}`);
  const swappedTree = compatApplyPatch(baseTree, swapped.patch);
  assert.ok(swappedTree, 'merged patch must allow one selected radio after swap');
  assert.deepEqual(Array.from(swappedTree.nodes, node => node.value), [false, true], 'swapped radio values');
  const duplicatePatch = patchOf([
    radio('r1', { radioGroup: 'rg-a', value: true }),
    radio('r2', { radioGroup: 'rg-a', value: true }),
  ]);
  if (duplicatePatch.ok) {
    assert.equal(compatApplyPatch(baseTree, duplicatePatch.patch), undefined,
      'merged patch must reject conflicting upserts');
  }
  assertPatchFails([radio('p1', { radioGroup: 'rg-', value: false })], 'bad group');
  assertPatchFails([radio('p2', { radioGroup: 'rg-a', value: 'true' })], 'non-boolean radio value');
  assertPatchFails([{ id: 'sw2', kind: 'switch', label: 'Switch', value: false, radioGroup: 'rg-a' }],
    'group on switch');
}

function main() {
  const data = load();
  const runtime = loadRuntime(data);
  checkCoordinatorReplay(runtime, data);
  checkCoordinatorBoundaries(runtime);
  checkVisual(runtime);
  checkSelectOptions(runtime);
  checkA11yLabel(runtime);
  checkIntegerInput(runtime);
  checkFieldWidth(runtime, load().view);
  checkSliderRange(runtime);
  checkRadioGroup(runtime);
  const sizes = checkMirror(runtime);
  console.log('Mirror row operations: ' + sizes.join(', '));
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    selfTest();
    return;
  }
  const fails = judge(load());
  if (fails.length > 0) {
    console.error(`FAIL check-compat-ui-protocol-r51（${fails.length} 项）`);
    for (const f of fails) console.error('  ' + f);
    process.exit(1);
  }
  console.log('PASS check-compat-ui-protocol-r51（DTO/CAPS/MAPPING/RADIO/UNSUPPORTED/FALLBACK/DIFF/A11Y/BUTTON/SCOPE/DEFAULT/COORD）');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
