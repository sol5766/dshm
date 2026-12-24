#!/usr/bin/env node
// R52-2（P0 性能）：lite 设置入口主机端真机失败修复门禁。
//
// 锁四块：
//   A. 宿主插件静态契约：surface Cordis 服务提供链（SURFACE_SUPPORT_CLIENT_IDS）、
//      缺提供者拒绝（surface-support-missing）、只沿 external 展开、index-inject 合并
//      （filterLiteIndexInjections / collectIndexInjections(peer)）、固定前缀日志标记、
//      401/404/405/no-store/nosniff/跨站/principal 不泄露不回归。
//   B. 宿主运行时自测：lite 图包含 5 个提供者且不拉 ui-conversation/ui-sidebar/ui-workspace；
//      缺任一提供者 → surface-support-missing；其它插件 index-inject 行按上游同款标记合并、
//      整图 client-modules 行（__DSH_BOOT__/queue/全图 batch preload+script-src）被剔除；
//      handler 200/HEAD/401/404/405 + 日志标记 + 不泄露 principal/异常。
//   C. 真实核心包证据（dist/core/work 最新工作树存在时）：用真实 dsh.client 元数据 + 真实
//      client bundle 重放：lite 26 包；全部 require 可解析；Cordis 服务不动点 26/26 激活；
//      surface 的 sidebarRight/sidebarRightTabs 由 ui-sidebar-right 提供；回退到 R51 集合
//      时 surface 恰因缺这两个服务休眠（根因复现）。
//   D. `--self-test` 变异回测：源码/运行时/真实核心重放变异必须被拦下。
//
// 不依赖 dist/core 也能跑（C 区打印 SKIP）；Node 22：node tools/check-settings-lite-fix-r52.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_DIR = 'hostcore/plugins/dshm-settings-lite';
const PLUGIN_INDEX = `${PLUGIN_DIR}/lib/index.js`;

function readDefault(file) {
  return readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
}

function between(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return '';
  const b = endNeedle ? src.indexOf(endNeedle, a + startNeedle.length) : -1;
  return src.slice(a, b < 0 ? src.length : b);
}

export const SUPPORT_IDS = Object.freeze([
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-ui-responsive',
]);

const REQUIRED_SEED_CLOSURE = [
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-theme',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-shortcuts',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-api-remotes',
  '@deepseek-ai/dsh-api-gateway',
  '@deepseek-ai/dsh-api-remote-access',
  '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-client-file-upload',
  '@deepseek-ai/dsh-client-ui-session',
  '@deepseek-ai/dsh-typert-registry',
];

const BIG_UNRELATED = [
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-workspace',
  '@deepseek-ai/dsh-client-ui-chat',
  '@deepseek-ai/dsh-client-ui-terminal',
  '@deepseek-ai/dsh-client-ui-file-viewer',
  '@deepseek-ai/dsh-client-ui-settings-general',
];

// ── A. 静态契约 ──
export function evaluateStatic(overrides = new Map()) {
  const rd = (f) => (overrides.has(f) ? overrides.get(f) : readDefault(f));
  const idx = rd(PLUGIN_INDEX);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg) => { if (!re.test(src)) bad(code, msg); };

  for (const id of SUPPORT_IDS) {
    if (!idx.includes(`'${id}'`)) bad('IDX_SUPPORT_MISSING', `SURFACE_SUPPORT_CLIENT_IDS 缺 ${id}`);
  }
  need(idx, /export const SURFACE_SUPPORT_CLIENT_IDS = Object\.freeze\(\[/, 'IDX_SUPPORT_EXPORT',
    '应导出冻结的 SURFACE_SUPPORT_CLIENT_IDS 常量');
  need(idx, /return \{ ok: false, reason: 'surface-support-missing' \}/, 'IDX_SUPPORT_GUARD',
    '缺 surface 服务提供者必须拒绝（surface-support-missing）');
  const supportBlock = between(idx, 'for (const id of SURFACE_SUPPORT_CLIENT_IDS) {', 'for (const id of CONFLICT_CLIENT_IDS)');
  if (supportBlock.length === 0) bad('IDX_SUPPORT_BLOCK', '缺 SURFACE_SUPPORT_CLIENT_IDS 选择段');
  else {
    if (!/entry\.external/.test(supportBlock)) bad('IDX_SUPPORT_EXTERNAL_ONLY', 'support 提供链只应沿 entry.external 展开闭包');
    if (/dependenciesOf\(entry\)|entry\.inject/.test(supportBlock)) bad('IDX_SUPPORT_INJECT_LEAK', 'support 提供链不得沿包级 inject 边展开（会拉进 ui-conversation/ui-sidebar/ui-workspace）');
    if (!/selected\.add\(id\)/.test(supportBlock)) bad('IDX_SUPPORT_ADD', 'support 提供者应加入 selected');
  }
  // index-inject 合并（R52-2）
  need(idx, /export function filterLiteIndexInjections\(/, 'IDX_FILTER_EXPORT', '缺 filterLiteIndexInjections 导出');
  need(idx, /row\.kind === 'global' && row\.name === '__DSH_BOOT__'/, 'IDX_FILTER_BOOT', '过滤必须剔除整图 __DSH_BOOT__ 行');
  need(idx, /batchUrls\.has\(row\.src\)/, 'IDX_FILTER_BATCH', '过滤必须剔除命中完整图 batch URL 的 preload/script-src 行');
  need(idx, /row\.kind === 'script-preload' \|\| row\.kind === 'script-src'/, 'IDX_FILTER_KINDS', '过滤应同时覆盖 script-preload 与 script-src');
  need(idx, /function isClientModulesQueueRow\(/, 'IDX_FILTER_QUEUE', '过滤必须识别整图 client-modules queue 脚本');
  need(idx, /filterLiteIndexInjections\(webServer\.collectIndexInjections\(peer\), fullGraph\)/, 'IDX_COLLECT_PEER', '必须用同一 peer 调 webServer.collectIndexInjections(peer) 并过滤');
  need(idx, /renderLitePage\(template, result\.graph, extraRows\)/, 'IDX_RENDER_EXTRA', 'renderLitePage 应接收已过滤的 extraRows');
  need(idx, /export function renderLitePage\(template, liteGraph, extraRows = \[\]\)/, 'IDX_RENDER_SIG', 'renderLitePage 第三参应为 extraRows');
  need(idx, /case 'script-preload':/, 'IDX_ROW_PRELOAD', 'renderIndexInjectionRow 缺 script-preload');
  need(idx, /case 'style':/, 'IDX_ROW_STYLE', 'renderIndexInjectionRow 缺 style');
  need(idx, /case 'html':/, 'IDX_ROW_HTML', 'renderIndexInjectionRow 缺 html');
  need(idx, /const name = JSON\.stringify\(row\.name\)\.replaceAll\('<', '\\\\u003c'\)/, 'IDX_ROW_GLOBAL_ESCAPE', 'global 行 name 必须转义 <');
  // 日志标记（便于 lead 真机抓日志）
  for (const marker of ['DSHM-SETTINGS-LITE-BOOT', 'DSHM-SETTINGS-LITE-FALLBACK', 'DSHM-SETTINGS-LITE-ROUTE']) {
    if (!idx.includes(marker)) bad('IDX_LOG_MARKER', `缺 host 诊断标记 ${marker}`);
  }
  need(idx, /const SAFE_REASONS = new Set\(/, 'IDX_SAFE_REASONS', '日志原因必须走固定枚举（SAFE_REASONS）');
  need(idx, /function safeReason\(reason\)/, 'IDX_SAFE_REASON_FN', '缺 safeReason 净化函数');
  need(idx, /function logLite\(ctx, level, marker\)/, 'IDX_LOGLITE_FN', '缺 logLite 统一日志函数');
  need(idx, /logger\[level\]/, 'IDX_LOGGER_BRIDGE', 'logLite 应桥接 ctx.logger[level]');
  // 日志调用不得拼接 principal / 请求头 / 异常文本
  const logCalls = [...idx.matchAll(/logLite\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0]);
  if (logCalls.length === 0) bad('IDX_LOG_CALLS', '未找到 logLite 调用');
  for (const call of logCalls) {
    if (/principal|headers|error\b|cookie|token/i.test(call)) bad('IDX_LOG_LEAK_STATIC', `logLite 调用疑似带敏感字段：${call.slice(0, 80)}`);
  }
  // 既有安全边界不回归
  need(idx, /path: LITE_ROUTE,\s*\n\s*auth: 'required'/, 'IDX_AUTH', 'lite 路由必须 auth: required（锚定 LITE_ROUTE，R55-1 新增 locale 路由后不放宽）');
  need(idx, /kind: 'exact'/, 'IDX_KIND', '路由应为 kind: exact');
  need(idx, /clientModules\.graphFor\(peer\.principal\)/, 'IDX_GRAPH_FOR', '必须现读 clientModules.graphFor(peer.principal)');
  need(idx, /headers\['sec-fetch-site'\]/, 'IDX_FETCH_SITE', '必须保留 sec-fetch-site 跨站校验');
  need(idx, /'Cache-Control': 'no-store'/, 'IDX_NO_STORE', '必须保留 Cache-Control: no-store');
  need(idx, /'X-Content-Type-Options': 'nosniff'/, 'IDX_NOSNIFF', '必须保留 nosniff');
  need(idx, /sendText\(res, 401, 'unauthorized'\)/, 'IDX_401', '未认证 peer 必须回 401 通用文本');
  if (/sendText\([^)]*(?:String\(error|error\.message|stack)/.test(idx)) bad('IDX_ERROR_LEAK', '错误响应不得包含异常信息/堆栈');
  return v;
}

// ── B. 运行时 fixture ──
function makeEntry(id, opts = {}) {
  const rev = opts.rev ?? `rev-${id.replace(/[^a-z0-9]/gi, '').slice(-6)}`;
  return {
    id,
    url: opts.url ?? `plugins/??${id}/client.js&rev=${rev}`,
    rev,
    ...(opts.inject !== undefined ? { inject: opts.inject } : {}),
    ...(opts.external !== undefined ? { external: opts.external } : {}),
    ...(opts.immediately ? { immediately: true } : {}),
    ...(opts.isolation !== undefined ? { isolation: opts.isolation } : {}),
  };
}

const STOCK_DEPS = {
  '@deepseek-ai/dsh-client-ui-layout': ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-session', '@deepseek-ai/dsh-client-ui-theme', '@deepseek-ai/dsh-client-shortcuts'],
  '@deepseek-ai/dsh-client-locale': ['@deepseek-ai/dsh-client-connection', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-api-remotes'],
  '@deepseek-ai/dsh-client-ui-settings': ['@deepseek-ai/dsh-api-remotes'],
  '@deepseek-ai/dsh-client-ui-theme': ['@deepseek-ai/dsh-client-connection', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-shortcuts', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-api-remotes'],
  '@deepseek-ai/dsh-client-shortcuts': ['@deepseek-ai/dsh-client-locale'],
  '@deepseek-ai/dsh-client-ui-session': ['@deepseek-ai/dsh-api-remote-access', '@deepseek-ai/dsh-api-session-controller', '@deepseek-ai/dsh-client-ui-renderer'],
  '@deepseek-ai/dsh-api-remote-access': ['@deepseek-ai/dsh-api-gateway', '@deepseek-ai/dsh-client-ui-renderer'],
  '@deepseek-ai/dsh-api-session-controller': ['@deepseek-ai/dsh-api-gateway', '@deepseek-ai/dsh-client-file-upload'],
  '@deepseek-ai/dsh-api-gateway': ['@deepseek-ai/dsh-typert-registry', '@deepseek-ai/dsh-client-connection'],
  '@deepseek-ai/dsh-api-remotes': ['@deepseek-ai/dsh-api-gateway'],
  '@deepseek-ai/dsh-client-file-upload': ['@deepseek-ai/dsh-api-remotes'],
  '@deepseek-ai/dsh-client-ui-renderer': ['@deepseek-ai/dsh-client-modules'],
};

export function buildFixtureGraph() {
  const entries = [];
  for (const id of REQUIRED_SEED_CLOSURE) {
    entries.push(makeEntry(id, {
      inject: STOCK_DEPS[id] ?? [],
      external: id === '@deepseek-ai/dsh-api-remote-access' ? ['@deepseek-ai/dsh-api-gateway/client'] : [],
      immediately: id === '@deepseek-ai/dsh-client-ui-react' || id === '@deepseek-ai/dsh-client-modules',
    }));
  }
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-sidebar-right', {
    inject: [
      '@deepseek-ai/dsh-client-ui-conversation',
      '@deepseek-ai/dsh-client-ui-sidebar',
      '@deepseek-ai/dsh-client-ui-workspace',
      '@deepseek-ai/dsh-client-resources',
      '@deepseek-ai/dsh-client-ui-context-menu',
      '@deepseek-ai/dsh-client-ui-responsive',
      '@deepseek-ai/dsh-client-ui-session',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-shortcuts',
    ],
    external: [],
  }));
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-dockkit', { inject: [], external: [], immediately: true }));
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-context-menu', {
    inject: ['@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-shortcuts'], external: [],
  }));
  entries.push(makeEntry('@deepseek-ai/dsh-client-resources', { inject: ['@deepseek-ai/dsh-client-ui-renderer'], external: [] }));
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-responsive', { inject: ['@deepseek-ai/dsh-client-ui-primitives'], external: [] }));
  for (const id of BIG_UNRELATED) {
    if (entries.some((e) => e.id === id)) continue;
    entries.push(makeEntry(id, { inject: ['@deepseek-ai/dsh-client-ui-react'], external: [] }));
  }
  entries.push(makeEntry('@deepseek-ai/dshm-settings-lite', { inject: ['@deepseek-ai/dsh-client-ui-slots'], url: 'plugins/??@deepseek-ai/dshm-settings-lite/client.js&rev=lite01', rev: 'lite01' }));
  entries.push(makeEntry('@deepseek-ai/dshm-native-plugin-surface', {
    inject: ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-sidebar-right'],
    url: 'plugins/??@deepseek-ai/dshm-native-plugin-surface/client.js&rev=srf01', rev: 'srf01',
  }));
  entries.push(makeEntry('@deepseek-ai/dshm-cloud-sync', {
    inject: ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-primitives'],
    url: 'plugins/??@deepseek-ai/dshm-cloud-sync/client.js&rev=cs01', rev: 'cs01',
  }));
  entries.push(makeEntry('deveco-code', { inject: [], external: [], url: 'plugins/??deveco-code/client.js&rev=dv1', rev: 'dv1' }));
  entries.push(makeEntry('isolated-third-party', { isolation: 'script' }));
  const batches = [
    { phase: 'bootstrap', url: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot', rev: 'fullboot', entries: ['@deepseek-ai/dsh-client-modules'] },
    { phase: 'application', url: 'plugins/??full-combo-a&rev=fullcombo', rev: 'fullcombo', entries: entries.filter((e) => e.isolation !== 'script').map((e) => e.id) },
  ];
  return { rev: 'fullrev123', release: { version: '0.3.0-rc.2', commit: 'ae5f48d9' }, entries, batches };
}

const TEMPLATE = '<!doctype html><html><head><meta charset="utf-8"><title>t</title><script type="module" src="./assets/index-x.js"></script></head><body><div id="root"></div></body></html>';

function fakeRes() {
  const out = { status: 0, headers: {}, body: Buffer.alloc(0), ended: false };
  const res = {
    writeHead(status, headers) { out.status = status; out.headers = headers; return this; },
    end(payload) { if (payload !== undefined) out.body = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8'); out.ended = true; return this; },
  };
  return { res, out };
}

function withCapturedLogs(fn) {
  const logs = { console: [], info: [], warn: [], error: [] };
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...a) => { logs.console.push(a.map(String).join(' ')); };
  console.warn = (...a) => { logs.console.push(a.map(String).join(' ')); };
  console.error = (...a) => { logs.console.push(a.map(String).join(' ')); };
  const ctx = {
    logger: {
      info: (t) => logs.info.push(String(t)),
      warn: (t) => logs.warn.push(String(t)),
      error: (t) => logs.error.push(String(t)),
    },
  };
  try {
    const value = fn(ctx);
    return { value, logs };
  } finally {
    console.log = saved.log; console.warn = saved.warn; console.error = saved.error;
  }
}

export async function runtimeChecks(mod) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const graph = buildFixtureGraph();
  const built = mod.buildLiteGraph(graph);
  if (built.ok !== true) { bad('RT_BUILD_FAIL', `buildLiteGraph 应成功，实际 ${JSON.stringify(built)}`); return v; }
  const lite = built.graph;
  const liteIds = lite.entries.map((e) => e.id);
  // 1) support 提供链进图；大模块不进图
  for (const id of [...REQUIRED_SEED_CLOSURE, ...SUPPORT_IDS, 'deveco-code', '@deepseek-ai/dshm-settings-lite', '@deepseek-ai/dshm-native-plugin-surface', '@deepseek-ai/dshm-cloud-sync']) {
    if (!liteIds.includes(id)) bad('RT_MISS_REQUIRED', `lite 图缺 ${id}`);
  }
  if (built.stats?.supportCount !== SUPPORT_IDS.length) bad('RT_SUPPORT_STATS', `stats.supportCount 应为 ${SUPPORT_IDS.length}，实际 ${built.stats?.supportCount}`);
  for (const id of BIG_UNRELATED) {
    if (id === '@deepseek-ai/dsh-client-ui-settings-general') continue; // 未被引用不冲突，另测冲突
    if (liteIds.includes(id)) bad('RT_UNRELATED_INCLUDED', `lite 图不应包含 ${id}`);
  }
  // 2) 缺任一 support 提供者 → surface-support-missing
  for (const missingId of SUPPORT_IDS) {
    const res = mod.buildLiteGraph({ ...graph, entries: graph.entries.filter((e) => e.id !== missingId) });
    if (res.ok !== false || res.reason !== 'surface-support-missing') {
      bad('RT_NO_SUPPORT', `缺 ${missingId} 应返回 surface-support-missing，实际 ${JSON.stringify(res.ok ? 'ok' : res.reason)}`);
    }
  }
  // 3) index-inject 过滤
  const extraRows = [
    { kind: 'style', text: ':root{--dshm-theme:dark}' },
    { kind: 'script', placement: 'head', text: mod.LITE_QUEUE_SCRIPT },
    { kind: 'script', placement: 'head', text: '(()=>{\nconst pendingQueue=[]\nwindow.__ModuleLoader__={\n  mode:"queue",\n})()' },
    { kind: 'script-preload', src: 'plugins/??full-combo-a&rev=fullcombo' },
    { kind: 'script-preload', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot' },
    { kind: 'global', name: '__DSH_BOOT__', value: { rev: 'full', entries: new Array(100).fill({}), batches: [] } },
    { kind: 'global', name: '__DSH_REMOTE_ACCESS__', value: { token: 's3cr3t-token', baseline: { mode: 'pair' } } },
    { kind: 'script', placement: 'body', text: 'globalThis.__DSH_BODY_BOOT__ = 1' },
    { kind: 'script-preload', src: 'plugins/??other-plugin/client.js&rev=o1' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??other-plugin/client.js&rev=o1' },
    { kind: 'html', placement: 'head', html: '<!--extra-html-->' },
    { kind: 'unknown-kind' },
    null,
  ];
  const kept = mod.filterLiteIndexInjections(extraRows, graph);
  const keptKinds = kept.map((r) => (r.kind === 'global' ? `global:${r.name}` : r.kind === 'script' ? `script:${r.text.slice(0, 12)}` : r.kind === 'script-preload' ? `preload:${r.src}` : r.kind === 'script-src' ? `src:${r.src}` : r.kind));
  if (kept.length !== 7) bad('RT_FILTER_COUNT', `过滤后应余 7 行（style/remote global/body script/other preload/other src/html/unknown），实际 ${kept.length}: ${keptKinds.join('|')}`);
  if (kept.some((r) => r && r.kind === 'global' && r.name === '__DSH_BOOT__')) bad('RT_FILTER_BOOT', '过滤必须剔除整图 __DSH_BOOT__ 行');
  if (kept.some((r) => r && r.kind === 'script' && (r.text === mod.LITE_QUEUE_SCRIPT || r.text.includes('mode:"queue"')))) bad('RT_FILTER_QUEUE', '过滤必须剔除整图 queue 脚本');
  if (kept.some((r) => r && (r.kind === 'script-preload' || r.kind === 'script-src') && /full-combo-a|fullboot/.test(String(r.src)))) bad('RT_FILTER_BATCH', '过滤必须剔除全图 batch URL 的 preload/script-src');
  if (!kept.some((r) => r && r.kind === 'style')) bad('RT_FILTER_KEEP_THEME', '过滤应保留 theme style 行');
  if (!kept.some((r) => r && r.kind === 'global' && r.name === '__DSH_REMOTE_ACCESS__')) bad('RT_FILTER_KEEP_REMOTE', '过滤应保留 remote-access 基线 global 行');
  if (!kept.some((r) => r && r.kind === 'script-src' && r.src.includes('other-plugin'))) bad('RT_FILTER_KEEP_OTHER', '过滤应保留其它插件自己的 script-src 行');
  // 4) HTML 合并（上游同款标记 + 顺序 + 转义 + 不含全图）
  const html = mod.renderLitePage(TEMPLATE, lite, kept);
  if (!html.includes('<base href="/">') || !html.includes('globalThis["__DSHM_SETTINGS_LITE__"] = true')) bad('RT_HTML_BASE', 'HTML 缺 base 或 lite 标记');
  if (!html.includes('<style>:root{--dshm-theme:dark}</style>')) bad('RT_HTML_EXTRA_STYLE', 'HTML 未合并其它插件 style 行');
  if (!html.includes('globalThis["__DSH_REMOTE_ACCESS__"] = ')) bad('RT_HTML_EXTRA_GLOBAL', 'HTML 未合并其它插件 global 行');
  if (!html.includes('globalThis.__DSH_BODY_BOOT__ = 1')) bad('RT_HTML_EXTRA_BODY', 'HTML 未合并其它插件 body 行');
  if (!html.includes('<!--extra-html-->')) bad('RT_HTML_EXTRA_HTML', 'HTML 未合并其它插件 html 行');
  if (html.includes('full-combo-a') || html.includes('fullboot')) bad('RT_HTML_FULL_LEAK', 'HTML 不应出现完整图 batch URL（preload/bootstrap/queue）');
  if (html.includes('"entries":[{},{},')) bad('RT_HTML_FULL_BOOT_LEAK', 'HTML 不应含整图 __DSH_BOOT__');
  // 顺序：base → lite flag → extra head(theme style) → queue → lite preload/引导 → lite __DSH_BOOT__ → </head>；body row → READY
  const atBase = html.indexOf('<base href="/">');
  const atFlag = html.indexOf('globalThis["__DSHM_SETTINGS_LITE__"]');
  const atStyle = html.indexOf('<style>:root{--dshm-theme:dark}</style>');
  const atQueue = html.indexOf('window.__ModuleLoader__');
  const atPreload = html.indexOf('<link rel="preload" as="script" href="plugins/??@deepseek-ai/dsh-client-ui-layout');
  const atBoot = html.indexOf('globalThis["__DSH_BOOT__"] = ');
  const atHeadEnd = html.indexOf('</head>');
  const atBodyRow = html.indexOf('globalThis.__DSH_BODY_BOOT__ = 1');
  const atReady = html.indexOf('__DSH_BOOT_READY__');
  if (!(atBase >= 0 && atBase < atFlag && atFlag < atStyle && atStyle < atQueue && atQueue < atPreload && atPreload < atBoot && atBoot < atHeadEnd)) {
    bad('RT_HTML_ORDER', 'head 顺序应为 base→lite flag→extra head→queue→preload/引导→__DSH_BOOT__→</head>');
  }
  if (!(atBodyRow >= 0 && atReady > atBodyRow)) bad('RT_HTML_BODY_ORDER', 'body 行应在 READY 尾脚本之前');
  const bootStart = atBoot + 'globalThis["__DSH_BOOT__"] = '.length;
  const bootEnd = html.indexOf('</script>', bootStart);
  let parsedBoot = null;
  try { parsedBoot = JSON.parse(html.slice(bootStart, bootEnd)); } catch (_) { parsedBoot = null; }
  if (parsedBoot === null || parsedBoot.rev !== lite.rev || parsedBoot.entries.length !== lite.entries.length) {
    bad('RT_HTML_BOOT_JSON', '__DSH_BOOT__ 应可解析且等于 lite 图');
  }
  // 注意：support entry 原样保留的 inject 字段里会出现大模块包名（包级图边）；
  // 只禁止它们出现在 HTML 的 batch/preload/entry 清单里。
  if (html.includes('"id":"@deepseek-ai/dsh-client-ui-conversation"') || html.includes('plugins/??@deepseek-ai/dsh-client-ui-conversation')) {
    bad('RT_HTML_BIG_LEAK', 'HTML 不应含 ui-conversation 的 entry/batch/preload');
  }
  // 转义：恶意 global/html 行不能截断 script
  const evilRows = [{ kind: 'global', name: '__X__', value: '</script><script>alert(1)</script>' }];
  const evilHtml = mod.renderLitePage(TEMPLATE, lite, evilRows);
  if (evilHtml.includes('</script><script>alert(1)')) bad('RT_EXTRA_ESCAPE', 'extra global 行未转义 </script>');
  if (!evilHtml.includes('\\u003c/script>')) bad('RT_EXTRA_ESCAPE_MARK', 'extra global 行应以 \\u003c 转义 <');
  // 5) handler 行为 + 日志标记 + 不泄露
  const principal = { kind: 'peer', id: 'p-1-secret' };
  const peer = { principal };
  const okService = { graphFor(p) { okService.seenPrincipal = p; return graph; } };
  const rowsForHandler = [
    { kind: 'script', placement: 'head', text: mod.LITE_QUEUE_SCRIPT },
    { kind: 'script-preload', src: 'plugins/??full-combo-a&rev=fullcombo' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot' },
    { kind: 'global', name: '__DSH_BOOT__', value: { rev: 'full' } },
    { kind: 'style', text: '.dshm-theme-row{color:red}' },
    { kind: 'global', name: '__DSH_REMOTE_ACCESS__', value: { baseline: { mode: 'pair' } } },
  ];
  const webServer = { seenPeer: undefined, collectIndexInjections(peer) { webServer.seenPeer = peer; return rowsForHandler; } };
  const ctx = {
    get(name) { return name === 'clientModules' ? okService : undefined; },
    logger: null,
  };
  const run = (reqOver = {}, peerOver = peer, ctxOver = ctx, optOver = {}) => {
    const r = fakeRes();
    const logs = withCapturedLogs((logCtx) => {
      const useCtx = { ...ctxOver, logger: logCtx.logger };
      const status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE, ...reqOver }, r.res, peerOver, useCtx, { template: TEMPLATE, webServer, ...optOver });
      return status;
    });
    return { status: logs.value, out: r.out, logs: logs.logs };
  };
  let res = run();
  if (res.status !== 200 || res.out.status !== 200) bad('RT_H_200', `正常请求应 200，实际 ${res.status}/${res.out.status}`);
  else {
    if (okService.seenPrincipal !== principal) bad('RT_H_PRINCIPAL', 'graphFor 必须收到 peer.principal');
    if (webServer.seenPeer !== peer) bad('RT_H_COLLECT_PEER', 'collectIndexInjections 必须收到同一 peer');
    const body = res.out.body.toString('utf8');
    if (!body.includes('.dshm-theme-row{color:red}') || !body.includes('globalThis["__DSH_REMOTE_ACCESS__"] = ')) bad('RT_H_EXTRA_ROWS', '200 响应应合并其它插件 index-inject 行');
    if (body.includes('full-combo-a') || body.includes('fullboot')) bad('RT_H_FULL_LEAK', '200 响应不应含完整图 batch URL');
    if (body.includes('p-1-secret') || body.includes('principal')) bad('RT_H_LEAK_PRINCIPAL', '响应正文不得含 principal');
    if (res.out.headers['Cache-Control'] !== 'no-store' || res.out.headers['X-Content-Type-Options'] !== 'nosniff') bad('RT_H_HEADERS', '响应头应保留 no-store / nosniff');
    const bootLogs = [...res.logs.info, ...res.logs.console].filter((l) => l.includes('DSHM-SETTINGS-LITE-BOOT'));
    if (bootLogs.length < 2) bad('RT_H_LOG_MARKER', `200 应同时写 ctx.logger.info 与 console.log 的 DSHM-SETTINGS-LITE-BOOT，实际 ${bootLogs.length}`);
    if (!bootLogs.some((l) => /route=ok .*support=5/.test(l))) bad('RT_H_LOG_FIELDS', `BOOT 日志应含 route=ok 与 support=5：${bootLogs[0] ?? '无'}`);
    const allLogs = JSON.stringify(res.logs);
    if (allLogs.includes('p-1-secret') || /principal/.test(allLogs)) bad('RT_LOG_NO_LEAK', '日志不得含 principal');
    if (allLogs.includes('full-combo-a') || allLogs.includes('fullboot')) bad('RT_LOG_NO_GRAPH', '日志不得含完整图 URL');
  }
  // HEAD / 405
  res = run({ method: 'HEAD' });
  if (res.status !== 200 || res.out.body.length !== 0) bad('RT_H_HEAD', 'HEAD 应 200 且无正文');
  res = run({ method: 'POST' });
  if (res.status !== 405 || res.out.headers.Allow !== 'GET, HEAD') bad('RT_H_405', '非 GET/HEAD 应 405 + Allow');
  // 跨站 / 未认证 / 缺服务 / 缺模板
  res = run({ headers: { 'sec-fetch-site': 'cross-site' } });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('DSHM-SETTINGS-LITE-FALLBACK reason=cross-site'))) bad('RT_H_CROSS', '跨站应 404 并记 FALLBACK reason=cross-site');
  res = run({}, null);
  if (res.status !== 401 || !res.logs.warn.some((l) => l.includes('reason=unauthorized'))) bad('RT_H_401', '未认证应 401 并记 reason=unauthorized');
  res = run({}, principal, { get() { return undefined; } });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=no-service'))) bad('RT_H_NOSERVICE', '缺 clientModules 应 404 并记 reason=no-service');
  res = run({}, peer, ctx, { template: '' });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=template-missing'))) bad('RT_H_NOTEMPLATE', '缺模板应 404 并记 reason=template-missing');
  // graphFor 抛错 / build 抛错 / build 返回带敏感 reason：不泄露、固定枚举
  res = run({}, peer, { get(n) { return n === 'clientModules' ? { graphFor() { throw new Error('secret-stack p-1-secret /fake') } } : undefined; }, logger: null });
  if (res.status !== 404 || res.out.body.toString().includes('secret') || JSON.stringify(res.logs).includes('secret')) bad('RT_H_THROW_SAFE', 'graphFor 抛错应 404 且正文/日志不含异常文本');
  res = run({}, peer, ctx, { build: () => ({ ok: false, reason: 'internal secret path p-1-secret' }) });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=build-failed')) || JSON.stringify(res.logs).includes('secret')) bad('RT_H_REASON_SAFE', '未知 reason 必须净化为 build-failed 且不泄露');
  res = run({}, peer, ctx, { build: () => { throw new Error('boom p-1-secret'); } });
  if (res.out.status !== 404 || res.out.body.toString().includes('boom')) bad('RT_H_BUILD_THROW', 'build 抛错应 404 通用文本');
  // 缺 support → 404 + 日志 reason=surface-support-missing
  const graphNoSupport = { ...graph, entries: graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-ui-sidebar-right') };
  okService.graphFor = () => graphNoSupport;
  res = run();
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=surface-support-missing'))) bad('RT_H_SUPPORT_404', '缺 surface 提供者应 404 并记 reason=surface-support-missing');
  okService.graphFor = () => graph;
  // 6) apply 注册 + ROUTE 标记 + handler 闭包携带 webServer
  let registered = null;
  const registerLogs = withCapturedLogs((logCtx) => {
    const fakeCtx = {
      logger: logCtx.logger,
      get(k) { return k === 'clientModules' ? okService : undefined; },
      inject(services, cb) {
        if (!services.includes('webServer')) return;
        cb({
          webServer: {
            register(route) { registered = route; return () => {}; },
            collectIndexInjections(peer) { webServer.seenPeer = peer; return rowsForHandler; },
          },
          effect(fn) { fn(); },
        });
      },
    };
    mod.apply(fakeCtx);
  });
  if (!registered || registered.kind !== 'exact' || registered.path !== '/__dshm/settings-lite' || registered.auth !== 'required') {
    bad('RT_APPLY_ROUTE', 'apply 应注册 exact /__dshm/settings-lite auth=required');
  }
  if (!registerLogs.logs.info.some((l) => l.includes('DSHM-SETTINGS-LITE-ROUTE registered'))) bad('RT_APPLY_LOG', 'apply 注册后应记 DSHM-SETTINGS-LITE-ROUTE');
  if (registered) {
    const rr = fakeRes();
    webServer.seenPeer = undefined;
    const handlerLogs = withCapturedLogs((logCtx) => {
      registered.handler({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, rr.res, peer);
    });
    const written = rr.out.ended ? rr.out.status : undefined;
    // 仓库内插件旁没有 dsh-web-frontend/dist/index.html → 404 + 模板缺失日志（原生立即回退）；核心包内应 200。
    if (written !== 200 && written !== 404) bad('RT_APPLY_HANDLER', `注册 handler 应写出 200 或模板缺失 404，实际 ${written}`);
    if (written === 404 && ![...handlerLogs.logs.console, ...handlerLogs.logs.warn].some((l) => l.includes('reason=template-missing'))) bad('RT_APPLY_HANDLER_LOG', '模板缺失 handler 应记 FALLBACK reason=template-missing');
  }
  return v;
}

// ── C. 真实核心包证据（dist/core/work 最新工作树）──
function findCoreWork() {
  const workRoot = join(ROOT, 'dist', 'core', 'work');
  if (!existsSync(workRoot)) return undefined;
  const candidates = readdirSync(workRoot)
    .map((d) => join(workRoot, d))
    .filter((p) => existsSync(join(p, 'node_modules', '@deepseek-ai', 'dsh-client-modules', 'package.json')))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return candidates[0];
}

function parseClientExports(pkg) {
  let rel = pkg.exports && pkg.exports['./client'];
  if (rel && typeof rel === 'object') rel = rel.default;
  return typeof rel === 'string' ? rel : undefined;
}

function readServiceInfo(text) {
  let inject = [];
  const m = text.match(/const\s+inject\s*=\s*\[([^\]]*)\]/);
  if (m) inject = [...m[1].matchAll(/[`'"]([^`'"]+)[`'"]/g)].map((x) => x[1]);
  const namesAfter = (kw) => {
    const out = [];
    let i = -1;
    while ((i = text.indexOf(kw, i + 1)) >= 0) {
      const hit = text.slice(i + kw.length, i + kw.length + 60).match(/^\s*[`'"]([A-Za-z0-9_$.]+)[`'"]/);
      if (hit) out.push(hit[1]);
    }
    return out;
  };
  const provided = [...new Set([
    ...namesAfter('reflect.provide('),
    ...namesAfter('.provide('),
    ...namesAfter('super(ctx,'),
  ])];
  return { inject, provided };
}

/**
 * 用真实核心包元数据 + 真实 client bundle 重放 lite 选择、模块 require 解析与 Cordis 服务不动点。
 * @param {object} mod 插件模块。
 * @returns {{skipped: boolean, violations: Array<{code: string, msg: string}>, summary?: object}}
 */
export function realCoreChecks(mod) {
  const work = findCoreWork();
  if (work === undefined) return { skipped: true, violations: [] };
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const scope = join(work, 'node_modules', '@deepseek-ai');
  const pluginsDir = join(ROOT, 'hostcore', 'plugins');
  const entries = [];
  const pkgs = new Map();
  for (const d of readdirSync(scope)) {
    const pjPath = join(scope, d, 'package.json');
    if (!existsSync(pjPath)) continue;
    let j;
    try { j = JSON.parse(readFileSync(pjPath, 'utf8')); } catch (_) { continue; }
    if (typeof j.name !== 'string' || j.name.startsWith('@deepseek-ai/dshm-')) continue;
    if (!(j.dsh && j.dsh.client && j.dsh.client.platform === 'web')) continue;
    const rel = parseClientExports(j);
    if (rel === undefined) continue;
    const file = join(scope, d, rel);
    if (!existsSync(file)) continue;
    pkgs.set(j.name, { file, pkg: j });
    const rev = `r-${j.name.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
    entries.push({
      id: j.name,
      url: `plugins/??${j.name}/client.js&rev=${rev}`,
      rev,
      ...(j.dsh.client.inject !== undefined ? { inject: j.dsh.client.inject } : {}),
      ...(Array.isArray(j.dsh.client.external) ? { external: j.dsh.client.external } : {}),
      ...(j.dsh.client.immediately === true ? { immediately: true } : {}),
    });
  }
  for (const d of ['dshm-settings-lite', 'dshm-native-plugin-surface', 'dshm-cloud-sync']) {
    const pjPath = join(pluginsDir, d, 'package.json');
    if (!existsSync(pjPath)) continue;
    const j = JSON.parse(readFileSync(pjPath, 'utf8'));
    const rel = parseClientExports(j);
    if (rel === undefined) continue;
    const file = join(pluginsDir, d, rel);
    if (!existsSync(file)) continue;
    pkgs.set(j.name, { file, pkg: j });
    entries.push({
      id: j.name,
      url: `plugins/??${j.name}/client.js&rev=repo01`,
      rev: 'repo01',
      ...(j.dsh.client.inject !== undefined ? { inject: j.dsh.client.inject } : {}),
      ...(Array.isArray(j.dsh.client.external) ? { external: j.dsh.client.external } : {}),
      ...(j.dsh.client.immediately === true ? { immediately: true } : {}),
    });
  }
  const fullGraph = {
    rev: 'real-full-rev',
    release: { version: '0.3.0', commit: 'realcore' },
    entries,
    batches: [
      { phase: 'bootstrap', url: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot', rev: 'fullboot', entries: ['@deepseek-ai/dsh-client-modules'] },
      { phase: 'application', url: 'plugins/??full-combo-a&rev=fullcombo', rev: 'fullcombo', entries: entries.map((e) => e.id) },
    ],
  };
  const built = mod.buildLiteGraph(fullGraph);
  if (built.ok !== true) {
    bad('RC_BUILD_FAIL', `真实核心图构建失败：${JSON.stringify(built)}`);
    return { skipped: false, violations: v };
  }
  const lite = built.graph;
  const liteIds = lite.entries.map((e) => e.id);
  for (const id of [...REQUIRED_SEED_CLOSURE, ...SUPPORT_IDS, '@deepseek-ai/dshm-settings-lite', '@deepseek-ai/dshm-native-plugin-surface', '@deepseek-ai/dshm-cloud-sync']) {
    if (!liteIds.includes(id)) bad('RC_MISS_REQUIRED', `真实核心 lite 图缺 ${id}`);
  }
  if (liteIds.length !== 26) bad('RC_ENTRY_COUNT', `真实核心 lite 图应为 26 包（18 种子闭包 + 5 提供链 + 3 DSHM），实际 ${liteIds.length}`);
  for (const id of BIG_UNRELATED) {
    if (liteIds.includes(id)) bad('RC_BIG_INCLUDED', `真实核心 lite 图不应包含 ${id}`);
  }
  const dockkitPkg = pkgs.get('@deepseek-ai/dsh-client-ui-dockkit')?.pkg;
  if (dockkitPkg?.dsh?.client?.immediately !== true) bad('RC_DOCKKIT_IMMEDIATE', '真实核心 ui-dockkit 应为 immediately:true（sidebar-right 运行期 require 依赖 stage-one 预取）');
  // 模块 require 解析
  const bundles = new Map();
  for (const id of liteIds) {
    const info = pkgs.get(id);
    if (info === undefined) { bad('RC_NO_BUNDLE', `找不到 ${id} 的 client bundle`); continue; }
    const text = readFileSync(info.file, 'utf8');
    bundles.set(id, text);
    if (text.length < 40) bad('RC_EMPTY_BUNDLE', `${id} client bundle 为空`);
  }
  const staticIds = new Set(['@deepseek-ai/cordis', 'zod', '@deepseek-ai/dsh-client-store']);
  const providedModuleIds = new Set();
  for (const text of bundles.values()) {
    for (const m of text.matchAll(/provides\s*:\s*\{([^}]*)\}/g)) {
      for (const k of m[1].matchAll(/["'`]([^"'`]+)["'`]\s*:/g)) providedModuleIds.add(k[1]);
    }
  }
  if (!providedModuleIds.has('react')) bad('RC_REACT_PROVIDE', '真实核心 ui-react 应 provide react（react/jsx-runtime 等）');
  const unresolved = [];
  for (const [id, text] of bundles) {
    const reqs = [...new Set([...text.matchAll(/require\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map((x) => x[1]))];
    for (const r of reqs) {
      if (r.startsWith('.')) continue;
      if (r.includes('${')) continue; // 动态错误消息模板，不是真实 require
      if (staticIds.has(r) || providedModuleIds.has(r)) continue;
      const stripped = r.endsWith('/client') ? r.slice(0, -'/client'.length) : r;
      if (liteIds.includes(stripped) || providedModuleIds.has(stripped)) continue;
      unresolved.push(`${id} -> ${r}`);
    }
  }
  if (unresolved.length > 0) bad('RC_UNRESOLVED_REQUIRE', `lite 图 require 无法解析：${unresolved.slice(0, 6).join('; ')}`);
  // Cordis 服务不动点
  const services = new Map();
  for (const [id, text] of bundles) services.set(id, readServiceInfo(text));
  const hasService = (set, name) => set.has(name) || (name.includes('.') && set.has(`${name.split('.')[0]}.*`));
  const activate = (setIds) => {
    const have = new Set(['loader']);
    const active = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of setIds) {
        if (active.has(id)) continue;
        const info = services.get(id);
        if (info === undefined) continue;
        if (info.inject.every((s) => hasService(have, s))) {
          active.add(id);
          for (const s of info.provided) {
            have.add(s);
            if (s === 'remote') have.add('remote.*');
          }
          changed = true;
        }
      }
    }
    return { active, have };
  };
  const surfaceId = '@deepseek-ai/dshm-native-plugin-surface';
  const surfaceInfo = services.get(surfaceId);
  if (surfaceInfo === undefined) bad('RC_NO_SURFACE', '真实核心缺 surface bundle');
  else {
    for (const svc of ['sidebarRight', 'sidebarRightTabs']) {
      if (!surfaceInfo.inject.includes(svc)) bad('RC_SURFACE_INJECT_DRIFT', `surface Cordis inject 不再包含 ${svc}（根因前提变化，需复核）`);
    }
  }
  const sidebarRightInfo = services.get('@deepseek-ai/dsh-client-ui-sidebar-right');
  for (const svc of ['sidebarRight', 'sidebarRightTabs']) {
    if (!sidebarRightInfo?.provided.includes(svc)) bad('RC_SIDEBAR_RIGHT_PROVIDE', `ui-sidebar-right 应 provide ${svc}`);
  }
  const full = activate(liteIds);
  const dormant = liteIds.filter((id) => !full.active.has(id));
  if (dormant.length > 0) bad('RC_DORMANT', `真实核心 lite 图存在休眠插件（Cordis 缺服务）：${dormant.map((id) => `${id}[${services.get(id)?.inject.filter((s) => !hasService(full.have, s)).join(',')}]`).slice(0, 6).join('; ')}`);
  if (!full.active.has(surfaceId)) bad('RC_SURFACE_DORMANT', '真实核心 lite 图里 surface 仍休眠（修复无效）');
  // 根因复现：回退到 R51 集合（去掉 5 个 support 提供者）时 surface 应休眠且恰缺 sidebarRight/sidebarRightTabs
  const withoutSupport = liteIds.filter((id) => !SUPPORT_IDS.includes(id));
  const old = activate(withoutSupport);
  if (old.active.has(surfaceId)) bad('RC_ROOTCAUSE_MODEL', '根因复现失败：去掉 support 提供链后 surface 仍能激活（模型失真）');
  const missing = (surfaceInfo?.inject ?? []).filter((s) => !hasService(old.have, s));
  if (missing.length !== 2 || !missing.includes('sidebarRight') || !missing.includes('sidebarRightTabs')) {
    bad('RC_ROOTCAUSE_MISSING', `R51 集合应恰缺 sidebarRight/sidebarRightTabs，实际 ${JSON.stringify(missing)}`);
  }
  return {
    skipped: false,
    violations: v,
    summary: {
      work: work.split(/[\\/]/).pop(),
      entries: liteIds.length,
      support: built.stats?.supportCount,
      active: full.active.size,
      unresolvedRequires: unresolved.length,
      surfaceInject: surfaceInfo?.inject ?? [],
      oldMissing: missing,
    },
  };
}

export async function runAll() {
  const v = evaluateStatic();
  const mod = await import(pathToFileURL(join(ROOT, PLUGIN_INDEX)).href);
  const rt = await runtimeChecks(mod);
  const rc = realCoreChecks(mod);
  return { violations: [...v, ...rt, ...rc.violations], realCore: rc, mod };
}

async function selfTest() {
  const base = await runAll();
  const baseViolations = base.violations;
  const ok = [];
  const fail = [];
  const checkBase = async () => {
    if (baseViolations.length > 0) {
      console.error('FAIL R52-2 basis violations:');
      for (const x of baseViolations) console.error(` - [${x.code}] ${x.msg}`);
      process.exit(1);
    }
  };
  await checkBase();
  const expectRed = async (name, code, mutator) => {
    const raw = await mutator();
    const result = Array.isArray(raw) ? raw : (raw?.violations ?? []);
    const want = Array.isArray(code) ? code : [code];
    if (result.some((x) => want.includes(x.code))) ok.push(name);
    else fail.push(`${name} → 期望 ${want.join('/')}，实际 [${result.map((x) => x.code).join(',') || '无'}]`);
  };
  const withOverride = (file, mutateFn) => {
    const src = readDefault(file);
    const mutated = mutateFn(src);
    if (mutated === src) throw new Error(`mutation no-op: ${file}`);
    return { violations: evaluateStatic(new Map([[file, mutated]])) };
  };
  const withMutation = async (mutateFn) => {
    const clone = { ...base.mod };
    for (const key of Object.keys(clone)) if (typeof clone[key] === 'function') clone[key] = clone[key].bind(clone);
    mutateFn(clone);
    return runtimeChecks(clone);
  };
  // 静态
  await expectRed('support-id-missing', 'IDX_SUPPORT_MISSING', () => withOverride(PLUGIN_INDEX, (s) => s.replace("  '@deepseek-ai/dsh-client-ui-responsive',\n])", "  '@deepseek-ai/dsh-client-ui-responsive-removed',\n])")));
  await expectRed('support-guard-dropped', 'IDX_SUPPORT_GUARD', () => withOverride(PLUGIN_INDEX, (s) => s.replace("return { ok: false, reason: 'surface-support-missing' }", 'continue')));
  await expectRed('support-inject-expansion', ['IDX_SUPPORT_INJECT_LEAK', 'IDX_SUPPORT_EXTERNAL_ONLY'], () => withOverride(PLUGIN_INDEX, (s) => {
    const block = between(s, 'for (const id of SURFACE_SUPPORT_CLIENT_IDS) {', 'for (const id of CONFLICT_CLIENT_IDS)');
    const mutatedBlock = block.replace('if (Array.isArray(entry.external)) {', 'for (const item of dependenciesOf(entry)) { const dep = stripClientSuffix(item); if (rows.has(dep)) visitClosure(dep); } if (false) {');
    return s.replace(block, mutatedBlock);
  }));
  await expectRed('filter-boot-dropped', 'IDX_FILTER_BOOT', () => withOverride(PLUGIN_INDEX, (s) => s.replace("if (row.kind === 'global' && row.name === '__DSH_BOOT__') continue", '')));
  await expectRed('collect-no-peer', 'IDX_COLLECT_PEER', () => withOverride(PLUGIN_INDEX, (s) => s.replace('webServer.collectIndexInjections(peer), fullGraph', 'webServer.collectIndexInjections(undefined), fullGraph')));
  await expectRed('render-no-extra', 'IDX_RENDER_EXTRA', () => withOverride(PLUGIN_INDEX, (s) => s.replace('renderLitePage(template, result.graph, extraRows)', 'renderLitePage(template, result.graph)')));
  await expectRed('log-no-marker', 'IDX_LOG_MARKER', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll('DSHM-SETTINGS-LITE-BOOT', 'BOOT')));
  await expectRed('log-leak-principal', 'IDX_LOG_LEAK_STATIC', () => withOverride(PLUGIN_INDEX, (s) => s.replace("logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=no-service')", "logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=no-service principal=' + String(peer.principal?.id))")));
  await expectRed('auth-weakened', 'IDX_AUTH', () => withOverride(PLUGIN_INDEX, (s) => s.replace("path: LITE_ROUTE,\n        auth: 'required'", "path: LITE_ROUTE,\n        auth: 'anonymous'")));
  await expectRed('no-store-dropped', 'IDX_NO_STORE', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll("'Cache-Control': 'no-store'", "'Cache-Control': 'max-age=60'")));
  // 运行时
  await expectRed('rt-drop-support-from-graph', 'RT_MISS_REQUIRED', () => withMutation((m) => {
    m.buildLiteGraph = (g) => {
      const r = base.mod.buildLiteGraph(g);
      if (r.ok) r.graph.entries = r.graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-ui-sidebar-right');
      return r;
    };
  }));
  await expectRed('rt-pull-inject-big', 'RT_UNRELATED_INCLUDED', () => withMutation((m) => {
    m.buildLiteGraph = (g) => {
      const r = base.mod.buildLiteGraph(g);
      if (r.ok) r.graph.entries.push({ id: '@deepseek-ai/dsh-client-ui-conversation', url: 'plugins/??ui-conversation/client.js&rev=big', rev: 'big' });
      return r;
    };
  }));
  await expectRed('rt-no-support-guard', 'RT_NO_SUPPORT', () => withMutation((m) => {
    m.buildLiteGraph = (g) => base.mod.buildLiteGraph(g);
    const orig = base.mod.buildLiteGraph.bind(base.mod);
    m.buildLiteGraph = (g) => {
      const r = orig(g);
      if (r.ok === false && r.reason === 'surface-support-missing') return { ok: true, graph: { rev: '0000000000000000', entries: [], batches: [] }, stats: {} };
      return r;
    };
  }));
  await expectRed('rt-filter-keeps-full-boot', 'RT_FILTER_BOOT', () => withMutation((m) => {
    m.filterLiteIndexInjections = (rows) => (Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : []);
  }));
  await expectRed('rt-render-ignores-extra', 'RT_HTML_EXTRA_STYLE', () => withMutation((m) => {
    m.renderLitePage = (t, g) => base.mod.renderLitePage(t, g);
  }));
  await expectRed('rt-log-leaks-principal', 'RT_LOG_NO_LEAK', () => withMutation((m) => {
    const orig = base.mod.handleLiteRequest.bind(base.mod);
    m.handleLiteRequest = (req, res, peer, ctx, o) => {
      try { console.log('principal=' + String(peer?.principal?.id)); } catch (_) { /* ignore */ }
      return orig(req, res, peer, ctx, o);
    };
  }));
  await expectRed('rt-handler-no-extra-rows', ['RT_H_EXTRA_ROWS', 'RT_H_COLLECT_PEER'], () => withMutation((m) => {
    const orig = base.mod.handleLiteRequest.bind(base.mod);
    m.handleLiteRequest = (req, res, peer2, ctx2, o) => orig(req, res, peer2, ctx2, { ...o, webServer: undefined });
  }));
  // 真实核心重放（存在 dist/core/work 时）
  if (!base.realCore.skipped) {
    await expectRed('rc-strip-sidebar-right', ['RC_SURFACE_DORMANT', 'RC_MISS_REQUIRED'], async () => {
      const clone = { ...base.mod };
      for (const key of Object.keys(clone)) if (typeof clone[key] === 'function') clone[key] = clone[key].bind(clone);
      clone.buildLiteGraph = (g) => {
        const r = base.mod.buildLiteGraph(g);
        if (r.ok) r.graph.entries = r.graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-ui-sidebar-right');
        return r;
      };
      return realCoreChecks(clone).violations;
    });
  }
  if (fail.length > 0) {
    console.error('FAIL R52-2 settings-lite fix gate self-test:');
    for (const x of fail) console.error(` - ${x}`);
    process.exit(1);
  }
  console.log(`PASS R52-2 settings-lite fix gate self-test：${ok.length} 项变异全部被拦下${base.realCore.skipped ? '（真实核心重放 SKIP）' : ''}`);
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R52-2 settings-lite fix gate：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const rc = res.realCore;
  const rcLine = rc.skipped
    ? '真实核心重放：SKIP（无 dist/core/work）'
    : `真实核心重放(${rc.summary.work})：lite=${rc.summary.entries} 包 active=${rc.summary.active}/${rc.summary.entries} support=${rc.summary.support} require未解析=${rc.summary.unresolvedRequires} surface.inject=${JSON.stringify(rc.summary.surfaceInject)} R51集合缺=${JSON.stringify(rc.summary.oldMissing)}`;
  console.log(`PASS R52-2 settings-lite fix gate：surface 服务提供链(sidebarRight/Tabs)+缺件 404+index-inject 合并(去全图行)+日志标记(无泄露)+401/404/405 安全边界 全部锁定；${rcLine}`);
}