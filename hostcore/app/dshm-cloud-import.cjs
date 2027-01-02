'use strict';
/**
 * dshm-cloud-import —— 云同步跨端导入（DSHM 自有宿主模块，2026-12-19）。
 *
 * 职责：把 ArkTS 侧从云端拉回来的同步单元（会话 / 附件 / 用户技能 / 工作区元数据）
 * 安全地落回本机：
 *   · 会话：校验 sha/大小，按核心 v4 头结构改写首帧 cwd（只动 header 行的 cwd），
 *           写到 `$DSH_HOME/sessions/<projectKey(cwd)>/<encodeSegment(sessionId)>/session[.vN].jsonl.zstd`；
 *   · 附件 / 技能：内容寻址/相对路径落位；目标已存在同内容跳过，不同内容**绝不覆盖**；
 *   · 技能按平台形态过滤（metadata.deviceForm 与本机不一致则跳过）；
 *   · 工作区：按官方 DSH workspace v3 结构合并 `$DSH_HOME/storages/workspace.json`
 *           （workspace 记录 + environments 目录记录；兼容旧 v2 并升级；追加会话 ID、
 *           合并归档/置顶），写前备份、写失败回滚；成功后提示冷重启。
 *
 * 纪律：只新增/跳过/拒绝，从不删除或覆盖用户已有文件；所有路径做穿越/排除面校验；
 * 与 `dshm-boot-rescue` 插件无关（不 require、不共享任何模块）。
 *
 * 纯 Node 内置模块（node:fs / node:path / node:crypto / node:zlib），可离线测试。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_ITEMS = 4000;
const ZSTD_MAGIC = 0xfd2fb528;

/* ────────────────────────── 核心编码规则（与 core 一致）──────────────────────── */

/** 会话 ID 单段编码（core dsh-session-persistence-jsonl format.encodeSegment 逐字同款）。 */
function encodeSegment(raw) {
  const s = String(raw === undefined || raw === null ? '' : raw);
  if (s.length === 0) throw new Error('cannot encode an empty path segment');
  if (s === '.') return '~002E';
  if (s === '..') return '~002E~002E';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch;
    else out += '~' + code.toString(16).toUpperCase().padStart(4, '0');
  }
  return out;
}

/** cwd → 项目目录名（core format.projectKey 逐字同款）。 */
function projectKey(cwd) {
  const s = String(cwd === undefined || cwd === null ? '' : cwd);
  if (s.length === 0) throw new Error('cannot encode an empty project path');
  let readable = '';
  let separatorRun = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0');
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

/** 会话规范文件名（与 core dsh-session-format sessionFormatLogFilename + .zstd 一致）。 */
function canonicalSessionFileName(version) {
  const v = Number.isFinite(version) ? Math.trunc(version) : 0;
  return (v <= 0 ? 'session.jsonl' : `session.v${v}.jsonl`) + '.zstd';
}

/* ────────────────────────── 路径安全 ────────────────────────── */

function isAbsolutePosix(p) {
  return typeof p === 'string' && p.length > 0 && p.startsWith('/') && !p.includes('\u0000');
}

function isSafeRel(rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.startsWith('/')) return false;
  const parts = rel.split('/');
  for (const p of parts) {
    if (!p || p === '.' || p === '..' || p.includes('\\') || p.includes('\u0000')) return false;
  }
  return true;
}

const EXCLUDED_NAMES = new Set(['.credentials.yaml', '.credentials', 'cache', 'cores', 'node_modules',
  'session_projcache', 'cost-meter', 'shots']);

function isExcludedName(name) {
  const n = String(name || '');
  if (!n) return true;
  if (n === '.credentials.yaml' || n.endsWith('.credentials.yaml') || n === '.credentials' || n.endsWith('p12') || n.endsWith('.pfx')) return true;
  if (EXCLUDED_NAMES.has(n)) return true;
  if (n.endsWith('.tmp') || n.endsWith('.stale') || n.startsWith('.dsh-mkdir-')) return true;
  return false;
}

function isSafeRelWithExclusions(rel) {
  if (!isSafeRel(rel)) return false;
  return !rel.split('/').some((p) => isExcludedName(p));
}

/* ────────────────────────── zstd 首帧改写 ────────────────────────── */

/**
 * 解析一个 zstd 帧（RFC 8878）的字节长度。失败返回 -1。
 * 只用于定位「首帧」边界：改 header 只需重压首帧，其余帧原样保留。
 */
function zstdFrameLength(buf, offset) {
  if (!buf || buf.length - offset < 4) return -1;
  if (buf.readUInt32LE(offset) !== ZSTD_MAGIC) return -1;
  let p = offset + 4;
  if (p >= buf.length) return -1;
  const fhd = buf[p++];
  const fcsFlag = fhd >> 6;
  const singleSegment = (fhd >> 5) & 1;
  const reserved = (fhd >> 3) & 1;
  const checksumFlag = (fhd >> 2) & 1;
  const dictIdFlag = fhd & 3;
  if (reserved) return -1;
  if (!singleSegment) p += 1;
  p += [0, 1, 2, 4][dictIdFlag];
  let fcsSize = 0;
  if (fcsFlag === 0) fcsSize = singleSegment ? 1 : 0;
  else if (fcsFlag === 1) fcsSize = 2;
  else if (fcsFlag === 2) fcsSize = 4;
  else fcsSize = 8;
  p += fcsSize;
  if (p > buf.length) return -1;
  for (let guard = 0; guard < 100000; guard++) {
    if (p + 3 > buf.length) return -1;
    const bh = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    const last = bh & 1;
    const type = (bh >> 1) & 3;
    const size = bh >>> 3;
    p += 3;
    if (type === 1) p += 1;
    else p += size;
    if (p > buf.length) return -1;
    if (last) break;
  }
  if (checksumFlag) p += 4;
  if (p > buf.length) return -1;
  return p;
}

function compressZstdFrame(text) {
  if (typeof zlib.zstdCompressSync !== 'function') {
    throw new Error('当前 Node 不支持 zstd（需要 node:zlib zstdCompressSync）');
  }
  try {
    return zlib.zstdCompressSync(Buffer.from(text, 'utf8'), {
      params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 },
    });
  } catch (e) {
    // 常量不可用时退回默认参数（读端不强制校验和）
    return zlib.zstdCompressSync(Buffer.from(text, 'utf8'));
  }
}

/**
 * 改写会话日志首行 header 的 cwd（首帧重压，其余帧字节原样保留；明文 jsonl 直接替换首行）。
 * 校验：header 必须是 JSON 对象；`id` 与 sessionId 一致；若带 `version` 必须等于 formatVersion。
 *
 * @param {Buffer} buffer 原始日志字节
 * @param {{ version: number, sessionId: string, targetCwd: string }} opts
 * @returns {{ buffer: Buffer, changed: boolean, header: object }}
 */
function rewriteSessionHeader(buffer, opts) {
  const version = Number(opts.version);
  const sessionId = String(opts.sessionId);
  const targetCwd = String(opts.targetCwd);
  if (!isAbsolutePosix(targetCwd)) throw new Error('目标工作目录必须是绝对 POSIX 路径');
  const isZstd = buffer.length >= 4 && buffer.readUInt32LE(0) === ZSTD_MAGIC;
  const applyHeader = (headerText, restText) => {
    let header;
    try {
      header = JSON.parse(headerText);
    } catch (e) {
      throw new Error('会话 header 不是合法 JSON');
    }
    if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('会话 header 必须是对象');
    if (typeof header.id !== 'string' || header.id.length === 0) throw new Error('会话 header 缺少 id');
    if (header.id !== sessionId) throw new Error(`会话 header id 不匹配（期望 ${sessionId}，实际 ${header.id}）`);
    if (typeof header.version === 'number' && Number.isFinite(header.version) && header.version !== version) {
      throw new Error(`会话 header version 与记录不一致（header=${header.version}，记录=${version}）`);
    }
    if (header.cwd !== undefined && !isAbsolutePosix(String(header.cwd))) throw new Error('会话 header cwd 非法');
    if (header.cwd === targetCwd) {
      return { changed: false, header, text: headerText, restText };
    }
    const next = { ...header, cwd: targetCwd };
    return { changed: true, header: next, text: JSON.stringify(next), restText };
  };
  if (isZstd) {
    const firstLen = zstdFrameLength(buffer, 0);
    if (firstLen <= 0) throw new Error('会话 zstd 首帧结构非法');
    let firstText;
    try {
      firstText = zlib.zstdDecompressSync(buffer.subarray(0, firstLen)).toString('utf8');
    } catch (e) {
      throw new Error('会话 zstd 首帧解压失败：' + String(e && e.message ? e.message : e));
    }
    const nl = firstText.indexOf('\n');
    const headerText = nl >= 0 ? firstText.slice(0, nl) : firstText;
    const restText = nl >= 0 ? firstText.slice(nl + 1) : '';
    const res = applyHeader(headerText, restText);
    if (!res.changed) return { buffer, changed: false, header: res.header };
    const nextFirst = res.text + (nl >= 0 ? '\n' + res.restText : '');
    const newFrame = compressZstdFrame(nextFirst);
    const tail = buffer.subarray(firstLen);
    return { buffer: Buffer.concat([newFrame, tail]), changed: true, header: res.header };
  }
  const text = buffer.toString('utf8');
  const nl = text.indexOf('\n');
  const headerText = nl >= 0 ? text.slice(0, nl) : text;
  const restText = nl >= 0 ? text.slice(nl + 1) : '';
  const res = applyHeader(headerText, restText);
  if (!res.changed) return { buffer, changed: false, header: res.header };
  const next = res.text + (nl >= 0 ? '\n' + res.restText : '');
  return { buffer: Buffer.from(next, 'utf8'), changed: true, header: res.header };
}

/* ────────────────────────── 校验 / 落盘工具 ────────────────────────── */

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const chunk = Buffer.allocUnsafe(256 * 1024);
    while (true) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (n <= 0) break;
      hash.update(chunk.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function writeFileAtomic(target, data) {
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(target)}.tmp-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, target);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* ignore */ }
    throw e;
  }
}

function normalizeDeviceForm(value) {
  const form = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
  if (form === 'desktop' || form === '2in1' || form === 'pc') return 'desktop';
  if (form === 'phone' || form === 'tablet' || form === 'foldable') return form;
  return '';
}

function sessionDirHasLog(dir) {
  try {
    return fs.readdirSync(dir).some((f) => /^session(\.v[1-9][0-9]*)?\.jsonl(\.zstd)?$/.test(f));
  } catch (_) {
    return false;
  }
}

function safeTitle(raw) {
  const s = String(raw === undefined || raw === null ? '' : raw).trim();
  return s;
}

/* ────────────────────────── 工作区注册表合并 ────────────────────────── */

function isRecordObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 兼容官方 workspace v3（目录在 environments）与旧版 v2（记录直接带 path）。 */
function workspacePathOfRecord(record, environments) {
  if (!isRecordObject(record)) return '';
  if (typeof record.path === 'string' && record.path.length > 0) return record.path;
  const envId = record.defaultEnvironmentId;
  if (typeof envId !== 'string' || envId.length === 0 || !isRecordObject(environments)) return '';
  const env = environments[envId];
  if (!isRecordObject(env) || !Array.isArray(env.resources)) return '';
  for (const resource of env.resources) {
    if (isRecordObject(resource) && typeof resource.path === 'string' && resource.path.length > 0
      && (resource.kind === undefined || resource.kind === 'dir')) {
      return resource.path;
    }
  }
  return '';
}

/** 路径 → 本机工作区 ID（与 SyncPlanner.workspaceIdOf(projectKey(path)) 逐字同款）。 */
function workspaceIdOfPath(targetPath) {
  const pk = projectKey(targetPath);
  let h = 0x811c9dc5;
  for (let i = 0; i < pk.length; i += 1) {
    h ^= pk.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return `ws-${h.toString(16).padStart(8, '0')}`;
}

function nonEmptyDir(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    return fs.readdirSync(dir).length > 0;
  } catch (_) {
    return false;
  }
}

/** dshm-boot-rescue 重映射后的工作区目录（Download/<包名>/dshm-backup-restored/<name>）。 */
function restoredWorkspaceCandidates(publicDownload) {
  const base = String(publicDownload || '').trim();
  if (!base) return [];
  const root = path.join(base, 'dshm-backup-restored');
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name))
      .filter((dir) => nonEmptyDir(dir));
  } catch (_) {
    return [];
  }
}

/**
 * 旧版恢复（boot-rescue 把工作区落到 Download/.../dshm-backup-restored/<name>）后，
 * 云端拉取又按 wsId 在 imported-workspaces/<wsId> 建了空目录。若注册表里该 workspace
 * 的 id 正好等于某个恢复目录的路径哈希（恢复上传后确实如此），且 imported 目录为空，
 * 就把 environment 路径修回有文件的恢复目录。只做唯一精确匹配，歧义则不动。
 * @returns {{changed: boolean, repaired: string[]}}
 */
function repairRestoredWorkspacePaths(options) {
  const opts = options || {};
  const home = String(opts.home || '');
  const publicDownload = String(opts.publicDownload || '');
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const result = { changed: false, repaired: [] };
  if (!home || !publicDownload) return result;
  const importedRoot = path.join(home, 'imported-workspaces');
  const candidates = restoredWorkspaceCandidates(publicDownload);
  if (candidates.length === 0) return result;
  const loaded = loadWorkspaceRegistry(home);
  if (!loaded.exists) return result;
  const reg = loaded.registry;
  const table = reg.tables.workspaces;
  const environments = reg.tables.environments;
  const nowIso = new Date().toISOString();
  for (const id of Object.keys(table)) {
    const record = table[id];
    if (!isRecordObject(record)) continue;
    const oldPath = workspacePathOfRecord(record, environments);
    if (typeof oldPath !== 'string' || oldPath.length === 0) continue;
    if (!oldPath.startsWith(importedRoot + path.sep)) continue;
    if (nonEmptyDir(oldPath)) continue;
    /* 云端导入记录可能保留随机 UUID 作为 workspace id，而目录名/title 是 ws-<hash>；
     * 优先用 id 匹配，其次用 imported-workspaces/<ws-hash> 的末段匹配。 */
    const baseSegment = path.basename(oldPath);
    const wsKey = /^ws-[0-9a-f]{8}$/.test(id) ? id
      : (/^ws-[0-9a-f]{8}$/.test(baseSegment) ? baseSegment
        : (/^ws-[0-9a-f]{8}$/.test(String(record.title || '')) ? String(record.title) : ''));
    if (!wsKey) continue;
    const matches = candidates.filter((dir) => workspaceIdOfPath(dir) === wsKey);
    if (matches.length !== 1) continue;
    const target = matches[0];
    let updated = false;
    const env = isRecordObject(environments[record.defaultEnvironmentId])
      ? environments[record.defaultEnvironmentId] : null;
    if (env && Array.isArray(env.resources)) {
      const resource = env.resources.find((item) => isRecordObject(item)
        && item.path === oldPath && (item.kind === undefined || item.kind === 'dir'))
        || env.resources.find((item) => isRecordObject(item)
          && typeof item.path === 'string' && (item.kind === undefined || item.kind === 'dir'));
      if (resource) {
        resource.path = target;
        updated = true;
      }
    } else if (typeof record.path === 'string' && record.path === oldPath) {
      record.path = target;
      updated = true;
    }
    if (!updated) continue;
    record.updatedAt = nowIso;
    result.repaired.push(`${id}: ${oldPath} -> ${target}`);
    diag(`云同步恢复：工作区 ${id} 路径修正为恢复目录 ${target}`);
  }
  if (result.repaired.length > 0) {
    try {
      fs.writeFileSync(loaded.regPath + '.pre-restored-path-repair', loaded.originalText, 'utf8');
    } catch (_) { /* best-effort 备份 */ }
    writeFileAtomic(loaded.regPath, JSON.stringify(reg, null, 2) + '\n');
    result.changed = true;
  }
  return result;
}

/** 云端工作区 cwd 映射到 imported-workspaces/<wsId> 时，若本机存在同名哈希恢复目录则改指恢复目录。 */
function resolveRestoredCwd(home, publicDownload, wsId, cwd) {
  const importedRoot = path.join(home, 'imported-workspaces');
  if (!cwd.startsWith(importedRoot + path.sep)) return cwd;
  const rel = cwd.slice(importedRoot.length + 1);
  if (rel.includes(path.sep) || rel !== wsId) return cwd;
  const matches = restoredWorkspaceCandidates(publicDownload).filter((dir) => workspaceIdOfPath(dir) === wsId);
  return matches.length === 1 ? matches[0] : cwd;
}

function uniqueEnvironmentId(environments) {
  for (let i = 0; i < 32; i += 1) {
    const candidate = `env-${crypto.randomUUID()}`;
    if (!Object.prototype.hasOwnProperty.call(environments, candidate)) return candidate;
  }
  return `env-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

/**
 * 读取并规范化工作区注册表到官方 v3 形状：
 *   { unit:{name:'workspace',version:3},
 *     global:{...}, tables:{ workspaces:{...}, environments:{...} } }
 * 旧版 v2 记录（带 path）会补建对应 environment 并升级成 defaultEnvironmentId 形态，
 * 避免把 v2 记录直接混写进 v3 文件或生成缺 unit 头的非法文件。
 */
function loadWorkspaceRegistry(home) {
  const regPath = path.join(home, 'storages', 'workspace.json');
  let exists = false;
  let originalText = '';
  try {
    originalText = fs.readFileSync(regPath, 'utf8');
    exists = true;
  } catch (_) {
    exists = false;
  }
  const nowIso = new Date().toISOString();
  let registry;
  if (exists) {
    let parsed;
    try {
      parsed = JSON.parse(originalText);
    } catch (e) {
      throw new Error('workspace.json 不是合法 JSON，拒绝写入');
    }
    if (!isRecordObject(parsed)) throw new Error('workspace.json 顶层非法');
    if (!isRecordObject(parsed.tables)) parsed.tables = {};
    if (!isRecordObject(parsed.tables.workspaces)) parsed.tables.workspaces = {};
    if (!isRecordObject(parsed.tables.environments)) parsed.tables.environments = {};
    if (!isRecordObject(parsed.global)) parsed.global = {};
    if (!Array.isArray(parsed.global.workspaceIds)) parsed.global.workspaceIds = [];
    if (!Array.isArray(parsed.global.archivedSessionIds)) parsed.global.archivedSessionIds = [];
    if (!Array.isArray(parsed.global.pinnedSessionIds)) parsed.global.pinnedSessionIds = [];
    if (typeof parsed.global.initialized !== 'boolean') parsed.global.initialized = true;
    registry = parsed;
  } else {
    registry = {
      unit: { name: 'workspace', version: 3 },
      global: { initialized: true, workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] },
      tables: { workspaces: {}, environments: {} },
    };
  }
  /* 统一升级为 v3（官方 storageDomain 接受兼容 v2，但写入端不再产生旧结构）。 */
  registry.unit = { name: 'workspace', version: 3 };
  delete registry.version;
  const environments = registry.tables.environments;
  const table = registry.tables.workspaces;
  for (const id of Object.keys(table)) {
    const rec = table[id];
    if (!isRecordObject(rec)) continue;
    if (!Array.isArray(rec.sessionIds)) rec.sessionIds = [];
    if (typeof rec.title !== 'string') rec.title = '';
    if (typeof rec.createdAt !== 'string') rec.createdAt = nowIso;
    if (typeof rec.updatedAt !== 'string') rec.updatedAt = nowIso;
    const envOk = typeof rec.defaultEnvironmentId === 'string'
      && rec.defaultEnvironmentId.length > 0
      && isRecordObject(environments[rec.defaultEnvironmentId])
      && workspacePathOfRecord(rec, environments).length > 0;
    if (envOk) continue;
    if (typeof rec.path === 'string' && rec.path.length > 0) {
      const envId = uniqueEnvironmentId(environments);
      environments[envId] = {
        resources: [{ kind: 'dir', path: rec.path }],
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      };
      table[id] = {
        title: rec.title,
        defaultEnvironmentId: envId,
        sessionIds: rec.sessionIds,
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      };
    }
  }
  return { regPath, exists, originalText, registry };
}

/**
 * 执行云同步导入（同步函数，便于离线测试）。
 *
 * @param {{ home: string, deviceForm?: string, body: object }} options
 */
const nodeOs = require('node:os');

/** 目标 cwd 允许面：DSH_HOME、用户根、应用沙箱、临时目录（测试与暂存）。 */
function isAllowedTargetCwd(home, cwd) {
  const q = path.resolve(cwd);
  const roots = [home, '/storage/Users/currentUser', '/data/storage/el1/base', '/data/storage/el2/base', nodeOs.tmpdir()];
  for (const k of ['TMPDIR', 'HOME']) { if (process.env[k]) roots.push(process.env[k]); }
  for (const r of roots) {
    if (typeof r !== 'string' || r.length === 0) continue;
    const root = path.resolve(r);
    if (q === root || q.startsWith(root + path.sep)) return true;
  }
  return false;
}

/** 资产路径：绝对路径规范化后必须仍含 `dshm-sync-assets` 段（防 `..` 绕过子串检查）。 */
function isSyncAssetPath(p) {
  if (typeof p !== 'string' || p.length === 0 || !path.isAbsolute(p)) return false;
  return path.resolve(p).split(path.sep).includes('dshm-sync-assets');
}

function executeCloudImport(options) {
  const home = String(options && options.home ? options.home : '');
  if (!home) throw new Error('缺少 home');
  const body = options && options.body && typeof options.body === 'object' ? options.body : {};
  const items = Array.isArray(body.items) ? body.items : [];
  const wsInputList = Array.isArray(body.workspaces) ? body.workspaces : [];
  if (items.length > MAX_ITEMS) throw new Error('导入条目超过上限');
  const localForm = normalizeDeviceForm(options.deviceForm || process.env.DSHM_DEVICE_FORM || '');
  const publicDownload = String(options.publicDownload || process.env.DSHM_PUBLIC_DOWNLOAD || '');
  const outcomes = [];
  let needsRestart = false;

  /* 工作区映射（只信 workspaceId → cwd 绑定；目录名由 host 按 cwd 自行计算） */
  const workspaces = new Map();
  for (const raw of wsInputList) {
    if (!raw || typeof raw !== 'object') continue;
    const wsId = String(raw.workspaceId || '');
    let cwd = String(raw.cwd || '');
    cwd = resolveRestoredCwd(home, publicDownload, wsId, cwd);
    if (!wsId || !isAbsolutePosix(cwd)) {
      if (wsId) workspaces.set(wsId, { workspaceId: wsId, ok: false, reason: '目标目录非法', cwd: '', title: '' });
      continue;
    }
    if (!isAllowedTargetCwd(home, cwd)) {
      workspaces.set(wsId, { workspaceId: wsId, ok: false, reason: '目标目录越界', cwd: '', title: '' });
      continue;
    }
    let meta = null;
    if (typeof raw.meta === 'string' && raw.meta.length > 0) {
      try { meta = JSON.parse(raw.meta); } catch (_) { meta = null; }
    }
    if (meta !== null && (typeof meta !== 'object' || Array.isArray(meta))) meta = null;
    const title = safeTitle((meta && meta.title) || raw.title || path.basename(cwd));
    const entry = {
      workspaceId: wsId, ok: true, reason: '', cwd,
      title,
      meta: meta || {},
      importedSessionIds: [],
    };
    try {
      fs.mkdirSync(cwd, { recursive: true });
      const st = fs.statSync(cwd);
      if (!st.isDirectory()) throw new Error('目标不是目录');
      try { fs.accessSync(cwd, fs.constants.W_OK); } catch (_) { throw new Error('目标目录不可写'); }
    } catch (e) {
      entry.ok = false;
      entry.reason = '无法准备目标工作目录：' + String(e && e.message ? e.message : e);
    }
    workspaces.set(wsId, entry);
  }

  /* 逐项落盘 */
  for (const raw of items) {
    const item = raw && typeof raw === 'object' ? raw : {};
    const unitId = String(item.unitId || '');
    const kind = String(item.kind || '');
    const workspaceId = String(item.workspaceId || '');
    const sessionId = String(item.sessionId || '');
    const version = Number(item.version) || 0;
    const sha = String(item.sha256 || '').toLowerCase();
    const bytes = Number(item.bytes);
    const assetPath = String(item.assetPath || '');
    const push = (outcome, reason, targetPath) => outcomes.push({
      unitId, outcome, reason: String(reason || ''), targetPath: String(targetPath || ''),
    });

    try {
      if (!unitId) { push('failed', '缺少 unitId'); continue; }
      if (!/^[0-9a-f]{64}$/.test(sha)) { push('failed', '记录缺少有效校验值'); continue; }
      if (!Number.isSafeInteger(bytes) || bytes < 0) { push('failed', '记录字节数非法'); continue; }
      if (!isSyncAssetPath(assetPath)) { push('failed', '资产路径不在同步资产目录内'); continue; }
      let assetStat;
      try { assetStat = fs.statSync(assetPath); } catch (e) { push('failed', '资产不可读'); continue; }
      if (!assetStat.isFile() || assetStat.size !== bytes) { push('failed', '资产字节数不符'); continue; }

      if (kind === 'session') {
        const ws = workspaces.get(workspaceId);
        if (!ws) { push('failed', '工作区未映射（需先确认）'); continue; }
        if (!ws.ok) { push('failed', ws.reason || '工作区目标目录不可用'); continue; }
        if (!sessionId) { push('failed', '会话记录缺少 sessionId'); continue; }

        const assetBuf = fs.readFileSync(assetPath);
        if (assetBuf.length !== bytes) { push('failed', '资产字节数不符'); continue; }
        if (sha256Buffer(assetBuf) !== sha) { push('failed', '资产摘要与记录不一致'); continue; }

        let rewritten;
        try {
          rewritten = rewriteSessionHeader(assetBuf, { version, sessionId, targetCwd: ws.cwd });
        } catch (e) {
          push('failed', '会话校验失败：' + String(e && e.message ? e.message : e));
          continue;
        }
        const safeId = encodeSegment(sessionId);
        const projectDir = projectKey(ws.cwd);
        const fileName = canonicalSessionFileName(version);
        const targetDir = path.join(home, 'sessions', projectDir, safeId);
        const target = path.join(targetDir, fileName);
        if (fs.existsSync(target)) {
          let existing = null;
          try { existing = fs.readFileSync(target); } catch (_) { existing = null; }
          if (existing !== null && existing.equals(rewritten.buffer)) {
            push('skipped', '本机已存在同摘要文件', target);
            ws.importedSessionIds.push(sessionId);
          } else {
            push('failed', '本机已有内容不同的会话文件（不覆盖）', target);
          }
          continue;
        }
        writeFileAtomic(target, rewritten.buffer);
        let check = null;
        try { check = fs.readFileSync(target); } catch (_) { check = null; }
        if (check === null || !check.equals(rewritten.buffer)) {
          try { fs.rmSync(target, { force: true }); } catch (_) { /* ignore */ }
          push('failed', '落位后复验失败');
          continue;
        }
        needsRestart = true;
        ws.importedSessionIds.push(sessionId);
        push('ok', '', target);
        continue;
      }

      if (kind === 'attachment' || kind === 'skill') {
        if (workspaceId !== 'global' || !unitId.startsWith(`${kind}/global/`)) {
          push('failed', '路径不安全（单元标识非法）');
          continue;
        }
        const rel = unitId.slice(`${kind}/global/`.length);
        if (!isSafeRelWithExclusions(rel)) { push('failed', '路径不安全（含非法段）'); continue; }
        if (kind === 'skill') {
          const itemForm = normalizeDeviceForm(item.deviceForm || '');
          if (itemForm.length > 0 && localForm.length > 0 && itemForm !== localForm) {
            push('skipped', `平台不适用（技能用于 ${itemForm}，本机为 ${localForm}）`, '');
            continue;
          }
        }
        if (sha256File(assetPath) !== sha) { push('failed', '资产摘要与记录不一致'); continue; }
        const target = path.join(home, kind === 'attachment' ? 'attachments' : 'skills', rel);
        if (!target.startsWith(home + path.sep)) { push('failed', '目标路径越界'); continue; }
        if (fs.existsSync(target)) {
          let same = false;
          try {
            same = fs.statSync(target).size === bytes && sha256File(target) === sha;
          } catch (_) { same = false; }
          if (same) push('skipped', '本机已存在同摘要文件', target);
          else push('failed', '本机已有内容不同的文件（不覆盖）', target);
          continue;
        }
        const data = fs.readFileSync(assetPath);
        if (data.length !== bytes || sha256Buffer(data) !== sha) { push('failed', '资产摘要与记录不一致'); continue; }
        writeFileAtomic(target, data);
        needsRestart = true;
        push('ok', '', target);
        continue;
      }

      push('failed', '不支持的导入类型：' + kind);
    } catch (e) {
      push('failed', '导入异常：' + String(e && e.message ? e.message : e));
    }
  }

  /* 合并工作区注册表 */
  let registryError = '';
  const okWorkspaces = [...workspaces.values()].filter((w) => w.ok);
  if (okWorkspaces.length > 0) {
    try {
      const loaded = loadWorkspaceRegistry(home);
      const reg = loaded.registry;
      const table = reg.tables.workspaces;
      const environments = reg.tables.environments;
      const global = reg.global;
      const nowIso = new Date().toISOString();
      let changed = false;
      for (const ws of okWorkspaces) {
        const projectDir = projectKey(ws.cwd);
        const existingIds = Array.isArray(ws.meta.sessionIds) ? ws.meta.sessionIds.filter((x) => typeof x === 'string') : [];
        const ordered = [];
        for (const id of existingIds) {
          if (ordered.includes(id)) continue;
          if (!safeIdPresent(home, projectDir, id)) continue;
          ordered.push(id);
        }
        for (const id of ws.importedSessionIds) {
          if (!ordered.includes(id)) ordered.push(id);
        }
        /* 在本机找到同目录的记录（v3 从 environments 解析路径，v2 兼容 path） */
        let recordId = '';
        for (const id of Object.keys(table)) {
          if (workspacePathOfRecord(table[id], environments) === ws.cwd) { recordId = id; break; }
        }
        if (!recordId && isRecordObject(table[ws.workspaceId])
          && workspacePathOfRecord(table[ws.workspaceId], environments) === ws.cwd) {
          recordId = ws.workspaceId;
        }
        if (!recordId) {
          /* 选一个不冲突的 id，并按官方 v3 同时建 workspace + environment 记录 */
          let candidate = ws.workspaceId;
          let n = 2;
          while (Object.prototype.hasOwnProperty.call(table, candidate)) candidate = `${ws.workspaceId}-${n++}`;
          recordId = candidate;
          const envId = uniqueEnvironmentId(environments);
          environments[envId] = {
            resources: [{ kind: 'dir', path: ws.cwd }],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          table[recordId] = {
            title: ws.title || path.basename(ws.cwd),
            defaultEnvironmentId: envId,
            sessionIds: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          if (!global.workspaceIds.includes(recordId)) global.workspaceIds.push(recordId);
          changed = true;
        }
        const rec = table[recordId];
        if (!Array.isArray(rec.sessionIds)) rec.sessionIds = [];
        const beforeSessions = rec.sessionIds.length;
        for (const id of ordered) {
          if (!rec.sessionIds.includes(id)) rec.sessionIds.push(id);
        }
        if (rec.sessionIds.length !== beforeSessions) { rec.updatedAt = nowIso; changed = true; }
        if (ws.title && rec.title !== ws.title) { rec.title = ws.title; changed = true; }
        if (!global.workspaceIds.includes(recordId)) { global.workspaceIds.push(recordId); changed = true; }
        const archived = Array.isArray(ws.meta.archived) ? ws.meta.archived.filter((x) => typeof x === 'string') : [];
        for (const id of archived) {
          if (!global.archivedSessionIds.includes(id)) { global.archivedSessionIds.push(id); changed = true; }
        }
        const pinned = Array.isArray(ws.meta.pinned) ? ws.meta.pinned.filter((x) => typeof x === 'string') : [];
        for (const id of pinned) {
          if (global.archivedSessionIds.includes(id)) continue;
          if (!global.pinnedSessionIds.includes(id)) { global.pinnedSessionIds.push(id); changed = true; }
        }
      }
      if (changed) {
        fs.mkdirSync(path.dirname(loaded.regPath), { recursive: true });
        if (loaded.exists) {
          try { fs.writeFileSync(loaded.regPath + '.pre-cloud-import', loaded.originalText, 'utf8'); } catch (_) { /* backup best-effort */ }
        }
        const text = JSON.stringify(reg, null, 2) + '\n';
        const tmp = loaded.regPath + `.tmp-${process.pid}-${Date.now()}`;
        try {
          fs.writeFileSync(tmp, text, 'utf8');
          fs.renameSync(tmp, loaded.regPath);
        } catch (e) {
          try { fs.rmSync(tmp, { force: true }); } catch (_) { /* ignore */ }
          if (loaded.exists) {
            try { fs.writeFileSync(loaded.regPath, loaded.originalText, 'utf8'); } catch (_) { /* ignore */ }
          } else {
            try { fs.rmSync(loaded.regPath, { force: true }); } catch (_) { /* ignore */ }
          }
          throw e;
        }
        needsRestart = true;
      }
    } catch (e) {
      registryError = '合并工作区注册表失败：' + String(e && e.message ? e.message : e);
    }
  }

  const failed = outcomes.filter((o) => o.outcome === 'failed').length;
  return {
    ok: failed === 0 && registryError.length === 0,
    error: registryError,
    needsRestart,
    outcomes,
    workspaces: [...workspaces.values()].map((w) => ({
      workspaceId: w.workspaceId, cwd: w.cwd, title: w.title, ok: w.ok, reason: w.reason,
    })),
  };
}

function safeIdPresent(home, projectDir, sessionId) {
  try {
    const enc = encodeSegment(sessionId);
    return sessionDirHasLog(path.join(home, 'sessions', projectDir, enc));
  } catch (_) {
    return false;
  }
}

/* ────────────────────────── 回环路由 ────────────────────────── */

function sendJson(res, status, body) {
  if (res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw Object.assign(new Error('request body too large'), { statusCode: 413 });
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * 在 DSHM 宿主 webServer 上注册 `/dshm-cloud/import`（仅回环 + JSON + POST）。
 * @returns {boolean} 是否注册成功
 */
function registerCloudImport(ctx, options) {
  const opts = options || {};
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  try {
    if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return false;
    const home = String(opts.home || '');
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-cloud/import',
      auth: 'anonymous',
      handler: async (request, response) => {
        try {
          if (String(request.method || '').toUpperCase() !== 'POST') {
            response.writeHead(405, { allow: 'POST' });
            sendJson(response, 405, { ok: false, error: 'method not allowed' });
            return;
          }
          const addr = String((request.socket && request.socket.remoteAddress) || '');
          if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(addr)) {
            sendJson(response, 403, { ok: false, error: 'loopback only' });
            return;
          }
          /* 只校验回环不够：本机任何进程都能连回环。要求带 host-ready.json 里的 Host token。 */
          let expectedToken = '';
          try {
            const ready = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
            expectedToken = ready && typeof ready.token === 'string' ? ready.token : '';
          } catch (e) { expectedToken = ''; }
          let providedToken = '';
          try {
            const u0 = new URL(String(request.url || '/'), 'http://127.0.0.1');
            providedToken = String(u0.searchParams.get('token') || '');
          } catch (e) { providedToken = ''; }
          if (providedToken.length === 0 || providedToken.length !== expectedToken.length) {
            sendJson(response, 401, { ok: false, error: 'token required' });
            return;
          }
          let tokenDiff = 0;
          for (let ti = 0; ti < expectedToken.length; ++ti) tokenDiff |= (expectedToken.charCodeAt(ti) ^ providedToken.charCodeAt(ti));
          if (tokenDiff !== 0) {
            sendJson(response, 401, { ok: false, error: 'token required' });
            return;
          }
          const ctype = String((request.headers && request.headers['content-type']) || '').toLowerCase();
          if (!ctype.startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: 'application/json required' });
            return;
          }
          const text = await readBody(request, MAX_BODY_BYTES);
          let body;
          try { body = JSON.parse(text); } catch (_) {
            sendJson(response, 400, { ok: false, error: 'invalid json' });
            return;
          }
          const result = executeCloudImport({ home, deviceForm: opts.deviceForm || process.env.DSHM_DEVICE_FORM, body });
          sendJson(response, 200, result);
        } catch (e) {
          sendJson(response, e && e.statusCode ? e.statusCode : 500, {
            ok: false, error: String(e && e.message ? e.message : e),
          });
        }
      },
    });
    diag('云同步导入：/dshm-cloud/import 已注册');
    return true;
  } catch (e) {
    diag('云同步导入：注册异常 ' + String(e && e.message ? e.message : e));
    return false;
  }
}

module.exports = {
  encodeSegment,
  projectKey,
  canonicalSessionFileName,
  zstdFrameLength,
  rewriteSessionHeader,
  executeCloudImport,
  registerCloudImport,
  repairRestoredWorkspacePaths,
  resolveRestoredCwd,
  workspaceIdOfPath,
  normalizeDeviceForm,
  MAX_BODY_BYTES,
};
