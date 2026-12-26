'use strict';
/*
 * Host 侧恢复快照（P1/P2）。
 *
 * 仅在主 profile（ondevice）**成功就绪**后调用；写入：
 *   <DSH>/recovery/last-good/          最近一次健康启动的声明式配置快照（P1）
 *   <DSH>/recovery/checkpoints/slot-1..3/  3 个轮换槽位（P2，与 dsh-desktop 同思路）
 *   <DSH>/recovery/skip-next-healthy.json  恢复配置后的首次健康启动跳过轮换
 *
 * 快照只覆盖声明式配置（state.json + profile/home 的 patch/rows/package），
 * 不复制 node_modules、会话或工作区；Secret 保留在应用私有沙箱内。
 * 文件格式与 ArkTS 侧 hostruntime/src/main/ets/recovery/RecoveryController.ets 对齐。
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SNAPSHOT_VERSION = 1;
const SLOT_COUNT = 3;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

const SNAPSHOT_FILES = [
  { key: 'state.json', base: 'core', rel: 'state.json', limit: 1 * 1024 * 1024 },
  { key: 'profile/package.json', base: 'profile', rel: 'package.json', limit: 1 * 1024 * 1024 },
  { key: 'profile/cordis.patch.yml', base: 'profile', rel: 'cordis.patch.yml', limit: MAX_FILE_BYTES },
  { key: 'profile/.dshm-plugin-rows.yml', base: 'profile', rel: '.dshm-plugin-rows.yml', limit: 1 * 1024 * 1024 },
  { key: 'profile/.dsh-market/state.json', base: 'profile', rel: '.dsh-market/state.json', limit: 1 * 1024 * 1024 },
  { key: 'home/cordis.patch.yml', base: 'home', rel: 'cordis.patch.yml', limit: MAX_FILE_BYTES },
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function removeTree(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch (_e) { /* ignore */ }
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function sourcePath(ctx, item) {
  if (item.base === 'core') return path.join(ctx.baseDir, item.rel);
  if (item.base === 'profile') return path.join(ctx.profileDir, item.rel);
  return path.join(ctx.homeDir, item.rel);
}

function capture(ctx) {
  const buffers = new Map();
  const files = {};
  let coreVersion = '';
  for (const item of SNAPSHOT_FILES) {
    const source = sourcePath(ctx, item);
    let stat = null;
    try {
      stat = fs.statSync(source);
    } catch (_e) {
      stat = null;
    }
    if (!stat || !stat.isFile() || stat.size > item.limit) {
      files[item.key] = { present: false, sha256: '', size: 0 };
      continue;
    }
    try {
      const buf = fs.readFileSync(source);
      buffers.set(item.key, buf);
      files[item.key] = { present: true, sha256: sha256(buf), size: buf.length };
      if (item.key === 'state.json') {
        try {
          const parsed = JSON.parse(buf.toString('utf8'));
          coreVersion = typeof parsed.current === 'string' ? parsed.current : '';
        } catch (_e) { /* state 损坏时保持空 */ }
      }
    } catch (_e) {
      files[item.key] = { present: false, sha256: '', size: 0 };
    }
  }
  // state.json 尚未写入（直接启动最新已安装核心）时，使用 Host 实际启动的核心版本。
  if (!coreVersion && typeof ctx.coreVersion === 'string') {
    coreVersion = ctx.coreVersion;
  }
  return { buffers, manifest: { version: SNAPSHOT_VERSION, coreVersion, files } };
}

function readManifest(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    if (!parsed || parsed.version !== SNAPSHOT_VERSION || typeof parsed.files !== 'object' || parsed.files === null) {
      return null;
    }
    return parsed;
  } catch (_e) {
    return null;
  }
}

function sameFileMeta(a, b) {
  if (!a || !b) return false;
  if (Boolean(a.present) !== Boolean(b.present)) return false;
  if (!a.present) return true;
  return a.sha256 === b.sha256 && a.size === b.size;
}

function sameFiles(manifest, capturedManifest) {
  if (!manifest || !manifest.files) return false;
  for (const item of SNAPSHOT_FILES) {
    if (!sameFileMeta(manifest.files[item.key], capturedManifest.files[item.key])) return false;
  }
  // 核心版本变化时即使声明式文件碰巧相同也刷新快照，保证恢复页显示/校验的是实际版本。
  return String(manifest.coreVersion || '') === String(capturedManifest.coreVersion || '');
}

function writeSnapshotTemp(recoveryDir, captured, meta) {
  const temp = path.join(recoveryDir, `.snapshot-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  const filesDir = path.join(temp, 'files');
  ensureDir(filesDir);
  for (const item of SNAPSHOT_FILES) {
    if (!captured.manifest.files[item.key].present) continue;
    const target = path.join(filesDir, item.key);
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, captured.buffers.get(item.key), { mode: 0o600 });
  }
  const manifest = {
    ...captured.manifest,
    slot: meta.slot,
    reason: String(meta.reason || ''),
    created: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(temp, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return { temp, manifest };
}

function installSnapshot(temp, targetDir) {
  ensureDir(path.dirname(targetDir));
  removeTree(targetDir);
  fs.renameSync(temp, targetDir);
}

function skipMarkerPath(recoveryDir) {
  return path.join(recoveryDir, 'skip-next-healthy.json');
}

function writeSkipMarker(recoveryDir, reason) {
  if (!recoveryDir) return false;
  try {
    ensureDir(recoveryDir);
    const file = skipMarkerPath(recoveryDir);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({
      version: 1, reason: String(reason || 'restore'), createdAt: new Date().toISOString(),
    }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (_e) {
    return false;
  }
}

function consumeSkipMarker(recoveryDir, diag) {
  try {
    const file = skipMarkerPath(recoveryDir);
    if (!fs.existsSync(file)) return false;
    fs.rmSync(file, { force: true });
    if (typeof diag === 'function') {
      diag('恢复检查点后的首次健康启动：已消费 skip-next-healthy 标记，跳过本次快照轮换');
    }
    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * 检查点轮换 + last-good 写入。失败只记 diag，绝不抛给启动链。
 * @returns {{ok:boolean, skipped?:boolean, changed?:boolean, slot?:string, manifest?:object, error?:string}}
 */
function recordHealthyStart(opts = {}) {
  const recoveryDir = String(opts.recoveryDir || '').trim();
  const baseDir = String(opts.baseDir || '').trim();
  const homeDir = String(opts.homeDir || '').trim();
  const profileDir = String(opts.profileDir || '').trim();
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!recoveryDir || !baseDir || !homeDir || !profileDir) {
    return { ok: false, error: 'missing recovery paths' };
  }
  try {
    ensureDir(recoveryDir);
    if (consumeSkipMarker(recoveryDir, diag)) {
      return { ok: true, skipped: true, changed: false };
    }
    const ctx = { baseDir, homeDir, profileDir, coreVersion: String(opts.coreVersion || '') };
    const captured = capture(ctx);
    const checkpointsDir = path.join(recoveryDir, 'checkpoints');
    ensureDir(checkpointsDir);
    const slots = [];
    for (let i = 1; i <= SLOT_COUNT; i += 1) {
      slots.push(path.join(checkpointsDir, `slot-${i}`));
    }
    let changed = false;
    const existingSlot1 = readManifest(slots[0]);
    if (!existingSlot1 || !sameFiles(existingSlot1, captured.manifest)) {
      const prepared = writeSnapshotTemp(recoveryDir, captured, {
        slot: 'slot-1', reason: String(opts.reason || 'healthy-start'),
      });
      removeTree(slots[SLOT_COUNT - 1]);
      for (let i = SLOT_COUNT - 1; i >= 1; i -= 1) {
        if (fs.existsSync(slots[i - 1])) {
          fs.renameSync(slots[i - 1], slots[i]);
        }
      }
      fs.renameSync(prepared.temp, slots[0]);
      changed = true;
    }
    const lastGoodDir = path.join(recoveryDir, 'last-good');
    const existingLastGood = readManifest(lastGoodDir);
    if (!existingLastGood || !sameFiles(existingLastGood, captured.manifest)) {
      const prepared = writeSnapshotTemp(recoveryDir, captured, {
        slot: 'last-good', reason: String(opts.reason || 'healthy-start'),
      });
      installSnapshot(prepared.temp, lastGoodDir);
      changed = true;
    }
    return { ok: true, changed, slot: 'slot-1', manifest: captured.manifest };
  } catch (e) {
    const message = String(e && e.message ? e.message : e).slice(0, 200);
    diag(`恢复健康快照写入失败（不影响启动）：${message}`);
    return { ok: false, error: message };
  }
}

function safeModeMarkerPath(recoveryDir) {
  return path.join(recoveryDir, 'safe-mode.flag');
}

function isSafeModeActive(opts = {}) {
  if (String(opts.env && opts.env.DSHM_SAFE_MODE || '') === '1') return true;
  try {
    return Boolean(opts.recoveryDir) && fs.existsSync(safeModeMarkerPath(opts.recoveryDir));
  } catch (_e) {
    return false;
  }
}

module.exports = {
  SNAPSHOT_VERSION,
  SNAPSHOT_FILES,
  SLOT_COUNT,
  readManifest,
  writeSkipMarker,
  recordHealthyStart,
  safeModeMarkerPath,
  isSafeModeActive,
};
