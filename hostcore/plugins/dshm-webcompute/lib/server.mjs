import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { PAGE_CSP, PAGE_HTML } from './page.mjs';

const OUTPUT_LIMIT = 64 * 1024;
const COMPLETION_LIMIT = 4000;
const POLL_WAIT_MS = 20_000;
const CLIENT_WAIT_MS = 5000;
const CLIENT_STALE_MS = POLL_WAIT_MS + 5000;
const BODY_LIMIT = 512 * 1024;
/* 二进制文件通道上限：照片远小于此；超限直接 413，不把内存打爆。 */
const FILE_LIMIT = 96 * 1024 * 1024;

function clip(value, max) {
  const s = typeof value === 'string'
    ? value
    : (value === undefined || value === null ? '' : String(value));
  return s.length > max ? { text: s.slice(0, max), truncated: true } : { text: s, truncated: false };
}

function sendJson(response, status, value) {
  if (response.writableEnded) {
    return;
  }
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(new Error('request body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

/**
 * 计算视图的宿主侧服务：任务队列 + loopback HTTP 页面。
 *
 * 该模块不依赖 DSH；`tools/check-webcompute-bridge.mjs` 直接用它做无设备测试。
 */
export function createWebComputeService(options = {}) {
  const homeDir = String(options.homeDir ?? '').trim();
  if (homeDir.length === 0) {
    throw new Error('webcompute: homeDir is required');
  }
  const host = String(options.host ?? '127.0.0.2');
  const log = typeof options.log === 'function' ? options.log : () => {};
  const clientWaitMs = Number.isFinite(options.clientWaitMs) ? options.clientWaitMs : CLIENT_WAIT_MS;
  const token = randomBytes(16).toString('hex');
  const readyPath = join(homeDir, 'webcompute-ready.json');

  const jobs = new Map();
  const queue = [];
  const waiters = [];
  let active = null;
  let server = null;
  let port = 0;
  let lastPollAt = 0;
  let closed = false;

  /*
   * 【长轮询不是断线】页面在 /next 上最多挂 POLL_WAIT_MS；这期间 lastPollAt
   * 不会刷新。旧判据用 5s 硬窗口，于是“页面正在 20s 长轮询中”会被误判成
   * not connected（真机实测：两次 benchmark 之间随机失败）。
   * 有 waiter 就说明页面此刻连着；没有 waiter 时才看 lastPollAt，窗口放到
   * 长轮询 + 5s 余量。
   */
  function clientConnected() {
    return waiters.length > 0
      || (lastPollAt > 0 && Date.now() - lastPollAt < CLIENT_STALE_MS);
  }

  function authorized(url) {
    return url.searchParams.get('token') === token;
  }

  /*
   * 二进制通道的路径白名单：只允许 DSHM_HOME、用户可见工作区、沙箱根。
   * 计算页是 agent 代码，不能让它借 token 读写应用任意路径。
   */
  function allowedRoots() {
    const roots = [homeDir, process.env.DSHM_PUBLIC_DOWNLOAD, process.env.DSHM_SANDBOX_HOME];
    return roots
      .filter((value) => typeof value === 'string' && value.length > 0)
      .map((value) => resolve(value));
  }

  function safeFilePath(raw) {
    if (typeof raw !== 'string' || raw.length === 0) {
      throw new Error('path is required');
    }
    const path = resolve(raw);
    const roots = allowedRoots();
    if (!roots.some((root) => path === root || path.startsWith(root + sep))) {
      throw new Error('path is outside the allowed workspace/home roots');
    }
    return path;
  }

  const MIME_TYPES = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.bin': 'application/octet-stream',
  };

  async function handleInput(url, response) {
    let path;
    try {
      path = safeFilePath(url.searchParams.get('path'));
      const stat = statSync(path);
      if (!stat.isFile()) {
        throw new Error('not a regular file');
      }
      response.writeHead(200, {
        'content-type': MIME_TYPES[extname(path).toLowerCase()] || 'application/octet-stream',
        'content-length': stat.size,
        'cache-control': 'no-store',
      });
      createReadStream(path)
        .on('error', () => response.destroy())
        .pipe(response);
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function handleOutput(request, url, response) {
    const path = (() => {
      try { return safeFilePath(url.searchParams.get('path')); } catch (error) {
        sendJson(response, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
        return null;
      }
    })();
    if (path === null) {
      return;
    }
    const tmp = `${path}.tmp-${randomBytes(6).toString('hex')}`;
    let size = 0;
    try {
      mkdirSync(dirname(path), { recursive: true });
      await new Promise((resolvePromise, rejectPromise) => {
        const out = createWriteStream(tmp, { flags: 'wx' });
        let failed = false;
        request.on('data', (chunk) => {
          if (failed) return;
          size += chunk.length;
          if (size > FILE_LIMIT) {
            failed = true;
            request.destroy();
            out.destroy();
            rejectPromise(new Error('file too large'));
          }
        });
        request.on('error', (error) => { if (!failed) { failed = true; out.destroy(); rejectPromise(error); } });
        out.on('error', (error) => { if (!failed) { failed = true; rejectPromise(error); } });
        out.on('finish', () => { if (!failed) resolvePromise(); });
        request.pipe(out);
      });
      renameSync(tmp, path);
      sendJson(response, 200, { ok: true, path, bytes: size });
    } catch (error) {
      try { unlinkSync(tmp); } catch { /* not created */ }
      const message = error instanceof Error ? error.message : String(error);
      if (!response.writableEnded) {
        sendJson(response, message === 'file too large' ? 413 : 500, { ok: false, error: message });
      }
    }
  }

  function removeWaiter(waiter) {
    clearTimeout(waiter.timer);
    const index = waiters.indexOf(waiter);
    if (index >= 0) {
      waiters.splice(index, 1);
    }
  }

  function deliver(response, job) {
    job.delivered = true;
    job.deliveredAt = Date.now();
    active = job;
    sendJson(response, 200, { id: job.id, code: job.code, timeout_ms: job.timeoutMs });
  }

  function failJob(job, message) {
    if (!jobs.has(job.id)) {
      return;
    }
    jobs.delete(job.id);
    clearTimeout(job.timer);
    if (active === job) {
      active = null;
    }
    const index = queue.indexOf(job);
    if (index >= 0) {
      queue.splice(index, 1);
    }
    job.reject(new Error(message));
  }

  function finishJob(job, raw) {
    if (!jobs.has(job.id)) {
      return;
    }
    jobs.delete(job.id);
    clearTimeout(job.timer);
    if (active === job) {
      active = null;
    }
    const output = clip(raw.output, OUTPUT_LIMIT);
    const completion = clip(raw.completion, COMPLETION_LIMIT);
    job.resolve({
      output: output.text,
      completion: completion.text,
      truncated: raw.truncated === true || output.truncated || completion.truncated,
      duration_ms: Number.isFinite(raw.duration_ms)
        ? Math.max(0, Math.trunc(raw.duration_ms))
        : Date.now() - job.startedAt,
      engine: typeof raw.engine === 'string' ? raw.engine.slice(0, 400) : '',
    });
  }

  function enqueue(code, timeoutMs) {
    return new Promise((resolve, reject) => {
      const job = {
        id: randomBytes(8).toString('hex'),
        code,
        timeoutMs,
        resolve,
        reject,
        delivered: false,
        startedAt: Date.now(),
        timer: null,
      };
      job.timer = setTimeout(() => failJob(job, 'timeout'), timeoutMs + 5000);
      jobs.set(job.id, job);

      if (active !== null) {
        queue.push(job);
        return;
      }
      const waiter = waiters.shift();
      if (waiter !== undefined && waiter !== null) {
        removeWaiter(waiter);
        deliver(waiter.res, job);
      } else {
        queue.push(job);
      }
    });
  }

  async function handle(request, response) {
    let url;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      sendJson(response, 400, { ok: false, error: 'bad url' });
      return;
    }

    if (url.pathname === '/page') {
      if (!authorized(url)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': PAGE_CSP,
        'cache-control': 'no-store',
      });
      response.end(PAGE_HTML);
      return;
    }

    if (url.pathname === '/input') {
      if (!authorized(url)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      await handleInput(url, response);
      return;
    }

    if (url.pathname === '/output') {
      if (!authorized(url)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      await handleOutput(request, url, response);
      return;
    }

    if (url.pathname === '/next') {
      if (!authorized(url)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      lastPollAt = Date.now();
      if (active !== null) {
        response.writeHead(204, { 'cache-control': 'no-store' });
        response.end();
        return;
      }
      if (queue.length > 0) {
        deliver(response, queue.shift());
        return;
      }
      const waiter = { res: response, timer: 0 };
      waiter.timer = setTimeout(() => {
        removeWaiter(waiter);
        if (!response.writableEnded) {
          response.writeHead(204, { 'cache-control': 'no-store' });
          response.end();
        }
      }, POLL_WAIT_MS);
      waiters.push(waiter);
      response.on('close', () => removeWaiter(waiter));
      return;
    }

    if (url.pathname === '/result') {
      if (!authorized(url)) {
        sendJson(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch {
        sendJson(response, 400, { ok: false, error: 'invalid json' });
        return;
      }
      if (body === null || typeof body !== 'object' || typeof body.id !== 'string') {
        sendJson(response, 400, { ok: false, error: 'missing id' });
        return;
      }
      const job = jobs.get(body.id);
      if (job === undefined) {
        sendJson(response, 200, { ok: false, error: 'unknown or expired job' });
        return;
      }
      if (body.ok === false) {
        failJob(job, typeof body.error === 'string' && body.error.length > 0 ? body.error : 'superfast_js failed');
      } else {
        finishJob(job, body);
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    if (url.pathname === '/status') {
      sendJson(response, 200, {
        ok: true,
        connected: clientConnected(),
        lastPollAt,
        active: active === null ? null : active.id,
        queued: queue.length,
        port,
      });
      return;
    }

    sendJson(response, 404, { ok: false, error: 'not found' });
  }

  async function waitForClient(ms) {
    const started = Date.now();
    while (Date.now() - started < ms) {
      if (clientConnected()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async function run(code, timeoutMs) {
    if (closed) {
      throw new Error('superfast_js: the compute service is closed');
    }
    await waitForClient(clientWaitMs);
    if (!clientConnected()) {
      throw new Error('superfast_js: the ArkWeb compute view is not connected. '
        + 'Keep the app in the foreground until the compute WebView has loaded, then retry.');
    }
    return await enqueue(code, timeoutMs);
  }

  function info() {
    return {
      url: `http://${host}:${port}/page?token=${token}`,
      token,
      port,
    };
  }

  async function start() {
    if (server !== null) {
      return info();
    }
    await new Promise((resolve, reject) => {
      server = createServer((request, response) => {
        handle(request, response).catch((error) => {
          sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
        });
      });
      server.once('error', reject);
      server.listen(0, host, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    const address = server.address();
    port = address !== null && typeof address === 'object' ? address.port : 0;
    mkdirSync(homeDir, { recursive: true });
    const payload = {
      ...info(),
      pid: process.pid,
      startedAt: new Date().toISOString(),
    };
    const tmp = readyPath + '.tmp';
    writeFileSync(tmp, JSON.stringify(payload, null, 2));
    renameSync(tmp, readyPath);
    log(`[webcompute] page ${payload.url}`);
    return info();
  }

  async function close() {
    closed = true;
    for (const job of [...jobs.values()]) {
      clearTimeout(job.timer);
      job.reject(new Error('superfast_js: the compute service closed'));
    }
    jobs.clear();
    queue.length = 0;
    active = null;
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      if (!waiter.res.writableEnded) {
        waiter.res.writeHead(204, { 'cache-control': 'no-store' });
        waiter.res.end();
      }
    }
    try {
      unlinkSync(readyPath);
    } catch {
      // Not written yet, or already gone.
    }
    if (server !== null) {
      const closing = server;
      server = null;
      if (typeof closing.closeAllConnections === 'function') {
        closing.closeAllConnections();
      }
      await new Promise((resolve) => closing.close(() => resolve()));
    }
    port = 0;
    lastPollAt = 0;
  }

  return { start, close, run, info, status: () => ({ port, lastPollAt, active: active === null ? null : active.id, queued: queue.length }) };
}
