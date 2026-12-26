#!/usr/bin/env node
// R51-4（P0 性能）：轻量设置专用入口 dshm-settings-lite 门禁。
//
// 锁三块：
//   A. 宿主插件静态契约 / 注册（package.json、route auth=required、graphFor 现读、
//      子图种子/DHSM/第三方/冲突、HTML base+queue+boot、401/404 不泄露）；
//      profile cordis.patch.yml insert 行（在 dshm-user-rows 之前）+ pack-core 清单注册。
//   B. ArkTS 侧（DesktopSettingsLite.ets 新 helper、SettingsPane.ets、DesktopNativePluginSurface.ets）：
//      特征开关默认 true（R52-5 真机通过默认启用 lite；显式关闭即回退原完整页）、同源校验、lite 优先、
//      timeout/http/network/failed/protocol 回退、
//      同实例重启（无第二 C / 无第二 WebView / 无循环）、既有模式/预热/共享探针/域注册表/
//      暖池/R43 默认 bindSheet 锚点不回归。
//   C. 运行时自测（直接 import 插件 lib/index.js）：图裁剪、entry 字段保真、每 entry 自成
//      batch 复用原 url、bootstrap 仅 client-modules、script 隔离行无 batch、冲突/缺件拒绝、
//      HTML 渲染与 JSON 转义、handler 200/401/404/405/HEAD/跨站、错误不泄露。
// `--self-test` 做变异回测（图/HTML/handler 变异 + ArkTS 源变异必须被拦下）。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_DIR = 'hostcore/plugins/dshm-settings-lite';
const PLUGIN_INDEX = `${PLUGIN_DIR}/lib/index.js`;
const PLUGIN_CLIENT = `${PLUGIN_DIR}/lib/client.js`;
const PLUGIN_PKG = `${PLUGIN_DIR}/package.json`;
const PROFILE = 'hostcore/profile/ondevice/cordis.patch.yml';
const PACK_CORE = 'tools/pack-core.mjs';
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

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// 宿主插件里字面量写死的 12 个种子根（其余 6 个由 inject/external 闭包运行时展开）。
const REQUIRED_SEED_ROOTS = [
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
];

const REQUIRED_CLOSURE_IDS = [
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

// R52-2：surface 设置桥的 Cordis 服务提供链（必须进 lite 子图；只沿 external 展开）
const SURFACE_SUPPORT_IDS = [
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-ui-responsive',
];

const UNRELATED_BIG_IDS = [
  '@deepseek-ai/dsh-client-ui-chat',
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-sidebar-workspaces',
  '@deepseek-ai/dsh-client-ui-workspace',
  '@deepseek-ai/dsh-client-ui-terminal',
  '@deepseek-ai/dsh-client-ui-file-viewer',
  '@deepseek-ai/dsh-client-ui-settings-general',
  '@deepseek-ai/dshm-remote-pc-entry',
];

// ── 静态源码（ArkTS / 注册）校验：可被 --self-test 以 overrides 变异 ──
export function evaluateStatic(overrides = new Map()) {
  const rd = (f) => (overrides.has(f) ? overrides.get(f) : readDefault(f));
  const idx = rd(PLUGIN_INDEX);
  const cli = rd(PLUGIN_CLIENT);
  const pkgRaw = rd(PLUGIN_PKG);
  const profile = rd(PROFILE);
  const pack = rd(PACK_CORE);
  const helper = rd(HELPER);
  const surface = rd(SURFACE);
  const pane = rd(PANE);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg, label = '') => {
    if (!re.test(src)) bad(code, label ? `${label}: ${msg}` : msg);
  };

  // ── 1) package.json ──
  let pkg = null;
  try { pkg = JSON.parse(pkgRaw); } catch (_) { bad('PKG_JSON', 'package.json 不是合法 JSON'); }
  if (pkg) {
    if (pkg.name !== '@deepseek-ai/dshm-settings-lite') bad('PKG_NAME', 'package.json name 应为 @deepseek-ai/dshm-settings-lite');
    if (pkg.type !== 'module') bad('PKG_TYPE', 'package.json 应声明 type: module');
    if (pkg.main !== 'lib/index.js') bad('PKG_MAIN', 'package.json main 应为 lib/index.js');
    if (pkg.exports?.['./client']?.default !== './lib/client.js') bad('PKG_EXPORT_CLIENT', 'package.json exports["./client"] 应指向 ./lib/client.js');
    if (pkg.exports?.['.']?.default !== './lib/index.js') bad('PKG_EXPORT_DOT', 'package.json exports["."] 应指向 ./lib/index.js');
    const inject = pkg.dsh?.client?.inject ?? [];
    if (!Array.isArray(inject) || !inject.includes('@deepseek-ai/dsh-client-ui-slots')) {
      bad('PKG_CLIENT_INJECT', 'dsh.client.inject 应包含 @deepseek-ai/dsh-client-ui-slots');
    }
    if (inject.length !== 1) bad('PKG_CLIENT_INJECT_MIN', 'dsh.client.inject 只应声明 ui-slots（避免拉进无关大模块）');
    if (pkg.dependencies !== undefined) bad('PKG_ZERO_DEP', '不得声明第三方 dependencies（零第三方）');
  }

  // ── 2) 宿主 lib/index.js 静态锚点 ──
  need(idx, /export const LITE_ROUTE = '\/__dshm\/settings-lite'/, 'IDX_ROUTE', '缺同源路由常量 /__dshm/settings-lite');
  need(idx, /const CLIENT_MODULES_ID = '@deepseek-ai\/dsh-client-modules'/, 'IDX_BOOT_ID', '缺引导包 id');
  need(idx, /clientModules\.graphFor\(peer\.principal\)/, 'IDX_GRAPH_FOR', '必须现读 clientModules.graphFor(peer.principal)');
  need(idx, /path: LITE_ROUTE,\s*\n\s*auth: 'required'/, 'IDX_AUTH', 'lite 路由必须 auth: required（锚定 LITE_ROUTE，R55-1 新增 locale 路由后不放宽）');
  need(idx, /kind: 'exact'/, 'IDX_KIND_EXACT', '路由应为 kind: exact（避免前缀吞路径）');
  need(idx, /let head = '<base href="\/">'/, 'IDX_BASE', 'lite HTML 必须有 <base href="/">（document-relative plugins/?? 依赖）');
  need(idx, /__DSHM_SETTINGS_LITE__/, 'IDX_LITE_FLAG', '必须写入 __DSHM_SETTINGS_LITE__ 标记');
  need(idx, /__DSH_BOOT__/, 'IDX_BOOT_GLOBAL', '必须注入 __DSH_BOOT__');
  need(idx, /Cache-Control': 'no-store'/, 'IDX_NO_STORE', '响应必须 Cache-Control: no-store');
  need(idx, /'X-Content-Type-Options': 'nosniff'/, 'IDX_NOSNIFF', '响应应带 nosniff');
  need(idx, /sendText\(res, 401/, 'IDX_401', 'handler 未认证 peer 必须回 401 通用文本');
  for (const code of ['401', '404']) {
    need(idx, new RegExp(`sendText\\(res, ${code}, 'not found'|sendText\\(res, ${code}, 'unauthorized'`), `IDX_STATUS_${code}`, `缺 ${code} 通用文本分支`);
  }
  if (/sendText\([^)]*(?:String\(error|error\.message|stack)/.test(idx)) {
    bad('IDX_ERROR_LEAK', '错误响应不得包含异常信息 / 堆栈');
  }
  // 种子根字面量齐全（闭包 18 包在运行时自测里逐项断言）
  for (const id of REQUIRED_SEED_ROOTS) {
    if (!idx.includes(`'${id}'`)) bad('IDX_SEED_MISSING', `种子根缺失：${id}`);
  }
  for (const id of ['@deepseek-ai/dshm-settings-lite', '@deepseek-ai/dshm-native-plugin-surface', '@deepseek-ai/dshm-cloud-sync']) {
    if (!idx.includes(`'${id}'`)) bad('IDX_DSHM_CLIENT_MISSING', `DSHM 设置 client 清单缺失：${id}`);
  }
  // R52-2：surface 设置桥的 Cordis 服务提供链必须显式收录（sidebarRight/Tabs 等）
  for (const id of SURFACE_SUPPORT_IDS) {
    if (!idx.includes(`'${id}'`)) bad('IDX_SUPPORT_MISSING', `surface 服务提供者清单缺失：${id}`);
  }
  need(idx, /surface-support-missing/, 'IDX_SUPPORT_GUARD', '缺 surface 服务提供者时应拒绝（surface-support-missing）让原生立即回退');
  if (!idx.includes("'@deepseek-ai/dsh-client-ui-settings-general'")) {
    bad('IDX_CONFLICT_MISSING', '必须把 stock settings-general 列为冲突提供者（避免重复 settings.section.view）');
  }
  // 每 entry 自成 batch 复用原 url
  need(idx, /phase: entry\.id === CLIENT_MODULES_ID \? 'bootstrap' : 'application'/, 'IDX_BATCH_PHASE', 'bootstrap 相位应只给 client-modules');
  need(idx, /url: entry\.url,\s*\n\s*rev: entry\.rev,\s*\n\s*entries: \[entry\.id\]/, 'IDX_BATCH_SINGLE', '每 entry 应自成 batch 且复用原始 url/rev');
  if (/graph\.entries\.push|graph\.batches\.push|\.sort\(/.test(idx)) {
    bad('IDX_UPSTREAM_MUTATION', '不得修改上游 graph 数组（entries/batches 只读过滤，不改顺序）');
  }
  // lite 队列与上游一致的关键行
  need(idx, /window\.__ModuleLoader__=\{\s*\n\s*mode:"queue"/, 'IDX_QUEUE', '缺上游同款 __ModuleLoader__ 注册队列脚本');
  need(idx, /__DSH_BOOT_READY__ \?\?= Promise\.withResolvers\(\)\)\.resolve\(\)/, 'IDX_READY', '缺 __DSH_BOOT_READY__ 尾脚本');
  need(idx, /replaceAll\('<'\, '\\\\u003c'\)/, 'IDX_ESCAPE_JSON', '__DSH_BOOT__ JSON 必须转义 < 防止 </script> 截断');

  // ── 3) 极小 client 工厂 ──
  need(cli, /window\.__ModuleLoader__\.load\(\{\s*\n\s*id: '@deepseek-ai\/dshm-settings-lite'/, 'CLI_LOAD', 'client 必须以 __ModuleLoader__.load 注册且 id 精确');
  need(cli, /settings\.section\.view/, 'CLI_FACTORY_NAME', 'client 必须注册同名 settings.section.view');
  need(cli, /renderSlot\('settings\.section', \{ close \}, \{ only: id \}\)/, 'CLI_RENDER_SLOT', "client 必须转发 renderSlot('settings.section', { close }, { only: id })");
  need(cli, /name: SECTION_VIEW_FACTORY,\s*\n\s*scope: 'root',/, 'CLI_SCOPE', 'Factory scope 应为 root');
  need(cli, /children: \{ 'settings\.section': \{ kind: 'list', scope: 'root' \} \}/, 'CLI_CHILDREN', 'Factory children 契约应与 stock 一致');
  need(cli, /globalThis\.__DSHM_SETTINGS_LITE__ !== true/, 'CLI_FLAG_GUARD', 'client 必须仅在 __DSHM_SETTINGS_LITE__===true 时注册（完整页空转防重复）');
  need(cli, /const inject = \['slots'\];/, 'CLI_INJECT', 'client inject 应为 slots');
  if (/require\(/.test(stripComments(cli))) bad('CLI_REQUIRE', '极小 client 不应 require 任何外部模块');
  const cliCodeLines = stripComments(cli).split('\n').filter((l) => l.trim().length > 0).length;
  if (cliCodeLines < 20 || cliCodeLines > 70) bad('CLI_SIZE', `极小 client 有效代码行 ${cliCodeLines} 应在 20–70（约 20–30 行工厂）`);

  // ── 4) 注册（profile insert + pack-core） ──
  const userRowsAt = profile.indexOf('- id: ds-harness-remote');
  const insertRe = /- insert:\s*\n\s*- id: dshm-settings-lite\s*\n\s*name: '@deepseek-ai\/dshm-settings-lite'/;
  const mProfile = insertRe.exec(profile);
  if (!mProfile) bad('PROFILE_INSERT', 'profile cordis.patch.yml 缺 dshm-settings-lite insert 行');
  else if (userRowsAt >= 0 && mProfile.index > userRowsAt) bad('PROFILE_POSITION', 'dshm-settings-lite insert 行必须在 profile 既有行区间内（早于尾部追加行）');
  need(pack, /\{ name: '@deepseek-ai\/dshm-settings-lite', dir: 'dshm-settings-lite' \}/, 'PACK_REGISTER', 'pack-core DSHM_PLUGIN_PACKAGES 缺 dshm-settings-lite 项');

  // ── 5) ArkTS 新 helper ──
  need(helper, /export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;/, 'HELPER_FLAG_DEFAULT_ON', '特征开关必须默认 true（R52-5 真机通过默认启用 lite）');
  need(helper, /export function desktopSettingsLiteEnabled\(\): boolean \{\s*\n\s*return DESKTOP_SETTINGS_LITE_ENABLED === true;/, 'HELPER_FLAG_STRICT', 'desktopSettingsLiteEnabled 必须严格 === true（单一读取点）');
  need(helper, /export const DESKTOP_SETTINGS_LITE_ROUTE: string = '\/__dshm\/settings-lite';/, 'HELPER_ROUTE', 'helper 路由常量应与插件一致');
  need(helper, /export function desktopSettingsLiteUrl\(launchUrl: string\): string \{\s*\n\s*if \(!desktopSettingsLiteEnabled\(\)\) \{\s*\n\s*return '';/,
    'HELPER_FLAG_GATE', 'desktopSettingsLiteUrl 必须受特征开关门控（关闭即空串回退原地址）');
  const urlFn = between(helper, 'export function desktopSettingsLiteUrl(', 'export function desktopSettingsLocaleRouteUrl(');
  need(urlFn, /const candidate: string = origin \+ DESKTOP_SETTINGS_LITE_ROUTE;/, 'HELPER_URL_BUILD', '默认路径应由同源 origin + 固定 lite 路由派生地址');
  need(urlFn, /if \(desktopSettingsLiteOrigin\(candidate\) !== origin\) \{\s*\n\s*return '';\s*\n\s*\}\s*\n\s*return candidate;/, 'HELPER_URL_RETURN', '默认路径应返回校验后的同源 lite 地址（不带 token/query）');
  need(helper, /parsed\.protocol !== 'http:' && parsed\.protocol !== 'https:'/, 'HELPER_PROTO', '只接受 http(s)');
  const targetFn = between(helper, 'export function desktopSettingsLiteTarget(', 'export function desktopSettingsLiteReason(');
  if (!/parsed\.username \|\| parsed\.password/.test(targetFn)) bad('HELPER_CREDS', 'desktopSettingsLiteTarget 必须拒绝内嵌凭据 URL');
  if (!/parsed\.origin !== hostOrigin/.test(targetFn)) bad('HELPER_SAME_ORIGIN', 'desktopSettingsLiteTarget 必须校验同源');
  if (!/parsed\.pathname !== DESKTOP_SETTINGS_LITE_ROUTE/.test(targetFn)) bad('HELPER_PATH', 'desktopSettingsLiteTarget 必须校验固定路径');
  need(helper, /export function desktopSettingsLiteReason\(raw: string\): string/, 'HELPER_REASON', '缺回退原因净化函数');
  if (!/out\.length < 64/.test(helper)) bad('HELPER_REASON_LIMIT', '回退原因应限长 64');
  if (/DESKTOP_SETTINGS_LITE_ENABLED: boolean = false/.test(helper)) bad('HELPER_FLAG_OFF', '特征开关不得回退为默认 false（R52-5 真机通过后默认启用 lite）');
  if ((helper.match(/export const DESKTOP_SETTINGS_LITE_ENABLED\b/g) || []).length !== 1) bad('HELPER_FLAG_SINGLE', '特征开关声明必须全文件唯一');

  // ── 6) SettingsPane 接入 ──
  const mountCount = (pane.match(/DesktopNativePluginSurface\(\{/g) || []).length;
  if (mountCount !== 1) bad('PANE_SINGLE_MOUNT', `SettingsPane 应只有一个 DesktopNativePluginSurface 挂载点，实际 ${mountCount}`);
  need(pane, /liteSettingsUrl: this\.settingsLiteUrl\(\)/, 'PANE_LITE_PROP', 'SettingsPane 应传入 liteSettingsUrl');
  need(pane, /liteSettingsTimeoutMs: DESKTOP_SETTINGS_LITE_TIMEOUT_MS/, 'PANE_LITE_TIMEOUT', 'SettingsPane 应传入 lite 超时');
  need(pane, /onLiteSettingsFallback: \(reason: string\): void => \{ this\.recordSettingsLiteFallback\(reason\); \}/, 'PANE_LITE_CB', 'SettingsPane 应接收回退原因');
  need(pane, /private settingsLiteUrl\(\): string \{\s*\n\s*return desktopSettingsLiteUrl\(this\.desktopPluginSurfaceUrl\);/, 'PANE_LITE_URL_METHOD', 'SettingsPane settingsLiteUrl 应只由 desktopSettingsLiteUrl 派生');
  // 既有模式参数 / 预热 / 共享探针 / 域注册表 / 暖池 / 嵌入 chrome 锚点保留
  for (const [needle, code] of [
    ['launchUrl: this.desktopPluginSurfaceUrl', 'PANE_KEEP_LAUNCH'],
    ['shareOriginalWebStorage: true', 'PANE_KEEP_SHARE_STORAGE'],
    ['presetSection: this.pluginOriginalPresetSection()', 'PANE_KEEP_PRESET'],
    ['sharedSettingsProbe: true', 'PANE_KEEP_SHARED_PROBE'],
    ['hiddenPollActive: this.sharedSettingsProbeServing()', 'PANE_KEEP_HIDDEN_POLL'],
    ['poolParked: this.poolParkedNow()', 'PANE_KEEP_POOL'],
    ['embeddedSettingsHost: true', 'PANE_KEEP_EMBEDDED'],
    ['embeddedRecoveryHost: true', 'PANE_KEEP_RECOVERY'],
    ['reloadToken: this.pluginReloadToken', 'PANE_KEEP_RELOAD'],
    ['onDomainRegistry:', 'PANE_KEEP_DOMAIN'],
    ['if (this.pluginCompatible) {', 'PANE_KEEP_ZERO_THIRD_PARTY_GATE'],
    ['PLUGIN_SURFACE_PREWARM_DELAY_MS', 'PANE_KEEP_PREWARM'],
  ]) {
    if (!pane.includes(needle)) bad(code, `SettingsPane 既有锚点丢失：${needle}`);
  }
  if (/Web\s*\(/.test(between(pane, 'pluginOriginalSection()', 'pluginInterfaceSection()'))) {
    bad('PANE_SECOND_WEB', '设置常驻 C 分支不得新增第二个 Web/ArkWeb');
  }
  if (!/import \{ DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsLiteReason, desktopSettingsLiteUrl \}\s*\n\s*from '\.\.\/desktop\/DesktopSettingsLite';/.test(pane)) {
    bad('PANE_IMPORT_HELPER', 'SettingsPane 应从 ../desktop/DesktopSettingsLite 导入 helper');
  }

  // ── 7) DesktopNativePluginSurface 接入与回退 ──
  need(surface, /from '\.\/DesktopSettingsLite';/, 'SURF_IMPORT', 'Surface 应导入 DesktopSettingsLite helper');
  need(surface, /@Prop @Watch\('liteSettingsChanged'\) liteSettingsUrl: string = '';/, 'SURF_PROP_LITE_URL', '缺 liteSettingsUrl Prop');
  need(surface, /@Prop liteSettingsTimeoutMs: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;/, 'SURF_PROP_TIMEOUT', '缺 liteSettingsTimeoutMs Prop');
  need(surface, /onLiteSettingsFallback: \(reason: string\) => void/, 'SURF_PROP_CB', '缺 onLiteSettingsFallback 回调');
  need(surface, /private liteSettingsAttempt: boolean = false;/, 'SURF_FIELD_ATTEMPT', '缺 liteSettingsAttempt 状态');
  need(surface, /private liteSettingsExhausted: boolean = false;/, 'SURF_FIELD_EXHAUSTED', '缺 liteSettingsExhausted 防循环状态');
  need(surface, /private liteSettingsTimer: number = -1;/, 'SURF_FIELD_TIMER', '缺 lite 超时定时器字段');
  // 目标选择：设置模式 + 共享原存储 + 未回退过
  need(surface, /if \(this\.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS \|\| !this\.shareOriginalWebStorage\) \{ return ''; \}/,
    'SURF_TARGET_MODE', 'lite 仅应在 settings 模式 + shareOriginalWebStorage 下生效');
  need(surface, /if \(this\.liteSettingsExhausted \|\| this\.liteSettingsUrl\.length === 0\) \{ return ''; \}/,
    'SURF_TARGET_EXHAUSTED', 'liteSettingsTarget 应受 exhausted 与空地址门控');
  need(surface, /desktopSettingsLiteTarget\(this\.liteSettingsUrl, this\.launchUrl\)/, 'SURF_TARGET_HELPER', '应经 helper 做同源/路径校验');
  // restart 选择 lite vs 原地址
  const restartBody = between(surface, 'private restart(): void {', 'private liteSettingsTarget(): string {');
  need(restartBody, /this\.clearLiteSettingsDeadline\(\);\s*\n\s*this\.liteSettingsAttempt = false;/, 'SURF_RESTART_RESET', 'restart 开头应撤销期限与 attempt（保留 exhausted）');
  need(restartBody, /const liteTarget: string = this\.liteSettingsTarget\(\);/, 'SURF_RESTART_LITE_CALL', 'restart 应计算 liteTarget');
  need(restartBody, /this\.shellUrl = liteTarget;/, 'SURF_RESTART_LITE_SHELL', 'restart 应优先把 liteTarget 设为 shellUrl');
  need(restartBody, /this\.shellUrl = target;/, 'SURF_RESTART_ORIGINAL', 'restart 应保留原 target 回退分支');
  need(restartBody, /this\.armLiteSettingsDeadline\(this\.revision, liteTarget\);/, 'SURF_RESTART_ARM', 'restart 应武装 lite 期限');
  // 超时回退
  need(surface, /this\.tryLiteSettingsFallback\('timeout'\)/, 'SURF_TIMEOUT', 'lite 超时必须走回退');
  // fail() 拦截
  const failHead = between(surface, 'private fail(): void {', 'this.cancelSurfaceHandshake();');
  need(failHead, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('failed'\)\) \{ return; \}/, 'SURF_FAIL_INTERCEPT', 'fail() 顶部必须先尝试 lite 回退（且判 liteSettingsAttempt 以兼容既有离线回放 harness）');
  need(failHead, /if \(this\.liteSettingsTimer >= 0\) \{ this\.clearLiteSettingsDeadline\(\); \}/, 'SURF_FAIL_CLEAR', 'fail() 需清理 lite 期限（仅已武装时）');
  // 网络 / HTTP 401/404 / 渲染退出
  need(surface, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('network'\)\) \{ return; \}/, 'SURF_NETWORK', 'onErrorReceive 主帧需回退 network');
  need(surface, /this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('http-' \+ event\.response\.getResponseCode\(\)\)/, 'SURF_HTTP', 'onHttpErrorReceive 需按状态码回退（含 401/404）');
  need(surface, /if \(this\.liteSettingsAttempt && this\.tryLiteSettingsFallback\('render-exit'\)\) \{ return; \}/, 'SURF_RENDER_EXIT', 'onRenderExited 需回退');
  // 协议不兼容（ready+error）与就绪确认
  need(surface, /this\.tryLiteSettingsFallback\('protocol-' \+ snapshot\.error\)/, 'SURF_PROTOCOL', '协议不兼容（ready+error）需回退 protocol-*');
  need(surface, /private confirmLiteSettingsReady\(\): void \{/, 'SURF_CONFIRM', '缺 confirmLiteSettingsReady');
  need(surface, /this\.confirmLiteSettingsReady\(\);/, 'SURF_CONFIRM_CALL', 'consume 就绪时应调用 confirmLiteSettingsReady');
  // 回退实现：置 exhausted → 调回调 → 同实例 restart；不得新建控制器 / 不重试 lite
  const fallbackBody = between(surface, 'private tryLiteSettingsFallback(reason: string): boolean {', 'private liveBytes');
  const fbSlice = between(surface, 'private tryLiteSettingsFallback(reason: string): boolean {', 'private ');
  need(fallbackBody || fbSlice, /this\.liteSettingsExhausted = true;/, 'SURF_FB_EXHAUST', '回退必须置 exhausted=true');
  need(fallbackBody || fbSlice, /this\.liteSettingsAttempt = false;/, 'SURF_FB_ATTEMPT', '回退必须清除 attempt');
  need(fallbackBody || fbSlice, /this\.restart\(\);/, 'SURF_FB_RESTART', '回退必须同一实例 restart 重新 load');
  need(fallbackBody || fbSlice, /this\.onLiteSettingsFallback\(clean\);/, 'SURF_FB_CB', '回退必须上报净化后的原因');
  if (/new webview\.WebviewController/.test(surface.slice(surface.indexOf('private tryLiteSettingsFallback')))) {
    bad('SURF_SECOND_CONTROLLER', '回退路径不得创建第二个 WebviewController');
  }
  if (!/this\.liteSettingsFallbackLogged = clean;/.test(fallbackBody || fbSlice)) {
    bad('SURF_FB_DEDUPE', '回退原因应去重记录');
  }
  // 换地址复位 exhausted；lite 地址变化复位；销毁清理
  need(surface, /private launchChanged\(\): void \{\s*\n\s*\/\/ R51-4[^\n]*\n\s*this\.liteSettingsExhausted = false;/, 'SURF_LAUNCH_RESET', 'launchChanged 应复位 exhausted');
  need(surface, /private liteSettingsChanged\(\): void \{\s*\n\s*this\.liteSettingsExhausted = false;/, 'SURF_LITE_CHANGED_RESET', 'liteSettingsChanged 应复位 exhausted');
  need(surface, /aboutToDisappear\(\): void \{\s*\n(?:\s*this\.clearFileRowForDocumentChange\?\.\(true\);\s*\n)?(?:\s*this\.resetCommandMenuSearchLocal\(\);\s*\n)?\s*this\.cancelSurfaceHandshake\(\);\s*\n\s*this\.clearLiteSettingsDeadline\(\);/, 'SURF_DISPOSE_CLEAR', 'aboutToDisappear 应清理 lite 期限');

  return v;
}

// ── 运行时 fixture 图 ──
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
const STOCK_SIMPLE = [
  '@deepseek-ai/dsh-client-ui-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-typert-registry',
];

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
    ...(opts.config !== undefined ? { config: opts.config } : {}),
  };
}

export function buildFixtureGraph() {
  const entries = []
  const ids = new Set([...Object.keys(STOCK_DEPS), ...STOCK_SIMPLE])
  for (const id of [...ids].sort()) {
    entries.push(makeEntry(id, {
      inject: STOCK_DEPS[id] ?? [],
      external: id === '@deepseek-ai/dsh-api-remote-access' || id === '@deepseek-ai/dsh-api-session-controller'
        ? ['@deepseek-ai/dsh-api-gateway/client'] : [],
      immediately: id === '@deepseek-ai/dsh-client-ui-react' || id === '@deepseek-ai/dsh-client-modules',
      config: id === '@deepseek-ai/dsh-client-ui-settings' ? { theme: 'system' } : undefined,
    }))
  }
  // 无关大模块（绝不应进入 lite 图）
  for (const id of UNRELATED_BIG_IDS) {
    entries.push(makeEntry(id, { inject: ['@deepseek-ai/dsh-client-ui-react'], immediately: false }))
  }
  // R52-2：surface 设置桥的 Cordis 服务提供链（与真实 dsh.client 元数据同形：
  // sidebar-right 的 inject 列了 ui-conversation/ui-sidebar/ui-workspace 等大模块，
  // 但 lite 只沿 external 展开，这些大模块绝不能被带进图）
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
      '@deepseek-ai/dsh-api-session-controller',
    ],
    external: [],
  }))
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-dockkit', { inject: [], external: [], immediately: true }))
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-context-menu', {
    inject: ['@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-shortcuts'],
    external: [],
  }))
  entries.push(makeEntry('@deepseek-ai/dsh-client-resources', {
    inject: ['@deepseek-ai/dsh-client-ui-renderer'],
    external: [],
  }))
  entries.push(makeEntry('@deepseek-ai/dsh-client-ui-responsive', {
    inject: ['@deepseek-ai/dsh-client-ui-primitives'],
    external: [],
  }))
  // 冲突提供者（stock settings-general）在完整图里另有一份被 filter 排除的 fixture：先删除再单独测冲突
  const settingsGeneralAt = entries.findIndex((e) => e.id === '@deepseek-ai/dsh-client-ui-settings-general')
  const settingsGeneral = entries.splice(settingsGeneralAt, 1)[0]
  // 第三方 client（当前 DevEco 形态：无 inject/external；另加一个带 inject/external 的通用第三方）
  entries.push(makeEntry('deveco-code', { inject: [], external: [], url: 'plugins/??deveco-code/client.js&rev=dv1', rev: 'dv1' }))
  entries.push(makeEntry('acme-settings-client', {
    inject: ['@deepseek-ai/dsh-client-ui-react', '@deepseek-ai/dsh-client-locale'],
    external: ['@deepseek-ai/dsh-client-ui-primitives/client'],
  }))
  // DSHM：lite 宿主工厂 + native-plugin-surface（inject 含无关 sidebar-right 声明）+ cloud-sync
  entries.push(makeEntry('@deepseek-ai/dshm-settings-lite', { inject: ['@deepseek-ai/dsh-client-ui-slots'], url: 'plugins/??@deepseek-ai/dshm-settings-lite/client.js&rev=lite01', rev: 'lite01' }))
  entries.push(makeEntry('@deepseek-ai/dshm-native-plugin-surface', {
    inject: ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-sidebar-right'],
    url: 'plugins/??@deepseek-ai/dshm-native-plugin-surface/client.js&rev=srf01', rev: 'srf01',
  }))
  entries.push(makeEntry('@deepseek-ai/dshm-cloud-sync', {
    inject: ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-primitives'],
    url: 'plugins/??@deepseek-ai/dshm-cloud-sync/client.js&rev=cs01', rev: 'cs01',
  }))
  // script 隔离行（第三方；不得进 batch）
  entries.push(makeEntry('isolated-third-party', { isolation: 'script' }))
  const batches = [
    { phase: 'bootstrap', url: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot', rev: 'fullboot', entries: ['@deepseek-ai/dsh-client-modules'] },
    { phase: 'application', url: 'plugins/??full-combo-a&rev=fullcombo', rev: 'fullcombo', entries: entries.filter((e) => e.isolation !== 'script').map((e) => e.id) },
  ]
  return {
    graph: { rev: 'fullrev123', release: { version: '0.3.0-rc.2', commit: 'ae5f48d9' }, entries, batches },
    settingsGeneral,
  }
}

function fakeRes() {
  const out = { status: 0, headers: {}, body: Buffer.alloc(0), ended: false }
  const res = {
    writeHead(status, headers) { out.status = status; out.headers = headers; return this },
    end(payload) { if (payload !== undefined) out.body = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8'); out.ended = true; return this },
  }
  return { res, out }
}

async function runtimeChecks(mod, opts = {}) {
  const v = []
  const bad = (code, msg) => v.push({ code, msg })
  const fixture = buildFixtureGraph()
  const graph = fixture.graph
  const built = mod.buildLiteGraph(graph)
  if (built.ok !== true) { bad('RT_BUILD_FAIL', `buildLiteGraph 应成功，实际：${JSON.stringify(built)}`); return v }
  const lite = built.graph
  const liteIds = lite.entries.map((e) => e.id)
  const sourceById = new Map(graph.entries.map((e) => [e.id, e]))
  // 1) 必须包含：18 包种子闭包 + 第三方 + DSHM 设置 client + R52-2 surface 服务提供链；
  //    不含无关大模块与 stock settings-general
  for (const id of REQUIRED_CLOSURE_IDS) if (!liteIds.includes(id)) bad('RT_MISS_SEED', `lite 图缺种子闭包 ${id}`)
  for (const id of ['deveco-code', 'acme-settings-client', '@deepseek-ai/dshm-settings-lite', '@deepseek-ai/dshm-native-plugin-surface', '@deepseek-ai/dshm-cloud-sync', 'isolated-third-party']) {
    if (!liteIds.includes(id)) bad('RT_MISS_CLIENT', `lite 图缺第三方/DSHM 设置 client ${id}`)
  }
  for (const id of SURFACE_SUPPORT_IDS) {
    if (!liteIds.includes(id)) bad('RT_MISS_SUPPORT', `lite 图缺 surface 服务提供者 ${id}`)
  }
  if (built.stats?.supportCount !== SURFACE_SUPPORT_IDS.length) {
    bad('RT_SUPPORT_STATS', `stats.supportCount 应为 ${SURFACE_SUPPORT_IDS.length}，实际 ${built.stats?.supportCount}`)
  }
  for (const id of UNRELATED_BIG_IDS) {
    if (liteIds.includes(id)) bad('RT_UNRELATED_INCLUDED', `lite 图不应包含无关大模块 ${id}`)
  }
  // sidebar-right 的 inject 声明里的 ui-conversation/ui-sidebar/ui-workspace 不应被带进图（只沿 external 展开）
  for (const id of ['@deepseek-ai/dsh-client-ui-conversation', '@deepseek-ai/dsh-client-ui-sidebar', '@deepseek-ai/dsh-client-ui-workspace']) {
    if (liteIds.includes(id)) bad('RT_SUPPORT_INJECT_LEAK', `support 提供链不应沿包级 inject 边拉进 ${id}`)
  }
  for (const id of ['@deepseek-ai/dshm-remote-pc-entry']) {
    if (liteIds.includes(id)) bad('RT_INJECT_EXPANSION', `lite 图不应沿 DSHM inject 边拉进 ${id}`)
  }
  if (liteIds.length >= graph.entries.length) bad('RT_NO_REDUCTION', 'lite 图条目数应明显小于完整图')
  // 2) entry 字段原样保留（id/url/rev/inject/external/immediately/isolation/config）
  for (const entry of lite.entries) {
    const src = sourceById.get(entry.id)
    if (JSON.stringify(entry) !== JSON.stringify(src)) bad('RT_ENTRY_FIELD_DRIFT', `entry 字段未原样保留：${entry.id}`)
  }
  // 3) batch 契约：每 entry 自成 batch、复用原 url/rev、bootstrap 仅 client-modules、script 隔离行无 batch
  const batchById = new Map()
  for (const batch of lite.batches) {
    if (!Array.isArray(batch.entries) || batch.entries.length !== 1) { bad('RT_BATCH_MULTI', `batch 应只含一条 entry：${batch.url}`); continue }
    const id = batch.entries[0]
    if (batchById.has(id)) bad('RT_BATCH_DUP', `entry 出现在多个 batch：${id}`)
    batchById.set(id, batch)
    const entry = sourceById.get(id)
    if (entry === undefined) { bad('RT_BATCH_UNKNOWN', `batch 引用未知 entry：${id}`); continue }
    if (batch.url !== entry.url) bad('RT_BATCH_URL', `batch.url 应复用 entry.url（预加载/运行时命中同一 URL）：${id}`)
    if (batch.rev !== entry.rev) bad('RT_BATCH_REV', `batch.rev 应复用 entry.rev：${id}`)
    const expectedPhase = id === '@deepseek-ai/dsh-client-modules' ? 'bootstrap' : 'application'
    if (batch.phase !== expectedPhase) bad('RT_BATCH_PHASE', `batch.phase 应为 ${expectedPhase}：${id}`)
  }
  for (const entry of lite.entries) {
    const isolated = entry.isolation === 'script' || entry.isolation === 'scriptandstyle'
    if (isolated && batchById.has(entry.id)) bad('RT_SCRIPT_ISOLATED_BATCH', `script 隔离 entry 不应进 batch：${entry.id}`)
    if (!isolated && !batchById.has(entry.id)) bad('RT_BATCH_MISSING', `entry 缺 batch：${entry.id}`)
  }
  const bootstrapBatches = lite.batches.filter((b) => b.phase === 'bootstrap')
  if (bootstrapBatches.length !== 1 || bootstrapBatches[0].entries[0] !== '@deepseek-ai/dsh-client-modules') {
    bad('RT_BOOTSTRAP_SINGLE', 'bootstrap batch 必须恰好是 client-modules 一条')
  }
  // 4) rev：16 hex、稳定、与源 rev 不同、无上游数组变异
  if (!/^[0-9a-f]{16}$/.test(lite.rev)) bad('RT_REV_FORMAT', `lite rev 应为 16 hex，实际 ${lite.rev}`)
  if (lite.rev === graph.rev) bad('RT_REV_SAME', 'lite rev 不应等于完整图 rev')
  const built2 = mod.buildLiteGraph(graph)
  if (built2.ok && built2.graph.rev !== lite.rev) bad('RT_REV_UNSTABLE', 'lite rev 应稳定')
  if (graph.entries.length !== fixture.graph.entries.length || !Array.isArray(graph.entries)) bad('RT_SOURCE_MUTATED', 'buildLiteGraph 不得改动上游图')
  if (graph.entries.some((e) => e.id === '@deepseek-ai/dshm-settings-lite' && !e.url)) bad('RT_SOURCE_ENTRY_MUTATED', 'entry 对象被改写')
  if (lite.release?.version !== graph.release.version) bad('RT_RELEASE', 'lite 图应保留 release 身份')
  // 5) 冲突 / 缺件拒绝
  // 5a) 未被任何闭包引用的 stock settings-general：被过滤掉且不算冲突
  const unreferencedGeneral = { ...graph, entries: [...graph.entries, fixture.settingsGeneral] }
  const unreferencedRes = mod.buildLiteGraph(unreferencedGeneral)
  if (unreferencedRes.ok !== true || unreferencedRes.graph.entries.some((e) => e.id === '@deepseek-ai/dsh-client-ui-settings-general')) {
    bad('RT_GENERAL_EXCLUDED', '未被引用的 stock settings-general 应被排除且不阻止构建')
  }
  // 5b) 第三方 inject 拉到 stock settings-general：闭包冲突，拒绝并让原生回退 404
  const conflictGraph = {
    ...graph,
    entries: [...graph.entries, fixture.settingsGeneral].map((e) => e.id === 'acme-settings-client'
      ? { ...e, inject: [...e.inject, '@deepseek-ai/dsh-client-ui-settings-general'] } : e),
  }
  const conflict = mod.buildLiteGraph(conflictGraph)
  if (conflict.ok !== false || conflict.reason !== 'settings-provider-conflict') bad('RT_CONFLICT', '闭包含 stock settings-general 时应拒绝（settings-provider-conflict）')
  const noLite = { ...graph, entries: graph.entries.filter((e) => e.id !== '@deepseek-ai/dshm-settings-lite') }
  const noLiteRes = mod.buildLiteGraph(noLite)
  if (noLiteRes.ok !== false || noLiteRes.reason !== 'lite-client-missing') bad('RT_NO_LITE_CLIENT', '缺 lite host client 时应拒绝（lite-client-missing）')
  const noBoot = { ...graph, entries: graph.entries.filter((e) => e.id !== '@deepseek-ai/dsh-client-modules') }
  const noBootRes = mod.buildLiteGraph(noBoot)
  if (noBootRes.ok !== false || noBootRes.reason !== 'bootstrap-missing') bad('RT_NO_BOOTSTRAP', '缺 client-modules 时应拒绝（bootstrap-missing）')
  // 5c) R52-2：surface 服务提供链缺任一包时应拒绝（404 让原生立即回退，不让 surface 静默 PENDING）
  for (const missingId of SURFACE_SUPPORT_IDS) {
    const noSupport = { ...graph, entries: graph.entries.filter((e) => e.id !== missingId) }
    const noSupportRes = mod.buildLiteGraph(noSupport)
    if (noSupportRes.ok !== false || noSupportRes.reason !== 'surface-support-missing') {
      bad('RT_NO_SUPPORT', `缺 ${missingId} 时应拒绝（surface-support-missing）`)
    }
  }
  // 6) 第三方闭包：第三方依赖 ui-sidebar-right 时应被闭包拉入（与 DSHM inject 不扩展相区别）
  const depGraph = {
    ...graph,
    entries: [...graph.entries, makeEntry('needs-sidebar', { inject: ['@deepseek-ai/dsh-client-ui-sidebar-right'] })],
  }
  const depRes = mod.buildLiteGraph(depGraph)
  if (depRes.ok !== true || !depRes.graph.entries.some((e) => e.id === '@deepseek-ai/dsh-client-ui-sidebar-right')) {
    bad('RT_THIRD_PARTY_CLOSURE', '第三方 inject 闭包应被闭环拉入')
  }
  // 7) HTML 渲染（用固定最小模板逐项断言；真实 stock 模板在 runAll 里另测）
  const template = '<!doctype html><html><head><meta charset="utf-8"><title>t</title><script type="module" src="./assets/index-x.js"></script></head><body><div id="root"></div></body></html>'
  const html = mod.renderLitePage(template, lite)
  if (!html.includes('<base href="/">')) bad('RT_HTML_BASE', 'HTML 缺 <base href="/">')
  if (!html.includes('globalThis["__DSHM_SETTINGS_LITE__"] = true')) bad('RT_HTML_LITE_FLAG', 'HTML 缺 lite 模式标记')
  if (!html.includes('window.__ModuleLoader__')) bad('RT_HTML_QUEUE', 'HTML 缺注册队列脚本')
  if (!html.includes('__DSH_BOOT_READY__')) bad('RT_HTML_READY', 'HTML 缺就绪尾脚本')
  if (!html.includes('<script type="module" src="./assets/index-x.js"></script>')) bad('RT_HTML_SHELL', 'HTML 应保留模板 Vite shell 模块脚本')
  const baseAt = html.indexOf('<base href="/">')
  const queueAt = html.indexOf('window.__ModuleLoader__')
  const bootAt = html.indexOf('globalThis["__DSH_BOOT__"] = ')
  const headEndAt = html.indexOf('</head>')
  if (!(baseAt >= 0 && baseAt < queueAt && queueAt < bootAt && bootAt < headEndAt)) {
    bad('RT_HTML_ORDER', 'HTML head 内顺序应为 base → queue → 预加载/引导 → __DSH_BOOT__ → (模板 module)')
  }
  const appBatches = lite.batches.filter((b) => b.phase === 'application')
  const preloads = html.match(/<link rel="preload" as="script" href="[^"]+">/g) || []
  if (preloads.length !== appBatches.length) bad('RT_HTML_PRELOAD_COUNT', `预加载数 ${preloads.length} 应等于 application batch 数 ${appBatches.length}`)
  for (const batch of appBatches) {
    if (!html.includes(`<link rel="preload" as="script" href="${batch.url.replaceAll('&', '&amp;')}">`)) {
      bad('RT_HTML_PRELOAD_URL', `预加载 URL 应与 entry 原 url 一致：${batch.url}`)
    }
  }
  const bootScripts = html.match(/<script src="[^"]+"><\/script>/g) || []
  if (bootScripts.length !== 1 || !bootScripts[0].includes(mod.CLIENT_MODULES_ID)) {
    bad('RT_HTML_BOOTSTRAP_TAG', '只应有一个阻塞引导 script-src 且指向 client-modules')
  }
  if (html.includes('@deepseek-ai/dsh-client-ui-chat')) bad('RT_HTML_LEAK_UNRELATED', 'lite HTML/boot 不应包含无关大模块')
  // __DSH_BOOT__ JSON 可解析且等于 lite 图；< 已转义，不会提前截断 script
  const bootStart = bootAt + 'globalThis["__DSH_BOOT__"] = '.length
  const bootEnd = html.indexOf('</script>', bootStart)
  let parsedBoot = null
  try { parsedBoot = JSON.parse(html.slice(bootStart, bootEnd)) } catch (_) { parsedBoot = null }
  if (parsedBoot === null || parsedBoot.rev !== lite.rev || parsedBoot.entries.length !== lite.entries.length) {
    bad('RT_HTML_BOOT_JSON', '__DSH_BOOT__ 应可 JSON 解析且等于裁剪图')
  }
  // 转义测试：rev/url 里出现 </script> 时不能截断
  const evilGraph = {
    ...graph,
    entries: graph.entries.map((e) => e.id === 'deveco-code'
      ? { ...e, config: { x: '</script><script>alert(1)</script>' } } : e),
  }
  const evilRes = mod.buildLiteGraph(evilGraph)
  if (evilRes.ok === true) {
    const evilHtml = mod.renderLitePage(template, evilRes.graph)
    const evilBootStart = evilHtml.indexOf('globalThis["__DSH_BOOT__"] = ') + 'globalThis["__DSH_BOOT__"] = '.length
    const evilBootEnd = evilHtml.indexOf('</script>', evilBootStart)
    let evilParsed = null
    try { evilParsed = JSON.parse(evilHtml.slice(evilBootStart, evilBootEnd)) } catch (_) { evilParsed = null }
    if (evilParsed === null) bad('RT_HTML_ESCAPE', '__DSH_BOOT__ 中 < 必须转义为 \\u003c，不能被 </script> 截断')
  }
  // 8) handler 行为（200 / HEAD / 401 / 404 / 405 / 跨站 / principal 透传 / 不泄露）
  const ctxWith = (graphImpl) => ({
    get(name) {
      if (name !== 'clientModules') return undefined
      return graphImpl === 'throw' ? { graphFor() { throw new Error('secret-stack /fake/path principal=alice') } } : graphImpl
    },
  })
  const okService = {
    graphFor(principal) { okService.seenPrincipal = principal; return graph },
  }
  const principal = { kind: 'peer', id: 'p-1' }
  let r = fakeRes()
  let status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, undefined, ctxWith(okService), { template })
  if (status !== 401 || r.out.status !== 401) bad('RT_H_401', `未认证应 401，实际 ${status}/${r.out.status}`)
  if (!r.out.body.toString().includes('unauthorized') || r.out.body.toString().includes('graph') || r.out.body.toString().includes('-')) {
    bad('RT_H_401_BODY', '401 只应返回通用文本，不泄露内部信息')
  }
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(undefined), { template })
  if (status !== 404 || r.out.status !== 404) bad('RT_H_404_NO_SERVICE', `缺 clientModules 应 404，实际 ${status}`)
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(noLite), { template })
  if (status !== 404) bad('RT_H_404_NO_LITE', '缺 lite client 应 404')
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith('throw'), { template })
  if (status !== 404 || r.out.body.toString().includes('secret-stack') || r.out.body.toString().includes('alice')) {
    bad('RT_H_404_THROW', 'graphFor 抛错应 404 且不泄露异常/principal')
  }
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'GET', headers: { 'sec-fetch-site': 'cross-site' }, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(okService), { template })
  if (status !== 404) bad('RT_H_CROSS_SITE', '跨站 sec-fetch-site 应 404')
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'POST', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(okService), { template })
  if (status !== 405 || r.out.headers.Allow !== 'GET, HEAD') bad('RT_H_405', '非 GET/HEAD 应 405 + Allow')
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'HEAD', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(okService), { template })
  if (status !== 200 || r.out.status !== 200 || r.out.body.length !== 0) bad('RT_H_HEAD', 'HEAD 应 200 且无正文')
  r = fakeRes()
  okService.seenPrincipal = 'unset'
  status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(okService), { template })
  if (status !== 200 || r.out.status !== 200) bad('RT_H_200', `正常请求应 200，实际 ${status}`)
  else {
    if (okService.seenPrincipal !== principal) bad('RT_H_PRINCIPAL', '必须把 peer.principal 传给 graphFor')
    if (r.out.headers['Cache-Control'] !== 'no-store') bad('RT_H_CACHE', '响应应 Cache-Control: no-store')
    if (r.out.headers['Content-Type'] !== 'text/html; charset=utf-8') bad('RT_H_CTYPE', '响应 Content-Type 应为 text/html; charset=utf-8')
    if (r.out.headers['X-Content-Type-Options'] !== 'nosniff') bad('RT_H_NOSNIFF', '响应应带 nosniff')
    const body = r.out.body.toString('utf8')
    if (!body.includes('<base href="/">') || !body.includes('__DSHM_SETTINGS_LITE__') || body.includes('@deepseek-ai/dsh-client-ui-chat')) {
      bad('RT_H_BODY', '成功响应应是最小 lite 页且不含无关大模块')
    }
    if (body.includes('principal') || body.includes('p-1')) bad('RT_H_LEAK_PRINCIPAL', '响应正文不得含 principal')
  }
  // 9) 模板缺失 / 空白失败：404
  mod.resetLiteTemplateCache?.()
  r = fakeRes()
  status = mod.handleLiteRequest({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, r.res, { principal }, ctxWith(okService), { template: '' })
  if (status !== 404) bad('RT_H_NO_TEMPLATE', '模板缺失应 404 让原生回退')
  // 10) apply 注册：auth=required、exact、path，ctx.effect 回收
  let registered = null
  let disposed = false
  const fakeCtx = {
    get(k) { return k === 'clientModules' ? okService : undefined },
    inject(services, cb) {
      if (!services.includes('webServer')) return
      cb({
        webServer: { register(route) { registered = route; return () => { disposed = true } } },
        effect(fn) { fn() },
      })
    },
  }
  mod.apply(fakeCtx)
  if (!registered || registered.kind !== 'exact' || registered.path !== '/__dshm/settings-lite' || registered.auth !== 'required' || typeof registered.handler !== 'function') {
    bad('RT_APPLY_ROUTE', `apply 应注册 exact ${'/__dshm/settings-lite'} auth=required，实际 ${JSON.stringify(registered && { kind: registered.kind, path: registered.path, auth: registered.auth })}`)
  }
  if (registered && typeof registered.handler === 'function') {
    const rr = fakeRes()
    const st = registered.handler({ method: 'GET', headers: {}, url: mod.LITE_ROUTE }, rr.res, { principal })
    const written = rr.out.ended ? rr.out.status : undefined
    // 仓库内组装环境里插件旁没有 dsh-web-frontend 模板 → 404（原生回退）；核心包内应 200。
    if (written !== 200 && written !== 404) bad('RT_APPLY_HANDLER', `注册的 handler 应写出 200 或模板缺失 404，实际 ${written}`)
    if (written === 200 && !rr.out.body.toString('utf8').includes('__DSH_BOOT__')) bad('RT_APPLY_HANDLER_BODY', 'handler 200 响应应含 __DSH_BOOT__')
    if (st !== undefined && st !== written) bad('RT_APPLY_HANDLER_RET', 'handler 返回码应与写出状态一致')
  }
  void disposed
  return v
}

function findStockTemplate() {
  const work = join(ROOT, 'dist', 'core', 'work')
  if (!existsSync(work)) return undefined
  for (const d of readdirSync(work)) {
    const p = join(work, d, 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'dist', 'index.html')
    if (existsSync(p)) return readFileSync(p, 'utf8')
  }
  return undefined
}

export async function runAll() {
  const v = evaluateStatic()
  const mod = await import(pathToFileURL(join(ROOT, PLUGIN_INDEX)).href)
  const stockTemplate = findStockTemplate()
  const rt = await runtimeChecks(mod, stockTemplate ? { template: stockTemplate } : {})
  const extra = []
  if (stockTemplate) {
    // 真实上游模板也满足最小 lite 渲染不变量
    const built = mod.buildLiteGraph(buildFixtureGraph().graph)
    if (built.ok) {
      const html = mod.renderLitePage(stockTemplate, built.graph)
      if (!html.includes('<base href="/">') || !html.includes('type="module"') || !html.includes('__DSH_BOOT__')) {
        extra.push({ code: 'RT_STOCK_TEMPLATE', msg: '真实 stock index.html 渲染后缺 base/module/__DSH_BOOT__' })
      }
    }
  }
  return { violations: [...v, ...rt, ...extra], hasStockTemplate: Boolean(stockTemplate), mod }
}

// ── 变异自测 ──
async function selfTest() {
  const base = await runAll()
  if (base.violations.length > 0) {
    console.error('FAIL R51-4 settings-lite baseline violations:')
    for (const x of base.violations) console.error(` - [${x.code}] ${x.msg}`)
    process.exit(1)
  }
  const ok = []
  const fail = []
  const expectRed = async (name, code, mutator) => {
    const result = await mutator()
    const hit = result.violations.some((x) => x.code === code || (Array.isArray(code) && code.includes(x.code)))
    if (hit) ok.push(name)
    else fail.push(`${name} → 期望 ${code}，实际 [${result.violations.map((x) => x.code).join(',') || '无'}]`)
  }
  const withOverride = (file, mutateFn) => {
    const src = readDefault(file)
    const mutated = mutateFn(src)
    if (mutated === src) throw new Error(`mutation no-op: ${file}`)
    return { violations: evaluateStatic(new Map([[file, mutated]])) }
  }
  const withMutation = (mutateFn) => {
    const clone = { ...base.mod }
    for (const key of Object.keys(clone)) if (typeof clone[key] === 'function') clone[key] = clone[key].bind(clone)
    mutateFn(clone)
    return runtimeChecks(clone, {}).then((violations) => ({ violations }))
  }

  // 插件源码变异
  await expectRed('idx-no-graphFor', 'IDX_GRAPH_FOR', () => withOverride(PLUGIN_INDEX, (s) => s.replace('clientModules.graphFor(peer.principal)', 'clientModules.graph()')));
  await expectRed('idx-anon-auth', 'IDX_AUTH', () => withOverride(PLUGIN_INDEX, (s) => s.replace("path: LITE_ROUTE,\n        auth: 'required'", "path: LITE_ROUTE,\n        auth: 'anonymous'")));
  await expectRed('idx-no-base', 'IDX_BASE', () => withOverride(PLUGIN_INDEX, (s) => s.replace("let head = '<base href=\"/\">'", "let head = ''")));
  await expectRed('idx-no-lite-flag', 'IDX_LITE_FLAG', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll('__DSHM_SETTINGS_LITE__', '__X__')));
  await expectRed('idx-no-store', 'IDX_NO_STORE', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll("'Cache-Control': 'no-store'", "'Cache-Control': 'max-age=60'")));
  await expectRed('idx-missing-seed', 'IDX_SEED_MISSING', () => withOverride(PLUGIN_INDEX, (s) => s.replace("'@deepseek-ai/dsh-api-remotes'", "'@deepseek-ai/other'")));
  await expectRed('idx-no-conflict', 'IDX_CONFLICT_MISSING', () => withOverride(PLUGIN_INDEX, (s) => s.replace("'@deepseek-ai/dsh-client-ui-settings-general'", "'@deepseek-ai/other-conflict'")));
  await expectRed('idx-json-no-escape', 'IDX_ESCAPE_JSON', () => withOverride(PLUGIN_INDEX, (s) => s.replaceAll(".replaceAll('<', '\\\\u003c')", '')));
  await expectRed('idx-leak-error', 'IDX_ERROR_LEAK', () => withOverride(PLUGIN_INDEX, (s) => s.replace("sendText(res, 404, 'not found')\n    return 404\n  }\n  const template", "sendText(res, 404, String(error?.message))\n    return 404\n  }\n  const template")));
  // 极小 client 变异
  await expectRed('client-no-guard', 'CLI_FLAG_GUARD', () => withOverride(PLUGIN_CLIENT, (s) => s.replace('if (globalThis.__DSHM_SETTINGS_LITE__ !== true) { return; }', '')));
  await expectRed('client-wrong-slot', 'CLI_RENDER_SLOT', () => withOverride(PLUGIN_CLIENT, (s) => s.replace("renderSlot('settings.section', { close }, { only: id })", "renderSlot('settings.section', {}, {})")));
  await expectRed('client-scope', 'CLI_SCOPE', () => withOverride(PLUGIN_CLIENT, (s) => s.replace("name: SECTION_VIEW_FACTORY,\n\t\t\t\tscope: 'root',", "name: SECTION_VIEW_FACTORY,\n\t\t\t\tscope: 'panel',")));
  // 注册变异
  await expectRed('profile-remove-insert', 'PROFILE_INSERT', () => withOverride(PROFILE, (s) => s.replace(/- insert:\s*\n\s*- id: dshm-settings-lite\s*\n\s*name: '@deepseek-ai\/dshm-settings-lite'/, '')));
  await expectRed('profile-after-user-rows', 'PROFILE_POSITION', () => withOverride(PROFILE, (s) => {
    const block = "- insert:\n    - id: dshm-settings-lite\n      name: '@deepseek-ai/dshm-settings-lite'\n";
    return `${s.replace(block, '')}\n${block}`;
  }));
  await expectRed('pack-remove', 'PACK_REGISTER', () => withOverride(PACK_CORE, (s) => s.replace("{ name: '@deepseek-ai/dshm-settings-lite', dir: 'dshm-settings-lite' },", '')));
  // ArkTS 变异（R52-5：默认开启后，默认值改回 false / 非严格读取 / 默认路径不返回 lite 地址都必须判红）
  await expectRed('flag-off', ['HELPER_FLAG_DEFAULT_ON', 'HELPER_FLAG_OFF'], () => withOverride(HELPER, (s) => s.replace('DESKTOP_SETTINGS_LITE_ENABLED: boolean = true', 'DESKTOP_SETTINGS_LITE_ENABLED: boolean = false')));
  await expectRed('flag-not-strict', 'HELPER_FLAG_STRICT', () => withOverride(HELPER, (s) => s.replace('return DESKTOP_SETTINGS_LITE_ENABLED === true;', 'return DESKTOP_SETTINGS_LITE_ENABLED !== false;')));
  await expectRed('url-no-return-candidate', 'HELPER_URL_RETURN', () => withOverride(HELPER, (s) => s.replace("if (desktopSettingsLiteOrigin(candidate) !== origin) {\n    return '';\n  }\n  return candidate;", "if (desktopSettingsLiteOrigin(candidate) !== origin) {\n    return '';\n  }\n  return '';")));
  await expectRed('helper-no-flag-gate', 'HELPER_FLAG_GATE', () => withOverride(HELPER, (s) => s.replace("if (!desktopSettingsLiteEnabled()) {\n    return '';\n  }", '')));
  await expectRed('helper-no-origin', 'HELPER_SAME_ORIGIN', () => withOverride(HELPER, (s) => s.replace('if (parsed.origin !== hostOrigin) {\n      return \'\';\n    }', '')));
  await expectRed('helper-no-path', 'HELPER_PATH', () => withOverride(HELPER, (s) => s.replace('if (parsed.pathname !== DESKTOP_SETTINGS_LITE_ROUTE) {\n      return \'\';\n    }', '')));
  await expectRed('helper-creds', 'HELPER_CREDS', () => withOverride(HELPER, (s) => s.replaceAll('if (!parsed.hostname || parsed.username || parsed.password) {\n      return \'\';\n    }', '')));
  await expectRed('pane-no-lite-prop', 'PANE_LITE_PROP', () => withOverride(PANE, (s) => s.replace('liteSettingsUrl: this.settingsLiteUrl(),', '')));
  await expectRed('pane-drop-share-storage', 'PANE_KEEP_SHARE_STORAGE', () => withOverride(PANE, (s) => s.replace('shareOriginalWebStorage: true,\n        // R51-4', '// R51-4')));
  await expectRed('pane-second-mount', 'PANE_SINGLE_MOUNT', () => withOverride(PANE, (s) => s.replace('private pluginOriginalSection() {', 'private pluginOriginalSection() {\n    if (false) { DesktopNativePluginSurface({}); }')));
  await expectRed('surface-no-fail-intercept', 'SURF_FAIL_INTERCEPT', () => withOverride(SURFACE, (s) => s.replace("if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('failed')) { return; }", '')));
  await expectRed('surface-no-http-fallback', 'SURF_HTTP', () => withOverride(SURFACE, (s) => s.replace("if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('http-' + event.response.getResponseCode())) { return; }", '')));
  await expectRed('surface-no-timeout', 'SURF_TIMEOUT', () => withOverride(SURFACE, (s) => s.replace("this.tryLiteSettingsFallback('timeout');", '')));
  await expectRed('surface-no-exhausted', 'SURF_FB_EXHAUST', () => withOverride(SURFACE, (s) => s.replace('this.liteSettingsExhausted = true;', '')));
  await expectRed('surface-dispose-no-clear', 'SURF_DISPOSE_CLEAR', () => withOverride(SURFACE, (s) => s.replace('this.resetCommandMenuSearchLocal();\n    this.cancelSurfaceHandshake();\n    this.clearLiteSettingsDeadline();', 'this.resetCommandMenuSearchLocal();\n    this.cancelSurfaceHandshake();')));
  await expectRed('surface-no-protocol', 'SURF_PROTOCOL', () => withOverride(SURFACE, (s) => s.replaceAll("this.tryLiteSettingsFallback('protocol-' + snapshot.error)", '')));
  await expectRed('surface-mode-ungated', 'SURF_TARGET_MODE', () => withOverride(SURFACE, (s) => s.replace("if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || !this.shareOriginalWebStorage) { return ''; }", '')));
  // 运行时变异
  await expectRed('rt-drop-third-party', 'RT_MISS_CLIENT', () => withMutation((m) => { m.buildLiteGraph = (g) => { const r = base.mod.buildLiteGraph(g); if (r.ok) r.graph.entries = r.graph.entries.filter((e) => e.id !== 'deveco-code'); return r } }));
  await expectRed('rt-batch-multi', 'RT_BATCH_MULTI', () => withMutation((m) => { m.buildLiteGraph = (g) => { const r = base.mod.buildLiteGraph(g); if (r.ok && r.graph.batches.length > 1) { r.graph.batches[1].entries.push('x'); } return r } }));
  await expectRed('rt-batch-url', 'RT_BATCH_URL', () => withMutation((m) => { m.buildLiteGraph = (g) => { const r = base.mod.buildLiteGraph(g); if (r.ok && r.graph.batches[1]) r.graph.batches[1].url = 'plugins/??combo&rev=x'; return r } }));
  await expectRed('rt-no-html-escape', 'RT_HTML_ESCAPE', () => withMutation((m) => { m.renderLitePage = (t, g) => base.mod.renderLitePage(t, g).replaceAll('\\u003c', '<') }));
  await expectRed('rt-no-base-render', 'RT_HTML_BASE', () => withMutation((m) => { m.renderLitePage = (t, g) => base.mod.renderLitePage(t, g).replace('<base href="/">', '') }));
  await expectRed('rt-handler-anon-200', 'RT_H_401', () => withMutation((m) => { const orig = m.handleLiteRequest; m.handleLiteRequest = (req, res, peer, ctx, o) => orig(req, res, peer === undefined ? { principal: undefined } : peer, ctx, o) }));
  await expectRed('rt-handler-no-store', 'RT_H_CACHE', () => withMutation((m) => { m.handleLiteRequest = (req, res, peer, ctx, o) => { const origWrite = res.writeHead; res.writeHead = (s, h) => origWrite.call(res, s, { ...h, 'Cache-Control': 'public' }); return base.mod.handleLiteRequest(req, res, peer, ctx, o) } }));
  await expectRed('rt-no-conflict', 'RT_CONFLICT', () => withMutation((m) => { m.buildLiteGraph = (g) => { const r = base.mod.buildLiteGraph(g); if (r.ok === false && r.reason === 'settings-provider-conflict') { return { ok: true, graph: { rev: '0000000000000000', entries: [], batches: [] }, stats: {} } } return r } }));

  if (fail.length > 0) {
    console.error('FAIL R51-4 settings-lite gate self-test:')
    for (const x of fail) console.error(` - ${x}`)
    process.exit(1)
  }
  console.log(`PASS R51-4 settings-lite gate self-test：${ok.length} 项变异全部被拦下（源码/注册/client/ArkTS/运行时）`);
}

const invokedDirectly = process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly && process.argv.includes('--self-test')) {
  await selfTest();
} else if (invokedDirectly) {
  const res = await runAll();
  if (res.violations.length) {
    console.error(`FAIL R51-4 轻量设置专用入口门禁：${res.violations.length} 项违规`);
    for (const x of res.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  console.log('PASS R51-4 轻量设置专用入口门禁：宿主子图/每 entry 自成 batch+原 url/极小工厂/注册/ArkTS 默认开（R52-5 真机通过）+lite 回退(超时-401-404-FAILED-协议)/401-404 不泄露 全部锁定');
}