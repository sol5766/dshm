/**
 * 云同步的**云侧契约**：容器名、数据类型名、本地表名与 `sync_units` 的 12 列。
 *
 * ── 为什么单独一个模块（2026-12-09）────────────────────────────────────
 * 端云同步（ArkData `DISTRIBUTED_CLOUD`）要求**云侧与本地逐字一致**：
 *   · 容器名 = 本地库名去掉 `.db`；
 *   · 「本地表名称」= 本地表名；
 *   · 字段名与类型逐字一致，`payload` 必须是 **Asset**；
 *   · 端侧去重主键 = `unit_id`；
 *   · **任何列都不许 NOT NULL**（官方明文，违反时报 `{"schedule":2,"code":1}`，极难定位）。
 *
 * 以前这 12 列只以 DDL 字符串的形式散在 `SyncStore.openStore()` 里，而 AGC 控制台要人
 * 手抄一遍 —— 两边一旦漂移，表现是「同步成功但资产回填 -1108」或 `code=3`，
 * 且**编译期完全看不出来**（两边都是合法字符串）。
 *
 * ⇒ 现在契约只在这里写一次：
 *   · `SyncStore` 用 {@link syncTableDdl} 建表（本地不可能偏离契约）；
 *   · 离线门禁 `tools/check-sync-contract.mjs` 读它并打印**可直接照抄的 AGC 配置表**；
 *   · {@link contractProblems} 是自检，纯函数、不碰设备，门禁与真机都能跑。
 *
 * ── 换云侧（自建 AGC 项目 / 换容器）只改这一个文件 ───────────────────────
 * 改完必须同步在 AGC 控制台建同名容器与数据类型，并「实施变更到生产环境」；
 * 云侧 schema 有 **24 小时缓存**，改完立刻复测可能仍读旧 schema（实测，见
 * `云同步根因报告-设备实测.md`）⇒ 需退出华为账号重登再测。
 *
 * ── 边界 ───────────────────────────────────────────────────────────────
 * 纯常量与纯函数：**不碰 RDB、不联网、不碰 UI**。
 *
 * @module sync/SyncContract
 */

/** 云侧**容器名**（官方要求 = 本地库名去掉 `.db`，大小写一致）。 */
export const SYNC_CONTAINER: string = 'DSHM';

/** 本地库名（`relationalStore` 的 `name` 字段）。 */
export const SYNC_DB_NAME: string = `${SYNC_CONTAINER}.db`;

/** 本地表名（AGC「本地表名称」必须逐字填这个）。 */
export const SYNC_TABLE_NAME: string = 'sync_units';

/**
 * 云侧**数据类型名**。
 *
 * 【为什么和表名不一样】AGC 的数据类型名只接受**合法字母数字**（下划线会让
 * `AnalysisSchema` 解析失败 → `errCode[-1003]` → `meta empty` → `code=3`）；
 * 真正与本地表对应的是控制台里的「本地表名称」字段，那里填 {@link SYNC_TABLE_NAME}。
 * 现网实测踩过：容器里多出 `DSHM` / `sync_probe` 这类非法类型就会把整表拖成不可用。
 */
export const SYNC_CLOUD_OBJECT_TYPE: string = 'dshmsyncunits';

/** 列类型（与 ArkData RDB 列类型逐字一致；云侧同名字段用同一类型）。 */
export enum SyncColumnType {
  TEXT = 'TEXT',
  INTEGER = 'INTEGER',
  ASSET = 'ASSET'
}

/** 契约里的一列。 */
export interface SyncColumn {
  /** 列名（云侧字段名必须逐字一致） */
  name: string;
  type: SyncColumnType;
  /** 是否端侧去重主键（官方要求全局唯一文本，**禁止自增**） */
  primaryKey: boolean;
  /** 这列在云侧是否必须存在（本契约 12 列全部为 true，不允许缺列） */
  cloud: boolean;
  /** 给人看的口径（AGC 控制台备注 / 门禁输出用） */
  note: string;
}

/** 契约列数（云侧与本地都必须是这个数）。 */
export const SYNC_COLUMN_COUNT: number = 12;

/**
 * `sync_units` 的 12 列（顺序即 DDL 顺序）。
 *
 * 【纪律】云侧实施后**列只能增不能改** ⇒ 将来扩展走 `metadata` 里的 JSON，不加列。
 */
export const SYNC_COLUMNS: SyncColumn[] = [
  {
    name: 'unit_id', type: SyncColumnType.TEXT, primaryKey: true, cloud: true,
    note: '端侧去重主键；形如 kind/workspaceId/key，全局唯一文本，禁止自增'
  },
  {
    name: 'kind', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: 'session / attachment / skill / plugin_manifest / workspace'
  },
  {
    name: 'workspace_id', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: '稳定工作区 ID（不是本机绝对路径）'
  },
  {
    name: 'session_id', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: '会话类记录的会话 ID；其它类型留空'
  },
  {
    name: 'version', type: SyncColumnType.INTEGER, primaryKey: false, cloud: true,
    note: '会话代际号；其它类型为 0'
  },
  {
    name: 'sha256', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: '内容字节校验（64 位小写十六进制）'
  },
  {
    name: 'bytes', type: SyncColumnType.INTEGER, primaryKey: false, cloud: true,
    note: '文件字节数'
  },
  {
    name: 'updated_at', type: SyncColumnType.INTEGER, primaryKey: false, cloud: true,
    note: '内容修改时间（毫秒）；不是上传时间'
  },
  {
    name: 'metadata', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: '有 schema 的小 JSON（显示名/原文件名/格式代际）；不放密钥、不放本机路径'
  },
  {
    name: 'payload', type: SyncColumnType.ASSET, primaryKey: false, cloud: true,
    note: '**云侧必须选 Asset**；Asset.size 全链路统一为字节数、非负整数的字符串'
  },
  {
    name: 'device_id', type: SyncColumnType.TEXT, primaryKey: false, cloud: true,
    note: '本机稳定设备标识（型号+短哈希，不用序列号/IMEI）'
  },
  {
    name: 'uploaded_at', type: SyncColumnType.INTEGER, primaryKey: false, cloud: true,
    note: '本次上传时间（毫秒）；与 updated_at 分开，用于按设备+日期恢复'
  }
];

/** 列定义文本（`name TYPE [PRIMARY KEY]`）。**永不输出 NOT NULL**（官方硬约束）。 */
function columnDef(c: SyncColumn): string {
  return `${c.name} ${c.type}${c.primaryKey ? ' PRIMARY KEY' : ''}`;
}

/** 建表 DDL（`CREATE TABLE IF NOT EXISTS`，逐字由契约生成）。 */
export function syncTableDdl(): string {
  const defs: string[] = [];
  for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
    defs.push(columnDef(SYNC_COLUMNS[i]));
  }
  return `CREATE TABLE IF NOT EXISTS ${SYNC_TABLE_NAME} (` + defs.join(', ') + ')';
}

/**
 * 迁移用的列定义（老库已存在时 `CREATE TABLE IF NOT EXISTS` 不补列 ⇒ 逐列 ALTER）。
 *
 * 只给**非主键**列：主键列无法用 `ALTER TABLE ADD COLUMN` 补（老库必有 `unit_id`）。
 * 逐列失败只可能是「列已存在」，属正常路径。
 */
export function syncMigrationColumns(): string[] {
  const out: string[] = [];
  for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
    const c: SyncColumn = SYNC_COLUMNS[i];
    if (!c.primaryKey) {
      out.push(columnDef(c));
    }
  }
  return out;
}

/** 云侧**必须**存在的字段名清单（AGC 控制台逐个建字段时照抄）。 */
export function cloudFieldNames(): string[] {
  const out: string[] = [];
  for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
    if (SYNC_COLUMNS[i].cloud) {
      out.push(SYNC_COLUMNS[i].name);
    }
  }
  return out;
}

/**
 * 契约自检：返回问题清单（空数组 = 契约自洽）。
 *
 * 【为什么要有自检】这 12 列是**生产契约**，而"改错一处"的表现是同步失败而不是编译错误。
 * 把它做成纯函数，门禁就能在打包前拦住，真机也能在开库时打一条日志。
 */
export function contractProblems(): string[] {
  const problems: string[] = [];
  if (SYNC_COLUMNS.length !== SYNC_COLUMN_COUNT) {
    problems.push(`列数应为 ${SYNC_COLUMN_COUNT}，实际 ${SYNC_COLUMNS.length}`);
  }
  const seen: Set<string> = new Set<string>();
  let pkCount: number = 0;
  let assetCount: number = 0;
  for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
    const c: SyncColumn = SYNC_COLUMNS[i];
    if (seen.has(c.name)) {
      problems.push(`列名重复：${c.name}`);
    }
    seen.add(c.name);
    if (c.primaryKey) {
      pkCount++;
      if (c.name !== 'unit_id') {
        problems.push(`主键必须是 unit_id，实际是 ${c.name}`);
      }
      if (c.type !== SyncColumnType.TEXT) {
        problems.push(`主键必须是 TEXT（全局唯一文本），实际是 ${c.type}`);
      }
    }
    if (c.type === SyncColumnType.ASSET) {
      assetCount++;
      if (c.name !== 'payload') {
        problems.push(`Asset 列只允许 payload，实际是 ${c.name}`);
      }
    }
    if (!c.cloud) {
      problems.push(`列 ${c.name} 未声明为云侧字段（云侧缺列会直接导致 schema 不一致）`);
    }
  }
  if (pkCount !== 1) {
    problems.push(`必须有且只有 1 个主键，实际 ${pkCount} 个`);
  }
  if (assetCount !== 1) {
    problems.push(`必须有且只有 1 个 Asset 列（payload），实际 ${assetCount} 个`);
  }
  /* 官方硬约束：端云同步不接受 NOT NULL */
  if (syncTableDdl().indexOf('NOT NULL') >= 0) {
    problems.push('DDL 出现 NOT NULL（官方明文：端云同步不接受）');
  }
  /* AGC 数据类型名只接受合法字母数字（下划线会让 AnalysisSchema 报 -1003） */
  if (!/^[A-Za-z0-9]+$/.test(SYNC_CLOUD_OBJECT_TYPE)) {
    problems.push(`云侧数据类型名必须是纯字母数字：${SYNC_CLOUD_OBJECT_TYPE}`);
  }
  if (SYNC_DB_NAME !== `${SYNC_CONTAINER}.db`) {
    problems.push(`本地库名必须是容器名 + .db：${SYNC_DB_NAME} vs ${SYNC_CONTAINER}`);
  }
  if (SYNC_TABLE_NAME.length === 0) {
    problems.push('本地表名为空');
  }
  return problems;
}

/**
 * 可直接照抄的 AGC 云空间配置（纯文本）。
 *
 * 门禁 `tools/check-sync-contract.mjs` 打印它；排障时也把它贴进报告，
 * 避免"控制台里到底该填什么"靠记忆。
 */
export function contractText(): string {
  const lines: string[] = [];
  lines.push('AGC 云空间（端云同步）配置 —— 必须与本地逐字一致');
  lines.push(`容器名            ：${SYNC_CONTAINER}`);
  lines.push(`数据类型名        ：${SYNC_CLOUD_OBJECT_TYPE}   （只允许字母数字）`);
  lines.push(`「本地表名称」    ：${SYNC_TABLE_NAME}`);
  lines.push(`端侧去重主键      ：unit_id`);
  lines.push(`字段数            ：${SYNC_COLUMN_COUNT}（全部可选，**任何字段都不要勾 NOT NULL**）`);
  lines.push('');
  lines.push('字段名            类型       说明');
  for (let i: number = 0; i < SYNC_COLUMNS.length; i++) {
    const c: SyncColumn = SYNC_COLUMNS[i];
    const type: string = c.type === SyncColumnType.ASSET ? 'Asset' : String(c.type);
    lines.push(`${c.name.padEnd(18)}${type.padEnd(11)}${c.note}`);
  }
  lines.push('');
  lines.push('本地建表 DDL（由本契约生成，勿手改）：');
  lines.push(syncTableDdl());
  return lines.join('\n');
}
