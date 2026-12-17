import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';
import type { RpcResult } from 'connection';

/**
 * R29-1：M2 宿主 client 清单 RPC（`dshmSurface/manifest`）的 native 解析与白名单。
 *
 * 【为什么要双层 ok】网关把业务返回值包在 `RpcResult.value` 里：外层 `result.ok` 只说明 RPC 通了，
 * 业务载荷自己的 `ok` 才说明宿主真读到了 clientModules 图（`ok:false` 的失败载荷同样带
 * `hasThirdPartyClient:false`，绝不能把它当成"零第三方"）。任何缺字段 / 版本不符 / 非法 rev /
 * 缺 release / 非数组 entries 都判 undefined，由工作台保守回退旧的 listBundles 启发式 + R27-1 探针。
 *
 * 【白名单】只取 rev / release / hasThirdPartyClient / clientEntries 的元数据字段
 * （id, thirdParty, immediately, external, inject, isolation）；不读、不落盘、不日志输出
 * url / 路径 / token / 凭据 / 用户数据。日志只允许 rev 前 8 位与计数。
 */

/** 单次清单 RPC 超时（毫秒）：短超时让旧宿主 / 卡死很快落回旧启发式。 */
export const SURFACE_MANIFEST_TIMEOUT_MS: number = 2000;
/** 清单不可用时的一次性延迟重试（毫秒）：防旧宿主 404 轮询，每次 refresh 链最多 1 次。 */
export const SURFACE_MANIFEST_RETRY_DELAY_MS: number = 1500;
/** 刷新轮硬超时（毫秒）：对齐 R27-1 共享域兜底 12s。 */
export const SURFACE_REFRESH_TIMEOUT_MS: number = 12000;
/** 官方实验 inspector 客户端模块 id（与 client.js 的 INSPECTOR_MODULE 同值）。 */
export const SURFACE_INSPECTOR_CLIENT_ID: string = '@deepseek-ai/dsh-experimental-inspector';
/** 清单 schema 版本：只接受 1。 */
export const SURFACE_MANIFEST_SCHEMA_VERSION: number = 1;

const SURFACE_MANIFEST_REV_MAX: number = 256;
const SURFACE_MANIFEST_REV_PATTERN: RegExp = /^[A-Za-z0-9._:-]+$/;
const SURFACE_MANIFEST_ENTRIES_MAX: number = 1024;
const SURFACE_MANIFEST_ID_MAX: number = 512;
const SURFACE_MANIFEST_LIST_MAX: number = 32;
const SURFACE_MANIFEST_RELEASE_PART_MAX: number = 128;
const SURFACE_MANIFEST_ISOLATION_MAX: number = 64;
const SURFACE_MANIFEST_BATCHES_MAX: number = 256;

/** 清单里一条客户端模块元数据（只保留白名单字段）。 */
export interface DesktopSurfaceManifestEntry {
  id: string;
  thirdParty: boolean;
  inject: string[];
  immediately: boolean;
  external: string[];
  isolation: string;
}

/** 解析后的宿主清单元数据（无 url / 路径 / 凭据）。 */
export interface DesktopSurfaceManifest {
  rev: string;
  releaseVersion: string;
  releaseCommit: string;
  /** 缓存校验用的 release 键：`${version}#${commit}`。 */
  releaseKey: string;
  hasThirdPartyClient: boolean;
  clientEntries: DesktopSurfaceManifestEntry[];
  entryCount: number;
  /** clientEntries 是否含官方实验 inspector 模块（决定 P 是否保留预检）。 */
  hasInspectorEntry: boolean;
  /** entries 已由本份清单精确给出（false = 走保守回退）。 */
  entriesKnown: boolean;
}

/** rev 规则：1..256 字符、仅 `[A-Za-z0-9._:-]`。 */
export function validSurfaceManifestRev(value: string): boolean {
  return value.length > 0 && value.length <= SURFACE_MANIFEST_REV_MAX && SURFACE_MANIFEST_REV_PATTERN.test(value);
}

/** release 片段规则：非空 ≤128 且不含控制字符。 */
export function validSurfaceReleasePart(value: string): boolean {
  if (value.length === 0 || value.length > SURFACE_MANIFEST_RELEASE_PART_MAX) { return false; }
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) { return false; }
  }
  return true;
}

/** release 键：`version#commit`。 */
export function surfaceReleaseKey(version: string, commit: string): string {
  return version + '#' + commit;
}

/** 仅保留非空、有界、非控制字符的字符串清单（去重前的输入过滤）。 */
function cleanSurfaceStringList(value: Object[] | undefined): string[] {
  const out: string[] = [];
  if (value === undefined) { return out; }
  const limit: number = value.length < SURFACE_MANIFEST_LIST_MAX ? value.length : SURFACE_MANIFEST_LIST_MAX;
  for (let i = 0; i < limit; i++) {
    const item: Object = value[i];
    if (typeof item !== 'string') { continue; }
    const text: string = item as string;
    if (text.length === 0 || text.length > SURFACE_MANIFEST_ID_MAX) { continue; }
    let clean: boolean = true;
    for (let j = 0; j < text.length; j++) {
      const code: number = text.charCodeAt(j);
      if (code < 0x20 || code === 0x7f) { clean = false; break; }
    }
    if (clean) { out.push(text); }
  }
  return out;
}

/** 单条 clientEntries 行解析：缺 / 非法 id 返回 undefined（丢弃）。 */
function parseSurfaceManifestEntry(row: Object | undefined): DesktopSurfaceManifestEntry | undefined {
  if (row === undefined) { return undefined; }
  const id: string = getString(row, 'id') ?? '';
  if (id.length === 0 || id.length > SURFACE_MANIFEST_ID_MAX) { return undefined; }
  for (let i = 0; i < id.length; i++) {
    const code: number = id.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) { return undefined; }
  }
  const isolationText: string = getString(row, 'isolation') ?? '';
  const isolation: string = isolationText.length > 0 && isolationText.length <= SURFACE_MANIFEST_ISOLATION_MAX ?
    isolationText : '';
  return {
    id: id,
    thirdParty: getBoolean(row, 'thirdParty') === true,
    inject: cleanSurfaceStringList(getArray(row, 'inject')),
    immediately: getBoolean(row, 'immediately') === true,
    external: cleanSurfaceStringList(getArray(row, 'external')),
    isolation: isolation
  };
}

/**
 * 解析 `dshmSurface/manifest` 的 RpcResult。
 * 任一层 ok 不为 true、schema 不符、rev / release 非法、hasThirdPartyClient 缺失、clientEntries 非数组
 * 都返回 undefined（调用方必须保守回退，不能把失败载荷的 hasThirdPartyClient:false 当零第三方）。
 */
export function parseDesktopSurfaceManifest(result: RpcResult | undefined): DesktopSurfaceManifest | undefined {
  if (result === undefined || result.ok !== true) { return undefined; }
  const payload: Object | undefined = result.value;
  if (payload === undefined || payload === null) { return undefined; }
  // 第二层：业务载荷必须 ok === true 且 schemaVersion === 1。
  if (getBoolean(payload, 'ok') !== true) { return undefined; }
  if (getNumber(payload, 'schemaVersion') !== SURFACE_MANIFEST_SCHEMA_VERSION) { return undefined; }
  const rev: string = getString(payload, 'rev') ?? '';
  if (!validSurfaceManifestRev(rev)) { return undefined; }
  const release: Object | undefined = getRecord(payload, 'release');
  if (release === undefined) { return undefined; }
  const version: string = getString(release, 'version') ?? '';
  if (!validSurfaceReleasePart(version)) { return undefined; }
  const commit: string = getString(release, 'commit') ?? '';
  if (commit.length > SURFACE_MANIFEST_RELEASE_PART_MAX) { return undefined; }
  for (let i = 0; i < commit.length; i++) {
    const code: number = commit.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) { return undefined; }
  }
  const hasThirdParty: boolean | undefined = getBoolean(payload, 'hasThirdPartyClient');
  if (hasThirdParty === undefined) { return undefined; }
  const rawEntries: Object[] | undefined = getArray(payload, 'clientEntries');
  if (rawEntries === undefined) { return undefined; }
  const entries: DesktopSurfaceManifestEntry[] = [];
  const limit: number = rawEntries.length < SURFACE_MANIFEST_ENTRIES_MAX ?
    rawEntries.length : SURFACE_MANIFEST_ENTRIES_MAX;
  let hasInspector: boolean = false;
  for (let i = 0; i < limit; i++) {
    const entry: DesktopSurfaceManifestEntry | undefined = parseSurfaceManifestEntry(rawEntries[i]);
    if (entry === undefined) { continue; }
    if (entry.id === SURFACE_INSPECTOR_CLIENT_ID) { hasInspector = true; }
    entries.push(entry);
  }
  // batches 可选：只做容器校验，不参与缓存 / 渲染。
  const batches: Object[] | undefined = getArray(payload, 'batches');
  if (batches !== undefined && batches.length > SURFACE_MANIFEST_BATCHES_MAX) { return undefined; }
  return {
    rev: rev,
    releaseVersion: version,
    releaseCommit: commit,
    releaseKey: surfaceReleaseKey(version, commit),
    hasThirdPartyClient: hasThirdParty,
    clientEntries: entries,
    entryCount: entries.length,
    hasInspectorEntry: hasInspector,
    entriesKnown: true
  };
}

/** 日志用 rev 前缀（前 8 位）：不输出完整 rev / 清单内容。 */
export function surfaceManifestRevPrefix(rev: string): string {
  return rev.length > 8 ? rev.substring(0, 8) : rev;
}