/**
 * R52-1 / T4 P1：settings/plugin-section 单 C 影子承载的运行时协调器（默认开启）。
 *
 * 边界：
 *  - 本文件只做**数据与生命周期判定**（纯逻辑 + 极薄的状态机），不认识 WebView / 渲染组件；
 *    页面脚本由 `DesktopNativePluginSurface` 经既有 `controller.runJavaScript` 发出；
 *    推送由既有**单一** `javaScriptProxy` 对象上的 `compatPush` 进入，经信封校验后交给这里。
 *  - 特征开关 `DESKTOP_COMPAT_SHADOW_ENABLED` 默认 `true`：为 false 时宿主不订阅、不发任何
 *    compat 脚本、不改变 C 的可见性，行为与 R51 完全一致。
 *  - hostcore（R51-3 `compat-ui.js`）推送信封是 `{v,type,surfaceId,generation,rev,seq,status,nodes}`
 *    （节点是宿主 DOM 中性模型），与 ArkTS `CompatUI v1`（R51-2）的节点模型字段命名不同；
 *    这里做一层**单向映射**（只做白名单字段转换，不信任任何字段），映射结果再次经
 *    `compatParseTree` / `compatParsePatch` 严格校验：未知/超限/协议不兼容一律整面回退
 *    （`status: 'unsupported'`），调用方看到非 ready 就必须回退可见 WebView。
 *  - 不按插件包名分支、不专门原生化任何插件；只看通用 tree / props / actions。
 *  - 无定时器、无轮询、无新 WebView：推送驱动，动作即时回发。
 */

import {
  getArray,
  getBoolean,
  getField,
  getNumber,
  getRecord,
  getString,
  isRecord,
  parseJson
} from 'connection';
import {
  COMPAT_ACTION_TYPES,
  COMPAT_UI_MAX_ID,
  COMPAT_UI_MAX_STRING,
  COMPAT_UI_PROTOCOL_VERSION,
  CompatAction,
  CompatNode,
  CompatPatch,
  CompatPatchParseResult,
  CompatTree,
  CompatTreeParseResult,
  CompatVisual,
  compatRadioGroupIdValid,
  compatSanitizeVisual,
  compatApplyPatch,
  compatFallbackTree,
  compatIdleTree,
  compatParsePatch,
  compatParseTree
} from './CompatUiProtocol';

/**
 * 设置页兼容镜像默认开启，仅在当前世代的树可渲染时覆盖原页面。
 * （flag=false 仍为逐字等价旧路径；开关关闭时不订阅 / 不发脚本 / C 可见性不变）。
 */
export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;
/** 单一 javaScriptProxy 上新增的兼容推送方法名（仅开关开启时进 methodList）。 */
export const DESKTOP_COMPAT_PUSH_METHOD: string = 'compatPush';
/** 开关开启时非 overlay 模式注入的方法清单（关闭时不注入）。 */
export const DESKTOP_COMPAT_PUSH_METHODS: string[] = ['compatPush'];
/** 页面兼容运行时取 sink 的全局名（与 hostcore DEFAULT_SINK / 单一代理对象名一致）。 */
export const DESKTOP_COMPAT_PROXY_GLOBAL: string = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__';
/** 一次 compatPush 的最大字符数（hostcore 整树上限 65536 字节；给 patch/ack 与信封留余量）。 */
export const DESKTOP_COMPAT_MAX_PUSH_CHARS: number = 96 * 1024;
/** surfaceId 上限（hostcore LIMITS.maxSurfaceId = 120，ArkTS 信封上限 128）。 */
export const DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS: number = 120;
/** 单条 compat 脚本回传文本上限（防异常页面返回超大字符串）。 */
export const DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS: number = 16 * 1024;

// ───────────────────────────── 订阅资格（纯函数） ─────────────────────────────

export interface DesktopCompatShadowSignals {
  pluginCompatible: boolean;
  desktopShortcuts: boolean;
  hostUrlReady: boolean;
  surfaceMounted: boolean;
  prewarmSuspended: boolean;
  surfaceActive: boolean;
  poolParked: boolean;
  overlayDormant: boolean;
  panelVisible: boolean;
}

/**
 * 影子承载是否满足在场条件（开关另由 `DESKTOP_COMPAT_SHADOW_ENABLED` 把关）：
 * 兼容门禁真 + 桌面形态 + 宿主链接就绪 + C 已挂载且未被预热撤销 + C 正承担可视正文 +
 * 非 45s 暖池停放 + 非 overlay 透明休眠 + 面板可见。任一不满足 → 不订阅（并退订）。
 */
export function desktopCompatShadowArmed(signals: DesktopCompatShadowSignals): boolean {
  return signals.pluginCompatible && signals.desktopShortcuts && signals.hostUrlReady &&
    signals.surfaceMounted && !signals.prewarmSuspended && signals.surfaceActive &&
    !signals.poolParked && !signals.overlayDormant && signals.panelVisible;
}

/**
 * 由分区 id 生成稳定 surfaceId（`compat:` 前缀）。空串 / 首分区哨兵 `@first` / 含
 * 白名单外字符 / 超长一律返回空串（调用方留在原版 WebView）。白名单只允许
 * `[A-Za-z0-9._:/@-]`，杜绝引号 / 控制字符进入注入脚本。
 */
export function desktopCompatSurfaceIdFor(sectionId: string): string {
  if (typeof sectionId !== 'string') { return ''; }
  const raw: string = sectionId.trim();
  if (raw.length === 0 || raw === '@first') { return ''; }
  let out: string = '';
  for (let i = 0; i < raw.length; i++) {
    const ch: string = raw.charAt(i);
    const code: number = raw.charCodeAt(i);
    const alphaNum: boolean = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122);
    const punctuation: boolean = ch === '.' || ch === '_' || ch === ':' || ch === '/' || ch === '@' || ch === '-';
    if (!alphaNum && !punctuation) { return ''; }
    out += ch;
  }
  const id: string = `compat:${out}`;
  if (id.length > DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS) { return ''; }
  return id;
}

// ───────────────────────────── 信封校验（纯函数） ─────────────────────────────

export interface DesktopCompatEnvelope {
  ok: boolean;
  code: string;
  type: string;
  surfaceId: string;
  generation: number;
  rev: number;
  seq: number;
}

interface DesktopCompatEnvelopeParsedHolder {
  parsed: Object | undefined;
}

/**
 * 校验 hostcore 推送信封（限长 + JSON 解析 + 白名单类型 + 数值边界）。
 * 这里只做浅层信封检查；`tree/patch` 的深度校验交给 compatParseTree / compatParsePatch。
 */
export function desktopCompatEnvelopeCheck(raw: string): DesktopCompatEnvelope {
  const holder: DesktopCompatEnvelopeParsedHolder = { parsed: undefined };
  return desktopCompatEnvelopeCheckInternal(raw, holder);
}

function desktopCompatEnvelopeCheckInternal(raw: string, holder: DesktopCompatEnvelopeParsedHolder): DesktopCompatEnvelope {
  const bad = (code: string): DesktopCompatEnvelope => {
    return { ok: false, code: code, type: '', surfaceId: '', generation: 0, rev: 0, seq: 0 };
  };
  if (typeof raw !== 'string' || raw.length === 0) { return bad('empty'); }
  if (raw.length > DESKTOP_COMPAT_MAX_PUSH_CHARS) { return bad('push-too-large'); }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) { return bad('invalid-json'); }
  holder.parsed = parsed;
  const v: number | undefined = getNumber(parsed, 'v');
  if (v !== COMPAT_UI_PROTOCOL_VERSION) { return bad('unsupported-version'); }
  const type: string | undefined = getString(parsed, 'type');
  if (type === undefined || (type !== 'tree' && type !== 'patch' && type !== 'ack')) {
    return bad('invalid-type');
  }
  const surfaceId: string | undefined = getString(parsed, 'surfaceId');
  if (surfaceId === undefined || surfaceId.length === 0 || surfaceId.length > COMPAT_UI_MAX_ID) {
    return bad('invalid-surface');
  }
  const generation: number | undefined = getNumber(parsed, 'generation');
  if (generation === undefined || !Number.isInteger(generation) || generation < 1) {
    return bad('invalid-generation');
  }
  // R54-1：hostcore 旧版 ack 不带 rev（仅 tree/patch 带）；为兼容旧 core，ack 缺 rev 时按 0 处理。
  // tree/patch 仍严格要求 rev 为非负整数（缺失一律 invalid-rev）。
  let rev: number | undefined = getNumber(parsed, 'rev');
  if (rev === undefined && type === 'ack') { rev = 0; }
  if (rev === undefined || !Number.isInteger(rev) || rev < 0) { return bad('invalid-rev'); }
  const seqRaw: number | undefined = getNumber(parsed, 'seq');
  const seq: number = seqRaw === undefined ? 0 : seqRaw;
  if (seqRaw !== undefined && (!Number.isInteger(seqRaw) || seqRaw < 0)) { return bad('invalid-seq'); }
  return { ok: true, code: 'ok', type, surfaceId, generation, rev, seq };
}

// ───────────────────────────── 宿主 DOM 模型 → ArkTS 节点 ─────────────────────────────

interface CompatWireOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface CompatWireNode {
  id: string;
  parentId: string;
  kind: string;
  label: string;
  a11yLabel?: string;
  description?: string;
  placeholder?: string;
  state?: string[];
  secret?: boolean;
  integerInput?: boolean;
  options?: CompatWireOption[];
  visual?: CompatVisual;
  min?: number;
  max?: number;
  step?: number;
  radioGroup?: string;
  value?: boolean | string | number;
}

interface CompatWireTree {
  v: number;
  surfaceId: string;
  seq: number;
  generation: number;
  status: string;
  nodes: CompatWireNode[];
}

interface CompatWirePatch {
  v: number;
  surfaceId: string;
  seq: number;
  generation: number;
  upserts: CompatWireNode[];
  removedIds: string[];
}

/** hostcore 节点 kind → ArkTS CompatUI v1 kind；未列出的（checkbox / unsupported…）一律 `unsupported`。 */
const COMPAT_KIND_PAIRS: string[] = [
  'section', 'section',
  'list', 'list',
  'heading', 'heading',
  'text', 'text',
  'button', 'button',
  'link', 'link',
  'switch', 'switch',
  'radio', 'radio',
  'slider', 'slider',
  'select', 'select',
  'text-input', 'text-input',
  'textarea', 'textarea',
  'notice', 'notice',
  'loading', 'loading',
  'error', 'error'
];

function compatWireKind(rawKind: string): string {
  for (let i = 0; i + 1 < COMPAT_KIND_PAIRS.length; i += 2) {
    if (COMPAT_KIND_PAIRS[i] === rawKind) { return COMPAT_KIND_PAIRS[i + 1]; }
  }
  return 'unsupported';
}

/** R53-1 诊断字段净化：白名单字符 + 限长（不含文案 / 用户数据）。 */
function compatDiagClip(raw: string, max: number): string {
  if (typeof raw !== 'string' || raw.length === 0) { return ''; }
  const limit: number = max > 0 && max < 96 ? max : 96;
  let out: string = '';
  for (let i = 0; i < raw.length && out.length < limit; i++) {
    const ch: string = raw.charAt(i);
    const code: number = raw.charCodeAt(i);
    const ok: boolean = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) || ch === '.' || ch === '_' || ch === ':' || ch === '/' ||
      ch === '@' || ch === '-';
    out += ok ? ch : '_';
  }
  return out;
}

function compatWireState(raw: Object): string[] {
  const state: string[] = [];
  if (getBoolean(raw, 'disabled') === true) { state.push('disabled'); }
  if (getBoolean(raw, 'readOnly') === true) { state.push('readOnly'); }
  if (getBoolean(raw, 'invalid') === true) { state.push('invalid'); }
  if (getBoolean(raw, 'required') === true) { state.push('required'); }
  return state;
}

/**
 * 单个 hostcore 节点 → ArkTS 原始节点（白名单字段）。返回 undefined 表示节点结构损坏
 * （调用方按协议异常整面回退）。`hasChildren` 供 `list-item` 在 `row`（字段壳）与
 * `text`（无子节点的纯文本项）之间二选一。
 */
function compatWireNode(raw: Object, hasChildren: boolean): CompatWireNode | undefined {
  if (!isRecord(raw)) { return undefined; }
  const id: string | undefined = getString(raw, 'id');
  const parentIdRaw: string | undefined = getString(raw, 'parentId');
  const rawKind: string | undefined = getString(raw, 'kind');
  if (id === undefined || id.length === 0 || id.length > COMPAT_UI_MAX_ID) { return undefined; }
  if (rawKind === undefined || rawKind.length === 0) { return undefined; }
  const parentId: string = parentIdRaw === undefined ? '' : parentIdRaw;
  if (parentId.length > COMPAT_UI_MAX_ID) { return undefined; }
  let kind: string = compatWireKind(rawKind);
  if (rawKind === 'list-item') { kind = hasChildren ? 'row' : 'text'; }
  const labelRaw: string | undefined = getString(raw, 'label');
  const textRaw: string | undefined = getString(raw, 'text');
  let label: string = '';
  if (labelRaw !== undefined && labelRaw.length > 0) { label = labelRaw; }
  else if (textRaw !== undefined) { label = textRaw; }
  if (rawKind === 'text' || rawKind === 'heading' || rawKind === 'notice' ||
    rawKind === 'loading' || rawKind === 'error') {
    if (textRaw !== undefined && textRaw.length > 0) { label = textRaw; }
    else if (labelRaw !== undefined) { label = labelRaw; }
  }
  const node: CompatWireNode = { id: id, parentId: parentId, kind: kind, label: label };
  const rawA11yLabel: Object | undefined = getField(raw, 'a11yLabel');
  if (rawA11yLabel !== undefined && rawA11yLabel !== null) {
    if (typeof rawA11yLabel !== 'string') { return undefined; }
    const a11yText: string = rawA11yLabel as string;
    if (a11yText.length > COMPAT_UI_MAX_STRING) { return undefined; }
    node.a11yLabel = a11yText;
  }
  const description: string | undefined = getString(raw, 'description');
  if (description !== undefined && description.length > 0 && description !== label) {
    node.description = description;
  }
  if (kind === 'text-input' || kind === 'textarea') {
    const placeholder: string | undefined = getString(raw, 'placeholder');
    if (placeholder !== undefined && placeholder.length > 0) { node.placeholder = placeholder; }
    if (getBoolean(raw, 'secret') === true) {
      node.secret = true;
    } else {
      const value: string | undefined = getString(raw, 'value');
      if (value !== undefined) { node.value = value; }
      // R188：仅真正 text-input 且非 secret 透传 boolean true；其余（textarea/类型错误/false）丢弃。
      if (kind === 'text-input' && getBoolean(raw, 'integerInput') === true) {
        node.integerInput = true;
      }
    }
  } else if (kind === 'slider') {
    const value: number | undefined = getNumber(raw, 'value');
    const min: number | undefined = getNumber(raw, 'min');
    const max: number | undefined = getNumber(raw, 'max');
    const step: number | undefined = getNumber(raw, 'step');
    if (value === undefined || min === undefined || max === undefined || step === undefined) { return undefined; }
    node.value = value;
    node.min = min;
    node.max = max;
    node.step = step;
  } else if (kind === 'switch') {
    node.value = getBoolean(raw, 'checked') === true;
  } else if (kind === 'radio') {
    const groupRaw: string | undefined = getString(raw, 'radioGroup');
    if (groupRaw === undefined || !compatRadioGroupIdValid(groupRaw)) { return undefined; }
    if (labelRaw === undefined || labelRaw.length === 0 || labelRaw.length > COMPAT_UI_MAX_STRING) {
      return undefined;
    }
    const checked: boolean | undefined = getBoolean(raw, 'checked');
    if (checked === undefined) { return undefined; }
    node.radioGroup = groupRaw;
    node.value = checked;
  } else if (kind === 'select') {
    const rawOptions: Object[] | undefined = getArray(raw, 'options');
    if (rawOptions === undefined) { return undefined; }
    const options: CompatWireOption[] = [];
    for (let i = 0; i < rawOptions.length; i++) {
      const item: Object = rawOptions[i];
      if (!isRecord(item)) { return undefined; }
      const value: string | undefined = getString(item, 'value');
      const optLabel: string | undefined = getString(item, 'label');
      if (value === undefined || optLabel === undefined) { return undefined; }
      const option: CompatWireOption = { value: value, label: optLabel };
      if (getBoolean(item, 'disabled') === true) { option.disabled = true; }
      options.push(option);
    }
    node.options = options;
    const selected: string | undefined = getString(raw, 'value');
    const selectedAlt: string | undefined = getString(raw, 'selected');
    if (selected !== undefined) { node.value = selected; }
    else if (selectedAlt !== undefined) { node.value = selectedAlt; }
  }
  const rawVisual: Object | undefined = getRecord(raw, 'visual');
  if (rawVisual !== undefined) {
    const visual: CompatVisual | undefined =
      compatSanitizeVisual(rawVisual, node.kind === 'button', node.kind === 'text-input');
    if (visual !== undefined) { node.visual = visual; }
  }
  const state: string[] = compatWireState(raw);
  if (state.length > 0) { node.state = state; }
  return node;
}

function compatCollectChildIds(rawNodes: Object[]): Set<string> {
  const ids: Set<string> = new Set<string>();
  for (let i = 0; i < rawNodes.length; i++) {
    const item: Object = rawNodes[i];
    if (!isRecord(item)) { continue; }
    const parentId: string | undefined = getString(item, 'parentId');
    if (parentId !== undefined && parentId.length > 0) { ids.add(parentId); }
  }
  return ids;
}

// ───────────────────────────── 原生 → 页面 wire action ─────────────────────────────

interface DesktopCompatWireAction {
  nodeId: string;
  type: string;
  value?: boolean | string | number;
  commit?: boolean;
  composing?: boolean;
  focus?: boolean;
  blur?: boolean;
  seq?: number;
}

function compatSafeNodeId(id: string): boolean {
  // 与 hostcore dispatchAction 的 nodeId 字符集对齐（小写字母/数字/连字符，限长 48）；
  // 既有夹具存在 3 位 id（如 sw1），故这里不强制 4 位下限，由 hostcore 最终校验。
  if (id.length === 0 || id.length > 48) { return false; }
  for (let i = 0; i < id.length; i++) {
    const ch: string = id.charAt(i);
    const code: number = id.charCodeAt(i);
    const ok: boolean = (code >= 48 && code <= 57) || (code >= 97 && code <= 122) || ch === '-';
    if (!ok) { return false; }
  }
  return true;
}

/**
 * ArkTS typed action → hostcore `dispatchAction` 认识的 wire JSON（字段严格白名单：
 * nodeId / type / value / commit / composing / focus / blur / seq）；无法映射返回空串。
 * 类型映射：click→click，toggle→toggle，select→select，
 * edit→input(+commit/composing/focus/blur)，edit(仅 focus/blur 无值)→focus/blur，
 * link/retry→click。
 */
export function desktopCompatWireAction(action: CompatAction, surfaceId: string): string {
  if (action.v !== COMPAT_UI_PROTOCOL_VERSION) { return ''; }
  if (action.surfaceId !== surfaceId || surfaceId.length === 0) { return ''; }
  if (COMPAT_ACTION_TYPES.indexOf(action.type) < 0) { return ''; }
  if (!compatSafeNodeId(action.nodeId)) { return ''; }
  let wireType: string = '';
  if (action.type === 'click' || action.type === 'toggle' || action.type === 'select' ||
    action.type === 'change') {
    wireType = action.type;
  } else if (action.type === 'edit') {
    if (action.value === undefined) {
      if (action.focus === true) {
        wireType = 'focus';
      } else if (action.blur === true) {
        wireType = 'blur';
      } else {
        return '';
      }
    } else {
      const slider: boolean = typeof action.value === 'number' && Number.isFinite(action.value) &&
        action.commit === true && !action.composing && !action.focus && !action.blur;
      if (!slider && typeof action.value !== 'string') { return ''; }
      wireType = 'input';
    }
  } else if (action.type === 'link' || action.type === 'retry') {
    wireType = 'click';
  } else {
    return '';
  }
  const wire: DesktopCompatWireAction = { nodeId: action.nodeId, type: wireType };
  if (wireType === 'select') {
    if (typeof action.value === 'string' || typeof action.value === 'number') {
      wire.value = action.value;
    }
  } else if (wireType === 'change') {
    if (action.value !== true) { return ''; }
    wire.value = true;
  } else if (wireType === 'input') {
    wire.value = action.value;
    wire.commit = action.commit !== false;
    if (action.composing === true) { wire.composing = true; }
    if (action.focus === true) { wire.focus = true; }
    if (action.blur === true) { wire.blur = true; }
  }
  if (Number.isInteger(action.seq) && action.seq >= 0 && action.seq <= 2147483647) {
    wire.seq = action.seq;
  }
  return JSON.stringify(wire);
}

// ───────────────────────────── 注入脚本（同源守卫 + API 探测） ─────────────────────────────

export function desktopCompatUnsubscribeScript(origin: string): string {
  return '(function(){try{if(window.location.origin!==' + JSON.stringify(origin) + ')return "origin";' +
    'var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;' +
    'if(!api||api.mode!=="settings"||typeof api.compatUnsubscribe!=="function")return "no-api";' +
    'var r=api.compatUnsubscribe();return r&&r.enabled===true?"on":"off";}catch(err){return "error";}})()';
}

export function desktopCompatSubscribeScript(origin: string, surfaceId: string, generation: number): string {
  const gen: number = Math.floor(generation);
  return '(function(){try{if(window.location.origin!==' + JSON.stringify(origin) + ')return "origin";' +
    'var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;' +
    'if(!api||api.mode!=="settings"||typeof api.compatSubscribe!=="function")return "no-api";' +
    'var r=api.compatSubscribe({surfaceId:' + JSON.stringify(surfaceId) + ',generation:' + `${gen}` +
    ',sinkName:' + JSON.stringify(DESKTOP_COMPAT_PROXY_GLOBAL) + ',nativeLayout:true});' +
    'if(!r||typeof r!=="object")return "no-meta";' +
    'return JSON.stringify({status:typeof r.status==="string"?r.status:"",' +
    'reason:typeof r.reason==="string"?r.reason.slice(0,96):"",' +
    'enabled:r.enabled===true,pushAvailable:r.pushAvailable===true,' +
    'rev:typeof r.rev==="number"?r.rev:0,seq:typeof r.seq==="number"?r.seq:0,' +
    'nodeCount:typeof r.nodeCount==="number"?r.nodeCount:0,pushCount:typeof r.pushCount==="number"?r.pushCount:0});' +
    '}catch(err){return "error";}})()';
}

export function desktopCompatTreeScript(origin: string, sinceRev: number): string {
  const since: number = Math.floor(sinceRev);
  return '(function(){try{if(window.location.origin!==' + JSON.stringify(origin) + ')return "";' +
    'var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;' +
    'if(!api||api.mode!=="settings"||typeof api.compatTree!=="function")return "";' +
    'return JSON.stringify(api.compatTree(' + `${since}` + '));}catch(err){return "";}})()';
}

export function desktopCompatStateScript(origin: string): string {
  return '(function(){try{if(window.location.origin!==' + JSON.stringify(origin) + ')return "";' +
    'var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;' +
    'if(!api||api.mode!=="settings"||typeof api.compatState!=="function")return "";' +
    'return JSON.stringify(api.compatState());}catch(err){return "";}})()';
}

export function desktopCompatActionScript(origin: string, wireJson: string, editTicket: number = 0): string {
  const valid = Number.isSafeInteger(editTicket) && editTicket > 0;
  const suffix: string = valid ? ',' + editTicket.toString() : '';
  const deferred: string = valid ? 'deferred:r.deferred===true?true:undefined,' : '';
  return '(function(){try{if(window.location.origin!==' + JSON.stringify(origin) + ')return "origin";' +
    'var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;' +
    'if(!api||api.mode!=="settings"||typeof api.compatAction!=="function")return "no-api";' +
    'var r=api.compatAction(' + wireJson + suffix + ');' +
    'if(!r||typeof r!=="object")return "bad-return";' +
    'if(typeof r.ok!=="boolean"||typeof r.accepted!=="boolean"||r.ok!==r.accepted)return "bad-return";' +
    'if(!Number.isSafeInteger(r.seq)||r.seq<0)return "bad-return";' +
    'return JSON.stringify({ok:r.ok===true,accepted:r.accepted===true,' +
    'seq:typeof r.seq==="number"?r.seq:0,' +
    deferred +
    'reason:typeof r.reason==="string"?r.reason.slice(0,64):""});}catch(err){return "error";}})()';
}

// ───────────────────────────── 协调器 ─────────────────────────────

export interface DesktopCompatPushOutcome {
  ok: boolean;
  code: string;
  changed: boolean;
  tree: CompatTree;
  mirrored: boolean;
}

export interface DesktopCompatAckState {
  seq: number;
  accepted: boolean;
  error: string;
}

export interface DesktopCompatCoordinatorStats {
  pushCount: number;
  dropCount: number;
  fallbackCount: number;
  lastCode: string;
  lastAck: DesktopCompatAckState | undefined;
}

/**
 * 单 surface 影子运行时协调器（宿主 SettingsPane 持有，默认未武装）：
 *  - `armNextGeneration(surfaceId)`：换分区 / 重新入场 → 世代 +1，清空旧树（loading），
 *    页面侧旧世代的迟到推送被世代过滤（丢弃，不触发回退）。
 *  - `acceptPush(raw)`：校验信封 → tree/patch/ack → 映射 + 协议二次校验；
 *    unsupported / error / 协议异常 → 整面合成 unsupported 回退树（`shouldMirror()` 立即为假）。
 *  - `disarm()`：关闭 / 停放 / 休眠 / 换分区 / 插件停用 → 清空树，恒回退 WebView。
 */
export class DesktopCompatRuntimeCoordinator {
  private armed: boolean = false;
  private surfaceId: string = '';
  private generation: number = 0;
  private rev: number = 0;
  // 投影后 text 无法与普通文本区分。只保留当前树中 list-item 的 ID。
  private listItemIds: Set<string> = new Set<string>();
  private tree: CompatTree = compatIdleTree();
  private lastCode: string = 'idle';
  private pushCount: number = 0;
  private dropCount: number = 0;
  private fallbackCount: number = 0;
  private lastAck: DesktopCompatAckState | undefined = undefined;
  // R53-1 有界诊断（仅枚举 / 稳定 id，不含文案 / 用户数据 / 整树）
  private diagFirstKind: string = '';
  private diagFirstReason: string = '';
  private diagFirstNodeId: string = '';
  private diagFirstParentId: string = '';
  private diagProtocol: string = '';

  private resetDiag(): void {
    this.diagFirstKind = '';
    this.diagFirstReason = '';
    this.diagFirstNodeId = '';
    this.diagFirstParentId = '';
    this.diagProtocol = '';
  }

  /** 有界诊断摘要（供宿主 hilog 单行输出；只含枚举 / 短 id / 错误码，不含节点文案）。 */
  diagnosticsLine(): string {
    return `firstUnsupportedKind=${this.diagFirstKind.length > 0 ? this.diagFirstKind : '-'}` +
      ` firstUnsupportedReason=${this.diagFirstReason.length > 0 ? this.diagFirstReason : '-'}` +
      ` firstUnsupportedParent=${this.diagFirstParentId.length > 0 ? this.diagFirstParentId : '-'}` +
      ` firstUnsupportedId=${this.diagFirstNodeId.length > 0 ? this.diagFirstNodeId : '-'}` +
      ` proto=${this.diagProtocol.length > 0 ? this.diagProtocol : '-'}` +
      ` ack=${this.lastAck === undefined ? '-' :
        `${this.lastAck.seq}:${this.lastAck.accepted ? 1 : 0}:` +
        `${this.lastAck.error.length > 0 ? compatDiagClip(this.lastAck.error, 32) : '-'}`}`;
  }

  armNextGeneration(surfaceId: string): number {
    this.generation += 1;
    if (this.generation > 1000000000) { this.generation = 1; }
    this.armed = surfaceId.length > 0;
    this.surfaceId = surfaceId;
    this.rev = 0;
    this.listItemIds.clear();
    this.lastCode = 'armed';
    this.lastAck = undefined;
    this.resetDiag();
    this.tree = {
      v: COMPAT_UI_PROTOCOL_VERSION,
      surfaceId: surfaceId,
      seq: 0,
      generation: this.generation,
      status: 'loading',
      nodes: []
    };
    return this.generation;
  }

  disarm(): void {
    this.armed = false;
    this.surfaceId = '';
    this.rev = 0;
    this.listItemIds.clear();
    this.lastCode = 'disarmed';
    this.lastAck = undefined;
    this.resetDiag();
    this.tree = compatIdleTree();
  }

  isArmed(): boolean {
    return this.armed;
  }

  currentSurfaceId(): string {
    return this.surfaceId;
  }

  currentGeneration(): number {
    return this.generation;
  }

  currentRev(): number {
    return this.rev;
  }

  currentTree(): CompatTree {
    return this.tree;
  }

  currentFallbackReason(): string {
    if (this.tree.status === 'unsupported') { return this.tree.fallbackReason ?? ''; }
    return '';
  }

  stats(): DesktopCompatCoordinatorStats {
    return {
      pushCount: this.pushCount,
      dropCount: this.dropCount,
      fallbackCount: this.fallbackCount,
      lastCode: this.lastCode,
      lastAck: this.lastAck
    };
  }

  /** 镜像是否可接管画面：已武装 + 当前世代树 ready 且非空（否则回退可见 WebView）。 */
  shouldMirror(): boolean {
    return this.armed && this.tree.status === 'ready' &&
      this.tree.surfaceId === this.surfaceId && this.tree.generation === this.generation &&
      this.tree.nodes.length > 0;
  }

  /** 页面侧订阅回执为 unsupported / error / 订阅脚本失败 → 整面回退。 */
  acceptSurfaceFallback(reason: string): DesktopCompatPushOutcome {
    if (!this.armed) { return this.outcome(false, 'inactive', false); }
    return this.fallback(`surface:${reason}`);
  }

  /** 接收一条已通过代理浅校验的 compatPush JSON。 */
  acceptPush(raw: string): DesktopCompatPushOutcome {
    if (!this.armed) {
      this.dropCount += 1;
      return this.outcome(false, 'inactive', false);
    }
    const holder: DesktopCompatEnvelopeParsedHolder = { parsed: undefined };
    const env: DesktopCompatEnvelope = desktopCompatEnvelopeCheckInternal(raw, holder);
    if (!env.ok) { return this.fallback(`bad-push:${env.code}`); }
    if (env.surfaceId !== this.surfaceId || env.generation !== this.generation) {
      this.dropCount += 1;
      return this.outcome(false, 'stale-envelope', false);
    }
    const parsed: Object | undefined = holder.parsed;
    if (parsed === undefined || !isRecord(parsed)) { return this.fallback('bad-push:parse'); }
    if (env.type === 'ack') {
      const accepted: boolean = getBoolean(parsed, 'accepted') === true;
      const error: string | undefined = getString(parsed, 'error');
      this.lastAck = { seq: env.seq, accepted: accepted, error: error === undefined ? '' : error };
      this.lastCode = 'ack';
      return this.outcome(true, 'ack', false);
    }
    if (env.rev < this.rev) {
      this.dropCount += 1;
      return this.outcome(false, 'stale-rev', false);
    }
    if (env.type === 'tree') { return this.acceptTree(parsed, env); }
    return this.acceptPatch(parsed, env);
  }

  private acceptTree(parsed: Object, env: DesktopCompatEnvelope): DesktopCompatPushOutcome {
    const status: string | undefined = getString(parsed, 'status');
    const remoteReason: string | undefined = getString(parsed, 'fallbackReason');
    if (status !== 'ready') {
      const why: string = 'remote-' + (status !== undefined && status.length > 0 ? status : 'bad') +
        (remoteReason !== undefined && remoteReason.length > 0 ? `:${remoteReason}` : '');
      this.rev = env.rev;
      this.tree = compatFallbackTree(this.surfaceId, env.rev, this.generation, why);
      this.lastCode = 'remote-fallback';
      this.fallbackCount += 1;
      return this.outcome(false, 'remote-fallback', true);
    }
    const rawNodes: Object[] | undefined = getArray(parsed, 'nodes');
    if (rawNodes === undefined) { return this.fallback('bad-push:missing-nodes'); }
    const listItems: Set<string> = new Set<string>();
    const childIds: Set<string> = compatCollectChildIds(rawNodes);
    const nodes: CompatWireNode[] = [];
    for (let i = 0; i < rawNodes.length; i++) {
      const item: Object = rawNodes[i];
      const id: string | undefined = isRecord(item) ? getString(item, 'id') : undefined;
      const mapped: CompatWireNode | undefined =
        compatWireNode(item, id !== undefined && childIds.has(id));
      if (mapped === undefined) { return this.fallback('bad-push:bad-node'); }
      if (this.diagFirstKind.length === 0 && mapped.kind === 'unsupported') {
        const rawKind: string | undefined = isRecord(item) ? getString(item, 'kind') : undefined;
        const why: string | undefined = isRecord(item) ? getString(item, 'reason') : undefined;
        const pid: string | undefined = isRecord(item) ? getString(item, 'parentId') : undefined;
        this.diagFirstKind = compatDiagClip(rawKind === undefined ? 'unknown' : rawKind, 24);
        this.diagFirstReason = compatDiagClip(why === undefined ? '' : why, 48);
        this.diagFirstNodeId = compatDiagClip(id === undefined ? '' : id, 24);
        this.diagFirstParentId = compatDiagClip(pid === undefined ? '' : pid, 24);
      }
      if (getString(item, 'kind') === 'list-item') { listItems.add(mapped.id); }
      nodes.push(mapped);
    }
    const wire: CompatWireTree = {
      v: COMPAT_UI_PROTOCOL_VERSION,
      surfaceId: this.surfaceId,
      seq: env.rev,
      generation: this.generation,
      status: 'ready',
      nodes: nodes
    };
    const result: CompatTreeParseResult = compatParseTree(JSON.stringify(wire));
    this.rev = env.rev;
    if (!result.ok || result.tree.status !== 'ready') {
      this.diagProtocol = compatDiagClip(`${result.code}:${result.reason}`, 64);
      this.tree = result.tree;
      this.lastCode = `protocol:${result.code}`;
      this.fallbackCount += 1;
      return this.outcome(false, this.lastCode, true);
    }
    this.diagProtocol = 'ok';
    this.listItemIds = listItems;
    this.tree = result.tree;
    this.lastCode = 'ok';
    this.pushCount += 1;
    return this.outcome(true, 'ok', true);
  }

  private acceptPatch(parsed: Object, env: DesktopCompatEnvelope): DesktopCompatPushOutcome {
    if (this.tree.status !== 'ready') { return this.fallback('patch-without-base'); }
    const rawUpserts: Object[] | undefined = getArray(parsed, 'upserts');
    const rawRemoved: Object[] | undefined = getArray(parsed, 'removedIds');
    if (rawUpserts === undefined || rawRemoved === undefined) {
      return this.fallback('bad-push:missing-patch');
    }
    const removedIds: string[] = [];
    for (let i = 0; i < rawRemoved.length; i++) {
      const id: Object = rawRemoved[i];
      if (typeof id !== 'string') { return this.fallback('bad-push:bad-removed'); }
      removedIds.push(id);
    }
    // 先排除将被替换或删除的旧边，再按补丁应用后的父子关系映射列表项。
    const replaced: Set<string> = new Set<string>(removedIds);
    for (let i = 0; i < rawUpserts.length; i++) {
      const item: Object = rawUpserts[i];
      const id: string | undefined = isRecord(item) ? getString(item, 'id') : undefined;
      if (id !== undefined) { replaced.add(id); }
    }
    // 无旧列表项且本包无 list-item 时，父子索引不参与列表项映射，跳过两次整树扫描。
    let watchList: boolean = this.listItemIds.size > 0;
    if (!watchList) {
      for (let i = 0; i < rawUpserts.length; i++) {
        if (getString(rawUpserts[i], 'kind') === 'list-item') { watchList = true; break; }
      }
    }
    const parents: Map<string, string> = new Map<string, string>();
    const removed: Set<string> = new Set<string>(removedIds);
    const childIds: Set<string> = watchList ? compatCollectChildIds(rawUpserts) : new Set<string>();
    const upserts: CompatWireNode[] = [];
    const listItems: Set<string> = new Set<string>();
    if (watchList) {
      for (let i = 0; i < this.tree.nodes.length; i++) {
        const parentId: string = this.tree.nodes[i].parentId;
        if (this.listItemIds.size > 0 && removed.size > 0) { parents.set(this.tree.nodes[i].id, parentId); }
        if (parentId.length > 0 && !replaced.has(this.tree.nodes[i].id)) { childIds.add(parentId); }
      }
      // 父项标签未变时宿主只发送子节点。将布局变化也交给协议层校验，保留旧快照。
      for (let i = 0; i < this.tree.nodes.length; i++) {
        const old: CompatNode = this.tree.nodes[i];
        if (!this.listItemIds.has(old.id) || replaced.has(old.id)) { continue; }
        let ancestor: string = old.parentId;
        while (ancestor.length > 0 && !removed.has(ancestor)) {
          ancestor = parents.get(ancestor) ?? '';
        }
        if (ancestor.length > 0) { continue; }
        listItems.add(old.id);
        const kind: string = childIds.has(old.id) ? 'row' : 'text';
        if (old.kind === kind) { continue; }
        const parent: CompatWireNode = { id: old.id, parentId: old.parentId, kind: kind, label: old.label };
        if (old.a11yLabel !== undefined) { parent.a11yLabel = old.a11yLabel; }
        if (old.description !== undefined) { parent.description = old.description; }
        if (old.state !== undefined) { parent.state = old.state; }
        upserts.push(parent);
      }
    }
    for (let i = 0; i < rawUpserts.length; i++) {
      const item: Object = rawUpserts[i];
      const id: string | undefined = isRecord(item) ? getString(item, 'id') : undefined;
      const hasChildren: boolean = watchList && id !== undefined && childIds.has(id);
      const mapped: CompatWireNode | undefined = compatWireNode(item, hasChildren);
      if (mapped === undefined) { return this.fallback('bad-push:bad-node'); }
      if (getString(item, 'kind') === 'list-item') { listItems.add(mapped.id); }
      upserts.push(mapped);
    }
    const wire: CompatWirePatch = {
      v: COMPAT_UI_PROTOCOL_VERSION,
      surfaceId: this.surfaceId,
      seq: env.rev,
      generation: this.generation,
      upserts: upserts,
      removedIds: removedIds
    };
    const patchResult: CompatPatchParseResult = compatParsePatch(JSON.stringify(wire));
    if (!patchResult.ok || patchResult.patch === undefined) {
      this.diagProtocol = compatDiagClip(`${patchResult.code}:${patchResult.reason}`, 64);
      return this.fallback(`patch:${patchResult.code}`);
    }
    const patch: CompatPatch = patchResult.patch;
    const next: CompatTree | undefined = compatApplyPatch(this.tree, patch);
    if (next === undefined) { return this.fallback('patch-apply'); }
    if (next === this.tree || next.seq === this.tree.seq) {
      this.dropCount += 1;
      return this.outcome(false, 'patch-stale', false);
    }
    this.listItemIds = listItems;
    this.tree = next;
    this.rev = env.rev;
    this.lastCode = 'ok';
    this.pushCount += 1;
    return this.outcome(true, 'ok', true);
  }

  private fallback(code: string): DesktopCompatPushOutcome {
    this.tree = compatFallbackTree(this.surfaceId, this.rev, this.generation, code);
    this.lastCode = code;
    this.fallbackCount += 1;
    return this.outcome(false, code, true);
  }

  private outcome(ok: boolean, code: string, changed: boolean): DesktopCompatPushOutcome {
    return { ok: ok, code: code, changed: changed, tree: this.tree, mirrored: this.shouldMirror() };
  }
}
