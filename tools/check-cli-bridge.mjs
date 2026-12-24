#!/usr/bin/env node
/*
 * 门禁：aa / bm 经系统 cliManager + ohos-aa / appManager 执行的最小接入（2026-12-23）。
 *
 * 校验点：
 *   1. entry 声明 EXEC_PUBLIC_CLI_TOOL（normal/system_grant，无需 ACL）与 reason 字符串，
 *      且 permission-surface 的 entry 期望表包含它；
 *   2. EntryAbility 启动/清理 CliToolBridge，ArkTS 侧经 cliManager.execCmd 执行 bm/ohos-aa，
 *      并经 appManager.killProcessesByBundleName 处理 aa force-stop；
 *   3. Host 侧 dshm-cli-bridge 仅在 desktop 生成 aa/bm 包装器 + 客户端脚本，并已进入
 *      place-host-app / assert-resfile-sync 清单与 main.js 启动链；
 *   4. 功能桩：aa start 翻译为 ohos-aa start（参数正确 POSIX 引号与 --ps JSON），
 *      aa force-stop 生成 op=force-stop 请求，bm install 将 .hap 暂存到沙箱可见目录，
 *      模拟 ArkTS 侧认领并写 result.json，客户端正确转发 stdout/stderr/退出码并清理。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
let failed = 0;
function check(label, ok) {
  if (ok) {
    console.log(`PASS  ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${label}`);
  }
}
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const moduleJson = read('entry/src/main/module.json5');
const strings = read('entry/src/main/resources/base/element/string.json');
const surface = read('tools/lib/permission-surface.mjs');
const entryAbility = read('entry/src/main/ets/entryability/EntryAbility.ets');
const arkBridge = read('entry/src/main/ets/system/CliToolBridge.ets');
const mainJs = read('hostcore/app/main.js');
const place = read('tools/place-host-app.mjs');
const sync = read('tools/assert-resfile-sync.mjs');
const hostBridge = read('hostcore/app/dshm-cli-bridge.cjs');

check('entry 声明 EXEC_PUBLIC_CLI_TOOL 与 reason 字符串',
  moduleJson.includes('"name": "ohos.permission.EXEC_PUBLIC_CLI_TOOL"')
  && moduleJson.includes('"reason": "$string:perm_exec_public_cli_tool_reason"')
  && strings.includes('"name": "perm_exec_public_cli_tool_reason"'));
check('permission-surface entry 期望表包含 EXEC_PUBLIC_CLI_TOOL',
  surface.includes("'EXEC_PUBLIC_CLI_TOOL'") && surface.includes('entryOnlyCliTool'));
check('EntryAbility 启动并清理 CLI 工具桥',
  entryAbility.includes("from '../system/CliToolBridge'")
  && entryAbility.includes('startCliToolBridge(this.context.filesDir)')
  && entryAbility.includes('stopCliToolBridge'));
check('ArkTS 侧使用 cliManager.execCmd / appManager.killProcessesByBundleName 并写 result.json',
  arkBridge.includes('cliManager.execCmd')
  && arkBridge.includes('cliManager.querySession')
  && arkBridge.includes('cliManager.clearSession')
  && arkBridge.includes('appManager.killProcessesByBundleName')
  && arkBridge.includes("req.op === 'force-stop'")
  && arkBridge.includes('request.json') && arkBridge.includes('result.json')
  && arkBridge.includes('const.abilityms.support_exec_cmd'));
check('main.js 仅在 desktop 分支安装 CLI bridge 包装器',
  mainJs.includes("require('./dshm-cli-bridge.cjs')")
  && mainJs.includes('cliBridge.installCliBridge({')
  && mainJs.includes("process.env.DSHM_DEVICE_FORM === 'desktop' && binDir.length > 0"));
check('place-host-app / assert-resfile-sync 清单包含 dshm-cli-bridge.cjs',
  place.includes("FILES.push('dshm-cli-bridge.cjs')") && sync.includes("'dshm-cli-bridge.cjs'"));
check('Host 模块包含桌面跳过、ohos-aa 路由、force-stop 与客户端生成',
  hostBridge.includes('desktop only')
  && hostBridge.includes('ohos-aa')
  && hostBridge.includes('force-stop')
  && hostBridge.includes('dshm-cli-bridge-client.cjs'));
check('Host 本机 hdcd 查询通道与白名单已接线',
  hostBridge.includes('function registerCliShellHttp')
  && hostBridge.includes("path: '/dshm-cli-bridge/exec'")
  && hostBridge.includes('deviceControl.runShell(port, command')
  && hostBridge.includes('localHdcdQueryAllowed')
  && hostBridge.includes('buildHdcdShellCommand')
  && hostBridge.includes("'/dshm-cli-bridge/exec', { tool: tool, args: args }")
  && mainJs.includes('cliBridge.registerCliShellHttp(ctx, { home: HOME_DIR, diag })'));

const bridge = require(join(ROOT, 'hostcore/app/dshm-cli-bridge.cjs'));
const tmp = mkdtempSync(join(tmpdir(), 'dshm-cli-bridge-check-'));
let child = null;
try {
  const binDir = join(tmp, 'bin');
  const bridgeDir = join(tmp, 'cli-bridge');
  const stageBase = join(tmp, 'stage');
  mkdirSync(binDir, { recursive: true });
  mkdirSync(stageBase, { recursive: true });
  const skipped = bridge.installCliBridge({
    env: { DSHM_DEVICE_FORM: 'phone' }, binDir, bridgeDir, nodePath: process.execPath,
  });
  check('非 desktop 跳过包装器生成', skipped.skipped === true && skipped.ok === false);
  const status = bridge.installCliBridge({
    env: { DSHM_DEVICE_FORM: 'desktop' }, binDir, bridgeDir, nodePath: process.execPath,
  });
  check('desktop 生成 aa/bm 包装器与客户端脚本',
    status.ok === true && status.wrappers.length === 2
    && existsSync(join(binDir, 'dshm-cli-bridge-client.cjs'))
    && readFileSync(join(binDir, 'aa'), 'utf8').includes("'aa' \"$@\"")
    && readFileSync(join(binDir, 'aa'), 'utf8').includes('DSHM_CLI_HOST_READY=')
    && readFileSync(join(binDir, 'bm'), 'utf8').includes("'bm' \"$@\"")
    && readFileSync(join(binDir, 'bm'), 'utf8').includes('DSHM_CLI_HOST_READY='));
  check('aa start 翻译为 ohos-aa start 并正确引用含空格参数/JSON 参数',
    bridge.buildCommand('aa', ['start', '-a', 'EntryAbility', '-b', 'com.example', '--ps', 'x', 'y'])
      === "ohos-aa start --abilityname 'EntryAbility' --bundlename 'com.example' --ps '{\"x\":\"y\"}'"
    && bridge.buildCommand('aa', ['start', '-U', 'https://a b', '-W'])
      === "ohos-aa start --uri 'https://a b' --time");
  check('bm 命令使用 PATH 中的 bm 并正确引用参数',
    bridge.buildCommand('bm', ['install', '-r', '-p', '/a b/app.hap'])
      === "bm 'install' '-r' '-p' '/a b/app.hap'");
  check('aa force-stop 生成 ArkTS force-stop 请求',
    JSON.stringify(bridge.buildBridgeRequest('aa', ['force-stop', 'com.example']))
      === JSON.stringify({ op: 'force-stop', bundleName: 'com.example', cmd: '' }));
  check('本机 hdcd 查询白名单只开放只读查询与 aa 调试子命令',
    bridge.localHdcdQueryAllowed('bm', ['dump', '-n', 'com.example'])
    && bridge.localHdcdQueryAllowed('bm', ['get', '-u'])
    && bridge.localHdcdQueryAllowed('bm', ['dump-dependencies', '-n', 'x', '-m', 'entry'])
    && !bridge.localHdcdQueryAllowed('bm', ['install', '-r', '-p', 'x.hap'])
    && !bridge.localHdcdQueryAllowed('bm', ['uninstall', '-n', 'x'])
    && bridge.localHdcdQueryAllowed('aa', ['dump', '-l'])
    && bridge.localHdcdQueryAllowed('aa', ['appdebug', '-g'])
    && bridge.localHdcdQueryAllowed('aa', ['pre-start', '-m', '1', '-b', 'x', '-u', '100'])
    && !bridge.localHdcdQueryAllowed('aa', ['start', '-a', 'A', '-b', 'x'])
    && !bridge.localHdcdQueryAllowed('aa', ['force-stop', 'x']));
  check('本机 hdcd 命令使用 POSIX 引号并拒绝控制字符',
    bridge.buildHdcdShellCommand('bm', ['dump', '-n', 'com.example'])
      === "bm 'dump' '-n' 'com.example'"
    && bridge.buildHdcdShellCommand('aa', ['pre-start', '-m', '1', '-b', 'com.example', '-u', '100'])
      === "aa 'pre-start' '-m' '1' '-b' 'com.example' '-u' '100'"
    && (() => { try { bridge.buildHdcdShellCommand('bm', ['dump', 'a\nb']); return false; }
      catch (_e) { return true; } })()
    && (() => { try { bridge.buildHdcdShellCommand('bm', ['install', 'x.hap']); return false; }
      catch (_e) { return true; } })());

  const clientPath = join(binDir, 'dshm-cli-bridge-client.cjs');
  const fakeHap = join(tmp, 'fake app.hap');
  writeFileSync(fakeHap, 'fake-hap-bytes');

  async function runClient(tool, args, expectCheck) {
    const proc = spawn(process.execPath, [clientPath, tool, ...args], {
      cwd: tmp,
      env: {
        ...process.env,
        DSHM_CLI_BRIDGE_DIR: bridgeDir,
        DSHM_CLI_STAGE_DIR: stageBase,
        DSHM_CLI_BRIDGE_TIMEOUT_SEC: '10',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.stderr.on('data', (d) => { err += d.toString(); });
    let request = null;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      try {
        request = JSON.parse(readFileSync(join(bridgeDir, 'request.json'), 'utf8'));
        break;
      } catch (_e) {
        await sleep(20);
      }
    }
    await expectCheck(request);
    let exitCode = null;
    if (request !== null) {
      const { renameSync } = await import('node:fs');
      renameSync(join(bridgeDir, 'request.json'), join(bridgeDir, 'request.claim'));
      const resultPath = join(bridgeDir, 'result.json');
      writeFileSync(`${resultPath}.tmp`, JSON.stringify({
        id: request.id, ok: true, exitCode: 7, stdout: 'fake-stdout\n', stderr: 'fake-stderr\n',
        error: '', status: 'completed', timedOut: false, durationMs: 1,
      }));
      renameSync(`${resultPath}.tmp`, resultPath);
    }
    await new Promise((resolve) => proc.on('close', (code) => { exitCode = code; resolve(); }));
    return { request, exitCode, out, err };
  }

  const aaStart = await runClient('aa', ['start', '-a', 'EntryAbility', '-b', 'com.example'], async (req) => {
    check('客户端写出 aa start 的 request.json（cmd=ohos-aa start，无 workDir）',
      req !== null && req.cmd === "ohos-aa start --abilityname 'EntryAbility' --bundlename 'com.example'"
      && typeof req.id === 'string' && req.id.length > 0 && req.workDir === undefined);
  });
  check('aa start 转发 stdout/stderr/退出码并清理协议文件',
    aaStart.exitCode === 7 && aaStart.out.includes('fake-stdout') && aaStart.err.includes('fake-stderr')
    && !existsSync(join(bridgeDir, 'request.json')) && !existsSync(join(bridgeDir, 'result.json'))
    && !existsSync(join(bridgeDir, 'client.lock')));

  const aaStop = await runClient('aa', ['force-stop', 'com.example'], async (req) => {
    check('客户端写出 force-stop 的 request.json（op/bundleName，无 cmd/workDir）',
      req !== null && req.op === 'force-stop' && req.bundleName === 'com.example'
      && req.cmd === '' && req.workDir === undefined);
  });
  check('force-stop 客户端正确转发回执',
    aaStop.exitCode === 7 && aaStop.out.includes('fake-stdout') && !existsSync(join(bridgeDir, 'client.lock')));

  const bmInstall = await runClient('bm', ['install', '-r', '-p', fakeHap], async (req) => {
    const match = req && /^bm 'install' '-r' '-p' '([^']+dshm-cli-stage-[^']+\.hap)'$/.exec(req.cmd);
    const staged = match ? match[1] : '';
    check('bm install 将 .hap 暂存到沙箱可见目录并改写命令参数',
      req !== null && req.workDir === undefined && staged.length > 0
      && staged.split('dshm-cli-stage-')[0] === `${stageBase}/`
      && existsSync(staged) && readFileSync(staged, 'utf8') === 'fake-hap-bytes');
  });
  check('bm install 结束后清理暂存目录并转发回执',
    bmInstall.exitCode === 7 && bmInstall.out.includes('fake-stdout')
    && readdirSync(stageBase).length === 0);

  /* 客户端优先走 Host 本机 hdcd 查询通道（不写 request.json，不经 ArkTS cliManager）。 */
  const hostCalls = [];
  const hostServer = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk.toString('utf8'); });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch (_e) { body = null; }
      hostCalls.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, exitCode: 0, stdout: 'MOCK-DUMP-OK\\n', stderr: '' }));
    });
  });
  await new Promise((resolve) => hostServer.listen(0, '127.0.0.1', resolve));
  try {
    const hostPort = hostServer.address().port;
    const hostReadyFile = join(tmp, 'host-ready.json');
    writeFileSync(hostReadyFile, JSON.stringify({
      token: 'host-test-token', url: `http://127.0.0.1:${hostPort}/?token=host-test-token`,
    }));
    const proc = spawn(process.execPath, [clientPath, 'bm', 'dump', '-n', 'com.example'], {
      cwd: tmp,
      env: {
        ...process.env,
        DSHM_CLI_BRIDGE_DIR: bridgeDir,
        DSHM_CLI_STAGE_DIR: stageBase,
        DSHM_CLI_HOST_READY: hostReadyFile,
        DSHM_CLI_BRIDGE_TIMEOUT_SEC: '10',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.stderr.on('data', (d) => { err += d.toString(); });
    const localCode = await new Promise((resolve) => proc.on('close', resolve));
    check('bm dump 经 Host 本机 hdcd 查询通道执行并直接返回 stdout',
      localCode === 0 && out.includes('MOCK-DUMP-OK') && err === ''
      && hostCalls.length === 1
      && hostCalls[0].url === '/dshm-cli-bridge/exec'
      && hostCalls[0].headers['x-dshm-token'] === 'host-test-token'
      && JSON.stringify(hostCalls[0].body) === JSON.stringify({ tool: 'bm', args: ['dump', '-n', 'com.example'] })
      && !existsSync(join(bridgeDir, 'request.json')));
    /* Host 通道不可用（服务端返回 unavailable）时回落到原有文件协议。 */
    hostCalls.length = 0;
    hostServer.removeAllListeners('request');
    hostServer.on('request', (req, res) => {
      req.resume();
      req.on('end', () => {
        hostCalls.push({ url: req.url });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, unavailable: true, error: 'no hdcd' }));
      });
    });
    const fallbackProc = spawn(process.execPath, [clientPath, 'bm', 'dump', '-n', 'com.example'], {
      cwd: tmp,
      env: {
        ...process.env,
        DSHM_CLI_BRIDGE_DIR: bridgeDir,
        DSHM_CLI_STAGE_DIR: stageBase,
        DSHM_CLI_HOST_READY: hostReadyFile,
        DSHM_CLI_BRIDGE_TIMEOUT_SEC: '10',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let request = null;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      try {
        request = JSON.parse(readFileSync(join(bridgeDir, 'request.json'), 'utf8'));
        break;
      } catch (_e) {
        await sleep(20);
      }
    }
    if (request !== null) {
      const { renameSync } = await import('node:fs');
      renameSync(join(bridgeDir, 'request.json'), join(bridgeDir, 'request.claim'));
      const resultPath = join(bridgeDir, 'result.json');
      writeFileSync(`${resultPath}.tmp`, JSON.stringify({
        id: request.id, ok: true, exitCode: 0, stdout: 'FALLBACK-OK\\n', stderr: '',
        error: '', status: 'completed', timedOut: false, durationMs: 1,
      }));
      renameSync(`${resultPath}.tmp`, resultPath);
    }
    const fallbackCode = await new Promise((resolve) => fallbackProc.on('close', resolve));
    check('本机 hdcd 不可用时 bm 查询回落到原 cliManager 文件桥',
      hostCalls.length === 1 && request !== null && request.cmd === "bm 'dump' '-n' 'com.example'"
      && fallbackCode === 0);
  } finally {
    hostServer.close();
  }
} finally {
  try { if (child) child.kill('SIGKILL'); } catch (_e) { /* ignore */ }
  try { rmSync(tmp, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
}

if (failed > 0) {
  console.log(`FAILED: ${failed} 项`);
  process.exit(1);
}
console.log('OK：CLI bridge（aa→ohos-aa/appManager + bm→cliManager）接线与客户端协议检查通过');
