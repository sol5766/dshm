'use strict';
/*
 * DSHM PC（2in1）DevEco / Harmonybrew 运行时包装器（P1）。
 *
 * 【目标】DSHM 的 bash 工具/终端里直接可用 `devecocli`、`hvigorw`、`ohpm`、`hdc`
 * 以及登录 shell PATH 中的 Harmonybrew 工具；不要求用户自己拼 CLT 路径或先 export
 * 一堆环境变量。与 P0 探针共用同一套路径解析，避免"探针说能用、命令找不到"。
 *
 * 【平台】只在 DSHM_DEVICE_FORM=desktop 生成；其他形态返回 skipped，不改 PATH/文件。
 * 【包装器】写到 Host 的 busybox bin 目录（`$DSHM_SANDBOX_HOME/bin`），注释里带生成
 * 时间/解析来源；每次启动与手动 refresh 幂等重写。工具本体不在 bin 里复制，只显式
 * exec 解析到的 CLT/Harmonybrew 可执行文件。
 * 【HOME】包装器把 HOME 置为真实用户 home（ORIGINAL_HOME），与 ZCode 对齐，使
 * `~/.deveco`、`~/.ohos`、`~/.hvigor` 等工具配置落在用户目录；DSHM Host 进程自身的
 * HOME 仍是沙箱目录，不受影响。
 */
const fs = require('node:fs');
const path = require('node:path');
const toolchain = require('./dshm-pc-toolchain.cjs');
const shellEnv = require('./dshm-pc-shell-env.cjs');

const WRAPPER_STATUS_FILE = 'pc-deveco-wrappers.json';

function shQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function readShebang(binDir) {
  try {
    const ash = path.join(binDir, 'ash');
    fs.accessSync(ash, fs.constants.X_OK);
    return '#!' + ash;
  } catch {
    return '#!/system/bin/sh';
  }
}

function writeExecutable(file, content) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o755 });
    try { fs.chmodSync(tmp, 0o755); } catch { /* 文件系统不支持 chmod 时保持可写 */ }
    fs.renameSync(tmp, file);
    return { ok: true };
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function wrapperEnvLines(tech, userHome) {
  const lines = [];
  if (userHome) {
    lines.push(`export HOME=${shQuote(userHome)}`);
    lines.push('export USERPROFILE="$HOME"');
  }
  lines.push(`export DEVECO_HOME=${shQuote(tech.root)}`);
  lines.push(`export DEVECO_CLI_CLT_PATH=${shQuote(tech.root)}`);
  lines.push(`export COMMAND_LINE_TOOL_PATH=${shQuote(tech.root)}`);
  lines.push(`export DEVECO_SDK_HOME=${shQuote(tech.sdkRoot)}`);
  lines.push(`export OHOS_BASE_SDK_HOME=${shQuote(tech.sdkRoot)}`);
  lines.push(`export NODE_HOME=${shQuote(tech.nodeDir)}`);
  const pathParts = [tech.nodeDir, path.join(tech.root, 'bin'), path.join(tech.root, 'hvigor', 'bin'), path.join(tech.root, 'ohpm', 'bin')];
  lines.push(`export PATH=${shQuote(pathParts.join(':'))}:"$PATH"`);
  return lines;
}

/* 让 devecocli 内部解析到的 CLT hdc 路径改走 DSHM 本机 hdc 包装器。 */
const DEVECO_HDC_HOOK_SOURCE = `'use strict';
const cp = require('node:child_process');
const target = process.env.DSHM_HDC_WRAPPER || '';
if (target.length > 0) {
  const shouldRewrite = (command) => typeof command === 'string'
    && /(^|\\/)sdk\\/default\\/openharmony\\/toolchains\\/hdc$/.test(command);
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const original = cp[name];
    if (typeof original !== 'function') continue;
    cp[name] = function patchedHdcCommand(command, ...rest) {
      if (shouldRewrite(command)) return original.call(this, target, ...rest);
      return original.apply(this, arguments);
    };
  }
}
`;

function buildWrapper(name, shebang, tech, userHome) {
  const lines = [shebang, `# DSHM PC ${name} wrapper（自动生成，源：dshm-pc-deveco-env.cjs）`, ...wrapperEnvLines(tech, userHome)];
  if (name === 'devecocli') {
    if (tech.hdcHookPath && tech.hdcWrapperPath) {
      lines.push(`export DSHM_HDC_WRAPPER=${shQuote(tech.hdcWrapperPath)}`);
      lines.push(`exec ${shQuote(tech.nodePath)} --require ${shQuote(tech.hdcHookPath)} ${shQuote(tech.devecocli.realPath)} "$@"`);
    } else {
      lines.push(`exec ${shQuote(tech.nodePath)} ${shQuote(tech.devecocli.realPath)} "$@"`);
    }
  } else if (name === 'hvigorw') {
    lines.push(`exec ${shQuote(tech.nodePath)} ${shQuote(tech.hvigor.path)} "$@"`);
  } else if (name === 'ohpm') {
    lines.push(`exec ${shQuote(tech.ohpm.path)} "$@"`);
  } else if (name === 'hdc') {
    /* 本机 2in1：hdc 包装器经 dshm-hdc-local.cjs 接管 list targets/shell/file/install，
       走 DSHM 已授权的本机 hdcd 通道；-v/未知命令仍回退真实 CLT hdc。 */
    if (tech.dshmHome) lines.push(`export DSHM_HOME=${shQuote(tech.dshmHome)}`);
    if (tech.dshmSandboxHome) lines.push(`export DSHM_SANDBOX_HOME=${shQuote(tech.dshmSandboxHome)}`);
    if (tech.hdcLocalCli) {
      lines.push(`exec ${shQuote(tech.nodePath)} ${shQuote(tech.hdcLocalCli)} ${shQuote(tech.hdc.path)} "$@"`);
    } else {
      lines.push(`exec ${shQuote(tech.hdc.path)} "$@"`);
    }
  } else if (name === 'deveco') {
    lines.push(`exec ${shQuote(tech.nodePath)} ${shQuote(tech.devecoCli)} "$@"`);
  }
  return lines.join('\n') + '\n';
}

function resolvePcTech(options) {
  const env = options.env || process.env;
  const userHome = String(options.userHome || '').trim();
  const clt = toolchain.resolveClt({ env, cltBase: options.cltBase });
  const root = clt.root;
  if (!root) return { ok: false, error: '未解析到 DevEco CLT 安装根' };
  const nodeRef = toolchain.resolveNode(root, env, userHome);
  if (!nodeRef.path) return { ok: false, error: '未解析到 CLT node' };
  const sdk = toolchain.resolveSdk(root, env);
  const devecocli = toolchain.resolveDevecocli(root, env, userHome);
  const hvigor = toolchain.resolveHvigor(root, env);
  const ohpm = toolchain.resolveOhpm(root);
  const hdcPath = path.join(root, 'sdk', 'default', 'openharmony', 'toolchains', 'hdc');
  const hdcInfo = toolchain.pathInfo(hdcPath);
  return {
    ok: true,
    root,
    sdkRoot: sdk.root || path.join(root, 'sdk'),
    nodePath: nodeRef.path,
    nodeDir: path.dirname(nodeRef.path),
    devecocli: { realPath: devecocli.realPath || '', wrapper: devecocli.wrapper || '' },
    hvigor: { path: hvigor.path || '' },
    ohpm: { path: ohpm || '' },
    hdc: { path: hdcInfo.exists && hdcInfo.readable ? hdcPath : '' },
    devecoCli: String(options.devecoCli || '').trim(),
  };
}

function wrapperStatusFile(home) {
  const dir = String(home || '').trim();
  return dir ? path.join(dir, WRAPPER_STATUS_FILE) : '';
}

function writeWrapperStatus(home, status) {
  const file = wrapperStatusFile(home);
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(status, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  } catch { /* 状态写失败不影响包装器本身 */ }
}

function readWrapperStatus(home) {
  const file = wrapperStatusFile(home);
  if (!file) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** 同步生成四种包装器；返回状态（不含子进程探针）。 */
function installPcDevecoWrappers(options = {}) {
  const env = options.env || process.env;
  if (!shellEnv.isDesktopForm(env)) {
    return { ok: false, skipped: true, reason: 'desktop only', wrappers: [] };
  }
  const home = String(options.home || env.DSHM_HOME || '').trim();
  const binDir = String(options.binDir || (env.DSHM_SANDBOX_HOME ? path.join(env.DSHM_SANDBOX_HOME, 'bin') : '')).trim();
  if (!binDir) return { ok: false, error: 'binDir 为空', wrappers: [] };
  const userHome = String(options.userHome || '').trim();
  const tech = resolvePcTech(options);
  if (!tech.ok) {
    const result = { ok: false, error: tech.error, binDir, wrappers: [], generatedAt: new Date().toISOString() };
    writeWrapperStatus(home, result);
    return result;
  }
  tech.hdcLocalCli = path.join(__dirname, 'dshm-hdc-local.cjs');
  tech.dshmHome = home;
  tech.dshmSandboxHome = path.dirname(binDir);
  const hdcHookPath = path.join(binDir, 'dshm-deveco-hdc-hook.cjs');
  try {
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(hdcHookPath, DEVECO_HDC_HOOK_SOURCE, { encoding: 'utf8', mode: 0o644 });
    tech.hdcHookPath = hdcHookPath;
    tech.hdcWrapperPath = path.join(binDir, 'hdc');
  } catch {
    tech.hdcHookPath = '';
    tech.hdcWrapperPath = '';
  }
  const shebang = readShebang(binDir);
  const specs = [
    ['devecocli', tech.devecocli.realPath, ['--version']],
    ['hvigorw', tech.hvigor.path, ['--version']],
    ['ohpm', tech.ohpm.path, ['-v']],
    ['hdc', tech.hdc.path, ['-v']],
    ['deveco', tech.devecoCli, ['--version']],
  ];
  const wrappers = [];
  for (const [name, toolPath, args] of specs) {
    if (!toolPath) {
      wrappers.push({ name, path: path.join(binDir, name), available: false, reason: 'tool not found' });
      continue;
    }
    const file = path.join(binDir, name);
    const script = buildWrapper(name, shebang, tech, userHome);
    const written = writeExecutable(file, script);
    wrappers.push({
      name,
      path: file,
      toolPath,
      available: written.ok,
      error: written.ok ? '' : written.error,
      probe: null,
      withArgs: args,
    });
  }
  const result = {
    ok: wrappers.some((item) => item.available),
    skipped: false,
    binDir,
    cltRoot: tech.root,
    sdkRoot: tech.sdkRoot,
    userHome,
    generatedAt: new Date().toISOString(),
    wrappers,
  };
  writeWrapperStatus(home, result);
  if (typeof options.diag === 'function') {
    options.diag(`PC DevEco wrappers：已生成 ${wrappers.filter((item) => item.available).length}/${wrappers.length} 个到 ${binDir}`);
  }
  return result;
}

/** 生成并对每个包装器做一次真实子进程探针；结果写 $DSHM_HOME/pc-deveco-wrappers.json。 */
async function probeAndRecordPcDevecoWrappers(options = {}) {
  const env = options.env || process.env;
  const installed = installPcDevecoWrappers(options);
  if (installed.skipped) return installed;
  const home = String(options.home || env.DSHM_HOME || '').trim();
  const userHome = String(options.userHome || '').trim();
  const cwd = toolchain.probeWorkingDir(env, { cwd: options.cwd, home, userHome });
  const probeEnv = toolchain.probeSpawnEnv(env, '', cwd);
  if (installed.binDir) probeEnv.PATH = [installed.binDir, probeEnv.PATH || ''].filter(Boolean).join(':');
  const wrappers = [];
  for (const item of installed.wrappers || []) {
    if (!item.available) { wrappers.push(item); continue; }
    const probe = await toolchain.runCapture(item.path, item.withArgs || ['--version'], {
      env: probeEnv, cwd, timeoutMs: 10000,
    });
    wrappers.push({
      ...item,
      probe: {
        ok: probe.ok === true,
        exitCode: Number.isInteger(probe.exitCode) ? probe.exitCode : null,
        signal: probe.signal || null,
        errorCode: probe.errorCode || null,
        error: probe.error ? String(probe.error).slice(0, 160) : '',
        detail: probe.ok ? '' : String(probe.stderr || probe.stdout || probe.error || '').replace(/\s+/g, ' ').trim().slice(0, 200),
        version: probe.ok ? String(probe.stdout || probe.stderr || '').trim().split(/\r?\n/)[0].slice(0, 80) : null,
      },
    });
  }
  const result = {
    ...installed,
    wrappers,
    verifiedAt: new Date().toISOString(),
    ok: wrappers.some((item) => item.probe && item.probe.ok),
  };
  writeWrapperStatus(home, result);
  if (typeof options.diag === 'function') {
    const summary = wrappers.map((item) => `${item.name}=${item.probe && item.probe.ok ? 'OK' : 'FAIL'}`).join(' ');
    options.diag(`PC DevEco wrappers 探针：${summary}`);
  }
  return result;
}

module.exports = {
  WRAPPER_STATUS_FILE,
  installPcDevecoWrappers,
  probeAndRecordPcDevecoWrappers,
  readWrapperStatus,
  resolvePcTech,
  wrapperStatusFile,
};
