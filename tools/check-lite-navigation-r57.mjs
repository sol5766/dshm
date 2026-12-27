#!/usr/bin/env node
/**
 * R57-1 门禁：lite 真机导航不开始（Visibility.None 预挂吞导航）修复。
 *
 * 根因锁定：
 *   ROOT          SettingsPane 在非插件分区预挂常驻 C 时父容器是 Visibility.None；
 *                 ArkWeb 在 Visibility.None 下不渲染，loadUrl 后不会触发 page.begin/http/error。
 *   NAV-DEFER     Surface 识别 hiddenProbeSurface：armLiteSettingsDeadline 不武装 8s 期限，只登记延后；
 *   NAV-LOAD      loadSurface 在延后态直接返回，不在隐藏预挂阶段 loadUrl；
 *   NAV-VISIBLE   onVisibleAreaChange 真正可见后调用 resumeDeferredLiteSettings；
 *   NAV-RESUME    可见时以可见时刻重新武装默认期限并走同一 loadSurface（单 Web / 单 proxy / 默认 8s 不变）；
 *   NAV-FALLBACK  超时仍走 tryLiteSettingsFallback('timeout') → exhausted → 原 launchUrl，安全回退不循环；
 *                 R59-1 起 restart 先登记 lite 尝试/shellUrl/8s 期限，再启动 cookie 预置，最后 loadSurface；
 *   HOST-ROUTE    host 路由 exact /__dshm/settings-lite、auth=required、HTML 可解析、Content-Length 精确、
 *                 REQUEST/RESPOND/BOOT 诊断有界且不含 URL / query / token / cookie / principal；
 *   HTTP          真实 loopback HTTP 请求在合理时间内收到完整 200 HTML（验证响应会提交给 WebView）。
 *
 * 用法：
 *   node tools/check-lite-navigation-r57.mjs
 *   node tools/check-lite-navigation-r57.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  helper: 'entry/src/main/ets/desktop/DesktopSettingsLite.ets',
  slot: 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  plugin: 'hostcore/plugins/dshm-settings-lite/lib/index.js',
};

function loadSources() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      out += ch; i += 1;
      while (i < src.length) {
        const c = src[i]; out += c; i += 1;
        if (c === '\\') { if (i < src.length) { out += src[i]; i += 1; } continue; }
        if (c === q) break;
      }
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue; }
    if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue; }
    out += ch; i += 1;
  }
  return out;
}

function matchBrace(src, openIndex) {
  let depth = 0; let i = openIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch; i += 1;
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1; }
      i += 1; continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) return i + 1; }
    i += 1;
  }
  return -1;
}

function methodSource(src, signature) {
  const start = src.indexOf(signature);
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  const end = matchBrace(src, brace);
  return end < 0 ? '' : src.slice(start, end);
}

const TIMEOUT = 8000;

function staticChecks(src) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const { helper, surface, pane, plugin } = src;
  const s = stripComments(surface);
  const p = stripComments(pane);
  const idx = stripComments(plugin);

  // ROOT：预挂父容器确实为 Visibility.None；修复不能依赖改 SettingsPane。
  if (!p.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),')) {
    bad('ROOT', 'SettingsPane 不再以 pluginOriginalSurfaceActive 派生 hiddenProbeSurface（预挂场景假设失效）');
  }
  if (!p.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)')) {
    bad('ROOT', 'SettingsPane 插件原版面不再使用 Visibility.None 预挂（需同步复核 R57-1 延后逻辑）');
  }
  if (!/export const DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;/.test(helper)) {
    bad('TIMEOUT', 'lite 默认期限 8000ms 被改动（R57-1 不改默认期限）');
  }

  // NAV-DEFER：字段 + arm 开头隐藏延后（必须在 begin/timer 之前）。
  if (!s.includes('private liteSettingsDeferred: boolean = false;')) {
    bad('NAV-DEFER', '缺少 liteSettingsDeferred 状态');
  }
  const arm = methodSource(s, 'private armLiteSettingsDeadline(revision: number, liteTarget: string): void {');
  const guardAt = arm.indexOf('if (this.hiddenProbeSurface) {\n      this.liteSettingsDeferred = true;\n      return;\n    }');
  const beginAt = arm.indexOf('this.liteTimingBegin(revision, timeoutMs);');
  const timerAt = arm.indexOf('this.liteSettingsTimer = setTimeout');
  if (guardAt < 0) bad('NAV-DEFER', 'armLiteSettingsDeadline 缺 hiddenProbeSurface 延后关口');
  if (!(guardAt >= 0 && beginAt > guardAt && timerAt > beginAt)) {
    bad('NAV-DEFER', '隐藏延后关口必须先于 liteTimingBegin/setTimeout（隐藏期不得耗 8s 期限）');
  }
  if (!/this\.liteTimingBegin\(revision, timeoutMs\);\s*\n\s*this\.liteSettingsTimer = setTimeout/.test(arm)) {
    bad('NAV-DEFER', 'arm 的 begin→timer 原始顺序被改（R56 门禁基线）');
  }

  // NAV-LOAD：loadSurface 延后态直接返回，不能预挂 loadUrl。
  const load = methodSource(s, 'private loadSurface(): void {');
  if (!load.includes('if (this.liteSettingsDeferred) { return; }')) {
    bad('NAV-LOAD', 'loadSurface 缺 liteSettingsDeferred 早退（隐藏预挂仍会 loadUrl）');
  }
  const deferReturnAt = load.indexOf('if (this.liteSettingsDeferred) { return; }');
  const loadTimerAt = load.indexOf('setTimeout(');
  if (!(deferReturnAt >= 0 && loadTimerAt > deferReturnAt)) {
    bad('NAV-LOAD', 'liteSettingsDeferred 早退必须先于 loadSurface 的 50ms loadUrl 定时器');
  }

  // NAV-RESUME：延后恢复方法必须以可见时刻重新 arm 再 loadSurface。
  const resume = methodSource(s, 'private resumeDeferredLiteSettings(): void {');
  if (!resume) {
    bad('NAV-RESUME', '缺少 resumeDeferredLiteSettings()');
  } else {
    for (const piece of [
      'if (!this.liteSettingsDeferred || !this.alive || this.hiddenProbeSurface) { return; }',
      'if (!this.liteSettingsAttempt || this.shellUrl.length === 0) { return; }',
      'this.liteSettingsDeferred = false;',
      'this.armLiteSettingsDeadline(this.revision, this.shellUrl);',
      'this.loadSurface();',
    ]) {
      if (!resume.includes(piece)) bad('NAV-RESUME', `resume 缺必要步骤：${piece}`);
    }
    const armCall = resume.indexOf('this.armLiteSettingsDeadline(this.revision, this.shellUrl);');
    const loadCall = resume.indexOf('this.loadSurface();');
    if (!(armCall >= 0 && loadCall > armCall)) bad('NAV-RESUME', 'resume 必须先重新武装期限再 loadSurface');
  }

  // NAV-VISIBLE：真正可见回调里恢复；且原有 hostVisible/vis/poll 语义仍在。
  const visStart = s.indexOf('.onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {');
  const visBlock = visStart < 0 ? '' : s.slice(visStart, matchBrace(s, s.indexOf('{', visStart)));
  if (!visBlock.includes('this.hostVisible = isVisible || ratio > 0;')) {
    bad('NAV-VISIBLE', 'onVisibleAreaChange 的 hostVisible 语义丢失');
  }
  if (!visBlock.includes('if (this.liteSettingsDeferred) { this.resumeDeferredLiteSettings(); }')) {
    bad('NAV-VISIBLE', 'onVisibleAreaChange 未在真正可见时恢复延后的 lite 导航');
  }
  const hostAt = visBlock.indexOf('this.hostVisible = isVisible || ratio > 0;');
  const resumeAt = visBlock.indexOf('this.resumeDeferredLiteSettings();');
  if (!(resumeAt > hostAt && resumeAt >= 0)) {
    bad('NAV-VISIBLE', '可见恢复必须在 hostVisible 置位之后调用');
  }
  for (const piece of ['this.liteTimingDiag(\'vis\',', 'if (this.canMeasureDocument()) {', 'this.startPolling();']) {
    if (!visBlock.includes(piece)) bad('NAV-VISIBLE', `onVisibleAreaChange 既有语义缺失：${piece}`);
  }

  // NAV-FALLBACK：8s 超时仍回退原地址；restart 清理延后且保留原 lite 分支。
  if (!arm.includes("this.tryLiteSettingsFallback('timeout');")) {
    bad('NAV-FALLBACK', 'lite 超时不再回退原地址');
  }
  const restart = methodSource(s, 'private restart(): void {');
  if (!restart.includes('this.liteSettingsDeferred = false;')) {
    bad('NAV-FALLBACK', 'restart 未清理 liteSettingsDeferred');
  }
  const restartBranch = /if \(liteTarget\.length > 0\) \{\s*\n\s*this\.liteSettingsAttempt = true;\s*\n\s*this\.shellUrl = liteTarget;\s*\n\s*this\.armLiteSettingsDeadline\(this\.revision, liteTarget\);\s*\n\s*\} else \{\s*\n\s*this\.shellUrl = target;\s*\n\s*\}/.exec(restart);
  if (!restartBranch) {
    bad('NAV-FALLBACK', 'restart 的 lite/原地址分支被改（回退链失效）');
  }
  const authCallAt = restart.indexOf('this.startLiteSettingsAuth(this.revision, liteTarget);');
  const branchEndAt = restartBranch ? restartBranch.index + restartBranch[0].length : -1;
  const restartLoadAt = restart.indexOf('this.loadSurface();');
  if (!(authCallAt > branchEndAt && restartLoadAt > authCallAt)) {
    bad('NAV-FALLBACK', 'restart 必须先登记 lite 尝试/shellUrl/8s 期限，再启动 cookie 预置，最后 loadSurface（R59-1）');
  }
  const fallback = methodSource(s, 'private tryLiteSettingsFallback(reason: string): boolean {');
  if (!fallback.includes('this.liteSettingsExhausted = true;') ||
    !fallback.includes('this.liteSettingsAttempt = false;') ||
    !fallback.includes('this.liteSettingsDeferred = false;')) {
    bad('NAV-FALLBACK', '回退状态清理不完整（exhausted/attempt/deferred）');
  }
  if (/\bsetTimeout\b|\bsetInterval\b|\bawait\b|\basync\b|\bloadUrl\b/.test(fallback)) {
    bad('NAV-FALLBACK', 'tryLiteSettingsFallback 必须保持同步快速');
  }
  const confirm = methodSource(s, 'private confirmLiteSettingsReady(): void {');
  if (!confirm.includes('this.liteSettingsDeferred = false;')) {
    bad('NAV-FALLBACK', 'confirmLiteSettingsReady 未清理 deferred');
  }

  // 单 Web / 单 proxy / 单 interval / 单 onVisibleAreaChange 保持不变。
  const count = (needle) => s.split(needle).length - 1;
  if (count('new webview.WebviewController') !== 1 || count('.javaScriptProxy(') !== 1) {
    bad('SINGLE-WEB', 'lite 导航修复不得新增第二个 WebView/代理');
  }
  if (count('setInterval(') !== 1 || count('.onVisibleAreaChange([0.0, 1.0],') !== 1) {
    bad('SINGLE-WEB', '不得新增第二份持续轮询或可见性监听');
  }

  // HOST-ROUTE / 安全 / 诊断。
  if (!/path: LITE_ROUTE,\s*\n\s*auth: 'required'/.test(idx)) {
    bad('HOST-ROUTE', 'lite 路由必须锚定 LITE_ROUTE 且 auth=required');
  }
  if (!/kind: 'exact'/.test(idx)) bad('HOST-ROUTE', 'lite 路由必须为 kind: exact');
  if (!idx.includes("logLite(ctx, 'info', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag}`)")) {
    bad('HOST-LOG', 'handler 入口缺有界 REQUEST 诊断（method 固定枚举）');
  }
  if (!idx.includes("logLite(ctx, 'info', `DSHM-SETTINGS-LITE-RESPOND status=200 bytes=${bytes}`)")) {
    bad('HOST-LOG', '发送后缺有界 RESPOND 诊断（status/bytes）');
  }
  const logCalls = [...idx.matchAll(/logLite\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0]);
  for (const call of logCalls) {
    if (/\breq\.|\brequest\.|\.(?:url|href|search|headers)\b|headers\[|\bcookie\b|\btoken\b|\bprincipal\b|shellUrl/i.test(call)) {
      bad('HOST-PRIVACY', `host 诊断调用疑似带请求/凭据数据：${call.slice(0, 90)}`);
    }
  }
  return v;
}

// ───────────────────────────── ArkTS 运行时夹具 ─────────────────────────────
function loadSurfaceHarness(surface) {
  const names = [
    ['clearLiteSettingsDeadline', 'private clearLiteSettingsDeadline(): void {'],
    ['armLiteSettingsDeadline', 'private armLiteSettingsDeadline(revision: number, liteTarget: string): void {'],
    ['resumeDeferredLiteSettings', 'private resumeDeferredLiteSettings(): void {'],
    ['loadSurface', 'private loadSurface(): void {'],
  ];
  const bodies = names.map(([, sig]) => {
    const src = methodSource(surface, sig);
    if (!src) throw new Error(`cannot extract ${sig}`);
    return src;
  }).join('\n');
  const code = `class LiteNavSurface {\n${bodies}\n}\nLiteNavSurface`;
  const js = stripTypeScriptTypes(code, { mode: 'strip' });
  const make = (patch = {}) => {
    const timers = new Map();
    let seq = 0;
    let now = 0;
    const loaded = [];
    const diags = [];
    const Surface = vm.runInNewContext(js, {
      setTimeout: (fn, delay) => {
        const id = ++seq;
        timers.set(id, { run: fn, delay, at: now + delay, cancelled: false });
        return id;
      },
      clearTimeout: (id) => { if (timers.has(id)) timers.get(id).cancelled = true; },
      STATE_UNAVAILABLE: 'unavailable',
      STATE_LOADING: 'loading',
      hilog: { warn: () => {}, info: () => {} },
    });
    const s = new Surface();
    Object.assign(s, {
      alive: true,
      controllerAttached: true,
      hiddenProbeSurface: true,
      hostVisible: false,
      mode: 'settings',
      shareOriginalWebStorage: true,
      surfaceState: 'loading',
      revision: 1,
      shellUrl: 'http://127.0.0.1:7799/__dshm/settings-lite',
      origin: 'http://127.0.0.1:7799',
      liteSettingsAttempt: true,
      liteSettingsDeferred: false,
      liteSettingsExhausted: false,
      liteSettingsTimer: -1,
      liteSettingsTimeoutMs: TIMEOUT,
      fallbackReason: '',
      inspectorProfile: 'default',
      shellBarMode: () => false,
      shareShellBarStorage: () => false,
      shareInspectorStorage: () => false,
      navigationTimeout: () => 20000,
      deferInputOverlayTimeoutWhileHidden: () => false,
      recoverInputOverlayTimeout: () => false,
      hiddenPollActive: false,
      poolParked: false,
      readyDoc: false,
      liteTimingSession: false,
      liteTimingBegin: () => {},
      liteTimingDiag: (stage) => { diags.push(stage); },
      liteTimingSummaryFields: () => 'vis=0',
      compatShadowLoadDiag: () => {},
      fail: () => {},
      tryLiteSettingsFallback: function fallback(reason) { this.fallbackReason = reason; return true; },
      controller: { loadUrl: (url) => { loaded.push(url); } },
      ...patch,
    });
    const active = () => [...timers.entries()].filter(([, t]) => !t.cancelled).map(([id, t]) => ({ id, ...t }));
    const fireDelay = (delay) => {
      const item = active().find((t) => t.delay === delay);
      if (!item) return false;
      now = item.at;
      timers.delete(item.id);
      item.run();
      return true;
    };
    return { s, loaded, diags, active, fireDelay, timers };
  };
  return { make };
}

function runtimeSurfaceChecks(surface) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const { make } = loadSurfaceHarness(surface);

  // 1) 隐藏预挂：arm 不武装期限；loadSurface 不排 loadUrl；隐藏态 resume 无效。
  const hidden = make();
  hidden.s.armLiteSettingsDeadline(1, hidden.s.shellUrl);
  if (hidden.s.liteSettingsDeferred !== true) bad('RT-HIDDEN', '隐藏预挂 arm 未置 liteSettingsDeferred');
  if (hidden.active().length !== 0) bad('RT-HIDDEN', `隐藏预挂 arm 仍建了定时器（${hidden.active().length}）`);
  hidden.s.loadSurface();
  if (hidden.active().length !== 0 || hidden.loaded.length !== 0) bad('RT-HIDDEN', '隐藏预挂 loadSurface 仍排了 loadUrl');
  hidden.s.resumeDeferredLiteSettings();
  if (hidden.s.liteSettingsDeferred !== true || hidden.active().length !== 0) bad('RT-HIDDEN', 'hiddenProbeSurface=true 时 resume 不应当启动');

  // 2) 变为真正可见：resume 重新从可见时刻起算 8s，并 50ms 后只 loadUrl lite 一次。
  hidden.s.hiddenProbeSurface = false;
  hidden.s.hostVisible = true;
  hidden.s.resumeDeferredLiteSettings();
  if (hidden.s.liteSettingsDeferred !== false) bad('RT-VISIBLE', '可见 resume 后 deferred 未清除');
  const after = hidden.active();
  const delays = after.map((t) => t.delay);
  if (!delays.includes(TIMEOUT) || !delays.includes(50) || !delays.includes(20000)) {
    bad('RT-VISIBLE', `可见 resume 应同时排 8000ms 期限、50ms 加载与 20s 导航兜底（实际 ${JSON.stringify(delays)}）`);
  }
  if (!hidden.fireDelay(50) || hidden.loaded.length !== 1 || hidden.loaded[0] !== hidden.s.shellUrl) {
    bad('RT-VISIBLE', '可见 resume 后 50ms 未加载 lite URL（或加载次数异常）');
  }
  if (!hidden.fireDelay(TIMEOUT) || hidden.s.fallbackReason !== 'timeout') {
    bad('RT-FALLBACK', '可见后 8s 未就绪未触发 timeout 回退');
  }

  // 3) 直接可见挂载：不等可见回调，arm 立即起算 8s；loadSurface 50ms 加载一次。
  const visible = make({ hiddenProbeSurface: false, hostVisible: true, revision: 2 });
  visible.s.armLiteSettingsDeadline(2, visible.s.shellUrl);
  if (visible.s.liteSettingsDeferred !== false) bad('RT-MOUNT', '可见挂载不应延后');
  if (!visible.active().some((t) => t.delay === TIMEOUT)) bad('RT-MOUNT', '可见挂载 arm 未立即武装 8s');
  visible.s.loadSurface();
  if (!visible.fireDelay(50) || visible.loaded.length !== 1) bad('RT-MOUNT', '可见挂载 50ms 未加载一次');

  // 4) 重复 resume 不重复加载 / 不重复武装。
  hidden.s.hiddenProbeSurface = false;
  hidden.s.liteSettingsDeferred = false;
  const before = hidden.active().length;
  hidden.s.resumeDeferredLiteSettings();
  if (hidden.active().length !== before || hidden.loaded.length !== 1) bad('RT-IDEMPOTENT', '重复 resume 不应重复建定时器/重复加载');

  return v;
}

// ───────────────────────────── host 运行时夹具 ─────────────────────────────
function fixtureGraph(plugin) {
  const entries = [
    { id: plugin.CLIENT_MODULES_ID, url: 'plugins/??client-modules/client.js&rev=m1', rev: 'm1', inject: [] },
    { id: plugin.LITE_HOST_CLIENT_ID, url: 'plugins/??dshm-settings-lite/client.js&rev=l1', rev: 'l1', inject: [] },
  ];
  for (const id of plugin.SURFACE_SUPPORT_CLIENT_IDS) {
    entries.push({ id, url: `plugins/??${id}/client.js&rev=s1`, rev: 's1', inject: [], external: [] });
  }
  entries.push({
    id: 'third-party-settings', url: 'plugins/??third-party-settings/client.js&rev=t1', rev: 't1',
    inject: [], external: [],
  });
  return {
    rev: 'full-rev-r57',
    release: 'test',
    entries,
    batches: [{ phase: 'application', url: 'plugins/??huge-unrelated/client.js&rev=big', rev: 'big', entries: ['huge-unrelated'] }],
  };
}

const TEMPLATE = '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">' +
  '<title>t</title><script type="module" src="./assets/index-x.js"></script></head>' +
  '<body><div id="root"></div></body></html>';

function fakeCtx(logs) {
  return {
    logger: {
      info: (line) => logs.push(String(line)),
      warn: (line) => logs.push(String(line)),
      error: (line) => logs.push(String(line)),
    },
    get: (name) => (name === 'clientModules' ? { graphFor: () => fixtureGraphCache } : undefined),
  };
}
let fixtureGraphCache;

function fakeRes() {
  const res = {
    status: 0,
    headers: {},
    body: Buffer.alloc(0),
    ended: false,
    writeHead(status, headers) { this.status = status; this.headers = { ...headers }; return this; },
    end(payload) { this.body = payload === undefined ? Buffer.alloc(0) : Buffer.from(payload); this.ended = true; return this; },
  };
  return res;
}

async function hostRuntimeChecks(plugin) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  fixtureGraphCache = fixtureGraph(plugin);
  const logs = [];
  const ctx = fakeCtx(logs);
  const fullGraph = fixtureGraphCache;
  const fullQueueScript = plugin.LITE_QUEUE_SCRIPT;
  const extraRows = [
    { kind: 'global', name: '__DSH_BOOT__', value: { entries: [{ id: 'huge-unrelated' }] } },
    { kind: 'script', text: fullQueueScript, placement: 'head' },
    { kind: 'script-preload', src: 'plugins/??huge-unrelated/client.js&rev=big' },
    { kind: 'style', text: 'body{color:#111}', placement: 'head' },
    { kind: 'html', html: '<div id="theme-sentinel"></div>', placement: 'body' },
  ];
  const webServer = { collectIndexInjections: () => extraRows };
  const req = {
    method: 'GET',
    url: `${plugin.LITE_ROUTE}?token=TOPSECRET`,
    headers: {
      'sec-fetch-site': 'same-origin',
      cookie: 'dsh_session=COOKIESECRET',
      'user-agent': 'UA-SECRET',
      'accept-language': 'zh-CN',
    },
  };
  const res = fakeRes();
  const status = plugin.handleLiteRequest(req, res, { principal: { id: 'principal-secret' } }, ctx, { template: TEMPLATE, webServer });
  if (status !== 200 || res.status !== 200 || !res.ended) {
    bad('HOST-HTTP', `合法请求应 200 并结束响应（return=${status} status=${res.status} ended=${res.ended}）`);
  }
  const html = res.body.toString('utf8');
  if (res.headers['Content-Type'] !== 'text/html; charset=utf-8') bad('HOST-HTTP', 'Content-Type 必须 text/html; charset=utf-8');
  if (res.headers['Content-Length'] !== String(res.body.length)) bad('HOST-HTTP', 'Content-Length 必须等于实际 UTF-8 字节数');
  if (res.headers['Cache-Control'] !== 'no-store' || res.headers['X-Content-Type-Options'] !== 'nosniff' ||
    res.headers['Referrer-Policy'] !== 'no-referrer') {
    bad('HOST-HTTP', '安全响应头（no-store/nosniff/no-referrer）缺失');
  }
  const mustHave = [
    '<base href="/">',
    'globalThis["__DSHM_SETTINGS_LITE__"] = true',
    'globalThis["__DSH_BOOT__"] = ',
    '__DSH_BOOT_READY__',
    'body{color:#111}',
    '<div id="theme-sentinel"></div>',
    'plugins/??third-party-settings/client.js&rev=t1',
  ];
  for (const piece of mustHave) {
    if (!html.includes(piece)) bad('HOST-HTML', `lite HTML 缺必要片段：${piece}`);
  }
  if (html.includes('huge-unrelated')) bad('HOST-HTML', 'lite HTML 未剔除完整图 batch/__DSH_BOOT__ 行');
  const headOpen = html.indexOf('<head');
  const readyAt = html.indexOf('__DSH_BOOT_READY__');
  if (!(headOpen >= 0 && html.indexOf('<base href="/">') > headOpen && readyAt > headOpen)) {
    bad('HOST-HTML', 'HTML 结构异常（head/base/ready 顺序）');
  }
  const bootAt = html.indexOf('globalThis["__DSH_BOOT__"] = ');
  const bootEnd = html.indexOf('</script>', bootAt);
  const bootText = bootEnd > bootAt ? html.slice(bootAt + 'globalThis["__DSH_BOOT__"] = '.length, bootEnd) : '';
  try {
    const parsed = JSON.parse(bootText);
    const ids = parsed.entries.map((e) => e.id);
    if (!ids.includes(plugin.LITE_HOST_CLIENT_ID) || !ids.includes('third-party-settings') ||
      ids.includes('huge-unrelated')) {
      bad('HOST-HTML', '__DSH_BOOT__ 图裁剪结果异常');
    }
  } catch (err) {
    bad('HOST-HTML', `__DSH_BOOT__ JSON 不可解析：${err}`);
  }
  const joined = logs.join('\n');
  for (const marker of [
    'DSHM-SETTINGS-LITE-REQUEST method=GET',
    `DSHM-SETTINGS-LITE-RESPOND status=200 bytes=${res.body.length}`,
    'DSHM-SETTINGS-LITE-BOOT route=ok entries=',
  ]) {
    if (!joined.includes(marker)) bad('HOST-LOG', `缺诊断标记：${marker}`);
  }
  for (const secret of ['TOPSECRET', 'COOKIESECRET', 'UA-SECRET', 'principal-secret', plugin.LITE_ROUTE, '127.0.0.1']) {
    if (joined.includes(secret)) bad('HOST-PRIVACY', `host 诊断泄漏敏感片段：${secret}`);
  }

  // 失败路径仍安全：未认证 401、跨站 404、方法 405，且响应体固定通用文本。
  for (const [label, method, headers, peer, expect] of [
    ['unauth', 'GET', { 'sec-fetch-site': 'same-origin' }, undefined, 401],
    ['cross', 'GET', { 'sec-fetch-site': 'cross-site' }, { principal: { id: 'p' } }, 404],
    ['method', 'POST', { 'sec-fetch-site': 'same-origin' }, { principal: { id: 'p' } }, 405],
  ]) {
    const r = fakeRes();
    const code = plugin.handleLiteRequest({ method, url: plugin.LITE_ROUTE, headers }, r, peer, ctx, { template: TEMPLATE, webServer });
    if (code !== expect || r.status !== expect) bad('HOST-SEC', `${label} 应回 ${expect}（return=${code} status=${r.status}）`);
  }

  // 真实 loopback HTTP：验证响应头/完整字节/快速提交，排除 host 端挂起。
  const server = http.createServer((rq, rs) => {
    plugin.handleLiteRequest(rq, rs, { principal: { id: 'p' } }, ctx, { template: TEMPLATE, webServer });
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  try {
    const port = server.address().port;
    const t0 = Date.now();
    const got = await new Promise((resolveReq, rejectReq) => {
      const request = http.get({
        host: '127.0.0.1', port, path: plugin.LITE_ROUTE,
        headers: { 'sec-fetch-site': 'same-origin', cookie: 'dsh_session=COOKIESECRET' },
      }, (response) => {
        const chunks = [];
        response.on('data', (c) => chunks.push(c));
        response.on('end', () => resolveReq({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
      });
      request.on('error', rejectReq);
      request.setTimeout(2000, () => { request.destroy(new Error('host response timeout')); });
    });
    const elapsed = Date.now() - t0;
    if (got.status !== 200 || got.body.length === 0 || elapsed > 1500) {
      bad('HTTP', `loopback lite 响应异常（status=${got.status} bytes=${got.body.length} ms=${elapsed}）`);
    }
    if (got.headers['content-length'] !== String(got.body.length)) {
      bad('HTTP', 'loopback Content-Length 与实际响应字节不一致（WebView 可能等 body 超时）');
    }
    if (!got.body.toString('utf8').includes('globalThis["__DSHM_SETTINGS_LITE__"] = true')) {
      bad('HTTP', 'loopback 响应不是完整 lite HTML');
    }
  } catch (err) {
    bad('HTTP', `loopback 请求失败：${err && err.message ? err.message : err}`);
  } finally {
    await new Promise((done) => server.close(done));
  }
  return v;
}

async function pluginFromSource(source) {
  const url = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
  return import(url);
}

// Replay the production deadline and auxiliary slot transitions with a deterministic clock.
function waitReplay(src) {
  const timers = new Map(), changes = [];
  let next = 0;
  const methods = (text, names) => names.map(name => methodSource(text, 'private ' + name + '(')).join('\n');
  const Page = vm.runInNewContext(stripTypeScriptTypes('(class Page {' +
    methods(src.surface, ['watchSettingsNavigation', 'clearLiteSettingsDeadline']) + '})'), {
    setTimeout(fn, delay) { if (delay !== 2000) throw Error('wait delay changed'); timers.set(++next, fn); return next; },
    clearTimeout(id) { timers.delete(id); }
  });
  const Slot = vm.runInNewContext(stripTypeScriptTypes('(class Slot {' +
    methods(src.slot, ['onNavigationWaitChanged', 'webMounted']) + '})'), {
    STATE_READY: 'ready', STATE_FAILED: 'failed'
  });
  const require = (ok, message) => { if (!ok) throw Error(message); };
  require(src.surface.includes('this.watchSettingsNavigation(revision, this.documentEpoch);') &&
    src.pane.includes('this.pluginNavigationWaiting = waiting;') &&
    (src.pane.match(/navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive\(\)/g) ?? []).length === 9,
    'navigation wait must be limited to the visible plugin page');
  const page = Object.assign(new Page(), { alive: true, liteSettingsAttempt: true, revision: 1, documentEpoch: 2,
    hostVisible: true, settingsWaitTimer: -1, liteSettingsTimer: -1, onSettingsNavigationWait: value => changes.push(value) });
  const fire = () => {
    require(timers.size === 1, 'expected one wait callback');
    const [id, fn] = timers.entries().next().value;
    timers.delete(id); fn();
  };
  for (const [key, value] of Object.entries({ revision: 2, documentEpoch: 3, readyDoc: true, poolParked: true,
      hiddenProbeSurface: true, hostVisible: false, alive: false, liteSettingsAttempt: false })) {
    const old = page[key];
    page.watchSettingsNavigation(1, 2);
    page[key] = value;
    fire();
    require(changes.length === 0, 'late wait after ' + key);
    page[key] = old;
  }
  page.watchSettingsNavigation(1, 2);
  page.clearLiteSettingsDeadline();
  require(timers.size === 0, 'quick load left a pending wait');
  page.watchSettingsNavigation(1, 2);
  page.watchSettingsNavigation(1, 2);
  fire();
  page.clearLiteSettingsDeadline();
  page.clearLiteSettingsDeadline();
  require(changes.join(',') === 'true,false', 'unbalanced pause and resume');
  for (const [interactive, state, height, deferred] of [
    [true, 'ready', 50, false], [false, 'ready', 16, true], [true, 'loading', 0, true], [true, 'ready', 0, true]
  ]) {
    let resets = 0;
    const slot = Object.assign(new Slot(), { alive: true, registered: true, interactive, slotState: state,
      contentHeight: height, hostUrl: () => 'local', navigationDeferred: false, navigationWait: true,
      resetSurface() { resets++; } });
    slot.onNavigationWaitChanged();
    slot.onNavigationWaitChanged();
    require(slot.webMounted() === !deferred && resets === Number(deferred), 'wrong slot suspension: ' + state + '/' + height);
    slot.navigationWait = false;
    slot.onNavigationWaitChanged();
    require(slot.webMounted(), 'slot did not resume');
  }
}

// R84: the old same-origin Lite end arrived 201 ms after fallback, before the new page began.
function navigationReplay(src) {
  const errors = [];
  const helpers = ['desktopSettingsLiteOrigin', 'desktopSettingsLiteTarget']
    .map(name => methodSource(src.helper, 'function ' + name + '(')).join('\n');
  const methodObject = (text, names) => {
    const bodies = names.map(name => {
      const body = methodSource(text, 'private ' + name + '(');
      if (!body) throw Error('missing surface.' + name);
      return body.replace(/^private\s+/, '');
    }).join(',\n');
    return vm.runInNewContext(stripTypeScriptTypes('({\n' + bodies + '\n})'));
  };
  const emptyNodeWakeCleanup = methodObject(src.surface, ['clearNodeInvalidatedPending', 'resetNodeInvalidatedState']);
  const emptyCommandSearchCleanup = methodObject(src.surface, ['cancelCommandSearchInitialFocus', 'resetCommandMenuSearchLocal']);
  const dockTabMenuDelegate = methodObject(src.surface, ['syncDockTabMenuDelegate']);
  const modeConstants = Object.fromEntries(
    [...src.surface.matchAll(/^export const (DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+): string = '([^']+)';$/gm)]
      .map((m) => [m[1], m[2]]));
  const modeFn = methodSource(src.surface, 'export function desktopNativePluginSurfaceMode(');
  if (!modeFn) throw Error('missing desktopNativePluginSurfaceMode');
  const normalizeSurfaceMode = vm.runInNewContext(stripTypeScriptTypes(
    '(' + modeFn.replace(/^export\s+/, '') + ')'), { ...modeConstants });
  const origin = 'http://127.0.0.1:8080';
  const route = '/__dshm/settings-lite';
  // R453：卸载必须清理添加菜单按键状态（独立于 lite 导航回放断言）。
  const disappear = methodSource(src.surface, 'aboutToDisappear(): void {');
  if (!disappear.includes('this.resetManagerSlotAddMenuKeyState();')) {
    errors.push({ code: 'UNLOAD-RESET', msg: 'surface.aboutToDisappear must reset manager slot add-menu key state' });
  }
  for (const lane of ['surface', 'slot']) {
    const lite = origin + route + (lane === 'slot' ? '?profile=domain-models' : '');
    for (const hook of ['onPageBegin', 'onPageEnd', 'onErrorReceive', 'onHttpErrorReceive']) {
      const code = methodSource(src[lane], '.' + hook + '((');
      if (!code) throw Error('missing ' + lane + '.' + hook);
      const callback = code.slice(code.indexOf('((') + 1);
      const invoke = vm.runInNewContext(stripTypeScriptTypes(helpers +
        '\n(function(event) { return (' + callback + ')(event); })'), {
        url: { URL: { parseURL: value => new URL(value) } }, DESKTOP_SETTINGS_LITE_ROUTE: route,
        DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS: 'settings', STATE_LOADING: 'loading', STATE_FAILED: 'failed', surface: 'current'
      });
      function replay(href, exhausted, failed = false) {
        const events = [];
        const mark = name => () => events.push(name);
        const context = {
          ...emptyNodeWakeCleanup, ...emptyCommandSearchCleanup,
          ...dockTabMenuDelegate, ...modeConstants, desktopNativePluginSurfaceMode: normalizeSurfaceMode,
          mode: 'lifecycle', controllerAttached: true, dockTabMenuId: '', dockTabMenuDelegate: undefined,
          onDockTabMenuDelegate: mark('delegate'), STATE_READY: 'ready',
          alive: true, readyDoc: true, documentReady: true, documentEpoch: 5, origin: failed ? '' : origin, launchUrl: origin + '/',
          surfaceState: failed ? 'failed' : 'loading', slotState: failed ? 'failed' : 'loading',
          surfaceKey: () => 'current', acceptDocument: () => true,
          liteSettingsExhausted: exhausted, liteExhausted: exhausted,
          liteSettingsAttempt: !exhausted, liteAttempt: !exhausted,
          tryLiteSettingsFallback: mark('fallback'), tryLiteFallback: mark('fallback'),
          stopPolling: mark('stop'), startPolling: mark('start'), withdrawShell: mark('withdraw'),
          cancelSurfaceHandshake: mark('cancel'), releaseCompatShadow: mark('release'),
          resetCompatCoverState() {}, stop() {}, nodeLaneMode: () => false, userSlotMode: () => false,
          resetManagerSlotAddMenuKeyState: mark('resetMenuKey'),
          revokeComposerProjection() {}, resetRowProjectionHeight() {}, withdrawMeasuredSlots() {},
          beginSurfaceHandshake: mark('begin'), activateSurfaceDocument: mark('activate'), fail: mark('fail')
        };
        invoke.call(context, { url: href, request: { isMainFrame: () => true, getRequestUrl: () => href },
          response: { getResponseCode: () => 404 }, error: { getErrorCode: () => -3 } });
        return events;
      }
      const stale = replay(lite, true);
      if (hook === 'onPageBegin' || hook === 'onPageEnd') {
        stale.push(...replay(lite, true, true));
        if (lane === 'slot') stale.push(...replay('about:blank', true));
      }
      const active = replay(lite, false);
      const full = replay(origin + '/', true);
      const required = hook === 'onPageBegin' ? (lane === 'slot' ? 'stop' : 'begin') :
        hook === 'onPageEnd' ? (lane === 'slot' ? 'start' : 'activate') : 'fail';
      if (stale.length || !full.includes(required) || !active.includes(required === 'fail' ? 'fallback' : required)) {
        errors.push({ code: 'LATE-NAV', msg: lane + '.' + hook + ' stale=' + stale + ' active=' + active + ' full=' + full });
      }
      if (lane === 'surface' && hook === 'onPageBegin' &&
        (!full.includes('resetMenuKey') || !active.includes('resetMenuKey'))) {
        errors.push({ code: 'DOC-RESET', msg: 'surface.onPageBegin must reset manager slot add-menu key state' });
      }
    }
  }
  return errors;
}

async function runAll(src = loadSources()) {
  const violations = staticChecks(src);
  violations.push(...runtimeSurfaceChecks(src.surface), ...navigationReplay(src));
  try { waitReplay(src); } catch (err) { violations.push({ code: 'NAV-WAIT', msg: err.message }); }
  const plugin = await import(pathToFileURL(resolve(ROOT, FILES.plugin)).href);
  violations.push(...await hostRuntimeChecks(plugin));
  return { violations };
}

async function selfTest() {
  const base = loadSources();
  const baseRes = await runAll(base);
  if (baseRes.violations.length > 0) {
    console.error('FAIL R57-1 lite navigation gate baseline:');
    for (const x of baseRes.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const fails = [];
  for (const [file, before, after] of [
    ['surface', 'this.documentEpoch !== epoch ||\n        this.readyDoc || this.hiddenProbeSurface', 'this.readyDoc || this.hiddenProbeSurface'],
    ['slot', '(this.interactive && this.slotState === STATE_READY && this.contentHeight > 0)', 'false'],
    ['slot', 'if (this.navigationDeferred) { return false; }', '']
  ]) {
    let rejected = false;
    try { waitReplay({ ...base, [file]: base[file].replace(before, after) }); }
    catch { rejected = true; }
    if (!rejected) fails.push('missed navigation wait regression: ' + before);
  }
  for (const lane of ['surface', 'slot']) {
    const removed = base[lane].replace(/^ +if \(this\.lite(?:Settings)?Exhausted && desktopSettingsLiteTarget\(.*\) \{ return; \}$/gm, '');
    const rejected = navigationReplay({ ...base, [lane]: removed });
    if (rejected.length !== 4 || !rejected.every(r => r.msg.startsWith(lane + '.'))) {
      fails.push(lane + ': late begin, end, network and HTTP events must all be detected');
    }
  }
  const expectFail = (name, mutated, code) => {
    const codes = new Set(staticChecks(mutated).map((x) => x.code));
    if (!codes.has(code)) fails.push(`${name}: 期望 ${code}，实际 ${[...codes].join(',') || '无'}`);
  };
  const rep = { ...base, surface: base.surface };
  expectFail('去掉 arm 隐藏延后', { ...rep, surface: base.surface.replace(
    '    if (this.hiddenProbeSurface) {\n      this.liteSettingsDeferred = true;\n      return;\n    }\n', '') }, 'NAV-DEFER');
  expectFail('去掉 loadSurface 延后早退', { ...rep, surface: base.surface.replace(
    '    if (this.liteSettingsDeferred) { return; }\n', '') }, 'NAV-LOAD');
  expectFail('去掉可见回调 resume', { ...rep, surface: base.surface.replace(
    '      if (this.liteSettingsDeferred) { this.resumeDeferredLiteSettings(); }\n', '') }, 'NAV-VISIBLE');
  expectFail('resume 忘记重新武装期限', { ...rep, surface: base.surface.replace(
    '    this.armLiteSettingsDeadline(this.revision, this.shellUrl);\n    this.loadSurface();\n  }',
    '    this.loadSurface();\n  }') }, 'NAV-RESUME');
  expectFail('默认期限被盲改', { ...rep, helper: base.helper.replace(
    'DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000', 'DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 12000') }, 'TIMEOUT');
  expectFail('restart 回退分支被改', { ...rep, surface: base.surface.replace(
    '      this.armLiteSettingsDeadline(this.revision, liteTarget);\n    } else {\n      this.shellUrl = target;\n    }',
    '      this.armLiteSettingsDeadline(this.revision, liteTarget);\n    }') }, 'NAV-FALLBACK');
  expectFail('restart 预置早于 8s 期限登记', { ...rep, surface: base.surface.replace(
    '    const liteTarget: string = this.liteSettingsTarget();\n    if (liteTarget.length > 0) {',
    '    const liteTarget: string = this.liteSettingsTarget();\n    this.startLiteSettingsAuth(this.revision, liteTarget);\n    if (liteTarget.length > 0) {') }, 'NAV-FALLBACK');
  expectFail('host 诊断带 URL', { ...rep, plugin: base.plugin.replace(
    'logLite(ctx, \'info\', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag}`)',
    'logLite(ctx, \'info\', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag} url=${req.url}`)') }, 'HOST-PRIVACY');
  expectFail('host 路由放宽 auth', { ...rep, plugin: base.plugin.replace(
    "path: LITE_ROUTE,\n        auth: 'required'", "path: LITE_ROUTE,\n        auth: 'anonymous'") }, 'HOST-ROUTE');
  expectFail('移除 SettingsPane 预挂 None 背景', { ...rep, pane: base.pane.replace(
    'Visibility.Visible : Visibility.None', 'Visibility.Visible : Visibility.Hidden') }, 'ROOT');

  // 运行时：真实源码被篡改后，Surface harness 与 host 运行时也应判红。
  const hiddenArmBroken = base.surface.replace(
    '    if (this.hiddenProbeSurface) {\n      this.liteSettingsDeferred = true;\n      return;\n    }\n', '');
  if (!runtimeSurfaceChecks(hiddenArmBroken).some((x) => x.code === 'RT-HIDDEN')) {
    fails.push('运行时：去掉隐藏延后 harness 未判红');
  }
  const leakPluginSource = base.plugin.replace(
    'logLite(ctx, \'info\', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag}`)',
    'logLite(ctx, \'info\', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag} url=${req.url}`)');
  const leakPlugin = await pluginFromSource(leakPluginSource);
  if (!(await hostRuntimeChecks(leakPlugin)).some((x) => x.code === 'HOST-PRIVACY')) {
    fails.push('运行时：host REQUEST 泄漏 URL 未被判红');
  }
  if (fails.length > 0) {
    console.error('FAIL R57-1 lite navigation gate self-test:');
    for (const f of fails) console.error(` - ${f}`);
    process.exit(1);
  }
  console.log(`PASS R57-1 lite navigation gate self-test：${10 + 2 + 2 + 3} 项变异全部被拦下`);
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R57-1 lite navigation gate：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  console.log('PASS R57-1 lite navigation gate：Visibility.None 预挂延后/可见恢复/8s 回退不变式 + host 路由 200/HTML/Content-Length/脱敏诊断 + loopback HTTP 全部锁定');
}