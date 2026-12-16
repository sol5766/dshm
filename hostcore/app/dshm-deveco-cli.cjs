'use strict';
/*
 * `deveco` wrapper 的 Node 实现（仅 PC / 2in1）。
 * 用法：deveco doctor [--json] | which <node|hvigor|devecocli|ohpm|sdk> | env | hvigor ... | devecocli ... | ohpm ...
 * 路径解析复用 dshm-pc-toolchain.cjs；不构建、不签名、不修改系统目录。
 */
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const toolchain = require('./dshm-pc-toolchain.cjs');

const VERSION = 'dshm-deveco 1.0.0';

function usage(code = 2) {
  console.error('用法：deveco doctor [--json] | which <node|hvigor|devecocli|ohpm|sdk> | env | hvigor ... | devecocli ... | ohpm ...');
  process.exit(code);
}

function printEnv(env) {
  const userHome = String(env.HOME || '');
  const clt = toolchain.resolveClt({ env });
  if (!clt.root) return false;
  const node = toolchain.resolveNode(clt.root, env, userHome);
  const sdk = toolchain.resolveSdk(clt.root, env);
  const lines = [
    `export DEVECO_HOME='${clt.root}'`,
    `export DEVECO_CLI_CLT_PATH='${clt.root}'`,
    `export COMMAND_LINE_TOOL_PATH='${clt.root}'`,
    `export DEVECO_SDK_HOME='${sdk.root || path.join(clt.root, 'sdk')}'`,
    `export OHOS_BASE_SDK_HOME='${sdk.root || path.join(clt.root, 'sdk')}'`,
    `export NODE_HOME='${node.path ? path.dirname(node.path) : ''}'`,
  ];
  process.stdout.write(lines.join('\n') + '\n');
  return true;
}

async function main() {
  const argv = process.argv.slice(2);
  const [command, ...rest] = argv;
  if (!command) usage();
  if (command === '--version' || command === '-v') { console.log(VERSION); return; }
  if (command === 'help' || command === '-h' || command === '--help') { usage(0); return; }
  if (!toolchain.isDesktopForm(process.env)) {
    console.error('deveco：仅支持 PC / 2in1（当前形态不支持端侧开发环境）');
    process.exit(3);
  }
  const env = process.env;
  const home = String(env.DSHM_HOME || '');
  const userHome = String(env.HOME || '');
  if (command === 'env') {
    if (!printEnv(env)) { console.error('deveco：未找到 DevEco CLT 安装根'); process.exit(3); }
    return;
  }
  if (command === 'doctor') {
    const result = await toolchain.probePcToolchain({
      env, home, userHome,
      cltBase: env.DEVECO_CLT_BASE || undefined,
    });
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      return;
    }
    const line = (label, item) => {
      if (!item) { console.log(`${label.padEnd(10)} (未找到)`); return; }
      const version = item.version ? ' ' + item.version : '';
      const state = item.probe && item.probe.ok ? 'OK' : (item.exists ? (item.probe ? 'FAIL' : 'READ') : 'MISS');
      console.log(`${label.padEnd(10)} ${state}${version}  ${item.path || ''}`);
    };
    console.log(`CLT        ${result.clt.root || '(未找到)'}（可见=${result.clt.exists} 可读=${result.clt.readable}）`);
    line('node', result.node);
    line('hvigor', result.hvigor);
    line('ohpm', result.ohpm);
    line('devecocli', result.devecocli);
    console.log(`签名       ${result.devecocli && result.devecocli.auth ? result.devecocli.auth.state : 'unavailable'}${result.devecocli && result.devecocli.auth && result.devecocli.auth.note ? '（' + result.devecocli.auth.note + '）' : ''}`);
    console.log(`SDK        ${result.sdk.root || '(未找到)'}${result.sdk.apiVersion ? ' API ' + result.sdk.apiVersion : ''}`);
    console.log(`Harmonybrew ${result.brew.exists ? result.brew.prefix : '(未发现)'}`);
    console.log(`hdc        ${result.hdc.available ? result.hdc.path : '未检测到'}`);
    return;
  }
  if (command === 'which') {
    const target = rest[0];
    const clt = toolchain.resolveClt({ env });
    const node = clt.root ? toolchain.resolveNode(clt.root, env, userHome) : null;
    const table = {
      node: node ? node.path : '',
      hvigor: clt.root ? toolchain.resolveHvigor(clt.root, env).path : '',
      devecocli: clt.root ? toolchain.resolveDevecocli(clt.root, env, userHome).realPath : '',
      ohpm: clt.root ? toolchain.resolveOhpm(clt.root) : '',
      sdk: toolchain.resolveSdk(clt.root || '', env).root || '',
    };
    if (!(target in table)) usage();
    if (!table[target]) { console.error(`deveco：未找到 ${target}`); process.exit(3); }
    console.log(table[target]);
    return;
  }
  const dispatch = { hvigor: 'hvigorw', devecocli: 'devecocli', ohpm: 'ohpm' };
  if (command in dispatch) {
    const script = path.join(path.dirname(process.execPath), dispatch[command]);
    const bin = process.env.PATH ? process.env.PATH.split(':').find((dir) => {
      try { require('node:fs').accessSync(path.join(dir, dispatch[command]), require('node:fs').constants.X_OK); return true; } catch { return false; }
    }) : '';
    const file = bin ? path.join(bin, dispatch[command]) : '';
    if (!file) { console.error(`deveco：找不到 ${dispatch[command]} 包装器`); process.exit(3); }
    const r = spawnSync(file, rest, { stdio: 'inherit', env });
    if (r.error) { console.error(`deveco：启动 ${dispatch[command]} 失败：${r.error.message}`); process.exit(3); }
    process.exit(r.status === null ? 1 : r.status);
  }
  usage();
}

main().catch((error) => {
  console.error('deveco：' + String(error && error.message ? error.message : error));
  process.exit(1);
});
