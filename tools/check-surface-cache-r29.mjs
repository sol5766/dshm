#!/usr/bin/env node
/*
 * R29-1（P0）表面清单 RPC native 接线 + rev+release 缓存门禁（2026-12-18）。
 *
 * 覆盖设计 T6：
 *   1. 端点：dshcompat 新增 SurfaceManifestEndpoint（dshmSurface/manifest，ArgsShape.NONE），
 *      CompatIndex.endpointOf / buildArgs 可达，Index 导出；native 经 actions.call(SURFACE_MANIFEST_ENDPOINT)。
 *   2. 双层 ok：parseDesktopSurfaceManifest 必须验证 result.ok === true && payload.ok === true raw，
 *      schemaVersion === 1、rev/release 合法、hasThirdPartyClient 为布尔、clientEntries 为数组；
 *      仅取白名单字段（id/thirdParty/immediately/external/inject/isolation），不读 url/路径/凭据。
 *   3. 失败不当零第三方：清单失败 / 超时 → acceptLegacySurfaceFallback（不调 acceptCompatibleClientPlugins(false)，
 *      保留 pluginManager/listBundles 启发式 + 保守放行 true + R27-1 探针），不写缓存。
 *   4. 缓存白名单与大小：v1| + encodeURIComponent(JSON)，≤8192，单键 store，host 校验，损坏清键；
 *      分区 / 侧栏槽 / 面板行 / 九整壳模式 / 17 域槽全走既有白名单；无 token/密码/用户数据字段。
 *   5. rev+release 比较：surfaceCacheRecordMatches(host, rev, releaseKey) 且 domainRows !== null 才命中。
 *   6. 命中不挂 A/P：cache-hit 分支 apply → validated=true → return，不 startSurfaceRound；
 *      稳态抑制同时作用于 PluginCatalogBootstrap（A）与 ShellSlotRegistryProbe（P）。
 *   7. 未命中一次刷新：startSurfaceRound 单轮 + settle 800ms + 12s 硬超时收口；
 *      收口后 validated=true 关闭探针闸门（隐藏整页回 0）。
 *   8. 超时无写：complete 要求 !timedOut，saveDesktopSurfaceCache 只在 complete 分支内。
 *   9. 零第三方清缓存：清单权威零第三方与启发式零第三方都 clearDesktopSurfaceCache + clearSurfaceDomainMirror。
 *  10. R28-1 保活池 / R27-1 共享设置面 / R25-7 零第三方逐字锚点回归（不改既有 gate）。
 *  11. SURF 权威快照只增不改：DesktopSurfaceProbeReport / onProbeSnapshot / 桥接函数 / consume 两处上报。
 *  12. SettingsPane 域缓存镜像：AppStorage 双键 StorageProp + decodeSurfaceDomainRows + 覆盖 B。
 *
 * 用法：
 *   node tools/check-surface-cache-r29.mjs             # 校验当前工作树（纯静态 / 锚点）
 *   node tools/check-surface-cache-r29.mjs --self-test # 追加旧实现 / 回退变异体判红
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSurfaceTiming } from './lib/qa-surface-timing.mjs';
import { checkSidebarStartup } from './lib/qa-sidebar-startup.mjs';
import { checkSectionAnchorCache } from './lib/qa-section-anchor-cache.mjs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = {
  endpoint: 'dshcompat/src/main/ets/SurfaceManifestEndpoint.ets',
  compatIndex: 'dshcompat/src/main/ets/CompatIndex.ets',
  compatIndexExport: 'dshcompat/src/main/ets/Index.ets',
  manifest: 'entry/src/main/ets/desktop/DesktopSurfaceManifest.ets',
  cache: 'entry/src/main/ets/desktop/DesktopSurfaceCache.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  settings: 'entry/src/main/ets/view/SettingsPane.ets'
};
const source = Object.fromEntries(Object.entries(files).map(([key, rel]) => [
  key, fs.readFileSync(path.join(root, rel), 'utf8')
]));

function slice(text, startNeedle, endNeedle, label) {
  const start = text.indexOf(startNeedle);
  assert.ok(start >= 0, `找不到锚点起点：${label || startNeedle}`);
  const end = text.indexOf(endNeedle, start + startNeedle.length);
  assert.ok(end > start, `找不到锚点终点：${label || endNeedle}`);
  return text.slice(start, end);
}

function validate(input) {
  const errors = [];
  const need = (condition, message) => { if (!condition) errors.push(message); };
  const { endpoint, compatIndex, compatIndexExport, manifest, cache, surface, workspace, settings } = input;

  // ── 1. 端点登记（dshcompat）────────────────────────────────────────────────
  need(endpoint.includes("export const SURFACE_MANIFEST_ENDPOINT: string = 'dshmSurface/manifest';"),
    'endpoint：缺少 dshmSurface/manifest 端点常量');
  need(endpoint.includes('export const DSHM_SURFACE_MANIFEST_DESCRIPTOR: DshEndpoint = {') &&
    endpoint.includes("id: '@deepseek-ai/dshm-surface-manifest#dshmSurface/manifest'") &&
    endpoint.includes("ns: 'dshmSurface'") && endpoint.includes("method: 'manifest'") &&
    endpoint.includes('shape: ArgsShape.NONE') && endpoint.includes('stream: false') &&
    endpoint.includes('cancellable: false'),
    'endpoint：描述符缺失或不是 ArgsShape.NONE 非流式');
  need(compatIndex.includes("import { DSHM_SURFACE_MANIFEST_DESCRIPTOR, SURFACE_MANIFEST_ENDPOINT } from './SurfaceManifestEndpoint';") &&
    compatIndex.includes('if (key === SURFACE_MANIFEST_ENDPOINT) { return DSHM_SURFACE_MANIFEST_DESCRIPTOR; }'),
    'compatIndex：endpointOf 未登记 dshmSurface/manifest（argsFor / buildArgs / probeArgs 走不到）');
  need(compatIndex.includes('export function buildArgs(key: string, body: Object): Object | undefined {') &&
    compatIndex.includes('const e: DshEndpoint | undefined = endpointOf(key);') &&
    compatIndex.includes('if (e.shape === ArgsShape.NONE) {'),
    'compatIndex：buildArgs NONE 形态锚点丢失（argsFor 构造空对象 args）');
  need(compatIndexExport.includes("export { SURFACE_MANIFEST_ENDPOINT } from './SurfaceManifestEndpoint';"),
    'dshcompat Index：未导出 SURFACE_MANIFEST_ENDPOINT');
  need(workspace.includes("SURFACE_MANIFEST_ENDPOINT } from 'dshcompat';") &&
    workspace.includes('data.actions.call(SURFACE_MANIFEST_ENDPOINT)'),
    'workspace：未经 dshcompat 端点常量调用 dshmSurface/manifest');
  need(!/SURFACE_MANIFEST_ENDPOINT[^\n]*missing|hostcore[^\n]*manifest[^\n]*edit/.test(workspace),
    'workspace：不得在 native 硬编码 / 改写 hostcore 插件');

  // ── 2. 双层 ok + 白名单解析 ─────────────────────────────────────────────────
  const parseFn = slice(manifest, 'export function parseDesktopSurfaceManifest(', '\n}', 'parseDesktopSurfaceManifest');
  need(parseFn.includes('if (result === undefined || result.ok !== true) { return undefined; }'),
    'manifest：外层 result.ok 不成功必须返回 undefined');
  need(parseFn.includes("if (getBoolean(payload, 'ok') !== true) { return undefined; }"),
    'manifest：必须校验 payload.ok === true（双层 ok）');
  need(parseFn.includes("if (getNumber(payload, 'schemaVersion') !== SURFACE_MANIFEST_SCHEMA_VERSION) { return undefined; }") &&
    manifest.includes('export const SURFACE_MANIFEST_SCHEMA_VERSION: number = 1;'),
    'manifest：schemaVersion 必须严格等于 1');
  need(parseFn.includes('if (!validSurfaceManifestRev(rev)) { return undefined; }') &&
    manifest.includes("const SURFACE_MANIFEST_REV_PATTERN: RegExp = /^[A-Za-z0-9._:-]+$/;") &&
    manifest.includes('const SURFACE_MANIFEST_REV_MAX: number = 256;'),
    'manifest：rev 白名单（1..256，[A-Za-z0-9._:-]）缺失');
  need(parseFn.includes("const release: Object | undefined = getRecord(payload, 'release');") &&
    parseFn.includes("if (!validSurfaceReleasePart(version)) { return undefined; }") &&
    parseFn.includes('releaseKey: surfaceReleaseKey(version, commit),'),
    'manifest：release.version/commit 校验或 releaseKey 缺失');
  need(parseFn.includes("const hasThirdParty: boolean | undefined = getBoolean(payload, 'hasThirdPartyClient');") &&
    parseFn.includes('if (hasThirdParty === undefined) { return undefined; }'),
    'manifest：hasThirdPartyClient 必须是显式布尔，缺失按坏载荷回退');
  need(parseFn.includes("const rawEntries: Object[] | undefined = getArray(payload, 'clientEntries');") &&
    parseFn.includes('if (rawEntries === undefined) { return undefined; }'),
    'manifest：clientEntries 必须是数组（非数组按 schema 不符回退）');
  const entryFn = slice(manifest, 'function parseSurfaceManifestEntry(', '\n}', 'parseSurfaceManifestEntry');
  need(entryFn.includes("getString(row, 'id')") && entryFn.includes("getBoolean(row, 'thirdParty') === true") &&
    entryFn.includes("getArray(row, 'inject')") && entryFn.includes("getBoolean(row, 'immediately') === true") &&
    entryFn.includes("getArray(row, 'external')") && entryFn.includes("getString(row, 'isolation')"),
    'manifest：clientEntries 行白名单字段解析缺失');
  need(!/getString\([^)]*'url'\)|getField\([^)]*'url'\)|'token'|'password'|'secret'|'credential'|'authorization'/i.test(manifest),
    'manifest：不得读取 url / token / password / 凭据字段');
  need(manifest.includes('export function surfaceManifestRevPrefix(rev: string): string {') &&
    manifest.includes('return rev.length > 8 ? rev.substring(0, 8) : rev;'),
    'manifest：日志只允许 rev 前 8 位');

  // ── 3. 失败不当零第三方（workspace 回退）────────────────────────────────────
  const refreshFn = slice(workspace, 'private refreshCompatibleClientPlugins(): void {', '\n  }', 'refreshCompatibleClientPlugins');
  need(refreshFn.includes('data.actions.call(SURFACE_MANIFEST_ENDPOINT)') &&
    refreshFn.includes('const manifest: DesktopSurfaceManifest | undefined = parseDesktopSurfaceManifest(manifestResult);') &&
    refreshFn.includes('if (manifest === undefined) { legacy(); return; }'),
    'workspace：清单解析失败必须走 legacy 回退，不得直接采信载荷');
  need(refreshFn.includes("data.actions.call('pluginManager/listBundles')") &&
    refreshFn.includes('result.ok ? this.compatibleClientPluginsFrom(result) : true') &&
    refreshFn.includes('this.acceptCompatibleClientPlugins(true);'),
    'workspace：R25-7 旧启发式回退锚点丢失（listBundles / 保守放行 true）');
  need(refreshFn.includes('}, SURFACE_MANIFEST_TIMEOUT_MS);') && manifest.includes('export const SURFACE_MANIFEST_TIMEOUT_MS: number = 2000;'),
    'workspace：清单 RPC 缺 2s 软超时');
  const fallbackFn = slice(workspace, 'private acceptLegacySurfaceFallback(): void {', '\n  }', 'acceptLegacySurfaceFallback');
  need(!fallbackFn.includes('acceptCompatibleClientPlugins(false)'),
    'workspace：清单不可用时绝不能调 acceptCompatibleClientPlugins(false)（失败不当零第三方）');
  need(fallbackFn.includes('this.surfaceManifestKnown = false;') && fallbackFn.includes('this.surfaceCacheValidated = false;') &&
    fallbackFn.includes('clearDesktopSurfaceCache(this.surfaceCacheContext());') &&
    fallbackFn.includes('this.clearSurfaceDomainMirror();'),
    'workspace：legacy 回退必须清缓存 / 清镜像并放开旧路径（不写缓存）');
  need(!fallbackFn.includes('saveDesktopSurfaceCache'),
    'workspace：legacy 回退不得写缓存（无 rev / release）');
  need(fallbackFn.includes('if (!this.surfaceManifestRetryUsed) {') &&
    fallbackFn.includes('}, SURFACE_MANIFEST_RETRY_DELAY_MS);') &&
    manifest.includes('export const SURFACE_MANIFEST_RETRY_DELAY_MS: number = 1500;'),
    'workspace：清单不可用缺一次性 1500ms 延迟重试');

  // ── 4. 缓存白名单 / 大小 / 安全 ─────────────────────────────────────────────
  need(cache.includes("export const SURFACE_CACHE_VERSION_PREFIX: string = 'v1|';") &&
    cache.includes('export const SURFACE_CACHE_MAX: number = 8192;'),
    'cache：缺 v1| 版本前缀或 8192 上限');
  need(cache.includes("return SURFACE_CACHE_VERSION_PREFIX + encodeURIComponent(JSON.stringify(wire));") &&
    cache.includes('if (text.length === 0 || text.length > SURFACE_CACHE_MAX) { return undefined; }'),
    'cache：编码必须是 v1| + encodeURIComponent(JSON)，解码先查长度');
  need(cache.includes('if (text.length > SURFACE_CACHE_MAX) {') &&
    cache.includes('text = encodeSurfaceCacheWire(record, false);') &&
    cache.includes('if (text.length > SURFACE_CACHE_MAX) { return false; }'),
    'cache：超 8192 必须先去域行重试，仍超限放弃落盘');
  need(cache.includes('export function decodeDesktopSurfaceCache(text: string, host: string): DesktopSurfaceCacheRecord | undefined {') &&
    cache.includes("if (getString(parsed, 'h') !== host) { return undefined; }") &&
    cache.includes("const rev: string = getString(parsed, 'r') ?? '';") &&
    cache.includes('if (!validSurfaceManifestRev(rev)) { return undefined; }') &&
    cache.includes("const release: string = getString(parsed, 'l') ?? '';") &&
    cache.includes('if (!validSurfaceReleaseKey(release)) { return undefined; }'),
    'cache：解码必须校验 host / rev / release 白名单');
  const readFn = slice(cache, 'export function readDesktopSurfaceCache(', '\n}', 'readDesktopSurfaceCache');
  need(readFn.includes('const record: DesktopSurfaceCacheRecord | undefined = decodeDesktopSurfaceCache(text, host);') &&
    readFn.includes('if (record === undefined) { clearDesktopSurfaceCache(context); }'),
    'cache：损坏 / 超长 / host 不符必须清键按 miss 处理');
  need(cache.includes('filterSurfaceSections') && cache.includes('desktopPluginSectionId(PLUGIN_SECTION_ID_PREFIX + value) === value') &&
    cache.includes('desktopSidebarSlotIds()') && cache.includes('desktopSidebarPanelId(panels[i].panelId)') &&
    cache.includes('DESKTOP_DOMAIN_REGISTRY_SLOT_IDS.indexOf(slot) < 0') &&
    cache.includes('return mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING ||') &&
    cache.includes('mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT;'),
    'cache：分区 / 侧栏槽 / 面板行 / 整壳槽 / 域槽白名单过滤缺失');
  const wireFields = slice(cache, 'interface SurfaceCacheWire {', '}', 'SurfaceCacheWire');
  need(!/url|token|password|secret|credential|user|cookie/i.test(wireFields),
    'cache：落盘线结构不得含 url / token / 密码 / 凭据 / 用户数据字段');
  need(!/'token'|'password'|'secret'|'credential'|'authorization'|'cookie'/i.test(cache),
    'cache：不得出现 token / password / 凭据字段读取');
  need(cache.includes('const SURFACE_CACHE_STORE: string = \'dshm_desktop_surface_cache\';') &&
    cache.includes('const SURFACE_CACHE_KEY: string = \'surfaceCache\';') &&
    cache.includes('preferences.getPreferencesSync(context, { name: SURFACE_CACHE_STORE })'),
    'cache：必须独立单键 store（不与既有目录缓存混写）');
  need(cache.includes('const domainField: Object | undefined = getField(parsed, \'d\');'),
    'cache：d 字段缺失 / null 与非法类型必须区分（null 允许，非法类型拒绝）');
  need(cache.includes('export function encodeSurfaceDomainRows(rows: DesktopNativeDomainRegistrySlot[]): string {') &&
    cache.includes('return wire.length === 0 ? SURFACE_CACHE_VERSION_PREFIX :') &&
    cache.includes('export function decodeSurfaceDomainRows(text: string): DesktopNativeDomainRegistrySlot[] | undefined {') &&
    cache.includes('if (text === SURFACE_CACHE_VERSION_PREFIX) { return []; }'),
    'cache：域镜像编解码（空 rows ⇒ v1|）缺失');

  // ── 5. rev+release 命中校验 ─────────────────────────────────────────────────
  const matchFn = slice(cache, 'export function surfaceCacheRecordMatches(', '\n}', 'surfaceCacheRecordMatches');
  need(matchFn.includes('if (host.length === 0 || record.host !== host) { return false; }') &&
    matchFn.includes('if (rev.length === 0 || record.rev !== rev) { return false; }') &&
    matchFn.includes('return releaseKey.length > 0 && record.release === releaseKey;'),
    'cache：命中必须同时比对 host + rev + release');

  // ── 6. 状态机：命中不挂 A/P；未命中一次刷新；超时无写；零第三方清缓存 ─────────
  const acceptFn = slice(workspace, 'private acceptSurfaceManifest(manifest: DesktopSurfaceManifest, generation: number, host: string): void {',
    '\n  }', 'acceptSurfaceManifest');
  need(acceptFn.includes('if (generation !== this.compatibleClientPluginsGeneration || this.hostUrl !== host) { return; }'),
    'workspace：清单回写缺代数 / host 校验（旧响应不得回写新宿主）');
  const zeroBranch = slice(acceptFn, 'if (!manifest.hasThirdPartyClient) {', 'return;\n    }', 'manifest zero branch');
  need(zeroBranch.includes('this.acceptCompatibleClientPlugins(false);') &&
    zeroBranch.includes('clearDesktopSurfaceCache(this.surfaceCacheContext());') &&
    zeroBranch.includes('this.clearSurfaceDomainMirror();') &&
    zeroBranch.includes('this.surfaceCacheValidated = true;'),
    'workspace：清单权威零第三方必须清缓存 / 清镜像 / 停探针');
  need(acceptFn.includes('const cached: DesktopSurfaceCacheRecord | undefined = readDesktopSurfaceCache(this.surfaceCacheContext(), hostKey);') &&
    acceptFn.includes('if (cached !== undefined && cached.domainRows !== null &&') &&
    acceptFn.includes('surfaceCacheRecordMatches(cached, hostKey, manifest.rev, manifest.releaseKey)) {'),
    'workspace：命中必须 rev+release 一致且记录齐备（含域行）');
  const hitBranch = slice(acceptFn, 'if (cached !== undefined && cached.domainRows !== null &&', 'if (cached !== undefined || hostKey.length === 0)', 'cache hit');
  need(hitBranch.includes('this.applySurfaceCacheRecord(cached);') &&
    hitBranch.includes('this.surfaceCacheValidated = true;') &&
    hitBranch.includes("this.logSurfaceState('cache-hit');") &&
    hitBranch.includes('return;') && !hitBranch.includes('startSurfaceRound'),
    'workspace：缓存命中必须应用记录、置 validated、直接返回，不得开刷新轮');
  need(acceptFn.includes('this.startSurfaceRound();') && !acceptFn.includes('acceptSurfaceProbeSnapshot'),
    'workspace：未命中必须且只能走 startSurfaceRound 开一轮刷新');
  const startFn = slice(workspace, 'private startSurfaceRound(): void {', '\n  }', 'startSurfaceRound');
  need(startFn.includes('const round: number = ++this.surfaceRoundSerial;') && startFn.includes('this.surfaceRoundId = round;') &&
    startFn.includes('this.surfaceCacheValidated = false;') &&
    startFn.includes('}, SURFACE_REFRESH_TIMEOUT_MS);') &&
    manifest.includes('export const SURFACE_REFRESH_TIMEOUT_MS: number = 12000;'),
    'workspace：刷新轮缺单轮序号 / 解除抑制 / 12s 硬超时');
  const progressFn = slice(workspace, 'private noteSurfaceRoundProgress(): void {', '\n  }', 'noteSurfaceRoundProgress');
  need(progressFn.includes("if (round <= 0 || this.surfaceRoundSettleTimer !== -1) { return; }") &&
    progressFn.includes('if (settings === undefined || shell === undefined || settings.domainRegistry === null) { return; }') &&
    progressFn.includes('}, SURFACE_ROUND_SETTLE_MS);') &&
    cache.includes('export const SURFACE_ROUND_SETTLE_MS: number = 800;'),
    'workspace：刷新轮收口必须等两份快照齐备 + 域就绪 + 800ms settle');
  const finalizeFn = slice(workspace, 'private finalizeSurfaceRound(timedOut: boolean): void {', '\n  }', 'finalizeSurfaceRound');
  need(finalizeFn.includes('const complete: boolean = !timedOut && settings !== undefined && shell !== undefined &&') &&
    finalizeFn.includes('if (complete && settings !== undefined && shell !== undefined && settings.domainRegistry !== null) {') &&
    finalizeFn.includes('const persistedDomain: boolean = saveDesktopSurfaceCache(this.surfaceCacheContext(), record);'),
    'workspace：写缓存必须只在 complete（非超时 + 两份齐备 + 域就绪）分支内');
  const timeoutMarker = "    this.surfaceCacheValidated = true;\n    this.logSurfaceState(timedOut ? 'round-timeout' : 'round-partial');";
  need(finalizeFn.includes(timeoutMarker) &&
    !finalizeFn.slice(finalizeFn.indexOf(timeoutMarker)).includes('saveDesktopSurfaceCache'),
    'workspace：超时 / 不完整收口必须无写并关闭探针闸门');
  need(finalizeFn.includes('this.surfaceCacheValidated = true;') && finalizeFn.includes("this.logSurfaceState('round-complete');"),
    'workspace：收口后必须置 validated=true（稳态隐藏整页回 0）');
  const suppressed = slice(workspace, 'private surfaceProbeSuppressed(): boolean {', '\n  }', 'surfaceProbeSuppressed');
  need(suppressed.includes('return this.surfaceManifestKnown && this.surfaceCacheValidated;'),
    'workspace：稳态抑制必须以「清单已知且已校验」为唯一判据（回退旧宿主时永不被抑制）');
  const bootstrapFn = slice(workspace, '@Builder\n  private PluginCatalogBootstrap() {', '\n  @Builder', 'PluginCatalogBootstrap');
  need(bootstrapFn.includes('if (!this.settingsSharedCatalogCovered()) {') &&
    bootstrapFn.includes('if (!this.surfaceBootstrapSuppressed()) {') &&
    bootstrapFn.includes('hiddenProbeSurface: true,') &&
    bootstrapFn.includes('onProbeSnapshot: (report: DesktopSurfaceProbeReport): void => {'),
    'workspace：A（目录自举面）必须受 R27-1 覆盖 + R29-1 稳态抑制双闸门，并保留 hiddenProbeSurface');
  const registryFn = slice(workspace, '@Builder\n  private ShellSlotRegistryProbe() {', '\n  /**', 'ShellSlotRegistryProbe');
  need(registryFn.includes('if (this.ready && this.pageVisible && !this.settingsOpen && this.compatibleClientPlugins) {') &&
    registryFn.includes('if (!this.surfaceShellProbeSuppressed()) {') &&
    registryFn.includes('onProbeSnapshot: (report: DesktopSurfaceProbeReport): void => {') &&
    registryFn.includes('onInspectorSurface:'),
    'workspace：P（整壳槽探针 / inspector）必须受 R29-1 稳态抑制（保留 inspector 清单条目例外）');
  const shellSuppressed = slice(workspace, 'private surfaceShellProbeSuppressed(): boolean {', '\n  }', 'surfaceShellProbeSuppressed');
  need(shellSuppressed.includes('return !this.surfaceManifestHasInspector;'),
    'workspace：清单含官方 inspector 条目时 P 应保留预检');
  const invalidateFn = slice(workspace, 'private invalidateSurfaceCacheForPluginChange(): void {', '\n  }', 'invalidate');
  need(invalidateFn.includes('this.surfaceCacheValidated = false;') &&
    invalidateFn.includes('clearDesktopSurfaceCache(this.surfaceCacheContext());') &&
    invalidateFn.includes('this.clearSurfaceDomainMirror();') &&
    workspace.includes('if (!firstReady) { this.invalidateSurfaceCacheForPluginChange(); }') &&
    workspace.includes('const firstReady: boolean = !this.skinHostConnected;'),
    'workspace：插件启停 / 升级必须失效缓存并重探（首连 onReady 不失效以保留冷启命中）');
  const resetFn = slice(workspace, 'private resetSurfaceCacheState(): void {', '\n  }', 'resetSurfaceCacheState');
  need(resetFn.includes('this.surfaceManifestKnown = false;') && resetFn.includes('clearDesktopSurfaceCache(this.surfaceCacheContext());') &&
    resetFn.includes('this.clearSurfaceDomainMirror();') && resetFn.includes('this.surfaceManifestRev = \'\';') &&
    slice(workspace, 'private resetCompatibleClientPlugins(): void {', '\n  }', 'resetCompatible').includes('this.resetSurfaceCacheState();'),
    'workspace：换宿主必须重置清单状态 / 清缓存 / 清镜像（不得沿用旧宿主结论）');
  const acceptCompat = slice(workspace, 'private acceptCompatibleClientPlugins(next: boolean): void {', '\n  }', 'acceptCompatible');
  need(acceptCompat.includes('clearDesktopSurfaceCache(this.surfaceCacheContext());') &&
    acceptCompat.includes('this.clearSurfaceDomainMirror();') &&
    acceptCompat.includes("AppStorage.setOrCreate<boolean>('dshPluginCompatible', next);") &&
    acceptCompat.includes("this.shellSlotModes = '';"),
    'workspace：零第三方路径必须清缓存 + 清镜像且保留零第三方硬门禁锚点');
  need(workspace.includes('this.cancelSurfaceRound();\n    this.cancelSurfaceManifestRetry();') &&
    workspace.includes('this.resumeSurfaceRefreshIfNeeded();'),
    'workspace：后台 / 销毁定时器清理与关设置后补拍缺失');

  // ── 7. SURF 权威快照（只增不改）──────────────────────────────────────────────
  need(surface.includes('export interface DesktopSurfaceProbeReport {') &&
    surface.includes('export interface DesktopSettingsSharedProbeSink {') &&
    surface.includes('onProbeSnapshot: (report: DesktopSurfaceProbeReport) => void;') &&
    surface.includes('export function reportDesktopSettingsSharedProbeSnapshot(hostUrl: string,') &&
    surface.includes('sink.onProbeSnapshot(report);'),
    'surface：权威快照类型 / sink 通道 / 桥接函数缺失');
  need(surface.includes('onProbeSnapshot: (report: DesktopSurfaceProbeReport) => void =\n    (_report: DesktopSurfaceProbeReport): void => {};'),
    'surface：onProbeSnapshot 组件回调 prop 缺失（默认空实现）');
  need(surface.includes('private settingsSurfaceProbeReport(snapshot: DesktopNativePluginSnapshot): DesktopSurfaceProbeReport {') &&
    surface.includes('private shellSurfaceProbeReport(snapshot: DesktopNativePluginSnapshot): DesktopSurfaceProbeReport {') &&
    surface.includes('private reportSurfaceProbeSnapshot(report: DesktopSurfaceProbeReport): void {'),
    'surface：快照构造 / 上报方法缺失');
  const reportFn = slice(surface, 'private reportSurfaceProbeSnapshot(report: DesktopSurfaceProbeReport): void {', '\n  }', 'reportSurfaceProbeSnapshot');
  need(reportFn.includes('this.onProbeSnapshot(report);') &&
    reportFn.includes('if (report.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.sharedSettingsProbe === true) {') &&
    reportFn.includes('reportDesktopSettingsSharedProbeSnapshot(this.launchUrl, report);'),
    'surface：权威快照先走 onProbeSnapshot，共享设置面（C）再经 bridge 转发');
  need(surface.includes('if (this.onProbeSnapshot !== undefined) { this.reportSurfaceProbeSnapshot(this.shellSurfaceProbeReport(snapshot)); }') &&
    surface.includes('if (snapshot.ready && this.onProbeSnapshot !== undefined) {\n          this.reportSurfaceProbeSnapshot(this.settingsSurfaceProbeReport(snapshot));'),
    'surface：consume 两处上报缺失（shell-slots 与 settings）或未保留测试沙箱兼容守卫');
  need((surface.match(/\.javaScriptProxy\(/g) ?? []).length === 1 && !surface.includes('.enabled(false)'),
    'surface：不得新增 JS proxy / 冻结 ArkWeb');

  // ── 8. SettingsPane 域缓存镜像 ────────────────────────────────────────────────
  need(settings.includes("@StorageProp('dshSurfaceDomainMirror') @Watch('onSurfaceDomainMirror') private surfaceDomainMirror: string = '';") &&
    settings.includes("@StorageProp('dshSurfaceDomainMirrorCovered') @Watch('onSurfaceDomainMirror')") &&
    settings.includes("import { decodeSurfaceDomainRows } from '../desktop/DesktopSurfaceCache';"),
    'settings：域缓存镜像 StorageProp / 解码导入缺失');
  const coversFn = slice(settings, 'private sharedSettingsProbeCoversDomainRegistry(): boolean {', '\n  }', 'covers');
  need(coversFn.includes('if (this.pluginCompatible && !this.sharedSettingsProbeCoversDomainRegistry())') === false &&
    coversFn.includes('if (this.surfaceDomainMirrorCoversDomainRegistry()) { return true; }') &&
    coversFn.includes('if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }'),
    'settings：镜像需覆盖 B（仍保留 C 三态原锚点）');
  const mirrorFn = slice(settings, 'private applySurfaceDomainMirror(): void {', '\n  }', 'applySurfaceDomainMirror');
  need(mirrorFn.includes("if (!this.pluginCompatible || !this.surfaceDomainMirrorCovered) { return; }") &&
    mirrorFn.includes('const rows: DesktopNativeDomainRegistrySlot[] | undefined = decodeSurfaceDomainRows(this.surfaceDomainMirror);') &&
    mirrorFn.includes('this.applyDomainRegistrations(converted);') &&
    mirrorFn.includes('this.onDomainProbeSettled(true, converted);'),
    'settings：镜像应用缺失或未收口闸门');
  need(settings.includes('this.applySurfaceDomainMirror();') &&
    slice(settings, 'private requestDomainRefresh(): void {', 'private cancelDomainRefresh(): void {', 'requestDomainRefresh')
      .includes('this.applySurfaceDomainMirror();'),
    'settings：requestDomainRefresh 未先复用镜像（面板重建后首帧仍应覆盖 B）');
  need(!settings.includes('onSections'),
    'settings：不得出现 onSections 字面量（R27-1 锚点）');

  // ── 9. 既有门禁锚点回归（R25-7 / R27-1 / R28-1 / R24 / 焦点 / a11y）────────────
  const bootstrapNeeded = slice(workspace, 'private pluginCatalogBootstrapNeeded(): boolean {', '\n  }', 'bootstrapNeeded');
  need(bootstrapNeeded.includes('if (!this.compatibleClientPlugins) { return false; }') &&
    bootstrapNeeded.includes('if (!this.ready || this.hostUrl.length === 0) { return false; }\n' +
      '    return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);'),
    'R25-7：pluginCatalogBootstrapNeeded 原锚点不得改动');
  need((workspace.match(/if \(this\.ready && this\.pageVisible && !this\.settingsOpen && this\.compatibleClientPlugins\) \{/g) ?? []).length === 2,
    'R25-7：整壳探针 / 整壳投影两处 compatibleClientPlugins 门禁锚点数量必须仍为 2');
  need(workspace.includes('this.rearmSidebarSlotProbe();\n        // R25-7：清单变化（安装 / 启停 / 卸载）重查零第三方硬门禁，装完插件立即恢复原版表面。\n        this.refreshCompatibleClientPlugins();'),
    'R25-7：onPluginManagerChanged 逐字锚点丢失');
  need(workspace.includes('onPageShow(): void {') && slice(workspace, 'onPageShow(): void {', '\n  }', 'onPageShow').includes('this.refreshCompatibleClientPlugins();'),
    'R25-7：onPageShow 回前台重查锚点丢失');
  need(workspace.includes('if (this.pluginCatalogBootstrapNeeded()) {\n        this.PluginCatalogBootstrap()\n      }') &&
    workspace.includes('if (this.sidebarFooterVisible()) {\n        this.SidebarFooterLayer()\n      }'),
    'R25-7：目录自举 / 页脚挂载调用点锚点丢失（焦点 / a11y 节点树不变）');
  need(workspace.includes('this.registerSettingsSharedProbeSink();') && workspace.includes('this.releaseSettingsSharedProbeSink();') &&
    workspace.includes('onSections: (rows: DesktopNativePluginSection[]): void => { this.acceptSettingsSharedProbeSections(rows); },') &&
    workspace.includes('onDomainRegistry') === false,
    'R27-1：共享设置面 sink 登记 / 注销锚点丢失或出现 onDomainRegistry 字面量');
  need(workspace.includes('this.beginSettingsSharedProbeWindow();\n    this.rememberLocalPage();') &&
    workspace.includes('this.endSettingsSharedProbeWindow();\n    this.settingsSharedProbeReported = false;') &&
    workspace.includes('if (sharedProbeReported) { this.pluginCatalogBootstrapDone = true; }'),
    'R27-1：共享设置面首开窗口 / 关闭收尾锚点丢失');
  need(workspace.includes('this.releaseSettingsSurfacePool(\'zero-thirdparty\');') &&
    workspace.includes("this.releaseSettingsSurfacePool('plugin-change');") &&
    workspace.includes("this.releaseSettingsSurfacePool('background');") &&
    workspace.includes('this.takePooledSettingsSurface(ownerEpoch)') &&
    workspace.includes('const keepAlive: boolean = content !== undefined && shouldKeepDesktopSettingsSurfacePool({'),
    'R28-1：设置保活池锚点丢失');
  need(surface.includes('export function registerDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {') &&
    surface.includes('export function unregisterDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {') &&
    surface.includes('function desktopSettingsSharedSink(hostUrl: string): DesktopSettingsSharedProbeSink | undefined {') &&
    surface.includes('sink.hostUrl() !== hostUrl'),
    'R27-1：SURF 共享探针 bridge 原锚点丢失');

  return errors;
}

const selfTest = process.argv.includes('--self-test');
checkSectionAnchorCache(source, selfTest);
checkSurfaceTiming(source, selfTest);
checkSidebarStartup(source, selfTest);
const current = validate(source);
if (current.length > 0) {
  console.error('check-surface-cache-r29 失败：');
  for (const error of current) console.error('  - ' + error);
  process.exit(1);
}
console.log('check-surface-cache-r29: 通过（端点登记 / 双层 ok / 失败回退不当零第三方 / 缓存白名单与 8192 / rev+release 命中不挂 A·P / 未命中一轮刷新 / 超时无写 / 零第三方清缓存 / 既有锚点回归）');

if (process.argv.includes('--self-test')) {
  const expectRed = (label, mutate, pattern) => {
    const mutated = { ...source };
    const before = JSON.stringify(source);
    mutate(mutated);
    assert.notEqual(JSON.stringify(mutated), before, `self-test 变异未命中：${label}`);
    const errors = validate(mutated);
    assert.ok(errors.length > 0, `self-test 必须判红：${label}`);
    if (pattern) assert.ok(errors.some((error) => pattern.test(error)), `self-test 失败原因不符：${label} -> ${errors.join(' | ')}`);
  };
  const replaceOnce = (text, from, to) => {
    assert.ok(text.includes(from), `self-test 锚点缺失：${from}`);
    return text.replace(from, to);
  };

  expectRed('端点未登记 endpointOf', (m) => {
    m.compatIndex = replaceOnce(m.compatIndex,
      'if (key === SURFACE_MANIFEST_ENDPOINT) { return DSHM_SURFACE_MANIFEST_DESCRIPTOR; }\n', '');
  }, /endpointOf/);
  expectRed('缺内层 payload.ok 校验', (m) => {
    m.manifest = replaceOnce(m.manifest,
      "if (getBoolean(payload, 'ok') !== true) { return undefined; }\n", '');
  }, /双层 ok/);
  expectRed('缺外层 result.ok 校验', (m) => {
    m.manifest = replaceOnce(m.manifest,
      'if (result === undefined || result.ok !== true) { return undefined; }',
      'if (result === undefined) { return undefined; }');
  }, /外层 result\.ok/);
  expectRed('失败载荷当零第三方（跳 legacy 直接 accept(false)）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (manifest === undefined) { legacy(); return; }',
      'if (manifest === undefined) { this.acceptCompatibleClientPlugins(false); return; }');
  }, /legacy 回退/);
  expectRed('失败回退里调 acceptCompatibleClientPlugins(false)', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'private acceptLegacySurfaceFallback(): void {\n',
      'private acceptLegacySurfaceFallback(): void {\n    this.acceptCompatibleClientPlugins(false);\n');
  }, /不当零第三方/);
  expectRed('缓存上限放大', (m) => {
    m.cache = replaceOnce(m.cache, 'export const SURFACE_CACHE_MAX: number = 8192;',
      'export const SURFACE_CACHE_MAX: number = 65536;');
  }, /8192/);
  expectRed('缓存线结构混入 url 字段', (m) => {
    m.cache = replaceOnce(m.cache, '  h: string;\n  r: string;', '  h: string;\n  url: string;\n  r: string;');
  }, /url/);
  expectRed('命中不比对 release', (m) => {
    m.cache = replaceOnce(m.cache,
      'return releaseKey.length > 0 && record.release === releaseKey;',
      'return true;');
  }, /rev \+ release/);
  expectRed('命中仍挂 A（跳过稳态抑制）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (!this.surfaceBootstrapSuppressed()) {\n    Stack() {',
      'if (true) {\n    Stack() {');
  }, /目录自举面/);
  expectRed('命中仍挂 P（跳过稳态抑制）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (!this.surfaceShellProbeSuppressed()) {\n      ForEach(',
      'if (true) {\n      ForEach(');
  }, /整壳槽探针/);
  expectRed('命中后又开刷新轮', (m) => {
    m.workspace = replaceOnce(m.workspace,
      "this.logSurfaceState('cache-hit');\n      return;",
      "this.logSurfaceState('cache-hit');\n      this.startSurfaceRound();\n      return;");
  }, /缓存命中必须应用记录/);
  expectRed('超时也写缓存', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'const complete: boolean = !timedOut && settings !== undefined && shell !== undefined &&',
      'const complete: boolean = settings !== undefined && shell !== undefined &&');
  }, /complete/);
  expectRed('超时 / 不完整未关闭探针闸门', (m) => {
    m.workspace = replaceOnce(m.workspace,
      '    this.surfaceCacheValidated = true;\n    this.logSurfaceState(timedOut ? \'round-timeout\' : \'round-partial\');',
      '    this.logSurfaceState(timedOut ? \'round-timeout\' : \'round-partial\');');
  }, /无写并关闭探针闸门|收口后必须置 validated/);
  expectRed('零第三方不清缓存', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'this.acceptCompatibleClientPlugins(false);\n      this.cancelSurfaceRound();\n      this.surfaceCacheRecord = undefined;\n      clearDesktopSurfaceCache(this.surfaceCacheContext());',
      'this.acceptCompatibleClientPlugins(false);\n      this.cancelSurfaceRound();\n      this.surfaceCacheRecord = undefined;');
  }, /零第三方必须清缓存/);
  expectRed('插件启停不失效缓存', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (!firstReady) { this.invalidateSurfaceCacheForPluginChange(); }', '');
  }, /插件启停/);
  expectRed('换宿主不清清单状态', (m) => {
    m.workspace = replaceOnce(m.workspace,
      '    // R29-1：换宿主 / 稳态复位：清单缓存、域镜像、刷新轮与重试一律作废（旧宿主结论绝不粘到新宿主）。\n    this.resetSurfaceCacheState();\n', '');
  }, /换宿主/);
  expectRed('丢 R28-1 保活池锚点', (m) => {
    m.workspace = replaceOnce(m.workspace, "this.releaseSettingsSurfacePool('plugin-change');\n", '');
  }, /R28-1/);
  expectRed('丢 R27-1 共享面锚点', (m) => {
    m.workspace = replaceOnce(m.workspace, 'this.registerSettingsSharedProbeSink();', '');
  }, /R27-1/);
  expectRed('SettingsPane 不覆盖 B', (m) => {
    m.settings = replaceOnce(m.settings,
      'if (this.surfaceDomainMirrorCoversDomainRegistry()) { return true; }\n', '');
  }, /镜像需覆盖 B/);
  expectRed('SURF 网关丢失（不转发 C 快照）', (m) => {
    m.surface = replaceOnce(m.surface,
      'reportDesktopSettingsSharedProbeSnapshot(this.launchUrl, report);\n', '');
  }, /bridge 转发/);
  expectRed('SURF consume 丢掉 guard（测试沙箱兼容）', (m) => {
    m.surface = replaceOnce(m.surface,
      'if (snapshot.ready && this.onProbeSnapshot !== undefined) {\n          this.reportSurfaceProbeSnapshot(this.settingsSurfaceProbeReport(snapshot));\n        }',
      'if (snapshot.ready) {\n          this.reportSurfaceProbeSnapshot(this.settingsSurfaceProbeReport(snapshot));\n        }');
  }, /consume 两处上报|测试沙箱兼容/);

  console.log('check-surface-cache-r29 --self-test: 通过（端点 / 双层 ok / 失败不当零第三方 / 白名单大小 / rev+release / A·P 抑制 / 一轮刷新 / 超时无写 / 零第三方清缓存 / 既有锚点 全部判红）');
}