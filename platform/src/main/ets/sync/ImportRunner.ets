/**
 * 导入执行器：把云端拉回来的单元**安全地放回本机会话树 / 附件 / 技能 / 工作区注册表**。
 *
 * ── v2 改造（2026-12-19）──────────────────────────────────────────────
 * 实际落盘交给 **DSHM 自有宿主模块**（`hostcore/app/dshm-cloud-import.cjs`，经 `/dshm-cloud/import`
 * 回环接口）：会话头首帧 zstd 解压/重压改写 cwd、`projectKey / encodeSegment` 目录命名、
 * 工作区注册表合并都在宿主 Node 进程完成（ArkTS 没有 zstd 能力）。本模块只做：
 *   ⓪ 云端记录合法性检查（sha/大小/路径安全/工作区映射/本机已有不同内容不覆盖）
 *   ① 把需要落盘的项目连同映射交给宿主
 *  ② 汇总宿主逐项结果到 ImportReport（进度以单元数计）
 *
 * ── 六道闸（保留）──────────────────────────────────────────────────────
 * ① 路径安全  目标路径必须在 sessionsRoot / 附件/技能目录之内，拒绝 `..` / 绝对路径注入
 * ② 完整性    字节数 + sha256 必须与记录一致；不一致直接拒绝
 * ③ 格式可读  会话代际文件名与 header 的 version/id 对得上（宿主校验并改写 cwd）
 * ④ 映射确认  工作区必须有目标目录映射（未映射 → 不落盘）
 * ⑤ 原子落位  宿主先写临时文件，校验通过后 rename
 * ⑥ 可用性验收 宿主落位后复验；本机已有的不同内容**绝不覆盖**
 *
 * ── 绝不自动删除本机用户数据 ──────────────────────────────────────────
 * 本模块只新增/跳过/拒绝；不删除任何已有会话、附件、技能文件。
 *
 * @module sync/ImportRunner
 */
import { common } from '@kit.AbilityKit';
import { SyncTask } from './SyncTask';
import { sha256OfFile } from '../system/FileDigest';
import { relationalStore } from '@kit.ArkData';
import { fileIo as fs } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { http } from '@kit.NetworkKit';
import { deviceIdNow, ImportStage, TaskProgress, UnitOutcome, initialProgress, isValidSha256, unscopeUnitId } from './SyncModel';
import { SYNC_TABLE, isLegacySnapshotAssetPath, isStableImportAssetPath, normalizeAssetPath } from './SyncStore';
import { encodeSegmentOf, projectKeyOf } from './SyncPlanner';
import { isExcludedPath } from './SyncPlanner';

/** 一条待导入记录（来自云端同步表）。 */
export interface ImportCandidate {
  unitId: string;
  kind: string;
  workspaceId: string;
  sessionId: string;
  version: number;
  sha256: string;
  bytes: number;
  /** 资产在本机的绝对路径（由 Asset.path 给出；Asset 未就绪则为空） */
  assetPath: string;
  /** 资产声明的字节数（Asset.size 字符串） */
  assetSize: string;
  /** 资产状态码（诊断：1=NORMAL, 6=DOWNLOADING, 7=TO_DOWNLOAD） */
  assetStatus: number;
  assetUri: string;
  assetName: string;
  /** 记录的 metadata JSON 原文（schema 2：fileName/deviceForm/sourceCwd/role） */
  metadata: string;
  /** 上传归属设备 ID（用于区分本机已有文件与其他设备待导入数据） */
  deviceId: string;
}

/**
 * 由基准条目派生一条结果。
 *
 * 【为什么写个函数】ArkTS 禁止对象展开（`arkts-no-spread`），
 * 而这里要派生十几次结果 —— 逐个手写字段既啰嗦又容易漏字段。
 */
function derive(base: ImportOutcome, outcome: UnitOutcome, reason: string,
  targetPath: string): ImportOutcome {
  return {
    unitId: base.unitId,
    sessionId: base.sessionId,
    version: base.version,
    outcome: outcome,
    reason: reason,
    targetPath: targetPath
  };
}

/** 单个候选的导入结果。 */
export interface ImportOutcome {
  unitId: string;
  sessionId: string;
  version: number;
  outcome: UnitOutcome;
  reason: string;
  /** 落位后的绝对路径（成功时） */
  targetPath: string;
}

/** 导入任务报告。 */
export interface ImportReport {
  ok: boolean;
  summary: string;
  outcomes: ImportOutcome[];
  progress: TaskProgress;
  /** 本次导入是否写入了工作区注册表（需要冷重启后生效） */
  needsRestart: boolean;
}

/** 工作区映射：workspaceId → 本机目标目录（cwd）与目录名。 */
export interface WorkspaceMapping {
  workspaceId: string;
  /** 本机 sessions 下的目录名（由 cwd 按核心 projectKey 规则派生） */
  projectKey: string;
  /** 本机目标工作目录绝对路径 */
  cwd: string;
  /** 显示名 */
  title: string;
}

/**
 * 计算会话代际的规范文件名（与上游 `sessionFormatLogFilename` 逐字一致）。
 *
 * ```text
 * v0      → session.jsonl.zstd
 * vN(N≥1) → session.vN.jsonl.zstd
 * ```
 */
export function canonicalSessionFileName(version: number): string {
  const v: number = Number.isFinite(version) ? Math.trunc(version) : 0;
  if (v <= 0) {
    return 'session.jsonl.zstd';
  }
  return `session.v${v}.jsonl.zstd`;
}

/**
 * 判断相对路径是否安全（防目录穿越）。
 *
 * 规则：不允许绝对路径、不允许任何 `..` 段、不允许空段。
 */
export function isSafeRelativePath(rel: string): boolean {
  const r: string = String(rel === undefined || rel === null ? '' : rel);
  if (r.length === 0) {
    return false;
  }
  if (r.startsWith('/')) {
    return false;
  }
  const parts: string[] = r.split('/');
  for (let i: number = 0; i < parts.length; i++) {
    const p: string = parts[i];
    if (p.length === 0 || p === '.' || p === '..') {
      return false;
    }
    /* 反斜杠在部分文件系统上是分隔符，单独一段里出现也拒绝 */
    if (p.indexOf('\\') >= 0) {
      return false;
    }
  }
  return true;
}

/**
 * 附件/技能这类 `global` 单元映射到本机相对路径；非法/不适用返回空串。
 */
export function globalImportRelative(kind: string, workspace: string, id: string): string {
  if (workspace !== 'global' || (kind !== 'attachment' && kind !== 'skill')) { return ''; }
  const baseId: string = unscopeUnitId(id);
  const prefix: string = `${kind}/global/`;
  if (!baseId.startsWith(prefix)) { return ''; }
  const key: string = baseId.slice(prefix.length);
  if (!isSafeRelativePath(key) || key.includes('\u0000') || key.split('/').some((s: string) => isExcludedPath(s))) { return ''; }
  return (kind === 'attachment' ? 'attachments/' : 'skills/') + key;
}

function safeImportAncestors(home: string, rel: string): boolean {
  let path: string = home;
  try {
    for (const part of rel.split('/')) {
      if (!fs.listFileSync(path).includes(part)) { return true; }
      path += '/' + part;
      if (fs.lstatSync(path).isSymbolicLink()) { return false; }
    }
    return true;
  } catch (e) { return false; }
}

/**
 * 从同步表读出**云端有、本机待导入**的候选（会话 / 附件 / 技能 / 工作区元数据）。
 */
export async function discoverImportCandidates(store: relationalStore.RdbStore,
  knownWorkspaces: WorkspaceMapping[], onlyDeviceId: string = ''): Promise<ImportCandidate[]> {
  const out: ImportCandidate[] = [];
  const deviceFilter: string = String(onlyDeviceId === undefined || onlyDeviceId === null ? '' : onlyDeviceId).trim();
  const baseSql: string = `SELECT unit_id, kind, workspace_id, session_id, version, sha256, bytes, metadata, payload, device_id `
    + `FROM ${SYNC_TABLE} WHERE kind IN ('session', 'attachment', 'skill', 'workspace')`;
  const rs: relationalStore.ResultSet = deviceFilter.length > 0
    ? await store.querySql(baseSql + ' AND device_id = ? ORDER BY kind, unit_id', [deviceFilter])
    : await store.querySql(baseSql + ' ORDER BY kind, unit_id');
  try {
    while (await rs.goToNextRow()) {
      const ws: string = rs.getString(rs.getColumnIndex('workspace_id'));
      let assetPath: string = '';
      let assetSize: string = '';
      let assetStatus: number = 0;
      let assetUri: string = '';
      let assetName: string = '';
      try {
        const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
        const rawPath: string = asset.path === undefined ? '' : String(asset.path);
        assetSize = asset.size === undefined ? '' : String(asset.size);
        assetStatus = asset.status === undefined ? 0 : Number(asset.status);
        assetUri = asset.uri === undefined ? '' : String(asset.uri);
        assetName = asset.name === undefined ? '' : String(asset.name);
        assetPath = normalizeAssetPath(rawPath, assetUri);
      } catch (e) {
        /* Asset 读不到时保留空值，由导入闸②判失败并给出原因 */
        assetPath = '';
      }
      out.push({
        unitId: rs.getString(rs.getColumnIndex('unit_id')),
        kind: rs.getString(rs.getColumnIndex('kind')),
        workspaceId: ws,
        sessionId: rs.getString(rs.getColumnIndex('session_id')),
        version: rs.getLong(rs.getColumnIndex('version')),
        sha256: rs.getString(rs.getColumnIndex('sha256')),
        bytes: rs.getLong(rs.getColumnIndex('bytes')),
        assetPath: assetPath,
        assetSize: assetSize,
        assetStatus: assetStatus,
        assetUri: assetUri,
        assetName: assetName,
        metadata: rs.getString(rs.getColumnIndex('metadata')),
        deviceId: rs.getString(rs.getColumnIndex('device_id'))
      });
    }
  } finally {
    await rs.close();
  }
  return out;
}

/** 发给宿主导入接口的一项。 */
interface HostImportItem {
  unitId: string;
  kind: string;
  workspaceId: string;
  sessionId: string;
  version: number;
  sha256: string;
  bytes: number;
  assetPath: string;
  deviceForm: string;
}

interface HostOutcome {
  unitId?: string;
  outcome?: string;
  reason?: string;
  targetPath?: string;
}

interface HostResponse {
  ok: boolean;
  error: string;
  needsRestart: boolean;
  outcomes: HostOutcome[];
}

function parseHostResponse(text: string): HostResponse {
  const res: HostResponse = { ok: false, error: '', needsRestart: false, outcomes: [] };
  let parsed: Record<string, Object> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, Object>;
  } catch (e) {
    res.error = '宿主返回的不是合法 JSON';
    return res;
  }
  if (parsed === null || typeof parsed !== 'object') {
    res.error = '宿主返回结构异常';
    return res;
  }
  res.ok = parsed['ok'] === true;
  res.error = parsed['error'] === undefined ? '' : String(parsed['error']);
  res.needsRestart = parsed['needsRestart'] === true;
  const list: Object | undefined = parsed['outcomes'];
  if (list !== undefined && list !== null && Array.isArray(list)) {
    const arr: Object[] = list as Object[];
    for (let i: number = 0; i < arr.length; i++) {
      const item: Record<string, Object> = arr[i] as Record<string, Object>;
      res.outcomes.push({
        unitId: item['unitId'] === undefined ? '' : String(item['unitId']),
        outcome: item['outcome'] === undefined ? '' : String(item['outcome']),
        reason: item['reason'] === undefined ? '' : String(item['reason']),
        targetPath: item['targetPath'] === undefined ? '' : String(item['targetPath'])
      });
    }
  }
  return res;
}

function readHostReadyToken(home: string): string {
  try {
    const text: string = fs.readTextSync(`${home}/host-ready.json`);
    const obj: Record<string, Object> = JSON.parse(text) as Record<string, Object>;
    return obj['token'] === undefined ? '' : String(obj['token']);
  } catch (e) {
    return '';
  }
}

async function callHostImport(origin: string, home: string, payload: string): Promise<HostResponse> {
  const request = http.createHttp();
  try {
    const token: string = readHostReadyToken(home);
    const url: string = origin + '/dshm-cloud/import' + (token.length > 0 ? `?token=${encodeURIComponent(token)}` : '');
    const response = await request.request(url, {
      method: http.RequestMethod.POST,
      header: { 'content-type': 'application/json' },
      extraData: payload,
      expectDataType: http.HttpDataType.STRING,
      connectTimeout: 5000,
      readTimeout: 180000
    });
    const code: number = Number(response.responseCode);
    if (code !== 200) {
      return { ok: false, error: `宿主导入接口返回 HTTP ${code}`, needsRestart: false, outcomes: [] };
    }
    return parseHostResponse(String(response.result ?? ''));
  } catch (e) {
    const be: BusinessError = e as BusinessError;
    return { ok: false, error: `调用宿主导入接口失败：${be.message !== undefined ? be.message : String(e)}`, needsRestart: false, outcomes: [] };
  } finally {
    request.destroy();
  }
}

/** 宿主 single 工作区元数据的最小解析（title 从 metadata JSON 取，取不到用映射标题）。 */
function metadataTitle(raw: string, fallback: string): string {
  const text: string = String(raw === undefined || raw === null ? '' : raw);
  if (text.length === 0) {
    return fallback;
  }
  try {
    const parsed: Record<string, Object> = JSON.parse(text) as Record<string, Object>;
    if (parsed !== null && parsed['displayName'] !== undefined) {
      const v: string = String(parsed['displayName']);
      if (v.length > 0) {
        return v;
      }
    }
  } catch (e) {
    /* 解析不了就用映射标题 */
  }
  return fallback;
}

/**
 * 执行导入（预检 + 调宿主落盘 + 汇总结果）。
 *
 * @param ctx 应用上下文
 * @param sessionsRoot 本机会话根（`$DSH_HOME/sessions`）
 * @param candidates 候选单元
 * @param mappings workspaceId → 本机目标目录
 * @param sink 进度回调
 * @param task 取消令牌
 * @param hostOrigin 宿主回环地址（如 `http://127.0.0.1:3120`）；为空则无法落盘
 */
export async function runImport(ctx: common.Context, sessionsRoot: string,
  candidates: ImportCandidate[], mappings: WorkspaceMapping[],
  sink: (p: TaskProgress) => void, task: SyncTask = new SyncTask(),
  hostOrigin: string = ''): Promise<ImportReport> {
  task.check();
  const progress: TaskProgress = initialProgress('import');
  progress.stage = ImportStage.VERIFY;
  let importTotal: number = 0;
  for (let i: number = 0; i < candidates.length; i++) {
    if (candidates[i].kind !== 'workspace') {
      importTotal += 1;
    }
  }
  progress.total = importTotal;
  progress.note = importTotal === 0 ? '没有需要导入的内容' : `待导入 ${importTotal} 项`;
  sink(copyOf(progress));

  const byWs: Map<string, WorkspaceMapping> = new Map<string, WorkspaceMapping>();
  for (let i: number = 0; i < mappings.length; i++) {
    byWs.set(mappings[i].workspaceId, mappings[i]);
  }

  const outcomes: ImportOutcome[] = [];
  const hostItems: HostImportItem[] = [];
  const wsRequest: string[] = [];
  let needsRestartFlag: boolean = false;
  let unmapped: number = 0;
  const root: string = String(sessionsRoot === undefined ? '' : sessionsRoot).trim();
  const home: string = root.endsWith('/sessions') ? root.slice(0, -'/sessions'.length) : root;
  const shaCache: Map<string, string> = new Map<string, string>();

  /* ── ① 预检 + 准备宿主请求项 ─────────────────────────────────────── */
  for (let i: number = 0; i < candidates.length; i++) {
    task.check();
    const c: ImportCandidate = candidates[i];
    progress.currentUnitId = c.unitId;
    progress.note = `校验 ${i + 1}/${candidates.length}：${c.unitId}`;
    sink(copyOf(progress));
    const base: ImportOutcome = {
      unitId: c.unitId, sessionId: c.sessionId, version: c.version,
      outcome: UnitOutcome.FAILED, reason: '', targetPath: ''
    };

    /* 工作区单元不单独产出 ImportOutcome，只组装去宿主的 workspace 请求（在下方统一处理） */
    if (c.kind === 'workspace') {
      continue;
    }
    /* 旧版 snapshot-* 资产路径不兼容下载/导入：跳过且不计失败（新版本只认稳定 units/ 路径）。 */
    if (isLegacySnapshotAssetPath(c.assetPath)) {
      outcomes.push(derive(base, UnitOutcome.SKIPPED, '旧版快照记录不支持恢复（已跳过）', ''));
      progress.skipped += 1;
      sink(copyOf(progress));
      continue;
    }

    const session: boolean = c.kind === 'session';
    const mapping: WorkspaceMapping | undefined = byWs.get(c.workspaceId);
    if (session && mapping === undefined) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '工作区未映射（需先确认）', ''));
      unmapped++;
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }

    let rel: string = '';
    if (session) {
      const pk: string = projectKeyOf(mapping?.cwd ?? '');
      const safeId: string = encodeSegmentOf(c.sessionId);
      if (pk.length === 0 || safeId.length === 0) {
        outcomes.push(derive(base, UnitOutcome.FAILED, '路径不安全（无法编码）', ''));
        progress.failed += 1;
        sink(copyOf(progress));
        continue;
      }
      rel = `${pk}/${safeId}/${canonicalSessionFileName(c.version)}`;
    } else {
      rel = globalImportRelative(c.kind, c.workspaceId, c.unitId);
    }
    if (!root.endsWith('/sessions') || !isSafeRelativePath(rel) || (session && (c.sessionId.includes('/') || (mapping?.cwd ?? '').includes('/') === false))) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '路径不安全（含非法段）', ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }

    /* ② 完整性：sha 形态 + 资产字节数 + 资产内容摘要 */
    if (!isValidSha256(c.sha256)) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '记录缺少有效校验值', ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    if (c.assetPath.length === 0) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '资产尚未就绪（未从云端下载）', ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    if (!isStableImportAssetPath(ctx, c.assetPath)) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '资产路径不在稳定导入目录内', ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    let assetStat: fs.Stat | null = null;
    try {
      assetStat = fs.statSync(c.assetPath);
    } catch (e) {
      outcomes.push(derive(base, UnitOutcome.FAILED, `资产不可读：${errText(e as Object)}`, ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    if (assetStat.size !== c.bytes) {
      outcomes.push(derive(base, UnitOutcome.FAILED, `资产字节数不符（期望 ${c.bytes}，实际 ${assetStat.size}）`, ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    const expectedSha: string = c.sha256.toLowerCase();
    try {
      let actual: string | undefined = shaCache.get(c.assetPath);
      if (actual === undefined) {
        actual = (await sha256OfFile(c.assetPath)).toLowerCase();
        task.check();
        shaCache.set(c.assetPath, actual);
      }
      if (actual !== expectedSha) {
        outcomes.push(derive(base, UnitOutcome.FAILED, '资产摘要与记录不一致', ''));
        progress.failed += 1;
        sink(copyOf(progress));
        continue;
      }
    } catch (e) {
      task.check();
      outcomes.push(derive(base, UnitOutcome.FAILED, `资产摘要计算失败：${errText(e as Object)}`, ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }

    /* ③ 目标路径与活跃保护：本机已存在同摘要→跳过；内容不同→拒绝覆盖 */
    const relativeTarget: string = session ? `sessions/${rel}` : rel;
    const target: string = `${home}/${relativeTarget}`;
    if (!safeImportAncestors(home, relativeTarget)) {
      outcomes.push(derive(base, UnitOutcome.FAILED, '目标路径含符号链接或不可检查', ''));
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    /* 本机归属记录且本机文件已存在：本机文件可能已修改，不能被云端旧版覆盖，也不应算导入失败。 */
    if (c.deviceId.length > 0 && c.deviceId === deviceIdNow() && fs.accessSync(target)) {
      outcomes.push(derive(base, UnitOutcome.SKIPPED, '本机归属记录且本机文件已存在（保留本机）', target));
      progress.skipped += 1;
      sink(copyOf(progress));
      continue;
    }
    if (fs.accessSync(target) && !session) {
      let same: boolean = false;
      try {
        same = fs.statSync(target).size === c.bytes &&
          (await sha256OfFile(target)).toLowerCase() === expectedSha;
        task.check();
      } catch (e) {
        task.check();
        same = false;
      }
      if (same) {
        outcomes.push(derive(base, UnitOutcome.SKIPPED, '本机已存在同摘要文件', target));
        progress.skipped += 1;
      } else {
        outcomes.push(derive(base, UnitOutcome.FAILED, '本机已有内容不同的文件（不覆盖）', target));
        progress.failed += 1;
      }
      sink(copyOf(progress));
      continue;
    }
    /* 会话已存在时不能按原始云端 sha 直接拒绝：宿主导入会改写 header cwd，
     * 必须由宿主把资产重写后再与本机文件比较（相同→跳过，不同→拒绝覆盖）。 */

    let deviceForm: string = '';
    try {
      const meta: Record<string, Object> = JSON.parse(c.metadata) as Record<string, Object>;
      if (meta !== null && meta['deviceForm'] !== undefined) {
        deviceForm = String(meta['deviceForm']);
      }
    } catch (e) {
      deviceForm = '';
    }
    hostItems.push({
      unitId: c.unitId, kind: c.kind, workspaceId: c.workspaceId, sessionId: c.sessionId,
      version: c.version, sha256: expectedSha, bytes: c.bytes, assetPath: c.assetPath,
      deviceForm: deviceForm
    });
  }

  /* ── ② 组装工作区请求（元数据来自 workspace 候选的资产 JSON）──────── */
  const wsKeys: string[] = [];
  byWs.forEach((m: WorkspaceMapping, id: string) => { wsKeys.push(id); });
  for (let i: number = 0; i < wsKeys.length; i++) {
    const id: string = wsKeys[i];
    const m: WorkspaceMapping | undefined = byWs.get(id);
    if (m === undefined) {
      continue;
    }
    let metaText: string = '';
    for (let j: number = 0; j < candidates.length; j++) {
      const cand: ImportCandidate = candidates[j];
      if (cand.kind === 'workspace' && cand.workspaceId === id && cand.assetPath.length > 0) {
        try {
          metaText = fs.readTextSync(cand.assetPath);
        } catch (e) {
          metaText = '';
        }
        break;
      }
    }
    const titleValue: string = metadataTitle(metaText, m.title);
    wsRequest.push(JSON.stringify({
      workspaceId: id, cwd: m.cwd, projectKey: m.projectKey, title: titleValue, meta: metaText
    }));
  }

  /* ── ③ 调宿主落盘 ────────────────────────────────────────────────── */
  const hostMap: Map<string, ImportOutcome> = new Map<string, ImportOutcome>();
  if (hostItems.length > 0 || wsRequest.length > 0) {
    if (hostOrigin.length === 0) {
      for (let i: number = 0; i < hostItems.length; i++) {
        const item: HostImportItem = hostItems[i];
        outcomes.push({ unitId: item.unitId, sessionId: item.sessionId, version: item.version,
          outcome: UnitOutcome.FAILED, reason: '宿主导入接口未就绪（无法改写会话头与合并工作区）', targetPath: '' });
        progress.failed += 1;
      }
      sink(copyOf(progress));
    } else {
      progress.stage = ImportStage.STAGE;
      progress.note = `正在落盘 ${hostItems.length + wsRequest.length} 项…`;
      sink(copyOf(progress));
      /* 云端 unit_id 带设备前缀（dev/<device>/...）；宿主导入接口只认原始 kind/... 前缀，
       * 发给 Host 时剥离前缀，回包再映射回带前缀的 unit_id，保证导入/账本主键一致。 */
      const hostScope: Map<string, string> = new Map<string, string>();
      let payload: string = '{"items":[';
      for (let i: number = 0; i < hostItems.length; i++) {
        if (i > 0) { payload += ','; }
        const h: HostImportItem = hostItems[i];
        const baseUnitId: string = unscopeUnitId(h.unitId);
        hostScope.set(baseUnitId, h.unitId);
        payload += JSON.stringify({
          unitId: baseUnitId, kind: h.kind, workspaceId: h.workspaceId, sessionId: h.sessionId,
          version: h.version, sha256: h.sha256, bytes: h.bytes, assetPath: h.assetPath,
          deviceForm: h.deviceForm
        });
      }
      payload += '],"workspaces":[';
      for (let i: number = 0; i < wsRequest.length; i++) {
        if (i > 0) { payload += ','; }
        payload += wsRequest[i];
      }
      payload += ']}';
      const hostRes: HostResponse = await callHostImport(hostOrigin, home, payload);
      task.check();
      if (!hostRes.ok && hostRes.outcomes.length === 0) {
        for (let i: number = 0; i < hostItems.length; i++) {
          const item: HostImportItem = hostItems[i];
          outcomes.push({ unitId: item.unitId, sessionId: item.sessionId, version: item.version,
            outcome: UnitOutcome.FAILED, reason: hostRes.error.length > 0 ? hostRes.error : '宿主导入失败', targetPath: '' });
          progress.failed += 1;
        }
        sink(copyOf(progress));
      } else {
        needsRestartFlag = hostRes.needsRestart;
        for (let i: number = 0; i < hostRes.outcomes.length; i++) {
          const o: HostOutcome = hostRes.outcomes[i];
          const rawUid: string = o.unitId === undefined ? '' : o.unitId;
          if (rawUid.length === 0) {
            continue;
          }
          const uid: string = hostScope.get(rawUid) ?? rawUid;
          let mapped: UnitOutcome = UnitOutcome.FAILED;
          if (o.outcome === 'ok') {
            mapped = UnitOutcome.OK;
          } else if (o.outcome === 'skipped') {
            mapped = UnitOutcome.SKIPPED;
          } else if (o.outcome === 'conflict') {
            mapped = UnitOutcome.CONFLICT;
          }
          hostMap.set(uid, {
            unitId: uid,
            sessionId: '',
            version: 0,
            outcome: mapped,
            reason: o.reason === undefined ? '' : o.reason,
            targetPath: o.targetPath === undefined ? '' : o.targetPath
          });
        }
        for (let i: number = 0; i < hostItems.length; i++) {
          const item: HostImportItem = hostItems[i];
          const got: ImportOutcome | undefined = hostMap.get(item.unitId);
          if (got === undefined) {
            outcomes.push({ unitId: item.unitId, sessionId: item.sessionId, version: item.version,
              outcome: UnitOutcome.FAILED, reason: '宿主未返回该项结果', targetPath: '' });
            progress.failed += 1;
          } else {
            outcomes.push({
              unitId: got.unitId, sessionId: item.sessionId, version: item.version,
              outcome: got.outcome, reason: got.reason, targetPath: got.targetPath
            });
            if (got.outcome === UnitOutcome.OK) {
              progress.succeeded += 1;
            } else if (got.outcome === UnitOutcome.SKIPPED) {
              progress.skipped += 1;
            } else {
              progress.failed += 1;
            }
          }
        }
        sink(copyOf(progress));
      }
    }
  }

  progress.stage = ImportStage.DONE;
  task.check();
  progress.finished = true;
  progress.currentUnitId = '';
  const failedCount: number = progress.failed;
  const firstFailure: ImportOutcome | undefined = outcomes.find((item: ImportOutcome) => item.outcome === UnitOutcome.FAILED);
  progress.note = candidates.length === 0 ? '云端没有可拉取的会话、附件或技能文件' :
    `导入完成：新增 ${progress.succeeded}、已存在并跳过 ${progress.skipped}、失败 ${failedCount}`;
  if (firstFailure !== undefined) { progress.note += `；首项失败原因：${firstFailure.reason}`; }
  if (unmapped > 0) { progress.note += `；${unmapped} 项未映射，请先选择或创建对应工作区后再拉取`; }
  if (needsRestartFlag) { progress.note += '；已写入工作区注册表，需冷重启应用后生效'; }
  sink(copyOf(progress));

  return {
    ok: failedCount === 0,
    summary: progress.note,
    outcomes: outcomes,
    progress: progress,
    needsRestart: needsRestartFlag
  };
}

function copyOf(p: TaskProgress): TaskProgress {
  return {
    task: p.task, stage: p.stage, total: p.total, succeeded: p.succeeded,
    failed: p.failed, skipped: p.skipped, currentUnitId: p.currentUnitId,
    note: p.note, preparedBytes: p.preparedBytes, finished: p.finished
  };
}

function errText(e: Object): string {
  const be: BusinessError = e as BusinessError;
  if (be !== undefined && be.message !== undefined) {
    return `[${be.code}] ${be.message}`;
  }
  return String(e);
}
