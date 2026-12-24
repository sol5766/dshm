import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { getArray, getBoolean, getField, getNumber, getString } from 'connection';
import {
  DESKTOP_DOMAIN_REGISTRY_SLOT_IDS, DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON,
  DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT, DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING, DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER, DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST, DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT,
  desktopSidebarPanelId, desktopSidebarSlotIds, safeDesktopNativePluginLabel
} from './DesktopNativePluginSurface';
import type {
  DesktopNativeDomainRegistrySlot, DesktopNativePluginSection, DesktopNativeSidebarPanelSlot
} from './DesktopNativePluginSurface';
import { desktopPluginSectionId, PLUGIN_SECTION_ID_PREFIX } from './DesktopPluginSections';
import { validSurfaceManifestRev, validSurfaceReleasePart } from './DesktopSurfaceManifest';

/**
 * R29-1：M2 工作台表面清单的 rev+release 缓存（Preferences 单键槽位 + 白名单编解码）。
 *
 * 【为什么独立 store】与既有设置分区目录（`dshm_desktop_plugin_nav_sections`）分开：
 * 目录缓存只服务导航，这份记录是"整份表面清单已按宿主 rev+release 验证过"的凭据；
 * 两者版本前缀 / 失效条件不同，混写会让一方升级把另一方误读。
 *
 * 【安全边界】只允许出现：宿主 baseUrl（既有目录缓存同口径）、rev / release、插件分区 id+label、
 * 侧栏槽 id、面板行 id+label+布尔、九个整壳槽模式名、设置域槽 id/项数/注册 key。
 * 不写 token / 密码 / 凭据 / 用户数据 / url / 路径。值统一 `v1|` + encodeURIComponent(JSON)
 * 的单行 ASCII（Preferences 把值当纯文本落盘，换行 / 控制字符会写坏文件）。
 *
 * 【大小】整串 ≤ 8192 字节；域注册表行过大时先以 domainRows:null 重试，仍超限则放弃落盘
 * （只保留内存验证结果，下次冷启走一次刷新；正确性不受影响，只丢域缓存）。
 */

/** 缓存版本前缀：探针字段语义升级（本文件白名单变化）时 v1→v2，旧值解码即拒。 */
export const SURFACE_CACHE_VERSION_PREFIX: string = 'v1|';
/** 单条缓存串上限（字符 / ASCII 字节同长）。 */
export const SURFACE_CACHE_MAX: number = 8192;
/** 刷新轮两份权威快照（设置 + 整壳）齐备后的静默收口窗口（毫秒）：等慢插件再报到一拍再写缓存。 */
export const SURFACE_ROUND_SETTLE_MS: number = 800;

const SURFACE_CACHE_STORE: string = 'dshm_desktop_surface_cache';
const SURFACE_CACHE_KEY: string = 'surfaceCache';
const SURFACE_CACHE_SECTIONS_MAX: number = 64;
const SURFACE_CACHE_PANELS_MAX: number = 32;
const SURFACE_CACHE_DOMAIN_MAX: number = 17;
const SURFACE_CACHE_DOMAIN_KEYS_MAX: number = 64;
const SURFACE_CACHE_DOMAIN_KEY_CHARS: number = 256;
const SURFACE_CACHE_DOMAIN_COUNT_MAX: number = 1024;
const SURFACE_CACHE_TEXT_MAX: number = 128;

/** settings.section 的 before 只允许这七个官方锚点；其余按无锚点（''）处理。 */
const SURFACE_SECTION_BEFORE_ANCHORS: string[] = [
  'account', 'general', 'models', 'agent-presets', 'remote-connection', 'dshm-cloud-sync', 'dshm-user-extensions'
];

/** 已验证的表面缓存记录（内存 / 落盘共用结构）。 */
export interface DesktopSurfaceCacheRecord {
  /** 宿主 baseUrl（与 pluginSectionsHostKey / desktopWorkspaceSelectionHost 同口径）。 */
  host: string;
  rev: string;
  /** `${release.version}#${release.commit}`。 */
  release: string;
  /** Date.now()，仅诊断。 */
  savedAt: number;
  sections: DesktopNativePluginSection[];
  sidebarSlots: string[];
  sidebarPanelSlots: DesktopNativeSidebarPanelSlot[];
  forgeReview: boolean;
  /** 九个整壳槽模式白名单过滤后的模式名。 */
  shellSlotModes: string[];
  /** null = 未持久化 / 域不可用（命中后仅域回落 C/B 探针）。 */
  domainRows: DesktopNativeDomainRegistrySlot[] | null;
}

/** 落盘 JSON 的短键线结构（节省 8192 字节预算）。 */
interface SurfaceCacheWire {
  h: string;
  r: string;
  l: string;
  t: number;
  s: Object[];
  b: string[];
  p: Object[];
  f: boolean;
  m: string[];
  d: Object[] | null;
}

/** 整壳槽九个模式白名单（与 ShellSlotRegistryProbe 聚合口径一致）。 */
export function surfaceShellSlotModeKnown(mode: string): boolean {
  return mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
    mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT;
}

/** 文本字段校验：无控制字符、长度有界。 */
function surfaceCacheText(value: string, max: number): boolean {
  if (value.length > max) { return false; }
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) { return false; }
  }
  return true;
}

/** 分区 id 白名单：非空 ≤128，无控制字符，且经 `plugin-section:` 前缀往返后仍是同一 id。 */
function surfaceCacheSectionId(value: string): boolean {
  if (value.length === 0 || !surfaceCacheText(value, SURFACE_CACHE_TEXT_MAX)) { return false; }
  return desktopPluginSectionId(PLUGIN_SECTION_ID_PREFIX + value) === value;
}

/** release 键白名单：`version#commit`，version 非空 ≤128，commit ≤128 无控制字符。 */
export function validSurfaceReleaseKey(value: string): boolean {
  const at: number = value.indexOf('#');
  if (at <= 0) { return false; }
  const version: string = value.substring(0, at);
  const commit: string = value.substring(at + 1);
  if (!validSurfaceReleasePart(version)) { return false; }
  if (commit.length > 128) { return false; }
  return surfaceCacheText(commit, 128);
}

/** 过滤分区行：id 走白名单、label ≤128、before 仅保留七个官方锚点；按 id 去重、最多 64 行。 */
export function filterSurfaceSections(rows: DesktopNativePluginSection[]): DesktopNativePluginSection[] {
  const out: DesktopNativePluginSection[] = [];
  for (let i = 0; i < rows.length && out.length < SURFACE_CACHE_SECTIONS_MAX; i++) {
    const id: string = rows[i].id;
    if (!surfaceCacheSectionId(id)) { continue; }
    if (out.some((row: DesktopNativePluginSection): boolean => row.id === id)) { continue; }
    const label: string = surfaceCacheText(rows[i].label, SURFACE_CACHE_TEXT_MAX) ? rows[i].label : id;
    const before: string = rows[i].before ?? '';
    if (before.length > 0 && SURFACE_SECTION_BEFORE_ANCHORS.indexOf(before) >= 0) {
      out.push({ id: id, label: label, before: before });
    } else {
      out.push({ id: id, label: label });
    }
  }
  return out;
}

/** 过滤侧栏槽 id：只留白名单，按白名单固定顺序去重。 */
export function filterSurfaceSidebarSlots(ids: string[]): string[] {
  const allowed: string[] = desktopSidebarSlotIds();
  const out: string[] = [];
  for (let i = 0; i < allowed.length; i++) {
    if (ids.some((row: string): boolean => row === allowed[i])) { out.push(allowed[i]); }
  }
  return out;
}

/** 过滤面板行：panelId 走白名单、label ≤128；按 panelId 去重、最多 32 行。 */
export function filterSurfaceSidebarPanels(panels: DesktopNativeSidebarPanelSlot[]): DesktopNativeSidebarPanelSlot[] {
  const out: DesktopNativeSidebarPanelSlot[] = [];
  for (let i = 0; i < panels.length && out.length < SURFACE_CACHE_PANELS_MAX; i++) {
    const panelId: string = desktopSidebarPanelId(panels[i].panelId);
    if (panelId.length === 0) { continue; }
    if (out.some((row: DesktopNativeSidebarPanelSlot): boolean => row.panelId === panelId)) { continue; }
    const label: string = surfaceCacheText(panels[i].label, SURFACE_CACHE_TEXT_MAX) ? panels[i].label : '';
    out.push({ panelId: panelId, icon: panels[i].icon === true, trailing: panels[i].trailing === true, label: label });
  }
  return out;
}

/** 过滤整壳槽模式：只留九个白名单模式并去重。 */
export function filterSurfaceShellModes(modes: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < modes.length; i++) {
    if (!surfaceShellSlotModeKnown(modes[i]) || out.indexOf(modes[i]) >= 0) { continue; }
    out.push(modes[i]);
  }
  return out;
}

/** 过滤设置域注册表摘要行：17 槽白名单 / count 0..1024 / keys ≤64 × ≤256。 */
export function filterSurfaceDomainRows(rows: DesktopNativeDomainRegistrySlot[]): DesktopNativeDomainRegistrySlot[] {
  const out: DesktopNativeDomainRegistrySlot[] = [];
  for (let i = 0; i < rows.length && out.length < SURFACE_CACHE_DOMAIN_MAX; i++) {
    const slot: string = rows[i].slot;
    if (DESKTOP_DOMAIN_REGISTRY_SLOT_IDS.indexOf(slot) < 0) { continue; }
    if (out.some((row: DesktopNativeDomainRegistrySlot): boolean => row.slot === slot)) { continue; }
    const count: number = rows[i].count;
    if (!Number.isInteger(count) || count < 0 || count > SURFACE_CACHE_DOMAIN_COUNT_MAX) { continue; }
    const keys: string[] = [];
    const source: string[] = rows[i].keys;
    for (let j = 0; j < source.length && keys.length < SURFACE_CACHE_DOMAIN_KEYS_MAX; j++) {
      if (typeof source[j] !== 'string' || source[j].length > SURFACE_CACHE_DOMAIN_KEY_CHARS) { continue; }
      keys.push(source[j]);
    }
    out.push({ slot: slot, count: count, keys: keys });
  }
  return out;
}

function encodeSurfaceCacheWire(record: DesktopSurfaceCacheRecord, withDomain: boolean): string {
  const sections: Object[] = [];
  const cleanSections: DesktopNativePluginSection[] = filterSurfaceSections(record.sections);
  for (let i = 0; i < cleanSections.length; i++) {
    sections.push([cleanSections[i].id, cleanSections[i].label, cleanSections[i].before ?? '']);
  }
  const panels: Object[] = [];
  const cleanPanels: DesktopNativeSidebarPanelSlot[] = filterSurfaceSidebarPanels(record.sidebarPanelSlots);
  for (let i = 0; i < cleanPanels.length; i++) {
    panels.push([cleanPanels[i].panelId, cleanPanels[i].icon === true, cleanPanels[i].trailing === true,
      cleanPanels[i].label]);
  }
  let domain: Object[] | null = null;
  if (withDomain && record.domainRows !== null) {
    domain = [];
    const cleanRows: DesktopNativeDomainRegistrySlot[] = filterSurfaceDomainRows(record.domainRows);
    for (let i = 0; i < cleanRows.length; i++) {
      domain.push([cleanRows[i].slot, cleanRows[i].count, cleanRows[i].keys]);
    }
  }
  const wire: SurfaceCacheWire = {
    h: record.host,
    r: record.rev,
    l: record.release,
    t: record.savedAt,
    s: sections,
    b: filterSurfaceSidebarSlots(record.sidebarSlots),
    p: panels,
    f: record.forgeReview === true,
    m: filterSurfaceShellModes(record.shellSlotModes),
    d: domain
  };
  return SURFACE_CACHE_VERSION_PREFIX + encodeURIComponent(JSON.stringify(wire));
}

interface SurfaceSectionTriple {
  id: string;
  label: string;
  before: string;
}

function decodeSectionTriple(item: Object): SurfaceSectionTriple | undefined {
  if (!Array.isArray(item) || item.length !== 3) { return undefined; }
  const rawId: Object = item[0];
  const rawLabel: Object = item[1];
  const rawBefore: Object = item[2];
  if (typeof rawId !== 'string' || typeof rawLabel !== 'string' || typeof rawBefore !== 'string') {
    return undefined;
  }
  const id: string = rawId;
  const label: string = rawLabel;
  const before: string = rawBefore;
  if (!surfaceCacheSectionId(id) || !surfaceCacheText(label, SURFACE_CACHE_TEXT_MAX)) { return undefined; }
  if (before.length > 0 && SURFACE_SECTION_BEFORE_ANCHORS.indexOf(before) < 0) { return undefined; }
  return { id: id, label: label, before: before };
}

function decodeDomainRowsWire(raw: Object[] | undefined): DesktopNativeDomainRegistrySlot[] | undefined {
  if (raw === undefined) { return undefined; }
  const rows: DesktopNativeDomainRegistrySlot[] = [];
  for (let i = 0; i < raw.length && rows.length < SURFACE_CACHE_DOMAIN_MAX; i++) {
    const item: Object = raw[i];
    if (!Array.isArray(item)) { continue; }
    const triple: Object[] = item as Object[];
    if (triple.length < 3) { continue; }
    if (typeof triple[0] !== 'string' || typeof triple[1] !== 'number' || !Array.isArray(triple[2])) { continue; }
    const slot: string = triple[0] as string;
    if (DESKTOP_DOMAIN_REGISTRY_SLOT_IDS.indexOf(slot) < 0) { continue; }
    if (rows.some((row: DesktopNativeDomainRegistrySlot): boolean => row.slot === slot)) { continue; }
    const count: number = triple[1] as number;
    if (!Number.isInteger(count) || count < 0 || count > SURFACE_CACHE_DOMAIN_COUNT_MAX) { continue; }
    const keys: string[] = [];
    const rawKeys: Object[] = triple[2] as Object[];
    for (let j = 0; j < rawKeys.length && keys.length < SURFACE_CACHE_DOMAIN_KEYS_MAX; j++) {
      if (typeof rawKeys[j] !== 'string') { continue; }
      const key: string = rawKeys[j] as string;
      if (key.length > SURFACE_CACHE_DOMAIN_KEY_CHARS) { continue; }
      keys.push(key);
    }
    rows.push({ slot: slot, count: count, keys: keys });
  }
  return rows;
}

/**
 * 解码一条落盘缓存串：前缀 / 长度 / host / rev / release / 各字段白名单全部通过才返回记录。
 * host 不符或损坏返回 undefined（调用方按 miss 处理：清键 → 一轮刷新）。
 */
export function decodeDesktopSurfaceCache(text: string, host: string): DesktopSurfaceCacheRecord | undefined {
  if (host.length === 0 || text.length === 0 || text.length > SURFACE_CACHE_MAX) { return undefined; }
  if (text.indexOf(SURFACE_CACHE_VERSION_PREFIX) !== 0) { return undefined; }
  const body: string = text.substring(SURFACE_CACHE_VERSION_PREFIX.length);
  let parsed: Object | undefined = undefined;
  try {
    parsed = JSON.parse(decodeURIComponent(body)) as Object;
  } catch (_) {
    return undefined;
  }
  if (parsed === undefined || parsed === null) { return undefined; }
  if (getString(parsed, 'h') !== host) { return undefined; }
  const rev: string = getString(parsed, 'r') ?? '';
  if (!validSurfaceManifestRev(rev)) { return undefined; }
  const release: string = getString(parsed, 'l') ?? '';
  if (!validSurfaceReleaseKey(release)) { return undefined; }
  const savedAt: number | undefined = getNumber(parsed, 't');
  if (savedAt === undefined || !isFinite(savedAt)) { return undefined; }
  const rawSections: Object[] | undefined = getArray(parsed, 's');
  const rawSlots: Object[] | undefined = getArray(parsed, 'b');
  const rawPanels: Object[] | undefined = getArray(parsed, 'p');
  const forgeReview: boolean | undefined = getBoolean(parsed, 'f');
  const rawModes: Object[] | undefined = getArray(parsed, 'm');
  if (rawSections === undefined || rawSlots === undefined || rawPanels === undefined ||
    forgeReview === undefined || rawModes === undefined) { return undefined; }
  // d 允许缺失 / null（域未持久化），存在则必须是能按白名单解析的数组。
  let domainRows: DesktopNativeDomainRegistrySlot[] | null = null;
  const domainField: Object | undefined = getField(parsed, 'd');
  if (domainField !== undefined && domainField !== null) {
    const decodedDomain: DesktopNativeDomainRegistrySlot[] | undefined =
      decodeDomainRowsWire(getArray(parsed, 'd'));
    if (decodedDomain === undefined) { return undefined; }
    domainRows = decodedDomain;
  }
  // 旧双元行 / 无效锚点 / 重复 id 一律整体 miss（不得过滤后部分命中掩盖缺分区），空 sections 可复用。
  if (rawSections.length > SURFACE_CACHE_SECTIONS_MAX) { return undefined; }
  const sections: DesktopNativePluginSection[] = [];
  const sectionIds = new Set<string>();
  for (let i = 0; i < rawSections.length; i++) {
    const triple: SurfaceSectionTriple | undefined = decodeSectionTriple(rawSections[i]);
    if (triple === undefined || sectionIds.has(triple.id)) { return undefined; }
    sectionIds.add(triple.id);
    if (triple.before.length > 0) {
      sections.push({ id: triple.id, label: triple.label, before: triple.before });
    } else {
      sections.push({ id: triple.id, label: triple.label });
    }
  }
  const slots: string[] = [];
  for (let i = 0; i < rawSlots.length; i++) {
    if (typeof rawSlots[i] !== 'string') { continue; }
    slots.push(rawSlots[i] as string);
  }
  // A partial hit would suppress the live probe and permanently hide the skipped panel.
  if (rawPanels.length > SURFACE_CACHE_PANELS_MAX) { return undefined; }
  const panels: DesktopNativeSidebarPanelSlot[] = [];
  const seen = new Set<string>();
  for (const item of rawPanels) {
    if (!Array.isArray(item) || item.length !== 4) { return undefined; }
    const rawId: Object = item[0];
    const icon: Object = item[1];
    const trailing: Object = item[2];
    const label: Object = item[3];
    if (typeof rawId !== 'string' || typeof icon !== 'boolean' || typeof trailing !== 'boolean' ||
      typeof label !== 'string' || !label || safeDesktopNativePluginLabel(label, '') !== label) { return undefined; }
    const panelId = desktopSidebarPanelId(rawId);
    if (!panelId || panelId !== rawId || seen.has(panelId)) { return undefined; }
    seen.add(panelId);
    panels.push({ panelId: panelId, icon: icon, trailing: trailing, label: label });
  }
  const modes: string[] = [];
  for (let i = 0; i < rawModes.length; i++) {
    if (typeof rawModes[i] !== 'string') { continue; }
    const mode: string = rawModes[i] as string;
    if (surfaceShellSlotModeKnown(mode) && modes.indexOf(mode) < 0) { modes.push(mode); }
  }
  return {
    host: host,
    rev: rev,
    release: release,
    savedAt: savedAt,
    sections: sections,
    sidebarSlots: filterSurfaceSidebarSlots(slots),
    sidebarPanelSlots: panels,
    forgeReview: forgeReview === true,
    shellSlotModes: modes,
    domainRows: domainRows
  };
}

/** 读当前宿主的缓存记录；损坏 / 超长 / host 不符 → 清键并返回 undefined（按 miss 刷新重写）。 */
export function readDesktopSurfaceCache(context: common.Context | undefined,
  host: string): DesktopSurfaceCacheRecord | undefined {
  if (context === undefined || host.length === 0) { return undefined; }
  let text: string = '';
  try {
    const raw: string | undefined = preferences.getPreferencesSync(context, { name: SURFACE_CACHE_STORE })
      .getSync(SURFACE_CACHE_KEY, '') as string | undefined;
    text = typeof raw === 'string' ? raw : '';
  } catch (_) {
    return undefined;
  }
  if (text.length === 0) { return undefined; }
  const record: DesktopSurfaceCacheRecord | undefined = decodeDesktopSurfaceCache(text, host);
  if (record === undefined) { clearDesktopSurfaceCache(context); }
  return record;
}

/**
 * 落盘一条缓存记录（域行过大先以 domainRows:null 重试；仍超限放弃落盘）。
 * 返回实际落盘时是否包含域行（false = 未落盘或仅落无域版本）。写失败静默，不阻塞 UI。
 */
export function saveDesktopSurfaceCache(context: common.Context | undefined,
  record: DesktopSurfaceCacheRecord): boolean {
  if (context === undefined || record.host.length === 0) { return false; }
  let text: string = encodeSurfaceCacheWire(record, true);
  let domainPersisted: boolean = record.domainRows !== null;
  if (text.length > SURFACE_CACHE_MAX) {
    text = encodeSurfaceCacheWire(record, false);
    domainPersisted = false;
  }
  if (text.length > SURFACE_CACHE_MAX) { return false; }
  try {
    const store = preferences.getPreferencesSync(context, { name: SURFACE_CACHE_STORE });
    if (store.getSync(SURFACE_CACHE_KEY, '') !== text) {
      store.putSync(SURFACE_CACHE_KEY, text);
      store.flush().catch((): void => {});
    }
  } catch (_) {
    return false;
  }
  return domainPersisted;
}

/** 清掉单槽缓存（零第三方 / 损坏 / host 不符 / 换宿主重写前）。 */
export function clearDesktopSurfaceCache(context: common.Context | undefined): void {
  if (context === undefined) { return; }
  try {
    const store = preferences.getPreferencesSync(context, { name: SURFACE_CACHE_STORE });
    if (store.getSync(SURFACE_CACHE_KEY, '') !== '') {
      store.deleteSync(SURFACE_CACHE_KEY);
      store.flush().catch((): void => {});
    }
  } catch (_) {}
}

/** 设置面板域镜像编码：空 rows 编码为可区分空串 `v1|`（covered 布尔另外表达"权威空"与"未知"）。 */
export function encodeSurfaceDomainRows(rows: DesktopNativeDomainRegistrySlot[]): string {
  const clean: DesktopNativeDomainRegistrySlot[] = filterSurfaceDomainRows(rows);
  const wire: Object[] = [];
  for (let i = 0; i < clean.length; i++) {
    wire.push([clean[i].slot, clean[i].count, clean[i].keys]);
  }
  return wire.length === 0 ? SURFACE_CACHE_VERSION_PREFIX :
    SURFACE_CACHE_VERSION_PREFIX + encodeURIComponent(JSON.stringify(wire));
}

/** 解码域镜像；空串 / 前缀不符 / 损坏返回 undefined（= 未知，不覆盖既有注册表）。 */
export function decodeSurfaceDomainRows(text: string): DesktopNativeDomainRegistrySlot[] | undefined {
  if (text.length === 0 || text.length > SURFACE_CACHE_MAX) { return undefined; }
  if (text.indexOf(SURFACE_CACHE_VERSION_PREFIX) !== 0) { return undefined; }
  if (text === SURFACE_CACHE_VERSION_PREFIX) { return []; }
  const body: string = text.substring(SURFACE_CACHE_VERSION_PREFIX.length);
  let parsed: Object | undefined = undefined;
  try {
    parsed = JSON.parse(decodeURIComponent(body)) as Object;
  } catch (_) {
    return undefined;
  }
  if (parsed === undefined || parsed === null || !Array.isArray(parsed)) { return undefined; }
  return decodeDomainRowsWire(parsed as Object[]);
}

/** 命中校验：host + rev + release 全部与本次清单一致才算命中。 */
export function surfaceCacheRecordMatches(record: DesktopSurfaceCacheRecord | undefined, host: string,
  rev: string, releaseKey: string): boolean {
  if (record === undefined) { return false; }
  if (host.length === 0 || record.host !== host) { return false; }
  if (rev.length === 0 || record.rev !== rev) { return false; }
  return releaseKey.length > 0 && record.release === releaseKey;
}