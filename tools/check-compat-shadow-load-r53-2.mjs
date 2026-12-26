#!/usr/bin/env node
/**
 * R53-2 门禁：Compat shadow flag=true 导致插件设置页加载失败 / 永不 ready（P0）回归。
 *
 * 覆盖：
 *   FLAG       特征开关保持 true（lead 决定），全仓仅一处定义。
 *   GUARD      尚未挂载（aboutToAppear 之前的 @Prop @Watch 同步期，alive=false）时
 *              compat 全部入口（compatShadowChanged / syncCompatShadowSubscription /
 *              compatShadowMirrorChanged）在 flag 守卫之后立刻 `if (!this.alive) { return; }`：
 *              不写订阅状态、不打 hilog、不调用控制器 —— 与开关关闭路径逐字等价。
 *   LOADDIAG   加载相位有界诊断（helper compatShadowLoadDiag：flag + settings + sid 三重过滤，
 *              前缀 surface.load.）：appear / ctl / start / url / timeout / restart / lite-* /
 *              fail / page.begin / page.blank / page.end / page.err / page.http / page.exit /
 *              doc.accept / doc.ready 均在对应生命周期挂点。
 *   PRIVACY    加载诊断只含阶段名 / 枚举 / 布尔 / 计数：不输出 URL / 文案 / 节点 label / text / value。
 *   HARNESS    R52/R53-1 运行时夹具抽取的 8 个 surface 方法内不得调用 compatShadowLoadDiag（保持夹具可编译）。
 *   LOADPATH   Web 创建路径未变：唯一 .javaScriptProxy / 唯一 Web / methodList 单行表达式 /
 *              settingsCompatProxyMethods 规范化体 / bindCompatPush 单次绑定 / 单 CompatMirrorSurface；
 *              onControllerAttached → loadSurface、onPageEnd → activateSurfaceDocument → 订阅收敛、
 *              onPageBegin → releaseCompatShadow 锚点保持。
 *   SCOPE      不按插件名分支；无新定时器 / 新 WebView / 新代理。
 *   RUNTIME    VM 运行时夹具（真实 surface 方法体）：
 *                挂载同步期 alive=false → 零脚本 / 零日志 / 零状态写入 / 不抛异常；
 *                alive=true 未 ready → 仅 wait 日志（alive=1 readyDoc=0），不订阅；
 *                ready → 订阅脚本 → 双层引号 JSON 回执 → meta(status/treeCount/pushCount)，零回退；
 *                compatPush 合法推送转发；过期世代推送丢弃；
 *                unsupported 回执 → 整面回退（coordinator mirrored=false，不是加载失败）；
 *                flag=false → 全部 no-op（不破坏 R52 lite / 旧路径）。
 *
 * 用法：
 *   node tools/check-compat-shadow-load-r53-2.mjs
 *   node tools/check-compat-shadow-load-r53-2.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets'
};
const ORIGIN = 'https://settings.example';
const SURFACE_ID = 'compat:third-party-account';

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

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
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

// ───────────────────────────── ArkTS 核心装载（协调器 + 协议） ─────────────────────────────

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      return v !== null && (typeof v === 'object' || typeof v === 'string') ? v : undefined;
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
  'DESKTOP_COMPAT_MAX_PUSH_CHARS', 'DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS',
  'DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS', 'desktopCompatEnvelopeCheck', 'desktopCompatSubscribeScript',
  'desktopCompatUnsubscribeScript', 'desktopCompatActionScript', 'DesktopCompatRuntimeCoordinator'];

function loadCore(coordSrc, protocolSrc) {
  const conn = makeConnection();
  const protocolJs = sanitizeTs(protocolSrc);
  const protocol = new Function(...CONN_NAMES,
    `${protocolJs}\nreturn { ${PROTO_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]));
  const coordJs = sanitizeTs(coordSrc);
  const coord = new Function(...CONN_NAMES, ...PROTO_NAMES,
    `${coordJs}\nreturn { ${COORD_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]),
    ...PROTO_NAMES.map((n) => protocol[n]));
  return { protocol, coord };
}

// ───────────────────────────── surface 方法夹具（编译真实源码方法体） ─────────────────────────────

const SURFACE_METHODS = ['settingsCompatProxyMethods', 'compatShadowChanged',
  'compatShadowReadyToSubscribe', 'syncCompatShadowSubscription', 'releaseCompatShadow',
  'compatPushFromProxy', 'compatSurfaceFallback', 'compatShadowCovering',
  'compatShadowMirrorChanged', 'compatDiagTag'];

function loadSurfaceHarness(surfaceSrc, coordSrc, protocolSrc) {
  const core = loadCore(coordSrc, protocolSrc);
  let methods = '';
  for (const name of SURFACE_METHODS) {
    const raw = extractMethod(surfaceSrc, `private ${name}(`);
    if (!raw) { throw new Error(`surface method missing: ${name}`); }
    methods += raw.replace(/^private\s+/, '') + '\n';
  }
  // 夹具固定为 settings 模式：file-row 通道不可用，方法清单回退既有 settingsCompatProxyMethods()。
  const stubs = '  fileRowHostEnabled() { return false; }\n' +
    '  surfaceProxyMethods() { return this.settingsCompatProxyMethods?.() ?? []; }\n';
  const diagStub = '  compatShadowDiag(line) { if (this.__diag) { this.__diag.push(String(line)); } }\n';
  const classBody = sanitizeTs(`class Harness {\n${methods}\n${stubs}${diagStub}  current(): boolean { return true; }\n}`);
  const factory = new Function('__conn', '__scripts', '__constants', '__initialFlag', `
    const { getArray, getBoolean, getNumber, getString, isRecord, parseJson, getField, getRecord } = __conn;
    const { desktopCompatEnvelopeCheck, desktopCompatWireAction, desktopCompatSubscribeScript,
      desktopCompatUnsubscribeScript } = __scripts;
    const { DESKTOP_COMPAT_PUSH_METHODS, DESKTOP_COMPAT_MAX_PUSH_CHARS,
      DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS, MODE_SETTINGS, STATE_READY } = __constants;
    const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS = MODE_SETTINGS;
    const BuildProfile = { DEBUG: false };
    let DESKTOP_COMPAT_SHADOW_ENABLED = __initialFlag;
    ${classBody}
    return { Harness, setFlag(v) { DESKTOP_COMPAT_SHADOW_ENABLED = v; } };
  `);
  return factory(makeConnection(), core.coord, {
    DESKTOP_COMPAT_PUSH_METHODS: core.coord.DESKTOP_COMPAT_PUSH_METHODS,
    DESKTOP_COMPAT_MAX_PUSH_CHARS: core.coord.DESKTOP_COMPAT_MAX_PUSH_CHARS,
    DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS: core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS,
    MODE_SETTINGS: 'settings',
    STATE_READY: 'ready'
  }, true);
}

function makeSurfaceHarness(harness, opts = {}) {
  harness.setFlag(opts.flag !== undefined ? opts.flag : true);
  const s = new harness.Harness();
  s.mode = 'settings';
  s.alive = opts.alive === true;
  s.readyDoc = opts.ready === true;
  s.controllerAttached = opts.ready === true;
  s.surfaceState = opts.ready === true ? 'ready' : 'loading';
  s.origin = opts.ready === true ? ORIGIN : '';
  s.compatShadowSurfaceId = SURFACE_ID;
  s.compatShadowGeneration = 1;
  s.compatShadowMirror = false;
  s.compatShadowTree = { v: 1, surfaceId: SURFACE_ID, seq: 1, generation: 1, status: 'ready', nodes: [{ id: 'n1' }] };
  s.compatSubscribed = false;
  s.compatSubscribeSurfaceId = '';
  s.compatSubscribeGeneration = 0;
  s.compatSubscribeToken = 0;
  s.compatWaitKey = '';
  s.compatInboundRejects = 0;
  s.compatMirrorActionCount = 0;
  s.revision = 1;
  s.documentEpoch = 1;
  s.pushes = [];
  s.fallbacks = [];
  s.jsCalls = [];
  s.jsResults = [];
  s.__diag = [];
  s.onCompatPush = function onCompatPush(raw) { this.pushes.push(raw); };
  s.onCompatShadowFallback = function onCompatShadowFallback(reason) { this.fallbacks.push(reason); };
  s.controller = {
    runJavaScript: (script) => {
      s.jsCalls.push(script);
      const next = s.jsResults.length > 0 ? s.jsResults.shift() : JSON.stringify({
        status: 'ready', reason: '', enabled: true, pushAvailable: true, rev: 1, seq: 1, nodeCount: 1, pushCount: 0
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

// ───────────────────────────── 静态检查 ─────────────────────────────

function staticChecks(src) {
  const problems = [];
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);
  const check = (cond, tag, msg) => { if (!cond) { push(tag, msg); } };
  const { surface, pane, coordinator, mirror } = src;

  // FLAG
  const flagDecl = 'export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;';
  const flagDefs = (coordinator.match(/export const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length;
  check(flagDefs === 1 && coordinator.includes(flagDecl), '[FLAG]',
    'DESKTOP_COMPAT_SHADOW_ENABLED 必须精确单定义且为 true');
  const flagFalseAssign = /\bDESKTOP_COMPAT_SHADOW_ENABLED\s*=\s*false\b/.test(coordinator);
  check(!flagFalseAssign, '[FLAG]', '不得存在把特征开关改回 false 的赋值');

  // GUARD：挂载同步期（alive=false）早退
  const flagGuard = 'if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }';
  const aliveGuard = 'if (!this.alive) { return; }';
  const guardMethods = ['syncCompatShadowSubscription', 'compatShadowChanged', 'compatShadowMirrorChanged'];
  for (const name of guardMethods) {
    const m = extractMethod(surface, `private ${name}(`);
    if (!m) { push('[GUARD]', `surface 缺少方法 ${name}`); continue; }
    check(m.slice(0, 260).includes(flagGuard), '[GUARD]', `${name} 首段缺 flag 守卫`);
    const aliveIdx = m.indexOf(aliveGuard);
    const flagIdx = m.indexOf(flagGuard);
    check(aliveIdx >= 0 && aliveIdx > flagIdx, '[GUARD]', `${name} 缺 !alive 早退`);
    const firstEffect = Math.min(...['this.compatShadowDiag', 'this.compatSubscribed =', 'this.compatSubscribeToken',
      'this.compatWaitKey =', 'runJavaScript', 'this.compatShadowCovering(', 'this.syncCompatShadowSubscription(']
      .map((k) => m.indexOf(k, flagIdx + flagGuard.length)).filter((i) => i >= 0));
    check(aliveIdx >= 0 && aliveIdx < firstEffect, '[GUARD]', `${name} 的 !alive 早退必须在任何日志 / 状态写入之前`);
  }
  // compatShadowChanged 只允许转调 syncCompatShadowSubscription（挂载前一律 no-op）
  const changed = extractMethod(surface, 'private compatShadowChanged(');
  check(!changed.includes('compatShadowDiag'), '[GUARD]', 'compatShadowChanged 不得在 !alive 早退之前打日志');
  check(!changed.includes('releaseCompatShadow'), '[GUARD]', 'compatShadowChanged 不得在挂载前调用释放路径');
  const mirrorChanged = extractMethod(surface, 'private compatShadowMirrorChanged(');
  check(mirrorChanged.includes('surface.cover mirror=') && mirrorChanged.includes('covering='), '[GUARD]',
    'compatShadowMirrorChanged 必须保留 R53-1 cover 诊断（mirror/covering）');

  // HARNESS：R52 / R53-1 夹具抽取的 8 个方法不可引用 compatShadowLoadDiag
  const legacyMethods = ['settingsCompatProxyMethods', 'compatShadowChanged', 'compatShadowReadyToSubscribe',
    'syncCompatShadowSubscription', 'releaseCompatShadow', 'compatPushFromProxy', 'compatSurfaceFallback',
    'compatShadowCovering'];
  for (const name of legacyMethods) {
    const m = extractMethod(surface, `private ${name}(`);
    check(!m.includes('compatShadowLoadDiag'), '[HARNESS]', `${name} 不得调用 compatShadowLoadDiag（旧夹具未定义该 helper）`);
  }

  // LOADDIAG：有界加载相位诊断 helper + 生命周期挂点
  const helper = extractMethod(surface, 'private compatShadowLoadDiag(');
  if (!helper) {
    push('[LOADDIAG]', 'surface 缺少 compatShadowLoadDiag helper');
  } else {
    check(helper.includes(flagGuard), '[LOADDIAG]', 'compatShadowLoadDiag 缺 flag 守卫');
    check(helper.includes('this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS') &&
      helper.includes('this.compatShadowSurfaceId.length === 0'), '[LOADDIAG]',
    'compatShadowLoadDiag 必须只在 settings 模式且宿主下发 sid 后输出');
    check(helper.includes('this.compatShadowDiag(`surface.load.${'), '[LOADDIAG]',
      'compatShadowLoadDiag 必须经 compatShadowDiag 以 surface.load. 前缀输出');
    check(helper.includes('typeof line === \'string\''), '[LOADDIAG]', 'compatShadowLoadDiag 需净化非字符串入参');
  }
  const hooks = [
    ['appear', 'aboutToAppear(): void {', "compatShadowLoadDiag?.('appear')"],
    ['ctl', '.onControllerAttached(', 'compatShadowLoadDiag?.(`ctl '],
    ['start', 'private loadSurface(', 'compatShadowLoadDiag?.(`start '],
    ['url', 'private loadSurface(', 'compatShadowLoadDiag?.(`url '],
    ['url-throw', 'private loadSurface(', "compatShadowLoadDiag?.('url-throw')"],
    ['timeout', 'private loadSurface(', 'compatShadowLoadDiag?.(`timeout '],
    ['restart', 'private restart(', 'compatShadowLoadDiag?.(`restart '],
    ['lite-timeout', 'private armLiteSettingsDeadline(', 'compatShadowLoadDiag?.(`lite-timeout '],
    ['lite-ready', 'private confirmLiteSettingsReady(', 'compatShadowLoadDiag?.(`lite-ready '],
    ['lite-fallback', 'private tryLiteSettingsFallback(', 'compatShadowLoadDiag?.(`lite-fallback '],
    ['fail', 'private fail(', 'compatShadowLoadDiag?.(`fail '],
    ['page.begin', '.onPageBegin(', 'compatShadowLoadDiag?.(`page.begin '],
    ['page.blank', '.onPageBegin(', "compatShadowLoadDiag?.('page.blank')"],
    ['page.end', '.onPageEnd(', 'compatShadowLoadDiag?.(`page.end '],
    ['page.err', '.onErrorReceive(', 'compatShadowLoadDiag?.(`page.err '],
    ['page.http', '.onHttpErrorReceive(', 'compatShadowLoadDiag?.(`page.http '],
    ['page.exit', '.onRenderExited(', 'compatShadowLoadDiag?.(`page.exit '],
    ['doc.accept', 'private activateSurfaceDocument(', 'compatShadowLoadDiag?.(`doc.accept '],
    ['doc.ready', 'private consume(', 'compatShadowLoadDiag?.(`doc.ready ']
  ];
  let hooksOk = 0;
  for (const [name, methodMarker, snippet] of hooks) {
    const m = extractMethod(surface, methodMarker);
    if (m && m.includes(snippet)) { hooksOk += 1; } else {
      push('[LOADDIAG]', `加载相位挂点缺失或缺片段 ${name}（${methodMarker}）`);
    }
  }

  // PRIVACY：加载诊断只含枚举 / 计数；不输出 URL / 节点文案 / 值
  const chunks = [];
  const hookRe = /compatShadowLoadDiag\?\.\(/g;
  let hm;
  while ((hm = hookRe.exec(surface)) !== null) {
    const tail = surface.slice(hm.index, surface.indexOf(';', hm.index) + 1);
    chunks.push(tail);
  }
  chunks.push(helper);
  const forbidden = [
    [/\.label\b/, 'label'],
    [/\.text\b/, 'text'],
    [/\.description\b/, 'description'],
    [/\.value\b/, 'value'],
    [/JSON\.stringify/, 'JSON.stringify'],
    [/\$\{event\.url\}/, 'event.url'],
    [/getString\([^)]*['"](?:text|label|value|description)['"]/, 'getString-text']
  ];
  for (const chunk of chunks) {
    for (const [re, what] of forbidden) {
      if (re.test(chunk)) { push('[PRIVACY]', `加载诊断泄漏或未净化：${what} :: ${chunk.slice(0, 90).replace(/\n/g, ' ')}`); }
    }
  }
  // 原 R53-1 诊断隐私基线仍在（预算 / 限长）
  check(surface.includes("hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);") &&
    surface.includes('private compatShadowDiag(') && surface.includes('if (this.compatDiagBudget <= 0) { return; }') &&
    surface.includes('clipped.length < 220'), '[PRIVACY]', 'R53-1 有界诊断基线（tag / 预算 / 限长 220）被破坏');

  // LOADPATH：Web 创建路径与生命周期锚点保持
  const normalize = (t) => t.replace(/\s+/g, ' ').trim();
  // R265：methodList 选择搬到 surfaceProxyMethods()，仍须单一代理显式委托且保留 overlay / settings 兜底。
  const proxyBlock = extractMethod(surface, '.javaScriptProxy(');
  check(normalize(proxyBlock).includes('methodList: this.surfaceProxyMethods(), controller: this.controller }') &&
    (proxyBlock.match(/methodList:/g) || []).length === 1,
  '[LOADPATH]', '.javaScriptProxy methodList 必须且只能委托 surfaceProxyMethods()');
  const surfaceProxyMethod = extractMethod(surface, 'private surfaceProxyMethods(');
  check(normalize(surfaceProxyMethod).includes(
    'if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; } ' +
    'if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; } ' +
    'return this.settingsCompatProxyMethods?.() ?? [];'),
  '[LOADPATH]', 'surfaceProxyMethods 选择表达式被改（overlay / file-row opt-in / settings 兜底顺序必须保持）');
  const fileRowHostMethod = extractMethod(surface, 'private fileRowHostEnabled(');
  check(normalize(fileRowHostMethod).includes(
    'return this.nativeFileRowHost === true && desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE;'),
  '[LOADPATH]', 'fileRowHostEnabled 必须仅限 conversation-node 且显式 opt-in（settings 不得走 file-row 清单）');
  const proxyTotal = surface.split('.javaScriptProxy(').length - 1 + pane.split('.javaScriptProxy(').length - 1 +
    mirror.split('.javaScriptProxy(').length - 1 + coordinator.split('.javaScriptProxy(').length - 1;
  check(proxyTotal === 1, '[LOADPATH]', `javaScriptProxy 只允许一处，实际 ${proxyTotal}`);
  const webTotal = (surface.match(/\bWeb\(\s*\{/g) || []).length + (pane.match(/\bWeb\(\s*\{/g) || []).length +
    (mirror.match(/\bWeb\(\s*\{/g) || []).length;
  check(webTotal === 1, '[LOADPATH]', `Web 组件只允许一处，实际 ${webTotal}`);
  const proxyMethod = extractMethod(surface, 'private settingsCompatProxyMethods(');
  check(normalize(proxyMethod).includes(
    'if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return []; } if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return []; } return DESKTOP_COMPAT_PUSH_METHODS;'),
  '[LOADPATH]', 'settingsCompatProxyMethods 规范化体被改（methoList 空表路径必须保持）');
  const about = extractMethod(surface, 'aboutToAppear(): void {');
  check(about.includes('bindCompatPush(') && (about.match(/bindCompatPush\(/g) || []).length === 1, '[LOADPATH]',
    'aboutToAppear 必须且只能 bindCompatPush 一次');
  check(about.includes('inputOverlayBridge.bind(') , '[LOADPATH]', 'aboutToAppear 缺既有 inputOverlayBridge.bind');
  const activate = extractMethod(surface, 'private activateSurfaceDocument(');
  check(activate.includes('this.syncCompatShadowSubscription?.();') && activate.includes('this.readyDoc = true;') &&
    activate.indexOf('this.readyDoc = true;') < activate.indexOf('this.syncCompatShadowSubscription?.();'),
  '[LOADPATH]', 'activateSurfaceDocument 就绪后未收敛兼容订阅');
  check(snapshotReadyConvergesBeforeCompatSync(surface),
    '[LOADPATH]', '快照 ready 收敛订阅锚点被改');
  const pageBegin = extractMethod(surface, '.onPageBegin(');
  check(pageBegin.includes('this.releaseCompatShadow?.();') && pageBegin.indexOf('about:blank') < pageBegin.indexOf('this.releaseCompatShadow?.();'),
    '[LOADPATH]', 'onPageBegin 新文档未释放兼容影子');
  const pageEnd = extractMethod(surface, '.onPageEnd(');
  check(pageEnd.includes('if (!this.alive || !this.acceptDocument(event.url)) {') && pageEnd.includes('this.activateSurfaceDocument();'),
    '[LOADPATH]', 'onPageEnd 接收文档守卫或激活锚点被改');
  const ctlBlock = extractMethod(surface, '.onControllerAttached(');
  check(ctlBlock.includes('this.controllerAttached = true;') &&
    ctlBlock.indexOf('this.controllerAttached = true;') < ctlBlock.indexOf('this.loadSurface();'),
  '[LOADPATH]', 'onControllerAttached 置位 / loadSurface 顺序被改');
  const mirrorTotal = (surface.match(/CompatMirrorSurface\(\{/g) || []).length;
  check(mirrorTotal === 1, '[LOADPATH]', `CompatMirrorSurface 只允许一处，实际 ${mirrorTotal}`);
  const failM = extractMethod(surface, 'private fail(');
  check(failM.includes('this.releaseCompatShadow?.();'), '[LOADPATH]', 'fail 未释放兼容影子');
  check(failM.indexOf('this.liteSettingsAttempt && this.tryLiteSettingsFallback(\'failed\')') < failM.indexOf('this.releaseCompatShadow?.();'),
    '[LOADPATH]', 'fail 中 lite 回退判定必须早于 releaseCompatShadow');

  // SCOPE：不按插件名分支；compat 方法内无定时器；无新 WebView / 新代理
  const compatSnippet = [
    changed, mirrorChanged, extractMethod(surface, 'private syncCompatShadowSubscription('), helper,
    extractMethod(surface, 'private releaseCompatShadow('), extractMethod(surface, 'private compatPushFromProxy('),
    extractMethod(surface, 'private compatSurfaceFallback('),
    extractMethod(pane, 'private syncCompatShadowRuntime('), extractMethod(pane, 'private compatShadowDiagSync('),
    coordinator.slice(Math.max(0, coordinator.indexOf('desktopCompatShadowArmed') - 800))
  ].join('\n');
  check(!/deveco|deepseek/i.test(stripComments(compatSnippet)), '[SCOPE]', 'compat 相关代码不得出现具体插件名 / 按插件名分支');
  const region = extractMethod(surface, 'private syncCompatShadowSubscription(') +
    extractMethod(surface, 'private compatShadowChanged(') + helper;
  for (const fn of ['setTimeout', 'setInterval', 'requestAnimationFrame']) {
    check(!region.includes(fn), '[SCOPE]', `compat 订阅 / 加载诊断不得新增 ${fn}`);
    check(!extractMethod(surface, 'private compatPushFromProxy(').includes(fn), '[SCOPE]', 'compatPushFromProxy 不得新增定时器');
  }

  return problems;
}

// ───────────────────────────── 运行时夹具 ─────────────────────────────

async function runtimeChecks(src) {
  const problems = [];
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);
  const check = (cond, tag, msg) => { if (!cond) { push(tag, msg); } };
  const harness = loadSurfaceHarness(src.surface, src.coordinator, src.protocol);
  const core = loadCore(src.coordinator, src.protocol);

  // 1) 挂载同步期：alive=false（aboutToAppear 之前 @Prop 同步）→ 全 no-op、零异常
  {
    const s = makeSurfaceHarness(harness, { flag: true, alive: false, ready: false });
    let threw = '';
    try {
      s.compatShadowChanged();
      s.syncCompatShadowSubscription();
      s.compatShadowMirrorChanged();
    } catch (err) { threw = err && err.stack ? err.stack : String(err); }
    check(threw === '', '[RUNTIME]', `alive=false 挂载同步期抛异常: ${threw}`);
    check(s.jsCalls.length === 0, '[RUNTIME]', `alive=false 时不得执行脚本（实际 ${s.jsCalls.length}）`);
    check(s.__diag.length === 0, '[RUNTIME]', `alive=false 时不得打 compat 诊断日志（got ${JSON.stringify(s.__diag)}）`);
    check(s.compatSubscribed === false && s.compatSubscribeToken === 0 && s.compatWaitKey === '',
      '[RUNTIME]', `alive=false 时不得写订阅状态（sub=${s.compatSubscribed} token=${s.compatSubscribeToken} key=${s.compatWaitKey}）`);
    await tick();
    check(s.fallbacks.length === 0 && s.pushes.length === 0, '[RUNTIME]', 'alive=false 时不得触发回退 / 推送');
  }

  // 2) alive=true 但文档未就绪 → 只记 wait（alive=1 readyDoc=0），不订阅
  {
    const s = makeSurfaceHarness(harness, { flag: true, alive: true, ready: false });
    s.compatShadowChanged();
    const wait = s.__diag.find((l) => l.startsWith('surface.subscribe.wait '));
    check(!!wait, '[RUNTIME]', `alive=true 未就绪时应输出 wait 诊断（got ${JSON.stringify(s.__diag)}）`);
    check(!!wait && wait.includes('alive=1') && wait.includes('readyDoc=0') && wait.includes('ctl=0') &&
      wait.includes('state=loading') && wait.includes('flag=1'), '[RUNTIME]', `wait 诊断字段异常: ${wait}`);
    check(s.jsCalls.length === 0 && s.compatSubscribed === false, '[RUNTIME]', '未就绪时不得订阅 / 执行脚本');
    await tick();
    check(s.fallbacks.length === 0, '[RUNTIME]', '未就绪不得回退');
  }

  // 3) 就绪 → 单飞订阅 → 双层引号 JSON 回执 → meta → compatPush 转发 → 过期世代丢弃
  {
    const s = makeSurfaceHarness(harness, { flag: true, alive: true, ready: true });
    const metaObj = { status: 'ready', reason: '', enabled: true, pushAvailable: true,
      rev: 2, seq: 1, nodeCount: 3, pushCount: 0 };
    s.jsResults.push(JSON.stringify(JSON.stringify(metaObj)));
    s.compatShadowChanged();
    check(s.jsCalls.length === 1 && s.compatSubscribed === true, '[RUNTIME]',
      `就绪后应发起一次订阅脚本（calls=${s.jsCalls.length} sub=${s.compatSubscribed}）`);
    check(s.jsCalls.length > 0 && s.jsCalls[0].includes('compatSubscribe') && s.jsCalls[0].includes(SURFACE_ID) &&
      s.jsCalls[0].includes(ORIGIN), '[RUNTIME]', '订阅脚本缺 compatSubscribe / surfaceId / origin');
    await tick();
    await tick();
    const meta = s.__diag.find((l) => l.startsWith('surface.subscribe.meta '));
    check(!!meta, '[RUNTIME]', `双层引号回执未产出 meta 诊断（got ${JSON.stringify(s.__diag)}）`);
    check(!!meta && meta.includes('status=ready') && meta.includes('treeCount=3') && meta.includes('pushCount=0') &&
      meta.includes('reason=-'), '[RUNTIME]', `meta 诊断字段异常: ${meta}`);
    check(s.fallbacks.length === 0, '[RUNTIME]', `ready 回执不应回退（got ${JSON.stringify(s.fallbacks)}）`);
    check(s.__diag.some((l) => l.startsWith('surface.subscribe.run ')), '[RUNTIME]', '缺 subscribe.run 诊断');

    // 合法推送：转发宿主
    const raw = JSON.stringify({ v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: 1, rev: 2, seq: 1,
      status: 'ready', nodes: [{ id: 'h1', parentId: '', kind: 'heading', text: 'Account' }] });
    s.compatPushFromProxy(raw);
    check(s.pushes.length === 1 && s.pushes[0] === raw, '[RUNTIME]', '合法 compatPush 未原样转发');
    const pushLine = s.__diag.find((l) => l.startsWith('surface.push type='));
    check(!!pushLine && pushLine.includes('type=tree') && pushLine.includes('status=ready') &&
      pushLine.includes('rev=2') && pushLine.includes('seq=1') && pushLine.includes('nodes=1'),
    '[RUNTIME]', `push 诊断字段异常: ${pushLine}`);
    // 过期世代：丢弃且不转发
    s.compatPushFromProxy(JSON.stringify({ v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: 9, rev: 3, seq: 2,
      status: 'ready', nodes: [] }));
    check(s.pushes.length === 1 && s.__diag.some((l) => l.startsWith('surface.push.drop code=stale-envelope')),
      '[RUNTIME]', '过期世代推送应被丢弃');
    // C 可见性诊断：mirror=false 时 covering=0（保持原 WebView 可见）
    s.compatShadowMirrorChanged();
    const cover0 = s.__diag.find((l) => l.startsWith('surface.cover mirror=0'));
    check(!!cover0 && cover0.includes('covering=0'), '[RUNTIME]', `mirror=false 时 covering 应为 0: ${cover0}`);
    // 镜像接管：mirror=true + 树匹配 → covering=1
    s.compatShadowMirror = true;
    s.compatShadowTree = { v: 1, surfaceId: SURFACE_ID, seq: 1, generation: 1, status: 'ready', nodes: [{ id: 'h1' }] };
    s.compatShadowMirrorChanged();
    const cover1 = s.__diag.find((l) => l.startsWith('surface.cover mirror=1'));
    check(!!cover1 && cover1.includes('covering=1'), '[RUNTIME]', `mirror=true 且树就绪时 covering 应为 1: ${cover1}`);
  }

  // 4) 真实 unsupported（非加载失败）：订阅回执 unsupported → 整面回退 → coordinator mirrored=false
  {
    const s = makeSurfaceHarness(harness, { flag: true, alive: true, ready: true });
    s.jsResults.push(JSON.stringify(JSON.stringify({ status: 'unsupported', reason: 'ratio' })));
    s.compatShadowChanged();
    await tick();
    await tick();
    check(s.fallbacks.includes('subscribe:unsupported:ratio'), '[FALLBACK]',
      `unsupported 回执应整面回退（got ${JSON.stringify(s.fallbacks)}）`);
    const C = core.coord.DesktopCompatRuntimeCoordinator;
    const co = new C();
    const gen = co.armNextGeneration(SURFACE_ID);
    check(gen === 1, '[FALLBACK]', `协调器首世代应为 1（got ${gen}）`);
    const out = co.acceptSurfaceFallback('subscribe:unsupported:ratio');
    check(out.mirrored === false && out.tree.status === 'unsupported' && co.shouldMirror() === false, '[FALLBACK]',
      `unsupported 后协调器必须整面回退（mirrored=${out.mirrored} status=${out.tree.status}）`);
    // 回退是「退回原 WebView」而不是加载失败：树为非 ready 的 unsupported 状态，宿主持久 shouldMirror=false。
    check(co.tree.status === 'unsupported', '[FALLBACK]', '整面回退树状态应为 unsupported');
  }

  // 5) flag=false：同构建关闭开关 → 与旧路径等价（零脚本 / 零日志 / 零状态写入）
  {
    const s = makeSurfaceHarness(harness, { flag: false, alive: true, ready: true });
    let threw = '';
    try {
      s.compatShadowChanged();
      s.syncCompatShadowSubscription();
      s.compatShadowMirrorChanged();
      s.compatPushFromProxy(JSON.stringify({ v: 1, type: 'ack', surfaceId: SURFACE_ID, generation: 1, rev: 1, seq: 1 }));
    } catch (err) { threw = err && err.stack ? err.stack : String(err); }
    check(threw === '', '[RUNTIME]', `flag=false 抛异常: ${threw}`);
    check(s.jsCalls.length === 0 && s.__diag.length === 0 && s.compatSubscribed === false &&
      s.compatSubscribeToken === 0 && s.pushes.length === 0 && s.fallbacks.length === 0,
    '[RUNTIME]', `flag=false 必须全 no-op（calls=${s.jsCalls.length} diag=${s.__diag.length} token=${s.compatSubscribeToken}）`);
  }

  return problems;
}

async function validate(src) {
  const problems = staticChecks(src);
  try {
    for (const p of await runtimeChecks(src)) { problems.push(p); }
  } catch (err) {
    problems.push(`[RUNTIME] 夹具异常: ${err && err.stack ? err.stack : String(err)}`);
  }
  return problems;
}

// ───────────────────────────── 自检：变异必红 ─────────────────────────────

const SELF_TEST_ARMS = [
  ['flag-false', '[FLAG]', (s) => {
    s.coordinator = s.coordinator.replace('export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;',
      'export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = false;');
  }],
  ['sync-alive-guard-dropped', '[GUARD]', (s) => {
    s.surface = s.surface.replace(
      '    // R53-2：未挂载前（@Watch 早于 aboutToAppear / 已清退）compat 订阅收敛完全 no-op。\n    if (!this.alive) { return; }\n',
      '');
  }],
  ['changed-alive-guard-dropped', '[GUARD]', (s) => {
    s.surface = s.surface.replace(
      '    // 未挂载前 compat 路径必须与开关关闭时逐字等价：不写订阅状态、不打日志、不触碰控制器。\n    if (!this.alive) { return; }\n',
      '');
  }],
  ['mirror-changed-alive-guard-dropped', '[GUARD]', (s) => {
    s.surface = s.surface.replace(
      '    // R53-2：未挂载 / 清退后的 @Prop 同步不进入 compat 路径（与开关关闭时等价）。\n    if (!this.alive) { return; }\n',
      '');
  }],
  ['load-diag-helper-ungated', '[LOADDIAG]', (s) => {
    s.surface = s.surface.replace(
      'if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || this.compatShadowSurfaceId.length === 0) { return; }',
      'if (false) { return; }');
  }],
  ['load-diag-page-err-dropped', '[LOADDIAG]', (s) => {
    s.surface = s.surface.replace('compatShadowLoadDiag?.(`page.err code=', 'compatShadowLoadDiag?.(`probe.err code=');
  }],
  ['load-diag-url-leak', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace('` page.begin rev=${this.revision}', '` url=${event.url} page.begin rev=${this.revision}');
    s.surface = s.surface.replace('`page.begin rev=${this.revision}', '`page.begin url=${event.url} rev=${this.revision}');
  }],
  ['load-diag-in-harness-method', '[HARNESS]', (s) => {
    s.surface = s.surface.replace(
      'if (!this.alive) { return; }\n    this.syncCompatShadowSubscription();',
      'if (!this.alive) { return; }\n    this.compatShadowLoadDiag?.(\'x\');\n    this.syncCompatShadowSubscription();');
  }],
  ['proxy-methodlist-changed', '[LOADPATH]', (s) => {
    s.surface = s.surface.replace('this.settingsCompatProxyMethods?.() ?? []', '[]');
  }],
  ['second-proxy', '[LOADPATH]', (s) => {
    s.surface += '\n// .javaScriptProxy(x);\n';
  }],
  ['plugin-name-branch', '[SCOPE]', (s) => {
    s.surface = s.surface.replace('private compatShadowChanged(): void {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }',
      "private compatShadowChanged(): void {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }\n    const pluginBranch: string = 'deveco';");
  }],
  ['runtime-alive-guard-dropped', '[RUNTIME]', (s) => {
    s.surface = s.surface.replace(
      '    // R53-2：未挂载前（@Watch 早于 aboutToAppear / 已清退）compat 订阅收敛完全 no-op。\n    if (!this.alive) { return; }\n',
      '');
  }],
  ['snapshot-ready-sync-dropped', '[LOADPATH]', (s) => {
    const mark = 'this.syncCompatShadowSubscription?.();';
    const at = s.surface.indexOf('private consume(');
    const sync = s.surface.indexOf(mark, at);
    s.surface = s.surface.slice(0, sync) + s.surface.slice(sync + mark.length);
  }],
  ['snapshot-ready-sync-other-method', '[LOADPATH]', (s) => {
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
      console.error(`✗ check-compat-shadow-load-r53-2 FAIL（${problems.length} 项）`);
      for (const p of problems) { console.error(`  ${p}`); }
      process.exit(1);
    }
    console.log('PASS check-compat-shadow-load-r53-2（flag=true 挂载同步期零副作用 + 加载相位有界诊断 +' +
      ' 就绪订阅 / 双层引号回执 / push / unsupported 整面回退 / flag=false 等价旧路径；单 Web 单代理）');
    return;
  }

  if (problems.length > 0) {
    console.error('✗ 自检基线未通过：');
    for (const p of problems) { console.error(`  ${p}`); }
    process.exit(1);
  }
  let failed = 0;
  for (const [name, expectedTag, mutate] of SELF_TEST_ARMS) {
    const mutated = {};
    for (const key of Object.keys(sources)) { mutated[key] = sources[key]; }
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
  console.log(`PASS check-compat-shadow-load-r53-2 --self-test（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main().catch((err) => {
  console.error(`✗ check-compat-shadow-load-r53-2 异常: ${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
});