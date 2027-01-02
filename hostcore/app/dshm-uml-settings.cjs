'use strict';
/*
 * 移动端 UML 虚拟机资源设置（2026-12-29）。
 *
 * 手机 / 平板没有可执行的原生 shell，bash 与终端运行在 UML guest 中；guest 的
 * vCPU / 内存是启动参数（见 hostcore/plugins/dshm-vm-bash/lib/uml-resources.cjs），
 * 默认 4 vCPU / 1024 MiB，仅支持 1..6 核与 512..3072 MiB。本模块只负责：
 *   1. 持久化用户选择到 $DSHM_HOME/dshm-uml-resources.json；
 *   2. 给设置页提供 GET/POST /dshm-uml/settings；
 *   3. 把“当前 Host 生效值（env）”“已保存目标值”“是否需要重启”如实回报给 UI。
 *
 * 真正的进程环境注入在 ArkTS hostruntime/NodeRuntime.start 读同一份 JSON，经
 * buildHostEnv 写入 DSHM_UML_CPUS / DSHM_UML_MEMORY_MIB；Host 不能热改 VM，
 * 因此保存后必须重启 Host（或重启应用）才生效。PC 不消费 / 不显示本设置。
 */
const fs = require('node:fs');
const path = require('node:path');

const FILENAME = 'dshm-uml-resources.json';
const MIN_CPUS = 1;
const MAX_CPUS = 6;
const MIN_MEMORY_MIB = 512;
const MAX_MEMORY_MIB = 3072;
const DEFAULT_CPUS = 4;
const DEFAULT_MEMORY_MIB = 1024;

function positiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** 严格校验用户提交值：必须是整数且在允许范围内；不合法返回 null（由端点回 400）。 */
function normalizeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const cpus = positiveInt(input.cpus);
  const memoryMib = positiveInt(input.memoryMib);
  if (cpus === null || memoryMib === null) return null;
  if (cpus < MIN_CPUS || cpus > MAX_CPUS) return null;
  if (memoryMib < MIN_MEMORY_MIB || memoryMib > MAX_MEMORY_MIB) return null;
  return { cpus, memoryMib };
}

function configFile(home) {
  const dir = String(home || '').trim();
  return dir.length > 0 ? path.join(dir, FILENAME) : '';
}

function readUmlSettings(home) {
  const file = configFile(home);
  if (!file) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const normalized = normalizeSettings(parsed);
    if (!normalized) return null;
    return {
      ...normalized,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

function writeUmlSettings(home, settings) {
  const file = configFile(home);
  if (!file) {
    const error = new Error('DSHM_HOME 为空，无法保存 UML 资源设置');
    error.code = 'ENOHOME';
    throw error;
  }
  const normalized = normalizeSettings(settings);
  if (!normalized) {
    const error = new Error(`UML 资源必须是 ${MIN_CPUS}..${MAX_CPUS} vCPU、${MIN_MEMORY_MIB}..${MAX_MEMORY_MIB} MiB`);
    error.code = 'EINVAL';
    throw error;
  }
  const payload = { ...normalized, updatedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* 文件系统不支持 chmod 时保持可写 */ }
  fs.renameSync(tmp, file);
  return payload;
}

function clearUmlSettings(home) {
  const file = configFile(home);
  if (!file) return false;
  try {
    fs.unlinkSync(file);
    return true;
  } catch (e) {
    if (e && e.code === 'ENOENT') return false;
    throw e;
  }
}

/** 当前 Host 进程 env 对应的生效值（与 uml-resources.cjs 的默认/夹取口径一致）。 */
function activeResourceFromEnv(env) {
  const source = env || {};
  const rawCpus = positiveInt(source.DSHM_UML_CPUS);
  const rawMemory = positiveInt(source.DSHM_UML_MEMORY_MIB);
  return {
    cpus: rawCpus === null ? DEFAULT_CPUS : clamp(rawCpus, MIN_CPUS, MAX_CPUS),
    memoryMib: rawMemory === null ? DEFAULT_MEMORY_MIB : clamp(rawMemory, MIN_MEMORY_MIB, MAX_MEMORY_MIB),
  };
}

function snapshotSettings(options) {
  const opts = options || {};
  const home = String(opts.home || '').trim();
  const env = opts.env || process.env;
  const form = String(opts.form || env.DSHM_DEVICE_FORM || 'unknown');
  const stored = readUmlSettings(home);
  const desired = stored
    ? { cpus: stored.cpus, memoryMib: stored.memoryMib }
    : { cpus: DEFAULT_CPUS, memoryMib: DEFAULT_MEMORY_MIB };
  const active = activeResourceFromEnv(env);
  return {
    ok: true,
    supported: form !== 'desktop',
    form,
    configured: stored !== null,
    cpus: desired.cpus,
    memoryMib: desired.memoryMib,
    activeCpus: active.cpus,
    activeMemoryMib: active.memoryMib,
    pendingRestart: desired.cpus !== active.cpus || desired.memoryMib !== active.memoryMib,
    minCpus: MIN_CPUS,
    maxCpus: MAX_CPUS,
    minMemoryMib: MIN_MEMORY_MIB,
    maxMemoryMib: MAX_MEMORY_MIB,
    defaultCpus: DEFAULT_CPUS,
    defaultMemoryMib: DEFAULT_MEMORY_MIB,
    updatedAt: stored ? stored.updatedAt : '',
  };
}

function isLoopbackRequest(request) {
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
  if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
  if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
  if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
  return true;
}

function sendJson(response, code, body) {
  const text = JSON.stringify(body);
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

/** 注册 /dshm-uml/settings；供 Web 设置页（默认 DSH UI）读写移动端 UML 资源。 */
function registerUmlSettings(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('UML 资源设置：ctx.webServer 不可用，跳过注册');
    return null;
  }
  ctx.webServer.register({
    kind: 'exact',
    path: '/dshm-uml/settings',
    auth: 'anonymous',
    handler: async (request, response) => {
      if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, error: 'loopback only' }); return; }
      if (request.method === 'GET') {
        sendJson(response, 200, snapshotSettings({ home, env: process.env }));
        return;
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'GET or POST required' });
        return;
      }
      if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
        sendJson(response, 415, { ok: false, error: 'content-type must be application/json' });
        return;
      }
      let body = '';
      try {
        for await (const chunk of request) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 2048) {
            sendJson(response, 413, { ok: false, error: '请求体过大' });
            return;
          }
        }
      } catch {
        sendJson(response, 400, { ok: false, error: '读取请求失败' });
        return;
      }
      let parsed = null;
      try { parsed = JSON.parse(body || '{}'); } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        sendJson(response, 400, { ok: false, error: '请求体不是 JSON 对象' });
        return;
      }
      try {
        if (parsed.reset === true) {
          clearUmlSettings(home);
          diag('UML 资源设置：已恢复默认（4 vCPU / 1024 MiB，重启 Host 后生效）');
          sendJson(response, 200, { ...snapshotSettings({ home, env: process.env }), notice: '已恢复默认；重启 Host 或应用后生效' });
          return;
        }
        const normalized = normalizeSettings(parsed);
        if (!normalized) {
          sendJson(response, 400, {
            ok: false,
            error: `参数不合法：CPU ${MIN_CPUS}..${MAX_CPUS} 核，内存 ${MIN_MEMORY_MIB}..${MAX_MEMORY_MIB} MiB（整数）`,
          });
          return;
        }
        writeUmlSettings(home, normalized);
        diag(`UML 资源设置：已保存 ${normalized.cpus} vCPU / ${normalized.memoryMib} MiB（重启 Host 后生效）`);
        sendJson(response, 200, { ...snapshotSettings({ home, env: process.env }), notice: '已保存；重启 Host 或应用后生效' });
      } catch (e) {
        sendJson(response, 500, { ok: false, error: String(e && e.message ? e.message : e).slice(0, 200) });
      }
    },
  });
  return { configFile: configFile(home) };
}

module.exports = {
  FILENAME,
  MIN_CPUS,
  MAX_CPUS,
  MIN_MEMORY_MIB,
  MAX_MEMORY_MIB,
  DEFAULT_CPUS,
  DEFAULT_MEMORY_MIB,
  activeResourceFromEnv,
  clearUmlSettings,
  configFile,
  normalizeSettings,
  readUmlSettings,
  registerUmlSettings,
  snapshotSettings,
  writeUmlSettings,
};
