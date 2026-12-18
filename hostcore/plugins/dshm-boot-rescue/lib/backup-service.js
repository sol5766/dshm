// dshm-boot-rescue v1.2.0 — 备份/恢复服务模块（由合并版 lib/index.js 挂载）
//
// 运行目标：DSHM（HarmonyOS 端 DeepSeek Harness）宿主 node 进程内的第三方插件。
// 形态约束：
//   · 纯宿主插件，无 cordis client 半身；UI 由 webServer.tapIndex 注入单文件
//     lib/client.js 提供（失败页也会执行，因此 Host 活着时仍能备份/查看）；
//   · 零静态 inject：webServer/loader 全部 ctx.get 判空 + internal/service 事件 +
//     定时重试兜底；拿不到服务只降级写日志，绝不让宿主进入 pending；
//   · 所有 HTTP 写接口自行校验回环 Host/Origin/Sec-Fetch-Site/content-type/body 上限；
//   · 备份/恢复任务单实例串行（文件锁 + 内存 job 状态），失败如实上报。
//
// 合并版：本模块只提供备份/恢复服务与 /backup/api/* 子路由；路由注册、tapIndex
// 与统一状态由 lib/index.js + lib/rescue.js 负责。

import { existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fmt from "./format.js";
import * as util from "./util.js";
import { createBackup, verifyBackupFile, rotateBackups, scanSessionArtifacts } from "./backup.js";
import { inspectBackup, executeRestore } from "./restore.js";
import { materializeLoaderEntries } from "./coexistence.js";

export const name = "dshm-backup";
export const version = readOwnVersion();

function readOwnVersion() {
  try {
    var manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
    return typeof manifest.version === "string" && manifest.version.length > 0 ? manifest.version : "0.0.0";
  } catch (_) {
    return "0.0.0";
  }
}

const SERVICE_WAIT_MS = 1000;
const SERVICE_WAIT_TRIES = 30;
const JOB_POLL_NOTE = "任务状态通过 GET /dshm-boot-rescue/backup/api/state 轮询";
const MAX_BODY_BYTES = 64 * 1024;
const PREVIEW_TTL_MS = 30 * 60 * 1000;
const STARTUP_FAILURE_SCAN_DELAY_MS = 15000;
// ── 恢复写入安全闸门 ───────────────────────────────────────────────────────
// r16 按产品决定开放恢复写入，但开放不等于放松校验：前端按钮仍要求
// 有效预览、exact 核心版本、全新目标、无冲突且无其他任务；服务端
// /backup/api/restore 会独立重做预览、确认、版本、目标、文件身份、staging、
// journal、回滚和写后复验检查。此处保留常量作为显式总开关和可审计状态。
const RESTORE_WRITE_GATE = Object.freeze({
  enabled: true,
  reason: "r17 恢复写入已开放；仅允许有效预览、全新目标、exact 或经服务端独立校验的跨版本显式确认。",
});
// ── 备份触发来源（服务端唯一事实）──────────────────────────────────────────
// 只允许下列常量；公开 HTTP 接口不得提交任意来源字符串。
export const TRIGGER_SOURCES = Object.freeze({
  USER_MANUAL: "user-manual",
  STARTUP_BASELINE: "startup-baseline",
  HOST_LOADER_FAILURE: "host-loader-failure",
  USER_EMERGENCY_NORMAL: "user-emergency-normal",
  USER_EMERGENCY_FAILURE_PAGE: "user-emergency-failure-page",
});
const TRIGGER_SOURCE_VALUES = [
  TRIGGER_SOURCES.USER_MANUAL,
  TRIGGER_SOURCES.STARTUP_BASELINE,
  TRIGGER_SOURCES.HOST_LOADER_FAILURE,
  TRIGGER_SOURCES.USER_EMERGENCY_NORMAL,
  TRIGGER_SOURCES.USER_EMERGENCY_FAILURE_PAGE,
];
const MAX_BACKUP_ORIGINS = 50;
const DEFAULT_CONFIG = {
  backupDir: null,
  minFreeBytes: 64 * 1024 * 1024,
  keepBaseline: 3,
  // 紧急备份默认只留最近 1 份，避免每次异常启动在工作区叠加几十到上百 MB。
  keepEmergency: 1,
  // r17：自动基线默认关闭。只有 config.json 明确写 baseline.enabled === true 才开启；
  // 配置缺失、字段缺失、false 或非 true 值一律视为未开启。
  baseline: { enabled: false, delayMs: 90000, minIntervalMs: 24 * 60 * 60 * 1000 },
  emergency: { enabled: true, minIntervalMs: 10 * 60 * 1000, maxTotalBytes: 256 * 1024 * 1024 },
};

// ── 运行时对象 ─────────────────────────────────────────────────────────────

function loadConfig(paths) {
  var config = defaultConfigCopy();
  try {
    // 不存在 config.json：保持默认（自动基线关闭），不创建配置文件、不生成基线任务。
    if (!existsSync(paths.configPath)) return config;
    config.__sourcePresent = true;
    var raw = null;
    try {
      raw = JSON.parse(readFileSync(paths.configPath, "utf8"));
    } catch (parseError) {
      return pauseAutoWrites(config, "config.json 解析失败（自动基线与自动异常抢备已暂停）：" + util.errText(parseError));
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return pauseAutoWrites(config, "config.json 不是 JSON 对象（自动基线与自动异常抢备已暂停）");
    }
    if (typeof raw.backupDir === "string" && raw.backupDir.length > 0) config.backupDir = raw.backupDir;
    if (typeof raw.minFreeBytes === "number" && raw.minFreeBytes > 0) config.minFreeBytes = raw.minFreeBytes;
    if (typeof raw.keepBaseline === "number" && raw.keepBaseline > 0) config.keepBaseline = raw.keepBaseline;
    if (typeof raw.keepEmergency === "number" && raw.keepEmergency > 0) config.keepEmergency = raw.keepEmergency;
    if (raw.baseline && typeof raw.baseline === "object" && !Array.isArray(raw.baseline)) {
      // 只有明确的 true 才开启；false、缺失、字符串 "true"、1 等一律不开启。
      config.baseline.enabled = raw.baseline.enabled === true;
      config.__baselineExplicitlyEnabled = config.baseline.enabled;
      if (typeof raw.baseline.delayMs === "number" && raw.baseline.delayMs >= 0) config.baseline.delayMs = raw.baseline.delayMs;
      if (typeof raw.baseline.minIntervalMs === "number" && raw.baseline.minIntervalMs > 0) config.baseline.minIntervalMs = raw.baseline.minIntervalMs;
    }
    if (raw.emergency && typeof raw.emergency === "object" && !Array.isArray(raw.emergency)) {
      // 异常抢备保留默认开启，只有明确 false 才关闭。
      config.emergency.enabled = raw.emergency.enabled !== false;
      if (typeof raw.emergency.minIntervalMs === "number" && raw.emergency.minIntervalMs > 0) config.emergency.minIntervalMs = raw.emergency.minIntervalMs;
      if (typeof raw.emergency.maxTotalBytes === "number" && raw.emergency.maxTotalBytes > 0) config.emergency.maxTotalBytes = raw.emergency.maxTotalBytes;
    }
  } catch (error) {
    // 读取/解析失败一律 fail closed：不得因为配置损坏回退成“自动任务默认开启”。
    return pauseAutoWrites(config, "读取 config.json 失败（自动基线与自动异常抢备已暂停）：" + util.errText(error));
  }
  return config;
}

function defaultConfigCopy() {
  var config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  config.baseline.enabled = false;
  config.__loadError = "";
  config.__sourcePresent = false;
  config.__autoWritePaused = false;
  config.__baselineExplicitlyEnabled = false;
  return config;
}

/** 配置损坏：关闭自动基线与自动异常抢备（手动备份/手动紧急备份仍可用）。 */
function pauseAutoWrites(config, message) {
  config.baseline.enabled = false;
  config.emergency.enabled = false;
  config.__autoWritePaused = true;
  config.__loadError = message;
  return config;
}

export function autoWritesPaused(runtime) {
  return !!(runtime && runtime.config && runtime.config.__autoWritePaused === true);
}

function loadState(paths) {
  try {
    if (existsSync(paths.statePath)) {
      var raw = JSON.parse(readFileSync(paths.statePath, "utf8"));
      if (raw && typeof raw === "object") return normalizeState(raw);
    }
  } catch (_) {
    // 损坏的 state.json 按空状态处理：调度器还会只读核对磁盘上的实际 baseline 文件。
  }
  return normalizeState(null);
}

function normalizeState(raw) {
  var state = raw && typeof raw === "object" ? raw : {};
  if (!state.verified || typeof state.verified !== "object" || Array.isArray(state.verified)) state.verified = {};
  if (!state.backupOrigins || typeof state.backupOrigins !== "object" || Array.isArray(state.backupOrigins)) state.backupOrigins = {};
  if (typeof state.version !== "number") state.version = 1;
  boundBackupOrigins(state);
  return state;
}

function originTime(entry) {
  var value = entry && entry.at ? Date.parse(entry.at) : NaN;
  return isFinite(value) ? value : 0;
}

/** 来源映射有界：只保留最近 MAX_BACKUP_ORIGINS 条，避免无限增长。 */
function boundBackupOrigins(state) {
  var map = state.backupOrigins && typeof state.backupOrigins === "object" ? state.backupOrigins : {};
  var keys = Object.keys(map);
  if (keys.length <= MAX_BACKUP_ORIGINS) return map;
  keys.sort(function (a, b) {
    return originTime(map[b]) - originTime(map[a]);
  });
  var kept = {};
  for (var i = 0; i < MAX_BACKUP_ORIGINS; i += 1) kept[keys[i]] = map[keys[i]];
  state.backupOrigins = kept;
  return kept;
}

function recordBackupOrigin(runtime, record) {
  try {
    var map = runtime.state.backupOrigins;
    if (!map || typeof map !== "object" || Array.isArray(map)) map = {};
    var key = String(record.jobId || record.file || "");
    if (!key) return;
    map[key] = {
      jobId: record.jobId || null,
      file: record.file || null,
      name: record.name || null,
      kind: record.kind || null,
      triggerSource: record.triggerSource || null,
      at: record.at || util.nowIso(),
    };
    runtime.state.backupOrigins = map;
    boundBackupOrigins(runtime.state);
  } catch (_) {
    // 来源记录失败不影响备份本身
  }
}

function originForFile(runtime, filePath) {
  var map = runtime.state && runtime.state.backupOrigins && typeof runtime.state.backupOrigins === "object" ? runtime.state.backupOrigins : {};
  var keys = Object.keys(map);
  var best = null;
  var bestTime = -1;
  for (var i = 0; i < keys.length; i += 1) {
    var item = map[keys[i]];
    if (!item || item.file !== filePath) continue;
    var t = originTime(item);
    if (t >= bestTime) {
      best = item;
      bestTime = t;
    }
  }
  return best;
}

/** 最近备份来源（有界，供状态页展示触发来源审计）。 */
function recentBackupOrigins(runtime, limit) {
  var map = runtime.state && runtime.state.backupOrigins && typeof runtime.state.backupOrigins === "object" ? runtime.state.backupOrigins : {};
  var items = [];
  var keys = Object.keys(map);
  for (var i = 0; i < keys.length; i += 1) {
    var item = map[keys[i]];
    if (item && typeof item === "object") items.push(item);
  }
  items.sort(function (a, b) {
    return originTime(b) - originTime(a);
  });
  return items.slice(0, Number.isSafeInteger(limit) && limit > 0 ? limit : 10);
}

async function saveState(runtime) {
  // 同一门禁：共存未知/只读期间禁止任何状态写入（含 pendingRestart 清理）。
  if (runtime.writeBlocked || runtime.readOnly) {
    if (runtime.logger) runtime.logger.info("共存门禁未开放，跳过 state.json 写入");
    return { ok: true, skipped: true, reason: "write-blocked/read-only", error: null };
  }
  try {
    await util.writeJsonAtomic(runtime.paths.statePath, runtime.state);
    runtime.stateSaveError = null;
    return { ok: true, skipped: false, reason: "", error: null };
  } catch (error) {
    runtime.stateSaveError = util.errText(error);
    if (runtime.logger) runtime.logger.error("保存 state.json 失败（状态可能无法在重启后恢复）：" + util.errText(error));
    return { ok: false, skipped: false, reason: "state-save-failed", error: runtime.stateSaveError };
  }
}

function bootId(paths) {
  var hostReady = paths.hostReady || {};
  return String(hostReady.pid || process.pid) + ":" + String(hostReady.startedAt || "unknown");
}

function createRuntime(ctx, options) {
  var config = loadConfigSafe();
  var paths = util.resolveRuntimePaths(config);
  var runtime = {
    ctx: ctx,
    paths: paths,
    config: config,
    versions: null,
    logger: null,
    readOnly: false,
    readOnlyReason: "",
    readOnlyReasonCode: "",
    diag: { webServer: "pending", route: "pending", tapIndex: "pending", loader: "pending", injections: 0 },
    state: loadState(paths),
    job: null,
    previews: {},
    bootId: bootId(paths),
    rawConfigLoaded: config,
  };
  runtime.options = options || {};
  // 初始化必须是“共存未知 + 写入关闭”；只有 detect 明确 absent 后才在 applyCoexistence 开放。
  runtime.coexist = { state: "unknown", writeAllowed: false, reason: "共存状态尚未判定（fail closed）：备份写入关闭" };
  runtime.writeBlocked = true;
  runtime.writeBlockedReason = "共存状态尚未判定（fail closed）：备份写入关闭";
  runtime.started = false;
  runtime.pendingRestartCleanupPending = false;
  // 调度器一次性注册标记：同一运行时不得重复注册基线/失败扫描/延后重试。
  runtime.baselineTimer = null;
  runtime.baselineRetryTimer = null;
  runtime.failureScanTimer = null;
  runtime.versions = util.collectVersionInfo(paths);
  runtime.logger = util.createLogger(paths.logPath);
  runtime.logger.info(
    "启动 dshm-boot-rescue-backup " +
      version +
      " core=" +
      (runtime.versions.coreVersion || "unknown") +
      " profile=" +
      paths.profileName +
      " home=" +
      paths.home +
      " backupDir=" +
      paths.backupDir
  );
  return runtime;
}

function loadConfigSafe() {
  try {
    var env = process.env;
    var home = env.DSH_HOME || env.DSHM_HOME;
    if (!home) return defaultConfigCopy();
    var pathsProbe = { configPath: join(home, "dshm-boot-rescue", "config.json") };
    return loadConfig(pathsProbe);
  } catch (error) {
    return pauseAutoWrites(defaultConfigCopy(), "读取配置失败（自动基线与自动异常抢备已暂停）：" + util.errText(error));
  }
}

// ── job 管理 ───────────────────────────────────────────────────────────────

function jobSnapshot(runtime) {
  if (!runtime.job) return null;
  var job = runtime.job;
  return {
    id: job.id,
    kind: job.kind,
    triggerSource: job.triggerSource || null,
    // 前端用 job.running===true 判断是否继续轮询/识别 Host 中已有任务；
    // 这里必须返回真实布尔值，不能遗漏导致失败任务被当成仍在运行或反之。
    running: job.running === true,
    finalizing: job.finalizing === true,
    readOnly: job.readOnly === true,
    phase: job.phase,
    failedPhase: job.failedPhase || null,
    percent: job.percent,
    message: job.message,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt || null,
    result: job.result || null,
    error: job.error || null,
    warnings: Array.isArray(job.warnings) ? job.warnings.slice() : [],
    stateSaveError: job.stateSaveError || null,
    lockReleaseError: job.lockReleaseError || null,
  };
}

/** 把 Error 或恢复结构化报告统一成可持久化、可展示的 job.error。 */
function buildJobError(source) {
  if (!source) return { message: "任务失败", code: "JOB_FAILED" };
  if (source instanceof Error) {
    var base = { message: util.errText(source), code: source.code || "JOB_FAILED" };
    if (source.restoreReport) return buildJobError(source.restoreReport);
    return base;
  }
  var error = {
    message: source.error || source.message || "任务失败",
    code: source.code || "JOB_FAILED",
  };
  if (source.rolledBack !== undefined) error.rolledBack = source.rolledBack === true;
  if (Array.isArray(source.rollbackFailures)) error.rollbackFailures = source.rollbackFailures;
  if (Array.isArray(source.rollbackMessages)) error.rollbackMessages = source.rollbackMessages;
  if (Array.isArray(source.rollbackWarnings)) error.rollbackWarnings = source.rollbackWarnings;
  if (source.registrySnapshotPath) error.registrySnapshotPath = source.registrySnapshotPath;
  if (source.reportText) error.reportText = source.reportText;
  if (source.needsColdRestart !== undefined) error.needsColdRestart = source.needsColdRestart === true;
  if (source.noTargetChanges !== undefined) error.noTargetChanges = source.noTargetChanges === true;
  if (source.stage) error.stage = String(source.stage);
  if (source.restoreMode) error.restoreMode = String(source.restoreMode);
  return error;
}

/**
 * 启动任务。默认是写任务（受只读/共存门禁与恢复安全闸门约束）；
 * options.readOnly=true 用于 verify/inspect：它们只读备份包，共存只读期间仍可用，
 * 但仍与写任务共用同一个单任务槽（不引入新的并发读写）。
 */
function startJob(runtime, kind, taskFactory, options) {
  var opts = options || {};
  var readOnlyJob = opts.readOnly === true;
  // triggerSource 只来自服务端常量表；任务类型兜底值也只用于内部调用。
  var triggerSource = resolveTriggerSource(kind, opts.triggerSource);
  if (!readOnlyJob) {
    if (runtime.readOnly) throw util.errorWithCode("READ_ONLY", runtime.readOnlyReason || "备份工具处于只读状态", 503);
    if (runtime.paths.profileConfirmed !== true) {
      throw util.errorWithCode("PROFILE_UNCONFIRMED", "无法确认实际 profile（fail closed），拒绝写入备份/恢复", 503);
    }
    if (runtime.writeBlocked) throw util.errorWithCode("COEXISTENCE_READ_ONLY", runtime.writeBlockedReason || "检测到旧备份插件，备份写入处于共存只读模式", 423);
    if (kind === "restore" && RESTORE_WRITE_GATE.enabled !== true) {
      throw util.errorWithCode("RESTORE_SAFETY_GATE", RESTORE_WRITE_GATE.reason, 503);
    }
  }
  if (runtime.job && runtime.job.running) throw util.errorWithCode("JOB_BUSY", "已有任务在运行：" + runtime.job.kind, 409);
  var job = {
    id: kind + "-" + util.randomSuffix(),
    kind: kind,
    triggerSource: triggerSource,
    running: true,
    finalizing: false,
    readOnly: readOnlyJob,
    phase: "queued",
    failedPhase: null,
    percent: 0,
    message: "排队中",
    startedAt: util.nowIso(),
    finishedAt: null,
    result: null,
    error: null,
    warnings: [],
    stateSaveError: null,
    lockReleaseError: null,
  };
  runtime.job = job;
  if (runtime.logger && triggerSource) {
    runtime.logger.info("任务开始：kind=" + kind + " triggerSource=" + triggerSource + " job=" + job.id);
  }
  var progress = function (phase, percent, message) {
    if (job.running && !job.finalizing) {
      job.phase = phase;
      job.percent = Math.max(0, Math.min(100, percent));
      job.message = typeof message === "string" ? message : "";
    }
  };

  (async function () {
    var lock = null;
    try {
      lock = await util.acquireLock(runtime.paths.lockPath, kind);
      var result = await taskFactory(progress);
      job.result = result;
      // 任务结果里的非致命警告必须进入受控 job.warnings，前端才会真正展示；
      // 不能只留在 result.stateWarning 里成为前端永不读取的字段。
      if (result && typeof result.stateWarning === "string" && result.stateWarning.length > 0) {
        job.warnings.push(result.stateWarning);
      }
      if (result && result.ok === false) {
        // 恢复引擎在失败时会返回结构化报告（已尝试回滚），不能当成成功任务，
        // 也不能丢掉 rolledBack/回滚失败/快照位置/reportText。
        job.failedPhase = job.phase;
        job.phase = "failed";
        job.error = buildJobError(result);
        job.message = "失败：" + job.error.message;
        if (runtime.logger) runtime.logger.error("任务失败 kind=" + kind + " triggerSource=" + String(triggerSource || "-") + "：" + job.error.message);
        finalizeJobState(runtime, kind, result, null, triggerSource);
      } else {
        job.phase = "done";
        job.percent = 100;
        job.message =
          kind === "restore"
            ? "恢复完成（需要冷重启）"
            : kind === "verify"
              ? "校验完成"
              : kind === "inspect"
                ? "预览完成"
                : "完成";
        finalizeJobState(runtime, kind, result, null, triggerSource);
        if (runtime.logger && triggerSource) {
          runtime.logger.info(
            "任务完成：kind=" + kind + " triggerSource=" + triggerSource + " job=" + job.id + " file=" + (result && result.file ? result.file : "-")
          );
        }
      }
    } catch (error) {
      job.failedPhase = job.phase;
      job.phase = "failed";
      var report = error && error.restoreReport ? error.restoreReport : null;
      if (!report && kind === "restore") {
        // executeRestore 在进入 journal 事务前抛出的拒绝（预览失效/参数错误等）：
        // 没有目标写入，但失败结果仍需可持久化、可刷新读取。
        report = {
          ok: false,
          stage: "preflight",
          error: util.errText(error),
          code: error && error.code ? error.code : "RESTORE_FAILED",
          rolledBack: false,
          noTargetChanges: true,
          needsColdRestart: false,
          rollbackFailures: [],
          rollbackWarnings: [],
          rollbackMessages: [],
          registrySnapshotPath: null,
          reportText: "恢复未开始（未写目标）：" + util.errText(error),
          finishedAt: util.nowIso(),
        };
      }
      job.error = buildJobError(report || error);
      job.message = "失败：" + job.error.message;
      if (report) job.result = report;
      if (runtime.logger) runtime.logger.error("任务失败 kind=" + kind + " triggerSource=" + String(triggerSource || "-") + "：" + job.error.message);
      finalizeJobState(runtime, kind, report, error, triggerSource);
    } finally {
      // 终态发布顺序：先进入 finalizing（对外仍 running=true），完成锁释放、
      // state 保存和错误/警告归集后，才一次性发布 running=false + finishedAt。
      // 这样调用方第一次看到 running:false 时，stateSaveError/lockReleaseError/warnings
      // 已经全部就位，不存在随后才补出的收尾错误窗口。
      var terminalPhase = job.phase;
      job.finalizing = true;
      job.phase = "finalizing";
      try {
        if (lock) {
          try {
            var releaseResult = await lock.release();
            if (!releaseResult || releaseResult.ok !== true) {
              job.lockReleaseError = (releaseResult && (releaseResult.error || releaseResult.reason)) || "release-unknown";
              job.warnings.push("任务锁释放未确认：" + job.lockReleaseError + "（锁文件：" + runtime.paths.lockPath + "）");
              if (runtime.logger) runtime.logger.error("任务锁释放未确认：" + job.lockReleaseError + "（" + runtime.paths.lockPath + "）");
            }
          } catch (releaseError) {
            job.lockReleaseError = util.errText(releaseError);
            job.warnings.push("任务锁释放异常：" + job.lockReleaseError);
            if (runtime.logger) runtime.logger.error("任务锁释放异常：" + job.lockReleaseError);
          }
        }
        var saved = await saveState(runtime);
        if (!saved.ok) {
          job.stateSaveError = saved.error;
          job.warnings.push("state.json 保存失败，重启后可能无法读取本次任务/恢复结果：" + saved.error);
          if (kind === "restore") {
            // 恢复写入已发生（成功或回滚未完成）而状态未能持久化：不得宣称状态已保存。
            job.warnings.push("恢复目标可能已改变；请以恢复报告/registry 快照人工核对，并按要求冷重启。");
            if (job.message && terminalPhase === "done") job.message = "恢复完成（需要冷重启；但 state.json 保存失败，重启后结果可能不可见）";
          }
          if (runtime.logger) runtime.logger.error("任务状态持久化失败 kind=" + kind + "：" + saved.error);
        }
      } catch (cleanupError) {
        // 任何收尾异常都必须被记录；finally 仍会发布终态，不能让任务永久停在 running。
        job.warnings.push("任务收尾异常：" + util.errText(cleanupError));
        if (runtime.logger) runtime.logger.error("任务收尾异常 kind=" + kind + "：" + util.errText(cleanupError));
      } finally {
        job.finalizing = false;
        job.running = false;
        job.finishedAt = util.nowIso();
        job.phase = terminalPhase;
      }
    }
  })();
  return job.id;
}

// 仅供 Node 行为测试构造确定性任务（例如在任务运行中注入锁释放失败）。
// 与生产路由走同一个 startJob，不替换锁/state/任务状态机。
export function startJobForTests(runtime, kind, taskFactory, options) {
  return startJob(runtime, kind, taskFactory, options);
}

// 仅供 Node 测试驱动自动任务：复用生产同一实现，不改变调度/安全判定。
export function runBaselineTaskForTests(runtime) {
  return runBaselineTask(runtime);
}

export function scheduleStartupTasksForTests(runtime) {
  scheduleStartupTasks(runtime);
}

export function detectHostSidePluginFailuresForTests(runtime) {
  return detectHostSidePluginFailures(runtime);
}

/** 触发来源只接受服务端常量；缺失时按任务类型给内部兜底值。 */
function resolveTriggerSource(kind, requested) {
  if (requested === undefined || requested === null || requested === "") {
    if (kind === "manual") return TRIGGER_SOURCES.USER_MANUAL;
    if (kind === "baseline") return TRIGGER_SOURCES.STARTUP_BASELINE;
    if (kind === "emergency") return TRIGGER_SOURCES.USER_EMERGENCY_NORMAL;
    return null;
  }
  if (TRIGGER_SOURCE_VALUES.indexOf(requested) === -1) {
    throw util.errorWithCode("TRIGGER_SOURCE_INVALID", "非法的备份触发来源（只接受服务端常量）：" + String(requested), 500);
  }
  return requested;
}

function finalizeJobState(runtime, kind, result, error, triggerSource) {
  try {
    if (kind === "baseline" || kind === "manual" || kind === "emergency") {
      if (error) return;
      if (!result || result.ok !== true) return;
      var source = triggerSource || result.triggerSource || null;
      var record = {
        file: result.file,
        name: result.name,
        kind: kind,
        createdAt: result.createdAt,
        size: result.size,
        sha256: result.sha256,
        verifiedAt: result.verifiedAt || util.nowIso(),
        counts: result.counts || null,
        triggerSource: source,
      };
      recordBackupOrigin(runtime, {
        jobId: result.jobId || null,
        file: result.file,
        name: result.name,
        kind: kind,
        triggerSource: source,
        at: result.createdAt || util.nowIso(),
      });
      if (kind === "baseline") runtime.state.lastBaseline = record;
      else if (kind === "manual") runtime.state.lastManual = record;
      else runtime.state.lastEmergency = record;
      runtime.state.lastBackupAt = record.createdAt;
      // 只有“真实异常抢备成功”才写本次启动的节流标记；
      // manual/baseline 绝不能改变 emergency 的本次启动状态。
      if (kind === "emergency") runtime.state.emergencyBootId = runtime.bootId;
      // 备份引擎在发布前后都实际重新读取校验过；把该结果记入校验缓存，
      // 仅用于展示“确实校验通过”的备份（不是“有旁文件”）。
      if (result.file && result.sha256) {
        runtime.state.verified = runtime.state.verified && typeof runtime.state.verified === "object" ? runtime.state.verified : {};
        runtime.state.verified[result.file] = {
          sha256: result.sha256,
          size: result.size,
          verifiedAt: result.verifiedAt || util.nowIso(),
          source: "backup",
        };
      }
    } else if (kind === "restore") {
      // 失败报告也必须持久化：不能因为 error 参数存在就直接 return。
      var source = result && typeof result === "object" ? result : error && error.restoreReport ? error.restoreReport : null;
      if (!source) return;
      runtime.state.lastRestore = {
        ok: source.ok === true,
        restoreMode: source.restoreMode || null,
        crossVersion: source.crossVersion === true || source.restoreMode === "cross-version",
        stage: source.stage || null,
        needsColdRestart: source.needsColdRestart === true,
        rolledBack: source.ok === true ? false : source.rolledBack === true,
        rollbackFailures: source.ok === true ? [] : source.rollbackFailures || [],
        rollbackWarnings: source.ok === true ? [] : source.rollbackWarnings || [],
        rollbackMessages: source.ok === true ? [] : source.rollbackMessages || [],
        registrySnapshotPath: source.registrySnapshotPath || null,
        error: source.ok === true ? null : source.error || util.errText(error) || "恢复失败",
        code: source.ok === true ? null : source.code || (error && error.code) || "RESTORE_FAILED",
        noTargetChanges: source.noTargetChanges === true,
        reportText: source.reportText || "",
        finishedAt: source.finishedAt || util.nowIso(),
        counts: {
          sessions: source.restoredSessions,
          workspaces: source.restoredWorkspaces,
          files: source.restoredWorkspaceFiles,
          attachments: source.restoredAttachments,
        },
        skipped: Array.isArray(source.skipped) ? source.skipped.slice(0, 50) : [],
        warnings: Array.isArray(source.warnings) ? source.warnings.slice(0, 50) : [],
      };
      if (source.ok === true) runtime.state.pendingRestart = true;
      else if (source.needsColdRestart === true) runtime.state.pendingRestart = true;
    }
  } catch (finalizeError) {
    if (runtime.logger) runtime.logger.error("更新持久任务状态失败：" + util.errText(finalizeError));
  }
}

// ── HTTP 工具 ──────────────────────────────────────────────────────────────

function json(res, statusCode, payload) {
  try {
    if (res.writableEnded) return;
    var body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-length": Buffer.byteLength(body),
    });
    res.end(body);
  } catch (_) {
    // ignore
  }
}

function methodAllowed(req, res, method) {
  if (req.method === method) return true;
  try {
    res.writeHead(405, { allow: method, "cache-control": "no-store" });
    res.end();
  } catch (_) {
    // ignore
  }
  return false;
}

function isLoopbackAddress(address) {
  if (typeof address !== "string") return false;
  var value = address;
  if (value.indexOf("::ffff:") === 0) value = value.slice(7);
  if (value === "::1" || value === "0:0:0:0:0:0:0:1") return true;
  if (/^127\./.test(value)) return true;
  return false;
}

function isLoopbackHost(hostHeader) {
  if (typeof hostHeader !== "string") return false;
  var host = hostHeader;
  var colon = host.lastIndexOf(":");
  if (colon !== -1 && host.indexOf("]") === -1) host = host.slice(0, colon);
  if (host === "[::1]" || host === "::1") return true;
  return /^127\./.test(host);
}

function assertMutationRequest(req) {
  try {
    if (!isLoopbackAddress(req.socket && req.socket.remoteAddress)) {
      throw util.errorWithCode("REMOTE_FORBIDDEN", "仅允许本机回环地址调用写接口", 403);
    }
    if (!isLoopbackHost(req.headers && req.headers.host)) {
      throw util.errorWithCode("HOST_FORBIDDEN", "Host 头不是回环地址（防 DNS rebinding）", 403);
    }
    var contentType = String((req.headers && req.headers["content-type"]) || "");
    if (contentType.indexOf("application/json") !== 0) {
      throw util.errorWithCode("CONTENT_TYPE_REQUIRED", "写接口必须使用 application/json", 415);
    }
    var fetchSite = req.headers && req.headers["sec-fetch-site"];
    if (fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none") {
      throw util.errorWithCode("ORIGIN_FORBIDDEN", "跨站请求被拒绝", 403);
    }
    var origin = req.headers && req.headers.origin;
    if (origin !== undefined && String(origin).length > 0) {
      var originHost = null;
      try {
        originHost = String(origin).replace(/^https?:\/\//, "");
      } catch (_) {
        originHost = null;
      }
      var comma = originHost === null ? -1 : originHost.indexOf("/");
      if (comma !== -1) originHost = originHost.slice(0, comma);
      if (originHost !== req.headers.host) throw util.errorWithCode("ORIGIN_FORBIDDEN", "Origin 与 Host 不一致", 403);
    }
    return true;
  } catch (error) {
    if (error && error.statusCode) throw error;
    throw util.errorWithCode("REQUEST_FORBIDDEN", "请求校验失败：" + util.errText(error), 403);
  }
}

function readJsonBody(req, limitBytes) {
  return new Promise(function (done, fail) {
    var chunks = [];
    var total = 0;
    var finished = false;
    function finish(error, value) {
      if (finished) return;
      finished = true;
      if (error) fail(error);
      else done(value);
    }
    req.on("data", function (chunk) {
      total += chunk.length;
      if (total > limitBytes) {
        finish(util.errorWithCode("BODY_TOO_LARGE", "请求体超过上限", 413));
        try {
          req.destroy();
        } catch (_) {
          // ignore
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", function (error) {
      finish(util.errorWithCode("BODY_READ_FAILED", "读取请求体失败：" + util.errText(error), 400));
    });
    req.on("end", function () {
      if (finished) return;
      var text = Buffer.concat(chunks).toString("utf8");
      if (text.length === 0) return finish(util.errorWithCode("BODY_EMPTY", "请求体为空", 400));
      var value = null;
      try {
        value = JSON.parse(text);
      } catch (error) {
        return finish(util.errorWithCode("BODY_INVALID_JSON", "请求体不是合法 JSON", 400));
      }
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return finish(util.errorWithCode("BODY_INVALID_JSON", "请求体必须是 JSON 对象", 400));
      }
      finish(null, value);
    });
  });
}

// ── 状态快照 ───────────────────────────────────────────────────────────────

async function buildBackupsSnapshot(runtime) {
  var ownEntries = await util.listBackupEntries(runtime.paths.backupDir);
  var entries = [];
  var seenFiles = {};
  var i;
  for (i = 0; i < ownEntries.length; i += 1) {
    var ownEntry = ownEntries[i];
    if (seenFiles[ownEntry.file]) continue;
    seenFiles[ownEntry.file] = true;
    entries.push(Object.assign({ storage: "own" }, ownEntry));
  }
  var legacyDirs = Array.isArray(runtime.paths.legacyBackupDirs) ? runtime.paths.legacyBackupDirs : [];
  for (var d = 0; d < legacyDirs.length; d += 1) {
    var legacyEntries = [];
    try {
      legacyEntries = await util.listBackupEntries(legacyDirs[d]);
    } catch (_) {
      legacyEntries = [];
    }
    for (i = 0; i < legacyEntries.length; i += 1) {
      var legacyEntry = legacyEntries[i];
      if (seenFiles[legacyEntry.file]) continue;
      seenFiles[legacyEntry.file] = true;
      entries.push(Object.assign({ storage: "legacy", legacyDir: legacyDirs[d] }, legacyEntry));
    }
  }
  var verifiedCache = runtime.state && runtime.state.verified && typeof runtime.state.verified === "object" ? runtime.state.verified : {};
  var list = [];
  for (var i = 0; i < entries.length; i += 1) {
    var entry = entries[i];
    // “有旁文件/旁文件 SHA” ≠ “已校验”：只有本插件在本次实例中实际重新计算并核对成功的
    // 记录（state.verified，且 SHA/大小与当前文件一致）才显示 verified=true。
    var cached = verifiedCache[entry.file];
    var verified = !!(
      cached &&
      typeof cached.sha256 === "string" &&
      entry.hasSidecar === true &&
      entry.sidecarSha === cached.sha256 &&
      (typeof cached.size !== "number" || cached.size === entry.size)
    );
    // 来源只来自服务端 state 记录；历史备份/旧插件备份一律“来源未记录”，不伪造。
    var origin = originForFile(runtime, entry.file);
    list.push({
      name: entry.name,
      file: entry.file,
      storage: entry.storage || "own",
      kind: entry.kind,
      createdAt: entry.mtime,
      size: entry.size,
      sha256: entry.sha256,
      hasSidecar: entry.hasSidecar === true,
      sidecarSha: entry.sidecarSha || null,
      verified: verified,
      verifiedAt: verified ? cached.verifiedAt || null : null,
      verificationSource: verified ? cached.source || null : null,
      triggerSource: origin && origin.triggerSource ? origin.triggerSource : null,
      triggerSourceKnown: !!(origin && origin.triggerSource),
      triggerJobId: origin && origin.jobId ? origin.jobId : null,
      triggerAt: origin && origin.at ? origin.at : null,
    });
  }
  list.sort(function (a, b) {
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
  var baseline = null;
  for (var b = 0; b < list.length; b += 1) {
    if (list[b].kind === "baseline") {
      baseline = list[b];
      break;
    }
  }
  var lastManual = null;
  for (var m = 0; m < list.length; m += 1) {
    if (list[m].kind === "manual") {
      lastManual = list[m];
      break;
    }
  }
  return { list: list, baseline: baseline, lastManual: lastManual };
}

async function buildState(runtime) {
  var backups = await buildBackupsSnapshot(runtime);
  var loaderState = runtime.diag.loader;
  return {
    ok: true,
    version: version,
    writeAllowed: !runtime.readOnly && !runtime.writeBlocked && !!(runtime.coexist && runtime.coexist.writeAllowed === true),
    writeBlockedReason: runtime.writeBlockedReason || "",
    restoreWriteGate: {
      enabled: RESTORE_WRITE_GATE.enabled === true,
      reason: RESTORE_WRITE_GATE.reason,
    },
    baselineConfig: {
      enabled: runtime.config.baseline.enabled === true,
      explicitlyEnabled: runtime.config.__baselineExplicitlyEnabled === true,
      delayMs: runtime.config.baseline.delayMs,
      minIntervalMs: runtime.config.baseline.minIntervalMs,
      sourcePresent: runtime.config.__sourcePresent === true,
      autoWritePaused: runtime.config.__autoWritePaused === true,
      loadError: runtime.config.__loadError || "",
      lastTriggerSource: backups.baseline ? backups.baseline.triggerSource || null : null,
      lastTriggerAt: backups.baseline ? backups.baseline.createdAt || null : null,
    },
    emergencyConfig: {
      enabled: runtime.config.emergency && runtime.config.emergency.enabled !== false,
      minIntervalMs: runtime.config.emergency ? runtime.config.emergency.minIntervalMs : null,
      keepEmergency: typeof runtime.config.keepEmergency === "number" ? runtime.config.keepEmergency : 1,
      maxTotalBytes: runtime.config.emergency && typeof runtime.config.emergency.maxTotalBytes === "number" ? runtime.config.emergency.maxTotalBytes : null,
      autoWritePaused: runtime.config.__autoWritePaused === true,
    },
    recentBackupOrigins: recentBackupOrigins(runtime, 10),
    coexistence: runtime.coexist || { state: "unknown", writeAllowed: false, reason: "共存状态未确认（fail closed）" },
    homeDir: runtime.paths.home,
    backupDir: runtime.paths.backupDir,
    backupDirVisible: runtime.paths.backupDirVisible,
    core: {
      coreVersion: runtime.versions.coreVersion || "unknown",
      coreDirSource: runtime.versions.coreDirSource || "unconfirmed",
      upstreamDshVersion: runtime.versions.upstreamDshVersion || "unknown",
      coreBuiltAt: runtime.versions.coreBuiltAt || null,
      nodeVersion: runtime.versions.nodeVersion || null,
      platform: runtime.versions.platform || null,
      jitless: runtime.versions.jitless === true,
      zstd: runtime.versions.zstd === true,
      profile: runtime.versions.profile || runtime.paths.profileName,
      appVersion: runtime.versions.appVersion || null,
      sessionFormatVersion: runtime.versions.sessionFormatVersion,
      workspaceDomainVersion: runtime.versions.workspaceDomainVersion,
    },
    baseline: backups.baseline,
    lastManual: backups.lastManual,
    backups: backups.list.slice(0, 50),
    job: jobSnapshot(runtime),
    emergency: runtime.state.lastEmergency
      ? {
          done: true,
          file: runtime.state.lastEmergency.file,
          at: runtime.state.lastEmergency.createdAt,
          triggerSource: runtime.state.lastEmergency.triggerSource || null,
          triggerSourceKnown: !!runtime.state.lastEmergency.triggerSource,
        }
      : null,
    hostFailureDiagnosis: runtime.state.lastPluginFailure || null,
    restore: {
      pendingRestart: runtime.state.pendingRestart === true,
      lastResult: runtime.state.lastRestore || null,
      writeGateEnabled: RESTORE_WRITE_GATE.enabled === true,
    },
    diagnostics: {
      stateSaveError: runtime.stateSaveError || null,
      profileConfirmed: runtime.paths.profileConfirmed === true,
      profileSource: runtime.paths.profileSource || "unconfirmed",
      profileDir: runtime.paths.profileDir || null,
      webServer: runtime.diag.webServer,
      route: runtime.diag.route,
      tapIndex: runtime.diag.tapIndex,
      injections: runtime.diag.injections,
      loader: loaderState,
      writable: !runtime.readOnly,
      readOnlyReason: runtime.readOnlyReason || "",
      configLoadError: runtime.config.__loadError || "",
      bootId: runtime.bootId,
      lastBackupAt: runtime.state.lastBackupAt || null,
    },
  };
}

// ── 路由处理 ───────────────────────────────────────────────────────────────

async function handle(runtime, req, res, subpath) {
  if (typeof subpath !== "string" || subpath.indexOf("/backup") !== 0) return false;
  var inner = subpath.slice("/backup".length);
  try {
    if (inner === "" || inner === "/") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end("dshm-boot-rescue backup " + version + " — API 前缀 /dshm-boot-rescue/backup/api/");
      return true;
    }
    if (inner === "/api/state") {
      if (!methodAllowed(req, res, "GET")) return true;
      json(res, 200, await buildState(runtime));
      return true;
    }
    if (inner === "/api/backups") {
      if (!methodAllowed(req, res, "GET")) return true;
      var snapshot = await buildBackupsSnapshot(runtime);
      json(res, 200, { ok: true, backups: snapshot.list, baseline: snapshot.baseline, lastManual: snapshot.lastManual, writeAllowed: !runtime.readOnly && !runtime.writeBlocked && !!(runtime.coexist && runtime.coexist.writeAllowed === true), coexistence: runtime.coexist || { state: "unknown", writeAllowed: false } });
      return true;
    }
    if (inner === "/api/backup") {
      if (!methodAllowed(req, res, "POST")) return true;
      assertMutationRequest(req);
      var body = await readJsonBody(req, MAX_BODY_BYTES);
      // r17：公开接口只允许手动备份。kind 缺失视为 manual；任何其他 kind（尤其 baseline）
      // 明确拒绝，绝不静默转换成自动任务。
      var requestedKind = body.kind;
      if (requestedKind !== undefined && requestedKind !== null && requestedKind !== "manual") {
        throw util.errorWithCode(
          "BACKUP_KIND_NOT_ALLOWED",
          requestedKind === "baseline"
            ? "自动基线只能由内部调度触发，公开接口不接受 kind=baseline"
            : "公开备份接口只接受 kind=manual（收到：" + String(requestedKind) + "）",
          400
        );
      }
      // 手动备份必须显式确认；前端按钮提交 confirm:true。
      if (body.confirm !== true) throw util.errorWithCode("CONFIRM_REQUIRED", "手动备份必须显式确认（confirm:true）", 400);
      var triggerSource = TRIGGER_SOURCES.USER_MANUAL;
      var jobId = startJob(
        runtime,
        "manual",
        function (progress) {
          return createBackup(runtime, "manual", { onProgress: progress, triggerSource: triggerSource });
        },
        { triggerSource: triggerSource }
      );
      json(res, 202, { ok: true, jobId: jobId, poll: JOB_POLL_NOTE });
      return true;
    }
    if (inner === "/api/emergency") {
      if (!methodAllowed(req, res, "POST")) return true;
      assertMutationRequest(req);
      var emergencyBody = await readJsonBody(req, MAX_BODY_BYTES);
      // 来源只做“正常页/失败页”两值映射，最终写入固定常量，不接受任意客户端字符串。
      var origin = emergencyBody.origin;
      if (origin !== undefined && origin !== null && origin !== "normal" && origin !== "failure-page") {
        throw util.errorWithCode("INVALID_ORIGIN", "紧急备份来源只接受 normal 或 failure-page", 400);
      }
      var emergencySource =
        origin === "failure-page" ? TRIGGER_SOURCES.USER_EMERGENCY_FAILURE_PAGE : TRIGGER_SOURCES.USER_EMERGENCY_NORMAL;
      // 手动紧急备份仍保留前端二次确认；服务端收到请求即视为用户已确认该次点击。
      var started = await triggerEmergencyBackup(runtime, emergencySource);
      json(res, 202, started);
      return true;
    }
    if (inner === "/api/inspect") {
      if (!methodAllowed(req, res, "POST")) return true;
      assertMutationRequest(req);
      var inspectBody = await readJsonBody(req, MAX_BODY_BYTES);
      var inspectResolved = await util.resolveBackupFileInput(runtime.paths, inspectBody.file);
      var inspectPath = inspectResolved.path;
      // 只读任务：共存只读期间仍允许预览；与备份/恢复写任务共用单任务槽。
      var inspectJobId = startJob(
        runtime,
        "inspect",
        function (progress) {
          progress("scanning", 2, "读取备份文件与中央目录（只读预览）");
          return inspectBackup(runtime, inspectPath, {
            onProgress: function (percent, message) {
              progress("scanning", percent, message);
            },
          }).then(function (inspection) {
            // 必须先注册 preview/internal，再把 done/result 暴露给前端；
            // 否则前端拿到 previewId 时服务端可能还不存在该预览。
            cleanupPreviews(runtime);
            runtime.previews[inspection.internal.previewId] = inspection.internal;
            progress("done", 100, "预览已生成（未写入）");
            return { ok: true, previewId: inspection.preview.previewId, preview: inspection.preview };
          });
        },
        { readOnly: true }
      );
      json(res, 202, { ok: true, jobId: inspectJobId, poll: JOB_POLL_NOTE });
      return true;
    }
    if (inner === "/api/restore") {
      if (!methodAllowed(req, res, "POST")) return true;
      assertMutationRequest(req);
      var restoreBody = await readJsonBody(req, MAX_BODY_BYTES);
      // r16 服务端独立执行恢复门槛，不能只依赖前端按钮禁用。
      // 保留总闸门判断，便于将来显式关闭；当前 r16 已开放。
      if (RESTORE_WRITE_GATE.enabled !== true) {
        throw util.errorWithCode("RESTORE_SAFETY_GATE", RESTORE_WRITE_GATE.reason, 503);
      }
      if (runtime.writeBlocked) throw util.errorWithCode("COEXISTENCE_READ_ONLY", runtime.writeBlockedReason || "检测到旧备份插件，恢复写入处于共存只读模式", 423);
      if (restoreBody.confirm !== true) throw util.errorWithCode("CONFIRM_REQUIRED", "恢复必须显式确认（confirm:true）", 400);
      cleanupPreviews(runtime);
      var internal = runtime.previews[restoreBody.previewId];
      if (!internal || !Number.isFinite(internal.createdAt) || Date.now() - internal.createdAt > PREVIEW_TTL_MS) {
        throw util.errorWithCode("PREVIEW_EXPIRED", "预览已过期或不存在，请重新选择备份并预览", 409);
      }
      if (internal.canRestore !== true) throw util.errorWithCode("RESTORE_PREVIEW_INVALID", "预览结果不可恢复，请重新预览", 409);
      if (Array.isArray(internal.conflicts) && internal.conflicts.length > 0) throw util.errorWithCode("RESTORE_PREVIEW_INVALID", "预览存在冲突，不能恢复；请重新预览", 409);
      if (internal.targetFresh !== true) throw util.errorWithCode("TARGET_NOT_FRESH", "预览目标不是全新实例，禁止恢复", 409);
      // r17：exact 或 core-mismatch 才可能有可提交预览；其余 fail closed。
      var previewMode =
        internal.restoreMode === "cross-version" || internal.versionLevel === "core-mismatch"
          ? "cross-version"
          : internal.versionLevel === "exact"
            ? "exact"
            : null;
      if (previewMode === null) {
        throw util.errorWithCode(
          internal.versionLevel === "format-mismatch" ? "BACKUP_FORMAT_INCOMPATIBLE" : "BACKUP_VERSION_UNKNOWN",
          "预览的版本关系不可恢复（格式不兼容或版本未知），请重新预览",
          409
        );
      }
      // 跨版本恢复必须额外显式确认；缺少时不创建任务、不创建 staging、不写目标。
      var crossVersionConfirm = restoreBody.crossVersionConfirm === true;
      if (previewMode === "cross-version" && crossVersionConfirm !== true) {
        throw util.errorWithCode(
          "CROSS_VERSION_CONFIRM_REQUIRED",
          "本次预览属于跨版本恢复：必须针对本次预览阅读风险并显式提交 crossVersionConfirm:true（confirm:true 不能替代）",
          409
        );
      }
      var jobId2 = startJob(runtime, "restore", function (progress) {
        return executeRestore(runtime, internal, { onProgress: progress, crossVersionConfirm: crossVersionConfirm });
      });
      delete runtime.previews[restoreBody.previewId];
      json(res, 202, { ok: true, jobId: jobId2, poll: JOB_POLL_NOTE });
      return true;
    }
    if (inner === "/api/verify") {
      if (!methodAllowed(req, res, "POST")) return true;
      assertMutationRequest(req);
      var verifyBody = await readJsonBody(req, MAX_BODY_BYTES);
      var verifyResolved = await util.resolveBackupFileInput(runtime.paths, verifyBody.file);
      var filePath = verifyResolved.path;
      // 大文件校验不能在 POST 内同步等待（前端 12s AbortController 会把结果变成
      // “请求中止/结果未知”）；改为后台任务，结果经 /api/state 轮询。
      var verifyJobId = startJob(
        runtime,
        "verify",
        function (progress) {
          progress("verifying", 2, "读取备份文件与中央目录（后台任务）");
          return verifyBackupFile(runtime.paths, filePath, {
            onProgress: function (percent, message) {
              progress("verifying", percent, message);
            },
          }).then(async function (verifyResult) {
            var verifySummary = {
              ok: verifyResult.ok === true,
              verified: verifyResult.ok === true,
              sha256: verifyResult.sha256 || null,
              errors: Array.isArray(verifyResult.errors) ? verifyResult.errors : [],
              entries: verifyResult.entries || 0,
              checkedAt: util.nowIso(),
            };
            var stateWarning = null;
            if (verifyResult.ok && typeof verifyResult.sha256 === "string" && !runtime.writeBlocked && !runtime.readOnly) {
              try {
                var verifiedInfo = await stat(filePath);
                runtime.state.verified = runtime.state.verified && typeof runtime.state.verified === "object" ? runtime.state.verified : {};
                runtime.state.verified[filePath] = { sha256: verifyResult.sha256, size: verifiedInfo.size, verifiedAt: util.nowIso(), source: "verify" };
                var savedCache = await saveState(runtime);
                if (!savedCache.ok) stateWarning = "校验结果已得到，但 state.json 保存失败：" + savedCache.error;
              } catch (cacheError) {
                stateWarning = "保存校验状态失败：" + util.errText(cacheError);
                if (runtime.logger) runtime.logger.error(stateWarning);
              }
            }
            progress("done", 100, verifySummary.ok ? "校验通过" : "校验未通过（完整性失败）");
            return { ok: true, verify: verifySummary, stateWarning: stateWarning };
          });
        },
        { readOnly: true }
      );
      json(res, 202, { ok: true, jobId: verifyJobId, poll: JOB_POLL_NOTE });
      return true;
    }
    json(res, 404, { ok: false, error: "未知接口：" + inner, code: "NOT_FOUND" });
    return true;
  } catch (error) {
    try {
      json(res, error.statusCode || 500, { ok: false, error: util.errText(error), code: error.code || "ROUTE_FAILED" });
    } catch (_) {
      // ignore
    }
    return true;
  }
}

// 备份文件解析已统一到 util.resolveBackupFileInput（own/legacy 同一实现）。

function cleanupPreviews(runtime) {
  var now = Date.now();
  var ids = Object.keys(runtime.previews);
  for (var i = 0; i < ids.length; i += 1) {
    var item = runtime.previews[ids[i]];
    if (!item || now - item.createdAt > PREVIEW_TTL_MS) delete runtime.previews[ids[i]];
  }
}

// ── 异常抢备（真实信号触发，单次/节流）────────────────────────────────────

async function triggerEmergencyBackup(runtime, source) {
  try {
    var triggerSource = source || TRIGGER_SOURCES.USER_EMERGENCY_NORMAL;
    if (TRIGGER_SOURCE_VALUES.indexOf(triggerSource) === -1) {
      return { ok: false, started: false, reason: "非法触发来源", triggerSource: null };
    }
    // 自动异常抢备（Host loader 失败）受 config.emergency.enabled、配置损坏、
    // 本次启动去重与冷却时间约束；手动紧急备份是用户显式动作，只受只读/任务互斥约束。
    var automatic = triggerSource === TRIGGER_SOURCES.HOST_LOADER_FAILURE;
    if (automatic && autoWritesPaused(runtime)) {
      return { ok: true, started: false, reason: "配置损坏：自动异常抢备已暂停", triggerSource: triggerSource };
    }
    if (automatic && runtime.config.emergency.enabled === false) {
      return { ok: true, started: false, reason: "自动异常抢备已禁用", triggerSource: triggerSource };
    }
    if (runtime.readOnly) return { ok: true, started: false, reason: runtime.readOnlyReason || "只读状态", triggerSource: triggerSource };
    if (runtime.job && runtime.job.running) return { ok: true, started: false, reason: "已有任务在运行", triggerSource: triggerSource };
    var last = runtime.state.lastEmergency;
    var now = Date.now();
    if (automatic && runtime.state.emergencyBootId === runtime.bootId) {
      return { ok: true, started: false, reason: "本次启动已执行过异常抢备", triggerSource: triggerSource };
    }
    if (automatic && last && last.createdAt) {
      var lastAt = Date.parse(last.createdAt);
      if (isFinite(lastAt) && now - lastAt < runtime.config.emergency.minIntervalMs) {
        return { ok: true, started: false, reason: "距上次异常抢备不足冷却时间", triggerSource: triggerSource };
      }
    }
    runtime.logger.info("触发异常抢备：triggerSource=" + triggerSource);
    var jobId = startJob(runtime, "emergency", function (progress) {
      return createBackup(runtime, "emergency", { onProgress: progress, triggerSource: triggerSource }).then(async function (report) {
        // 只有新紧急备份已生成且校验成功（createBackup 正常 resolve）后才轮换；
        // 轮换只处理 emergency，手动备份永不删除。轮换异常不推翻已成功的备份。
        try {
          await rotateBackups(runtime, "emergency");
        } catch (rotateError) {
          if (runtime.logger) runtime.logger.error("异常抢备轮换失败（新备份仍有效）：" + util.errText(rotateError));
        }
        return report;
      });
    }, { triggerSource: triggerSource });
    return { ok: true, started: true, jobId: jobId, reason: "已开始异常抢备", source: triggerSource, triggerSource: triggerSource };
  } catch (error) {
    if (runtime.logger) runtime.logger.error("异常抢备启动失败：" + util.errText(error));
    return { ok: false, started: false, reason: util.errText(error) };
  }
}

// ── 启动后自动任务：健康基线 + Host 侧插件失败扫描 ────────────────────────

function scheduleStartupTasks(runtime) {
  if (runtime.writeBlocked) {
    runtime.logger.info("共存只读模式：跳过自动健康基线、故障扫描与异常抢备（不写备份目录）");
    return;
  }
  if (autoWritesPaused(runtime)) {
    // 配置损坏时不能把自动任务回退成“默认开启”：基线与自动异常抢备一律暂停。
    runtime.logger.error(
      "配置损坏：跳过自动基线与自动异常抢备（手动备份/手动紧急备份仍可用）：" + String(runtime.config.__loadError || "")
    );
    return;
  }
  // 启动时按当前保留策略清理历史 emergency 备份（只动 emergency，手动备份永不删除）。
  // 老版本默认保留 2 份，升级后这里会立即收敛到最近 1 份 / 总大小上限内。
  rotateBackups(runtime, "emergency").catch(function (error) {
    if (runtime.logger) runtime.logger.error("启动时紧急备份轮换失败（不影响启动）：" + util.errText(error));
  });
  // Host 侧软失败扫描（异常抢备）保留；no-fiber 只记录诊断，不单独触发备份。
  if (!runtime.failureScanTimer) {
    runtime.failureScanTimer = setTimeout(function () {
      detectHostSidePluginFailures(runtime).catch(function (error) {
        if (runtime.logger) runtime.logger.error("启动后插件失败扫描异常：" + util.errText(error));
      });
    }, STARTUP_FAILURE_SCAN_DELAY_MS);
    try {
      if (runtime.failureScanTimer && typeof runtime.failureScanTimer.unref === "function") runtime.failureScanTimer.unref();
    } catch (_) {
      // ignore
    }
  }
  // 自动基线：只有 config.json 明确开启才注册；同一运行时只注册一次。
  if (runtime.config.baseline.enabled !== true) {
    runtime.logger.info("自动基线备份默认关闭（config.json 未明确设置 baseline.enabled=true）：不注册基线调度");
    return;
  }
  if (runtime.baselineTimer) return;
  runtime.baselineTimer = setTimeout(function () {
    runBaselineTask(runtime).catch(function (error) {
      if (runtime.logger) runtime.logger.error("启动后基线任务失败：" + util.errText(error));
    });
  }, Math.max(0, runtime.config.baseline.delayMs));
  try {
    if (runtime.baselineTimer && typeof runtime.baselineTimer.unref === "function") runtime.baselineTimer.unref();
  } catch (_) {
    // ignore
  }
}

async function findLatestBaselineOnDisk(runtime) {
  try {
    var entries = await util.listBackupEntries(runtime.paths.backupDir);
    var best = null;
    for (var i = 0; i < entries.length; i += 1) {
      if (entries[i].kind !== "baseline") continue;
      if (!best || String(entries[i].mtime) > String(best.mtime)) best = entries[i];
    }
    return best;
  } catch (error) {
    if (runtime.logger) runtime.logger.error("只读检查备份目录失败（无法核对基线间隔）：" + util.errText(error));
    return null;
  }
}

/**
 * 基线间隔判定：不只看 state.json。
 * · state.lastBaseline 与磁盘上最新 baseline 取较新者；
 * · state 缺失/损坏/字段不可解析时退回磁盘记录；两者都没有才允许生成；
 * · 记录不一致时按“更近的一次”跳过（安全行为），并记录原因。
 */
async function baselineIntervalDecision(runtime, intervalMs) {
  var reasons = [];
  var stateRecord = runtime.state.lastBaseline;
  var stateAt = NaN;
  if (stateRecord && stateRecord.createdAt) {
    stateAt = Date.parse(stateRecord.createdAt);
    if (!isFinite(stateAt)) reasons.push("state.lastBaseline.createdAt 无法解析");
  } else {
    reasons.push("state 缺少 lastBaseline");
  }
  var diskRecord = await findLatestBaselineOnDisk(runtime);
  var diskAt = diskRecord && diskRecord.mtime ? Date.parse(diskRecord.mtime) : NaN;
  if (!diskRecord) reasons.push("备份目录没有 baseline 文件");
  var candidates = [];
  if (isFinite(stateAt)) candidates.push({ at: stateAt, source: "state.lastBaseline" });
  if (isFinite(diskAt)) candidates.push({ at: diskAt, source: diskRecord.file });
  if (candidates.length === 0) return { skip: false, reasons: reasons, lastAt: null, lastSource: null };
  var newest = candidates[0];
  for (var i = 1; i < candidates.length; i += 1) {
    if (candidates[i].at > newest.at) newest = candidates[i];
  }
  if (isFinite(stateAt) && isFinite(diskAt) && Math.abs(stateAt - diskAt) > 60 * 1000) {
    reasons.push("state 与磁盘 baseline 时间不一致（按较近的一次判断）");
  }
  return { skip: Date.now() - newest.at < intervalMs, reasons: reasons, lastAt: newest.at, lastSource: newest.source };
}

async function runBaselineTask(runtime) {
  if (autoWritesPaused(runtime)) {
    runtime.logger.error("配置损坏：跳过自动基线备份（手动备份仍可用）");
    return;
  }
  if (runtime.readOnly) return;
  if (runtime.config.baseline.enabled !== true) {
    runtime.logger.info("自动基线备份未开启（config.baseline.enabled 不是明确的 true）：跳过");
    return;
  }
  if (runtime.job && runtime.job.running) {
    if (runtime.baselineRetryTimer) return;
    // 生产默认 60s；测试可注入更小的重试间隔，避免真实等待。
    var retryDelay = Number(runtime.baselineBusyRetryMs);
    if (!isFinite(retryDelay) || retryDelay < 0) retryDelay = 60000;
    runtime.baselineRetryTimer = setTimeout(function () {
      runtime.baselineRetryTimer = null;
      runBaselineTask(runtime).catch(function () {
        return undefined;
      });
    }, retryDelay);
    try {
      if (runtime.baselineRetryTimer && typeof runtime.baselineRetryTimer.unref === "function") runtime.baselineRetryTimer.unref();
    } catch (_) {
      // ignore
    }
    runtime.logger.info("自动基线延后：已有任务在运行（重试不会生成重复基线）");
    return;
  }
  var intervalMs = runtime.config.baseline.minIntervalMs;
  var decision = await baselineIntervalDecision(runtime, intervalMs);
  if (decision.skip) {
    runtime.logger.info(
      "跳过自动基线备份：距上次基线不足 " +
        Math.round(intervalMs / 3600000) +
        " 小时（依据=" +
        String(decision.lastSource || "unknown") +
        (decision.reasons.length ? "；" + decision.reasons.join("；") : "") +
        "）"
    );
    return;
  }
  runtime.logger.info(
    "开始健康基线备份（启动后自动，延迟 " +
      Math.round(runtime.config.baseline.delayMs / 1000) +
      "s，triggerSource=" +
      TRIGGER_SOURCES.STARTUP_BASELINE +
      "）"
  );
  startJob(runtime, "baseline", function (progress) {
    return createBackup(runtime, "baseline", { onProgress: progress, triggerSource: TRIGGER_SOURCES.STARTUP_BASELINE }).then(async function (report) {
      // 自动基线关闭后不得执行基线轮换（防御：调度开启期间被关闭的边界）。
      if (runtime.config.baseline.enabled !== true) return report;
      try {
        await rotateBackups(runtime, "baseline");
      } catch (rotateError) {
        if (runtime.logger) runtime.logger.error("基线轮换失败（新基线仍有效）：" + util.errText(rotateError));
      }
      return report;
    });
  }, { triggerSource: TRIGGER_SOURCES.STARTUP_BASELINE });
}

/**
 * Host 侧软失败检测：loader.await() 之后读取 loader.entries()：
 *   · entry.fiber.state === 3（FAILED）→ 明确失败，可作为自动异常抢备的唯一触发依据；
 *   · entry.fiber 不存在且 entry.disabled !== true → 只记录诊断（no-fiber），不再单独触发
 *     自动抢备，避免把“尚未挂载/正常空载”误判成失败；
 *   · 同时存在 state=3 与 no-fiber 时，只依据 state=3 条目触发，并在结果中列出具体条目。
 * 只用于触发一次异常抢备/诊断，不修改任何插件状态。
 */
/**
 * 纯扫描：使用与 coexistence 共用的严格 materializer，接受 Array 或同步 iterable generator。
 * 条目/materialize/字段读取任一异常都返回 ok:false，不静默返回 suspects=[]。
 * 不写状态、不触发备份；副作用只在 detectHostSidePluginFailures() 内发生。
 */
/**
 * 遥测/分析类插件失败只做诊断，不触发全量紧急抢备：它们不影响启动、会话与工作区数据。
 * 例：id=otel / session-telemetry-otel，name=@deepseek-ai/dsh-otel。
 */
export function isNonCriticalTelemetryFailure(entry) {
  var id = entry && entry.id ? String(entry.id) : "";
  var name = entry && entry.name ? String(entry.name) : "";
  var pattern = /(?:^|[^a-z0-9])(otel|telemetry|analytics)(?:[^a-z0-9]|$)/i;
  return pattern.test(id) || pattern.test(name);
}

export function scanHostLoaderEntries(loader) {
  if (!loader || typeof loader.entries !== "function") return { ok: false, reason: "loader 不可用" };
  const materialized = materializeLoaderEntries(loader);
  if (!materialized.ok) return { ok: false, reason: "loader.entries() 结构非法：" + materialized.error };
  const entries = materialized.entries;
  const suspects = [];
  const failedEntries = [];
  const nonCriticalFailedEntries = [];
  const noFiberEntries = [];
  try {
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const options = entry.options;
      if (options.group) continue;
      if (entry.disabled === true) continue;
      const fiberState = entry.fiber && typeof entry.fiber.state === "number" ? entry.fiber.state : null;
      const failed = fiberState === 3;
      const missingFiber = entry.fiber === undefined || entry.fiber === null;
      if (!failed && !missingFiber) continue;
      const suspect = {
        id: options.id || entry.id || "",
        name: options.name || "",
        state: fiberState === null ? "no-fiber" : String(fiberState),
        failed: failed === true,
        noFiber: missingFiber === true,
      };
      suspects.push(suspect);
      // 触发依据只认会影响启动/数据的明确失败（fiber.state===3）；no-fiber 与遥测类失败只记录诊断。
      if (failed) {
        if (isNonCriticalTelemetryFailure(suspect)) nonCriticalFailedEntries.push(suspect);
        else failedEntries.push(suspect);
      }
      if (missingFiber) noFiberEntries.push(suspect);
    }
  } catch (error) {
    return { ok: false, reason: "Host loader entry 字段读取失败：" + util.errText(error) };
  }
  return {
    ok: true,
    suspects: suspects,
    failedEntries: failedEntries,
    nonCriticalFailedEntries: nonCriticalFailedEntries,
    noFiberEntries: noFiberEntries,
    failedCount: failedEntries.length,
    nonCriticalFailedCount: nonCriticalFailedEntries.length,
    noFiberCount: noFiberEntries.length,
  };
}

async function detectHostSidePluginFailures(runtime) {
  try {
    var loader = runtime.ctx && typeof runtime.ctx.get === "function" ? runtime.ctx.get("loader") : null;
    if (!loader || typeof loader.entries !== "function") {
      runtime.diag.loader = "unavailable";
      return { ok: false, reason: "loader 不可用" };
    }
    runtime.diag.loader = "ok";
    try {
      if (typeof loader.await === "function") await loader.await();
    } catch (_) {
      // loader.await 失败不阻断：继续按当前快照探测
    }
    var scanned = scanHostLoaderEntries(loader);
    if (!scanned.ok) {
      runtime.diag.loader = "error: " + scanned.reason;
      return { ok: false, reason: scanned.reason };
    }
    var suspects = scanned.suspects;
    var failedEntries = Array.isArray(scanned.failedEntries) ? scanned.failedEntries : [];
    var nonCriticalFailedEntries = Array.isArray(scanned.nonCriticalFailedEntries) ? scanned.nonCriticalFailedEntries : [];
    var noFiberEntries = Array.isArray(scanned.noFiberEntries) ? scanned.noFiberEntries : [];
    if (suspects.length > 0) {
      runtime.logger.error("Host 侧插件诊断：" + JSON.stringify(suspects.slice(0, 10)));
    }
    if (failedEntries.length > 0) {
      // 明确且非遥测的失败（fiber.state=3）：记录具体条目后触发一次异常抢备。
      runtime.state.lastPluginFailure = {
        at: util.nowIso(),
        decision: "triggered",
        reason: "存在影响启动/数据的 fiber.state=3 明确失败条目",
        triggerSource: TRIGGER_SOURCES.HOST_LOADER_FAILURE,
        suspects: suspects.slice(0, 30),
        failedEntries: failedEntries.slice(0, 30),
        nonCriticalFailedEntries: nonCriticalFailedEntries.slice(0, 30),
        noFiberEntries: noFiberEntries.slice(0, 30),
        failedCount: failedEntries.length,
        nonCriticalFailedCount: nonCriticalFailedEntries.length,
        noFiberCount: noFiberEntries.length,
        emergency: null,
      };
      var triggerResult = await triggerEmergencyBackup(runtime, TRIGGER_SOURCES.HOST_LOADER_FAILURE);
      runtime.state.lastPluginFailure.emergency = {
        started: !!(triggerResult && triggerResult.started === true),
        jobId: (triggerResult && triggerResult.jobId) || null,
        reason: (triggerResult && triggerResult.reason) || "",
        at: util.nowIso(),
      };
      await saveState(runtime);
      return {
        ok: true,
        suspects: suspects,
        failedEntries: failedEntries,
        nonCriticalFailedEntries: nonCriticalFailedEntries,
        noFiberEntries: noFiberEntries,
        decision: "triggered",
        triggerSource: TRIGGER_SOURCES.HOST_LOADER_FAILURE,
        emergency: runtime.state.lastPluginFailure.emergency,
      };
    }
    if (nonCriticalFailedEntries.length > 0 || noFiberEntries.length > 0) {
      // 遥测/非关键插件失败与 no-fiber 只记录诊断，不单独触发自动异常抢备。
      var reason = nonCriticalFailedEntries.length > 0
        ? "只有遥测/非关键插件失败" + (noFiberEntries.length > 0 ? "与 no-fiber 条目" : "") + "：不触发自动异常抢备"
        : "只有 no-fiber 条目：不触发自动异常抢备";
      runtime.state.lastPluginFailure = {
        at: util.nowIso(),
        decision: "diagnostic-only",
        reason: reason,
        triggerSource: null,
        suspects: suspects.slice(0, 30),
        failedEntries: [],
        nonCriticalFailedEntries: nonCriticalFailedEntries.slice(0, 30),
        noFiberEntries: noFiberEntries.slice(0, 30),
        failedCount: 0,
        nonCriticalFailedCount: nonCriticalFailedEntries.length,
        noFiberCount: noFiberEntries.length,
        emergency: null,
      };
      await saveState(runtime);
      return {
        ok: true,
        suspects: suspects,
        failedEntries: [],
        nonCriticalFailedEntries: nonCriticalFailedEntries,
        noFiberEntries: noFiberEntries,
        decision: "diagnostic-only",
        triggerSource: null,
      };
    }
    return { ok: true, suspects: suspects, failedEntries: failedEntries, nonCriticalFailedEntries: nonCriticalFailedEntries, noFiberEntries: noFiberEntries, decision: "none", triggerSource: null };
  } catch (error) {
    runtime.diag.loader = "error: " + util.errText(error);
    return { ok: false, reason: util.errText(error) };
  }
}

// ── 合并版工厂 ───────────────────────────────────────────────────────────

export function createBackupService(ctx, options) {
  var runtime = createRuntime(ctx, options || {});
  // 注意：pendingRestart 清理推迟到 applyCoexistence() 判定完成之后（受同一写入门禁）。
  runtime.pendingRestartCleanupPending = runtime.state.pendingRestart === true;
  function startSchedulers() {
    if (runtime.started) return;
    if (runtime.writeBlocked || runtime.readOnly) return;
    if (!runtime.coexist || runtime.coexist.writeAllowed !== true) return;
    runtime.started = true;
    scheduleStartupTasks(runtime);
  }
  function applyCoexistence(coexist) {
    var next = coexist && typeof coexist === "object" ? coexist : { state: "unknown", writeAllowed: false, reason: "共存状态未确认（fail closed）" };
    runtime.coexist = next;
    // 实际 profile 无法确认（或插件路径与 DSH_PROFILE_DIR 冲突）时，即使共存 absent
    // 也不开放写入：避免救援/备份/共存检测指向不同实例。
    if (runtime.paths.profileConfirmed !== true) {
      runtime.writeBlocked = true;
      runtime.writeBlockedReason =
        "无法确认实际 profile（" + String(runtime.paths.profileSource || "unconfirmed") + "），备份/恢复写入保持关闭（fail closed）";
      return { writeAllowed: false, started: false, reason: runtime.writeBlockedReason };
    }
    if (next.writeAllowed !== true) {
      runtime.writeBlocked = true;
      runtime.writeBlockedReason = next.reason || "共存只读模式";
      return { writeAllowed: false, started: false, reason: runtime.writeBlockedReason };
    }
    runtime.writeBlocked = false;
    runtime.writeBlockedReason = "";
    if (runtime.pendingRestartCleanupPending) {
      runtime.pendingRestartCleanupPending = false;
      runtime.logger.info("共存判定已明确 absent：处理上次恢复后的冷重启标记");
      runtime.state.pendingRestart = false;
      runtime.state.lastRestore = runtime.state.lastRestore || null;
      saveState(runtime).catch(function () { return undefined; });
    }
    startSchedulers();
    return { writeAllowed: true, started: runtime.started, reason: "" };
  }
  return {
    runtime: runtime,
    buildState: function () { return buildState(runtime); },
    handle: function (req, res, subpath) { return handle(runtime, req, res, subpath); },
    applyCoexistence: applyCoexistence,
    startSchedulers: startSchedulers,
  };
}
