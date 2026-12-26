#!/usr/bin/env node
/**
 * 「原生插件页」与随包 WebUI 插件页的两条一致性门禁（离线：不编译、不装应用、不碰真机）。
 *
 * 来源：C:/Users/ncsb1/dshm-plugin-parity-review-20261205.md 的 D1 / D2。
 *
 *   D1 英文界面插件操作状态硬编码中文
 *      · `DesktopPluginsPane.mutate()` 的「等待 / 完成 / 重启生效」和版本空态必须走
 *        `desktop_plugin_maintenance_*` / `desktop_plugin_versions_none_installable` 资源；
 *      · 插件页 / 安装器 / 安装对话框 / 宿主兜底解析器的字符串字面量不得再出现 CJK（注释不算）；
 *      · 安装兜底改为稳定码，由对话框解析成 `desktop_plugin_install_*` 文案；Host 的真实
 *        message / reason 仍排在兜底之前。
 *      · `desktopHostProblem` 的静默兜底（!ok 无 message、failed / overridden / cancelled 无
 *        message）只对插件链注入本地化解析器；Host 的 message / code 永远优先，其余调用点保持
 *        单参、默认中文行为不变。解析器在资源不可用时也返回非空失败文案，`desktopHostProblem`
 *        再对空结果兜底，保证静默失败永远不会被 `problem || done` 误显示为成功。门禁会用真实
 *        函数体回放这些分支。
 *
 *   D2 实验性标签永不显示
 *      · 宿主 `readPluginMeta` 只返回 title / description / icon，`meta.beta` 永远缺省；
 *        WebUI 的 `packageText` 用 `EXPERIMENTAL_BUNDLES.has(pkg.name)` 判定。
 *      · 原生集合必须与 bundled core 的 `@deepseek-ai/dsh-official-bundles/src/plugin-manager.ts`
 *        双向逐名相等，且 `pluginRows` 的 beta 只由该集合（且仅 bundle 行）决定。
 *
 *   D3 插件页名单与隐藏 / 排序对齐
 *      · `HIDDEN_BUNDLES` 必须与上游双向逐名相等（多了会藏插件，少了会漏出内部包）；
 *      · `EXTENSION_BUNDLES` / `MORE_BUNDLES` 必须与上游逐名且逐项同序（决定主列表置顶与 More 末位顺序）；
 *      · 上游 `DESKTOP_ONLY_BUNDLES` 只在非桌面渲染器隐藏，原生即桌面渲染器，因此不得被原生隐藏；
 *      · `desktopPluginList` 仍需按 `EXTENSION_BUNDLES` 优先于 `MORE_BUNDLES` 去重（上游 optionalBundleRank 语义）。
 *
 * 资源语言齐全按目录动态判定：`base` + 所有语言限定目录（如 en_US）都必须有键且非空，
 * 非 base 的值不得含 CJK（防「补了键但没翻」）。
 *
 * 退出码：0 通过；1 判红；3 缺少核心树，无法核对上游集合（SKIP / UNVERIFIED）。
 * `--self-test` 用变异臂逐条验证上述不变量都能判红。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE_FILE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';

const FILES = {
  listModel: 'entry/src/main/ets/desktop/DesktopPluginListModel.ets',
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  install: 'entry/src/main/ets/desktop/DesktopPluginInstall.ets',
  maintenance: 'entry/src/main/ets/desktop/DesktopPluginMaintenance.ets',
  dialog: 'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets',
  hostActions: 'entry/src/main/ets/desktop/DesktopHostActions.ets',
  hostText: 'entry/src/main/ets/desktop/DesktopPluginHostText.ets',
};
/** 只扫插件 UI 文案；hostActions / maintenance 保留既有非插件中文，不在此列。 */
const CJK_FILES = ['pane', 'install', 'dialog', 'hostText', 'listModel'];
const DESKTOP_DIR = 'entry/src/main/ets/desktop';
const RESOURCES_ROOT = 'entry/src/main/resources';
const LANGUAGE_DIR = /^(base|[a-z]{2}(_[A-Z]{2})?)$/;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

/** 宿主静默失败时 `desktopHostProblem` 交给插件页解析的 4 个键。 */
const HOST_KEYS = {
  DESKTOP_HOST_PROBLEM_REQUEST_FAILED: 'request-failed',
  DESKTOP_HOST_PROBLEM_APPLICATION_FAILED: 'application-failed',
  DESKTOP_HOST_PROBLEM_OVERRIDDEN: 'overridden',
  DESKTOP_HOST_PROBLEM_CANCELLED: 'cancelled',
};
const HOST_KEY_RESOURCE = {
  DESKTOP_HOST_PROBLEM_REQUEST_FAILED: 'desktop_plugin_host_request_failed',
  DESKTOP_HOST_PROBLEM_APPLICATION_FAILED: 'desktop_plugin_host_application_failed',
  DESKTOP_HOST_PROBLEM_OVERRIDDEN: 'desktop_plugin_host_overridden',
  DESKTOP_HOST_PROBLEM_CANCELLED: 'desktop_plugin_host_cancelled',
};
const HOST_PROBLEM_SIGNATURE =
  'export function desktopHostProblem(result: RpcResult, text?: DesktopHostProblemText): string {';
const HOST_DETAIL_SIGNATURE = 'export function desktopHostProblemDetail(result: RpcResult): DesktopHostProblemDetail {';
const PLUGIN_PROBLEM_SIGNATURE = 'export function desktopPluginHostProblem(result: RpcResult): DesktopPluginProblem {';
const PLUGIN_RESOURCE_SIGNATURE = 'export function desktopPluginHostResource(kind: string): Resource | undefined {';

/** 插件页必须从资源取的键（D1），含安装兜底与宿主静默兜底。 */
const REQUIRED_RESOURCES = [
  'desktop_plugin_maintenance_waiting',
  'desktop_plugin_maintenance_done',
  'desktop_plugin_maintenance_restart',
  'desktop_plugin_versions_none_installable',
  'desktop_plugin_list_experimental_tag',
  'desktop_plugin_install_host_unrecognized',
  'desktop_plugin_install_result_unretained',
  'desktop_plugin_install_cancel_unconfirmed',
  'desktop_plugin_install_result_unconfirmed',
  'desktop_plugin_host_request_failed',
  'desktop_plugin_host_application_failed',
  'desktop_plugin_host_overridden',
  'desktop_plugin_host_cancelled',
];

/** 安装器的稳定兜底码（常量名 -> 字面量），与对话框里的解析一一对应。 */
const PROBLEM_CODES = {
  DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED: 'host-unrecognized-plugin',
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED: 'install-result-unretained',
  DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED: 'cancel-unconfirmed',
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED: 'install-result-unconfirmed',
};

const PROBLEM_RESOURCE = {
  DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED: 'desktop_plugin_install_host_unrecognized',
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED: 'desktop_plugin_install_result_unretained',
  DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED: 'desktop_plugin_install_cancel_unconfirmed',
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED: 'desktop_plugin_install_result_unconfirmed',
};

function normalize(source) {
  return source.replace(/\s+/g, ' ');
}

/** 从 `{` 起花括号配平（跳过字符串与注释），返回结束下标。 */
function spanEnd(source, openAt) {
  let depth = 0;
  let quote = '';
  let lineComment = false;
  let blockComment = false;
  let escaped = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote !== '') {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

function methodBody(source, signature) {
  const signatureAt = source.indexOf(signature);
  const openAt = signatureAt < 0 ? -1 : source.indexOf('{', signatureAt + signature.length);
  if (openAt < 0) return '';
  const end = spanEnd(source, openAt);
  return end < 0 ? '' : source.slice(openAt + 1, end - 1);
}

/** 收集字符串字面量（跳过注释），供 CJK 扫描使用。 */
function stringLiterals(source) {
  const literals = [];
  let line = 1;
  for (let i = 0; i < source.length;) {
    const char = source[i];
    const next = source[i + 1];
    if (char === '\n') { line += 1; i += 1; continue; }
    if (char === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    if (char === '\'' || char === '"' || char === '`') {
      const quote = char;
      const startLine = line;
      let value = '';
      i += 1;
      while (i < source.length) {
        const inner = source[i];
        if (inner === '\\') { value += source[i] + (source[i + 1] ?? ''); i += 2; continue; }
        if (inner === quote) break;
        if (inner === '\n') line += 1;
        value += inner;
        i += 1;
      }
      literals.push({ line: startLine, value });
      i += 1;
      continue;
    }
    i += 1;
  }
  return literals;
}

function cjkLiterals(source) {
  return stringLiterals(source).filter((entry) => CJK.test(entry.value));
}

function coreManagerPath() {
  const recipePath = join(ROOT, 'hostcore', 'core-recipe.json');
  if (!existsSync(recipePath)) return undefined;
  const recipe = JSON.parse(readFileSync(recipePath, 'utf8'));
  const version = typeof recipe.coreVersion === 'string' ? recipe.coreVersion : '';
  if (version.length === 0) return undefined;
  const path = join(ROOT, 'dist', 'core', 'work', `dsh-core-${version}`, 'node_modules', '@deepseek-ai',
    'dsh-official-bundles', 'src', 'plugin-manager.ts');
  return existsSync(path) ? path : undefined;
}

function coreExperimental(source) {
  const match = source.match(/export const EXPERIMENTAL_BUNDLES[^=]*=\s*new Set(?:<string>)?\(\[([\s\S]*?)\]\)/);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

function nativeExperimental(source) {
  const match = source.match(/const EXPERIMENTAL_BUNDLES\s*=\s*new Set<string>\(\[([\s\S]*?)\]\);/);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

function coreSetNames(source, name) {
  const pattern = new RegExp(`export const ${name}[^=]*=\\s*new Set(?:<string>)?\\(\\[([\\s\\S]*?)\\]\\)`);
  const match = source.match(pattern);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

function coreArrayNames(source, name) {
  const pattern = new RegExp(`export const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\]`);
  const match = source.match(pattern);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

function nativeSetNames(source, name) {
  const pattern = new RegExp(`const ${name}\\s*=\\s*new Set<string>\\(\\[([\\s\\S]*?)\\]\\);`);
  const match = source.match(pattern);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

function nativeArrayNames(source, name) {
  const pattern = new RegExp(`const ${name}(?::\\s*string\\[\\])?\\s*=\\s*\\[([\\s\\S]*?)\\];`);
  const match = source.match(pattern);
  if (match === null) return undefined;
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

/** 按语言限定目录动态收集全部字符串资源，并记录同语言内重名 / 坏 JSON。 */
function readResources() {
  const root = join(ROOT, RESOURCES_ROOT);
  const locales = readdirSync(root).filter((name) => LANGUAGE_DIR.test(name)).sort();
  const entries = {};
  const duplicates = {};
  for (const locale of locales) {
    const map = new Map();
    const duplicate = [];
    const dir = join(root, locale, 'element');
    if (existsSync(dir)) {
      for (const file of readdirSync(dir).filter((name) => name.endsWith('.json')).sort()) {
        let parsed;
        try {
          parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
        } catch (error) {
          duplicate.push(`${file}: ${error.message}`);
          continue;
        }
        const list = Array.isArray(parsed?.string) ? parsed.string : [];
        for (const item of list) {
          if (typeof item?.name !== 'string') continue;
          if (map.has(item.name)) { duplicate.push(`${item.name}（${file} 重名）`); }
          map.set(item.name, typeof item.value === 'string' ? item.value : '');
        }
      }
    }
    entries[locale] = map;
    duplicates[locale] = duplicate;
  }
  return { locales, entries, duplicates };
}

function readAll() {
  const texts = {};
  for (const [key, relative] of Object.entries(FILES)) {
    texts[key] = readFileSync(join(ROOT, relative), 'utf8');
  }
  const corePath = coreManagerPath();
  if (corePath === undefined) return undefined;
  const pluginPaths = new Set(Object.values(FILES));
  const others = {};
  const etsRoot = 'entry/src/main/ets';
  for (const relative of readdirSync(join(ROOT, etsRoot), { recursive: true })) {
    if (typeof relative !== 'string' || !relative.endsWith('.ets')) continue;
    const path = `${etsRoot}/${relative.replace(/\\/g, '/')}`;
    if (pluginPaths.has(path)) continue;
    const source = readFileSync(join(ROOT, path), 'utf8');
    if (source.includes('desktopHostProblem(')) others[path] = source;
  }
  return { texts, core: readFileSync(corePath, 'utf8'), resources: readResources(), others,
    workspace: readFileSync(join(ROOT, WORKSPACE_FILE), 'utf8') };
}

/** 取 `name(` 调用点的实参列表（跳过 function 声明本身）。 */
function callSites(source, name) {
  const sites = [];
  const needle = `${name}(`;
  let at = source.indexOf(needle);
  while (at >= 0) {
    const before = source.slice(Math.max(0, at - 40), at);
    if (!/function\s+$/.test(before)) sites.push(splitArgs(source, at + needle.length - 1));
    at = source.indexOf(needle, at + needle.length);
  }
  return sites;
}

function splitArgs(source, openAt) {
  const args = [];
  let depth = 0;
  let quote = '';
  let escaped = false;
  let start = openAt + 1;
  for (let i = openAt + 1; i < source.length; i += 1) {
    const char = source[i];
    if (quote !== '') {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '(' || char === '[' || char === '{') depth += 1;
    else if (char === ')' || char === ']' || char === '}') {
      if (depth === 0) {
        const last = source.slice(start, i).trim();
        if (last.length > 0) args.push(last);
        return args;
      }
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      args.push(source.slice(start, i).trim());
      start = i + 1;
    }
  }
  return args;
}

/** 用真实函数体回放 `desktopHostProblemDetail` 与 `desktopHostProblem`（body 原样执行）。 */
function hostProblemHarness(source) {
  if (!normalize(source).includes(HOST_PROBLEM_SIGNATURE) ||
    !normalize(source).includes(HOST_DETAIL_SIGNATURE)) return undefined;
  const detailBody = methodBody(source, 'export function desktopHostProblemDetail(');
  const body = methodBody(source, 'export function desktopHostProblem(');
  if (body.length === 0 || detailBody.length === 0) return undefined;
  const keys = Object.keys(HOST_KEYS);
  const isRecord = (value) => value !== null && value !== undefined &&
    typeof value === 'object' && !Array.isArray(value);
  const getString = (value, key) => {
    const field = isRecord(value) ? value[key] : undefined;
    return typeof field === 'string' ? field : undefined;
  };
  const getRecord = (value, key) => {
    const field = isRecord(value) ? value[key] : undefined;
    return isRecord(field) ? field : undefined;
  };
  const rStub = (name) => ({ id: name });
  const actionTextStub = (key, fallback) => fallback;
  const detail = new Function('getString', 'getRecord', '$r', 'desktopHostActionText', ...keys,
    `return function desktopHostProblemDetail(result) {${detailBody}};`)(
    getString, getRecord, rStub, actionTextStub, ...Object.values(HOST_KEYS));
  const build = new Function('getString', 'getRecord', 'desktopHostProblemDetail', '$r', 'desktopHostActionText', ...keys,
    `return function desktopHostProblem(result, text) {${body}};`);
  const problem = build(getString, getRecord, detail, rStub, actionTextStub, ...Object.values(HOST_KEYS));
  return { detail, problem };
}

/** 回放真实的 `desktopPluginHostResource` 与 `desktopPluginHostProblem`。 */
function pluginHostHarness(hostSource, textSource) {
  if (!normalize(textSource).includes(PLUGIN_PROBLEM_SIGNATURE) ||
    !normalize(textSource).includes(PLUGIN_RESOURCE_SIGNATURE)) return undefined;
  const detailBody = methodBody(hostSource, 'export function desktopHostProblemDetail(');
  const resourceBody = methodBody(textSource, 'export function desktopPluginHostResource(');
  const problemBody = methodBody(textSource, 'export function desktopPluginHostProblem(');
  if (detailBody.length === 0 || resourceBody.length === 0 || problemBody.length === 0) return undefined;
  const keys = Object.keys(HOST_KEYS);
  const isRecord = (value) => value !== null && value !== undefined &&
    typeof value === 'object' && !Array.isArray(value);
  const getString = (value, key) => {
    const field = isRecord(value) ? value[key] : undefined;
    return typeof field === 'string' ? field : undefined;
  };
  const getRecord = (value, key) => {
    const field = isRecord(value) ? value[key] : undefined;
    return isRecord(field) ? field : undefined;
  };
  const rStub = (name) => ({ id: name });
  const actionTextStub = (key, fallback) => fallback;
  const detail = new Function('getString', 'getRecord', '$r', 'desktopHostActionText', ...keys,
    `return function desktopHostProblemDetail(result) {${detailBody}};`)(
    getString, getRecord, rStub, actionTextStub, ...Object.values(HOST_KEYS));
  const resource = new Function('$r', ...keys,
    `return function desktopPluginHostResource(kind) {${resourceBody}};`)(
    (name) => ({ id: name }), ...Object.values(HOST_KEYS));
  const problem = new Function('desktopHostProblemDetail', 'desktopPluginHostResource',
    `return function desktopPluginHostProblem(result) {${problemBody}};`)(detail, resource);
  return { detail, resource, problem };
}

/** ArkUI 渲染语义：字符串原样显示，Resource 按当前界面语言取资源值。 */
function renderResource(value, locale, resources) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined || typeof value !== 'object') return '';
  const id = typeof value.id === 'string' ? value.id : '';
  const prefix = 'app.string.';
  const key = id.startsWith(prefix) ? id.slice(prefix.length) : '';
  const entries = resources.entries[locale];
  return entries === undefined ? '' : (entries.get(key) ?? '');
}

function hostProblemFailures(hostProblem) {  const failures = [];
  let count = 0;
  const check = (label, actual, expected) => {
    count += 1;
    if (actual !== expected) {
      failures.push(`真实方法回放「${label}」期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
    }
  };
  const plugin = (key) => `plugin:${key}`;
  check('宿主 error.message 优先', hostProblem({ ok: false, error: { message: 'EACCES: host said no' } }, plugin),
    'EACCES: host said no');
  check('失败且无 message 用插件文案', hostProblem({ ok: false, error: {} }, plugin), 'plugin:request-failed');
  check('失败且无 error 用插件文案', hostProblem({ ok: false }, plugin), 'plugin:request-failed');
  check('非插件默认兜底（请求失败）', hostProblem({ ok: false }), 'The host request failed');
  check('failed 无 message 用插件文案',
    hostProblem({ ok: true, value: { 'application': 'failed', 'error': {} } }, plugin), 'plugin:application-failed');
  check('failed 宿主 message 优先',
    hostProblem({ ok: true, value: { 'application': 'failed', 'error': { 'message': 'boom' } } }, plugin), 'boom');
  check('failed 宿主 code 优先',
    hostProblem({ ok: true, value: { 'application': 'failed', 'error': { 'code': 'E_CODE' } } }, plugin), 'E_CODE');
  check('overridden 无 message 用插件文案',
    hostProblem({ ok: true, value: { 'application': 'overridden' } }, plugin), 'plugin:overridden');
  check('cancelled 无 message 用插件文案',
    hostProblem({ ok: true, value: { 'application': 'cancelled' } }, plugin), 'plugin:cancelled');
  check('非插件默认兜底（覆盖）', hostProblem({ ok: true, value: { 'application': 'overridden' } }),
    'A higher-priority configuration overrode this change');
  check('非插件默认兜底（取消）', hostProblem({ ok: true, value: { 'application': 'cancelled' } }),
    'The operation was cancelled');
  check('非插件默认兜底（应用失败）', hostProblem({ ok: true, value: { 'application': 'failed' } }),
    'The host could not apply the change');
  check('无 application 保持空串', hostProblem({ ok: true, value: {} }, plugin), '');
  check('日程冲突仍走共享兜底（非插件）',
    hostProblem({ ok: true, value: { 'code': 'schedule_conflict' } }, plugin),
    'The task was modified in another window. Refresh and try again.');
  check('解析器空串时仍给出非空兜底（绝不误显示成功）', hostProblem({ ok: false }, () => ''), 'The host request failed');
  return { failures, count };
}

function webRouteProblems(source) {
  const problems = [];
  const pane = normalize(source);
  const webActionCalls = (pane.match(/this\.WebCompatibilityAction\(\)/g) ?? []).length;
  if (webActionCalls !== 3) {
    problems.push(`「在 WebUI 打开」应固定在列表 / 更多 / 包详情三处，实际 ${webActionCalls} 处`);
  }
  if (!pane.includes(`const DESKTOP_PLUGIN_WEB_ACTION_ID: string = 'desktopPluginOpenWeb';`)) {
    problems.push('插件页缺少稳定的 WebUI 动作键 DESKTOP_PLUGIN_WEB_ACTION_ID');
  }
  const webBody = normalize(methodBody(source, 'private WebCompatibilityAction()'));
  if (webBody.length === 0) {
    problems.push('插件页找不到共用的 WebCompatibilityAction()');
  } else if (!webBody.includes('this.onWeb(this.webPluginLocation())')) {
    problems.push('WebUI 兼容动作没有把当前位置原样交给 onWeb（位置会在切换时丢失）');
  }
  if (!webBody.includes("$r('app.string.desktop_settings_open_web_label')")) {
    problems.push('WebUI 兼容动作没有使用已有的 desktop_settings_open_web_label 资源');
  }
  for (const banned of ['CLIENT_HALF_BUNDLES', 'pluginOpenTarget', 'pluginOpenLabel', 'openPluginLocation']) {
    if (pane.includes(banned)) {
      problems.push(`插件页重新引入按包名/死分支分流：${banned}`);
    }
  }

  return problems;
}

/** R309：回放 aboutToAppear 恢复调用与 @Watch，并核对工作台接线、重置与市场查询词剥离。 */
function pluginRouteProblems({ workspace, pane }) {
  if (typeof workspace !== 'string' || workspace.length === 0) {
    return ['DesktopWorkspace.ets 未加载，无法核对插件页路由恢复'];
  }
  const problems = []; const about = methodBody(pane, 'aboutToAppear(): void');
  const lines = about.split('\n').map((line) => line.trim());
  const firstCall = lines.filter((line) => line.startsWith('this.applyRequestedLocation(')).pop() ?? '';
  const watchBody = methodBody(pane, 'private requestedLocationChanged(): void');
  const applyWith = (body, remembered, requestedLocation) => {
    const applied = [];
    let restoreReads = 0;
    const scope = { requestedLocation, applied,
      restoreRoute: () => { restoreReads += 1; return remembered; },
      applyRequestedLocation: (location) => applied.push(location) };
    vm.runInNewContext(`(function () {\n${body}\n})`, {}).call(scope);
    return { applied, restoreReads };
  };
  const remembered = { kind: 'list', name: '', rowId: '' };
  const explicit = { kind: 'package', name: 'sample', rowId: '' };
  const restored = applyWith(firstCall, remembered, explicit);
  const fallback = applyWith(firstCall, undefined, explicit);
  const watchCall = normalize(watchBody).trim() === 'this.applyRequestedLocation(this.requestedLocation);';
  const watched = watchCall ? applyWith(watchBody, remembered, explicit) : { applied: [], restoreReads: 0 };
  if (firstCall.length === 0) problems.push('R309：aboutToAppear 缺少 applyRequestedLocation() 恢复调用');
  if (restored.applied[0] !== remembered) problems.push('R309：aboutToAppear 应优先恢复 rememberedPlugin');
  if (fallback.applied[0] !== explicit) problems.push('R309：无 rememberedPlugin 时应回落到 requestedLocation');
  if (watched.applied[0] !== explicit || watched.restoreReads !== 0) {
    problems.push('R309：@Watch 只按显式 requestedLocation 路由');
  }
  const prop = /requestedBundle: this\.pluginName, requestedLocation: ([^,]+), requestedTitle/.exec(workspace);
  const restore = /restoreRoute: \(\): DesktopPluginLocation \| undefined => ([^,]+),/.exec(workspace);
  const routeBody = methodBody(workspace, 'onRouteChange: (location: DesktopPluginLocation): void =>');
  if (prop?.[1].trim() !== 'this.pluginLocation') problems.push('R309：requestedLocation @Prop 只能传显式 pluginLocation');
  if (restore?.[1].trim() !== 'this.rememberedPlugin') problems.push('R309：restoreRoute 回调应读取 rememberedPlugin');
  if (!normalize(routeBody).includes('this.rememberedPlugin = location; this.rememberLocalPage();')) {
    problems.push('R309：onRouteChange 应记录 rememberedPlugin 并落盘');
  }
  if (/@Prop[^\n]*\brestoreRoute\b/.test(pane)) problems.push('R309：恢复回调不得作为 @Prop 传入');
  const open = normalize(methodBody(workspace, 'private openPlugins('));
  const reset = open.indexOf('this.rememberedPlugin = undefined;');
  if (reset < 0 || reset > open.indexOf('this.pluginLocation = ')) problems.push('R309：openPlugins 应重置 rememberedPlugin');
  const report = normalize(methodBody(pane, 'private reportRoute(): void'));
  if (!report.includes('location.query = undefined;')) problems.push('R309：reportRoute 应剥离市场查询词');
  const save = /if \(this\.panel === 'plugins'\) \{[^}]+\}/.exec(workspace)?.[0] ?? '';
  if (!save.includes('page.plugin = this.rememberedPlugin ?? this.pluginLocation;'))
    problems.push('R309：页面落盘应使用已剥离查询词的 rememberedPlugin');
  return problems;
}

/** R339：第三方页签意图只在同窗口同宿主、真实同代目录逐字匹配后恢复一次；不经过 busy、不落盘、不送 WebUI。 */
function pluginContributedTabProblems({ workspace, pane }) {
  const problems = [];
  if (typeof workspace !== 'string' || !workspace || typeof pane !== 'string' || !pane) return ['R339：缺少 DesktopWorkspace.ets / DesktopPluginsPane.ets，无法核对第三方页签恢复'];
  const about = methodBody(pane, 'aboutToAppear(): void').split('\n').map((line) => line.trim());
  const routeAt = about.findIndex((line) => line.startsWith('this.applyRequestedLocation('));
  const readAt = about.findIndex((line) => line.startsWith('this.reportedContributedTab = this.restoreContributedTab('));
  if (routeAt < 0 || readAt <= routeAt) problems.push('R339：aboutToAppear 必须在 R309 路由还原后首次读取一次同宿主页签意图');
  if ((pane.match(/this\.restoreContributedTab\(/g) ?? []).length !== 1) problems.push('R339：页签恢复回调只能读取一次');
  if (/@Prop[^\n]*\b(?:restoreContributedTab|onContributedTabChange|pendingContributedTab)\b/.test(pane)) {
    problems.push('R339：第三方页签恢复通道与待恢复意图不得作为 @Prop');
  }
  const publicBodies = methodBody(workspace, 'private rememberLocalPage(): void') +
    methodBody(pane, 'private webPluginLocation(') + methodBody(pane, 'private reportRoute(): void');
  if (/pendingContributedTab|reportedContributedTab|rememberedPluginTab/.test(publicBodies)) {
    problems.push('R339：第三方页签 id 不得进入 WebUI 路由或页面落盘记录');
  }
  if (!methodBody(workspace, 'private openPlugins(').includes('this.clearRememberedPluginTab();')) problems.push('R339：openPlugins 显式打开其它页不得保留旧页签意图');
  const panel = methodBody(workspace, 'private onPanelChanged(): void');
  const host = methodBody(workspace, 'private onHostChanged(): void').slice(0, 160);
  if (!/if \(this\.panel !== 'plugins'\) \{[\s\S]{0,120}this\.clearRememberedPluginTab\(\);/.test(panel) ||
    !host.includes('this.clearRememberedPluginTab();')) problems.push('R339：离开插件面板或换宿主时必须清掉页签意图');
  // 行为回放：直接编译真实方法体（只去掉类型标注），用极小宿主对象驱动核心路径。
  const toJs = (body) => body.replace(/:\s*DesktopNativePluginManagerTab\[\]/g, '')
    .replace(/:\s*DesktopNativePluginManagerTab/g, '').replace(/:\s*DesktopHostActions/g, '')
    .replace(/:\s*boolean/g, '').replace(/:\s*number/g, '').replace(/:\s*string/g, '').replace(/:\s*void/g, '');
  const bind = (target, name, args) => {
    const body = methodBody(pane, 'private ' + name + '(');
    if (body.length === 0) return false;
    target[name] = vm.runInNewContext('(function (' + args.join(', ') + ') {\n' + toJs(body) + '\n})',
      { MANAGER_TAB_PAGE_PREFIX: 'manager-tab:' });
    return true;
  };
  const makePane = (pending) => {
    const callbacks = [];
    const p = { host: 'H', active: true, busy: false, slotPluginEpoch: 4, managerTabSession: 1, managerTabReadActive: false,
      managerTabReadToken: 0, managerTabLedger: [], managerTabDirectoryEpoch: -1, managerTabTarget: '', tab: 'bundles',
      moreOpen: false, detailName: '', settingsDetail: '', marketDetail: undefined, marketDetailSource: '',
      pendingContributedTab: pending, reportedContributedTab: pending, callbacks,
      bundles: [{ official: false, enabled: true, availability: 'available' }],
      invalidateMarketDetailFocus() {}, scrollToTop() {}, maybeStartManagerTabRead() {}, stopManagerTabRead() {},
      hasThirdPartyBundles() { return true; },
      onContributedTabChange(targetHost, target) { if (targetHost === p.host) { p.reportedContributedTab = target; callbacks.push(target); } } };
    const methods = [['managerTabReserved', ['id']], ['managerTabPageId', ['target']], ['cleanManagerTabs', ['tabs']],
      ['ledgerHasTarget', ['tabs', 'target']], ['pluginPageSelectedId', []], ['managerTabTargetFromPageId', ['id']], ['onBundleList', []],
      ['reportContributedTab', ['target']], ['showManagerTab', ['target']], ['selectPrimaryTab', ['id']], ['acceptManagerTabs', ['tabs', 'host', 'epoch', 'session', 'readToken']]];
    for (const [name, args] of methods) {
      if (!bind(p, name, args)) throw new Error('missing ' + name);
    }
    p.ready = (tabs, host = 'H', epoch = 4, session = 1, token = 0) => p.acceptManagerTabs(tabs, host, epoch, session, token);
    return p;
  };
  const DIR_A = [{ id: 'team-a', label: 'Team A' }, { id: 'installed', label: 'Installed' }];
  const DIR_B = [{ id: 'team-b', label: 'Team B' }];
  try {
    const busy = makePane('team-a');
    busy.busy = true;
    busy.ready(DIR_A, 'OTHER'); busy.ready(DIR_A, 'H', 9); busy.ready(DIR_A, 'H', 4, 2); busy.ready(DIR_A, 'H', 4, 1, 7);
    if (busy.tab !== 'bundles' || busy.pendingContributedTab !== 'team-a') problems.push('R339：异 host/epoch/session/token 的目录不得恢复或吞掉意图');
    busy.ready(DIR_A);
    if (busy.tab !== 'contributed' || busy.managerTabTarget !== 'team-a' || busy.pendingContributedTab !== '' || busy.callbacks.length !== 0) {
      problems.push('R339：同代合法目录应逐字匹配并在 busy 时也只恢复一次、不追加回调');
    }
    const missing = makePane('team-a');
    missing.ready(DIR_B);
    if (missing.tab !== 'bundles' || JSON.stringify(missing.callbacks) !== '[""]') {
      problems.push('R339：目录缺精确 id 应只清一次意图，不得恢复或重复空回调');
    }
    missing.ready(DIR_A);
    if (missing.tab !== 'bundles' || missing.callbacks.length !== 1) problems.push('R339：已撤销页签不得在目录重现后自动重开');
    const user = makePane('team-a');
    user.selectPrimaryTab('bundles');
    user.ready(DIR_A);
    if (user.tab !== 'bundles' || JSON.stringify(user.callbacks) !== '[""]') {
      problems.push('R339：用户抢先选择应只清一次意图，迟到目录不得抢回旧页签');
    }
    const pick = makePane('');
    pick.managerTabLedger = DIR_A;
    pick.selectPrimaryTab('manager-tab:team-a');
    pick.selectPrimaryTab('manager-tab:team-a');
    if (pick.tab !== 'contributed' || pick.managerTabTarget !== 'team-a' || JSON.stringify(pick.callbacks) !== '["team-a"]') {
      problems.push('R339：选择第三方页签应走共用入口并只回报一次目标');
    }
  } catch (error) {
    problems.push('R339：行为回放异常 ' + error.message);
  }
  return problems;
}

export function collectProblems(input) {
  const problems = [];
  const texts = input.texts;
  const resources = input.resources;

  // ── D2：实验性集合与上游双向逐名相等 ───────────────────────────────────
  const coreNames = coreExperimental(input.core);
  if (coreNames === undefined || coreNames.length === 0) {
    problems.push('无法从 bundled core 的 plugin-manager.ts 解析 EXPERIMENTAL_BUNDLES');
  }
  const nativeNames = nativeExperimental(texts.listModel);
  if (nativeNames === undefined || nativeNames.length === 0) {
    problems.push('DesktopPluginListModel.ets 没有 EXPERIMENTAL_BUNDLES 集合');
  }
  if (coreNames !== undefined && nativeNames !== undefined) {
    const core = new Set(coreNames);
    const native = new Set(nativeNames);
    if (coreNames.length !== core.size) problems.push('上游 EXPERIMENTAL_BUNDLES 自身有重复名字');
    if (nativeNames.length !== native.size) problems.push('原生 EXPERIMENTAL_BUNDLES 有重复名字');
    for (const name of core) if (!native.has(name)) problems.push(`原生实验性集合缺上游名字 ${name}`);
    for (const name of native) if (!core.has(name)) problems.push(`原生实验性集合多出上游没有的名字 ${name}`);
    if (core.size !== native.size) {
      problems.push(`实验性集合数量不一致：上游 ${core.size} / 原生 ${native.size}`);
    }
  }
  if (!normalize(texts.listModel).includes(
    'export function desktopPluginExperimental(id: string): boolean { return EXPERIMENTAL_BUNDLES.has(id); }')) {
    problems.push('desktopPluginExperimental 没有用集合判定包名');
  }

  // ── D3：隐藏 / 扩展 / 更多名单与上游逐名、逐序一致 ─────────────────────
  const hiddenCore = coreSetNames(input.core, 'HIDDEN_BUNDLES');
  const hiddenNative = nativeSetNames(texts.listModel, 'HIDDEN_BUNDLES');
  if (hiddenCore === undefined || hiddenCore.length === 0) {
    problems.push('无法从 bundled core 的 plugin-manager.ts 解析 HIDDEN_BUNDLES');
  }
  if (hiddenNative === undefined || hiddenNative.length === 0) {
    problems.push('DesktopPluginListModel.ets 没有 HIDDEN_BUNDLES 集合');
  }
  if (hiddenCore !== undefined && hiddenNative !== undefined) {
    const core = new Set(hiddenCore);
    const native = new Set(hiddenNative);
    if (hiddenCore.length !== core.size) problems.push('上游 HIDDEN_BUNDLES 自身有重复名字');
    if (hiddenNative.length !== native.size) problems.push('原生 HIDDEN_BUNDLES 有重复名字');
    for (const name of core) if (!native.has(name)) problems.push(`原生隐藏集合缺上游名字 ${name}`);
    for (const name of native) if (!core.has(name)) problems.push(`原生隐藏集合多出上游没有的名字 ${name}`);
    if (core.size !== native.size) {
      problems.push(`隐藏集合数量不一致：上游 ${core.size} / 原生 ${native.size}`);
    }
  }

  const orderedLists = [
    { symbol: 'EXTENSION_BUNDLES', label: '扩展名单' },
    { symbol: 'MORE_BUNDLES', label: '更多名单' },
  ];
  for (const { symbol, label } of orderedLists) {
    const coreNames = coreArrayNames(input.core, symbol);
    const nativeNames = nativeArrayNames(texts.listModel, symbol);
    if (coreNames === undefined || coreNames.length === 0) {
      problems.push(`无法从 bundled core 的 plugin-manager.ts 解析 ${symbol}`);
      continue;
    }
    if (nativeNames === undefined || nativeNames.length === 0) {
      problems.push(`DesktopPluginListModel.ets 没有 ${symbol} 名单`);
      continue;
    }
    const core = new Set(coreNames);
    const native = new Set(nativeNames);
    if (coreNames.length !== core.size) problems.push(`上游 ${symbol} 自身有重复名字`);
    if (nativeNames.length !== native.size) problems.push(`原生 ${symbol} 有重复名字`);
    for (const name of core) if (!native.has(name)) problems.push(`原生${label}（${symbol}）缺上游名字 ${name}`);
    for (const name of native) if (!core.has(name)) problems.push(`原生${label}（${symbol}）多出上游没有的名字 ${name}`);
    if (core.size !== native.size) {
      problems.push(`${label}数量不一致：上游 ${core.size} / 原生 ${native.size}`);
    }
    if (coreNames.join('|') !== nativeNames.join('|')) {
      problems.push(`${label}（${symbol}）顺序与上游不一致：上游 [${coreNames.join(', ')}] / 原生 [${nativeNames.join(', ')}]`);
    }
  }

  const desktopOnlyCore = coreSetNames(input.core, 'DESKTOP_ONLY_BUNDLES');
  if (desktopOnlyCore === undefined || desktopOnlyCore.length === 0) {
    problems.push('无法从 bundled core 的 plugin-manager.ts 解析 DESKTOP_ONLY_BUNDLES');
  } else if (hiddenNative !== undefined) {
    const nativeHidden = new Set(hiddenNative);
    for (const name of desktopOnlyCore) {
      if (nativeHidden.has(name)) {
        problems.push(`原生隐藏集合不应包含上游 DESKTOP_ONLY_BUNDLES 的 ${name}（原生始终是桌面渲染器）`);
      }
    }
  }

  const listBody = normalize(methodBody(texts.listModel, 'export function desktopPluginList('));
  if (listBody.length === 0) {
    problems.push('DesktopPluginListModel.ets 找不到 desktopPluginList，无法核对分组候选顺序');
  } else {
    if (!listBody.includes('const first = EXTENSION_BUNDLES.filter(')) {
      problems.push('desktopPluginList 的置顶候选未按 EXTENSION_BUNDLES 生成');
    }
    if (!/const last = MORE_BUNDLES\.filter\([^;]*!EXTENSION_BUNDLES\.includes\(id\)/.test(listBody)) {
      problems.push('desktopPluginList 的 MORE_BUNDLES 末位候选没有按上游优先级排除已在 EXTENSION_BUNDLES 的包');
    }
  }

  // ── D2：beta 只由集合决定，且只作用于 bundle 行 ──────────────────────────
  const rowsBody = normalize(methodBody(texts.pane, 'function pluginRows('));
  if (!rowsBody.includes('beta: bundle && desktopPluginExperimental(id),')) {
    problems.push('pluginRows 的 beta 不是「bundle && desktopPluginExperimental(id)」');
  }
  if (/getBoolean\(meta,\s*'beta'\)/.test(texts.pane) || /meta,\s*'beta'/.test(texts.pane)) {
    problems.push('插件页仍在读宿主 meta.beta（当前宿主从不返回该字段）');
  }
  if (!/import\s*\{[^}]*desktopPluginExperimental[^}]*\}\s*from\s*'\.\/DesktopPluginListModel'/
    .test(texts.pane)) {
    problems.push('插件页没有从 DesktopPluginListModel 导入 desktopPluginExperimental');
  }
  const betaRender = (texts.pane.match(/if \(row\.beta\)/g) ?? []).length;
  if (betaRender !== 2) {
    problems.push(`实验性标签渲染锚点应为 2 处（列表卡 + 详情头），实际 ${betaRender} 处`);
  }

  const pane = normalize(texts.pane);
  problems.push(...webRouteProblems(texts.pane));
  problems.push(...pluginRouteProblems({ workspace: input.workspace, pane: texts.pane }));
  problems.push(...pluginContributedTabProblems({ workspace: input.workspace, pane: texts.pane }));

  // ── D1：状态文案必须走已有资源，且插件文件没有中文字面量 ────────────────
  const mutateBody = normalize(methodBody(texts.pane, 'private async mutate('));
  if (mutateBody.length === 0) {
    problems.push('插件页找不到 mutate()，无法核对启停状态文案');
  } else {
    for (const key of ['desktop_plugin_maintenance_waiting',
      'desktop_plugin_maintenance_done', 'desktop_plugin_maintenance_failed',
      'desktop_plugin_host_cancelled_notice', 'desktop_plugin_host_overridden_named',
      'desktop_plugin_reason_operation_error']) {
      if (!mutateBody.includes(`$r('app.string.${key}')`)) {
        problems.push(`mutate 状态没有直接渲染资源 ${key}（手动 getStringSync 会滞后于 UI 语言）`);
      }
    }
    for (const key of ['desktop_plugin_maintenance_waiting',
      'desktop_plugin_maintenance_done', 'desktop_plugin_host_cancelled_notice']) {
      if (mutateBody.includes(`marketText($r('app.string.${key}'))`)) {
        problems.push(`mutate 状态仍用 marketText 手动取串 ${key}`);
      }
    }
    if (!mutateBody.includes('this.restartStatusText(restartReason)')) {
      problems.push('mutate 的 restart-required 状态不再走 restartStatusText(restartReason)');
    }
  }
  const versionBody = normalize(methodBody(texts.pane, 'private showVersionResult('));
  if (versionBody.length === 0) {
    problems.push('插件页找不到 showVersionResult()，无法核对版本空态文案');
  } else if (!versionBody.includes("$r('app.string.desktop_plugin_versions_none_installable')") ||
    versionBody.includes('marketText($r(\'app.string.desktop_plugin_versions_none_installable\'))')) {
    problems.push('版本空态没有直接渲染资源 desktop_plugin_versions_none_installable');
  }
  for (const key of CJK_FILES) {
    for (const literal of cjkLiterals(texts[key])) {
      problems.push(`${FILES[key]}:${literal.line} 仍是中文界面字面量「${literal.value}」`);
    }
  }

  // ── D1：安装兜底是稳定码，Host 真实信息仍优先；对话框解析成资源 ─────────
  const install = normalize(texts.install);
  for (const [name, code] of Object.entries(PROBLEM_CODES)) {
    if (!install.includes(`export const ${name}: string = '${code}';`)) {
      problems.push(`安装器缺少兜底码常量 ${name} = '${code}'`);
    }
  }
  const installAnchors = [
    "const reason = getString(result.value, 'reason') ?? ''; this.setHostProblem(result, reason !== '' ? reason : DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED);",
    'this.problem = DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED;',
    'this.setHostProblem(result, DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED);',
    'this.setHostProblem(result, DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED);',
  ];
  for (const anchor of installAnchors) {
    if (!install.includes(anchor)) problems.push(`安装器兜底链断了：${anchor}`);
  }
  for (const anchor of ['private setHostProblem(result: RpcResult, otherwise: string = \'\'): void {',
    'const problem = desktopPluginHostProblem(result);',
    'this.problem = problem.text;', 'this.problemFallback = problem.fallback;',
    'this.problem !== \'\' || this.problemFallback !== undefined']) {
    if (!install.includes(anchor)) problems.push(`安装器静默失败没有保留 Resource 兜底：${anchor}`);
  }
  if (!install.includes('if (!this.hasProblem()) {')) {
    problems.push('安装器 enable() 仍只看 problem 字符串，Resource 兜底会被当成成功');
  }
  const dialog = normalize(texts.dialog);
  if (!dialog.includes('Text(this.problemText())')) {
    problems.push('安装对话框没有通过 problemText() 解析兜底码');
  }
  const mappingBody = normalize(methodBody(texts.dialog, 'private problemText('));
  if (mappingBody.length === 0) {
    problems.push('安装对话框找不到 problemText()');
  } else {
    for (const [name, resource] of Object.entries(PROBLEM_RESOURCE)) {
      if (!mappingBody.includes(`problem === ${name}`)) problems.push(`problemText 没有解析 ${name}`);
      if (!mappingBody.includes(`app.string.${resource}`)) problems.push(`problemText 没有渲染资源 ${resource}`);
    }
    if (!mappingBody.includes("if (problem !== '') { return problem; }") ||
      !mappingBody.includes('return this.installer.problemFallback ?? \'\';')) {
      problems.push('problemText 没有保留宿主原文并在其后渲染 Resource 兜底');
    }
  }

  // ── D1 续：插件链用 Resource 渲染，UI 语言切换不再依赖 host resourceManager ──
  const hostActions = normalize(texts.hostActions);
  if (!hostActions.includes(HOST_PROBLEM_SIGNATURE)) {
    problems.push('desktopHostProblem 丢失可选本地化参数（非插件默认行为与插件文案都将失效）');
  }
  if (!hostActions.includes(HOST_DETAIL_SIGNATURE)) {
    problems.push('desktopHostProblem 没有共享的 detail 分支（插件无法在保留宿主原文的同时拿到兜底键）');
  }
  if (!hostActions.includes('function desktopHostActionText(key: Resource, fallback: string): string {') ||
    !hostActions.includes('context.resourceManager.getStringSync(key.id)') ||
    !hostActions.includes('return fallback;')) {
    problems.push('desktopHostActionText 丢失 getStringSync(.id) 资源读取或英文兜底');
  }
  for (const [name, key] of Object.entries(HOST_KEYS)) {
    if (!hostActions.includes(`export const ${name}: string = '${key}';`)) {
      problems.push(`desktopHostProblem 缺少稳定键 ${name} = '${key}'`);
    }
  }
  const hostProblem = hostProblemHarness(texts.hostActions);
  if (hostProblem === undefined) {
    problems.push('无法回放真实的 desktopHostProblem（签名或函数体变了）');
  } else {
    const replay = hostProblemFailures(hostProblem.problem);
    for (const failure of replay.failures) problems.push(failure);
    if (replay.count !== 15) {
      problems.push(`真实方法回放应固定覆盖 15 个分支，实际 ${replay.count} 个`);
    }
  }

  const resolver = normalize(texts.hostText);
  if (!resolver.includes(PLUGIN_PROBLEM_SIGNATURE) || !resolver.includes(PLUGIN_RESOURCE_SIGNATURE)) {
    problems.push('desktopPluginHostProblem / desktopPluginHostResource 签名变了，插件链不再返回 Resource 兜底');
  }
  if (resolver.includes('resourceManager') || resolver.includes('getStringSync')) {
    problems.push('DesktopPluginHostText.ets 仍通过 resourceManager/getStringSync 手动取串（语言会滞后于 UI）');
  }
  if (!resolver.includes('fallback?: Resource;')) {
    problems.push('DesktopPluginProblem 没有非可选的 Resource 兜底字段');
  }
  for (const resource of Object.values(HOST_KEY_RESOURCE)) {
    if (!resolver.includes(`$r('app.string.${resource}')`)) {
      problems.push(`desktopPluginHostResource 没有直接渲染资源 ${resource}`);
    }
  }
  const plugin = pluginHostHarness(texts.hostActions, texts.hostText);
  if (plugin === undefined) {
    problems.push('无法回放真实的 desktopPluginHostProblem（签名或函数体变了）');
  } else {
    const checkProblem = (label, result, fallbackKey, hostText) => {
      const value = plugin.problem(result);
      if (value.text !== hostText) {
        problems.push(`插件宿主回放「${label}」宿主原文期望 ${JSON.stringify(hostText)}，实际 ${JSON.stringify(value.text)}`);
      }
      if (fallbackKey === undefined) {
        if (value.fallback !== undefined) problems.push(`插件宿主回放「${label}」不应有兜底 Resource`);
      } else if (value.fallback === undefined || value.fallback.id !== `app.string.${fallbackKey}`) {
        problems.push(`插件宿主回放「${label}」兜底 Resource 期望 ${fallbackKey}，实际 ${JSON.stringify(value.fallback)}`);
      }
    };
    checkProblem('宿主 error.message 优先', { ok: false, error: { message: 'EACCES: host said no' } }, undefined,
      'EACCES: host said no');
    checkProblem('请求失败无 message', { ok: false, error: {} }, 'desktop_plugin_host_request_failed', '');
    checkProblem('failed 宿主 code 优先', { ok: true, value: { 'application': 'failed', 'error': { 'code': 'E_CODE' } } },
      undefined, 'E_CODE');
    checkProblem('failed 无 message', { ok: true, value: { 'application': 'failed', 'error': {} } },
      'desktop_plugin_host_application_failed', '');
    checkProblem('overridden 无 message', { ok: true, value: { 'application': 'overridden' } },
      'desktop_plugin_host_overridden', '');
    checkProblem('cancelled 无 message', { ok: true, value: { 'application': 'cancelled' } },
      'desktop_plugin_host_cancelled', '');
    checkProblem('无失败', { ok: true, value: {} }, undefined, '');

    const silent = plugin.problem({ ok: false, error: {} });
    const done = { id: 'app.string.desktop_plugin_maintenance_done' };
    const doneEn = renderResource(done, 'en_US', resources);
    const silentEn = renderResource(silent.fallback, 'en_US', resources);
    const silentBase = renderResource(silent.fallback, 'base', resources);
    const english = resources.entries.en_US?.get('desktop_plugin_host_request_failed');
    if (typeof english !== 'string' || english.length === 0) {
      problems.push('en_US 缺少 desktop_plugin_host_request_failed，无法核对 UI 英文渲染');
    } else if (silentEn !== english) {
      problems.push(`静默失败在 en_US 渲染为 ${JSON.stringify(silentEn)}，期望 ${JSON.stringify(english)}`);
    }
    if (!CJK.test(silentBase)) {
      problems.push('base 静默失败兜底为空或非中文，资源链断了');
    }
    if (silentEn === silentBase) {
      problems.push('同一 Resource 在 base / en_US 渲染结果相同，UI 语言切换无效');
    }
    const shown = silent.text !== '' ? silent.text : silentEn;
    if (silent.text === '' && silent.fallback === undefined) {
      problems.push('静默失败没有 Resource，页面的 problem || done 会误显示 Operation completed');
    }
    if (shown === doneEn) {
      problems.push('静默失败被渲染成完成态 Operation completed');
    }
    if (silent.text === '' && silent.fallback === undefined) {
      problems.push('资源目录不可用时静默失败被当作成功（兜底 Resource 丢失）');
    }
  }

  if (!pane.includes("@State private status: ResourceStr = '';") ||
    !pane.includes("@State private statusDetail: string = '';")) {
    problems.push('插件页 status 不是 ResourceStr + 独立 detail，无法按 UI 语言渲染');
  }
  if (!pane.includes('private hostProblem(result: RpcResult): DesktopPluginProblem { return desktopPluginHostProblem(result); }')) {
    problems.push('插件页 hostProblem() 没有返回 desktopPluginHostProblem 的 Resource 兜底');
  }
  if (!pane.includes('if (problem.fallback !== undefined) { return problem.fallback; }')) {
    problems.push('插件页 problemText() 没有返回 Resource 兜底');
  }
  if (!pane.includes('const problemText = this.problemText(problem);') ||
    !pane.includes('if (activate && result.ok && !cancelled && !overridden && !restarting && !failedApplication) {')) {
    problems.push('插件页 mutate 许可判断仍用字符串/对象真值，Resource 兜底可能被误判成功');
  }
  if (!pane.includes("Text(this.status).key('desktopPluginOperationStatus')") ||
    !pane.includes("Text(this.statusDetail).key('desktopPluginOperationDetail')")) {
    problems.push('插件页状态没有把 Resource 交给 Text 渲染（手动 getStringSync 会显示旧语言）');
  }
  if (!pane.includes('this.maintenance.problemFallback ?? ')) {
    problems.push('更新/移除状态没有渲染 maintenance.problemFallback');
  }
  if (callSites(texts.pane, 'desktopPluginHostProblem').length !== 1) {
    problems.push('插件页应只有 hostProblem() 内部一处 desktopPluginHostProblem 调用');
  }

  if (callSites(texts.install, 'desktopPluginHostProblem').length !== 1) {
    problems.push('安装器应只有 setHostProblem() 内部一处 desktopPluginHostProblem 调用');
  }
  if (!install.includes("import { desktopPluginHostProblem } from './DesktopPluginHostText';")) {
    problems.push('安装器没有使用 Resource 兜底解析器');
  }

  const maintenance = normalize(texts.maintenance);
  if (callSites(texts.maintenance, 'desktopPluginHostProblem').length !== 1 ||
    !maintenance.includes('const problem = desktopPluginHostProblem(outcome);')) {
    problems.push('更新/移除模型没有使用 desktopPluginHostProblem 的 Resource 兜底');
  }
  if (!maintenance.includes("this.problem = diagnostic !== '' ? diagnostic : problem.text;")) {
    problems.push('更新/移除模型没有保留宿主 diagnostic 优先级');
  }
  if (!maintenance.includes("this.problemFallback = this.problem !== '' ? undefined : problem.fallback;")) {
    problems.push('更新/移除模型没有在宿主无原文时保留 Resource 兜底');
  }
  if (!maintenance.includes("this.problem !== '' || this.problemFallback !== undefined")) {
    problems.push('更新/移除模型 hasProblem() 没有同时检查 Resource 兜底');
  }

  let otherCallSites = 0;
  for (const [relative, source] of Object.entries(input.others ?? {})) {
    for (const args of callSites(source, 'desktopHostProblem')) {
      otherCallSites += 1;
      if (args.length !== 1) problems.push(`${relative} 的非插件调用改变了签名（实参 ${args.length} 个）`);
    }
  }
  if (otherCallSites < 20) {
    problems.push(`非插件调用点只统计到 ${otherCallSites} 处，覆盖面异常`);
  }

  // ── 资源语言齐全：每个适用语言都有键、非空、非 base 已翻译 ───────────────
  if (!resources.locales.includes('base')) problems.push('缺少 base 资源目录');
  if (!resources.locales.includes('en_US')) problems.push('缺少 en_US 资源目录（英文界面无法核对）');
  for (const locale of resources.locales) {
    const duplicate = resources.duplicates[locale] ?? [];
    if (duplicate.length > 0) problems.push(`${locale} 资源目录异常：${duplicate.join('；')}`);
    for (const key of REQUIRED_RESOURCES) {
      const value = resources.entries[locale]?.get(key);
      if (typeof value !== 'string' || value.length === 0) {
        problems.push(`资源 ${key} 在 ${locale} 缺失或为空`);
      } else if (locale !== 'base' && CJK.test(value)) {
        problems.push(`资源 ${key} 在 ${locale} 未翻译（含中文）：${value}`);
      }
    }
  }
  if (!REQUIRED_RESOURCES.includes('desktop_plugin_list_experimental_tag')) {
    problems.push('门禁自身的必需资源清单漏了实验性标签');
  }
  return problems;
}

const WEB_ROUTE_MUTATIONS = [
  {
    name: '插件页少一处 WebUI 兼容动作',
    mutate: (value) => { value.texts.pane = value.texts.pane.replace(
      'this.WebCompatibilityAction()', 'this.WebCompatibilityAction'); },
  },
  {
    name: '插件页重新按包名白名单分流 WebUI',
    mutate: (value) => { value.texts.pane +=
      "\nconst CLIENT_HALF_BUNDLES: string[] = ['@deepseek-ai/dshm-read-aloud'];\n"; },
  },
  {
    name: 'WebUI 兼容动作丢掉当前位置',
    mutate: (value) => { value.texts.pane = value.texts.pane.replace(
      'this.onWeb(this.webPluginLocation())', "this.onWeb({ kind: 'list', name: '', rowId: '' })"); },
  },
  {
    name: 'WebUI 兼容动作换掉已有文案资源',
    mutate: (value) => { value.texts.pane = value.texts.pane.replaceAll(
      'desktop_settings_open_web_label', 'desktop_plugin_open_settings_label'); },
  },
];

function main() {
  if (process.argv.includes('--self-test-web-route')) {
    const pane = readFileSync(join(ROOT, FILES.pane), 'utf8');
    const failures = webRouteProblems(pane);
    if (failures.length > 0) throw new Error(failures.join("\n"));
    for (const arm of WEB_ROUTE_MUTATIONS) {
      const mutant = { texts: { pane } };
      arm.mutate(mutant);
      if (webRouteProblems(mutant.texts.pane).length === 0) throw new Error(arm.name);
    }
    console.log("WebUI 插件路由通过，4 个变异体均判失败。");
    return;
  }
  const baseline = readAll();
  if (baseline === undefined) {
    console.log('SKIP / UNVERIFIED: 未找到 bundled core 的 plugin-manager.ts（先物化 dist/core 核心树）');
    process.exit(3);
  }

  if (process.argv.includes('--self-test')) {
    const arms = [
      {
        name: '原生集合漏一个上游名字',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-experimental-forge-bundle',\n", ''); },
      },
      {
        name: '原生集合多一个上游没有的名字',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-office-frame-forwarding-bundle'\n]);",
          "  '@deepseek-ai/dsh-office-frame-forwarding-bundle',\n  '@deepseek-ai/dsh-not-official-experimental'\n]);"); },
      },
      {
        name: '原生集合名字拼错',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "'@deepseek-ai/dsh-experimental-liveshare'", "'@deepseek-ai/dsh-experimental-live-share'"); },
      },
      {
        name: '原生隐藏集合漏上游名字',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-desktop-host',\n", ''); },
      },
      {
        name: '原生隐藏集合多出上游没有的名字',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-client-ui-exec-host'\n]);",
          "  '@deepseek-ai/dsh-client-ui-exec-host',\n  '@deepseek-ai/dsh-not-official-hidden'\n]);"); },
      },
      {
        name: '原生隐藏集合漏 client-ui-exec-host',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          ",\n  '@deepseek-ai/dsh-client-ui-exec-host'\n]);", "\n]);"); },
      },
      {
        name: '原生扩展名单漏 read-aloud',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "const EXTENSION_BUNDLES: string[] = [\n  '@deepseek-ai/dsh-experimental-voice-input-bundle',\n  '@deepseek-ai/dsh-read-aloud-bundle',\n",
          "const EXTENSION_BUNDLES: string[] = [\n  '@deepseek-ai/dsh-experimental-voice-input-bundle',\n"); },
      },
      {
        name: '原生扩展名单顺序与上游不一致',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "'@deepseek-ai/dsh-read-aloud-bundle',\n  '@deepseek-ai/dsh-experimental-plugin-market-bundle'",
          "'@deepseek-ai/dsh-experimental-plugin-market-bundle',\n  '@deepseek-ai/dsh-read-aloud-bundle'"); },
      },
      {
        name: '原生更多名单仍含退役 cua-bundle',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "const MORE_BUNDLES: string[] = [\n  '@deepseek-ai/dsh-experimental-inspector-profile',\n",
          "const MORE_BUNDLES: string[] = [\n  '@deepseek-ai/dsh-cua-bundle',\n  '@deepseek-ai/dsh-experimental-inspector-profile',\n"); },
      },
      {
        name: '原生更多名单漏 session-auto-resume',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-office-frame-forwarding-bundle',\n  '@deepseek-ai/dsh-session-auto-resume',\n",
          "  '@deepseek-ai/dsh-office-frame-forwarding-bundle',\n"); },
      },
      {
        name: '原生更多名单顺序与上游不一致',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-office-frame-forwarding-bundle',\n  '@deepseek-ai/dsh-session-auto-resume',\n",
          "  '@deepseek-ai/dsh-session-auto-resume',\n  '@deepseek-ai/dsh-office-frame-forwarding-bundle',\n"); },
      },
      {
        name: '原生更多名单多出上游没有的名字',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-subagent-claude-code'\n];",
          "  '@deepseek-ai/dsh-subagent-claude-code',\n  '@deepseek-ai/dsh-not-official-more'\n];"); },
      },
      {
        name: '原生把 DESKTOP_ONLY 包藏进隐藏集合',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          "  '@deepseek-ai/dsh-client-ui-exec-host'\n]);",
          "  '@deepseek-ai/dsh-client-ui-exec-host',\n  '@deepseek-ai/dsh-office-frame-forwarding-bundle'\n]);"); },
      },
      {
        name: 'EXTENSION 与 MORE 交集不再按上游优先去重',
        mutate: (value) => { value.texts.listModel = value.texts.listModel.replace(
          'official.has(id) && !EXTENSION_BUNDLES.includes(id)', 'official.has(id)'); },
      },
      {
        name: 'beta 退回宿主 meta.beta',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          'beta: bundle && desktopPluginExperimental(id),', "beta: getBoolean(meta, 'beta') === true,"); },
      },
      {
        name: 'beta 丢掉 bundle 守卫',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          'beta: bundle && desktopPluginExperimental(id),', 'beta: desktopPluginExperimental(id),'); },
      },
      ...WEB_ROUTE_MUTATIONS,
      { name: 'R309: @Prop 带入 rememberedPlugin', mutate: (v) => { v.workspace = v.workspace.replace(
        'requestedLocation: this.pluginLocation', 'requestedLocation: this.rememberedPlugin ?? this.pluginLocation'); } },
      { name: 'R309: restoreRoute 改读显式 pluginLocation', mutate: (v) => { v.workspace = v.workspace.replace(
        'restoreRoute: (): DesktopPluginLocation | undefined => this.rememberedPlugin,',
        'restoreRoute: (): DesktopPluginLocation | undefined => this.pluginLocation,'); } },
      { name: 'R309: openPlugins 不再清 rememberedPlugin', mutate: (v) => { v.workspace = v.workspace.replace(
        '    this.rememberedPlugin = undefined;\n    // R339：显式打开其它页同时放弃第三方页签恢复意图。\n',
        '    // R339：显式打开其它页同时放弃第三方页签恢复意图。\n'); } },
      { name: 'R309: aboutToAppear 不读 restoreRoute', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        'this.applyRequestedLocation(this.restoreRoute() ?? this.requestedLocation);',
        'this.applyRequestedLocation(this.requestedLocation);'); } },
      { name: 'R309: @Watch 复用 restoreRoute', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        'this.applyRequestedLocation(this.requestedLocation);',
        'this.applyRequestedLocation(this.restoreRoute() ?? this.requestedLocation);'); } },
      { name: 'R309: reportRoute 不剥离市场查询词', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        'location.query = undefined;\n', ''); } },
      { name: 'R339: 离开插件面板不清页签意图', mutate: (v) => { v.workspace = v.workspace.replace(
        '    if (this.panel !== \'plugins\') {\n      this.rememberedPlugin = undefined;\n      this.clearRememberedPluginTab();\n    }',
        '    if (this.panel !== \'plugins\') { this.rememberedPlugin = undefined; }'); } },
      { name: 'R339: 恢复不核对目录精确 id', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        'if (this.onBundleList() && this.ledgerHasTarget(clean, restoreTarget)) {', 'if (this.onBundleList()) {'); } },
      { name: 'R339: 用户抢先选择不清意图', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        "if (this.pendingContributedTab.length > 0) { this.reportContributedTab(''); }", 'if (false) { this.reportContributedTab(\'\'); }'); } },
      { name: 'R339: 页签 id 写入页面落盘', mutate: (v) => { v.workspace = v.workspace.replace(
        'page.plugin = this.rememberedPlugin ?? this.pluginLocation;',
        'page.plugin = this.rememberedPlugin ?? { kind: \'list\', name: this.rememberedPluginTab, rowId: \'\' };'); } },
      { name: 'R339: 空回调去重失效', mutate: (v) => { v.texts.pane = v.texts.pane.replace(
        'if (target === this.reportedContributedTab) { return; }', ''); } },
      {
        name: '等待状态退回 marketText（语言滞后）',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "this.status = $r('app.string.desktop_plugin_maintenance_waiting');",
          "this.status = this.marketText($r('app.string.desktop_plugin_maintenance_waiting'));"); },
      },
      {
        name: '完成状态退回中文',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "$r('app.string.desktop_plugin_maintenance_done')", "'操作已完成'"); },
      },
      {
        name: '取消状态退回 marketText',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "this.status = $r('app.string.desktop_plugin_host_cancelled_notice');",
          "this.status = this.marketText($r('app.string.desktop_plugin_host_cancelled_notice'));"); },
      },
      {
        name: '版本空态退回 marketText',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "this.versionStatus = $r('app.string.desktop_plugin_versions_none_installable');",
          "this.versionStatus = this.marketText($r('app.string.desktop_plugin_versions_none_installable'));"); },
      },
      {
        name: 'status 退回 string 字段',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "@State private status: ResourceStr = '';", "@State private status: string = '';"); },
      },
      {
        name: 'statusDetail 字段被删除',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "  @State private statusDetail: string = '';\n", ''); },
      },
      {
        name: '状态不再交给 Text 渲染 Resource',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "Text(this.status).key('desktopPluginOperationStatus')", "Text(this.statusDetail).key('desktopPluginOperationStatus')"); },
      },
      {
        name: '诊断明细不再渲染',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "Text(this.statusDetail).key('desktopPluginOperationDetail')", 'Text(this.status).key(\'desktopPluginOperationDetail\')'); },
      },
      {
        name: 'problemText 丢掉 Resource 兜底',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          'if (problem.fallback !== undefined) { return problem.fallback; }', 'if (false) { return problem.fallback; }'); },
      },
      {
        name: 'mutate 只看宿主文本，丢掉 Resource 兜底',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          'const problemText = this.problemText(problem);', 'const problemText = problem.text;'); },
      },
      {
        name: '插件页绕过 desktopPluginHostProblem',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          '  private hostProblem(result: RpcResult): DesktopPluginProblem {\n    return desktopPluginHostProblem(result);\n  }',
          '  private hostProblem(result: RpcResult): DesktopPluginProblem {\n' +
          '    return { text: desktopPluginHostProblem(result).text };\n  }'); },
      },
      {
        name: '更新/移除状态不渲染 maintenance.problemFallback',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace(
          "this.status = this.failedStatus('uninstall', this.maintenance.problemFallback ?? '')", "this.status = '';"); },
      },
      {
        name: 'resourceManager/getStringSync 重返插件文案',
        mutate: (value) => { value.texts.hostText = value.texts.hostText.replace(
          "    return $r('app.string.desktop_plugin_host_request_failed');",
          "    return $r('app.string.desktop_plugin_host_request_failed'); // getStringSync"); },
      },
      {
        name: '宿主 message 不再优先',
        mutate: (value) => { value.texts.hostActions = value.texts.hostActions.replace(
          "return { text: result.error?.message || '', kind: DESKTOP_HOST_PROBLEM_REQUEST_FAILED };",
          "return { text: '', kind: DESKTOP_HOST_PROBLEM_REQUEST_FAILED };"); },
      },
      {
        name: '宿主 code 不再优先',
        mutate: (value) => { value.texts.hostActions = value.texts.hostActions.replace(
          "const hostText = getString(error, 'message') || getString(error, 'code') || '';",
          "const hostText = getString(error, 'message') || '';"); },
      },
      {
        name: '静默请求失败不再标兜底键',
        mutate: (value) => { value.texts.hostActions = value.texts.hostActions.replace(
          "return { text: result.error?.message || '', kind: DESKTOP_HOST_PROBLEM_REQUEST_FAILED };",
          "return { text: result.error?.message || '', kind: '' };"); },
      },
      {
        name: '非插件默认兜底被翻成中文',
        mutate: (value) => { value.texts.hostActions = value.texts.hostActions.replace(
          "'The host request failed'", "'宿主请求失败'"); },
      },
      {
        name: '宿主动作兜底回退非 .id 查找',
        mutate: (value) => { value.texts.hostActions = value.texts.hostActions.replace(
          'getStringSync(key.id)', 'getStringSync(key)'); },
      },
      {
        name: '非插件调用点擅自加第二参',
        mutate: (value) => { value.others['entry/src/main/ets/desktop/DesktopTimelineSettings.ets'] =
          (value.others['entry/src/main/ets/desktop/DesktopTimelineSettings.ets'] ?? '').replace(
            'desktopHostProblem(result)', 'desktopHostProblem(result, () => \'\')'); },
      },
      {
        name: '安装器 hasProblem 丢掉 Resource 兜底',
        mutate: (value) => { value.texts.install = value.texts.install.replace(
          "return this.problem !== '' || this.problemFallback !== undefined;",
          "return this.problem !== '';"); },
      },
      {
        name: '安装器不再优先宿主原文',
        mutate: (value) => { value.texts.install = value.texts.install.replace(
          '      this.problem = problem.text;', '      this.problem = otherwise;'); },
      },
      {
        name: '安装对话框丢掉 Resource 兜底',
        mutate: (value) => { value.texts.dialog = value.texts.dialog.replace(
          "return this.installer.problemFallback ?? '';", "return '';"); },
      },
      {
        name: '更新/移除丢掉宿主 diagnostic',
        mutate: (value) => { value.texts.maintenance = value.texts.maintenance.replace(
          "this.problem = diagnostic !== '' ? diagnostic : problem.text;",
          'this.problem = problem.text;'); },
      },
      {
        name: '更新/移除丢掉 Resource 兜底',
        mutate: (value) => { value.texts.maintenance = value.texts.maintenance.replace(
          "this.problemFallback = this.problem !== '' ? undefined : problem.fallback;",
          'this.problemFallback = undefined;'); },
      },
      {
        name: '宿主兜底资源未翻译',
        mutate: (value) => { value.resources.entries.en_US.set('desktop_plugin_host_request_failed', '宿主请求失败'); },
      },
      {
        name: 'en_US 少一条宿主兜底资源',
        mutate: (value) => { value.resources.entries.en_US.delete('desktop_plugin_host_request_failed'); },
      },
      {
        name: 'base 少一条完成状态资源',
        mutate: (value) => { value.resources.entries.base.delete('desktop_plugin_maintenance_done'); },
      },
      {
        name: '安装器写回中文界面字面量',
        mutate: (value) => { value.texts.install = value.texts.install + "\nconst MUTATION_CJK = '失败';"; },
      },
      {
        name: 'DesktopPluginProblem 兜底类型退回 string',
        mutate: (value) => { value.texts.hostText = value.texts.hostText.replace(
          'fallback?: Resource;', 'fallback?: string;'); },
      },
      {
        name: '详情头不再渲染实验性标签',
        mutate: (value) => { value.texts.pane = value.texts.pane.replace('if (row.beta) {', 'if (false) {'); },
      },
      {
        name: 'en_US 少一条安装兜底资源',
        mutate: (value) => { value.resources.entries.en_US.delete('desktop_plugin_install_cancel_unconfirmed'); },
      },
    ];

    const baselineProblems = collectProblems(structuredClone(baseline));
    if (baselineProblems.length > 0) {
      console.log('基线本身不绿，先修源码再跑对照臂：');
      for (const problem of baselineProblems) console.log(`  ✗ ${problem}`);
      process.exit(1);
    }

    let failures = 0;
    for (const arm of arms) {
      const value = structuredClone(baseline);
      arm.mutate(value);
      const problems = collectProblems(value);
      if (problems.length === 0) {
        failures += 1;
        console.log(`  ✗ 对照臂没判红：${arm.name}`);
      } else {
        console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条，首条：${problems[0]}）`);
      }
    }
    console.log(`# 对照臂 ${arms.length - failures}/${arms.length} 通过`);
    process.exit(failures === 0 ? 0 : 1);
  }

  const problems = collectProblems(baseline);
  console.log('# 原生插件页 / WebUI 插件页一致性门禁');
  if (problems.length === 0) {
    const upstream = coreExperimental(baseline.core)?.length ?? 0;
    const hiddenCount = coreSetNames(baseline.core, 'HIDDEN_BUNDLES')?.length ?? 0;
    const extensionCount = coreArrayNames(baseline.core, 'EXTENSION_BUNDLES')?.length ?? 0;
    const moreCount = coreArrayNames(baseline.core, 'MORE_BUNDLES')?.length ?? 0;
    const otherCalls = Object.values(baseline.others)
      .reduce((total, source) => total + callSites(source, 'desktopHostProblem').length, 0);
    console.log(`✅ 实验性集合与上游 ${upstream} 个名字双向一致且只由集合判 beta；`
      + `隐藏 ${hiddenCount} / 扩展 ${extensionCount} / 更多 ${moreCount} 名单与上游逐名同序，`
      + 'DESKTOP_ONLY 包未被原生隐藏；'
      + '启停 / 版本 / 安装状态全走资源；宿主静默失败经插件解析器本地化，资源不可用时仍有非空失败兜底，'
      + `宿主原文优先；${otherCalls} 处非插件调用保持单参原行为；base + en_US 资源齐全且已翻译。`);
    process.exit(0);
  }
  for (const problem of problems) console.log(`  ✗ ${problem}`);
  process.exit(1);
}

main();
