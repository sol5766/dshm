/**
 * 上传执行器（v2 全量对账，2026-12-19）。
 *
 * ── 流程（先拉记录 → 对账 → 写表/删表 → 只推一次 → 核对）─────────────
 * ```text
 * SCAN        规划器已产出目标集合；内联内容（工作区/插件清单）落临时文件
 * PULL        拉取云端同步表记录（拿到其他设备的最新行）
 * RECONCILE   逐单元比较：本机摘要 / 同步表行摘要 / 账户本机上次确认摘要
 * WRITE_DB    新增→insert；变化→update（资产 status=ASSET_UPDATE）；本机已删→delete
 * CLOUD_SYNC  只触发一次 NATIVE_FIRST 推送
 * VERIFY      读回统计并记账本；清理无引用资产
 * ```
 *
 * ── 按设备归属（硬约束）───────────────────────────────────────────────
 * 本设备的全量更新只负责**自己写过的东西**：
 *   · 同步表里 `device_id != 本机` 的行只读——不更新、不删除；
 *   · 本机已不存在的单元，只有 `device_id == 本机` 的行才会删除；
 *   · 资产的 GC 只删除「同步表所有行 + 本机目标集合」都不引用的路径。
 *
 * ── 其他纪律 ──────────────────────────────────────────────────────────
 * · 进度以单元数计；`preparedBytes` 只表示本地已准备，不代表已上云；
 * · 失败不伪装成功；整批只有本地无失败且云端 code=SUCCESS 才算成功；
 * · 取消后不再触发云端调用，也不在取消后继续上报进度。
 *
 * @module sync/UploadRunner
 */
import { common } from '@kit.AbilityKit';
import { SyncTask } from './SyncTask';
import { relationalStore } from '@kit.ArkData';
import { BusinessError } from '@kit.BasicServicesKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { sha256OfFile } from '../system/FileDigest';
import {
  encodeMetadata, deviceIdNow, initialProgress, reconcileUnit, ReconcileAction,
  SyncUnit, TaskProgress, UnitMetadata, UNIT_METADATA_SCHEMA, UnitOutcome, UploadStage, UnitKind
} from './SyncModel';
import { PlanResult, UnitPlan } from './SyncPlanner';
import {
  deleteUnits, discardUnregisteredAsset, enableCloudSync, gcSyncAssets, insertUnit, loadLedger,
  loadUnitSnapshot, markSynced, openStore, reusableAsset, runCloudSync, stageAsset, statByKind, SyncRow, updateUnit
} from './SyncStore';
import { t, tf } from '../system/Strings';

export { sha256OfFile } from '../system/FileDigest';

/** 进度回调（UI 订阅它刷新页面）。 */
export type ProgressSink = (p: TaskProgress) => void;

/** 单个单元的处理结果（用于清单页展示"哪一项失败了、为什么"）。 */
export interface UnitResult {
  unitId: string;
  displayName: string;
  outcome: UnitOutcome;
  reason: string;
  bytes: number;
}

/** 上传任务的最终报告。 */
export interface UploadReport {
  ok: boolean;
  /** 一句话结论（成功/部分失败/整体失败） */
  summary: string;
  progress: TaskProgress;
  results: UnitResult[];
  /** 云端同步阶段的错误（若有） */
  cloudError: string;
  /** 本次新增行数 */
  added: number;
  /** 本次更新行数 */
  updated: number;
  /** 本次删除行数（仅本机归属） */
  deleted: number;
  /** 冲突数（不覆盖） */
  conflicts: number;
  /** 云端更新而本机未改（提示可拉取）的数量 */
  pulledNewer: number;
}

/** 被托管（参与按设备归属删除）的单元类型。 */
function isManagedKind(kind: string): boolean {
  return kind === String(UnitKind.SESSION) || kind === String(UnitKind.ATTACHMENT)
    || kind === String(UnitKind.SKILL) || kind === String(UnitKind.PLUGIN_MANIFEST)
    || kind === String(UnitKind.WORKSPACE);
}

/** 把内联内容落成缓存目录里的临时文件（工作区元数据 / 插件清单）。 */
function writeInlineSource(ctx: common.Context, unitId: string, content: string): string {
  const dir: string = `${ctx.cacheDir}/dshm-sync-inline`;
  if (!fs.accessSync(dir)) {
    fs.mkdirSync(dir, true);
  }
  /* 临时文件名只要求进程内唯一；真正稳定的是 unit_id / 资产路径 */
  let h: number = 0x811c9dc5;
  for (let i: number = 0; i < unitId.length; i++) {
    h ^= unitId.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  const p: string = `${dir}/inline-${h.toString(16).padStart(8, '0')}.json`;
  if (fs.accessSync(p)) {
    fs.unlinkSync(p);
  }
  const f: fs.File = fs.openSync(p,
    fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    fs.writeSync(f.fd, content);
  } finally {
    fs.closeSync(f);
  }
  return p;
}

/**
 * 执行一次全量对账上传。
 *
 * @param ctx 应用上下文
 * @param plan 规划器产出的目标集合
 * @param sink 进度回调
 */
export async function runUpload(ctx: common.Context, plan: PlanResult,
  sink: ProgressSink, task: SyncTask = new SyncTask()): Promise<UploadReport> {
  task.check();
  const progress: TaskProgress = initialProgress('upload');
  progress.stage = UploadStage.SCAN;
  progress.total = plan.plans.length;
  progress.note = tf(undefined, $r('app.string.platform_sync_upload_total'), [String(plan.plans.length)], "plan.plans.length + ' item(s) to sync'");
  for (let i: number = 0; i < plan.plans.length; i++) {
    progress.preparedBytes += plan.plans[i].bytes;
  }
  sink(copyOf(progress));

  const results: UnitResult[] = [];
  let added: number = 0;
  let updated: number = 0;
  let deleted: number = 0;
  let conflicts: number = 0;
  let pulledNewer: number = 0;
  let cloudError: string = '';

  const finish = (summary: string, cloudErr: string, ok: boolean): UploadReport => {
    progress.stage = UploadStage.DONE;
    progress.finished = true;
    progress.currentUnitId = '';
    progress.note = summary;
    sink(copyOf(progress));
    return {
      ok: ok, summary: summary, progress: progress, results: results, cloudError: cloudErr,
      added: added, updated: updated, deleted: deleted, conflicts: conflicts, pulledNewer: pulledNewer
    };
  };

  const storeRes = await openStore(ctx);
  task.check();
  if (!storeRes.ok || storeRes.value === null) {
    return finish(tf(undefined, $r('app.string.platform_sync_store_open_failed'), [storeRes.error], "'Failed to open sync database: ' + storeRes.error"), '', false);
  }
  const store: relationalStore.RdbStore = storeRes.value;

  /* ── 准备源路径：内联内容落临时文件 ─────────────────────────────── */
  const sourcePaths: Map<string, string> = new Map<string, string>();
  for (let i: number = 0; i < plan.plans.length; i++) {
    const p: UnitPlan = plan.plans[i];
    if (p.inlineContent !== undefined && p.inlineContent.length > 0) {
      try {
        sourcePaths.set(p.unitId, writeInlineSource(ctx, p.unitId, p.inlineContent));
      } catch (e) {
        results.push({ unitId: p.unitId, displayName: p.displayName, outcome: UnitOutcome.FAILED,
          reason: tf(undefined, $r('app.string.platform_sync_upload_tmp_file_failed'), [errText(e as Object)], "Failed to write temporary file: " + errText(e as Object)), bytes: p.bytes });
        progress.failed += 1;
        sink(copyOf(progress));
      }
    } else if (p.sourcePath !== undefined && p.sourcePath.length > 0) {
      sourcePaths.set(p.unitId, p.sourcePath);
    } else {
      results.push({ unitId: p.unitId, displayName: p.displayName, outcome: UnitOutcome.FAILED,
        reason: t(undefined, $r('app.string.platform_sync_upload_missing_source'), "Missing source file path"), bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
    }
  }

  /* ── 计算本机目标摘要（对账依据）────────────────────────────────── */
  const localShas: Map<string, string> = new Map<string, string>();
  for (let i: number = 0; i < plan.plans.length; i++) {
    task.check();
    const p: UnitPlan = plan.plans[i];
    const src: string | undefined = sourcePaths.get(p.unitId);
    if (src === undefined) {
      continue;
    }
    try {
      progress.currentUnitId = p.unitId;
      progress.note = tf(undefined, $r('app.string.platform_sync_upload_verifying_local'), [String(i + 1), String(plan.plans.length), p.displayName], "Verifying local file " + (i + 1) + "/" + plan.plans.length + ": " + p.displayName);
      sink(copyOf(progress));
      const sha: string = await sha256OfFile(src);
      task.check();
      localShas.set(p.unitId, sha.toLowerCase());
    } catch (e) {
      task.check();
      results.push({ unitId: p.unitId, displayName: p.displayName, outcome: UnitOutcome.FAILED,
        reason: tf(undefined, $r('app.string.platform_sync_upload_checksum_failed'), [errText(e as Object)], "Failed to compute checksum: " + errText(e as Object)), bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
    }
  }

  /* ── PULL：先拉取云端同步表（拿到其他设备/云端最新状态）─────────── */
  task.check();
  progress.stage = UploadStage.SCAN;
  progress.note = t(undefined, $r('app.string.platform_sync_upload_fetching_records'), "Fetching cloud sync records…");
  progress.currentUnitId = '';
  sink(copyOf(progress));
  const enable = await enableCloudSync(store);
  task.check();
  if (!enable.ok) {
    return finish(tf(undefined, $r('app.string.platform_sync_upload_declare_failed'), [enable.error], "Failed to declare cloud distributed table: " + enable.error), enable.error, false);
  }
  const pullRes = await runCloudSync(store, relationalStore.SyncMode.SYNC_MODE_CLOUD_FIRST,
    (schedule: number, code: number) => {
      if (!task.isCurrent()) { return; }
      progress.note = tf(undefined, $r('app.string.platform_sync_upload_pulling_progress'), [String(schedule), String(code)], "Pulling cloud records (schedule=" + schedule + " code=" + code + ")");
      sink(copyOf(progress));
    }, 120000, () => task.isCurrent());
  task.check();
  if (!pullRes.ok) {
    return finish(tf(undefined, $r('app.string.platform_sync_upload_pull_records_failed'), [pullRes.error], "Failed to pull cloud sync records: " + pullRes.error), pullRes.error, false);
  }

  const snapshotRes = await loadUnitSnapshot(store);
  task.check();
  if (!snapshotRes.ok || snapshotRes.value === null) {
    return finish(tf(undefined, $r('app.string.platform_sync_upload_read_table_failed'), [snapshotRes.error], "Failed to read the sync table: " + snapshotRes.error), '', false);
  }
  const rowMap: Map<string, SyncRow> = new Map<string, SyncRow>();
  for (let i: number = 0; i < snapshotRes.value.length; i++) {
    rowMap.set(snapshotRes.value[i].unitId, snapshotRes.value[i]);
  }
  const ledgerRes = await loadLedger(store);
  task.check();
  const ledgerMap: Map<string, string> = new Map<string, string>();
  if (ledgerRes.ok && ledgerRes.value !== null) {
    ledgerRes.value.forEach((row, id) => {
      ledgerMap.set(id, row.syncedSha);
    });
  }
  const myDevice: string = deviceIdNow();

  /* ── RECONCILE + WRITE_DB ────────────────────────────────────────── */
  const planMap: Map<string, UnitPlan> = new Map<string, UnitPlan>();
  for (let i: number = 0; i < plan.plans.length; i++) {
    planMap.set(plan.plans[i].unitId, plan.plans[i]);
  }
  progress.stage = UploadStage.STAGE_FILE;
  for (let i: number = 0; i < plan.plans.length; i++) {
    task.check();
    const p: UnitPlan = plan.plans[i];
    const localSha: string | undefined = localShas.get(p.unitId);
    if (localSha === undefined) {
      continue; // 已在摘要阶段记为失败
    }
    const row: SyncRow | undefined = rowMap.get(p.unitId);
    const ledgerSha: string = ledgerMap.get(p.unitId) ?? '';
    const rowSha: string = row === undefined ? '' : row.sha256;
    const rowDevice: string = row === undefined ? '' : row.deviceId;
    const action: ReconcileAction = reconcileUnit(localSha, rowSha, ledgerSha, rowDevice, myDevice);

    if (action === ReconcileAction.SKIP) {
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.SKIPPED, reason: t(undefined, $r('app.string.platform_sync_upload_content_unchanged'), "Content unchanged"), bytes: p.bytes });
      progress.skipped += 1;
      sink(copyOf(progress));
      continue;
    }
    if (action === ReconcileAction.PULL_NEWER) {
      pulledNewer += 1;
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.SKIPPED, reason: t(undefined, $r('app.string.platform_sync_upload_pull_newer'), "A newer version exists in the cloud (local unchanged; can pull)"), bytes: p.bytes });
      progress.skipped += 1;
      sink(copyOf(progress));
      continue;
    }
    if (action === ReconcileAction.CONFLICT) {
      conflicts += 1;
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.CONFLICT, reason: t(undefined, $r('app.string.platform_sync_upload_conflict_both'), "Both local and cloud were modified (not overwritten)"), bytes: p.bytes });
      sink(copyOf(progress));
      continue;
    }
    if (action !== ReconcileAction.ADD && action !== ReconcileAction.UPDATE) {
      continue;
    }
    const src: string = sourcePaths.get(p.unitId) ?? '';
    progress.currentUnitId = p.unitId;
    progress.note = tf(undefined, $r('app.string.platform_sync_upload_preparing'), [String(i + 1), String(plan.plans.length), p.displayName], "'Preparing ' + (i + 1) + '/' + plan.plans.length + ': ' + p.displayName");
    sink(copyOf(progress));

    let reused: relationalStore.Asset | undefined = undefined;
    // Repeated unchanged units reuse a byte-verified immutable registered path.
    try {
      reused = await reusableAsset(store, p.unitId, localSha, task);
      task.check();
      if (reused !== undefined) {
        results.push({ unitId: p.unitId, displayName: p.displayName,
          outcome: UnitOutcome.SKIPPED, reason: t(undefined, $r('app.string.platform_sync_upload_reused_asset'), "Content unchanged; reusing the registered immutable asset"), bytes: Number(reused.size) });
        progress.skipped += 1;
        sink(copyOf(progress));
        continue;
      }
    } catch (e) {
      task.check();
      // Unknown previous asset is not reused; stage and verify a new owned snapshot.
    }
    const assetRes = stageAsset(ctx, src, p.unitId);
    if (!assetRes.ok || assetRes.value === null) {
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.FAILED, reason: assetRes.error, bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    let stagedSha: string = '';
    try {
      stagedSha = await sha256OfFile(assetRes.value.path);
      task.check();
    } catch (e) {
      discardUnregisteredAsset(assetRes.value);
      task.check();
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.FAILED, reason: tf(undefined, $r('app.string.platform_sync_upload_checksum_failed'), [errText(e as Object)], "'Failed to compute checksum: ' + errText(e as Object)"), bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    if (stagedSha.toLowerCase() !== localSha) {
      discardUnregisteredAsset(assetRes.value);
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.FAILED, reason: t(undefined, $r('app.string.platform_sync_upload_staged_sha_mismatch'), "Staged copy digest does not match the local one"), bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }

    progress.stage = UploadStage.WRITE_DB;
    const meta: UnitMetadata = {
      schema: UNIT_METADATA_SCHEMA,
      displayName: p.displayName,
      fileName: p.assetName,
      formatVersion: p.kind === UnitKind.SESSION ? p.version : -1,
      deviceForm: p.deviceForm,
      sourceCwd: p.sourceCwd,
      role: p.role
    };
    const unit: SyncUnit = {
      unitId: p.unitId,
      kind: p.kind,
      workspaceId: p.workspaceId,
      sessionId: p.sessionId,
      version: p.version,
      sha256: localSha,
      bytes: Number(assetRes.value.size),
      updatedAt: p.updatedAt > 0 ? p.updatedAt : Date.now(),
      metadata: encodeMetadata(meta),
      deviceId: myDevice,
      uploadedAt: Date.now()
    };
    let upOk: boolean = false;
    let upError: string = '';
    try {
      const up = action === ReconcileAction.ADD
        ? await insertUnit(store, unit, assetRes.value, task)
        : await updateUnit(store, unit, assetRes.value, task);
      task.check();
      upOk = up.ok;
      upError = up.error;
    } finally {
      discardUnregisteredAsset(assetRes.value);
      task.check();
    }
    if (!upOk) {
      results.push({ unitId: p.unitId, displayName: p.displayName,
        outcome: UnitOutcome.FAILED, reason: upError, bytes: p.bytes });
      progress.failed += 1;
      sink(copyOf(progress));
      continue;
    }
    if (action === ReconcileAction.ADD) {
      added += 1;
    } else {
      updated += 1;
    }
    results.push({ unitId: p.unitId, displayName: p.displayName,
      outcome: UnitOutcome.OK, reason: '', bytes: p.bytes });
    progress.succeeded += 1;
    sink(copyOf(progress));
  }

  /* ── 删除本机已不存在的本机归属行（其他设备的行不动）────────────── */
  task.check();
  const staleIds: string[] = [];
  rowMap.forEach((row, id) => {
    if (!planMap.has(id) && row.deviceId === myDevice && isManagedKind(row.kind)) {
      staleIds.push(id);
    }
  });
  if (staleIds.length > 0) {
    progress.note = tf(undefined, $r('app.string.platform_sync_upload_cleanup_stale'), [String(staleIds.length)], "Cleaning up " + staleIds.length + " deleted local item(s)…");
    sink(copyOf(progress));
    const delRes = await deleteUnits(store, staleIds, task);
    task.check();
    if (delRes.ok) {
      deleted = delRes.value ?? 0;
    } else {
      progress.failed += 1;
      results.push({ unitId: '', displayName: t(undefined, $r('app.string.platform_sync_upload_stale_display_name'), "Remove expired items"), outcome: UnitOutcome.FAILED,
        reason: delRes.error, bytes: 0 });
    }
  }

  /* ── CLOUD_SYNC：只推一次 ─────────────────────────────────────────── */
  task.check();
  let pushed: boolean = false;
  /*
   * 【为什么即使本次无差异也推一次】上一次推送可能因断网失败：本地表已写入/删除，
   * 引擎日志里留着待推送的增删改；下次重试若因为「两边摘要一致 → SKIP」而跳过推送，
   * 待推送的变更会一直挂在本地日志里。每次用户手动同步都推一次（引擎无变更时是空批），
   * 保证上次失败的操作能幂等收敛。
   */
  progress.stage = UploadStage.CLOUD_SYNC;
  progress.note = t(undefined, $r('app.string.platform_sync_syncing_to_cloud'), "Syncing to cloud…");
  progress.currentUnitId = '';
  sink(copyOf(progress));
  const syncRes = await runCloudSync(store, relationalStore.SyncMode.SYNC_MODE_NATIVE_FIRST,
    (schedule: number, code: number) => {
      if (!task.isCurrent()) { return; }
      progress.note = tf(undefined, $r('app.string.platform_sync_upload_cloud_syncing'), [String(schedule), String(code)], `Syncing to cloud (schedule=${schedule} code=${code})`);
      sink(copyOf(progress));
    }, 120000, () => task.isCurrent());
  task.check();
  if (!syncRes.ok) {
    cloudError = syncRes.error;
  } else {
    pushed = true;
  }

  /* ── VERIFY：读回统计、更新账本「上次同步确认摘要」───────────────── */
  task.check();
  progress.stage = UploadStage.VERIFY;
  progress.note = t(undefined, $r('app.string.platform_sync_verifying_written'), "Verifying stored results…");
  sink(copyOf(progress));
  let verified: string = '';
  const stat = await statByKind(store);
  task.check();
  if (stat.ok && stat.value !== null) {
    let total: number = 0;
    for (let i: number = 0; i < stat.value.length; i++) {
      total += stat.value[i].count;
    }
    verified = tf(undefined, $r('app.string.platform_sync_table_total_items'), [String(total)], "'Sync table has ' + total + ' item(s)'");
  } else {
    verified = t(undefined, $r('app.string.platform_sync_stat_failed_short'), "Failed to count");
  }
  /* 只有当表内摘要与本机一致时才记为「已确认」；冲突/云端更新不记 */
  const afterRes = await loadUnitSnapshot(store);
  task.check();
  if (afterRes.ok && afterRes.value !== null) {
    const afterMap: Map<string, SyncRow> = new Map<string, SyncRow>();
    for (let i: number = 0; i < afterRes.value.length; i++) {
      afterMap.set(afterRes.value[i].unitId, afterRes.value[i]);
    }
    const marker = localShas;
    marker.forEach((sha: string, id: string) => {
      const r: SyncRow | undefined = afterMap.get(id);
      if (r !== undefined && r.sha256.toLowerCase() === sha && (cloudError.length === 0)) {
        /* 同步成功或本就一致：记账本（fire-and-forget，不阻塞结果） */
        markSynced(store, id, sha).catch((): void => {});
      }
    });
    const keepIds: string[] = [];
    const keepPaths: string[] = [];
    afterMap.forEach((row: SyncRow, id: string) => {
      keepIds.push(id);
      if (row.assetPath.length > 0) {
        keepPaths.push(row.assetPath);
      }
    });
    for (let i: number = 0; i < plan.plans.length; i++) {
      keepIds.push(plan.plans[i].unitId);
    }
    try {
      gcSyncAssets(ctx, keepIds, keepPaths);
    } catch (e) {
      /* GC 失败不影响同步结果 */
    }
  }

  const failedCount: number = progress.failed;
  const okAll: boolean = failedCount === 0 && cloudError.length === 0;
  const counts: string = tf(undefined, $r('app.string.platform_sync_upload_counts'), [String(added), String(updated), String(deleted), String(progress.skipped)],
    "Added " + added + " / Updated " + updated + " / Deleted " + deleted + " / Skipped " + progress.skipped)
    + (conflicts > 0 ? ' / ' + tf(undefined, $r('app.string.platform_sync_upload_counts_conflict'), [String(conflicts)], "Conflict " + conflicts) : '')
    + (pulledNewer > 0 ? ' / ' + tf(undefined, $r('app.string.platform_sync_upload_counts_pulled_newer'), [String(pulledNewer)], "Cloud newer " + pulledNewer) : '');
  const notPushedSuffix: string = pushed ? '' : t(undefined, $r('app.string.platform_sync_upload_not_pushed_suffix'), "; not pushed");
  const summary: string = okAll
    ? tf(undefined, $r('app.string.platform_sync_upload_summary_pushed'), [counts, verified, notPushedSuffix], "Done: " + counts + " (" + verified + ")" + notPushedSuffix)
    : (failedCount > 0
      ? tf(undefined, $r('app.string.platform_sync_upload_summary_failed'), [counts, String(failedCount)], "Done: " + counts + "; failed " + failedCount)
      : tf(undefined, $r('app.string.platform_sync_upload_local_written_failed'), [counts, cloudError], "Written locally: " + counts + ", but cloud sync did not succeed: " + cloudError));
  return finish(summary, cloudError, okAll);
}

/** 拷贝一份进度（避免 UI 持有同一个可变对象）。 */
function copyOf(p: TaskProgress): TaskProgress {
  return {
    task: p.task,
    stage: p.stage,
    total: p.total,
    succeeded: p.succeeded,
    failed: p.failed,
    skipped: p.skipped,
    currentUnitId: p.currentUnitId,
    note: p.note,
    preparedBytes: p.preparedBytes,
    finished: p.finished
  };
}

function errText(e: Object): string {
  const be: BusinessError = e as BusinessError;
  if (be !== undefined && be.message !== undefined) {
    return `[${be.code}] ${be.message}`;
  }
  return String(e);
}
