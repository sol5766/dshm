/**
 * R51-4：设置常驻 C（R35 嵌入宿主）的轻量设置专用入口地址与回退原因工具。
 *
 * 背景：设置 C 默认加载完整 WebUI（~119 entries / 15.62 MB raw）；宿主插件
 * `@deepseek-ai/dshm-settings-lite` 在相同 origin 注册 `/__dshm/settings-lite`，
 * 用裁剪后的设置子图（18 包种子闭包 + 第三方 client + 极小宿主工厂）渲染同样的设置桥。
 *
 * 约束：
 *   · 特征开关 `DESKTOP_SETTINGS_LITE_ENABLED` 默认 **true**（R52-5 真机验证通过后默认启用
 *     lite）；关闭时所有入口函数返回空串，`DesktopNativePluginSurface` / `SettingsPane`
 *     行为回退到原完整页（R50 等价）；
 *   · 只接受与 `launchUrl` 同源、无内嵌凭据、路径严格等于 `/__dshm/settings-lite` 的
 *     http(s) 地址；其它一律返回空串（回退原地址）；
 *   · lite 地址不带 token / query，认证依赖同源会话 cookie（webserver auth=required），
 *     因此登录态与完整页共享同一 `shareOriginalWebStorage` 存储配置；
 *   · 回退原因只保留小写 ASCII 字母/数字/`-`/`_`/`:`（≤64 字符），供日志与诊断，
 *     绝不携带 URL、路径或页面正文。
 */
import { url } from '@kit.ArkTS';

/** 轻量设置专用入口特征开关：默认 true（R52-5 真机通过默认启用 lite；关闭即回退原完整页）。 */
export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;
/** 宿主插件注册的同源路由（`dshm-settings-lite/lib/index.js` 的 LITE_ROUTE）。 */
export const DESKTOP_SETTINGS_LITE_ROUTE: string = '/__dshm/settings-lite';
/**
 * R55-1：宿主插件注册的同源只读语言目录路由（`dshm-settings-lite/lib/index.js` 的 LOCALE_ROUTE）。
 * 通用页语言行用原生 HTTP 读它，不再另起第二份全量 WebUI；失败时回退 `DesktopLocaleProvider`。
 */
export const DESKTOP_SETTINGS_LOCALE_ROUTE: string = '/__dshm/settings-lite/locale';
/**
 * lite 首屏就绪期限（毫秒）：超时即按回退原因 `timeout` 重新加载原设置地址。
 * 取 8000 保守值：远低于设置面原导航期限 15000，又给冷启（ArkWeb 壳 + ~5MB 脚本）
 * 留出余量，避免 lite 本可成功却被过短期限误判回退。
 */
export const DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;

/** 特征开关读取点（单一判断点，便于后续改配置源）。 */
export function desktopSettingsLiteEnabled(): boolean {
  return DESKTOP_SETTINGS_LITE_ENABLED === true;
}

/** 只接受不带凭据的 http(s) origin；其余返回空串。 */
function desktopSettingsLiteOrigin(raw: string): string {
  const value: string = raw.trim();
  if (value.length === 0 || value.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    const origin: string = parsed.origin;
    return origin.length === 0 || origin === 'null' ? '' : origin;
  } catch (_) {
    return '';
  }
}

/**
 * 由设置宿主启动地址推导 lite 入口地址（同源 + 固定路径，不带 token）。
 * 特征开关关闭 / 地址非法 / 非 http(s) / 带凭据时返回空串。
 */
export function desktopSettingsLiteUrl(launchUrl: string): string {
  if (!desktopSettingsLiteEnabled()) {
    return '';
  }
  const origin: string = desktopSettingsLiteOrigin(launchUrl);
  if (origin.length === 0) {
    return '';
  }
  const candidate: string = origin + DESKTOP_SETTINGS_LITE_ROUTE;
  if (desktopSettingsLiteOrigin(candidate) !== origin) {
    return '';
  }
  return candidate;
}

/**
 * R55-1：由设置宿主启动地址推导只读语言目录路由地址（同源 + 固定路径，不带 token / query）。
 * lite 特征开关关闭 / 地址非法 / 非 http(s) / 带凭据 / 校验不同源时返回空串（回退既有 Provider）。
 */
export function desktopSettingsLocaleRouteUrl(launchUrl: string): string {
  if (!desktopSettingsLiteEnabled()) {
    return '';
  }
  const origin: string = desktopSettingsLiteOrigin(launchUrl);
  if (origin.length === 0) {
    return '';
  }
  const candidate: string = origin + DESKTOP_SETTINGS_LOCALE_ROUTE;
  if (desktopSettingsLiteOrigin(candidate) !== origin) {
    return '';
  }
  return candidate;
}

/** 校验只读语言目录路由地址（同源 http(s)、无凭据、无 query/hash、固定路径）；返回规范化地址或空串。 */
export function desktopSettingsLocaleRouteTarget(routeUrl: string): string {
  const candidate: string = routeUrl.trim();
  if (candidate.length === 0 || candidate.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    if (parsed.pathname !== DESKTOP_SETTINGS_LOCALE_ROUTE || parsed.search.length > 0 || parsed.hash.length > 0) {
      return '';
    }
    const origin: string = parsed.origin;
    if (origin.length === 0 || origin === 'null') {
      return '';
    }
    if (desktopSettingsLiteOrigin(origin + DESKTOP_SETTINGS_LOCALE_ROUTE) !== origin) {
      return '';
    }
    return origin + DESKTOP_SETTINGS_LOCALE_ROUTE;
  } catch (_) {
    return '';
  }
}

/**
 * 校验 `liteUrl` 确实可作为 `launchUrl` 的同源 lite 入口；返回可加载的规范化地址，
 * 任一条件不符返回空串（调用方回退原地址，不报错、不重试）。
 */
export function desktopSettingsLiteTarget(liteUrl: string, launchUrl: string): string {
  const hostOrigin: string = desktopSettingsLiteOrigin(launchUrl);
  if (hostOrigin.length === 0) {
    return '';
  }
  const candidate: string = liteUrl.trim();
  if (candidate.length === 0 || candidate.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    if (parsed.origin !== hostOrigin) {
      return '';
    }
    if (parsed.pathname !== DESKTOP_SETTINGS_LITE_ROUTE) {
      return '';
    }
    return hostOrigin + DESKTOP_SETTINGS_LITE_ROUTE;
  } catch (_) {
    return '';
  }
}

/** 回退原因净化：只留小写 ASCII 字母/数字/`-`/`_`/`:`，≤64 字符；空值收敛为 `unknown`。 */
export function desktopSettingsLiteReason(raw: string): string {
  const value: string = raw.trim().toLowerCase();
  let out: string = '';
  for (let i = 0; i < value.length && out.length < 64; i++) {
    const code: number = value.charCodeAt(i);
    const ok: boolean = (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39) ||
      code === 0x2d || code === 0x5f || code === 0x3a;
    if (ok) {
      out += value.charAt(i);
    }
  }
  return out.length > 0 ? out : 'unknown';
}

// ───────────────────────── R56-4：lite 首开时序诊断（有界 / 脱敏） ─────────────────────────

/** R56-4：lite 首开时序诊断预算（单组件最多 48 行；只含阶段 / 相对毫秒 / 差值 / 枚举 / 计数）。 */
export const DESKTOP_SETTINGS_LITE_TIMING_BUDGET: number = 48;
/** R56-4：lite 时序单行字符上限（阶段 + t/d + 枚举/计数）。 */
export const DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS: number = 200;

/** R56-4：毫秒归一（非有限值 / 负数归 0，上限 999999，四舍五入为整数）。 */
export function desktopSettingsLiteTimingMs(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded: number = Math.round(value);
  return rounded > 999999 ? 999999 : rounded;
}

/** R56-4：阶段名净化（只留小写 ASCII 字母/数字/`.`/`-`/`_`/`:`，≤24；空值收敛 `unknown`）。 */
export function desktopSettingsLiteTimingStage(raw: string): string {
  const value: string = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  let out: string = '';
  for (let i = 0; i < value.length && out.length < 24; i++) {
    const code: number = value.charCodeAt(i);
    const ok: boolean = (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39) ||
      code === 0x2e || code === 0x2d || code === 0x5f || code === 0x3a;
    if (ok) {
      out += value.charAt(i);
    }
  }
  return out.length > 0 ? out : 'unknown';
}

/**
 * R56-4：lite 首开时序诊断行（不含 `surface.lite.` 前缀）：
 * `<stage> t=<offsetMs> d=<deltaMs> <fields>`。
 * 脱敏：阶段名只保留小写 ASCII 字母/数字/`=` `.` `-` `_` `:`（其它字符丢弃）；
 * 字段只保留小写 ASCII 字母、数字、空格与 `=` `.` `_` `-` `:`，其它字符一律替换 `_`；
 * 字段最多 110 字符、整行最多 `DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS` 字符；
 * 调用方只传内部阶段名、数字/布尔枚举与计数，绝不传 URL / 路径 / 页面文案 / token。
 */
export function desktopSettingsLiteTimingLine(stage: string, offsetMs: number, deltaMs: number,
  fields: string): string {
  const stageTag: string = desktopSettingsLiteTimingStage(stage);
  const input: string = typeof fields === 'string' ? fields : '';
  let clean: string = '';
  for (let i = 0; i < input.length && clean.length < 110; i++) {
    const ch: string = input.charAt(i);
    const code: number = input.charCodeAt(i);
    const ok: boolean = (code >= 0x30 && code <= 0x39) || (code >= 0x61 && code <= 0x7a) ||
      ch === ' ' || ch === '=' || ch === '.' || ch === '_' || ch === '-' || ch === ':';
    clean += ok ? ch : '_';
  }
  const head: string = stageTag + ' t=' + desktopSettingsLiteTimingMs(offsetMs) +
    ' d=' + desktopSettingsLiteTimingMs(deltaMs);
  const line: string = clean.length > 0 ? head + ' ' + clean : head;
  return line.length > DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS ?
    line.slice(0, DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS) : line;
}

// ───────────────────────── R58-1：lite 会话 cookie 预置（原生 token 换取） ─────────────────────────
//
// 核实宿主认证链路（dsh-host-authentication-token / dsh-host-webserver）：
//   · `GET /?token=<launchToken>` 只允许根路径，303 + Set-Cookie（host-only、Path=/、HttpOnly、
//     SameSite=Strict）；这是唯一会用 token 换取会话 cookie 的入口；
//   · `/__dshm/settings-lite` 路由 `auth: 'required'`，webserver/authorize 只验 Cookie，
//     不读 query token（token 拼在 lite 路由上既不能认证，还会被 token 钩子直接 401）。
// 因此 lite 地址保持「同源 + 固定路径、不带 token / query」，由原生在同源根路径用 launch token
// 换取会话 cookie，再经 WebCookieManager 写入 ArkWeb 共享存储（值绝不进日志 / URL）。

/**
 * R58-1：launch token 形状（宿主为 32 字节 base64url；只接受 URL 安全字符，16–256 字符）。
 */
/**
 * R59-1：lite 会话 cookie 预置硬超时（毫秒）。
 * 无论原生 `http.request` 是否返回（302/303 异常、连接挂起、协程不回调），到时必须作废本轮预置
 * 并回退原完整 `launchUrl`；取 2500 与连接/读取上限一致，明显短于 lite 8s 首屏期限。
 */
export const DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS: number = 2500;

function desktopSettingsLiteTokenShape(value: string): boolean {
  if (value.length < 16 || value.length > 256) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    const ok: boolean = (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) || code === 0x2d || code === 0x5f;
    if (!ok) {
      return false;
    }
  }
  return true;
}

/** R58-1：lite 目标同源约束（先过既有 desktopSettingsLiteTarget）；返回 origin 或空串。 */
function desktopSettingsLiteAuthOrigin(launchUrl: string, liteTarget: string): string {
  if (!desktopSettingsLiteEnabled()) {
    return '';
  }
  const normalized: string = desktopSettingsLiteTarget(liteTarget, launchUrl);
  if (normalized.length === 0 || liteTarget.trim() !== normalized) {
    return '';
  }
  const origin: string = desktopSettingsLiteOrigin(launchUrl);
  if (origin.length === 0 || desktopSettingsLiteOrigin(liteTarget.trim()) !== origin) {
    return '';
  }
  return origin;
}

/**
 * R58-1：提取 launchUrl 里唯一的 launch token（http(s)、无内嵌凭据、根路径、单 `token` 参数、形状合法）。
 * 返回值只能用于同源根路径的原生换取；绝不拼进 lite 地址或写入日志。
 */
export function desktopSettingsLiteLaunchToken(launchUrl: string): string {
  const raw: string = launchUrl.trim();
  if (raw.length === 0 || raw.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    if (parsed.pathname !== '/') {
      return '';
    }
    const tokens: string[] = parsed.searchParams.getAll('token');
    if (tokens.length !== 1 || !desktopSettingsLiteTokenShape(tokens[0])) {
      return '';
    }
    return tokens[0];
  } catch (_) {
    return '';
  }
}

/**
 * R58-1：原生 token 换取地址（仅同源根路径 `GET /?token=`）；无 token / 非同源 / 形状非法返回空串
 * （调用方不得启动 lite，必须回退带 token 的原完整页）。
 */
export function desktopSettingsLiteAuthExchangeUrl(launchUrl: string, liteTarget: string): string {
  const origin: string = desktopSettingsLiteAuthOrigin(launchUrl, liteTarget);
  if (origin.length === 0) {
    return '';
  }
  const token: string = desktopSettingsLiteLaunchToken(launchUrl);
  if (token.length === 0) {
    return '';
  }
  return origin + '/?token=' + token;
}

/** R58-1：ArkWeb 会话 cookie 读写使用的同源根 URL（`origin + '/'`）；非同源 / 非法地址返回空串。 */
export function desktopSettingsLiteAuthCookieUrl(launchUrl: string, liteTarget: string): string {
  const origin: string = desktopSettingsLiteAuthOrigin(launchUrl, liteTarget);
  return origin.length === 0 ? '' : origin + '/';
}

/** R58-1：单条 Set-Cookie 形状校验（仅宿主生成的 dsh-auth-* 会话 cookie）；返回 plain/secure/空串。 */
function desktopSettingsLiteCookieShape(value: string): string {
  const parts: string[] = value.split(';');
  if (parts.length < 4) {
    return '';
  }
  const pair: string = parts[0].trim();
  const eq: number = pair.indexOf('=');
  if (eq <= 0 || eq === pair.length - 1) {
    return '';
  }
  const name: string = pair.substring(0, eq);
  const payload: string = pair.substring(eq + 1);
  if (name.length !== 52 || !name.startsWith('dsh-auth-')) {
    return '';
  }
  for (let i = 9; i < name.length; i++) {
    const code: number = name.charCodeAt(i);
    const ok: boolean = (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) || code === 0x2d || code === 0x5f;
    if (!ok) {
      return '';
    }
  }
  if (payload.length === 0 || payload.length > 2048) {
    return '';
  }
  for (let i = 0; i < payload.length; i++) {
    const code: number = payload.charCodeAt(i);
    const ok: boolean = (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) || code === 0x2e || code === 0x2d || code === 0x5f;
    if (!ok) {
      return '';
    }
  }
  let pathOk: boolean = false;
  let httpOnly: boolean = false;
  let sameSite: boolean = false;
  let maxAge: boolean = false;
  let secure: boolean = false;
  for (let i = 1; i < parts.length; i++) {
    const attr: string = parts[i].trim();
    if (attr.length === 0) {
      return '';
    }
    const lower: string = attr.toLowerCase();
    if (lower === 'httponly') {
      httpOnly = true;
    } else if (lower === 'path=/') {
      pathOk = true;
    } else if (lower === 'samesite=strict') {
      sameSite = true;
    } else if (lower === 'secure') {
      secure = true;
    } else if (lower.startsWith('domain=')) {
      return '';
    } else if (lower.startsWith('max-age=')) {
      const secs: number = Number(attr.substring(8));
      if (!Number.isSafeInteger(secs) || secs <= 0) {
        return '';
      }
      maxAge = true;
    } else if (lower.startsWith('expires=')) {
      // 宿主会话 cookie 的过期时间；形状由 host 生成，这里只放行。
    } else {
      return '';
    }
  }
  if (!pathOk || !httpOnly || !sameSite || !maxAge) {
    return '';
  }
  return secure ? 'secure' : 'plain';
}

/**
 * R58-1：从原生 HTTP 响应头提取并校验唯一宿主会话 Set-Cookie；返回可交给 WebCookieManager 的
 * `Set-Cookie` 字符串或空串（缺失 / 多条 / 属性不符 / 含控制字符一律拒绝）。
 * @param header HttpResponse.header（键名大小写不敏感，值兼容 string / string[]）。
 * @param cookies HttpResponse.cookies 兜底（仅当 header 无 set-cookie 时使用）。
 * @param cookieUrl 同源根 URL（`origin + '/'`）。
 */
export function desktopSettingsLiteSessionCookie(header: Object | undefined, cookies: string,
  cookieUrl: string): string {
  const rawUrl: string = typeof cookieUrl === 'string' ? cookieUrl.trim() : '';
  if (rawUrl.length === 0 || rawUrl.length > 4096) {
    return '';
  }
  let root: string = '';
  try {
    const parsed = url.URL.parseURL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password || parsed.pathname !== '/' ||
      parsed.search.length > 0 || parsed.hash.length > 0) {
      return '';
    }
    const origin: string = parsed.origin;
    if (origin.length === 0 || origin === 'null') {
      return '';
    }
    root = origin + '/';
  } catch (_) {
    return '';
  }
  const raw: string[] = [];
  if (header !== undefined && header !== null && typeof header === 'object') {
    const holder: Record<string, Object> = header as Record<string, Object>;
    const keys: string[] = Object.keys(holder);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() !== 'set-cookie') {
        continue;
      }
      const value: Object = holder[keys[i]];
      if (typeof value === 'string') {
        raw.push(value as string);
      } else if (Array.isArray(value)) {
        const list: Object[] = value as Object[];
        for (let j = 0; j < list.length; j++) {
          if (typeof list[j] === 'string') {
            raw.push(list[j] as string);
          }
        }
      }
    }
  }
  if (raw.length === 0 && typeof cookies === 'string' && cookies.trim().length > 0) {
    const lines: string[] = cookies.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().length > 0) {
        raw.push(lines[i].trim());
      }
    }
  }
  if (raw.length !== 1) {
    return '';
  }
  const candidate: string = raw[0].trim();
  if (candidate.length === 0 || candidate.length > 4096) {
    return '';
  }
  for (let i = 0; i < candidate.length; i++) {
    const code: number = candidate.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
  }
  const mode: string = desktopSettingsLiteCookieShape(candidate);
  if (mode.length === 0) {
    return '';
  }
  if (root.startsWith('http://') && mode === 'secure') {
    return '';
  }
  return candidate;
}

// ───────────────────────── R60-1：槽位复用的受控 lite profile（域槽安全子集） ─────────────────────────
//
// 设置域槽里的模型分区（`settings.models.provider-card` / `settings.models.footer`）由 stock
// `dsh-client-ui-settings-models` 的 `settings.section(id=models)` 承载，不需要与 lite 工厂冲突的
// stock 设置壳（settings-general）。宿主插件按受控 profile 白名单为该路由裁剪子图
// （base 子图 + 贡献者闭包）；未知 / 缺贡献者时宿主回 404，ArkTS 回退原完整页。
// 平台选择只按「槽用途」白名单（不按插件名分支）；新增槽只需在宿主 profile 表与下方白名单同步。

/** 域槽 lite profile 的固定路径与受控 query（与宿主 `DOMAIN_MODELS_ROUTE` 逐字一致）。 */
const DESKTOP_SETTINGS_DOMAIN_LITE_PATH: string = '/__dshm/settings-lite';
const DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '?profile=domain-models';
/** 宿主 `dshm-settings-lite` 的受控 profile 地址：既有 lite 路由 + 单一白名单 query。 */
export const DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE: string =
  DESKTOP_SETTINGS_DOMAIN_LITE_PATH + DESKTOP_SETTINGS_DOMAIN_LITE_QUERY;

/** 槽 id → 受控 lite profile 路由（仅安全槽；未列出的槽一律返回空串走完整页）。 */
const DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES: string[][] = [
  ['settings.models.provider-card', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],
  ['settings.models.footer', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],
];

/** 该域槽可复用的受控 lite profile 路由；特征开关关闭 / 非白名单槽返回空串（完整页）。 */
export function desktopSettingsDomainLiteRoute(domainSlot: string): string {
  if (!desktopSettingsLiteEnabled()) {
    return '';
  }
  for (let i = 0; i < DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES.length; i++) {
    if (DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES[i][0] === domainSlot) {
      return DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES[i][1];
    }
  }
  return '';
}

/**
 * 由域槽宿主启动地址推导受控 lite 地址（同源 + 固定 profile 路径，不带 token / query）。
 * 特征开关关闭 / 非白名单槽 / 地址非法 / 带凭据时返回空串（调用方走完整页）。
 */
export function desktopSettingsDomainLiteUrl(launchUrl: string, domainSlot: string): string {
  if (!desktopSettingsLiteEnabled()) {
    return '';
  }
  const route: string = desktopSettingsDomainLiteRoute(domainSlot);
  if (route.length === 0) {
    return '';
  }
  const origin: string = desktopSettingsLiteOrigin(launchUrl);
  if (origin.length === 0) {
    return '';
  }
  const candidate: string = origin + route;
  if (desktopSettingsLiteOrigin(candidate) !== origin) {
    return '';
  }
  return candidate;
}

/** 校验域槽 lite 地址（同源 http(s)、无凭据、无 query/hash、路径严格等于该槽受控 profile）；不符返回空串。 */
export function desktopSettingsDomainLiteTarget(liteUrl: string, launchUrl: string,
  domainSlot: string): string {
  const route: string = desktopSettingsDomainLiteRoute(domainSlot);
  if (route.length === 0) {
    return '';
  }
  const hostOrigin: string = desktopSettingsLiteOrigin(launchUrl);
  if (hostOrigin.length === 0) {
    return '';
  }
  const candidate: string = liteUrl.trim();
  if (candidate.length === 0 || candidate.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    if (parsed.origin !== hostOrigin) {
      return '';
    }
    if (parsed.pathname !== DESKTOP_SETTINGS_DOMAIN_LITE_PATH
      || parsed.search !== DESKTOP_SETTINGS_DOMAIN_LITE_QUERY || parsed.hash.length > 0) {
      return '';
    }
    return hostOrigin + route;
  } catch (_) {
    return '';
  }
}
