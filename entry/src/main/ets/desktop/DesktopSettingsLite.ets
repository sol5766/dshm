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
