/**
 * 原生实时语言目录的纯模型。
 *
 * 入参来自两类只读来源（R55-1）：
 * - lite 原生 HTTP route：宿主直接返回 `LocaleSnapshot` 形状 `{state, revision, active, title, locales}`；
 * - 回退的 WebUI 探针：`runJavaScript` 返回值（可能被再次序列化成「双引号转义」的 JSON 字符串，按层剥壳）。
 * 两路都检查同一组不变量：只做「校验 + 投影」，不持有任何运行时状态：
 * - 任一字段非法都整体返回 undefined，绝不返回半成品目录；
 * - options / locales 顺序与正式 id 原样保留；
 * - 判等忽略 revision，只比 active/title/options，避免等价发布反复触发 UI。
 */

import { getArray, getNumber, getString, parseJson } from 'connection';
import { DESKTOP_LOCALE_LABEL_BUDGET, DESKTOP_LOCALE_MAX_OPTIONS } from './DesktopLocaleProviderScript';

/** 单条语言选项：id 为正式 BCP 47 标签，fallback 仅根语言 en 可缺省 */
export interface DesktopLocaleOption {
  id: string;
  label: string;
  fallback?: string;
}

/** 一份可直接交给 UI 的语言目录快照 */
export interface DesktopLocaleCatalog {
  revision: number;
  active: string;
  title: string;
  options: DesktopLocaleOption[];
}

const FALLBACK_LOCALE: string = 'en';
const MAX_TITLE_LENGTH: number = 80;
const MAX_TAG_LENGTH: number = 35;
const MAX_UNWRAP_DEPTH: number = 3;

/**
 * BCP 47 的保守子集：主语言 2-8 位字母，后续子标签 1-8 位字母或数字。
 * 覆盖 zh、en、zh-Hans、qaa、sr-Latn-RS 等真实标签，同时拒绝空段、
 * 下划线、空白与超长子标签。ArkTS 禁止正则字面量，故用 new RegExp。
 */
const LOCALE_TAG_PATTERN: RegExp = new RegExp('^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$');

function isLocaleTag(value: string): boolean {
  if (value.length === 0 || value.length > MAX_TAG_LENGTH) {
    return false;
  }
  return LOCALE_TAG_PATTERN.test(value);
}

function boundText(value: string, maxLength: number): string | undefined {
  const trimmed: string = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    return undefined;
  }
  return trimmed;
}

/**
 * 把 runJavaScript 的返回值剥到 JSON 对象。
 *
 * 最多剥三层，防止 `"\"{...}\""` 这类双重转义漏网；任何一层解析失败都返回
 * undefined，不会把上一次的中间结果当作目录。
 */
function unwrapJson(text: string): Object | undefined {
  const trimmed: string = text.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  let parsed: Object | undefined = parseJson(trimmed);
  let depth: number = 0;
  while (typeof parsed === 'string' && depth < MAX_UNWRAP_DEPTH) {
    parsed = parseJson(parsed);
    depth = depth + 1;
  }
  if (parsed === undefined || parsed === null) {
    return undefined;
  }
  return parsed;
}

/**
 * 从 start 起沿 fallback 链向上，遇到卸载留下的缺口时，按 WebUI 回退到 en。
 * en 自身即终点，不再读取它的 fallback，避免根节点自引用被误判成环。
 */
function resolvesToFallbackLocale(start: string, byId: Map<string, DesktopLocaleOption>,
  limit: number): boolean {
  let cursor: string = start;
  const seen: Set<string> = new Set<string>();
  for (let step: number = 0; step < limit; step++) {
    if (cursor === FALLBACK_LOCALE) {
      // 链条到达 en 还不够，目录里必须真的注册了 en 这个根条目。
      return byId.has(FALLBACK_LOCALE);
    }
    if (seen.has(cursor)) {
      return false;
    }
    seen.add(cursor);
    const option: DesktopLocaleOption | undefined = byId.get(cursor);
    // WebUI keeps the dependent option after its fallback plugin unloads.
    if (option === undefined) {
      return byId.has(FALLBACK_LOCALE);
    }
    const fallback: string | undefined = option.fallback;
    if (fallback === undefined) {
      return false;
    }
    cursor = fallback.trim().toLowerCase();
  }
  return false;
}

function readOption(item: Object, remainingLabelBudget: number): DesktopLocaleOption | undefined {
  const rawId: string | undefined = getString(item, 'id');
  if (rawId === undefined) {
    return undefined;
  }
  const id: string = rawId.trim();
  if (!isLocaleTag(id)) {
    return undefined;
  }
  const rawLabel: string | undefined = getString(item, 'label');
  if (rawLabel === undefined || rawLabel.length > remainingLabelBudget || rawLabel.trim().length === 0) {
    return undefined;
  }
  const rawFallback: string | undefined = getString(item, 'fallback');
  if (rawFallback === undefined) {
    if (id.trim().toLowerCase() !== FALLBACK_LOCALE) {
      return undefined;
    }
    const rootOption: DesktopLocaleOption = { id: id, label: rawLabel };
    return rootOption;
  }
  const fallback: string = rawFallback.trim();
  if (!isLocaleTag(fallback)) {
    return undefined;
  }
  if (id.trim().toLowerCase() === FALLBACK_LOCALE && fallback.toLowerCase() !== FALLBACK_LOCALE) {
    return undefined;
  }
  const option: DesktopLocaleOption = { id: id, label: rawLabel, fallback: fallback };
  return option;
}

/**
 * 解析实时语言目录。
 *
 * 返回 undefined 的典型情形：空串、非法 JSON、revision 非有限整数、active 不在
 * options 内、id 重复（大小写不敏感）、id/title 或目录标签总量越界、fallback 成环、
 * 以及非 en 条目无法归到 en。调用方据此安全回落到页面内既有 fallback。
 */
export function parseDesktopLocaleCatalog(result: string): DesktopLocaleCatalog | undefined {
  const root: Object | undefined = unwrapJson(result);
  if (root === undefined) {
    return undefined;
  }
  const revision: number | undefined = getNumber(root, 'revision');
  if (revision === undefined || !Number.isFinite(revision) || revision < 0 || !Number.isInteger(revision)) {
    return undefined;
  }
  const rawActive: string | undefined = getString(root, 'active');
  if (rawActive === undefined) {
    return undefined;
  }
  const active: string = rawActive.trim();
  if (!isLocaleTag(active)) {
    return undefined;
  }
  const rawTitle: string | undefined = getString(root, 'title');
  if (rawTitle === undefined) {
    return undefined;
  }
  const title: string | undefined = boundText(rawTitle, MAX_TITLE_LENGTH);
  if (title === undefined) {
    return undefined;
  }
  // 页面探针输出 `options`，宿主只读 route 输出真实 LocaleSnapshot 的 `locales`（R55-1）。
  const rows: Object[] | undefined = getArray(root, 'locales') ?? getArray(root, 'options');
  if (rows === undefined || rows.length === 0 || rows.length > DESKTOP_LOCALE_MAX_OPTIONS) {
    return undefined;
  }

  const options: DesktopLocaleOption[] = [];
  const byId: Map<string, DesktopLocaleOption> = new Map<string, DesktopLocaleOption>();
  let remainingLabelBudget: number = DESKTOP_LOCALE_LABEL_BUDGET;
  for (let index: number = 0; index < rows.length; index++) {
    const option: DesktopLocaleOption | undefined = readOption(rows[index], remainingLabelBudget);
    if (option === undefined) {
      return undefined;
    }
    remainingLabelBudget -= option.label.length;
    const key: string = option.id.toLowerCase();
    if (byId.has(key)) {
      return undefined;
    }
    byId.set(key, option);
    options.push(option);
  }

  for (let index: number = 0; index < options.length; index++) {
    const option: DesktopLocaleOption = options[index];
    const key: string = option.id.toLowerCase();
    if (key === FALLBACK_LOCALE) {
      continue;
    }
    if (option.fallback === undefined) {
      return undefined;
    }
    if (!resolvesToFallbackLocale(key, byId, options.length + 1)) {
      return undefined;
    }
  }

  const activeOption: DesktopLocaleOption | undefined = byId.get(active.toLowerCase());
  if (activeOption === undefined) {
    return undefined;
  }
  const catalog: DesktopLocaleCatalog = {
    revision: revision,
    active: activeOption.id,
    title: title,
    options: options
  };
  return catalog;
}

/**
 * 目录内容判等：忽略 revision，比较 active/title/options（含顺序与 fallback）。
 *
 * 之所以忽略 revision：本机已实测同一内容连续发布 65 次、revision 一路增长，
 * 只有内容变化才应触发 UI 重建；相同 revision 的 Host 切换由调用者归属防护处理。
 */
export function sameDesktopLocaleCatalog(left: DesktopLocaleCatalog | undefined,
  right: DesktopLocaleCatalog | undefined): boolean {
  if (left === right) {
    return true;
  }
  if (left === undefined || right === undefined) {
    return false;
  }
  if (left.active !== right.active || left.title !== right.title) {
    return false;
  }
  if (left.options.length !== right.options.length) {
    return false;
  }
  for (let index: number = 0; index < left.options.length; index++) {
    const a: DesktopLocaleOption = left.options[index];
    const b: DesktopLocaleOption = right.options[index];
    if (a.id !== b.id || a.label !== b.label || a.fallback !== b.fallback) {
      return false;
    }
  }
  return true;
}
