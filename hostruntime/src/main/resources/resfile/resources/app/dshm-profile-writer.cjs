// One profile writer envelope, reentrant only with the current unguessable token.
// Queue workers carry the token explicitly; unrelated uninstall requests wait FIFO.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const tails = new Map();
const active = new Map();

/** 锁目录里的所有者元数据文件；新版本写 pid，崩溃后可立即判死。 */
const LOCK_OWNER_FILE = 'owner.json';
/** 旧版本留下、没有 owner.json 的空锁目录：超过这个年龄才视为陈旧锁。 */
const LEGACY_STALE_LOCK_MS = 30 * 60 * 1000;

function currentToken(profile) {
  const item = context.getStore();
  return item?.profile === path.resolve(profile) ? item.token : '';
}

function readLockOwner(lock) {
  if (typeof fs.readFileSync !== 'function') return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(lock, LOCK_OWNER_FILE), 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function processAlive(pid, profile) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return active.has(path.resolve(profile));
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM 说明进程存在但无权限发信号，仍按存活处理；ESRCH 才是真的死了。
    return !!(error && error.code === 'EPERM');
  }
}

/**
 * 清理陈旧锁并返回 true；持有者仍存活或无法确认时返回 false（绝不抢活锁）。
 *
 * 背景：端侧应用被杀/升级中断时可能留下空锁目录（旧版本没有 owner.json）。
 * 旧逻辑遇到 EEXIST 永久失败 ⇒ 之后所有插件安装都报 EEXIST，只能人工删目录。
 * 现在：新锁写 owner.json（pid），pid 已死立即回收；旧空锁超过 30 分钟回收；
 * 活进程或新创建且无法确认的锁一律保持原样，由调用方抛出原 EEXIST。
 */
function tryRecoverStaleLock(profile, lock) {
  if (typeof fs.statSync !== 'function') return false;
  let stat;
  try {
    stat = fs.statSync(lock);
  } catch {
    return false;
  }
  if (!stat.isDirectory()) return false;

  const owner = readLockOwner(lock);
  if (owner !== null && Number.isInteger(owner.pid)) {
    if (processAlive(owner.pid, profile)) return false;
    let entries = [];
    try {
      entries = fs.readdirSync(lock);
    } catch {
      return false;
    }
    // 只清理我们自己写出的 owner.json + 空目录，出现未知文件时保守放弃。
    if (entries.some((name) => name !== LOCK_OWNER_FILE)) return false;
    try {
      if (entries.includes(LOCK_OWNER_FILE)) fs.unlinkSync(path.join(lock, LOCK_OWNER_FILE));
      fs.rmdirSync(lock);
      console.error('[dshm-profile-writer] 已回收陈旧写锁（持有进程 ' + owner.pid + ' 已不存在）：' + lock);
      return true;
    } catch {
      return false;
    }
  }

  // 旧格式空锁：没有任何存活证据，只能按年龄判断，避免误抢另一进程正在用的锁。
  const age = Date.now() - Number(stat.mtimeMs || 0);
  if (!(age > LEGACY_STALE_LOCK_MS)) return false;
  let entries = [];
  try {
    entries = fs.readdirSync(lock);
  } catch {
    return false;
  }
  if (entries.length > 0) return false;
  try {
    fs.rmdirSync(lock);
    console.error('[dshm-profile-writer] 已回收陈旧写锁（旧版空锁，age=' + Math.floor(age / 1000) + 's）：' + lock);
    return true;
  } catch {
    return false;
  }
}

async function withProfileWriter(profile, operation, supplied = '') {
  profile = path.resolve(profile);
  const token = supplied || currentToken(profile);
  if (token && active.get(profile) === token) return operation();
  if (supplied && active.get(profile) !== supplied) throw new Error('Profile writer ownership expired');
  const previous = tails.get(profile) || Promise.resolve();
  let release;
  const tail = new Promise(resolve => { release = resolve; });
  tails.set(profile, tail);
  await previous;
  const lock = path.join(profile, '.dshm-writer-lock');
  const ownerFile = path.join(lock, LOCK_OWNER_FILE);
  let owns = false;
  let ownerWritten = false;
  let failure;
  try {
    const identity = crypto.randomUUID();
    const acquire = () => {
      try {
        fs.mkdirSync(lock);
      } catch (error) {
        if (!error || error.code !== 'EEXIST') throw error;
        if (!tryRecoverStaleLock(profile, lock)) throw error;
        fs.mkdirSync(lock);
      }
      owns = true;
      // 元数据写入失败不阻断安装（退化为旧式空锁），但成功时能立即回收崩溃锁。
      if (typeof fs.writeFileSync === 'function') {
        try {
          fs.writeFileSync(ownerFile, JSON.stringify({
            pid: process.pid,
            token: identity,
            startedAt: new Date().toISOString(),
          }), { encoding: 'utf8', flag: 'wx' });
          ownerWritten = true;
        } catch { /* 元数据写不出时继续持有空锁 */ }
      }
    };
    acquire();
    active.set(profile, identity);
    return await context.run({ profile, token: identity }, operation);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      if (owns) {
        active.delete(profile);
        if (ownerWritten && typeof fs.unlinkSync === 'function') {
          try {
            fs.unlinkSync(ownerFile);
          } catch (unlinkError) {
            if (!unlinkError || unlinkError.code !== 'ENOENT') throw unlinkError;
          }
        }
        fs.rmdirSync(lock);
      }
    } catch (cleanupError) {
      if (failure) failure.message += '; writer lock cleanup failed: ' + cleanupError.message;
      else throw cleanupError;
    } finally {
      release();
      if (tails.get(profile) === tail) tails.delete(profile);
    }
  }
}

function assertQueueOwnership(profile, token) {
  const owner = active.get(path.resolve(profile));
  if (owner && owner !== token) throw new Error('Profile update in progress; uninstall/install was not applied, retry after it finishes');
}

module.exports = { withProfileWriter, currentToken, assertQueueOwnership };
