// dshm-backup 恢复引擎（restore）
//
// 流程：选择备份 → 只读检查（listZip/readZipEntry/hashZipEntries，不写目标）→
//       预览（目标是否全新、版本比较、路径映射、冲突/警告）→ 明确确认 →
//       解压到 staging 并逐文件校验 → 应用到目标 → 复验 → 报告失败/回滚。
//
// 安全约束：
//   · 目标不是全新实例时默认拒绝（首版不提供覆盖模式）；
//   · 预览阶段零写入目标数据（只看 zip/目标只读状态）；
//   · 路径重映射时只改会话 header 第一帧 cwd，其余 zstd 帧字节不变；
//   · workspace.json 在 Host 运行时写入有被内存态覆盖的风险：恢复成功后强制要求
//     用户冷重启（划掉后台重开），重启前不得新建会话；恢复前会保存目标原文件用于回滚；
//   · 绝不安装/启用/停用插件；插件清单只写入 manifest 供人工核对。


import { access, mkdir, readFile, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import * as fmt from "./format.js";
import * as util from "./util.js";
import { listZip, readZipEntry, extractZip, hashZipEntries } from "./zip.js";
import { scanSessionArtifacts } from "./backup.js";

// 备份文件解析统一走 util.resolveBackupFileInput(paths, input)（own/legacy 同一实现）。

/**
 * 读取目标状态（只读）。同时给出：
 *   - fresh 判定所需的全部字段（区分系统默认空工作区与用户数据）；
 *   - targetFingerprint：预览后再次执行恢复时用于判断目标是否已变化。
 */
async function readTargetState(paths) {
  var sessionScan = null;
  var sessionScanKnown = false;
  var sessionStrictErrors = [];
  try {
    sessionScan = await scanSessionArtifacts(paths, { tolerateErrors: true });
    sessionScanKnown = sessionScan.known !== false;
    sessionStrictErrors = Array.isArray(sessionScan.strictErrors) ? sessionScan.strictErrors.slice() : [];
  } catch (error) {
    sessionScan = { artifacts: [], warnings: ["会话扫描失败（fail closed）：" + util.errText(error)], known: false, strictErrors: ["会话扫描失败"] };
    sessionScanKnown = false;
    sessionStrictErrors = ["会话扫描失败：" + util.errText(error)];
  }
  var registryRead = null;
  var registryReadKnown = false;
  try {
    registryRead = await util.readWorkspaceRegistry(paths.workspaceRegistryPath);
    registryReadKnown = registryRead.known !== false;
  } catch (error) {
    registryRead = { exists: false, known: false, registry: null, sha256: null, errors: ["workspace.json 读取失败：" + util.errText(error)] };
    registryReadKnown = false;
  }
  var initialized = false;
  var archivedSessionIds = [];
  var pinnedSessionIds = [];
  var defaultWorkspaceId = null;
  var workspaceIds = [];
  var workspaces = {};
  var hasPendingMutation = false;
  if (registryRead.exists && registryRead.registry && fmt.isObject(registryRead.registry.global)) {
    var global = registryRead.registry.global;
    initialized = global.initialized === true;
    archivedSessionIds = Array.isArray(global.archivedSessionIds) ? global.archivedSessionIds.slice() : [];
    pinnedSessionIds = Array.isArray(global.pinnedSessionIds) ? global.pinnedSessionIds.slice() : [];
    defaultWorkspaceId = typeof global.defaultWorkspaceId === "string" ? global.defaultWorkspaceId : null;
    workspaceIds = Array.isArray(global.workspaceIds) ? global.workspaceIds.slice() : [];
    hasPendingMutation = fmt.isObject(global.pendingMutation);
    if (fmt.isObject(registryRead.registry.tables) && fmt.isObject(registryRead.registry.tables.workspaces)) {
      var table = registryRead.registry.tables.workspaces;
      var environments = fmt.isObject(registryRead.registry.tables.environments) ? registryRead.registry.tables.environments : null;
      for (var id in table) {
        if (!Object.prototype.hasOwnProperty.call(table, id)) continue;
        var record = table[id];
        if (!fmt.isObject(record)) {
          workspaces[id] = { path: null, title: null, sessionIds: null };
          continue;
        }
        var workspacePath = fmt.workspacePathOfRecord(record, environments);
        workspaces[id] = {
          path: fmt.isAbsolutePosixPath(workspacePath) ? workspacePath : null,
          title: typeof record.title === "string" ? record.title : null,
          sessionIds: Array.isArray(record.sessionIds) ? record.sessionIds.slice() : null,
          createdAt: typeof record.createdAt === "string" ? record.createdAt : null,
          updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
        };
      }
    }
  }
  var hostDefaultWorkspacePath = null;
  if (paths.hostReady && typeof paths.hostReady.workspace === "string" && paths.hostReady.workspace.length > 0) {
    hostDefaultWorkspacePath = paths.hostReady.workspace;
  } else if (typeof paths.workspaceRoot === "string" && paths.workspaceRoot.length > 0) {
    hostDefaultWorkspacePath = paths.workspaceRoot;
  }
  var registryErrors = Array.isArray(registryRead.errors) ? registryRead.errors : [];
  var targetKnown = registryReadKnown && sessionScanKnown && sessionStrictErrors.length === 0;
  var unknownReason = "";
  if (!registryReadKnown) unknownReason = "workspace.json 读取状态未知（fail closed），拒绝按全新实例处理";
  else if (!sessionScanKnown) unknownReason = "会话目录无法完整盘点（fail closed），拒绝按全新实例处理";
  else if (sessionStrictErrors.length > 0) unknownReason = "会话目录存在无法识别/不支持/读取失败的工件（fail closed），拒绝按全新实例处理：" + sessionStrictErrors.slice(0, 3).join("；");
  var assessment = fmt.assessFreshTarget({
    workspaceJsonExists: registryRead.exists,
    initialized: initialized,
    workspaceIds: workspaceIds,
    defaultWorkspaceId: defaultWorkspaceId,
    archivedSessionIds: archivedSessionIds,
    pinnedSessionIds: pinnedSessionIds,
    storedSessionCount: sessionScan.artifacts.length,
    hostDefaultWorkspacePath: hostDefaultWorkspacePath,
    hasPendingMutation: hasPendingMutation,
    workspaces: workspaces,
    targetKnown: targetKnown,
    unknownReason: unknownReason,
    registryReadKnown: registryReadKnown,
    registryValid: registryReadKnown && registryErrors.length === 0,
    registryErrors: registryErrors,
    sessionScanKnown: sessionScanKnown,
    sessionStrictErrors: sessionStrictErrors.length,
  });
  var fingerprint = {
    workspaceRegistrySha256: registryRead.sha256 || null,
    workspaceJsonExists: registryRead.exists === true,
    sessionIds: sessionScan.artifacts.map(function (item) { return item.id; }).sort(),
    workspaceIds: workspaceIds.slice().sort(),
    defaultWorkspaceId: defaultWorkspaceId,
    archivedSessionIds: archivedSessionIds.slice().sort(),
    pinnedSessionIds: pinnedSessionIds.slice().sort(),
  };
  return {
    sessionScan: sessionScan,
    registryRead: registryRead,
    initialized: initialized,
    archivedSessionIds: archivedSessionIds,
    pinnedSessionIds: pinnedSessionIds,
    defaultWorkspaceId: defaultWorkspaceId,
    workspaceIds: workspaceIds,
    workspaces: workspaces,
    workspaceCount: Object.keys(workspaces).length,
    hostDefaultWorkspacePath: hostDefaultWorkspacePath,
    hasPendingMutation: hasPendingMutation,
    fresh: assessment.fresh,
    freshReasons: assessment.reasons,
    targetFingerprint: fingerprint,
  };
}

function fingerprintEqual(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch (_) {
    return false;
  }
}

/**
 * 只读检查恢复冲突（预览与执行前重新检查共用）：
 *   - 同 id 会话已存在；
 *   - 会话/工作区没有目标映射；
 *   - 目标工作区文件已存在且内容不同；
 *   - 目标工作区文件目标越界。
 */
async function collectRestoreConflicts(runtime, manifest, mapping, target) {
  var conflicts = [];
  var skippedSessions = [];
  var sessions = Array.isArray(manifest.contents.sessions) ? manifest.contents.sessions : [];
  var existingSessionIds = {};
  for (var ex = 0; ex < target.sessionScan.artifacts.length; ex += 1) {
    existingSessionIds[target.sessionScan.artifacts[ex].id] = true;
  }
  for (var ss = 0; ss < sessions.length; ss += 1) {
    var session = sessions[ss];
    if (!session.complete) {
      skippedSessions.push({ id: session.id, reason: session.incompleteReason || "备份时不完整" });
      continue;
    }
    if (existingSessionIds[session.id]) conflicts.push("目标实例已存在会话：" + session.id);
    if (mappingLookup(mapping, session.cwd) === null) conflicts.push("会话无目标工作区映射：" + session.id + "（" + session.cwd + "）");
  }
  var workspaceFiles = Array.isArray(manifest.contents.workspaceFiles) ? manifest.contents.workspaceFiles : [];
  for (var wf = 0; wf < workspaceFiles.length; wf += 1) {
    var group = workspaceFiles[wf];
    var groupTarget = mappingLookup(mapping, group.workspacePath);
    if (groupTarget === null) {
      conflicts.push("工作区文件没有目标映射：" + group.workspacePath);
      continue;
    }
    for (var f = 0; f < group.files.length; f += 1) {
      var fileDecl = group.files[f];
      var targetFile = join(groupTarget, fileDecl.rel);
      if (!util.isInsidePath(groupTarget, targetFile)) {
        conflicts.push("工作区文件目标越界：" + fileDecl.rel);
        continue;
      }
      if (await util.pathExists(targetFile)) {
        try {
          var targetSha = await util.sha256File(targetFile);
          if (targetSha !== fileDecl.sha256) conflicts.push("目标文件已存在且内容不同：" + targetFile);
        } catch (error) {
          conflicts.push("目标文件检查失败：" + targetFile + "：" + util.errText(error));
        }
      }
    }
  }
  return { conflicts: conflicts, skippedSessions: skippedSessions };
}

async function canReuseExistingDir(dirPath) {
  try {
    var info = await stat(dirPath);
    if (!info.isDirectory()) return false;
    await access(dirPath, 0o2 /* W_OK */);
    return true;
  } catch (_) {
    return false;
  }
}

async function buildTargetMapping(paths, sourcePaths) {
  var used = [];
  var resolved = {};
  var warnings = [];
  for (var i = 0; i < sourcePaths.length; i += 1) {
    var source = sourcePaths[i];
    var target = null;
    if (util.isAllowedDownloadTarget(paths, source)) {
      var reusable = await canReuseExistingDir(source);
      if (reusable) {
        target = { path: source, mode: "keep", reason: "目标机原工作区目录已存在且可写，按原路径恢复" };
      }
    }
    if (!target) {
      var fallback = fmt.fallbackRestorePath(source, paths.restoreFallbackBase, used);
      if (!fallback) {
        throw util.errorWithCode("RESTORE_MAPPING_FAILED", "无法为工作区计算恢复路径：" + source, 500);
      }
      target = {
        path: fallback,
        mode: "remap",
        reason: "目标机原路径不可复用，重映射到默认工作区内的恢复目录",
      };
      warnings.push("工作区路径重映射：" + source + " → " + fallback);
    }
    used.push(target.path);
    resolved[source] = target;
  }
  var mappingResult = fmt.buildRestoreMapping(sourcePaths, function (sourcePath) {
    return resolved[sourcePath] || null;
  });
  if (!mappingResult.ok) throw util.errorWithCode("RESTORE_MAPPING_FAILED", "恢复路径映射校验失败：" + mappingResult.errors.join(","), 500);
  return { mapping: mappingResult.mapping, warnings: warnings };
}

function mappingLookup(mapping, sourcePath) {
  var exact = fmt.mappingIndex(mapping)[sourcePath];
  if (exact !== undefined) return exact;
  return fmt.remapPathByPrefix(sourcePath, mapping);
}

/**
 * 只读检查 + 预览。成功返回 { ok, preview, internal }；致命错误抛带 code 的错误。
 * 预览阶段不写任何目标数据（只读 zip、stat/access 目标）。
 */
export async function inspectBackup(runtime, fileInput, options) {
  var paths = runtime.paths;
  var inspectLimits = options && typeof options === "object" && options.limits && typeof options.limits === "object" ? options.limits : {};
  var inspectProgress = options && typeof options.onProgress === "function" ? options.onProgress : null;
  var lastInspectProgress = 0;
  function reportProgress(percent, message) {
    if (!inspectProgress) return;
    var value = Math.max(0, Math.min(100, Math.round(percent)));
    if (value <= lastInspectProgress && value < 100) return;
    lastInspectProgress = value;
    try {
      inspectProgress(value, message);
    } catch (_) {
      // 进度回调异常不得破坏预览
    }
  }
  reportProgress(2, "读取备份文件");
  var resolvedBackup = await util.resolveBackupFileInput(paths, fileInput);
  var filePath = resolvedBackup.path;
  var fileInfo = await stat(filePath);
  if (!fileInfo.isFile()) throw util.errorWithCode("BACKUP_FILE_INVALID", "不是普通文件", 400);

  reportProgress(5, "解析 ZIP 中央目录");
  var listed = await listZip(filePath);
  for (var i = 0; i < listed.entries.length; i += 1) {
    if (!fmt.isSafeZipEntryName(listed.entries[i].name)) {
      throw util.errorWithCode("BACKUP_UNSAFE_ENTRY", "备份包含不安全路径：" + listed.entries[i].name, 422);
    }
  }
  var manifestBytes;
  try {
    manifestBytes = await readZipEntry(filePath, fmt.MANIFEST_ENTRY);
  } catch (error) {
    throw util.errorWithCode("BACKUP_MANIFEST_MISSING", "备份包缺少 manifest.json：" + util.errText(error), 422);
  }
  var manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch (error) {
    throw util.errorWithCode("BACKUP_MANIFEST_INVALID", "manifest.json 不是合法 JSON", 422);
  }
  var manifestCheck = fmt.validateManifest(manifest, inspectLimits);
  if (!manifestCheck.ok) {
    throw util.errorWithCode("BACKUP_MANIFEST_INVALID", "manifest 校验失败：" + manifestCheck.errors.slice(0, 8).join(","), 422);
  }
  var manifestLimit = Number.isSafeInteger(inspectLimits.maxManifestBytes) && inspectLimits.maxManifestBytes > 0
    ? Math.min(inspectLimits.maxManifestBytes, fmt.MAX_MANIFEST_BYTES)
    : fmt.MAX_MANIFEST_BYTES;
  if (manifestBytes.length > manifestLimit) {
    throw util.errorWithCode("ZIP_LIMIT", "manifest.json 大小 " + manifestBytes.length + " 超过检查上限 " + manifestLimit, 422);
  }
  reportProgress(8, "读取 manifest.json");
  var manifestSha = util.sha256Buffer(manifestBytes);
  reportProgress(10, "开始逐条校验备份条目");
  var hashes = await hashZipEntries(filePath, {
    onProgress: function (done, total, info) {
      if (total > 0) {
        reportProgress(10 + Math.floor((done / total) * 60), "逐条校验 " + String((info && info.entry) || "") + "（" + done + "/" + total + " 字节）");
      }
    },
  });
  reportProgress(70, "逐条校验完成");
  var byName = {};
  for (var h = 0; h < hashes.entries.length; h += 1) byName[hashes.entries[h].name] = hashes.entries[h];
  var expected = fmt.expectedPayloadHashes(manifest);
  var expectedNames = Object.keys(expected);
  var integrityErrors = [];
  for (var e = 0; e < expectedNames.length; e += 1) {
    var expectedName = expectedNames[e];
    var actualItem = byName[expectedName];
    if (!actualItem) integrityErrors.push("缺少文件：" + expectedName);
    else if (actualItem.sha256 !== expected[expectedName]) integrityErrors.push("SHA-256 不一致：" + expectedName);
  }
  if (integrityErrors.length > 0) {
    throw util.errorWithCode("BACKUP_INTEGRITY_FAILED", "备份包完整性校验失败：" + integrityErrors.slice(0, 8).join("；"), 422);
  }
  var actualSha = await util.sha256File(filePath, function (done, total) {
    if (total > 0) reportProgress(70 + Math.floor((done / total) * 20), "整包 SHA-256（" + done + "/" + total + " 字节）");
  });
  reportProgress(90, "整包 SHA-256 完成");
  var sidecarSha = null;
  try {
    var sidecar = await readFile(filePath + ".sha256", "utf8");
    var sidecarMatch = /^([0-9a-f]{64})/.exec(sidecar);
    if (sidecarMatch) sidecarSha = sidecarMatch[1];
  } catch (_) {
    sidecarSha = null;
  }
  if (sidecarSha !== null && sidecarSha !== actualSha) {
    throw util.errorWithCode("BACKUP_INTEGRITY_FAILED", "备份包与 .sha256 旁文件不一致（包可能被篡改或传输损坏）", 422);
  }
  reportProgress(92, "核对旁文件完成");

  var targetVersions = util.collectVersionInfo(paths);
  var versionCheck = fmt.describeVersionComparison(manifest.source, targetVersions);
  // r17 版本分类：
  //   · exact        → 同版本流程，不要求额外跨版本确认；
  //   · core-mismatch→ 允许生成只读预览，但必须由用户逐项阅读风险后显式跨版本确认；
  //   · format-mismatch / unknown → 仍然 fail closed，不生成可提交的预览。
  // 不提供任何“版本不匹配放行”开关，也不改写 manifest 版本号。
  if (versionCheck.level === "format-mismatch") {
    throw util.errorWithCode("BACKUP_FORMAT_INCOMPATIBLE", "会话/工作区格式版本不兼容，拒绝恢复：" + versionCheck.warnings.join("；"), 422);
  }
  if (versionCheck.level === "unknown") {
    throw util.errorWithCode(
      "BACKUP_VERSION_UNKNOWN",
      "核心版本或数据格式版本未确认，禁止恢复（fail closed）：" + versionCheck.warnings.join("；"),
      422
    );
  }
  if (versionCheck.level !== "exact" && versionCheck.level !== "core-mismatch") {
    throw util.errorWithCode("BACKUP_VERSION_UNKNOWN", "无法确认版本关系，禁止恢复：" + versionCheck.warnings.join("；"), 422);
  }
  if (versionCheck.level === "core-mismatch" && versionCheck.crossVersionAllowed !== true) {
    // 核心不同但格式不能确认一致：不生成跨版本可提交预览。
    throw util.errorWithCode(
      "BACKUP_FORMAT_INCOMPATIBLE",
      "核心版本不一致且数据格式无法确认一致，禁止跨版本恢复：" + versionCheck.warnings.join("；"),
      422
    );
  }
  var crossVersionRequired = versionCheck.level === "core-mismatch";
  var restoreMode = crossVersionRequired ? fmt.RESTORE_MODE_CROSS_VERSION : fmt.RESTORE_MODE_EXACT;
  var target = await readTargetState(paths);
  if (!target.fresh) {
    throw util.errorWithCode(
      "TARGET_NOT_FRESH",
      "目标实例不是全新实例（" + target.freshReasons.join("；") + "）。首版工具默认拒绝覆盖已有数据。",
      409
    );
  }

  var sourcePaths = [];
  var seen = {};
  var workspaces = Array.isArray(manifest.contents.workspaces) ? manifest.contents.workspaces : [];
  for (var w = 0; w < workspaces.length; w += 1) {
    var workspacePath = workspaces[w].path;
    if (fmt.isAbsolutePosixPath(workspacePath) && !seen[workspacePath]) {
      seen[workspacePath] = true;
      sourcePaths.push(workspacePath);
    }
  }
  var sessions = Array.isArray(manifest.contents.sessions) ? manifest.contents.sessions : [];
  for (var s = 0; s < sessions.length; s += 1) {
    var sessionCwd = sessions[s].cwd;
    if (fmt.isAbsolutePosixPath(sessionCwd) && !seen[sessionCwd]) {
      seen[sessionCwd] = true;
      sourcePaths.push(sessionCwd);
    }
  }
  var mappingResult = await buildTargetMapping(paths, sourcePaths);
  var mapping = mappingResult.mapping;
  var warnings = versionCheck.warnings.concat(mappingResult.warnings);
  if (crossVersionRequired) {
    warnings.unshift(
      "跨版本恢复：核心版本不一致，本次不属于同版本恢复。写入成功只代表文件级复验通过，不代表目标核心已通过兼容性验收。"
    );
  }

  // 目标冲突（只读；预览与执行前重新检查共用同一套规则）
  var conflictResult = await collectRestoreConflicts(runtime, manifest, mapping, target);
  var conflicts = conflictResult.conflicts;
  var skippedSessions = conflictResult.skippedSessions;

  // 磁盘空间预估（只读 statfs）
  // 不信任 manifest.stats：按 contents 声明逐项汇总，和 validateManifest 同口径。
  var neededBytes = fmt.summarizeManifestPayload(manifest).bytes;
  /* 容量预检必须**阻断**，而不只是 warning：写到一半 ENOSPC 会触发回滚、
   * 留下半成品。同时对 home 和每个工作区映射目标检查（工作区可能落在
   * Download 等其他分区），无法读取 statfs 的目标按未知跳过。 */
  var requiredWithMargin = neededBytes + 32 * 1024 * 1024;
  var capacityTargets = [paths.home];
  if (Array.isArray(mapping)) {
    for (var mt = 0; mt < mapping.length; mt += 1) {
      var mappedTo = mapping[mt] && typeof mapping[mt].to === 'string' ? mapping[mt].to : '';
      if (mappedTo.length > 0 && capacityTargets.indexOf(mappedTo) < 0) capacityTargets.push(mappedTo);
    }
  }
  for (var ct = 0; ct < capacityTargets.length; ct += 1) {
    var freeBytes = await util.statfsFreeBytes(capacityTargets[ct]);
    if (freeBytes !== null && neededBytes > 0 && freeBytes < requiredWithMargin) {
      throw util.errorWithCode(
        "INSUFFICIENT_SPACE",
        "目标磁盘剩余空间不足：" + capacityTargets[ct] + " 需要约 " + fmt.formatBytes(requiredWithMargin)
          + "（含 32MB 余量），可用 " + fmt.formatBytes(freeBytes),
        507
      );
    }
  }

  var workspaceFiles = Array.isArray(manifest.contents.workspaceFiles) ? manifest.contents.workspaceFiles : [];
  var counts = {
    sessions: sessions.length,
    restorableSessions: sessions.filter(function (item) { return item.complete === true; }).length,
    workspaces: workspaces.length,
    workspaceFiles: workspaceFiles.reduce(function (sum, item) { return sum + (Array.isArray(item.files) ? item.files.length : 0); }, 0),
    attachments: Array.isArray(manifest.contents.attachments) ? manifest.contents.attachments.length : 0,
    totalBytes: neededBytes,
  };
  reportProgress(95, "检查目标与恢复映射");
  var previewId = "preview-" + util.randomSuffix();
  var sourceVersions = fmt.pickVersionFields(manifest.source);
  var targetVersionFields = fmt.pickVersionFields(targetVersions);
  var preview = {
    previewId: previewId,
    file: filePath,
    name: filePath.split("/").pop(),
    size: fileInfo.size,
    sha256: actualSha,
    manifestSha: manifestSha,
    targetFingerprint: target.targetFingerprint,
    verified: true,
    verifiedAt: util.nowIso(),
    manifest: {
      format: manifest.format,
      formatVersion: manifest.formatVersion,
      kind: manifest.kind,
      createdAt: manifest.createdAt,
      source: manifest.source,
      warnings: Array.isArray(manifest.warnings) ? manifest.warnings : [],
      exclusions: Array.isArray(manifest.exclusions) ? manifest.exclusions : [],
    },
    counts: counts,
    mapping: mapping,
    targetFresh: target.fresh,
    targetFreshReasons: target.freshReasons,
    skippedSessions: skippedSessions,
    conflicts: conflicts,
    warnings: warnings,
    // r17 版本/跨版本字段：全部由服务端根据实际 manifest 与本机版本计算。
    restoreMode: restoreMode,
    crossVersionRequired: crossVersionRequired,
    crossVersion: crossVersionRequired,
    versionLevel: versionCheck.level,
    versionWarnings: versionCheck.warnings,
    versionDifferences: versionCheck.differences,
    versions: { source: sourceVersions, target: targetVersionFields },
    crossVersionRisks: crossVersionRequired ? fmt.crossVersionRisks() : [],
    crossVersionNotice: crossVersionRequired
      ? "核心版本不一致，本次属于跨版本恢复，不属于同版本恢复。"
      : "",
    backupDirVisible: paths.backupDirVisible,
    backupDir: paths.backupDir,
    canRestore: conflicts.length === 0,
  };
  var internal = {
    previewId: previewId,
    filePath: filePath,
    fileSize: fileInfo.size,
    sha256: actualSha,
    manifestSha: manifestSha,
    manifest: manifest,
    mapping: mapping,
    sourcePaths: sourcePaths,
    targetVersions: targetVersions,
    // 冻结版本元组：执行前必须逐字段比对，不能只看 versionLevel。
    versionTuple: fmt.versionTupleOf(manifest.source, targetVersions),
    restoreMode: restoreMode,
    crossVersionRequired: crossVersionRequired,
    versionLevel: versionCheck.level,
    versionWarnings: versionCheck.warnings,
    sourceVersions: sourceVersions,
    targetVersionFields: targetVersionFields,
    versionDifferences: versionCheck.differences,
    crossVersionRisks: crossVersionRequired ? fmt.crossVersionRisks() : [],
    targetFingerprint: target.targetFingerprint,
    targetFresh: target.fresh,
    conflicts: conflicts.slice(),
    canRestore: conflicts.length === 0,
    createdAt: Date.now(),
  };
  reportProgress(100, "预览已生成（未写入）");
  return { ok: true, preview: preview, internal: internal };
}

// ── 执行恢复 ───────────────────────────────────────────────────────────────

function assertTargetAllowed(paths, targetPath) {
  if (!fmt.isAbsolutePosixPath(targetPath) || fmt.normalizePosixPath(targetPath) === null) {
    throw util.errorWithCode("RESTORE_TARGET_UNSAFE", "恢复目标路径不安全：" + targetPath, 500);
  }
  // 与 buildTargetMapping 共用同一套 util 路径策略；不允许空根/相似前缀放行。
  if (util.isAllowedDownloadTarget(paths, targetPath)) return;
  if (util.isRestoreFallbackTarget(paths, targetPath)) return;
  throw util.errorWithCode("RESTORE_TARGET_UNSAFE", "恢复目标不在允许目录（已验证的下载根或恢复专用目录）内：" + targetPath, 500);
}

async function ensureDirTracked(dirPath, createdDirs) {
  if (await util.pathExists(dirPath)) return;
  var missing = [];
  var cursor = resolve(dirPath);
  while (!(await util.pathExists(cursor))) {
    missing.push(cursor);
    var parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  for (var i = missing.length - 1; i >= 0; i -= 1) {
    await mkdir(missing[i], { recursive: true, mode: 0o700 });
    createdDirs.push(missing[i]);
  }
}

/**
 * 回滚恢复操作。
 *
 * 关键要求：**不得**用会吞错误的 Quietly 删除函数作为“已回滚”的依据。
 * - 文件/会话目录用 strict 删除，并再次 stat 确认不存在；
 * - 本次创建的空目录用 rmdir（非递归）删除：若目录非空，说明其中可能有未跟踪文件，
 *   保留并记为失败，绝不递归删除未知数据；
 * - 只撤销 journal 能证明属于本次恢复的变更：
 *     · 本次未写 workspace.json（registryWriteAttempted=false）→ 绝不删除/重写它；
 *     · 原状态 unknown → 禁止写回滚，rolledBack 不得为 true；
 *     · 原状态 existed → 用恢复前原文原子写回并回读比对；
 *     · 原状态 absent → strict 删除并确认不存在；
 * - 保留恢复前 registry 快照作为人工排查证据，不因回滚而删除。
 */
export async function rollbackRestore(runtime, journal, errors) {
  var paths = runtime.paths;
  var failures = [];
  var warnings = [];
  function fail(targetPath, error) {
    failures.push({ path: targetPath, error: error || "unknown" });
  }

  // 逆序删除本次创建的文件
  for (var i = journal.createdFiles.length - 1; i >= 0; i -= 1) {
    var fileResult = await util.removeFileStrict(journal.createdFiles[i]);
    if (!fileResult.ok || fileResult.stillExists) {
      fail(journal.createdFiles[i], fileResult.error || "still-exists");
    }
  }

  // 删除本次“新建”的会话目录：文件已在上一步删除，这里只做非递归 rmdir；
  // 非空（存在未跟踪文件）即失败并保留目录，绝不递归删除既有/未知数据。
  for (var s = journal.createdSessionDirs.length - 1; s >= 0; s -= 1) {
    try {
      await rmdir(journal.createdSessionDirs[s]);
    } catch (error) {
      if (error && error.code === "ENOENT") continue;
      if (error && (error.code === "ENOTEMPTY" || error.code === "EEXIST")) {
        fail(journal.createdSessionDirs[s], "会话目录非空（含未跟踪文件，已保留）");
      } else {
        fail(journal.createdSessionDirs[s], errTextSafe(error));
      }
    }
  }

  // 删除本次创建的空目录（从深到浅；非递归，避免误删未跟踪数据）
  var dirs = journal.createdDirs.slice().sort(function (a, b) {
    return b.length - a.length;
  });
  for (var d = 0; d < dirs.length; d += 1) {
    try {
      await rmdir(dirs[d]);
    } catch (error) {
      if (error && error.code === "ENOENT") continue; // 已不存在 = 清理成功
      if (error && (error.code === "ENOTEMPTY" || error.code === "EEXIST")) {
        fail(dirs[d], "目录非空（可能含未跟踪文件，已保留）");
      } else {
        fail(dirs[d], errTextSafe(error));
      }
    }
  }

  // ── workspace.json：只回滚本次确实写过的变更 ─────────────────────────────
  var registryAction = "untouched";
  if (journal.registryWriteAttempted !== true) {
    // 本次恢复从未尝试写注册表：保持原样。只做只读核对，发现外部变化时警告而不修改。
    if (journal.registryState === "existed") {
      try {
        var currentRegistry = await util.readWorkspaceRegistry(paths.workspaceRegistryPath);
        if (!currentRegistry.known) {
          warnings.push({ path: paths.workspaceRegistryPath, error: "未由本次恢复写入；当前状态不可读，保持原样" });
        } else if (currentRegistry.sha256 !== journal.registrySha256) {
          warnings.push({ path: paths.workspaceRegistryPath, error: "本次未写注册表，但文件与恢复前快照不同（可能为外部修改）；按约定不修改" });
        }
      } catch (error) {
        warnings.push({ path: paths.workspaceRegistryPath, error: "核对未写入的注册表失败（保持原样）：" + errTextSafe(error) });
      }
    }
  } else if (journal.registryState === "existed") {
    try {
      if (typeof journal.registryText !== "string") throw new Error("缺少恢复前 registry 原文快照");
      await util.writeFileAtomic(paths.workspaceRegistryPath, journal.registryText, { mode: 0o600 });
      var restoredText = await readFile(paths.workspaceRegistryPath, "utf8");
      var restoredSha = util.sha256Buffer(Buffer.from(restoredText, "utf8"));
      if (restoredText !== journal.registryText || (journal.registrySha256 && restoredSha !== journal.registrySha256)) {
        fail(paths.workspaceRegistryPath, "回滚后的 workspace.json 与恢复前原文/SHA 不一致");
      } else {
        registryAction = "restored";
      }
    } catch (error) {
      fail(paths.workspaceRegistryPath, errTextSafe(error));
    }
  } else if (journal.registryState === "absent") {
    try {
      var registryRemove = await util.removeFileStrict(paths.workspaceRegistryPath);
      if (!registryRemove.ok || registryRemove.stillExists) {
        fail(paths.workspaceRegistryPath, registryRemove.error || "still-exists");
      } else {
        registryAction = "removed";
      }
    } catch (error) {
      fail(paths.workspaceRegistryPath, errTextSafe(error));
    }
  } else {
    // 原状态未知：禁止写回滚；绝不为了“干净”而删除一个可能原本存在的注册表。
    fail(paths.workspaceRegistryPath, "原 workspace.json 状态未知，禁止回滚写入；需人工核对");
  }

  // staging 属于临时区；清理失败只作为警告记录（不谎称已清理），不影响目标回滚判定
  var stagingResult = await util.removeTreeStrict(journal.stagingDir);
  if (!stagingResult.ok || stagingResult.stillExists) {
    warnings.push({ path: journal.stagingDir, error: stagingResult.error || "still-exists" });
  }

  var targetMutated =
    journal.createdFiles.length > 0 ||
    journal.createdDirs.length > 0 ||
    journal.createdSessionDirs.length > 0 ||
    journal.registryWriteAttempted === true;
  var registryUnknown = journal.registryState === "unknown";
  // 明确验收语义：原状态未知时不得报告 rolledBack:true（即使本次尚未产生写入）。
  var rolledBack = failures.length === 0 && !registryUnknown;
  var messages = [];
  for (var f = 0; f < failures.length; f += 1) messages.push("回滚未完成：" + failures[f].path + "：" + failures[f].error);
  for (var w = 0; w < warnings.length; w += 1) messages.push("回滚警告/临时区未确认：" + warnings[w].path + "：" + warnings[w].error);
  return {
    rolledBack: rolledBack,
    noTargetChanges: !targetMutated,
    registryUnknown: registryUnknown,
    registryWriteAttempted: journal.registryWriteAttempted === true,
    registryAction: registryAction,
    failures: failures,
    warnings: warnings,
    messages: messages,
    errors: errors,
    registrySnapshotPath: journal.registrySnapshotPath || null,
  };
}

function errTextSafe(error) {
  try {
    return util.errText(error);
  } catch (_) {
    return "unknown";
  }
}

/**
 * 执行恢复。internal 来自 inspectBackup；
 * options = { onProgress?: function, crossVersionConfirm?: boolean }。
 *
 * r17 版本规则：
 *   · exact：沿用原同版本恢复流程，不要求额外跨版本确认；
 *   · cross-version（预览 level=core-mismatch）：必须显式传入 crossVersionConfirm:true，
 *     并在任何 staging 解压/目录创建/目标写入之前逐字段复核冻结版本元组；
 *   · 其余（格式不兼容/版本未知）：拒绝。
 * 跨版本确认由本函数独立校验，不依赖路由或前端；confirm 或前端自报字段
 * 以及前端声称的“已确认”都不能替代。
 * 返回报告（ok:true/false，含 rollback 信息）；致命参数错误抛带 code 的错误。
 */
export async function executeRestore(runtime, internal, options) {
  var settings = options || {};
  var paths = runtime.paths;
  var logger = runtime.logger;
  var manifest = internal.manifest;
  var mapping = internal.mapping;
  // 进度回调优先使用 startJob 传入的 onProgress（否则界面会一直停在排队状态）
  var progress =
    typeof settings.onProgress === "function"
      ? settings.onProgress
      : typeof runtime.onProgress === "function"
        ? runtime.onProgress
        : function () {};

  if (!internal || internal.canRestore !== true || (Array.isArray(internal.conflicts) && internal.conflicts.length > 0)) {
    throw util.errorWithCode("RESTORE_PREVIEW_INVALID", "预览结果不可恢复（存在冲突或预览无效），请重新预览", 409);
  }
  var restoreMode =
    internal.restoreMode === fmt.RESTORE_MODE_CROSS_VERSION || internal.versionLevel === "core-mismatch"
      ? fmt.RESTORE_MODE_CROSS_VERSION
      : fmt.RESTORE_MODE_EXACT;
  // 跨版本确认是独立门槛：即使路由漏检、前端伪造“已确认”，这里也必须拒绝。
  if (restoreMode === fmt.RESTORE_MODE_CROSS_VERSION && settings.crossVersionConfirm !== true) {
    throw util.errorWithCode(
      "CROSS_VERSION_CONFIRM_REQUIRED",
      "本次预览属于跨版本恢复：必须逐项阅读风险并显式提交 crossVersionConfirm:true 后才允许恢复（confirm:true 或前端自报字段都不能替代）",
      409
    );
  }
  // 执行前重新计算版本关系，并与预览时冻结的完整版本元组逐字段比较。
  var targetVersionsNow = util.collectVersionInfo(paths);
  var versionNow = fmt.describeVersionComparison(manifest.source, targetVersionsNow);
  var modeNow =
    versionNow.level === "exact"
      ? fmt.RESTORE_MODE_EXACT
      : versionNow.level === "core-mismatch"
        ? fmt.RESTORE_MODE_CROSS_VERSION
        : null;
  if (modeNow === null) {
    throw util.errorWithCode(
      versionNow.level === "format-mismatch" ? "BACKUP_FORMAT_INCOMPATIBLE" : "BACKUP_VERSION_UNKNOWN",
      "执行前复核：版本关系或数据格式已不可确认，禁止恢复（请重新预览）：" + versionNow.warnings.join("；"),
      409
    );
  }
  var frozenTuple =
    internal.versionTuple && typeof internal.versionTuple === "object"
      ? internal.versionTuple
      : fmt.versionTupleOf(manifest.source, internal.targetVersions || {});
  var tupleNow = fmt.versionTupleOf(manifest.source, targetVersionsNow);
  var tupleChanges = fmt.diffVersionTuples(frozenTuple, tupleNow);
  if (modeNow !== restoreMode || tupleChanges.length > 0) {
    var changeText = tupleChanges
      .map(function (item) {
        return item.label + "（预览 " + String(item.before) + " → 现在 " + String(item.after) + "）";
      })
      .join("；");
    throw util.errorWithCode(
      "RESTORE_VERSION_CHANGED",
      "执行前复核：恢复版本元组与预览不一致" +
        (modeNow !== restoreMode ? "（恢复模式 " + restoreMode + " → " + modeNow + "）" : "") +
        (changeText ? "：" + changeText : "") +
        "；请重新预览并重新确认",
      409
    );
  }
  var stage = "preflight";
  var rawProgress = progress;
  progress = function (phase, percent, message) {
    stage = phase;
    rawProgress(phase, percent, message);
  };
  progress("applying", 2, "复核备份包完整性");
  var resolvedNow = await util.resolveBackupFileInput(paths, internal.filePath);
  if (resolvedNow.path !== internal.filePath) {
    throw util.errorWithCode("BACKUP_CHANGED", "备份文件路径解析异常，请重新预览", 409);
  }
  var currentInfo = await stat(internal.filePath);
  if (!currentInfo.isFile() || (Number.isSafeInteger(internal.fileSize) && currentInfo.size !== internal.fileSize)) {
    throw util.errorWithCode("BACKUP_CHANGED", "备份文件大小或类型在预览后发生变化，请重新预览", 409);
  }
  var currentSha = await util.sha256File(internal.filePath);
  if (currentSha !== internal.sha256) {
    throw util.errorWithCode("BACKUP_CHANGED", "备份文件在预览后被修改，请重新预览", 409);
  }

  // ── 必须在任何 staging 解压、目录创建、目标写入之前重新检查目标 ──────────
  progress("verifying", 3, "重新检查目标状态");
  var targetNow = await readTargetState(paths);
  if (!targetNow.fresh) {
    throw util.errorWithCode(
      "RESTORE_PREVIEW_STALE",
      "目标实例在预览后不再全新（" + targetNow.freshReasons.join("；") + "），请重新预览后再决定",
      409
    );
  }
  if (!fingerprintEqual(internal.targetFingerprint, targetNow.targetFingerprint)) {
    throw util.errorWithCode(
      "RESTORE_PREVIEW_STALE",
      "目标状态在预览后发生变化（会话/工作区/归档/置顶/registry 有变化），请重新预览",
      409
    );
  }
  var mappingNow = await buildTargetMapping(paths, internal.sourcePaths || []);
  if (JSON.stringify(mappingNow.mapping) !== JSON.stringify(internal.mapping)) {
    throw util.errorWithCode("RESTORE_PREVIEW_STALE", "恢复路径映射在预览后发生变化，请重新预览", 409);
  }
  var conflictsNow = await collectRestoreConflicts(runtime, manifest, internal.mapping, targetNow);
  if (conflictsNow.conflicts.length > 0) {
    throw util.errorWithCode(
      "RESTORE_PREVIEW_STALE",
      "目标出现新的冲突（" + conflictsNow.conflicts.slice(0, 3).join("；") + "），请重新预览",
      409
    );
  }

  await util.ensureDir(paths.stagingRoot);
  var jobId = "restore-" + util.randomSuffix();
  var stagingDir = join(paths.stagingRoot, jobId);
  var journal = {
    stagingDir: stagingDir,
    createdFiles: [],
    createdDirs: [],
    createdSessionDirs: [],
    // workspace.json 原始状态必须是三态：unknown 既不是 existed 也不是 absent。
    // 在读取确认之前，任何失败都不允许回滚去删除/重写注册表。
    registryState: "unknown",
    registryText: null,
    registrySha256: null,
    registrySnapshotPath: null,
    // 恢复计划生成的独立预期 registry（写入目标前冻结；复验不得再从目标读取）
    registryExpectedCanonical: null,
    registryExpected: null,
    // 在真正调用写注册表之前置 true；即使写入结果未知，回滚也按“可能已写”处理。
    registryWriteAttempted: false,
    registryWriteCompleted: false,
  };
  var skipped = [];

  try {
    // ── 1) 先读取原 workspace.json 三态；读取失败立即中止，不创建 staging/不写目标 ──
    var registryBefore = await util.readWorkspaceRegistry(paths.workspaceRegistryPath);
    if (!registryBefore.known) {
      throw util.errorWithCode(
        "RESTORE_REGISTRY_UNKNOWN",
        "无法确认目标 workspace.json 状态（fail closed，拒绝恢复）：" + (registryBefore.errors || []).join("；"),
        500
      );
    }
    journal.registryState = registryBefore.exists ? "existed" : "absent";
    journal.registryText = registryBefore.text;
    journal.registrySha256 = registryBefore.sha256;

    await util.ensureDir(stagingDir);
    progress("applying", 8, "解压并逐文件校验备份包");
    var extractOptions = {
      expectedHashes: fmt.expectedPayloadHashes(manifest),
      maxTotalBytes: fmt.MAX_BACKUP_BYTES,
      maxFileBytes: fmt.MAX_BACKUP_BYTES,
      onProgress: function (done, total) {
        var percent = 8 + Math.round((done / Math.max(1, total)) * 42);
        progress("applying", percent, "解压备份包");
      },
    };
    await extractZip(internal.filePath, stagingDir, extractOptions);

    // 安全备份目标 workspace.json（恢复前快照；全新实例通常只有默认空工作区记录）
    // ── 2) 原注册表快照：写盘 + 回读 + 字节/SHA 双重比对全部成功，才允许写目标数据 ──
    // 快照失败必须中止；不得再降级为 registrySnapshotPath=null 后继续恢复。
    progress("applying", 55, "保存目标当前工作区注册表快照");
    if (journal.registryState === "existed") {
      var rollbackDir = join(paths.stateDir, "rollback");
      var snapshotPath = join(rollbackDir, "pre-restore-" + jobId + "-workspace.json");
      try {
        // 目录创建、快照写入、回读和完整性检查全部在同一失败契约内：
        // rollback 路径是普通文件等创建失败也必须转换成 RESTORE_SNAPSHOT_FAILED，
        // 而不是把原始 EEXIST 漏给上层。
        await util.ensureDir(rollbackDir);
        await util.writeFileAtomic(snapshotPath, journal.registryText, { mode: 0o600 });
        var snapshotBytes = await readFile(snapshotPath);
        var snapshotText = snapshotBytes.toString("utf8");
        var snapshotSha = util.sha256Buffer(snapshotBytes);
        if (snapshotText !== journal.registryText || snapshotSha !== journal.registrySha256) {
          throw util.errorWithCode("RESTORE_SNAPSHOT_INVALID", "恢复前 registry 快照回读内容与原文不一致，已中止（目标数据未写入）", 500);
        }
        journal.registrySnapshotPath = snapshotPath;
      } catch (error) {
        if (error && error.code === "RESTORE_SNAPSHOT_INVALID") throw error;
        var snapshotFailure = util.errorWithCode(
          "RESTORE_SNAPSHOT_FAILED",
          "创建目录/写入/回读恢复前 registry 快照失败，已中止（目标数据未写入）：" + util.errText(error),
          500
        );
        snapshotFailure.cause = error;
        throw snapshotFailure;
      }
    }

    // 1) 创建目标工作区目录
    progress("applying", 58, "准备工作区目录");
    for (var m = 0; m < mapping.length; m += 1) {
      assertTargetAllowed(paths, mapping[m].to);
      await ensureDirTracked(mapping[m].to, journal.createdDirs);
    }

    // 2) 恢复会话日志（必要时重写 header.cwd）
    progress("applying", 62, "写入会话记录");
    var sessions = Array.isArray(manifest.contents.sessions) ? manifest.contents.sessions : [];
    var restoredSessions = 0;
    var sessionIds = {};
    for (var si = 0; si < sessions.length; si += 1) {
      var session = sessions[si];
      if (!session.complete) {
        skipped.push({ id: session.id, reason: session.incompleteReason || "备份时不完整" });
        continue;
      }
      var stagedSessionPath = join(stagingDir, session.file);
      if (!(await util.pathExists(stagedSessionPath))) throw util.errorWithCode("RESTORE_STAGING_MISSING", "staging 缺少会话文件：" + session.file, 500);
      var targetCwd = mappingLookup(mapping, session.cwd);
      if (targetCwd === null) throw util.errorWithCode("RESTORE_MAPPING_MISSING", "会话无目标工作区映射：" + session.id, 500);
      var sessionCompression = /\.zstd$/.test(session.file) ? "zstd" : "none";
      var sessionFileName = sessionCompression === "zstd" ? fmt.SESSION_LOG_BASENAME : "session.v4.jsonl";
      var projectDir = join(paths.sessionsDir, fmt.projectKey(targetCwd));
      var sessionDir = join(projectDir, fmt.encodeSegment(session.id));
      var logPath = join(sessionDir, sessionFileName);
      if (await util.pathExists(logPath)) throw util.errorWithCode("RESTORE_SESSION_CONFLICT", "目标会话已存在，拒绝覆盖：" + session.id, 409);
      // 记录 sessionDir 是否由本次恢复创建：回滚时只有“本次新建”的目录才参与目录清理；
      // 既有 sessionDir 只允许删除本次新写入的日志文件，绝不递归删除整个目录。
      var sessionDirExistedBefore = await util.pathExists(sessionDir);
      await ensureDirTracked(sessionDir, journal.createdDirs);
      var bytes = await readFile(stagedSessionPath);
      if (targetCwd !== session.cwd) {
        bytes = util.rewriteSessionCwd(bytes, sessionCompression, targetCwd);
      }
      await util.writeFileAtomic(logPath, bytes, { mode: 0o600 });
      journal.createdFiles.push(logPath);
      if (!sessionDirExistedBefore) journal.createdSessionDirs.push(sessionDir);
      restoredSessions += 1;
      sessionIds[session.id] = true;
      if (si % 10 === 0) progress("applying", 62 + Math.round(((si + 1) / Math.max(1, sessions.length)) * 8), "写入会话记录 " + (si + 1) + "/" + sessions.length);
    }

    // 3) 恢复附件
    progress("applying", 72, "写入附件");
    var attachments = Array.isArray(manifest.contents.attachments) ? manifest.contents.attachments : [];
    var restoredAttachments = 0;
    for (var ai = 0; ai < attachments.length; ai += 1) {
      var attachment = attachments[ai];
      var rel = attachment.entry.slice(fmt.ATTACHMENT_ENTRY_PREFIX.length);
      var dest = join(paths.attachmentsDir, rel);
      if (!util.isInsidePath(paths.attachmentsDir, dest)) throw util.errorWithCode("RESTORE_TARGET_UNSAFE", "附件目标越界：" + attachment.entry, 500);
      if (await util.pathExists(dest)) {
        var existingSha = await util.sha256File(dest);
        if (existingSha === attachment.sha256) continue;
        throw util.errorWithCode("RESTORE_FILE_CONFLICT", "目标附件已存在且内容不同：" + dest, 409);
      }
      await ensureDirTracked(dirname(dest), journal.createdDirs);
      await util.copyFileAtomic(join(stagingDir, attachment.entry), dest);
      journal.createdFiles.push(dest);
      restoredAttachments += 1;
    }

    // 4) 恢复工作区产出文件
    progress("applying", 78, "写入工作区产出文件");
    var workspaceFiles = Array.isArray(manifest.contents.workspaceFiles) ? manifest.contents.workspaceFiles : [];
    var restoredWorkspaceFiles = 0;
    for (var wi = 0; wi < workspaceFiles.length; wi += 1) {
      var group = workspaceFiles[wi];
      var groupTarget = mappingLookup(mapping, group.workspacePath);
      if (groupTarget === null) throw util.errorWithCode("RESTORE_MAPPING_MISSING", "工作区无目标映射：" + group.workspacePath, 500);
      for (var fi = 0; fi < group.files.length; fi += 1) {
        var fileDecl = group.files[fi];
        var targetFile = join(groupTarget, fileDecl.rel);
        if (!util.isInsidePath(groupTarget, targetFile)) throw util.errorWithCode("RESTORE_TARGET_UNSAFE", "工作区文件目标越界：" + fileDecl.rel, 500);
        if (await util.pathExists(targetFile)) {
          var same = (await util.sha256File(targetFile)) === fileDecl.sha256;
          if (same) continue;
          throw util.errorWithCode("RESTORE_FILE_CONFLICT", "目标文件已存在且内容不同：" + targetFile, 409);
        }
        await ensureDirTracked(dirname(targetFile), journal.createdDirs);
        // 用户可见目录禁止 copyfile/chmod（及可能的 fsync/rename）；目标已确认不存在，
        // 直接流式写入最终路径。只有 copyFileDirect 排他创建成功后，才通过 onCreated
        // 登记 journal；EEXIST/既有文件绝不登记、绝不删除。
        await util.copyFileDirect(join(stagingDir, fileDecl.entry), targetFile, {
          onCreated: function (createdPath) {
            journal.createdFiles.push(createdPath);
          },
        });
        restoredWorkspaceFiles += 1;
      }
    }

    // 5) 写回 workspace.json（最后一步；恢复后必须冷重启）
    progress("applying", 88, "写入工作区注册表");
    var registry = null;
    var skippedSessionIds = skipped.map(function (item) { return item.id; }).filter(function (id) { return typeof id === "string"; });
    if (manifest.contents.workspaceRegistry) {
      var registryBytes = await readFile(join(stagingDir, manifest.contents.workspaceRegistry.entry));
      var originalRegistry = JSON.parse(registryBytes.toString("utf8"));
      var rewrite = fmt.rewriteWorkspaceRegistry(originalRegistry, mapping, { skippedSessionIds: skippedSessionIds });
      if (!rewrite.ok) throw util.errorWithCode("RESTORE_REGISTRY_INVALID", "改写工作区注册表失败：" + rewrite.errors.join(","), 500);
      registry = rewrite.registry;
    } else {
      var built = fmt.buildWorkspaceRegistryFromManifest(manifest, mapping, randomUUID);
      if (!built.ok) throw util.errorWithCode("RESTORE_REGISTRY_INVALID", "构造工作区注册表失败：" + built.errors.join(","), 500);
      registry = fmt.pruneSkippedSessionReferences(built.registry, skippedSessionIds);
    }
    var registryCheck = fmt.validateWorkspaceRegistry(registry);
    if (!registryCheck.ok) throw util.errorWithCode("RESTORE_REGISTRY_INVALID", "恢复后的 workspace.json 校验失败：" + registryCheck.errors.join(","), 500);
    // 在写目标文件之前冻结“预期 registry”依据：后续复验不得重新读取目标文件当预期值。
    // 语义比较使用按键排序的 canonical JSON，覆盖 global/workspaceIds/tables/记录全部字段。
    var expectedRegistryText = JSON.stringify(registry, null, 2) + "\n";
    var expectedRegistryCanonical = canonicalRegistryJson(registry);
    journal.registryExpectedCanonical = expectedRegistryCanonical;
    journal.registryExpected = registry;
    // 在真正写之前置位：即使 writeFileAtomic 抛错、写入结果未知，回滚也按“可能已写”处理；
    // 若只在写成功后置位，失败时无法区分“没写”和“写了但报错”。
    journal.registryWriteAttempted = true;
    await util.writeFileAtomic(paths.workspaceRegistryPath, expectedRegistryText, { mode: 0o600 });
    journal.registryWriteCompleted = true;

    // 6) 复验（以已校验的 staging 为可信源，逐附件/工作区文件/会话事件复算）
    progress("applying", 94, "复验恢复结果");
    var verify = await verifyRestore(runtime, manifest, mapping, sessionIds, stagingDir, {
      registry: registry,
      canonical: expectedRegistryCanonical,
      source: "restore-plan",
    });
    if (!verify.ok) {
      throw util.errorWithCode("RESTORE_VERIFY_FAILED", "恢复后复验失败：" + verify.errors.join("；"), 500);
    }

    progress("done", 100, "恢复完成，请冷重启 DSHM");
    var stagingCleanup = await util.removeTreeStrict(stagingDir);
    var extraWarnings = (verify.warnings || []).concat(Array.isArray(manifest.warnings) ? manifest.warnings : []);
    if (!stagingCleanup.ok || stagingCleanup.stillExists) {
      extraWarnings.push("staging 清理未确认（可能残留临时目录）：" + stagingDir + "：" + (stagingCleanup.error || "still-exists"));
    }
    var crossVersionNotice =
      restoreMode === fmt.RESTORE_MODE_CROSS_VERSION
        ? "跨版本恢复写入及文件复验成功。此结果不代表目标核心已通过兼容性验收。必须立即冷重启，并在重启后核对会话、工作区、附件和文件。"
        : "";
    var baseReportText = buildRestoreReportText(restoredSessions, registry, restoredWorkspaceFiles, restoredAttachments, skipped);
    var report = {
      ok: true,
      jobId: jobId,
      needsColdRestart: true,
      restoreMode: restoreMode,
      crossVersion: restoreMode === fmt.RESTORE_MODE_CROSS_VERSION,
      versionLevel: versionNow.level,
      sourceVersions: fmt.pickVersionFields(manifest.source),
      targetVersions: fmt.pickVersionFields(targetVersionsNow),
      versionDifferences: versionNow.differences,
      crossVersionNotice: crossVersionNotice,
      stage: "done",
      restoredSessions: restoredSessions,
      restoredWorkspaces: Object.keys(registry.tables.workspaces).length,
      restoredWorkspaceFiles: restoredWorkspaceFiles,
      restoredAttachments: restoredAttachments,
      skipped: skipped,
      skippedSessionIds: skippedSessionIds,
      warnings: extraWarnings,
      verified: true,
      registryVerified: true,
      verifyWarnings: Array.isArray(verify.warnings) ? verify.warnings : [],
      mapping: mapping,
      registryPath: paths.workspaceRegistryPath,
      restoreSafetyRegistrySaved: journal.registryState === "existed",
      registrySnapshotPath: journal.registrySnapshotPath || null,
      reportText: crossVersionNotice ? baseReportText + "\n" + crossVersionNotice : baseReportText,
      finishedAt: util.nowIso(),
    };
    if (logger) logger.info("恢复完成：sessions=" + restoredSessions + " workspaces=" + report.restoredWorkspaces + " files=" + restoredWorkspaceFiles);
    return report;
  } catch (error) {
    var rollback = await rollbackRestore(runtime, journal, [util.errText(error)]);
    if (logger) logger.error("恢复失败并回滚：error=" + util.errText(error) + " rollback=" + JSON.stringify(rollback.messages));
    var failureText = "恢复失败：" + util.errText(error);
    if (rollback.rolledBack) {
      failureText += "\n已回滚到恢复前状态（文件/会话目录/目录/workspace.json 均已确认恢复或清理）。";
    } else if (rollback.noTargetChanges === true) {
      failureText += "\n未发生目标数据写入（staging/快照除外），未执行目标回滚。";
      if (rollback.registryUnknown) failureText += " 原 workspace.json 状态未知，未触碰该文件，需要人工核对。";
      for (var wf = 0; wf < (rollback.failures || []).length; wf += 1) {
        failureText += "\n- " + rollback.failures[wf].path + "（" + rollback.failures[wf].error + "）";
      }
    } else {
      failureText += "\n回滚未完成，目标可能已被部分修改，仍需冷重启并人工检查以下路径：";
      for (var ff = 0; ff < (rollback.failures || []).length; ff += 1) {
        failureText += "\n- " + rollback.failures[ff].path + "（" + rollback.failures[ff].error + "）";
      }
      if (rollback.registrySnapshotPath) failureText += "\n恢复前 registry 快照：" + rollback.registrySnapshotPath;
    }
    // 未能确认干净回滚时，目标可能已被本次恢复改变：必须如实要求冷重启，
    // 不能因为“恢复失败”就声称目标未变。
    var needsColdRestart = rollback.rolledBack !== true && rollback.noTargetChanges !== true;
    return {
      ok: false,
      jobId: jobId,
      restoreMode: restoreMode,
      crossVersion: restoreMode === fmt.RESTORE_MODE_CROSS_VERSION,
      versionLevel: versionNow.level,
      sourceVersions: fmt.pickVersionFields(manifest.source),
      targetVersions: fmt.pickVersionFields(targetVersionsNow),
      stage: stage,
      error: util.errText(error),
      code: error.code || "RESTORE_FAILED",
      rolledBack: rollback.rolledBack,
      rollbackFailures: rollback.failures || [],
      rollbackWarnings: rollback.warnings || [],
      rollbackMessages: rollback.messages,
      registrySnapshotPath: rollback.registrySnapshotPath || null,
      registryWriteAttempted: rollback.registryWriteAttempted === true,
      registryUnknown: rollback.registryUnknown === true,
      noTargetChanges: rollback.noTargetChanges === true,
      needsColdRestart: needsColdRestart,
      // 保留被包装错误的底层原因（JSON 友好的 text/code），便于区分快照目录创建失败
      // 与写入/回读失败；不把 Error 对象直接放进报告。
      cause: error && error.cause ? util.errText(error.cause) : null,
      causeCode: error && error.cause && error.cause.code ? String(error.cause.code) : null,
      reportText: failureText,
      finishedAt: util.nowIso(),
    };
  }
}

/** 递归按键排序，得到与 JSON 格式/键顺序无关的完整语义表示。 */
function canonicalRegistryValue(value) {
  if (Array.isArray(value)) return value.map(canonicalRegistryValue);
  if (value !== null && typeof value === "object") {
    var out = {};
    var keys = Object.keys(value).sort();
    for (var i = 0; i < keys.length; i += 1) out[keys[i]] = canonicalRegistryValue(value[keys[i]]);
    return out;
  }
  return value;
}

function canonicalRegistryJson(registry) {
  return JSON.stringify(canonicalRegistryValue(registry));
}

/** 只输出定位信息（工作区 id / 字段名），不转储聊天或凭据内容。 */
function describeRegistryDiff(expected, actual) {
  var parts = [];
  if (!expected || typeof expected !== "object" || !actual || typeof actual !== "object") return "内容不同";
  var eg = expected.global && typeof expected.global === "object" ? expected.global : {};
  var ag = actual.global && typeof actual.global === "object" ? actual.global : {};
  var globalKeys = ["initialized", "workspaceIds", "defaultWorkspaceId", "archivedSessionIds", "pinnedSessionIds"];
  for (var g = 0; g < globalKeys.length; g += 1) {
    if (canonicalRegistryJson(eg[globalKeys[g]]) !== canonicalRegistryJson(ag[globalKeys[g]])) {
      parts.push("global." + globalKeys[g]);
    }
  }
  var et = expected.tables && expected.tables.workspaces && typeof expected.tables.workspaces === "object" ? expected.tables.workspaces : {};
  var at = actual.tables && actual.tables.workspaces && typeof actual.tables.workspaces === "object" ? actual.tables.workspaces : {};
  var expectedIds = Object.keys(et).sort();
  var actualIds = Object.keys(at).sort();
  var missing = expectedIds.filter(function (id) { return !Object.prototype.hasOwnProperty.call(at, id); });
  var extra = actualIds.filter(function (id) { return !Object.prototype.hasOwnProperty.call(et, id); });
  if (missing.length > 0) parts.push("缺少工作区 " + missing.slice(0, 3).join(","));
  if (extra.length > 0) parts.push("多出工作区 " + extra.slice(0, 3).join(","));
  for (var i = 0; i < expectedIds.length; i += 1) {
    var id = expectedIds[i];
    if (!Object.prototype.hasOwnProperty.call(at, id)) continue;
    if (canonicalRegistryJson(et[id]) !== canonicalRegistryJson(at[id])) parts.push("工作区内容不同 " + id);
  }
  return parts.length > 0 ? parts.slice(0, 6).join("；") : "内容不同";
}

/**
 * 从已校验 staging 重建预期 registry（用于测试入口或调用方未传执行期预期时）。
 * 这里只使用 staging 原始 registry + manifest 计划，不读取目标 workspace.json。
 */
async function buildExpectedRegistryFromStaging(manifest, mapping, stagingDir) {
  var decl = manifest && manifest.contents ? manifest.contents.workspaceRegistry : null;
  if (!decl || typeof decl.entry !== "string" || typeof decl.sha256 !== "string") {
    return { ok: false, reason: "manifest 缺少 workspaceRegistry 条目，无法从 staging 独立重建" };
  }
  try {
    var bytes = await readFile(join(stagingDir, decl.entry));
    if (util.sha256Buffer(bytes) !== decl.sha256) {
      return { ok: false, reason: "staging workspace.json SHA-256 与 manifest 不一致" };
    }
    var original = JSON.parse(bytes.toString("utf8"));
    var skippedSessionIds = Array.isArray(manifest.contents.sessions)
      ? manifest.contents.sessions.filter(function (item) { return item.complete !== true && typeof item.id === "string"; }).map(function (item) { return item.id; })
      : [];
    var rewrite = fmt.rewriteWorkspaceRegistry(original, mapping, { skippedSessionIds: skippedSessionIds });
    if (!rewrite.ok) return { ok: false, reason: "改写预期 registry 失败：" + rewrite.errors.join(",") };
    var check = fmt.validateWorkspaceRegistry(rewrite.registry);
    if (!check.ok) return { ok: false, reason: "预期 registry 结构校验失败：" + check.errors.join(",") };
    return {
      ok: true,
      registry: rewrite.registry,
      canonical: canonicalRegistryJson(rewrite.registry),
      source: "staging",
    };
  } catch (error) {
    return { ok: false, reason: "从 staging 重建预期 registry 失败：" + util.errText(error) };
  }
}

/**
 * 恢复后复验（P0）。
 *
 * 可信源：已解压并通过 expectedHashes 校验的 staging；manifest 只是“声明”，
 * 必须先通过 fmt.validateManifest 的结构校验，不能盲信未验证字段。
 * 复算内容：
 *   · 每个可恢复会话的事件数量与逐条事件文本（header 只允许 cwd 不同）；
 *   · 每个附件 / 工作区产出文件的最终尺寸与 SHA-256；
 *   · 目标 registry 必须完整等于本次执行计划（execution-plan 预期）或由 staging
 *     独立重建的预期；不能只做“可读/结构合法”检查。
 * 任何缺失、读取失败、哈希不一致、事件缺失/变化、registry 内容偏差都使复验失败。
 */
async function verifyRestore(runtime, manifest, mapping, restoredSessionIds, stagingDir, expectedRegistry) {
  var paths = runtime.paths;
  var errors = [];
  var warnings = [];

  var manifestCheck = fmt.validateManifest(manifest);
  if (!manifestCheck.ok) {
    return { ok: false, errors: ["manifest 结构校验失败：" + manifestCheck.errors.slice(0, 8).join(",")], warnings: [] };
  }

  var scan = null;
  try {
    scan = await scanSessionArtifacts(paths);
  } catch (error) {
    return { ok: false, errors: ["复验时扫描目标会话失败：" + util.errText(error)], warnings: [] };
  }
  var found = {};
  for (var i = 0; i < scan.artifacts.length; i += 1) found[scan.artifacts[i].id] = scan.artifacts[i];

  var expectedSessions = Array.isArray(manifest.contents.sessions) ? manifest.contents.sessions.filter(function (item) { return item.complete === true; }) : [];
  for (var s = 0; s < expectedSessions.length; s += 1) {
    var session = expectedSessions[s];
    var artifact = found[session.id];
    if (!artifact) {
      errors.push("复验时找不到会话：" + session.id);
      continue;
    }
    if (restoredSessionIds && restoredSessionIds[session.id] !== true) {
      errors.push("恢复结果未登记该会话：" + session.id);
      continue;
    }
    var expectedCompression = /\.zstd$/.test(String(session.file)) ? "zstd" : "none";
    if (artifact.compression !== expectedCompression) {
      errors.push("会话压缩类型与 manifest 不一致：" + session.id);
    }
    try {
      // 1) staging 可信副本：SHA/尺寸必须与 manifest 一致，并解析出完整事件
      var stagedPath = join(stagingDir, session.file);
      var stagedBytes = await readFile(stagedPath);
      var stagedSha = util.sha256Buffer(stagedBytes);
      if (stagedSha !== session.sha256) errors.push("staging 会话 SHA-256 与 manifest 不一致：" + session.id);
      if (stagedBytes.length !== session.size) errors.push("staging 会话尺寸与 manifest 不一致：" + session.id);
      var stagedView = util.sessionEventLines(stagedBytes, expectedCompression);
      if (!stagedView.ok || !stagedView.header) {
        errors.push("staging 会话事件无法完整解析：" + session.id + "：" + stagedView.errors.join(","));
        continue;
      }
      if (typeof session.events === "number" && stagedView.eventCount !== session.events) {
        errors.push("staging 事件数量与 manifest 不一致：" + session.id + "（" + stagedView.eventCount + " != " + session.events + "）");
      }
      if (typeof session.frames === "number" && stagedView.frameCount !== session.frames) {
        errors.push("staging zstd 帧数与 manifest 不一致：" + session.id + "（" + stagedView.frameCount + " != " + session.frames + "）");
      }

      // 2) 恢复后的目标会话：事件数量与逐条事件必须和 staging 完全一致
      var snapshot = await util.readStableFile(artifact.filePath, { retries: 0 });
      if (snapshot.stable !== true) errors.push("恢复后会话读取不稳定：" + session.id);
      var restoredView = util.sessionEventLines(snapshot.bytes, artifact.compression);
      if (!restoredView.ok || !restoredView.header) {
        errors.push("恢复后会话事件无法完整解析：" + session.id + "：" + restoredView.errors.join(","));
        continue;
      }
      if (restoredView.eventCount !== stagedView.eventCount) {
        errors.push("恢复后事件数量变化：" + session.id + "（" + restoredView.eventCount + " != " + stagedView.eventCount + "）");
      }
      var eventPairs = Math.min(restoredView.eventLines.length, stagedView.eventLines.length);
      for (var ev = 0; ev < eventPairs; ev += 1) {
        if (restoredView.eventLines[ev] !== stagedView.eventLines[ev]) {
          errors.push("恢复后事件内容变化：" + session.id + "（第 " + (ev + 1) + " 条事件）");
          break;
        }
      }
      var expectedCwd = mappingLookup(mapping, session.cwd);
      if (expectedCwd === null) {
        errors.push("恢复后会话无目标 cwd 映射：" + session.id);
      } else {
        // 逐字段比较，避免 JSON 键顺序不同造成假差异；只允许 cwd 不同。
        var headerChanged = false;
        for (var hk = 0; hk < fmt.SESSION_HEADER_ALLOWED_KEYS.length; hk += 1) {
          var headerKey = fmt.SESSION_HEADER_ALLOWED_KEYS[hk];
          if (headerKey === "cwd") continue;
          if (restoredView.header[headerKey] !== stagedView.header[headerKey]) headerChanged = true;
        }
        if (restoredView.header.cwd !== expectedCwd) headerChanged = true;
        if (headerChanged) errors.push("恢复后 header 除 cwd 外发生变化：" + session.id);
        if (expectedCwd === session.cwd && util.sha256Buffer(snapshot.bytes) !== stagedSha) {
          errors.push("无需重映射的会话恢复后字节不一致：" + session.id);
        }
      }
    } catch (error) {
      errors.push("复验会话失败：" + session.id + "：" + util.errText(error));
    }
  }

  // 3) 附件：staging 与最终目标都复算尺寸 + SHA-256
  var attachments = Array.isArray(manifest.contents.attachments) ? manifest.contents.attachments : [];
  for (var ai = 0; ai < attachments.length; ai += 1) {
    var attachment = attachments[ai];
    var attRel = String(attachment.entry).slice(fmt.ATTACHMENT_ENTRY_PREFIX.length);
    var attDest = join(paths.attachmentsDir, attRel);
    if (!util.isInsidePath(paths.attachmentsDir, attDest)) {
      errors.push("附件目标越界：" + attachment.entry);
      continue;
    }
    try {
      var stagedAtt = join(stagingDir, attachment.entry);
      var stagedAttInfo = await stat(stagedAtt);
      if (!stagedAttInfo.isFile()) {
        errors.push("staging 附件不是普通文件：" + attachment.entry);
      } else {
        if (stagedAttInfo.size !== attachment.size) errors.push("staging 附件尺寸与 manifest 不一致：" + attachment.entry);
        if ((await util.sha256File(stagedAtt)) !== attachment.sha256) errors.push("staging 附件 SHA-256 与 manifest 不一致：" + attachment.entry);
      }
      var destInfo = await stat(attDest);
      if (!destInfo.isFile()) {
        errors.push("恢复后附件不是普通文件：" + attachment.entry);
      } else {
        if (destInfo.size !== attachment.size) errors.push("恢复后附件尺寸不一致：" + attachment.entry);
        if ((await util.sha256File(attDest)) !== attachment.sha256) errors.push("恢复后附件 SHA-256 不一致：" + attachment.entry);
      }
    } catch (error) {
      errors.push("复验附件失败：" + attachment.entry + "：" + util.errText(error));
    }
  }

  // 4) 工作区产出文件：staging 与最终目标都复算尺寸 + SHA-256
  var workspaceFiles = Array.isArray(manifest.contents.workspaceFiles) ? manifest.contents.workspaceFiles : [];
  for (var wi = 0; wi < workspaceFiles.length; wi += 1) {
    var group = workspaceFiles[wi];
    var groupTarget = mappingLookup(mapping, group.workspacePath);
    if (groupTarget === null) {
      errors.push("复验时工作区无目标映射：" + group.workspacePath);
      continue;
    }
    for (var fi = 0; fi < group.files.length; fi += 1) {
      var fileDecl = group.files[fi];
      var targetFile = join(groupTarget, fileDecl.rel);
      if (!util.isInsidePath(groupTarget, targetFile)) {
        errors.push("工作区文件目标越界：" + fileDecl.rel);
        continue;
      }
      try {
        var stagedWs = join(stagingDir, fileDecl.entry);
        var stagedWsInfo = await stat(stagedWs);
        if (!stagedWsInfo.isFile()) {
          errors.push("staging 工作区文件不是普通文件：" + fileDecl.rel);
        } else {
          if (stagedWsInfo.size !== fileDecl.size) errors.push("staging 工作区文件尺寸与 manifest 不一致：" + fileDecl.rel);
          if ((await util.sha256File(stagedWs)) !== fileDecl.sha256) errors.push("staging 工作区文件 SHA-256 与 manifest 不一致：" + fileDecl.rel);
        }
        var targetInfo = await stat(targetFile);
        if (!targetInfo.isFile()) {
          errors.push("恢复后工作区文件不是普通文件：" + fileDecl.rel);
        } else {
          if (targetInfo.size !== fileDecl.size) errors.push("恢复后工作区文件尺寸不一致：" + fileDecl.rel);
          if ((await util.sha256File(targetFile)) !== fileDecl.sha256) errors.push("恢复后工作区文件 SHA-256 不一致：" + fileDecl.rel);
        }
      } catch (error) {
        errors.push("复验工作区文件失败：" + fileDecl.rel + "：" + util.errText(error));
      }
    }
  }

  // 5) 注册表复验：必须与执行计划/ staging 独立重建的完整内容一致，
  //    不能只检查“目标文件可读且结构合法”。
  var registryRead = await util.readWorkspaceRegistry(paths.workspaceRegistryPath);
  var expectedRegistryValue = null;
  if (expectedRegistry && typeof expectedRegistry === "object" && (expectedRegistry.canonical || expectedRegistry.registry)) {
    expectedRegistryValue = {
      ok: true,
      registry: expectedRegistry.registry || null,
      canonical: expectedRegistry.canonical || canonicalRegistryJson(expectedRegistry.registry),
      source: expectedRegistry.source || "caller",
    };
  } else {
    expectedRegistryValue = await buildExpectedRegistryFromStaging(manifest, mapping, stagingDir);
  }
  if (!expectedRegistryValue.ok) {
    errors.push("无法建立独立的预期 workspace.json 依据：" + (expectedRegistryValue.reason || "unknown"));
  }
  if (!registryRead.exists || registryRead.known !== true || registryRead.errors.length > 0) {
    errors.push("恢复后 workspace.json 不可读或结构异常");
  } else {
    var registry = registryRead.registry;
    if (expectedRegistryValue.ok) {
      var actualCanonical = canonicalRegistryJson(registry);
      if (actualCanonical !== expectedRegistryValue.canonical) {
        errors.push(
          "恢复后 workspace.json 内容与本次恢复计划不一致：" +
            describeRegistryDiff(expectedRegistryValue.registry, registry)
        );
      }
    }
    var table = registry.tables.workspaces;
    var environments = fmt.isObject(registry.tables.environments) ? registry.tables.environments : null;
    for (var id in table) {
      if (!Object.prototype.hasOwnProperty.call(table, id)) continue;
      var record = table[id];
      var recordPath = fmt.workspacePathOfRecord(record, environments);
      if (!fmt.isAbsolutePosixPath(recordPath)) errors.push("工作区路径非法：" + id);
      else if (!(await util.isDirectory(recordPath))) warnings.push("工作区目录尚不存在（会话目录会在首次使用前由系统创建）：" + recordPath);
      if (!Array.isArray(record.sessionIds)) errors.push("工作区 sessionIds 缺失：" + id);
    }
  }
  return { ok: errors.length === 0, errors: errors, warnings: warnings };
}

function buildRestoreReportText(sessions, registry, files, attachments, skipped) {
  var lines = [];
  lines.push("恢复成功。");
  lines.push("- 会话：" + sessions + " 个");
  lines.push("- 工作区：" + Object.keys(registry.tables.workspaces).length + " 个");
  lines.push("- 工作区产出文件：" + files + " 个");
  lines.push("- 附件：" + attachments + " 个");
  if (skipped.length > 0) {
    lines.push("- 跳过的不完整/冲突会话：" + skipped.length + " 个（详见恢复报告）");
  }
  lines.push("");
  lines.push("必须冷重启：请划掉 DSHM 后台并重新打开应用，重启前不要新建会话，否则恢复的工作区注册表可能被运行中的实例覆盖。");
  return lines.join("\n");
}

// ── 只读检查入口（供 Node 24 行为测试；不写目标） ──────────────────────────
export async function inspectRestoreTargetForTests(paths) {
  return readTargetState(paths);
}

export async function buildTargetMappingForTests(paths, sourcePaths) {
  return buildTargetMapping(paths, sourcePaths);
}

// 只读复验函数没有副作用；导出给 Node 24 行为测试直接构造篡改场景。
// 生产路径仍只由 executeRestore 在 staging 存在时调用。
// expectedRegistry 省略时，registry 预期值由 staging + manifest 独立重建（不读目标）。
export async function verifyRestoreForTests(runtime, manifest, mapping, restoredSessionIds, stagingDir, expectedRegistry) {
  return verifyRestore(runtime, manifest, mapping, restoredSessionIds, stagingDir, expectedRegistry);
}
