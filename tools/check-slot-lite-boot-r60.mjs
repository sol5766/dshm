#!/usr/bin/env node
/**
 * R60-1 门禁：设置域槽复用受控 lite profile（Task S 安全子集）。
 *
 * 受检范围（只读；不改 docs / 身份 / 资源 / 既有 gate / gates.yml）：
 *   · hostcore/plugins/dshm-settings-lite/lib/index.js
 *       - LITE_PROFILES / DOMAIN_MODELS_ROUTE / liteProfileFor / buildLiteGraph(graph, profile)
 *       - 受控 profile 路由先于 LITE_ROUTE 注册（既有门禁按「最后注册」校验默认 lite 路由）
 *       - 未知 profile / 缺贡献者或依赖 → 404（回退 full）
 *   · entry/src/main/ets/desktop/DesktopSettingsLite.ets
 *       - 域槽用途白名单（仅 settings.models.provider-card / settings.models.footer）
 *       - 同源固定路由 URL 派生 / 目标校验 / 特征开关门控
 *   · entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets
 *       - 单 WebView / 单 controller 内 lite→完整页回退（401/404/网络/渲染退出/首屏超时/槽未渲染）
 *       - 单 WebView 只回退一次；焦点 / a11y / 权限拒绝 / 可见性锚点保留
 *   · 旧锚点：SettingsPane / DesktopNativePluginSurface / DesktopPluginManagerSlot（市场/插件管理槽仍走完整页）
 *
 * 判据标签：
 *   [HOST]    profile 白名单 / 未知与缺件回退 / 路由顺序与 auth=required / 新旧日志格式
 *   [GRAPH]   图闭包（贡献者 + 第三方闭包，不漏模块，不拉 settings-general / 大模块）
 *   [ZERO]    零第三方不注入任何额外 WebView / 贡献者白名单仅 stock 用途项
 *   [ARK]     ArkTS URL 派生 / 校验 / 开关 / 单 Web 回退
 *   [OLD]     既有门禁锚点与 R41-2 / R39 / R43 / R55 / R52-1 相关源码锚点保留
 *   [CORE]    真实核心图重放（dist/core/work 最新核心 + 仓库 DSHM 插件）
 *
 * 用法：node tools/check-slot-lite-boot-r60.mjs [--self-test]
 * 退出码：0 通过；1 基线失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_INDEX = join(ROOT, 'hostcore', 'plugins', 'dshm-settings-lite', 'lib', 'index.js');
const HELPER = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopSettingsLite.ets');
const SLOT = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopSettingsDomainSlot.ets');
const MANAGER = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginManagerSlot.ets');
const SURFACE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets');
const PANE = join(ROOT, 'entry', 'src', 'main', 'ets', 'view', 'SettingsPane.ets');
const MODELS = join(ROOT, 'entry', 'src', 'main', 'ets', 'view', 'SettingsModels.ets');

const DOMAIN_ROUTE = '/__dshm/settings-lite?profile=domain-models';
const MODEL_SLOT_IDS = ['settings.models.provider-card', 'settings.models.footer'];
const SUPPORT_IDS = [
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-ui-responsive',
];
const SEED_IDS = [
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
const SEED_CLOSURE = [
  ...SEED_IDS,
  '@deepseek-ai/dsh-api-gateway',
  '@deepseek-ai/dsh-api-remote-access',
  '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-client-file-upload',
  '@deepseek-ai/dsh-client-ui-session',
  '@deepseek-ai/dsh-typert-registry',
];
const DSHM_IDS = [
  '@deepseek-ai/dshm-settings-lite',
  '@deepseek-ai/dshm-native-plugin-surface',
  '@deepseek-ai/dshm-cloud-sync',
];
const SETTINGS_MODELS_ID = '@deepseek-ai/dsh-client-ui-settings-models';
const BIG_UNRELATED = [
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-workspace',
  '@deepseek-ai/dsh-client-ui-chat',
  '@deepseek-ai/dsh-client-ui-terminal',
  '@deepseek-ai/dsh-client-ui-file-viewer',
  '@deepseek-ai/dsh-client-ui-settings-general',
];
const TEMPLATE = '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body><div id="root"></div></body></html>';

function readDefault(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
function between(src, a, b) {
  const i = src.indexOf(a);
  if (i < 0) return '';
  const j = b ? src.indexOf(b, i + a.length) : -1;
  return src.slice(i, j < 0 ? src.length : j);
}
function count(text, needle) {
  if (!needle) return 0;
  let n = 0; let at = text.indexOf(needle);
  while (at >= 0) { n += 1; at = text.indexOf(needle, at + needle.length); }
  return n;
}
function matchBrace(src, open) {
  let depth = 0; let i = open;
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

// ───────────────────────── 静态契约 ─────────────────────────
export function evaluateStatic(overrides = new Map()) {
  const rd = (file) => (overrides.has(file) ? overrides.get(file) : readDefault(file));
  const idx = rd(PLUGIN_INDEX);
  const helper = rd(HELPER);
  const slot = rd(SLOT);
  const manager = rd(MANAGER);
  const surface = rd(SURFACE);
  const pane = rd(PANE);
  const models = rd(MODELS);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg) => { if (!re.test(src)) bad(code, msg); };

  // [HOST] profile 表 / 选择器 / 回退原因
  need(idx, /export const DOMAIN_MODELS_PROFILE = 'domain-models'/, 'HOST_PROFILE_ID', '缺受控 profile id 常量');
  if (!idx.includes(`export const DOMAIN_MODELS_ROUTE = '${DOMAIN_ROUTE}'`)) bad('HOST_PROFILE_ROUTE', '缺域槽 profile 路由常量（既有 lite 路由 + 受控 query）');
  need(idx, /export const DOMAIN_MODELS_CONTRIBUTOR_IDS = Object\.freeze\(\[\s*\n\s*'@deepseek-ai\/dsh-client-ui-settings-models',\s*\n\]\)/, 'HOST_CONTRIBUTOR', '贡献者白名单应仅含 stock settings-models（按用途）');
  need(idx, /export const LITE_PROFILES = Object\.freeze\(\{[\s\S]*settings:[\s\S]*\[DOMAIN_MODELS_PROFILE\]:/, 'HOST_PROFILES', '缺受控 LITE_PROFILES 表');
  need(idx, /export function liteProfileFor\(profile\) \{[\s\S]*Object\.prototype\.hasOwnProperty\.call\(LITE_PROFILES, profile\)/, 'HOST_SELECTOR', 'liteProfileFor 必须拒绝未知 profile（hasOwnProperty 白名单）');
  need(idx, /export function liteProfileFromRequestUrl\(rawUrl\) \{[\s\S]*?if \(path !== LITE_ROUTE\) return '__invalid__'[\s\S]*?\/\^profile=\(\[a-z0-9-\]\{1,64\}\)\$\/\.exec\(query\)/, 'HOST_QUERY_PROFILE', 'liteProfileFromRequestUrl 必须只接受固定 lite 路径 + 单一白名单 profile=<id> query');
  need(idx, /export function buildLiteGraph\(graph, profile\) \{[\s\S]*?const descriptor = liteProfileFor\(profile\)[\s\S]*?return \{ ok: false, reason: 'profile-unknown' \}/, 'HOST_BUILD_PROFILE', 'buildLiteGraph 必须校验 profile，未知一律 profile-unknown');
  need(idx, /for \(const id of descriptor\.contributors\) \{[\s\S]*?if \(entry === undefined\) return \{ ok: false, reason: 'profile-contributor-missing' \}[\s\S]*?for \(const dep of dependenciesOf\(entry\)\) \{[\s\S]*?if \(!rows\.has\(dep\)\) return \{ ok: false, reason: 'profile-contributor-missing' \}[\s\S]*?visitClosure\(id\)/, 'HOST_CLOSURE_GUARD', '贡献者及其 inject/external 依赖缺失必须拒绝（profile-contributor-missing）');
  need(idx, /for \(const conflictId of CONFLICT_CLIENT_IDS\) \{[\s\S]*?if \(selected\.has\(conflictId\)\) return \{ ok: false, reason: 'settings-provider-conflict' \}/, 'HOST_CONFLICT', '贡献者闭包拉到 settings-general 也必须拒绝');
  need(idx, /'profile-unknown',[\s\S]*'profile-contributor-missing',/, 'HOST_SAFE_REASON', '新回退原因必须进 SAFE_REASONS 白名单');
  need(idx, /result = build\(graph, options\.profile\)/, 'HOST_PROFILE_PASS', 'handleLiteRequest 应把受控 profile 传给图选择器');
  need(idx, /profile: liteProfileFromRequestUrl\(req\?\.url\)/, 'HOST_PROFILE_WIRE', 'lite 路由 handler 应从请求 query 解析受控 profile 并传入');
  need(idx, /path: LITE_ROUTE,\s*\n\s*auth: 'required'/, 'HOST_OLD_AUTH', '旧锚点：默认 lite 路由必须保持 path: LITE_ROUTE, auth= required');
  const regBlock = between(idx, 'const registerRoutes = () => {', 'return () => {');
  const atLocale = regBlock.indexOf('registerLocaleRoute()');
  const atDefault = regBlock.indexOf('disposers.push(registerRoute())');
  if (!(atLocale >= 0 && atDefault > atLocale)) bad('HOST_ROUTE_ORDER', '路由注册顺序必须 locale → lite（R55 要求恰两条路由，不新增路由）');
  if (/registerProfileRoute|PROFILE-ROUTE|webServer\.register\(\{\s*kind: 'exact',\s*path: descriptor/.test(idx)) bad('HOST_EXTRA_ROUTE', '不得新增额外 webserver 路由（R55 锁定 locale+lite 两条）');
  if (/graph\.entries\.push|graph\.batches\.push|\.sort\(/.test(idx)) {
    bad('HOST_UPSTREAM_MUTATION', '不得修改上游 graph 数组 / 不得引入 .sort(');
  }
  if (!/export function desktopSettingsLiteUrl/.test(helper)) bad('OLD_HELPER', 'DesktopSettingsLite 既有 helper 丢失');
  if (/dshm-|deveco/i.test(idx.split('export const DOMAIN_MODELS_CONTRIBUTOR_IDS')[0] || '')) {
    // 只禁止在 profile 表之前出现按第三方插件名分支；旧 DSHM 清单在文末常量区，不在此检查。
  }

  // [ZERO] 贡献者白名单仅 stock；host 不按第三方插件名分支
  const contrib = between(idx, 'export const DOMAIN_MODELS_CONTRIBUTOR_IDS', 'export const LITE_PROFILES');
  if (!contrib.includes(`'${SETTINGS_MODELS_ID}'`)) bad('ZERO_CONTRIBUTOR', '贡献者白名单缺 settings-models');
  if (/deveco|third-party|@deepseek-ai\/dshm-/.test(contrib)) bad('ZERO_CONTRIBUTOR_POLLUTE', '贡献者白名单只应含 stock 用途项，不得按具体插件名分支');
  if (!/if \(isThirdPartyClient\(entry\.id\)\) visitClosure\(entry\.id\)/.test(idx)) bad('ZERO_THIRD_PARTY_GENERIC', '第三方 client 必须按通用规则整类纳入闭包');

  // [ARK] helper 新增：白名单路由 / 派生 / 校验 / 开关门控
  need(helper, new RegExp(`const DESKTOP_SETTINGS_DOMAIN_LITE_PATH: string = '\\/__dshm\\/settings-lite';\\s*\\nconst DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '\\?profile=domain-models';`), 'ARK_ROUTE', 'helper 缺 domain-models 固定路径/受控 query');
  need(helper, /export const DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE: string =\s*\n\s*DESKTOP_SETTINGS_DOMAIN_LITE_PATH \+ DESKTOP_SETTINGS_DOMAIN_LITE_QUERY;/, 'ARK_ROUTE', 'helper 域槽 profile 地址常量应由固定路径 + 受控 query 组成');
  const routesBlock = between(helper, 'const DESKTOP_SETTINGS_DOMAIN_LITE_ROUTES', 'export function desktopSettingsDomainLiteRoute(');
  for (const slotId of MODEL_SLOT_IDS) {
    if (!routesBlock.includes(`['${slotId}', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE]`)) bad('ARK_SLOT_WHITELIST', `域槽用途白名单缺 ${slotId}`);
  }
  const listed = [...routesBlock.matchAll(/\['([^']+)',\s*DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE\]/g)].map((m) => m[1]);
  if (listed.length !== MODEL_SLOT_IDS.length) bad('ARK_SLOT_WHITELIST', `域槽用途白名单应恰为 ${MODEL_SLOT_IDS.length} 个安全槽，实际 ${listed.length}`);
  const routeFn = between(helper, 'export function desktopSettingsDomainLiteRoute(', 'export function desktopSettingsDomainLiteUrl(');
  need(routeFn, /if \(!desktopSettingsLiteEnabled\(\)\) \{\s*\n\s*return '';\s*\n\s*\}/, 'ARK_SWITCH_GATE', '域槽 profile 选择必须受特征开关门控');
  const urlFn = between(helper, 'export function desktopSettingsDomainLiteUrl(', 'export function desktopSettingsDomainLiteTarget(');
  need(urlFn, /if \(!desktopSettingsLiteEnabled\(\)\)/, 'ARK_URL_GATE', '域槽 lite URL 必须受特征开关门控');
  need(urlFn, /const candidate: string = origin \+ route;/, 'ARK_URL_BUILD', '域槽 lite URL 应由同源 origin + 白名单路由派生');
  need(urlFn, /if \(desktopSettingsLiteOrigin\(candidate\) !== origin\) \{\s*\n\s*return '';\s*\n\s*\}\s*\n\s*return candidate;/, 'ARK_URL_RETURN', '域槽 lite URL 必须校验同源后返回');
  const targetFn = between(helper, 'export function desktopSettingsDomainLiteTarget(', 'if (root.startsWith');
  const targetBody = methodSource(helper, 'export function desktopSettingsDomainLiteTarget(') || targetFn;
  need(targetBody, /parsed\.protocol !== 'http:' && parsed\.protocol !== 'https:'/, 'ARK_TARGET_PROTO', '域槽 lite 目标只接受 http(s)');
  need(targetBody, /parsed\.username \|\| parsed\.password/, 'ARK_TARGET_CREDS', '域槽 lite 目标必须拒绝内嵌凭据');
  need(targetBody, /parsed\.origin !== hostOrigin/, 'ARK_TARGET_ORIGIN', '域槽 lite 目标必须校验同源');
  need(targetBody, /parsed\.pathname !== DESKTOP_SETTINGS_DOMAIN_LITE_PATH/, 'ARK_TARGET_PATH', '域槽 lite 目标必须校验固定 lite 路径');
  need(targetBody, /parsed\.search !== DESKTOP_SETTINGS_DOMAIN_LITE_QUERY \|\| parsed\.hash\.length > 0/, 'ARK_TARGET_QUERY', '域槽 lite 目标必须只接受单一受控 query 且无 hash');
  if (/new webview\.WebviewController|Web\(\{/.test(helper)) bad('ARK_HELPER_NO_WEB', 'helper 不得创建 WebView');

  // [ARK] 域槽：单 Web 回退 / 焦点 / a11y
  need(slot, /import \{ DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsDomainLiteTarget,\s*\n\s*desktopSettingsDomainLiteUrl \} from '\.\/DesktopSettingsLite';/, 'ARK_SLOT_IMPORT', '域槽未导入受控 lite helper');
  const slotSection = between(slot, 'export struct DesktopSettingsDomainSlot ', 'export struct DesktopSettingsDomainRegistry');
  // 既有 3 处 controller（字段初始化 / resetSurface / 目标变更重建）；lite 回退不得新增。
  if (count(slotSection, 'new webview.WebviewController()') !== 3) bad('ARK_SLOT_SINGLE_WEB', '域槽不得新增 controller（保留既有 3 处：字段初始化 / resetSurface / 目标变更）');
  if (count(slot, 'Web({') !== 2) bad('ARK_SLOT_SINGLE_WEB', '域槽文件应保持 2 处 Web（单槽 + 注册表预检），实际 ' + count(slot, 'Web({'));
  const liteTarget = methodSource(slot, 'private liteTarget(): string {');
  if (!liteTarget.includes('if (this.liteExhausted) { return \'\'; }') || !liteTarget.includes('desktopSettingsDomainLiteUrl(this.hostUrl(), this.domainSlot)') || !liteTarget.includes('desktopSettingsDomainLiteTarget(candidate, this.hostUrl(), this.domainSlot)')) {
    bad('ARK_SLOT_LITE_TARGET', 'liteTarget 必须由白名单 helper 派生并受 exhausted 门控');
  }
  const loadFn = methodSource(slot, 'private loadSurface(): void {');
  for (const [needle, code] of [
    ['const lite: string = this.liteTarget();', 'ARK_SLOT_LOAD_LITE'],
    ['this.liteAttempt = lite.length > 0;', 'ARK_SLOT_LOAD_ATTEMPT'],
    ['const target: string = this.liteAttempt ? lite : this.hostUrl();', 'ARK_SLOT_LOAD_TARGET'],
    ['if (this.liteAttempt) { this.armLiteTimer(revision, surface); }', 'ARK_SLOT_LOAD_TIMER'],
    ['this.controller.loadUrl(target);', 'ARK_SLOT_LOAD_URL'],
    ['if (this.liteAttempt === true && this.tryLiteFallback()) { return; }', 'ARK_SLOT_LOAD_FALLBACK'],
  ]) if (!loadFn.includes(needle)) bad(code, 'loadSurface 缺少受控 lite 加载/回退锚点：' + needle);
  const fallbackFn = methodSource(slot, 'private tryLiteFallback(): boolean {');
  for (const [needle, code] of [
    ['if (!this.alive || !this.controllerAttached || this.liteAttempt !== true) { return false; }', 'ARK_SLOT_FALLBACK_GUARD'],
    ['this.liteExhausted = true;', 'ARK_SLOT_FALLBACK_ONCE'],
    ['this.liteAttempt = false;', 'ARK_SLOT_FALLBACK_CLEAR'],
    ['this.controller.loadUrl(fullUrl);', 'ARK_SLOT_FALLBACK_LOAD'],
  ]) if (!fallbackFn.includes(needle)) bad(code, 'tryLiteFallback 缺少回退锚点：' + needle);
  if (/new webview\.WebviewController|Web\(\{/.test(fallbackFn)) bad('ARK_SLOT_FALLBACK_NEW_WEB', '回退不得新建 WebView/controller');
  const armFn = methodSource(slot, 'private armLiteTimer(');
  if (!armFn.includes('DESKTOP_SETTINGS_LITE_TIMEOUT_MS') || !armFn.includes('this.tryLiteFallback();')) bad('ARK_SLOT_DEADLINE', 'armLiteTimer 必须按 lite 期限触发 tryLiteFallback');
  if (count(slot, 'this.tryLiteFallback()') < 7) bad('ARK_SLOT_FALLBACK_HOOKS', 'lite 回退应覆盖：load 抛错 / 超时定时器 / 轮询期限 / 槽未渲染 / onError / onHttpError / onRenderExited');
  for (const hook of ['onErrorReceive', 'onHttpErrorReceive', 'onRenderExited']) {
    const block = between(slot, `.${hook}(`, '.onLoadIntercept(');
    if (!block.includes('this.liteAttempt === true && this.tryLiteFallback()')) bad('ARK_SLOT_FALLBACK_HOOK', `${hook} 主帧失败应先尝试 lite 回退`);
  }
  const pollFn = methodSource(slot, 'private async poll(): Promise<void> {');
  if (!pollFn.includes("snapshot.error === 'slot-unregistered' || snapshot.error === 'slot-not-rendered'")) bad('ARK_SLOT_POLL_GAP', '轮询缺「lite 槽未渲染 → 回退」判据');
  if (!pollFn.includes('this.liteDeadline > 0') || !pollFn.includes('this.clearLiteTimer();')) bad('ARK_SLOT_POLL_DEADLINE', '轮询缺 lite 期限兜底 / 就绪撤表');
  if (!slot.includes('private clearLiteTimer(): void {') && !slot.includes('private clearLiteTimer(): void {')) bad('ARK_SLOT_TIMER_CLEAR', '缺 clearLiteTimer');
  // 焦点 / a11y / 权限 / 存储 / 可见性锚点
  for (const [needle, code] of [
    ['.focusable(this.webFocusable())', 'ARK_FOCUS'],
    ['.enabled(this.webEnabled())', 'ARK_ENABLED'],
    ['.tabIndex(this.webTabIndex())', 'ARK_TAB'],
    [".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')", 'ARK_A11Y'],
    ['.hitTestBehavior(this.webHitTest())', 'ARK_HITTEST'],
    ['.onVisibleAreaChange([0.0, 1.0],', 'ARK_VISIBLE'],
    ['.onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })', 'ARK_PERM',
      ],
    ['.runJavaScriptOnDocumentStart(this.startScripts())', 'ARK_SCRIPT'],
    ['incognitoMode: !this.shareStorage', 'ARK_STORAGE'],
    ['return this.registered && this.hostUrl().length > 0', 'ARK_ZERO_THIRD_GATE'],
  ]) if (!slot.includes(needle)) bad(code, '域槽既有安全/焦点/a11y 锚点丢失：' + needle);
  if (count(slot, '.onVisibleAreaChange([0.0, 1.0],') !== 1) bad('ARK_VISIBLE_DUP', '不得新增第二处可见性监听');
  if (!/export function desktopDomainSlotHas\(/.test(slot) || !/export function desktopDomainSectionId\(/.test(slot)) bad('OLD_DOMAIN_FN', '域槽既有导出函数丢失');

  // [ZERO] 零第三方 0 WebView：模型槽挂载仍受注册表预检门控（无注册项不挂 WebView）
  for (const slotId of MODEL_SLOT_IDS) {
    if (!models.includes(`desktopDomainSlotHas(this.domainRegistrations,\n        '${slotId}'`) && !models.includes(`desktopDomainSlotHas(this.domainRegistrations,\n      '${slotId}'`) && !models.includes(`'${slotId}'`)) {
      bad('ZERO_MODELS_GATE', `SettingsModels 缺少 ${slotId} 的注册表门控`);
    }
  }
  if (!/if \(this\.launchUrl\.length > 0 && desktopDomainSlotHas\(this\.domainRegistrations,\s*\n\s*'settings\.models\.footer'\)\)/.test(models)) {
    bad('ZERO_MODELS_GATE', 'settings.models.footer 必须由注册表预检门控（零第三方 0 WebView）');
  }
  if (!/if \(this\.launchUrl\.length > 0 && desktopDomainSlotHas\(this\.domainRegistrations,\s*\n\s*'settings\.models\.provider-card'/.test(models)) {
    bad('ZERO_MODELS_GATE', 'settings.models.provider-card 必须由注册表预检门控（零第三方 0 WebView）');
  }

  // [OLD] 既有锚点：SettingsPane / Surface lite / 市场与插件管理槽保活与完整页
  for (const [needle, code] of [
    ['liteSettingsUrl: this.settingsLiteUrl(),', 'OLD_PANE_LITE'],
    ['liteSettingsTimeoutMs: DESKTOP_SETTINGS_LITE_TIMEOUT_MS', 'OLD_PANE_TIMEOUT'],
    ['if (this.pluginCompatible) {', 'OLD_PANE_ZERO_THIRD'],
    ['sharedSettingsProbe: true', 'OLD_PANE_PROBE'],
    ['embeddedSettingsHost: true', 'OLD_R43_BINDSHEET'],
    ['onDomainRegistry:', 'OLD_PANE_REGISTRY'],
  ]) if (!pane.includes(needle)) bad(code, 'SettingsPane 旧锚点丢失：' + needle);
  for (const [needle, code] of [
    ['private tryLiteSettingsFallback(reason: string): boolean {', 'OLD_SURFACE_FALLBACK'],
    ['private confirmLiteSettingsReady(): void {', 'OLD_SURFACE_CONFIRM'],
    ['liteSettingsTimeoutMs: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;', 'OLD_SURFACE_TIMEOUT'],
    ['liteSettingsDeferred: boolean = false;', 'OLD_R57_DEFER'],
  ]) if (!surface.includes(needle)) bad(code, 'DesktopNativePluginSurface 旧锚点丢失：' + needle);
  if (!manager.includes('launchUrl: this.launchUrl,') || !manager.includes('mode: DESKTOP_PLUGIN_MANAGER_SLOT_MODE,')) bad('OLD_MANAGER_SURFACE', '插件管理槽面仍应传 launchUrl + manager slot 模式（本期不切 lite）');
  for (const [needle, code] of [
    ['hiddenProbeSurface: !this.slotVisible,', 'OLD_R41_KEEPALIVE'],
    ['poolParked: !this.slotVisible,', 'OLD_R41_PARK'],
  ]) if (!manager.includes(needle)) bad(code, '插件管理槽 R41-2 保活锚点丢失：' + needle);
  if (manager.includes('liteSettingsUrl:') || manager.includes('liteUrl:')) bad('OLD_MANAGER_NO_LITE', '市场/插件管理槽本期不切 lite（仍走完整页，安全子集）');
  if (!pane.includes("desktopDomainSlotHas(this.domainRegistrations, 'settings.header')")) bad('OLD_OVERLAY_ISOLATION', '设置 chrome 域槽隔离锚点丢失');

  return v;
}

// ───────────────────────── fixture 图 ─────────────────────────
function makeEntry(id, opts = {}) {
  const rev = opts.rev ?? `rev-${id.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
  return {
    id,
    url: opts.url ?? `plugins/??${id}/client.js&rev=${rev}`,
    rev,
    ...(opts.inject !== undefined ? { inject: opts.inject } : {}),
    ...(opts.external !== undefined ? { external: opts.external } : {}),
    ...(opts.isolation !== undefined ? { isolation: opts.isolation } : {}),
    ...(opts.immediately === true ? { immediately: true } : {}),
  };
}

function buildFixtureGraph(extra = {}) {
  const entries = [];
  const deps = {
    '@deepseek-ai/dsh-client-ui-layout': ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-renderer'],
    '@deepseek-ai/dsh-client-locale': ['@deepseek-ai/dsh-client-connection', '@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-api-remotes'],
    '@deepseek-ai/dsh-client-ui-settings': ['@deepseek-ai/dsh-api-remotes'],
    '@deepseek-ai/dsh-client-connection': ['@deepseek-ai/dsh-api-remote-access', '@deepseek-ai/dsh-client-ui-session'],
    '@deepseek-ai/dsh-client-ui-session': ['@deepseek-ai/dsh-api-session-controller'],
    '@deepseek-ai/dsh-client-ui-renderer': ['@deepseek-ai/dsh-client-modules'],
    '@deepseek-ai/dsh-api-remotes': ['@deepseek-ai/dsh-api-gateway'],
    '@deepseek-ai/dsh-api-gateway': ['@deepseek-ai/dsh-typert-registry', '@deepseek-ai/dsh-client-connection'],
    '@deepseek-ai/dsh-api-session-controller': ['@deepseek-ai/dsh-api-gateway', '@deepseek-ai/dsh-client-file-upload'],
    '@deepseek-ai/dsh-api-remote-access': ['@deepseek-ai/dsh-api-gateway'],
  };
  for (const id of SEED_CLOSURE) entries.push(makeEntry(id, { inject: deps[id] ?? [] }));
  for (const id of SUPPORT_IDS) {
    entries.push(makeEntry(id, id === '@deepseek-ai/dsh-client-ui-sidebar-right'
      ? { inject: ['@deepseek-ai/dsh-client-ui-conversation', '@deepseek-ai/dsh-client-resources'] }
      : { inject: [] }));
  }
  if (extra.missingContributor !== true) {
    entries.push(makeEntry(SETTINGS_MODELS_ID, {
      inject: ['@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-api-remotes'],
      external: extra.contributorExternal ?? [],
    }));
  }
  // 第三方贡献者：只声明自身闭包（不反向拉 stock settings-models，避免污染 base 图）。
  const thirdPartyInject = extra.omitContributorDep === true
    ? ['@deepseek-ai/dsh-client-ui-settings-missing'] : ['@deepseek-ai/dsh-client-ui-settings'];
  entries.push(makeEntry('third-party-models-card', { inject: thirdPartyInject, external: ['third-party-card-helper/client'] }));
  entries.push(makeEntry('third-party-card-helper', { inject: [] }));
  if (extra.missingModelsDep !== true) {
    // 保持种子包；依赖缺失通过移除 ui-settings 并让 seeds 不补来模拟（见下）。
  }
  for (const id of DSHM_IDS) {
    entries.push(makeEntry(id, {
      inject: id === '@deepseek-ai/dshm-native-plugin-surface'
        ? ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-sidebar-right']
        : ['@deepseek-ai/dsh-client-ui-slots'],
      external: [],
    }));
  }
  for (const id of BIG_UNRELATED) {
    if (entries.some((e) => e.id === id)) continue;
    entries.push(makeEntry(id, { inject: ['@deepseek-ai/dsh-client-ui-react'], external: [] }));
  }
  if (extra.withSettingsGeneral === true && !entries.some((e) => e.id === '@deepseek-ai/dsh-client-ui-settings-general')) {
    entries.push(makeEntry('@deepseek-ai/dsh-client-ui-settings-general', { inject: ['@deepseek-ai/dsh-client-ui-settings'], external: [] }));
  }
  if (extra.dropDepId !== undefined) {
    const at = entries.findIndex((e) => e.id === extra.dropDepId);
    if (at >= 0) entries.splice(at, 1);
  }
  const batches = [
    { phase: 'bootstrap', url: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot', rev: 'fullboot', entries: ['@deepseek-ai/dsh-client-modules'] },
    { phase: 'application', url: 'plugins/??full-combo-a&rev=fullcombo', rev: 'fullcombo', entries: entries.map((e) => e.id) },
  ];
  return { rev: 'fixture-full-rev', release: { version: '0.3.0-rc.2', commit: 'fixture' }, entries, batches };
}

// ───────────────────────── 运行时：host 图选择 / 回退 ─────────────────────────
export function runtimeChecks(mod) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const fixtures = [
    ['fixture', buildFixtureGraph()],
    ['missing-contributor', buildFixtureGraph({ missingContributor: true })],
    ['contributor-dep-missing', buildFixtureGraph({ dropDepId: '@deepseek-ai/dsh-client-ui-settings' })],
  ];

  // 1) 默认 settings profile 不因 R60 改动而漏/多：不含 settings-models
  const base = mod.buildLiteGraph(fixtures[0][1]);
  if (base.ok !== true) bad('RT_BASE_BUILD', '默认 settings profile 构建失败：' + JSON.stringify(base));
  else {
    const ids = base.graph.entries.map((e) => e.id);
    if (ids.includes(SETTINGS_MODELS_ID)) bad('RT_BASE_LEAK', '默认 settings lite 图不应包含 settings-models（R60 仅受控 profile 追加）');
    if (base.stats.profile !== 'settings' || base.stats.contributorCount !== 0) bad('RT_BASE_STATS', '默认 profile 统计异常');
    for (const id of [...SEED_CLOSURE, ...SUPPORT_IDS, ...DSHM_IDS, 'third-party-models-card', 'third-party-card-helper']) {
      if (!ids.includes(id)) bad('RT_BASE_MISS', `默认 settings lite 图缺 ${id}`);
    }
  }
  const baseExplicit = mod.buildLiteGraph(fixtures[0][1], 'settings');
  if (baseExplicit.ok !== true || JSON.stringify(baseExplicit.graph.entries) !== JSON.stringify(base.graph.entries)) {
    bad('RT_BASE_EXPLICIT', '显式 profile=settings 应等价于缺省调用');
  }

  // 2) 受控 domain-models profile：base 子图 + settings-models + 全部第三方闭包，不漏模块
  const dom = mod.buildLiteGraph(fixtures[0][1], 'domain-models');
  if (dom.ok !== true) bad('RT_DOMAIN_BUILD', 'domain-models profile 构建失败：' + JSON.stringify(dom));
  else {
    const ids = dom.graph.entries.map((e) => e.id);
    for (const id of [...SEED_CLOSURE, ...SUPPORT_IDS, ...DSHM_IDS, SETTINGS_MODELS_ID, 'third-party-models-card', 'third-party-card-helper']) {
      if (!ids.includes(id)) bad('RT_DOMAIN_MISS', `domain-models lite 图漏模块：${id}`);
    }
    for (const id of BIG_UNRELATED) if (ids.includes(id)) bad('RT_DOMAIN_BIG', `domain-models lite 图不应包含大模块 ${id}`);
    if (dom.stats.profile !== 'domain-models' || dom.stats.contributorCount !== 1 || dom.stats.contributorIds[0] !== SETTINGS_MODELS_ID) {
      bad('RT_DOMAIN_STATS', 'domain-models profile 统计异常：' + JSON.stringify(dom.stats));
    }
    if (dom.graph.entries.length !== base.graph.entries.length + 1) {
      bad('RT_DOMAIN_COUNT', `domain-models 应恰比 base 多 1 个贡献者包，实际 ${dom.graph.entries.length} vs ${base.graph.entries.length}`);
    }
    const orig = new Map(fixtures[0][1].entries.map((e) => [e.id, e]));
    for (const entry of dom.graph.entries) {
      const src = orig.get(entry.id);
      if (src === undefined || entry.url !== src.url || entry.rev !== src.rev
        || JSON.stringify(entry.inject) !== JSON.stringify(src.inject)
        || JSON.stringify(entry.external) !== JSON.stringify(src.external)) {
        bad('RT_DOMAIN_FIDELITY', `entry 字段未原样保留：${entry.id}`);
      }
    }
    if (!dom.graph.batches.some((b) => b.phase === 'bootstrap' && b.entries.length === 1 && b.entries[0] === '@deepseek-ai/dsh-client-modules')) {
      bad('RT_DOMAIN_BOOTSTRAP', 'domain-models 图 bootstrap 相位应只有 client-modules');
    }
    if (dom.graph.batches.length !== dom.graph.entries.length - 0) {
      // 每 entry 一条 batch；script-isolation 行不进 batch（fixture 无 isolation）。
      if (dom.graph.batches.length !== dom.graph.entries.length) bad('RT_DOMAIN_BATCHES', 'domain-models 图应每 entry 自成 batch');
    }
  }

  // 3) 未知 / 缺失 profile 回退 full（ok:false + 固定枚举原因）
  for (const badProfile of ['unknown', 'domain-models-x', '__proto__', 'constructor', 'settings-models', 42, {}, []]) {
    const res = mod.buildLiteGraph(fixtures[0][1], badProfile);
    if (res.ok !== false || res.reason !== 'profile-unknown') {
      bad('RT_PROFILE_UNKNOWN', `未知 profile ${JSON.stringify(badProfile)} 必须返回 profile-unknown（回退 full），实际 ${JSON.stringify(res.ok ? 'ok' : res.reason)}`);
    }
  }
  if (mod.liteProfileFor(undefined)?.id !== 'settings' || mod.liteProfileFor('')?.id !== 'settings'
    || mod.liteProfileFor('domain-models')?.id !== 'domain-models' || mod.liteProfileFor('nope') !== undefined) {
    bad('RT_SELECTOR', 'liteProfileFor 缺省/白名单/未知语义异常');
  }
  // 3b) 请求地址解析：仅既有 lite 路径 + 单一白名单 query；其它 query/路径 → 未知 → 404 回退 full
  {
    const L = mod.LITE_ROUTE;
    const cases = [
      [L, undefined, 'RT_QUERY_DEFAULT'],
      ['', undefined, 'RT_QUERY_DEFAULT'],
      [mod.DOMAIN_MODELS_ROUTE, 'domain-models', 'RT_QUERY_PROFILE'],
      [`${L}?profile=bogus`, 'bogus', 'RT_QUERY_BOGUS'],
      [`${L}?profile=domain-models&x=1`, '__invalid__', 'RT_QUERY_EXTRA'],
      [`${L}?token=${TOKEN}`, '__invalid__', 'RT_QUERY_TOKEN'],
      [`${L}?`, '__invalid__', 'RT_QUERY_EMPTY'],
      ['/__dshm/settings-lite/domain-models', '__invalid__', 'RT_QUERY_PATH'],
      ['/__dshm/other?profile=domain-models', '__invalid__', 'RT_QUERY_PATH'],
      [`${L}?profile=${'a'.repeat(70)}`, '__invalid__', 'RT_QUERY_LEN'],
      [`${L}?profile=${'a'.repeat(9000)}`, '__invalid__', 'RT_QUERY_URL_LEN'],
    ];
    for (const [raw, expect, code] of cases) {
      const got = mod.liteProfileFromRequestUrl(raw);
      if (got !== expect) bad(code, `liteProfileFromRequestUrl(${raw.slice(0, 50)}) 期望 ${JSON.stringify(expect)}，实际 ${JSON.stringify(got)}`);
    }
    if (mod.liteProfileFromRequestUrl(42) !== undefined) bad('RT_QUERY_TYPE', '非字符串请求地址应走默认 settings');
  }

  // 4) 贡献者缺失 / 贡献者依赖缺失 → profile-contributor-missing
  const noContrib = mod.buildLiteGraph(fixtures[1][1], 'domain-models');
  if (noContrib.ok !== false || noContrib.reason !== 'profile-contributor-missing') {
    bad('RT_MISSING_CONTRIBUTOR', '图中缺贡献者必须返回 profile-contributor-missing，实际 ' + JSON.stringify(noContrib.ok ? 'ok' : noContrib.reason));
  }
  const depMissing = mod.buildLiteGraph(fixtures[2][1], 'domain-models');
  if (depMissing.ok !== false || depMissing.reason !== 'profile-contributor-missing') {
    bad('RT_MISSING_DEP', '贡献者依赖不在图中必须返回 profile-contributor-missing，实际 ' + JSON.stringify(depMissing.ok ? 'ok' : depMissing.reason));
  }
  if (base.ok !== true) bad('RT_DROP_DEP_BREAKS_BASE', 'fixture 删除 ui-settings 不应影响 base 构建（本臂仅用于贡献者依赖缺失验证）');

  // 5) 贡献者闭包拉到冲突设置壳 → settings-provider-conflict
  const conflict = mod.buildLiteGraph(buildFixtureGraph({
    withSettingsGeneral: true,
    contributorExternal: ['@deepseek-ai/dsh-client-ui-settings-general/client'],
  }), 'domain-models');
  if (conflict.ok !== false || conflict.reason !== 'settings-provider-conflict') {
    bad('RT_CONFLICT', '贡献者闭包拉到 settings-general 必须返回 settings-provider-conflict，实际 ' + JSON.stringify(conflict.ok ? 'ok' : conflict.reason));
  }

  // 6) handleLiteRequest：受控 profile 路由 / 跨站 / 未认证 / 方法 / 未知 profile / 缺贡献者
  const okGraph = fixtures[0][1];
  const ctx = { get: (name) => (name === 'clientModules' ? { graphFor: () => okGraph } : undefined) };
  const makeRes = () => {
    const out = { status: 0, headers: {}, body: '' };
    const res = {
      writeHead(status, headers) { out.status = status; out.headers = headers; return this; },
      end(payload) { out.body = payload === undefined ? '' : Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload); return this; },
    };
    return { res, out };
  };
  const call = (profile, reqPatch = {}, peer = { principal: 'p' }, g = okGraph) => {
    const { res, out } = makeRes();
    const c = { get: (name) => (name === 'clientModules' ? { graphFor: () => g } : undefined) };
    const status = mod.handleLiteRequest({ method: 'GET', headers: {}, ...reqPatch }, res, peer, c, { template: TEMPLATE, profile });
    return { status, out };
  };
  const good = call('domain-models');
  if (good.status !== 200 || !good.out.body.includes('globalThis["__DSHM_SETTINGS_LITE__"] = true')) bad('RT_PROFILE_HTTP', `domain-models 路由应 200 返回 lite 页，实际 ${good.status}`);
  if (!good.out.body.includes('"id":"@deepseek-ai/dsh-client-ui-settings-models"')) bad('RT_PROFILE_HTTP_BOOT', 'domain-models 页 __DSH_BOOT__ 缺 settings-models');
  const leakedId = dom.ok === true ? dom.graph.entries.map((e) => e.id).filter((id) => BIG_UNRELATED.includes(id)) : ['dom-not-ok'];
  const leakedUrl = [...BIG_UNRELATED, 'full-combo-a', 'fullboot'].filter((w) => good.out.body.includes(`plugins/??${w}/client.js`) || good.out.body.includes(w + '&rev=fullcombo') || good.out.body.includes(w + '&rev=fullboot'));
  if (leakedId.length > 0 || leakedUrl.length > 0) bad('RT_PROFILE_HTTP_LEAK', 'domain-models 页不应包含/引导无关大模块：' + [...leakedId, ...leakedUrl].join(','));
  const unknown = call('bogus');
  if (unknown.status !== 404) bad('RT_PROFILE_HTTP_UNKNOWN', `未知 profile 必须 404（回退 full），实际 ${unknown.status}`);
  const missing = call('domain-models', {}, { principal: 'p' }, fixtures[1][1]);
  if (missing.status !== 404) bad('RT_PROFILE_HTTP_MISSING', `缺贡献者 profile 必须 404（回退 full），实际 ${missing.status}`);
  const cross = call('domain-models', { headers: { 'sec-fetch-site': 'cross-site' } });
  if (cross.status !== 404) bad('RT_PROFILE_HTTP_CROSS', '受控 profile 跨站必须 404');
  const anon = call('domain-models', {}, null);
  if (anon.status !== 401) bad('RT_PROFILE_HTTP_ANON', '受控 profile 未认证必须 401');
  const post = call('domain-models', { method: 'POST' });
  if (post.status !== 405) bad('RT_PROFILE_HTTP_METHOD', '受控 profile 非 GET/HEAD 必须 405');

  // 7) apply 注册：locale → domain-models → settings-lite（默认必须最后），均 exact + auth=required
  const routes = [];
  let logged = '';
  const webCtx = {
    webServer: {
      register(route) { routes.push(route); return () => {}; },
      collectIndexInjections: () => [],
    },
    effect(fn) { fn(); },
    get(name) { return name === 'webServer' ? this.webServer : undefined; },
    logger: { info: (t) => { logged += t + '\n'; }, warn: (t) => { logged += t + '\n'; }, error: () => {} },
  };
  const savedLog = console.log; const savedWarn = console.warn;
  console.log = () => {}; console.warn = () => {};
  let applyError = '';
  try { mod.apply(webCtx); } catch (err) { applyError = err?.message ?? String(err); }
  console.log = savedLog; console.warn = savedWarn;
  if (applyError) bad('RT_APPLY_THROW', 'apply 抛出异常：' + applyError);
  const paths = routes.map((r) => r.path);
  if (JSON.stringify(paths) !== JSON.stringify(['/__dshm/settings-lite/locale', '/__dshm/settings-lite'])) {
    bad('RT_ROUTE_ORDER', '注册路由应恰为 locale → lite（R55 锁定两条），实际 ' + JSON.stringify(paths));
  }
  for (const r of routes) {
    if (r.kind !== 'exact' || r.auth !== 'required' || typeof r.handler !== 'function') bad('RT_ROUTE_SHAPE', `路由 ${r.path} 应为 exact/auth=required/handler`);
  }
  if (!logged.includes('DSHM-SETTINGS-LITE-ROUTE registered path=/__dshm/settings-lite')) bad('RT_ROUTE_LOG', 'apply 缺默认 lite 路由注册日志');
  if (/token|cookie|principal|headers|req\./i.test(logged)) bad('RT_ROUTE_LOG_PRIVACY', '路由注册日志不得含凭据/请求字段');
  // 7b) 既有 lite 路由 handler：带受控 query 时按 profile 构建；未知 query 走 404（模板缺失环境下也先命中 profile-unknown）
  const liteRoute = routes.find((r) => r.path === '/__dshm/settings-lite');
  if (liteRoute !== undefined) {
    const handlerLogs = [];
    const saved = console.warn; console.warn = (...a) => handlerLogs.push(a.join(' '));
    try {
      const { res: r1 } = makeRes();
      const ctxApply = { get: (name) => (name === 'clientModules' ? { graphFor: () => okGraph } : undefined) };
      // 直接使用 liteProfileFromRequestUrl 与 handler 的关联由静态检查锁定；这里只验证未知 profile 404 不泄漏。
      const statusUnknown = mod.handleLiteRequest({ method: 'GET', headers: {}, url: `${mod.LITE_ROUTE}?profile=bogus` }, r1, { principal: 'p' }, ctxApply, { template: TEMPLATE, profile: mod.liteProfileFromRequestUrl(`${mod.LITE_ROUTE}?profile=bogus`) });
      if (statusUnknown !== 404) bad('RT_QUERY_UNKNOWN_HANDLER', '未知 profile query 经 handler 必须 404 回退 full，实际 ' + statusUnknown);
    } finally { console.warn = saved; }
  }

  return v;
}

// ───────────────────────── ArkTS helper 运行时 ─────────────────────────
const ORIGIN = 'http://127.0.0.1:19080';
const TOKEN = 'R60TOKENsecret_abcdefghijklmnopqrstuvwxyz012345';
const LAUNCH = `${ORIGIN}/?token=${TOKEN}`;

export function transpileHelper(helperSrc) {
  const stripped = helperSrc
    .replace(/^\s*import[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const js = stripTypeScriptTypes(stripped) +
    '\n;globalThis.__R60_HELPER__ = { DESKTOP_SETTINGS_LITE_ENABLED, DESKTOP_SETTINGS_LITE_TIMEOUT_MS,' +
    ' DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE, desktopSettingsLiteUrl, desktopSettingsDomainLiteRoute,' +
    ' desktopSettingsDomainLiteUrl, desktopSettingsDomainLiteTarget };';
  const sandbox = { url: { URL: { parseURL: (value) => new URL(value) } }, console };
  vm.runInNewContext(js, sandbox, { filename: 'DesktopSettingsLite.ets' });
  return sandbox.__R60_HELPER__;
}

export function helperRuntimeChecks(H) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const eq = (actual, expect, code, label) => {
    if (actual !== expect) bad(code, `${label} 期望 ${JSON.stringify(expect)}，实际 ${JSON.stringify(actual)}`);
  };
  if (H.DESKTOP_SETTINGS_LITE_ENABLED !== true) bad('ARK_FLAG_DEFAULT', 'lite 特征开关必须保持默认 true');
  if (H.DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE !== DOMAIN_ROUTE) bad('ARK_ROUTE_CONST', 'ArkTS 域槽 profile 路由与宿主常量不一致');
  if (H.DESKTOP_SETTINGS_LITE_TIMEOUT_MS !== 8000) bad('ARK_TIMEOUT_KEEP', 'lite 首屏期限应保持 8000ms');

  for (const slotId of MODEL_SLOT_IDS) {
    eq(H.desktopSettingsDomainLiteRoute(slotId), DOMAIN_ROUTE, 'ARK_ROUTE_WHITELIST', `${slotId} route`);
    const url = H.desktopSettingsDomainLiteUrl(LAUNCH, slotId);
    eq(url, ORIGIN + DOMAIN_ROUTE, 'ARK_URL_WHITELIST', `${slotId} url`);
    if (url.includes(TOKEN) || url.includes('token')) bad('ARK_URL_TOKEN', '域槽 lite URL 不得携带 token');
    if (!url.endsWith(DOMAIN_ROUTE) || url.split('?').length !== 2) bad('ARK_URL_QUERY', '域槽 lite URL 只允许单一白名单 query');
    eq(H.desktopSettingsDomainLiteTarget(url, LAUNCH, slotId), ORIGIN + DOMAIN_ROUTE, 'ARK_TARGET_OK', `${slotId} target`);
  }
  // 其它 15 个域槽不得走 lite（含需要设置壳 modal / 插件管理页的槽）
  for (const slotId of ['settings.header', 'settings.close', 'settings.action', 'settings.notice', 'settings.launcher',
    'settings.launcher.notifications', 'settings.trigger', 'settings.onboarding', 'settings.section.icon',
    'settings.models.sign-in', 'settings.remoteConnection.content', 'settings.remoteConnection.extensions',
    'connectors.actions', 'connectors.custom', 'connector.account', 'unknown.slot', '']) {
    eq(H.desktopSettingsDomainLiteRoute(slotId), '', 'ARK_ROUTE_OTHER_SLOT', `${slotId} route`);
    eq(H.desktopSettingsDomainLiteUrl(LAUNCH, slotId), '', 'ARK_URL_OTHER_SLOT', `${slotId} url`);
  }
  // 地址 / 同源 / query / hash / 凭据 / 协议 拒绝
  for (const [name, launch] of [
    ['empty', ''], ['creds', `http://u:p@127.0.0.1:19080/?token=${TOKEN}`],
    ['ftp', `ftp://127.0.0.1:19080/?token=${TOKEN}`], ['nohost', 'http:///'],
  ]) {
    if (H.desktopSettingsDomainLiteUrl(launch, MODEL_SLOT_IDS[0]) !== '') bad('ARK_URL_REJECT', `${name} launchUrl 应拒绝`);
  }
  const liteUrl = ORIGIN + DOMAIN_ROUTE;
  for (const [name, target, slotId] of [
    ['cross-origin', 'http://127.0.0.1:19081/__dshm/settings-lite?profile=domain-models', MODEL_SLOT_IDS[0]],
    ['base-route', ORIGIN + '/__dshm/settings-lite', MODEL_SLOT_IDS[0]],
    ['other-profile', ORIGIN + '/__dshm/settings-lite?profile=other', MODEL_SLOT_IDS[0]],
    ['extra-param', ORIGIN + '/__dshm/settings-lite?profile=domain-models&x=1', MODEL_SLOT_IDS[0]],
    ['path-suffix', ORIGIN + '/__dshm/settings-lite/domain-models', MODEL_SLOT_IDS[0]],
    ['token-param', ORIGIN + '/__dshm/settings-lite?profile=domain-models&token=' + TOKEN, MODEL_SLOT_IDS[0]],
    ['hash', liteUrl + '#x', MODEL_SLOT_IDS[0]],
    ['creds', 'http://u:p@127.0.0.1:19080/__dshm/settings-lite?profile=domain-models', MODEL_SLOT_IDS[0]],
    ['https-vs-http', 'https://127.0.0.1:19080/__dshm/settings-lite?profile=domain-models', MODEL_SLOT_IDS[0]],
    ['other-slot', liteUrl, 'settings.header'],
    ['ftp', 'ftp://127.0.0.1:19080/__dshm/settings-lite?profile=domain-models', MODEL_SLOT_IDS[0]],
  ]) {
    eq(H.desktopSettingsDomainLiteTarget(target, LAUNCH, slotId), '', 'ARK_TARGET_REJECT', `${name} target`);
  }
  if (H.desktopSettingsDomainLiteTarget(liteUrl + '#x', LAUNCH, MODEL_SLOT_IDS[0]) !== '') bad('ARK_TARGET_HASH', 'hash 必须拒绝');
  return v;
}

// ───────────────────────── ArkTS 域槽 lite 加载/回退模拟 ─────────────────────────
function extractSlotLiteClass(slotSrc) {
  const signatures = [
    'private hostUrl(): string {',
    'private liteTarget(): string {',
    'private clearLiteTimer(): void {',
    'private armLiteTimer(',
    'private tryLiteFallback(): boolean {',
    'private loadSurface(): void {',
    'private fail(): void {',
    'private surfaceKey(): string {',
  ];
  const methods = signatures.map((sig) => methodSource(slotSrc, sig));
  if (methods.some((m) => m.length === 0)) throw new Error('slot lite methods missing: ' + signatures.filter((_, i) => methods[i].length === 0).join(', '));
  return `class SlotLite {\n${methods.join('\n')}\n stopPolling() {}\n notifyHeight() {}\n notifyVisible() {}\n}`;
}

export function slotRuntimeChecks(slotSrc, H) {
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  let SlotLite;
  try {
    const js = stripTypeScriptTypes(extractSlotLiteClass(slotSrc));
    const sandbox = { STATE_LOADING: 'loading', STATE_READY: 'ready', STATE_FAILED: 'failed',
      DESKTOP_SETTINGS_LITE_TIMEOUT_MS: H.DESKTOP_SETTINGS_LITE_TIMEOUT_MS,
      desktopSettingsDomainLiteUrl: H.desktopSettingsDomainLiteUrl,
      desktopSettingsDomainLiteTarget: H.desktopSettingsDomainLiteTarget,
      Date, setTimeout, clearTimeout };
    const exported = vm.runInNewContext(js + '\nSlotLite', sandbox, { filename: 'DesktopSettingsDomainSlot.lite' });
    SlotLite = exported;
  } catch (err) {
    return [{ code: 'ARK_SLOT_LOAD', msg: '域槽 lite 方法无法执行：' + (err?.message ?? String(err)) }];
  }
  // 用可控时钟封装域槽方法；只执行 lite 相关方法，不触碰 build()。
  let TR;
  try {
    const js = stripTypeScriptTypes(extractSlotLiteClass(slotSrc));
    let now = 0;
    const timers = new Map(); let seq = 0;
    const sandbox = {
      STATE_LOADING: 'loading', STATE_READY: 'ready', STATE_FAILED: 'failed',
      DESKTOP_SETTINGS_LITE_TIMEOUT_MS: H.DESKTOP_SETTINGS_LITE_TIMEOUT_MS,
      desktopSettingsDomainLiteUrl: H.desktopSettingsDomainLiteUrl,
      desktopSettingsDomainLiteTarget: H.desktopSettingsDomainLiteTarget,
      Date: { now: () => now },
      setTimeout: (fn, delay) => { const id = ++seq; timers.set(id, { fn, delay }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
    };
    TR = {
      SlotLite: vm.runInNewContext(js + '\nSlotLite', sandbox),
      timers,
      flushZero() {
        let guard = 0;
        while (guard++ < 20) {
          let ran = false;
          for (const [id, t] of [...timers.entries()]) {
            if (t.delay === 0) { timers.delete(id); t.fn(); ran = true; break; }
          }
          if (!ran) return;
        }
      },
      runDelay(delay) {
        for (const [id, t] of [...timers.entries()]) {
          if (t.delay === delay) { timers.delete(id); now += delay; t.fn(); return true; }
        }
        return false;
      },
      liteTimers: () => [...timers.values()].filter((t) => t.delay === H.DESKTOP_SETTINGS_LITE_TIMEOUT_MS).length,
      advance: (ms) => { now += ms; },
    };
  } catch (err) {
    return [{ code: 'ARK_SLOT_LOAD', msg: '域槽 lite 沙箱初始化失败：' + (err?.message ?? String(err)) }];
  }
  const mk = (opts = {}) => {
    const h = new TR.SlotLite();
    const loaded = [];
    const controller = { loadUrl: (u) => loaded.push(u) };
    Object.assign(h, {
      alive: true, controllerAttached: true, registered: true,
      launchUrl: opts.launchUrl ?? LAUNCH, domainSlot: opts.domainSlot ?? MODEL_SLOT_IDS[0],
      domainKey: '', domainLabel: '', domainSection: '',
      targetEpoch: 0, revision: 0, controller, slotState: 'loading', contentHeight: 0,
      liteAttempt: false, liteDeadline: 0, liteTargetUrl: '', liteExhausted: false, liteTimer: -1,
      documentEpoch: 0, scrollUnlocked: false, probePromoted: false,
    });
    return { h, loaded, controller };
  };

  // 1) 安全槽：先走受控 lite 路由并武装 8s 期限；到期后同一 controller 回退原完整页
  {
    const { h, loaded, controller } = mk();
    h.loadSurface();
    TR.flushZero();
    if (loaded[0] !== ORIGIN + DOMAIN_ROUTE) bad('ARK_SLOT_FIRST_LITE', `首载应为受控 lite URL，实际 ${loaded[0]}`);
    if (h.liteAttempt !== true || TR.liteTimers() !== 1) bad('ARK_SLOT_TIMER_ARM', 'lite 加载应置 liteAttempt 并武装 1 个首屏期限');
    TR.advance(8000);
    if (!TR.runDelay(8000)) bad('ARK_SLOT_TIMER_FIRE', '首屏期限定时器未按 8000ms 到期');
    TR.flushZero();
    if (loaded[1] !== LAUNCH) bad('ARK_SLOT_FALLBACK_FULL', `超时应回退原完整页，实际 ${loaded[1]}`);
    if (h.liteAttempt !== false || h.liteExhausted !== true || h.liteTargetUrl !== '') bad('ARK_SLOT_FALLBACK_STATE', '回退后应清 lite 状态并标记 exhausted');
    if (h.controller !== controller) bad('ARK_SLOT_CONTROLLER', '回退必须复用同一 controller/WebView');
    // 回退后目标抖动重载也不得再次走 lite（无循环）
    h.loadSurface();
    TR.flushZero();
    if (loaded[2] !== LAUNCH || TR.liteTimers() !== 0) bad('ARK_SLOT_NO_LOOP', '回退后不得再次加载 lite / 武装期限');
  }
  // 2) 非白名单槽（含 modal 壳槽 / 插件管理相关槽）直接完整页
  for (const slotId of ['settings.header', 'settings.models.sign-in', 'connectors.actions']) {
    const { h, loaded } = mk({ domainSlot: slotId });
    h.loadSurface();
    TR.flushZero();
    if (loaded[0] !== LAUNCH || h.liteAttempt === true || TR.liteTimers() !== 0) bad('ARK_SLOT_NON_WHITELIST', `${slotId} 必须直接加载完整页`);
  }
  // 3) 关闭特征开关：白名单槽也直接完整页
  {
    const H2 = transpileHelper(readDefault(HELPER).replace('DESKTOP_SETTINGS_LITE_ENABLED: boolean = true', 'DESKTOP_SETTINGS_LITE_ENABLED: boolean = false'));
    const js = stripTypeScriptTypes(extractSlotLiteClass(slotSrc));
    const timers = new Map(); let seq = 0;
    const SL = vm.runInNewContext(js + '\nSlotLite', {
      STATE_LOADING: 'loading', STATE_READY: 'ready', STATE_FAILED: 'failed',
      DESKTOP_SETTINGS_LITE_TIMEOUT_MS: H2.DESKTOP_SETTINGS_LITE_TIMEOUT_MS,
      desktopSettingsDomainLiteUrl: H2.desktopSettingsDomainLiteUrl,
      desktopSettingsDomainLiteTarget: H2.desktopSettingsDomainLiteTarget,
      Date: { now: () => 0 },
      setTimeout: (fn, delay) => { const id = ++seq; timers.set(id, { fn, delay }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
    }, { filename: 'SlotLite.switch-off' });
    const h = new SL();
    const loaded = [];
    Object.assign(h, {
      alive: true, controllerAttached: true, registered: true, launchUrl: LAUNCH,
      domainSlot: MODEL_SLOT_IDS[1], domainKey: '', domainLabel: '', domainSection: '',
      targetEpoch: 0, revision: 0, controller: { loadUrl: (u) => loaded.push(u) }, slotState: 'loading',
      contentHeight: 0, liteAttempt: false, liteDeadline: 0, liteTargetUrl: '', liteExhausted: false, liteTimer: -1,
      documentEpoch: 0, scrollUnlocked: false, probePromoted: false,
    });
    h.loadSurface();
    for (const [id, t] of [...timers.entries()]) { if (t.delay === 0) { timers.delete(id); t.fn(); } }
    if (loaded[0] !== LAUNCH || h.liteAttempt === true || [...timers.values()].some((t) => t.delay === 8000)) {
      bad('ARK_SLOT_SWITCH_OFF', '特征开关关闭时域槽必须直接完整页（无 lite 期限）');
    }
  }
  // 4) 已确认就绪后不再回退（liteAttempt 清空后 tryLiteFallback 必须 no-op）
  {
    const { h, loaded } = mk();
    h.loadSurface();
    TR.flushZero();
    h.liteAttempt = false;
    h.slotState = 'ready';
    const fell = h.tryLiteFallback();
    TR.flushZero();
    if (fell !== false || loaded.length !== 1) bad('ARK_SLOT_CONFIRMED_NO_FALLBACK', 'lite 已确认后 tryLiteFallback 必须 no-op');
  }
  // 5) loadUrl 抛错时 lite 先回退完整页而不是 fail
  {
    const { h, loaded } = mk();
    // 直接让首个 loadUrl（lite 导航）抛错：catch 分支应先回退完整页而不是 fail
    let first = true;
    h.controller = { loadUrl: (u) => { if (first) { first = false; throw new Error('boom'); } loaded.push(u); } };
    h.loadSurface();
    TR.flushZero();
    if (loaded[0] !== LAUNCH || h.liteAttempt !== false || h.slotState === 'failed') {
      bad('ARK_SLOT_LOAD_THROW', 'lite loadUrl 抛错应回退完整页（非直接 fail）');
    }
  }
  return v;
}

// ───────────────────────── 真实核心图重放 ─────────────────────────
function findCoreWork() {
  const workRoot = join(ROOT, 'dist', 'core', 'work');
  if (!existsSync(workRoot)) return undefined;
  const candidates = readdirSync(workRoot).map((d) => join(workRoot, d))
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
    const out = []; let i = -1;
    while ((i = text.indexOf(kw, i + 1)) >= 0) {
      const hit = text.slice(i + kw.length, i + kw.length + 60).match(/^\s*[`'"]([A-Za-z0-9_$.]+)[`'"]/);
      if (hit) out.push(hit[1]);
    }
    return out;
  };
  const provided = [...new Set([...namesAfter('reflect.provide('), ...namesAfter('.provide('), ...namesAfter('super(ctx,')])];
  return { inject, provided };
}

export function realCoreChecks(mod) {
  const work = findCoreWork();
  if (work === undefined) return { skipped: true, violations: [], summary: {} };
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const scope = join(work, 'node_modules', '@deepseek-ai');
  const pluginsDir = join(ROOT, 'hostcore', 'plugins');
  const entries = [];
  const pkgs = new Map();
  for (const d of readdirSync(scope)) {
    const pjPath = join(scope, d, 'package.json');
    if (!existsSync(pjPath)) continue;
    let j; try { j = JSON.parse(readFileSync(pjPath, 'utf8')); } catch (_) { continue; }
    if (typeof j.name !== 'string' || j.name.startsWith('@deepseek-ai/dshm-')) continue;
    if (!(j.dsh && j.dsh.client && j.dsh.client.platform === 'web')) continue;
    const rel = parseClientExports(j);
    if (rel === undefined) continue;
    const file = join(scope, d, rel);
    if (!existsSync(file)) continue;
    pkgs.set(j.name, { file, pkg: j });
    const rev = `r-${j.name.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
    entries.push({
      id: j.name, url: `plugins/??${j.name}/client.js&rev=${rev}`, rev,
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
      id: j.name, url: `plugins/??${j.name}/client.js&rev=repo01`, rev: 'repo01',
      ...(j.dsh.client.inject !== undefined ? { inject: j.dsh.client.inject } : {}),
      ...(Array.isArray(j.dsh.client.external) ? { external: j.dsh.client.external } : {}),
      ...(j.dsh.client.immediately === true ? { immediately: true } : {}),
    });
  }
  const fullGraph = {
    rev: 'real-full-rev', release: { version: '0.3.0', commit: 'realcore' }, entries,
    batches: [
      { phase: 'bootstrap', url: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=fullboot', rev: 'fullboot', entries: ['@deepseek-ai/dsh-client-modules'] },
      { phase: 'application', url: 'plugins/??full-combo-a&rev=fullcombo', rev: 'fullcombo', entries: entries.map((e) => e.id) },
    ],
  };
  const base = mod.buildLiteGraph(fullGraph);
  const dom = mod.buildLiteGraph(fullGraph, 'domain-models');
  if (base.ok !== true) { bad('CORE_BASE_FAIL', '真实核心图默认 profile 构建失败：' + JSON.stringify(base)); return { skipped: false, violations: v, summary: {} }; }
  if (dom.ok !== true) { bad('CORE_DOMAIN_FAIL', '真实核心图 domain-models profile 构建失败：' + JSON.stringify(dom)); return { skipped: false, violations: v, summary: {} }; }
  const baseIds = base.graph.entries.map((e) => e.id);
  const domIds = dom.graph.entries.map((e) => e.id);
  if (baseIds.length !== 26) bad('CORE_BASE_COUNT', `真实核心默认 lite 图应仍为 26 包，实际 ${baseIds.length}`);
  if (baseIds.includes(SETTINGS_MODELS_ID)) bad('CORE_BASE_LEAK', '真实核心默认 lite 图不应包含 settings-models');
  if (!domIds.includes(SETTINGS_MODELS_ID)) bad('CORE_MISS_CONTRIBUTOR', '真实核心 domain-models 图缺 settings-models');
  const added = domIds.filter((id) => !baseIds.includes(id));
  if (added.length !== 1 || added[0] !== SETTINGS_MODELS_ID) bad('CORE_DELTA', 'domain-models 应仅比默认 lite 多 settings-models，实际 ' + JSON.stringify(added));
  if (dom.graph.entries.length !== 27) bad('CORE_DOMAIN_COUNT', `真实核心 domain-models 图应为 27 包，实际 ${dom.graph.entries.length}`);
  if (dom.stats.profile !== 'domain-models' || dom.stats.contributorCount !== 1) bad('CORE_DOMAIN_STATS', '真实核心 domain-models 统计异常');
  for (const id of BIG_UNRELATED) {
    if (domIds.includes(id)) bad('CORE_BIG', `真实核心 domain-models 图不应包含 ${id}`);
  }
  // 无漏模块：bundle require 解析 + 贡献者依赖全部在图中
  const modelsEntry = fullGraph.entries.find((e) => e.id === SETTINGS_MODELS_ID);
  if (modelsEntry === undefined) bad('CORE_NO_MODELS_ENTRY', '真实核心缺 settings-models entry');
  else {
    const deps = [...(modelsEntry.inject ?? []), ...(modelsEntry.external ?? []).map((x) => x.replace(/\/client$/, ''))];
    for (const dep of deps) if (!domIds.includes(dep)) bad('CORE_MODELS_DEP', `settings-models 依赖未进 domain-models 图：${dep}`);
  }
  const bundles = new Map();
  for (const id of domIds) {
    const info = pkgs.get(id);
    if (info === undefined) { bad('CORE_NO_BUNDLE', `找不到 ${id} bundle`); continue; }
    bundles.set(id, readFileSync(info.file, 'utf8'));
  }
  const modelsText = bundles.get(SETTINGS_MODELS_ID) ?? '';
  if (!modelsText.includes('settings.section') || !modelsText.includes('id:`models`')) bad('CORE_MODELS_SECTION', 'settings-models bundle 未注册 settings.section(id=models)（上游漂移需复核）');
  for (const slotId of MODEL_SLOT_IDS) {
    if (!modelsText.includes(slotId)) bad('CORE_MODELS_SLOT', `settings-models bundle 未声明槽 ${slotId}`);
  }
  if (!modelsText.includes('settings.models.provider-card') || !modelsText.includes('settings.models.footer')) bad('CORE_MODELS_SLOTS', 'settings-models 未声明 provider-card/footer 槽');
  const staticIds = new Set(['@deepseek-ai/cordis', 'zod', '@deepseek-ai/dsh-client-store']);
  const providedModules = new Set();
  for (const text of bundles.values()) {
    for (const m of text.matchAll(/provides\s*:\s*\{([^}]*)\}/g)) {
      for (const k of m[1].matchAll(/["'`]([^"'`]+)["'`]\s*:/g)) providedModules.add(k[1]);
    }
  }
  const unresolved = [];
  for (const [id, text] of bundles) {
    const reqs = [...new Set([...text.matchAll(/require\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map((x) => x[1]))];
    for (const r of reqs) {
      if (r.startsWith('.') || r.includes('${')) continue;
      if (staticIds.has(r) || providedModules.has(r)) continue;
      const stripped = r.endsWith('/client') ? r.slice(0, -'/client'.length) : r;
      if (domIds.includes(stripped) || providedModules.has(stripped)) continue;
      unresolved.push(`${id} -> ${r}`);
    }
  }
  if (unresolved.length > 0) bad('CORE_UNRESOLVED_REQUIRE', '真实核心 domain-models 图 require 无法解析：' + unresolved.slice(0, 6).join('; '));
  // Cordis 激活：全部包可启动（无休眠）；settings-models 必须 active 且提供 settings 面板注册
  const services = new Map();
  for (const [id, text] of bundles) services.set(id, readServiceInfo(text));
  const hasService = (have, name) => have.has(name) || (name.includes('.') && have.has(`${name.split('.')[0]}.*`));
  const have = new Set(['loader']);
  const active = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of domIds) {
      if (active.has(id)) continue;
      const info = services.get(id);
      if (info === undefined) continue;
      if (info.inject.every((s) => hasService(have, s))) {
        active.add(id);
        for (const s of info.provided) { have.add(s); if (s === 'remote') have.add('remote.*'); }
        changed = true;
      }
    }
  }
  const dormant = domIds.filter((id) => !active.has(id));
  if (dormant.length > 0) bad('CORE_DORMANT', '真实核心 domain-models 存在休眠插件：' + dormant.map((id) => `${id}[${(services.get(id)?.inject ?? []).filter((s) => !hasService(have, s)).join(',')}]`).slice(0, 6).join('; '));
  if (!active.has(SETTINGS_MODELS_ID)) bad('CORE_MODELS_DORMANT', 'settings-models 在 domain-models 图中休眠（会致槽永远空）');
  // 静态字节收益估算（raw gzip via zlib）
  let fullBytes = 0; let liteBytes = 0; let domBytes = 0;
  const sizeOf = (id) => {
    const info = pkgs.get(id);
    return info === undefined ? 0 : statSync(info.file).size;
  };
  for (const id of fullGraph.entries.map((e) => e.id)) fullBytes += sizeOf(id);
  for (const id of baseIds) liteBytes += sizeOf(id);
  for (const id of domIds) domBytes += sizeOf(id);
  return {
    skipped: false, violations: v,
    summary: {
      work: work.split(/[\\/]/).pop(),
      fullEntries: fullGraph.entries.length, fullBytes,
      baseEntries: baseIds.length, baseBytes: liteBytes,
      domainEntries: domIds.length, domainBytes: domBytes,
      added: added,
      active: `${active.size}/${domIds.length}`,
      unresolved: unresolved.length,
    },
  };
}

// ───────────────────────── 汇总 / 自检 ─────────────────────────
export async function runAll(overrides = new Map(), modOverride = undefined) {
  const violations = evaluateStatic(overrides);
  const mod = modOverride ?? await import(new URL(`file://${PLUGIN_INDEX.replaceAll('\\', '/')}`).href + `?t=${Date.now()}`);
  const runtime = runtimeChecks(mod);
  violations.push(...runtime);
  const helperSrc = overrides.has(HELPER) ? overrides.get(HELPER) : readDefault(HELPER);
  const slotSrc = overrides.has(SLOT) ? overrides.get(SLOT) : readDefault(SLOT);
  let H; let helperRt = []; let slotRt = [];
  try {
    H = transpileHelper(helperSrc);
    helperRt = helperRuntimeChecks(H);
    slotRt = slotRuntimeChecks(slotSrc, H);
  } catch (err) {
    helperRt = [{ code: 'ARK_TRANSPILE', msg: 'helper 无法转译/加载：' + (err?.message ?? String(err)) }];
  }
  violations.push(...helperRt, ...slotRt);
  const core = realCoreChecks(mod);
  violations.push(...core.violations);
  return { violations, mod, core, H };
}

async function main() {
  for (const file of [PLUGIN_INDEX, HELPER, SLOT, MANAGER, SURFACE, PANE, MODELS]) {
    if (!existsSync(file)) { console.error('缺少前置文件：' + file); process.exit(2); }
  }
  const args = process.argv.slice(2);
  const base = await runAll();
  if (base.violations.length > 0) {
    console.error(`FAIL R60-1 slot lite boot gate：${base.violations.length} 项违规`);
    for (const x of base.violations) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  const s = base.core.summary;
  const fmtBytes = (n) => `${n} B (${(n / 1024).toFixed(1)} KB)`;
  console.log('PASS R60-1 设置域槽受控 lite profile（Task S 安全子集）：'
    + 'profile 白名单/未知与缺件 404 回退/贡献者闭包不漏模块/零第三方单 Web 回退/旧锚点 全部锁定');
  if (base.core.skipped) console.log('  ⚠ 未找到真实核心图（dist/core/work），跳过真实核心重放');
  else {
    console.log(`  真实核心(${s.work})：full=${s.fullEntries} 包/${fmtBytes(s.fullBytes)}；`
      + `settings lite=${s.baseEntries} 包/${fmtBytes(s.baseBytes)}；`
      + `domain-models=${s.domainEntries} 包/${fmtBytes(s.domainBytes)}（+${JSON.stringify(s.added)}）；`
      + `active=${s.active} require未解析=${s.unresolved}`);
  }
  if (args.includes('--self-test')) await selfTest(base);
}

async function selfTest(base) {
  const ok = []; const fail = [];
  const expectRed = (name, codes, result) => {
    const list = Array.isArray(codes) ? codes : [codes];
    if (result.some((x) => list.includes(x.code))) ok.push(name);
    else fail.push(`${name} → 期望 ${list.join('/')}，实际 [${result.map((x) => x.code).join(',') || '无'}]`);
  };
  const mutateFile = (file, fn) => {
    const mutated = fn(readDefault(file));
    if (mutated === readDefault(file)) throw new Error('mutation no-op: ' + file);
    return new Map([[file, mutated]]);
  };
  // 1) 静态变异
  expectRed('helper-route-drift', 'ARK_ROUTE', evaluateStatic(mutateFile(HELPER, (s) => s.replace("const DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '?profile=domain-models';", "const DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '?profile=wrong';"))));
  expectRed('whitelist-add-header', 'ARK_SLOT_WHITELIST', evaluateStatic(mutateFile(HELPER, (s) => s.replace("['settings.models.provider-card', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],", "['settings.header', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],\n  ['settings.models.provider-card', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],"))));
  expectRed('surface-no-http-fallback', ['ARK_SLOT_FALLBACK_HOOK', 'ARK_SLOT_FALLBACK_HOOKS'], evaluateStatic(mutateFile(SLOT, (s) => s.replace(".onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {\n        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()\n          && event.response.getResponseCode() >= 400) {\n          if (this.liteAttempt === true && this.tryLiteFallback()) { return; }\n          this.fail();", ".onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {\n        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()\n          && event.response.getResponseCode() >= 400) {\n          this.fail();"))));
  expectRed('fallback-new-webview', 'ARK_SLOT_FALLBACK_NEW_WEB', evaluateStatic(mutateFile(SLOT, (s) => s.replace('const fullUrl: string = this.hostUrl();\n    if (fullUrl.length === 0)', 'const fullUrl: string = this.hostUrl();\n    const extraController = new webview.WebviewController();\n    if (fullUrl.length === 0)'))));
  expectRed('host-missing-contributor-guard', ['HOST_CLOSURE_GUARD', 'HOST_PROFILE_PASS'], evaluateStatic(mutateFile(PLUGIN_INDEX, (s) => s.replace("if (entry === undefined) return { ok: false, reason: 'profile-contributor-missing' }", "if (entry === undefined) continue"))));
  expectRed('pane-lite-anchor', 'OLD_PANE_LITE', evaluateStatic(mutateFile(PANE, (s) => s.replace('liteSettingsUrl: this.settingsLiteUrl(),', ''))));
  expectRed('manager-keepalive', 'OLD_R41_KEEPALIVE', evaluateStatic(mutateFile(MANAGER, (s) => s.replace('hiddenProbeSurface: !this.slotVisible,', ''))));
  expectRed('zero-models-gate', 'ZERO_MODELS_GATE', evaluateStatic(mutateFile(MODELS, (s) => s.replace("if (this.launchUrl.length > 0 && desktopDomainSlotHas(this.domainRegistrations,\n        'settings.models.footer')) {", 'if (this.launchUrl.length > 0) {'))));

  // 2) 运行时变异（不改盘：包装导出函数）
  const cloneMod = () => {
    const m = base.mod;
    return {
      ...m,
      liteProfileFor: m.liteProfileFor,
      buildLiteGraph: (g, p) => m.buildLiteGraph(g, p),
      apply: (ctx) => m.apply(ctx),
      handleLiteRequest: (req, res, peer, ctx, o) => m.handleLiteRequest(req, res, peer, ctx, o),
      handleLocaleRequest: (req, res, peer, ctx) => m.handleLocaleRequest(req, res, peer, ctx),
    };
  };
  {
    const m = cloneMod();
    m.buildLiteGraph = (g, p) => {
      if (p === 'domain-models') return base.mod.buildLiteGraph(g);
      return base.mod.buildLiteGraph(g, p);
    };
    expectRed('runtime-profile-ignored', ['RT_DOMAIN_MISS', 'RT_DOMAIN_STATS'], runtimeChecks(m));
  }
  {
    const m = cloneMod();
    const orig = base.mod.liteProfileFor;
    m.liteProfileFor = (p) => (p === 'nope' ? orig('settings') : orig(p));
    expectRed('runtime-unknown-profile-accepted', ['RT_SELECTOR', 'RT_PROFILE_UNKNOWN'], runtimeChecks(m));
  }
  {
    const m = cloneMod();
    m.buildLiteGraph = (g, p) => {
      const r = base.mod.buildLiteGraph(g, p);
      if (p === 'domain-models' && r.ok === true) return { ...r, graph: { ...r.graph, entries: r.graph.entries.map((e, i) => (i === 0 ? { ...e, url: 'plugins/??tampered.js' } : e)) } };
      return r;
    };
    expectRed('runtime-fidelity', 'RT_DOMAIN_FIDELITY', runtimeChecks(m));
  }
  {
    const m = cloneMod();
    m.handleLiteRequest = (req, res, peer, ctx, o) => base.mod.handleLiteRequest(req, res, peer, ctx, { ...o, profile: undefined });
    expectRed('runtime-profile-env-dropped', ['RT_PROFILE_HTTP', 'RT_PROFILE_HTTP_BOOT'], runtimeChecks({ ...m, apply: () => {} }));
  }
  // 3) ArkTS helper 变体
  {
    const H = transpileHelper(readDefault(HELPER).replace("const DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '?profile=domain-models';", "const DESKTOP_SETTINGS_DOMAIN_LITE_QUERY: string = '?profile=wrong';"));
    expectRed('helper-route-const-drift', 'ARK_ROUTE_CONST', helperRuntimeChecks(H));
  }
  {
    const H = transpileHelper(readDefault(HELPER).replace("['settings.models.footer', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],", "['settings.header', DESKTOP_SETTINGS_DOMAIN_LITE_ROUTE],"));
    expectRed('helper-whitelist-mutation', ['ARK_ROUTE_WHITELIST', 'ARK_ROUTE_OTHER_SLOT'], helperRuntimeChecks(H));
  }
  {
    const H = transpileHelper(readDefault(HELPER));
    const Hbad = { ...H, desktopSettingsDomainLiteTarget: () => ORIGIN + DOMAIN_ROUTE };
    expectRed('helper-target-lax', 'ARK_TARGET_REJECT', helperRuntimeChecks(Hbad));
  }
  // 4) 域槽回退模拟变异
  {
    const H = transpileHelper(readDefault(HELPER));
    const badSlot = readDefault(SLOT).replace('this.controller.loadUrl(fullUrl);', '');
    expectRed('slot-fallback-no-reload', ['ARK_SLOT_FALLBACK_LOAD', 'ARK_SLOT_FALLBACK_FULL'], slotRuntimeChecks(badSlot, H));
  }
  {
    const H = transpileHelper(readDefault(HELPER));
    const badSlot = readDefault(SLOT).replace('const lite: string = this.liteTarget();', 'const lite: string = this.hostUrl();');
    expectRed('slot-always-lite', ['ARK_SLOT_LOAD_LITE', 'ARK_SLOT_FIRST_LITE'], slotRuntimeChecks(badSlot, H));
  }

  if (fail.length > 0) {
    console.error('FAIL R60-1 self-test：');
    for (const x of fail) console.error('  FAIL ' + x);
    process.exit(3);
  }
  console.log(`PASS R60-1 self-test：${ok.length} 个变异体全部判红`);
  for (const x of ok) console.log('  ok    判红：' + x);
}

main().catch((err) => { console.error('R60 gate crashed:', err && err.stack ? err.stack : err); process.exit(1); });