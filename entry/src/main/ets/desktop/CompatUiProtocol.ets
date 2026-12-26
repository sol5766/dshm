/**
 * R51-2 / T2：通用 `CompatUI v1` 节点协议（只含数据、校验与纯函数）。
 *
 * 边界（对齐 R50-1 §4.2–4.5 与 R50-4 §2.1）：
 *  - 这里**不**认识 hostcore / DOM / WebView / 网络；只做版本化信封、节点白名单、
 *    上限校验、未知/超限/非法协议 → `unsupported`（调用方据此回退原版 WebView）。
 *  - 节点用扁平数组 + `parentId` 组织（ArkTS 友好，避免深层动态对象），渲染层按
 *    `id + kind` 的稳定键增量复用槽位，属性变化原地更新，不重建节点与焦点。
 *  - 字符串、节点数、深度、选项数、整树 JSON 字节长度都有硬上限，并在解析端再次校验；
 *    超限一律回退（`status: 'unsupported'`），不静默截断成半真半假的界面。
 *  - `secret` 字段禁止携带明文值进入树（防凭据进入树/日志）。
 *
 * 传输信封（v1）：
 *   hello  { v, surfaceId, kind, sectionId?, channelKey?, widthVp, heightVp, revision }
 *   tree   { v, surfaceId, seq, generation, status, title?, nodes[], fallbackReason?, scrollHint? }
 *   patch  { v, surfaceId, seq, generation, upserts[], removedIds[] }
 *   action { v, surfaceId, seq, nodeId, type, value?, editingSeq? }
 *   ack    { v, surfaceId, seq, accepted, error? }
 *
 * 节点 `kind` → ArkUI 控件映射见 `COMPAT_KIND_MAPPING`；`state` 是枚举数组
 * （disabled / readOnly / invalid / loading / required），`semantic` 是
 * primary / secondary / danger，`action` 是 click / toggle / select / edit /
 * link / retry / openOriginal。
 */

import {
  getArray,
  getBoolean,
  getField,
  getRecord,
  getNumber,
  getString,
  isRecord,
  parseJson
} from 'connection';

/** 协议版本：仅接受 v1（失配即 unsupported 回退）。 */
export const COMPAT_UI_PROTOCOL_VERSION: number = 1;

/** 单棵树最多节点数（含容器）；超限回退（R50-4 §2.1 建议 ≤256）。 */
export const COMPAT_UI_MAX_NODES: number = 256;
/** 单节点 `options` 上限。 */
export const COMPAT_UI_MAX_OPTIONS: number = 64;
/** 任意字符串字段（label / description / placeholder / 选项文本等）上限。 */
export const COMPAT_UI_MAX_STRING: number = 2048;
/** 整份 tree JSON 的字符数上限（64 KiB）；超限回退。 */
export const COMPAT_UI_MAX_TREE_JSON_CHARS: number = 65536;
/** 稳定 id / parentId 上限。 */
export const COMPAT_UI_MAX_ID: number = 128;
/** 任意节点到根的层级上限（根为 0）。 */
export const COMPAT_UI_MAX_DEPTH: number = 24;
/**
 * 布局容器（section / card / list）嵌套上限：root 容器算第 1 层，容器内再放容器算第 2 层；
 * 更深容器由校验判 `container-too-deep` → unsupported 回退（渲染层按卡片分段平铺）。
 * `row` 是字段壳层，不计入布局容器深度。
 */
export const COMPAT_UI_MAX_CONTAINER_DEPTH: number = 2;
/** 单个 patch 最多移除的 id 数。 */
export const COMPAT_UI_MAX_PATCH_REMOVED: number = 256;
/** fallbackReason 诊断串上限（只放短码/短原因，不放页面正文）。 */
export const COMPAT_UI_MAX_REASON: number = 192;

/** tree / 渲染状态白名单。 */
export const COMPAT_TREE_STATUSES: string[] = ['loading', 'ready', 'unsupported', 'error'];

/** 节点状态白名单（R50-1 §4.2 `state`）。 */
export const COMPAT_NODE_STATES: string[] = ['disabled', 'readOnly', 'invalid', 'loading', 'required'];

/** 原生 → 影子运行时动作白名单（R50-1 §4.2 `action`）。 */
export const COMPAT_ACTION_TYPES: string[] = ['click', 'toggle', 'select', 'edit', 'link', 'retry', 'openOriginal', 'change'];

/** 语义色调白名单。 */
export const COMPAT_SEMANTICS: string[] = ['primary', 'secondary', 'danger'];

/** 容器类节点（含字段壳 `row`）。 */
export const COMPAT_CONTAINER_KINDS: string[] = ['section', 'card', 'list', 'row'];

/** 布局容器类节点（计入 `COMPAT_UI_MAX_CONTAINER_DEPTH`）。 */
export const COMPAT_LAYOUT_CONTAINER_KINDS: string[] = ['section', 'card', 'list'];

/** 渲染器落地的 ArkUI 控件类别；`Unsupported` 表示协议不认识 → 整 surface 回退。 */
export enum CompatControl {
  Section = 1,
  Card,
  List,
  Row,
  Text,
  Heading,
  Divider,
  Switch,
  Radio,
  Select,
  TextInput,
  Textarea,
  Slider,
  Button,
  Link,
  Notice,
  Loading,
  Error,
  Empty,
  Unsupported
}

/** 一条 `kind` 映射记录（供门禁核对协议表与渲染器实现一致）。 */
export interface CompatKindMapping {
  kind: string;
  control: CompatControl;
  arkui: string;
}

/**
 * `CompatNode.kind` → ArkUI 控件映射（唯一真源）。
 * 未知 kind 不在表里：`compatControlOf` 返回 `CompatControl.Unsupported`，
 * 解析端据此产出 `status: 'unsupported'`，调用方回退 WebView。
 */
export const COMPAT_KIND_MAPPING: CompatKindMapping[] = [
  { kind: 'section', control: CompatControl.Section, arkui: 'Column/Text' },
  { kind: 'card', control: CompatControl.Card, arkui: 'Column/Text' },
  { kind: 'list', control: CompatControl.List, arkui: 'Column/ForEach' },
  { kind: 'row', control: CompatControl.Row, arkui: 'Row/SettingRowShell' },
  { kind: 'text', control: CompatControl.Text, arkui: 'Text' },
  { kind: 'heading', control: CompatControl.Heading, arkui: 'Text' },
  { kind: 'divider', control: CompatControl.Divider, arkui: 'Divider' },
  { kind: 'switch', control: CompatControl.Switch, arkui: 'Toggle(ToggleType.Switch)' },
  { kind: 'radio', control: CompatControl.Radio, arkui: 'Radio' },
  { kind: 'select', control: CompatControl.Select, arkui: 'Button+Menu(desktopSettingsChoiceMenu)' },
  { kind: 'text-input', control: CompatControl.TextInput, arkui: 'TextInput' },
  { kind: 'textarea', control: CompatControl.Textarea, arkui: 'TextArea' },
  { kind: 'slider', control: CompatControl.Slider, arkui: 'Slider' },
  { kind: 'button', control: CompatControl.Button, arkui: 'Button(Normal)' },
  { kind: 'link', control: CompatControl.Link, arkui: 'Button(Normal/TEXTUAL)' },
  { kind: 'notice', control: CompatControl.Notice, arkui: 'Notice/Column' },
  { kind: 'loading', control: CompatControl.Loading, arkui: 'LoadingProgress' },
  { kind: 'error', control: CompatControl.Error, arkui: 'Error/Column+Button' },
  { kind: 'empty', control: CompatControl.Empty, arkui: 'Text' }
];

/** wire `kind` → 控件类别；未知/空 → `CompatControl.Unsupported`。 */
export function compatControlOf(kind: string): CompatControl {
  for (let i = 0; i < COMPAT_KIND_MAPPING.length; i++) {
    if (COMPAT_KIND_MAPPING[i].kind === kind) {
      return COMPAT_KIND_MAPPING[i].control;
    }
  }
  return CompatControl.Unsupported;
}

/** 该节点类别是否是「左侧 label/description + 右侧控件」的字段壳。 */
export function compatControlIsField(control: CompatControl): boolean {
  return control === CompatControl.Switch || control === CompatControl.Radio ||
    control === CompatControl.Select || control === CompatControl.TextInput ||
    control === CompatControl.Textarea || control === CompatControl.Slider;
}

/** HTML radio 组 id：`^rg-[a-z0-9]{1,12}$`（总长 4..15），仅作不透明分组键，不进入 DOM。 */
export function compatRadioGroupIdValid(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length < 4 || raw.length > 15) { return false; }
  if (raw.charAt(0) !== 'r' || raw.charAt(1) !== 'g' || raw.charAt(2) !== '-') { return false; }
  for (let i = 3; i < raw.length; i++) {
    const code: number = raw.charCodeAt(i);
    const ok: boolean = (code >= 48 && code <= 57) || (code >= 97 && code <= 122);
    if (!ok) { return false; }
  }
  return true;
}

// ───────────────────────────── DTO ─────────────────────────────

export interface CompatNodeOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** Display hints from the opt-in DOM projection. No raw styles, colors or selectors cross the bridge. */
export interface CompatVisual {
  row?: number;
  panel?: number;
  /** 一行内嵌的一级水平组，未提供时保持原来的平铺布局。 */
  pack?: number;
  packGap?: number;
  packSpread?: boolean;
  packGrow?: boolean;
  gap?: number;
  space?: number;
  inset?: number;
  rule?: number;
  pad?: number;
  radius?: number;
  size?: number;
  weight?: number;
  height?: number;
  maxWidth?: number;
  /** 仅 text-input 可携带：WebUI 入框自身定长 CSS 的 border-box 宽度（vp，整数 32..720）。 */
  fieldWidth?: number;
  spread?: boolean;
  stack?: boolean;
  /** 显式浅色或深色前景，未指定时沿用主题默认色。 */
  lightInk?: boolean;
  neutralTint?: boolean;
  disabledOpacity?: number;
  /** 节点标签仅用于读屏，视觉提示由占位文字承担。 */
  placeholderOnly?: boolean;
  titleOnly?: boolean;
  /** 仅 button 可携带 `toolbar`/`outline`（R190/R198，实际 stock Button 样式），其余 tone 通用。 */
  tone?: string;
  /** 仅 outline 按钮可携带：受控内嵌描边着色（none/l2/danger/danger-soft），省略默认 hairline l3。 */
  outlineBorder?: string;
  /** 仅 button 可携带：纯图标按钮的受控图标键（仅白名单三值）。 */
  icon?: string;
  /** 仅真 HTML summary button 可携带：展开态（旧消费者仍依赖 label 的 ▸/▾ 前缀）。 */
  disclosureOpen?: boolean;
  /** 仅同一按钮有 disclosureOpen 且无纯图标 icon 时携带：折叠图标为受控内联 SVG。 */
  disclosureChevron?: boolean;
}

const COMPAT_VISUAL_TONES: string[] = [
  'muted', 'secondary', 'badge', 'primary', 'ghost', 'danger', 'filled', 'brand'
];

/** 仅 button（allowIcon）可用的 tone；不污染 link/field 等其它节点。 */
const COMPAT_VISUAL_BUTTON_TONES: string[] = ['toolbar', 'outline'];

/** R271：仅 outline 按钮可携带的描边色枚举；未知值忽略并按省略默认 L3 渲染。 */
const COMPAT_VISUAL_OUTLINE_BORDERS: string[] = ['none', 'l2', 'danger', 'danger-soft'];

const COMPAT_VISUAL_ICONS: string[] = [
  'close-outline', 'plus-outline', 'search-outline'
];

function visualInteger(source: Object, key: string, min: number, max: number): number | undefined {
  const value: number | undefined = getNumber(source, key);
  if (value === undefined || !Number.isInteger(value) || value < min || value > max) { return undefined; }
  return value;
}

/** A rejected hint never removes an otherwise valid interactive control. */
export function compatSanitizeVisual(source: Object, allowIcon: boolean, allowFieldWidth: boolean = false): CompatVisual | undefined {
  if (!isRecord(source)) { return undefined; }
  const visual: CompatVisual = {};
  let accepted: boolean = false;
  const row: number | undefined = visualInteger(source, 'row', 1, 256);
  if (row !== undefined) { visual.row = row; accepted = true; }
  const panel: number | undefined = visualInteger(source, 'panel', 1, 256);
  if (panel !== undefined) { visual.panel = panel; accepted = true; }
  const pack: number | undefined = visualInteger(source, 'pack', 1, 256);
  if (pack !== undefined) { visual.pack = pack; accepted = true; }
  const packGap: number | undefined = visualInteger(source, 'packGap', 0, 32);
  if (packGap !== undefined) { visual.packGap = packGap; accepted = true; }
  const packSpread: boolean | undefined = getBoolean(source, 'packSpread');
  if (packSpread !== undefined) { visual.packSpread = packSpread; accepted = true; }
  const packGrow: boolean | undefined = getBoolean(source, 'packGrow');
  if (packGrow !== undefined) { visual.packGrow = packGrow; accepted = true; }
  const gap: number | undefined = visualInteger(source, 'gap', 0, 32);
  if (gap !== undefined) { visual.gap = gap; accepted = true; }
  const space: number | undefined = visualInteger(source, 'space', 0, 32);
  if (space !== undefined) { visual.space = space; accepted = true; }
  const inset: number | undefined = visualInteger(source, 'inset', 0, 24);
  if (inset !== undefined) { visual.inset = inset; accepted = true; }
  const rule: number | undefined = visualInteger(source, 'rule', 0, 24);
  if (rule !== undefined) { visual.rule = rule; accepted = true; }
  const pad: number | undefined = visualInteger(source, 'pad', 0, 24);
  if (pad !== undefined) { visual.pad = pad; accepted = true; }
  const radius: number | undefined = visualInteger(source, 'radius', 0, 24);
  if (radius !== undefined) { visual.radius = radius; accepted = true; }
  const size: number | undefined = visualInteger(source, 'size', 10, 22);
  if (size !== undefined) { visual.size = size; accepted = true; }
  const weight: number | undefined = visualInteger(source, 'weight', 400, 700);
  if (weight !== undefined) { visual.weight = weight; accepted = true; }
  const height: number | undefined = visualInteger(source, 'height', 20, 64);
  if (height !== undefined) { visual.height = height; accepted = true; }
  const maxWidth: number | undefined = visualInteger(source, 'maxWidth', 96, 720);
  if (maxWidth !== undefined) { visual.maxWidth = maxWidth; accepted = true; }
  const spread: boolean | undefined = getBoolean(source, 'spread');
  if (spread !== undefined) { visual.spread = spread; accepted = true; }
  const stack: boolean | undefined = getBoolean(source, 'stack');
  if (stack !== undefined) { visual.stack = stack; accepted = true; }
  const lightInk: boolean | undefined = getBoolean(source, 'lightInk');
  if (lightInk !== undefined) { visual.lightInk = lightInk; accepted = true; }
  const neutralTint: boolean | undefined = getBoolean(source, 'neutralTint');
  if (neutralTint !== undefined) { visual.neutralTint = neutralTint; accepted = true; }
  const disabledOpacity: number | undefined = visualInteger(source, 'disabledOpacity', 20, 100);
  if (disabledOpacity !== undefined) { visual.disabledOpacity = disabledOpacity; accepted = true; }
  const titleOnly = getBoolean(source, 'titleOnly');
  if (titleOnly !== undefined) { visual.titleOnly = titleOnly; accepted = true; }
  const placeholderOnly: boolean | undefined = getBoolean(source, 'placeholderOnly');
  if (placeholderOnly !== undefined) { visual.placeholderOnly = placeholderOnly; accepted = true; }
  const tone: string | undefined = getString(source, 'tone');
  if (tone !== undefined && (COMPAT_VISUAL_TONES.indexOf(tone) >= 0 ||
    (allowIcon && COMPAT_VISUAL_BUTTON_TONES.indexOf(tone) >= 0))) { visual.tone = tone; accepted = true; }
  if (allowIcon) {
    const icon: string | undefined = getString(source, 'icon');
    if (icon !== undefined && COMPAT_VISUAL_ICONS.indexOf(icon) >= 0) { visual.icon = icon; accepted = true; }
    const disclosureOpen: boolean | undefined = getBoolean(source, 'disclosureOpen');
    if (disclosureOpen !== undefined) { visual.disclosureOpen = disclosureOpen; accepted = true; }
    // 折叠图标只跟随带展开态的 summary 按钮；纯图标按钮保持 icon 语义，不混入。
    if (visual.disclosureOpen !== undefined && visual.icon === undefined) {
      const disclosureChevron: boolean | undefined = getBoolean(source, 'disclosureChevron');
      if (disclosureChevron !== undefined) { visual.disclosureChevron = disclosureChevron; accepted = true; }
    }
    // R271：描边着色只跟随 stock outline 按钮；其它按钮/节点即使携带也不进入 wire。
    if (visual.tone === 'outline') {
      const outlineBorder: string | undefined = getString(source, 'outlineBorder');
      if (outlineBorder !== undefined && COMPAT_VISUAL_OUTLINE_BORDERS.indexOf(outlineBorder) >= 0) {
        visual.outlineBorder = outlineBorder;
        accepted = true;
      }
    }
  }
  if (allowFieldWidth) {
    const fieldWidth: number | undefined = visualInteger(source, 'fieldWidth', 32, 720);
    if (fieldWidth !== undefined) { visual.fieldWidth = fieldWidth; accepted = true; }
  }
  return accepted ? visual : undefined;
}

export function compatSameVisual(left: CompatVisual | undefined, right: CompatVisual | undefined): boolean {
  if (left === right) { return true; }
  if (left === undefined || right === undefined) { return false; }
  return left.row === right.row && left.panel === right.panel && left.gap === right.gap &&
    left.pack === right.pack && left.packGap === right.packGap &&
    left.packSpread === right.packSpread && left.packGrow === right.packGrow &&
    left.space === right.space && left.inset === right.inset && left.rule === right.rule && left.pad === right.pad &&
    left.radius === right.radius && left.size === right.size && left.weight === right.weight &&
    left.height === right.height && left.maxWidth === right.maxWidth &&
    left.fieldWidth === right.fieldWidth && left.spread === right.spread &&
    left.titleOnly === right.titleOnly && left.lightInk === right.lightInk && left.placeholderOnly === right.placeholderOnly &&
    left.stack === right.stack && left.tone === right.tone && left.outlineBorder === right.outlineBorder &&
    left.icon === right.icon &&
    left.disclosureOpen === right.disclosureOpen && left.disclosureChevron === right.disclosureChevron &&
    left.neutralTint === right.neutralTint && left.disabledOpacity === right.disabledOpacity;
}

export interface CompatNode {
  /** 稳定语义 id（不透明，禁止纯全局序号；解析端只校验长度/唯一性）。 */
  id: string;
  /** 父节点 id；根节点为空串。 */
  parentId: string;
  /** `COMPAT_KIND_MAPPING` 里的 kind。 */
  kind: string;
  label: string;
  description?: string;
  /** 读屏独立名称（可选；不参与视觉绘制，空/缺失时回退 label/description）。 */
  a11yLabel?: string;
  /** switch/radio=boolean；slider=number；select/text-input/textarea 等=string。 */
  value?: boolean | string | number;
  /** 仅 radio 可带：同组互斥的不透明组 id（`rg-[a-z0-9]{1,12}`，总长 ≤15）。 */
  radioGroup?: string;
  options?: CompatNodeOption[];
  placeholder?: string;
  state?: string[];
  semantic?: string;
  visual?: CompatVisual;
  action?: string;
  secret?: boolean;
  /** R188：仅 text-input 且非 secret 的规范非负安全整数输入；仅决定软键盘 InputType.Number，值仍为 string draft。 */
  integerInput?: boolean;
  min?: number;
  max?: number;
  step?: number;
}

export interface CompatTree {
  v: number;
  surfaceId: string;
  seq: number;
  generation: number;
  status: string;
  title?: string;
  nodes: CompatNode[];
  fallbackReason?: string;
  scrollHint?: string;
}

export interface CompatPatch {
  v: number;
  surfaceId: string;
  seq: number;
  generation: number;
  upserts: CompatNode[];
  removedIds: string[];
}

export interface CompatHello {
  v: number;
  surfaceId: string;
  kind: string;
  sectionId?: string;
  channelKey?: string;
  widthVp: number;
  heightVp: number;
  revision: number;
}

/** R54-1：受控输入/焦点语义标志（只允许布尔枚举，不携带文本/秘密）。 */
export interface CompatActionFlags {
  commit?: boolean;
  composing?: boolean;
  focus?: boolean;
  blur?: boolean;
}

/** 原生 → 影子运行时的 typed action（由上层注入回调发送，渲染器不碰 hostcore/DOM）。 */
export interface CompatAction {
  v: number;
  surfaceId: string;
  seq: number;
  nodeId: string;
  type: string;
  value?: boolean | string | number;
  editingSeq?: number;
  commit?: boolean;
  composing?: boolean;
  focus?: boolean;
  blur?: boolean;
}

export interface CompatAck {
  v: number;
  surfaceId: string;
  seq: number;
  accepted: boolean;
  error?: string;
}

/** 整树解析结果：`tree` 永远可用——失败时是合成的 `status: 'unsupported'` 回退树。 */
export interface CompatTreeParseResult {
  ok: boolean;
  tree: CompatTree;
  code: string;
  reason: string;
  nodeCount: number;
  maxDepth: number;
}

export interface CompatPatchParseResult {
  ok: boolean;
  patch?: CompatPatch;
  code: string;
  reason: string;
}

/** 渲染层一行（由 `compatRenderRows` 从扁平节点树派生；不修改原树）。 */
export interface CompatRenderRow {
  node: CompatNode;
  control: CompatControl;
  /** 布局容器缩进深度（section/card/list 计入；row 不计）。 */
  depth: number;
  /** 生效标签：自身为空时继承字段壳 `row` 父节点的标签（SettingRow shell）。 */
  label: string;
  description: string;
  /** 是否属于某个 `card`（卡片分段背景）。 */
  inCard: boolean;
  cardFirst: boolean;
  cardLast: boolean;
  /** 卡片分组 id（空串 = 不在卡片里）。 */
  cardId: string;
}

// ───────────────────────────── 基础小工具 ─────────────────────────────

function clampReason(reason: string): string {
  return reason.length > COMPAT_UI_MAX_REASON ? reason.substring(0, COMPAT_UI_MAX_REASON) : reason;
}

function failText(code: string, reason: string): string {
  const body: string = reason.length > 0 ? `${code}:${reason}` : code;
  return clampReason(body);
}

/** 合成 unsupported 回退树：节点为空，带短诊断；调用方收到后应回退原版 WebView。 */
export function compatFallbackTree(surfaceId: string, seq: number, generation: number, reason: string): CompatTree {
  const safeId: string = surfaceId.length > COMPAT_UI_MAX_ID ? surfaceId.substring(0, COMPAT_UI_MAX_ID) : surfaceId;
  const tree: CompatTree = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: safeId,
    seq: seq,
    generation: generation,
    status: 'unsupported',
    nodes: []
  };
  tree.fallbackReason = clampReason(reason);
  return tree;
}

/** 空载入态（surface 默认未启用/尚未收到树时使用，不渲染任何原生业务节点）。 */
export function compatIdleTree(): CompatTree {
  return {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: '',
    seq: 0,
    generation: 0,
    status: 'loading',
    nodes: []
  };
}

function treeFail(surfaceId: string, seq: number, generation: number, code: string,
  reason: string): CompatTreeParseResult {
  const full: string = failText(code, reason);
  return {
    ok: false,
    tree: compatFallbackTree(surfaceId, seq, generation, full),
    code: code,
    reason: clampReason(reason),
    nodeCount: 0,
    maxDepth: 0
  };
}

interface CompatOptionalText {
  present: boolean;
  valid: boolean;
  value: string;
}

function optionalText(source: Object, key: string): CompatOptionalText {
  const field: Object | undefined = getField(source, key);
  if (field === undefined || field === null) {
    return { present: false, valid: true, value: '' };
  }
  if (typeof field !== 'string') {
    return { present: true, valid: false, value: '' };
  }
  const text: string = field as string;
  if (text.length > COMPAT_UI_MAX_STRING) {
    return { present: true, valid: false, value: '' };
  }
  return { present: true, valid: true, value: text };
}

interface CompatOptionalNumber {
  present: boolean;
  valid: boolean;
  value: number;
}

function optionalNumber(source: Object, key: string): CompatOptionalNumber {
  const field: Object | undefined = getField(source, key);
  if (field === undefined || field === null) {
    return { present: false, valid: true, value: 0 };
  }
  if (typeof field !== 'number') {
    return { present: true, valid: false, value: 0 };
  }
  const num: number = field as number;
  if (!isFinite(num)) {
    return { present: true, valid: false, value: 0 };
  }
  return { present: true, valid: true, value: num };
}

/**
 * 校验并规范化 slider 数值（对齐 compat-ui.js 的 rangeFields/rangeValue）：
 * 有限、float32 可表示、等分步数 1..100000、相邻步长在 float32 下可区分；
 * value 必须落在步长网格上，合法 float32 噪声吸附到规范值。
 * 任一条件不满足返回 undefined。
 */
export function compatSliderValue(min: number, max: number, step: number, value: number): number | undefined {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || !Number.isFinite(value)) {
    return undefined;
  }
  if (!(min < max) || !(step > 0)) {
    return undefined;
  }
  const floatMin: number = Math.fround(min);
  const floatMax: number = Math.fround(max);
  const floatStep: number = Math.fround(step);
  if (!Number.isFinite(floatMin) || !Number.isFinite(floatMax) || !Number.isFinite(floatStep)) {
    return undefined;
  }
  const steps: number = (max - min) / step;
  if (!Number.isFinite(steps) || steps < 1 || steps > 100000 ||
    Math.abs(steps - Math.round(steps)) > 1e-7) {
    return undefined;
  }
  if (Math.fround(min + step) === floatMin || Math.fround(max - step) === floatMax) {
    return undefined;
  }
  const index: number = Math.round((value - min) / step);
  const end: number = Math.round(steps);
  if (index < 0 || index > end) {
    return undefined;
  }
  const snapped: number = index === 0 ? min : index === end ? max :
    Number((min + index * step).toPrecision(15));
  const tolerance: number = Math.min(step / 100, Math.max(1, Math.abs(value)) * 2e-7);
  return Math.abs(value - snapped) <= tolerance ? snapped : undefined;
}

interface CompatEnvelopeCheck {
  ok: boolean;
  code: string;
  reason: string;
  surfaceId: string;
  seq: number;
  generation: number;
}

/** 校验 patch/action 共用的信封四件套：v=1 / surfaceId / seq / generation。 */
function checkEnvelope(raw: Object): CompatEnvelopeCheck {
  const v: number | undefined = getNumber(raw, 'v');
  const surfaceId: string | undefined = getString(raw, 'surfaceId');
  const seq: number | undefined = getNumber(raw, 'seq');
  const generation: number | undefined = getNumber(raw, 'generation');
  const safeId: string = surfaceId !== undefined && surfaceId.length <= COMPAT_UI_MAX_ID ? surfaceId : '';
  const safeSeq: number = seq !== undefined && Number.isInteger(seq) && seq >= 0 ? seq : 0;
  const safeGen: number = generation !== undefined && Number.isInteger(generation) && generation >= 0 ? generation : 0;
  if (v !== COMPAT_UI_PROTOCOL_VERSION) {
    return { ok: false, code: 'unsupported-version', reason: `${v ?? -1}`, surfaceId: safeId, seq: safeSeq, generation: safeGen };
  }
  if (surfaceId === undefined || surfaceId.length === 0 || surfaceId.length > COMPAT_UI_MAX_ID) {
    return { ok: false, code: 'invalid-surface', reason: '', surfaceId: safeId, seq: safeSeq, generation: safeGen };
  }
  if (seq === undefined || !Number.isInteger(seq) || seq < 0) {
    return { ok: false, code: 'invalid-seq', reason: '', surfaceId: safeId, seq: safeSeq, generation: safeGen };
  }
  if (generation === undefined || !Number.isInteger(generation) || generation < 0) {
    return { ok: false, code: 'invalid-generation', reason: '', surfaceId: safeId, seq: safeSeq, generation: safeGen };
  }
  return { ok: true, code: 'ok', reason: '', surfaceId: surfaceId, seq: seq, generation: generation };
}

// ───────────────────────────── 节点解析 ─────────────────────────────

interface CompatNodeParse {
  ok: boolean;
  node?: CompatNode;
  code: string;
  reason: string;
}

function nodeFail(code: string, reason: string): CompatNodeParse {
  return { ok: false, code: code, reason: clampReason(reason) };
}

function parseNodeState(raw: Object): string[] | undefined {
  const field: Object | undefined = getField(raw, 'state');
  if (field === undefined || field === null) {
    return [];
  }
  const rawStates: string[] = [];
  if (typeof field === 'string') {
    rawStates.push(field as string);
  } else if (Array.isArray(field)) {
    const list: Object[] = field as Object[];
    for (let i = 0; i < list.length; i++) {
      if (typeof list[i] !== 'string') {
        return undefined;
      }
      rawStates.push(list[i] as string);
    }
  } else {
    return undefined;
  }
  const out: string[] = [];
  for (let i = 0; i < rawStates.length; i++) {
    const token: string = rawStates[i];
    if (COMPAT_NODE_STATES.indexOf(token) < 0) {
      return undefined;
    }
    if (out.indexOf(token) < 0) {
      out.push(token);
    }
  }
  return out;
}

function parseNodeOptions(raw: Object): CompatNodeOption[] | undefined {
  const field: Object | undefined = getField(raw, 'options');
  if (field === undefined || field === null) {
    return [];
  }
  if (!Array.isArray(field)) {
    return undefined;
  }
  const list: Object[] = field as Object[];
  if (list.length > COMPAT_UI_MAX_OPTIONS) {
    return undefined;
  }
  const out: CompatNodeOption[] = [];
  const seen: Set<string> = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const item: Object = list[i];
    if (!isRecord(item)) {
      return undefined;
    }
    const value: string | undefined = getString(item, 'value');
    const label: string | undefined = getString(item, 'label');
    // An explicit empty value can be a placeholder or reset option. Missing values remain invalid.
    if (value === undefined || value.length > COMPAT_UI_MAX_STRING) {
      return undefined;
    }
    if (label === undefined || label.length > COMPAT_UI_MAX_STRING) {
      return undefined;
    }
    if (seen.has(value)) {
      return undefined;
    }
    const disabledField: Object | undefined = getField(item, 'disabled');
    if (disabledField !== undefined && disabledField !== null && typeof disabledField !== 'boolean') {
      return undefined;
    }
    const option: CompatNodeOption = { value: value, label: label };
    if (disabledField === true) {
      option.disabled = true;
    }
    seen.add(value);
    out.push(option);
  }
  return out;
}

/**
 * 解析单个节点（严格白名单 + 上限 + kind 对应值类型 + secret 禁止携带明文值）。
 * 任何不合规都返回明确 code，由上层转成整 surface 的 `unsupported` 回退树。
 */
function parseNode(raw: Object, seen: Set<string>): CompatNodeParse {
  if (!isRecord(raw)) {
    return nodeFail('invalid-node', '');
  }
  const id: string | undefined = getString(raw, 'id');
  if (id === undefined || id.length === 0 || id.length > COMPAT_UI_MAX_ID) {
    return nodeFail('invalid-id', '');
  }
  if (seen.has(id)) {
    return nodeFail('duplicate-id', id);
  }
  const kind: string | undefined = getString(raw, 'kind');
  if (kind === undefined || kind.length === 0) {
    return nodeFail('missing-kind', id);
  }
  if (kind === 'unsupported') {
    return nodeFail('unsupported-node', id);
  }
  const control: CompatControl = compatControlOf(kind);
  if (control === CompatControl.Unsupported) {
    return nodeFail('unknown-kind', kind);
  }
  const parentField: Object | undefined = getField(raw, 'parentId');
  let parentId: string = '';
  if (parentField !== undefined && parentField !== null) {
    if (typeof parentField !== 'string') {
      return nodeFail('invalid-parent', id);
    }
    parentId = parentField as string;
    if (parentId.length > COMPAT_UI_MAX_ID) {
      return nodeFail('invalid-parent', id);
    }
  }
  if (parentId.length > 0 && parentId === id) {
    return nodeFail('cycle', id);
  }
  const labelField: CompatOptionalText = optionalText(raw, 'label');
  if (!labelField.valid) {
    return nodeFail('string-too-long', id);
  }
  const descriptionField: CompatOptionalText = optionalText(raw, 'description');
  if (!descriptionField.valid) {
    return nodeFail('string-too-long', id);
  }
  const a11yLabelField: CompatOptionalText = optionalText(raw, 'a11yLabel');
  if (!a11yLabelField.valid) {
    return nodeFail('string-too-long', id);
  }
  const placeholderField: CompatOptionalText = optionalText(raw, 'placeholder');
  if (!placeholderField.valid) {
    return nodeFail('string-too-long', id);
  }
  const states: string[] | undefined = parseNodeState(raw);
  if (states === undefined) {
    return nodeFail('invalid-state', id);
  }
  const semanticField: CompatOptionalText = optionalText(raw, 'semantic');
  if (!semanticField.valid) {
    return nodeFail('string-too-long', id);
  }
  if (semanticField.present && COMPAT_SEMANTICS.indexOf(semanticField.value) < 0) {
    return nodeFail('invalid-semantic', id);
  }
  const actionField: CompatOptionalText = optionalText(raw, 'action');
  if (!actionField.valid) {
    return nodeFail('string-too-long', id);
  }
  if (actionField.present && COMPAT_ACTION_TYPES.indexOf(actionField.value) < 0) {
    return nodeFail('invalid-action', id);
  }
  const groupField: CompatOptionalText = optionalText(raw, 'radioGroup');
  if (!groupField.valid) {
    return nodeFail('invalid-group', id);
  }
  if (control !== CompatControl.Radio) {
    if (groupField.present) {
      return nodeFail('invalid-group', id);
    }
  } else {
    if (!groupField.present || !compatRadioGroupIdValid(groupField.value)) {
      return nodeFail('invalid-group', id);
    }
    if (labelField.value.length === 0) {
      return nodeFail('missing-label', id);
    }
  }
  const secretField: Object | undefined = getField(raw, 'secret');
  if (secretField !== undefined && secretField !== null && typeof secretField !== 'boolean') {
    return nodeFail('invalid-secret-flag', id);
  }
  const secret: boolean = secretField === true;
  // R188：仅真正 text-input 且非 secret 接受 boolean true；其它类型 / false / 无效值静默丢弃，不拒绝节点。
  const integerInput: boolean = control === CompatControl.TextInput && !secret &&
    getField(raw, 'integerInput') === true;
  const optionsFieldCheck: Object | undefined = getField(raw, 'options');
  if (optionsFieldCheck !== undefined && optionsFieldCheck !== null && Array.isArray(optionsFieldCheck) &&
    (optionsFieldCheck as Object[]).length > COMPAT_UI_MAX_OPTIONS) {
    return nodeFail('too-many-options', id);
  }
  const options: CompatNodeOption[] | undefined = parseNodeOptions(raw);
  if (options === undefined) {
    return nodeFail('invalid-options', id);
  }

  const valueField: Object | undefined = getField(raw, 'value');
  const valuePresent: boolean = valueField !== undefined && valueField !== null;
  let hasValue: boolean = false;
  let value: boolean | string | number = false;
  let sliderMin: number = 0;
  let sliderMax: number = 100;
  let sliderStep: number = 1;

  if (control === CompatControl.Switch) {
    if (!valuePresent) {
      value = false;
      hasValue = true;
    } else if (typeof valueField === 'boolean') {
      value = valueField as boolean;
      hasValue = true;
    } else {
      return nodeFail('invalid-value', id);
    }
  } else if (control === CompatControl.Radio) {
    if (!valuePresent || typeof valueField !== 'boolean') {
      return nodeFail('invalid-value', id);
    }
    value = valueField as boolean;
    hasValue = true;
  } else if (control === CompatControl.Slider) {
    const minField: CompatOptionalNumber = optionalNumber(raw, 'min');
    const maxField: CompatOptionalNumber = optionalNumber(raw, 'max');
    const stepField: CompatOptionalNumber = optionalNumber(raw, 'step');
    if (!minField.valid || !maxField.valid || !stepField.valid) {
      return nodeFail('invalid-range', id);
    }
    sliderMin = minField.present ? minField.value : 0;
    sliderMax = maxField.present ? maxField.value : 100;
    sliderStep = stepField.present ? stepField.value : 1;
    let rawValue: number = sliderMin;
    if (valuePresent) {
      if (typeof valueField !== 'number') {
        return nodeFail('invalid-value', id);
      }
      rawValue = valueField as number;
      if (!Number.isFinite(rawValue)) {
        return nodeFail('invalid-value', id);
      }
    }
    const snapped: number | undefined = compatSliderValue(sliderMin, sliderMax, sliderStep, rawValue);
    if (snapped === undefined) {
      if (compatSliderValue(sliderMin, sliderMax, sliderStep, sliderMin) === undefined) {
        return nodeFail('invalid-range', id);
      }
      return nodeFail('invalid-value', id);
    }
    if (valuePresent) {
      value = snapped;
      hasValue = true;
    }
  } else if (control === CompatControl.Select) {
    if (options.length === 0) {
      return nodeFail('missing-options', id);
    }
    if (valuePresent) {
      if (typeof valueField !== 'string') {
        return nodeFail('invalid-value', id);
      }
      const selected: string = valueField as string;
      if (selected.length > COMPAT_UI_MAX_STRING) {
        return nodeFail('string-too-long', id);
      }
      if (selected.length > 0) {
        let known: boolean = false;
        for (let i = 0; i < options.length; i++) {
          if (options[i].value === selected) {
            known = true;
            break;
          }
        }
        if (!known) {
          return nodeFail('select-value-missing', id);
        }
      }
      value = selected;
      hasValue = true;
    } else {
      value = '';
      hasValue = true;
    }
  } else if (control === CompatControl.TextInput || control === CompatControl.Textarea) {
    if (valuePresent) {
      if (typeof valueField !== 'string') {
        return nodeFail('invalid-value', id);
      }
      const text: string = valueField as string;
      if (text.length > COMPAT_UI_MAX_STRING) {
        return nodeFail('string-too-long', id);
      }
      if (secret && text.length > 0) {
        // 密码/凭据明文不得进入树（也不得进日志）；只允许空值 + secret 标记。
        return nodeFail('secret-value-leak', id);
      }
      value = text;
      hasValue = true;
    }
  } else if (valuePresent) {
    if (typeof valueField === 'string') {
      const text: string = valueField as string;
      if (text.length > COMPAT_UI_MAX_STRING) {
        return nodeFail('string-too-long', id);
      }
      value = text;
      hasValue = true;
    } else if (typeof valueField === 'number' || typeof valueField === 'boolean') {
      value = valueField as number | boolean;
      hasValue = true;
    } else {
      return nodeFail('invalid-value', id);
    }
  }

  const node: CompatNode = { id: id, parentId: parentId, kind: kind, label: labelField.value };
  if (control === CompatControl.Radio) {
    node.radioGroup = groupField.value;
  }
  if (descriptionField.present) {
    node.description = descriptionField.value;
  }
  if (a11yLabelField.present) {
    node.a11yLabel = a11yLabelField.value;
  }
  if (placeholderField.present) {
    node.placeholder = placeholderField.value;
  }
  if (states.length > 0) {
    node.state = states;
  }
  const rawVisual: Object | undefined = getRecord(raw, 'visual');
  if (rawVisual !== undefined) {
    const visual: CompatVisual | undefined =
      compatSanitizeVisual(rawVisual, control === CompatControl.Button, control === CompatControl.TextInput);
    if (visual !== undefined) { node.visual = visual; }
  }
  if (semanticField.present) {
    node.semantic = semanticField.value;
  }
  if (actionField.present) {
    node.action = actionField.value;
  }
  if (secret) {
    node.secret = true;
  }
  if (integerInput) {
    node.integerInput = true;
  }
  if (options.length > 0) {
    node.options = options;
  }
  if (hasValue) {
    node.value = value;
  }
  if (control === CompatControl.Slider) {
    node.min = sliderMin;
    node.max = sliderMax;
    node.step = sliderStep;
    if (!hasValue) {
      node.value = sliderMin;
    }
  }
  seen.add(id);
  return { ok: true, node: node, code: 'ok', reason: '' };
}

// ───────────────────────────── 整树解析 / 校验 ─────────────────────────────

interface CompatHierarchyResult {
  ok: boolean;
  code: string;
  reason: string;
  maxDepth: number;
}

function validateHierarchy(nodes: CompatNode[]): CompatHierarchyResult {
  const byId: Map<string, CompatNode> = new Map<string, CompatNode>();
  for (let i = 0; i < nodes.length; i++) {
    byId.set(nodes[i].id, nodes[i]);
  }
  const visitedBy: Map<string, number> = new Map<string, number>();
  let maxDepth: number = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node: CompatNode = nodes[i];
    let cursor: CompatNode | undefined = node;
    let depth: number = 0;
    let containerDepth: number = 0;
    while (cursor !== undefined) {
      if (visitedBy.get(cursor.id) === i) {
        return { ok: false, code: 'cycle', reason: cursor.id, maxDepth: 0 };
      }
      visitedBy.set(cursor.id, i);
      if (COMPAT_LAYOUT_CONTAINER_KINDS.indexOf(cursor.kind) >= 0) {
        containerDepth += 1;
      }
      if (cursor.parentId.length === 0) {
        break;
      }
      const parent: CompatNode | undefined = byId.get(cursor.parentId);
      if (parent === undefined) {
        return { ok: false, code: 'orphan-node', reason: cursor.id, maxDepth: 0 };
      }
      cursor = parent;
      depth += 1;
      if (depth > COMPAT_UI_MAX_DEPTH) {
        return { ok: false, code: 'too-deep', reason: node.id, maxDepth: depth };
      }
    }
    if (depth > maxDepth) {
      maxDepth = depth;
    }
    if (containerDepth > COMPAT_UI_MAX_CONTAINER_DEPTH) {
      return { ok: false, code: 'container-too-deep', reason: node.id, maxDepth: maxDepth };
    }
  }
  return { ok: true, code: 'ok', reason: '', maxDepth: maxDepth };
}

interface CompatRadioGroupCheck {
  ok: boolean;
  code: string;
  reason: string;
}

/** 同一 radioGroup 内最多一个 checked（全未选合法；组内成员数由 DOM 侧验证）。 */
function validateRadioGroups(nodes: CompatNode[]): CompatRadioGroupCheck {
  const selectedGroup: Map<string, string> = new Map<string, string>();
  for (let i = 0; i < nodes.length; i++) {
    const node: CompatNode = nodes[i];
    if (compatControlOf(node.kind) !== CompatControl.Radio) { continue; }
    if (node.value !== true) { continue; }
    const group: string = node.radioGroup ?? '';
    if (selectedGroup.has(group)) {
      return { ok: false, code: 'radio-group-multiple-selected', reason: node.id };
    }
    selectedGroup.set(group, node.id);
  }
  return { ok: true, code: 'ok', reason: '' };
}

function copyTreeOptional(raw: Object, tree: CompatTree): CompatOptionalText {
  const titleField: CompatOptionalText = optionalText(raw, 'title');
  if (!titleField.valid) {
    return titleField;
  }
  if (titleField.present) {
    tree.title = titleField.value;
  }
  const reasonField: CompatOptionalText = optionalText(raw, 'fallbackReason');
  if (!reasonField.valid) {
    return reasonField;
  }
  if (reasonField.present) {
    tree.fallbackReason = reasonField.value;
  }
  const hintField: CompatOptionalText = optionalText(raw, 'scrollHint');
  if (!hintField.valid) {
    return hintField;
  }
  if (hintField.present) {
    tree.scrollHint = hintField.value;
  }
  return hintField;
}

/**
 * 解析并校验一份 `tree` JSON（来自影子运行时/桥）。
 *
 * 失败语义：**总是返回可用的 `tree`**——失败时它是 `status: 'unsupported'` 的空树，
 * `fallbackReason` 带短诊断码（unknown-kind / too-many-nodes / invalid-json …）。
 * 调用方（`CompatMirrorSurface` / T4）看到非 `ready` 应回退原版 WebView，不渲染残缺树。
 */
export function compatParseTree(raw: string): CompatTreeParseResult {
  if (typeof raw !== 'string' || raw.length === 0) {
    return treeFail('', 0, 0, 'empty', '');
  }
  if (raw.length > COMPAT_UI_MAX_TREE_JSON_CHARS) {
    return treeFail('', 0, 0, 'tree-too-large', `${raw.length}`);
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return treeFail('', 0, 0, 'invalid-json', '');
  }
  const envelope: CompatEnvelopeCheck = checkEnvelope(parsed);
  if (!envelope.ok) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, envelope.code, envelope.reason);
  }
  const status: string | undefined = getString(parsed, 'status');
  if (status === undefined || COMPAT_TREE_STATUSES.indexOf(status) < 0) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, 'invalid-status', status ?? '');
  }
  const base: CompatTree = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: envelope.surfaceId,
    seq: envelope.seq,
    generation: envelope.generation,
    status: status,
    nodes: []
  };
  const optionalCheck: CompatOptionalText = copyTreeOptional(parsed, base);
  if (!optionalCheck.valid) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, 'string-too-long', '');
  }
  if (status !== 'ready') {
    // loading / unsupported / error：不渲染节点；保留标题/原因供状态视图与回退诊断。
    return { ok: true, tree: base, code: status, reason: base.fallbackReason ?? '', nodeCount: 0, maxDepth: 0 };
  }
  const rawNodes: Object[] | undefined = getArray(parsed, 'nodes');
  if (rawNodes === undefined) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, 'missing-nodes', '');
  }
  if (rawNodes.length > COMPAT_UI_MAX_NODES) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, 'too-many-nodes',
      `${rawNodes.length}`);
  }
  const nodes: CompatNode[] = [];
  const seen: Set<string> = new Set<string>();
  for (let i = 0; i < rawNodes.length; i++) {
    const nodeResult: CompatNodeParse = parseNode(rawNodes[i], seen);
    if (!nodeResult.ok || nodeResult.node === undefined) {
      return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, nodeResult.code, nodeResult.reason);
    }
    nodes.push(nodeResult.node);
  }
  const hierarchy: CompatHierarchyResult = validateHierarchy(nodes);
  if (!hierarchy.ok) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, hierarchy.code, hierarchy.reason);
  }
  const radioGroups: CompatRadioGroupCheck = validateRadioGroups(nodes);
  if (!radioGroups.ok) {
    return treeFail(envelope.surfaceId, envelope.seq, envelope.generation, radioGroups.code, radioGroups.reason);
  }
  base.nodes = nodes;
  return { ok: true, tree: base, code: 'ok', reason: '', nodeCount: nodes.length, maxDepth: hierarchy.maxDepth };
}

/** 解析并校验一份 `patch` JSON；失败返回 `ok: false`（调用方请求整树或回退）。 */
export function compatParsePatch(raw: string): CompatPatchParseResult {
  const fail = (code: string, reason: string): CompatPatchParseResult => {
    return { ok: false, code: code, reason: clampReason(reason) };
  };
  if (typeof raw !== 'string' || raw.length === 0) {
    return fail('empty', '');
  }
  if (raw.length > COMPAT_UI_MAX_TREE_JSON_CHARS) {
    return fail('patch-too-large', `${raw.length}`);
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return fail('invalid-json', '');
  }
  const envelope: CompatEnvelopeCheck = checkEnvelope(parsed);
  if (!envelope.ok) {
    return fail(envelope.code, envelope.reason);
  }
  const rawUpserts: Object[] | undefined = getArray(parsed, 'upserts');
  if (rawUpserts === undefined) {
    return fail('missing-upserts', '');
  }
  if (rawUpserts.length > COMPAT_UI_MAX_NODES) {
    return fail('too-many-upserts', `${rawUpserts.length}`);
  }
  const rawRemoved: Object[] | undefined = getArray(parsed, 'removedIds');
  if (rawRemoved === undefined) {
    return fail('missing-removed', '');
  }
  if (rawRemoved.length > COMPAT_UI_MAX_PATCH_REMOVED) {
    return fail('too-many-removed', `${rawRemoved.length}`);
  }
  const removedIds: string[] = [];
  const removed: Set<string> = new Set<string>();
  for (let i = 0; i < rawRemoved.length; i++) {
    if (typeof rawRemoved[i] !== 'string') {
      return fail('invalid-removed', '');
    }
    const id: string = rawRemoved[i] as string;
    if (id.length === 0 || id.length > COMPAT_UI_MAX_ID) {
      return fail('invalid-removed', id);
    }
    if (!removed.has(id)) {
      removed.add(id);
      removedIds.push(id);
    }
  }
  const upserts: CompatNode[] = [];
  const seen: Set<string> = new Set<string>();
  for (let i = 0; i < rawUpserts.length; i++) {
    const nodeResult: CompatNodeParse = parseNode(rawUpserts[i], seen);
    if (!nodeResult.ok || nodeResult.node === undefined) {
      return fail(nodeResult.code, nodeResult.reason);
    }
    upserts.push(nodeResult.node);
  }
  const patch: CompatPatch = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: envelope.surfaceId,
    seq: envelope.seq,
    generation: envelope.generation,
    upserts: upserts,
    removedIds: removedIds
  };
  return { ok: true, patch: patch, code: 'ok', reason: '' };
}

/** 按原始顺序分组，空父 id 对应根节点。删除子树与渲染共用。 */
function compatChildrenByParent(nodes: CompatNode[]): Map<string, CompatNode[]> {
  const children: Map<string, CompatNode[]> = new Map<string, CompatNode[]>();
  for (let i = 0; i < nodes.length; i++) {
    const node: CompatNode = nodes[i];
    const bucket: CompatNode[] | undefined = children.get(node.parentId);
    if (bucket === undefined) {
      children.set(node.parentId, [node]);
    } else {
      bucket.push(node);
    }
  }
  return children;
}

/**
 * 把已校验的 patch 合并进当前树（纯函数，不改入参）。
 * - surfaceId / generation 失配 → `undefined`（丢弃整包）；
 * - `patch.seq <= tree.seq` → 返回原树（幂等丢弃迟到包）；
 * - 删除父节点会连带删除其后代；upsert 的 parentId 必须存在（空串为根）；
 * - 合并后再跑一次层级校验（防孤儿/环/超深），失败返回 `undefined`。
 */
export function compatApplyPatch(tree: CompatTree, patch: CompatPatch): CompatTree | undefined {
  if (tree.v !== COMPAT_UI_PROTOCOL_VERSION || patch.v !== COMPAT_UI_PROTOCOL_VERSION) {
    return undefined;
  }
  if (tree.surfaceId.length === 0 || tree.surfaceId !== patch.surfaceId ||
    tree.generation !== patch.generation) {
    return undefined;
  }
  if (patch.seq <= tree.seq) {
    return tree;
  }
  const removed: Set<string> = new Set<string>();
  if (patch.removedIds.length > 0) {
    const children: Map<string, CompatNode[]> = compatChildrenByParent(tree.nodes);
    const pending: string[] = patch.removedIds.slice();
    for (let i = 0; i < pending.length; i++) {
      const id: string = pending[i];
      if (removed.has(id)) { continue; }
      removed.add(id);
      const kids: CompatNode[] | undefined = children.get(id);
      if (kids !== undefined) {
        for (let j = 0; j < kids.length; j++) {
          pending.push(kids[j].id);
        }
      }
    }
  }
  const merged: CompatNode[] = [];
  const indexById: Map<string, number> = new Map<string, number>();
  for (let i = 0; i < tree.nodes.length; i++) {
    const node: CompatNode = tree.nodes[i];
    if (removed.has(node.id)) {
      continue;
    }
    indexById.set(node.id, merged.length);
    merged.push(node);
  }
  for (let i = 0; i < patch.upserts.length; i++) {
    const node: CompatNode = patch.upserts[i];
    // 允许父节点排在子节点后，统一由合并后的 validateHierarchy 检查。
    const existing: number | undefined = indexById.get(node.id);
    if (existing !== undefined) {
      merged[existing] = node;
    } else {
      indexById.set(node.id, merged.length);
      merged.push(node);
    }
  }
  if (merged.length > COMPAT_UI_MAX_NODES) {
    return undefined;
  }
  const hierarchy: CompatHierarchyResult = validateHierarchy(merged);
  if (!hierarchy.ok) {
    return undefined;
  }
  if (!validateRadioGroups(merged).ok) {
    return undefined;
  }
  const next: CompatTree = {
    v: tree.v,
    surfaceId: tree.surfaceId,
    seq: patch.seq,
    generation: tree.generation,
    status: tree.status,
    nodes: merged
  };
  if (tree.title !== undefined) {
    next.title = tree.title;
  }
  if (tree.fallbackReason !== undefined) {
    next.fallbackReason = tree.fallbackReason;
  }
  if (tree.scrollHint !== undefined) {
    next.scrollHint = tree.scrollHint;
  }
  return next;
}

// ───────────────────────────── 动作 / 状态辅助 ─────────────────────────────

/** 该节点是否带某个状态位（disabled / readOnly / invalid / loading / required）。 */
export function compatNodeHasState(node: CompatNode, state: string): boolean {
  return node.state !== undefined && node.state.indexOf(state) >= 0;
}

/** 由节点推导默认动作类型（button→click、link→link、error→retry 等）。 */
export function compatDefaultAction(node: CompatNode): string {
  if (node.action !== undefined && COMPAT_ACTION_TYPES.indexOf(node.action) >= 0) {
    return node.action;
  }
  const control: CompatControl = compatControlOf(node.kind);
  if (control === CompatControl.Link) {
    return 'link';
  }
  if (control === CompatControl.Error) {
    return 'retry';
  }
  if (control === CompatControl.Switch) {
    return 'toggle';
  }
  if (control === CompatControl.Radio) {
    return 'change';
  }
  if (control === CompatControl.Select) {
    return 'select';
  }
  if (control === CompatControl.TextInput || control === CompatControl.Textarea ||
    control === CompatControl.Slider) {
    return 'edit';
  }
  return 'click';
}

/** 构造一条原生 → 影子运行时的 typed action（只填白名单字段）。 */
export function compatMakeAction(surfaceId: string, seq: number, nodeId: string, type: string,
  value?: boolean | string | number, editingSeq?: number, flags?: CompatActionFlags): CompatAction {
  const action: CompatAction = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: surfaceId,
    seq: seq,
    nodeId: nodeId,
    type: type
  };
  if (value !== undefined) {
    action.value = value;
  }
  if (editingSeq !== undefined) {
    action.editingSeq = editingSeq;
  }
  if (flags !== undefined) {
    if (flags.commit !== undefined) { action.commit = flags.commit; }
    if (flags.composing !== undefined) { action.composing = flags.composing; }
    if (flags.focus !== undefined) { action.focus = flags.focus; }
    if (flags.blur !== undefined) { action.blur = flags.blur; }
  }
  return action;
}

export interface CompatActionParseResult {
  ok: boolean;
  action?: CompatAction;
  code: string;
  reason: string;
}

/** 解析/校验一条 action（上层注入的回执/去重路径可用；未知 type 拒绝）。 */
export function compatParseAction(raw: string): CompatActionParseResult {
  const fail = (code: string, reason: string): CompatActionParseResult => {
    return { ok: false, code: code, reason: clampReason(reason) };
  };
  if (typeof raw !== 'string' || raw.length === 0) {
    return fail('empty', '');
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return fail('invalid-json', '');
  }
  const envelope: CompatEnvelopeCheck = checkEnvelope(parsed);
  if (!envelope.ok) {
    return fail(envelope.code, envelope.reason);
  }
  const nodeId: string | undefined = getString(parsed, 'nodeId');
  if (nodeId === undefined || nodeId.length === 0 || nodeId.length > COMPAT_UI_MAX_ID) {
    return fail('invalid-node-id', '');
  }
  const type: string | undefined = getString(parsed, 'type');
  if (type === undefined || COMPAT_ACTION_TYPES.indexOf(type) < 0) {
    return fail('invalid-action-type', type ?? '');
  }
  const editingSeqRaw: number | undefined = getNumber(parsed, 'editingSeq');
  if (editingSeqRaw !== undefined && (!Number.isInteger(editingSeqRaw) || editingSeqRaw < 0)) {
    return fail('invalid-editing-seq', '');
  }
  const action: CompatAction = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: envelope.surfaceId,
    seq: envelope.seq,
    nodeId: nodeId,
    type: type
  };
  const valueField: Object | undefined = getField(parsed, 'value');
  if (valueField !== undefined && valueField !== null) {
    if (typeof valueField === 'string') {
      const text: string = valueField as string;
      if (text.length > COMPAT_UI_MAX_STRING) {
        return fail('string-too-long', '');
      }
      action.value = text;
    } else if (typeof valueField === 'number') {
      if (!isFinite(valueField as number)) {
        return fail('invalid-value', '');
      }
      action.value = valueField as number;
    } else if (typeof valueField === 'boolean') {
      action.value = valueField as boolean;
    } else {
      return fail('invalid-value', '');
    }
  }
  if (editingSeqRaw !== undefined) {
    action.editingSeq = editingSeqRaw;
  }
  const commitField: Object | undefined = getField(parsed, 'commit');
  if (commitField !== undefined && commitField !== null) {
    if (typeof commitField !== 'boolean') { return fail('invalid-value', 'commit'); }
    action.commit = commitField as boolean;
  }
  const composingField: Object | undefined = getField(parsed, 'composing');
  if (composingField !== undefined && composingField !== null) {
    if (typeof composingField !== 'boolean') { return fail('invalid-value', 'composing'); }
    action.composing = composingField as boolean;
  }
  const focusField: Object | undefined = getField(parsed, 'focus');
  if (focusField !== undefined && focusField !== null) {
    if (typeof focusField !== 'boolean') { return fail('invalid-value', 'focus'); }
    action.focus = focusField as boolean;
  }
  const blurField: Object | undefined = getField(parsed, 'blur');
  if (blurField !== undefined && blurField !== null) {
    if (typeof blurField !== 'boolean') { return fail('invalid-value', 'blur'); }
    action.blur = blurField as boolean;
  }
  return { ok: true, action: action, code: 'ok', reason: '' };
}

/** 构造 ack（动作回执；上层可用）。 */
export function compatMakeAck(surfaceId: string, seq: number, accepted: boolean, error?: string): CompatAck {
  const ack: CompatAck = {
    v: COMPAT_UI_PROTOCOL_VERSION,
    surfaceId: surfaceId,
    seq: seq,
    accepted: accepted
  };
  if (error !== undefined && error.length > 0) {
    ack.error = error.length > COMPAT_UI_MAX_REASON ? error.substring(0, COMPAT_UI_MAX_REASON) : error;
  }
  return ack;
}

// ───────────────────────────── 渲染行派生（纯函数） ─────────────────────────────

interface CompatWalkItem {
  node: CompatNode;
  depth: number;
  rowLabel: string;
  rowDescription: string;
  cardId: string;
}

/**
 * 把扁平节点树按 pre-order 展开为可渲染行列表：
 * - `section` / `card` 自身在有标题/说明时产出一行（标题/卡片头）；
 * - `list` / `row` 是结构壳：不单独占行；`row` 的 label/description 下传给其控件子节点，
 *   由控件行以 SettingRow shell 呈现（标签 + 说明在左、控件在右）；
 * - 处于 `card` 内的行带 `inCard` 与 `cardFirst/cardLast`，渲染层据此画圆角分段卡片；
 * - 原始 `tree` 不被修改；输入假定已通过 `compatParseTree` 校验。
 */
export function compatRenderRows(tree: CompatTree): CompatRenderRow[] {
  if (tree.status !== 'ready' || tree.nodes.length === 0) {
    return [];
  }
  const children: Map<string, CompatNode[]> = compatChildrenByParent(tree.nodes);
  const roots: CompatNode[] = children.get('') ?? [];
  const lastByCard: Map<string, CompatRenderRow> = new Map<string, CompatRenderRow>();
  const rows: CompatRenderRow[] = [];
  const stack: CompatWalkItem[] = [];
  for (let i = roots.length - 1; i >= 0; i--) {
    stack.push({ node: roots[i], depth: 0, rowLabel: '', rowDescription: '', cardId: '' });
  }
  while (stack.length > 0) {
    const item: CompatWalkItem | undefined = stack.pop();
    if (item === undefined) { break; }
    const node: CompatNode = item.node;
    const kind: string = node.kind;
    const control: CompatControl = compatControlOf(kind);
    if (control === CompatControl.Unsupported) {
      continue;
    }
    const ownDescription: string = node.description ?? '';
    let childRowLabel: string = item.rowLabel;
    let childRowDescription: string = item.rowDescription;
    let childCardId: string = item.cardId;
    if (kind === 'row') {
      if (node.label.length > 0) {
        childRowLabel = node.label;
      }
      if (ownDescription.length > 0) {
        childRowDescription = ownDescription;
      }
    }
    if (kind === 'card') {
      childCardId = node.id;
    }
    let visual: boolean = true;
    if (kind === 'row' || kind === 'list') {
      visual = false;
    } else if (kind === 'section' || kind === 'card') {
      visual = node.label.length > 0 || ownDescription.length > 0;
    }
    if (visual) {
      const effectiveLabel: string = node.label.length > 0 ? node.label : item.rowLabel;
      const effectiveDescription: string = ownDescription.length > 0 ? ownDescription : item.rowDescription;
      const row: CompatRenderRow = {
        node: node,
        control: control,
        depth: item.depth,
        label: effectiveLabel,
        description: effectiveDescription,
        inCard: childCardId.length > 0 && kind !== 'card',
        cardFirst: false,
        cardLast: false,
        cardId: childCardId
      };
      // 只追踪各卡片的最后一行，嵌套卡片或不可见行不打断外层圆角。
      if (row.inCard) {
        const previous: CompatRenderRow | undefined = lastByCard.get(childCardId);
        if (previous !== undefined) { previous.cardLast = false; }
        row.cardFirst = previous === undefined;
        row.cardLast = true;
        lastByCard.set(childCardId, row);
      }
      rows.push(row);
    }
    let childDepth: number = item.depth;
    if (COMPAT_LAYOUT_CONTAINER_KINDS.indexOf(kind) >= 0) {
      childDepth = item.depth + 1;
    }
    const kids: CompatNode[] | undefined = children.get(node.id);
    if (kids !== undefined) {
      for (let i = kids.length - 1; i >= 0; i--) {
        stack.push({
          node: kids[i],
          depth: childDepth,
          rowLabel: childRowLabel,
          rowDescription: childRowDescription,
          cardId: childCardId
        });
      }
    }
  }
  return rows;
}

/** 稳定行键：同一 `id + kind` 在 patch 后保留槽位对象（不重建组件与焦点）。 */
export function compatRowKey(node: CompatNode): string {
  return `${node.id}|${node.kind}`;
}