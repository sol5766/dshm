/**
 * R58-1 门禁：lite 入口会话认证（native token 换取同源 cookie → ArkWeb → auth=required 路由）。
 *
 * 背景（根因证据，全部只读校验）：
 *   · `dsh-host-authentication-token`: `GET /?token=` 才换取 303 + Set-Cookie（Path=/、HttpOnly、
 *     SameSite=Strict、host-only）；其它路径的 `?token=` 不参与认证；路由鉴权
 *     `webserver/authorize` 只读 Cookie（`browser-auth.ts` authenticateBrowser/authenticate）。
 *   · 宿主 `dshm-settings-lite` 的 `/__dshm/settings-lite` 维持 `auth: 'required'`，无 cookie 即 401；
 *     token 拼到 lite 路由既不认证，也会被 token 钩子拒绝（且违背 lite URL 不带 token 的历史契约）。
 *   · 修复：lite URL 仍为同源固定路径、无 token/query；Surface 在首次 lite 导航前，用 launchUrl
 *     的唯一 token 走原生 `GET /?token=`（maxRedirects: 0，不跟随 303 拉完整页），校验唯一
 *     `dsh-auth-*` Set-Cookie 后 `WebCookieManager.configCookieSync(origin + '/', ..., false, true)`，
 *     再走既有 loadSurface；失败/超时一律按既有 lite 回退加载完整 launchUrl。
 *
 * 锁定：
 *   URL-PLAIN      lite URL 不带 token/query（token 保留在原生换取地址中，不降级为 URL 内嵌凭据）
 *   TOKEN          launchUrl 唯一 token 形状校验 + 原样保留到同源根换取地址
 *   NOTOKEN        无 token / 畸形 / 重复 token → 拒绝 lite 启动（Surface 回退原完整页）
 *   ORIGIN         liteTarget / cookieUrl 必须同源、无凭据、根路径、无 query/hash
 *   COOKIE         Set-Cookie 必须是唯一宿主 dsh-auth-*（HttpOnly/SameSite=Strict/Path=/ /Max-Age>0/无 Domain/无控制字符）
 *   SURF-*         先预置后导航、maxRedirects:0、configCookieSync、失败回退、无 token/URL 进 loadUrl/日志；
 *                   R59-1 同步：restart 先登记 lite 尝试/shellUrl/8s 期限再启动预置（finally loadSurface），
 *                   seed 既有 cookie 预读走异步 fetchCookie(cookieUrl)（verify 仍用 fetchCookieSync）
 *   HOST-AUTH      lite 路由仍 exact + auth:required；未认证 401、跨站 404；响应不泄漏 token
 *   CORE-AUTH      上游 token 钩子仅根路径、token 仅在根路径换来 cookie、cookie 认证不读 query token
 *   FALLBACK       8s 默认期限 / lite 默认 true / 失败回退原地址 / R57-1 可见后启动语义不变
 *
 * 用法：node tools/check-lite-auth-r58.mjs [--self-test]
 * 说明：运行时 helper 测试需 Node >= 22.13（stripTypeScriptTypes），与 R56/R57 一致。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  helper: 'entry/src/main/ets/desktop/DesktopSettingsLite.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  plugin: 'hostcore/plugins/dshm-settings-lite/lib/index.js',
};

function loadSources() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function findCoreFiles() {
  const base = resolve(ROOT, 'dist/core/work');
  if (!existsSync(base)) return { tokenLib: '', webLib: '' };
  let version = '';
  try {
    const recipe = JSON.parse(readFileSync(resolve(ROOT, 'hostcore/core-recipe.json'), 'utf8'));
    if (typeof recipe.coreVersion === 'string' && /^[\w.+-]+$/.test(recipe.coreVersion)) version = recipe.coreVersion;
  } catch (_) { /* fall through */ }
  const names = version !== '' ? [`dsh-core-${version}`] : readdirSync(base).filter((n) => n.startsWith('dsh-core-')).sort().reverse();
  for (const name of names) {
    const nm = resolve(base, name, 'node_modules/@deepseek-ai');
    const token = resolve(nm, 'dsh-host-authentication-token/lib/index.js');
    const web = resolve(nm, 'dsh-host-webserver/lib/index.js');
    if (existsSync(token) && existsSync(web)) {
      return { tokenLib: readFileSync(token, 'utf8'), webLib: readFileSync(web, 'utf8') };
    }
  }
  return { tokenLib: '', webLib: '' };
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
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2; continue;
    }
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

function methodBody(src, signature) {
  const full = methodSource(src, signature);
  if (!full) return '';
  const open = full.indexOf('{');
  return full.slice(open + 1, full.length - 1);
}

function transpileHelper(helper) {
  const stripped = helper
    .replace(/^\s*import[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const js = stripTypeScriptTypes(stripped) +
    '\n;globalThis.__R58_HELPER__ = { DESKTOP_SETTINGS_LITE_ENABLED, DESKTOP_SETTINGS_LITE_ROUTE,' +
    ' DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsLiteEnabled, desktopSettingsLiteUrl,' +
    ' desktopSettingsLiteTarget, desktopSettingsLiteReason, desktopSettingsLiteLaunchToken,' +
    ' desktopSettingsLiteAuthExchangeUrl, desktopSettingsLiteAuthCookieUrl,' +
    ' desktopSettingsLiteSessionCookie };';
  const sandbox = { url: { URL: { parseURL: (value) => new URL(value) } }, console };
  vm.runInNewContext(js, sandbox, { filename: 'DesktopSettingsLite.ets' });
  return sandbox.__R58_HELPER__;
}

const TOKEN = 'R58TOKENsecret_abcdefghijklmnopqrstuvwxyz012345';
const ORIGIN = 'http://127.0.0.1:19080';
const LAUNCH_OK = `${ORIGIN}/?token=${TOKEN}`;
const LITE_OK = `${ORIGIN}/__dshm/settings-lite`;
const AUTH_NAME = 'dsh-auth-' + 'A'.repeat(43);
const COOKIE_OK = `${AUTH_NAME}=v1.payload_0123456789.signature_abcdef; Max-Age=259200; Path=/; ` +
  'Expires=Fri, 19 Dec 2026 00:00:00 GMT; HttpOnly; SameSite=Strict';

function helperRuntimeChecks(helper) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  let H;
  try { H = transpileHelper(helper); } catch (err) {
    return [{ code: 'RT-HELPER', msg: `helper 无法转译/加载：${err && err.message ? err.message : err}` }];
  }
  const needEq = (label, actual, expect) => {
    if (actual !== expect) bad('RT-' + label, `${label} 期望 ${JSON.stringify(expect)}，实际 ${JSON.stringify(actual)}`);
  };
  // 默认开关 / 默认期限未变（R52/R57 语义）
  if (H.DESKTOP_SETTINGS_LITE_ENABLED !== true) bad('RT-FLAG', 'DESKTOP_SETTINGS_LITE_ENABLED 必须默认 true');
  if (H.DESKTOP_SETTINGS_LITE_TIMEOUT_MS !== 8000) bad('RT-TIMEOUT', 'lite 默认期限仍是 8000ms');

  // 1) lite URL 保持同源固定路径、不带 token/query；token 只保留到同源根换取地址
  const lite = H.desktopSettingsLiteUrl(LAUNCH_OK);
  needEq('URL', lite, LITE_OK);
  if (lite.includes(TOKEN) || lite.includes('?') || lite.includes('token')) bad('RT-TOKEN', 'lite URL 不得携带 token/query');
  needEq('TOKEN', H.desktopSettingsLiteLaunchToken(LAUNCH_OK), TOKEN);
  needEq('TOKEN', H.desktopSettingsLiteAuthExchangeUrl(LAUNCH_OK, lite), `${ORIGIN}/?token=${TOKEN}`);
  needEq('TOKEN', H.desktopSettingsLiteAuthCookieUrl(LAUNCH_OK, lite), `${ORIGIN}/`);

  // 2) 无 token / 畸形 / 重复 token：拒绝换取（不得启动 lite）
  for (const [name, launch] of [
    ['no-token', `${ORIGIN}/`],
    ['empty-token', `${ORIGIN}/?token=`],
    ['short-token', `${ORIGIN}/?token=abc`],
    ['bad-char', `${ORIGIN}/?token=${TOKEN}%2Fbad`],
    ['dup-token', `${ORIGIN}/?token=${TOKEN}&token=${TOKEN}`],
    ['other-path', `${ORIGIN}/settings?token=${TOKEN}`],
    ['creds', `http://u:p@127.0.0.1:19080/?token=${TOKEN}`],
    ['non-http', `ftp://127.0.0.1:19080/?token=${TOKEN}`],
    ['has-space', `${ORIGIN}/?token=${TOKEN}%20`],
  ]) {
    if (H.desktopSettingsLiteAuthExchangeUrl(launch, LITE_OK) !== '') bad('RT-NOTOKEN', `${name}：换取地址必须为空串`);
  }
  for (const [name, launch] of [
    ['creds', 'http://u:p@127.0.0.1:19080/?token=' + TOKEN],
    ['non-http', 'ftp://127.0.0.1:19080/?token=' + TOKEN],
  ]) {
    if (H.desktopSettingsLiteAuthCookieUrl(launch, LITE_OK) !== '') bad('RT-NOTOKEN', `${name}：非法 launchUrl 的 cookie URL 必须为空串`);
  }

  // 3) 同源 / 目标校验
  for (const [name, launch, target] of [
    ['cross-origin', LAUNCH_OK, 'http://127.0.0.1:19081/__dshm/settings-lite'],
    ['other-host', LAUNCH_OK, 'http://localhost:19080/__dshm/settings-lite'],
    ['query-target', LAUNCH_OK, `${LITE_OK}?token=${TOKEN}`],
    ['wrong-path', LAUNCH_OK, `${ORIGIN}/__dshm/other`],
    ['creds-target', LAUNCH_OK, 'http://u:p@127.0.0.1:19080/__dshm/settings-lite'],
    ['https-vs-http', LAUNCH_OK, 'https://127.0.0.1:19080/__dshm/settings-lite'],
  ]) {
    if (H.desktopSettingsLiteAuthExchangeUrl(launch, target) !== '') bad('RT-ORIGIN', `${name}：非同源 target 必须拒绝`);
    if (H.desktopSettingsLiteAuthCookieUrl(launch, target) !== '') bad('RT-ORIGIN', `${name}：非同源 cookieUrl 必须拒绝`);
  }

  // 4) Set-Cookie 形状：仅接受宿主唯一 dsh-auth-* 会话 cookie
  const cookieUrl = `${ORIGIN}/`;
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK }, '', cookieUrl), COOKIE_OK);
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'set-cookie': [COOKIE_OK] }, '', cookieUrl), COOKIE_OK);
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie(undefined, COOKIE_OK, cookieUrl), COOKIE_OK);
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK.replace('; HttpOnly', '') }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK.replace('SameSite=Strict', 'SameSite=Lax') }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK.replace('Path=/', 'Path=/__dshm') }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK.replace('Max-Age=259200', 'Max-Age=0') }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK + '; Domain=127.0.0.1' }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK + '\r\nX-Evil: 1' }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': `other=${AUTH_NAME}; ${COOKIE_OK.split('; ').slice(1).join('; ')}` }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': [COOKIE_OK, COOKIE_OK] }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK }, '', `${ORIGIN}/x`), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK }, '', `${ORIGIN}/?x=1`), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK + '; Secure' }, '', cookieUrl), '');
  needEq('COOKIE', H.desktopSettingsLiteSessionCookie({ 'Set-Cookie': COOKIE_OK + '; Secure' }, '', 'https://127.0.0.1:19080/'), COOKIE_OK + '; Secure');
  return v;
}

function coreAuthChecks(tokenLib, webLib) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  if (!tokenLib || !webLib) return v; // 未物化 staged core 时跳过（与其它 core 依赖门禁一致的降级）
  if (!tokenLib.includes('if (tokens.length && (req.method !== "GET" || url.pathname !== "/"))')) {
    bad('CORE-AUTH', '上游 token 交换不再限定根路径 GET /（lite 路由 query token 认证假设被破坏）');
  }
  if (!tokenLib.includes('if (url.pathname !== "/" || !url.searchParams.has("token"))')) {
    bad('CORE-AUTH', '上游 webserver/request token 钩子不再仅拦截根路径');
  }
  if (!tokenLib.includes('HttpOnly') || !tokenLib.includes('SameSite=Strict') ||
    !tokenLib.includes('dsh-auth-') || !tokenLib.includes('authenticateBrowser(request, secure)')) {
    bad('CORE-AUTH', '上游会话 cookie 形状 / cookie 认证链缺失（HttpOnly/SameSite=Strict/dsh-auth-/authenticateBrowser）');
  }
  if (!webLib.includes('webserver/authorize') || !webLib.includes('status: 401') ||
    !webLib.includes('"required"')) {
    bad('CORE-AUTH', '上游 webserver authorize 不再对 required 路由做 401 拒绝');
  }
  return v;
}

function staticChecks(src) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const { helper, surface, plugin } = src;
  const h = stripComments(helper);
  const s = stripComments(surface);
  const idx = stripComments(plugin);

  // ── HELPER：lite URL 仍不带 token；新增换取 / cookie 校验函数保持纯函数（无 IO/日志） ──
  const urlFn = methodBody(h, 'export function desktopSettingsLiteUrl(launchUrl: string): string');
  if (!urlFn) bad('HELP-URL-TOKEN', '无法提取 desktopSettingsLiteUrl');
  if (/\?token=|searchParams|desktopSettingsLiteLaunchToken|token\s*\+|token\s*\)/.test(urlFn)) {
    bad('HELP-URL-TOKEN', 'lite URL 推导不得携带 token / query');
  }
  if (!urlFn.includes('const candidate: string = origin + DESKTOP_SETTINGS_LITE_ROUTE;')) {
    bad('HELP-URL-TOKEN', 'lite URL 必须保持 origin + 固定路径');
  }
  const helperNew = h.slice(h.indexOf('R58-1：lite 会话 cookie 预置') >= 0 ? h.indexOf('R58-1：lite 会话 cookie 预置') : h.indexOf('desktopSettingsLiteLaunchToken'));
  if (!helperNew) bad('HELP-AUTH', '缺少 R58-1 token/cookie helper');
  if (/\bhilog\b|\bconsole\s*\.|\bwebview\b|\bfetch\s*\(/.test(helperNew)) {
    bad('HELP-PRIVACY', 'helper 新增认证工具必须保持纯函数（不得含日志/webview/http 副作用）');
  }
  if (!h.includes('export function desktopSettingsLiteAuthExchangeUrl(') ||
    !h.includes('export function desktopSettingsLiteAuthCookieUrl(') ||
    !h.includes('export function desktopSettingsLiteSessionCookie(')) {
    bad('HELP-AUTH', '缺少 authExchangeUrl / authCookieUrl / sessionCookie 导出');
  }

  // ── SURFACE：导入 / 字段 / 方法 / 状态机 ──
  if (!s.includes("import { http } from '@kit.NetworkKit';")) bad('SURF-HTTP', 'Surface 缺少 NetworkKit http 导入');
  const liteImport = s.match(/import\s*\{[^}]*\}\s*from\s*'\.\/DesktopSettingsLite';/);
  if (!liteImport) bad('SURF-IMPORT', 'Surface 缺少 DesktopSettingsLite 导入');
  else {
    for (const name of ['desktopSettingsLiteAuthExchangeUrl', 'desktopSettingsLiteAuthCookieUrl',
      'desktopSettingsLiteSessionCookie']) {
      if (!liteImport[0].includes(name)) bad('SURF-IMPORT', `Surface 缺少 helper 导入：${name}`);
    }
    if (liteImport[0].includes('desktopSettingsLiteLaunchToken')) {
      bad('SURF-IMPORT', 'Surface 不得直接持有 launch token（仅由 helper 在换取地址内保留）');
    }
  }
  for (const field of ['private liteAuthPending: boolean = false;', 'private liteAuthFailure: string = \'\';',
    'private liteAuthSerial: number = 0;']) {
    if (!s.includes(field)) bad('SURF-STATE', `缺少 cookie 预置状态字段：${field}`);
  }
  const restart = methodSource(s, 'private restart(): void {');
  if (!restart.includes('this.liteAuthSerial++;') || !restart.includes('this.liteAuthPending = false;') ||
    !restart.includes('this.liteAuthFailure = \'\';')) {
    bad('SURF-STATE', 'restart 必须作废上一轮 cookie 预置状态（serial/pending/failure）');
  }
  const restartBranch = /if \(liteTarget\.length > 0\) \{\s*\n\s*this\.liteSettingsAttempt = true;\s*\n\s*this\.shellUrl = liteTarget;\s*\n\s*this\.armLiteSettingsDeadline\(this\.revision, liteTarget\);\s*\n\s*\} else \{\s*\n\s*this\.shellUrl = target;\s*\n\s*\}/.exec(restart);
  if (!restartBranch) {
    bad('SURF-FALLBACK', 'restart lite/回退分支结构被改动');
  }
  const startAuthAt = restart.indexOf('this.startLiteSettingsAuth(this.revision, liteTarget);');
  const branchEndAt = restartBranch ? restartBranch.index + restartBranch[0].length : -1;
  const loadCallAt = restart.indexOf('this.loadSurface();');
  if (startAuthAt < 0) {
    bad('SURF-STATE', 'restart 未启动同源 cookie 预置');
  } else if (!(branchEndAt >= 0 && startAuthAt > branchEndAt && loadCallAt > startAuthAt)) {
    bad('SURF-STATE', 'restart 必须先登记 lite 尝试/shellUrl/8s 期限，再启动同源 cookie 预置，最后 loadSurface（R59-1）');
  }

  const load = methodBody(s, 'private loadSurface(): void {');
  if (!load) bad('SURF-PENDING', '无法提取 loadSurface');
  const deferAt = load.indexOf('if (this.liteSettingsDeferred) { return; }');
  const pendingAt = load.indexOf('if (this.liteSettingsAttempt && this.liteAuthPending === true) { return; }');
  const failureRe = /if \(this\.liteSettingsAttempt && typeof this\.liteAuthFailure === 'string' && this\.liteAuthFailure\.length > 0\) \{\s*\n\s*this\.tryLiteSettingsFallback\('auth-' \+ this\.liteAuthFailure\);\s*\n\s*return;\s*\n\s*\}/;
  const failureAt = load.search(failureRe);
  const loadTimerAt = load.indexOf('this.controller.loadUrl(this.shellUrl);');
  if (pendingAt < 0) bad('SURF-PENDING', 'loadSurface 缺 cookie 预置在途早退（会在无 cookie 时 loadUrl → 401）');
  if (failureAt < 0) bad('SURF-FALLBACK', 'loadSurface 缺预置失败回退原完整页（auth-<reason>）');
  if (!(deferAt >= 0 && pendingAt > deferAt && failureAt > deferAt && loadTimerAt > failureAt)) {
    bad('SURF-PENDING', 'loadSurface 必须先判延后/预置在途/预置失败，再 loadUrl');
  }
  if (/\.loadUrl\([^;]*(launchUrl|liteSettingsUrl|token)/i.test(s)) {
    bad('SURF-LITE-URL', 'Surface 不得把带 token 的 launchUrl / liteSettingsUrl 直接交给 loadUrl');
  }

  const start = methodBody(s, 'private startLiteSettingsAuth(revision: number, liteTarget: string): void');
  const seed = methodBody(s, 'private async seedLiteSettingsAuth(serial: number, revision: number, exchangeUrl: string,');
  const finish = methodBody(s, 'private finishLiteSettingsAuth(serial: number, revision: number, liteTarget: string,');
  const note = methodBody(s, 'private noteLiteAuth(outcome: string, status: number): void');
  if (!start || !seed || !finish || !note) {
    bad('SURF-AUTH', '缺少 startLiteSettingsAuth / seedLiteSettingsAuth / finishLiteSettingsAuth / noteLiteAuth');
  } else {
    if (/\?token=/.test(start + seed + finish + note) || /\?token=/.test(s.slice(s.indexOf('private startLiteSettingsAuth('), s.indexOf('private confirmLiteSettingsReady(')))) {
      bad('SURF-LITE-URL', 'Surface 不得自行拼接 ?token= 到任何导航 URL（token 仅由 helper 生成同源根换取地址）');
    }
    if (!start.includes("this.liteAuthFailure = 'token';") || !start.includes('this.liteAuthPending = true;')) {
      bad('SURF-NOTOKEN', '无 token / 非同源时必须标记失败并保持 pending 流程');
    }
    if (!seed.includes('http.createHttp()') || !seed.includes('maxRedirects: 0')) {
      bad('SURF-NOREDIRECT', '原生换取必须 maxRedirects: 0（不得跟随 303 拉完整页）');
    }
    if (!seed.includes('desktopSettingsLiteSessionCookie(response.header, cookies, cookieUrl)')) {
      bad('SURF-COOKIE', '换取响应必须经 desktopSettingsLiteSessionCookie 校验唯一 Set-Cookie');
    }
    if (!seed.includes('await webview.WebCookieManager.fetchCookie(cookieUrl)')) {
      bad('SURF-COOKIE', '既有同源 cookie 预读必须走异步 fetchCookie(cookieUrl)（R59-1，避免 UI 线程同步原生读取）');
    }
    if (!seed.includes('status !== 303') || !seed.includes('WebCookieManager.configCookieSync(cookieUrl, cookie, false, true)') ||
      !seed.includes('WebCookieManager.isCookieAllowed()') || !seed.includes('fetchCookieSync(cookieUrl, false)')) {
      bad('SURF-COOKIE', 'cookie 写入链路不完整（303 校验 / isCookieAllowed / configCookieSync includeHttpOnly / verify）');
    }
    if ((seed.match(/if \(!this\.liteAuthCurrent\(serial, revision\)\) \{ return; \}/g) || []).length < 2) {
      bad('SURF-STALE', '换取/写入后必须用 liteAuthCurrent 作废 restart 后的迟到结果');
    }
    if (!finish.includes("this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);") ||
      !finish.includes('if (!this.liteSettingsDeferred) { this.loadSurface(); }')) {
      bad('SURF-FALLBACK', 'finishLiteSettingsAuth 必须成功重入 loadSurface / 失败走 auth 回退');
    }
    if (!note.includes('hilog.info(0x0D5A, \'DshLiteAuth\'') ||
      !note.includes('desktopSettingsLiteReason(outcome)') ||
      !note.includes('this.revision')) {
      bad('SURF-LOG-LEAK', 'noteLiteAuth 必须仅输出净化枚举 + 数值状态码 + revision');
    }
  }
  // 日志/诊断脱敏：新增认证代码（start 到 confirm 前）不得把 token/cookie/URL/响应头写进任何日志或 shadow diag
  const authRegionStart = s.indexOf('private startLiteSettingsAuth(');
  const authRegionEnd = s.indexOf('private confirmLiteSettingsReady(');
  const authRegion = authRegionStart >= 0 && authRegionEnd > authRegionStart ? s.slice(authRegionStart, authRegionEnd) : '';
  for (const call of authRegion.match(/hilog\.[a-z]+\([^;]*\)/g) || []) {
    if (/launchUrl|exchangeUrl|cookieUrl|response|header|stored|token|COOKIE|[?&]token/i.test(call)) {
      bad('SURF-LOG-LEAK', `新增认证日志疑似携带敏感变量：${call.slice(0, 100)}`);
    }
  }
  if (authRegion.includes('compatShadowLoadDiag')) {
    bad('SURF-LOG-LEAK', '新增认证链路不得把 URL/token/cookie 送进 compatShadowLoadDiag');
  }
  if (/\bconsole\s*\./.test(authRegion)) bad('SURF-LOG-LEAK', 'Surface 新增认证链路不得使用 console');

  // R57-1 可见后启动 / 延期语义仍保留
  const resume = methodSource(s, 'private resumeDeferredLiteSettings(): void {');
  if (!resume.includes('this.armLiteSettingsDeadline(this.revision, this.shellUrl);') ||
    !resume.includes('this.loadSurface();')) {
    bad('FALLBACK-VISIBLE', 'R57-1 可见后恢复 arm→loadSurface 语义丢失');
  }
  if (!/export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;/.test(helper) ||
    !/export const DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;/.test(helper)) {
    bad('FALLBACK-DEFAULT', 'lite 默认 true / 8000ms 期限被改动');
  }

  // ── HOST：lite 路由仍 exact + auth required，未认证/跨站拒绝，响应不泄 token ──
  if (!/path: LITE_ROUTE,\s*\n\s*auth: 'required'/.test(idx)) {
    bad('HOST-AUTH', 'hostcore lite 路由不再 auth:required（禁止加宽鉴权）');
  }
  if (/path:\s*LITE_ROUTE,\s*\n\s*auth:\s*'anonymous'/.test(idx)) bad('HOST-AUTH', 'lite 路由不得改 anonymous');
  if (!idx.includes("if (peer === null || peer === undefined || typeof peer !== 'object')")) {
    bad('HOST-AUTH', 'handleLiteRequest 缺少未认证 peer 拒绝');
  }
  if (!idx.includes('export function handleLiteRequest(req, res, peer, ctx, options = {})')) {
    bad('HOST-AUTH', 'handleLiteRequest 结构异常');
  }
  if (!idx.includes('sec-fetch-site') || !idx.includes("fetchSite === 'cross-site'")) {
    bad('HOST-AUTH', 'handleLiteRequest 缺少跨站拒绝');
  }
  return v;
}

async function pluginRuntimeChecks(plugin) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const logs = [];
  const ctx = {
    logger: { info: (l) => logs.push(String(l)), warn: (l) => logs.push(String(l)), error: (l) => logs.push(String(l)) },
    get: (name) => (name === 'clientModules' ? { graphFor: () => undefined } : undefined),
  };
  const regs = [];
  try {
    plugin.apply({
      inject: (names, cb) => {
        cb({ webServer: { collectIndexInjections: () => [], register: (opts) => { regs.push(opts); return () => {}; } } });
      },
    });
  } catch (err) {
    bad('RT-HOST-AUTH', `plugin.apply 失败：${err && err.message ? err.message : err}`);
  }
  const lite = regs.find((r) => r.path === plugin.LITE_ROUTE);
  if (!lite || lite.kind !== 'exact' || lite.auth !== 'required') {
    bad('RT-HOST-AUTH', 'apply 注册的 lite 路由必须 exact + auth:required');
  }
  const fakeRes = () => ({
    status: 0, headers: {}, body: Buffer.alloc(0), ended: false,
    writeHead(status, headers) { this.status = status; this.headers = { ...headers }; return this; },
    end(payload) { this.body = payload === undefined ? Buffer.alloc(0) : Buffer.from(payload); this.ended = true; return this; },
  });
  // 未认证（无 peer）即使带 ?token= 仍 401；响应体不得回显 token
  const reqToken = {
    method: 'GET', url: `${plugin.LITE_ROUTE}?token=${TOKEN}`,
    headers: { 'sec-fetch-site': 'same-origin', cookie: '' },
  };
  const r1 = fakeRes();
  const code1 = plugin.handleLiteRequest(reqToken, r1, undefined, ctx, { template: '<html></html>', webServer: {} });
  if (code1 !== 401 || r1.status !== 401) bad('RT-HOST-AUTH', `未认证请求应 401（actual code=${code1} status=${r1.status}）`);
  if (r1.body.toString('utf8').includes(TOKEN)) bad('RT-HOST-PRIVACY', '401 响应体回显了 token');
  // 跨站即使有 peer 仍 404
  const r2 = fakeRes();
  const code2 = plugin.handleLiteRequest({
    method: 'GET', url: plugin.LITE_ROUTE,
    headers: { 'sec-fetch-site': 'cross-site', cookie: `${AUTH_NAME}=redacted` },
  }, r2, { principal: { id: 'p' } }, ctx, { template: '<html></html>', webServer: {} });
  if (code2 !== 404 || r2.status !== 404) bad('RT-HOST-AUTH', '跨站请求应 404');
  for (const line of logs) {
    if (line.includes(TOKEN) || line.includes('redacted')) bad('RT-HOST-PRIVACY', 'host 日志泄露 token/cookie 片段');
  }
  return v;
}

async function runAll(src = loadSources(), core = findCoreFiles()) {
  const violations = staticChecks(src);
  violations.push(...helperRuntimeChecks(src.helper));
  violations.push(...coreAuthChecks(core.tokenLib, core.webLib));
  const plugin = await import(pathToFileURL(resolve(ROOT, FILES.plugin)).href);
  violations.push(...await pluginRuntimeChecks(plugin));
  return { violations };
}

async function pluginFromSource(source) {
  const url = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
  return import(url);
}

async function selfTest() {
  const base = loadSources();
  const core = findCoreFiles();
  const baseRes = await runAll(base, core);
  if (baseRes.violations.length > 0) {
    console.error('FAIL R58-1 lite auth gate baseline:');
    for (const x of baseRes.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const fails = [];
  const expectStatic = (name, mutated, code) => {
    const codes = new Set(staticChecks(mutated).map((x) => x.code));
    if (!codes.has(code)) fails.push(`${name}: 期望 ${code}，实际 ${[...codes].join(',') || '无'}`);
  };
  const expectRuntime = (name, mutated, code) => {
    const codes = new Set(helperRuntimeChecks(mutated.helper).map((x) => x.code));
    if (!codes.has(code)) fails.push(`${name}: 期望 ${code}，实际 ${[...codes].join(',') || '无'}`);
  };
  const rep = { ...base };
  // 1) token 拼进 lite URL（降级为 URL 内嵌凭据）
  expectStatic('lite URL 带 token', { ...rep, helper: base.helper.replace(
    'const candidate: string = origin + DESKTOP_SETTINGS_LITE_ROUTE;',
    "const candidate: string = origin + DESKTOP_SETTINGS_LITE_ROUTE + '?token=' + desktopSettingsLiteLaunchToken(launchUrl);") }, 'HELP-URL-TOKEN');
  // 2) 换取地址丢失 token（token 未保留 → 401）
  expectRuntime('换取地址丢弃 token', { ...rep, helper: base.helper.replace(
    "return origin + '/?token=' + token;", "return origin + '/';") }, 'RT-TOKEN');
  // 3) 无 token 仍构造换取地址
  expectRuntime('无 token 不拒绝', { ...rep, helper: base.helper.replace(
    "  const token: string = desktopSettingsLiteLaunchToken(launchUrl);\n  if (token.length === 0) {\n    return '';\n  }",
    "  const token: string = desktopSettingsLiteLaunchToken(launchUrl);\n  if (token.length === -1) {\n    return '';\n  }") }, 'RT-NOTOKEN');
  // 4) 去掉 target 同源 / 规范化校验
  expectRuntime('去掉 target 同源校验', { ...rep, helper: base.helper.replace(
    "  const normalized: string = desktopSettingsLiteTarget(liteTarget, launchUrl);\n  if (normalized.length === 0 || liteTarget.trim() !== normalized) {\n    return '';\n  }\n  const origin: string = desktopSettingsLiteOrigin(launchUrl);\n  if (origin.length === 0 || desktopSettingsLiteOrigin(liteTarget.trim()) !== origin) {\n    return '';\n  }\n  return origin;",
    "  const origin: string = desktopSettingsLiteOrigin(launchUrl);\n  return origin;") }, 'RT-ORIGIN');
  // 5) cookie 属性校验被放宽（无 HttpOnly 也接受）
  expectRuntime('cookie 弱属性放行', { ...rep, helper: base.helper.replace(
    "if (!pathOk || !httpOnly || !sameSite || !maxAge) {", "if (!pathOk) {") }, 'RT-COOKIE');
  // 6) cookie Path 宽松匹配放行（Path=/__dshm 也接受）
  expectRuntime('cookie 宽松 Path 放行', { ...rep, helper: base.helper.replace(
    "    } else if (lower === 'path=/') {", "    } else if (lower.startsWith('path=/')) {") }, 'RT-COOKIE');
  // 7) Surface 不等 cookie 预置直接 loadUrl
  expectStatic('loadSurface 不等预置', { ...rep, surface: base.surface.replace(
    '    if (this.liteSettingsAttempt && this.liteAuthPending === true) { return; }\n', '') }, 'SURF-PENDING');
  // 8) 预置失败不回退
  expectStatic('预置失败不回退', { ...rep, surface: base.surface.replace(
    "      this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);\n      return;\n", '      return;\n') }, 'SURF-FALLBACK');
  // R59-1：既有 cookie 预读改回同步 fetchCookieSync / restart 预置早于 attempt 与 8s 期限登记。
  expectStatic('cookie 预读改回同步 fetchCookieSync', { ...rep, surface: base.surface.replace(
    'const stored: string = await webview.WebCookieManager.fetchCookie(cookieUrl);',
    'const stored: string = webview.WebCookieManager.fetchCookieSync(cookieUrl, false);') }, 'SURF-COOKIE');
  expectStatic('restart 预置早于 attempt 与 8s 登记', { ...rep, surface: base.surface.replace(
    '    const liteTarget: string = this.liteSettingsTarget();\n    if (liteTarget.length > 0) {',
    '    const liteTarget: string = this.liteSettingsTarget();\n    this.startLiteSettingsAuth(this.revision, liteTarget);\n    if (liteTarget.length > 0) {') }, 'SURF-STATE');
  // 9) 日志带 launchUrl/token
  expectStatic('认证日志泄漏 launchUrl', { ...rep, surface: base.surface.replace(
    "      stage.length > 0 ? stage : 'unknown', code, this.revision);",
    "      stage.length > 0 ? stage : 'unknown', code, this.revision, this.launchUrl);") }, 'SURF-LOG-LEAK');
  // 10) 直接拿 launchUrl 给 loadUrl
  expectStatic('loadUrl 带 launchUrl', { ...rep, surface: base.surface.replace(
    'this.controller.loadUrl(this.shellUrl);',
    'this.controller.loadUrl(this.liteSettingsAttempt ? this.launchUrl : this.shellUrl);') }, 'SURF-LITE-URL');
  // 11) host lite 路由放宽 auth
  expectStatic('host 路由放宽 auth', { ...rep, plugin: base.plugin.replace(
    "path: LITE_ROUTE,\n        auth: 'required'", "path: LITE_ROUTE,\n        auth: 'anonymous'") }, 'HOST-AUTH');
  // 12) core token 钩子/根路径限定被改
  if (core.tokenLib) {
    const mutated = core.tokenLib.replace(
      'if (url.pathname !== "/" || !url.searchParams.has("token"))', 'if (!url.searchParams.has("token"))');
    const codes = new Set(coreAuthChecks(mutated, core.webLib).map((x) => x.code));
    if (!codes.has('CORE-AUTH')) fails.push('core token 钩子不再限定根路径未被判红');
    const mutated2 = core.tokenLib.replace(
      'if (tokens.length && (req.method !== "GET" || url.pathname !== "/"))', 'if (false)');
    const codes2 = new Set(coreAuthChecks(mutated2, core.webLib).map((x) => x.code));
    if (!codes2.has('CORE-AUTH')) fails.push('core token 交换不再限定根路径 GET 未被判红');
  }
  // 13) host 未认证 peer 检查被删（运行时判红）
  const relaxHost = base.plugin.replace(
    "  if (peer === null || peer === undefined || typeof peer !== 'object') {\n    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=unauthorized')",
    "  if (false) {\n    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=unauthorized')");
  const relaxMod = await pluginFromSource(relaxHost);
  if (!(await pluginRuntimeChecks(relaxMod)).some((x) => x.code === 'RT-HOST-AUTH')) {
    fails.push('运行时：host 删除未认证拒绝未被判红');
  }
  if (fails.length > 0) {
    console.error('FAIL R58-1 lite auth gate self-test:');
    for (const f of fails) console.error(` - ${f}`);
    process.exit(1);
  }
  console.log('PASS R58-1 lite auth gate self-test：token 保留/无 token 拒绝/同源/cookie 形状/脱敏/回退/auth 不绕过/核心根路径限定 全部变异被拦下');
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R58-1 lite auth gate：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  console.log('PASS R58-1 lite auth gate：lite URL 无 token + 原生同源根换取 cookie 预置 + 失败回退 + auth=required 不绕过 + 日志脱敏全部锁定');
}