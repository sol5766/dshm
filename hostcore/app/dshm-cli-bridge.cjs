'use strict';
/*
 * DSHM CLI 工具桥（Host 侧）——把终端 / Agent bash 中的 aa、bm 转交给受控执行通道：
 *   · bm install/clean/help：cliManager.execCmd 在 DSHM HAP token 下执行系统 bm（ALLOW_USE_BM 生效）；
 *   · aa start：cliManager.execCmd 执行系统公共工具 ohos-aa start（LOCAL_DEBUG_OTHER_APPS 生效）；
 *   · aa force-stop：经同一文件协议交给 ArkTS 侧 appManager.killProcessesByBundleName 调用
 *     （实测 ohos-aa force-stop 走 cliManager 的 CLI shell token 会被 AAFwk 拒绝）；
 *   · bm 只读查询（dump/get/dump-* 等）与 aa dump/appdebug/pre-start：优先经 Host 的
 *     `/dshm-cli-bridge/exec` 走已授权的本机 hdcd shell（device-control 已有 key/port），
 *     在系统 shell 身份下执行原生 /bin/bm、/bin/aa；本机 HDC 通道不可用时自动回落旧路径。
 *     BMS 的 bm dump 需要 GET_BUNDLE_INFO_PRIVILEGED/GET_ALL_BUNDLE_INFO/GET_INSTALLED_BUNDLE_LIST，
 *     bm get -u 需要系统应用校验，普通 HAP token 拿不到这些权限；hdcd shell 没有这个限制。
 *
 * 【为什么不能直接 spawn】DSHM Host 在应用进程内用 libnode 运行；直接 fork/exec 出的
 * aa/bm 子进程拿不到 DSHM 的 HAP access token（实测 GetSelfTokenID 为另一类 token，
 * OH_AT_CheckSelfPermission 对 ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS 均为 false），
 * BMS GetBundleInstaller 会以 permission denied 失败，aa 的 force-stop/debug 路径也会被
 * AAFwk 拒绝。系统 `@ohos.app.cli.cliManager.execCmd` 会在子进程里设置 HAP parent token
 * 与 CLI binary invoker 标记，是官方支持的应用调 CLI 路径；但 claw_sandbox 的 ai_shell
 * 域不能直接 exec /bin/aa，所以 aa 侧使用同目录提供的 ohos-aa 公共 CLI 工具。
 *
 * 【沙箱路径】claw_sandbox 只挂载 /tmp、/data/service/hnp、/data/storage/el1/bundle，
 * 看不到 /storage 与 /data/storage/el2 ⇒ bm install 的 HAP/HSP 文件参数由客户端先复制到
 * /tmp/dshm-cli-stage-*，命令结束后清理；客户端也不再传 workDir（沙箱内不存在工作区目录）。
 *
 * 【实现】在 busybox bin 目录生成：
 *   · aa / bm 两个包装器（sha-bang=bin/ash，优先于 PATH 后面的 /bin/aa、/bin/bm）
 *   · dshm-cli-bridge-client.cjs（随包 node 执行的极简文件协议客户端）
 * ArkTS 侧见 entry/src/main/ets/system/CliToolBridge.ets；双方协议逐字对齐：
 *   <filesDir>/cli-bridge/request.json   Host 写（原子 rename）
 *   <filesDir>/cli-bridge/request.claim   ArkTS 认领（原子 rename）
 *   <filesDir>/cli-bridge/result.json     ArkTS 写（先 tmp 再 rename）
 *   <filesDir>/cli-bridge/client.lock     客户端互斥（避免并发写同一 request 槽位）
 *
 * 仅 desktop（PC/2in1）启用；手机/平板不生成包装器。
 */
const fs = require('node:fs');
const path = require('node:path');
const deviceControl = require('./dshm-device-control.cjs');

const CLIENT_FILENAME = 'dshm-cli-bridge-client.cjs';
const WRAPPER_NAMES = ['aa', 'bm'];
const LOCAL_HDCD_BM_QUERIES = ['dump', 'get', 'dump-dependencies', 'dump-shared', 'dump-overlay', 'dump-target-overlay'];
const LOCAL_HDCD_AA_QUERIES = ['dump', 'appdebug', 'pre-start'];

/** 是否属于需要本机 hdcd shell 身份才能完整执行的只读/调试查询命令。 */
function localHdcdQueryAllowed(tool, args) {
  const name = String(tool || '').trim();
  const list = asArray(args);
  const first = list.length > 0 ? String(list[0]) : '';
  if (name === 'bm') return LOCAL_HDCD_BM_QUERIES.includes(first);
  if (name === 'aa') return LOCAL_HDCD_AA_QUERIES.includes(first);
  return false;
}

/** 构造交给 hdcd shell 的可信命令（所有参数 POSIX 单引号转义，不接受控制字符）。 */
function buildHdcdShellCommand(tool, args) {
  const name = String(tool || '').trim();
  const list = asArray(args);
  if (!localHdcdQueryAllowed(name, list)) {
    throw new Error('unsupported local hdcd command');
  }
  for (const arg of list) {
    if (/[\r\n\0]/.test(arg)) {
      throw new Error('local hdcd command contains control characters');
    }
  }
  return [name, ...list.map(shQuote)].join(' ');
}

function shQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function asArray(args) {
  return Array.isArray(args) ? args.map((v) => String(v)) : [];
}

function needValue(args, index, option) {
  if (index >= args.length) {
    throw new Error(`aa wrapper: 选项 ${option} 缺少参数值`);
  }
  return args[index];
}

function parseJsonObject(text, option) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_e) {
    throw new Error(`aa wrapper: ${option} 的 JSON 参数解析失败`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`aa wrapper: ${option} 需要 JSON 对象`);
  }
  return parsed;
}

/**
 * 把标准 aa start 参数翻译成 ohos-aa start 参数。
 * 典型映射：-a/-b/-m/-U/-A/-e/-t、--ps/--pi/--pb（key value 对或单段 JSON）、-W → --time。
 */
function buildOhosAaStart(args) {
  const list = asArray(args);
  const out = ['ohos-aa', 'start'];
  const ps = {};
  const pi = {};
  const pb = {};
  let i = 0;
  while (i < list.length) {
    const tok = list[i++];
    if (tok === '-h' || tok === '--help') {
      out.push('--help');
      continue;
    }
    if (tok === '-W' || tok === '--wait') {
      out.push('--time');
      continue;
    }
    if (tok === '-a' || tok === '--abilityName' || tok === '--abilityname') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--abilityname', shQuote(value));
      continue;
    }
    if (tok === '-b' || tok === '--bundleName' || tok === '--bundlename') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--bundlename', shQuote(value));
      continue;
    }
    if (tok === '-m' || tok === '--moduleName' || tok === '--modulename') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--modulename', shQuote(value));
      continue;
    }
    if (tok === '-U' || tok === '--uri') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--uri', shQuote(value));
      continue;
    }
    if (tok === '-A' || tok === '--action') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--action', shQuote(value));
      continue;
    }
    if (tok === '-e' || tok === '--entity') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--entity', shQuote(value));
      continue;
    }
    if (tok === '-t' || tok === '--type') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--type', shQuote(value));
      continue;
    }
    if (tok === '--ps' || tok === '--pi' || tok === '--pb') {
      const value = needValue(list, i, tok);
      if (value.trim().startsWith('{')) {
        const obj = parseJsonObject(value, tok);
        const target = tok === '--ps' ? ps : (tok === '--pi' ? pi : pb);
        Object.assign(target, obj);
        i += 1;
        continue;
      }
      const next = needValue(list, i + 1, tok);
      if (tok === '--ps') {
        ps[value] = next;
      } else if (tok === '--pi') {
        const num = Number(next);
        if (!Number.isFinite(num)) {
          throw new Error(`aa wrapper: --pi ${value} 的值不是数字：${next}`);
        }
        pi[value] = Math.trunc(num);
      } else {
        const lower = String(next).trim().toLowerCase();
        if (lower !== 'true' && lower !== 'false' && lower !== '1' && lower !== '0') {
          throw new Error(`aa wrapper: --pb ${value} 的值不是布尔值：${next}`);
        }
        pb[value] = lower === 'true' || lower === '1';
      }
      i += 2;
      continue;
    }
    if (tok === '--psn') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push('--psn', shQuote(value));
      continue;
    }
    if (tok === '--sandboxCloneIndex' || tok === '--creatorBundle') {
      const value = needValue(list, i, tok);
      i += 1;
      out.push(tok, shQuote(value));
      continue;
    }
    throw new Error(`aa wrapper: aa start 不支持的选项 ${tok}`);
  }
  if (Object.keys(ps).length > 0) out.push('--ps', shQuote(JSON.stringify(ps)));
  if (Object.keys(pi).length > 0) out.push('--pi', shQuote(JSON.stringify(pi)));
  if (Object.keys(pb).length > 0) out.push('--pb', shQuote(JSON.stringify(pb)));
  return out.join(' ');
}

/**
 * 生成传给 cliManager.execCmd（/bin/sh -c）的完整命令串。
 * bm 使用 PATH 里的 /usr/bin/bm（脚本再 exec /bin/bm）；aa 转调 ohos-aa 公共 CLI。
 */
function buildCommand(tool, args) {
  const name = String(tool || '').trim();
  const list = asArray(args);
  if (name === 'bm') {
    return ['bm', ...list.map(shQuote)].join(' ');
  }
  if (name === 'aa') {
    const first = list.length > 0 ? list[0] : '';
    if (first === 'start') {
      return buildOhosAaStart(list.slice(1));
    }
    if (first === '' || first === 'help' || first === '-h' || first === '--help') {
      if (first === 'help' && list[1] === 'start') return 'ohos-aa start --help';
      if (first === 'help' && list[1] === 'force-stop') return '';
      return 'ohos-aa --help';
    }
    if (first === 'force-stop') {
      const rest = list.slice(1);
      if (rest.length === 0 || rest[0] === '-h' || rest[0] === '--help') return '';
      if (String(rest[0]).startsWith('-')) {
        throw new Error('aa wrapper: aa force-stop 需要 <bundle-name>');
      }
      return '';
    }
    if (first === 'dump' || first === 'appdebug' || first === 'pre-start') {
      throw new Error(`aa wrapper: aa ${first} 需要本机 HDC 调试通道（请确认本机无线调试已开启并在设备控制中完成 hdcd 授权）`);
    }
    throw new Error(`aa wrapper: 仅支持 start / force-stop / help（ohos-aa 公共 CLI），不支持 aa ${first}`);
  }
  throw new Error(`unsupported CLI bridge tool: ${name}`);
}

/** 解析 aa/bm 调用的桥接动作；force-stop 走 ArkTS 侧 appManager，其余走 shell 命令。 */
function buildBridgeRequest(tool, args) {
  const name = String(tool || '').trim();
  const list = asArray(args);
  if (name === 'aa') {
    const first = list.length > 0 ? list[0] : '';
    if (first === 'force-stop') {
      const rest = list.slice(1);
      if (rest.length === 0 || rest[0] === '-h' || rest[0] === '--help') {
        return { cmd: '', help: 'usage: aa force-stop <bundle-name>\n' };
      }
      if (String(rest[0]).startsWith('-')) {
        throw new Error('aa wrapper: aa force-stop 需要 <bundle-name>');
      }
      return { op: 'force-stop', bundleName: String(rest[0]), cmd: '' };
    }
    if ((first === 'help' || first === '-h' || first === '--help') && list[1] === 'force-stop') {
      return { cmd: '', help: 'usage: aa force-stop <bundle-name>\n' };
    }
  }
  return { cmd: buildCommand(name, list) };
}

function readShebang(binDir) {
  try {
    const ash = path.join(binDir, 'ash');
    fs.accessSync(ash, fs.constants.X_OK);
    return '#!' + ash;
  } catch (_e) {
    return '#!/bin/sh';
  }
}

function writeFileAtomic(file, content, mode) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
    try { fs.chmodSync(tmp, mode); } catch (_e) { /* hmfs 不支持 chmod 时保持可写 */ }
    fs.renameSync(tmp, file);
    return { ok: true };
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (_e) { /* ignore */ }
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function buildWrapperScript(name, options) {
  const binDir = String(options && options.binDir || '');
  const bridgeDir = String(options && options.bridgeDir || '');
  const nodePath = String(options && options.nodePath || path.join(binDir, 'node'));
  const shebang = String(options && options.shebang || readShebang(binDir));
  const clientPath = path.join(binDir, CLIENT_FILENAME);
  const hostReadyPath = String(options && options.hostReadyPath
    || path.join(bridgeDir, '..', 'dsh', 'home', 'host-ready.json'));
  const lines = [
    shebang,
    `# DSHM CLI bridge wrapper（自动生成，源：dshm-cli-bridge.cjs）`,
    '# 经 ArkTS 侧 cliManager.execCmd / appManager / 本机 hdcd shell 执行；直接 /bin/aa、/bin/bm 会丢失 DSHM HAP token 权限。',
    `export DSHM_CLI_BRIDGE_DIR=${shQuote(bridgeDir)}`,
    `export DSHM_CLI_HOST_READY=${shQuote(hostReadyPath)}`,
    `exec ${shQuote(nodePath)} ${shQuote(clientPath)} ${shQuote(name)} "$@"`,
    '',
  ];
  return lines.join('\n');
}

/**
 * 客户端脚本：只读文件协议 + 互斥 + 输出转发，不依赖任何第三方模块。
 * 注意：这里用单引号/字符串拼接保持可被模板字面量嵌入；不要引入反引号或 ${}。
 */
const CLIENT_SCRIPT = `'use strict';
/*
 * DSHM CLI bridge client（自动生成，源：hostcore/app/dshm-cli-bridge.cjs）。
 * 用法：node dshm-cli-bridge-client.cjs <aa|bm> [args...]
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');

const tool = process.argv[2];
const toolArgs = process.argv.slice(3);
if (tool !== 'aa' && tool !== 'bm') {
  process.stderr.write('dshm-cli-bridge-client: unsupported tool ' + String(tool) + '\\n');
  process.exit(2);
}
const bridgeDir = process.env.DSHM_CLI_BRIDGE_DIR || path.join(__dirname, '..', 'cli-bridge');
const lockPath = path.join(bridgeDir, 'client.lock');
const requestPath = path.join(bridgeDir, 'request.json');
const resultPath = path.join(bridgeDir, 'result.json');
const requestTimeoutSec = (() => {
  const raw = Number(process.env.DSHM_CLI_BRIDGE_TIMEOUT_SEC || 600);
  if (!Number.isFinite(raw)) return 600;
  return Math.min(1800, Math.max(1, Math.floor(raw)));
})();

const LOCAL_HDCD_BM_QUERIES = ['dump', 'get', 'dump-dependencies', 'dump-shared', 'dump-overlay', 'dump-target-overlay'];
const LOCAL_HDCD_AA_QUERIES = ['dump', 'appdebug', 'pre-start'];

function localHdcdQueryAllowed(tool, args) {
  const name = String(tool || '').trim();
  const list = asArray(args);
  const first = list.length > 0 ? String(list[0]) : '';
  if (name === 'bm') return LOCAL_HDCD_BM_QUERIES.indexOf(first) >= 0;
  if (name === 'aa') return LOCAL_HDCD_AA_QUERIES.indexOf(first) >= 0;
  return false;
}

function readHostReadyMeta() {
  const file = process.env.DSHM_CLI_HOST_READY || path.join(bridgeDir, '..', 'dsh', 'home', 'host-ready.json');
  let parsed = null;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_e) { return null; }
  if (!parsed || typeof parsed.url !== 'string') return null;
  let u = null;
  try { u = new URL(parsed.url); } catch (_e) { return null; }
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
  const token = u.searchParams.get('token') || (typeof parsed.token === 'string' ? parsed.token : '');
  if (token.length === 0) return null;
  return { hostname: u.hostname, port: Number(u.port || 80), token: token };
}

function postHostJson(meta, pathName, payload) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    let req = null;
    try {
      req = http.request({
        hostname: meta.hostname,
        port: meta.port,
        path: pathName,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'x-dshm-token': meta.token,
        },
      }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          if (size < 2 * 1024 * 1024) {
            chunks.push(Buffer.from(chunk));
            size += chunk.length;
          }
        });
        res.on('end', () => {
          if (res.statusCode !== 200) { done(null); return; }
          try { done(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_e) { done(null); }
        });
        res.on('error', () => done(null));
      });
    } catch (_e) {
      done(null);
      return;
    }
    req.setTimeout(25000, () => {
      try { req.destroy(); } catch (_e) { /* ignore */ }
      done(null);
    });
    req.on('error', () => done(null));
    req.end(body);
  });
}

async function tryLocalHdcdQuery(tool, args) {
  if (!localHdcdQueryAllowed(tool, args)) return null;
  const meta = readHostReadyMeta();
  if (meta === null) return null;
  const reply = await postHostJson(meta, '/dshm-cli-bridge/exec', { tool: tool, args: args });
  if (reply === null || reply.ok !== true) return null;
  return {
    exitCode: Number.isInteger(reply.exitCode) ? reply.exitCode : 0,
    stdout: typeof reply.stdout === 'string' ? reply.stdout : '',
    stderr: typeof reply.stderr === 'string' ? reply.stderr : '',
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\\\''") + "'";
}

function asArray(args) {
  return Array.isArray(args) ? args.map((v) => String(v)) : [];
}

function needValue(args, index, option) {
  if (index >= args.length) throw new Error('aa wrapper: 选项 ' + option + ' 缺少参数值');
  return args[index];
}

function parseJsonObject(text, option) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_e) {
    throw new Error('aa wrapper: ' + option + ' 的 JSON 参数解析失败');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('aa wrapper: ' + option + ' 需要 JSON 对象');
  }
  return parsed;
}

function buildOhosAaStart(args) {
  const list = asArray(args);
  const out = ['ohos-aa', 'start'];
  const ps = {};
  const pi = {};
  const pb = {};
  let i = 0;
  while (i < list.length) {
    const tok = list[i++];
    if (tok === '-h' || tok === '--help') { out.push('--help'); continue; }
    if (tok === '-W' || tok === '--wait') { out.push('--time'); continue; }
    if (tok === '-a' || tok === '--abilityName' || tok === '--abilityname') {
      const value = needValue(list, i, tok); i += 1; out.push('--abilityname', shQuote(value)); continue;
    }
    if (tok === '-b' || tok === '--bundleName' || tok === '--bundlename') {
      const value = needValue(list, i, tok); i += 1; out.push('--bundlename', shQuote(value)); continue;
    }
    if (tok === '-m' || tok === '--moduleName' || tok === '--modulename') {
      const value = needValue(list, i, tok); i += 1; out.push('--modulename', shQuote(value)); continue;
    }
    if (tok === '-U' || tok === '--uri') {
      const value = needValue(list, i, tok); i += 1; out.push('--uri', shQuote(value)); continue;
    }
    if (tok === '-A' || tok === '--action') {
      const value = needValue(list, i, tok); i += 1; out.push('--action', shQuote(value)); continue;
    }
    if (tok === '-e' || tok === '--entity') {
      const value = needValue(list, i, tok); i += 1; out.push('--entity', shQuote(value)); continue;
    }
    if (tok === '-t' || tok === '--type') {
      const value = needValue(list, i, tok); i += 1; out.push('--type', shQuote(value)); continue;
    }
    if (tok === '--ps' || tok === '--pi' || tok === '--pb') {
      const value = needValue(list, i, tok);
      if (value.trim().startsWith('{')) {
        const obj = parseJsonObject(value, tok);
        const target = tok === '--ps' ? ps : (tok === '--pi' ? pi : pb);
        Object.assign(target, obj);
        i += 1;
        continue;
      }
      const next = needValue(list, i + 1, tok);
      if (tok === '--ps') {
        ps[value] = next;
      } else if (tok === '--pi') {
        const num = Number(next);
        if (!Number.isFinite(num)) throw new Error('aa wrapper: --pi ' + value + ' 的值不是数字：' + next);
        pi[value] = Math.trunc(num);
      } else {
        const lower = String(next).trim().toLowerCase();
        if (lower !== 'true' && lower !== 'false' && lower !== '1' && lower !== '0') {
          throw new Error('aa wrapper: --pb ' + value + ' 的值不是布尔值：' + next);
        }
        pb[value] = lower === 'true' || lower === '1';
      }
      i += 2;
      continue;
    }
    if (tok === '--psn') {
      const value = needValue(list, i, tok); i += 1; out.push('--psn', shQuote(value)); continue;
    }
    if (tok === '--sandboxCloneIndex' || tok === '--creatorBundle') {
      const value = needValue(list, i, tok); i += 1; out.push(tok, shQuote(value)); continue;
    }
    throw new Error('aa wrapper: aa start 不支持的选项 ' + tok);
  }
  if (Object.keys(ps).length > 0) out.push('--ps', shQuote(JSON.stringify(ps)));
  if (Object.keys(pi).length > 0) out.push('--pi', shQuote(JSON.stringify(pi)));
  if (Object.keys(pb).length > 0) out.push('--pb', shQuote(JSON.stringify(pb)));
  return out.join(' ');
}

function buildCommand(name, args) {
  const list = asArray(args);
  if (name === 'bm') return ['bm', ...list.map(shQuote)].join(' ');
  if (name === 'aa') {
    const first = list.length > 0 ? list[0] : '';
    if (first === 'start') return buildOhosAaStart(list.slice(1));
    if (first === '' || first === 'help' || first === '-h' || first === '--help') {
      if (first === 'help' && list[1] === 'start') return 'ohos-aa start --help';
      return 'ohos-aa --help';
    }
    if (first === 'dump' || first === 'appdebug' || first === 'pre-start') {
      throw new Error('aa wrapper: aa ' + first + ' 需要本机 HDC 调试通道（请确认本机无线调试已开启并在设备控制中完成 hdcd 授权）');
    }
    throw new Error('aa wrapper: 仅支持 start / force-stop / help（ohos-aa 公共 CLI）');
  }
  throw new Error('unsupported CLI bridge tool: ' + name);
}

function buildBridgeRequest(name, args) {
  const list = asArray(args);
  if (name === 'aa') {
    const first = list.length > 0 ? list[0] : '';
    if (first === 'force-stop') {
      const rest = list.slice(1);
      if (rest.length === 0 || rest[0] === '-h' || rest[0] === '--help') {
        return { cmd: '', help: 'usage: aa force-stop <bundle-name>\\n' };
      }
      if (String(rest[0]).startsWith('-')) throw new Error('aa wrapper: aa force-stop 需要 <bundle-name>');
      return { op: 'force-stop', bundleName: String(rest[0]), cmd: '' };
    }
    if ((first === 'help' || first === '-h' || first === '--help') && list[1] === 'force-stop') {
      return { cmd: '', help: 'usage: aa force-stop <bundle-name>\\n' };
    }
  }
  return { cmd: buildCommand(name, list) };
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code === 'EPERM';
  }
}

function removeIfExists(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch (_e) {
    return false;
  }
}

function lockIsStale() {
  let age = 0;
  try {
    const st = fs.statSync(lockPath);
    age = Date.now() - st.mtimeMs;
  } catch (_e) {
    return true;
  }
  let raw = '';
  try {
    raw = fs.readFileSync(lockPath, 'utf8');
  } catch (_e) {
    return age > 5000;
  }
  if (raw.trim().length === 0) return age > 5000;
  try {
    const info = JSON.parse(raw);
    if (!info || !Number.isInteger(info.pid)) return age > 5000;
    if (!pidAlive(info.pid)) return true;
    return age > 900000;
  } catch (_e) {
    return age > 5000;
  }
}

async function acquireLock(deadline) {
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      } finally {
        fs.closeSync(fd);
      }
      return true;
    } catch (e) {
      if (!e || (e.code !== 'EEXIST' && e.code !== 'EPERM')) throw e;
      if (lockIsStale()) {
        removeIfExists(lockPath);
        continue;
      }
      if (Date.now() >= deadline) return false;
      await sleep(50);
    }
  }
}

function releaseLock() {
  try {
    const raw = fs.readFileSync(lockPath, 'utf8');
    const info = JSON.parse(raw);
    if (info && info.pid === process.pid) removeIfExists(lockPath);
  } catch (_e) {
    /* 锁已不存在或不属于本进程：留给过期清理 */
  }
}

function writeRequestAtomic(request) {
  const tmp = path.join(bridgeDir, 'request.' + process.pid + '.' + Date.now() + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(request), 'utf8');
  fs.renameSync(tmp, requestPath);
}

function requestStillOurs(id) {
  try {
    const parsed = JSON.parse(fs.readFileSync(requestPath, 'utf8'));
    return parsed && parsed.id === id;
  } catch (_e) {
    return false;
  }
}

/*
 * claw_sandbox 看不到工作区与 /data/storage/el2，只共享 /tmp；bm install 的
 * .hap/.hsp/.app 文件参数先复制到 /tmp/dshm-cli-stage-* 再交给 bm，调用结束清理。
 */
function stageBmFiles(name, args) {
  const list = asArray(args);
  if (name !== 'bm' || list.length === 0 || (list[0] !== 'install' && list[0] !== 'install-plugin')) {
    return { args: list, cleanup: () => {} };
  }
  const stageBase = process.env.DSHM_CLI_STAGE_DIR || '/tmp';
  /*
   * 覆盖安装当前应用时 BMS 会在安装中杀掉应用进程，客户端来不及执行 finally；
   * 下次调用前先清掉遗留的 dshm-cli-stage-* 目录（单槽位 lock 保证不会误删进行中的暂存）。
   */
  try {
    for (const entry of fs.readdirSync(stageBase)) {
      if (/^dshm-cli-stage-/.test(entry)) {
        try { fs.rmSync(path.join(stageBase, entry), { recursive: true, force: true }); } catch (_e) { /* ignore */ }
      }
    }
  } catch (_e) { /* ignore */ }
  let stageDir = '';
  const stagedArgs = [];
  for (const arg of list) {
    if (/^[-]/.test(arg) || !/\\.(hap|hsp|app)$/i.test(arg)) {
      stagedArgs.push(arg);
      continue;
    }
    const resolved = path.resolve(process.cwd(), arg);
    let st;
    try { st = fs.statSync(resolved); } catch (_e) { st = null; }
    if (!st || !st.isFile()) {
      stagedArgs.push(arg);
      continue;
    }
    try {
      if (!stageDir) {
        stageDir = fs.mkdtempSync(path.join(stageBase, 'dshm-cli-stage-'));
      }
      const dst = path.join(stageDir, path.basename(resolved));
      fs.copyFileSync(resolved, dst);
      stagedArgs.push(dst);
    } catch (e) {
      process.stderr.write('dshm-cli-bridge: stage ' + arg + ' failed: ' + String(e && e.message ? e.message : e) + '\\n');
      stagedArgs.push(arg);
    }
  }
  return {
    args: stagedArgs,
    cleanup: () => {
      if (!stageDir) return;
      try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
    },
  };
}

async function main() {
  fs.mkdirSync(bridgeDir, { recursive: true });
  const localResult = await tryLocalHdcdQuery(tool, toolArgs);
  if (localResult !== null) {
    if (localResult.stdout.length > 0) process.stdout.write(localResult.stdout);
    if (localResult.stderr.length > 0) process.stderr.write(localResult.stderr);
    return localResult.exitCode;
  }
  const id = 'cli-' + Date.now().toString(36) + '-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  const waitDeadline = Date.now() + (requestTimeoutSec + 20) * 1000;
  if (!(await acquireLock(waitDeadline))) {
    process.stderr.write('dshm-cli-bridge: timed out waiting for another aa/bm request lock\\n');
    return 124;
  }
  let cleanupStage = () => {};
  try {
    removeIfExists(requestPath);
    removeIfExists(resultPath);
    const plan = buildBridgeRequest(tool, toolArgs);
    if (typeof plan.help === 'string' && plan.help.length > 0 && !plan.cmd) {
      process.stdout.write(plan.help);
      return 0;
    }
    let cmd = plan.cmd;
    if (tool === 'bm') {
      const staged = stageBmFiles(tool, toolArgs);
      cleanupStage = staged.cleanup;
      cmd = ['bm', ...staged.args.map(shQuote)].join(' ');
    }
    const request = {
      id,
      cmd,
      timeoutSec: requestTimeoutSec,
      createdAt: Date.now(),
    };
    if (plan.op === 'force-stop') {
      request.op = 'force-stop';
      request.bundleName = plan.bundleName;
    }
    writeRequestAtomic(request);
    while (Date.now() < waitDeadline) {
      let raw = '';
      try {
        raw = fs.readFileSync(resultPath, 'utf8');
      } catch (_e) {
        raw = '';
      }
      if (raw.length > 0) {
        let parsed = null;
        try {
          parsed = JSON.parse(raw);
        } catch (_e) {
          parsed = null;
        }
        if (parsed && parsed.id === id) {
          removeIfExists(resultPath);
          if (typeof parsed.stdout === 'string' && parsed.stdout.length > 0) {
            process.stdout.write(parsed.stdout);
          }
          if (typeof parsed.stderr === 'string' && parsed.stderr.length > 0) {
            process.stderr.write(parsed.stderr);
          }
          if (typeof parsed.error === 'string' && parsed.error.length > 0) {
            process.stderr.write(parsed.error + '\\n');
          }
          if (Number.isInteger(parsed.exitCode)) return parsed.exitCode;
          return parsed.ok === true ? 0 : 1;
        }
      }
      await sleep(40);
    }
    if (requestStillOurs(id)) removeIfExists(requestPath);
    process.stderr.write('dshm-cli-bridge: timed out after ' + requestTimeoutSec + 's waiting for ArkTS cliManager bridge\\n');
    process.stderr.write('dshm-cli-bridge: 请确认 DSHM 应用在前台运行、设置页开发环境权限已授权，且应用版本包含 CliToolBridge\\n');
    return 124;
  } catch (e) {
    process.stderr.write(String(e && e.message ? e.message : e) + '\\n');
    return 2;
  } finally {
    cleanupStage();
    releaseLock();
  }
}

main().then((code) => {
  process.exitCode = code;
}).catch((e) => {
  process.stderr.write('dshm-cli-bridge-client: ' + String(e && e.message ? e.message : e) + '\\n');
  process.exitCode = 1;
});
`;

function installCliBridge(options = {}) {
  const env = options.env || process.env;
  if (String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase() !== 'desktop') {
    return { ok: false, skipped: true, reason: 'desktop only', wrappers: [] };
  }
  const binDir = String(options.binDir || '').trim();
  if (binDir.length === 0) {
    return { ok: false, error: 'binDir is empty', wrappers: [] };
  }
  const bridgeDir = String(options.bridgeDir || path.join(path.dirname(binDir), 'cli-bridge'));
  const nodePath = String(options.nodePath || path.join(binDir, 'node'));
  let nodeOk = false;
  try {
    fs.accessSync(nodePath, fs.constants.X_OK);
    nodeOk = true;
  } catch (_e) {
    nodeOk = false;
  }
  try {
    fs.mkdirSync(bridgeDir, { recursive: true });
  } catch (e) {
    return { ok: false, error: `cannot create bridge dir: ${String(e && e.message ? e.message : e)}`, bridgeDir, wrappers: [] };
  }
  const clientPath = path.join(binDir, CLIENT_FILENAME);
  const clientWritten = writeFileAtomic(clientPath, CLIENT_SCRIPT, 0o644);
  if (!clientWritten.ok) {
    return { ok: false, error: `cannot write bridge client: ${clientWritten.error}`, bridgeDir, wrappers: [] };
  }
  const shebang = readShebang(binDir);
  const hostReadyPath = String(options.hostReadyPath
    || path.join(bridgeDir, '..', 'dsh', 'home', 'host-ready.json'));
  const wrappers = [];
  for (const name of WRAPPER_NAMES) {
    const file = path.join(binDir, name);
    const script = buildWrapperScript(name, { binDir, bridgeDir, nodePath, shebang, hostReadyPath });
    const written = writeFileAtomic(file, script, 0o755);
    wrappers.push({
      name,
      path: file,
      available: written.ok && nodeOk,
      error: written.ok ? (nodeOk ? '' : 'bin/node not executable') : written.error,
    });
  }
  const result = {
    ok: nodeOk && wrappers.every((item) => item.available),
    skipped: false,
    binDir,
    bridgeDir,
    nodePath,
    clientPath,
    generatedAt: new Date().toISOString(),
    wrappers,
  };
  if (typeof options.diag === 'function') {
    options.diag(`CLI bridge wrappers：${wrappers.filter((item) => item.available).length}/${wrappers.length} `
      + `（bridge=${bridgeDir}${nodeOk ? '' : '，bin/node 不可执行'}）`);
  }
  return result;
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

function readJsonBody(request, limit) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (Buffer.byteLength(body) > limit) {
        reject(new Error('body too large'));
        try { request.destroy(); } catch (_e) { /* ignore */ }
      }
    });
    request.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('body must be a JSON object'));
          return;
        }
        resolve(parsed);
      } catch (e) {
        reject(e);
      }
    });
    request.on('error', reject);
  });
}

function readDeviceControlPort(home) {
  const base = String(home || '').trim();
  if (base.length === 0) return 0;
  const parsePort = (value) => {
    const n = Number(String(value || '').trim());
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 0;
  };
  try {
    const fromFile = parsePort(fs.readFileSync(path.join(base, 'device-control', 'port'), 'utf8'));
    if (fromFile > 0) return fromFile;
  } catch (_e) { /* ignore */ }
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(base, 'device-control', 'settings.json'), 'utf8'));
    return settings && Number.isInteger(settings.draftPort) && settings.draftPort >= 1 && settings.draftPort <= 65535
      ? settings.draftPort : 0;
  } catch (_e) {
    return 0;
  }
}

function deviceControlKeyReady(home) {
  const keyDir = path.join(String(home || '').trim(), 'device-control', 'hdc');
  try {
    return fs.existsSync(path.join(keyDir, 'private.pem'))
      && fs.existsSync(path.join(keyDir, 'public.pem'));
  } catch (_e) {
    return false;
  }
}

/**
 * Host HTTP 路由：把 aa/bm 的只读查询与 aa 调试子命令交给本机 hdcd shell（系统 shell 身份）。
 * 仅在 desktop 注册；要求 loopback + host token；只允许白名单命令，避免扩大通用 shell 面。
 */
function registerCliShellHttp(ctx, options) {
  const opts = options || {};
  const home = String(opts.home || '').trim();
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function' || home.length === 0) {
    diag('CLI bridge：缺少 webServer/home，跳过本机 hdcd 查询通道注册');
    return null;
  }
  const readHostToken = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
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
  const isLoopback = (request) => {
    const host = String(request.headers.host || '');
    if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
    if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
    if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
    if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
    return true;
  };
  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-cli-bridge/exec',
      auth: 'anonymous',
      handler: async (request, response) => {
        try {
          if (!isLoopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
          if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, error: 'unauthorized' }); return; }
          if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
          if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: '需要 application/json' }); return;
          }
          const body = await readJsonBody(request, 64 * 1024);
          const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
          const args = Array.isArray(body.args) ? body.args.map((item) => String(item)) : [];
          if (!localHdcdQueryAllowed(tool, args)) {
            sendJson(response, 400, { ok: false, error: 'unsupported local hdcd command' }); return;
          }
          const port = readDeviceControlPort(home);
          const keyDir = path.join(home, 'device-control', 'hdc');
          if (port === 0 || !deviceControlKeyReady(home)) {
            sendJson(response, 200, { ok: false, unavailable: true, error: '本机 HDC 调试通道未就绪' }); return;
          }
          let command = '';
          try {
            command = buildHdcdShellCommand(tool, args);
          } catch (e) {
            sendJson(response, 400, { ok: false, error: String(e && e.message ? e.message : e) }); return;
          }
          const result = await deviceControl.runShell(port, command, {
            keyDir,
            timeoutMs: 3000,
            commandTimeoutMs: 20000,
          });
          if (!result || !result.ok) {
            sendJson(response, 200, {
              ok: false,
              unavailable: true,
              error: String(result && result.error ? result.error : '本机 HDC 通道不可用'),
            });
            return;
          }
          sendJson(response, 200, {
            ok: true,
            exitCode: 0,
            stdout: typeof result.output === 'string' ? result.output : '',
            stderr: '',
          });
        } catch (error) {
          sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) });
        }
      },
    });
  } catch (error) {
    diag('CLI bridge：本机 hdcd 查询通道注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }
  diag('CLI bridge：已注册本机 hdcd 查询通道 /dshm-cli-bridge/exec');
  return { path: '/dshm-cli-bridge/exec' };
}

module.exports = {
  CLIENT_FILENAME,
  CLIENT_SCRIPT,
  WRAPPER_NAMES,
  shQuote,
  buildCommand,
  buildBridgeRequest,
  buildOhosAaStart,
  buildWrapperScript,
  localHdcdQueryAllowed,
  buildHdcdShellCommand,
  registerCliShellHttp,
  readShebang,
  installCliBridge,
};
