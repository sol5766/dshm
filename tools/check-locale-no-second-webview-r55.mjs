#!/usr/bin/env node
/**
 * R55-1 门禁：通用设置语言行不再另起第二份全量 WebUI（lite 只读目录路由优先）+ B-05。
 *
 * 锁定：
 *  A. hostcore `dshm-settings-lite` 的只读同源路由 `/__dshm/settings-lite/locale`：
 *     exact + auth=required + GET/HEAD；401/404/405/跨站拒绝；只读 describe({redactSecrets:true})；
 *     返回 LocaleSnapshot 形 `{revision, active, locales}`（+ 静态 title / 规范化 preference）；
 *     不输出 token/cookie/principal/其它设置字段或异常文本；扩展语言偏好返回 404 让原生回退。
 *  B. ArkTS：`DesktopLocaleRouteSource` 用原生 HTTP + WebCookieManager 会话 cookie，5s 轮询、
 *     单飞、隐藏/卸载/失败停表、任何失败单次回退 `DesktopLocaleProvider`，组件内无 `Web(`；
 *     语言行 build lite 优先、route 失败后仅挂一份 Provider；`localeRouteUrl` 由
 *     `DesktopSettingsLite` 派生并在 SettingsPane 按 pluginCompatible/desktopShortcuts 门控。
 *  C. B-05：语言行底边 `desktop_hairline_l2`、chevron `desktop_surface_label_primary`，
 *     保留既有 gap/padding/selector 度量（不改其它行）。
 *  D. 运行时回放：真实调用 hostcore `handleLocaleRequest` 与 ArkTS `parseDesktopLocaleCatalog`
 *     （stripTypeScriptTypes 载入）核对 route payload 可被解析为目录。
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  host: 'hostcore/plugins/dshm-settings-lite/lib/index.js',
  row: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  provider: 'entry/src/main/ets/desktop/DesktopLocaleProvider.ets',
  route: 'entry/src/main/ets/desktop/DesktopLocaleRouteSource.ets',
  lite: 'entry/src/main/ets/desktop/DesktopSettingsLite.ets',
  catalog: 'entry/src/main/ets/desktop/DesktopLocaleCatalog.ets',
  hub: 'appstate/src/main/ets/store/SessionHub.ets',
  index: 'entry/src/main/ets/pages/IndexContent.ets',
  tab: 'entry/src/main/ets/view/TabContentView.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  general: 'entry/src/main/ets/view/SettingsGeneral.ets',
};

function loadSources() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    out[key] = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : '';
  }
  return out;
}

function methodBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = source.indexOf('{', start + signature.length - 1);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return '';
}

function codeOnly(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function countOccurrences(text, needle) {
  if (needle.length === 0) return 0;
  let count = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) >= 0) {
    count++;
    at += needle.length;
  }
  return count;
}

/* ─────────────────────────── 静态检查 ─────────────────────────── */

export function staticProblems(sources, problems = []) {
  const bad = (msg) => problems.push(msg);
  const { host, row, provider, route, lite, catalog, index, tab, pane, general } = sources;

  /* A. hostcore route */
  if (!/export const LOCALE_ROUTE = '\/__dshm\/settings-lite\/locale'/.test(host)) {
    bad('host：缺少只读 LOCALE_ROUTE = /__dshm/settings-lite/locale');
  }
  const snapshot = methodBody(host, 'export function readLocaleSnapshot(ctx, req)');
  if (snapshot.length === 0) bad('host：缺 readLocaleSnapshot');
  if (!host.includes('service.describe({ redactSecrets: true })')) {
    bad('host：readLocaleSnapshot 必须以 describe({redactSecrets:true}) 只读脱敏读取设置');
  }
  if (!host.includes("row.ns === 'locale'")) bad('host：必须只投影 locale 命名空间');
  if (!snapshot.includes('snapshot: { state: \'live\', revision, active, preference, title, locales }')) {
    bad('host：route 返回值必须收敛为 LocaleSnapshot 形（state/revision/active/preference/title/locales）');
  }
  if (!host.includes('snapshot: { state: \'live\', revision, active, preference, title, locales }')
    || /snapshot:\s*\{[^}]*\b(secret|secrets|token|cookie|principal|headers|raw|descriptor|schema|user)\b/.test(host)) {
    bad('host：route 快照不得携带凭据/其它设置字段');
  }
  if (!host.includes("return { ok: false, reason: rawPreference.length <= 35 ? 'locale-extension' : 'locale-preference-invalid' }")) {
    bad('host：扩展/非法偏好必须 404（locale-extension / locale-preference-invalid）让原生回退');
  }
  for (const [id, label] of [['zh', '中文'], ['en', 'English'], ['ja', '日本語'], ['es', 'Español'],
    ['fr', 'Français'], ['de', 'Deutsch'], ['ru', 'Русский'], ['pt', 'Português']]) {
    if (!host.includes(`{ id: '${id}', label: '${label}'${id === 'en' ? ' }' : ", fallback: 'en' }"}`)) {
      bad(`host：内置语言定义缺 ${id}/${label}（顺序/母语名/fallback 须与随包 WebUI 一致）`);
    }
  }
  const handler = methodBody(host, 'export function handleLocaleRequest(req, res, peer, ctx)');
  if (handler.length === 0) bad('host：缺 handleLocaleRequest');
  if (!handler.includes("if (method !== 'GET' && method !== 'HEAD')")
    || !handler.includes("sendText(res, 405, 'method not allowed', { Allow: 'GET, HEAD' })")) {
    bad('host：只读 route 只允许 GET/HEAD，其余 405 + Allow');
  }
  if (!handler.includes("if (fetchSite === 'cross-site')") || !handler.includes("sendText(res, 404, 'not found')")) {
    bad('host：route 必须拦截跨站（404）并对所有失败回通用 404');
  }
  if (!handler.includes("sendText(res, 401, 'unauthorized')")) bad('host：未认证 peer 必须 401');
  if (!handler.includes('sendJson(req, res, 200, read.snapshot)')) bad('host：成功应 JSON 200 输出仅快照');
  if (!host.includes("'Content-Type': 'application/json; charset=utf-8'")
    || !host.includes("'Cache-Control': 'no-store'") || !host.includes("'X-Content-Type-Options': 'nosniff'")) {
    bad('host：JSON 响应须带 application/json + no-store + nosniff');
  }
  if (!host.includes('path: LOCALE_ROUTE') || !/path:\s*LOCALE_ROUTE,\s*auth:\s*'required'/.test(host)) {
    bad('host：apply 必须注册 LOCALE_ROUTE exact + auth=required');
  }
  if (/locale[^\n]*\b(token|cookie|principal)\b/i.test(host.split('export const LOCALE_ROUTE')[1]?.split('export function readLocaleSnapshot')[0] ?? '')
    === false) {
    // 头部注释提到 token/cookie/principal 属于说明；真正约束见 runtime 不泄露检查。
  }

  /* B. ArkTS route source */
  if (!/export const DESKTOP_SETTINGS_LOCALE_ROUTE: string = '\/__dshm\/settings-lite\/locale'/.test(lite)) {
    bad('lite：缺少 DESKTOP_SETTINGS_LOCALE_ROUTE 常量');
  }
  const derive = methodBody(lite, 'export function desktopSettingsLocaleRouteUrl(launchUrl: string): string');
  if (!derive.includes('if (!desktopSettingsLiteEnabled())') || !derive.includes('const candidate: string = origin + DESKTOP_SETTINGS_LOCALE_ROUTE;')
    || !derive.includes('if (desktopSettingsLiteOrigin(candidate) !== origin)')) {
    bad('lite：locale route URL 必须受 lite 开关 + 同源固定路径推导门控');
  }
  if (/desktopSettingsLocaleRouteUrl[\s\S]{0,400}?\?token=|token=/.test(derive)) {
    bad('lite：locale route URL 不得携带 token/query');
  }
  const targetFn = methodBody(lite, 'export function desktopSettingsLocaleRouteTarget(routeUrl: string): string');
  if (!targetFn.includes("parsed.pathname !== DESKTOP_SETTINGS_LOCALE_ROUTE || parsed.search.length > 0 || parsed.hash.length > 0")
    || !targetFn.includes('parsed.protocol !== \'http:\' && parsed.protocol !== \'https:\'')
    || !targetFn.includes('parsed.username || parsed.password')) {
    bad('lite：locale route target 必须校验 http(s)、无凭据、无 query/hash、固定路径');
  }

  if (route.length === 0) bad('route：缺 DesktopLocaleRouteSource.ets');
  if (/\bWeb\s*\(/.test(route)) bad('route：原生只读目录源里不得出现 Web 组件（第二份 WebUI）');
  if (!route.includes('http.createHttp()') || !route.includes('http.RequestMethod.GET')) {
    bad('route：必须使用原生 http GET 读取目录');
  }
  if (!route.includes('webview.WebCookieManager.fetchCookie(this.origin + \'/\')')) {
    bad('route：同源鉴权必须取 ArkWeb 共享会话 cookie（WebCookieManager.fetchCookie）');
  }
  if (!route.includes('const target: string = desktopSettingsLocaleRouteTarget(this.routeUrl);')) {
    bad('route：routeUrl 必须先经过 desktopSettingsLocaleRouteTarget 校验');
  }
  if (!route.includes('const requestUrl: string = this.target;') || !route.includes('await request.request(requestUrl, options)')) {
    bad('route：请求地址必须使用校验后的固定 target（不拼 cookie/token/query）');
  }
  if (/\?token=|token=|cookie\s*[:=]\s*requestUrl|hilog\.[a-z]+\([^)]*cookie/i.test(codeOnly(route))) {
    bad('route：不得把 token/cookie 写进 URL 或日志');
  }
  if (!route.includes('let POLL_MS: number = 5000') && !route.includes('const POLL_MS: number = 5000')) {
    bad('route：轮询周期必须保持 5s 口径');
  }
  if (!route.includes('parseDesktopLocaleCatalog(text)')) bad('route：200 响应必须经 parseDesktopLocaleCatalog 严格校验');
  const sampleBody = methodBody(route, 'private async sample(): Promise<void>');
  if (!sampleBody.includes('if (status !== 200) {') || !sampleBody.includes('this.unavailable(generation);')) {
    bad('route：非 200 / 非法目录必须回退');
  }
  if (!sampleBody.includes('const catalog: DesktopLocaleCatalog | undefined = parseDesktopLocaleCatalog(text);')
    || !sampleBody.includes('if (catalog === undefined) {\n        this.unavailable(generation);\n        return;\n      }')) {
    bad('route：解析失败必须触发回退');
  }
  const unavailable = methodBody(route, 'private unavailable(generation: number): void');
  if (!unavailable.includes('this.stop();') || !unavailable.includes('this.onUnavailable(generation);')) {
    bad('route：不可用回退前必须停表并通知调用方');
  }
  const visibility = methodBody(route, 'private hostVisibility(isVisible: boolean): void');
  if (!visibility.includes('if (!isVisible) {\n      this.stop();\n      return;\n    }')) {
    bad('route：窗口/分区间不可见必须停表');
  }
  const disappear = methodBody(route, 'aboutToDisappear(): void');
  if (!disappear.includes('this.alive = false;') || !disappear.includes('this.stop();')) {
    bad('route：卸载必须停表并作废在飞请求');
  }

  /* 传递链与门控 */
  if (!index.includes("import { desktopSettingsLocaleRouteUrl } from '../desktop/DesktopSettingsLite';")) {
    bad('IndexContent：缺 desktopSettingsLocaleRouteUrl 导入');
  }
  const indexRouteFn = methodBody(index, 'private desktopSettingsLocaleRouteSourceUrl(): string');
  if (!indexRouteFn.includes('const launchUrl: string = this.desktopSettingsLocaleSourceUrl();')
    || !indexRouteFn.includes('desktopSettingsLocaleRouteUrl(launchUrl)')) {
    bad('IndexContent：localeRouteUrl 必须由通用分区来源 URL 经 lite 派生');
  }
  if (!index.includes('localeRouteUrl: this.desktopSettingsLocaleRouteSourceUrl(),')) {
    bad('IndexContent：门面必须传 localeRouteUrl');
  }
  if (!tab.includes('localeRouteUrl: string;') || !tab.includes('localeRouteUrl: this.f.localeRouteUrl,')) {
    bad('TabContentView：必须透传 localeRouteUrl');
  }
  if (!pane.includes("@Prop localeRouteUrl: string = '';")
    || !pane.includes("localeRouteUrl: this.pluginCompatible && this.desktopShortcuts ? this.localeRouteUrl : '',")) {
    bad('SettingsPane：localeRouteUrl 必须在 pluginCompatible && desktopShortcuts 时透传（零第三方/插件禁用回退 Provider）');
  }
  if (!general.includes("@Prop localeRouteUrl: string = '';") || !general.includes('localeRouteUrl: this.localeRouteUrl,')) {
    bad('SettingsGeneral：必须把 localeRouteUrl 传给 DesktopLanguagePreference');
  }

  /* 语言行 lite 优先 + 单次回退 */
  if (!row.includes("@Prop @Watch('onLocaleRouteUrlChanged') localeRouteUrl: string = '';")) {
    bad('语言行：缺 localeRouteUrl 监听 prop');
  }
  const build = methodBody(row, 'build()');
  if (!build.includes('if (this.localeRouteUrl.length > 0 && !this.routeFallback) {')
    || !build.includes('DesktopLocaleRouteSource({')
    || !build.includes('} else {')
    || !build.includes('DesktopLocaleProvider({')) {
    bad('语言行：lite 目录源优先、失败后 else 才回退 DesktopLocaleProvider');
  }
  if (countOccurrences(row, 'DesktopLocaleProvider({') !== 1) {
    bad('语言行：回退 Provider 只能挂一份（禁止双载）');
  }
  const reject = methodBody(row, 'private rejectRoute(reported: number): void');
  if (!reject.includes('if (reported !== this.generation || this.localeRouteUrl.length === 0) { return; }')
    || !reject.includes('if (this.routeFallback) { return; }')
    || !reject.includes('this.routeFallback = true;')) {
    bad('语言行：route 失败只能在本世代单次切 Provider（幂等、防轮询失控）');
  }
  const sourceChanged = methodBody(row, 'private onLocaleSourceUrlChanged(): void');
  if (!sourceChanged.includes('this.routeFallback = false;') || !sourceChanged.includes('this.generation++;')
    || !sourceChanged.includes('this.catalog = undefined;')) {
    bad('语言行：换来源时须复位 routeFallback 并清空旧目录/递增世代');
  }
  const routeChanged = methodBody(row, 'private onLocaleRouteUrlChanged(): void');
  if (!routeChanged.includes('this.routeFallback = false;')) {
    bad('语言行：localeRouteUrl 变化时须复位 routeFallback 重新允许 lite 优先');
  }
  if (!row.includes('if (!desktopLocaleReportAccepted(reported, this.generation, this.localeSourceUrl.length > 0)) { return; }')) {
    bad('语言行：acceptCatalog 世代/来源校验不得回退');
  }
  if (!row.includes('this.localeSourceUrl.length === 0')) {
    bad('语言行：reseedCatalog 无来源短路不得回退');
  }
  if (/\bWeb\s*\(/.test(row)) bad('语言行：不得直接出现 Web 组件');

  /* 解析器接受真实 LocaleSnapshot 的 locales 字段 */
  if (!catalog.includes("getArray(root, 'locales') ?? getArray(root, 'options')")) {
    bad('DesktopLocaleCatalog：解析器必须接受 LocaleSnapshot.locales（并兼容旧 options）');
  }

  /* C. B-05 */
  if (!row.includes("}.width('100%').padding({ top: 16, bottom: 16 })\n        .borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))")) {
    bad('B-05：语言行底边应为 0.5 desktop_hairline_l2（保留上下 16 内距）');
  }
  if (row.includes('comp_divider')) bad('B-05：语言行不得再引用 sys.color.comp_divider');
  if (!row.includes("Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))")) {
    bad('B-05：chevron 应继承 label-primary（desktop_surface_label_primary）');
  }
  if (!row.includes('Row({ space: 8 })') || !row.includes(".height(36).padding({ left: 14, right: 40 }).borderRadius(Radius.M)")) {
    bad('B-05：语言行既有 gap 8 / selector 36 度量不得回退');
  }
  if (!provider.includes('Web({ src: this.shellUrl')) {
    bad('回退 Provider：既有 1×1 Web 探针应保留（仅回退路径使用）');
  }
  return problems;
}

/* ─────────────────────────── 运行时检查 ─────────────────────────── */

function fakeRes() {
  const out = { headers: {}, body: Buffer.alloc(0), status: 0, ended: false };
  return {
    out,
    res: {
      writeHead(status, headers) {
        out.status = status;
        Object.assign(out.headers, headers);
      },
      end(chunk) {
        out.ended = true;
        out.body = chunk === undefined ? Buffer.alloc(0) : Buffer.from(chunk);
      },
    },
  };
}

function ctxWithDescriptor(descriptor, capture) {
  return {
    get(name) {
      if (name !== 'settings') return undefined;
      return {
        describe(options) {
          if (capture) capture.push(options);
          if (descriptor === 'throw') throw new Error('secret-stack /fake/path principal=alice token=SECRET');
          return descriptor;
        },
      };
    },
  };
}

async function replayLocaleSource({ index, hub }) {
  const { stripTypeScriptTypes } = await import('node:module');
  const { runInNewContext } = await import('node:vm');
  const assert = (await import('node:assert/strict')).default;
  const target = 'https://one.invalid/?token=first';
  const matches = methodBody(hub, 'hasAuthenticatedTarget(address: string): boolean');
  const source = methodBody(index, 'private desktopSettingsLocaleSourceUrl(): string');
  const session = {
    unaryReady: true, conn: { isSameAuthenticatedTarget: value => value === target },
    hasAuthenticatedTarget: runInNewContext(stripTypeScriptTypes('(function(address)' + matches + ')'))
  };
  const get = runInNewContext(stripTypeScriptTypes('(function()' + source + ')'), {
    SessionHub: { shared: () => session }
  });
  const state = { desktopSettingsEntry: true, desktopSettingsVisible: true,
    nav: { settingsSection: 'settings.general' }, hubConnected: true, connectSettled: true,
    connectBusy: false, desktopSettingsUrl: '', desktopHostUrl: target };
  assert.equal(get.call(state), target, 'recover when the original connection failed but the hub reconnected');
  assert.equal(get.call({ ...state, desktopSettingsUrl: target }), target);
  for (const patch of [{ desktopSettingsEntry: false }, { desktopSettingsVisible: false },
    { nav: { settingsSection: 'settings.models' } }, { hubConnected: false }, { connectSettled: false },
    { connectBusy: true }, { desktopSettingsUrl: 'https://old.invalid' }, { desktopHostUrl: '' },
    { desktopHostUrl: 'https://one.invalid/?token=other' }, { desktopHostUrl: 'https://other.invalid/' }]) {
    assert.equal(get.call({ ...state, ...patch }), '', 'reject stale, hidden and unrelated sessions');
  }
  session.unaryReady = false;
  assert.equal(get.call(state), '');
}

// Run the production lifecycle with deferred network and cookie responses.
async function replayRouteLifecycle(source) {
  const { stripTypeScriptTypes } = await import('node:module');
  const { runInNewContext } = await import('node:vm');
  const assert = (await import('node:assert/strict')).default;
  const fields = source.slice(source.indexOf('  private alive:'), source.indexOf('  build()'));
  const code = stripTypeScriptTypes('(class Route {\n' + fields + '\n})');
  const timers = new Map(), requests = [], reports = [], failures = [];
  let serial = 0, cookie = '', createFails = false;
  const Route = runInNewContext(code, {
    DESKTOP_SETTINGS_LOCALE_ROUTE: '/locale', desktopSettingsLocaleRouteTarget: url => url,
    parseDesktopLocaleCatalog: text => JSON.parse(text), sameDesktopLocaleCatalog: () => false,
    webview: { WebCookieManager: { fetchCookie: () => cookie } },
    i18n: { System: { getPreferredLanguageList: () => [], getSystemLanguage: () => 'en' } },
    http: {
      RequestMethod: { GET: 'GET' }, HttpDataType: { STRING: 'string' },
      createHttp() {
        if (createFails) throw Error('unavailable');
        const record = { destroyed: 0 };
        return {
          request(url) {
            record.url = url;
            requests.push(record);
            return new Promise((resolve, reject) => { record.resolve = resolve; record.reject = reject; });
          },
          destroy() { record.destroyed++; }
        };
      }
    },
    setInterval(fn, ms) { assert.equal(ms, 5000); timers.set(++serial, fn); return serial; },
    clearInterval(id) { timers.delete(id); },
    hilog: { info() {}, warn() {} }, DOMAIN: 0, TAG: '', POLL_MS: 5000,
    MAX_COOKIE_BYTES: 8192, REQUEST_TIMEOUT_MS: 2500, RESPONSE_MAX_BYTES: 65536
  });
  const route = new Route();
  const tick = () => new Promise(resolve => setImmediate(resolve));
  Object.assign(route, { launchGeneration: 1, routeUrl: 'https://one.invalid/locale',
    onCatalog: (_, gen) => reports.push(gen), onUnavailable: gen => failures.push(gen) });
  route.aboutToAppear();
  await tick();
  assert.equal(requests.length, 1);
  route.hostVisibility(false);
  assert.equal(timers.size, 0);
  requests[0].reject(Error('hidden'));
  await tick();
  assert.deepEqual(failures, [], 'hidden request cannot force Web fallback');
  assert.equal(requests[0].destroyed, 1);
  route.hostVisibility(true);
  await tick();
  assert.equal(requests.length, 2);
  route.routeUrl = 'https://two.invalid/locale';
  route.launchGeneration++;
  route.routeChanged();
  await tick();
  assert.equal(requests.length, 3, 'new host must sample immediately');
  assert.equal(requests[1].destroyed, 1);
  assert.equal(requests[2].url, route.routeUrl);
  requests[1].resolve({ responseCode: 401 });
  await tick();
  for (const sample of timers.values()) sample();
  await tick();
  assert.equal(requests.length, 3, 'stale finally must not release current request');
  requests[2].resolve({ responseCode: 200, result: '{}' });
  await tick();
  assert.deepEqual(reports, [2]);
  assert.deepEqual(failures, []);
  let release;
  cookie = new Promise(resolve => { release = resolve; });
  for (const sample of timers.values()) sample();
  route.hostVisibility(false);
  cookie = '';
  route.hostVisibility(true);
  await tick();
  assert.equal(requests.length, 4, 'stale cookie read must not block resume');
  release('');
  await tick();
  assert.equal(requests.length, 4);
  route.aboutToDisappear();
  requests[3].reject(Error('disposed'));
  await tick();
  assert.equal(timers.size, 0);
  assert.deepEqual(failures, []);
  assert.ok(requests.every(record => record.destroyed === 1));
  route.aboutToAppear();
  await tick();
  requests[4].resolve({ responseCode: 401 });
  await tick();
  assert.deepEqual(failures, [2]);
  assert.equal(requests[4].destroyed, 1);
  assert.equal(timers.size, 0);
  route.aboutToDisappear();
  createFails = true;
  route.launchGeneration++;
  route.aboutToAppear();
  await tick();
  assert.deepEqual(failures, [2, 3], 'construction failure must stop polling and fall back');
  assert.equal(timers.size, 0);
}

export async function runtimeProblems(problems = []) {
  const bad = (msg) => problems.push(msg);
  const mod = await import(pathToFileURL(join(ROOT, FILES.host)).href);
  if (mod.LOCALE_ROUTE !== '/__dshm/settings-lite/locale') bad('runtime：LOCALE_ROUTE 常量不符');
  if (typeof mod.handleLocaleRequest !== 'function' || typeof mod.readLocaleSnapshot !== 'function') {
    bad('runtime：缺 handleLocaleRequest / readLocaleSnapshot 导出');
    return problems;
  }
  const peer = { principal: 'alice' };
  const describeCalls = [];
  const okCtx = ctxWithDescriptor([
    { ns: 'other', value: { apiKey: 'SECRET-TOKEN-123' }, user: { apiKey: 'USER-SECRET' } },
    { ns: 'locale', value: { preference: 'zh', extra: 'SHOULD-NOT-LEAK' }, revision: 7, secrets: ['hidden'] },
  ], describeCalls);

  let r = fakeRes();
  let status = mod.handleLocaleRequest({ method: 'GET', headers: {}, url: mod.LOCALE_ROUTE }, r.res, peer, okCtx);
  const bodyText = r.out.body.toString('utf8');
  if (status !== 200 || r.out.status !== 200) bad(`runtime：正常 GET 应 200，实际 ${status}/${r.out.status}`);
  if (r.out.headers['Content-Type'] !== 'application/json; charset=utf-8') bad('runtime：Content-Type 应为 application/json; charset=utf-8');
  if (r.out.headers['Cache-Control'] !== 'no-store' || r.out.headers['X-Content-Type-Options'] !== 'nosniff'
    || r.out.headers['Referrer-Policy'] !== 'no-referrer') bad('runtime：缺 no-store / nosniff / no-referrer');
  if (describeCalls.length !== 1 || describeCalls[0].redactSecrets !== true) bad('runtime：describe 必须以 {redactSecrets:true} 调用');
  let snapshot;
  try { snapshot = JSON.parse(bodyText); } catch (_) { snapshot = null; }
  if (!snapshot || typeof snapshot !== 'object') bad('runtime：200 响应必须是 JSON 对象');
  else {
    if (snapshot.state !== 'live' || snapshot.revision !== 7 || snapshot.active !== 'zh'
      || snapshot.preference !== 'zh' || snapshot.title !== '语言') {
      bad(`runtime：快照字段不符 ${JSON.stringify(snapshot && { state: snapshot.state, revision: snapshot.revision, active: snapshot.active, preference: snapshot.preference, title: snapshot.title })}`);
    }
    if (!Array.isArray(snapshot.locales) || snapshot.locales.length !== 8
      || snapshot.locales.map((x) => x.id).join(',') !== 'zh,en,ja,es,fr,de,ru,pt') {
      bad('runtime：locales 必须是内置八语按随包顺序');
    }
    if (snapshot.locales[0].fallback !== 'en' || 'fallback' in snapshot.locales[1]) {
      bad('runtime：locales 形状不符 LocaleSnapshot（仅英语无 fallback，其余 en）');
    }
    const allowedKeys = ['state', 'revision', 'active', 'preference', 'title', 'locales'].join(',');
    if (Object.keys(snapshot).join(',') !== allowedKeys) bad(`runtime：快照字段白名单不符：${Object.keys(snapshot).join(',')}`);
  }
  for (const leaked of ['alice', 'SECRET', 'SECRET-TOKEN-123', 'USER-SECRET', 'SHOULD-NOT-LEAK', 'hidden', 'principal', 'cookie', 'token']) {
    if (bodyText.includes(leaked)) bad(`runtime：响应泄露敏感内容 ${leaked}`);
  }

  // 偏好缺省：Accept-Language 推导 active（q 权重 / 大小写 / 主语言回退 / q=0 忽略）
  const emptyPrefCtx = ctxWithDescriptor([{ ns: 'locale', value: {}, revision: 2 }]);
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: { 'accept-language': 'fr-CA,fr;q=0.9,en;q=0.8' } }, r.res, peer, emptyPrefCtx);
  if (status !== 200) bad('runtime：偏好缺省 GET 应 200');
  else {
    const snap = JSON.parse(r.out.body.toString('utf8'));
    if (snap.active !== 'fr' || snap.title !== 'Langue' || snap.preference !== null) {
      bad(`runtime：Accept-Language 应推导 fr/Langue/null，实际 ${snap.active}/${snap.title}/${snap.preference}`);
    }
  }
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: { 'accept-language': 'ja-JP;q=0,de;q=0.8' } }, r.res, peer, emptyPrefCtx);
  if (status !== 200 || JSON.parse(r.out.body.toString('utf8')).active !== 'de') {
    bad('runtime：q=0 应被忽略，active 应落到 de');
  }
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer, emptyPrefCtx);
  if (status !== 200 || JSON.parse(r.out.body.toString('utf8')).active !== 'en') bad('runtime：无偏好/无语言头应回落 en');
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer,
    ctxWithDescriptor([{ ns: 'locale', value: { preference: ' EN ' }, revision: 1 }]));
  if (status !== 200 || JSON.parse(r.out.body.toString('utf8')).active !== 'en') bad('runtime：偏好大小写/空白应规范化到 en');

  // 扩展/非法偏好 → 404（让原生回退 Provider，且不回显偏好原文）
  for (const pref of ['qaa', 'zh-Hans', 'x'.repeat(80)]) {
    r = fakeRes();
    status = mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer,
      ctxWithDescriptor([{ ns: 'locale', value: { preference: pref }, revision: 1 }]));
    if (status !== 404 || r.out.status !== 404) bad(`runtime：非内置偏好 ${pref.slice(0, 12)} 应 404`);
    if (r.out.body.toString('utf8').includes('qaa') || r.out.body.toString('utf8').includes('zh-Hans')) {
      bad('runtime：404 不得回显偏好原文');
    }
  }

  // 服务缺失 / 抛错 / 无 locale 命名空间 / 非法 describe → 404 且不泄露异常
  const contexts = [
    ['无 settings 服务', { get() { return undefined; } }],
    ['describe 抛错', ctxWithDescriptor('throw')],
    ['无 locale ns', ctxWithDescriptor([{ ns: 'other', value: { secret: 'alice-secret' } }])],
    ['describe 非数组', ctxWithDescriptor({ not: 'array' })],
  ];
  for (const [label, ctx] of contexts) {
    r = fakeRes();
    status = mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer, ctx);
    const text = r.out.body.toString('utf8');
    if (status !== 404 || r.out.status !== 404) bad(`runtime：${label} 应 404`);
    if (text.includes('secret-stack') || text.includes('alice') || text.includes('fake')) bad(`runtime：${label} 泄漏异常/principal`);
  }

  // 401 / 405 / 跨站 / HEAD
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, undefined, okCtx);
  if (status !== 401 || r.out.status !== 401) bad('runtime：未认证 peer 应 401');
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'POST', headers: {} }, r.res, peer, okCtx);
  if (status !== 405 || r.out.headers.Allow !== 'GET, HEAD') bad('runtime：POST 应 405 + Allow');
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'GET', headers: { 'sec-fetch-site': 'cross-site' } }, r.res, peer, okCtx);
  if (status !== 404) bad('runtime：跨站应 404');
  r = fakeRes();
  status = mod.handleLocaleRequest({ method: 'HEAD', headers: {} }, r.res, peer, okCtx);
  if (status !== 200 || r.out.status !== 200 || r.out.body.length !== 0) bad('runtime：HEAD 应 200 且无正文');

  // apply 注册：locale + lite 两条 exact/auth=required，且 disposer 回收两条
  const routes = [];
  const disposers = [];
  const ctx = {
    get() { return undefined; },
    inject(services, cb) {
      if (!services.includes('webServer')) return;
      cb({
        webServer: {
          register(route) {
            routes.push(route);
            return () => { disposers.push(route.path); };
          },
        },
        effect(fn) { fn(); },
      });
    },
  };
  mod.apply(ctx);
  const localeRoute = routes.find((route) => route.path === mod.LOCALE_ROUTE);
  const liteRoute = routes.find((route) => route.path === mod.LITE_ROUTE);
  if (!localeRoute || localeRoute.kind !== 'exact' || localeRoute.auth !== 'required') {
    bad('runtime：apply 应注册 exact + auth=required 的 locale route');
  }
  if (!liteRoute || liteRoute.kind !== 'exact' || liteRoute.auth !== 'required') {
    bad('runtime：apply 应继续注册 lite route');
  }
  if (routes.length !== 2 || routes[routes.length - 1].path !== mod.LITE_ROUTE) {
    bad('runtime：注册顺序须 locale 在前、lite 在后（兼容 R51 门禁）');
  }

  // 日志只允许固定标记/枚举，不泄露偏好原文/异常/principal/cookie
  const logs = [];
  const origLog = console.log;
  const origWarn = console.warn;
  console.log = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  try {
    r = fakeRes();
    mod.handleLocaleRequest({ method: 'GET', headers: { cookie: 'SESSION=COOKIE-SECRET' } }, r.res, peer, okCtx);
    r = fakeRes();
    mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer,
      ctxWithDescriptor('throw'));
    r = fakeRes();
    mod.handleLocaleRequest({ method: 'GET', headers: {} }, r.res, peer,
      ctxWithDescriptor([{ ns: 'locale', value: { preference: 'qaa-ext' }, revision: 1 }]));
  } finally {
    console.log = origLog;
    console.warn = origWarn;
  }
  const logText = logs.join('\n');
  for (const leaked of ['COOKIE-SECRET', 'SESSION=', 'alice', 'qaa-ext', 'secret-stack', 'SECRET-TOKEN']) {
    if (logText.includes(leaked)) bad(`runtime：日志泄露敏感内容 ${leaked}`);
  }

  // 目录解析回放：host route payload → ArkTS parseDesktopLocaleCatalog
  let parseDesktopLocaleCatalog;
  try {
    const { stripTypeScriptTypes } = await import('node:module');
    const pure = sourcesCatalogForReplay().split('\n').filter((line) => !line.trim().startsWith('import ')).join('\n')
      .replaceAll('\nexport ', '\n').replace(/^export /, '');
    const js = stripTypeScriptTypes(pure, { mode: 'strip' });
    const helpers = {
      getString: (s, k) => (s !== null && typeof s === 'object' && !Array.isArray(s) && typeof s[k] === 'string' ? s[k] : undefined),
      getNumber: (s, k) => (s !== null && typeof s === 'object' && !Array.isArray(s) && typeof s[k] === 'number' && !Number.isNaN(s[k]) ? s[k] : undefined),
      getArray: (s, k) => (s !== null && typeof s === 'object' && !Array.isArray(s) && Array.isArray(s[k]) ? s[k] : undefined),
      parseJson: (text) => { try { return JSON.parse(text); } catch (_) { return undefined; } },
      DESKTOP_LOCALE_LABEL_BUDGET: 256 * 64,
      DESKTOP_LOCALE_MAX_OPTIONS: 256,
    };
    const factory = new Function('getArray', 'getNumber', 'getString', 'parseJson',
      'DESKTOP_LOCALE_LABEL_BUDGET', 'DESKTOP_LOCALE_MAX_OPTIONS',
      `${js}\nreturn { parseDesktopLocaleCatalog, sameDesktopLocaleCatalog };`);
    ({ parseDesktopLocaleCatalog } = factory(helpers.getArray, helpers.getNumber, helpers.getString,
      helpers.parseJson, helpers.DESKTOP_LOCALE_LABEL_BUDGET, helpers.DESKTOP_LOCALE_MAX_OPTIONS));
  } catch (error) {
    bad(`runtime：无法回放 DesktopLocaleCatalog 解析（需 Node ≥22.13）：${error.message}`);
  }
  if (typeof parseDesktopLocaleCatalog === 'function' && snapshot) {
    const parsed = parseDesktopLocaleCatalog(bodyText);
    if (!parsed || parsed.active !== 'zh' || parsed.title !== '语言' || parsed.options.length !== 8
      || parsed.options[2].id !== 'ja' || parsed.options[2].fallback !== 'en') {
      bad(`runtime：host route payload 无法解析为目录：${JSON.stringify(parsed)}`);
    }
    const legacy = JSON.stringify({ revision: 1, active: 'en', title: 'Language', options: snapshot.locales });
    if (!parseDesktopLocaleCatalog(legacy)) bad('runtime：解析器必须继续兼容旧 options 形状');
  }
  try { await replayLocaleSource(loadSources()); }
  catch (error) { bad('locale source: ' + error.message); }
  try { await replayRouteLifecycle(loadSources().route); }
  catch (error) { bad('route lifecycle: ' + error.message); }
  return problems;
}

function sourcesCatalogForReplay() {
  const path = join(ROOT, FILES.catalog);
  return existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : '';
}

/* ─────────────────────────────── 自检 ─────────────────────────────── */

const MUTATIONS = [
  {
    name: '去掉 locale route 注册路径',
    mutate: (s) => ({ ...s, host: s.host.replace("path: LOCALE_ROUTE,", "path: '/wrong',") }),
  },
  {
    name: 'locale route auth 降级',
    mutate: (s) => ({ ...s, host: s.host.replace("path: LOCALE_ROUTE,\n        auth: 'required',", "path: LOCALE_ROUTE,\n        auth: 'none',") }),
  },
  {
    name: 'describe 不再脱敏',
    mutate: (s) => ({ ...s, host: s.host.replace('service.describe({ redactSecrets: true })', 'service.describe({})') }),
  },
  {
    name: 'route 快照多带原始 descriptor（凭据泄露）',
    mutate: (s) => ({ ...s, host: s.host.replace(
      "snapshot: { state: 'live', revision, active, preference, title, locales },",
      "snapshot: { state: 'live', revision, active, preference, title, locales, raw: descriptor },") }),
  },
  {
    name: '非内置偏好不再 404（扩展语言误判）',
    mutate: (s) => ({ ...s, host: s.host.replace(
      "return { ok: false, reason: rawPreference.length <= 35 ? 'locale-extension' : 'locale-preference-invalid' }",
      "active = 'en'") }),
  },
  {
    name: '语言行不再 lite 优先',
    mutate: (s) => ({ ...s, row: s.row.replace(
      'if (this.localeRouteUrl.length > 0 && !this.routeFallback) {',
      'if (false) {') }),
  },
  {
    name: 'route 失败不回退 Provider',
    mutate: (s) => ({ ...s, row: s.row.replace('    this.routeFallback = true;', '    this.routeFallback = false;') }),
  },
  {
    name: '回退双载（再挂一份 Provider）',
    mutate: (s) => ({ ...s, row: s.row.replace(
      '      if (this.localeSourceUrl.length > 0) {',
      '      if (this.localeSourceUrl.length > 0) {\n        DesktopLocaleProvider({});') }),
  },
  {
    name: '换来源不复位 routeFallback',
    mutate: (s) => ({ ...s, row: s.row.replace(
      "  private onLocaleRouteUrlChanged(): void {\n    this.routeFallback = false;\n  }",
      "  private onLocaleRouteUrlChanged(): void {\n  }") }),
  },
  {
    name: 'route 失败不停表',
    mutate: (s) => ({ ...s, route: s.route.replace(
      "  private unavailable(generation: number): void {\n    this.stop();",
      "  private unavailable(generation: number): void {") }),
  },
  {
    name: '隐藏不停表',
    mutate: (s) => ({ ...s, route: s.route.replace(
      "    if (!isVisible) {\n      this.stop();\n      return;\n    }",
      "    if (!isVisible) {\n      return;\n    }") }),
  },
  {
    name: '原生目录源退回 Web 组件',
    mutate: (s) => ({ ...s, route: s.route.replace('    Stack() {\n    }', '    Web({ src: this.target }) {\n    }') }),
  },
  {
    name: '请求 URL 拼 token',
    mutate: (s) => ({ ...s, route: s.route.replace(
      'const requestUrl: string = this.target;',
      "const requestUrl: string = this.target + '?token=' + cookie;") }),
  },
  {
    name: 'cookie 写进日志',
    mutate: (s) => ({ ...s, route: s.route.replace(
      "hilog.warn(DOMAIN, TAG, '只读语言目录路由不可用，回退 WebUI 探针');",
      "hilog.warn(DOMAIN, TAG, 'cookie=' + cookie);") }),
  },
  {
    name: 'routeUrl 不校验直接请求',
    mutate: (s) => ({ ...s, route: s.route.replace(
      'const target: string = desktopSettingsLocaleRouteTarget(this.routeUrl);',
      'const target: string = this.routeUrl;') }),
  },
  {
    name: 'lite 派生丢弃开关/同源门控',
    mutate: (s) => ({ ...s, lite: s.lite.replace(
      "export function desktopSettingsLocaleRouteUrl(launchUrl: string): string {\n  if (!desktopSettingsLiteEnabled()) {\n    return '';\n  }\n  const origin: string = desktopSettingsLiteOrigin(launchUrl);",
      "export function desktopSettingsLocaleRouteUrl(launchUrl: string): string {\n  const origin: string = launchUrl;") }),
  },
  {
    name: 'route target 不再校验固定路径/query',
    mutate: (s) => ({ ...s, lite: s.lite.replace(
      'if (parsed.pathname !== DESKTOP_SETTINGS_LOCALE_ROUTE || parsed.search.length > 0 || parsed.hash.length > 0) {',
      'if (false) {') }),
  },
  {
    name: 'SettingsPane 不做 pluginCompatible 门控',
    mutate: (s) => ({ ...s, pane: s.pane.replace(
      "localeRouteUrl: this.pluginCompatible && this.desktopShortcuts ? this.localeRouteUrl : '',",
      'localeRouteUrl: this.localeRouteUrl,') }),
  },
  {
    name: 'B-05 底边回退 comp_divider',
    mutate: (s) => ({ ...s, row: s.row.replace("$r('app.color.desktop_hairline_l2')", "$r('sys.color.comp_divider')") }),
  },
  {
    name: 'B-05 chevron 回退 caption',
    mutate: (s) => ({ ...s, row: s.row.replace(
      ".colorFilter($r('app.color.desktop_surface_label_primary'))\n            .margin({ right: 14 })",
      ".colorFilter($r('app.color.desktop_surface_label_caption'))\n            .margin({ right: 14 })") }),
  },
  {
    name: '解析器不再接受 LocaleSnapshot.locales',
    mutate: (s) => ({ ...s, catalog: s.catalog.replace("getArray(root, 'locales') ?? ", '') }),
  },
];

async function main() {
  if (process.argv.includes('--self-test')) {
    const sources = loadSources();
    let failures = 0;
    let armFailures = 0;
    for (const arm of MUTATIONS) {
      let problems;
      try {
        problems = staticProblems(arm.mutate(sources), []);
      } catch (error) {
        problems = ['静态检查抛错：' + error.message];
      }
      if (problems.length === 0) {
        failures += 1;
        armFailures += 1;
        console.log(`  ✗ 对照臂没判红：${arm.name}`);
      } else {
        console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条，首条：${problems[0]}）`);
      }
    }
    const { rejects } = await import('node:assert/strict');
    await rejects(replayLocaleSource({ ...sources,
      hub: sources.hub.replace('this.unaryReady && this.conn.isSameAuthenticatedTarget(address)', 'this.unaryReady')
    }), { code: 'ERR_ASSERTION' }, 'must not trust connection readiness alone');
    await rejects(replayLocaleSource({ ...sources,
      index: sources.index.replace('SessionHub.shared().hasAuthenticatedTarget(url)', 'this.desktopSettingsUrl === url')
    }), { code: 'ERR_ASSERTION' }, 'must recover after the initial connect failed');
    for (const [name, from, to] of [
      ['旧请求在隐藏后触发回退', 'this.revision++;', ''],
      ['新宿主等待旧请求', 'this.releaseRequest();', ''],
      ['旧回调释放新连接', 'if (this.current(run)) { this.releaseRequest(); }', 'this.releaseRequest();']
    ]) {
      const changed = sources.route.replace(from, to);
      try {
        await replayRouteLifecycle(changed);
        failures++;
        console.log('  ✗ 未检出: ' + name);
      } catch (error) {
        if (error.code !== 'ERR_ASSERTION') throw error;
        console.log('  ✓ 运行时检出: ' + name);
      }
    }
    // 运行时自身也要能跑通
    const rtProblems = await runtimeProblems([]);
    if (rtProblems.length > 0) {
      failures += 1;
      console.log(`  ✗ 运行时回放在自检失败：${rtProblems[0]}`);
    }
    console.log(`# 对照臂 ${MUTATIONS.length - armFailures}/${MUTATIONS.length} 通过（运行时独立校验${rtProblems.length > 0 ? '失败' : '通过'}）`);
    process.exit(failures === 0 ? 0 : 1);
  }

  const sources = loadSources();
  const problems = staticProblems(sources, []);
  await runtimeProblems(problems);
  const webCounts = {
    row: countOccurrences(sources.row, 'Web({'),
    route: countOccurrences(sources.route, 'Web({'),
    provider: countOccurrences(sources.provider, 'Web({'),
  };
  if (problems.length === 0) {
    console.log('✅ R55-1 locale 第二份 WebUI 收口门禁通过');
    console.log(`   静态 Web 计数：row=${webCounts.row} route=${webCounts.route} provider=${webCounts.provider}（lite 路径 row/route 均 0，provider 仅回退）`);
    console.log('   lite 只读目录路由优先 / 401·404·失败单次回退并停表 / 同源鉴权与脱敏 / B-05 底边 l2 + chevron primary 全部锁定；');
    console.log('   host route payload 可被 ArkTS 解析器消费（真实 LocaleSnapshot.locales + 旧 options 兼容）。');
    process.exit(0);
  }
  console.log(`❌ R55-1 locale 第二份 WebUI 收口门禁失败：${problems.length} 项`);
  for (const problem of problems) console.log(`  ✗ ${problem}`);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(2);
  });
}
