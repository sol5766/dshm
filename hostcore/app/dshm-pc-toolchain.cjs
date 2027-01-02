'use strict';
/*
 * DSHM PC（entry / 2in1）开发工具链分级探针（P0）。
 *
 * 【背景】此前 `probeDevecoCli()` 只做 `existsSync/readdirSync`：只能证明目录"看得见"，
 * 不能证明 CLT node / hvigor / ohpm / devecocli / Harmonybrew 工具在 DSHM 沙箱里
 * 真的能 spawn。这里把"存在 / 可读 / 可执行（spawn --version）"拆成独立读数，
 * 写进 `host-ready.json` 的 `runtime.toolchain`，供技能、诊断和后续 P1 包装器决策使用。
 *
 * 【平台边界】只在 `DSHM_DEVICE_FORM === 'desktop'` 运行；其他形态直接返回
 * `{ skipped: true }`，不启动任何子进程、不读写快照，手机/平板行为保持不变。
 * 【安全】探针只执行只读版本命令与 `devecocli auth status`；不构建、不安装、不签名；
 * 子进程环境剔除凭据类变量；输出截断，不打印 token 或整份环境。
 * 【权限读数】环境检测另读 ArkTS 主进程写的 `<filesDir>/computer-control/permission-probe.json`，
 * 暴露 bm（ALLOW_USE_BM）、aa（LOCAL_DEBUG_OTHER_APPS）与全盘文件（ACCESS_USER_FULL_DISK）
 * 三项 PC 开发权限；仅读文件，权限引导由设置页经 CuaLauncher 打开系统设置完成。
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const shellEnv = require('./dshm-pc-shell-env.cjs');

const CLT_BASE = '/data/service/hnp/hmos-clt.org';
const CLT_PREFIX = 'hmos-clt_';
const HVIGOR_MARKERS = [
  path.join('hvigor', 'bin', 'hvigorw.js'),
  path.join('tools', 'hvigor', 'bin', 'hvigorw.js'),
];
const BREW_TOOL_PROBES = [
  ['brew', ['--version']],
  ['node', ['--version']],
  ['npm', ['--version']],
  ['pnpm', ['--version']],
  ['git', ['--version']],
  ['python3', ['--version']],
  ['rg', ['--version']],
  ['java', ['-version']],
  ['curl', ['--version']],
  ['openssl', ['version']],
  ['make', ['--version']],
  ['cmake', ['--version']],
  ['ninja', ['--version']],
];
const MAX_OUTPUT = 64 * 1024;
const PERMISSION_PROBE_FILE = 'permission-probe.json';
const PERMISSION_PROBE_STALE_MS = 30 * 1000;

function isDesktopForm(formOrEnv) {
  const form = typeof formOrEnv === 'object' && formOrEnv !== null
    ? formOrEnv.DSHM_DEVICE_FORM
    : formOrEnv;
  return String(form || '').trim().toLowerCase() === 'desktop';
}

function readJsonFile(file) {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 160) };
  }
}

/** HOME_DIR = <filesDir>/dsh/home；ArkTS 主进程探针写 <filesDir>/computer-control/。 */
function permissionProbeFileFor(home) {
  const base = String(home || '').trim();
  if (!base) return '';
  return path.resolve(base, '../../', 'computer-control', PERMISSION_PROBE_FILE);
}

/**
 * 读取主进程权限探针里的两项 PC 开发权限读数（只读、fail-closed）。
 * 文件缺失/非法/超过 30 秒未心跳都按未就绪处理，避免把过期授权显示成可用。
 */
function readDevPermissionProbe(home, now = Date.now()) {
  const probeFile = permissionProbeFileFor(home);
  const empty = {
    available: false,
    fresh: false,
    probeFile,
    updatedAt: 0,
    allowUseBm: false,
    localDebugOtherApps: false,
    controlDevice: false,
    screenCapture: false,
    fullDisk: false,
    permission: 'unknown',
    devPermission: 'unknown',
    fullDiskPermission: 'unknown',
  };
  if (!probeFile) return empty;
  const parsed = readJsonFile(probeFile);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
    return empty;
  }
  const updatedAt = Number(parsed.value.updatedAt) || 0;
  const fresh = updatedAt > 0 && Number.isFinite(updatedAt) && now - updatedAt <= PERMISSION_PROBE_STALE_MS;
  const perms = parsed.value.permissions && typeof parsed.value.permissions === 'object' && !Array.isArray(parsed.value.permissions)
    ? parsed.value.permissions
    : {};
  const controlDevice = fresh && perms.controlDevice === true;
  const screenCapture = fresh && perms.screenCapture === true;
  const allowUseBm = fresh && perms.allowUseBm === true;
  const localDebugOtherApps = fresh && perms.localDebugOtherApps === true;
  const fullDisk = fresh && perms.fullDisk === true;
  return {
    available: true,
    fresh,
    probeFile,
    updatedAt,
    allowUseBm,
    localDebugOtherApps,
    controlDevice,
    screenCapture,
    fullDisk,
    permission: !fresh ? 'stale' : (controlDevice && screenCapture ? 'granted' : 'needs-grant'),
    devPermission: !fresh ? 'stale' : (allowUseBm && localDebugOtherApps ? 'granted' : 'needs-grant'),
    fullDiskPermission: !fresh ? 'stale' : (fullDisk ? 'granted' : 'needs-grant'),
  };
}

/** 文件/目录是否存在、可读、可执行（access 用 X_OK，不改变任何文件）。 */
function pathInfo(target) {
  const out = { exists: false, readable: false, executable: false, isFile: false, isDir: false };
  if (!target) return out;
  try {
    const st = fs.statSync(target);
    out.exists = true;
    out.isFile = st.isFile();
    out.isDir = st.isDirectory();
  } catch (e) {
    if (e && (e.code === 'EACCES' || e.code === 'EPERM')) out.error = e.code;
    return out;
  }
  try { fs.accessSync(target, fs.constants.R_OK); out.readable = true; } catch { /* 不可读 */ }
  try { fs.accessSync(target, fs.constants.X_OK); out.executable = true; } catch { /* 不可执行 */ }
  return out;
}

function isWritableDir(target) {
  if (!target) return false;
  try {
    const st = fs.statSync(target);
    if (!st.isDirectory()) return false;
    fs.accessSync(target, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function probeWorkingDir(env, options = {}) {
  const candidates = [];
  const add = (value) => {
    const p = typeof value === 'string' ? value.trim() : '';
    if (p.length > 0 && !candidates.includes(p)) candidates.push(p);
  };
  add(options.cwd);
  add(options.home);
  add(env.DSHM_HOME);
  if (typeof env.DSHM_SANDBOX_HOME === 'string') {
    add(path.join(env.DSHM_SANDBOX_HOME, 'tmp'));
    add(env.DSHM_SANDBOX_HOME);
  }
  add(options.userHome);
  add(env.DSHM_PUBLIC_DOWNLOAD);
  for (const candidate of candidates) {
    if (isWritableDir(candidate)) return candidate;
  }
  return '';
}

function listDirSafe(dir) {
  try {
    return { ok: true, names: fs.readdirSync(dir) };
  } catch (e) {
    return { ok: false, names: [], error: String(e && (e.code || e.message) || e).slice(0, 120) };
  }
}

function executableInPath(name, env, delimiter = ':') {
  const sep = delimiter || path.delimiter || ':';
  for (const dir of String((env && env.PATH) || '').split(sep)) {
    const base = dir.trim();
    if (base.length === 0) continue;
    const candidate = path.join(base, name);
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch { /* 继续找 */ }
  }
  return '';
}

function pathDirs(env) {
  const raw = String((env && env.PATH) || '');
  const out = [];
  for (const item of raw.split(':')) {
    const dir = String(item || '').trim().replace(/\/+$/, '');
    if (dir.length > 0 && !out.includes(dir)) out.push(dir);
  }
  return out;
}

/** 从登录 shell PATH / 常见安装位置反推 DevEco CLT 根（适配 commandline-tools/current 等手工安装）。 */
function cltRootCandidates(env, userHome) {
  const out = [];
  const add = (value, source) => {
    if (typeof value !== 'string') return;
    const dir = value.trim().replace(/\/+$/, '');
    if (dir.length === 0 || out.some((item) => item.path === dir)) return;
    out.push({ path: dir, source });
  };
  for (const [key, source] of [['DEVECO_HOME', 'DEVECO_HOME'], ['COMMAND_LINE_TOOL_PATH', 'env'], ['DEVECO_CLI_CLT_PATH', 'env']]) {
    if (typeof env[key] === 'string' && env[key].trim().length > 0) add(env[key], source);
  }
  if (typeof userHome === 'string' && userHome.trim().length > 0) {
    const home = userHome.trim().replace(/\/+$/, '');
    for (const rel of ['usr/local/commandline-tools/current', 'commandline-tools/current', '.deveco/commandline-tools/current', 'usr/local/hmos-clt', '.local/commandline-tools/current']) {
      add(path.join(home, rel), 'userHome');
    }
  }
  for (const raw of pathDirs(env)) {
    const dir = raw.replace(/\/+$/, '');
    if (dir.endsWith('/hvigor/bin')) {
      add(dir.slice(0, -'/hvigor/bin'.length), 'PATH');
    } else if (dir.endsWith('/ohpm/bin')) {
      add(dir.slice(0, -'/ohpm/bin'.length), 'PATH');
    } else {
      const sdkAt = dir.indexOf('/sdk/default/openharmony');
      if (sdkAt > 0) {
        add(dir.slice(0, sdkAt), 'PATH');
      } else if (dir.endsWith('/bin') && (pathInfo(path.join(dir, 'hvigorw.js')).exists
        || pathInfo(path.join(dir, '..', 'hvigor', 'bin', 'hvigorw.js')).exists)) {
        add(path.dirname(dir), 'PATH');
      } else if (pathInfo(path.join(dir, 'hvigor', 'bin', 'hvigorw.js')).exists) {
        add(dir, 'PATH');
      }
    }
  }
  return out;
}

/** 扫 CLT 候选：先看显式 DEVECO_HOME，再按版本倒序扫描 hnp 基目录（不写死版本号）。 */
function resolveClt(options = {}) {
  const env = options.env || process.env;
  const base = String(options.cltBase || CLT_BASE);
  const baseDir = pathInfo(base);
  const list = listDirSafe(base);
  const names = list.names
    .filter((name) => name.startsWith(CLT_PREFIX))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const candidates = [];
  const addCandidate = (dir, source) => {
    if (!dir) return;
    const normalized = String(dir).trim().replace(/\/+$/, '');
    if (normalized.length === 0 || candidates.some((item) => item.path === normalized)) return;
    const info = pathInfo(normalized);
    const markers = HVIGOR_MARKERS.map((rel) => {
      const file = path.join(normalized, rel);
      const fi = pathInfo(file);
      return { path: file, exists: fi.exists, readable: fi.readable };
    });
    candidates.push({
      path: normalized,
      source,
      exists: info.exists,
      readable: info.readable,
      hasHvigor: markers.some((marker) => marker.exists && marker.readable),
      hvigorMarkers: markers,
    });
  };
  for (const item of cltRootCandidates(env, options.userHome)) addCandidate(item.path, item.source);
  for (const name of names) addCandidate(path.join(base, name), 'hnp');
  const root = candidates.find((item) => item.hasHvigor) || candidates.find((item) => item.exists) || null;
  return {
    base,
    exists: baseDir.exists,
    readable: baseDir.readable,
    baseError: list.ok ? '' : list.error,
    candidateCount: names.length,
    candidates,
    root: root ? root.path : null,
  };
}

/** 读 SDK 中的 API 版本信息：兼容版本目录布局与 CLT 的 ets/oh-uni-package.json 布局。 */
function readSdkPackageInfo(sdkRoot) {
  const root = String(sdkRoot || '');
  const info = {
    root,
    exists: false,
    readable: false,
    openharmony: '',
    levels: [],
    apiVersion: null,
    platformVersion: null,
    version: null,
    source: '',
    packagePath: '',
    error: '',
  };
  if (root.length === 0) return info;
  const oh = path.join(root, 'default', 'openharmony');
  const rootInfo = pathInfo(root);
  const ohInfo = pathInfo(oh);
  info.exists = rootInfo.exists;
  info.readable = rootInfo.readable;
  info.openharmony = ohInfo.exists ? oh : '';
  if (!ohInfo.exists) {
    info.error = rootInfo.exists ? '缺少 default/openharmony' : 'SDK 根不存在';
    return info;
  }
  if (!ohInfo.readable) {
    info.error = 'default/openharmony 不可读';
    return info;
  }
  const list = listDirSafe(oh);
  const numeric = list.names.filter((name) => /^\d+$/.test(name))
    .sort((a, b) => Number(b) - Number(a));
  info.levels = numeric;
  if (numeric.length > 0) {
    info.apiVersion = numeric[0];
    info.source = 'versioned-dir';
    return info;
  }
  // CLT 布局：sdk/default/openharmony/{ets,js,native,previewer,toolchains}
  const pkgRel = path.join('ets', 'oh-uni-package.json');
  const pkgPath = path.join(oh, pkgRel);
  const pkgInfo = pathInfo(pkgPath);
  info.packagePath = pkgPath;
  if (!pkgInfo.exists || !pkgInfo.readable) {
    info.error = '未找到 ets/oh-uni-package.json';
    return info;
  }
  const parsed = readJsonFile(pkgPath);
  if (!parsed.ok) {
    info.error = 'oh-uni-package.json 解析失败：' + parsed.error;
    return info;
  }
  const data = parsed.value && typeof parsed.value === 'object' ? parsed.value : {};
  if (data.apiVersion !== undefined && data.apiVersion !== null && String(data.apiVersion).length > 0) {
    info.apiVersion = String(data.apiVersion);
    info.levels = [info.apiVersion];
    info.source = 'oh-uni-package.json';
  }
  if (data.platformVersion !== undefined && data.platformVersion !== null) {
    info.platformVersion = String(data.platformVersion);
  }
  if (data.version !== undefined && data.version !== null) info.version = String(data.version);
  if (info.apiVersion === null) info.error = 'oh-uni-package.json 缺少 apiVersion';
  return info;
}

function resolveSdk(cltRoot, env, userHome = '') {
  const candidates = [];
  const add = (value) => {
    if (typeof value === 'string' && value.trim().length > 0 && !candidates.includes(value.trim())) candidates.push(value.trim());
  };
  for (const value of [env.DEVECO_SDK_HOME, env.OHOS_SDK_HOME, env.OHOS_BASE_SDK_HOME]) add(value);
  if (cltRoot) add(path.join(cltRoot, 'sdk'));
  if (userHome) {
    add(path.join(userHome, 'usr/local/commandline-tools/current/sdk'));
    add(path.join(userHome, 'commandline-tools/current/sdk'));
    add(path.join(userHome, '.deveco/commandline-tools/current/sdk'));
  }
  for (const dir of pathDirs(env)) {
    const at = dir.indexOf('/sdk/default/openharmony');
    if (at > 0) add(dir.slice(0, at + '/sdk'.length));
  }
  for (const candidate of candidates) {
    const info = readSdkPackageInfo(candidate);
    if (info.exists) return { ...info, rootSource: candidate === env.DEVECO_SDK_HOME ? 'DEVECO_SDK_HOME' : 'candidate', candidates };
  }
  return {
    ...readSdkPackageInfo(candidates[0] || ''),
    rootSource: candidates.length > 0 ? 'candidate' : '',
    candidates,
  };
}

function findNpmDevecoCli(userHome) {
  const out = [];
  if (!userHome) return out;
  const roots = [
    path.join(userHome, '.npm-global', 'lib', 'node_modules', '@deveco'),
    path.join(userHome, '.npm', 'lib', 'node_modules', '@deveco'),
    path.join(userHome, 'npm', 'lib', 'node_modules', '@deveco'),
    path.join(userHome, 'usr', 'local', 'lib', 'node_modules', '@deveco'),
    path.join(userHome, 'node_modules', '@deveco'),
  ];
  const walk = (dir, depth) => {
    if (depth > 5) return;
    const list = listDirSafe(dir);
    if (!list.ok) return;
    for (const name of list.names) {
      const full = path.join(dir, name);
      const info = pathInfo(full);
      if (info.isDir && name.startsWith('deveco-cli-')) {
        for (const rel of ['dist/cli.js', 'cli.js', 'bin/cli.js']) {
          const cli = path.join(full, rel);
          if (pathInfo(cli).exists) { out.push(cli); break; }
        }
      }
      if (info.isDir && (name === 'node_modules' || name === '@deveco' || name.startsWith('deveco-'))) {
        walk(full, depth + 1);
        const nested = path.join(full, 'node_modules', '@deveco');
        if (pathInfo(nested).isDir && name !== 'node_modules') walk(nested, depth + 1);
      }
    }
  };
  for (const root of roots) walk(root, 0);
  return out;
}

function resolveWrapperJs(wrapper) {
  if (!wrapper) return '';
  let real = wrapper;
  try { real = fs.realpathSync(wrapper); } catch { /* 保留原路径 */ }
  if (real.endsWith('.js')) return real;
  try {
    const text = fs.readFileSync(wrapper, 'utf8');
    if (text.includes('DSHM PC devecocli wrapper')) {
      const match = /exec\s+[^\n]*?'([^']+\.js)'\s+"\$@"/.exec(text);
      const target = match && match[1] ? match[1] : '';
      if (target.length > 0 && pathInfo(target).exists) return resolveWrapperJs(target);
      return '';
    }
    const match = /(\/[^\s'"]+\.js)/.exec(text);
    if (match && pathInfo(match[1]).exists) return match[1];
  } catch { /* 继续 */ }
  return real;
}

function resolveDevecocli(root, env, userHome) {
  const candidates = [];
  const add = (value, source) => {
    if (typeof value !== 'string' || value.trim().length === 0) return;
    const p = value.trim();
    if (candidates.some((item) => item.path === p)) return;
    candidates.push({ path: p, source });
  };
  add(env.DEVECO_CLI, 'DEVECO_CLI');
  if (root) add(path.join(root, 'bin', 'devecocli'), 'clt');
  if (userHome) {
    for (const rel of ['.deveco/bin/devecocli', 'npm/bin/devecocli', '.npm-global/bin/devecocli', '.local/bin/devecocli', 'usr/local/bin/devecocli']) {
      add(path.join(userHome, rel), 'home');
    }
  }
  for (const cli of findNpmDevecoCli(userHome)) add(cli, 'npm-global');
  add(executableInPath('devecocli', env), 'PATH');
  let first = null;
  let realPath = '';
  for (const item of candidates) {
    if (!pathInfo(item.path).exists) continue;
    const resolved = resolveWrapperJs(item.path);
    if (!resolved) continue;
    first = item;
    realPath = resolved;
    break;
  }
  if (!first) {
    const fallback = candidates[0] || null;
    return { wrapper: fallback ? fallback.path : '', realPath: '', source: fallback ? fallback.source : '', candidates, info: pathInfo('') };
  }
  return {
    wrapper: first.path,
    realPath,
    source: first.source,
    candidates,
    info: pathInfo(realPath || first.path),
  };
}

/** 解析 `devecocli auth status`；不保存原始输出，避免把账号信息写进日志。 */
function parseDevecocliAuth(probe) {
  const base = { checked: true, ok: false, state: 'error', exitCode: null, note: '' };
  if (!probe) return { checked: false, ok: false, state: 'unavailable', exitCode: null, note: 'devecocli 不可用' };
  if (probe.errorCode || probe.error) {
    return { ...base, state: 'error', exitCode: null, note: `${probe.errorCode || 'spawn'}：${String(probe.error || '').slice(0, 120)}` };
  }
  const exitCode = Number.isInteger(probe.exitCode) ? probe.exitCode : null;
  if (!probe.ok || exitCode !== 0) {
    return { ...base, state: 'error', exitCode, note: `auth status 退出码 ${exitCode === null ? '?' : exitCode}` };
  }
  const text = `${probe.stdout || ''}\n${probe.stderr || ''}`.trim();
  if (text.length === 0) {
    return { ...base, state: 'unknown', exitCode, note: 'auth status 无输出' };
  }
  const lower = text.toLowerCase();
  if (/not logged in|not login|no login|login required|please log in|未登录|未认证/.test(lower)) {
    return { ...base, state: 'not_logged_in', exitCode, note: 'Not logged in' };
  }
  return { ...base, ok: true, state: 'logged_in', exitCode, note: '已登录' };
}

function pickVersion(text) {
  const line = String(text || '').split(/\r?\n/).map((item) => item.trim()).find((item) => /\d+\.\d+/.test(item));
  if (!line) return null;
  const match = /\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9._-]+)?/.exec(line);
  return match ? match[0] : line.slice(0, 80);
}

/** 构造探针子进程环境：剔除凭据类变量，前置 node 目录；不修改宿主 env。 */
function probeSpawnEnv(env, nodePath, cwd = '') {
  const out = {};
  for (const [key, value] of Object.entries(env || {})) {
    if (typeof value !== 'string') continue;
    if (/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) continue;
    if (key.startsWith('DSHM_') || key.startsWith('DSH_')) continue;
    out[key] = value;
  }
  const nodeDir = nodePath ? path.dirname(nodePath) : '';
  if (nodeDir) out.PATH = [nodeDir, out.PATH || ''].filter(Boolean).join(':');
  /* 外部 CLT node / 随包 nodecli 都依赖 libc++_shared.so；只给 bundle libs 在部分 PC
     会造成 spawn 出的 node 找不到库（飞书 #148/#151/#154）。系统库目录一并带入。 */
  const libs = [];
  const addLib = (value) => {
    const dir = String(value || '').trim();
    if (dir.length > 0 && !libs.includes(dir)) libs.push(dir);
  };
  /* 系统库优先：先命中系统已签名的 libc++_shared.so；bundle libs 置后兜底。 */
  for (const dir of ['/system/lib64', '/system/lib64/platformsdk', '/system/lib64/chipset-pub-sdk', '/system/lib64/ndk']) addLib(dir);
  if (typeof env.DSHM_NATIVE_LIBS === 'string') addLib(env.DSHM_NATIVE_LIBS);
  const currentLibs = String(env.LD_LIBRARY_PATH || '').split(path.delimiter).filter((item) => item.length > 0);
  const merged = libs.concat(currentLibs.filter((item) => !libs.includes(item)));
  if (merged.length > 0) out.LD_LIBRARY_PATH = merged.join(path.delimiter);
  if (!out.DSHM_NODE_LIBNODE && typeof env.DSHM_NODE_LIBNODE === 'string' && env.DSHM_NODE_LIBNODE.length > 0) {
    out.DSHM_NODE_LIBNODE = env.DSHM_NODE_LIBNODE;
  }
  if (cwd) out.PWD = cwd;
  return out;
}

function runCapture(command, args, options = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      resolve({ ...result, ms: Date.now() - started });
    };
    try {
      child = spawn(command, args || [], {
        env: options.env || process.env,
        cwd: options.cwd || undefined,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({
        ok: false, exitCode: null, signal: null, errorCode: e && e.code ? e.code : 'SPAWN_ERROR',
        error: String(e && e.message ? e.message : e).slice(0, 160), stdout: '', stderr: '', ms: Date.now() - started,
      });
      return;
    }
    timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
      finish({
        ok: false, exitCode: null, signal: 'TIMEOUT', errorCode: 'TIMEOUT',
        error: `超时 ${options.timeoutMs || 4000}ms`, stdout: stdout.slice(0, 400), stderr: stderr.slice(0, 400),
      });
    }, Number.isFinite(options.timeoutMs) ? options.timeoutMs : 4000);
    if (typeof timer.unref === 'function') timer.unref();
    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString('utf8').slice(0, MAX_OUTPUT - stdout.length);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString('utf8').slice(0, MAX_OUTPUT - stderr.length);
    });
    child.on('error', (error) => {
      finish({
        ok: false, exitCode: null, signal: null, errorCode: error && error.code ? error.code : 'SPAWN_ERROR',
        error: String(error && error.message ? error.message : error).slice(0, 160), stdout: '', stderr: '',
      });
    });
    child.on('close', (code, signal) => {
      finish({
        ok: code === 0 && !signal,
        exitCode: Number.isInteger(code) ? code : null,
        signal: signal || null,
        errorCode: code === 0 && !signal ? null : (signal || 'EXIT'),
        error: code === 0 && !signal ? '' : (signal ? `signal ${signal}` : `exit ${code}`),
        stdout: stdout.slice(0, 400),
        stderr: stderr.slice(0, 400),
      });
    });
  });
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function toolRecord(pathValue, source, probe) {
  const info = pathInfo(pathValue);
  const output = probe ? String(probe.stdout || probe.stderr || '').trim() : '';
  const detail = probe && !probe.ok
    ? String(probe.stderr || probe.stdout || probe.error || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    : '';
  return {
    path: pathValue || '',
    source: source || '',
    exists: info.exists,
    readable: info.readable,
    executable: info.executable,
    version: probe && probe.ok ? (pickVersion(output) || output.split(/\r?\n/)[0].slice(0, 80)) : null,
    probe: probe ? {
      ok: probe.ok === true,
      exitCode: Number.isInteger(probe.exitCode) ? probe.exitCode : null,
      signal: probe.signal || null,
      errorCode: probe.errorCode || null,
      error: probe.error ? String(probe.error).slice(0, 160) : '',
      detail,
    } : null,
  };
}

function listBrewBinStats(binDir) {
  const out = { path: binDir, exists: false, readable: false, entryCount: 0, readableCount: 0, executableCount: 0 };
  if (!binDir) return out;
  const info = pathInfo(binDir);
  out.exists = info.exists;
  out.readable = info.readable;
  if (!info.exists || !info.isDir) return out;
  const list = listDirSafe(binDir);
  if (!list.ok) return out;
  const names = list.names.slice(0, 4000);
  out.entryCount = names.length;
  if (list.names.length > names.length) out.truncated = true;
  for (const name of names) {
    const full = path.join(binDir, name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      try { fs.accessSync(full, fs.constants.R_OK); out.readableCount += 1; } catch { /* ignore */ }
      try { fs.accessSync(full, fs.constants.X_OK); out.executableCount += 1; } catch { /* ignore */ }
    } catch { /* 断链或不可读 */ }
  }
  return out;
}

function resolveBrewPrefix(env, userHome) {
  const candidates = [];
  const add = (value, source) => {
    if (typeof value !== 'string' || value.trim().length === 0) return;
    const p = value.trim();
    if (!candidates.some((item) => item.path === p)) candidates.push({ path: p, source });
  };
  add(env.HARMONYBREW_PREFIX, 'HARMONYBREW_PREFIX');
  add(env.HOMEBREW_PREFIX, 'HOMEBREW_PREFIX');
  if (userHome) add(path.join(userHome, '.harmonybrew'), 'userHome');
  const hit = candidates.find((item) => pathInfo(item.path).exists) || candidates[0] || null;
  return {
    prefix: hit ? hit.path : '',
    source: hit ? hit.source : '',
    exists: hit ? pathInfo(hit.path).exists : false,
    readable: hit ? pathInfo(hit.path).readable : false,
    candidates,
  };
}

function resolveNode(root, env, userHome) {
  const candidates = [];
  const add = (value, source) => {
    if (typeof value !== 'string' || value.trim().length === 0) return;
    const p = value.trim();
    if (!candidates.some((item) => item.path === p)) candidates.push({ path: p, source });
  };
  add(env.DEVECO_NODE, 'DEVECO_NODE');
  if (root) {
    add(path.join(root, 'node', 'bin', 'node'), 'clt');
    add(path.join(root, 'tools', 'node', 'bin', 'node'), 'clt');
  }
  if (userHome) {
    add(path.join(userHome, '.harmonybrew', 'opt', 'node', 'bin', 'node'), 'harmonybrew');
  }
  add(executableInPath('node', env), 'PATH');
  const hit = candidates.find((item) => pathInfo(item.path).exists) || null;
  return {
    path: hit ? hit.path : '',
    source: hit ? hit.source : '',
    candidates,
  };
}

function resolveNodeVersionProbe(nodePath, env) {
  if (!nodePath) return Promise.resolve(null);
  return runCapture(nodePath, ['--version'], { env: probeSpawnEnv(env, nodePath), timeoutMs: 5000 });
}

function resolveHvigor(root, env) {
  if (root) {
    for (const rel of HVIGOR_MARKERS) {
      const file = path.join(root, rel);
      if (pathInfo(file).exists) return { path: file, source: 'clt' };
    }
  }
  for (const dir of pathDirs(env || {})) {
    const file = path.join(dir, 'hvigorw.js');
    if (pathInfo(file).isFile) return { path: file, source: 'PATH' };
  }
  return { path: '', source: '' };
}

function resolveOhpm(root, env) {
  if (root) {
    const file = path.join(root, 'ohpm', 'bin', 'ohpm');
    if (pathInfo(file).exists) return file;
  }
  for (const dir of pathDirs(env || {})) {
    const file = path.join(dir, 'ohpm');
    if (pathInfo(file).isFile) return file;
  }
  return '';
}

async function probeToolVersion(command, args, env, timeoutMs = 5000) {
  if (!command) return null;
  return runCapture(command, args, { env, timeoutMs });
}

async function probePcToolchain(options = {}) {
  const env = options.env || process.env;
  const form = options.form || env.DSHM_DEVICE_FORM || '';
  if (!isDesktopForm({ DSHM_DEVICE_FORM: form })) {
    return {
      ok: false,
      skipped: true,
      reason: 'desktop only',
      form: String(form || ''),
      probedAt: new Date().toISOString(),
    };
  }
  const userHome = String(options.userHome || '').trim();
  const home = String(options.home || env.DSHM_HOME || '').trim();
  const snapshotFile = shellEnv.snapshotFilePath(home);
  const snapshot = options.snapshot || (snapshotFile ? shellEnv.readSnapshot(snapshotFile) : null);
  const clt = resolveClt({ env, cltBase: options.cltBase, userHome });
  const root = clt.root;
  const nodeRef = resolveNode(root, env, userHome);
  const hvigorRef = resolveHvigor(root, env);
  const ohpmPath = resolveOhpm(root, env);
  const cliRef = resolveDevecocli(root, env, userHome);
  const sdk = resolveSdk(root, env, userHome);
  const brewRef = resolveBrewPrefix(env, userHome);
  const brewBin = brewRef.prefix ? path.join(brewRef.prefix, 'bin') : '';
  const probeCwd = probeWorkingDir(env, options);
  const probeEnv = probeSpawnEnv(env, nodeRef.path, probeCwd);
  /* devecocli auth status 与登录态按 HOME 读取；Host 进程 HOME 是沙箱目录，
   * 探针必须显式用真实用户 home，否则已登录会被误报 not_logged_in。 */
  if (userHome.length > 0) {
    probeEnv.HOME = userHome;
    probeEnv.USERPROFILE = userHome;
  }

  const jobs = [
    ['node', nodeRef.path, ['--version'], 5000],
    ['hvigor', hvigorRef.path, ['--version'], 10000],
    ['ohpm', ohpmPath, ['-v'], 6000],
    ['devecocli-version', cliRef.realPath, ['--version'], 8000],
    ['devecocli-auth', cliRef.realPath, ['auth', 'status'], 10000],
  ];
  const brewJobs = brewRef.exists ? BREW_TOOL_PROBES.map(([name, args]) => ({
    name,
    path: path.join(brewBin, name),
    args,
  })) : [];
  const allJobs = jobs.map(([name, file, args, timeoutMs]) => ({
    key: name, name, file, args, timeoutMs, viaNode: name === 'hvigor' || name.startsWith('devecocli'),
  })).concat(brewJobs.map((job) => ({
    key: 'brew:' + job.name, name: job.name, file: job.path, args: job.args, timeoutMs: 3000, viaNode: false, brew: true,
  })));
  const runOne = async (job) => {
    if (!job.file) return { key: job.key, probe: null };
    if (job.viaNode) {
      if (!nodeRef.path) return { key: job.key, probe: null };
      return { key: job.key, probe: await runCapture(nodeRef.path, [job.file, ...job.args], { env: probeEnv, cwd: probeCwd, timeoutMs: job.timeoutMs }) };
    }
    return { key: job.key, probe: await runCapture(job.file, job.args, { env: probeEnv, cwd: probeCwd, timeoutMs: job.timeoutMs }) };
  };
  const outcomes = await mapLimit(allJobs, 3, runOne);
  const probeOf = (key) => {
    const hit = outcomes.find((item) => item.key === key);
    return hit ? hit.probe : null;
  };

  const node = {
    ...toolRecord(nodeRef.path, nodeRef.source || (nodeRef.path ? 'PATH' : ''), probeOf('node')),
    candidates: nodeRef.candidates.map((item) => ({ ...item, ...pathInfo(item.path) })),
  };
  const hvigor = toolRecord(hvigorRef.path, hvigorRef.source, probeOf('hvigor'));
  const ohpm = toolRecord(ohpmPath, ohpmPath ? 'clt' : '', probeOf('ohpm'));
  const devecocliVersion = probeOf('devecocli-version');
  const devecocli = {
    ...toolRecord(cliRef.realPath, cliRef.source, devecocliVersion),
    wrapper: cliRef.wrapper || '',
    realPath: cliRef.realPath || '',
    candidates: cliRef.candidates.map((item) => ({ ...item, ...pathInfo(item.path) })),
    auth: cliRef.realPath && nodeRef.path
      ? parseDevecocliAuth(probeOf('devecocli-auth'))
      : { checked: false, ok: false, state: 'unavailable', exitCode: null, note: '缺少 devecocli 或 node' },
  };
  const brewTools = {};
  for (const [name] of BREW_TOOL_PROBES) {
    const file = brewBin ? path.join(brewBin, name) : '';
    const probe = brewRef.exists ? probeOf('brew:' + name) : null;
    brewTools[name] = toolRecord(file, file ? 'harmonybrew' : '', probe);
  }
  const brew = {
    ...brewRef,
    bin: listBrewBinStats(brewBin),
    tools: brewTools,
  };
  const hdcPath = executableInPath('hdc', env);
  const hdc = {
    available: hdcPath.length > 0,
    path: hdcPath,
    note: hdcPath.length > 0 ? 'PATH 中找到 hdc（仅探测，未执行）' : 'DSHM 当前未提供 hdc 开发客户端（P1 接入）',
  };
  const ready = Boolean(node.probe && node.probe.ok && (
    (hvigor.probe && hvigor.probe.ok) || (ohpm.probe && ohpm.probe.ok) || (devecocli.probe && devecocli.probe.ok)));
  const permissions = readDevPermissionProbe(home, options.now);
  const result = {
    ok: ready,
    probeCompleted: true,
    form: 'desktop',
    probedAt: new Date().toISOString(),
    probeCwd,
    shellEnv: snapshot ? shellEnv.snapshotSummary(snapshot) : null,
    permissions,
    clt,
    node,
    hvigor,
    ohpm,
    devecocli,
    sdk,
    brew,
    hdc,
  };
  return result;
}

async function probeAndRecordPcToolchain(options = {}) {
  const result = await probePcToolchain(options);
  if (result.skipped) return result;
  if (typeof options.record === 'function') {
    try { options.record(result); } catch (e) {
      if (typeof options.diag === 'function') options.diag(`PC 工具链探针：写入 runtime.toolchain 失败：${String(e && e.message ? e.message : e)}`);
    }
  }
  if (typeof options.diag === 'function') {
    const parts = [
      `node=${result.node.probe && result.node.probe.ok ? 'OK' : 'FAIL'}`,
      `hvigor=${result.hvigor.readable ? (result.hvigor.probe && result.hvigor.probe.ok ? 'OK' : 'READ') : 'MISS'}`,
      `ohpm=${result.ohpm.exists ? (result.ohpm.probe && result.ohpm.probe.ok ? 'OK' : 'READ') : 'MISS'}`,
      `devecocli=${result.devecocli.auth.state}`,
      `brew=${result.brew.exists ? 'YES' : 'NO'}`,
      `sdk=${result.sdk.apiVersion || '?'}`,
      `bm=${result.permissions.allowUseBm ? 'OK' : 'NO'}`,
      `aa=${result.permissions.localDebugOtherApps ? 'OK' : 'NO'}`,
      `fullDisk=${result.permissions.fullDisk ? 'OK' : 'NO'}`,
    ];
    options.diag(`PC 工具链探针：${parts.join(' ')}`);
  }
  return result;
}

module.exports = {
  BREW_TOOL_PROBES,
  CLT_BASE,
  isDesktopForm,
  parseDevecocliAuth,
  pathInfo,
  probeAndRecordPcToolchain,
  probePcToolchain,
  probeSpawnEnv,
  probeWorkingDir,
  readDevPermissionProbe,
  readSdkPackageInfo,
  resolveClt,
  resolveDevecocli,
  resolveHvigor,
  resolveNode,
  resolveOhpm,
  resolveSdk,
  runCapture,
};
