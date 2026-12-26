'use strict';
/*
 * PC 本机 hdc 包装器后端：把官方 hdc CLI 的本机设备命令接到 DSHM 已授权的
 * 本机 hdcd 通道（127.0.0.1:<device-control/port>），让 devecocli device/run/log/ui
 * 等依赖 `hdc list targets` 的工具链在 2in1 本机可用。
 *
 * 只接管本机目标所需的子命令：
 *   list targets / tconn / shell / file send|recv / install / bm install
 * 其它命令（尤其 -v/--version、复杂参数）回退到真实 CLT hdc 可执行文件。
 *
 * 文件发送采用“本机路径映射”：devecocli run 的固定序列是
 *   hdc file send <local.hap> /data/local/tmp/...
 *   hdc shell bm install -p /data/local/tmp/...
 * 同一台设备上无需把几十 MB 的 HAP 再经 hdcd 拷进 /data/local/tmp；
 * 包装器记录 remote -> local，遇到 `shell bm install` 时转交本应用的 `bm`
 * 包装器（cliManager / appManager 授权通道）安装。`file recv` 用设备侧
 * base64 读取，保证 UI 布局、截图等导出文件可回传。
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function printError(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exitCode = code;
}

function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function homeDir() {
  const env = String(process.env.DSHM_HOME || '').trim();
  if (env.length > 0) return env;
  const sandbox = String(process.env.DSHM_SANDBOX_HOME || '').trim();
  if (sandbox.length > 0) return path.join(sandbox, 'dsh', 'home');
  return '';
}

function readPort(home) {
  const raw = String(process.env.DSHM_PC_HDC_PORT || '').trim();
  if (/^\d+$/.test(raw) && Number(raw) > 0) return Number(raw);
  if (home.length === 0) return 0;
  try {
    const filePort = Number(String(fs.readFileSync(path.join(home, 'device-control', 'port'), 'utf8')).trim());
    if (Number.isInteger(filePort) && filePort > 0) return filePort;
  } catch { /* try settings */ }
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(home, 'device-control', 'settings.json'), 'utf8'));
    const draft = Number(settings && settings.draftPort);
    if (Number.isInteger(draft) && draft > 0) return draft;
  } catch { /* fallback */ }
  return 45595;
}

function loadDeviceControl() {
  const mod = require(path.join(__dirname, 'dshm-device-control.cjs'));
  if (!mod || typeof mod.runShell !== 'function') throw new Error('dshm-device-control.cjs 缺少 runShell');
  return mod;
}

function loadMap(home) {
  if (home.length === 0) return {};
  try {
    const file = path.join(home, 'hdc-local-files.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const now = Date.now();
    const out = {};
    for (const [remote, row] of Object.entries(data && typeof data === 'object' ? data : {})) {
      if (row && typeof row.local === 'string' && Number(row.at || 0) > now - 24 * 3600 * 1000) {
        out[remote] = row;
      }
    }
    return out;
  } catch { return {}; }
}

function saveMap(home, map) {
  if (home.length === 0) return;
  try {
    const file = path.join(home, 'hdc-local-files.json');
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(map), 'utf8');
    fs.renameSync(tmp, file);
  } catch { /* 内存映射仍足够本次进程链 */ }
}

function shellOptions(home) {
  return {
    keyDir: path.join(home, 'device-control', 'hdc'),
    timeoutMs: 8000,
    commandTimeoutMs: 90000,
  };
}

function runDeviceShell(home, port, command) {
  const dc = loadDeviceControl();
  return dc.runShell(port, command, shellOptions(home));
}

function delegateReal(realHdc, argv) {
  if (!realHdc || !fs.existsSync(realHdc)) {
    printError('[Fail] 真实 hdc 可执行文件不存在');
    return 127;
  }
  const result = spawnSync(realHdc, argv, { stdio: 'inherit', env: process.env });
  if (result.error) {
    printError(`[Fail] 调用 hdc 失败：${result.error.message}`);
    return 1;
  }
  return typeof result.status === 'number' ? result.status : 1;
}

function parseGlobalArgs(argv) {
  const rest = [];
  let target = '';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-t' || arg === '-l') {
      if (arg === '-t') target = argv[i + 1] || '';
      i += 1;
      continue;
    }
    if (arg.startsWith('-t') && arg.length > 2) {
      target = arg.slice(2);
      continue;
    }
    rest.push(arg);
  }
  return { target, rest };
}

function callBm(binDir, args) {
  const bm = path.join(binDir, 'bm');
  if (!fs.existsSync(bm)) {
    printError('[Fail] 本机 bm 包装器不存在（请确认 DSHM Host 正在运行）');
    return 1;
  }
  const result = spawnSync(bm, args, { stdio: 'inherit', env: process.env });
  if (result.error) {
    printError(`[Fail] 调用 bm 失败：${result.error.message}`);
    return 1;
  }
  return typeof result.status === 'number' ? result.status : 1;
}

function installViaBm(binDir, home, files, extraArgs = []) {
  const resolved = [];
  for (const file of files) {
    const abs = path.resolve(file);
    if (!fs.existsSync(abs)) {
      printError(`[Fail] 安装包不存在：${file}`);
      return 1;
    }
    resolved.push(abs);
  }
  if (resolved.length === 0) {
    printError('[Fail] 缺少安装包路径');
    return 1;
  }
  const args = ['install'];
  if (!extraArgs.includes('-r')) args.push('-r');
  args.push('-p', ...resolved);
  if (home.length > 0) process.env.DSHM_HOME = home;
  return callBm(binDir, args);
}

function splitCommand(rest) {
  /* `hdc shell <command...>`：devecocli 既可能传整串命令，也可能传 argv 数组。 */
  return rest.length === 1 ? String(rest[0]) : rest.map((part) => String(part)).join(' ');
}

async function handleShell(rest, port, home, binDir) {
  const command = splitCommand(rest).trim();
  if (command.length === 0) {
    printError('[Fail] shell 缺少命令');
    return 1;
  }
  /* devecocli run: shell bm install -p /data/local/tmp/xxx.hap —— 用本机路径映射
     转交 cli-bridge 的 bm install（保留应用数据，避免把大 HAP 再搬一次）。 */
  const bmInstall = /^bm\s+install\b/.exec(command);
  if (bmInstall) {
    const tokens = command.split(/\s+/);
    const map = loadMap(home);
    const pIndex = tokens.indexOf('-p');
    const pValue = pIndex >= 0 ? tokens[pIndex + 1] : '';
    let localFiles = [];
    if (pValue.length > 0) {
      if (map[pValue] && map[pValue].local) {
        localFiles = [map[pValue].local];
      } else {
        const prefix = pValue.replace(/\/+$/, '') + '/';
        localFiles = Object.entries(map)
          .filter(([remote]) => remote === pValue || remote.startsWith(prefix))
          .map(([, row]) => row.local)
          .filter((file) => typeof file === 'string' && fs.existsSync(file));
      }
    }
    if (localFiles.length > 0) {
      /* 去掉 -p <remote>，补 -r 保留数据；其余选项原样保留。 */
      const before = tokens.slice(1, pIndex);
      const after = pIndex >= 0 ? tokens.slice(pIndex + 2) : [];
      const args = ['install'];
      if (!before.includes('-r') && !after.includes('-r')) args.push('-r');
      args.push(...before, ...after, '-p', ...localFiles);
      if (home.length > 0) process.env.DSHM_HOME = home;
      return callBm(binDir, args);
    }
  }
  if (/^bm\s+uninstall\b/.test(command)) {
    const bundle = /\s-n\s+(\S+)/.exec(command);
    if (bundle && /^com\.dshm\./.test(bundle[1])) {
      printError('[Fail] 不允许卸载 DSHM 自身应用');
      return 1;
    }
  }
  /* 删除映射文件时同时清掉映射记录；实际远端文件仍交给 shell 清理。 */
  if (/^rm\s+/.test(command)) {
    const map = loadMap(home);
    let changed = false;
    for (const remote of Object.keys(map)) {
      if (command.includes(remote)) {
        delete map[remote];
        changed = true;
      }
    }
    if (changed) saveMap(home, map);
  }
  const result = await runDeviceShell(home, port, command);
  if (!result || !result.ok) {
    printError(`[Fail] ${String((result && result.error) || '本机 HDC 调试通道执行失败')} ${result ? JSON.stringify(result).slice(0, 300) : ''}`);
    return 1;
  }
  const output = String(result.output || '');
  if (output.length > 0) process.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
  return 0;
}

async function handleFileRest(rest, port, home) {
  const action = rest[0];
  if (action === 'send') {
    const local = rest[1] || '';
    const remote = rest[2] || '';
    if (local.length === 0 || remote.length === 0) {
      printError('[Fail] 用法：hdc file send <local> <remote>');
      return 1;
    }
    const abs = path.resolve(local);
    let stat;
    try { stat = fs.statSync(abs); } catch {
      printError(`[Fail] 本地文件不存在：${local}`);
      return 1;
    }
    if (!stat.isFile()) {
      printError(`[Fail] 不支持发送目录：${local}`);
      return 1;
    }
    if (!remote.startsWith('/')) {
      printError('[Fail] 远端路径必须是绝对路径');
      return 1;
    }
    const map = loadMap(home);
    /* `hdc file send local /data/local/tmp/dir/` 的远端是目录：实际落点是 dir/basename。 */
    const mappedRemote = remote.endsWith('/') ? `${remote}${path.basename(abs)}` : remote;
    map[mappedRemote] = { local: abs, size: stat.size, at: Date.now() };
    saveMap(home, map);
    process.stdout.write(`FileTransfer finish, Size:${stat.size}, File count = 1\n`);
    return 0;
  }
  if (action === 'recv') {
    const remote = rest[1] || '';
    const local = rest[2] || '';
    if (remote.length === 0 || local.length === 0) {
      printError('[Fail] 用法：hdc file recv <remote> <local>');
      return 1;
    }
    if (!remote.startsWith('/')) {
      printError('[Fail] 远端路径必须是绝对路径');
      return 1;
    }
    const result = await runDeviceShell(home, port, `base64 ${shQuote(remote)}`);
    if (!result || !result.ok) {
      printError(`[Fail] 读取远端文件失败：${String((result && result.error) || 'HDC 调试通道异常')}`);
      return 1;
    }
    const raw = String(result.output || '').trim();
    if (raw.length === 0 || /No such file|not found|inaccessible|error/i.test(raw)) {
      printError(`[Fail] 读取远端文件失败：${remote}`);
      return 1;
    }
    let data;
    try {
      data = Buffer.from(raw.replace(/\s+/g, ''), 'base64');
    } catch (error) {
      printError(`[Fail] 解码远端文件失败：${error.message}`);
      return 1;
    }
    try {
      fs.mkdirSync(path.dirname(path.resolve(local)), { recursive: true });
      fs.writeFileSync(path.resolve(local), data);
    } catch (error) {
      printError(`[Fail] 写本地文件失败：${error.message}`);
      return 1;
    }
    process.stdout.write(`FileTransfer finish, Size:${data.length}, File count = 1\n`);
    return 0;
  }
  printError('[Fail] 用法：hdc file send|recv ...');
  return 1;
}

async function main() {
  const realHdc = String(process.argv[2] || process.env.DSHM_REAL_HDC || '');
  const argv = process.argv.slice(3);
  if (argv.length === 0) {
    process.stderr.write('hdc: missing command (DSHM local hdc wrapper)\n');
    process.exitCode = 2;
    return;
  }
  /* 版本探测/帮助直接交给真实 hdc（包装器探针 `hdc -v` 依赖它）。 */
  if (argv[0] === '-v' || argv[0] === '--version' || argv[0] === 'version' || argv[0] === 'help') {
    process.exitCode = delegateReal(realHdc, argv);
    return;
  }
  const { rest } = parseGlobalArgs(argv);
  if (rest.length === 0) {
    process.exitCode = delegateReal(realHdc, argv);
    return;
  }
  const home = homeDir();
  if (home.length === 0) {
    process.exitCode = delegateReal(realHdc, argv);
    return;
  }
  const binDir = path.join(String(process.env.DSHM_SANDBOX_HOME || path.dirname(home)), 'bin');
  const port = readPort(home);
  const target = `127.0.0.1:${port}`;
  const command = rest[0];
  let code = 0;
  try {
    if (command === 'list' && rest[1] === 'targets') {
      process.stdout.write(`${target}\tdevice\n`);
      return;
    }
    if (command === 'tconn' || command === 'kill' || command === 'start' || command === 'checkserver') {
      return;
    }
    if (command === 'shell') {
      code = await handleShell(rest.slice(1), port, home, binDir);
      process.exitCode = code;
      return;
    }
    if (command === 'file') {
      code = await handleFileRest(rest.slice(1), port, home);
      process.exitCode = code;
      return;
    }
    if (command === 'install') {
      const flags = rest.slice(1).filter((item) => item.startsWith('-'));
      const files = rest.slice(1).filter((item) => !item.startsWith('-'));
      code = installViaBm(binDir, home, files, flags);
      process.exitCode = code;
      return;
    }
    process.exitCode = delegateReal(realHdc, argv);
  } catch (error) {
    printError(`[Fail] ${error && error.message ? error.message : String(error)}`);
  }
}

main().catch((error) => {
  printError(`[Fail] ${error && error.message ? error.message : String(error)}`);
});
