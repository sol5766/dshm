/**
 * R59-1 门禁：lite cookie 预置硬超时 / pending 清理 / 阶段日志脱敏 / 回退 / 正常 ready 路径。
 *
 * 背景（R58 真机观察）：
 *   · R58 构建里 `await request.request(exchangeUrl, options)` 可能长时间不返回；`noteLiteAuth`
 *     只在 await 之后调用，因此 hilog 完全没有 `DshLiteAuth` 行；
 *   · `restart()` 原先先调用 `startLiteSettingsAuth()`（同步执行到 seed 的第一个 await 之前，
 *     里面含 `http.createHttp()` / `WebCookieManager` 同步调用）再登记 `liteSettingsAttempt`、
 *     `shellUrl` 并武装 8s 期限；一旦预置同步段/请求挂起，lite 轮次就永久 pending，
 *     `loadSurface()` 早退不导航，也不会有 timeout 回退，设置只剩原生精简列表。
 *
 * 修复（R59-1）：
 *   1) restart 先登记 lite 尝试 / shellUrl / 8s 期限，再启动 cookie 预置；预置只做纯计算 + 登记状态 +
 *      武装 2500ms 硬超时，随后经 `setTimeout(0)` 投递，不在 restart 同步栈里做 cookie/http 调用；
 *   2) 硬超时 `DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS = 2500`（2–3s 内）：无论 `http.request` 是否返回，
 *      到点清 pending、abort/destroy 在途请求并按 `auth-timeout` 走既有 lite 回退原完整 `launchUrl`；
 *   3) 全链路阶段日志只走 `noteLiteAuth` 净化枚举：start → await → return/error → ready/exchange/... → fallback；
 *   4) 世代作废：`liteAuthSerial` + `liteAuthPending === true` 让超时/restart/销毁后的迟到结果全部丢弃；
 *   5) 正常 ready 路径保留：同源根路径 `GET /?token=`（maxRedirects:0）→ responseCode 303 →
 *      唯一 `dsh-auth-*` Set-Cookie 校验 → WebCookieManager 写入并回读 → finish(true) 重入 loadSurface。
 *
 * 锁定：
 *   HARD-TIMEOUT    硬超时常量 2–3s、Surface 引用同一常量、start 先装定时器再投递 seed、
 *                   超时回调只走 finish(false,'timeout')（不直接 loadSurface）、clearTimeout 清理
 *   PENDING-CLEANUP restart / aboutToDisappear / finish 清理 timer+request+pending；abort 幂等 destroy；
 *                   liteAuthCurrent 校验 pending；deadline 回调查世代与 pending
 *   STAGE-LOG       start/await/return/error/fallback 阶段齐全且 await 在 request 前、noteLiteAuth 格式净化
 *   REDACT          auth 区域 hilog / noteLiteAuth 参数不含 token/URL/cookie/header；无 console / shadow diag
 *   FALLBACK        finish 失败走 tryLiteSettingsFallback('auth-'+failure)；loadSurface pending 早退 + auth 失败分支
 *   READY-PATH      ready 路径 303 → Set-Cookie 校验 → configCookieSync → 回读验证 → loadSurface
 *   PROTOCOL        GET / maxRedirects:0 / usingCache:false / STRING / responseCode 读取 / accept+cookie 头
 *   SINGLE-REQUEST 仅一处 http.createHttp()，认证区域无轮询 / 第二 Web / 直接 loadUrl
 *
 * 用法：node tools/check-lite-auth-r59.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  helper: 'entry/src/main/ets/desktop/DesktopSettingsLite.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
};

const AUTH_STAGE_ALLOW = new Set([
  'probe', 'intercept', 'exchange-start',
  'start', 'await', 'return', 'error', 'timeout', 'fallback', 'token',
  'network', 'exchange', 'cookie', 'cookie-blocked', 'write', 'verify', 'ready',
]);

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

function staticChecks(src) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const { helper, surface } = src;
  const h = stripComments(helper);
  const s = stripComments(surface);

  // ── HELPER：单一硬超时常量（2–3s） ──
  const deadlineDecl = /export const DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS: number = (\d+);/.exec(h);
  if (!deadlineDecl) {
    bad('HARD-TIMEOUT', 'helper 缺少 export const DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS');
  } else {
    const ms = Number(deadlineDecl[1]);
    if (!Number.isSafeInteger(ms) || ms < 2000 || ms > 3000) {
      bad('HARD-TIMEOUT', `cookie 预置硬超时必须 2000–3000ms，实际 ${deadlineDecl[1]}`);
    }
  }
  if (!/export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;/.test(helper) ||
    !/export const DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;/.test(helper)) {
    bad('FALLBACK', 'lite 默认 true / 8s 首屏期限被改动');
  }

  // ── SURFACE：导入与常量 ──
  const liteImport = s.match(/import\s*\{[^}]*\}\s*from\s*'\.\/DesktopSettingsLite';/);
  if (!liteImport || !liteImport[0].includes('DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS')) {
    bad('HARD-TIMEOUT', 'Surface 未从 DesktopSettingsLite 导入 DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS');
  }
  if (!s.includes('const LITE_AUTH_TIMEOUT_MS: number = DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS;')) {
    bad('HARD-TIMEOUT', 'Surface 连接/读取超时必须复用 DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS 单一常量');
  }
  for (const field of [
    'private liteAuthPending: boolean = false;',
    'private liteAuthFailure: string = \'\';',
    'private liteAuthSerial: number = 0;',
    'private liteAuthTimer: number = -1;',
    'private liteAuthRequest: http.HttpRequest | undefined = undefined;',
  ]) {
    if (!s.includes(field)) bad('PENDING-CLEANUP', `缺少状态字段：${field}`);
  }

  const restart = methodSource(s, 'private restart(): void {');
  const disappear = methodSource(s, 'aboutToDisappear(): void {');
  const load = methodBody(s, 'private loadSurface(): void {');
  const start = methodBody(s, 'private startLiteSettingsAuth(revision: number, liteTarget: string): void');
  const seed = methodBody(s, 'private async seedLiteSettingsAuth(serial: number, revision: number, exchangeUrl: string,');
  const finish = methodBody(s, 'private finishLiteSettingsAuth(serial: number, revision: number, liteTarget: string,');
  const clearDeadline = methodBody(s, 'private clearLiteAuthDeadline(): void');
  const abort = methodBody(s, 'private abortLiteAuthRequest(): void');
  const onDeadline = methodBody(s, 'private onLiteSettingsAuthDeadline(serial: number, revision: number, liteTarget: string): void');
  const onError = methodBody(s, 'private onLiteSettingsAuthError(serial: number, revision: number, liteTarget: string): void');
  const current = methodBody(s, 'private liteAuthCurrent(serial: number, revision: number): boolean');
  const note = methodBody(s, 'private noteLiteAuth(outcome: string, status: number): void');

  // ── HARD-TIMEOUT：先装硬超时、再异步投递 seed；超时只走 finish(false,'timeout') ──
  if (!start) {
    bad('HARD-TIMEOUT', '无法提取 startLiteSettingsAuth');
  } else {
    const armAt = start.indexOf('this.liteAuthTimer = setTimeout((): void => {');
    const cbAt = start.indexOf('this.onLiteSettingsAuthDeadline(serial, revision, liteTarget);');
    const delayAt = start.indexOf('}, DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS);');
    const deferAt = start.indexOf('setTimeout((): void => {');
    const seedAt = start.indexOf('this.seedLiteSettingsAuth(serial, revision, exchangeUrl, cookieUrl, liteTarget)');
    if (armAt < 0 || cbAt < armAt || delayAt < 0) {
      bad('HARD-TIMEOUT', 'startLiteSettingsAuth 未用 DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS 武装硬超时回调');
    }
    if (!(armAt >= 0 && deferAt > armAt && seedAt > deferAt)) {
      bad('HARD-TIMEOUT', 'seedLiteSettingsAuth 必须在硬超时武装之后经 setTimeout 异步投递（restart 同步栈不得调 cookie/http）');
    }
    if (!start.includes('this.liteAuthTimer = -1;')) {
      bad('HARD-TIMEOUT', '硬超时回调未先复位 timer 句柄');
    }
    if (!start.includes("this.noteLiteAuth('start', 0);")) {
      bad('STAGE-LOG', 'startLiteSettingsAuth 缺少 stage=start 日志');
    }
  }
  if (!clearDeadline || !clearDeadline.includes('clearTimeout(this.liteAuthTimer);') ||
    !clearDeadline.includes('this.liteAuthTimer = -1;')) {
    bad('HARD-TIMEOUT', 'clearLiteAuthDeadline 必须 clearTimeout 并复位 -1');
  }
  if (!onDeadline) {
    bad('HARD-TIMEOUT', '缺少 onLiteSettingsAuthDeadline');
  } else {
    if (!onDeadline.includes('if (!this.liteAuthCurrent(serial, revision)) { return; }') ||
      !onDeadline.includes('if (this.liteAuthPending !== true) { return; }')) {
      bad('PENDING-CLEANUP', '硬超时回调缺世代/pending 校验（旧轮定时器可能误伤新轮）');
    }
    if (!onDeadline.includes("this.noteLiteAuth('timeout', 0);")) {
      bad('STAGE-LOG', '硬超时回调缺少 stage=timeout 日志');
    }
    if (!onDeadline.includes('this.abortLiteAuthRequest();')) {
      bad('PENDING-CLEANUP', '硬超时回调未取消在途 http 请求');
    }
    if (!onDeadline.includes("this.finishLiteSettingsAuth(serial, revision, liteTarget, false, 'timeout');")) {
      bad('HARD-TIMEOUT', "硬超时回调必须以 finishLiteSettingsAuth(..., false, 'timeout') 收尾并走 auth-timeout 回退");
    }
    if (onDeadline.includes('this.loadSurface()') || onDeadline.includes('tryLiteSettingsFallback')) {
      bad('FALLBACK', '硬超时回调不得绕过 finish 直接 loadSurface/回退（会跳过 pending 清理与 auth-* 记录）');
    }
  }

  // restart 顺序：登记 attempt/shellUrl/8s 期限 → startLiteSettingsAuth → loadSurface
  if (!restart) {
    bad('HARD-TIMEOUT', '无法提取 restart');
  } else {
    const branchAt = restart.indexOf('if (liteTarget.length > 0) {');
    const attemptAt = restart.indexOf('this.liteSettingsAttempt = true;');
    const armDeadlineAt = restart.indexOf('this.armLiteSettingsDeadline(this.revision, liteTarget);');
    const startCallAt = restart.indexOf('this.startLiteSettingsAuth(this.revision, liteTarget);');
    const loadAt = restart.lastIndexOf('this.loadSurface();');
    if (!(branchAt >= 0 && attemptAt > branchAt && armDeadlineAt > attemptAt &&
      startCallAt > armDeadlineAt && loadAt > startCallAt)) {
      bad('HARD-TIMEOUT', 'restart 必须先登记 lite attempt/shellUrl 并武装 8s 期限，再启动 cookie 预置，最后 loadSurface');
    }
  }

  // ── PENDING-CLEANUP：restart / aboutToDisappear / finish / abort / current ──
  if (restart) {
    for (const need of ['this.liteAuthSerial++;', 'this.liteAuthPending = false;',
      'this.liteAuthFailure = \'\';', 'this.clearLiteAuthDeadline();', 'this.abortLiteAuthRequest();']) {
      if (!restart.includes(need)) bad('PENDING-CLEANUP', `restart 缺少 cookie 预置清理：${need}`);
    }
  }
  if (!disappear || !disappear.includes('this.clearLiteAuthDeadline();') ||
    !disappear.includes('this.abortLiteAuthRequest();') ||
    !disappear.includes('this.liteAuthSerial++;') || !disappear.includes('this.liteAuthPending = false;')) {
    bad('PENDING-CLEANUP', 'aboutToDisappear 必须清硬超时/取消请求/作废 pending');
  }
  if (!abort) {
    bad('PENDING-CLEANUP', '缺少 abortLiteAuthRequest');
  } else {
    if (!abort.includes('const request: http.HttpRequest | undefined = this.liteAuthRequest;') ||
      !abort.includes('this.liteAuthRequest = undefined;') || !abort.includes('request.destroy()')) {
      bad('PENDING-CLEANUP', 'abortLiteAuthRequest 必须取走句柄、复位 undefined 并 try destroy');
    }
  }
  if (!finish) {
    bad('PENDING-CLEANUP', '无法提取 finishLiteSettingsAuth');
  } else {
    if (!finish.includes('this.clearLiteAuthDeadline();') || !finish.includes('this.abortLiteAuthRequest();') ||
      !finish.includes('this.liteAuthPending = false;')) {
      bad('PENDING-CLEANUP', 'finishLiteSettingsAuth 必须清 timer/取消请求并清 pending');
    }
    if (!finish.includes("this.noteLiteAuth('fallback', 0);")) {
      bad('STAGE-LOG', 'finishLiteSettingsAuth 失败分支缺少 stage=fallback 日志');
    }
    if (!finish.includes("this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);")) {
      bad('FALLBACK', 'finishLiteSettingsAuth 失败未走 auth-<reason> 回退完整页');
    }
    if (!finish.includes('if (!this.liteSettingsDeferred) { this.loadSurface(); }')) {
      bad('READY-PATH', 'finishLiteSettingsAuth 成功未按 deferred 语义重入 loadSurface');
    }
  }
  if (!current || !current.includes('this.liteAuthPending === true')) {
    bad('PENDING-CLEANUP', 'liteAuthCurrent 必须校验 liteAuthPending === true（收尾/超时后迟到结果作废）');
  }
  if (!onError || !onError.includes('if (!this.liteAuthCurrent(serial, revision)) { return; }') ||
    !onError.includes('if (this.liteAuthPending !== true) { return; }') ||
    !onError.includes("this.noteLiteAuth('error', 0);") ||
    !onError.includes("this.finishLiteSettingsAuth(serial, revision, liteTarget, false, 'network');")) {
    bad('PENDING-CLEANUP', 'onLiteSettingsAuthError 必须世代/pending 校验 + stage=error + network 失败收尾');
  }

  // ── SEED：阶段日志 / 协议 / 正常 ready 路径 / 请求句柄清理 ──
  if (!seed) {
    bad('READY-PATH', '无法提取 seedLiteSettingsAuth');
  } else {
    const awaitLogAt = seed.indexOf("this.noteLiteAuth('await', 0);");
    const requestAt = seed.indexOf('direct = await request.request(exchangeUrl, options);');
    const statusAt = seed.indexOf('status = response.responseCode as number;');
    const returnLogAt = seed.indexOf("this.noteLiteAuth('return', status);", statusAt);
    if (!seed.includes('this.liteAuthRequest = request;') ||
      !seed.includes('if (this.liteAuthRequest === request) { this.liteAuthRequest = undefined; }')) {
      bad('PENDING-CLEANUP', 'seed 未登记/清理在途 http 请求句柄');
    }
    if (awaitLogAt < 0 || requestAt < 0 || awaitLogAt > requestAt) {
      bad('STAGE-LOG', 'stage=await 日志缺失或不在 request.request 之前');
    }
    if (returnLogAt < 0 || statusAt < 0 || returnLogAt < statusAt) {
      bad('STAGE-LOG', 'stage=return 日志缺失或不在 responseCode 读取之后');
    }
    if (!seed.includes("this.noteLiteAuth('error', status);")) {
      bad('STAGE-LOG', 'seed 的 request 异常分支缺少 stage=error 日志');
    }
    const stopAt = seed.indexOf('interceptorType: http.InterceptorType.REDIRECTION,');
    const chainAt = seed.indexOf('if (!chain.addChain([stopRedirect]) || !chain.apply(request))');
    const interceptor = seed.slice(stopAt, chainAt);
    if (stopAt < 0 || chainAt < stopAt || chainAt >= requestAt ||
      !interceptor.includes('intercepted = reply;') || !interceptor.includes('return false;') ||
      interceptor.includes('return true;') || !seed.includes('intercepted ?? direct;')) {
      bad('REDIRECT', '首个重定向响应须在原生请求前注册拦截并停止跟随');
    }
    const probeAt = seed.indexOf('await request.request(probeUrl, options);');
    const probeEnd = seed.indexOf("this.noteLiteAuth('return', status);", probeAt);
    const probe = seed.slice(probeAt, probeEnd);
    if (!seed.includes('const probeUrl: string = desktopSettingsLocaleRouteUrl(cookieUrl);') ||
      !seed.includes("if (probeUrl.length > 0 && storedCookie.indexOf('dsh-auth-') >= 0)") ||
      !seed.includes('options.method = http.RequestMethod.HEAD;') || probeAt < 0 || probeEnd < probeAt ||
      !probe.includes('if (!this.liteAuthCurrent(serial, revision)) { return; }') ||
      !probe.includes('status = probe.responseCode;') ||
      !probe.includes("outcome = status === 200 ? 'ready' : 'verify';")) {
      bad('SESSION-PROBE', '共享会话只能用同源受保护 HEAD 的当代 200 响应确认');
    }
    if (!seed.includes('method: http.RequestMethod.GET,') || !seed.includes('maxRedirects: 0') ||
      !seed.includes('usingCache: false') || !seed.includes('expectDataType: http.HttpDataType.STRING') ||
      !seed.includes('connectTimeout: LITE_AUTH_TIMEOUT_MS,') || !seed.includes('readTimeout: LITE_AUTH_TIMEOUT_MS,') ||
      !seed.includes('options.maxLimit = LITE_AUTH_BODY_LIMIT;')) {
      bad('PROTOCOL', '换取请求必须 GET / 不吃缓存 / STRING / 0 重定向 / 限时 / 限体');
    }
    if (!seed.includes("const header: Record<string, string> = { 'accept': 'text/html' };") ||
      !seed.includes("header['cookie'] = stored;")) {
      bad('PROTOCOL', '换取请求头必须固定 accept 并在有同源 cookie 时附带 Cookie 头');
    }
    const preReadAt = seed.indexOf('await webview.WebCookieManager.fetchCookie(cookieUrl)');
    if (preReadAt < 0 || requestAt < 0 || preReadAt > requestAt) {
      bad('PROTOCOL', '既有同源 cookie 预读必须用异步 fetchCookie（且位于原生 http 请求之前），不得在 UI 线程做同步 cookie 读取');
    }
    if (!seed.includes('status = response.responseCode as number;') || !seed.includes('if (status !== 303)')) {
      bad('PROTOCOL', '必须读取 response.responseCode 并仅接受 303');
    }
    if (!seed.includes('desktopSettingsLiteSessionCookie(response.header, cookies, cookieUrl)')) {
      bad('READY-PATH', '303 后必须经 desktopSettingsLiteSessionCookie 校验唯一 Set-Cookie');
    }
    if (!seed.includes('webview.WebCookieManager.configCookieSync(cookieUrl, cookie, false, true)') ||
      !seed.includes("outcome = typeof stored === 'string' && stored.indexOf('dsh-auth-') >= 0 ? 'ready' : 'verify';") ||
      !seed.includes("this.finishLiteSettingsAuth(serial, revision, liteTarget, outcome === 'ready', outcome);")) {
      bad('READY-PATH', 'ready 路径必须 configCookieSync → fetchCookieSync 回读含 dsh-auth- → finish(true)');
    }
  }
  if (!start || !start.includes('desktopSettingsLiteAuthExchangeUrl(this.launchUrl, liteTarget)') ||
    !start.includes('desktopSettingsLiteAuthCookieUrl(this.launchUrl, liteTarget)')) {
    bad('PROTOCOL', 'startLiteSettingsAuth 必须经 helper 计算同源根换取地址与 cookie URL');
  }

  // ── loadSurface：pending 早退 + auth 失败回退顺序仍在 loadUrl 之前 ──
  if (!load) {
    bad('FALLBACK', '无法提取 loadSurface');
  } else {
    const pendingAt = load.indexOf('if (this.liteSettingsAttempt && this.liteAuthPending === true) { return; }');
    const failureRe = /if \(this\.liteSettingsAttempt && typeof this\.liteAuthFailure === 'string' && this\.liteAuthFailure\.length > 0\) \{\s*\n\s*this\.tryLiteSettingsFallback\('auth-' \+ this\.liteAuthFailure\);\s*\n\s*return;\s*\n\s*\}/;
    const failureAt = load.search(failureRe);
    const loadUrlAt = load.indexOf('this.controller.loadUrl(this.shellUrl);');
    if (pendingAt < 0) bad('FALLBACK', 'loadSurface 缺 pending 早退（会在预置在途时 loadUrl → 401）');
    if (failureAt < 0) bad('FALLBACK', 'loadSurface 缺 auth-<reason> 失败回退分支');
    if (!(pendingAt >= 0 && failureAt > pendingAt && loadUrlAt > failureAt)) {
      bad('FALLBACK', 'loadSurface 必须先判 pending / auth 失败，再 loadUrl');
    }
  }

  // ── REDACT：认证区域日志/诊断不得携带敏感变量；noteLiteAuth 只收净化枚举 ──
  const authStart = s.indexOf('private startLiteSettingsAuth(');
  const authEnd = s.indexOf('private confirmLiteSettingsReady(');
  const authRegion = authStart >= 0 && authEnd > authStart ? s.slice(authStart, authEnd) : '';
  if (!authRegion) bad('REDACT', '无法提取认证链路区域');
  for (const call of authRegion.match(/hilog\.[a-z]+\([^;]*\)/g) || []) {
    if (/launchUrl|exchangeUrl|cookieUrl|response|header|stored|token|COOKIE|[?&]token/i.test(call)) {
      bad('REDACT', `认证日志疑似携带敏感变量：${call.slice(0, 100)}`);
    }
  }
  if (authRegion.includes('compatShadowLoadDiag')) {
    bad('REDACT', '认证链路不得把任何信息送进 compatShadowLoadDiag');
  }
  if (/\bconsole\s*\./.test(authRegion)) bad('REDACT', '认证链路不得使用 console');
  if (/\?token=/.test(start + seed + finish + onDeadline + onError)) {
    bad('REDACT', 'Surface 不得自行拼接 ?token=（token 只能由 helper 生成的根换取地址携带）');
  }
  for (const call of authRegion.match(/this\.noteLiteAuth\([^;]*?\);/g) || []) {
    const first = /this\.noteLiteAuth\(\s*'([^']*)'/.exec(call);
    if (first && !AUTH_STAGE_ALLOW.has(first[1])) {
      bad('REDACT', `noteLiteAuth 阶段枚举不在白名单：${first[1]}`);
    }
    const argsText = call.replace(/this\.noteLiteAuth\(/, '').replace(/\);$/, '').replace(/'[^']*'/g, '');
    if (/\$\{|\+/.test(argsText) ||
      /launchUrl|exchangeUrl|cookieUrl|\burl\b|token|cookie|header|response/i.test(argsText)) {
      bad('REDACT', `noteLiteAuth 参数疑似动态/敏感：${call.slice(0, 96)}`);
    }
  }
  if (!note || !note.includes("hilog.info(0x0D5A, 'DshLiteAuth'") ||
    !note.includes('desktopSettingsLiteReason(outcome)') ||
    !note.includes('status >= 100 && status <= 999') || !note.includes('this.revision')) {
    bad('STAGE-LOG', 'noteLiteAuth 必须保持：DshLiteAuth 标签 + 枚举净化 + 状态码范围 + revision');
  }

  // ── SINGLE-REQUEST：认证链只保留一个原生 http 请求，不加轮询 / 第二 Web / 直接导航 ──
  if ((s.match(/http\.createHttp\(\)/g) || []).length !== 1) {
    bad('SINGLE-REQUEST', '认证链只允许一处 http.createHttp()');
  }
  if (/\bsetInterval\b|\.loadUrl\(|WebviewController/.test(authRegion)) {
    bad('SINGLE-REQUEST', '认证区域不得新增轮询 / 第二 Web / 直接 loadUrl');
  }
  return v;
}

async function runAll(src = loadSources()) {
  return { violations: staticChecks(src) };
}

// Execute the actual ArkTS branch with a synthetic NetStack and cookie jar.
async function testSessionTransport({ helper, surface }) {
  const source = helper.replace(/^\s*import[^;]*;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
  const seed = methodSource(stripComments(surface), 'private async seedLiteSettingsAuth(');
  const js = stripTypeScriptTypes(source + '\n(class Surface { ' + seed + ' })');
  const root = 'http://127.0.0.1:19080/';
  const pair = 'dsh-auth-' + 'A'.repeat(43) + '=v1.fixture.signature';
  const cookie = pair + '; Max-Age=3600; Path=/; HttpOnly; SameSite=Strict';
  for (const [mode, code, expected] of [
    ['shared', 200, 'ready'], ['shared', 401, 'verify'], ['direct', 303, 'ready'],
    ['intercept', 303, 'ready'], ['intercept', 302, 'exchange'], ['missing', 303, 'network'],
    ['stale', 303, undefined], ['invalid', 303, 'cookie'],
  ]) {
    let current = true, destroyed = false, written, outcome, interceptor, follow;
    const requests = [];
    const request = {
      destroy() { destroyed = true; },
      async request(url, options) {
        requests.push([url, options.method, options.maxRedirects]);
        const reply = { responseCode: code, header: { 'set-cookie': mode === 'invalid' ? 'bad' : cookie } };
        if (mode === 'direct' || mode === 'shared') return reply;
        if (mode !== 'missing') follow = await interceptor.interceptorHandle({}, reply);
        if (mode === 'stale') current = false;
        throw new Error('2300047');
      },
    };
    const Surface = runInNewContext(js, {
      url: { URL: { parseURL: value => new URL(value) } },
      LITE_AUTH_TIMEOUT_MS: 2500, LITE_AUTH_BODY_LIMIT: 4096,
      http: {
        createHttp: () => request, RequestMethod: { GET: 'GET', HEAD: 'HEAD' },
        HttpDataType: { STRING: 1 }, InterceptorType: { REDIRECTION: 1 },
        HttpInterceptorChain: class {
          addChain(items) { interceptor = items[0]; return true; }
          apply(target) { return target === request; }
        },
      },
      webview: { WebCookieManager: {
        isCookieAllowed: () => true, fetchCookie: async () => mode === 'shared' ? pair : '',
        configCookieSync(_url, value) { written = value; }, fetchCookieSync: () => pair,
      } },
    });
    const instance = new Surface();
    instance.liteAuthCurrent = () => current;
    instance.noteLiteAuth = () => {};
    instance.finishLiteSettingsAuth = (_s, _r, _t, _ok, result) => { outcome = result; };
    await instance.seedLiteSettingsAuth(1, 1, root + '?token=fixture', root, root + '__dshm/settings-lite');
    assert.deepEqual(requests, [mode === 'shared' ?
      [root + '__dshm/settings-lite/locale', 'HEAD', 0] : [root + '?token=fixture', 'GET', 0]]);
    assert.equal(outcome, expected, mode);
    if (mode === 'intercept') assert.equal(follow, false);
    assert.equal(written, expected === 'ready' && mode !== 'shared' ? cookie : undefined);
    assert.equal(destroyed, true);
    assert.equal(instance.liteAuthRequest, undefined);
  }
}

async function selfTest() {
  const base = loadSources();
  await testSessionTransport(base);
  const baseViolations = staticChecks(base);
  if (baseViolations.length > 0) {
    console.error('FAIL R59-1 lite auth timeout gate baseline:');
    for (const x of baseViolations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const fails = [];
  const expectStatic = (name, mutated, code) => {
    const codes = new Set(staticChecks(mutated).map((x) => x.code));
    if (!codes.has(code)) fails.push(`${name}: 期望 ${code}，实际 ${[...codes].join(',') || '无'}`);
  };
  const rep = { ...base };
  const repSurface = (from, to) => {
    if (!base.surface.includes(from)) {
      fails.push(`自检变异锚点缺失：${from.slice(0, 60)}`);
      return { ...rep, surface: base.surface };
    }
    return { ...rep, surface: base.surface.replace(from, to) };
  };
  const repHelper = (from, to) => ({ ...rep, helper: base.helper.replace(from, to) });

  // 1) 硬超时被调大（>3s） / 被忽略
  expectStatic('硬超时常量调大', repHelper(
    'export const DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS: number = 2500;',
    'export const DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS: number = 9000;'), 'HARD-TIMEOUT');
  expectStatic('硬超时定时器改用 9000ms', repSurface(
    '}, DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS);', '}, 9000);'), 'HARD-TIMEOUT');
  expectStatic('硬超时定时器未武装', repSurface(
    '    this.liteAuthTimer = setTimeout((): void => {\n      this.liteAuthTimer = -1;\n      this.onLiteSettingsAuthDeadline(serial, revision, liteTarget);\n    }, DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS);\n',
    ''), 'HARD-TIMEOUT');
  expectStatic('硬超时直接 loadSurface 不 fallback', repSurface(
    "    this.finishLiteSettingsAuth(serial, revision, liteTarget, false, 'timeout');",
    '    this.loadSurface();'), 'HARD-TIMEOUT');
  expectStatic('clearLiteAuthDeadline 不 clearTimeout', repSurface(
    '    if (this.liteAuthTimer >= 0) {\n      clearTimeout(this.liteAuthTimer);\n      this.liteAuthTimer = -1;\n    }',
    '    this.liteAuthTimer = -1;'), 'HARD-TIMEOUT');
  expectStatic('restart 提前启动 auth（同步栈阻塞）', repSurface(
    '    const liteTarget: string = this.liteSettingsTarget();\n    if (liteTarget.length > 0) {',
    '    const liteTarget: string = this.liteSettingsTarget();\n    this.startLiteSettingsAuth(this.revision, liteTarget);\n    if (liteTarget.length > 0) {'), 'HARD-TIMEOUT');

  // 2) pending / 资源清理
  expectStatic('liteAuthCurrent 去掉 pending 校验', repSurface(
    'return this.alive && this.liteSettingsAttempt && this.liteAuthPending === true &&\n      serial === this.liteAuthSerial',
    'return this.alive && this.liteSettingsAttempt &&\n      serial === this.liteAuthSerial'), 'PENDING-CLEANUP');
  expectStatic('abort 不销毁请求', repSurface(
    '    const request: http.HttpRequest | undefined = this.liteAuthRequest;\n    this.liteAuthRequest = undefined;\n    if (request !== undefined) {\n      try { request.destroy(); } catch (_) {}\n    }',
    '    const request: http.HttpRequest | undefined = this.liteAuthRequest;'), 'PENDING-CLEANUP');
  expectStatic('finish 不清 pending', repSurface(
    '    this.clearLiteAuthDeadline();\n    this.abortLiteAuthRequest();\n    this.liteAuthPending = false;\n    if (ok) {',
    '    this.clearLiteAuthDeadline();\n    this.abortLiteAuthRequest();\n    if (ok) {'), 'PENDING-CLEANUP');
  expectStatic('restart 不清硬超时/请求', repSurface(
    "    this.liteAuthFailure = '';\n    // R59-1：同时清掉硬超时定时器并取消在途 http 请求，杜绝 pending 永久挂起/资源泄漏。\n    this.clearLiteAuthDeadline();\n    this.abortLiteAuthRequest();",
    "    this.liteAuthFailure = '';"), 'PENDING-CLEANUP');
  expectStatic('超时回调去掉世代校验', repSurface(
    '    if (!this.liteAuthCurrent(serial, revision)) { return; }\n    if (this.liteAuthPending !== true) { return; }\n    this.noteLiteAuth(\'timeout\', 0);',
    '    if (this.liteAuthPending !== true) { return; }\n    this.noteLiteAuth(\'timeout\', 0);'), 'PENDING-CLEANUP');
  expectStatic('aboutToDisappear 不清理', repSurface(
    '    this.clearLiteAuthDeadline();\n    this.abortLiteAuthRequest();\n    this.liteAuthSerial++;\n    this.liteAuthPending = false;\n',
    ''), 'PENDING-CLEANUP');
  expectStatic('seed 不登记请求句柄', repSurface(
    '    const request: http.HttpRequest = http.createHttp();\n    this.liteAuthRequest = request;',
    '    const request: http.HttpRequest = http.createHttp();'), 'PENDING-CLEANUP');

  // 3) 阶段日志 / 脱敏
  expectStatic('缺 start 阶段日志', repSurface("    this.noteLiteAuth('start', 0);\n", ''), 'STAGE-LOG');
  expectStatic('缺 await 阶段日志', repSurface("      this.noteLiteAuth('await', 0);\n", ''), 'STAGE-LOG');
  expectStatic('缺 error 阶段日志', repSurface(
    "      if (this.liteAuthCurrent(serial, revision)) { this.noteLiteAuth('error', status); }\n", ''), 'STAGE-LOG');
  expectStatic('缺 fallback 阶段日志', repSurface("      this.noteLiteAuth('fallback', 0);\n", ''), 'STAGE-LOG');
  expectStatic('认证日志泄漏 launchUrl', repSurface(
    "      stage.length > 0 ? stage : 'unknown', code, this.revision);",
    "      stage.length > 0 ? stage : 'unknown', code, this.revision, this.launchUrl);"), 'REDACT');
  expectStatic('noteLiteAuth 传入动态敏感参数', repSurface(
    "      this.noteLiteAuth('await', 0);", "      this.noteLiteAuth('await', 0); this.noteLiteAuth(options.url, 0);"), 'REDACT');
  expectStatic('认证区域使用 console', repSurface(
    "      this.noteLiteAuth('await', 0);", "      this.noteLiteAuth('await', 0); console.log('x');"), 'REDACT');
  expectStatic('noteLiteAuth 枚举净化丢失', repSurface(
    '    const stage: string = desktopSettingsLiteReason(outcome);',
    '    const stage: string = outcome;'), 'STAGE-LOG');

  // 4) 回退 / 正常 ready / 协议
  expectStatic('finish 失败不回退', repSurface(
    "      this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);\n", ''), 'FALLBACK');
  expectStatic('loadSurface 去掉 auth 失败分支', repSurface(
    "    if (this.liteSettingsAttempt && typeof this.liteAuthFailure === 'string' && this.liteAuthFailure.length > 0) {\n      this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);\n      return;\n    }\n",
    ''), 'FALLBACK');
  expectStatic('ready 后不重入 loadSurface', repSurface(
    '      if (!this.liteSettingsDeferred) { this.loadSurface(); }',
    '      if (!this.liteSettingsDeferred) { }'), 'READY-PATH');
  expectStatic('拦截器跟随重定向', repSurface(
    '            return false;\n          }\n        };\n        const chain = new http.HttpInterceptorChain();',
    '            return true;\n          }\n        };\n        const chain = new http.HttpInterceptorChain();'), 'REDIRECT');
  expectStatic('共享会话接受 401', repSurface(
    "outcome = status === 200 ? 'ready' : 'verify';", "outcome = 'ready';"), 'SESSION-PROBE');
  expectStatic('共享会话探测偏离受保护路由', repSurface(
    'desktopSettingsLocaleRouteUrl(cookieUrl)', 'cookieUrl'), 'SESSION-PROBE');
  expectStatic('303 校验丢失', repSurface('if (status !== 303) {', 'if (status === 0) {'), 'PROTOCOL');
  expectStatic('允许跟随重定向', repSurface(
    '        usingCache: false,\n        maxRedirects: 0', '        usingCache: false,\n        maxRedirects: 5'), 'PROTOCOL');
  expectStatic('未读取 responseCode', repSurface(
    'status = response.responseCode as number;', 'status = 0;'), 'PROTOCOL');
  expectStatic('cookie 预读改回同步 fetchCookieSync', repSurface(
    'await webview.WebCookieManager.fetchCookie(cookieUrl)',
    'webview.WebCookieManager.fetchCookieSync(cookieUrl, false)'), 'PROTOCOL');
  expectStatic('未回读校验 cookie', repSurface(
    "outcome = typeof stored === 'string' && stored.indexOf('dsh-auth-') >= 0 ? 'ready' : 'verify';",
    "outcome = 'ready';"), 'READY-PATH');

  // 5) 仅一处 http 请求
  expectStatic('新增第二个 http 请求', repSurface(
    '    const request: http.HttpRequest = http.createHttp();',
    '    const extra: http.HttpRequest = http.createHttp();\n    const request: http.HttpRequest = http.createHttp();'), 'SINGLE-REQUEST');

  if (fails.length > 0) {
    console.error('FAIL R59-1 lite auth timeout gate self-test:');
    for (const f of fails) console.error(` - ${f}`);
    process.exit(1);
  }
  console.log('PASS R59-1 lite auth timeout gate self-test：硬超时/超时不直接导航/pending 与世代清理/阶段日志/脱敏/回退/ready 路径/协议/单请求 全部变异被拦下');
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R59-1 lite auth timeout gate：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  console.log('PASS R59-1 lite auth timeout gate：2500ms 硬超时 + 异步投递 + pending/请求清理 + 阶段日志脱敏 + auth-* 回退 + ready 路径 全部锁定');
}