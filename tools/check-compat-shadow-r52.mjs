#!/usr/bin/env node
/**
 * R52-1 门禁：T4 P1 单 C 影子承载 + `compatPush` 接线 + 特性开关（M2 单 surface 原型）。
 *
 * 【R53-4 同步】lead 于 R53 真机验收通过后决定 `DESKTOP_COMPAT_SHADOW_ENABLED` 默认 true；
 * 本门禁 [DEFAULT]/[RUNTIME] 的默认值断言同步为 true，其余约束（单定义 / 空操作回退 /
 * 订阅 / 回退 / 镜像 / 焦点 a11y / 零第三方锚点）不放宽；开关 false 路径仍以夹具显式验证空操作。
 *
 * 受检矩阵：
 *   DEFAULT    特征开关 `DESKTOP_COMPAT_SHADOW_ENABLED` 默认 true，全仓仅一处定义，无置假赋值；
 *              开关 false 时所有 compat 入口（订阅 / 推送 / 回退 / 覆盖 / 动作 / 释放）为空操作。
 *   PROXY      全仓仅一处 `.javaScriptProxy(`（仍在 DesktopNativePluginSurface，仍复用同一
 *              `this.inputOverlayBridge` + `__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__`）；桥类仍保留
 *              overlay 四方法与 `bind`，新增 `bindCompatPush` / `compatPush`；methodList 表达式：
 *              overlay 模式恒为 INPUT_OVERLAY_PROXY_METHODS，设置模式开关 false 为 []、开关 true 为 ['compatPush']。
 *   SUBSCRIBE  只有开关 true + 设置模式 + 文档真正就绪 + 宿主下发 surfaceId/世代时才发 compatSubscribe；
 *              任意一项不满足 → 不订阅并退订；重复 sync 同世代不重发。
 *   RELEASE    退订：release 发 compatUnsubscribe 一次并清状态；二次调用不重发；
 *              stop / restart / fail / onPageBegin / 45s 暖池停放 / 快照未就绪 / 销毁 / 换分区 /
 *              SettingsPane 释放（disposeSharedSettingsProbe / 预热同步）均有调用点。
 *   FALLBACK   unsupported / error / 订阅失败 / 非法 / 超长 / 未知 kind → 整面合成 unsupported 回退树，
 *              shouldMirror() 立即为假 → C 按 R51 原样可见；旧世代迟到推送丢弃不回退。
 *   MOUNT      镜像只在 DesktopNativePluginSurface 的 build Stack 内、`compatShadowCovering()` 之后挂载
 *              `CompatMirrorSurface`（同一 Stack 内同尺寸，不新建第二份 WebView）；SettingsPane 不引用镜像组件。
 *   VISIBILITY 镜像接管时 C 只摘 opacity(0) / hitTest(None) / 可读屏(false) / 可聚焦(false)，不销毁、
 *              不改 enabled；回退时恢复 R51 原行为。无定时器 / 轮询。
 *   ANCHOR     R43 bindSheet 默认、45s 暖池、焦点 / a11y / 零第三方 / 共享探针锚点保留；
 *              SettingsPane 仍只有一处 DesktopNativePluginSurface、零 WebView。
 *
 * 用法：
 *   node tools/check-compat-shadow-r52.mjs
 *   node tools/check-compat-shadow-r52.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets'
};
const ORIGIN = 'https://example.test';
const SURFACE_ID = 'compat:dev';

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

// ───────────────────────────── 源码切片工具 ─────────────────────────────

function matchBrace(src, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') { i += 1; }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (ch === '{') { depth += 1; } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return i; }
    }
    i += 1;
  }
  return -1;
}

function extractMethod(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) { return ''; }
  const open = src.indexOf('{', start);
  if (open < 0) { return ''; }
  const close = matchBrace(src, open);
  if (close < 0) { return ''; }
  return src.slice(start, close + 1);
}

function countOf(src, needle) {
  let count = 0;
  let at = 0;
  while (true) {
    const found = src.indexOf(needle, at);
    if (found < 0) { return count; }
    count += 1;
    at = found + needle.length;
  }
}

// R261：只认实际快照消费方法 consume 内部：READY 收敛语句必须先于唯一的
// syncCompatShadowSubscription 调用，且两句间不得跨块 / 跨 return（允许插入 helper 调用）。
// 不从全文件匹配，避免被其它方法里拼出的相同片段顶替。
function snapshotReadyConvergesBeforeCompatSync(surface) {
  const consume = extractMethod(surface, 'private consume(');
  if (!consume) { return false; }
  const ready = 'if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }';
  const sync = 'this.syncCompatShadowSubscription?.();';
  const syncAt = consume.indexOf(sync);
  if (syncAt < 0 || consume.indexOf(sync, syncAt + sync.length) >= 0) { return false; }
  const readyAt = consume.lastIndexOf(ready, syncAt);
  if (readyAt < 0) { return false; }
  const between = consume.slice(readyAt + ready.length, syncAt)
    .replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return !/[{}]/.test(between) && !/\breturn\b/.test(between);
}

function removeModuleSyntax(code) {
  const lines = code.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && /^\s*import\s/.test(line)) {
      if (/from\s+['"][^'"]+['"]\s*;?\s*$/.test(line) || /^\s*import\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
        continue;
      }
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/from\s+['"][^'"]+['"]/.test(line)) { skipping = false; }
      continue;
    }
    if (/^\s*export\s*\{[^}]*\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
      continue;
    }
    out.push(line.replace(/^(\s*)export\s+/, '$1'));
  }
  return out.join('\n').replace(/\*\/\s*export\s+/g, '*/ ');
}

function sanitizeTs(source) {
  return stripTypeScriptTypes(removeModuleSyntax(source), { mode: 'transform' });
}

// ───────────────────────────── 运行时夹具装载 ─────────────────────────────

function makeConnection() {
  const conn = {};
  const parseCounts = new Map();
  conn.parseCounts = parseCounts;
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s === 'string' && s.length > 0) {
      parseCounts.set(s, (parseCounts.get(s) || 0) + 1);
    }
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      return v !== null && typeof v === 'object' ? v : undefined;
    } catch (_) {
      return undefined;
    }
  };
  conn.getString = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'string') ? o[k] : undefined;
  conn.getNumber = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'number' && Number.isFinite(o[k])) ? o[k] : undefined;
  conn.getBoolean = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'boolean') ? o[k] : undefined;
  conn.getArray = (o, k) => (o && typeof o === 'object' && Array.isArray(o[k])) ? o[k] : undefined;
  conn.getRecord = (o, k) => (o && typeof o === 'object' && conn.isRecord(o[k])) ? o[k] : undefined;
  conn.getField = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined;
  return conn;
}

const CONN_NAMES = ['getArray', 'getBoolean', 'getNumber', 'getString', 'isRecord', 'parseJson', 'getField', 'getRecord'];
const PROTO_NAMES = ['COMPAT_ACTION_TYPES', 'COMPAT_UI_MAX_ID', 'COMPAT_UI_PROTOCOL_VERSION',
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatParsePatch', 'compatParseTree'];
const COORD_NAMES = ['DESKTOP_COMPAT_SHADOW_ENABLED', 'DESKTOP_COMPAT_PUSH_METHODS',
  'DESKTOP_COMPAT_PROXY_GLOBAL', 'DESKTOP_COMPAT_MAX_PUSH_CHARS', 'DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS',
  'DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS', 'desktopCompatShadowArmed', 'desktopCompatSurfaceIdFor',
  'desktopCompatEnvelopeCheck', 'desktopCompatWireAction', 'desktopCompatUnsubscribeScript',
  'desktopCompatSubscribeScript', 'desktopCompatTreeScript', 'desktopCompatStateScript',
  'desktopCompatActionScript', 'DesktopCompatRuntimeCoordinator'];

function loadCore(coordSrc, protocolSrc) {
  const conn = makeConnection();
  const protocolJs = sanitizeTs(protocolSrc);
  const protocol = new Function(...CONN_NAMES,
    `${protocolJs}\nreturn { ${PROTO_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]));
  const coordJs = sanitizeTs(coordSrc);
  const coord = new Function(...CONN_NAMES, ...PROTO_NAMES,
    `${coordJs}\nreturn { ${COORD_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]),
    ...PROTO_NAMES.map((n) => protocol[n]));
  return { protocol, coord, parseCounts: conn.parseCounts };
}

const SURFACE_METHODS = ['settingsCompatProxyMethods', 'fileRowHostEnabled', 'compatShadowChanged',
  'compatShadowReadyToSubscribe', 'syncCompatShadowSubscription', 'releaseCompatShadow',
  'compatPushFromProxy', 'compatSurfaceFallback', 'compatShadowCovering'];

function loadSurfaceHarness(surfaceSrc, coordSrc, protocolSrc) {
  const core = loadCore(coordSrc, protocolSrc);
  let methods = '';
  for (const name of SURFACE_METHODS) {
    const raw = extractMethod(surfaceSrc, `private ${name}(`);
    if (!raw) { throw new Error(`surface method missing: ${name}`); }
    methods += raw.replace(/^private\s+/, '') + '\n';
  }
  const classBody = sanitizeTs(`class Harness {\n${methods}\n  current(): boolean { return true; }\n}`);
  const factory = new Function('__conn', '__scripts', '__constants', '__initialFlag', `
    const { getArray, getBoolean, getNumber, getString, isRecord, parseJson, getField, getRecord } = __conn;
    const { desktopCompatEnvelopeCheck, desktopCompatWireAction, desktopCompatSubscribeScript,
      desktopCompatUnsubscribeScript } = __scripts;
    const { DESKTOP_COMPAT_PUSH_METHODS, DESKTOP_COMPAT_MAX_PUSH_CHARS,
      DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS, MODE_SETTINGS, MODE_CONVERSATION_NODE, STATE_READY } = __constants;
    const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS = MODE_SETTINGS;
    const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE = MODE_CONVERSATION_NODE;
    const BuildProfile = { DEBUG: false };
    function desktopNativePluginSurfaceMode(value) {
      return value === MODE_CONVERSATION_NODE ? MODE_CONVERSATION_NODE : MODE_SETTINGS;
    }
    let DESKTOP_COMPAT_SHADOW_ENABLED = __initialFlag;
    ${classBody}
    return { Harness, setFlag(v) { DESKTOP_COMPAT_SHADOW_ENABLED = v; } };
  `);
  return factory(makeConnection(), core.coord, {
    DESKTOP_COMPAT_PUSH_METHODS: core.coord.DESKTOP_COMPAT_PUSH_METHODS,
    DESKTOP_COMPAT_MAX_PUSH_CHARS: core.coord.DESKTOP_COMPAT_MAX_PUSH_CHARS,
    DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS: core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS,
    MODE_SETTINGS: 'settings',
    MODE_CONVERSATION_NODE: 'conversation-node',
    STATE_READY: 'ready'
  }, false);
}

function readyTree(generation, surfaceId = SURFACE_ID) {
  return {
    v: 1, surfaceId, seq: 1, generation, status: 'ready', nodes: [{ id: 'n1' }]
  };
}

function makeSurfaceHarness(harness, flag) {
  harness.setFlag(flag);
  const s = new harness.Harness();
  s.mode = 'settings';
  s.nativeFileRowHost = false;
  s.alive = true;
  s.readyDoc = true;
  s.controllerAttached = true;
  s.surfaceState = 'ready';
  s.origin = ORIGIN;
  s.compatShadowSurfaceId = SURFACE_ID;
  s.compatShadowGeneration = 1;
  s.compatShadowMirror = false;
  s.compatShadowTree = readyTree(1);
  s.compatSubscribed = false;
  s.compatSubscribeSurfaceId = '';
  s.compatSubscribeGeneration = 0;
  s.compatSubscribeToken = 0;
  s.compatInboundRejects = 0;
  s.revision = 1;
  s.documentEpoch = 1;
  s.pushes = [];
  s.fallbacks = [];
  s.jsCalls = [];
  s.jsResults = [];
  s.onCompatPush = function onCompatPush(raw) { this.pushes.push(raw); };
  s.onCompatShadowFallback = function onCompatShadowFallback(reason) { this.fallbacks.push(reason); };
  s.controller = {
    runJavaScript: (script) => {
      s.jsCalls.push(script);
      const next = s.jsResults.length > 0 ? s.jsResults.shift() : JSON.stringify({
        status: 'ready', reason: '', enabled: true, pushAvailable: true
      });
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    }
  };
  return s;
}

function tick() {
  return new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

function runPage(script, api, origin = ORIGIN) {
  const sandbox = { window: { location: { origin } } };
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__ = api;
  return vm.runInNewContext(script, sandbox);
}

function makePageApi(records, meta) {
  return {
    mode: 'settings',
    compatSubscribe: (req) => {
      records.push(['subscribe', req]);
      return meta || { enabled: true, status: 'ready', reason: '', pushAvailable: true };
    },
    compatUnsubscribe: () => {
      records.push(['unsubscribe']);
      return { enabled: true };
    },
    compatTree: (since) => {
      records.push(['tree', since]);
      return { status: 'ready', rev: 4 };
    },
    compatState: () => {
      records.push(['state']);
      return { status: 'ready' };
    },
    compatAction: (action) => {
      records.push(['action', action]);
      return { ok: true, accepted: true, seq: 5 };
    }
  };
}

function hostcoreTree(surfaceId = SURFACE_ID, generation = 1, rev = 1) {
  return {
    v: 1, type: 'tree', surfaceId, generation, rev, seq: 1, status: 'ready',
    nodes: [
      { id: 'root', parentId: '', kind: 'heading', text: 'General settings' },
      { id: 'sec1', parentId: 'root', kind: 'section', label: 'General' },
      { id: 'item-a', parentId: 'sec1', kind: 'list-item', label: 'Startup' },
      { id: 'sw1', parentId: 'item-a', kind: 'switch', label: 'Enable', checked: true },
      { id: 'sel1', parentId: 'sec1', kind: 'select', label: 'Mode', value: 'b',
        options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
      { id: 'inp1', parentId: 'sec1', kind: 'text-input', label: 'Name', value: 'x' },
      { id: 'btn1', parentId: 'sec1', kind: 'button', label: 'Save' }
    ]
  };
}

// ───────────────────────────── 主校验 ─────────────────────────────

async function validate(src) {
  const problems = [];
  const check = (cond, tag, msg) => { if (!cond) { problems.push(`${tag} ${msg}`); } };
  const { pane, surface, coordinator, mirror } = src;

  // ── DEFAULT：开关默认 true（R53-4 lead 决定），全仓唯一，无置假赋值 ──
  check(/export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;/.test(coordinator),
    '[DEFAULT]', 'DESKTOP_COMPAT_SHADOW_ENABLED 默认必须为 true');
  check(!/DESKTOP_COMPAT_SHADOW_ENABLED[^\n]{0,12}默认\s*.?(?:false|关闭|关)/.test(coordinator) &&
    !/兼容影子[^\n]{0,28}默认\s*(?:false|关闭|关)/.test(coordinator + surface + pane),
    '[DEFAULT]', '兼容镜像注释与默认开启的开关冲突');
  const defCount = countOf(coordinator, 'DESKTOP_COMPAT_SHADOW_ENABLED') >= 1
    ? (coordinator.match(/export const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length
    + (surface.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length
    + (pane.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length
    + (mirror.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length
    : 0;
  check(defCount === 1, '[DEFAULT]', `特征开关只能有一处定义，实际 ${defCount}`);
  check(!/DESKTOP_COMPAT_SHADOW_ENABLED\s*(?::\s*boolean)?\s*=\s*false\s*;/.test(coordinator + surface + pane + mirror),
    '[DEFAULT]', '不得存在把特征开关置假的赋值 / 关闭路径');
  check(/export const DESKTOP_COMPAT_PUSH_METHOD: string = 'compatPush';/.test(coordinator) &&
    /export const DESKTOP_COMPAT_PUSH_METHODS: string\[\] = \['compatPush'\];/.test(coordinator),
  '[DEFAULT]', '单一代理新增方法名必须且只能是 compatPush');

  // ── PROXY：全仓仅一处 javaScriptProxy，同一桥对象 / 同一全局名 ──
  const proxyTotal = countOf(surface, '.javaScriptProxy(') + countOf(pane, '.javaScriptProxy(') +
    countOf(mirror, '.javaScriptProxy(') + countOf(coordinator, '.javaScriptProxy(');
  check(proxyTotal === 1 && countOf(surface, '.javaScriptProxy(') === 1,
    '[PROXY]', `全仓必须只有一处 javaScriptProxy，实际 ${proxyTotal}`);
  check(surface.includes(".javaScriptProxy({ object: this.inputOverlayBridge, name: '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__',"),
    '[PROXY]', '单一 javaScriptProxy 必须仍复用 inputOverlayBridge + __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__');
  const bridge = extractMethod(surface, 'class DesktopNativePluginInputOverlayBridge');
  check(bridge.length > 0 && bridge.includes('bind(') &&
    bridge.includes('bindCompatPush(handler: (raw: string) => void): void {') &&
    bridge.includes('compatPush(json: string): void {'),
  '[PROXY]', '同一桥对象须保留 bind 并新增 bindCompatPush / compatPush');
  check(surface.includes('this.inputOverlayBridge.bind((') &&
    surface.includes('this.inputOverlayBridge.bindCompatPush((raw: string): void => this.compatPushFromProxy(raw));'),
  '[PROXY]', 'aboutToAppear 须保留既有 bind 并绑定 compatPush');
  const proxyMethods = extractMethod(surface, 'private surfaceProxyMethods(');
  check(surface.includes('methodList: this.surfaceProxyMethods()') &&
    !/methodList:[^\n]*\n/.test(surface.slice(surface.indexOf('methodList:'), surface.indexOf('methodList:') + 200)
      .split('controller: this.controller')[0]) &&
    proxyMethods.includes('if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; }') &&
    proxyMethods.includes('if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; }') &&
    proxyMethods.includes('return this.settingsCompatProxyMethods?.() ?? [];'),
  '[PROXY]', 'methodList 仍须是单行委托 surfaceProxyMethods：overlay 恒四项、file-row opt-in 清单、非 overlay 走兼容方法清单');

  // ── SCOPE：所有 compat 入口首行 flag 守卫 + 无定时器 + 不按插件名分支 ──
  const guarded = [
    ['surface', surface, ['private settingsCompatProxyMethods(', 'private compatShadowChanged(',
      'private compatShadowReadyToSubscribe(', 'private syncCompatShadowSubscription(',
      'private releaseCompatShadow(', 'private compatPushFromProxy(',
      'private compatSurfaceFallback(', 'private compatMirrorAction(', 'private compatShadowCovering(']],
    ['pane', pane, ['private compatShadowDesiredSurfaceId(', 'private syncCompatShadowRuntime(',
      'private releaseCompatShadowRuntime(', 'private acceptCompatShadowPush(',
      'private acceptCompatShadowFallback(']]
  ];
  for (const [where, text, markers] of guarded) {
    for (const marker of markers) {
      const body = extractMethod(text, marker);
      check(body.length > 0, '[SCOPE]', `${where} 缺失方法 ${marker}`);
      if (body.length > 0) {
        let scopeBody = body;
        if (where === 'surface' && marker === 'private compatPushFromProxy(') {
          scopeBody = scopeBody.replace(
            /^private compatPushFromProxy\(raw: string\): void \{\n(?:\s*\/\/[^\n]*\n)?\s*if \(this\.fileRowHostEnabled\(\)\) \{\n\s*this\.fileRowCompatPushFromProxy\(raw\);\n\s*return;\n\s*\}\n(?:\s*if \(BuildProfile\.DEBUG && desktopNativePluginSurfaceMode\(this\.mode\) === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE\) \{\n\s*this\.qaFileRow\('surface\.pushNative', 'res=optout ' \+ this\.qaFileRowDetailLine\(\)\);\n\s*\}\n)?/,
            'private compatPushFromProxy(raw: string): void {\n');
        }
        const firstLines = scopeBody.slice(0, 240);
        check(/if \(!DESKTOP_COMPAT_SHADOW_ENABLED\) \{ return/.test(firstLines),
          '[SCOPE]', `${where} ${marker} 首段缺少开关守卫（开关关闭必须空操作）`);
      }
    }
  }
  check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(coordinator),
    '[SCOPE]', '协调器不得引入定时器 / 轮询');
  for (const marker of ['private syncCompatShadowSubscription(', 'private releaseCompatShadow(',
    'private compatShadowChanged(', 'private compatShadowReadyToSubscribe(']) {
    const body = extractMethod(surface, marker);
    check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(body),
      '[SCOPE]', `surface ${marker} 不得引入定时器 / 轮询`);
  }
  for (const marker of ['private syncCompatShadowRuntime(', 'private compatShadowDesiredSurfaceId(',
    'private releaseCompatShadowRuntime(']) {
    const body = extractMethod(pane, marker);
    check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(body),
      '[SCOPE]', `pane ${marker} 不得引入定时器 / 轮询`);
  }
  check(!/deveco/i.test(coordinator), '[SCOPE]', '协调器不得按插件包名 / 特定插件分支');
  check(countOf(surface, 'desktopCompatSubscribeScript(') === 1 &&
    extractMethod(surface, 'private syncCompatShadowSubscription(').includes('desktopCompatSubscribeScript('),
  '[SCOPE]', 'compatSubscribe 脚本只能由 syncCompatShadowSubscription 唯一发出');
  check(countOf(surface, 'desktopCompatUnsubscribeScript(') === 1 &&
    extractMethod(surface, 'private releaseCompatShadow(').includes('desktopCompatUnsubscribeScript('),
  '[SCOPE]', 'compatUnsubscribe 脚本只能由 releaseCompatShadow 唯一发出');

  // ── MOUNT：镜像宿主挂在 surface 同一 Stack 内、受 covering 守卫；pane 不引用镜像组件 ──
  check(surface.includes('if (this.compatShadowCovering()) {\n          Stack() {\n            CompatMirrorSurface({'),
    '[MOUNT]', '镜像宿主必须由 compatShadowCovering() 守卫挂在 surface 的 build Stack 内');
  check(surface.includes('mirrorEnabled: true,\n              tree: this.compatShadowTree,'),
    '[MOUNT]', '镜像宿主须传 mirrorEnabled:true 与 compatShadowTree');
  check(!pane.includes('CompatMirrorSurface') && !pane.includes('CompatNodeView'),
    '[MOUNT]', 'SettingsPane 不得直接引用 CompatMirrorSurface / CompatNodeView（R51-2 SCOPE）');
  check(!mirror.includes(' Web(') && !mirror.includes('.javaScriptProxy(') && !pane.includes(' Web('),
    '[MOUNT]', '镜像组件 / SettingsPane 不得新建 WebView 或代理');
  check(countOf(surface, ' Web({') === 1 && countOf(pane, 'DesktopNativePluginSurface({') === 1,
    '[MOUNT]', '常驻 C 只能有一份 WebView / 一处挂载');
  const covering = extractMethod(surface, 'private compatShadowCovering(');
  check(covering.includes('if (!this.compatSubscribed || !this.compatShadowMirror) { return false; }') &&
    covering.includes("if (this.compatShadowTree.status !== 'ready' || this.compatShadowTree.nodes.length === 0) { return false; }") &&
    covering.includes('if (this.compatShadowTree.generation !== this.compatShadowGeneration) { return false; }'),
  '[MOUNT]', 'compatShadowCovering 须校验订阅/镜像/世代/ready/非空');

  // ── VISIBILITY：opacity0 覆盖 + 命中/焦点/读屏摘除（回退时恢复原值） ──
  check(countOf(surface, 'if (this.compatShadowCovering?.() === true) { return 0; }') === 1 &&
    countOf(surface, 'if (this.compatShadowCovering?.() === true) { return HitTestMode.None; }') === 1 &&
    countOf(surface, 'if (this.compatShadowCovering?.() === true) { return false; }') === 2,
  '[VISIBILITY]', 'C 覆盖期须摘 opacity(0)/hitTest(None)/accessible(false)/focusable(false) 四处');
  check(!/\.enabled\s*\(\s*!this\.compatShadow/.test(surface),
    '[VISIBILITY]', '镜像接管期不得用 enabled(false) 冻结 C');
  check(surface.includes('.backgroundColor($r(\'app.color.desktop_surface_layer1\'))'),
    '[VISIBILITY]', '镜像宿主须有不透明底（opacity0 影子下不漏出底下的透明根）');

  // ── LIFECYCLE：surface 各退场/重启/停放/未就绪路径释放；pane 同步/释放锚点 ──
  check(extractMethod(surface, 'aboutToDisappear(): void {').includes('this.releaseCompatShadow?.();'),
    '[LIFECYCLE]', 'surface aboutToDisappear 未释放兼容影子');
  check(extractMethod(surface, 'private restart(): void {').includes('this.releaseCompatShadow?.();'),
    '[LIFECYCLE]', 'surface restart 未释放兼容影子');
  check(extractMethod(surface, 'private fail(): void {').includes('this.releaseCompatShadow?.();'),
    '[LIFECYCLE]', 'surface fail 未释放兼容影子');
  const pageBeginAt = surface.indexOf('.onPageBegin((event: OnPageBeginEvent): void => {');
  check(pageBeginAt > 0 && surface.slice(pageBeginAt, pageBeginAt + 5000).includes('this.releaseCompatShadow?.();'),
    '[LIFECYCLE]', 'onPageBegin（新文档）未释放兼容影子');
  check(extractMethod(surface, 'private poolParkChanged(): void {').includes('this.releaseCompatShadow?.();') &&
    extractMethod(surface, 'private poolParkChanged(): void {').includes('this.syncCompatShadowSubscription?.();'),
  '[LIFECYCLE]', '45s 暖池停放切换未释放 / 重订阅兼容影子');
  check(surface.includes('if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { this.releaseCompatShadow?.(); }'),
    '[LIFECYCLE]', '快照未就绪（!snapshot.ready）未释放兼容影子');
  check(snapshotReadyConvergesBeforeCompatSync(surface),
    '[LIFECYCLE]', '快照就绪（ready）未收敛兼容订阅');
  check(extractMethod(surface, 'private activateSurfaceDocument(').includes('this.syncCompatShadowSubscription?.();'),
    '[LIFECYCLE]', 'activateSurfaceDocument 未收敛兼容订阅');
  check(extractMethod(pane, 'private syncSharedSettingsProbePresence(): void {').includes('this.syncCompatShadowRuntime();'),
    '[LIFECYCLE]', 'SettingsPane 在场同步未收敛影子运行时');
  check(extractMethod(pane, 'private syncPluginSurfacePrewarmForSection(): void {').includes('this.syncCompatShadowRuntime();'),
    '[LIFECYCLE]', 'SettingsPane 换分区 / 预热同步未收敛影子运行时');
  check(extractMethod(pane, 'private disposeSharedSettingsProbe(): void {').includes('this.releaseCompatShadowRuntime();'),
    '[LIFECYCLE]', 'SettingsPane 关闭 / 销毁（disposeSharedSettingsProbe）未释放影子运行时');
  check(pane.includes('aboutToDisappear(): void {\n    this.cancelDomainRefresh();\n  }'),
    '[LIFECYCLE]', 'SettingsPane aboutToDisappear 锚点被改（r25 回归）');
  check(pane.includes('private onSectionChanged(): void {\n    this.requestDomainRefresh();\n  }'),
    '[LIFECYCLE]', 'SettingsPane onSectionChanged 锚点被改（r26 回归）');
  check(extractMethod(pane, 'private compatShadowDesiredSurfaceId(): string {').includes('poolParked: this.poolParkedNow() || this.settingsSurfacePoolParkingNow(),') &&
    extractMethod(pane, 'private compatShadowDesiredSurfaceId(): string {').includes('overlayDormant: this.overlayDormantNow(),') &&
    extractMethod(pane, 'private compatShadowDesiredSurfaceId(): string {').includes('panelVisible: this.domainPanelVisible'),
  '[LIFECYCLE]', '影子资格须纳入 45s 暖池停放 / overlay 休眠 / 面板可见性');

  // ── ANCHOR：R43 / 暖池 / 焦点 / a11y / 零第三方 / 共享探针锚点保留 ──
  check(pane.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    pane.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),') &&
    pane.includes('sharedSettingsProbe: true,') &&
    pane.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    pane.includes('poolParked: this.poolParkedNow(),') &&
    pane.includes('embeddedSettingsHost: true,') &&
    pane.includes('embeddedRecoveryHost: true,') &&
    pane.includes('@StorageProp(\'dshPluginCompatible\')') &&
    pane.includes('liteSettingsUrl: this.settingsLiteUrl(),'),
  '[ANCHOR]', 'SettingsPane 既有常驻 C / 共享探针 / 暖池 / 零第三方 / lite 锚点被改');
  check(pane.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)') &&
    pane.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)') &&
    pane.includes('.accessibilityLevel(this.pluginOriginalSurfaceActive() ? \'auto\' : \'no-hide-descendants\')'),
  '[ANCHOR]', 'SettingsPane 常驻面外层可见性 / 命中 / 读屏锚点被改');
  check(surface.includes('@Prop @Watch(\'poolParkChanged\') poolParked: boolean = false;') &&
    surface.includes('if (this.hiddenProbeSurface) { return HitTestMode.None; }') &&
    countOf(surface, 'if (this.hiddenProbeSurface) { return false; }') >= 2 &&
    surface.includes('accessibilityLevel(this.webAccessible() ? \'auto\' : \'no-hide-descendants\')'),
  '[ANCHOR]', 'surface 暖池 @Watch / hiddenProbeSurface 命中 / 焦点 / a11y 锚点被改');

  // ── 动态夹具 ──
  try {
    await runFixtures(src, problems);
  } catch (err) {
    problems.push(`[RUNTIME] 夹具装载 / 执行异常: ${err && err.message ? err.message : String(err)}`);
  }

  return problems;
}

async function runFixtures(src, problems) {
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);
  const { coord, protocol, parseCounts } = loadCore(src.coordinator, src.protocol);

  // 1) 默认常量
  if (coord.DESKTOP_COMPAT_SHADOW_ENABLED !== true) {
    push('[RUNTIME]', '加载后的 DESKTOP_COMPAT_SHADOW_ENABLED 必须为 true');
  }
  if (protocol.COMPAT_UI_PROTOCOL_VERSION !== 1) {
    push('[RUNTIME]', '协议版本夹具漂移');
  }

  // 2) 纯函数：surfaceId 生成
  const idCases = [
    ['devtools', 'compat:devtools'],
    ['a.b_c:d/e@f-1', 'compat:a.b_c:d/e@f-1'],
    ['', ''],
    ['@first', ''],
    ['a"b', ''],
    ['a\nb', ''],
    ['a b', ''],
    ['x'.repeat(200), '']
  ];
  for (const [input, expected] of idCases) {
    const got = coord.desktopCompatSurfaceIdFor(input);
    if (got !== expected) {
      push('[RUNTIME]', `surfaceId(${JSON.stringify(input.slice(0, 16))}) 期望 ${JSON.stringify(expected)} 实得 ${JSON.stringify(got)}`);
    }
  }

  // 3) 纯函数：入场信号
  const baseSignals = {
    pluginCompatible: true, desktopShortcuts: true, hostUrlReady: true, surfaceMounted: true,
    prewarmSuspended: false, surfaceActive: true, poolParked: false, overlayDormant: false,
    panelVisible: true
  };
  if (coord.desktopCompatShadowArmed(baseSignals) !== true) {
    push('[RUNTIME]', '全部信号满足时 desktopCompatShadowArmed 应为 true');
  }
  const antiKeys = {
    pluginCompatible: false, desktopShortcuts: false, hostUrlReady: false, surfaceMounted: false,
    prewarmSuspended: true, surfaceActive: false, poolParked: true, overlayDormant: true,
    panelVisible: false
  };
  for (const key of Object.keys(antiKeys)) {
    const signals = Object.assign({}, baseSignals);
    signals[key] = antiKeys[key];
    if (coord.desktopCompatShadowArmed(signals) !== false) {
      push('[RUNTIME]', `信号 ${key} 不满足时不应武装影子`);
    }
  }

  // 4) 注入脚本：页面沙箱夹具（同源守卫 / API 探测 / 结果回传）
  {
    const records = [];
    const api = makePageApi(records);
    const sub = coord.desktopCompatSubscribeScript(ORIGIN, SURFACE_ID, 3);
    const subResult = runPage(sub, api);
    const meta = JSON.parse(subResult);
    if (meta.status !== 'ready' || meta.enabled !== true || meta.pushAvailable !== true) {
      push('[RUNTIME]', `compatSubscribe 脚本回执异常: ${subResult}`);
    }
    if (records.length !== 1 || records[0][0] !== 'subscribe' ||
      records[0][1].surfaceId !== SURFACE_ID || records[0][1].generation !== 3 ||
      records[0][1].sinkName !== '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__') {
      push('[RUNTIME]', 'compatSubscribe 脚本调用参数不符（surfaceId/generation/sinkName）');
    }
    if (runPage(sub, api, 'https://evil.test') !== 'origin') {
      push('[RUNTIME]', 'compatSubscribe 脚本缺少同源守卫');
    }
    if (runPage(sub, undefined) !== 'no-api') {
      push('[RUNTIME]', 'compatSubscribe 脚本缺少 API 探测');
    }
    const unsub = coord.desktopCompatUnsubscribeScript(ORIGIN);
    const unsubResult = runPage(unsub, api);
    if (unsubResult !== 'on' || records[records.length - 1][0] !== 'unsubscribe') {
      push('[RUNTIME]', `compatUnsubscribe 脚本未调用 compatUnsubscribe（got ${unsubResult}）`);
    }
    if (runPage(unsub, api, 'https://evil.test') !== 'origin') {
      push('[RUNTIME]', 'compatUnsubscribe 脚本缺少同源守卫');
    }
    const treeResult = runPage(coord.desktopCompatTreeScript(ORIGIN, 2), api);
    if (!/\"rev\":4/.test(treeResult) || records[records.length - 1][0] !== 'tree' ||
      records[records.length - 1][1] !== 2) {
      push('[RUNTIME]', 'compatTree 脚本未带 sinceRev 或回传异常');
    }
    const stateResult = runPage(coord.desktopCompatStateScript(ORIGIN), api);
    if (stateResult !== JSON.stringify({ status: 'ready' })) {
      push('[RUNTIME]', 'compatState 脚本回传异常');
    }
    const actionWire = JSON.stringify({ nodeId: 'btn1', type: 'click' });
    const actionResult = runPage(coord.desktopCompatActionScript(ORIGIN, actionWire), api);
    const actionParsed = JSON.parse(actionResult);
    const last = records[records.length - 1];
    if (last[0] !== 'action' || last[1].nodeId !== 'btn1' || last[1].type !== 'click' ||
      actionParsed.accepted !== true || actionParsed.seq !== 5) {
      push('[RUNTIME]', 'compatAction 脚本未把 wire JSON 交给页面兼容桥');
    }
    // 同一真实动作脚本回放：合法回执 ok/accepted 同真或同假且 seq 为 >=0 的安全整数；
    // 缺字段 / 非布尔 / 二者不一致 / seq 非安全整数或负数一律 'bad-return'。
    const actionOkCases = [
      ['同真正数 seq', { ok: true, accepted: true, seq: 5 }, { ok: true, accepted: true, seq: 5 }],
      ['同假零 seq', { ok: false, accepted: false, seq: 0 }, { ok: false, accepted: false, seq: 0 }],
      ['同真零 seq', { ok: true, accepted: true, seq: 0 }, { ok: true, accepted: true, seq: 0 }],
      ['同假正数 seq', { ok: false, accepted: false, seq: 9 }, { ok: false, accepted: false, seq: 9 }],
      ['同真最大安全整数 seq', { ok: true, accepted: true, seq: Number.MAX_SAFE_INTEGER },
        { ok: true, accepted: true, seq: Number.MAX_SAFE_INTEGER }]
    ];
    for (const [name, ret, expected] of actionOkCases) {
      const okApi = makePageApi([]);
      okApi.compatAction = () => ret;
      const replay = runPage(coord.desktopCompatActionScript(ORIGIN, actionWire), okApi);
      let got;
      try { got = JSON.parse(replay); } catch (_) { got = undefined; }
      if (!got || got.ok !== expected.ok || got.accepted !== expected.accepted || got.seq !== expected.seq) {
        push('[RUNTIME]', `compatAction 合法回执（${name}）回放异常: ${replay}`);
      }
    }
    const actionBadCases = [
      ['缺少 ok', { accepted: true, seq: 1 }],
      ['缺少 accepted', { ok: true, seq: 1 }],
      ['同时缺少 ok/accepted', { seq: 1 }],
      ['缺少 seq', { ok: true, accepted: true }],
      ['ok 为数字', { ok: 1, accepted: true, seq: 1 }],
      ['accepted 为数字', { ok: true, accepted: 1, seq: 1 }],
      ['ok/accepted 为字符串', { ok: 'true', accepted: 'true', seq: 1 }],
      ['ok/accepted 为 null', { ok: null, accepted: null, seq: 1 }],
      ['ok 真 accepted 假', { ok: true, accepted: false, seq: 1 }],
      ['ok 假 accepted 真', { ok: false, accepted: true, seq: 1 }],
      ['seq 为小数', { ok: true, accepted: true, seq: 1.5 }],
      ['seq 为负数', { ok: true, accepted: true, seq: -1 }],
      ['seq 为 NaN', { ok: true, accepted: true, seq: Number.NaN }],
      ['seq 为 Infinity', { ok: true, accepted: true, seq: Number.POSITIVE_INFINITY }],
      ['seq 超出安全整数', { ok: true, accepted: true, seq: Number.MAX_SAFE_INTEGER + 1 }],
      ['seq 为字符串', { ok: true, accepted: true, seq: '5' }],
      ['返回 null', null],
      ['返回非对象', 'ok']
    ];
    for (const [name, ret] of actionBadCases) {
      const badApi = makePageApi([]);
      badApi.compatAction = () => ret;
      const replay = runPage(coord.desktopCompatActionScript(ORIGIN, actionWire), badApi);
      if (replay !== 'bad-return') {
        push('[RUNTIME]', `compatAction 非法回执（${name}）应返回 bad-return，实得 ${replay}`);
      }
    }
    // 第三参正整数票据：页面脚本向 api.compatAction 传两个实参（wire + 票据）；
    // 仅 r.deferred===true 时在原回执字段上追加 deferred:true，旧宿主未加时保持原样。
    const makeActionArgsApi = (argsSink, result) => ({
      mode: 'settings',
      compatAction: (...args) => {
        argsSink.push(args);
        return result;
      }
    });
    const parseActionReply = (raw) => {
      try { return JSON.parse(raw); } catch (_) { return undefined; }
    };
    {
      const calls = [];
      const deferredReply = runPage(coord.desktopCompatActionScript(ORIGIN, actionWire, 42),
        makeActionArgsApi(calls, { ok: true, accepted: true, seq: 7, reason: 'queued', deferred: true }));
      const deferredParsed = parseActionReply(deferredReply);
      if (calls.length !== 1 || calls[0].length !== 2 || calls[0][0].nodeId !== 'btn1' ||
        calls[0][0].type !== 'click' || calls[0][1] !== 42) {
        push('[RUNTIME]', 'compatAction 带正整数票据时须向 compatAction 传两个实参（wire + 票据）');
      }
      if (!deferredParsed || deferredParsed.ok !== true || deferredParsed.accepted !== true ||
        deferredParsed.seq !== 7 || deferredParsed.reason !== 'queued' ||
        deferredParsed.deferred !== true || Object.keys(deferredParsed).length !== 5) {
        push('[RUNTIME]', `compatAction 票据 + r.deferred===true 应仅追加 deferred:true: ${deferredReply}`);
      }
    }
    {
      const nonDeferredCases = [
        ['旧宿主无字段', { ok: true, accepted: true, seq: 5, reason: 'done' }],
        ['deferred 为 false', { ok: true, accepted: true, seq: 5, reason: 'done', deferred: false }],
        ['deferred 为数字', { ok: true, accepted: true, seq: 5, reason: 'done', deferred: 1 }],
        ['deferred 为字符串', { ok: true, accepted: true, seq: 5, reason: 'done', deferred: 'true' }]
      ];
      for (const [name, ret] of nonDeferredCases) {
        const calls = [];
        const reply = runPage(coord.desktopCompatActionScript(ORIGIN, actionWire, 13),
          makeActionArgsApi(calls, ret));
        const parsed = parseActionReply(reply);
        if (calls.length !== 1 || calls[0].length !== 2 || calls[0][1] !== 13) {
          push('[RUNTIME]', `compatAction 带正整数票据时须传两参（${name}）`);
        }
        if (!parsed || parsed.ok !== true || parsed.accepted !== true || parsed.seq !== 5 ||
          parsed.reason !== 'done' || Object.keys(parsed).length !== 4) {
          push('[RUNTIME]', `compatAction 票据 + 非 deferred:true 回执应保持原样（${name}）: ${reply}`);
        }
      }
    }
    {
      const noTicketCases = [
        ['缺省', (fn) => fn(ORIGIN, actionWire)],
        ['undefined', (fn) => fn(ORIGIN, actionWire, undefined)],
        ['零', (fn) => fn(ORIGIN, actionWire, 0)],
        ['负数', (fn) => fn(ORIGIN, actionWire, -1)],
        ['小数', (fn) => fn(ORIGIN, actionWire, 1.5)],
        ['NaN', (fn) => fn(ORIGIN, actionWire, Number.NaN)],
        ['Infinity', (fn) => fn(ORIGIN, actionWire, Number.POSITIVE_INFINITY)],
        ['数字字符串', (fn) => fn(ORIGIN, actionWire, '5')],
        ['普通字符串', (fn) => fn(ORIGIN, actionWire, 'ticket')]
      ];
      for (const [name, buildScript] of noTicketCases) {
        const calls = [];
        const reply = runPage(buildScript(coord.desktopCompatActionScript),
          makeActionArgsApi(calls, { ok: true, accepted: true, seq: 5, reason: 'queued', deferred: true }));
        const parsed = parseActionReply(reply);
        if (calls.length !== 1 || calls[0].length !== 1) {
          push('[RUNTIME]', `compatAction ${name}票据时只允许向 compatAction 传单参`);
        }
        if (!parsed || parsed.ok !== true || parsed.accepted !== true || parsed.seq !== 5 ||
          parsed.reason !== 'queued' || Object.prototype.hasOwnProperty.call(parsed, 'deferred')) {
          push('[RUNTIME]', `compatAction ${name}票据不得透传 deferred 标记: ${reply}`);
        }
      }
    }
  }

  // 5) 动作映射（ArkTS typed action → hostcore wire）
  const wireCases = [
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'click' }, '{"nodeId":"btn1","type":"click","seq":1}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 2, nodeId: 'sw1', type: 'toggle' }, '{"nodeId":"sw1","type":"toggle","seq":2}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 0, nodeId: 'sel1', type: 'select', value: 'b' }, '{"nodeId":"sel1","type":"select","value":"b","seq":0}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 7, nodeId: 'sel1', type: 'select', value: 'a' }, '{"nodeId":"sel1","type":"select","value":"a","seq":7}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: -1, nodeId: 'sel1', type: 'select', value: 'a' }, '{"nodeId":"sel1","type":"select","value":"a"}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'inp1', type: 'edit', value: 'hi' }, '{"nodeId":"inp1","type":"input","value":"hi","commit":true,"seq":1}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'lnk1', type: 'link' }, '{"nodeId":"lnk1","type":"click","seq":1}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'err1', type: 'retry' }, '{"nodeId":"err1","type":"click","seq":1}'],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'edit', value: 5 }, ''],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'openOriginal' }, ''],
    [{ v: 1, surfaceId: 'compat:other', seq: 1, nodeId: 'btn1', type: 'click' }, ''],
    [{ v: 2, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'click' }, ''],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'bad id', type: 'click' }, ''],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'a"b', type: 'click' }, ''],
    [{ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'hack' }, '']
  ];
  for (const [action, expected] of wireCases) {
    const got = coord.desktopCompatWireAction(action, SURFACE_ID);
    if (got !== expected) {
      push('[RUNTIME]', `wireAction(${action.type}) 期望 ${expected} 实得 ${got}`);
    }
  }

  // 6) 信封校验边界
  const envBase = { v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: 1, rev: 1, seq: 0 };
  const envCases = [
    ['', 'empty'],
    ['{', 'invalid-json'],
    [JSON.stringify(Object.assign({}, envBase, { v: 2 })), 'unsupported-version'],
    [JSON.stringify(Object.assign({}, envBase, { type: 'bogus' })), 'invalid-type'],
    [JSON.stringify(Object.assign({}, envBase, { surfaceId: '' })), 'invalid-surface'],
    [JSON.stringify(Object.assign({}, envBase, { generation: 0 })), 'invalid-generation'],
    [JSON.stringify(Object.assign({}, envBase, { rev: -1 })), 'invalid-rev'],
    [JSON.stringify(Object.assign({}, envBase, { seq: 1.5 })), 'invalid-seq'],
    [JSON.stringify(envBase), 'ok']
  ];
  for (const [raw, expectedCode] of envCases) {
    const env = coord.desktopCompatEnvelopeCheck(raw);
    if (env.code !== expectedCode || env.ok !== (expectedCode === 'ok')) {
      push('[RUNTIME]', `envelopeCheck 期望 ${expectedCode} 实得 ${env.code}`);
    }
  }

  // 7) 协调器状态机夹具
  const C = coord.DesktopCompatRuntimeCoordinator;
  const co = new C();
  if (co.shouldMirror() !== false || co.isArmed() !== false) {
    push('[RUNTIME]', '新协调器默认不得武装 / 接管');
  }
  const gen1 = co.armNextGeneration(SURFACE_ID);
  if (gen1 !== 1 || co.currentTree().status !== 'loading' || co.shouldMirror() !== false) {
    push('[RUNTIME]', 'armNextGeneration 后应为 loading 且不接管');
  }
  const envOf = (type, rev, extra) => JSON.stringify(Object.assign(
    { v: 1, type, surfaceId: SURFACE_ID, generation: gen1, rev, seq: rev }, extra || {}));

  const treeRaw = envOf('tree', 1, hostcoreTree(SURFACE_ID, gen1, 1));
  const treeOut = co.acceptPush(treeRaw);
  if (!treeOut.ok || !treeOut.mirrored || treeOut.tree.status !== 'ready' ||
    treeOut.tree.nodes.length !== 7 || co.shouldMirror() !== true) {
    push('[RUNTIME]', `hostcore ready tree 未成功接管（ok=${treeOut.ok} code=${treeOut.code} nodes=${treeOut.tree.nodes.length}）`);
  } else {
    const byId = {};
    for (const n of treeOut.tree.nodes) { byId[n.id] = n; }
    const expect = (cond, msg) => { if (!cond) { push('[RUNTIME]', msg); } };
    expect(byId.root.kind === 'heading' && byId.root.label === 'General settings', 'heading/text 映射不符');
    expect(byId.sec1.kind === 'section', 'section 映射不符');
    expect(byId['item-a'].kind === 'row', '有子节点的 list-item 应映射为 row');
    expect(byId.sw1.kind === 'switch' && byId.sw1.value === true, 'switch checked→value 映射不符');
    expect(byId.sel1.kind === 'select' && byId.sel1.value === 'b' && byId.sel1.options.length === 2, 'select value/options 映射不符');
    expect(byId.inp1.kind === 'text-input' && byId.inp1.value === 'x', 'text-input value 映射不符');
    expect(byId.btn1.kind === 'button', 'button 映射不符');
  }

  // patch：upsert sw1 + 移除 btn1，rev 2
  const patchRaw = envOf('patch', 2, {
    upserts: [{ id: 'sw1', parentId: 'item-a', kind: 'switch', label: 'Enable', checked: false }],
    removedIds: ['btn1']
  });
  const patchOut = co.acceptPush(patchRaw);
  if (!patchOut.ok || !patchOut.mirrored || patchOut.tree.nodes.length !== 6 || co.currentRev() !== 2) {
    push('[RUNTIME]', `patch 未正确应用（ok=${patchOut.ok} code=${patchOut.code} nodes=${patchOut.tree.nodes.length}）`);
  } else {
    const sw = patchOut.tree.nodes.find((n) => n.id === 'sw1');
    if (!sw || sw.value !== false || patchOut.tree.nodes.some((n) => n.id === 'btn1')) {
      push('[RUNTIME]', 'patch 后 sw1.value 应为 false 且 btn1 已移除');
    }
  }

  // ack
  const ackRaw = envOf('ack', 2, { accepted: true });
  const ackOut = co.acceptPush(ackRaw);
  if (!ackOut.ok || ackOut.code !== 'ack' || !co.stats().lastAck || co.stats().lastAck.accepted !== true) {
    push('[RUNTIME]', 'ack 推送未记录到统计');
  }
  for (const [name, raw] of [['tree', treeRaw], ['patch', patchRaw], ['ack', ackRaw]]) {
    const parsedTimes = parseCounts.get(raw) || 0;
    if (parsedTimes !== 1) {
      push('[RUNTIME]', `有效 ${name} 回放外层 raw 应仅解析一次（实际 ${parsedTimes}）`);
    }
  }

  // 旧世代 / 旧 rev 迟到推送：丢弃且不破坏当前镜像
  const staleGen = co.acceptPush(JSON.stringify({
    v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: gen1 + 7, rev: 9, seq: 9, status: 'ready',
    nodes: [{ id: 'zz', parentId: '', kind: 'heading', text: 'late' }]
  }));
  if (staleGen.ok || staleGen.code !== 'stale-envelope' || co.shouldMirror() !== true) {
    push('[RUNTIME]', `旧世代推送应丢弃且不改镜像（code=${staleGen.code}）`);
  }
  const staleRev = co.acceptPush(envOf('patch', 1, {
    upserts: [{ id: 'sw1', parentId: 'item-a', kind: 'switch', label: 'Enable', checked: true }], removedIds: []
  }));
  if (staleRev.ok || staleRev.code !== 'stale-rev' || co.shouldMirror() !== true) {
    push('[RUNTIME]', `旧 rev patch 应丢弃且不改镜像（code=${staleRev.code}）`);
  }

  for (const status of ['ready', 'unsupported']) {
    const old = co.acceptPush(envOf('tree', 1, { status, nodes: hostcoreTree(SURFACE_ID, gen1, 1).nodes }));
    if (old.code !== 'stale-rev' || co.currentRev() !== 2 || !co.shouldMirror()) {
      push('[RUNTIME]', '迟到的 ' + status + ' 全量树不应覆盖新补丁');
    }
  }
  for (const move of [false, true]) {
    const rev = move ? 5 : 3;
    co.acceptPush(envOf('tree', rev, hostcoreTree(SURFACE_ID, gen1, rev)));
    const upserts = [{ id: 'item-a', parentId: 'sec1', kind: 'list-item', label: 'Finished' }];
    if (move) upserts.push({ id: 'sw1', parentId: 'sec1', kind: 'switch', label: 'Enable', checked: true });
    const out = co.acceptPush(envOf('patch', rev + 1, { upserts, removedIds: move ? [] : ['sw1'] }));
    const item = out.tree.nodes.find(n => n.id === 'item-a');
    if (!out.ok || item?.kind !== 'text' || item.label !== 'Finished') {
      push('[RUNTIME]', '最后一个子节点' + (move ? '移走' : '删除') + '后应显示文本');
    }
  }

  const withChild = co.acceptPush(envOf('tree', 7, hostcoreTree(SURFACE_ID, gen1, 7)));
  const withoutChild = co.acceptPush(envOf('patch', 8, { removedIds: ['sw1'], upserts: [] }));
  const restored = co.acceptPush(envOf('patch', 9, {
    removedIds: [], upserts: [{ id: 'sw1', parentId: 'item-a', kind: 'switch', label: 'Enable', checked: true }]
  }));
  for (const [out, expected] of [[withChild, 'row'], [withoutChild, 'text'], [restored, 'row']]) {
    const item = out.tree.nodes.find(n => n.id === 'item-a');
    if (!out.ok || item?.kind !== expected || item.label !== 'Startup') {
      push('[RUNTIME]', '仅子节点改变时保留父项文本和快照，预期 ' + expected);
    }
  }

  const cascade = co.acceptPush(envOf('patch', 10, { removedIds: ['sec1', 'sw1'], upserts: [] }));
  if (!cascade.ok || cascade.tree.nodes.length !== 1 || cascade.tree.nodes[0].id !== 'root') {
    push('[RUNTIME]', '不得为级联删除的列表项合成新节点');
  }

  // unsupported / error / 协议异常 → 整面回退
  const reTree = (gen) => JSON.stringify({
    v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: gen, rev: 1, seq: 1, status: 'ready',
    nodes: hostcoreTree(SURFACE_ID, gen, 1).nodes
  });
  const negativePushes = [
    ['bad-json', '{'],
    ['oversize', 'x'.repeat(coord.DESKTOP_COMPAT_MAX_PUSH_CHARS + 10)],
    ['remote-unsupported', envOf('tree', 3, { status: 'unsupported', fallbackReason: 'no-compat', nodes: [] })],
    ['remote-error', envOf('tree', 3, { status: 'error', fallbackReason: 'boom', nodes: [] })],
    ['checkbox-kind', envOf('tree', 3, {
      status: 'ready',
      nodes: [{ id: 'cb1', parentId: '', kind: 'checkbox', label: 'Agree' }]
    })],
    ['bad-node', envOf('tree', 3, { status: 'ready', nodes: [{ id: '', kind: 'heading' }] })]
  ];
  for (const [name, raw] of negativePushes) {
    const armed = co.armNextGeneration(SURFACE_ID);
    const out = co.acceptPush(raw.replace('"generation":' + gen1, '"generation":' + armed));
    if (out.mirrored !== false || co.shouldMirror() !== false || out.tree.status !== 'unsupported' ||
      !/unsupported/.test(out.tree.status)) {
      push('[RUNTIME]', `${name} 应触发整面 unsupported 回退（code=${out.code} status=${out.tree.status} mirrored=${out.mirrored}）`);
    }
  }
  // patch-without-base：新武装世代先来 patch
  {
    const armed = co.armNextGeneration(SURFACE_ID);
    const out = co.acceptPush(JSON.stringify({
      v: 1, type: 'patch', surfaceId: SURFACE_ID, generation: armed, rev: 2, seq: 2,
      upserts: [], removedIds: []
    }));
    if (out.mirrored !== false || out.tree.status !== 'unsupported') {
      push('[RUNTIME]', '无基线 patch 应回退 unsupported');
    }
  }
  // acceptSurfaceFallback
  {
    const armed = co.armNextGeneration(SURFACE_ID);
    co.acceptPush(JSON.parse(reTree(armed).replace(/"rev":1/, '"rev":1')));
    const out = co.acceptSurfaceFallback('subscribe:unsupported');
    if (out.mirrored !== false || out.tree.status !== 'unsupported' || co.shouldMirror() !== false) {
      push('[RUNTIME]', 'acceptSurfaceFallback 应整面回退');
    }
  }
  // disarm
  {
    co.armNextGeneration(SURFACE_ID);
    co.disarm();
    if (co.isArmed() !== false || co.shouldMirror() !== false || co.currentSurfaceId() !== '' ||
      co.currentTree().status !== 'loading') {
      push('[RUNTIME]', 'disarm 应清空武装 / 树 / surfaceId');
    }
  }
  // 统计字段存在
  const stats = co.stats();
  if (!(stats.pushCount >= 1 && stats.dropCount >= 2 && stats.fallbackCount >= 8)) {
    push('[RUNTIME]', `统计计数异常 push=${stats.pushCount} drop=${stats.dropCount} fallback=${stats.fallbackCount}`);
  }

  // 8) surface 方法夹具（开关 false 全空操作 / 开关 true 才订阅）
  const harness = loadSurfaceHarness(src.surface, src.coordinator, src.protocol);

  // 8a) 开关 false：所有入口空操作
  {
    const s = makeSurfaceHarness(harness, false);
    if (s.settingsCompatProxyMethods().length !== 0) { push('[RUNTIME]', '开关 false 时 methodList 必须为空'); }
    s.compatShadowChanged();
    if (s.jsCalls.length !== 0) { push('[RUNTIME]', '开关 false 时 compatShadowChanged 不得发脚本'); }
    if (s.compatShadowReadyToSubscribe() !== false) { push('[RUNTIME]', '开关 false 时 readyToSubscribe 必须为 false'); }
    s.syncCompatShadowSubscription();
    if (s.jsCalls.length !== 0 || s.compatSubscribed !== false) { push('[RUNTIME]', '开关 false 时 sync 不得订阅'); }
    s.compatSubscribed = true;
    s.releaseCompatShadow();
    if (s.jsCalls.length !== 0 || s.compatSubscribed !== true) {
      push('[RUNTIME]', '开关 false 时 release 不得发脚本或改状态');
    }
    s.compatSubscribed = false;
    s.compatPushFromProxy(JSON.stringify({ v: 1 }));
    if (s.pushes.length !== 0 || s.fallbacks.length !== 0) { push('[RUNTIME]', '开关 false 时 compatPush 必须丢弃'); }
    s.compatSurfaceFallback('x');
    if (s.fallbacks.length !== 0) { push('[RUNTIME]', '开关 false 时 fallback 必须空操作'); }
    s.compatSubscribed = true;
    s.compatShadowMirror = true;
    if (s.compatShadowCovering() !== false) { push('[RUNTIME]', '开关 false 时 compatShadowCovering 必须为 false'); }
    await tick();
    if (s.jsCalls.length !== 0) { push('[RUNTIME]', '开关 false 时异步路径产生脚本调用'); }
  }

  // 8b) 开关 true：methodList 只在设置模式注入 compatPush
  {
    const s = makeSurfaceHarness(harness, true);
    const settingsList = s.settingsCompatProxyMethods();
    if (settingsList.length !== 1 || settingsList[0] !== 'compatPush') {
      push('[RUNTIME]', `开关 true + settings 时 methodList 应为 ['compatPush']（got ${JSON.stringify(settingsList)}）`);
    }
    s.mode = 'input-overlay';
    if (s.settingsCompatProxyMethods().length !== 0) { push('[RUNTIME]', '非设置模式不得注入 compatPush'); }
    s.mode = 'catalog';
    if (s.settingsCompatProxyMethods().length !== 0) { push('[RUNTIME]', 'catalog 模式不得注入 compatPush'); }
  }

  // 8c) 开关 true：订阅资格逐项必需
  {
    const s = makeSurfaceHarness(harness, true);
    if (s.compatShadowReadyToSubscribe() !== true) { push('[RUNTIME]', '全部就绪时 readyToSubscribe 应为 true'); }
    const flips = [
      ['mode', 'other'], ['alive', false], ['readyDoc', false], ['controllerAttached', false],
      ['surfaceState', 'loading'], ['origin', ''], ['compatShadowSurfaceId', ''], ['compatShadowGeneration', 0]
    ];
    for (const [key, value] of flips) {
      const t = makeSurfaceHarness(harness, true);
      t[key] = value;
      if (t.compatShadowReadyToSubscribe() !== false) {
        push('[RUNTIME]', `readyToSubscribe 未把 ${key} 不满足判 false`);
      }
    }
  }

  // 8d) 开关 true：单飞订阅 / 同世代不重发 / 订阅脚本参数 / 失败回退
  {
    const s = makeSurfaceHarness(harness, true);
    s.syncCompatShadowSubscription();
    if (s.jsCalls.length !== 1 || !s.jsCalls[0].includes('compatSubscribe')) {
      push('[RUNTIME]', '首次 sync 应发一次 compatSubscribe 脚本');
    }
    const records = [];
    const pageResult = runPage(s.jsCalls[0], makePageApi(records));
    if (records.length !== 1 || records[0][0] !== 'subscribe' ||
      records[0][1].surfaceId !== SURFACE_ID || records[0][1].generation !== 1) {
      push('[RUNTIME]', '订阅脚本未带当前 surfaceId / 世代');
    }
    await tick();
    if (s.compatSubscribed !== true || s.compatSubscribeSurfaceId !== SURFACE_ID ||
      s.compatSubscribeGeneration !== 1 || s.fallbacks.length !== 0) {
      push('[RUNTIME]', `订阅回执 ready 后状态异常（sub=${s.compatSubscribed} fallbacks=${s.fallbacks.join(',')}）`);
    }
    s.syncCompatShadowSubscription();
    if (s.jsCalls.length !== 1) { push('[RUNTIME]', '同 surfaceId/世代重复 sync 不得重发脚本'); }

    // 换世代：先退订旧世代，再订阅新世代
    s.compatShadowGeneration = 2;
    s.jsResults.push(JSON.stringify({ status: 'ready', reason: '', enabled: true, pushAvailable: true }));
    s.compatShadowChanged();
    if (s.jsCalls.length !== 3 || !s.jsCalls[1].includes('compatUnsubscribe') ||
      !s.jsCalls[2].includes('compatSubscribe')) {
      push('[RUNTIME]', `换世代应先退订再订阅（calls=${s.jsCalls.length}）`);
    }
    await tick();
    if (s.compatSubscribeGeneration !== 2) { push('[RUNTIME]', '换世代后未记录新世代'); }

    // 空 surfaceId：退订并清状态；再次 release 不重发
    s.compatShadowSurfaceId = '';
    s.compatShadowChanged();
    const afterEmpty = s.jsCalls.length;
    const unsubResult = runPage(s.jsCalls[afterEmpty - 1], makePageApi([]));
    if (!s.jsCalls[afterEmpty - 1].includes('compatUnsubscribe') || unsubResult !== 'on' ||
      s.compatSubscribed !== false || s.compatSubscribeGeneration !== 0) {
      push('[RUNTIME]', `surfaceId 清空后应退订并清状态（scripts=${afterEmpty}）`);
    }
    s.releaseCompatShadow();
    if (s.jsCalls.length !== afterEmpty) { push('[RUNTIME]', '重复 release 不得重发退订脚本'); }
  }

  // 8e) 订阅失败 → onCompatShadowFallback
  {
    const failures = [
      ['no-api', (s) => { s.jsResults.push('no-api'); }, 'subscribe-no-api'],
      ['no-meta', (s) => { s.jsResults.push('no-meta'); }, 'subscribe-no-meta'],
      ['unsupported-meta', (s) => { s.jsResults.push(JSON.stringify({ status: 'unsupported', reason: 'checkbox' })); }, 'subscribe:unsupported:checkbox'],
      ['rejected', (s) => { s.jsResults.push(new Error('gone')); }, 'subscribe-rejected'],
      ['empty-result', (s) => { s.jsResults.push(''); }, 'subscribe-empty']
    ];
    for (const [name, setup, expected] of failures) {
      const s = makeSurfaceHarness(harness, true);
      setup(s);
      s.syncCompatShadowSubscription();
      await tick();
      await tick();
      if (!s.fallbacks.includes(expected)) {
        push('[RUNTIME]', `订阅失败 ${name} 应回退 ${expected}（got ${JSON.stringify(s.fallbacks)}）`);
      }
    }
  }

  // 8f) compatPush 入口：限长 / 浅校验 / 世代过滤 / 放行
  {
    const s = makeSurfaceHarness(harness, true);
    s.compatSubscribed = true;
    s.compatSubscribeSurfaceId = SURFACE_ID;
    s.compatSubscribeGeneration = 1;
    const good = JSON.stringify({
      v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: 1, rev: 1, seq: 1, status: 'ready', nodes: []
    });
    s.compatPushFromProxy(good);
    if (s.pushes.length !== 1 || s.pushes[0] !== good) { push('[RUNTIME]', '合法 compatPush 未转交宿主协调器'); }
    s.compatPushFromProxy(JSON.stringify({
      v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: 9, rev: 2, seq: 2, status: 'ready', nodes: []
    }));
    if (s.pushes.length !== 1 || s.fallbacks.length !== 0) {
      push('[RUNTIME]', '旧世代 compatPush 应静默丢弃（不转发、不回退）');
    }
    s.compatPushFromProxy('not-json');
    if (!s.fallbacks.includes('push-invalid-json')) { push('[RUNTIME]', '非法 JSON 推送应回退 push-invalid-json'); }
    s.compatPushFromProxy('x'.repeat(coord.DESKTOP_COMPAT_MAX_PUSH_CHARS + 1));
    if (!s.fallbacks.includes('push-limit')) { push('[RUNTIME]', '超长推送应回退 push-limit'); }
    // 未订阅时（开关 true）：直接丢弃
    s.compatSubscribed = false;
    const before = s.pushes.length;
    const fbBefore = s.fallbacks.length;
    s.compatPushFromProxy(good);
    if (s.pushes.length !== before || s.fallbacks.length !== fbBefore) {
      push('[RUNTIME]', '未订阅时 compatPush 必须丢弃');
    }
  }

  // 8g) compatShadowCovering：只有开关 true + 已订阅 + 镜像 + 当前世代 ready 非空才覆盖
  {
    const s = makeSurfaceHarness(harness, true);
    s.compatSubscribed = true;
    s.compatShadowMirror = true;
    if (s.compatShadowCovering() !== true) { push('[RUNTIME]', '开关 true 且条件齐备时 compatShadowCovering 应为 true'); }
    const blockers = [
      ['not-subscribed', (t) => { t.compatSubscribed = false; }],
      ['mirror-off', (t) => { t.compatShadowMirror = false; }],
      ['surface-empty', (t) => { t.compatShadowSurfaceId = ''; }],
      ['surface-mismatch', (t) => { t.compatShadowTree.surfaceId = 'compat:other'; }],
      ['generation-mismatch', (t) => { t.compatShadowTree.generation = 99; }],
      ['tree-unsupported', (t) => { t.compatShadowTree.status = 'unsupported'; }],
      ['tree-empty', (t) => { t.compatShadowTree.nodes = []; }],
      ['wrong-mode', (t) => { t.mode = 'catalog'; }]
    ];
    for (const [name, mutate] of blockers) {
      const t = makeSurfaceHarness(harness, true);
      t.compatSubscribed = true;
      t.compatShadowMirror = true;
      mutate(t);
      if (t.compatShadowCovering() !== false) {
        push('[RUNTIME]', `compatShadowCovering 未把 ${name} 判 false（回退 WebView 失效）`);
      }
    }
  }
}

// ───────────────────────────── 自检：变异必红 ─────────────────────────────

const SELF_TEST_ARMS = [
  ['default-doc-drift', '[DEFAULT]', (s) => {
    s.coordinator += '\n// DESKTOP_COMPAT_SHADOW_ENABLED 默认 false';
  }],
  ['default-off', '[DEFAULT]', (s) => {
    s.coordinator = s.coordinator.replace('export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;',
      'export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = false;');
  }],
  ['second-proxy', '[PROXY]', (s) => {
    s.surface += "\n// .javaScriptProxy({ object: this.other, name: 'x' })\nconst __dupProxy = 0;\n";
    s.surface = s.surface.replace('const __dupProxy = 0;', '/* dup */').replace('// .javaScriptProxy(', '.javaScriptProxy(');
  }],
  ['drop-proxy-method', '[PROXY]', (s) => {
    s.surface = s.surface.replace('compatPush(json: string): void {', 'compatPushDisabled(json: string): void {');
  }],
  ['drop-subscribe-guard', '[SCOPE]', (s) => {
    s.surface = s.surface.replace(
      'private syncCompatShadowSubscription(): void {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }\n',
      'private syncCompatShadowSubscription(): void {\n');
  }],
  ['drop-covering-guard', '[SCOPE]', (s) => {
    s.surface = s.surface.replace(
      'private compatShadowCovering(): boolean {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return false; }\n',
      'private compatShadowCovering(): boolean {\n');
  }],
  ['drop-restart-release', '[LIFECYCLE]', (s) => {
    const at = s.surface.indexOf('private restart(): void {');
    const end = s.surface.indexOf('}', s.surface.indexOf('this.releaseCompatShadow?.();', at));
    const slice = s.surface.slice(at, end);
    s.surface = s.surface.slice(0, at) + slice.replace('this.releaseCompatShadow?.();', '') + s.surface.slice(end);
  }],
  ['drop-pool-park-release', '[LIFECYCLE]', (s) => {
    s.surface = s.surface.replace('private poolParkChanged(): void {\n    this.releaseCompatShadow?.();\n',
      'private poolParkChanged(): void {\n');
  }],
  ['pane-sync-anchor-drop', '[LIFECYCLE]', (s) => {
    s.pane = s.pane.replace(
      /(private syncPluginSurfacePrewarmForSection\(\): void \{\s*(?:\/\/[^\n]*\n\s*)?)this\.syncCompatShadowRuntime\(\);/,
      '$1');
  }],
  ['pane-onsetionchange-extra', '[LIFECYCLE]', (s) => {
    s.pane = s.pane.replace('private onSectionChanged(): void {\n    this.requestDomainRefresh();\n  }',
      'private onSectionChanged(): void {\n    this.requestDomainRefresh();\n    this.syncCompatShadowRuntime();\n  }');
  }],
  ['pane-mounts-mirror', '[MOUNT]', (s) => {
    s.pane += '\n// CompatMirrorSurface 引用\n';
  }],
  ['mirror-mount-unguarded', '[MOUNT]', (s) => {
    s.surface = s.surface.replace('if (this.compatShadowCovering()) {', 'if (true) {');
  }],
  ['second-webview', '[MOUNT]', (s) => {
    s.surface = s.surface.replace('CompatMirrorSurface({', 'Web({ src: this.launchUrl, controller: this.controller })\n            CompatMirrorSurface({');
  }],
  ['visibility-hook-drop', '[VISIBILITY]', (s) => {
    s.surface = s.surface.replace('if (this.compatShadowCovering?.() === true) { return 0; }', '');
  }],
  ['poll-added', '[SCOPE]', (s) => {
    s.coordinator += '\nfunction __compatPoll() { setInterval(() => {}, 1000); }\n';
  }],
  ['plugin-name-branch', '[SCOPE]', (s) => {
    s.coordinator = s.coordinator.replace('export function desktopCompatShadowArmed(',
      "// DevEco 特判\nexport function __compatDeveco() { return 'deveco'; }\nexport function desktopCompatShadowArmed(");
  }],
  ['warmpool-anchor-drop', '[ANCHOR]', (s) => {
    s.surface = s.surface.replace("@Prop @Watch('poolParkChanged') poolParked: boolean = false;",
      'poolParked: boolean = false;');
  }],
  ['flag-false-still-subscribes', '[RUNTIME]', (s) => {
    s.surface = s.surface.replace(
      'private compatShadowReadyToSubscribe(): boolean {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return false; }\n',
      'private compatShadowReadyToSubscribe(): boolean {\n');
  }],
  ['subscribe-not-ready', '[RUNTIME]', (s) => {
    // R53-4 锚点同步：R53-2 在 not-ready 分支加入了等待诊断（compatWaitKey / surface.subscribe.wait），
    // 变异仍按原意移除整段 not-ready 早退（release + return）。
    s.surface = s.surface.replace(
      / {4}if \(!this\.compatShadowReadyToSubscribe\(\)\) \{[\s\S]*?\n {6}return;\n {4}\}\n/, '');
  }],
  ['no-unsubscribe-script', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace(
      '\'var r=api.compatUnsubscribe();return r&&r.enabled===true?"on":"off";}catch(err){return "error";}})()\'',
      '\'var r=api.compatState();return "on";}catch(err){return "error";}})()\'');
  }],
  ['remote-status-no-fallback', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace("if (status !== 'ready') {", 'if (status === \'__never__\') {');
  }],
  ['checkbox-mapped-passthrough', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace("'error', 'error'\n];", "'error', 'error',\n  'checkbox', 'switch'\n];");
  }],
  ['wire-action-open-original', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace("} else if (action.type === 'link' || action.type === 'retry') {",
      "} else if (action.type === 'openOriginal') {\n    wireType = 'click';\n  } else if (action.type === 'link' || action.type === 'retry') {");
  }],
  ['late-tree-accepted', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace('if (env.rev < this.rev)', "if (env.type === 'patch' && env.rev < this.rev)");
  }],
  ['unchanged-list-parent-skipped', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace('upserts.push(parent);', '');
  }],
  ['old-parent-retained', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace(' && !replaced.has(this.tree.nodes[i].id)', '');
  }],
  ['stale-envelope-accepted', '[RUNTIME]', (s) => {
    s.coordinator = s.coordinator.replace(
      'if (env.surfaceId !== this.surfaceId || env.generation !== this.generation) {',
      'if (false) {');
  }],
  ['covering-no-generation-check', '[MOUNT]', (s) => {
    s.surface = s.surface.replace(
      'if (this.compatShadowTree.generation !== this.compatShadowGeneration) { return false; }\n', '');
  }],
  ['snapshot-ready-sync-dropped', '[LIFECYCLE]', (s) => {
    const mark = 'this.syncCompatShadowSubscription?.();';
    const at = s.surface.indexOf('private consume(');
    const sync = s.surface.indexOf(mark, at);
    s.surface = s.surface.slice(0, sync) + s.surface.slice(sync + mark.length);
  }],
  ['snapshot-ready-sync-other-method', '[LIFECYCLE]', (s) => {
    const mark = 'this.syncCompatShadowSubscription?.();';
    const at = s.surface.indexOf('private consume(');
    const sync = s.surface.indexOf(mark, at);
    s.surface = s.surface.slice(0, sync) + s.surface.slice(sync + mark.length);
    const helper = s.surface.indexOf('private syncDockTabMenuDelegate(): void {');
    const brace = s.surface.indexOf('{', helper) + 1;
    s.surface = s.surface.slice(0, brace) +
      '\n    if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }\n    ' + mark +
      s.surface.slice(brace);
  }]
];

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const problems = await validate(sources);

  if (!selfTest) {
    if (problems.length > 0) {
      console.error(`✗ check-compat-shadow-r52 FAIL（${problems.length} 项）`);
      for (const p of problems) { console.error(`  ${p}`); }
      process.exit(1);
    }
    console.log('PASS check-compat-shadow-r52（T4 P1：单 C 影子承载 + compatPush 单一代理 + 默认 true（R53-4）；' +
      '订阅/退订/回退/镜像/动作夹具与开关 false 空操作通过；R43/暖池/焦点/a11y/零第三方锚点保留）');
    return;
  }

  if (problems.length > 0) {
    console.error('✗ 自检基线未通过：');
    for (const p of problems) { console.error(`  ${p}`); }
    process.exit(1);
  }
  let failed = 0;
  for (const [name, expectedTag, mutate] of SELF_TEST_ARMS) {
    const mutated = { pane: sources.pane, surface: sources.surface, coordinator: sources.coordinator,
      mirror: sources.mirror, protocol: sources.protocol };
    mutate(mutated);
    let out;
    try {
      out = await validate(mutated);
    } catch (err) {
      out = [`[RUNTIME] harness throw: ${err && err.message ? err.message : String(err)}`];
    }
    const hit = out.some((p) => p.startsWith(expectedTag));
    if (!hit) {
      failed += 1;
      console.error(`✗ 自检变异未命中 ${expectedTag}: ${name}（actual=${out.slice(0, 3).join(' | ') || 'clean'}）`);
    }
  }
  if (failed > 0) {
    console.error(`✗ self-test 失败 ${failed}/${SELF_TEST_ARMS.length}`);
    process.exit(1);
  }
  console.log(`PASS check-compat-shadow-r52 --self-test（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main().catch((err) => {
  console.error(`✗ check-compat-shadow-r52 异常: ${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
});