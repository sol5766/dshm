/**
 * 通用结构化 schema 编辑器（R51-1 / T1）。
 *
 * 设计目标（不绑定任何具体插件）：
 *   - 复用 `SettingsItem.structSchema`（由 appstate `settings/describe` 通用投影）渲染
 *     数组 / 嵌套对象 / 枚举 / 标量字段；未知键只读保留并给出「高级 JSON」逃生口。
 *   - 草稿是纯 JSON 文本，所有变更都走本文件顶部的纯函数（门禁可直接抽取执行）：
 *     初始化校验、路径/schema 解析、类型/范围/步长/模式/枚举校验、数组增删改移复制、
 *     未知键原样保留、只读或不可写时拒绝任何 mutation。
 *   - 保存前做整棵草稿校验；写回走 `SessionHub.shared().writeSetting`（现有 mutate
 *     路径：带 revision、冲突回执、Host 回读刷新）。冲突或外部快照变化时不自动覆盖。
 *   - 不在这里判断/切换插件页面路由；调用方（SettingsPluginFields）只在已可选的原版
 *     插件字段区里把 STRUCT 行交给本编辑器，无法描述形状的字段（如空对象 schema）
 *     自动落回原 JSON 编辑器。
 *
 * 复用 tokens：Fs / Sp / Radius / controlMaterial / desktopFocusBox；所有按钮显式
 * Normal、height、fontSize、borderRadius、focusBox、focusOnTouch(false)、accessibilityText。
 */

import { Fs, Radius, SessionHub, SettingItem, SettingsWriteOutcome, Sp } from 'appstate';
import { getArray, getBoolean, getNumber, getRecord, getString, isRecord, parseJson } from 'connection';
import { controlMaterial } from 'platform';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from '../desktop/DesktopMenuOptions';
import { desktopFocusBox } from '../desktop/DesktopFocus';

// ── R51-STRUCT-PURE-BEGIN ────────────────────────────────────────────────────
// 说明：本区块只包含纯函数/接口（无 ArkUI 依赖），门禁 tools/check-compat-schema-fields-r51.mjs
// 会抽取此区块并在 Node 中直接执行真实实现。

export interface PluginStructChoiceRow {
  value: string;
  label: string;
  raw: string;
  hasRaw: boolean;
  selected: boolean;
}

export interface PluginStructRow {
  key: string;
  /** scalar / object / array / array-item / notice */
  kind: string;
  path: string[];
  pathKey: string;
  depth: number;
  label: string;
  hint: string;
  valueText: string;
  scalarKind: string;
  boolValue: boolean;
  choiceValue: string;
  choices: PluginStructChoiceRow[];
  readOnly: boolean;
  required: boolean;
  index: number;
  count: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  unknownCount: number;
  notice: string;
}

export interface PluginStructEditResult {
  ok: boolean;
  message: string;
  json: string;
}

export interface PluginStructValueResult {
  ok: boolean;
  message: string;
  value?: Object;
}

interface PluginStructPrepared {
  ok: boolean;
  message: string;
  schema?: Object;
  root?: Object;
}

interface PluginStructArrayTarget {
  ok: boolean;
  message: string;
  root?: Object;
  schema?: Object;
  array?: Object[];
  node?: Object;
}

const PLUGIN_STRUCT_MAX_ARRAY = 64;
const PLUGIN_STRUCT_MAX_DEPTH = 8;

function pluginStructFail(message: string): PluginStructEditResult {
  return { ok: false, message: message, json: '' };
}

function pluginStructSuccess(root: Object): PluginStructEditResult {
  const json: string = JSON.stringify(root);
  if (json === undefined) {
    return pluginStructFail('草稿无法序列化为 JSON。');
  }
  return { ok: true, message: '', json: json };
}

function pluginStructPathKey(path: string[]): string {
  return JSON.stringify(path);
}

function pluginStructPathLabel(path: string[]): string {
  return path.length === 0 ? '(root)' : path.join('.');
}

function pluginStructSchemaOf(item: SettingItem): Object | undefined {
  return item.structSchema;
}

/** 取对象 schema 的字段节点（按字段键线性查找；字段上限 64） */
function pluginStructFieldNode(objectNode: Object, key: string): Object | undefined {
  const fields: Object[] = getArray(objectNode, 'fields') ?? [];
  for (let i = 0; i < fields.length; i++) {
    const field: Object = fields[i];
    if (isRecord(field) && getString(field, 'key') === key) {
      return getRecord(field, 'node');
    }
  }
  return undefined;
}

/** 按路径取 schema 节点：object 段按字段键，array 段按数字下标（元素共用 element） */
function pluginStructNodeAt(schema: Object | undefined, path: string[]): Object | undefined {
  let node: Object | undefined = schema;
  for (let i = 0; i < path.length; i++) {
    if (node === undefined || getBoolean(node, 'readOnly') === true) {
      return undefined;
    }
    const kind: string = getString(node, 'kind') ?? '';
    const seg: string = path[i];
    if (kind === 'object') {
      node = pluginStructFieldNode(node, seg);
    } else if (kind === 'array') {
      const index: number = Number(seg);
      if (!Number.isInteger(index) || index < 0) {
        return undefined;
      }
      node = getRecord(node, 'element');
    } else {
      return undefined;
    }
  }
  return node;
}

/** 元素 schema 是否可结构化编辑（空对象/未知/超深循环都不接管） */
function pluginStructElementUsable(node: Object | undefined, depth: number): boolean {
  if (node === undefined || depth > PLUGIN_STRUCT_MAX_DEPTH) {
    return false;
  }
  const kind: string = getString(node, 'kind') ?? '';
  if (kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'enum') {
    return true;
  }
  if (kind === 'object') {
    const fields: Object[] = getArray(node, 'fields') ?? [];
    for (let i = 0; i < fields.length; i++) {
      const field: Object = fields[i];
      if (isRecord(field) && pluginStructElementUsable(getRecord(field, 'node'), depth + 1)) {
        return true;
      }
    }
    return false;
  }
  if (kind === 'array') {
    return pluginStructElementUsable(getRecord(node, 'element'), depth + 1);
  }
  return false;
}

/**
 * 通用 fast-path 判定：schema 是否提供了足以生成结构化编辑器的形状。
 * - object：至少有一个可识别字段（空 dict 的对象——例如上游只用 `{type:'object'}`
 *   表示“任意对象”的字段——一律不判定为可用，保留原 JSON 编辑器）；
 * - array：元素 schema 必须是标量/枚举/有字段的对象/可递归的数组。
 */
function pluginStructSchemaUsable(schema: Object | undefined): boolean {
  if (schema === undefined) {
    return false;
  }
  const kind: string = getString(schema, 'kind') ?? '';
  if (kind === 'object') {
    const fields: Object[] = getArray(schema, 'fields') ?? [];
    for (let i = 0; i < fields.length; i++) {
      const field: Object = fields[i];
      if (isRecord(field) && pluginStructElementUsable(getRecord(field, 'node'), 1)) {
        return true;
      }
    }
    return false;
  }
  if (kind === 'array') {
    return pluginStructElementUsable(getRecord(schema, 'element'), 0);
  }
  return false;
}

/** 只读或 Host 不可写的项拒绝结构化编辑（初始化与所有 mutation 共用同一守卫） */
export function pluginStructEditable(item: SettingItem): boolean {
  if (item.readOnly || !item.hostWritable) {
    return false;
  }
  return pluginStructSchemaUsable(pluginStructSchemaOf(item));
}

/** 字段当前原值是否仍与 schema 形状一致（脏数据保护：原值损坏时不接受任何 mutation） */
function pluginStructRawConsistent(item: SettingItem, schema: Object): boolean {
  const raw: string = (item.rawJson ?? '').trim();
  if (raw.length === 0) {
    return true;
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || parsed === null) {
    return false;
  }
  const kind: string = getString(schema, 'kind') ?? '';
  if (kind === 'array' && !Array.isArray(parsed)) {
    return false;
  }
  if (kind === 'object' && !isRecord(parsed)) {
    return false;
  }
  return true;
}

function pluginStructPrepare(item: SettingItem, draftJson: string): PluginStructPrepared {
  if (item.readOnly || !item.hostWritable) {
    return { ok: false, message: '这一项只读或 Host 不接受写入，已拒绝修改。' };
  }
  const schema: Object | undefined = pluginStructSchemaOf(item);
  if (!pluginStructSchemaUsable(schema)) {
    return { ok: false, message: '这一项没有可用的结构化 schema，已拒绝结构化编辑；请使用 JSON 编辑。' };
  }
  if (schema !== undefined && !pluginStructRawConsistent(item, schema)) {
    return { ok: false, message: '该字段当前值不是合法 JSON 或与 schema 外层类型不符，已拒绝修改；请使用 JSON 编辑修复。' };
  }
  const text: string = draftJson.trim();
  if (text.length === 0) {
    return { ok: false, message: '草稿为空，已拒绝修改。' };
  }
  const parsed: Object | undefined = parseJson(text);
  if (parsed === undefined) {
    return { ok: false, message: '草稿不是合法 JSON，已拒绝修改以保护原值。' };
  }
  if (parsed === null) {
    return { ok: false, message: '草稿为 null，与结构化 schema 不符。' };
  }
  const schemaKind: string = getString(schema as Object, 'kind') ?? '';
  if (schemaKind === 'array' && !Array.isArray(parsed)) {
    return { ok: false, message: '草稿的外层类型应为数组。' };
  }
  if (schemaKind === 'object' && !isRecord(parsed)) {
    return { ok: false, message: '草稿的外层类型应为对象。' };
  }
  return { ok: true, message: '', schema: schema, root: parsed };
}

function pluginStructValueAt(root: Object, path: string[]): Object | undefined {
  let cursor: Object | undefined = root;
  for (let i = 0; i < path.length; i++) {
    if (cursor === undefined) {
      return undefined;
    }
    const seg: string = path[i];
    if (Array.isArray(cursor)) {
      const arr: Object[] = cursor as Object[];
      const index: number = Number(seg);
      if (!Number.isInteger(index) || index < 0 || index >= arr.length) {
        return undefined;
      }
      cursor = arr[index];
    } else if (isRecord(cursor)) {
      const rec: Record<string, Object> = cursor as Record<string, Object>;
      cursor = rec[seg];
    } else {
      return undefined;
    }
  }
  return cursor;
}

/**
 * 按路径写值。只在 schema 已经确认过路径合法之后调用：
 * 中间缺失的对象层按空对象补齐；数组元素必须已存在；未知键绝不触碰。
 */
function pluginStructSetAtPath(root: Object, path: string[], value: Object): boolean {
  if (path.length === 0) {
    return false;
  }
  let cursor: Object = root;
  for (let i = 0; i < path.length - 1; i++) {
    const seg: string = path[i];
    if (Array.isArray(cursor)) {
      const arr: Object[] = cursor as Object[];
      const index: number = Number(seg);
      if (!Number.isInteger(index) || index < 0 || index >= arr.length) {
        return false;
      }
      cursor = arr[index];
    } else if (isRecord(cursor)) {
      const rec: Record<string, Object> = cursor as Record<string, Object>;
      let next: Object | undefined = rec[seg];
      if (next === undefined || next === null) {
        const created: Record<string, Object> = {};
        rec[seg] = created;
        next = created;
      } else if (!Array.isArray(next) && !isRecord(next)) {
        return false;
      }
      cursor = next;
    } else {
      return false;
    }
  }
  const last: string = path[path.length - 1];
  if (Array.isArray(cursor)) {
    const arr: Object[] = cursor as Object[];
    const index: number = Number(last);
    if (!Number.isInteger(index) || index < 0 || index >= arr.length) {
      return false;
    }
    arr[index] = value;
    return true;
  }
  if (isRecord(cursor)) {
    const rec: Record<string, Object> = cursor as Record<string, Object>;
    rec[last] = value;
    return true;
  }
  return false;
}

function pluginStructChoiceLabel(node: Object, value: Object | undefined): string {
  if (value === undefined || value === null) {
    return '';
  }
  const choices: Object[] = getArray(node, 'choices') ?? [];
  for (let i = 0; i < choices.length; i++) {
    const choice: Object = choices[i];
    if (!isRecord(choice)) {
      continue;
    }
    const raw: Object | undefined = (choice as Record<string, Object>)['raw'];
    const text: string = getString(choice, 'value') ?? '';
    const matched: boolean = raw !== undefined ? raw === value : (typeof value === 'string' && (value as string) === text);
    if (matched) {
      const label: string = getString(choice, 'label') ?? '';
      return label.length > 0 ? label : text;
    }
  }
  return typeof value === 'string' ? value as string : (JSON.stringify(value) ?? '');
}

function pluginStructChoiceValueOf(node: Object, value: Object | undefined): string {
  if (value === undefined || value === null) {
    return '';
  }
  const choices: Object[] = getArray(node, 'choices') ?? [];
  for (let i = 0; i < choices.length; i++) {
    const choice: Object = choices[i];
    if (!isRecord(choice)) {
      continue;
    }
    const raw: Object | undefined = (choice as Record<string, Object>)['raw'];
    const text: string = getString(choice, 'value') ?? '';
    const matched: boolean = raw !== undefined ? raw === value : (typeof value === 'string' && (value as string) === text);
    if (matched) {
      return text;
    }
  }
  return '';
}

function pluginStructValueText(node: Object, value: Object | undefined): string {
  const kind: string = getString(node, 'kind') ?? '';
  if (value === undefined || value === null) {
    return '';
  }
  if (kind === 'enum') {
    return pluginStructChoiceLabel(node, value);
  }
  if (kind === 'boolean') {
    return typeof value === 'boolean' ? ((value as boolean) ? 'true' : 'false') : '';
  }
  if (kind === 'number' || kind === 'string') {
    return typeof value === 'number' || typeof value === 'string' ? `${value}` : '';
  }
  const json: string = JSON.stringify(value) ?? '';
  return json.length > 64 ? json.substring(0, 61) + '...' : json;
}

/** 默认值：优先 meta.default（类型相符时），否则按 schema 形状给空值 */
function pluginStructDefaultValue(node: Object): Object | undefined {
  const defaultText: string = getString(node, 'defaultJson') ?? '';
  if (defaultText.length > 0) {
    const parsed: Object | undefined = parseJson(defaultText);
    if (parsed !== undefined && parsed !== null) {
      const err: string = pluginStructValidateNode(node, parsed, '');
      if (err.length === 0) {
        return parsed;
      }
    }
  }
  const kind: string = getString(node, 'kind') ?? '';
  if (kind === 'object') {
    const empty: Record<string, Object> = {};
    return empty;
  }
  if (kind === 'array') {
    const empty: Object[] = [];
    return empty;
  }
  if (kind === 'string') {
    return '';
  }
  if (kind === 'number') {
    return getBoolean(node, 'hasMin') === true ? (getNumber(node, 'minValue') ?? 0) : 0;
  }
  if (kind === 'boolean') {
    return false;
  }
  if (kind === 'enum') {
    const choices: Object[] = getArray(node, 'choices') ?? [];
    if (choices.length === 0 || !isRecord(choices[0])) {
      return undefined;
    }
    const first: Object = choices[0];
    const raw: Object | undefined = (first as Record<string, Object>)['raw'];
    if (raw !== undefined) {
      return raw;
    }
    return getString(first, 'value') ?? '';
  }
  return undefined;
}

function pluginStructLabelOf(node: Object, fallback: string): string {
  const label: string = getString(node, 'label') ?? '';
  if (label.length > 0) {
    return label;
  }
  return fallback.length > 0 ? fallback : '字段';
}

/** 单节点值校验：返回空串表示通过，否则返回可读错误（含字段路径） */
function pluginStructValidateNode(node: Object, value: Object | undefined, pathLabel: string): string {
  const kind: string = getString(node, 'kind') ?? '';
  const label: string = pluginStructLabelOf(node, pathLabel);
  const required: boolean = getBoolean(node, 'required') === true;
  if (value === undefined || value === null) {
    if (required && (kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'enum')) {
      return `「${label}」为必填项，不能为空。`;
    }
    return '';
  }
  if (kind === 'unknown' || kind === '') {
    return '';
  }
  if (kind === 'string') {
    if (typeof value !== 'string') {
      return `「${label}」需要一个字符串。`;
    }
    const text: string = value as string;
    if (required && text.length === 0) {
      return `「${label}」为必填项，不能为空。`;
    }
    const pattern: string = getString(node, 'pattern') ?? '';
    if (pattern.length > 0) {
      try {
        const re: RegExp = new RegExp(pattern);
        if (!re.test(text)) {
          return `「${label}」格式不符合要求（须匹配 ${pattern}）。`;
        }
      } catch (error) {
        // 上游给的正则无法编译时不做本地拒绝，交给 Host 判定
      }
    }
    return '';
  }
  if (kind === 'number') {
    if (typeof value !== 'number') {
      return `「${label}」需要一个数字。`;
    }
    const num: number = value as number;
    if (!Number.isFinite(num)) {
      return `「${label}」不是有效的数字。`;
    }
    if (getBoolean(node, 'hasMin') === true) {
      const min: number = getNumber(node, 'minValue') ?? 0;
      if (num < min) {
        return `「${label}」不能小于 ${min}。`;
      }
    }
    if (getBoolean(node, 'hasMax') === true) {
      const max: number = getNumber(node, 'maxValue') ?? 0;
      if (num > max) {
        return `「${label}」不能大于 ${max}。`;
      }
    }
    const step: number = getNumber(node, 'stepValue') ?? 0;
    if (step > 0 && num % step !== 0) {
      return `「${label}」必须是 ${step} 的整数倍。`;
    }
    return '';
  }
  if (kind === 'boolean') {
    return typeof value === 'boolean' ? '' : `「${label}」需要布尔值。`;
  }
  if (kind === 'enum') {
    const choices: Object[] = getArray(node, 'choices') ?? [];
    for (let i = 0; i < choices.length; i++) {
      const choice: Object = choices[i];
      if (!isRecord(choice)) {
        continue;
      }
      const raw: Object | undefined = (choice as Record<string, Object>)['raw'];
      const text: string = getString(choice, 'value') ?? '';
      if (raw !== undefined) {
        if (raw === value) {
          return '';
        }
      } else if (typeof value === 'string' && (value as string) === text) {
        return '';
      }
    }
    return `「${label}」不在可选值中。`;
  }
  if (kind === 'object') {
    if (!isRecord(value)) {
      return `「${label}」需要一个 JSON 对象。`;
    }
    const rec: Record<string, Object> = value as Record<string, Object>;
    const fields: Object[] = getArray(node, 'fields') ?? [];
    for (let i = 0; i < fields.length; i++) {
      const field: Object = fields[i];
      if (!isRecord(field)) {
        continue;
      }
      const key: string = getString(field, 'key') ?? '';
      const child: Object | undefined = getRecord(field, 'node');
      if (key.length === 0 || child === undefined) {
        continue;
      }
      const present: Object | undefined = rec[key];
      if (present === undefined) {
        if (getBoolean(child, 'required') === true) {
          return `「${pluginStructLabelOf(child, key)}」为必填项，不能为空。`;
        }
        continue;
      }
      const childPath: string = pathLabel.length > 0 ? `${pathLabel}.${key}` : key;
      const err: string = pluginStructValidateNode(child, present, childPath);
      if (err.length > 0) {
        return err;
      }
    }
    return '';
  }
  if (kind === 'array') {
    if (!Array.isArray(value)) {
      return `「${label}」需要一个数组。`;
    }
    const arr: Object[] = value as Object[];
    if (arr.length > PLUGIN_STRUCT_MAX_ARRAY) {
      return `「${label}」最多 ${PLUGIN_STRUCT_MAX_ARRAY} 项。`;
    }
    const element: Object | undefined = getRecord(node, 'element');
    if (element === undefined) {
      return '';
    }
    for (let i = 0; i < arr.length; i++) {
      const itemLabel: string = `${label} · ${i + 1}`;
      const err: string = pluginStructValidateNode(element, arr[i], itemLabel);
      if (err.length > 0) {
        return err;
      }
    }
    return '';
  }
  return '';
}

/** 初始化草稿：只读/无 schema/脏数据（非法 JSON 或外层类型不符）一律拒绝并保留原值 */
function pluginStructInit(item: SettingItem): PluginStructEditResult {
  if (item.readOnly || !item.hostWritable) {
    return pluginStructFail('这一项只读或 Host 不接受写入，无法初始化结构化编辑。');
  }
  const schema: Object | undefined = pluginStructSchemaOf(item);
  if (!pluginStructSchemaUsable(schema)) {
    return pluginStructFail('这一项没有可用的结构化 schema，保留原 JSON 编辑。');
  }
  const raw: string = (item.rawJson ?? '').trim();
  if (raw.length === 0) {
    const empty: Object | undefined = schema === undefined ? undefined : pluginStructDefaultValue(schema);
    if (empty === undefined) {
      return pluginStructFail('无法为这一项生成初始草稿。');
    }
    return pluginStructSuccess(empty);
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined) {
    return pluginStructFail('当前值不是合法 JSON，已停用结构化编辑以保护原值；请使用 JSON 编辑修复。');
  }
  if (parsed === null) {
    return pluginStructFail('当前值为 null，与结构化 schema 不符；请使用 JSON 编辑。');
  }
  const schemaKind: string = schema === undefined ? '' : (getString(schema, 'kind') ?? '');
  if (schemaKind === 'array' && !Array.isArray(parsed)) {
    return pluginStructFail('当前值不是数组，与 schema 不符；已停用结构化编辑以保护原值。');
  }
  if (schemaKind === 'object' && !isRecord(parsed)) {
    return pluginStructFail('当前值不是对象，与 schema 不符；已停用结构化编辑以保护原值。');
  }
  return pluginStructSuccess(parsed);
}

/** 整棵草稿校验（保存前）：编辑合法性 + 类型/必填/范围/步长/模式/枚举/数组上限 */
function pluginStructValidate(item: SettingItem, draftJson: string): PluginStructEditResult {
  const prepared: PluginStructPrepared = pluginStructPrepare(item, draftJson);
  if (!prepared.ok || prepared.schema === undefined || prepared.root === undefined) {
    return pluginStructFail(prepared.message);
  }
  const err: string = pluginStructValidateNode(prepared.schema, prepared.root, '');
  if (err.length > 0) {
    return pluginStructFail(err);
  }
  return pluginStructSuccess(prepared.root);
}

/** 文本 → 标量值（仅用于 string/number/enum；boolean 由 Toggle 直接传值） */
function pluginStructConvertScalar(node: Object, text: string): PluginStructValueResult {
  if (getBoolean(node, 'readOnly') === true) {
    return { ok: false, message: '该字段只读，已拒绝修改。' };
  }
  const kind: string = getString(node, 'kind') ?? '';
  const label: string = pluginStructLabelOf(node, '');
  if (kind === 'string') {
    const err: string = pluginStructValidateNode(node, text, '');
    if (err.length > 0) {
      return { ok: false, message: err };
    }
    return { ok: true, message: '', value: text };
  }
  if (kind === 'number') {
    const trimmed: string = text.trim();
    if (trimmed.length === 0) {
      return { ok: false, message: `「${label}」需要一个数字。` };
    }
    const num: number = Number(trimmed);
    if (!Number.isFinite(num)) {
      return { ok: false, message: `「${label}」需要一个数字。` };
    }
    const err: string = pluginStructValidateNode(node, num, '');
    if (err.length > 0) {
      return { ok: false, message: err };
    }
    return { ok: true, message: '', value: num };
  }
  if (kind === 'boolean') {
    const lowered: string = text.trim().toLowerCase();
    if (lowered === 'true') {
      return { ok: true, message: '', value: true };
    }
    if (lowered === 'false') {
      return { ok: true, message: '', value: false };
    }
    return { ok: false, message: `「${label}」只能是 true 或 false。` };
  }
  if (kind === 'enum') {
    const choices: Object[] = getArray(node, 'choices') ?? [];
    for (let i = 0; i < choices.length; i++) {
      const choice: Object = choices[i];
      if (!isRecord(choice)) {
        continue;
      }
      const valueText: string = getString(choice, 'value') ?? '';
      const choiceLabel: string = getString(choice, 'label') ?? '';
      if (text === valueText || (choiceLabel.length > 0 && text === choiceLabel)) {
        const raw: Object | undefined = (choice as Record<string, Object>)['raw'];
        return { ok: true, message: '', value: raw !== undefined ? raw : valueText };
      }
    }
    return { ok: false, message: `「${label}」不在可选值中。` };
  }
  if (kind === 'object' || kind === 'array') {
    return { ok: false, message: '该字段不是标量，已拒绝按标量修改。' };
  }
  return { ok: false, message: '该字段类型不支持结构化修改，请使用 JSON 编辑。' };
}

/** 缺失的中间对象层可以按 schema 补齐；缺失的数组层不允许凭空创建（保持形状正确） */
function pluginStructCanCreatePath(schema: Object, root: Object, path: string[]): boolean {
  for (let i = 1; i < path.length; i++) {
    const prefix: string[] = path.slice(0, i);
    const current: Object | undefined = pluginStructValueAt(root, prefix);
    if (current === null) { return false; }
    if (current === undefined) {
      const node: Object | undefined = pluginStructNodeAt(schema, prefix);
      if (node === undefined || getString(node, 'kind') !== 'object') {
        return false;
      }
    }
  }
  return true;
}

/** 写回标量（文本入口：string/number/enum） */
function pluginStructSetScalarText(item: SettingItem, draftJson: string, path: string[], text: string): PluginStructEditResult {
  const prepared: PluginStructPrepared = pluginStructPrepare(item, draftJson);
  if (!prepared.ok || prepared.schema === undefined || prepared.root === undefined) {
    return pluginStructFail(prepared.message);
  }
  if (path.length === 0) {
    return pluginStructFail('根节点不是标量字段，已拒绝修改。');
  }
  const node: Object | undefined = pluginStructNodeAt(prepared.schema, path);
  if (node === undefined) {
    return pluginStructFail('路径不在 schema 中，已拒绝修改。');
  }
  if (getBoolean(node, 'readOnly') === true) {
    return pluginStructFail('该字段只读，已拒绝修改。');
  }
  const converted: PluginStructValueResult = pluginStructConvertScalar(node, text);
  if (!converted.ok || converted.value === undefined) {
    return pluginStructFail(converted.message.length > 0 ? converted.message : '值无效，已拒绝修改。');
  }
  if (!pluginStructCanCreatePath(prepared.schema, prepared.root, path)) {
    return pluginStructFail('目标路径的中间层不存在或不是可补齐的对象，已拒绝修改。');
  }
  if (!pluginStructSetAtPath(prepared.root, path, converted.value)) {
    return pluginStructFail('写入草稿失败：目标路径不可达。');
  }
  return pluginStructSuccess(prepared.root);
}

/** 写回已类型化的值（Toggle 布尔 / 枚举菜单原始值） */
function pluginStructSetValue(item: SettingItem, draftJson: string, path: string[], value: Object): PluginStructEditResult {
  const prepared: PluginStructPrepared = pluginStructPrepare(item, draftJson);
  if (!prepared.ok || prepared.schema === undefined || prepared.root === undefined) {
    return pluginStructFail(prepared.message);
  }
  if (path.length === 0) {
    return pluginStructFail('根节点只能由数组操作修改。');
  }
  const node: Object | undefined = pluginStructNodeAt(prepared.schema, path);
  if (node === undefined) {
    return pluginStructFail('路径不在 schema 中，已拒绝修改。');
  }
  if (getBoolean(node, 'readOnly') === true) {
    return pluginStructFail('该字段只读，已拒绝修改。');
  }
  const kind: string = getString(node, 'kind') ?? '';
  if (kind !== 'boolean' && kind !== 'enum' && kind !== 'string' && kind !== 'number') {
    return pluginStructFail('该字段不是标量，已拒绝修改。');
  }
  const err: string = pluginStructValidateNode(node, value, pluginStructPathLabel(path));
  if (err.length > 0) {
    return pluginStructFail(err);
  }
  if (!pluginStructCanCreatePath(prepared.schema, prepared.root, path)) {
    return pluginStructFail('目标路径的中间层不存在或不是可补齐的对象，已拒绝修改。');
  }
  if (!pluginStructSetAtPath(prepared.root, path, value)) {
    return pluginStructFail('写入草稿失败：目标路径不可达。');
  }
  return pluginStructSuccess(prepared.root);
}

function pluginStructArrayAt(root: Object, path: string[]): Object[] | undefined {
  const value: Object | undefined = path.length === 0 ? root : pluginStructValueAt(root, path);
  if (value === undefined || !Array.isArray(value)) {
    return undefined;
  }
  return value as Object[];
}

function pluginStructArrayTarget(item: SettingItem, draftJson: string, path: string[],
  createMissing: boolean = false): PluginStructArrayTarget {
  const prepared: PluginStructPrepared = pluginStructPrepare(item, draftJson);
  if (!prepared.ok || prepared.schema === undefined || prepared.root === undefined) {
    return { ok: false, message: prepared.message };
  }
  const node: Object | undefined = pluginStructNodeAt(prepared.schema, path);
  if (node === undefined || getString(node, 'kind') !== 'array') {
    return { ok: false, message: '目标路径不是 schema 中的数组，已拒绝修改。' };
  }
  if (getBoolean(node, 'readOnly') === true) {
    return { ok: false, message: '该数组只读，已拒绝修改。' };
  }
  // 仅在首次添加时补齐 schema 已声明的对象字段。不得替换 null、错误类型或越界元素。
  if (createMissing && path.length > 0 && pluginStructValueAt(prepared.root, path) === undefined &&
    pluginStructCanCreatePath(prepared.schema, prepared.root, path)) {
    const parent: Object | undefined = pluginStructNodeAt(prepared.schema, path.slice(0, -1));
    if (parent !== undefined && getString(parent, 'kind') === 'object') {
      const empty: Object[] = [];
      if (!pluginStructSetAtPath(prepared.root, path, empty)) {
        return { ok: false, message: '无法初始化该数组，原值已保留。' };
      }
    }
  }
  const array: Object[] | undefined = pluginStructArrayAt(prepared.root, path);
  if (array === undefined) {
    return { ok: false, message: '目标路径当前不是数组，已拒绝修改。' };
  }
  return { ok: true, message: '', root: prepared.root, schema: prepared.schema, array: array, node: node };
}

/** 数组末尾添加一项（默认值来自元素 schema；空对象元素随后由必填校验兜底） */
function pluginStructArrayAdd(item: SettingItem, draftJson: string, path: string[]): PluginStructEditResult {
  const target = pluginStructArrayTarget(item, draftJson, path, true);
  if (!target.ok || target.root === undefined || target.array === undefined || target.node === undefined) {
    return pluginStructFail(target.message);
  }
  const array: Object[] = target.array;
  if (array.length >= PLUGIN_STRUCT_MAX_ARRAY) {
    return pluginStructFail(`数组最多 ${PLUGIN_STRUCT_MAX_ARRAY} 项，已拒绝继续添加。`);
  }
  const element: Object | undefined = getRecord(target.node, 'element');
  if (element === undefined) {
    return pluginStructFail('数组元素缺少 schema，已拒绝添加。');
  }
  const created: Object | undefined = pluginStructDefaultValue(element);
  if (created === undefined) {
    return pluginStructFail('无法为数组元素生成默认值，已拒绝添加。');
  }
  array.push(created);
  return pluginStructSuccess(target.root);
}

function pluginStructArrayRemove(item: SettingItem, draftJson: string, path: string[], index: number): PluginStructEditResult {
  const target = pluginStructArrayTarget(item, draftJson, path);
  if (!target.ok || target.root === undefined || target.array === undefined) {
    return pluginStructFail(target.message);
  }
  const array: Object[] = target.array;
  if (!Number.isInteger(index) || index < 0 || index >= array.length) {
    return pluginStructFail('数组下标越界，已拒绝删除。');
  }
  array.splice(index, 1);
  return pluginStructSuccess(target.root);
}

function pluginStructArrayMove(item: SettingItem, draftJson: string, path: string[], index: number, delta: number): PluginStructEditResult {
  const target = pluginStructArrayTarget(item, draftJson, path);
  if (!target.ok || target.root === undefined || target.array === undefined) {
    return pluginStructFail(target.message);
  }
  const array: Object[] = target.array;
  if (!Number.isInteger(index) || index < 0 || index >= array.length) {
    return pluginStructFail('数组下标越界，已拒绝移动。');
  }
  const next: number = index + delta;
  if (delta !== 1 && delta !== -1) {
    return pluginStructFail('移动方向无效，已拒绝移动。');
  }
  if (next < 0 || next >= array.length) {
    return pluginStructFail('已到达数组边界，无法继续移动。');
  }
  const moved: Object = array[index];
  array[index] = array[next];
  array[next] = moved;
  return pluginStructSuccess(target.root);
}

function pluginStructArrayDuplicate(item: SettingItem, draftJson: string, path: string[], index: number): PluginStructEditResult {
  const target = pluginStructArrayTarget(item, draftJson, path);
  if (!target.ok || target.root === undefined || target.array === undefined) {
    return pluginStructFail(target.message);
  }
  const array: Object[] = target.array;
  if (!Number.isInteger(index) || index < 0 || index >= array.length) {
    return pluginStructFail('数组下标越界，已拒绝复制。');
  }
  if (array.length >= PLUGIN_STRUCT_MAX_ARRAY) {
    return pluginStructFail(`数组最多 ${PLUGIN_STRUCT_MAX_ARRAY} 项，已拒绝复制。`);
  }
  const encoded: string = JSON.stringify(array[index]) ?? '';
  if (encoded.length === 0) {
    return pluginStructFail('无法克隆数组元素，已拒绝复制。');
  }
  const cloned: Object | undefined = parseJson(encoded);
  if (cloned === undefined) {
    return pluginStructFail('无法克隆数组元素，已拒绝复制。');
  }
  array.splice(index + 1, 0, cloned);
  return pluginStructSuccess(target.root);
}

function pluginStructNewRow(kind: string, path: string[], depth: number, label: string, hint: string): PluginStructRow {
  return {
    key: `${kind}:${pluginStructPathKey(path)}`,
    kind: kind,
    path: path,
    pathKey: pluginStructPathKey(path),
    depth: depth,
    label: label,
    hint: hint,
    valueText: '',
    scalarKind: '',
    boolValue: false,
    choiceValue: '',
    choices: [],
    readOnly: false,
    required: false,
    index: -1,
    count: 0,
    canMoveUp: false,
    canMoveDown: false,
    unknownCount: 0,
    notice: ''
  };
}

function pluginStructScalarRow(node: Object, value: Object | undefined, path: string[],
  depth: number, label: string, hint: string): PluginStructRow {
  const row: PluginStructRow = pluginStructNewRow('scalar', path, depth, label, hint);
  row.scalarKind = getString(node, 'kind') ?? '';
  row.readOnly = getBoolean(node, 'readOnly') === true || row.scalarKind === 'unknown' || row.scalarKind === '';
  row.required = getBoolean(node, 'required') === true;
  row.boolValue = value === true;
  row.valueText = pluginStructValueText(node, value);
  row.choiceValue = pluginStructChoiceValueOf(node, value);
  const choices: Object[] = getArray(node, 'choices') ?? [];
  for (let i = 0; i < choices.length; i++) {
    const choice: Object = choices[i];
    if (!isRecord(choice)) {
      continue;
    }
    const text: string = getString(choice, 'value') ?? '';
    const choiceLabel: string = getString(choice, 'label') ?? '';
    const raw: Object | undefined = (choice as Record<string, Object>)['raw'];
    let selected: boolean = false;
    if (raw !== undefined) {
      selected = value !== undefined && value !== null && raw === value;
    } else {
      selected = typeof value === 'string' && (value as string) === text;
    }
    const rowChoice: PluginStructChoiceRow = {
      value: text,
      label: choiceLabel.length > 0 ? choiceLabel : text,
      raw: raw === undefined ? '' : (JSON.stringify(raw) ?? ''),
      hasRaw: raw !== undefined,
      selected: selected
    };
    row.choices.push(rowChoice);
  }
  return row;
}

function pluginStructAppendArray(rows: PluginStructRow[], node: Object, value: Object | undefined,
  path: string[], depth: number, arrayLabel: string): void {
  if (depth > PLUGIN_STRUCT_MAX_DEPTH) {
    return;
  }
  const arr: Object[] = Array.isArray(value) ? value as Object[] : [];
  const element: Object | undefined = getRecord(node, 'element');
  if (element === undefined) {
    return;
  }
  const elementKind: string = getString(element, 'kind') ?? '';
  const elementLabel: string = getString(element, 'label') ?? '';
  const elementHint: string = getString(element, 'hint') ?? '';
  for (let i = 0; i < arr.length; i++) {
    const itemPath: string[] = path.concat([`${i}`]);
    const ordinal: string = `${i + 1}`;
    // 所有数组元素都需要独立的移动、复制、删除入口；元素本身仍沿用完整路径。
    const actions: PluginStructRow = pluginStructNewRow('array-item', itemPath, depth, ordinal, '');
    actions.index = i;
    actions.count = arr.length;
    actions.readOnly = getBoolean(node, 'readOnly') === true || getBoolean(element, 'readOnly') === true;
    actions.canMoveUp = !actions.readOnly && i > 0;
    actions.canMoveDown = !actions.readOnly && i < arr.length - 1;
    actions.label = `${arrayLabel.length > 0 ? arrayLabel : '项'} ${ordinal}`;
    rows.push(actions);
    if (elementKind === 'object') {
      pluginStructAppendObject(rows, element, arr[i], itemPath, depth + 1);
    } else if (elementKind === 'array') {
      const itemRow: PluginStructRow = pluginStructNewRow('array', itemPath, depth, ordinal, elementHint);
      itemRow.label = `${arrayLabel.length > 0 ? arrayLabel : '项'} ${ordinal}`;
      itemRow.count = Array.isArray(arr[i]) ? (arr[i] as Object[]).length : 0;
      itemRow.readOnly = getBoolean(element, 'readOnly') === true;
      rows.push(itemRow);
      pluginStructAppendArray(rows, element, arr[i], itemPath, depth + 1, itemRow.label);
    } else {
      const scalarLabel: string = `${arrayLabel.length > 0 ? arrayLabel : (elementLabel.length > 0 ? elementLabel : '项')} ${ordinal}`;
      rows.push(pluginStructScalarRow(element, arr[i], itemPath, depth, scalarLabel, elementHint));
    }
  }
}

function pluginStructAppendObject(rows: PluginStructRow[], node: Object, value: Object | undefined,
  path: string[], depth: number): void {
  if (depth > PLUGIN_STRUCT_MAX_DEPTH) {
    return;
  }
  const rec: Record<string, Object> = (value !== undefined && value !== null && isRecord(value))
    ? value as Record<string, Object> : {};
  const fields: Object[] = getArray(node, 'fields') ?? [];
  const known: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field: Object = fields[i];
    if (!isRecord(field)) {
      continue;
    }
    const key: string = getString(field, 'key') ?? '';
    const child: Object | undefined = getRecord(field, 'node');
    if (key.length === 0 || child === undefined) {
      continue;
    }
    known.push(key);
    const childPath: string[] = path.concat([key]);
    const childKind: string = getString(child, 'kind') ?? '';
    const childLabel: string = pluginStructLabelOf(child, key);
    const childHint: string = getString(child, 'hint') ?? '';
    const childValue: Object | undefined = rec[key];
    if (childKind === 'object') {
      const header: PluginStructRow = pluginStructNewRow('object', childPath, depth, childLabel, childHint);
      header.readOnly = getBoolean(child, 'readOnly') === true;
      rows.push(header);
      pluginStructAppendObject(rows, child, childValue, childPath, depth + 1);
    } else if (childKind === 'array') {
      const header: PluginStructRow = pluginStructNewRow('array', childPath, depth, childLabel, childHint);
      header.count = Array.isArray(childValue) ? (childValue as Object[]).length : 0;
      header.readOnly = getBoolean(child, 'readOnly') === true;
      rows.push(header);
      pluginStructAppendArray(rows, child, childValue, childPath, depth + 1, childLabel);
    } else {
      rows.push(pluginStructScalarRow(child, childValue, childPath, depth, childLabel, childHint));
    }
  }
  let unknown: number = 0;
  const keys: string[] = Object.keys(rec);
  for (let i = 0; i < keys.length; i++) {
    const key: string = keys[i];
    if (rec[key] === undefined) {
      continue;
    }
    let isKnown: boolean = false;
    for (let k = 0; k < known.length; k++) {
      if (known[k] === key) {
        isKnown = true;
        break;
      }
    }
    if (!isKnown) {
      unknown++;
    }
  }
  if (unknown > 0) {
    const notice: PluginStructRow = pluginStructNewRow('notice', path, depth, '', '');
    notice.unknownCount = unknown;
    notice.notice = `${unknown} 个未在 schema 中声明的键将原样保留。`;
    rows.push(notice);
  }
}

/** 把草稿投影成扁平可渲染行（不递归组件；每行带稳定 key 与路径） */
function pluginStructEditorRows(item: SettingItem, draftJson: string): PluginStructRow[] {
  const rows: PluginStructRow[] = [];
  const schema: Object | undefined = pluginStructSchemaOf(item);
  if (schema === undefined || !pluginStructSchemaUsable(schema)) {
    return rows;
  }
  const text: string = draftJson.trim();
  if (text.length === 0) {
    return rows;
  }
  const root: Object | undefined = parseJson(text);
  if (root === undefined || root === null) {
    return rows;
  }
  const kind: string = getString(schema, 'kind') ?? '';
  if (kind === 'object') {
    if (!isRecord(root)) {
      return rows;
    }
    pluginStructAppendObject(rows, schema, root, [], 0);
    return rows;
  }
  if (kind === 'array') {
    if (!Array.isArray(root)) {
      return rows;
    }
    const header: PluginStructRow = pluginStructNewRow('array', [], 0, '', getString(schema, 'hint') ?? '');
    header.count = (root as Object[]).length;
    header.readOnly = getBoolean(schema, 'readOnly') === true;
    rows.push(header);
    pluginStructAppendArray(rows, schema, root, [], 1, '');
    return rows;
  }
  return rows;
}

/** 当前 Host 原值的规范紧凑形式（无值/脏数据返回空串）；用于外部快照变化检测 */
function pluginStructCanonicalRaw(item: SettingItem): string {
  const raw: string = (item.rawJson ?? '').trim();
  if (raw.length === 0) {
    return '';
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined) {
    return '';
  }
  return JSON.stringify(parsed) ?? '';
}
// ── R51-STRUCT-PURE-END ──────────────────────────────────────────────────────

/**
 * 结构化字段编辑器视图：头部 + 嵌套/数组行 + 底部操作（放弃/高级 JSON/保存）。
 * 所有 mutation 都由纯函数校验后才落到草稿；保存前整棵校验并走 writeSetting。
 */
@Component
export struct PluginStructEditor {
  @Prop @Watch('onItemChanged') item: SettingItem;
  onBack: () => void = () => {};
  onAdvancedJson: (item: SettingItem) => void = () => {};
  @State private draftJson: string = '';
  @State private baselineJson: string = '';
  @State private rows: PluginStructRow[] = [];
  @State private loadError: string = '';
  @State private errorText: string = '';
  @State private noteText: string = '';
  @State private busy: boolean = false;
  @State private externalChanged: boolean = false;
  @State private savedOnce: boolean = false;
  @State private editingPathKey: string = '';
  @State private editingText: string = '';
  private active: boolean = false;
  private openedKey: string = '';
  private opSeq: number = 0;
  private rowsRevision: number = 0;

  // ForEach 只按路径复用会保留上次编辑的值和按钮闭包。版本号仅在重建时变化，键不含草稿内容。
  private rebuildRows(): void {
    this.rowsRevision++;
    this.rows = pluginStructEditorRows(this.item, this.draftJson);
  }

  aboutToAppear(): void {
    this.active = true;
    this.openedKey = this.item.key;
    this.loadFromItem();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.opSeq++;
  }

  /** Host 快照变化：干净时跟随；脏草稿遇到外部变化时停写并要求显式重新加载 */
  onItemChanged(): void {
    if (!this.active) {
      return;
    }
    if (this.item.key !== this.openedKey) {
      this.openedKey = this.item.key;
      this.loadFromItem();
      return;
    }
    if (!pluginStructEditable(this.item)) {
      this.loadFromItem();
      return;
    }
    const canonical: string = pluginStructCanonicalRaw(this.item);
    if (canonical === this.baselineJson) {
      return;
    }
    if (!this.isDirty()) {
      this.loadFromItem();
      return;
    }
    this.externalChanged = true;
  }

  private isDirty(): boolean {
    return this.draftJson.length > 0 && this.draftJson !== this.baselineJson;
  }

  private canEdit(): boolean {
    return this.loadError.length === 0 && pluginStructEditable(this.item) && !this.busy && !this.externalChanged;
  }

  private loadFromItem(): void {
    this.opSeq++;
    this.busy = false;
    this.editingPathKey = '';
    this.editingText = '';
    this.externalChanged = false;
    const init: PluginStructEditResult = pluginStructInit(this.item);
    if (!init.ok) {
      this.loadError = init.message;
      this.draftJson = '';
      this.baselineJson = '';
      this.rows = [];
      return;
    }
    this.loadError = '';
    this.errorText = '';
    this.savedOnce = false;
    this.draftJson = init.json;
    this.baselineJson = init.json;
    this.rebuildRows();
  }

  private applyResult(res: PluginStructEditResult): void {
    if (!res.ok) {
      this.errorText = res.message;
      return;
    }
    this.draftJson = res.json;
    this.rebuildRows();
    this.errorText = '';
    this.noteText = '';
    this.editingPathKey = '';
    this.editingText = '';
  }

  private discardDraft(): void {
    if (this.baselineJson.length === 0) {
      this.loadFromItem();
      return;
    }
    this.draftJson = this.baselineJson;
    this.rebuildRows();
    this.errorText = '';
    this.noteText = '';
    this.editingPathKey = '';
    this.editingText = '';
  }

  private beginEdit(row: PluginStructRow): void {
    if (!this.canEdit() || row.readOnly) {
      return;
    }
    this.editingPathKey = row.pathKey;
    this.editingText = row.valueText;
    this.errorText = '';
  }

  private commitEdit(row: PluginStructRow): void {
    if (!this.canEdit()) {
      return;
    }
    const res: PluginStructEditResult = pluginStructSetScalarText(this.item, this.draftJson, row.path, this.editingText);
    this.applyResult(res);
  }

  private enumMenu(row: PluginStructRow): DesktopSettingsChoiceItem[] {
    return row.choices.map((choice: PluginStructChoiceRow): DesktopSettingsChoiceItem => ({
      key: `desktopPluginStructChoice-${row.pathKey}-${choice.value}`,
      label: choice.label,
      selected: choice.selected,
      enabled: this.canEdit() && !row.readOnly && !choice.selected,
      action: (): void => {
        if (!this.canEdit() || row.readOnly || choice.selected) {
          return;
        }
        let value: Object = choice.value;
        if (choice.hasRaw) {
          const parsed: Object | undefined = parseJson(choice.raw);
          if (parsed !== undefined && parsed !== null) {
            value = parsed;
          }
        }
        const res: PluginStructEditResult = pluginStructSetValue(this.item, this.draftJson, row.path, value);
        this.applyResult(res);
      }
    }));
  }

  private async saveDraft(): Promise<void> {
    if (this.busy) {
      return;
    }
    if (this.externalChanged) {
      this.errorText = 'Host 上的值已更新；为避免覆盖，请先重新加载。';
      return;
    }
    const valid: PluginStructEditResult = pluginStructValidate(this.item, this.draftJson);
    if (!valid.ok) {
      this.errorText = valid.message;
      return;
    }
    const value: Object | undefined = parseJson(valid.json);
    if (value === undefined || value === null) {
      this.errorText = '草稿无法转换为可写回的值。';
      return;
    }
    const seq: number = ++this.opSeq;
    const key: string = this.item.key;
    this.busy = true;
    this.errorText = '';
    this.noteText = '';
    const result = await SessionHub.shared().writeSetting(key, value);
    if (!this.active || seq !== this.opSeq) {
      return;
    }
    this.busy = false;
    if (result.outcome === SettingsWriteOutcome.OK) {
      this.noteText = result.message;
      this.baselineJson = this.draftJson;
      this.externalChanged = false;
      this.savedOnce = true;
      this.editingPathKey = '';
      this.editingText = '';
      return;
    }
    if (result.outcome === SettingsWriteOutcome.CONFLICT) {
      this.errorText = result.message;
      this.externalChanged = true;
      return;
    }
    this.errorText = result.message;
  }

  @Builder
  private Header() {
    Row({ space: Sp.S }) {
      Button($r('app.string.desktop_timeline_back'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(36)
        .fontSize(Fs.SECONDARY)
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor($r('app.color.composer_selector_fill'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(!this.busy)
        .accessibilityText($r('app.string.desktop_timeline_back'))
        .key('desktopPluginStructBack')
        .onClick(() => {
          if (!this.busy) {
            this.onBack();
          }
        })
      Text($r('app.string.desktop_settings_struct_edit_title', this.item.label))
        .fontSize(Fs.SECONDARY)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('sys.color.font_primary'))
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Button('高级 JSON', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(36)
        .fontSize(Fs.CAPTION)
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor($r('app.color.composer_selector_fill'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(!this.busy)
        .accessibilityText('高级 JSON')
        .key('desktopPluginStructAdvanced')
        .onClick(() => {
          if (!this.busy) {
            this.onAdvancedJson(this.item);
          }
        })
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  private RowActions(row: PluginStructRow) {
    Row({ space: 6 }) {
      if (row.kind === 'array') {
        Button($r('app.string.settings_provider_add'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32)
          .fontSize(Fs.CAPTION)
          .borderRadius(Radius.S)
          .backgroundColor($r('app.color.composer_selector_fill'))
          .fontColor($r('sys.color.font_primary'))
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .enabled(this.canEdit() && !row.readOnly)
          .accessibilityText($r('app.string.settings_provider_add'))
          .key(`desktopPluginStructAdd-${row.pathKey}`)
          .onClick(() => {
            if (!this.canEdit() || row.readOnly) {
              return;
            }
            this.applyResult(pluginStructArrayAdd(this.item, this.draftJson, row.path));
          })
      }
      if (row.kind === 'array-item' && !row.readOnly) {
        Button('↑', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32)
          .fontSize(Fs.CAPTION)
          .borderRadius(Radius.S)
          .backgroundColor($r('app.color.composer_selector_fill'))
          .fontColor($r('sys.color.font_primary'))
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .enabled(this.canEdit() && row.canMoveUp)
          .accessibilityText('上移')
          .key(`desktopPluginStructUp-${row.pathKey}`)
          .onClick(() => {
            if (!this.canEdit() || !row.canMoveUp) {
              return;
            }
            this.applyResult(pluginStructArrayMove(this.item, this.draftJson, row.path.slice(0, -1), row.index, -1));
          })
        Button('↓', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32)
          .fontSize(Fs.CAPTION)
          .borderRadius(Radius.S)
          .backgroundColor($r('app.color.composer_selector_fill'))
          .fontColor($r('sys.color.font_primary'))
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .enabled(this.canEdit() && row.canMoveDown)
          .accessibilityText('下移')
          .key(`desktopPluginStructDown-${row.pathKey}`)
          .onClick(() => {
            if (!this.canEdit() || !row.canMoveDown) {
              return;
            }
            this.applyResult(pluginStructArrayMove(this.item, this.draftJson, row.path.slice(0, -1), row.index, 1));
          })
        Button($r('app.string.desktop_settings_presets_copy'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32)
          .fontSize(Fs.CAPTION)
          .borderRadius(Radius.S)
          .backgroundColor($r('app.color.composer_selector_fill'))
          .fontColor($r('sys.color.font_primary'))
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .enabled(this.canEdit())
          .accessibilityText($r('app.string.desktop_settings_presets_copy'))
          .key(`desktopPluginStructCopy-${row.pathKey}`)
          .onClick(() => {
            if (!this.canEdit()) {
              return;
            }
            this.applyResult(pluginStructArrayDuplicate(this.item, this.draftJson, row.path.slice(0, -1), row.index));
          })
        Button($r('app.string.action_delete'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32)
          .fontSize(Fs.CAPTION)
          .borderRadius(Radius.S)
          .backgroundColor($r('app.color.composer_selector_fill'))
          .fontColor($r('sys.color.font_primary'))
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .enabled(this.canEdit())
          .accessibilityText($r('app.string.action_delete'))
          .key(`desktopPluginStructRemove-${row.pathKey}`)
          .onClick(() => {
            if (!this.canEdit()) {
              return;
            }
            this.applyResult(pluginStructArrayRemove(this.item, this.draftJson, row.path.slice(0, -1), row.index));
          })
      }
    }
  }

  @Builder
  private AcceptEditButton(row: PluginStructRow) {
    Button($r('app.string.settings_provider_save'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .height(34)
      .fontSize(Fs.CAPTION)
      .borderRadius(Radius.S)
      .backgroundColor($r('app.color.composer_selector_fill'))
      .fontColor($r('sys.color.font_primary'))
      .focusBox(desktopFocusBox())
      .focusOnTouch(false)
      .enabled(this.canEdit())
      .accessibilityText($r('app.string.settings_provider_save'))
      .key(`desktopPluginStructScalarSave-${row.pathKey}`)
      .onClick(() => {
        this.commitEdit(row);
      })
    Button($r('app.string.desktop_settings_struct_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .height(34)
      .fontSize(Fs.CAPTION)
      .borderRadius(Radius.S)
      .backgroundColor($r('app.color.composer_selector_fill'))
      .fontColor($r('sys.color.font_primary'))
      .focusBox(desktopFocusBox())
      .focusOnTouch(false)
      .enabled(!this.busy)
      .accessibilityText($r('app.string.desktop_settings_struct_cancel'))
      .key(`desktopPluginStructScalarCancel-${row.pathKey}`)
      .onClick(() => {
        this.editingPathKey = '';
        this.editingText = '';
      })
  }

  @Builder
  private ScalarControl(row: PluginStructRow) {
    if (this.editingPathKey === row.pathKey && (row.scalarKind === 'string' || row.scalarKind === 'number')) {
      Row({ space: 6 }) {
        TextInput({ text: this.editingText, placeholder: row.scalarKind === 'number' ? '0' : '' })
          .height(34)
          .fontSize(Fs.COMPACT)
          .borderRadius(Radius.M)
          .backgroundColor($r('app.color.desktop_surface_layer3'))
          .fontColor($r('sys.color.font_primary'))
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
          .padding({ left: 10, right: 10 })
          .layoutWeight(1)
          .enabled(this.canEdit())
          .accessibilityText(row.label)
          .key(`desktopPluginStructInput-${row.pathKey}`)
          .onChange((value: string) => {
            this.editingText = value;
          })
        this.AcceptEditButton(row)
      }
      .width('100%')
    } else if (row.scalarKind === 'boolean') {
      Toggle({ type: ToggleType.Switch, isOn: row.boolValue })
        .systemMaterial(controlMaterial())
        .enabled(this.canEdit() && !row.readOnly)
        .accessibilityText(row.label)
        .accessibilityDescription(row.boolValue ? 'true' : 'false')
        .key(`desktopPluginStructToggle-${row.pathKey}`)
        .onChange((isOn: boolean) => {
          if (!this.canEdit() || row.readOnly || isOn === row.boolValue) {
            return;
          }
          this.applyResult(pluginStructSetValue(this.item, this.draftJson, row.path, isOn));
        })
    } else if (row.scalarKind === 'enum') {
      Button(row.valueText.length > 0 ? row.valueText : $r('app.string.settings_not_set'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ maxWidth: 220 })
        .height(34)
        .fontSize(Fs.CAPTION)
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor($r('app.color.desktop_surface_layer3'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(this.canEdit() && !row.readOnly && row.choices.length > 0)
        .accessibilityText(row.label)
        .accessibilityDescription(row.valueText)
        .key(`desktopPluginStructEnum-${row.pathKey}`)
        .bindMenu(desktopSettingsChoiceMenu(this.enumMenu(row)), desktopMenuOptions(Placement.BottomLeft))
    } else {
      Button(row.valueText.length > 0 ? row.valueText : $r('app.string.settings_not_set'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ maxWidth: 220 })
        .height(34)
        .fontSize(Fs.CAPTION)
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor($r('app.color.desktop_surface_layer3'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(this.canEdit() && !row.readOnly)
        .accessibilityText(row.label)
        .accessibilityDescription(row.valueText)
        .key(`desktopPluginStructEdit-${row.pathKey}`)
        .onClick(() => {
          this.beginEdit(row);
        })
    }
  }

  @Builder
  private Footer() {
    Row({ space: Sp.S }) {
      Button($r('app.string.desktop_timeline_discard'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .layoutWeight(1)
        .height(36)
        .fontSize(Fs.SECONDARY)
        .borderRadius(Radius.M)
        .backgroundColor($r('app.color.composer_selector_fill'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(!this.busy && (this.isDirty() || this.savedOnce))
        .accessibilityText($r('app.string.desktop_timeline_discard'))
        .key('desktopPluginStructDiscard')
        .onClick(() => {
          if (this.busy) {
            return;
          }
          this.discardDraft();
          this.savedOnce = false;
        })
      Button(this.busy ? $r('app.string.desktop_timeline_saving') : $r('app.string.settings_provider_save'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .layoutWeight(1)
        .height(36)
        .fontSize(Fs.SECONDARY)
        .borderRadius(Radius.M)
        .backgroundColor($r('app.color.composer_selector_fill'))
        .fontColor($r('sys.color.font_primary'))
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .enabled(this.canEdit() && (this.isDirty() || this.savedOnce))
        .accessibilityText($r('app.string.settings_provider_save'))
        .key('desktopPluginStructSave')
        .onClick(() => {
          this.saveDraft();
        })
    }
    .width('100%')
  }

  build() {
    Column({ space: Sp.S }) {
      this.Header()
      if (this.loadError.length > 0) {
        Text(this.loadError)
          .width('100%')
          .fontSize(Fs.SECONDARY)
          .lineHeight(22) // token-exempt: WebUI 正文 14/22，行高与字号成对
          .fontColor($r('sys.color.font_secondary'))
      } else {
        if (this.externalChanged) {
          Row({ space: Sp.S }) {
            Text('Host 上的值已更新；当前草稿未保存，保存已暂停以避免覆盖。')
              .layoutWeight(1)
              .fontSize(Fs.CAPTION)
              .lineHeight(18) // token-exempt: WebUI 外部变更提示 12/18，行高与字号成对
              .fontColor($r('sys.color.font_secondary'))
            Button($r('app.string.desktop_common_refresh'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .height(32)
              .fontSize(Fs.CAPTION)
              .borderRadius(Radius.S)
              .backgroundColor($r('app.color.composer_selector_fill'))
              .fontColor($r('sys.color.font_primary'))
              .focusBox(desktopFocusBox())
              .focusOnTouch(false)
              .enabled(!this.busy)
              .accessibilityText($r('app.string.desktop_common_refresh'))
              .key('desktopPluginStructReload')
              .onClick(() => {
                if (!this.busy) {
                  this.loadFromItem();
                }
              })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        }
        if (this.rows.length === 0) {
          Text($r('app.string.desktop_plugin_fields_empty'))
            .width('100%')
            .fontSize(Fs.SECONDARY)
            .fontColor($r('sys.color.font_tertiary'))
        } else {
          ForEach(this.rows, (row: PluginStructRow) => {
            if (row.kind === 'notice') {
              Text(row.notice)
                .width('100%')
                .fontSize(Fs.CAPTION)
                .lineHeight(18) // token-exempt: WebUI 节点说明 12/18，行高与字号成对
                .fontColor($r('sys.color.font_tertiary'))
                .padding({ left: 8 + row.depth * 12, top: 2, bottom: 2 })
                .key(row.key)
            } else if (row.kind === 'object' || row.kind === 'array' || row.kind === 'array-item') {
              Row({ space: Sp.S }) {
                Column({ space: 2 }) {
                  Text(row.label.length > 0 ? row.label : row.notice)
                    .fontSize(Fs.CAPTION)
                    .fontWeight(FontWeight.Medium)
                    .fontColor($r('sys.color.font_primary'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  if (row.hint.length > 0) {
                    Text(row.hint)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                this.RowActions(row)
              }
              .width('100%')
              .padding({ left: 4 + row.depth * 12, top: 6, bottom: 6 })
              .alignItems(VerticalAlign.Center)
              .key(row.key)
            } else {
              Row({ space: Sp.S }) {
                Column({ space: 2 }) {
                  Text(row.label)
                    .fontSize(Fs.SECONDARY)
                    .fontColor($r('sys.color.font_primary'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  if (row.hint.length > 0) {
                    Text(row.hint)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  if (row.required && row.valueText.length === 0) {
                    Text($r('app.string.settings_hint_required'))
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                  }
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                this.ScalarControl(row)
              }
              .width('100%')
              .padding({ left: 4 + row.depth * 12, top: 6, bottom: 6 })
              .alignItems(VerticalAlign.Center)
              .key(row.key)
            }
          }, (row: PluginStructRow) => row.key + ':' + this.rowsRevision)
        }
        if (this.errorText.length > 0) {
          Text(this.errorText)
            .width('100%')
            .fontSize(Fs.CAPTION)
            .lineHeight(18) // token-exempt: WebUI 校验错误 12/18，行高与字号成对
            .fontColor($r('sys.color.font_secondary'))
        }
        if (this.noteText.length > 0) {
          Text(this.noteText)
            .width('100%')
            .fontSize(Fs.CAPTION)
            .lineHeight(18) // token-exempt: WebUI 提示 12/18，行高与字号成对
            .fontColor($r('sys.color.font_tertiary'))
        }
        this.Footer()
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.L })
  }
}