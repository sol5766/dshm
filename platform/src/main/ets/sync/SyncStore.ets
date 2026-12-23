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
import { SyncUnit, UnitKind, setDeviceId } from './SyncModel';
import { SyncTask } from './SyncTask';
import {
  contractProblems, contractText, SYNC_COLUMNS, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE,
  SYNC_DB_NAME, SYNC_TABLE_NAME, syncMigrationColumns, syncTableDdl
} from './SyncContract';
import { sha256OfFile } from '../system/FileDigest';
import { t, tf } from '../system/Strings';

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
/** Retained registered/ambiguous snapshots are never auto-deleted. Refuse growth at 512 MiB. */
export const ASSET_BUDGET_BYTES: number = 512 * 1024 * 1024;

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

/** 当前包名（读不到时返回空串，调用方按占位符处理）。 */
export function syncBundleName(): string {
  return runtimeBundleName;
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
    uri: fileUri.getUriFromPath(path),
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
    // Only this implementation's immutable snapshot namespaces qualify for reuse.
    if (asset.path.indexOf(`/${ASSET_DIR}/snapshot-`) < 0) { return undefined; }
    if (asset.status !== relationalStore.AssetStatus.ASSET_NORMAL || !fs.accessSync(asset.path)) { return undefined; }
    const digest: string = await sha256OfFile(asset.path);
    task.check();
    return digest === sha && fs.statSync(asset.path).size === Number(asset.size) ? asset : undefined;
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
    const p: string = `${ctx.filesDir}/dshm-device-id`;
    if (fs.accessSync(p)) {
      const raw: string = fs.readTextSync(p).trim();
      if (raw.length > 0) {
        setDeviceId(raw);
        return;
      }
    }
    let model: string = 'DSHM';
    try {
      /* ArkTS 不允许把命名空间强转成 Record，只能直取属性 */
      const m: string = deviceInfo.productModel;
      if (m !== undefined && m.length > 0) {
        model = m.replace(/[^A-Za-z0-9]/g, '');
      }
    } catch (e) { /* 取不到型号就退回 DSHM */ }
    const suffix: string = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    const id: string = `${model.slice(0, 20)}-${suffix.slice(0, 8)}`;
    /* @kit.CoreFileKit 的 fileIo 没有 writeFileSync，只能 open + writeSync + close */
    const file: fs.File = fs.openSync(p, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE);
    try {
      fs.writeSync(file.fd, id + '\n');
    } finally {
      fs.closeSync(file);
    }
    setDeviceId(id);
  } catch (e) {
    /* 建不出来就留 unknown：不阻塞同步，只是云端分不出设备 */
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
    const problemText: string = problems.join(t(undefined, $r('app.string.platform_sync_list_separator'), ", "));
    return fail<relationalStore.RdbStore>(tf(undefined, $r('app.string.platform_sync_contract_check_failed_detail'), [problemText, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE, SYNC_TABLE_NAME, String(SYNC_COLUMNS.length)], "'Cloud contract self-check failed: ' + problemText + ' (container ' + SYNC_CONTAINER + ', data type ' + SYNC_CLOUD_OBJECT_TYPE + ', local table name ' + SYNC_TABLE_NAME + ', ' + SYNC_COLUMNS.length + ' fields with no NOT NULL)'"));
  }
  const config: relationalStore.StoreConfig = {
    name: SYNC_DB,
    securityLevel: relationalStore.SecurityLevel.S1
  };
  let store: relationalStore.RdbStore | null = null;
  try {
    store = await relationalStore.getRdbStore(ctx, config);
  } catch (e) {
    return fail<relationalStore.RdbStore>(tf(undefined, $r('app.string.platform_sync_store_open_failed'), [errText(e as Object)], "'Failed to open sync database: ' + errText(e as Object)"));
  }
  if (store === null) {
    return fail<relationalStore.RdbStore>(t(undefined, $r('app.string.platform_sync_store_open_empty'), "Failed to open sync database: instance is null"));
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
    return fail<relationalStore.RdbStore>(tf(undefined, $r('app.string.platform_sync_create_table_failed'), [errText(e as Object)], "'Failed to create table: ' + errText(e as Object)"));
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
    if (!fs.accessSync(dir)) {
      fs.mkdirSync(dir, true);
    }
    const sourceBytes: number = fs.statSync(srcPath).size;
    if (retainedAssetBytes(dir) + sourceBytes > ASSET_BUDGET_BYTES) {
      return fail<relationalStore.Asset>(t(undefined, $r('app.string.platform_sync_asset_budget_insufficient'), "Sync asset reserve budget is insufficient (512 MiB); registered assets may still be referenced by the system and are not deleted automatically. Reduce the sync scope first."));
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
    /* 覆盖旧版本：先删旧目标再 rename（rename 覆盖在部分 FS 上不可靠） */
    if (fs.accessSync(target)) {
      fs.unlinkSync(target);
    }
    fs.renameSync(tmpPath, target);
    tmpPath = '';
    if (retainedAssetBytes(dir) > ASSET_BUDGET_BYTES) {
      throw new Error(t(undefined, $r('app.string.platform_sync_asset_grew_over_budget'), "The source file grew during copy and the asset exceeded the 512 MiB budget; the unregistered copy was rejected"));
    }
    /* 云同步 Asset.uri 必须是系统 file URI（file://docs/...），不能用 'file://' + 裸路径拼：
     * 拼出来的 URI 在云端/端侧都解析不到真实文件，表现为「文件不存在」。
     * getUriFromPath 对非法路径/无权限会抛 401；不猜、不拼字符串兜底，
     * 拿不到 URI 就按失败处理（走下方 catch 清理本次副本），避免登记坏资产。 */
    let assetUri: string = '';
    try {
      assetUri = fileUri.getUriFromPath(target);
    } catch (err) {
      const e = err as BusinessError;
      throw new Error(tf(undefined, $r('app.string.platform_sync_asset_uri_failed'), [String(e.code), e.message], "'Failed to convert asset path to file URI (code=' + e.code + '): ' + e.message"));
    }
    if (assetUri.length === 0) {
      throw new Error(t(undefined, $r('app.string.platform_sync_asset_uri_empty'), "Converting asset path to file URI returned empty; registration rejected"));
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
    return fail<relationalStore.Asset>(tf(undefined, $r('app.string.platform_sync_stage_asset_failed'), [errText(e as Object)], "'Failed to stage asset: ' + errText(e as Object)"));
  }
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
    'payload': asset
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
    return fail<boolean>(tf(undefined, $r('app.string.platform_sync_write_unit_failed'), [errText(e as Object)], "'Failed to write unit: ' + errText(e as Object)"));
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
      return fail<boolean>(t(undefined, $r('app.string.platform_sync_update_unit_no_row'), "Failed to update unit: no matching row in the sync table"));
    }
    await recordLocalAsset(store, unit.unitId, asset.path, unit.sha256, String(asset.size));
    return okOf(true);
  } catch (e) {
    return fail<boolean>(tf(undefined, $r('app.string.platform_sync_write_unit_failed'), [errText(e as Object)], "Failed to write unit: " + errText(e as Object)));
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
    return fail<number>(tf(undefined, $r('app.string.platform_sync_delete_units_failed'), [String(deleted), errText(e as Object)], "Failed to delete unit(s) (deleted " + deleted + "): " + errText(e as Object)));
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
          assetPath = asset.path === undefined ? '' : String(asset.path);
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
    return fail<SyncRow[]>(tf(undefined, $r('app.string.platform_sync_load_snapshot_failed'), [errText(e as Object)], "Failed to read the sync table snapshot: " + errText(e as Object)));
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
    return fail<Map<string, string>>(tf(undefined, $r('app.string.platform_sync_load_index_failed'), [errText(e as Object)], "'Failed to read unit index: ' + errText(e as Object)"));
  }
}

/**
 * 声明云端分布式表并开启自动同步。
 *
 * 【为什么每次同步前都要调一次】`setDistributedTables` 是**会话级**的：
 * 应用重启后需要重新声明，否则 `cloudSync` 会报 `DISTRIBUTED_TABLE_NOT_SET(4)`。
 */
export async function enableCloudSync(store: relationalStore.RdbStore): Promise<StoreResult<boolean>> {
  try {
    /* 仅手动同步：全量对账逐条写表时避免系统中途自动触发半成品上传/限流 */
    const config: relationalStore.DistributedConfig = { autoSync: false };
    await store.setDistributedTables([SYNC_TABLE],
      relationalStore.DistributedType.DISTRIBUTED_CLOUD, config);
    hilog.info(DOMAIN, TAG, 'setDistributedTables ok(autoSync=false) table=%{public}s container=%{public}s objectType=%{public}s db=%{public}s',
      SYNC_TABLE, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE, SYNC_DB_NAME);
    return okOf(true);
  } catch (e) {
    const be: BusinessError = e as BusinessError;
    const hint: string = (be !== undefined && be.code === 801)
      ? t(undefined, $r('app.string.platform_sync_hint_device_unsupported'), " (device does not support device-cloud sync)")
      : ((be !== undefined && be.code >= 14800000) ? t(undefined, $r('app.string.platform_sync_hint_agc_misconfigured'), " (usually AGC cloud side is not configured or fields do not match)") : '');
    hilog.error(DOMAIN, TAG, 'setDistributedTables fail raw=%{public}s text=%{public}s',
      JSON.stringify(e), errText(e as Object));
    return fail<boolean>(tf(undefined, $r('app.string.platform_sync_declare_table_failed'), [errText(e as Object), hint], "'Failed to declare cloud distributed table: ' + errText(e as Object) + hint"));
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

/** 跑一次 cloudSync 并等进度回调给出结论（不做业务判定、不写 notice）。 */
async function runSyncAttempt(store: relationalStore.RdbStore, mode: relationalStore.SyncMode,
  onProgress: (schedule: number, code: number) => void, idleTimeoutMs: number,
  isCurrent: () => boolean): Promise<SyncAttempt> {
  let lastCode: number = -1;
  let lastSchedule: number = -1;
  let lastEvent: number = Date.now();
  let closed: boolean = false;
  let accepted: boolean = false;
  let rejected: string = '';
  lastProgressRaw = '';
  try {
    store.cloudSync(mode, [SYNC_TABLE], (p: relationalStore.ProgressDetails) => {
      if (closed || !isCurrent() || lastSchedule === relationalStore.Progress.SYNC_FINISH) { return; }
      lastCode = p.code;
      lastSchedule = p.schedule;
      lastEvent = Date.now();
      /* 诊断：把整份 ProgressDetails 打出来。API 26 起带 `message`（云侧真实原因），
       * 端侧旧代码只看 code/schedule，等于把最有用的一句话丢了。 */
      try {
        lastProgressRaw = JSON.stringify(p);
        hilog.info(DOMAIN, TAG, 'progress schedule=%{public}d code=%{public}d details=%{public}s raw=%{public}s',
          lastSchedule, lastCode, JSON.stringify(p.details), JSON.stringify(p));
      } catch (e) {
        hilog.warn(DOMAIN, TAG, 'progress log failed: %{public}s', String(e));
      }
      onProgress(lastSchedule, lastCode);
    }).then(() => { accepted = true; }).catch((e: BusinessError) => {
      try {
        hilog.error(DOMAIN, TAG, 'cloudSync reject raw=%{public}s text=%{public}s',
          JSON.stringify(e), errText(e as Object));
      } catch (le) {
        hilog.warn(DOMAIN, TAG, 'reject log failed: %{public}s', String(le));
      }
      rejected = tf(undefined, $r('app.string.platform_sync_cloud_call_failed'), [errText(e as Object)], "'cloudSync call failed: ' + errText(e as Object)");
    });
    while (isCurrent() && rejected.length === 0 && Date.now() - lastEvent < idleTimeoutMs) {
      if (accepted && lastSchedule === relationalStore.Progress.SYNC_FINISH) { break; }
      await sleep(200);
    }
  } catch (e) {
    hilog.error(DOMAIN, TAG, 'runSyncAttempt throw raw=%{public}s text=%{public}s',
      JSON.stringify(e), errText(e as Object));
    return { finished: false, code: lastCode, schedule: lastSchedule, error: tf(undefined, $r('app.string.platform_sync_cloud_call_failed'), [errText(e as Object)], "'cloudSync call failed: ' + errText(e as Object)") };
  } finally {
    closed = true;
  }
  hilog.info(DOMAIN, TAG, 'attempt done accepted=%{public}s finished=%{public}s schedule=%{public}d code=%{public}d rejected=%{public}s current=%{public}s',
    String(accepted), String(accepted && lastSchedule === relationalStore.Progress.SYNC_FINISH),
    lastSchedule, lastCode, rejected, String(isCurrent()));
  if (!isCurrent()) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: t(undefined, $r('app.string.platform_sync_cancelled'), "Sync task cancelled") };
  }
  if (rejected.length > 0) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: rejected };
  }
  if (!accepted || lastSchedule !== relationalStore.Progress.SYNC_FINISH) {
    return { finished: false, code: lastCode, schedule: lastSchedule, error: t(undefined, $r('app.string.platform_sync_confirm_timeout'), "Timed out waiting for cloud confirmation; data is not confirmed synced") };
  }
  return { finished: true, code: lastCode, schedule: lastSchedule, error: '' };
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
  const diag: string = lastProgressRaw.length > 0
    ? tf(undefined, $r('app.string.platform_sync_diag_raw'), [lastProgressRaw], "'[diagnostic raw=' + lastProgressRaw + ']'")
    : t(undefined, $r('app.string.platform_sync_diag_raw_empty'), "[diagnostic raw=empty]");
  return fail<boolean>(tf(undefined, $r('app.string.platform_sync_cloud_sync_failed'), [syncCodeName(first.code), String(first.schedule), syncHint(first.code), diag], "'Cloud sync failed: code=' + syncCodeName(first.code) + ' schedule=' + first.schedule + syncHint(first.code) + diag"));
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
    const pkg: string = runtimeBundleName.length > 0
      ? runtimeBundleName
      : t(undefined, $r('app.string.platform_sync_bundle_name_placeholder'), "this app's bundle name");
    const fields: string[] = [];
    for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
      fields.push(SYNC_COLUMNS[i].name);
    }
    const sep: string = t(undefined, $r('app.string.platform_sync_list_separator'), ", ");
    const fieldList: string = fields.join(sep);
    return tf(undefined, $r('app.string.platform_sync_hint_cloud_disabled'), [pkg, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE, SYNC_TABLE_NAME, String(SYNC_COLUMNS.length), fieldList], "'(Sync unavailable: sign in and enable Cloud Space; enable device-cloud sync for ' + pkg + ' in AGC; container ' + SYNC_CONTAINER + '; data type ' + SYNC_CLOUD_OBJECT_TYPE + '; local table name ' + SYNC_TABLE_NAME + '; ' + SYNC_COLUMNS.length + ' matching fields with no NOT NULL: ' + fieldList + '; deploy changes to production and sign in again)'");
  }
  if (code === 1) {
    return t(undefined, $r('app.string.platform_sync_hint_internal_error'), "(usually an internal engine error: upload-side CloudKit asset write-back failure -1108; data has usually reached the cloud; retry once or use Pull and import to verify the cloud item count)");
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
    case 1027: return t(undefined, $r('app.string.platform_sync_code_1027'), "Cloud file creation failed (1027); check the network and file accessibility and try again");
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
      `SELECT kind, COUNT(*) AS n, SUM(bytes) AS b FROM ${SYNC_TABLE} GROUP BY kind`);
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
    return fail<KindStat[]>(tf(undefined, $r('app.string.platform_sync_stat_failed'), [errText(e as Object)], "'Failed to count: ' + errText(e as Object)"));
  }
}
/** 把一个 kind 的全部单元读出来（清单页展示；不取 Asset 本体）。 */
export async function listUnits(store: relationalStore.RdbStore,
  kind: UnitKind): Promise<StoreResult<SyncUnit[]>> {
  const out: SyncUnit[] = [];
  try {
    const rs = await store.querySql(
      `SELECT unit_id, kind, workspace_id, session_id, version, sha256, bytes, updated_at, metadata, device_id, uploaded_at `
      + `FROM ${SYNC_TABLE} WHERE kind = '${String(kind)}' ORDER BY updated_at DESC`);
    try {
      while (await rs.goToNextRow()) {
        out.push({
          unitId: rs.getString(rs.getColumnIndex('unit_id')),
          kind: kind,
          workspaceId: rs.getString(rs.getColumnIndex('workspace_id')),
          sessionId: rs.getString(rs.getColumnIndex('session_id')),
          version: rs.getLong(rs.getColumnIndex('version')),
          sha256: rs.getString(rs.getColumnIndex('sha256')),
          bytes: rs.getLong(rs.getColumnIndex('bytes')),
          updatedAt: rs.getLong(rs.getColumnIndex('updated_at')),
          metadata: rs.getString(rs.getColumnIndex('metadata')),
          deviceId: rs.getString(rs.getColumnIndex('device_id')),
          uploadedAt: rs.getLong(rs.getColumnIndex('uploaded_at'))
        });
      }
    } finally {
      await rs.close();
    }
    return okOf(out);
  } catch (e) {
    return fail<SyncUnit[]>(tf(undefined, $r('app.string.platform_sync_list_units_failed'), [errText(e as Object)], "'Failed to read the list: ' + errText(e as Object)"));
  }
}
