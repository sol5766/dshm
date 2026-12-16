'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const OFFICE_NAME = /\.(docx?|xlsx?|pptx?|odt|ods|odp)$/i;
const ID = /^[a-f0-9-]{8,64}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const DEFAULT_MAX_FILE = 32 * 1024 * 1024;
const DEFAULT_CHUNK = 60000;
const MAX_JSON = 96 * 1024;
const MAX_BODY = 8192;

function sha(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); }
  catch { return null; }
}

async function writeJson(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await fsp.rename(temp, file);
}

async function shaFile(file) {
  return sha(await fsp.readFile(file));
}

async function cleanup(file) {
  try { await fsp.unlink(file); } catch { /* no file */ }
}

function create(options = {}) {
  const home = path.resolve(options.home || os.tmpdir());
  const root = path.join(home, 'office-transfer');
  const phoneFile = path.join(root, 'phone-job.json');
  const pcFile = path.join(root, 'pc-jobs.json');
  const snapshotRoot = path.join(root, 'pc-snapshots');
  const workspace = path.resolve(options.workspace || root);
  const deviceForm = String(options.deviceForm || options.mode || '').toLowerCase();
  const allowHostImport = options.allowHostImport ?? (deviceForm === 'desktop' || deviceForm === '2in1' || deviceForm === 'host');
  const maxFile = options.maxFileBytes ?? DEFAULT_MAX_FILE;
  const chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK;
  const pollMs = options.pollMs ?? 1000;
  const stabilityMs = options.stabilityMs ?? 500;
  const hostName = String(options.hostName || 'DSHM 电脑').slice(0, 80);
  const roots = [...new Set((options.roots || [workspace])
    .filter((value) => typeof value === 'string' && path.isAbsolute(value))
    .map((value) => path.resolve(value)))];
  const readConnection = typeof options.getConnection === 'function' ? options.getConnection : () => null;
  const diag = typeof options.diag === 'function' ? options.diag : () => {};

  let closed = false;
  let phoneJob = null;
  let pcJobs = [];
  const uploads = new Map();
  let hostQueue = Promise.resolve();
  let phoneBusy = false;
  let phoneTimer = null;
  let hostTimer = null;
  const checking = new Set();

  const connection = () => {
    const value = readConnection();
    return value && !value.closed && typeof value.officeRequest === 'function' ? value : null;
  };

  const ensureWithin = async (file) => {
    const real = await fsp.realpath(file);
    for (const candidate of roots) {
      let realRoot;
      try { realRoot = await fsp.realpath(candidate); }
      catch { realRoot = candidate; }
      if (inside(realRoot, real)) return real;
    }
    throw new Error('文件必须位于当前已授权工作区内');
  };

  const validLocalFile = async (file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file) || file.length > 4096 || /[\0\r\n]/.test(file)) {
      throw new Error('文件路径无效');
    }
    if (!OFFICE_NAME.test(file)) throw new Error('只支持 Office 文档');
    const real = await ensureWithin(path.resolve(file));
    const stat = await fsp.lstat(real);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('只能选择普通文件');
    if (stat.size > maxFile) throw new Error('文件超过传输大小上限');
    return real;
  };

  const phoneView = (job) => job ? {
    path: job.path,
    sourcePath: job.path,
    name: job.name,
    pcPath: job.pcPath || '',
    pcName: job.pcName || '',
    copy: job.copy || '',
    version: job.version == null ? null : job.version,
    state: job.state,
    message: job.message || '',
    size: job.size,
    ackedVersion: job.ackedVersion ?? -1,
  } : null;

  const persistPhone = async () => {
    await writeJson(phoneFile, { job: phoneJob });
  };

  const persistPc = async () => {
    await writeJson(pcFile, { jobs: pcJobs });
  };

  const connectionFailure = (error) => {
    const message = String(error && error.message ? error.message : error);
    if (/HTTP 404|office endpoint unavailable/.test(message)) return false;
    return true;
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function sendToPc(tunnel, payload) {
    const reply = await tunnel.officeRequest(payload);
    if (!reply || typeof reply !== 'object' || reply.ok !== true) {
      const message = reply && reply.error ? String(reply.error) : '电脑未受理请求';
      const error = new Error(message);
      error.logical = true;
      throw error;
    }
    return reply;
  }

  async function readPhoneFile(file) {
    const real = await validLocalFile(file);
    const data = await fsp.readFile(real);
    if (data.length > maxFile) throw new Error('文件超过传输大小上限');
    return { path: real, data, hash: sha(data) };
  }

  async function phoneSend(job) {
    const tunnel = connection();
    if (!tunnel) {
      job.state = 'offline';
      job.message = '电脑未连接，等待重新连接后自动发送';
      await persistPhone();
      return false;
    }
    let source;
    try {
      source = await fsp.readFile(job.path);
    } catch (error) {
      job.state = 'error';
      job.message = `无法读取原件：${error.message}`;
      await persistPhone();
      return false;
    }
    if (source.length !== job.size || sha(source) !== job.sha256) {
      job.state = 'error';
      job.message = '原件在发送前已变化，请重新开始接续';
      await persistPhone();
      return false;
    }
    let offer;
    try {
      offer = await sendToPc(tunnel, {
        op: 'offer', version: 1, transferId: job.id, name: job.name,
        size: source.length, sha256: job.sha256, sourceName: job.name,
      });
    } catch (error) {
      job.state = error.logical ? 'error' : (connectionFailure(error) ? 'offline' : 'error');
      job.message = error.logical ? `电脑未受理：${error.message}` : (job.state === 'offline' ? '连接中断，等待重新连接后重试发送' : `发送失败：${error.message}`);
      await persistPhone();
      return false;
    }
    if (offer.committed === true && typeof offer.path === 'string') {
      job.pcPath = offer.path;
      job.pcName = offer.pcName || job.pcName || '';
      job.pcPeerId = offer.peerId || job.pcPeerId || '';
      job.state = 'watching';
      job.message = '已发送到电脑，等待电脑保存';
      job.version = 0;
      job.ackedVersion = 0;
      await persistPhone();
      return true;
    }
    if (Number(offer.chunkBytes) !== chunkBytes && Number.isInteger(offer.chunkBytes) && offer.chunkBytes > 0) {
      throw new Error('电脑分块大小与本地不一致');
    }
    let offset = 0;
    try {
      while (offset < source.length) {
        if (!phoneJob || phoneJob !== job || closed) return false;
        const length = Math.min(chunkBytes, source.length - offset);
        const data = source.subarray(offset, offset + length);
        const progress = Math.floor((offset / Math.max(1, source.length)) * 100);
        job.message = `正在发送 ${progress}%`;
        if (phoneTimer === null) await persistPhone();
        await sendToPc(tunnel, {
          op: 'chunk', transferId: job.id, offset, length,
          data: data.toString('base64'),
        });
        offset += length;
      }
      const committed = await sendToPc(tunnel, {
        op: 'commit', transferId: job.id, size: source.length, sha256: job.sha256,
      });
      if (typeof committed.path !== 'string' || !path.isAbsolute(committed.path)) throw Object.assign(new Error('电脑未返回有效文件位置'), { logical: true });
      job.pcPath = committed.path;
      job.pcName = committed.pcName || job.pcName || '';
      job.pcPeerId = committed.peerId || job.pcPeerId || '';
      job.version = 0;
      job.ackedVersion = 0;
      job.state = 'watching';
      job.message = '已发送到电脑，等待电脑保存';
      await persistPhone();
      return true;
    } catch (error) {
      job.state = error.logical ? 'error' : (connectionFailure(error) ? 'offline' : 'error');
      job.message = error.logical ? `电脑未完成传输：${error.message}` : (job.state === 'offline' ? '传输中断，等待重新连接后重试' : `发送失败：${error.message}`);
      await persistPhone();
      return false;
    }
  }

  async function placeExclusive(temp, target) {
    try {
      await fsp.link(temp, target);
      await cleanup(temp);
      return true;
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      if (!['EPERM', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(error.code)) throw error;
      const data = await fsp.readFile(temp);
      const handle = await fsp.open(target, 'wx', 0o600);
      try { await handle.writeFile(data); await handle.sync(); }
      catch (writeError) { await handle.close().catch(() => {}); await cleanup(target); throw writeError; }
      await handle.close();
      await cleanup(temp);
      return true;
    }
  }

  async function allocateTarget(directory, stem, suffix, label) {
    for (let index = 0; index < 1000; index += 1) {
      const name = label + (index === 0 ? '' : ` (${index + 1})`) + suffix;
      const candidate = path.join(directory, name);
      if (!await fsp.stat(candidate).then(() => true, () => false)) return candidate;
    }
    throw new Error('无法分配新的副本文件名');
  }

  async function conflictCopy(job, rev, temp, reason) {
    const directory = path.dirname(job.path);
    const extension = path.extname(job.path);
    const stem = path.basename(job.path, extension);
    let placed = false;
    for (let index = 0; index < 1000 && !placed; index += 1) {
      const label = `${stem}-电脑编辑-电脑版本${rev.version}` + (index === 0 ? '' : ` (${index + 1})`);
      const candidate = path.join(directory, label + extension);
      placed = await placeExclusive(temp, candidate);
      if (placed) {
        job.copy = candidate;
        job.lastSavedSha = rev.sha256;
        job.version = rev.version;
        job.state = 'conflict';
        job.message = `${reason}；电脑版本 ${rev.version} 已另存为新副本，暂停自动覆盖`;
        return true;
      }
    }
    throw new Error('无法创建冲突副本');
  }

  async function applyRevision(job, rev, temp) {
    if (!job.copy) {
      const directory = path.dirname(job.path);
      const extension = path.extname(job.path);
      const stem = path.basename(job.path, extension);
      for (let index = 0; index < 1000; index += 1) {
        const label = `${stem}-电脑编辑` + (index === 0 ? '' : ` (${index + 1})`);
        const candidate = path.join(directory, label + extension);
        if (await placeExclusive(temp, candidate)) {
          job.copy = candidate;
          job.lastSavedSha = rev.sha256;
          job.version = rev.version;
          job.state = 'synced';
          job.message = `电脑版本 ${rev.version} 已保存为副本；原件未修改`;
          return true;
        }
      }
      throw new Error('无法创建电脑编辑副本');
    }
    let currentHash;
    try { currentHash = await shaFile(job.copy); }
    catch { currentHash = null; }
    if (currentHash !== job.lastSavedSha) {
      return conflictCopy(job, rev, temp, '手机副本已被修改或移除');
    }
    try {
      await fsp.rename(temp, job.copy);
    } catch (error) {
      if (await fsp.stat(temp).then(() => true, () => false)) {
        return conflictCopy(job, rev, temp, `无法安全替换原副本（${error.code || error.message}）`);
      }
      throw error;
    }
    if (await shaFile(job.copy) !== rev.sha256) {
      return conflictCopy(job, rev, temp, '副本校验不一致');
    }
    let note = '';
    try {
      const now = await shaFile(job.path);
      if (now !== job.originalSha) note = '；原件已变化，基准版本已过期但原件保留';
    } catch { note = '；原件当前不可读，原件保留'; }
    job.lastSavedSha = rev.sha256;
    job.version = rev.version;
    job.state = 'synced';
    job.message = `电脑版本 ${rev.version} 已更新到副本，原件未修改${note}`;
    return true;
  }

  async function applyRevisionWithTemp(job, rev, tunnel) {
    const directory = path.dirname(job.copy || job.path);
    const temp = path.join(directory, `.dshm-office-transfer-${randomUUID()}.tmp`);
    let handle;
    try {
      handle = await fsp.open(temp, 'wx', 0o600);
      let offset = 0;
      while (offset < rev.size) {
        if (!phoneJob || phoneJob !== job || closed) {
          await handle.close();
          handle = null;
          await cleanup(temp);
          return false;
        }
        const length = Math.min(chunkBytes, rev.size - offset);
        const reply = await sendToPc(tunnel, {
          op: 'read', transferId: job.id, version: rev.version, offset, length,
        });
        if (typeof reply.data !== 'string') throw Object.assign(new Error('电脑返回的文件分块无效'), { logical: true });
        const bytes = Buffer.from(reply.data, 'base64');
        if (bytes.length !== length) throw Object.assign(new Error('电脑返回的文件分块长度不符'), { logical: true });
        await handle.write(bytes, 0, bytes.length, offset);
        offset += bytes.length;
      }
      await handle.sync();
      await handle.close();
      handle = null;
      const stat = await fsp.stat(temp);
      if (stat.size !== rev.size) throw Object.assign(new Error('下载副本大小校验失败'), { logical: true });
      const actual = await shaFile(temp);
      if (actual !== rev.sha256) throw Object.assign(new Error('下载副本摘要校验失败'), { logical: true });
      await applyRevision(job, rev, temp);
      return true;
    } finally {
      if (handle) await handle.close().catch(() => {});
      await cleanup(temp);
    }
  }

  async function phoneSync(job) {
    const tunnel = connection();
    if (!tunnel) {
      if (job.state !== 'conflict') {
        job.state = 'offline';
        job.message = '电脑未连接，等待重新连接后自动同步';
        await persistPhone();
      }
      return;
    }
    if (job.state === 'conflict') return;
    if (!job.pcPath) {
      await phoneSend(job);
      return;
    }
    let iterations = 0;
    while (iterations < 100 && phoneJob === job && !closed) {
      iterations += 1;
      let reply;
      try {
        reply = await sendToPc(tunnel, {
          op: 'poll', transferId: job.id, since: job.version ?? 0,
        });
      } catch (error) {
        if (error.logical) { job.state = 'error'; job.message = error.message; await persistPhone(); }
        else if (connectionFailure(error)) { job.state = 'offline'; job.message = '连接中断，等待重新连接后自动同步'; await persistPhone(); }
        else { job.state = 'error'; job.message = error.message; await persistPhone(); }
        return;
      }
      if (reply.state === 'stopped') {
        job.state = 'error';
        job.message = '电脑端已停止此任务，请重新开始接续';
        await persistPhone();
        return;
      }
      if (reply.path && typeof reply.path === 'string') job.pcPath = reply.path;
      if (reply.pcName && typeof reply.pcName === 'string') job.pcName = reply.pcName;
      const revisions = Array.isArray(reply.revisions) ? reply.revisions
        .filter((item) => item && Number.isInteger(item.version) && item.version > (job.version ?? 0)
          && Number.isInteger(item.size) && item.size >= 0 && item.size <= maxFile && DIGEST.test(String(item.sha256)))
        .sort((left, right) => left.version - right.version) : [];
      if (revisions.length === 0) {
        if (job.version > job.ackedVersion) {
          try {
            await sendToPc(tunnel, { op: 'ack', transferId: job.id, version: job.version });
            job.ackedVersion = job.version;
          } catch (error) {
            if (connectionFailure(error) && !error.logical) {
              job.state = 'offline';
              job.message = '电脑未确认保存，等待重新连接';
              await persistPhone();
              return;
            }
          }
          await persistPhone();
        }
        if (job.state !== 'conflict') {
          job.state = job.version > 0 ? 'synced' : 'watching';
          const pcNotice = typeof reply.message === 'string' ? reply.message.slice(0, 500) : '';
          if (job.version === 0 && pcNotice) job.message = pcNotice;
          else if (/超过|失败|停止/.test(pcNotice)) job.message = pcNotice;
          if (!job.message || /正在发送|等待重新连接|连接中断/.test(job.message)) {
            job.message = job.version > 0 ? `已同步电脑版本 ${job.version}，原件未修改` : '已发送到电脑，等待电脑保存';
          }
        }
        await persistPhone();
        return;
      }
      const rev = revisions[0];
      let applied;
      try {
        applied = await applyRevisionWithTemp(job, rev, tunnel);
      } catch (error) {
        if (error.logical) { job.state = 'error'; job.message = error.message; await persistPhone(); return; }
        if (connectionFailure(error)) { job.state = 'offline'; job.message = '下载中断，等待重新连接后重试'; await persistPhone(); return; }
        job.state = 'error';
        job.message = `无法保存电脑版本：${error.message}`;
        await persistPhone();
        return;
      }
      if (!applied) return;
      await persistPhone();
      try {
        await sendToPc(tunnel, { op: 'ack', transferId: job.id, version: rev.version });
        job.ackedVersion = rev.version;
        await persistPhone();
      } catch (error) {
        job.message = '副本已保存，电脑确认将在重连后重试';
        if (connectionFailure(error) && !error.logical) {
          job.state = 'offline';
          await persistPhone();
          return;
        }
      }
      if (job.state === 'conflict') return;
    }
  }

  async function phoneKick() {
    if (closed || phoneBusy || !phoneJob) return;
    const job = phoneJob;
    if (job.state === 'conflict' || job.state === 'error' || job.state === 'stopped') return;
    phoneBusy = true;
    try {
      if (!job.pcPath || job.state === 'sending' || job.state === 'offline') {
        if (!job.pcPath) await phoneSend(job);
        else await phoneSync(job);
      } else {
        await phoneSync(job);
      }
    } catch (error) {
      if (phoneJob === job) {
        job.state = connectionFailure(error) ? 'offline' : 'error';
        job.message = `同步失败：${error.message}`;
        await persistPhone().catch(() => {});
      }
    } finally {
      phoneBusy = false;
    }
  }

  async function loadState() {
    const savedPhone = await readJson(phoneFile);
    if (savedPhone && savedPhone.job && typeof savedPhone.job === 'object') {
      const job = savedPhone.job;
      const valid = job && typeof job.id === 'string' && ID.test(job.id)
        && typeof job.path === 'string' && path.isAbsolute(job.path)
        && typeof job.name === 'string' && OFFICE_NAME.test(job.name)
        && Number.isInteger(job.size) && job.size >= 0 && job.size <= maxFile
        && DIGEST.test(String(job.sha256));
      if (valid) {
        phoneJob = job;
        if (phoneJob.state === 'sending' || phoneJob.state === 'synced' || phoneJob.state === 'watching') {
          phoneJob.state = phoneJob.pcPath ? 'offline' : 'sending';
        }
      }
    }
    const savedPc = await readJson(pcFile);
    if (savedPc && Array.isArray(savedPc.jobs)) {
      pcJobs = savedPc.jobs.filter((job) => job && typeof job.id === 'string' && ID.test(job.id)
        && typeof job.path === 'string' && path.isAbsolute(job.path)
        && typeof job.peerId === 'string' && job.peerId.length > 0
        && OFFICE_NAME.test(job.path) && inside(workspace, path.resolve(job.path))
        && DIGEST.test(String(job.sha256)) && Number.isInteger(job.version) && job.version >= 0
        && Array.isArray(job.revisions));
    }
    for (const job of pcJobs) {
      if (!job.observeKey) job.observeKey = '';
      if (job.active !== false) job.active = true;
    }
  }

  function snapshotPath(job, version) {
    return path.join(snapshotRoot, job.id, `v${version}.bin`);
  }

  async function snapshotRevision(job, data) {
    const version = job.version + 1;
    const file = snapshotPath(job, version);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    await fsp.writeFile(temp, data, { mode: 0o600 });
    await fsp.rename(temp, file);
    return { version, size: data.length, sha256: sha(data) };
  }

  async function pcCheck(job) {
    if (!job.active || closed || checking.has(job.id)) return;
    checking.add(job.id);
    try {
      const resolved = path.resolve(job.path);
      if (!inside(workspace, resolved)) {
        job.active = false;
        job.message = '电脑文件位于工作区外，已停止同步';
        await persistPc();
        return;
      }
      let stat;
      try { stat = await fsp.stat(resolved); }
      catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
      if (!stat.isFile()) return;
      if (stat.size > maxFile) {
        if (job.message !== '电脑文件超过传输大小上限，暂不同步') {
          job.message = '电脑文件超过传输大小上限，暂不同步';
          await persistPc();
        }
        return;
      }
      const key = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
      if (job.observeKey !== key) {
        job.observeKey = key;
        job.probeAt = Date.now();
        job.probeHash = '';
        job.probeSize = 0;
        return;
      }
      if (!job.probeHash) {
        if (Date.now() - (job.probeAt || 0) < stabilityMs) return;
        const data = await fsp.readFile(resolved);
        job.probeHash = sha(data);
        job.probeSize = data.length;
        job.probeAt = Date.now();
        return;
      }
      if (Date.now() - (job.probeAt || 0) < stabilityMs) return;
      const data = await fsp.readFile(resolved);
      const digest = sha(data);
      if (digest !== job.probeHash || data.length !== job.probeSize) {
        job.probeHash = digest;
        job.probeSize = data.length;
        job.probeAt = Date.now();
        return;
      }
      if (digest === job.sha256 && data.length === job.size) {
        job.probeHash = '';
        job.probeAt = Date.now();
        return;
      }
      const revision = await snapshotRevision(job, data);
      job.revisions = [...job.revisions.filter((item) => item.version !== revision.version), revision]
        .sort((left, right) => left.version - right.version);
      const verified = [];
      for (const item of job.revisions) {
        try {
          const state = await fsp.stat(snapshotPath(job, item.version));
          if (state.size === item.size && state.size <= maxFile) verified.push(item);
        } catch {}
      }
      job.revisions = verified;
      job.version = revision.version;
      job.sha256 = revision.sha256;
      job.size = revision.size;
      job.probeHash = '';
      job.message = `已检测到电脑保存，版本 ${revision.version}`;
      await persistPc();
      diag(`Office 接续：电脑副本 ${job.id} 检测到版本 ${revision.version}`);
    } catch (error) {
      job.message = `监听电脑文件失败：${error.message}`;
      diag(job.message);
    } finally {
      checking.delete(job.id);
    }
  }

  async function pcTick() {
    for (const job of pcJobs) {
      if (job.active) await pcCheck(job);
    }
  }

  async function uploadOffer(payload, peerId) {
    if (!allowHostImport) return { ok: false, error: '此设备不支持接收电脑编辑任务' };
    const id = payload.transferId;
    const name = payload.name;
    const size = payload.size;
    const digest = payload.sha256;
    if (typeof id !== 'string' || !ID.test(id) || typeof name !== 'string' || !OFFICE_NAME.test(name)
      || path.basename(name) !== name || /[\\\0\r\n]/.test(name) || name.length > 255
      || !Number.isInteger(size) || size < 0 || size > maxFile || !DIGEST.test(String(digest))) {
      return { ok: false, error: '传输请求参数无效或文件超出大小上限' };
    }
    const existing = pcJobs.find((job) => job.id === id);
    if (existing) {
      if (existing.active !== false && await fsp.stat(existing.path).then((st) => st.isFile(), () => false)) {
        return { ok: true, committed: true, path: existing.path, version: existing.version, pcName: hostName, peerId };
      }
    }
    const pending = uploads.get(id);
    if (pending) {
      await cleanup(pending.temp);
      uploads.delete(id);
    }
    const directory = path.join(workspace, '电脑编辑转存');
    await fsp.mkdir(directory, { recursive: true });
    if (!inside(workspace, directory)) return { ok: false, error: '电脑工作区未授权' };
    const temp = path.join(directory, `.dshm-transfer-${id}.part`);
    await cleanup(temp);
    await fsp.writeFile(temp, Buffer.alloc(0), { mode: 0o600 });
    uploads.set(id, { peerId, name, size, sha256: digest, temp, directory, received: 0, createdAt: Date.now() });
    return { ok: true, committed: false, chunkBytes, transferId: id, pcName: hostName };
  }

  async function uploadChunk(payload, peerId) {
    const upload = uploads.get(payload.transferId);
    if (!upload || upload.peerId !== peerId) return { ok: false, error: '传输任务不存在或不属于当前设备' };
    const offset = payload.offset;
    const length = payload.length;
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset !== upload.received
      || length < 0 || length > chunkBytes || upload.received + length > upload.size
      || typeof payload.data !== 'string' || payload.data.length > Math.ceil(chunkBytes / 3) * 4 + 4) {
      return { ok: false, error: '传输分块无效或顺序错误' };
    }
    const bytes = Buffer.from(payload.data, 'base64');
    if (bytes.length !== length) return { ok: false, error: '传输分块长度不符' };
    if (bytes.length > 0) await fsp.writeFile(upload.temp, bytes, { flag: 'a' });
    upload.received += bytes.length;
    return { ok: true, receivedBytes: upload.received };
  }

  async function uploadCommit(payload, peerId) {
    const upload = uploads.get(payload.transferId);
    if (!upload || upload.peerId !== peerId) return { ok: false, error: '传输任务不存在或不属于当前设备' };
    if (payload.size !== upload.size || payload.sha256 !== upload.sha256) return { ok: false, error: '提交信息与传输任务不一致' };
    if (upload.received !== upload.size) return { ok: false, error: '文件尚未完整传输' };
    const digest = await shaFile(upload.temp);
    if (digest !== upload.sha256) return { ok: false, error: '电脑接收文件摘要校验失败' };
    const extension = path.extname(upload.name);
    const stem = path.basename(upload.name, extension);
    let target = null;
    for (let index = 0; index < 1000; index += 1) {
      const candidate = path.join(upload.directory, `${stem}${index === 0 ? '' : ` (${index + 1})`}${extension}`);
      if (await placeExclusive(upload.temp, candidate)) { target = candidate; break; }
    }
    if (!target) return { ok: false, error: '无法分配电脑副本文件名' };
    uploads.delete(payload.transferId);
    pcJobs = pcJobs.filter((item) => item.id !== payload.transferId);
    const job = {
      id: payload.transferId, peerId, path: target, name: path.basename(target),
      size: upload.size, sha256: upload.sha256, version: 0, revisions: [], active: true,
      createdAt: Date.now(), message: '等待电脑编辑保存', observeKey: '', probeHash: '', probeAt: 0,
    };
    pcJobs.push(job);
    await persistPc();
    diag(`Office 接续：已接收 ${upload.name} → ${target}`);
    return { ok: true, committed: true, path: target, version: 0, pcName: hostName, peerId };
  }

  async function pcPoll(payload, peerId) {
    const job = pcJobs.find((item) => item.id === payload.transferId);
    if (!job || job.peerId !== peerId) return { ok: false, error: '电脑端没有此传输任务' };
    if (!Number.isInteger(payload.since) || payload.since < 0) return { ok: false, error: '版本参数无效' };
    return {
      ok: true, state: job.active ? 'watching' : 'stopped', path: job.path, version: job.version,
      revisions: job.revisions.filter((item) => item.version > payload.since)
        .map((item) => ({ version: item.version, size: item.size, sha256: item.sha256 })),
      pcName: hostName, message: job.active ? job.message || '' : '电脑端已停止同步',
    };
  }

  async function pcRead(payload, peerId) {
    const job = pcJobs.find((item) => item.id === payload.transferId);
    if (!job || job.peerId !== peerId) return { ok: false, error: '电脑端没有此传输任务' };
    const revision = job.revisions.find((item) => item.version === payload.version);
    if (!revision) return { ok: false, error: '电脑版本不存在或已确认清理，请重新同步' };
    const offset = payload.offset;
    const length = payload.length;
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length <= 0
      || length > chunkBytes || offset + length > revision.size) {
      return { ok: false, error: '下载分块参数无效' };
    }
    const file = snapshotPath(job, revision.version);
    let stat;
    try { stat = await fsp.stat(file); }
    catch { return { ok: false, error: '电脑版本快照不可用' }; }
    if (stat.size !== revision.size) return { ok: false, error: '电脑版本快照校验失败' };
    const bytes = Buffer.alloc(length);
    const handle = await fsp.open(file, 'r');
    try {
      const result = await handle.read(bytes, 0, length, offset);
      if (result.bytesRead !== length) return { ok: false, error: '下载分块读取出错' };
    } finally { await handle.close(); }
    return { ok: true, data: bytes.toString('base64'), length, size: revision.size, sha256: revision.sha256 };
  }

  async function pcAck(payload, peerId) {
    const job = pcJobs.find((item) => item.id === payload.transferId);
    if (!job || job.peerId !== peerId) return { ok: false, error: '电脑端没有此传输任务' };
    if (!Number.isInteger(payload.version) || payload.version < 0 || payload.version > job.version) {
      return { ok: false, error: '确认版本无效' };
    }
    const removed = job.revisions.filter((item) => item.version <= payload.version);
    job.revisions = job.revisions.filter((item) => item.version > payload.version);
    job.acked = Math.max(job.acked || 0, payload.version);
    await persistPc();
    for (const item of removed) await cleanup(snapshotPath(job, item.version));
    return { ok: true, acked: job.acked };
  }

  async function pcStop(payload, peerId) {
    const job = pcJobs.find((item) => item.id === payload.transferId);
    if (!job || job.peerId !== peerId) return { ok: false, error: '电脑端没有此传输任务' };
    job.active = false;
    job.message = '电脑端已停止同步';
    await persistPc();
    return { ok: true, stopped: true };
  }

  async function handleHostInner(peerId, payload) {
    if (typeof peerId !== 'string' || peerId.length === 0) return { ok: false, error: '未认证的配对设备' };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, error: '请求参数无效' };
    switch (payload.op) {
      case 'offer': return uploadOffer(payload, peerId);
      case 'chunk': return uploadChunk(payload, peerId);
      case 'commit': return uploadCommit(payload, peerId);
      case 'abort':
        if (typeof payload.transferId === 'string') {
          const upload = uploads.get(payload.transferId);
          if (upload && upload.peerId === peerId) {
            uploads.delete(payload.transferId);
            await cleanup(upload.temp);
            return { ok: true, aborted: true };
          }
        }
        return { ok: true, aborted: false };
      case 'poll': return pcPoll(payload, peerId);
      case 'read': return pcRead(payload, peerId);
      case 'ack': return pcAck(payload, peerId);
      case 'stop': return pcStop(payload, peerId);
      default: return { ok: false, error: '不支持的传输操作' };
    }
  }

  function handleHostRequest(peerId, payload) {
    const run = hostQueue.then(() => handleHostInner(peerId, payload));
    hostQueue = run.catch(() => {});
    return run.catch((error) => ({ ok: false, error: String(error && error.message ? error.message : error).slice(0, 500) }));
  }

  async function start(file) {
    const real = await validLocalFile(file);
    if (phoneJob && !['stopped', 'error'].includes(phoneJob.state)) {
      throw new Error('已有 Office 接续任务，请先停止');
    }
    if (phoneJob) {
      const tunnel = connection();
      if (tunnel && phoneJob.pcPath) {
        try { await sendToPc(tunnel, { op: 'stop', transferId: phoneJob.id }); } catch {}
      }
    }
    const stat = await fsp.stat(real);
    if (stat.size > maxFile) throw new Error('文件超过传输大小上限');
    const id = randomUUID();
    const job = {
      id, path: real, name: path.basename(real), size: stat.size, sha256: await shaFile(real),
      originalSha: '',
      pcPath: '', pcName: '', pcPeerId: '',
      copy: '', lastSavedSha: '', version: null, ackedVersion: -1,
      state: 'sending', message: '正在准备发送…', createdAt: Date.now(), updatedAt: Date.now(),
    };
    job.originalSha = job.sha256;
    phoneJob = job;
    await persistPhone();
    void phoneKick();
    return phoneView(job);
  }

  function status() {
    if (!phoneJob) return null;
    if (phoneJob.state !== 'conflict') void phoneKick();
    return phoneView(phoneJob);
  }

  async function stop() {
    if (!phoneJob) return null;
    const job = phoneJob;
    const tunnel = connection();
    if (tunnel && job.pcPath) {
      try { await sendToPc(tunnel, { op: 'stop', transferId: job.id }); } catch {}
    }
    phoneJob = null;
    await persistPhone();
    return null;
  }

  async function resume() {
    if (!phoneJob) throw new Error('没有可继续的接续任务');
    if (phoneJob.state !== 'conflict') throw new Error('当前任务没有冲突');
    phoneJob.state = 'watching';
    phoneJob.message = '已继续同步到新的冲突副本';
    await persistPhone();
    void phoneKick();
    return phoneView(phoneJob);
  }

  async function init() {
    await loadState();
    phoneTimer = setInterval(() => { void phoneKick(); }, pollMs);
    if (typeof phoneTimer.unref === 'function') phoneTimer.unref();
    hostTimer = setInterval(() => { void pcTick(); }, Math.max(10, Math.floor(stabilityMs / 2)));
    if (typeof hostTimer.unref === 'function') hostTimer.unref();
  }

  function close() {
    closed = true;
    if (phoneTimer) clearInterval(phoneTimer);
    if (hostTimer) clearInterval(hostTimer);
    phoneTimer = null;
    hostTimer = null;
  }

  const ready = init();

  return {
    ready,
    start,
    status,
    stop,
    resume,
    handleHostRequest,
    kick: phoneKick,
    close,
    phoneView: () => phoneView(phoneJob),
    _state: () => ({ phoneJob, pcJobs, uploads }),
  };
}

module.exports = { create, OFFICE_NAME, DEFAULT_MAX_FILE, DEFAULT_CHUNK, MAX_BODY };
