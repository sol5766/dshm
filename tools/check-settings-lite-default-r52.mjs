#!/usr/bin/env node
// R52-5（P0 性能）：lite 设置入口默认启用收口门禁（真机通过后默认 true）。
//
// 锁四块：
//   A. 默认 true 契约（ArkTS）：DesktopSettingsLite.ets 开关默认 true / 严格 === true 读取 /
//      lite 地址由同源 origin + 固定路由派生且受开关门控（显式关即空串回退原页）、同源/无凭据/
//      固定路径/仅 http(s) 约束不放松；SettingsPane 唯一 C 挂载并默认传入 liteSettingsUrl/
//      timeout/回退回调，共享探针/暖池/嵌入 chrome/零第三方/预热锚点保留；Surface 默认首载优先
//      lite，超时/401/404/HTTP/网络/渲染退出/FAILED/协议不兼容回退原 launchUrl（同实例 restart、
//      exhausted 防循环、不建第二控制器）。
//   B. R52-2 真机通过的主机端修复契约：SURFACE_SUPPORT_CLIENT_IDS 精确 5 包（只沿 external 展开，
//      缺任一 → surface-support-missing 404）；handler 用同一 peer 调 webServer.collectIndexInjections(peer)
//      并经 filterLiteIndexInjections 过滤后交 renderLitePage(extraRows) 合并（剔除整图 __DSH_BOOT__/
//      queue/全图 batch preload+script-src，保留 theme/remote-access 等）；DSHM-SETTINGS-LITE-ROUTE/
//      BOOT/FALLBACK 诊断日志走固定枚举且不泄露 principal/请求头/cookie/token/异常/图内容；
//      401/404/405/跨站/no-store/nosniff/no-referrer/精确路由安全边界不回归。
//   C. 运行时 fixture + 真实核心包重放（dist/core/work 最新存在时）：lite 26 包、support=5、
//      所有 require 可解析、Cordis 26/26 激活、surface active；回退到 R51 集合（去 5 提供链）时
//      surface 恰因缺 sidebarRight/sidebarRightTabs 休眠（根因复现）。无核心树时优雅 SKIP。
//   D. `--self-test` 变异回测：默认值改回 false/非严格读取/不返回 lite 地址/去门控/回退链断裂/
//      支持链/collect/日志/安全变异必须全部判红。
//
// Node 22：node tools/check-settings-lite-default-r52.mjs（--self-test 变异回测）
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_DIR = 'hostcore/plugins/dshm-settings-lite';
const PLUGIN_INDEX = `${PLUGIN_DIR}/lib/index.js`;
const HELPER = 'entry/src/main/ets/desktop/DesktopSettingsLite.ets';
const SURFACE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
const PANE = 'entry/src/main/ets/view/SettingsPane.ets';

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

// ── A/B. 静态契约（可被 --self-test 以 overrides 变异）──
export function evaluateStatic(overrides = new Map()) {
  const rd = (f) => (overrides.has(f) ? overrides.get(f) : readDefault(f));
  const helper = rd(HELPER);
  const surface = rd(SURFACE);
  const pane = rd(PANE);
  const idx = rd(PLUGIN_INDEX);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg) => { if (!re.test(src)) bad(code, msg); };

  // ── A1. DesktopSettingsLite.ets：默认 true + 严格读取 + 收紧的地址/回退约束 ──
  need(helper, /export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;/, 'DEF_FLAG_ON',
    '特征开关必须默认 true（R52-5 真机通过后默认启用 lite）');
  if (/DESKTOP_SETTINGS_LITE_ENABLED: boolean = false/.test(helper)) bad('DEF_FLAG_FALSE',
    '特征开关不得回退为默认 false（R52-5 已真机验证默认启用）');
  if ((helper.match(/export const DESKTOP_SETTINGS_LITE_ENABLED\b/g) || []).length !== 1) bad('DEF_FLAG_SINGLE',
    '特征开关声明必须全文件唯一');
  need(helper, /export function desktopSettingsLiteEnabled\(\): boolean \{\s*\n\s*return DESKTOP_SETTINGS_LITE_ENABLED === true;/,
    'DEF_FLAG_STRICT', 'desktopSettingsLiteEnabled 必须严格 === true（单一读取点）');
  need(helper, /export const DESKTOP_SETTINGS_LITE_ROUTE: string = '\/__dshm\/settings-lite';/, 'DEF_ROUTE',
    'helper 路由常量应与插件一致');
  need(helper, /export function desktopSettingsLiteUrl\(launchUrl: string\): string \{\s*\n\s*if \(!desktopSettingsLiteEnabled\(\)\) \{\s*\n\s*return '';/,
    'DEF_URL_GATE', 'desktopSettingsLiteUrl 必须受特征开关门控（显式关闭即空串回退原地址）');
  const urlFn = between(helper, 'export function desktopSettingsLiteUrl(', 'export function desktopSettingsLocaleRouteUrl(');
  need(urlFn, /const candidate: string = origin \+ DESKTOP_SETTINGS_LITE_ROUTE;/, 'DEF_URL_BUILD',
    '默认路径应由同源 origin + 固定 lite 路由派生地址');
  need(urlFn, /if \(desktopSettingsLiteOrigin\(candidate\) !== origin\) \{\s*\n\s*return '';\s*\n\s*\}\s*\n\s*return candidate;/,
    'DEF_URL_RETURN', '默认路径应返回校验后的同源 lite 地址（不带 token/query）');
  need(helper, /parsed\.protocol !== 'http:' && parsed\.protocol !== 'https:'/, 'DEF_PROTO', '只接受 http(s)');
  const targetFn = between(helper, 'export function desktopSettingsLiteTarget(', 'export function desktopSettingsLiteReason(');
  if (!/parsed\.username \|\| parsed\.password/.test(targetFn)) bad('DEF_CREDS', 'desktopSettingsLiteTarget 必须拒绝内嵌凭据 URL');
  if (!/parsed\.origin !== hostOrigin/.test(targetFn)) bad('DEF_ORIGIN', 'desktopSettingsLiteTarget 必须校验同源');
  if (!/parsed\.pathname !== DESKTOP_SETTINGS_LITE_ROUTE/.test(targetFn)) bad('DEF_PATH', 'desktopSettingsLiteTarget 必须校验固定路径');
  need(helper, /export function desktopSettingsLiteReason\(raw: string\): string/, 'DEF_REASON', '缺回退原因净化函数');
  if (!/out\.length < 64/.test(helper)) bad('DEF_REASON_LIMIT', '回退原因应限长 64');

  // ── A2. SettingsPane：单 C 挂载 + 默认传 lite 参数 + 共享探针/暖池/零第三方锚点 ──
  const mountCount = (pane.match(/DesktopNativePluginSurface\(\{/g) || []).length;
  if (mountCount !== 1) bad('DEF_PANE_MOUNT', `SettingsPane 应只有一个 DesktopNativePluginSurface 挂载点，实际 ${mountCount}`);
  need(pane, /liteSettingsUrl: this\.settingsLiteUrl\(\)/, 'DEF_PANE_PROP', 'SettingsPane 默认应传入 liteSettingsUrl');
  need(pane, /liteSettingsTimeoutMs: DESKTOP_SETTINGS_LITE_TIMEOUT_MS/, 'DEF_PANE_TIMEOUT', 'SettingsPane 应传入 lite 超时');
  need(pane, /onLiteSettingsFallback: \(reason: string\): void => \{ this\.recordSettingsLiteFallback\(reason\); \}/,
    'DEF_PANE_CB', 'SettingsPane 应接收 lite 回退原因');
  need(pane, /private settingsLiteUrl\(\): string \{\s*\n\s*return desktopSettingsLiteUrl\(this\.desktopPluginSurfaceUrl\);/,
    'DEF_PANE_URL', 'SettingsPane settingsLiteUrl 应只由 desktopSettingsLiteUrl 派生');
  need(pane, /import \{ DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsLiteReason, desktopSettingsLiteUrl \}\s*\n\s*from '\.\.\/desktop\/DesktopSettingsLite';/,
    'DEF_PANE_IMPORT', 'SettingsPane 应从 ../desktop/DesktopSettingsLite 导入 helper');
  for (const [needle, code] of [
    ['launchUrl: this.desktopPluginSurfaceUrl', 'DEF_PANE_KEEP_LAUNCH'],
    ['shareOriginalWebStorage: true', 'DEF_PANE_KEEP_SHARE_STORAGE'],
    ['presetSection: this.pluginOriginalPresetSection()', 'DEF_PANE_KEEP_PRESET'],
    ['sharedSettingsProbe: true', 'DEF_PANE_KEEP_SHARED_PROBE'],
    ['hiddenPollActive: this.sharedSettingsProbeServing()', 'DEF_PANE_KEEP_HIDDEN_POLL'],
    ['poolParked: this.poolParkedNow()', 'DEF_PANE_KEEP_POOL'],
    ['embeddedSettingsHost: true', 'DEF_PANE_KEEP_EMBEDDED'],
    ['embeddedRecoveryHost: true', 'DEF_PANE_KEEP_RECOVERY'],
    ['reloadToken: this.pluginReloadToken', 'DEF_PANE_KEEP_RELOAD'],
    ['onDomainRegistry:', 'DEF_PANE_KEEP_DOMAIN'],
    ['if (this.pluginCompatible) {', 'DEF_PANE_KEEP_ZERO_THIRD_PARTY_GATE'],
    ['PLUGIN_SURFACE_PREWARM_DELAY_MS', 'DEF_PANE_KEEP_PREWARM'],
  ]) {
    if (!pane.includes(needle)) bad(code, `SettingsPane 既有锚点丢失：${needle}`);
  }
  if (/Web\s*\(/.test(between(pane, 'pluginOriginalSection()', 'pluginInterfaceSection()'))) {
    bad('DEF_PANE_SECOND_WEB', '设置常驻 C 分支不得新增第二个 Web/ArkWeb');
  }

  // ── A3. DesktopNativePluginSurface：默认首载走 lite + 失败回退原 launchUrl ──
  need(surface, /from '\.\/DesktopSettingsLite';/, 'DEF_SURF_IMPORT', 'Surface 应导入 DesktopSettingsLite helper');
  need(surface, /@Prop @Watch\('liteSettingsChanged'\) liteSettingsUrl: string = '';/, 'DEF_SURF_PROP',
    '缺 liteSettingsUrl Prop');
  need(surface, /@Prop liteSettingsTimeoutMs: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;/, 'DEF_SURF_PROP',
    '缺 liteSettingsTimeoutMs Prop');
  need(surface, /onLiteSettingsFallback: \(reason: string\) => void/, 'DEF_SURF_PROP', '缺 onLiteSettingsFallback 回调');
  need(surface, /private liteSettingsAttempt: boolean = false;/, 'DEF_SURF_PROP', '缺 liteSettingsAttempt 状态');
  need(surface, /private liteSettingsExhausted: boolean = false;/, 'DEF_SURF_PROP', '缺 liteSettingsExhausted 防循环状态');
  need(surface, /private liteSettingsTimer: number = -1;/, 'DEF_SURF_PROP', '缺 lite 超时定时器字段');
  need(surface, /if \(this\.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS \|\| !this\.shareOriginalWebStorage\) \{ return ''; \}/,
    'DEF_SURF_MODE', 'lite 仅应在 settings 模式 + shareOriginalWebStorage 下生效');
  need(surface, /if \(this\.liteSettingsExhausted \|\| this\.liteSettingsUrl\.length === 0\) \{ return ''; \}/,
    'DEF_SURF_EXHAUST', 'liteSettingsTarget 应受 exhausted 与空地址门控');
  need(surface, /desktopSettingsLiteTarget\(this\.liteSettingsUrl, this\.launchUrl\)/, 'DEF_SURF_TARGET',
    '应经 helper 做同源/路径校验');
  const restartBody = between(surface, 'private restart(): void {', 'private liteSettingsTarget(): string {');
  need(restartBody, /this\.clearLiteSettingsDeadline\(\);\s*\n\s*this\.liteSettingsAttempt = false;/, 'DEF_SURF_RESTART_RESET',
    'restart 开头应撤销期限与 attempt（保留 exhausted）');
  need(restartBody, /const liteTarget: string = this\.liteSettingsTarget\(\);/, 'DEF_SURF_RESTART_LITE', 'restart 应计算 liteTarget');
  need(restartBody, /if \(liteTarget\.length > 0\) \{\s*\n\s*this\.liteSettingsAttempt = true;\s*\n\s*this\.shellUrl = liteTarget;\s*\n\s*this\.armLiteSettingsDeadline\(this\.revision, liteTarget\);/,
    'DEF_SURF_RESTART_LITE', '默认路径应优先把 liteTarget 设为 shellUrl 并武装期限');
  need(restartBody, /else \{\s*\n\s*this\.shellUrl = target;\s*\n\s*\}/, 'DEF_SURF_RESTART_ORIGINAL',
    'restart 应保留原地址回退分支（去 lite / 回退后走原 launchUrl）');
  need(surface, /this\.tryLiteSettingsFallback\('timeout'\)/, 'DEF_SURF_TIMEOUT', 'lite 超时必须走回退');
  const failHead = between(surface, 'private fail(): void {', 'this.cancelSurfaceHandshake();');
  need(failHead, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('failed'\)\) \{ return; \}/, 'DEF_SURF_FAIL',
    'fail() 顶部必须先尝试 lite 回退');
  need(failHead, /if \(this\.liteSettingsTimer >= 0\) \{ this\.clearLiteSettingsDeadline\(\); \}/, 'DEF_SURF_FAIL',
    'fail() 需清理 lite 期限');
  need(surface, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('network'\)\) \{ return; \}/, 'DEF_SURF_NETWORK',
    'onErrorReceive 主帧需回退 network');
  need(surface, /this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('http-' \+ event\.response\.getResponseCode\(\)\)/,
    'DEF_SURF_HTTP', 'onHttpErrorReceive 需按状态码回退（含 401/404）');
  need(surface, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('render-exit'\)\) \{ return; \}/, 'DEF_SURF_RENDER',
    'onRenderExited 需回退');
  need(surface, /this\.tryLiteSettingsFallback\('protocol-' \+ snapshot\.error\)/, 'DEF_SURF_PROTOCOL',
    '协议不兼容（ready+error）需回退 protocol-*');
  need(surface, /private confirmLiteSettingsReady\(\): void \{/, 'DEF_SURF_CONFIRM', '缺 confirmLiteSettingsReady');
  need(surface, /this\.confirmLiteSettingsReady\(\);/, 'DEF_SURF_CONFIRM', 'consume 就绪时应调用 confirmLiteSettingsReady');
  const fallbackBody = between(surface, 'private tryLiteSettingsFallback(reason: string): boolean {', 'private ');
  need(fallbackBody, /this\.liteSettingsExhausted = true;/, 'DEF_SURF_FB_EXHAUST', '回退必须置 exhausted=true');
  need(fallbackBody, /this\.liteSettingsAttempt = false;/, 'DEF_SURF_FB_ATTEMPT', '回退必须清除 attempt');
  need(fallbackBody, /this\.restart\(\);/, 'DEF_SURF_FB_RESTART', '回退必须同一实例 restart 重新 load');
  need(fallbackBody, /this\.onLiteSettingsFallback\(clean\);/, 'DEF_SURF_FB_CB', '回退必须上报净化后的原因');
  need(fallbackBody, /this\.liteSettingsFallbackLogged = clean;/, 'DEF_SURF_FB_DEDUPE', '回退原因应去重记录');
  if (/new webview\.WebviewController/.test(surface.slice(surface.indexOf('private tryLiteSettingsFallback')))) {
    bad('DEF_SURF_NO_NEW_CTRL', '回退路径不得创建第二个 WebviewController');
  }
  need(surface, /private launchChanged\(\): void \{\s*\n\s*\/\/ R51-4[^\n]*\n\s*this\.liteSettingsExhausted = false;/, 'DEF_SURF_RESET',
    'launchChanged 应复位 exhausted');
  need(surface, /private liteSettingsChanged\(\): void \{\s*\n\s*this\.liteSettingsExhausted = false;/, 'DEF_SURF_RESET',
    'liteSettingsChanged 应复位 exhausted');
  need(surface, /aboutToDisappear\(\): void \{\s*\n(?:\s*this\.clearFileRowForDocumentChange\?\.\(true\);\s*\n)?(?:\s*this\.resetCommandMenuSearchLocal\(\);\s*\n)?\s*this\.cancelSurfaceHandshake\(\);\s*\n\s*this\.clearLiteSettingsDeadline\(\);/,
    'DEF_SURF_RESET', 'aboutToDisappear 应清理 lite 期限');

  // ── B. R52-2 真机通过的主机端修复契约 ──
  const supportBlock = between(idx, 'export const SURFACE_SUPPORT_CLIENT_IDS = Object.freeze([', '])');
  const supportIds = [...supportBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  if (JSON.stringify(supportIds) !== JSON.stringify([...SUPPORT_IDS])) {
    bad('DEF_SUPPORT_IDS', `SURFACE_SUPPORT_CLIENT_IDS 应精确为 5 个提供链包（顺序固定），实际 ${JSON.stringify(supportIds)}`);
  }
  need(idx, /if \(entry === undefined\) return \{ ok: false, reason: 'surface-support-missing' \}/, 'DEF_SUPPORT_GUARD',
    '缺 surface 服务提供者必须拒绝（surface-support-missing）');
  const supportLoop = between(idx, 'for (const id of SURFACE_SUPPORT_CLIENT_IDS) {', 'for (const id of CONFLICT_CLIENT_IDS)');
  if (supportLoop.length === 0) bad('DEF_SUPPORT_LOOP', '缺 SURFACE_SUPPORT_CLIENT_IDS 选择段');
  else {
    if (!/entry\.external/.test(supportLoop)) bad('DEF_SUPPORT_EXTERNAL', 'support 提供链只应沿 entry.external 展开闭包');
    if (/dependenciesOf\(entry\)|entry\.inject/.test(supportLoop)) bad('DEF_SUPPORT_EXTERNAL',
      'support 提供链不得沿包级 inject 边展开（会拉进 ui-conversation/ui-sidebar/ui-workspace）');
    if (!/selected\.add\(id\)/.test(supportLoop)) bad('DEF_SUPPORT_SELECT', 'support 提供者应加入 selected');
  }
  need(idx, /filterLiteIndexInjections\(webServer\.collectIndexInjections\(peer\), fullGraph\)/, 'DEF_COLLECT_PEER',
    '必须用同一 peer 调 webServer.collectIndexInjections(peer) 并过滤');
  need(idx, /collectExtraIndexRows\(webServer, peer, graph\)/, 'DEF_COLLECT_WIRING', 'handler 应把 webServer/peer/完整图交给 collectExtraIndexRows');
  need(idx, /options\.webServer \?\? readWebServer\(ctx\)/, 'DEF_COLLECT_WIRING', 'handler 应解析 webServer（选项或 ctx.get）');
  need(idx, /export function filterLiteIndexInjections\(/, 'DEF_FILTER_EXPORT', '缺 filterLiteIndexInjections 导出');
  need(idx, /row\.kind === 'global' && row\.name === '__DSH_BOOT__'/, 'DEF_FILTER_BOOT', '过滤必须剔除整图 __DSH_BOOT__ 行');
  need(idx, /function isClientModulesQueueRow\(/, 'DEF_FILTER_QUEUE', '过滤必须识别整图 client-modules queue 脚本');
  need(idx, /row\.kind === 'script-preload' \|\| row\.kind === 'script-src'/, 'DEF_FILTER_BATCH', '过滤应同时覆盖 script-preload 与 script-src');
  need(idx, /batchUrls\.has\(row\.src\)/, 'DEF_FILTER_BATCH', '过滤必须剔除命中完整图 batch URL 的 preload/script-src 行');
  need(idx, /renderLitePage\(template, result\.graph, extraRows\)/, 'DEF_RENDER_EXTRA', 'renderLitePage 应接收已过滤的 extraRows');
  need(idx, /export function renderLitePage\(template, liteGraph, extraRows = \[\]\)/, 'DEF_RENDER_SIG',
    'renderLitePage 第三参应为 extraRows');
  need(idx, /DSHM-SETTINGS-LITE-ROUTE registered path=/, 'DEF_LOG_ROUTE', '缺 DSHM-SETTINGS-LITE-ROUTE 诊断日志');
  need(idx, /DSHM-SETTINGS-LITE-BOOT route=ok entries=/, 'DEF_LOG_BOOT', '缺 DSHM-SETTINGS-LITE-BOOT 诊断日志');
  need(idx, /DSHM-SETTINGS-LITE-FALLBACK reason=/, 'DEF_LOG_FALLBACK', '缺 DSHM-SETTINGS-LITE-FALLBACK 诊断日志');
  need(idx, /const SAFE_REASONS = new Set\(/, 'DEF_SAFE_REASONS', '日志原因必须走固定枚举（SAFE_REASONS）');
  need(idx, /'surface-support-missing'/, 'DEF_SAFE_REASONS', 'SAFE_REASONS 应含 surface-support-missing');
  need(idx, /function safeReason\(reason\)/, 'DEF_SAFE_REASONS', '缺 safeReason 净化函数');
  need(idx, /function logLite\(ctx, level, marker\)/, 'DEF_LOGLITE', '缺 logLite 统一日志函数');
  need(idx, /logger\[level\]/, 'DEF_LOGLITE', 'logLite 应桥接 ctx.logger[level]');
  need(idx, /console\.warn\(text\)/, 'DEF_LOGLITE', 'logLite 警告应同时走 console.warn');
  need(idx, /console\.log\(text\)/, 'DEF_LOGLITE', 'logLite 信息应同时走 console.log');
  const logCalls = [...idx.matchAll(/logLite\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0]);
  if (logCalls.length === 0) bad('DEF_LOGLITE', '未找到 logLite 调用');
  for (const call of logCalls) {
    if (/principal|headers|error\b|cookie|token/i.test(call)) bad('DEF_LOG_LEAK', `logLite 调用疑似带敏感字段：${call.slice(0, 80)}`);
  }
  // 安全边界不回归
  need(idx, /path: LITE_ROUTE,\s*\n\s*auth: 'required'/, 'DEF_SEC_AUTH', 'lite 路由必须 auth: required（锚定 LITE_ROUTE，R55-1 新增 locale 路由后不放宽）');
  need(idx, /kind: 'exact'/, 'DEF_SEC_KIND', '路由应为 kind: exact');
  need(idx, /clientModules\.graphFor\(peer\.principal\)/, 'DEF_SEC_GRAPH', '必须现读 clientModules.graphFor(peer.principal)');
  need(idx, /headers\['sec-fetch-site'\]/, 'DEF_SEC_CROSS', '必须保留 sec-fetch-site 跨站校验');
  need(idx, /fetchSite === 'cross-site'/, 'DEF_SEC_CROSS', '跨站 fetch 应被拒绝');
  need(idx, /'Cache-Control': 'no-store'/, 'DEF_SEC_HEADERS', '必须保留 Cache-Control: no-store');
  need(idx, /'X-Content-Type-Options': 'nosniff'/, 'DEF_SEC_HEADERS', '必须保留 nosniff');
  need(idx, /'Referrer-Policy': 'no-referrer'/, 'DEF_SEC_HEADERS', '必须保留 Referrer-Policy: no-referrer');
  need(idx, /Allow: 'GET, HEAD'/, 'DEF_SEC_METHOD', '非 GET/HEAD 应 405 + Allow: GET, HEAD');
  need(idx, /sendText\(res, 401, 'unauthorized'\)/, 'DEF_SEC_401', '未认证 peer 必须回 401 通用文本');
  if (/sendText\([^)]*(?:String\(error|error\.message|stack)/.test(idx)) bad('DEF_SEC_LEAK', '错误响应不得包含异常信息/堆栈');
  // ── C. R60-1 受控域槽 profile 不改变默认 settings lite 契约（只加锁，不放宽） ──
  need(idx, /settings: Object\.freeze\(\{\s*\n\s*id: 'settings',\s*\n\s*route: LITE_ROUTE,\s*\n\s*contributors: Object\.freeze\(\[\]\),\s*\n\s*\}\)/,
    'DEF_R60_DEFAULT_PROFILE', '默认 settings profile 必须保持空贡献者（不把 settings-models 混进默认 lite 图）');
  const r60Reg = between(idx, 'const registerRoutes = () => {', 'return () => {');
  if (!(r60Reg.includes('registerLocaleRoute()') &&
    r60Reg.indexOf('disposers.push(registerRoute())') > r60Reg.indexOf('registerLocaleRoute()'))) {
    bad('DEF_R60_ROUTE_TWO', 'R60 受控 profile 应复用既有 lite 路由，注册顺序仍为 locale → lite（不新增第三条路由）');
  }
  if ((idx.match(/webServer\.register\(/g) ?? []).length !== 2) {
    bad('DEF_R60_ROUTE_TWO', 'host 应恰有 2 条 webServer.register（locale + lite），R60 不得新增路由');
  }
  need(idx, /if \(!Object\.prototype\.hasOwnProperty\.call\(LITE_PROFILES, profile\)\) return undefined/,
    'DEF_R60_PROFILE_REJECT', '未知 / 畸形 profile 必须拒绝（宿主 404 → 原生回退完整页）');
  need(idx, /export function liteProfileFromRequestUrl\(rawUrl\) \{[\s\S]*?if \(path !== LITE_ROUTE\) return '__invalid__'[\s\S]*?\/\^profile=\(\[a-z0-9-\]\{1,64\}\)\$\/\.exec\(query\)/,
    'DEF_R60_QUERY', '受控 profile 只接受既有 lite 路径 + 单一白名单 query（附加参数/token/hash 一律拒绝）');
  need(helper, /export function desktopSettingsDomainLiteRoute\(domainSlot: string\): string \{\s*\n\s*if \(!desktopSettingsLiteEnabled\(\)\) \{\s*\n\s*return '';\s*\n\s*\}/,
    'DEF_R60_DOMAIN_GATE', '域槽受控 lite 选择必须受同一特征开关门控');
  const domainList = between(helper, 'const DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES: string[][] = [', '];');
  if (!domainList.includes("['settings.models.provider-card', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE]") ||
    !domainList.includes("['settings.models.footer', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE]") ||
    (domainList.match(/\['/g) ?? []).length !== 2) {
    bad('DEF_R60_DOMAIN_WHITELIST', '域槽 lite 白名单应恰为 models 两个安全槽（其余走完整页）');
  }
  const domainUrlFn = between(helper, 'export function desktopSettingsDomainLiteUrl(', 'export function desktopSettingsDomainLiteTarget(');
  if (!domainUrlFn.includes('if (!desktopSettingsLiteEnabled())') ||
    !domainUrlFn.includes('const candidate: string = origin + route;') ||
    !domainUrlFn.includes('if (desktopSettingsLiteOrigin(candidate) !== origin)')) {
    bad('DEF_R60_DOMAIN_URL', '域槽 lite 地址必须同源派生并受开关门控');
  }
  if (/new webview\.WebviewController|Web\(\{/.test(helper)) bad('DEF_R60_HELPER_NO_WEB', 'DesktopSettingsLite helper 不得创建 WebView');
  return v;
}

// ── C1. 运行时 fixture ──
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

  // 1) support 提供链闭包：5 包进图、大模块不进图、缺任一 → surface-support-missing
  for (const id of [...REQUIRED_SEED_CLOSURE, ...SUPPORT_IDS, 'deveco-code', '@deepseek-ai/dshm-settings-lite', '@deepseek-ai/dshm-native-plugin-surface', '@deepseek-ai/dshm-cloud-sync']) {
    if (!liteIds.includes(id)) bad(id === 'deveco-code' || id.startsWith('@deepseek-ai/dshm-') ? 'RT_MISS_CLIENT' : 'RT_MISS_SUPPORT', `lite 图缺 ${id}`);
  }
  if (built.stats?.supportCount !== SUPPORT_IDS.length) bad('RT_SUPPORT_STATS', `stats.supportCount 应为 ${SUPPORT_IDS.length}，实际 ${built.stats?.supportCount}`);
  for (const id of BIG_UNRELATED) {
    if (liteIds.includes(id)) bad('RT_BIG_INCLUDED', `lite 图不应包含 ${id}`);
  }
  for (const missingId of SUPPORT_IDS) {
    const res = mod.buildLiteGraph({ ...graph, entries: graph.entries.filter((e) => e.id !== missingId) });
    if (res.ok !== false || res.reason !== 'surface-support-missing') {
      bad('RT_NO_SUPPORT', `缺 ${missingId} 应返回 surface-support-missing，实际 ${JSON.stringify(res.ok ? 'ok' : res.reason)}`);
    }
  }

  // 2) index-inject 过滤：去整图引导行，保留 theme/remote-access/其它插件行
  const extraRows = [
    { kind: 'style', text: ':root{--dshm-theme:dark}' },
    { kind: 'script', placement: 'head', text: mod.LITE_QUEUE_SCRIPT },
    { kind: 'script', placement: 'head', text: '(()=>{\nconst pendingQueue=[]\nwindow.__ModuleLoader__={\n  mode:"queue",\n})()' },
    { kind: 'script-preload', src: 'plugins/??full-combo-a&rev=fullcombo' },
    { kind: 'script-preload', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot' },
    { kind: 'global', name: '__DSH_BOOT__', value: { rev: 'full', entries: new Array(100).fill({}), batches: [] } },
    { kind: 'global', name: '__DSH_REMOTE_ACCESS__', value: { baseline: { mode: 'pair' } } },
    { kind: 'script', placement: 'body', text: 'globalThis.__DSH_BODY_BOOT__ = 1' },
    { kind: 'script-preload', src: 'plugins/??other-plugin/client.js&rev=o1' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??other-plugin/client.js&rev=o1' },
    { kind: 'html', placement: 'head', html: '<!--extra-html-->' },
    { kind: 'unknown-kind' },
    null,
  ];
  const kept = mod.filterLiteIndexInjections(extraRows, graph);
  if (kept.length !== 7) bad('RT_FILTER_COUNT', `过滤后应余 7 行（style/remote/body/other preload/other src/html/unknown），实际 ${kept.length}`);
  if (kept.some((r) => r && r.kind === 'global' && r.name === '__DSH_BOOT__')) bad('RT_FILTER_BOOT', '过滤必须剔除整图 __DSH_BOOT__ 行');
  if (kept.some((r) => r && r.kind === 'script' && (r.text === mod.LITE_QUEUE_SCRIPT || r.text.includes('mode:"queue"')))) bad('RT_FILTER_QUEUE', '过滤必须剔除整图 queue 脚本');
  if (kept.some((r) => r && (r.kind === 'script-preload' || r.kind === 'script-src') && /full-combo-a|fullboot/.test(String(r.src)))) bad('RT_FILTER_BATCH', '过滤必须剔除全图 batch URL 的 preload/script-src');
  if (!kept.some((r) => r && r.kind === 'style')) bad('RT_FILTER_KEEP', '过滤应保留 theme style 行');
  if (!kept.some((r) => r && r.kind === 'global' && r.name === '__DSH_REMOTE_ACCESS__')) bad('RT_FILTER_KEEP', '过滤应保留 remote-access 基线 global 行');
  if (!kept.some((r) => r && r.kind === 'script-src' && r.src.includes('other-plugin'))) bad('RT_FILTER_KEEP', '过滤应保留其它插件自己的 script-src 行');

  // 3) HTML 合并：上游同款标记 + 顺序 + 转义 + 不含全图
  const html = mod.renderLitePage(TEMPLATE, lite, kept);
  if (!html.includes('<base href="/">') || !html.includes('globalThis["__DSHM_SETTINGS_LITE__"] = true')) bad('RT_HTML_BASE', 'HTML 缺 base 或 lite 标记');
  if (!html.includes('<style>:root{--dshm-theme:dark}</style>')) bad('RT_HTML_EXTRA', 'HTML 未合并其它插件 style 行');
  if (!html.includes('globalThis["__DSH_REMOTE_ACCESS__"] = ')) bad('RT_HTML_EXTRA', 'HTML 未合并其它插件 global 行');
  if (!html.includes('globalThis.__DSH_BODY_BOOT__ = 1')) bad('RT_HTML_EXTRA', 'HTML 未合并其它插件 body 行');
  if (!html.includes('<!--extra-html-->')) bad('RT_HTML_EXTRA', 'HTML 未合并其它插件 html 行');
  if (html.includes('full-combo-a') || html.includes('fullboot')) bad('RT_HTML_FULL_LEAK', 'HTML 不应出现完整图 batch URL（preload/bootstrap/queue）');
  if (html.includes('"entries":[{},{},')) bad('RT_HTML_FULL_LEAK', 'HTML 不应含整图 __DSH_BOOT__');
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
  if (parsedBoot === null || parsedBoot.rev !== lite.rev || parsedBoot.entries.length !== lite.entries.length) bad('RT_HTML_BOOT_JSON', '__DSH_BOOT__ 应可解析且等于 lite 图');
  if (html.includes('"id":"@deepseek-ai/dsh-client-ui-conversation"') || html.includes('plugins/??@deepseek-ai/dsh-client-ui-conversation')) bad('RT_HTML_BIG_LEAK', 'HTML 不应含 ui-conversation 的 entry/batch/preload');
  const evilHtml = mod.renderLitePage(TEMPLATE, lite, [{ kind: 'global', name: '__X__', value: '</script><script>alert(1)</script>' }]);
  if (evilHtml.includes('</script><script>alert(1)')) bad('RT_EXTRA_ESCAPE', 'extra global 行未转义 </script>');
  if (!evilHtml.includes('\\u003c/script>')) bad('RT_EXTRA_ESCAPE', 'extra global 行应以 \\u003c 转义 <');

  // 4) handler：同 peer collectIndexInjections + 合并 + 诊断日志 + 安全边界 + 不泄露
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
  const webServer = { seenPeer: undefined, collectIndexInjections(p) { webServer.seenPeer = p; return rowsForHandler; } };
  const ctx = {
    get(name) { return name === 'clientModules' ? okService : undefined; },
    logger: null,
  };
  const run = (reqOver = {}, peerOver = peer, ctxOver = ctx, optOver = {}) => {
    webServer.seenPeer = undefined;
    okService.seenPrincipal = undefined;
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
    if (!body.includes('.dshm-theme-row{color:red}') || !body.includes('globalThis["__DSH_REMOTE_ACCESS__"] = ')) bad('RT_H_EXTRA', '200 响应应合并其它插件 index-inject 行');
    if (body.includes('full-combo-a') || body.includes('fullboot')) bad('RT_H_FULL_LEAK', '200 响应不应含完整图 batch URL');
    if (body.includes('p-1-secret') || body.includes('principal')) bad('RT_H_LEAK_PRINCIPAL', '响应正文不得含 principal');
    if (res.out.headers['Cache-Control'] !== 'no-store' || res.out.headers['X-Content-Type-Options'] !== 'nosniff' || res.out.headers['Referrer-Policy'] !== 'no-referrer') bad('RT_H_HEADERS', '响应头应保留 no-store / nosniff / no-referrer');
    const bootLogs = [...res.logs.info, ...res.logs.console].filter((l) => l.includes('DSHM-SETTINGS-LITE-BOOT'));
    if (bootLogs.length < 2) bad('RT_H_LOG_MARKER', `200 应同时写 ctx.logger.info 与 console.log 的 DSHM-SETTINGS-LITE-BOOT，实际 ${bootLogs.length}`);
    if (!bootLogs.some((l) => /route=ok entries=\d+ batches=\d+ support=5 thirdParty=\d+ extraRows=2 rev=[0-9a-f]+/.test(l))) bad('RT_H_LOG_FIELDS', `BOOT 日志应含 route=ok/support=5/extraRows=2：${bootLogs[0] ?? '无'}`);
    const allLogs = JSON.stringify(res.logs);
    if (allLogs.includes('p-1-secret') || /principal/.test(allLogs)) bad('RT_LOG_LEAK', '日志不得含 principal');
    if (allLogs.includes('full-combo-a') || allLogs.includes('fullboot')) bad('RT_LOG_LEAK', '日志不得含完整图 URL');
  }
  res = run({ method: 'HEAD' });
  if (res.status !== 200 || res.out.body.length !== 0) bad('RT_H_HEAD', 'HEAD 应 200 且无正文');
  res = run({ method: 'POST' });
  if (res.status !== 405 || res.out.headers.Allow !== 'GET, HEAD') bad('RT_H_405', '非 GET/HEAD 应 405 + Allow');
  res = run({ headers: { 'sec-fetch-site': 'cross-site' } });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('DSHM-SETTINGS-LITE-FALLBACK reason=cross-site'))) bad('RT_H_CROSS', '跨站应 404 并记 FALLBACK reason=cross-site');
  res = run({}, null);
  if (res.status !== 401 || !res.logs.warn.some((l) => l.includes('reason=unauthorized'))) bad('RT_H_401', '未认证应 401 并记 reason=unauthorized');
  res = run({}, principal, { get() { return undefined; } });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=no-service'))) bad('RT_H_NOSERVICE', '缺 clientModules 应 404 并记 reason=no-service');
  res = run({}, peer, ctx, { template: '' });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=template-missing'))) bad('RT_H_NOTEMPLATE', '缺模板应 404 并记 reason=template-missing');
  res = run({}, peer, { get(n) { return n === 'clientModules' ? { graphFor() { throw new Error('secret-stack p-1-secret /fake') } } : undefined; }, logger: null });
  if (res.status !== 404 || res.out.body.toString().includes('secret') || JSON.stringify(res.logs).includes('secret')) bad('RT_H_THROW_SAFE', 'graphFor 抛错应 404 且正文/日志不含异常文本');
  res = run({}, peer, ctx, { build: () => ({ ok: false, reason: 'internal secret path p-1-secret' }) });
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=build-failed')) || JSON.stringify(res.logs).includes('secret')) bad('RT_H_REASON_SAFE', '未知 reason 必须净化为 build-failed 且不泄露');
  res = run({}, peer, ctx, { build: () => { throw new Error('boom p-1-secret'); } });
  if (res.out.status !== 404 || res.out.body.toString().includes('boom')) bad('RT_H_BUILD_THROW', 'build 抛错应 404 通用文本');
  const graphNoSupport = { ...graph, entries: graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-ui-sidebar-right') };
  okService.graphFor = () => graphNoSupport;
  res = run();
  if (res.status !== 404 || !res.logs.warn.some((l) => l.includes('reason=surface-support-missing'))) bad('RT_H_SUPPORT_404', '缺 surface 提供者应 404 并记 reason=surface-support-missing');
  okService.graphFor = (p) => { okService.seenPrincipal = p; return graph; };

  // 5) apply：exact /__dshm/settings-lite auth=required + ROUTE 日志 + 闭包携带 webServer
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
            collectIndexInjections(p) { webServer.seenPeer = p; return rowsForHandler; },
          },
          effect(fn) { fn(); },
        });
      },
    };
    mod.apply(fakeCtx);
  });
  if (!registered || registered.kind !== 'exact' || registered.path !== '/__dshm/settings-lite' || registered.auth !== 'required' || typeof registered.handler !== 'function') {
    bad('RT_APPLY_ROUTE', 'apply 应注册 exact /__dshm/settings-lite auth=required');
  }
  if (!registerLogs.logs.info.some((l) => l.includes('DSHM-SETTINGS-LITE-ROUTE registered path=/__dshm/settings-lite'))) bad('RT_APPLY_LOG', 'apply 注册后应记 DSHM-SETTINGS-LITE-ROUTE');
  if (registered) {
    const rr = fakeRes();
    webServer.seenPeer = undefined;
    const handlerLogs = withCapturedLogs(() => {
      registered.handler({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, rr.res, peer);
    });
    const written = rr.out.ended ? rr.out.status : undefined;
    // 仓库插件旁无 dsh-web-frontend/dist/index.html → 404 template-missing；核心包内应 200。
    if (written !== 200 && written !== 404) bad('RT_APPLY_HANDLER', `注册 handler 应写出 200 或模板缺失 404，实际 ${written}`);
    if (written === 404 && ![...handlerLogs.logs.console, ...handlerLogs.logs.warn].some((l) => l.includes('reason=template-missing'))) bad('RT_APPLY_HANDLER_LOG', '模板缺失 handler 应记 FALLBACK reason=template-missing');
  }
  return v;
}

// ── C2. 真实核心包重放（dist/core/work 最新工作树存在时）──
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
  if (built.stats?.supportCount !== SUPPORT_IDS.length) bad('RC_SUPPORT_COUNT', `真实核心 stats.supportCount 应为 ${SUPPORT_IDS.length}，实际 ${built.stats?.supportCount}`);
  for (const id of BIG_UNRELATED) {
    if (liteIds.includes(id)) bad('RC_BIG_INCLUDED', `真实核心 lite 图不应包含 ${id}`);
  }
  const dockkitPkg = pkgs.get('@deepseek-ai/dsh-client-ui-dockkit')?.pkg;
  if (dockkitPkg?.dsh?.client?.immediately !== true) bad('RC_DOCKKIT_IMMEDIATE', '真实核心 ui-dockkit 应为 immediately:true（sidebar-right 运行期 require 依赖 stage-one 预取）');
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
      if (r.includes('${')) continue;
      if (staticIds.has(r) || providedModuleIds.has(r)) continue;
      const stripped = r.endsWith('/client') ? r.slice(0, -'/client'.length) : r;
      if (liteIds.includes(stripped) || providedModuleIds.has(stripped)) continue;
      unresolved.push(`${id} -> ${r}`);
    }
  }
  if (unresolved.length > 0) bad('RC_UNRESOLVED_REQUIRE', `lite 图 require 无法解析：${unresolved.slice(0, 6).join('; ')}`);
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
  if (base.violations.length > 0) {
    console.error('FAIL R52-5 settings-lite default gate baseline violations:');
    for (const x of base.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const ok = [];
  const fail = [];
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
  // 默认 true（ArkTS）变异
  await expectRed('flag-off', ['DEF_FLAG_ON', 'DEF_FLAG_FALSE'], () => withOverride(HELPER, (s) => s.replace('DESKTOP_SETTINGS_LITE_ENABLED: boolean = true', 'DESKTOP_SETTINGS_LITE_ENABLED: boolean = false')));
  await expectRed('flag-not-strict', 'DEF_FLAG_STRICT', () => withOverride(HELPER, (s) => s.replace('return DESKTOP_SETTINGS_LITE_ENABLED === true;', 'return DESKTOP_SETTINGS_LITE_ENABLED !== false;')));
  await expectRed('url-no-gate', 'DEF_URL_GATE', () => withOverride(HELPER, (s) => s.replace("if (!desktopSettingsLiteEnabled()) {\n    return '';\n  }\n  const origin", 'const origin')));
  await expectRed('url-no-return', 'DEF_URL_RETURN', () => withOverride(HELPER, (s) => s.replace("if (desktopSettingsLiteOrigin(candidate) !== origin) {\n    return '';\n  }\n  return candidate;", "if (desktopSettingsLiteOrigin(candidate) !== origin) {\n    return '';\n  }\n  return '';")));
  await expectRed('helper-no-origin', 'DEF_ORIGIN', () => withOverride(HELPER, (s) => s.replace("if (parsed.origin !== hostOrigin) {\n      return '';\n    }", '')));
  await expectRed('helper-creds', 'DEF_CREDS', () => withOverride(HELPER, (s) => s.replaceAll("if (!parsed.hostname || parsed.username || parsed.password) {\n      return '';\n    }", '')));
  await expectRed('helper-no-path', 'DEF_PATH', () => withOverride(HELPER, (s) => s.replace("if (parsed.pathname !== DESKTOP_SETTINGS_LITE_ROUTE) {\n      return '';\n    }", '')));
  await expectRed('pane-no-lite-prop', 'DEF_PANE_PROP', () => withOverride(PANE, (s) => s.replace('liteSettingsUrl: this.settingsLiteUrl(),', '')));
  await expectRed('pane-drop-share-storage', 'DEF_PANE_KEEP_SHARE_STORAGE', () => withOverride(PANE, (s) => s.replace('shareOriginalWebStorage: true,\n        // R51-4', '// R51-4')));
  await expectRed('surface-mode-ungated', 'DEF_SURF_MODE', () => withOverride(SURFACE, (s) => s.replace("if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || !this.shareOriginalWebStorage) { return ''; }", '')));
  await expectRed('surface-no-timeout', 'DEF_SURF_TIMEOUT', () => withOverride(SURFACE, (s) => s.replace("this.tryLiteSettingsFallback('timeout');", '')));
  await expectRed('surface-no-original-fallback', 'DEF_SURF_RESTART_ORIGINAL', () => withOverride(SURFACE, (s) => s.replace('      this.armLiteSettingsDeadline(this.revision, liteTarget);\n    } else {\n      this.shellUrl = target;\n    }', '      this.armLiteSettingsDeadline(this.revision, liteTarget);\n    }')));
  await expectRed('surface-no-fail-intercept', 'DEF_SURF_FAIL', () => withOverride(SURFACE, (s) => s.replace("if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('failed')) { return; }", '')));
  await expectRed('surface-no-http-fallback', 'DEF_SURF_HTTP', () => withOverride(SURFACE, (s) => s.replace("if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('http-' + event.response.getResponseCode())) { return; }", '')));
  await expectRed('surface-no-exhausted', 'DEF_SURF_FB_EXHAUST', () => withOverride(SURFACE, (s) => s.replace('this.liteSettingsExhausted = true;', '')));
  await expectRed('surface-dispose-no-clear', 'DEF_SURF_RESET', () => withOverride(SURFACE, (s) => s.replace('this.resetCommandMenuSearchLocal();\n    this.cancelSurfaceHandshake();\n    this.clearLiteSettingsDeadline();', 'this.resetCommandMenuSearchLocal();\n    this.cancelSurfaceHandshake();')));
  // R52-2 主机端修复（真机通过路径）变异
  await expectRed('support-id-missing', 'DEF_SUPPORT_IDS', () => withOverride(PLUGIN_INDEX, (s) => s.replace("  '@deepseek-ai/dsh-client-ui-responsive',\n])", "  '@deepseek-ai/dsh-client-ui-responsive-removed',\n])")));
  await expectRed('support-guard-dropped', 'DEF_SUPPORT_GUARD', () => withOverride(PLUGIN_INDEX, (s) => s.replace("if (entry === undefined) return { ok: false, reason: 'surface-support-missing' }", 'if (entry === undefined) continue')));
  await expectRed('support-inject-expansion', 'DEF_SUPPORT_EXTERNAL', () => withOverride(PLUGIN_INDEX, (s) => {
    const block = between(s, 'for (const id of SURFACE_SUPPORT_CLIENT_IDS) {', 'for (const id of CONFLICT_CLIENT_IDS)');
    const mutatedBlock = block.replace('if (Array.isArray(entry.external)) {', 'for (const item of dependenciesOf(entry)) { const dep = stripClientSuffix(item); if (rows.has(dep)) visitClosure(dep); } if (false) {');
    return s.replace(block, mutatedBlock);
  }));
  await expectRed('collect-no-peer', 'DEF_COLLECT_PEER', () => withOverride(PLUGIN_INDEX, (s) => s.replace('webServer.collectIndexInjections(peer), fullGraph', 'webServer.collectIndexInjections(undefined), fullGraph')));
  await expectRed('render-no-extra', 'DEF_RENDER_EXTRA', () => withOverride(PLUGIN_INDEX, (s) => s.replace('renderLitePage(template, result.graph, extraRows)', 'renderLitePage(template, result.graph)')));
  await expectRed('filter-boot-dropped', 'DEF_FILTER_BOOT', () => withOverride(PLUGIN_INDEX, (s) => s.replace("if (row.kind === 'global' && row.name === '__DSH_BOOT__') continue", '')));
  await expectRed('log-no-marker', 'DEF_LOG_BOOT', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll('DSHM-SETTINGS-LITE-BOOT', 'BOOT')));
  await expectRed('log-leak-principal', 'DEF_LOG_LEAK', () => withOverride(PLUGIN_INDEX, (s) => s.replace("logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=no-service')", "logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=no-service principal=' + String(peer.principal?.id))")));
  await expectRed('auth-weakened', 'DEF_SEC_AUTH', () => withOverride(PLUGIN_INDEX, (s) => s.replace("path: LITE_ROUTE,\n        auth: 'required'", "path: LITE_ROUTE,\n        auth: 'anonymous'")));
  await expectRed('no-store-dropped', 'DEF_SEC_HEADERS', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll("'Cache-Control': 'no-store'", "'Cache-Control': 'max-age=60'")));
  // R60-1 受控 profile 不改默认 settings lite 契约的变异
  await expectRed('r60-default-profile-gets-contributor', 'DEF_R60_DEFAULT_PROFILE', () => withOverride(PLUGIN_INDEX, (s) => s.replace(
    /contributors: Object\.freeze\(\[\]\),/,
    'contributors: DOMAIN_MODELS_CONTRIBUTOR_IDS,')));
  await expectRed('r60-extra-profile-route', 'DEF_R60_ROUTE_TWO', () => withOverride(PLUGIN_INDEX, (s) => s.replace(
    '      const registerRoutes = () => {',
    "      const registerProfileRoute = () => webServer.register({ kind: 'exact', path: DOMAIN_MODELS_ROUTE, auth: 'required', handler: () => {} })\n      const registerRoutes = () => {").replace(
    '        disposers.push(registerRoute())',
    '        disposers.push(registerProfileRoute())\n        disposers.push(registerRoute())')));
  await expectRed('r60-helper-domain-no-gate', 'DEF_R60_DOMAIN_GATE', () => withOverride(HELPER, (s) => s.replace(
    "export function desktopSettingsDomainLiteRoute(domainSlot: string): string {\n  if (!desktopSettingsLiteEnabled()) {\n    return '';\n  }",
    'export function desktopSettingsDomainLiteRoute(domainSlot: string): string {')));
  await expectRed('r60-helper-domain-whitelist-widened', 'DEF_R60_DOMAIN_WHITELIST', () => withOverride(HELPER, (s) => s.replace(
    "  ['settings.models.footer', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],",
    "  ['settings.models.footer', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],\n  ['settings.header', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],")));
  // 运行时变异
  await expectRed('rt-drop-support-from-graph', 'RT_MISS_SUPPORT', () => withMutation((m) => {
    m.buildLiteGraph = (g) => {
      const r = base.mod.buildLiteGraph(g);
      if (r.ok) r.graph.entries = r.graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-ui-sidebar-right');
      return r;
    };
  }));
  await expectRed('rt-pull-inject-big', 'RT_BIG_INCLUDED', () => withMutation((m) => {
    m.buildLiteGraph = (g) => {
      const r = base.mod.buildLiteGraph(g);
      if (r.ok) r.graph.entries.push({ id: '@deepseek-ai/dsh-client-ui-conversation', url: 'plugins/??ui-conversation/client.js&rev=big', rev: 'big' });
      return r;
    };
  }));
  await expectRed('rt-no-support-guard', 'RT_NO_SUPPORT', () => withMutation((m) => {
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
  await expectRed('rt-handler-no-extra-rows', ['RT_H_EXTRA', 'RT_H_COLLECT_PEER'], () => withMutation((m) => {
    const orig = base.mod.handleLiteRequest.bind(base.mod);
    m.handleLiteRequest = (req, res, peer2, ctx2, o) => orig(req, res, peer2, ctx2, { ...o, webServer: undefined });
  }));
  await expectRed('rt-log-leaks-principal', 'RT_LOG_LEAK', () => withMutation((m) => {
    const orig = base.mod.handleLiteRequest.bind(base.mod);
    m.handleLiteRequest = (req, res, peer, ctx, o) => {
      try { console.log('principal=' + String(peer?.principal?.id)); } catch (_) { /* ignore */ }
      return orig(req, res, peer, ctx, o);
    };
  }));
  if (!base.realCore.skipped) {
    await expectRed('rc-strip-sidebar-right', ['RC_SURFACE_DORMANT', 'RC_MISS_REQUIRED', 'RC_DORMANT'], async () => {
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
    console.error('FAIL R52-5 settings-lite default gate self-test:');
    for (const x of fail) console.error(` - ${x}`);
    process.exit(1);
  }
  console.log(`PASS R52-5 settings-lite default gate self-test：${ok.length} 项变异全部被拦下（默认 true/回退链/支持闭包/collect/日志/安全/运行时${base.realCore.skipped ? '；真实核心重放 SKIP' : '/真实核心'}）`);
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R52-5 settings-lite default gate：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const rc = res.realCore;
  const rcLine = rc.skipped
    ? '真实核心重放：SKIP（无 dist/core/work）'
    : `真实核心重放(${rc.summary.work})：lite=${rc.summary.entries} 包 active=${rc.summary.active}/${rc.summary.entries} support=${rc.summary.support} require未解析=${rc.summary.unresolvedRequires} surface.inject=${JSON.stringify(rc.summary.surfaceInject)} R51集合缺=${JSON.stringify(rc.summary.oldMissing)}`;
  console.log(`PASS R52-5 settings-lite default gate：ArkTS 默认 true（真机通过）+ lite 优先/失败回退原 URL + R52-2 support 闭包(5)/collectIndexInjections(peer)/诊断日志/安全边界 全部锁定；${rcLine}`);
}