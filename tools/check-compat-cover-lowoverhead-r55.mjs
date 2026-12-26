#!/usr/bin/env node
/**
 * R55-6 门禁：compat 原生镜像覆盖期 C 快照轮询降载 / 停表（patch 驱动）+ 可靠恢复。
 *
 * 覆盖：
 *   STOP            compatShadowCovering()=true 时停 C 快照轮询（stop() 清 interval），
 *                   canMeasureDocument 覆盖期返回 false，树/镜像/世代 @Watch 收敛；
 *   RESUME          fallback / 退订 / 换分区 / reload / 快照未就绪 / 协议异常 / 暖池解除后
 *                   清 watchdog 并按 R23-2 原轮询恢复 + 立即补拍；C 可见性仍由 compatShadowCovering 决定；
 *   NO-STOP        非覆盖、隐藏停表、暖池停放不得被误停 / 误启，停放仍停表且不重载 / 不 enabled(false)；
 *   WATCHDOG        单次有界 watchdog（setTimeout 一次、≥10s、无 setInterval / 无重排 / 无新持续轮询），
 *                   状态掉线 / 世代失配 / 漏推漂移 → 整面回退 C；销毁 / 退订 / 切回清理；
 *   PROBE           覆盖期宿主显式刷新（目录 / 域注册表 / 预检）与选择成功只做单次有界补拍，
 *                   忙时合并一次，不恢复 interval；
 *   PRIVACY         覆盖 / 暂停 / 恢复 / 探针 / watchdog 诊断只含枚举与布尔，不含页面数据；
 *   SINGLE-WEB      单 WebView / 单 javaScriptProxy / 单 CompatMirrorSurface，hostcore 仍 patch 推送驱动；
 *   ZERO-TP         R27 零第三方隐藏停表 / 共享探针锚点保留，无第三方特判；
 *   ACTION-FALLBACK R54 动作 / ack / 回退锚点保留，R25-5/R26-2/R23 性能与快照锚点保留；
 *   DYNAMIC         真实方法体离线 harness：停表 / 恢复 / 非覆盖不误停 / 暖池不恢复 / 切分区 /
 *                   reload / 探针 / watchdog 健康·掉线·失配·漏推·reject·空回执 / 退出后不执行。
 *
 * 用法：
 *   node tools/check-compat-cover-lowoverhead-r55.mjs
 *   node tools/check-compat-cover-lowoverhead-r55.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  view: 'entry/src/main/ets/desktop/CompatNodeView.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  compatUi: 'hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js',
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js'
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

// ───────────────────────────── 源码切片 / TS 转译 ─────────────────────────────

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

function replaceInMethod(src, marker, find, replacement) {
  const start = src.indexOf(marker);
  if (start < 0) { return src; }
  const open = src.indexOf('{', start);
  const close = matchBrace(src, open);
  if (open < 0 || close < 0) { return src; }
  const body = src.slice(start, close + 1);
  if (!body.includes(find)) { return src; }
  return src.slice(0, start) + body.replace(find, replacement) + src.slice(close + 1);
}

function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      out += ch;
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < src.length) { out += src[i] + src[i + 1]; i += 2; continue; }
        out += src[i];
        i += 1;
      }
      if (i < src.length) { out += src[i]; i += 1; }
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      out += nl < 0 ? '' : '\n';
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const chunk = end < 0 ? src.slice(i) : src.slice(i, end + 2);
      out += chunk.replace(/[^\n]/g, ' ');
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function countOf(text, needle) {
  if (needle.length === 0) { return 0; }
  return text.split(needle).length - 1;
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

// ───────────────────────────── 协调器 / 协议运行时装载（真实 desktopCompatStateScript） ─────────────────────────────

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      return v === null || v === undefined ? undefined : v;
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
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatMakeAction', 'compatParseAction',
  'compatParsePatch', 'compatParseTree'];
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
  return { protocol, coord };
}

// ───────────────────────────── 真实方法体 harness（覆盖期停表状态机） ─────────────────────────────

const COVER_METHOD_MARKERS = [
  'private compatShadowCovering(',
  'private canMeasureDocument(',
  'private compatCoverDiag(',
  'private syncCompatCoverPolling(',
  'private resetCompatCoverState(',
  'private armCompatCoverWatchdog(',
  'private clearCompatCoverWatchdog(',
  'private async compatCoverWatchdogCheck(',
  'private pollCoveredOnce('
];

function buildCoverHarness(surfaceSrc, core) {
  const parts = [];
  for (const marker of COVER_METHOD_MARKERS) {
    const raw = extractMethod(surfaceSrc, marker);
    if (raw.length === 0) { return undefined; }
    parts.push(raw.replace(/^private\s+/, ''));
  }
  const msMatch = surfaceSrc.match(/const COMPAT_COVER_WATCHDOG_MS: number = (\d+);/);
  const watchdogMs = msMatch ? Number(msMatch[1]) : -1;
  let js;
  try {
    js = sanitizeTs(`class CoverHarness {\n  constructor() {\n    this.alive = true;\n    this.mode = 'settings';\n    this.hostVisible = true;\n    this.poolParked = false;\n    this.hiddenPollActive = true;\n    this.shellBarPaused = false;\n    this.compatSubscribed = true;\n    this.compatShadowMirror = true;\n    this.compatShadowSurfaceId = 'compat:dev';\n    this.compatShadowGeneration = 3;\n    this.compatShadowTree = { surfaceId: 'compat:dev', status: 'ready', nodes: [{ id: 'n1' }], seq: 4, generation: 3 };\n    this.controllerAttached = true;\n    this.readyDoc = true;\n    this.origin = 'https://example.test';\n    this.revision = 5;\n    this.documentEpoch = 2;\n    this.busy = false;\n    this.timer = -1;\n    this.pollIdleMode = true;\n    this.pollStableRounds = 3;\n    this.lastPollText = 'x';\n    this.compatCoverPaused = false;\n    this.compatCoverWatchdogTimer = -1;\n    this.compatCoverProbeActive = false;\n    this.compatCoverProbePending = false;\n    this.stopped = 0;\n    this.started = 0;\n    this.polls = 0;\n    this.diags = [];\n    this.fallbacks = [];\n    this.scripts = [];\n    this.stateResult = '';\n    this.stateReject = false;\n    this.timers = [];\n    this._nextTimer = 1;\n    timerOwner.owner = this;\n    const self = this;\n    this.controller = {\n      runJavaScript: (script) => {\n        self.scripts.push(String(script));\n        if (self.stateReject) { return Promise.reject(new Error('reject')); }\n        return Promise.resolve(self.stateResult);\n      }\n    };\n  }\n  stop() { this.stopped += 1; if (this.timer >= 0) { this.timer = -1; } }\n  startPolling() { this.started += 1; this.timer = 1; }\n  poll() { this.polls += 1; return Promise.resolve(); }\n  compatShadowDiag(line) { this.diags.push(String(line)); }\n  compatDiagTag(raw) {\n    let out = '';\n    const text = String(raw);\n    for (let i = 0; i < text.length && out.length < 96; i += 1) {\n      const c = text.charCodeAt(i);\n      out += ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || text[i] === '-' || text[i] === '_' || text[i] === ':') ? text[i] : '_';\n    }\n    return out;\n  }\n  compatSurfaceFallback(reason) { this.fallbacks.push(String(reason)); }\n  compatShadowReadyToSubscribe() {\n    return this.mode === 'settings' && this.readyDoc && this.controllerAttached && this.compatShadowSurfaceId.length > 0;\n  }\n  current(run, epoch) { return this.revision === run && this.documentEpoch === epoch; }\n  shellBarMode() { return false; }\n  inlineMode() { return false; }\n  managerCardsMode() { return false; }\n  ${parts.join('\n  ')}\n}`);
  } catch (_) {
    return undefined;
  }
  const timerOwner = { owner: null };
  const fakeSetTimeout = (fn, ms) => {
    if (timerOwner.owner === null) { throw new Error('no timer owner'); }
    const id = timerOwner.owner._nextTimer++;
    timerOwner.owner.timers.push({ id, fn, ms, active: true });
    return id;
  };
  const fakeClearTimeout = (id) => {
    if (timerOwner.owner === null) { return; }
    for (const timer of timerOwner.owner.timers) { if (timer.id === id) { timer.active = false; } }
  };
  const conn = makeConnection();
  let factory;
  try {
    factory = new Function('DESKTOP_COMPAT_SHADOW_ENABLED', 'DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS',
      'DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS', 'DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS',
      'COMPAT_COVER_WATCHDOG_MS', 'desktopCompatStateScript', 'parseJson', 'isRecord', 'getBoolean',
      'getString', 'getNumber', 'setTimeout', 'clearTimeout', 'setInterval', 'timerOwner', `${js}\nreturn CoverHarness;`);
  } catch (_) {
    return undefined;
  }
  const Harness = factory(core.coord.DESKTOP_COMPAT_SHADOW_ENABLED, 'settings', 'user-actions',
    core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS, watchdogMs, core.coord.desktopCompatStateScript,
    conn.parseJson, conn.isRecord, conn.getBoolean, conn.getString, conn.getNumber, fakeSetTimeout, fakeClearTimeout,
    () => { throw new Error('setInterval forbidden'); }, timerOwner);
  return { Harness, watchdogMs };
}

function flushAsync() {
  return new Promise((resolveTick) => setImmediate(resolveTick)).then(() => new Promise((resolveTick) => setImmediate(resolveTick)));
}

function activeTimers(harness) {
  return harness.timers.filter((timer) => timer.active);
}

// ───────────────────────────── 静态检查 ─────────────────────────────

function staticChecks(src) {
  const problems = [];
  const push = (tag, msg) => { if (problems.length < 200) { problems.push(`${tag} ${msg}`); } };
  const check = (cond, tag, msg) => { if (!cond) { push(tag, msg); } };
  const surface = stripComments(src.surface);
  const coordinator = stripComments(src.coordinator);
  const mirror = stripComments(src.mirror);
  const view = stripComments(src.view);
  const pane = stripComments(src.pane);
  const compatUi = stripComments(src.compatUi);
  const client = stripComments(src.client);

  const cover = extractMethod(surface, 'private compatShadowCovering(');
  const can = extractMethod(surface, 'private canMeasureDocument(): boolean {');
  const sync = extractMethod(surface, 'private syncCompatCoverPolling(');
  const reset = extractMethod(surface, 'private resetCompatCoverState(');
  const diag = extractMethod(surface, 'private compatCoverDiag(');
  const arm = extractMethod(surface, 'private armCompatCoverWatchdog(');
  const clear = extractMethod(surface, 'private clearCompatCoverWatchdog(');
  const checkWd = extractMethod(surface, 'private async compatCoverWatchdogCheck(');
  const probe = extractMethod(surface, 'private pollCoveredOnce(');
  const poll = extractMethod(surface, 'private async poll(): Promise<void> {');
  const refresh = extractMethod(surface, 'private refreshSurfaceNow(): void {');
  const shared = extractMethod(surface, 'private sharedProbeRefreshChanged(): void {');
  const syncSub = extractMethod(surface, 'private syncCompatShadowSubscription(): void {');
  const release = extractMethod(surface, 'private releaseCompatShadow(): void {');
  const mirrorChanged = extractMethod(surface, 'private compatShadowMirrorChanged(): void {');
  const shadowChanged = extractMethod(surface, 'private compatShadowChanged(): void {');
  const treeChanged = extractMethod(surface, 'private compatShadowTreeChanged(): void {');
  const pool = extractMethod(surface, 'private poolParkChanged(): void {');
  const restart = extractMethod(surface, 'private restart(): void {');
  const fail = extractMethod(surface, 'private fail(): void {');
  const disappear = extractMethod(surface, 'aboutToDisappear(): void {');
  const pageBeginAt = surface.indexOf('.onPageBegin(');
  const pageBegin = pageBeginAt >= 0 ? surface.slice(pageBeginAt, pageBeginAt + 2600) : '';
  const consume = extractMethod(surface, 'private consume(text: string, moveAck: number = 0): void {');
  const fallback = extractMethod(surface, 'private compatSurfaceFallback(');
  const action = extractMethod(surface, 'private compatMirrorAction(');

  for (const [name, body] of [['syncCompatCoverPolling', sync], ['resetCompatCoverState', reset],
    ['compatCoverDiag', diag], ['armCompatCoverWatchdog', arm], ['clearCompatCoverWatchdog', clear],
    ['compatCoverWatchdogCheck', checkWd], ['pollCoveredOnce', probe], ['compatShadowTreeChanged', treeChanged],
    ['compatShadowCovering', cover], ['canMeasureDocument', can], ['compatShadowMirrorChanged', mirrorChanged],
    ['compatShadowChanged', shadowChanged], ['syncCompatShadowSubscription', syncSub], ['releaseCompatShadow', release]]) {
    check(body.length > 0, '[STOP]', `surface 缺失方法 ${name}`);
  }

  // ── STOP：覆盖期停表 ──
  check(surface.includes("@Prop @Watch('compatShadowTreeChanged') compatShadowTree: CompatTree = compatIdleTree();"),
    '[STOP]', 'compatShadowTree 必须以 @Watch(compatShadowTreeChanged) 参与覆盖期收敛（patch 更新也不漏停/恢复）');
  check(surface.includes("@Prop @Watch('compatShadowMirrorChanged') compatShadowMirror: boolean = false;"),
    '[STOP]', 'compatShadowMirror @Watch 必须保留');
  check(sync.includes('const covering: boolean = this.compatShadowCovering();') &&
    sync.includes('if (covering) {') && sync.includes('if (this.compatCoverPaused) { return; }') &&
    sync.includes('this.compatCoverPaused = true;') && sync.includes('this.stop();') &&
    sync.includes('this.armCompatCoverWatchdog();') && sync.includes('this.compatCoverDiag?.(\'pause\', reason);'),
    '[STOP]', 'syncCompatCoverPolling 覆盖入口必须置暂停 / stop() / 诊断 / 武装 watchdog');
  check(sync.includes('this.compatCoverPaused = false;') && sync.includes('this.clearCompatCoverWatchdog();') &&
    sync.includes('this.compatCoverDiag?.(\'resume\', reason);') && sync.includes('this.startPolling();') &&
    sync.includes('this.poll().catch('),
    '[STOP]', 'syncCompatCoverPolling 退出覆盖必须清 paused/watchdog、诊断并恢复 startPolling + 立即补拍');
  check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(sync) &&
    !/setInterval|requestAnimationFrame|setImmediate/.test(diag) && !/setInterval|setTimeout/.test(reset),
    '[STOP]', '覆盖收敛 / 诊断 / 重置不得内嵌轮询或定时器（定时器只在 armCompatCoverWatchdog）');
  check(can.includes('if (this.compatShadowCovering?.() === true) {\n      return false;\n    }'),
    '[STOP]', 'canMeasureDocument 覆盖期必须返回 false（非覆盖分支保持原样）');
  check(treeChanged.includes("if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }") &&
    treeChanged.includes('if (!this.alive) { return; }') &&
    treeChanged.includes("this.syncCompatCoverPolling?.('tree');"),
    '[STOP]', 'compatShadowTreeChanged 必须有开关/存活守卫并收敛覆盖轮询');
  check(mirrorChanged.includes("this.syncCompatCoverPolling?.('mirror');") &&
    shadowChanged.includes("this.syncCompatCoverPolling?.('generation');"),
    '[STOP]', 'mirror/generation @Watch 必须收敛覆盖轮询');
  check(syncSub.includes("this.syncCompatCoverPolling?.('release');") &&
    syncSub.includes("this.syncCompatCoverPolling?.('resubscribe');"),
    '[STOP]', 'compat 退订 / 重订阅必须收敛覆盖轮询（fallback / 切分区 / reload 恢复）');
  check(consume.includes('if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { this.releaseCompatShadow?.(); }') &&
    consume.includes("this.syncCompatCoverPolling?.('snapshot-not-ready');"),
    '[STOP]', '设置快照未就绪释放 compat 后必须收敛恢复轮询');
  check(restart.includes('this.releaseCompatShadow?.();\n    this.resetCompatCoverState?.();') &&
    fail.includes('this.releaseCompatShadow?.();\n    this.resetCompatCoverState?.();') &&
    disappear.includes('this.releaseCompatShadow?.();\n    this.resetCompatCoverState?.();') &&
    pageBegin.includes('this.releaseCompatShadow?.();\n        this.resetCompatCoverState?.();'),
    '[STOP]', 'reload / fail / onPageBegin / 销毁必须重置覆盖停表状态');
  check(pool.includes('this.releaseCompatShadow?.();\n    this.resetCompatCoverState?.();\n    if (this.poolParked) {\n      this.stop();\n      return;\n    }') &&
    pool.includes('this.startPolling();') && !pool.includes('this.reload(') && !pool.includes('.enabled('),
    '[STOP]', '暖池停放必须清覆盖状态并 stop()，解除仍按原闸门续跑且不重载 / enabled(false)');

  // ── NO-STOP-NONCOVER：非覆盖 / 暖池不得误停误启 ──
  check(sync.includes('if (!this.compatCoverPaused) { return; }') &&
    sync.includes('if (!this.readyDoc || !this.controllerAttached) { return; }\n    if (!this.canMeasureDocument()) { return; }'),
    '[NO-STOP-NONCOVER]', '非覆盖未暂停时 sync 必须空操作；恢复前必须复核 readyDoc/controllerAttached/canMeasureDocument');
  const poolIdx = can.indexOf('if (this.poolParked) { return false; }');
  const shellIdx = can.indexOf('if (this.shellBarPaused && (this.shellBarMode() || this.mode === \'shell-slots\')) { return false; }');
  const coverIdx = can.indexOf('if (this.compatShadowCovering?.() === true) {');
  check(poolIdx >= 0 && shellIdx > poolIdx && coverIdx > shellIdx &&
    can.includes('if (this.hostVisible || this.inlineMode()) { return true; }') &&
    can.includes("if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.hiddenPollActive && this.controllerAttached) {"),
    '[NO-STOP-NONCOVER]', 'canMeasureDocument 必须保留 R25/R27/R28 闸门顺序并只在 compat 覆盖时短路');
  check(reset.includes('this.clearCompatCoverWatchdog();') && reset.includes('this.compatCoverPaused = false;') &&
    !/startPolling|this\.poll\(/.test(reset),
    '[NO-STOP-NONCOVER]', 'resetCompatCoverState 只能清理状态，不得自行续跑轮询');
  check(!/if \(this\.compatCoverPaused\) \{ return; \}[\s\S]*this\.stop\(\);[\s\S]*\}[\s\S]*if \(this\.compatCoverPaused\)/.test(sync) &&
    sync.indexOf('if (covering) {') < sync.indexOf('if (!this.compatCoverPaused) { return; }'),
    '[NO-STOP-NONCOVER]', '覆盖判断必须先于暂停判断，非覆盖路径不得落入 stop()');

  // ── WATCHDOG：单次有界校验 + 清理 ──
  const msMatch = surface.match(/const COMPAT_COVER_WATCHDOG_MS: number = (\d+);/);
  const ms = msMatch ? Number(msMatch[1]) : -1;
  check(ms >= 10000, '[WATCHDOG]', `COMPAT_COVER_WATCHDOG_MS 必须有下限 ≥10000ms，实际 ${ms}`);
  check(countOf(arm, 'setTimeout(') === 1 && countOf(arm, 'COMPAT_COVER_WATCHDOG_MS') === 1 &&
    !/setInterval|requestAnimationFrame|setImmediate/.test(arm),
    '[WATCHDOG]', 'armCompatCoverWatchdog 必须只排一次 setTimeout(COMPAT_COVER_WATCHDOG_MS)，不得 setInterval');
  check(clear.includes('clearTimeout(this.compatCoverWatchdogTimer);') && arm.includes('this.clearCompatCoverWatchdog();'),
    '[WATCHDOG]', 'watchdog 必须可清理且武装前先清旧表');
  check(!/setTimeout|setInterval|armCompatCoverWatchdog|startPolling|pollCoveredOnce/.test(checkWd) &&
    !/setTimeout|setInterval|startPolling/.test(probe),
    '[WATCHDOG]', 'watchdog 校验与覆盖期探针不得重排定时器或启动持续轮询');
  check(checkWd.includes('desktopCompatStateScript(this.origin)') &&
    checkWd.includes('this.compatSurfaceFallback(\'cover-watchdog-state\')') &&
    checkWd.includes('this.compatSurfaceFallback(\'cover-watchdog-stale\')') &&
    checkWd.includes('if (stateRev > this.compatShadowTree.seq) {'),
    '[WATCHDOG]', 'watchdog 必须用 compatState 轻量校验并覆盖状态掉线 / 世代失配 / 漏推漂移');
  check(surface.includes('desktopCompatStateScript,') && coordinator.includes('export function desktopCompatStateScript('),
    '[WATCHDOG]', 'surface 必须复用协调器 desktopCompatStateScript（不新增脚本面）');
  check(release.includes('this.clearCompatCoverWatchdog?.();') &&
    disappear.includes('this.resetCompatCoverState?.();') && restart.includes('this.resetCompatCoverState?.();') &&
    fail.includes('this.resetCompatCoverState?.();') && pageBegin.includes('this.resetCompatCoverState?.();'),
    '[WATCHDOG]', 'watchdog 必须在退订 / 销毁 / 重载 / 失败 / 页面切换时清理');

  // ── PROBE：覆盖期单次有界补拍 ──
  check(poll.includes('const coverProbe: boolean = this.compatCoverProbeActive === true;') &&
    poll.includes('const coverProbeAllowed: boolean = coverProbe && this.compatShadowCovering?.() === true;') &&
    poll.includes('(!this.canMeasureDocument() && !coverProbeAllowed)') &&
    poll.includes('this.compatCoverProbePending = true;') &&
    poll.includes('if (this.compatCoverProbePending === true) {'),
    '[PROBE]', 'poll 必须保留 canMeasureDocument 常规闸门，只放行覆盖期显式单次探针并合并忙时补拍');
  check(probe.includes('if (this.compatShadowCovering?.() !== true) { return; }') &&
    probe.includes('this.compatCoverProbeActive = true;') && !/startPolling|setInterval|setTimeout/.test(probe),
    '[PROBE]', 'pollCoveredOnce 只在覆盖期生效、不恢复 interval');
  check(shared.includes("if (this.compatShadowCovering?.() === true) { this.pollCoveredOnce?.('probe-refresh'); }") &&
    refresh.includes("this.pollCoveredOnce?.('refresh');"),
    '[PROBE]', '宿主显式刷新与选择成功即时补拍必须降级为覆盖期单次探针，不丢主窗口状态');

  // ── PRIVACY：诊断只含枚举 / 布尔 ──
  check(diag.includes('`cover.${eventTag} reason=${reasonTag}`') &&
    diag.includes('covering=${this.compatShadowCovering() ? 1 : 0}') &&
    diag.includes('paused=${this.compatCoverPaused ? 1 : 0}') &&
    diag.includes('polling=${this.timer >= 0 ? 1 : 0}') &&
    !/label=|text=|title=|value=|body=|path=|url=|nodes=|reason=\$\{[^}]*compatShadowSurfaceId|reason=\$\{[^}]*origin/.test(diag),
    '[PRIVACY]', 'compatCoverDiag 必须只输出枚举与布尔，不含文案 / 节点 / URL / 用户数据');
  check(!/label=|text=|title=|value=|body=|path=|url=|nodes=/.test(sync) &&
    !/label=|text=|title=|value=|body=|path=|url=|nodes=/.test(probe) &&
    !/label=|text=|title=|value=|body=|path=|url=|nodes=/.test(checkWd),
    '[PRIVACY]', '覆盖期同步 / 探针 / watchdog 诊断不得携带页面数据');

  // ── SINGLE-WEB：单 WebView / 单 proxy / 镜像由 patch 推送驱动 ──
  check(countOf(surface, 'Web({') === 1 && countOf(surface, 'this.pageWeb()') === 1 &&
    countOf(surface, 'javaScriptProxy(') === 1 && countOf(surface, 'CompatMirrorSurface(') === 1,
    '[SINGLE-WEB-PROXY]', '必须保持单 WebView / 单 javaScriptProxy / 单 CompatMirrorSurface（不新增第二 WebView）');
  check(!/\bWeb\s*\(|WebView|@ohos\.web\.webview/.test(mirror) && !/\bWeb\s*\(|WebView|@ohos\.web\.webview/.test(view),
    '[SINGLE-WEB-PROXY]', 'CompatMirrorSurface / CompatNodeView 不得创建任何 WebView');
  const proxyMethods = extractMethod(surface, 'private surfaceProxyMethods(');
  check(surface.includes('methodList: this.surfaceProxyMethods(), controller: this.controller') &&
    proxyMethods.includes('if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; }') &&
    proxyMethods.includes('if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; }') &&
    proxyMethods.includes('return this.settingsCompatProxyMethods?.() ?? [];') &&
    countOf(surface, 'desktopCompatSubscribeScript(') === 1 && countOf(surface, 'desktopCompatUnsubscribeScript(') === 1 &&
    countOf(compatUi, 'function createCompatUi(') === 1 && countOf(client, 'compatState') >= 1 &&
    compatUi.includes('const MutationObserverCtor = source.MutationObserver !== undefined') &&
    compatUi.includes('function emitPatch(upserts, removedIds) {') &&
    compatUi.includes('function applyScan(emitMode) {'),
    '[SINGLE-WEB-PROXY]', '单 proxy 方法表（overlay / file-row opt-in / settings 兼容三分支）/ 单订阅退订脚本 / hostcore patch 推送驱动必须保留（镜像刷新由 tree/patch 驱动）');
  check(mirror.includes('compatShadowTree') || surface.includes('CompatMirrorSurface({') &&
    surface.includes('tree: this.compatShadowTree'), '[SINGLE-WEB-PROXY]', '镜像仍由 compatShadowTree 驱动');

  // ── ZERO-TP：R27 零第三方隐藏停表 / 共享探针锚点 ──
  check(surface.includes('@Prop sharedSettingsProbe: boolean = false;') &&
    surface.includes("@Prop @Watch('hiddenPollChanged') hiddenPollActive: boolean = false;") &&
    surface.includes("@Prop @Watch('sharedProbeRefreshChanged') sharedProbeRefresh: number = 0;") &&
    surface.includes('if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.hiddenPollActive && this.controllerAttached) {') &&
    surface.includes('private hiddenPollChanged(): void {'),
    '[ZERO-THIRDPARTY]', 'R27 共享探针 / 隐藏停表锚点不得回退');
  check(!/deveco/i.test(sync + reset + diag + arm + clear + checkWd + probe) &&
    !/deveco/i.test(coordinator),
    '[ZERO-THIRDPARTY]', '覆盖期降载路径不得按插件名 / 第三方包特判');

  // ── ACTION-FALLBACK：R54 动作 / ack / 回退 + R53 C 可见性锚点 ──
  check(action.length > 0 && action.includes('compatActionDiag(') &&
    action.includes('desktopCompatWireAction(action, this.compatShadowSurfaceId)') &&
    action.includes("this.compatSurfaceFallback('open-original')") &&
    surface.includes('private compatMirrorActionCount') &&
    fallback.includes('this.onCompatShadowFallback(reason);') &&
    coordinator.includes('acceptPush(raw: string): DesktopCompatPushOutcome {') &&
    coordinator.includes('acceptSurfaceFallback(reason: string): DesktopCompatPushOutcome {'),
    '[ACTION-FALLBACK]', 'R54 动作派发 / 回执 / 回退锚点（含 watchdog 整面回退）必须保留');
  check(surface.includes('if (this.compatShadowCovering()) {\n          Stack() {\n            CompatMirrorSurface({') &&
    surface.includes('if (this.compatShadowCovering?.() === true) { return 0; }') &&
    surface.includes('if (this.compatShadowCovering?.() === true) { return HitTestMode.None; }'),
    '[ACTION-FALLBACK]', 'R53 镜像挂载 / C 不可见 / 命中摘除锚点必须保留（回退即恢复 C 可见可点）');
  check(countOf(surface, 'if (this.compatShadowCovering?.() === true) { return false; }') === 2,
    '[ACTION-FALLBACK]', 'R53 C 读屏/焦点隐藏覆盖点计数必须保持 2（新增覆盖判断不得改变原可见性锚点数量）');
  check(surface.includes('desktopCompatEnvelopeCheck(') &&
    coordinator.includes("type !== 'tree' && type !== 'patch' && type !== 'ack'"),
    '[ACTION-FALLBACK]', 'compat 信封 / ack / patch / tree 协议路径不得回退');

  // ── PERF：R25-5/R26-2/R23 性能与快照锚点 ──
  check(surface.includes('const POLL_MS: number = 900;') && surface.includes('const POLL_IDLE_MS: number = 4000;') &&
    surface.includes('const POLL_STABLE_ROUNDS: number = 3;') &&
    surface.includes('const POLL_SWITCH_FRAME_MS: number = 16;') &&
    surface.includes('const POLL_CONFIRM_MS: number = 140;'),
    '[PERF]', 'R23-2 / R25-3 轮询常量必须保留');
  check(poll.includes('idleEligible') && poll.includes('POLL_IDLE_MS') === false &&
    poll.includes('this.pollIdleMode = true;') && poll.includes('if (this.refreshPending === true) {') &&
    poll.includes('this.compatCoverProbePending === true'),
    '[PERF]', 'poll 稳态退避 / 忙时合并补拍 / R55-6 合并探针锚点必须保留');
  check(refresh.includes('POLL_SWITCH_FRAME_MS') && refresh.includes('POLL_CONFIRM_MS') &&
    refresh.includes('this.poll().then(') && refresh.includes('this.refreshGeneration++'),
    '[PERF]', 'refreshSurfaceNow 下一帧 / 确认拍 / 世代作废性能锚点必须保留');
  check(surface.includes("if (this.poolParked) { return false; }") &&
    surface.includes('if (this.hostVisible || this.inlineMode()) { return true; }'),
    '[PERF]', 'R25/R28 快照测量闸门必须保留');

  return problems;
}

// ───────────────────────────── 动态校验（真实方法体） ─────────────────────────────

async function dynamicChecks(src, problems) {
  const push = (msg) => { if (problems.length < 200) { problems.push(`[DYNAMIC] ${msg}`); } };
  const check = (cond, msg) => { if (!cond) { push(msg); } };
  let core;
  try {
    core = loadCore(src.coordinator, src.protocol);
  } catch (error) {
    push('协调器/协议装载失败: ' + error.message);
    return;
  }
  const built = buildCoverHarness(src.surface, core);
  if (!built) { push('覆盖期覆盖方法无法编译为离线 harness'); return; }
  const { Harness, watchdogMs } = built;
  const stateScript = core.coord.desktopCompatStateScript(ORIGIN);
  check(typeof stateScript === 'string' && stateScript.includes('api.compatState'),
    'desktopCompatStateScript 未生成 compatState 轻量校验脚本');

  const fallbackState = (h) => {
    h.compatShadowMirror = false;
    h.compatShadowTree = { surfaceId: h.compatShadowSurfaceId, status: 'fallback', nodes: [], seq: 4, generation: 3 };
  };
  const doubleWrap = (value) => JSON.stringify(JSON.stringify(value));
  const readyState = (over) => Object.assign({
    enabled: true, status: 'ready', surfaceId: SURFACE_ID, generation: 3, rev: 4
  }, over || {});

  // 1) 覆盖期停表：stop / paused / watchdog 一次 / canMeasureDocument=false
  try {
    const h = new Harness();
    h.pollIdleMode = true;
    h.timer = 7;
    check(h.compatShadowCovering() === true, '夹具初始应为覆盖态');
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === true, '覆盖期未置暂停');
    check(h.stopped === 1 && h.timer === -1, '覆盖期未 stop() 清 interval');
    check(h.started === 0 && h.polls === 0, '覆盖期不应启动轮询或补拍');
    check(h.canMeasureDocument() === false, '覆盖期 canMeasureDocument 必须 false');
    const timers = activeTimers(h);
    check(timers.length === 1 && timers[0].ms === watchdogMs && watchdogMs >= 10000,
      `watchdog 必须只有一个且 ≥10s（got=${timers.map((t) => t.ms).join(',')}）`);
    check(h.diags.some((line) => line.startsWith('cover.pause reason=mirror') && line.includes('polling=0') && line.includes('covering=1')),
      '缺 cover.pause 诊断或字段不全');
    // 覆盖期 patch 反复触发（tree 更新 / mirror 不变）不得重复停表或重武装
    const diagCount = h.diags.length;
    const stopCount = h.stopped;
    h.compatShadowTree = { surfaceId: 'compat:dev', status: 'ready', nodes: [{ id: 'n1' }, { id: 'n2' }], seq: 5, generation: 3 };
    h.syncCompatCoverPolling('tree');
    h.syncCompatCoverPolling('mirror');
    check(h.stopped === stopCount && h.started === 0 && h.polls === 0, '覆盖期重复收敛不得重复 stop/start/poll');
    check(activeTimers(h).length === 1, '覆盖期重复收敛不得重排 watchdog');
    check(h.diags.length === diagCount, '覆盖期重复收敛不得刷诊断');
  } catch (error) { push('覆盖停表用例异常: ' + error.message); }

  // 2) fallback 恢复：清 watchdog / 恢复 R23-2 轮询 / 立即补拍 / C 可见性回退
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    fallbackState(h);
    const beforeStop = h.stopped;
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === false, 'fallback 后未清 paused');
    check(activeTimers(h).length === 0, 'fallback 后未清 watchdog');
    check(h.stopped === beforeStop, 'fallback 恢复不应再 stop');
    check(h.started === 1 && h.polls === 1 && h.timer >= 0, 'fallback 后未恢复 startPolling + 立即补拍');
    check(h.canMeasureDocument() === true, 'fallback 后 canMeasureDocument 应恢复 true');
    check(h.compatShadowCovering() === false, 'fallback 后不应仍覆盖 C');
    check(h.diags.some((line) => line.startsWith('cover.resume reason=mirror') && line.includes('covering=0')),
      '缺 cover.resume 诊断');
  } catch (error) { push('fallback 恢复用例异常: ' + error.message); }

  // 3) 非覆盖不得误停 / 误启
  try {
    const h = new Harness();
    h.compatShadowMirror = false;
    h.compatShadowTree = { status: 'idle', nodes: [], seq: 0, generation: 0 };
    h.timer = 3;
    h.syncCompatCoverPolling('mirror');
    h.syncCompatCoverPolling('tree');
    check(h.compatCoverPaused === false && h.stopped === 0 && h.started === 0 && h.polls === 0 && h.timer === 3,
      '非覆盖态 sync 必须完全空操作（不得停表 / 起表 / 补拍）');
    check(activeTimers(h).length === 0, '非覆盖态不得武装 watchdog');
    check(h.canMeasureDocument() === true, '非覆盖可见设置面 canMeasureDocument 应保持 true');
  } catch (error) { push('非覆盖空操作用例异常: ' + error.message); }

  // 4) 暖池停放 / 隐藏停表：暂停态恢复也不得起表
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    h.resetCompatCoverState();
    h.poolParked = true;
    fallbackState(h);
    check(h.compatCoverPaused === false && activeTimers(h).length === 0, '暖池停放 reset 后状态未清');
    check(h.canMeasureDocument() === false, '暖池停放 canMeasureDocument 必须 false');
    h.compatCoverPaused = true;
    h.syncCompatCoverPolling('release');
    check(h.started === 0 && h.polls === 0 && h.timer === -1, '暖池停放恢复路径不得启动轮询');
    check(h.compatCoverPaused === false, '暖池停放恢复路径应清 paused');

    const hidden = new Harness();
    hidden.syncCompatCoverPolling('mirror');
    fallbackState(hidden);
    hidden.hostVisible = false;
    hidden.hiddenPollActive = false;
    hidden.compatCoverPaused = true;
    hidden.started = 0;
    hidden.polls = 0;
    hidden.timer = -1;
    hidden.syncCompatCoverPolling('release');
    check(hidden.started === 0 && hidden.polls === 0 && hidden.timer === -1,
      '隐藏停表（hostVisible=false / hiddenPollActive=false）恢复不得起表');
  } catch (error) { push('暖池/隐藏用例异常: ' + error.message); }

  // 5) 切分区 / reload：先恢复，再被新覆盖接管
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    h.compatShadowSurfaceId = 'compat:next';
    h.compatShadowGeneration = 7;
    fallbackState(h);
    h.syncCompatCoverPolling('generation');
    check(h.started === 1 && h.polls === 1 && activeTimers(h).length === 0, '切分区过渡未恢复原轮询');
    h.compatShadowSurfaceId = 'compat:next';
    h.compatShadowGeneration = 7;
    h.compatShadowTree = { surfaceId: 'compat:next', status: 'ready', nodes: [{ id: 'm1' }], seq: 9, generation: 7 };
    h.compatShadowMirror = true;
    h.timer = 2;
    const stopBefore = h.stopped;
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === true && h.stopped === stopBefore + 1 && h.timer === -1 &&
      activeTimers(h).length === 1, '新世代覆盖到位后未重新停表 / 武装 watchdog');
  } catch (error) { push('切分区用例异常: ' + error.message); }

  // 6) 覆盖期单次有界探针（不重排 interval、忙时合并）
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    h.polls = 0;
    h.pollCoveredOnce('probe-refresh');
    check(h.polls === 1 && h.compatCoverPaused === true && h.timer === -1 && activeTimers(h).length === 1,
      '覆盖期显式刷新探针应只补一拍且不恢复 interval / 不重排 watchdog');
    check(h.diags.some((line) => line.startsWith('cover.probe reason=probe-refresh')), '缺 cover.probe 诊断');
    h.polls = 0;
    h.busy = true;
    h.pollCoveredOnce('refresh');
    check(h.polls === 0 && h.compatCoverProbePending === true, '忙时覆盖探针应合并为 pending 一次');
    h.busy = false;
    const idle = new Harness();
    idle.compatShadowMirror = false;
    idle.compatShadowTree = { status: 'idle', nodes: [], seq: 0, generation: 0 };
    idle.pollCoveredOnce('refresh');
    check(idle.polls === 0 && idle.compatCoverProbeActive === false, '非覆盖态不得触发覆盖探针');
  } catch (error) { push('覆盖探针用例异常: ' + error.message); }

  // 7) watchdog 健康：单次轻量校验后结束（不重排、不轮询、不 stop）
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    const timer = activeTimers(h)[0];
    h.stateResult = doubleWrap(readyState());
    const stopBefore = h.stopped;
    h.polls = 0;
    timer.active = false;
    timer.fn();
    await flushAsync();
    check(h.scripts.length === 1 && h.scripts[0] === stateScript, 'watchdog 未执行 desktopCompatStateScript 校验');
    check(h.fallbacks.length === 0, 'watchdog 健康误回退');
    check(activeTimers(h).length === 0, 'watchdog 健康校验后不得重新武装（单次有界）');
    check(h.stopped === stopBefore && h.polls === 0 && h.started === 0, 'watchdog 健康校验不得启停轮询');
    check(h.diags.some((line) => line.startsWith('cover.watchdog reason=ok')), '缺 watchdog ok 诊断');
    // 单层 JSON 回执同样可解析
    const single = new Harness();
    single.syncCompatCoverPolling('mirror');
    const timer2 = activeTimers(single)[0];
    single.stateResult = JSON.stringify(readyState());
    timer2.active = false;
    timer2.fn();
    await flushAsync();
    check(single.fallbacks.length === 0 && single.diags.some((line) => line.startsWith('cover.watchdog reason=ok')),
      'watchdog 单层 JSON 回执应判健康');
  } catch (error) { push('watchdog 健康用例异常: ' + error.message); }

  // 8) watchdog 异常：状态掉线 / 身份失配 / 漏推漂移 / reject / 空回执 / 坏 JSON → 回退 C
  const watchdogFailures = [
    ['state-lost', { state: doubleWrap(readyState({ status: 'unsupported' })), reason: 'cover-watchdog-state', tag: 'state-lost' }],
    ['disabled', { state: doubleWrap(readyState({ enabled: false })), reason: 'cover-watchdog-state', tag: 'state-lost' }],
    ['identity', { state: doubleWrap(readyState({ generation: 8 })), reason: 'cover-watchdog-state', tag: 'state-lost' }],
    ['stale-push', { state: doubleWrap(readyState({ rev: 9 })), reason: 'cover-watchdog-stale', tag: 'stale-push' }],
    ['reject', { reject: true, reason: 'cover-watchdog-reject', tag: 'state-reject' }],
    ['empty', { state: '', reason: 'cover-watchdog-empty', tag: 'state-empty' }],
    ['bad', { state: '{"enabled":true', reason: 'cover-watchdog-bad', tag: 'state-bad' }]
  ];
  for (const [name, spec] of watchdogFailures) {
    try {
      const h = new Harness();
      h.syncCompatCoverPolling('mirror');
      const timer = activeTimers(h)[0];
      if (spec.reject) { h.stateReject = true; } else { h.stateResult = spec.state; }
      timer.active = false;
      timer.fn();
      await flushAsync();
      check(h.fallbacks.includes(spec.reason), `watchdog ${name} 未回退 ${spec.reason}（got=${h.fallbacks.join(',')}）`);
      check(h.diags.some((line) => line.startsWith(`cover.watchdog reason=${spec.tag}`)),
        `watchdog ${name} 缺 ${spec.tag} 诊断`);
      check(h.started === 0 && h.polls === 0 && activeTimers(h).length === 0,
        `watchdog ${name} 回退路径不得自行恢复轮询（应由宿主回退后统一恢复）`);
    } catch (error) { push(`watchdog ${name} 用例异常: ` + error.message); }
  }

  // 9) 覆盖退出后迟到的 watchdog 回调不得执行（清理有效）
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    const timer = activeTimers(h)[0];
    fallbackState(h);
    h.syncCompatCoverPolling('mirror');
    h.stateResult = doubleWrap(readyState({ status: 'unsupported' }));
    timer.active = false;
    timer.fn();
    await flushAsync();
    check(h.scripts.length === 0 && h.fallbacks.length === 0, '覆盖退出后迟到的 watchdog 仍执行');
  } catch (error) { push('watchdog 迟到回调用例异常: ' + error.message); }

  // 10) 稳定序列：覆盖（停表）→ fallback（恢复）→ 重新覆盖（再停）→ 销毁 reset
  try {
    const h = new Harness();
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === true && h.timer === -1 && activeTimers(h).length === 1, '序列：首次覆盖未停表');
    fallbackState(h);
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === false && h.started === 1 && h.polls === 1 && activeTimers(h).length === 0,
      '序列：fallback 未恢复');
    h.compatShadowMirror = true;
    h.compatShadowTree = { surfaceId: 'compat:dev', status: 'ready', nodes: [{ id: 'n1' }], seq: 4, generation: 3 };
    h.syncCompatCoverPolling('mirror');
    check(h.compatCoverPaused === true && activeTimers(h).length === 1, '序列：重新覆盖未再停表');
    h.resetCompatCoverState();
    check(h.compatCoverPaused === false && activeTimers(h).length === 0 && h.compatCoverWatchdogTimer === -1,
      '序列：reset 未清状态 / watchdog');
  } catch (error) { push('稳定序列用例异常: ' + error.message); }
}

async function analyze(src) {
  const problems = staticChecks(src);
  await dynamicChecks(src, problems);
  return problems;
}

// ───────────────────────────── 自检：旧行为 / 退化变异必须判红 ─────────────────────────────

const MUTATIONS = [
  ['stop-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(', '      this.stop();\n', '');
  }],
  ['resume-start-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(', '    this.startPolling();\n', '');
  }],
  ['resume-poll-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(', '    this.poll().catch((): void => {});\n', '');
  }],
  ['resume-watchdog-clear-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(', '    this.clearCompatCoverWatchdog();\n', '');
  }],
  ['cover-gate-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private canMeasureDocument(): boolean {',
      '    if (this.compatShadowCovering?.() === true) {\n      return false;\n    }\n', '');
  }],
  ['tree-watch-removed', '[STOP]', (s) => {
    s.surface = s.surface.replace("@Prop @Watch('compatShadowTreeChanged') compatShadowTree", '@Prop compatShadowTree');
  }],
  ['mirror-sync-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private compatShadowMirrorChanged(): void {',
      "    this.syncCompatCoverPolling?.('mirror');\n", '');
  }],
  ['release-sync-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatShadowSubscription(): void {',
      "      this.syncCompatCoverPolling?.('release');\n", '');
  }],
  ['noncover-guard-removed', '[NO-STOP-NONCOVER]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(', 'if (!this.compatCoverPaused) { return; }', 'if (false) { return; }');
  }],
  ['resume-canmeasure-removed', '[NO-STOP-NONCOVER]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private syncCompatCoverPolling(',
      '    if (!this.canMeasureDocument()) { return; }\n', '');
  }],
  ['pool-stop-removed', '[STOP]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private poolParkChanged(): void {',
      '    if (this.poolParked) {\n      this.stop();\n      return;\n    }', '    if (this.poolParked) {\n      return;\n    }');
  }],
  ['watchdog-too-short', '[WATCHDOG]', (s) => {
    s.surface = s.surface.replace('const COMPAT_COVER_WATCHDOG_MS: number = 15000;', 'const COMPAT_COVER_WATCHDOG_MS: number = 1000;');
  }],
  ['watchdog-interval', '[WATCHDOG]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private armCompatCoverWatchdog(): void {',
      'this.compatCoverWatchdogTimer = setTimeout(', 'this.compatCoverWatchdogTimer = setInterval(');
  }],
  ['watchdog-rearms', '[WATCHDOG]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private async compatCoverWatchdogCheck(',
      "    this.compatCoverDiag?.('watchdog', 'ok');", "    this.armCompatCoverWatchdog();\n    this.compatCoverDiag?.('watchdog', 'ok');");
  }],
  ['watchdog-stale-removed', '[WATCHDOG]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private async compatCoverWatchdogCheck(',
      '    if (stateRev > this.compatShadowTree.seq) {\n      this.compatCoverDiag?.(\'watchdog\', \'stale-push\');\n      this.compatSurfaceFallback(\'cover-watchdog-stale\');\n      return;\n    }\n', '');
  }],
  ['watchdog-clear-removed', '[WATCHDOG]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private releaseCompatShadow(): void {',
      '    this.clearCompatCoverWatchdog?.();\n', '');
  }],
  ['probe-cover-check-removed', '[PROBE]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private pollCoveredOnce(',
      "    if (this.compatShadowCovering?.() !== true) { return; }\n", '');
  }],
  ['poll-gate-removed', '[PROBE]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private async poll(): Promise<void> {',
      '(!this.canMeasureDocument() && !coverProbeAllowed)', '(!this.canMeasureDocument())');
  }],
  ['probe-refresh-removed', '[PROBE]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private sharedProbeRefreshChanged(): void {',
      "      if (this.compatShadowCovering?.() === true) { this.pollCoveredOnce?.('probe-refresh'); }\n", '');
  }],
  ['diag-leaks-label', '[PRIVACY]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private compatCoverDiag(', '`cover.${eventTag} reason=${reasonTag}`',
      '`cover.${eventTag} reason=${reasonTag} label=${this.compatShadowSurfaceId}`');
  }],
  ['second-webview', '[SINGLE-WEB-PROXY]', (s) => {
    s.mirror += '\nfunction __extra() { return Web({ src: \'x\' }); }\n';
  }],
  ['apply-scan-removed', '[SINGLE-WEB-PROXY]', (s) => {
    s.compatUi = s.compatUi.replace('function applyScan(emitMode) {', 'function applyScanOff(emitMode) {');
  }],
  ['zero-tp-anchor-removed', '[ZERO-THIRDPARTY]', (s) => {
    s.surface = s.surface.replace('if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.hiddenPollActive && this.controllerAttached) {',
      'if (false) {');
  }],
  ['watchdog-fallback-removed', '[WATCHDOG]', (s) => {
    s.surface = replaceInMethod(s.surface, 'private async compatCoverWatchdogCheck(',
      "      this.compatSurfaceFallback('cover-watchdog-state');\n", '');
  }],
  ['cover-visible-anchor-count', '[ACTION-FALLBACK]', (s) => {
    s.surface = s.surface.replace('if (this.compatShadowCovering?.() === true) { return 0; }',
      '/* removed */');
  }],
  ['perf-idle-anchor-removed', '[PERF]', (s) => {
    s.surface = s.surface.replace('if (this.hostVisible || this.inlineMode()) { return true; }', 'if (this.hostVisible) { return true; }');
  }]
];

function applyMutation(src, mutate) {
  const clone = Object.assign({}, src);
  mutate(clone);
  return clone;
}

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const src = loadSources();
  const problems = await analyze(src);
  if (problems.length > 0) {
    console.error(`FAIL check-compat-cover-lowoverhead-r55（${problems.length} 项）`);
    for (const problem of problems.slice(0, 40)) { console.error('  ✗ ' + problem); }
    process.exit(1);
  }
  if (!selfTest) {
    console.log('PASS check-compat-cover-lowoverhead-r55（R55-6：覆盖期停 C 快照轮询 / tree-patch 驱动镜像 / watchdog 有界校验与整面回退 / 覆盖期单次探针 / 非覆盖·暖池·隐藏不误停 / 恢复原轮询；单 Web 单 proxy 零第三方 + R54 动作与 R25/R26/R23 性能锚点保留）');
    return;
  }
  const failed = [];
  for (const [name, tag, mutate] of MUTATIONS) {
    const mutated = applyMutation(src, mutate);
    if (JSON.stringify(mutated) === JSON.stringify(src)) {
      failed.push(`${name}: 变异未命中`);
      continue;
    }
    const found = await analyze(mutated);
    if (!found.some((problem) => problem.startsWith(tag))) {
      failed.push(`${name}: 未命中预期标签 ${tag}（actual=${found.slice(0, 2).join(' | ') || 'clean'}）`);
    }
  }
  if (failed.length > 0) {
    console.error(`FAIL check-compat-cover-lowoverhead-r55 --self-test（${failed.length}/${MUTATIONS.length} 变异失守）`);
    for (const line of failed) { console.error('  ✗ 自检变异未命中 ' + line); }
    process.exit(1);
  }
  console.log(`PASS check-compat-cover-lowoverhead-r55 --self-test（${MUTATIONS.length} 个旧行为/退化变异全部判红）`);
}

main().catch((error) => {
  console.error('FAIL check-compat-cover-lowoverhead-r55: ' + (error && error.stack ? error.stack : error));
  process.exit(1);
});
