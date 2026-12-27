/**
 * 同步存储层：`sync_units` 表 + Asset 资产搬运（docs/313 §2、§9 批次 B）。
 *
 * ── 表是**生产契约**，不要随手改 ───────────────────────────────────────
 * AGC 云侧「本地表名称」必须填 `sync_units`，字段逐字一致、`payload` 选 **Asset**、
 * 端侧去重主键填 `unit_id`。云侧实施后**列只能增不能改** ⇒ 扩展走 `metadata` 的 JSON。
 *
 * ── 两条硬约束（docs/307 官方口径，踩过）────────────────────────────────
 * 1. **字段一律不加 NOT NULL** —— 官方明说端云同步不接受 NOT NULL，违反时同步报
 *    `{"schedule":2,"code":1}`，且极难定位。
 * 2. **主键必须是全局唯一文本**（不能自增）—— 端云同步要求跨设备唯一。
 *
 * ── Asset 的 `size` 是契约 ─────────────────────────────────────────────
 * 官方强调 `Asset.size` 是端云同步判定"资产是否变更"的关键依据，
 * 必须全链路统一为**字节数、非负整数的字符串**。写成 `"7MB"` 会让同步判断失准。
 *
 * ── 边界 ───────────────────────────────────────────────────────────────
 * 本模块只管"表与资产"：建表、写行、读行、把文件搬进 `distributedFilesDir`。
 * **不认识**会话格式，也**不决定**同步什么（那是 SyncPlanner 的事）。
 *
 * @module sync/SyncStore
 */
import { relationalStore } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { fileIo as fs, fileUri } from '@kit.CoreFileKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { computeStableDeviceId, deviceIdNow, SyncUnit, UnitKind, setDeviceId } from './SyncModel';
import { SyncTask } from './SyncTask';
import {
  contractProblems, contractText, SYNC_COLUMNS, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE,
  SYNC_DB_NAME, SYNC_TABLE_NAME, syncMigrationColumns, syncTableDdl
} from './SyncContract';
import { sha256OfFile } from '../system/FileDigest';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/sync';

/** 生产表名（AGC「本地表名称」必须逐字一致）。口径来自 `SyncContract`，此处只做再导出。 */
export const SYNC_TABLE: string = SYNC_TABLE_NAME;

/**
 * **本地专有**登记表：记「单元 → 已登记不可变快照路径」。
 *
 * 【为什么不能继续拿 `sync_units.payload` 当路径真源】
 * 端云同步成功回填后，引擎会改写 `payload` 这个 ASSET 值（写 `assetId`、改 `status`），
 * 于是 `payload.path` 不再可信 —— 表现为 `reusableAsset()` 永远返回 undefined、
 * 每次都重新 `stageAsset` + `upsertUnit`，把「内容未变」的单元反复写脏，
 * 每次重试都走「更新云端已有记录」的资产路径（CloudKit `resource state is exist`
 * 快路径不回传 assetId）→ 稳定复现 `-1108 Asset id is empty`。
 *
 * 纪律：本表**只在本地**，绝不加入 AGC 云侧字段契约（云侧列只能是 `sync_units` 那 12 列）。
 */
export const LOCAL_ASSET_TABLE: string = 'sync_local_assets';

/**
 * 生产库名（= AGC 云侧**容器名**去掉 `.db`）。
 *
 * 沿用 AGC 上已建好的容器 `DSHM` —— 容器名与本地库名必须一致（官方要求）。
 * 换自建 AGC 项目 / 换容器时只改 `SyncContract.SYNC_CONTAINER`。
 */
export const SYNC_DB: string = SYNC_DB_NAME;

/** 资产文件落点（`distributedFilesDir` 下的子目录，官方要求资产放分布式文件路径）。 */
export const ASSET_DIR: string = 'dshm-sync-assets';
const ownedSnapshots: Set<string> = new Set<string>();
/** Retained registered/ambiguous snapshots are never auto-deleted. Refuse growth at 2 GiB. */
export const ASSET_BUDGET_BYTES: number = 2 * 1024 * 1024 * 1024;

/**
 * 稳定路径键：同一 unit_id 永远得到同一目录名（两路 FNV-1a 32 位拼成 16 位十六进制）。
 * 只用于本地资产目录命名（不是加密/防碰撞安全边界）。
 */
export function stableKeyOf(text: string): string {
  const s: string = String(text === undefined || text === null ? '' : text);
  let h1: number = 0x811c9dc5;
  let h2: number = 0x9e3779b9 ^ 0x01000193;
  for (let i: number = 0; i < s.length; i++) {
    const c: number = s.charCodeAt(i);
    h1 ^= c;
    h1 = (h1 + ((h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24))) >>> 0;
    h2 ^= c;
    h2 = (h2 + ((h2 << 1) + (h2 << 4) + (h2 << 7) + (h2 << 8) + (h2 << 24))) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/**
 * 运行时包名（由 {@link openStore} 从 `ctx.applicationInfo.name` 写入）。
 *
 * 【为什么要有它】排障文案里要写「AGC 已为哪个包名开启云空间」。写死包名在换包名
 * （自建 AGC 项目 / 并行测试包）后会把人带偏 —— 提示指向一个根本没装的包。
 */
let runtimeBundleName: string = '';
let runtimeDistributedRoot: string = '';
const DIST_ROOT: string = '/data/storage/el2/distributedfiles';

/** 当前包名（读不到时返回空串，调用方按占位符处理）。 */
export function syncBundleName(): string {
  return runtimeBundleName;
}

/**
 * 把本地绝对资产路径转成云端 Asset.path（相对 distributedFilesDir，含前导 /）。
 * 官方 Asset 契约：path 是应用沙箱内相对路径，uri 是 file://<bundle>/<绝对路径>；
 * 上传绝对路径会被云同步再拼一次根目录，下载端落盘成双前缀路径。
 */
export function relativeAssetPath(absPath: string): string {
  const p: string = String(absPath === undefined || absPath === null ? '' : absPath);
  const root: string = runtimeDistributedRoot;
  if (root.length > 0 && p.startsWith(root + '/')) {
    return p.slice(root.length);
  }
  if (p.startsWith(DIST_ROOT + '/')) {
    return p.slice(DIST_ROOT.length);
  }
  return p;
}

/** 构造规范的单前缀 file:// URI（与绝对 sandbox 路径一一对应）。 */
export function canonicalAssetUri(absPath: string): string {
  const p: string = String(absPath === undefined || absPath === null ? '' : absPath);
  if (runtimeBundleName.length > 0 && p.startsWith(DIST_ROOT + '/')) {
    return `file://${runtimeBundleName}${p}`;
  }
  return fileUri.getUriFromPath(p);
}

/**
 * 把同步表里读到的 Asset.path / Asset.uri 归一成「本机可 stat 的绝对路径」。
 * 云端可能下发相对路径（/dshm-sync-assets/...）、历史绝对路径或双前缀 bad uri；
 * 全部收敛到 distributedFilesDir 下的绝对路径，不改变未知外部路径。
 */
export function normalizeAssetPath(rawPath: string, rawUri: string = ''): string {
  const p: string = String(rawPath === undefined || rawPath === null ? '' : rawPath);
  const root: string = runtimeDistributedRoot;
  if (p.length > 0) {
    if (p.startsWith(DIST_ROOT + '/')) {
      const second: number = p.indexOf(DIST_ROOT, DIST_ROOT.length);
      if (second > 0) {
        return p.slice(second);
      }
      return p;
    }
    if (root.length > 0) {
      if (p.startsWith(root + '/')) {
        return p;
      }
      if (p.startsWith(`/${ASSET_DIR}/`)) {
        return root + p;
      }
      if (p.startsWith(`${ASSET_DIR}/`)) {
        return root + '/' + p;
      }
    }
  }
  const u: string = String(rawUri === undefined || rawUri === null ? '' : rawUri);
  if (u.startsWith('file://')) {
    const rest: string = u.slice('file://'.length);
    const slash: number = rest.indexOf('/');
    if (slash >= 0) {
      const pathPart: string = rest.slice(slash);
      if (pathPart.startsWith(DIST_ROOT + '/')) {
        const last: number = pathPart.lastIndexOf(DIST_ROOT);
        return pathPart.slice(last);
      }
      if (root.length > 0 && pathPart.startsWith(`/${ASSET_DIR}/`)) {
        return root + pathPart;
      }
      if (root.length > 0 && pathPart.startsWith(`${ASSET_DIR}/`)) {
        return root + '/' + pathPart;
      }
      const lastRoot: number = pathPart.lastIndexOf(DIST_ROOT);
      if (root.length > 0 && lastRoot >= 0) {
        return pathPart.slice(lastRoot);
      }
    }
  }
  return p;
}

/** 契约的可照抄文本（排障 / 报告用；内容由 `SyncContract.contractText()` 生成）。 */
export function syncContractText(): string {
  return contractText();
}

function retainedAssetBytes(dir: string): number {
  let bytes: number = 0;
  const children: string[] = fs.listFileSync(dir);
  for (const name of children) {
    const child: string = `${dir}/${name}`;
    const stat: fs.Stat = fs.statSync(child);
    if (stat.isDirectory()) {
      bytes += retainedAssetBytes(child);
    } else {
      bytes += stat.size;
    }
  }
  return bytes;
}

/** Reuse only an already registered immutable path whose actual bytes still match. */
export async function reusableAsset(store: relationalStore.RdbStore, unitId: string,
  sha: string, task: SyncTask): Promise<relationalStore.Asset | undefined> {
  task.check();
  /*
   * 先查**本地账本**：云端回填会改写 `payload`（写 assetId、改 status），
   * 拿 `payload` 当路径真源必然在「同步成功过一次之后」全部失效（见 LOCAL_ASSET_TABLE 注释）。
   */
  const fromLedger: relationalStore.Asset | undefined = await ledgerAsset(store, unitId, sha, task);
  task.check();
  if (fromLedger !== undefined) { return fromLedger; }
  /* 账本没有（升级前的老行 / 刚建表）→ 退回旧的 payload 判断，能命中就顺手补账本。 */
  const legacy: relationalStore.Asset | undefined = await legacyPayloadAsset(store, unitId, sha, task);
  if (legacy !== undefined) {
    await recordLocalAsset(store, unitId, legacy.path, sha, legacy.size);
  }
  return legacy;
}

/** 用路径 + 期望 size 现场重建一个 ASSET 值（不改库、只用于喂给上层）。 */
function assetOfPath(path: string, size: string, stat: fs.Stat): relationalStore.Asset {
  const slash: number = path.lastIndexOf('/');
  return {
    name: path.slice(slash + 1),
    uri: canonicalAssetUri(path),
    path: path,
    createTime: String(Math.floor(stat.ctime * 1000)),
    modifyTime: String(Math.floor(stat.mtime * 1000)),
    size: size,
    status: relationalStore.AssetStatus.ASSET_NORMAL
  };
}

/** 查本地账本并校验「路径仍在 + 字节数一致 + 内容 sha 一致」。 */
async function ledgerAsset(store: relationalStore.RdbStore, unitId: string,
  sha: string, task: SyncTask): Promise<relationalStore.Asset | undefined> {
  let rs: relationalStore.ResultSet;
  try {
    /*
     * JOIN：账本命中还要求 `sync_units` 里**确实有这一行**。
     * 否则（用户清库/重装后重传）会只跳过不落行，云端反而少了这份数据。
     */
    rs = await store.querySql(
      `SELECT l.path AS path, l.sha256 AS sha256, l.size AS size FROM ${LOCAL_ASSET_TABLE} l ` +
      `JOIN ${SYNC_TABLE} u ON u.unit_id = l.unit_id WHERE l.unit_id = ?`, [unitId]);
  } catch (e) {
    return undefined;
  }
  try {
    task.check();
    if (!(await rs.goToFirstRow())) { return undefined; }
    task.check();
    const pathIdx: number = rs.getColumnIndex('path');
    const shaIdx: number = rs.getColumnIndex('sha256');
    const sizeIdx: number = rs.getColumnIndex('size');
    const path: string = rs.isColumnNull(pathIdx) ? '' : rs.getString(pathIdx);
    const recordedSha: string = rs.isColumnNull(shaIdx) ? '' : rs.getString(shaIdx);
    const recordedSize: string = rs.isColumnNull(sizeIdx) ? '' : rs.getString(sizeIdx);
    task.check();
    if (path.length === 0 || recordedSha !== sha || !fs.accessSync(path)) { return undefined; }
    const stat: fs.Stat = fs.statSync(path);
    if (String(Math.max(0, Math.floor(stat.size))) !== recordedSize) { return undefined; }
    const digest: string = await sha256OfFile(path);
    task.check();
    if (digest !== sha) { return undefined; }
    return assetOfPath(path, recordedSize, stat);
  } catch (e) {
    return undefined;
  } finally {
    await rs.close();
  }
}

/** 旧口径：读 `sync_units.payload`。仅在账本未命中时兜底。 */
async function legacyPayloadAsset(store: relationalStore.RdbStore, unitId: string,
  sha: string, task: SyncTask): Promise<relationalStore.Asset | undefined> {
  const rs = await store.querySql(`SELECT sha256, payload FROM ${SYNC_TABLE} WHERE unit_id = ?`, [unitId]);
  try {
    task.check();
    if (!(await rs.goToFirstRow())) { return undefined; }
    task.check();
    if (rs.getString(rs.getColumnIndex('sha256')) !== sha) { return undefined; }
    /*
     * `getAsset` 在 payload 不是合法 Asset 值时**抛**（真机实测：ASSET 列里是普通 JSON 串时
     * 报 `Inner error.`，2026-12-09）。这条只是"兜底复用"的加速路径，读不出来就当没命中：
     * 让它把异常抛给上层会连带打断本该继续的 stageAsset。
     */
    const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
    const localPath: string = normalizeAssetPath(asset.path, asset.uri === undefined ? '' : String(asset.uri));
    // Only this implementation's immutable snapshot namespaces qualify for reuse.
    if (localPath.indexOf(`/${ASSET_DIR}/snapshot-`) < 0) { return undefined; }
    if (asset.status !== relationalStore.AssetStatus.ASSET_NORMAL || !fs.accessSync(localPath)) { return undefined; }
    const digest: string = await sha256OfFile(localPath);
    task.check();
    if (digest !== sha || fs.statSync(localPath).size !== Number(asset.size)) { return undefined; }
    return assetOfPath(localPath, asset.size, fs.statSync(localPath));
  } catch (e) {
    return undefined;
  } finally {
    await rs.close();
  }
}

/**
 * 把「单元 → 已登记快照路径」写进本地账本（尽力而为：失败不影响同步主流程）。
 *
 * 用 REPLACE 而不是 insert：同一 unit_id 换快照时直接覆盖旧路径。
 */
async function recordLocalAsset(store: relationalStore.RdbStore, unitId: string,
  path: string, sha: string, size: string, syncedSha: string = ''): Promise<void> {
  try {
    const row: relationalStore.ValuesBucket = {
      'unit_id': unitId,
      'path': path,
      'sha256': sha,
      'size': size,
      'synced_sha': syncedSha
    };
    await store.insert(LOCAL_ASSET_TABLE, row, relationalStore.ConflictResolution.ON_CONFLICT_REPLACE);
  } catch (e) {
    /* 账本只是加速层：写不进去就当没有，下次重新 stage */
  }
}

/** Only snapshots proved never submitted may be reclaimed by this process. */
export function discardUnregisteredAsset(asset: relationalStore.Asset): void {
  if (!ownedSnapshots.has(asset.path)) { return; }
  try {
    fs.unlinkSync(asset.path);
    fs.rmdirSync(asset.path.slice(0, asset.path.lastIndexOf('/')));
    ownedSnapshots.delete(asset.path);
  } catch (e) { /* retained for diagnosis; never expand cleanup beyond ownership */ }
}

/** 数据库实例与操作结果。 */
export interface StoreResult<T> {
  ok: boolean;
  error: string;
  value: T | null;
}

function fail<T>(msg: string): StoreResult<T> {
  return { ok: false, error: msg, value: null };
}

function okOf<T>(v: T): StoreResult<T> {
  return { ok: true, error: '', value: v };
}

function errText(e: Object): string {
  const be: BusinessError = e as BusinessError;
  if (be !== undefined && be.message !== undefined) {
    return `[${be.code}] ${be.message}`;
  }
  return String(e);
}

/**
 * 打开（并按需建表）同步库。
 *
 * 【为什么每次都要 DROP 重建表】——**不**。正式库绝不能重建：那会清掉用户已同步的记录，
 * 进而让端云同步把"本机没有"当成"删除"。
 * 这里只用 `CREATE TABLE IF NOT EXISTS`；表结构变更必须走迁移（列只能增）。
 */
/**
 * 进程内只保留**一个**同步库实例。
 *
 * 【为什么要单例（2026-11-03，云同步 CLOUD_DISABLED 排查结论之一）】
 * SDK `StoreConfig.name` 的原文：*"Creating two databases with the same name in the same process
 * is prohibited; otherwise, functions such as device-device sync, **device-cloud sync**, silent
 * access, and key backup may malfunction."*
 *
 * 而本文件原先的 `openStore()` 每次都被 `SyncEngine` / `UploadRunner` 直接调用（5 处以上），
 * 等于在**同一进程里反复对同名库调用 `getRdbStore`** —— 正是上面那句警告所说的场景。
 * 现在改为进程内缓存：第一次打开后复用，后续调用直接返回同一个实例。
 */
let storeCache: relationalStore.RdbStore | null = null;




/**
 * 读/建本机设备标识：`<files>/dshm-device-id`，内容形如 `MatePadPro13-3f2a9c1d`。
 *
 * 【为什么不用序列号/IMEI】那是设备唯一标识，属敏感信息，云同步只需要"能区分是哪台设备"，
 * 型号 + 一次性随机后缀就够，且不触碰任何系统标识接口（也就没有额外权限要求）。
 */
function ensureDeviceId(ctx: common.Context): void {
  try {
    /* 稳定设备标识：按设备属性计算，跨卸载重装保持不变，用于恢复本设备自己的备份。 */
    const id: string = computeStableDeviceId();
    setDeviceId(id);
    const p: string = `${ctx.filesDir}/dshm-device-id`;
    try {
      const file: fs.File = fs.openSync(p, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(file.fd, id + '\n');
      } finally {
        fs.closeSync(file);
      }
    } catch (writeError) {
      /* 文件只作诊断，写不进去不影响设备标识 */
    }
  } catch (e) {
    /* 计算失败：不阻塞同步 */
  }
}

export async function openStore(ctx: common.Context): Promise<StoreResult<relationalStore.RdbStore>> {
  if (storeCache !== null) {
    return okOf(storeCache);
  }
  /*
   * 记下运行时包名（自建 AGC 项目换包名后，排障文案必须跟着变，
   * 不能像以前那样把 `com.dshm.dshclient` 写死在提示里）。
   */
  try {
    const name: string = ctx === undefined || ctx === null ? '' : String(ctx.applicationInfo?.name ?? '');
    if (name.length > 0) {
      runtimeBundleName = name;
    }
    if (ctx !== undefined && ctx !== null && ctx.distributedFilesDir !== undefined) {
      runtimeDistributedRoot = String(ctx.distributedFilesDir);
    }
  } catch (e) {
    /* 读不到包名：排障文案退回占位符，不影响同步 */
  }
  /*
   * 契约自检：本地建表前先确认契约自洽（列数/主键/Asset/NOT NULL/数据类型名合法性）。
   * 有问题就**不开库** —— 与其带着一份对不上云侧的契约去同步（表现为 -1108 / code=3），
   * 不如立刻失败并把该配什么说清楚。
   */
  const problems: string[] = contractProblems();
  if (problems.length > 0) {
    return fail<relationalStore.RdbStore>('云侧契约自检未通过：' + problems.join('；')
      + '（云侧应配：容器 ' + SYNC_CONTAINER + '、数据类型 ' + SYNC_CLOUD_OBJECT_TYPE
      + '、「本地表名称」' + SYNC_TABLE_NAME + '、' + SYNC_COLUMNS.length + ' 个字段且无 NOT NULL）');
  }
  const config: relationalStore.StoreConfig = {
    name: SYNC_DB,
    securityLevel: relationalStore.SecurityLevel.S1
  };
  let store: relationalStore.RdbStore | null = null;
  try {
    store = await relationalStore.getRdbStore(ctx, config);
  } catch (e) {
    return fail<relationalStore.RdbStore>(`打开同步库失败：${errText(e as Object)}`);
  }
  if (store === null) {
    return fail<relationalStore.RdbStore>('打开同步库失败：实例为空');
  }
  /*
   * 建表 DDL **由 `SyncContract` 逐字生成**（2026-12-09 起）。
   *
   * 【为什么不再手写】这 12 列是云侧生产契约：手写一份 DDL、云侧控制台再人抄一遍，
   * 两边漂移的表现是「同步失败 / 资产回填 -1108」而不是编译错误。契约收敛到
   * `SyncContract` 后，本地不可能偏离它，门禁还能打印出可直接照抄的云侧配置。
   *
   * 纪律（官方硬约束）：**任何列都不加 NOT NULL**；主键是全局唯一文本 `unit_id`。
   */
  const ddl: string = syncTableDdl();
  try {
    await store.executeSql(ddl);
  } catch (e) {
    return fail<relationalStore.RdbStore>(`建表失败：${errText(e as Object)}`);
  }
  /*
   * 迁移：老库已存在时 `CREATE TABLE IF NOT EXISTS` 不会补列 ⇒ 逐列 `ALTER TABLE ADD COLUMN`。
   * 失败只可能是"列已存在"，属正常路径，不判红。
   * 列清单来自契约（主键列除外：主键无法用 ALTER 补，老库必有 `unit_id`）。
   */
  const migrations: string[] = syncMigrationColumns();
  for (let i: number = 0; i < migrations.length; i++) {
    try {
      await store.executeSql(`ALTER TABLE ${SYNC_TABLE} ADD COLUMN ${migrations[i]}`);
    } catch (e) {
      /* 列已存在：忽略 */
    }
  }
  /*
   * 本地专有登记表（见 {@link LOCAL_ASSET_TABLE} 注释）：端云同步看不见它（未声明分布式表、
   * 不在 cloudSync 的表清单里），只做「单元 → 已登记快照路径」的本地账本。
   */
  try {
    await store.executeSql(
      `CREATE TABLE IF NOT EXISTS ${LOCAL_ASSET_TABLE} (` +
      'unit_id TEXT PRIMARY KEY, ' +
      'path TEXT, ' +
      'sha256 TEXT, ' +
      'size TEXT, ' +
      'synced_sha TEXT' +
      ')');
    /* 老库补列：账本新增「本机上次同步确认过的摘要」（失败=列已存在） */
    try {
      await store.executeSql(`ALTER TABLE ${LOCAL_ASSET_TABLE} ADD COLUMN synced_sha TEXT`);
    } catch (alterError) {
      /* 列已存在：正常路径 */
    }
  } catch (e) {
    /* 建表失败不阻断同步：退化为旧行为（每次重 stage） */
  }
  /*
   * 兼容云侧容器里遗留的旧探针数据类型：AGC 生产环境不允许删改已实施的记录类型，
   * 但分布式数据框架在声明 sync_units 时会按容器全量 schema 解析所有记录类型；
   * 本地缺少 `sync_probe` / `DSHM` 表会导致 AnalysisSchema errCode[-1003] + Column mismatch，
   * 进而阻断 sync_units 的资产同步。建空表只用于让 schema 解析通过，不声明为分布式表。
   * 只做 CREATE IF NOT EXISTS + 补列，绝不 DROP 已有表。
   */
  const legacyProbeDdls: string[] = [
    'CREATE TABLE IF NOT EXISTS sync_probe (' +
    'unit_id TEXT PRIMARY KEY, workspace TEXT, session_id TEXT, version INTEGER, ' +
    'sha256 TEXT, bytes INTEGER, updated_at INTEGER, payload BLOB, ' +
    'device_id TEXT, uploaded_at INTEGER)',
    'CREATE TABLE IF NOT EXISTS "DSHM" (' +
    'unit_id TEXT PRIMARY KEY, kind TEXT, workspace_id TEXT, session_id TEXT, ' +
    'version INTEGER, sha256 TEXT, bytes INTEGER, updated_at INTEGER, metadata TEXT, ' +
    'payload BLOB, "DSHM" TEXT)'
  ];
  for (let i: number = 0; i < legacyProbeDdls.length; i++) {
    try {
      await store.executeSql(legacyProbeDdls[i]);
    } catch (legacyError) {
      /* 旧表兼容失败不阻断主表：让后续云同步诊断继续暴露真实原因 */
    }
  }
  const legacyProbeAlters: string[] = [
    'ALTER TABLE sync_probe ADD COLUMN device_id TEXT',
    'ALTER TABLE sync_probe ADD COLUMN uploaded_at INTEGER',
    'ALTER TABLE "DSHM" ADD COLUMN "DSHM" TEXT'
  ];
  for (let i: number = 0; i < legacyProbeAlters.length; i++) {
    try {
      await store.executeSql(legacyProbeAlters[i]);
    } catch (legacyAlterError) {
      /* 列已存在：正常路径 */
    }
  }
  storeCache = store;
  ensureDeviceId(ctx);
  return okOf(store);
}

/**
 * 把一个文件搬进 `distributedFilesDir` 并构造 Asset 描述（稳定路径 + 原子替换）。
 *
 * 【稳定路径】`dshm-sync-assets/units/<stableKey(unitId)>/<安全文件名>`：
 *   · 同一逻辑单元永远同一路径，内容变化时**原地替换**（临时文件 + rename）；
 *   · 不随机建 snapshot-* 目录，不会随同步次数无限膨胀；
 *   · 路径在设备间由 unit_id 唯一确定（另一台设备下载后也落在同一相对路径）。
 *
 * @param ctx 应用上下文
 * @param srcPath 源文件绝对路径
 * @param assetName 资产名（调用方传 unit_id，既做路径键也做云端 asset.name；必须稳定）
 * @returns 成功后 `value` 是 Asset 描述
 */
export function stageAsset(ctx: common.Context, srcPath: string,
  assetName: string): StoreResult<relationalStore.Asset> {
  const dir: string = `${ctx.distributedFilesDir}/${ASSET_DIR}`;
  let tmpPath: string = '';
  try {
    if (runtimeDistributedRoot.length === 0) {
      runtimeDistributedRoot = String(ctx.distributedFilesDir);
    }
    if (runtimeBundleName.length === 0) {
      const bn: string = String(ctx.applicationInfo?.name ?? '');
      if (bn.length > 0) {
        runtimeBundleName = bn;
      }
    }
    if (!fs.accessSync(dir)) {
      fs.mkdirSync(dir, true);
    }
    const sourceBytes: number = fs.statSync(srcPath).size;
    if (retainedAssetBytes(dir) + sourceBytes > ASSET_BUDGET_BYTES) {
      return fail<relationalStore.Asset>('同步资产保留空间预算不足（2 GiB）；已登记资产可能仍被系统引用，不自动删除，请先减少同步范围');
    }
    const safe: string = String(assetName === undefined ? '' : assetName)
      .replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
    const name: string = safe.length > 0 ? safe : `asset-${Date.now()}.bin`;
    const unitDir: string = `${dir}/units/${stableKeyOf(assetName)}`;
    if (!fs.accessSync(unitDir)) {
      fs.mkdirSync(unitDir, true);
    }
    const target: string = `${unitDir}/${name}`;
    tmpPath = `${unitDir}/.${name}.tmp-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    fs.copyFileSync(srcPath, tmpPath);
    const stat: fs.Stat = fs.statSync(tmpPath);
    /* 优先原子 rename 覆盖旧目标，避免「先 unlink 再 rename」中断时留下表有行、资产缺失的坏行；
     * 仅在不支持覆盖的文件系统上回退到删除重建。 */
    try {
      fs.renameSync(tmpPath, target);
    } catch (renameError) {
      if (fs.accessSync(target)) {
        fs.unlinkSync(target);
      }
      fs.renameSync(tmpPath, target);
    }
    tmpPath = '';
    if (retainedAssetBytes(dir) > ASSET_BUDGET_BYTES) {
      throw new Error('复制期间源文件增长，资产超过2 GiB预算；本次未登记副本已拒绝');
    }
    /* 云同步 Asset.uri 必须是系统 file URI（file://docs/...），不能用 'file://' + 裸路径拼：
     * 拼出来的 URI 在云端/端侧都解析不到真实文件，表现为「文件不存在」。
     * getUriFromPath 对非法路径/无权限会抛 401；不猜、不拼字符串兜底，
     * 拿不到 URI 就按失败处理（走下方 catch 清理本次副本），避免登记坏资产。 */
    let assetUri: string = '';
    try {
      assetUri = canonicalAssetUri(target);
    } catch (err) {
      const e = err as BusinessError;
      throw new Error(`资产路径转 file URI 失败（code=${e.code}）：${e.message}`);
    }
    if (assetUri.length === 0) {
      throw new Error('资产路径转 file URI 返回空值，拒绝登记');
    }
    const asset: relationalStore.Asset = {
      name: name,
      uri: assetUri,
      path: target,
      createTime: String(Math.floor(stat.atime * 1000)),
      modifyTime: String(Math.floor(stat.mtime * 1000)),
      /* ★ 字节数、非负整数的字符串（官方契约） */
      size: String(Math.max(0, Math.floor(stat.size))),
      status: relationalStore.AssetStatus.ASSET_NORMAL
    };
    ownedSnapshots.add(target);
    return okOf(asset);
  } catch (e) {
    if (tmpPath.length > 0) {
      try { fs.unlinkSync(tmpPath); } catch (cleanupError) { /* 可能未创建 */ }
    }
    return fail<relationalStore.Asset>(`暂存资产失败：${errText(e as Object)}`);
  }
}

/** 稳定导入资产根（新版 units/<key>/<file>；旧版 snapshot-* 不再兼容下载）。 */
export function stableImportAssetRoot(ctx: common.Context): string {
  return `${ctx.distributedFilesDir}/${ASSET_DIR}/units`;
}

/** 是否为旧版 snapshot 资产路径（不兼容恢复，直接跳过）。 */
export function isLegacySnapshotAssetPath(path: string): boolean {
  const p: string = String(path === undefined || path === null ? '' : path);
  return p.indexOf(`/${ASSET_DIR}/snapshot-`) >= 0;
}

/** 是否为可接受的稳定导入资产路径（严格限制在 dshm-sync-assets/units/ 内）。 */
export function isStableImportAssetPath(ctx: common.Context, path: string): boolean {
  const p: string = String(path === undefined || path === null ? '' : path);
  const root: string = stableImportAssetRoot(ctx);
  if (!p.startsWith(root + '/') || p.length <= root.length + 1) {
    return false;
  }
  if (p.indexOf('/../') >= 0 || p.indexOf('/./') >= 0 || p.endsWith('/..') || p.endsWith('/.')) {
    return false;
  }
  return true;
}

/** 预建稳定资产目录：只创建 dshm-sync-assets/units/ 下父目录，绝不触碰 snapshot-* 或越界路径。 */
export interface AssetDirPrepResult {
  created: number;
  errors: string[];
}

export function ensureImportAssetDirs(ctx: common.Context, paths: string[]): AssetDirPrepResult {
  const out: AssetDirPrepResult = { created: 0, errors: [] };
  const root: string = stableImportAssetRoot(ctx);
  for (let i: number = 0; i < paths.length; i++) {
    const path: string = String(paths[i] === undefined || paths[i] === null ? '' : paths[i]);
    if (!isStableImportAssetPath(ctx, path)) {
      continue;
    }
    const slash: number = path.lastIndexOf('/');
    if (slash <= root.length) {
      continue;
    }
    const parent: string = path.slice(0, slash);
    if (!parent.startsWith(root + '/') || parent.indexOf('/../') >= 0 || parent.indexOf('/./') >= 0) {
      out.errors.push(`资产目录路径非法：${parent}`);
      continue;
    }
    try {
      if (!fs.accessSync(parent)) {
        fs.mkdirSync(parent, true);
        out.created += 1;
      }
    } catch (e) {
      out.errors.push(`预建资产目录失败：${parent}（${errText(e as Object)}）`);
    }
  }
  return out;
}

/** 同步表一行的快照（对账用）。 */
export interface SyncRow {
  unitId: string;
  kind: string;
  workspaceId: string;
  sessionId: string;
  version: number;
  sha256: string;
  bytes: number;
  updatedAt: number;
  metadata: string;
  deviceId: string;
  uploadedAt: number;
  /** payload 资产的本地路径（读不出来为空串） */
  assetPath: string;
  /** payload 资产的 size 字符串 */
  assetSize: string;
}

/** 本地账本一行（unit_id → 稳定资产路径 + 上次同步确认的摘要）。 */
export interface LedgerRow {
  unitId: string;
  path: string;
  sha256: string;
  size: string;
  syncedSha: string;
}

/** 写库/上云用：path 统一写相对 distributedFilesDir 的稳定路径（本机内存 Asset 仍保留绝对路径）。 */
function cloudAsset(a: relationalStore.Asset): relationalStore.Asset {
  return {
    name: a.name,
    uri: a.uri,
    path: relativeAssetPath(a.path),
    createTime: a.createTime,
    modifyTime: a.modifyTime,
    size: a.size,
    status: a.status
  };
}

function rowBucket(unit: SyncUnit, asset: relationalStore.Asset): relationalStore.ValuesBucket {
  return {
    'unit_id': unit.unitId,
    'kind': String(unit.kind),
    'workspace_id': unit.workspaceId,
    'session_id': unit.sessionId,
    'version': unit.version,
    'sha256': unit.sha256,
    'bytes': unit.bytes,
    'updated_at': unit.updatedAt,
    'metadata': unit.metadata,
    'device_id': unit.deviceId,
    'uploaded_at': unit.uploadedAt,
    'payload': cloudAsset(asset)
  };
}

/** 复制 Asset 并改 status（ArkTS 禁止对象展开，逐字段写）。 */
function assetWithStatus(a: relationalStore.Asset, status: relationalStore.AssetStatus): relationalStore.Asset {
  return {
    name: a.name,
    uri: a.uri,
    path: a.path,
    createTime: a.createTime,
    modifyTime: a.modifyTime,
    size: a.size,
    status: status
  };
}

/**
 * 新增一行同步单元（仅用于云端/本地都没有的单元）。
 * 成功后移出 ownedSnapshots（资产已交给表/系统，本进程不再清理）。
 */
export async function insertUnit(store: relationalStore.RdbStore,
  unit: SyncUnit, asset: relationalStore.Asset, task: SyncTask = new SyncTask()): Promise<StoreResult<boolean>> {
  try {
    task.check();
    ownedSnapshots.delete(asset.path);
    await store.insert(SYNC_TABLE, rowBucket(unit, asset));
    await recordLocalAsset(store, unit.unitId, asset.path, unit.sha256, String(asset.size));
    return okOf(true);
  } catch (e) {
    return fail<boolean>(`新增单元失败：${errText(e as Object)}`);
  }
}

/**
 * 原地更新一行同步单元。
 *
 * 【关键】资产 status 必须写 `ASSET_UPDATE`：上游引擎对「更新」行的资产按 status 判定是否重传，
 * 写 `ASSET_NORMAL` 会被当成未变化（云端资产永远是旧文件）。
 */
export async function updateUnit(store: relationalStore.RdbStore,
  unit: SyncUnit, asset: relationalStore.Asset, task: SyncTask = new SyncTask()): Promise<StoreResult<boolean>> {
  try {
    task.check();
    const updatedAsset: relationalStore.Asset = assetWithStatus(asset, relationalStore.AssetStatus.ASSET_UPDATE);
    const bucket: relationalStore.ValuesBucket = rowBucket(unit, updatedAsset);
    const predicates: relationalStore.RdbPredicates = new relationalStore.RdbPredicates(SYNC_TABLE);
    predicates.equalTo('unit_id', unit.unitId);
    ownedSnapshots.delete(asset.path);
    const changed: number = await store.update(bucket, predicates);
    task.check();
    if (changed === 0) {
      return fail<boolean>('更新单元失败：同步表中没有对应行');
    }
    await recordLocalAsset(store, unit.unitId, asset.path, unit.sha256, String(asset.size));
    return okOf(true);
  } catch (e) {
    return fail<boolean>(`更新单元失败：${errText(e as Object)}`);
  }
}

/**
 * 删除同步表里指定的行（只应由上传器对本机归属的行调用）。
 * 同时移除本地账本对应行；本地资产文件由 gcSyncAssets 按引用统一回收。
 */
export async function deleteUnits(store: relationalStore.RdbStore,
  unitIds: string[], task: SyncTask = new SyncTask()): Promise<StoreResult<number>> {
  let deleted: number = 0;
  try {
    for (let i: number = 0; i < unitIds.length; i++) {
      task.check();
      const id: string = unitIds[i];
      const predicates: relationalStore.RdbPredicates = new relationalStore.RdbPredicates(SYNC_TABLE);
      predicates.equalTo('unit_id', id);
      await store.delete(predicates);
      await store.executeSql(`DELETE FROM ${LOCAL_ASSET_TABLE} WHERE unit_id = ?`, [id]);
      deleted++;
    }
    return okOf(deleted);
  } catch (e) {
    return fail<number>(`删除单元失败（已删 ${deleted}）：${errText(e as Object)}`);
  }
}

/** 读出同步表全部行的快照（对账与清理用）。 */
export async function loadUnitSnapshot(store: relationalStore.RdbStore): Promise<StoreResult<SyncRow[]>> {
  const out: SyncRow[] = [];
  try {
    const rs = await store.querySql(
      `SELECT unit_id, kind, workspace_id, session_id, version, sha256, bytes, updated_at, metadata, payload, ` +
      `device_id, uploaded_at FROM ${SYNC_TABLE} ORDER BY unit_id`);
    try {
      while (await rs.goToNextRow()) {
        let assetPath: string = '';
        let assetSize: string = '';
        try {
          const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
          const rawPath: string = asset.path === undefined ? '' : String(asset.path);
          const rawUri: string = asset.uri === undefined ? '' : String(asset.uri);
          assetPath = normalizeAssetPath(rawPath, rawUri);
          assetSize = asset.size === undefined ? '' : String(asset.size);
        } catch (assetError) {
          assetPath = '';
        }
        out.push({
          unitId: rs.getString(rs.getColumnIndex('unit_id')),
          kind: rs.getString(rs.getColumnIndex('kind')),
          workspaceId: rs.getString(rs.getColumnIndex('workspace_id')),
          sessionId: rs.getString(rs.getColumnIndex('session_id')),
          version: rs.getLong(rs.getColumnIndex('version')),
          sha256: rs.getString(rs.getColumnIndex('sha256')),
          bytes: rs.getLong(rs.getColumnIndex('bytes')),
          updatedAt: rs.getLong(rs.getColumnIndex('updated_at')),
          metadata: rs.getString(rs.getColumnIndex('metadata')),
          deviceId: rs.getString(rs.getColumnIndex('device_id')),
          uploadedAt: rs.getLong(rs.getColumnIndex('uploaded_at')),
          assetPath: assetPath,
          assetSize: assetSize
        });
      }
    } finally {
      await rs.close();
    }
    return okOf(out);
  } catch (e) {
    return fail<SyncRow[]>(`读取同步表快照失败：${errText(e as Object)}`);
  }
}

/** 读出本地账本（unit_id → 资产路径 + 上次同步确认的摘要）。 */
export async function loadLedger(store: relationalStore.RdbStore): Promise<StoreResult<Map<string, LedgerRow>>> {
  const map: Map<string, LedgerRow> = new Map<string, LedgerRow>();
  try {
    const rs = await store.querySql(
      `SELECT unit_id, path, sha256, size, synced_sha FROM ${LOCAL_ASSET_TABLE}`);
    try {
      while (await rs.goToNextRow()) {
        const id: string = rs.getString(rs.getColumnIndex('unit_id'));
        const syncedIdx: number = rs.getColumnIndex('synced_sha');
        const synced: string = syncedIdx >= 0 && !rs.isColumnNull(syncedIdx) ? rs.getString(syncedIdx) : '';
        map.set(id, {
          unitId: id,
          path: rs.getString(rs.getColumnIndex('path')),
          sha256: rs.getString(rs.getColumnIndex('sha256')),
          size: rs.getString(rs.getColumnIndex('size')),
          syncedSha: synced
        });
      }
    } finally {
      await rs.close();
    }
    return okOf(map);
  } catch (e) {
    /* 账本不可读不阻断对账：当作没有记录（本机改动会被判定为变化） */
    return okOf(map);
  }
}

/** 记下某单元「本机上次同步成功确认的摘要」（推送成功后调用）。 */
export async function markSynced(store: relationalStore.RdbStore,
  unitId: string, sha: string): Promise<void> {
  try {
    /* upsert：导入单元可能没有账本行（只有上传时才会创建），UPDATE 0 行命中会永远判冲突。 */
    await store.executeSql(
      `INSERT OR IGNORE INTO ${LOCAL_ASSET_TABLE} (unit_id, synced_sha) VALUES (?, ?)`, [unitId, sha]);
    await store.executeSql(`UPDATE ${LOCAL_ASSET_TABLE} SET synced_sha = ? WHERE unit_id = ?`, [sha, unitId]);
  } catch (e) {
    /* 尽力而为：失败只会让下次对账更保守（按冲突处理） */
  }
}

/** 递归删除目录树（仅用于 GC 已判定无引用的资产目录）。 */
function removeTree(path: string): void {
  let names: string[] = [];
  try {
    names = fs.listFileSync(path);
  } catch (e) {
    return;
  }
  for (let i: number = 0; i < names.length; i++) {
    const child: string = `${path}/${names[i]}`;
    try {
      const st: fs.Stat = fs.statSync(child);
      if (st.isDirectory()) {
        removeTree(child);
      } else {
        fs.unlinkSync(child);
      }
    } catch (e) {
      /* 单个子项删不掉：保留该目录，不视为失败 */
    }
  }
  try {
    fs.rmdirSync(path);
  } catch (e) {
    /* 非空或已不存在 */
  }
}

/**
 * 回收无引用的本地资产：
 *   · `units/<key>`：只有当没有任何同步表行/账本引用该 key 时才删除；
 *   · 旧版 `snapshot-*` 目录：只有没有任何同步表行/账本引用其中路径时才删除。
 * `keepUnitIds` 必须包含同步表里**所有设备**的行（不能误删其他设备的资产缓存）。
 */
export function gcSyncAssets(ctx: common.Context, keepUnitIds: string[], keepPaths: string[]): void {
  const dir: string = `${ctx.distributedFilesDir}/${ASSET_DIR}`;
  try {
    if (!fs.accessSync(dir)) {
      return;
    }
  } catch (e) {
    return;
  }
  const keepKeys: Set<string> = new Set<string>();
  const keepPathsSet: Set<string> = new Set<string>();
  for (let i: number = 0; i < keepUnitIds.length; i++) {
    keepKeys.add(stableKeyOf(keepUnitIds[i]));
  }
  for (let i: number = 0; i < keepPaths.length; i++) {
    const p: string = String(keepPaths[i] === undefined || keepPaths[i] === null ? '' : keepPaths[i]);
    if (p.length > 0) {
      keepPathsSet.add(p);
    }
  }
  const unitsRoot: string = `${dir}/units`;
  try {
    if (fs.accessSync(unitsRoot)) {
      const keys: string[] = fs.listFileSync(unitsRoot);
      for (let i: number = 0; i < keys.length; i++) {
        if (!keepKeys.has(keys[i])) {
          removeTree(`${unitsRoot}/${keys[i]}`);
        }
      }
    }
  } catch (e) { /* 尽力而为 */ }
  try {
    const entries: string[] = fs.listFileSync(dir);
    for (let i: number = 0; i < entries.length; i++) {
      if (!entries[i].startsWith('snapshot-')) {
        continue;
      }
      const snapshotDir: string = `${dir}/${entries[i]}`;
      let referenced: boolean = false;
      keepPathsSet.forEach((p: string) => {
        if (p.indexOf(snapshotDir + '/') === 0 || p === snapshotDir) {
          referenced = true;
        }
      });
      if (!referenced) {
        removeTree(snapshotDir);
      }
    }
  } catch (e) { /* 尽力而为 */ }
}

/** 本机已有的单元 ID 集合（用于增量判断，避免重复搬运）。 */
export async function loadUnitIndex(store: relationalStore.RdbStore): Promise<StoreResult<Map<string, string>>> {
  const idx: Map<string, string> = new Map<string, string>();
  try {
    const rs = await store.querySql(`SELECT unit_id, sha256 FROM ${SYNC_TABLE}`);
    try {
      while (await rs.goToNextRow()) {
        /* 读字符串列：用 getString 而非默认类型，避免长文本被截断（会话名可能很长） */
        const id: string = rs.getString(rs.getColumnIndex('unit_id'));
        const sha: string = rs.getString(rs.getColumnIndex('sha256'));
        idx.set(id, sha);
      }
    } finally {
      await rs.close();
    }
    return okOf(idx);
  } catch (e) {
    return fail<Map<string, string>>(`读取单元索引失败：${errText(e as Object)}`);
  }
}

/**
 * 声明云端分布式表并开启自动同步。
 *
 * 【为什么每次同步前都要调一次】`setDistributedTables` 是**会话级**的：
 * 应用重启后需要重新声明，否则 `cloudSync` 会报 `DISTRIBUTED_TABLE_NOT_SET(4)`。
 */
export async function enableCloudSync(store: relationalStore.RdbStore,
  onDemand: boolean = false): Promise<StoreResult<boolean>> {
  try {
    /* 仅手动同步：全量对账逐条写表时避免系统中途自动触发半成品上传/限流。
     * API 26 按需资产下载：先只下行同步表记录，应用预建目录后再用 cloudSyncEx 触发资产下载。 */
    const config: relationalStore.DistributedConfig = { autoSync: false, asyncDownloadAsset: false };
    const useOnDemand: boolean = onDemand && deviceInfo.sdkApiVersion >= 26;
    if (useOnDemand) {
      config.assetDownloadOnDemand = true;
    }
    await store.setDistributedTables([SYNC_TABLE],
      relationalStore.DistributedType.DISTRIBUTED_CLOUD, config);
    hilog.info(DOMAIN, TAG, 'setDistributedTables ok(autoSync=false onDemand=%{public}s) table=%{public}s container=%{public}s objectType=%{public}s db=%{public}s',
      String(useOnDemand), SYNC_TABLE, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE, SYNC_DB_NAME);
    return okOf(true);
  } catch (e) {
    const be: BusinessError = e as BusinessError;
    const hint: string = (be !== undefined && be.code === 801)
      ? '（设备不支持端云同步）'
      : ((be !== undefined && be.code >= 14800000) ? '（多为 AGC 云侧未配置或字段不一致）' : '');
    hilog.error(DOMAIN, TAG, 'setDistributedTables fail raw=%{public}s text=%{public}s',
      JSON.stringify(e), errText(e as Object));
    return fail<boolean>(`声明云端分布式表失败：${errText(e as Object)}${hint}`);
  }
}

/**
 * 上一次同步的**补充说明**（不影响 ok/fail 判定，只给 UI 加一句话）。
 *
 * 典型场景：`code=1`（CloudKit 资产回填 -1108）后复核确认「数据已在云端」，
 * 这时同步算成功，但要告诉用户「本地 assetId 没回填、不会重复上传」，
 * 否则用户看到"成功"又在下一次点重试时会疑惑。
 */
let lastSyncNotice: string = '';

/** 取走上一次同步的补充说明（取完即清，避免贴到下一次结果上）。 */
export function takeSyncNotice(): string {
  const n: string = lastSyncNotice;
  lastSyncNotice = '';
  return n;
}

/** 一次 cloudSync 尝试的原始结论（不做成功/失败判定）。 */
interface SyncAttempt {
  /** 是否跑到 `SYNC_FINISH`（超时 / 取消都为 false）。 */
  finished: boolean;
  /** 最后一次进度回传的 code（-1 表示一个进度都没收到）。 */
  code: number;
  /** 最后一次进度回传的 schedule。 */
  schedule: number;
  /** 调用层失败原因（cloudSync reject / 超时 / 取消），空串表示没这类错。 */
  error: string;
}

/**
 * 【诊断用】最后一次 `ProgressDetails` 的整份 JSON。
 *
 * API 26 起 `ProgressDetails` 带 `message`（云侧真实原因）与 `details`（每表统计），
 * 旧代码只看 `code`/`schedule`，等于把最有用的一句话丢了。这里留一份给失败文案兜底，
 * 排查完可删。
 */
let lastProgressRaw: string = '';

/** 通用 cloudSync / cloudSyncEx 尝试等待器（统一等待进度终态，不做业务判定）。 */
async function runAttempt(
  start: (cb: (p: relationalStore.ProgressDetails) => void) => Promise<void>,
  onProgress: (schedule: number, code: number) => void, idleTimeoutMs: number,
  isCurrent: () => boolean): Promise<SyncAttempt> {
  let lastCode: number = -1;
  let lastSchedule: number = -1;
  let lastEvent: number = Date.now();
  let closed: boolean = false;
  let accepted: boolean = false;
  let rejected: string = '';
  lastProgressRaw = '';
  const callback = (p: relationalStore.ProgressDetails): void => {
    if (closed || !isCurrent() || lastSchedule === relationalStore.Progress.SYNC_FINISH) { return; }
    lastCode = p.code;
    lastSchedule = p.schedule;
    lastEvent = Date.now();
    /* 诊断：把整份 ProgressDetails 打出来。API 26 起带 `message`（云侧真实原因），
     * 端侧旧代码只看 code/schedule，等于把最有用的一句话丢了。 */
    try {
      lastProgressRaw = JSON.stringify(p);
      hilog.warn(DOMAIN, TAG, 'progress schedule=%{public}d code=%{public}d details=%{public}s raw=%{public}s',
        lastSchedule, lastCode, JSON.stringify(p.details), JSON.stringify(p));
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'progress 日志失败：%{public}s', String(e));
    }
    onProgress(lastSchedule, lastCode);
  };
  try {
    start(callback).then(() => { accepted = true; }).catch((e: BusinessError) => {
      try {
        hilog.error(DOMAIN, TAG, 'cloud sync reject raw=%{public}s text=%{public}s',
          JSON.stringify(e), errText(e as Object));
      } catch (le) {
        hilog.warn(DOMAIN, TAG, 'reject 日志失败：%{public}s', String(le));
      }
      rejected = `云同步调用失败：${errText(e as Object)}`;
    });
    while (isCurrent() && rejected.length === 0 && Date.now() - lastEvent < idleTimeoutMs) {
      if (accepted && lastSchedule === relationalStore.Progress.SYNC_FINISH) { break; }
      await sleep(200);
    }
  } catch (e) {
    hilog.error(DOMAIN, TAG, 'runAttempt throw raw=%{public}s text=%{public}s',
      JSON.stringify(e), errText(e as Object));
    return { finished: false, code: lastCode, schedule: lastSchedule, error: `云同步调用失败：${errText(e as Object)}` };
  } finally {
    closed = true;
  }
  hilog.warn(DOMAIN, TAG, 'attempt done accepted=%{public}s finished=%{public}s schedule=%{public}d code=%{public}d rejected=%{public}s current=%{public}s',
    String(accepted), String(accepted && lastSchedule === relationalStore.Progress.SYNC_FINISH),
    lastSchedule, lastCode, rejected, String(isCurrent()));
  if (!isCurrent()) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: '同步任务已取消' };
  }
  if (rejected.length > 0) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: rejected };
  }
  if (!accepted || lastSchedule !== relationalStore.Progress.SYNC_FINISH) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: '等待云端确认超时；未确认数据已同步' };
  }
  return { finished: true, code: lastCode, schedule: lastSchedule, error: '' };
}

/** 跑一次 cloudSync 并等进度回调给出结论（不做业务判定、不写 notice）。 */
async function runSyncAttempt(store: relationalStore.RdbStore, mode: relationalStore.SyncMode,
  onProgress: (schedule: number, code: number) => void, idleTimeoutMs: number,
  isCurrent: () => boolean): Promise<SyncAttempt> {
  return runAttempt((cb: (p: relationalStore.ProgressDetails) => void): Promise<void> =>
    store.cloudSync(mode, [SYNC_TABLE], cb), onProgress, idleTimeoutMs, isCurrent);
}

/**
 * 触发一次同步并等待进度回调给出结论。
 *
 * 【为什么不能只看 `cloudSync` 的 resolve】官方口径：resolve 只表示**请求被受理**；
 * 真正的结果在 `ProgressDetails.code` 里。所以这里等回调、以最后一次 code 为准。
 *
 * 【v2：不再用「拉取复核」把失败报成成功】只有 code=0 才算成功；其他 code 一律如实
 * 附上诊断信息返回（由调用方决定重试/提示），不会再用一次只拉不推的探测来降级判定。
 *
 * @param mode `SYNC_MODE_NATIVE_FIRST`（端→云）或 `SYNC_MODE_CLOUD_FIRST`（云→端）
 */
export async function runCloudSync(store: relationalStore.RdbStore,
  mode: relationalStore.SyncMode, onProgress: (schedule: number, code: number) => void,
  idleTimeoutMs: number, isCurrent: () => boolean): Promise<StoreResult<boolean>> {
  const first: SyncAttempt = await runSyncAttempt(store, mode, onProgress, idleTimeoutMs, isCurrent);
  if (first.error.length > 0) { return fail<boolean>(first.error); }
  if (first.code === 0) {
    lastSyncNotice = '';
    return okOf(true);
  }
  lastSyncNotice = '';
  /* 【诊断】把云侧原始 ProgressDetails 附在失败文案后面（API 26 起含 message）。 */
  const diag: string = lastProgressRaw.length > 0 ? `【诊断 raw=${lastProgressRaw}】` : '【诊断 raw=空】';
  return fail<boolean>(`云端同步未成功：code=${syncCodeName(first.code)} schedule=${first.schedule}${syncHint(first.code)}${diag}`);
}

/**
 * API 26 按需资产下载：数据先由 cloudSync(CLOUD_FIRST) 下行，应用预建目录后，
 * 用 cloudSyncEx + 主键谓词（每批最多 50 项）触发指定记录的资产下载。
 * 官方文档：assetDownloadOnDemand=true 时，需要调用 cloudSyncEx 触发资产下载。
 */
export async function runCloudSyncEx(store: relationalStore.RdbStore, unitIds: string[],
  onProgress: (schedule: number, code: number) => void,
  idleTimeoutMs: number, isCurrent: () => boolean): Promise<StoreResult<boolean>> {
  if (deviceInfo.sdkApiVersion >= 26) {
    try {
      /* API 26 谓词同步要求 autoSyncSwitch=false（默认 true 会被 RdbServiceImpl 拒绝）；
       * 只在这个云同步配置期间关闭，普通 cloudSync 路径保持默认。 */
      const config: relationalStore.DistributedConfig = {
        autoSync: false,
        asyncDownloadAsset: false,
        assetDownloadOnDemand: true,
        autoSyncSwitch: false
      };
      await store.setDistributedTables([SYNC_TABLE], relationalStore.DistributedType.DISTRIBUTED_CLOUD, config);
    } catch (e) {
      return fail<boolean>(`谓词同步配置失败：${errText(e as Object)}`);
    }
  }
  const ids: string[] = [];
  for (let i: number = 0; i < unitIds.length; i++) {
    const id: string = String(unitIds[i] === undefined || unitIds[i] === null ? '' : unitIds[i]).trim();
    if (id.length > 0) {
      ids.push(id);
    }
  }
  if (ids.length === 0) {
    return okOf(true);
  }
  for (let offset: number = 0; offset < ids.length; offset += 50) {
    const batch: string[] = ids.slice(offset, offset + 50);
    const predicates: relationalStore.RdbPredicates = new relationalStore.RdbPredicates(SYNC_TABLE);
    predicates.in('unit_id', batch);
    const config: relationalStore.CloudSyncConfig = {
      mode: relationalStore.SyncMode.SYNC_MODE_CLOUD_FIRST,
      enablePredicate: true,
      predicate: predicates
    };
    const attempt: SyncAttempt = await runAttempt((cb: (p: relationalStore.ProgressDetails) => void): Promise<void> =>
      store.cloudSyncEx(config, cb), onProgress, idleTimeoutMs, isCurrent);
    if (attempt.error.length > 0) {
      return fail<boolean>(attempt.error);
    }
    if (attempt.code !== 0) {
      const diag: string = lastProgressRaw.length > 0 ? `【诊断 raw=${lastProgressRaw}】` : '';
      return fail<boolean>(
        `云端资产下载未成功：code=${syncCodeName(attempt.code)} schedule=${attempt.schedule}${syncHint(attempt.code)}${diag}`);
    }
  }
  return okOf(true);
}

/**
 * 按 code 给出**可操作**提示。
 *
 * code=3 `CLOUD_DISABLED`：端云 schema 不可用。**不再写死包名/容器名/字段数** ——
 * 全部取自 `SyncContract` 与运行时包名（2026-12-09），这样换自建 AGC 项目或换容器后
 * 提示仍然指向真实配置，而不是把人引到旧包名上。
 * 排序按排查成本：设备侧 → AGC 开关 → 云侧容器/表/字段契约（官方要求逐字一致）。
 * code=1 `UNKNOWN_ERROR`：真机上对应资产回填 -1108 / 其他引擎内部错，给最短的定位动作。
 */
function syncHint(code: number): string {
  if (code === 3) {
    const pkg: string = runtimeBundleName.length > 0 ? runtimeBundleName : '本应用包名';
    const fields: string[] = [];
    for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
      fields.push(SYNC_COLUMNS[i].name);
    }
    return '（端云同步不可用：①确认已登录华为账号、系统设置里云空间已开启、本应用同步开关已打开；'
      + `②AGC 已为 ${pkg} 开启云空间服务并启用端云同步，且已配置本应用签名证书指纹；`
      + `③AGC 云空间：容器 ${SYNC_CONTAINER}；数据类型名 ${SYNC_CLOUD_OBJECT_TYPE}（只允许字母数字），`
      + `「本地表名称」必须填 ${SYNC_TABLE_NAME}；`
      + `④字段须与本地 ${SYNC_COLUMNS.length} 列逐字一致且**都不要勾 NOT NULL**：${fields.join('、')}；`
      + '⑤配置改动后须「实施变更到生产环境」，并退出华为账号重新登录再复测'
      + '（云侧 schema 有 24 小时缓存）';
  }
  if (code === 1) {
    return '（多为引擎内部错：上传侧常见 CloudKit 资产回填失败 -1108，数据通常已落云；'
      + '可再点一次重试或改用「拉取并导入」核对云端条目数，反复重试会在云端留下幽灵资产）';
  }
  return '';
}

export function syncCodeName(code: number): string {
  switch (code) {
    case 0: return 'SUCCESS';
    case 1: return 'UNKNOWN_ERROR';
    case 2: return 'NETWORK_ERROR';
    case 3: return 'CLOUD_DISABLED';
    case 4: return 'LOCKED_BY_OTHERS';
    case 5: return 'RECORD_LIMIT_EXCEEDED';
    case 6: return 'NO_SPACE_FOR_ASSET';
    case 7: return 'BLOCKED_BY_NETWORK_STRATEGY';
    case 8: return 'STOP_CLOUD_SYNC';
    case 1027: return '云端创建文件失败（1027），请检查网络及文件可访问性后重试';
    default: return `code-${code}`;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void) => {
    setTimeout(() => resolve(), ms);
  });
}

/** 从表里按 kind 统计（清单页与概览用）。 */
export interface KindStat {
  kind: string;
  count: number;
  bytes: number;
}

export async function statByKind(store: relationalStore.RdbStore): Promise<StoreResult<KindStat[]>> {
  const out: KindStat[] = [];
  try {
    const rs = await store.querySql(
      `SELECT kind, COUNT(*) AS n, SUM(bytes) AS b FROM ${SYNC_TABLE} WHERE device_id = ? GROUP BY kind`,
      [deviceIdNow()]);
    try {
      while (await rs.goToNextRow()) {
        out.push({
          kind: rs.getString(rs.getColumnIndex('kind')),
          count: rs.getLong(rs.getColumnIndex('n')),
          bytes: rs.getLong(rs.getColumnIndex('b'))
        });
      }
    } finally {
      await rs.close();
    }
    return okOf(out);
  } catch (e) {
    return fail<KindStat[]>(`统计失败：${errText(e as Object)}`);
  }
}
