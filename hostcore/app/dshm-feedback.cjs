'use strict';
/*
 * DSHM 问题反馈 —— 宿主侧（2026-12-24）。
 *
 * 只在本机抓取脱敏日志，供用户自行上传到飞书共享表单：
 *   https://my.feishu.cn/share/base/form/shrcnEf3XifGs9zEmw6lczQ2rDr
 *
 * 日志固定带上：版本 / 系统信息 / 环境 / 工具 / 插件情况 / 最近日志。
 * 端侧不直接提交飞书，不持有任何 App Secret / PAT；问题描述、设备机型、系统版本
 * 和附件上传都由用户在飞书表单中自行填写。
 *
 * 路由（仅本机回环 + host token）：
 *   GET  /dshm-feedback/status
 *   POST /dshm-feedback/prepare  { appVersion, bundleName, moduleName, deviceFacts, deviceModel, osVersion }
 */
const fs = require('node:fs');
const path = require('node:path');

const FEISHU_FORM_URL = 'https://my.feishu.cn/share/base/form/shrcnEf3XifGs9zEmw6lczQ2rDr';
const MAX_REPORT_BYTES = 3 * 1024 * 1024;
const MAX_LOG_TAIL_BYTES = 128 * 1024;
const PREPARE_DIR_NAME = 'feedback';
const SYSTEM_VERSION_OPTIONS = ['6.1.0', '6.1.1', '7.0'];

const SENSITIVE_KEY_RE = /^(?:access_?token|refresh_?token|auth_?token|token|api[_-]?key|apikey|password|passwd|secret|authorization|cookie|credential|session|dpop|private[_-]?key)$/i;

function redactFeedbackText(value) {
  let out = String(value === undefined || value === null ? '' : value);
  out = out.replace(/([?&][A-Za-z0-9_.-]*(?:token|key|secret|password|passwd)=)[^\s&"'\\]+/gi, '$1[REDACTED]');
  out = out.replace(/\b((?:access_?token|refresh_?token|auth_?token|token|api[_-]?key|apikey|password|passwd|secret))\s*=\s*[^\s&"',;]+/gi, '$1=[REDACTED]');
  out = out.replace(/("?(?:access_?token|refresh_?token|auth_?token|token|api[_-]?key|apikey|password|passwd|secret|authorization|cookie|credential|session|private[_-]?key)"?\s*:\s*"?)[^"\n,}\]]+/gi, '$1[REDACTED]');
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+\/=-]+/gi, '$1[REDACTED]');
  out = out.replace(/(\/storage\/Users\/)[^/\s"']+/g, '$1<user>');
  return out;
}

function sanitizeValue(value, key, depth) {
  if (depth > 12) return '[truncated]';
  if (key && SENSITIVE_KEY_RE.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactFeedbackText(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null || value === undefined) {
    return value === undefined ? null : value;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, '', depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) {
      out[k] = sanitizeValue(value[k], k, depth + 1);
    }
    return out;
  }
  return String(value);
}

function readTextSafe(file, limitBytes) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > (limitBytes || 2 * 1024 * 1024)) return '';
    return fs.readFileSync(file, 'utf8');
  } catch (_e) {
    return '';
  }
}

function readJsonSafe(file) {
  const text = readTextSafe(file, 4 * 1024 * 1024);
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch (_e) {
    return null;
  }
}

function readTailSafe(file, maxBytes) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0) return '';
    const limit = Math.max(1024, Math.min(maxBytes || MAX_LOG_TAIL_BYTES, stat.size));
    const start = Math.max(0, stat.size - limit);
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(limit);
      const n = fs.readSync(fd, buf, 0, limit, start);
      return buf.subarray(0, n).toString('utf8');
    } finally {
      try { fs.closeSync(fd); } catch (_e) { /* ignore */ }
    }
  } catch (_e) {
    return '';
  }
}

function listDirSafe(dir) {
  try {
    return fs.readdirSync(dir).sort();
  } catch (_e) {
    return [];
  }
}

function safeStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function feedbackDirOf(sandboxHome) {
  const base = String(sandboxHome || '').trim();
  return base.length > 0 ? path.join(base, 'dsh', PREPARE_DIR_NAME) : '';
}

function pickDeviceFacts(input) {
  const raw = input && typeof input.deviceFacts === 'object' && input.deviceFacts !== null
    ? input.deviceFacts : {};
  const keys = ['rawType', 'form', 'brand', 'model', 'productModel', 'family', 'osFullName',
    'density', 'screenWidthVp', 'screenHeightVp', 'keyboardLikely', 'desktopForced', 'nativeTerminalOnly'];
  const out = {};
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
      out[key] = raw[key];
    }
  }
  return out;
}

function latestBootFails(home, max) {
  const files = listDirSafe(home).filter((name) => name.startsWith('boot-fail-') && name.endsWith('.json'))
    .sort().reverse().slice(0, max || 2);
  return files.map((name) => {
    const parsed = readJsonSafe(path.join(home, name));
    return { name, data: parsed !== null ? parsed : redactFeedbackText(readTailSafe(path.join(home, name), 64 * 1024)) };
  });
}

function detectActiveCore(sandboxHome, hostReady) {
  const baseDir = path.join(sandboxHome, 'dsh');
  const state = readJsonSafe(path.join(baseDir, 'state.json')) || {};
  const installed = listDirSafe(path.join(baseDir, 'cores')).filter((name) => !name.startsWith('.') && name.length > 0);
  const bootVersion = hostReady && hostReady.bootIdentity && typeof hostReady.bootIdentity.coreVersion === 'string'
    ? hostReady.bootIdentity.coreVersion : '';
  let current = bootVersion || (typeof state.current === 'string' ? state.current : '');
  if (!current && installed.length > 0) {
    // 与 DshHost 的兜底同口径：state.current 缺失时使用最新已安装版本（按名称倒序近似）。
    current = installed.slice().sort().pop() || '';
  }
  const meta = current.length > 0 ? readJsonSafe(path.join(baseDir, 'cores', current, 'dshm-core.json')) : null;
  return {
    current,
    previous: typeof state.previous === 'string' ? state.previous : '',
    installed,
    state: state,
    meta: meta || null,
  };
}

const TOOLCHAIN_ENTRIES = ['python', 'git', 'bash', 'tmux', 'gh', 'node', 'npm', 'pnpm'];

function detectSystemVersion(osFullName) {
  const text = String(osFullName || '');
  for (const option of SYSTEM_VERSION_OPTIONS) {
    if (text.includes(option)) return option;
  }
  return '';
}

function buildFeedbackReport(options) {
  const opts = options || {};
  const input = opts.input && typeof opts.input === 'object' ? opts.input : {};
  const home = String(opts.home || '').trim();
  const sandboxHome = String(opts.sandboxHome || '').trim();
  const workspace = String(opts.workspace || '').trim();
  const dataDir = path.join(sandboxHome, 'dsh');
  const hostReady = readJsonSafe(path.join(home, 'host-ready.json')) || {};
  const runtimeFacts = readJsonSafe(path.join(home, 'runtime-facts.json')) || null;
  const bootSummary = readJsonSafe(path.join(home, 'boot-summary.json')) || null;
  const profile = typeof hostReady.profile === 'string' && hostReady.profile.length > 0
    ? hostReady.profile : (process.env.DSHM_PROFILE || 'ondevice');
  const profileDir = path.join(home, 'profiles', profile);
  const core = detectActiveCore(sandboxHome, hostReady);
  const facts = pickDeviceFacts(input);
  const deviceModel = String(input.deviceModel || '').trim()
    || String(facts.model || facts.productModel || facts.rawType || '').trim();
  const systemVersion = String(input.osVersion || '').trim() || detectSystemVersion(facts.osFullName);
  const appVersion = String(input.appVersion || '').trim();
  const bundleName = String(input.bundleName || '').trim();
  const moduleName = String(input.moduleName || '').trim();
  const runtime = hostReady.runtime && typeof hostReady.runtime === 'object' ? hostReady.runtime : null;
  const toolchain = runtime && runtime.toolchain ? runtime.toolchain : null;
  const wrappers = readJsonSafe(path.join(home, 'pc-deveco-wrappers.json')) || null;
  const shellEnv = readJsonSafe(path.join(home, 'pc-shell-env.json')) || null;
  const marketState = readJsonSafe(path.join(profileDir, '.dsh-market', 'state.json')) || null;
  const profilePackage = readJsonSafe(path.join(profileDir, 'package.json')) || null;
  const userRowsRaw = readTextSafe(path.join(profileDir, '.dshm-plugin-rows.yml'), 256 * 1024);
  const seedToggles = readTextSafe(path.join(profileDir, '.dshm-seed-toggles.json'), 128 * 1024);
  const toolchainDir = path.join(sandboxHome, 'toolchain');
  const toolchainEntries = TOOLCHAIN_ENTRIES.filter((name) => {
    try { return fs.existsSync(path.join(toolchainDir, name)); } catch (_e) { return false; }
  });
  const binEntries = listDirSafe(path.join(sandboxHome, 'bin')).filter((name) => name.length > 0).slice(0, 80);
  const profileFiles = listDirSafe(profileDir).filter((name) => name.length > 0).slice(0, 80);

  const logFiles = {};
  const addLog = (name, file, maxBytes) => {
    const text = readTailSafe(file, maxBytes || MAX_LOG_TAIL_BYTES);
    if (text.length > 0) logFiles[name] = redactFeedbackText(text);
  };
  addLog('node-output.log', path.join(sandboxHome, 'node-output.log'), MAX_LOG_TAIL_BYTES);
  addLog('dshm-host.log', path.join(sandboxHome, 'dshm-host.log'), MAX_LOG_TAIL_BYTES);
  addLog('dshm-boot-rescue.log', path.join(sandboxHome, 'dshm-boot-rescue.log'), 64 * 1024);
  addLog('home-dshm-boot-rescue.log', path.join(home, 'dshm-boot-rescue.log'), 64 * 1024);
  addLog('profile-quarantine.log', path.join(home, 'profile-quarantine.log'), 64 * 1024);
  addLog('host-crash.log', path.join(sandboxHome, 'host-crash.log'), MAX_LOG_TAIL_BYTES);
  addLog('boot-summary.json', path.join(home, 'boot-summary.json'), 32 * 1024);
  addLog('boot-failed.marker', path.join(home, '.dshm-boot-failed'), 8 * 1024);

  const data = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    version: {
      app: appVersion,
      bundleName: bundleName,
      moduleName: moduleName,
      core: core.current,
      corePrevious: core.previous,
      profile: profile,
      coreMeta: core.meta,
    },
    systemInfo: {
      deviceModel: deviceModel,
      selectedSystemVersion: systemVersion,
      ...facts,
    },
    environment: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      deviceEnv: {
        DSHM_DEVICE_FORM: process.env.DSHM_DEVICE_FORM || '',
        DSHM_DEVICE_MODEL: process.env.DSHM_DEVICE_MODEL || '',
        DSHM_DEVICE_FAMILY: process.env.DSHM_DEVICE_FAMILY || '',
        DSHM_ENTRY_MODULE: process.env.DSHM_ENTRY_MODULE || '',
        DSHM_PC_MODE: process.env.DSHM_PC_MODE || '',
        DSHM_NATIVE_TERMINAL_ONLY: process.env.DSHM_NATIVE_TERMINAL_ONLY || '',
        DSHM_PROFILE: process.env.DSHM_PROFILE || '',
        DSHM_PORT: process.env.DSHM_PORT || '',
        DSHM_SAFE_MODE: process.env.DSHM_SAFE_MODE || '',
      },
      host: {
        profile: profile,
        safeMode: hostReady.safeMode === true,
        startedAt: hostReady.startedAt || '',
        bootIdentity: hostReady.bootIdentity || null,
        workspace: workspace || hostReady.workspace || '',
      },
      runtime: runtime,
      runtimeFacts: runtimeFacts,
      shellEnv: shellEnv,
    },
    tools: {
      toolchain: toolchain,
      toolchainEntries: toolchainEntries,
      binEntries: binEntries,
      wrappers: wrappers,
      natives: runtime && Array.isArray(runtime.natives) ? runtime.natives : [],
    },
    plugins: {
      userRows: userRowsRaw,
      profilePackage: profilePackage,
      marketState: marketState,
      seedToggles: seedToggles,
      profileFiles: profileFiles,
      bootFails: latestBootFails(home, 2),
    },
    logs: {
      files: logFiles,
    },
  };
  const sanitized = sanitizeValue(data, '', 0);
  const text = JSON.stringify(sanitized, null, 2) + '\n';
  return {
    data: sanitized,
    text: text,
    sections: ['版本', '系统信息', '环境', '工具', '插件情况', '最近日志'],
  };
}

function writeReport(sandboxHome, report) {
  const dir = feedbackDirOf(sandboxHome);
  if (!dir) throw new Error('反馈目录不可用');
  fs.mkdirSync(dir, { recursive: true });
  const name = `dshm-feedback-${safeStamp()}.json`;
  const target = path.join(dir, name);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, report.text, 'utf8');
  fs.renameSync(tmp, target);
  // 只保留最近 20 份，避免长期堆积。
  try {
    const all = fs.readdirSync(dir).filter((n) => /^dshm-feedback-.*\.json$/.test(n)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - 20))) {
      try { fs.rmSync(path.join(dir, old), { force: true }); } catch (_e) { /* ignore */ }
    }
  } catch (_e) { /* ignore */ }
  return {
    name: name,
    path: target,
    sizeBytes: Buffer.byteLength(report.text, 'utf8'),
  };
}

function sendJson(response, status, body) {
  if (response.destroyed) return;
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

function isLoopbackRequest(request) {
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
  if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
  if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
  if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
  return true;
}

async function readJsonBody(request, limit) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (Buffer.byteLength(body) > limit) throw new Error('body too large');
  }
  const parsed = JSON.parse(body || '{}');
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be a JSON object');
  return parsed;
}

function registerFeedback(ctx, options) {
  const opts = options || {};
  const home = String(opts.home || '').trim();
  const sandboxHome = String(opts.sandboxHome || '').trim();
  const workspace = String(opts.workspace || '').trim();
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function' || home.length === 0 || sandboxHome.length === 0) {
    diag('问题反馈：缺少 webServer/home/sandboxHome，跳过注册');
    return null;
  }
  const readHostToken = () => {
    try {
      const parsed = JSON.parse(readTextSafe(path.join(home, 'host-ready.json'), 1024 * 1024));
      return parsed && typeof parsed.token === 'string' ? parsed.token : '';
    } catch (_e) {
      return '';
    }
  };
  const requestToken = (request) => {
    const header = request.headers && typeof request.headers['x-dshm-token'] === 'string'
      ? request.headers['x-dshm-token'] : '';
    if (header.length > 0) return header;
    try {
      return new URL(request.url || '/', 'http://localhost').searchParams.get('token') || '';
    } catch (_e) {
      return '';
    }
  };
  const hostTokenOk = (request) => {
    const expected = readHostToken();
    const provided = requestToken(request);
    if (expected.length === 0 || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    return diff === 0;
  };
  const contextOf = (body) => ({
    appVersion: typeof body.appVersion === 'string' ? body.appVersion : '',
    bundleName: typeof body.bundleName === 'string' ? body.bundleName : '',
    moduleName: typeof body.moduleName === 'string' ? body.moduleName : '',
    deviceFacts: body.deviceFacts && typeof body.deviceFacts === 'object' ? body.deviceFacts : {},
    deviceModel: typeof body.deviceModel === 'string' ? body.deviceModel : '',
    osVersion: typeof body.osVersion === 'string' ? body.osVersion : '',
  });
  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-feedback/status',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
        if (request.method !== 'GET') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
        sendJson(response, 200, { ok: true, formUrl: FEISHU_FORM_URL });
      },
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-feedback/prepare',
      auth: 'anonymous',
      handler: async (request, response) => {
        try {
          if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
          if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
          if (request.method !== 'POST') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
          if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, message: '需要 application/json' }); return;
          }
          const body = await readJsonBody(request, 512 * 1024);
          const input = contextOf(body);
          const report = buildFeedbackReport({ input: input, home: home, sandboxHome: sandboxHome, workspace: workspace });
          if (Buffer.byteLength(report.text, 'utf8') > MAX_REPORT_BYTES) {
            sendJson(response, 413, { ok: false, message: '日志文件过大', code: 'too_large' }); return;
          }
          const saved = writeReport(sandboxHome, report);
          sendJson(response, 200, {
            ok: true,
            reportId: saved.name,
            name: saved.name,
            localPath: saved.path,
            sizeBytes: saved.sizeBytes,
            sections: report.sections,
            generatedAt: report.data.generatedAt,
          });
        } catch (error) {
          sendJson(response, 500, { ok: false, message: String(error && error.message ? error.message : error) });
        }
      },
    });
  } catch (error) {
    diag('问题反馈：路由注册失败：' + String(error && error.message ? error.message : error));
    return null;
  }
  diag('问题反馈：已注册 /dshm-feedback/status|prepare（日志仅保存在本地）');
  return { formUrl: FEISHU_FORM_URL };
}

module.exports = {
  FEISHU_FORM_URL,
  redactFeedbackText,
  sanitizeValue,
  buildFeedbackReport,
  writeReport,
  registerFeedback,
};
