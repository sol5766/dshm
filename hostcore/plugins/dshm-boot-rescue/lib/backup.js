// dshm-backup 备份引擎（backup）
//
// 职责：把 DSHM 的“会话日志 + 工作区注册表 + 工作区产出文件 + 附件 + 插件清单”
// 打成单个 ZIP，写完后重新读取校验，只有验证通过才发布为正式备份文件。
//
// 一致性策略：
//   · 会话日志是 append+fsync、多 zstd 帧拼接；按 core 的 readStableSnapshot 思路
//     stat→read→stat 比对 identity（dev/ino/size/mtimeNs/ctimeNs），变化重试一次，
//     仍变化则截取“第一次 stat 的 size 前缀”，并在 manifest 标记 stable=false；
//   · 逐帧解压校验 checksum；末尾不完整帧会标记 torn，仍按“不完整”记录，不静默丢弃；
//   · 所有 payload 先复制到 staging 并重新计算 SHA-256，再用 staging 打包，
//     避免“hash 一份、打包另一份”的竞态；
//   · 写入临时文件 → 重新读取并逐文件 SHA-256 校验 → 原子 rename → 写 .sha256 旁文件。


import { readdir, stat, readFile, rename } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import * as fmt from "./format.js";
import * as util from "./util.js";
import { writeZip, listZip, hashZipEntries, readZipEntry, ZIP_LIMIT } from "./zip.js";

export const BACKUP_SKIP_DIR_NAMES = util.DEFAULT_SKIP_DIR_NAMES;

function emptyProgress() {}

function normalizeProgress(onProgress) {
  return typeof onProgress === "function" ? onProgress : emptyProgress;
}

/**
 * 容量口径（全部为“≤ 允许、> 拒绝”，与各写入器/校验器一致）：
 *   maxPayloadBytes        manifest.contents 中会话+附件+工作区文件的明文 size 之和
 *   maxZipPlainBytes      ZIP 全部条目的解压后 size 之和（含 manifest/registry/plugins）
 *   maxArchiveBytes       最终 ZIP 文件字节数
 *   maxSingleEntryBytes   单个条目解压后 size
 *   maxEntries            ZIP 条目数
 *   maxManifestBytes      manifest.json 单条目读取/复验上限
 * 可选注入只允许“收紧”，绝不能高于生产硬上限（测试用小值，不生成 4 GiB 文件）。
 */
function normalizeBackupLimits(options) {
  var source = options && typeof options === "object" ? options : {};
  function pick(key, hardCap) {
    var value = source[key];
    if (value === undefined) return hardCap;
    if (!Number.isSafeInteger(value) || value <= 0) throw util.errorWithCode("BACKUP_LIMIT_INVALID", "容量上限注入值非法：" + key, 500);
    return Math.min(value, hardCap);
  }
  return {
    maxPayloadBytes: pick("maxPayloadBytes", fmt.MAX_BACKUP_BYTES),
    maxZipPlainBytes: pick("maxZipPlainBytes", fmt.MAX_BACKUP_BYTES),
    maxArchiveBytes: pick("maxArchiveBytes", ZIP_LIMIT.maxTotalBytes),
    maxSingleEntryBytes: pick("maxSingleEntryBytes", ZIP_LIMIT.maxSingleEntryBytes),
    maxEntries: pick("maxEntries", fmt.MAX_ZIP_ENTRIES),
    maxManifestBytes: pick("maxManifestBytes", fmt.MAX_MANIFEST_BYTES),
  };
}

function topContributors(list) {
  if (!Array.isArray(list) || list.length === 0) return "";
  var sample = list.slice(0, 3).map(function (item) {
    return item.label + "=" + item.size + "B";
  });
  return "；主要占用：" + sample.join("，");
}

function capacityError(code, category, actual, limit, list, statusCode) {
  var message =
    "备份容量超限（" + category + "）：实际 " + actual + " 字节，上限 " + limit + " 字节" +
    topContributors(list) +
    "。备份未发布；不会自动删除用户文件，请先清理后重试。";
  var error = util.errorWithCode(code, message, statusCode || 413);
  error.capacity = { category: category, actual: actual, limit: limit };
  return error;
}

function checkPayloadCapacity(bytes, limits, category, largest) {
  if (bytes > limits.maxPayloadBytes) throw capacityError("BACKUP_TOO_LARGE", category, bytes, limits.maxPayloadBytes, largest, 413);
}

function checkZipPlainCapacity(bytes, limits, category) {
  if (bytes > limits.maxZipPlainBytes) throw capacityError("BACKUP_TOO_LARGE", category + "（ZIP 全部条目明文）", bytes, limits.maxZipPlainBytes, [], 413);
}

function checkSingleEntryCapacity(size, label, limits) {
  if (size > limits.maxSingleEntryBytes) {
    throw capacityError("ZIP_LIMIT", "单条目 " + label, size, limits.maxSingleEntryBytes, [], 413);
  }
}

function checkEntryCountCapacity(count, limits) {
  if (count > limits.maxEntries) {
    throw capacityError("ZIP_LIMIT", "ZIP 条目数", count, limits.maxEntries, [], 413);
  }
}

function noteLargest(list, label, size) {
  if (!Array.isArray(list) || typeof size !== "number" || !isFinite(size)) return;
  list.push({ label: String(label), size: size });
  list.sort(function (a, b) {
    return b.size - a.size;
  });
  if (list.length > 8) list.length = 8;
}

function compressionForName(name) {
  if (/\.(json|jsonl|md|txt|yml|yaml|log|csv|tsv|xml|js|mjs|cjs|css|html)$/i.test(name)) return "deflate";
  return "store";
}

/**
 * 扫描 DSH_HOME/sessions，返回会话工件列表（只读，不加载正文）。
 * 结果项：
 *   { id, sessionDir, filePath, compression, projectDir }
 * 无法识别/不支持的工件进入 warnings。
 */
export async function scanSessionArtifacts(paths, options) {
  var settings = options || {};
  var tolerateErrors = settings.tolerateErrors === true;
  var warnings = [];
  var strictErrors = [];
  var artifacts = [];
  var projectNames = null;
  try {
    projectNames = await readdir(paths.sessionsDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return { artifacts: artifacts, warnings: ["sessions 目录不存在"], known: true, absent: true, strictErrors: strictErrors };
    }
    var readFailure = "sessions 目录读取失败：" + util.errText(error);
    if (tolerateErrors) {
      return { artifacts: artifacts, warnings: warnings.concat([readFailure]), known: false, absent: false, strictErrors: [readFailure] };
    }
    throw error;
  }
  projectNames.sort(function (a, b) {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  for (var i = 0; i < projectNames.length; i += 1) {
    var project = projectNames[i];
    if (!project.isDirectory()) continue;
    var projectDir = join(paths.sessionsDir, project.name);
    var sessionNames = null;
    try {
      sessionNames = await readdir(projectDir, { withFileTypes: true });
    } catch (error) {
      var projectError = "会话项目目录读取失败：" + project.name + "：" + util.errText(error);
      warnings.push(projectError + "（已跳过）");
      strictErrors.push(projectError);
      continue;
    }
    sessionNames.sort(function (a, b) {
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    for (var j = 0; j < sessionNames.length; j += 1) {
      var sessionEntry = sessionNames[j];
      if (!sessionEntry.isDirectory()) continue;
      var sessionDir = join(projectDir, sessionEntry.name);
      var decodedId = fmt.decodeSegment(sessionEntry.name);
      if (decodedId === null) {
        var nameError = "无法解析会话目录名：" + project.name + "/" + sessionEntry.name;
        warnings.push(nameError + "（已跳过）");
        strictErrors.push(nameError);
        continue;
      }
      var fileNames = null;
      try {
        fileNames = await readdir(sessionDir);
      } catch (error) {
        var sessionError = "会话目录读取失败：" + sessionEntry.name + "：" + util.errText(error);
        warnings.push(sessionError + "（已跳过）");
        strictErrors.push(sessionError);
        continue;
      }
      var zstdName = null;
      var plainName = null;
      var unsupported = [];
      for (var k = 0; k < fileNames.length; k += 1) {
        var fileName = fileNames[k];
        var m = /^session\.v(\d+)\.jsonl(\.zstd)?$/.exec(fileName);
        if (!m) continue;
        if (m[1] !== String(fmt.SESSION_FORMAT_VERSION)) {
          unsupported.push(fileName);
          continue;
        }
        if (m[2] === ".zstd") zstdName = fileName;
        else plainName = fileName;
      }
      if (unsupported.length > 0) {
        var unsupportedError = "发现非 v" + fmt.SESSION_FORMAT_VERSION + " 会话工件：" + sessionEntry.name + " -> " + unsupported.join(",");
        warnings.push(unsupportedError + "（首版不迁移，已跳过）");
        strictErrors.push(unsupportedError);
      }
      var chosen = zstdName || plainName;
      if (!chosen) {
        var missingError = "会话目录内没有可识别的 v" + fmt.SESSION_FORMAT_VERSION + " 日志文件：" + sessionEntry.name;
        warnings.push(missingError + "（已跳过）");
        strictErrors.push(missingError);
        continue;
      }
      artifacts.push({
        id: decodedId,
        sessionDir: sessionDir,
        filePath: join(sessionDir, chosen),
        compression: zstdName ? "zstd" : "none",
        projectDir: project.name,
        projectPath: projectDir,
      });
    }
  }
  return { artifacts: artifacts, warnings: warnings, known: true, absent: false, strictErrors: strictErrors };
}

async function countStoredSessions(paths) {
  var scan = await scanSessionArtifacts(paths);
  return { count: scan.artifacts.length, warnings: scan.warnings };
}

/**
 * 生成一次备份。runtime 由 index.js 提供：
 *   { paths, versions, config, logger, onProgress }
 * 返回报告对象；失败抛错（错误带 code），并清理本次 staging。
 */
export async function createBackup(runtime, kind, options) {
  try {
    return await createBackupInner(runtime, kind, options);
  } catch (error) {
    await cleanupAllStaging(runtime.paths.stagingRoot).catch(function () {
      return undefined;
    });
    throw error;
  }
}

async function createBackupInner(runtime, kind, options) {
  var settings = options || {};
  // 触发来源由服务端调用链显式传入（只用于审计记录，不参与任何安全判定）。
  var triggerSource = typeof settings.triggerSource === "string" && settings.triggerSource.length > 0 ? settings.triggerSource : null;
  var progress = normalizeProgress(settings.onProgress || runtime.onProgress);
  var paths = runtime.paths;
  var logger = runtime.logger;
  var config = runtime.config || {};
  var startedAt = Date.now();
  var jobId = "backup-" + util.randomSuffix();
  var stageRoot = join(paths.stagingRoot, jobId);
  var payloadRoot = join(stageRoot, "payload");
  var warnings = [];
  var exclusions = defaultExclusions();
  var totals = { sessions: 0, workspaces: 0, workspaceFiles: 0, attachments: 0, bytes: 0 };
  var manifestSessions = [];
  var manifestWorkspaceFiles = [];
  var manifestAttachments = [];
  var payloadEntries = [];
  var limits = normalizeBackupLimits(settings.limits);
  var largest = { sessions: [], attachments: [], workspaceFiles: [] };

  progress("scanning", 2, "检查磁盘空间与目录");
  await util.ensureDir(paths.stagingRoot);
  await cleanupOldStaging(paths.stagingRoot);
  var freeBytes = await util.statfsFreeBytes(paths.backupDir);
  var minFree = typeof config.minFreeBytes === "number" ? config.minFreeBytes : 64 * 1024 * 1024;
  if (freeBytes !== null && freeBytes < minFree) {
    throw util.errorWithCode("DISK_FULL", "备份目录剩余空间不足（" + fmt.formatBytes(freeBytes) + " < " + fmt.formatBytes(minFree) + "）：" + paths.backupDir, 507);
  }
  await util.ensureDir(paths.backupDir);
  await util.ensureDir(payloadRoot);

  // 1) 会话扫描
  progress("scanning", 5, "扫描会话记录");
  var sessionScan = await scanSessionArtifacts(paths);
  warnings = warnings.concat(sessionScan.warnings);
  var sessionArtifacts = sessionScan.artifacts;
  if (sessionArtifacts.length > fmt.MAX_BACKUP_FILES) {
    throw util.errorWithCode("BACKUP_TOO_MANY_SESSIONS", "会话数量超过上限（" + fmt.MAX_BACKUP_FILES + "）", 413);
  }
  var sessionPlan = [];
  for (var si = 0; si < sessionArtifacts.length; si += 1) {
    var artifact = sessionArtifacts[si];
    var planItem = null;
    try {
      var snapshot = await util.readStableFile(artifact.filePath, { retries: 1 });
      // 第一阶段只保留元数据和整文件 SHA；不把 bytes 放进 sessionPlan。
      var sourceSha = util.sha256Buffer(snapshot.bytes);
      var inspection = await util.inspectSessionBytesAsync(snapshot.bytes, artifact.compression);
      var header = inspection.header;
      var reason = null;
      if (!snapshot.stable) reason = "备份时文件仍在写入（已截取稳定前缀）";
      if (inspection.torn) reason = (reason ? reason + "；" : "") + "日志末尾存在未完成 zstd 帧";
      if (!header) reason = (reason ? reason + "；" : "") + "header 校验失败：" + inspection.errors.join(",");
      if (header && header.id !== artifact.id) reason = (reason ? reason + "；" : "") + "目录名与 header id 不一致（目录=" + artifact.id + "，header=" + header.id + "）";
      if (header && !header.cwd) reason = (reason ? reason + "；" : "") + "header 缺少 cwd，无法确定工作区";
      planItem = {
        id: header && header.id === artifact.id ? header.id : artifact.id,
        header: header,
        cwd: header && header.cwd ? header.cwd : null,
        createdAt: header && typeof header.createdAt === "number" ? header.createdAt : null,
        sourceSize: snapshot.bytes.length,
        sourceSha: sourceSha,
        sourceStable: snapshot.stable === true,
        compression: artifact.compression,
        complete: inspection.complete && snapshot.stable && !!header && header.id === artifact.id && !!header.cwd,
        reason: reason,
        sourceFile: artifact.filePath,
        frameCount: inspection.frameCount,
        eventCount: inspection.eventCount,
        torn: inspection.torn,
        stable: snapshot.stable,
      };
    } catch (error) {
      warnings.push("会话读取失败（不进入可恢复区段）：" + artifact.id + "：" + util.errText(error));
      continue;
    }
    sessionPlan.push(planItem);
    // 两阶段方案不保留会话 Buffer；释放本轮局部引用，避免最后一个会话滞留。
    snapshot = null;
    inspection = null;
    header = null;
  }

  // 会话容量预检：在复制/打包/写后复验之前完成，不把超限拖到 90% 阶段。
  var plannedSessionBytes = 0;
  for (var pc = 0; pc < sessionPlan.length; pc += 1) {
    plannedSessionBytes += sessionPlan[pc].sourceSize;
    noteLargest(largest.sessions, sessionPlan[pc].id, sessionPlan[pc].sourceSize);
    checkSingleEntryCapacity(sessionPlan[pc].sourceSize, "会话 " + sessionPlan[pc].id, limits);
  }
  checkPayloadCapacity(plannedSessionBytes, limits, "会话明文", largest.sessions);
  checkEntryCountCapacity(sessionPlan.length + 3, limits);

  // 2) 会话写入 staging
  progress("staging", 20, "复制会话快照");
  for (var sj = 0; sj < sessionPlan.length; sj += 1) {
    var item = sessionPlan[sj];
    var entry = fmt.sessionZipEntry(item.id, item.compression);
    var stagedPath = join(payloadRoot, entry);
    // 第二阶段：逐会话重新读取，必须与第一阶段的大小/完整 SHA-256 一致。
    // 容量预检已经在上面完成；不会把“复制”提前到容量检查之前。
    var second = await util.readStableFile(item.sourceFile, { retries: 1 });
    if (second.stable !== true) {
      throw util.errorWithCode(
        "SESSION_CHANGED_DURING_BACKUP",
        "会话在预检与 staging 之间变得不稳定，拒绝生成混合备份：" + item.id,
        409
      );
    }
    var secondSha = util.sha256Buffer(second.bytes);
    if (second.bytes.length !== item.sourceSize || secondSha !== item.sourceSha) {
      throw util.errorWithCode(
        "SESSION_CHANGED_DURING_BACKUP",
        "会话在预检与 staging 之间发生变化（size/sha256 不一致），拒绝生成混合备份：" + item.id,
        409
      );
    }
    await util.writeFileAtomic(stagedPath, second.bytes, { mode: 0o600 });
    second = null;
    var stagedSha = await util.sha256File(stagedPath);
    var stagedSize = (await stat(stagedPath)).size;
    if (stagedSize !== item.sourceSize || stagedSha !== item.sourceSha) {
      throw util.errorWithCode(
        "SESSION_CHANGED_DURING_BACKUP",
        "staging 会话大小/SHA-256 与预检不一致，拒绝发布：" + item.id,
        409
      );
    }
    item.entry = entry;
    item.size = stagedSize;
    item.sha256 = stagedSha;
    totals.sessions += 1;
    totals.bytes += stagedSize;
    manifestSessions.push({
      id: item.id,
      cwd: item.cwd,
      createdAt: item.createdAt,
      file: entry,
      size: stagedSize,
      sha256: stagedSha,
      complete: item.complete,
      incompleteReason: item.complete ? "" : item.reason || "备份时无法确认一致性",
      stable: item.stable,
      torn: item.torn,
      frames: item.frameCount,
      events: item.eventCount,
    });
    payloadEntries.push({ name: entry, source: { type: "file", path: stagedPath }, compress: "store" });
    progress("staging", 20 + Math.round(((sj + 1) / Math.max(1, sessionPlan.length)) * 15), "复制会话快照 " + (sj + 1) + "/" + sessionPlan.length);
  }

  // 3) 工作区注册表
  progress("staging", 36, "读取工作区注册表");
  var registryRead = await util.readWorkspaceRegistry(paths.workspaceRegistryPath);
  var manifestWorkspaces = [];
  var registryEntry = null;
  var registrySha = null;
  if (registryRead.errors.length > 0) warnings = warnings.concat(registryRead.errors.map(function (item) { return "workspace.json：" + item; }));
  if (registryRead.exists) {
    registrySha = registryRead.sha256;
    registryEntry = fmt.WORKSPACE_REGISTRY_ENTRY;
    var registryPath = join(payloadRoot, registryEntry);
    await util.writeFileAtomic(registryPath, registryRead.text, { mode: 0o600 });
    payloadEntries.push({ name: registryEntry, source: { type: "file", path: registryPath }, compress: "deflate" });
    var registry = registryRead.registry;
    if (registry && fmt.isObject(registry.tables) && fmt.isObject(registry.tables.workspaces)) {
      var table = registry.tables.workspaces;
      var environments = fmt.isObject(registry.tables.environments) ? registry.tables.environments : null;
      for (var wsId in table) {
        if (!Object.prototype.hasOwnProperty.call(table, wsId)) continue;
        var record = table[wsId];
        var workspacePath = fmt.workspacePathOfRecord(record, environments);
        if (!fmt.isAbsolutePosixPath(workspacePath)) continue;
        manifestWorkspaces.push({
          path: workspacePath,
          title: typeof record.title === "string" ? record.title : workspacePath.split("/").pop(),
          sessionIds: Array.isArray(record.sessionIds) ? record.sessionIds.filter(function (sid) { return typeof sid === "string"; }) : [],
          createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
          updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
        });
      }
      totals.workspaces = manifestWorkspaces.length;
    }
  } else {
    warnings.push("未找到 workspace.json：恢复时将由启动引导按会话 header 重建工作区（会丢失标题/顺序/归档/置顶）");
    manifestWorkspaces = deriveWorkspacesFromSessions(sessionPlan);
    totals.workspaces = manifestWorkspaces.length;
  }
  if (registryRead.exists && registryRead.errors.length > 0) {
    // 注册表结构损坏：仍保留原始文件供人工查看，但工作区列表从会话 header 推导
    manifestWorkspaces = manifestWorkspaces.length > 0 ? manifestWorkspaces : deriveWorkspacesFromSessions(sessionPlan);
  }

  // 4) 附件
  progress("staging", 42, "扫描附件");
  var attachmentScan = await util.scanAttachmentFiles(paths.attachmentsDir);
  warnings = warnings.concat(attachmentScan.warnings);
  checkEntryCountCapacity(sessionPlan.length + attachmentScan.files.length + 3, limits);
  for (var ai = 0; ai < attachmentScan.files.length; ai += 1) {
    var att = attachmentScan.files[ai];
    noteLargest(largest.attachments, att.entry, att.size);
    checkSingleEntryCapacity(att.size, "附件 " + att.entry, limits);
    checkPayloadCapacity(totals.bytes + att.size, limits, "会话+附件明文", largest.sessions.concat(largest.attachments));
    var attStaged = join(payloadRoot, att.entry);
    await util.copyFileAtomic(att.abs, attStaged);
    var attSha = await util.sha256File(attStaged);
    var attSize = (await stat(attStaged)).size;
    totals.attachments += 1;
    totals.bytes += attSize;
    manifestAttachments.push({ entry: att.entry, size: attSize, sha256: attSha });
    payloadEntries.push({ name: att.entry, source: { type: "file", path: attStaged }, compress: compressionForName(att.entry) });
    if (ai % 20 === 0) progress("staging", 42 + Math.round(((ai + 1) / Math.max(1, attachmentScan.files.length)) * 8), "复制附件 " + (ai + 1) + "/" + attachmentScan.files.length);
  }

  // 5) 工作区产出文件
  progress("staging", 52, "扫描工作区产出文件");
  var skipAbsPrefixes = [paths.backupDir, paths.stateDir, paths.stagingRoot];
  for (var wi = 0; wi < manifestWorkspaces.length; wi += 1) {
    var workspace = manifestWorkspaces[wi];
    var wsExists = await util.isDirectory(workspace.path);
    if (!wsExists) {
      warnings.push("工作区目录不存在（不复制产出文件）：" + workspace.path);
      continue;
    }
    var walk = await util.walkFiles(workspace.path, {
      skipAbsPrefixes: skipAbsPrefixes,
      maxFiles: fmt.MAX_BACKUP_FILES - totals.workspaceFiles,
    });
    warnings = warnings.concat(walk.warnings.map(function (line) { return "工作区 " + workspace.path + "：" + line; }));
    var group = { workspacePath: workspace.path, entryPrefix: fmt.WORKSPACE_FILE_ENTRY_PREFIX + "ws-" + fmt.pad4(wi + 1) + "/", files: [] };
      if (walk.files.length >= fmt.MAX_BACKUP_FILES - totals.workspaceFiles) {
        await cleanupStagingBestEffort(stageRoot, logger);
        throw util.errorWithCode("BACKUP_TOO_MANY_FILES", "工作区文件数量超过上限（" + fmt.MAX_BACKUP_FILES + "），备份失败而不是静默截断；请先清理工作区", 413);
      }
      for (var fi = 0; fi < walk.files.length; fi += 1) {
      var wfile = walk.files[fi];
      noteLargest(largest.workspaceFiles, wfile.rel, wfile.size);
      checkSingleEntryCapacity(wfile.size, "工作区文件 " + wfile.rel, limits);
      checkPayloadCapacity(totals.bytes + wfile.size, limits, "会话+附件+工作区文件明文", largest.sessions.concat(largest.attachments, largest.workspaceFiles));
      var rel = wfile.rel;
      var wsEntry = group.entryPrefix + rel;
      if (!fmt.isSafeZipEntryName(wsEntry)) {
        warnings.push("工作区文件名不安全，已跳过：" + wfile.abs);
        continue;
      }
      var stagedWsPath = join(payloadRoot, wsEntry);
      await util.copyFileAtomic(wfile.abs, stagedWsPath);
      var wsSha = await util.sha256File(stagedWsPath);
      var wsSize = (await stat(stagedWsPath)).size;
      totals.workspaceFiles += 1;
      totals.bytes += wsSize;
      group.files.push({ rel: rel, entry: wsEntry, size: wsSize, sha256: wsSha });
      payloadEntries.push({ name: wsEntry, source: { type: "file", path: stagedWsPath }, compress: compressionForName(wsEntry) });
      if (totals.workspaceFiles % 50 === 0) progress("staging", 52 + Math.min(20, Math.round(totals.workspaceFiles / 1000)), "复制工作区文件 " + totals.workspaceFiles);
    }
    if (group.files.length > 0) manifestWorkspaceFiles.push(group);
  }
  checkPayloadCapacity(totals.bytes, limits, "会话+附件+工作区文件明文", largest.sessions.concat(largest.attachments, largest.workspaceFiles));
  checkEntryCountCapacity(totals.sessions + totals.attachments + totals.workspaceFiles + 3, limits);

  // 6) 插件清单（只名单/版本，不含目录）
  progress("staging", 74, "采集插件清单与版本");
  var inventory = util.readPluginInventory(paths);
  warnings = warnings.concat(inventory.warnings);
  await util.writeJsonAtomic(join(payloadRoot, fmt.PLUGIN_INVENTORY_ENTRY), {
    capturedAt: util.nowIso(),
    core: inventory.core,
    user: inventory.user,
  });
  payloadEntries.push({ name: fmt.PLUGIN_INVENTORY_ENTRY, source: { type: "file", path: join(payloadRoot, fmt.PLUGIN_INVENTORY_ENTRY) }, compress: "deflate" });

  // 7) 清单
  var versions = runtime.versions || util.collectVersionInfo(paths);
  var manifest = {
    format: fmt.BACKUP_FORMAT,
    formatVersion: fmt.BACKUP_FORMAT_VERSION,
    kind: kind,
    createdAt: util.nowIso(),
    source: {
      coreVersion: versions.coreVersion || "unknown",
      coreDirSource: versions.coreDirSource || "unconfirmed",
      coreBuiltAt: versions.coreBuiltAt || null,
      upstreamDshVersion: versions.upstreamDshVersion || "unknown",
      nodeVersion: versions.nodeVersion || null,
      platform: versions.platform || null,
      jitless: versions.jitless === true,
      zstd: versions.zstd === true,
      profile: versions.profile || paths.profileName,
      appVersion: versions.appVersion || null,
      backupToolVersion: versions.backupToolVersion || null,
      sessionFormatVersion: fmt.SESSION_FORMAT_VERSION,
      workspaceDomainVersion: fmt.WORKSPACE_DOMAIN_VERSION,
    },
    stats: {
      sessions: totals.sessions,
      workspaces: totals.workspaces,
      workspaceFiles: totals.workspaceFiles,
      attachments: totals.attachments,
      totalBytes: totals.bytes,
    },
    contents: {
      sessions: manifestSessions,
      workspaces: manifestWorkspaces,
      workspaceRegistry: registryEntry === null ? null : { entry: registryEntry, sha256: registrySha },
      workspaceFiles: manifestWorkspaceFiles,
      attachments: manifestAttachments,
      plugins: { core: inventory.core, user: inventory.user },
    },
    exclusions: exclusions,
    warnings: warnings,
    integrity: {
      verifiedBeforePublish: true,
      generatedAt: util.nowIso(),
    },
  };
  var manifestCheck = fmt.validateManifest(manifest, limits);
  if (!manifestCheck.ok) {
    await cleanupStagingBestEffort(stageRoot, logger);
    throw util.errorWithCode("MANIFEST_INVALID", "内部清单校验失败：" + manifestCheck.errors.slice(0, 8).join(","), 500);
  }
  var manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
  // manifest 本身也是 readZipEntry/写后复验要读取的条目；超过读取上限时在这里失败，
  // 不能等 90% 的写后复验才报 ZIP_LIMIT“字节超限”。
  if (manifestBytes.length > limits.maxManifestBytes) {
    await cleanupStagingBestEffort(stageRoot, logger);
    throw capacityError(
      "BACKUP_TOO_LARGE",
      "manifest.json（写后复验需一次读取）",
      manifestBytes.length,
      limits.maxManifestBytes,
      [],
      413
    );
  }
  var pluginInventoryPath = join(payloadRoot, fmt.PLUGIN_INVENTORY_ENTRY);
  var pluginInventorySize = (await stat(pluginInventoryPath)).size;
  var registryBytesForTotal = registryEntry === null ? 0 : Buffer.byteLength(registryRead.text, "utf8");
  var zipPlainTotal = totals.bytes + registryBytesForTotal + pluginInventorySize + manifestBytes.length;
  checkZipPlainCapacity(zipPlainTotal, limits, "全部条目");
  var manifestSha = util.sha256Buffer(manifestBytes);
  await util.writeFileAtomic(join(payloadRoot, fmt.MANIFEST_ENTRY), manifestBytes, { mode: 0o600 });
  payloadEntries.push({ name: fmt.MANIFEST_ENTRY, source: { type: "buffer", data: manifestBytes }, compress: "deflate" });

  // 8) 打包（staging 内所有 payload 都已在 manifest 里登记；按 payloadEntries 顺序写）
  progress("packing", 80, "生成 ZIP 备份包");
  var missing = [];
  for (var pe = 0; pe < payloadEntries.length; pe += 1) {
    if (payloadEntries[pe].source.type === "file") {
      if (!(await util.pathExists(payloadEntries[pe].source.path))) missing.push(payloadEntries[pe].name);
    }
  }
  if (missing.length > 0) {
    await cleanupStagingBestEffort(stageRoot, logger);
    throw util.errorWithCode("PAYLOAD_MISSING", "staging 缺少文件：" + missing.slice(0, 5).join(","), 500);
  }
  var finalName = fmt.backupFileName(kind, new Date(), util.randomSuffix());
  var tempZipPath = join(paths.backupDir, "." + finalName + "." + util.randomSuffix() + ".writing");
  var zipResult = await writeZip(tempZipPath, payloadEntries, {
    maxEntries: limits.maxEntries,
    maxTotalBytes: limits.maxZipPlainBytes,
    maxSingleEntryBytes: limits.maxSingleEntryBytes,
    maxArchiveBytes: limits.maxArchiveBytes,
  });
  progress("verifying", 90, "重新读取 ZIP 并校验 SHA-256");
  var verify = await verifyWrittenZip(tempZipPath, manifest, manifestSha, zipResult.sha256, limits);
  if (!verify.ok) {
    var stagedCleanup = await cleanupStagingBestEffort(stageRoot, logger);
    var tempCleanup = await cleanupFileBestEffort(tempZipPath, logger);
    var cleanupText = "";
    if (!stagedCleanup.cleaned || !tempCleanup.cleaned) {
      cleanupText = "；清理未确认：staging=" + (stagedCleanup.cleaned ? "cleaned" : "still-exists") +
        "，临时 ZIP=" + (tempCleanup.cleaned ? "cleaned" : "still-exists");
    }
    throw util.errorWithCode("BACKUP_VERIFY_FAILED", "备份包写入后校验失败：" + verify.errors.join("；") + cleanupText, 500);
  }
  var finalPath = join(paths.backupDir, finalName);
  var finalExists = await util.pathExists(finalPath);
  if (finalExists) {
    // 理论上随机后缀已避免；仍存在则不覆盖旧备份
    await cleanupStagingBestEffort(stageRoot, logger);
    await cleanupFileBestEffort(tempZipPath, logger);
    throw util.errorWithCode("BACKUP_EXISTS", "备份文件名已存在，拒绝覆盖：" + finalName, 409);
  }
  try {
    await rename(tempZipPath, finalPath);
  } catch (error) {
    await cleanupStagingBestEffort(stageRoot, logger);
    await cleanupFileBestEffort(tempZipPath, logger);
    throw util.errorWithCode("BACKUP_PUBLISH_FAILED", "备份包发布失败：" + util.errText(error), 507);
  }
  var publishedSha = verify.sha256 === null ? "" : verify.sha256;
  await util.writeFileAtomic(finalPath + ".sha256", publishedSha + "  " + finalName + "\n", { mode: 0o600 });
  progress("verifying", 97, "备份包已发布，重新读取最终文件校验");
  // 发布后再次从最终路径复核（不落盘解压）
  var finalVerify = await verifyPublishedZip(finalPath, manifest, manifestSha, zipResult.sha256, publishedSha, limits);
  if (!finalVerify.ok) {
    // 发布后校验失败：尝试删除正式文件；删除失败/未确认时不得声称“已删除”
    var cleanupResults = [];
    cleanupResults.push({ path: finalPath, result: await cleanupFileBestEffort(finalPath, logger) });
    cleanupResults.push({ path: finalPath + ".sha256", result: await cleanupFileBestEffort(finalPath + ".sha256", logger) });
    cleanupResults.push({ path: stageRoot, result: await cleanupStagingBestEffort(stageRoot, logger) });
    var remaining = [];
    for (var ci = 0; ci < cleanupResults.length; ci += 1) {
      var cr = cleanupResults[ci].result;
      if (!cr || cr.cleaned !== true || cr.stillExists === true) {
        remaining.push(cleanupResults[ci].path + (cr && cr.error ? "（" + cr.error + "）" : ""));
      }
    }
    var cleanupText = remaining.length > 0
      ? "；清理未确认，以下路径可能仍存在：" + remaining.join("；")
      : "；已确认删除不完整备份";
    throw util.errorWithCode("BACKUP_VERIFY_FAILED", "最终文件复验失败：" + finalVerify.errors.join("；") + cleanupText, 500);
  }
  var finalInfo = await stat(finalPath);
  progress("done", 100, "备份完成");
  await cleanupStagingBestEffort(stageRoot, logger);
  var report = {
    ok: true,
    jobId: jobId,
    kind: kind,
    triggerSource: triggerSource,
    file: finalPath,
    name: finalName,
    size: finalInfo.size,
    sha256: publishedSha,
    createdAt: manifest.createdAt,
    counts: {
      sessions: totals.sessions,
      workspaces: totals.workspaces,
      workspaceFiles: totals.workspaceFiles,
      attachments: totals.attachments,
      totalBytes: totals.bytes,
    },
    warnings: warnings,
    exclusions: exclusions,
    verified: true,
    verifiedAt: util.nowIso(),
    durationMs: Date.now() - startedAt,
    visible: paths.backupDirVisible,
    backupDir: paths.backupDir,
    coreVersion: versions.coreVersion || null,
  };
  if (logger) {
    logger.info(
      "备份完成：kind=" + kind + " triggerSource=" + String(triggerSource || "-") + " file=" + finalPath + " size=" + finalInfo.size + " sha256=" + publishedSha
    );
  }
  return report;
}

function deriveWorkspacesFromSessions(sessionPlan) {
  var byCwd = {};
  var order = [];
  for (var i = 0; i < sessionPlan.length; i += 1) {
    var item = sessionPlan[i];
    if (!item.cwd) continue;
    if (!byCwd[item.cwd]) {
      byCwd[item.cwd] = {
        path: item.cwd,
        title: item.cwd.split("/").pop() || item.cwd,
        sessionIds: [],
        createdAt: item.createdAt !== null ? new Date(item.createdAt).toISOString() : "",
        updatedAt: "",
      };
      order.push(item.cwd);
    }
    byCwd[item.cwd].sessionIds.push(item.id);
  }
  return order.map(function (cwd) {
    return byCwd[cwd];
  });
}

function defaultExclusions() {
  return [
    { pattern: "DSH_HOME/.credentials.yaml", reason: "凭据文件" },
    { pattern: "DSH_HOME/host-ready.json", reason: "宿主握手文件（含 token）" },
    { pattern: "DSH_HOME/openai-gateway/api-key", reason: "API 凭据" },
    { pattern: "DSH_HOME/.anonymous-user-id", reason: "匿名用户标识（不迁移）" },
    { pattern: "DSH_HOME/profiles/**/node_modules/**", reason: "插件安装目录（不迁移插件）" },
    { pattern: "DSH_HOME/profiles/**/.dsh-market/**", reason: "插件市场缓存" },
    { pattern: "DSH_HOME/profiles/**/.plugin-manager/**", reason: "插件管理缓存" },
    { pattern: "DSH_HOME/storages/session_projcache/**", reason: "会话投影缓存（可重建）" },
    { pattern: "DSH_HOME/attachments/**/tmp/**", reason: "附件临时文件" },
    { pattern: "DSH_HOME/**/*.lock", reason: "运行时锁文件" },
    { pattern: "**/node_modules/**", reason: "依赖目录（不迁移）" },
    { pattern: "**/.git/**", reason: "版本库元数据（不迁移）" },
    { pattern: "**/.cache/**", reason: "缓存目录" },
    { pattern: "**/.virtfs_metadata/**", reason: "虚拟文件系统元数据" },
    { pattern: "<备份目录>/**", reason: "备份自身（避免递归打包）" },
    { pattern: "<staging 目录>/**", reason: "备份/恢复临时目录" },
  ];
}

/**
 * 备份失败路径的 staging 清理：使用严格删除，失败时记录“仍存在”，不谎称已清理。
 * 返回 { cleaned, stillExists, error }。
 */
async function cleanupStagingBestEffort(stageRoot, logger) {
  var result = await util.removeTreeStrict(stageRoot);
  if (!result.ok || result.stillExists) {
    if (logger) logger.error("staging 清理失败或未确认（路径仍可能存在）：" + stageRoot + "：" + (result.error || "still-exists"));
    return { cleaned: false, stillExists: true, error: result.error || "still-exists" };
  }
  return { cleaned: true, stillExists: false, error: null };
}

/** 备份失败路径的单文件清理：同样严格判定，不吞错误。 */
async function cleanupFileBestEffort(filePath, logger) {
  var result = await util.removeFileStrict(filePath);
  if (!result.ok || result.stillExists) {
    if (logger) logger.error("临时文件清理失败或未确认（路径仍可能存在）：" + filePath + "：" + (result.error || "still-exists"));
    return { cleaned: false, stillExists: true, error: result.error || "still-exists" };
  }
  return { cleaned: true, stillExists: false, error: null };
}

async function cleanupOldStaging(stagingRoot) {
  var names = null;
  try {
    names = await readdir(stagingRoot);
  } catch (_) {
    return;
  }
  var now = Date.now();
  for (var i = 0; i < names.length; i += 1) {
    var full = join(stagingRoot, names[i]);
    try {
      var info = await stat(full);
      if (now - info.mtimeMs > 24 * 60 * 60 * 1000) await util.removeTreeQuietly(full);
    } catch (_) {
      // ignore
    }
  }
}

/** 任务失败时清空所有 staging（调用方持有单实例锁，不会有并发任务）。 */
async function cleanupAllStaging(stagingRoot) {
  var names = null;
  try {
    names = await readdir(stagingRoot);
  } catch (_) {
    return;
  }
  for (var i = 0; i < names.length; i += 1) {
    var result = await util.removeTreeStrict(join(stagingRoot, names[i]));
    if (!result.ok || result.stillExists) {
      try {
        console.error("[dshm-backup] staging 残留未清理：" + join(stagingRoot, names[i]) + "：" + (result.error || "still-exists"));
      } catch (_) {
        // ignore
      }
    }
  }
}

async function verifyWrittenZip(zipPath, manifest, manifestSha, expectedWholeSha, limits) {
  var errors = [];
  var activeLimits = normalizeBackupLimits(limits);
  try {
    var info = await stat(zipPath);
    if (info.size > activeLimits.maxArchiveBytes) {
      errors.push("ZIP 文件大小 " + info.size + " 超过上限 " + activeLimits.maxArchiveBytes);
    }
    var listed = await listZip(zipPath);
    if (listed.entries.length > activeLimits.maxEntries) {
      errors.push("ZIP 条目数 " + listed.entries.length + " 超过上限 " + activeLimits.maxEntries);
    }
    var plainTotal = 0;
    for (var i = 0; i < listed.entries.length; i += 1) {
      var listedEntry = listed.entries[i];
      if (!fmt.isSafeZipEntryName(listedEntry.name)) errors.push("不安全条目名：" + listedEntry.name);
      if (typeof listedEntry.size === "number") {
        plainTotal += listedEntry.size;
        if (listedEntry.size > activeLimits.maxSingleEntryBytes) {
          errors.push("单条目 " + listedEntry.name + " 大小 " + listedEntry.size + " 超过上限 " + activeLimits.maxSingleEntryBytes);
        }
      }
    }
    if (plainTotal > activeLimits.maxZipPlainBytes) {
      errors.push("ZIP 全部条目解压总大小 " + plainTotal + " 超过上限 " + activeLimits.maxZipPlainBytes);
    }
    var manifestRead = await readZipEntry(zipPath, fmt.MANIFEST_ENTRY);
    if (manifestRead.length > activeLimits.maxManifestBytes) {
      errors.push("manifest.json 大小 " + manifestRead.length + " 超过上限 " + activeLimits.maxManifestBytes);
    }
    var parsed = JSON.parse(manifestRead.toString("utf8"));
    var check = fmt.validateManifest(parsed, activeLimits);
    if (!check.ok) errors.push("manifest 校验失败：" + check.errors.slice(0, 5).join(","));
    if (util.sha256Buffer(manifestRead) !== manifestSha) errors.push("manifest SHA-256 不一致");
    var hashes = await hashZipEntries(zipPath);
    var byName = {};
    for (var h = 0; h < hashes.entries.length; h += 1) byName[hashes.entries[h].name] = hashes.entries[h];
    var expected = fmt.expectedPayloadHashes(manifest);
    var expectedNames = Object.keys(expected);
    for (var e = 0; e < expectedNames.length; e += 1) {
      var name = expectedNames[e];
      var item = byName[name];
      if (!item) {
        errors.push("备份包缺少文件：" + name);
        continue;
      }
      if (item.sha256 !== expected[name]) errors.push("文件 SHA-256 不一致：" + name);
    }
    var actualSha = await util.sha256File(zipPath);
    if (expectedWholeSha && actualSha !== expectedWholeSha) errors.push("整包 SHA-256 与写入时不一致");
    return { ok: errors.length === 0, errors: errors, sha256: actualSha };
  } catch (error) {
    return { ok: false, errors: ["读取校验失败：" + util.errText(error)], sha256: null };
  }
}

async function verifyPublishedZip(zipPath, manifest, manifestSha, expectedWholeSha, expectedSidecarSha, limits) {
  var result = await verifyWrittenZip(zipPath, manifest, manifestSha, expectedWholeSha, limits);
  var sidecar = null;
  try {
    sidecar = await readFile(zipPath + ".sha256", "utf8");
  } catch (_) {
    sidecar = null;
  }
  if (sidecar !== null) {
    var m = /^([0-9a-f]{64})/.exec(sidecar);
    if (!m || (expectedSidecarSha && m[1] !== expectedSidecarSha)) {
      result.ok = false;
      result.errors.push("旁文件 .sha256 与备份包不一致");
    }
  }
  return result;
}



/** 校验一个已有备份文件（供 UI 的“校验选中备份”）。 */
export async function verifyBackupFile(paths, filePath, options) {
  var settings = options && typeof options === "object" ? options : {};
  var limits = normalizeBackupLimits(settings.limits);
  var result = { ok: false, file: filePath, errors: [], manifest: null, sha256: null, entries: 0 };
  var lastProgress = 0;
  var onProgress = typeof settings.onProgress === "function" ? settings.onProgress : null;
  function report(percent, message) {
    if (!onProgress) return;
    var value = Math.max(0, Math.min(100, Math.round(percent)));
    // 单调、不越界；低于 100 的相同/回退百分比跳过，100 允许重复报告。
    if (value <= lastProgress && value < 100) return;
    lastProgress = value;
    try {
      onProgress(value, message);
    } catch (_) {
      // 进度回调异常不得破坏校验结果
    }
  }
  try {
    report(2, "读取备份文件");
    var info = await stat(filePath);
    if (!info.isFile()) {
      result.errors.push("不是普通文件");
      return result;
    }
    if (info.size > limits.maxArchiveBytes) {
      result.errors.push("ZIP 文件大小 " + info.size + " 超过上限 " + limits.maxArchiveBytes);
    }
    report(5, "解析 ZIP 中央目录");
    var listed = await listZip(filePath);
    result.entries = listed.entries.length;
    if (listed.entries.length > limits.maxEntries) {
      result.errors.push("ZIP 条目数 " + listed.entries.length + " 超过上限 " + limits.maxEntries);
    }
    var plainTotal = 0;
    for (var le = 0; le < listed.entries.length; le += 1) {
      var listedEntry = listed.entries[le];
      if (typeof listedEntry.size !== "number") continue;
      plainTotal += listedEntry.size;
      if (listedEntry.size > limits.maxSingleEntryBytes) {
        result.errors.push("单条目 " + listedEntry.name + " 大小 " + listedEntry.size + " 超过上限 " + limits.maxSingleEntryBytes);
      }
    }
    if (plainTotal > limits.maxZipPlainBytes) {
      result.errors.push("ZIP 全部条目解压总大小 " + plainTotal + " 超过上限 " + limits.maxZipPlainBytes);
    }
    report(8, "读取 manifest.json");
    var manifestBytes = await readZipEntry(filePath, fmt.MANIFEST_ENTRY);
    if (manifestBytes.length > limits.maxManifestBytes) {
      throw util.errorWithCode("ZIP_LIMIT", "manifest.json 大小 " + manifestBytes.length + " 超过校验上限 " + limits.maxManifestBytes, 422);
    }
    var manifest = JSON.parse(manifestBytes.toString("utf8"));
    result.manifest = manifest;
    var check = fmt.validateManifest(manifest, limits);
    if (!check.ok) result.errors = result.errors.concat(check.errors);
    report(10, "开始逐条目录验");
    var hashes = await hashZipEntries(filePath, {
      onProgress: function (done, total, info) {
        if (total > 0) {
          var percent = 10 + Math.floor((done / total) * 50);
          report(percent, "逐条校验 " + String((info && info.entry) || "") + "（" + done + "/" + total + " 字节）");
        }
      },
    });
    report(60, "逐条目录验完成");
    var byName = {};
    for (var i = 0; i < hashes.entries.length; i += 1) byName[hashes.entries[i].name] = hashes.entries[i];
    var expected = fmt.expectedPayloadHashes(manifest);
    var names = Object.keys(expected);
    for (var e = 0; e < names.length; e += 1) {
      if (!byName[names[e]]) result.errors.push("缺少文件：" + names[e]);
      else if (byName[names[e]].sha256 !== expected[names[e]]) result.errors.push("SHA-256 不一致：" + names[e]);
    }
    var actual = await util.sha256File(filePath, function (done, total) {
      if (total > 0) report(60 + Math.floor((done / total) * 35), "整包 SHA-256（" + done + "/" + total + " 字节）");
    });
    report(95, "整包 SHA-256 完成");
    result.sha256 = actual;
    var sidecar = null;
    try {
      sidecar = await readFile(filePath + ".sha256", "utf8");
    } catch (_) {
      sidecar = null;
    }
    if (sidecar !== null) {
      var m = /^([0-9a-f]{64})/.exec(sidecar);
      if (!m || m[1] !== actual) result.errors.push("旁文件 .sha256 与备份包不一致");
    }
    report(97, "核对完成");
    result.ok = result.errors.length === 0;
    report(100, result.ok ? "校验通过" : "校验完成，发现不一致");
  } catch (error) {
    result.errors.push(util.errText(error));
  }
  return result;
}

/** 自动轮换：只删自动备份，手动备份永不删除；且只在新备份校验成功后（或启动收敛时）调用。
 *  紧急备份默认只保留最近 1 份，并受 emergency.maxTotalBytes 总大小上限约束（当前最新一份始终保留）。
 *  删除使用严格判定：只有确认目标已不存在才算“已删除”；失败项单独报告，不谎称删除成功。 */
export async function rotateBackups(runtime, kind) {
  var config = runtime.config || {};
  var keepBaseline = typeof config.keepBaseline === "number" ? config.keepBaseline : 3;
  var keepEmergency = typeof config.keepEmergency === "number" ? config.keepEmergency : 1;
  if (kind !== "baseline" && kind !== "emergency") return { removed: [], failed: [] };
  var limit = kind === "baseline" ? keepBaseline : keepEmergency;
  var entries = await util.listBackupEntries(runtime.paths.backupDir);
  var sameKind = entries.filter(function (item) {
    return item.kind === kind;
  });
  if (sameKind.length <= 1) return { removed: [], failed: [] };
  sameKind.sort(function (a, b) {
    return a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0;
  });
  var maxEmergencyTotal = kind === "emergency" && config.emergency && typeof config.emergency.maxTotalBytes === "number" && config.emergency.maxTotalBytes > 0
    ? config.emergency.maxTotalBytes : 0;
  var victims = [];
  var keptBytes = 0;
  for (var k = 0; k < sameKind.length; k += 1) {
    var item = sameKind[k];
    var keep = k < limit;
    if (keep && k > 0 && maxEmergencyTotal > 0 && keptBytes + item.size > maxEmergencyTotal) keep = false;
    if (keep) {
      keptBytes += item.size;
      continue;
    }
    victims.push(item);
  }
  if (victims.length === 0) return { removed: [], failed: [] };
  var removed = [];
  var failed = [];
  for (var i = 0; i < victims.length; i += 1) {
    var victim = victims[i];
    var fileResult = await util.removeFileStrict(victim.file);
    if (!fileResult.ok || fileResult.stillExists) {
      failed.push({ file: victim.file, error: fileResult.error || "still-exists" });
      continue;
    }
    var sidecarResult = await util.removeFileStrict(victim.file + ".sha256");
    if (!sidecarResult.ok || sidecarResult.stillExists) {
      // 备份本体已删除、旁文件残留：记录为未完全清理，不声称“删除成功且干净”
      failed.push({ file: victim.file + ".sha256", error: sidecarResult.error || "still-exists" });
    } else {
      removed.push(victim.file);
    }
  }
  if (removed.length > 0 && runtime.logger) runtime.logger.info("自动轮换删除旧 " + kind + " 备份：" + removed.length + " 个");
  if (failed.length > 0 && runtime.logger) {
    runtime.logger.error(
      "自动轮换有 " + failed.length + " 项删除失败/未确认（旧备份可能仍存在，未删除手动备份）：" +
        JSON.stringify(failed.slice(0, 5))
    );
  }
  return { removed: removed, failed: failed };
}

export { countStoredSessions, defaultExclusions };
