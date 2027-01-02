#!/usr/bin/env node
/**
 * P0 门禁：PC / 2in1 环境快照 + 工具链分级探针。
 *
 * 断言：
 *   1. 登录 shell 快照只收白名单变量（密钥、DSHM_ 前缀变量、HOME 等绝不进入快照或覆盖宿主）；
 *   2. 手机 / 平板调用直接 skipped，不启动 shell、不写快照、不做探针；
 *   3. 捕获失败时回退缓存快照，不抛错；
 *   4. SDK API 识别兼容 CLT 的 ets/oh-uni-package.json 与旧数字目录布局；
 *   5. devecocli auth status 解析（未登录 / 已登录 / 失败）；
 *   6. 假 CLT 夹具上分级探针能区分 node / hvigor 可执行与可读；
 *   7. 静态接线：main.js 仅在 desktop 分支调用/注册，resfile 清单包含两个新模块。
 *
 * 用法：node tools/check-pc-toolchain.mjs
 */
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const shellEnv = require('../hostcore/app/dshm-pc-shell-env.cjs');
const toolchain = require('../hostcore/app/dshm-pc-toolchain.cjs');
const pcDevecoEnv = require('../hostcore/app/dshm-pc-deveco-env.cjs');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) {
    passed += 1;
    console.log('PASS  ' + label);
  } else {
    failed += 1;
    console.error('FAIL  ' + label + (detail === undefined ? '' : ' :: ' + String(detail)));
  }
}
function tmp(tag) {
  return mkdtempSync(join(tmpdir(), 'dshm-pc-toolchain-' + tag + '-'));
}
function write(file, text, mode) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  if (mode) chmodSync(file, mode);
}

// 1) 解析/白名单/合并
{
  const parsed = shellEnv.parseEnvOutput('A=1\0B=x=y\0bad\0C=\0');
  check('parseEnvOutput 解析 NUL 分隔项', parsed.A === '1' && parsed.B === 'x=y' && parsed.C === '');
  const picked = shellEnv.pickAllowedEnv({
    PATH: '/brew/bin:/usr/bin',
    JAVA_HOME: '/jdk',
    DEVECO_HOME: '/clt',
    LANG: 'zh_CN.UTF-8',
    DEEPSEEK_API_KEY: 'secret-value',
    DSHM_TOKEN: 'secret-token',
    DSH_TOKEN: 'x',
    HOME: '/user/home',
  });
  check('pickAllowedEnv 只保留白名单变量',
    picked.PATH === '/brew/bin:/usr/bin' && picked.JAVA_HOME === '/jdk'
      && picked.DEVECO_HOME === '/clt' && picked.LANG === 'zh_CN.UTF-8'
      && Object.keys(picked).sort().join(',') === 'DEVECO_HOME,JAVA_HOME,LANG,PATH',
    JSON.stringify(picked));
  check('pickAllowedEnv 不含任何密钥/凭据值',
    !JSON.stringify(picked).includes('secret'));
  const mergedPath = shellEnv.mergePath('/brew/bin:/usr/bin', '/sandbox/bin:/usr/bin', ':', ['/sandbox/bin']);
  check('mergePath 保留 sandbox 前缀并去重',
    mergedPath === '/sandbox/bin:/brew/bin:/usr/bin', mergedPath);

  const env = {
    HOME: '/sandbox/home', USER: 'sol', DSHM_DEVICE_FORM: 'desktop',
    DSHM_SANDBOX_HOME: '/data/storage/el2/base/files',
    PATH: '/data/storage/el2/base/files/bin:/bin',
  };
  const applied = shellEnv.applySnapshot(env, {
    env: {
      PATH: '/storage/Users/currentUser/.harmonybrew/bin:/usr/bin',
      JAVA_HOME: '/storage/Users/currentUser/.harmonybrew/opt/openjdk/libexec',
      HOME: '/storage/Users/currentUser',
      USER: 'other',
      DSHM_DEVICE_FORM: 'phone',
      DSHM_X: 'bad',
    },
  }, { sandboxHome: env.DSHM_SANDBOX_HOME });
  check('applySnapshot 合并 PATH 且保留 sandbox 优先',
    env.PATH === '/data/storage/el2/base/files/bin:/storage/Users/currentUser/.harmonybrew/bin:/usr/bin:/bin',
    env.PATH);
  check('applySnapshot 合并 JAVA_HOME',
    env.JAVA_HOME === '/storage/Users/currentUser/.harmonybrew/opt/openjdk/libexec');
  check('applySnapshot 不覆盖 HOME/USER/DSHM_*',
    env.HOME === '/sandbox/home' && env.USER === 'sol' && env.DSHM_DEVICE_FORM === 'desktop'
      && env.DSHM_X === undefined,
    JSON.stringify({ HOME: env.HOME, USER: env.USER, form: env.DSHM_DEVICE_FORM, DSHM_X: env.DSHM_X }));
  check('applied 包含 PATH/JAVA_HOME 且不含 HOME/USER',
    applied.applied.includes('PATH') && applied.applied.includes('JAVA_HOME')
      && !applied.applied.includes('HOME') && !applied.applied.includes('USER'), JSON.stringify(applied));
}

// 2) 非 desktop 直接跳过；不写快照
await (async () => {
  for (const form of ['phone', 'tablet', 'foldable', '']) {
    const home = tmp('skip');
    try {
      const r = shellEnv.refreshPcShellEnv({
        env: { DSHM_DEVICE_FORM: form, DSHM_HOME: home },
        home, userHome: '/storage/Users/currentUser', shell: '/nonexistent-shell',
      });
      check(`shell env 非 desktop 跳过（${form || '空'}）`,
        r.skipped === true && r.ok === false && existsSync(shellEnv.snapshotFilePath(home)) === false,
        JSON.stringify(r));
      const p = await toolchain.probePcToolchain({ env: { DSHM_DEVICE_FORM: form, DSHM_HOME: home }, form });
      check(`toolchain 非 desktop 跳过（${form || '空'}）`,
        p.skipped === true && p.probeCompleted !== true, JSON.stringify(p));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
})();

// 3) 快照落盘/读取 + 捕获失败回退缓存
{
  const home = tmp('cache');
  try {
    const snapshot = {
      ok: true, version: shellEnv.SNAPSHOT_VERSION, shell: '/usr/bin/zsh',
      userHome: '/storage/Users/currentUser', capturedAt: '2026-01-01T00:00:00.000Z',
      keys: ['PATH', 'JAVA_HOME'],
      env: { PATH: '/storage/Users/currentUser/.harmonybrew/bin:/usr/bin', JAVA_HOME: '/jdk' },
    };
    const file = shellEnv.snapshotFilePath(home);
    const w = shellEnv.writeSnapshot(file, snapshot);
    check('快照写入成功', w.ok === true && existsSync(file), JSON.stringify(w));
    const read = shellEnv.readSnapshot(file);
    check('快照回读内容一致',
      read && read.env.PATH === snapshot.env.PATH && read.env.JAVA_HOME === '/jdk');
    const env = { DSHM_DEVICE_FORM: 'desktop', HOME: '/sandbox/home', PATH: '/bin' };
    const r = shellEnv.refreshPcShellEnv({
      env, home, userHome: '/storage/Users/currentUser', shell: '/nonexistent-dshm-shell',
    });
    check('捕获失败时回退缓存快照', r.ok === true && r.source === 'cache' && r.error, JSON.stringify(r));
    check('缓存回退后环境已合并', env.PATH.includes('.harmonybrew/bin') && env.JAVA_HOME === '/jdk', JSON.stringify(env));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

// 4) SDK 布局解析
{
  const root = tmp('sdk');
  try {
    const cltSdk = join(root, 'clt-sdk');
    write(join(cltSdk, 'default', 'openharmony', 'ets', 'oh-uni-package.json'),
      JSON.stringify({ apiVersion: '26', platformVersion: '26.0.1', version: '26.0.1.130' }));
    const info = toolchain.readSdkPackageInfo(cltSdk);
    check('CLT SDK 从 ets/oh-uni-package.json 读取 API 26',
      info.apiVersion === '26' && info.levels.join(',') === '26' && info.version === '26.0.1.130'
        && info.source === 'oh-uni-package.json' && info.platformVersion === '26.0.1', JSON.stringify(info));

    const legacy = join(root, 'legacy-sdk');
    mkdirSync(join(legacy, 'default', 'openharmony', '12'), { recursive: true });
    mkdirSync(join(legacy, 'default', 'openharmony', '10'), { recursive: true });
    const legacyInfo = toolchain.readSdkPackageInfo(legacy);
    check('旧数字目录 SDK 布局仍可识别',
      legacyInfo.apiVersion === '12' && legacyInfo.levels.join(',') === '12,10'
        && legacyInfo.source === 'versioned-dir', JSON.stringify(legacyInfo));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 5) devecocli auth status 解析
{
  const notLogged = toolchain.parseDevecocliAuth({ ok: true, exitCode: 0, stdout: 'Not logged in\n', stderr: '' });
  check('auth 未登录判定', notLogged.state === 'not_logged_in' && notLogged.ok === false, JSON.stringify(notLogged));
  const logged = toolchain.parseDevecocliAuth({ ok: true, exitCode: 0, stdout: 'Logged in as someone@example.com\n', stderr: '' });
  check('auth 已登录判定且不回传账号原文',
    logged.state === 'logged_in' && logged.ok === true && !JSON.stringify(logged).includes('example.com'),
    JSON.stringify(logged));
  const error = toolchain.parseDevecocliAuth({ ok: false, exitCode: 1, errorCode: 'EXIT', error: 'exit 1' });
  check('auth 退出码非 0 判定 error', error.state === 'error' && error.ok === false, JSON.stringify(error));
  const unavailable = toolchain.parseDevecocliAuth(null);
  check('auth 无 devecocli 判定 unavailable', unavailable.state === 'unavailable' && unavailable.checked === false);
}

// 6) 假 CLT 夹具：验证 spawn 探针能区分可执行与仅可读
await (async () => {
  const root = tmp('clt');
  try {
    const base = join(root, 'hnp');
    const clt = join(base, 'hmos-clt_9.9.9');
    const home = join(root, 'home');
    mkdirSync(home, { recursive: true });
    write(join(clt, 'node', 'bin', 'node'), '#!/bin/sh\necho v24.0.0\n', 0o755);
    write(join(clt, 'hvigor', 'bin', 'hvigorw.js'), 'console.log("7.9.9")\n');
    write(join(clt, 'ohpm', 'bin', 'ohpm'), '#!/bin/sh\necho 9.9.9\n', 0o755);
    write(join(clt, 'sdk', 'default', 'openharmony', 'ets', 'oh-uni-package.json'),
      JSON.stringify({ apiVersion: '99', version: '99.0.0' }));
    const env = { DSHM_DEVICE_FORM: 'desktop', DSHM_HOME: home, PATH: '/usr/bin:/bin' };
    const result = await toolchain.probePcToolchain({
      form: 'desktop', env, home, userHome: '', cltBase: base,
    });
    check('夹具 CLT 解析到 hmos-clt_9.9.9',
      result.probeCompleted === true && result.clt.root === clt, JSON.stringify(result.clt));
    check('夹具 node 可执行且版本可读',
      result.node.exists === true && result.node.executable === true
        && result.node.probe.ok === true && result.node.version === '24.0.0',
      JSON.stringify(result.node));
    check('夹具 hvigor/ohpm 可读且通过显式 node 执行',
      result.hvigor.readable === true && result.hvigor.probe.ok === true
        && result.ohpm.probe.ok === true && result.ohpm.version === '9.9.9',
      JSON.stringify({ hvigor: result.hvigor, ohpm: result.ohpm }));
    check('夹具 SDK 解析 API 99', result.sdk.apiVersion === '99' && result.sdk.source === 'oh-uni-package.json',
      JSON.stringify(result.sdk));
    check('夹具未发现 brew 时不伪造成功',
      result.brew.exists === false && result.brew.tools.node.probe === null, JSON.stringify(result.brew));

    // 去掉 node 可执行位 => executable=false，探针应失败而不是伪报可用。
    chmodSync(join(clt, 'node', 'bin', 'node'), 0o644);
    const denied = await toolchain.probePcToolchain({
      form: 'desktop', env, home, userHome: '', cltBase: base,
    });
    check('夹具 node 无执行位时探针如实失败',
      denied.node.executable === false && denied.node.probe && denied.node.probe.ok === false,
      JSON.stringify(denied.node));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();

// 6b) P1 运行时包装器：仅在 desktop 生成，显式注入 CLT 环境；
// 用假 CLT 夹具验证生成的 wrapper 真能执行并写状态文件。
await (async () => {
  const root = tmp('wrap');
  try {
    const base = join(root, 'hnp');
    const clt = join(base, 'hmos-clt_9.9.9');
    const home = join(root, 'home');
    const binDir = join(root, 'bin');
    const userHome = join(root, 'user');
    mkdirSync(home, { recursive: true });
    mkdirSync(userHome, { recursive: true });
    mkdirSync(binDir, { recursive: true });
    // wrapper 的首行解释器优先用 <binDir>/ash；夹具放一个可执行的 /bin/sh 副本。
    write(join(binDir, 'ash'), '#!/bin/sh\n', 0o755);
    write(join(clt, 'node', 'bin', 'node'), '#!/bin/sh\necho v24.0.0\n', 0o755);
    write(join(clt, 'hvigor', 'bin', 'hvigorw.js'), 'console.log("7.9.9")\n');
    write(join(clt, 'ohpm', 'bin', 'ohpm'), '#!/bin/sh\necho 9.9.9\n', 0o755);
    write(join(clt, 'sdk', 'default', 'openharmony', 'toolchains', 'hdc'), '#!/bin/sh\necho Ver:9.9\n', 0o755);
    const fakeCli = join(root, 'fake-cli.js');
    write(fakeCli, 'console.log("1.2.3")\n');
    const wrapper = join(userHome, '.deveco', 'bin', 'devecocli');
    write(wrapper, '#!/bin/sh\n# ' + fakeCli + '\n');
    const runtimeLibs = join(root, 'runtime-libs');
    const appLibs = join(root, 'app-libs');
    mkdirSync(runtimeLibs, { recursive: true });
    mkdirSync(appLibs, { recursive: true });
    const env = {
      DSHM_DEVICE_FORM: 'desktop', DSHM_HOME: home, DSHM_SANDBOX_HOME: root,
      DSHM_NATIVE_LIBS: runtimeLibs,
      PATH: '/usr/bin:/bin',
    };
    const skipped = await pcDevecoEnv.probeAndRecordPcDevecoWrappers({
      env: { DSHM_DEVICE_FORM: 'phone' }, home, userHome, binDir, cltBase: base,
    });
    check('非 desktop 不生成包装器', skipped.skipped === true && !existsSync(join(binDir, 'devecocli')));
    const result = await pcDevecoEnv.probeAndRecordPcDevecoWrappers({
      env, home, userHome, binDir, cltBase: base, devecoCli: fakeCli, nativeLibs: appLibs,
    });
    const names = (result.wrappers || []).map((item) => item.name).sort();
    check('desktop 生成 devecocli/deveco/hvigorw/ohpm/hdc 五个包装器',
      result.skipped === false && names.join(',') === 'deveco,devecocli,hdc,hvigorw,ohpm',
      JSON.stringify({ skipped: result.skipped, names, error: result.error }));
    const devecocliText = existsSync(join(binDir, 'devecocli')) ? readFileSync(join(binDir, 'devecocli'), 'utf8') : '';
    check('wrapper 原生库路径系统库优先、随包 runtime/app libs 兜底',
      pcDevecoEnv.resolvePcNativeLibs({ env, nativeLibs: appLibs }) === `${runtimeLibs}:${appLibs}`
        && devecocliText.includes(`export LD_LIBRARY_PATH='/system/lib64:/system/lib64/platformsdk:/system/lib64/chipset-pub-sdk:/system/lib64/ndk:${runtimeLibs}:${appLibs}':`),
      devecocliText.split('\n').filter((line) => line.includes('LD_LIBRARY_PATH')).join(' | '));
    check('wrapper 注入 CLT/SDK/HOME 环境并使用显式 node',
      devecocliText.includes(`export DEVECO_HOME='${clt}'`)
        && devecocliText.includes(`export DEVECO_CLI_CLT_PATH='${clt}'`)
        && devecocliText.includes(`export DEVECO_SDK_HOME='${clt}/sdk'`)
        && devecocliText.includes(`export HOME='${userHome}'`)
        && devecocliText.includes("exec '" + join(clt, 'node', 'bin', 'node') + "'")
        && devecocliText.includes(fakeCli),
      devecocliText.slice(0, 500));
    check('五个包装器探针均成功',
      (result.wrappers || []).every((item) => item.probe && item.probe.ok === true),
      JSON.stringify((result.wrappers || []).map((item) => ({ name: item.name, probe: item.probe }))));
    check('包装器状态落盘可读',
      pcDevecoEnv.readWrapperStatus(home) !== null
        && pcDevecoEnv.wrapperStatusFile(home).endsWith('pc-deveco-wrappers.json'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();

// 6c) PC 开发权限读数：读取主进程 permission-probe.json（bm / aa）
{
  const root = tmp('perm');
  try {
    const files = join(root, 'files');
    const home = join(files, 'dsh', 'home');
    const probeFile = join(files, 'computer-control', 'permission-probe.json');
    write(probeFile, JSON.stringify({
      updatedAt: Date.now(),
      permissions: {
        controlDevice: true, screenCapture: true, allowUseBm: true, localDebugOtherApps: true, fullDisk: true,
      },
    }));
    const fresh = toolchain.readDevPermissionProbe(home);
    check('权限探针新鲜且两项已授权（含全盘文件）',
      fresh.available === true && fresh.fresh === true
        && fresh.allowUseBm === true && fresh.localDebugOtherApps === true
        && fresh.fullDisk === true && fresh.fullDiskPermission === 'granted'
        && fresh.devPermission === 'granted' && fresh.probeFile === probeFile,
      JSON.stringify(fresh));

    write(probeFile, JSON.stringify({
      updatedAt: Date.now() - 31000,
      permissions: {
        controlDevice: true, screenCapture: true, allowUseBm: true, localDebugOtherApps: true, fullDisk: true,
      },
    }));
    const stale = toolchain.readDevPermissionProbe(home);
    check('权限探针超过 30 秒按陈旧处理且不报已授权',
      stale.available === true && stale.fresh === false
        && stale.allowUseBm === false && stale.localDebugOtherApps === false && stale.fullDisk === false
        && stale.devPermission === 'stale' && stale.fullDiskPermission === 'stale',
      JSON.stringify(stale));

    write(probeFile, JSON.stringify({
      updatedAt: Date.now(),
      permissions: { controlDevice: true, screenCapture: true },
    }));
    const partial = toolchain.readDevPermissionProbe(home);
    check('旧版探针缺新字段时两项按未授权展示',
      partial.fresh === true && partial.allowUseBm === false && partial.localDebugOtherApps === false
        && partial.devPermission === 'needs-grant',
      JSON.stringify(partial));

    write(probeFile, '{not-json');
    const invalid = toolchain.readDevPermissionProbe(home);
    check('权限探针损坏时 fail-closed 为未就绪',
      invalid.available === false && invalid.fresh === false && invalid.devPermission === 'unknown',
      JSON.stringify(invalid));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 6b) PATH 反推 CLT/SDK/devecocli + 跳过旧自生成包装器（#148/#151/#154）
await (async () => {
  const root = tmp('path-clt');
  try {
    const home = join(root, 'home');
    const clt = join(home, 'usr/local/commandline-tools/current');
    write(join(clt, 'node/bin/node'), '#!/bin/sh\necho v24.0.0\n', 0o755);
    write(join(clt, 'hvigor/bin/hvigorw.js'), 'console.log("1.2.3")\n');
    write(join(clt, 'ohpm/bin/ohpm'), '#!/bin/sh\necho 1.2.3\n', 0o755);
    write(join(clt, 'sdk/default/openharmony/ets/oh-uni-package.json'),
      JSON.stringify({ apiVersion: '26', version: '26.0.0' }));
    const npmCli = join(home, 'npm/lib/node_modules/@deveco/deveco-code/node_modules/@deveco/deveco-cli-openharmony-arm64/dist/cli.js');
    write(npmCli, 'console.log("1.3.4")\n');
    const sandbox = join(root, 'sandbox');
    const stale = join(sandbox, 'bin/devecocli');
    write(stale, "#!/system/bin/sh\n# DSHM PC devecocli wrapper（自动生成，源：dshm-pc-deveco-env.cjs）\nexec '/bin/node' '/missing/cli.js' \"$@\"\n", 0o755);
    const env = { DSHM_DEVICE_FORM: 'desktop', DSHM_HOME: join(root, 'home-dsh'), DSHM_SANDBOX_HOME: sandbox,
      DSHM_NATIVE_LIBS: '/system/lib64',
      PATH: [join(sandbox, 'bin'), join(clt, 'hvigor/bin'), join(clt, 'ohpm/bin'),
        join(clt, 'sdk/default/openharmony/native/llvm/bin'), join(home, 'usr/local/node/current/bin'), '/usr/bin:/bin'].join(':') };
    const result = await toolchain.probePcToolchain({ form: 'desktop', env, home: env.DSHM_HOME,
      userHome: home, cltBase: join(root, 'missing-hnp') });
    check('PATH 反推 commandline-tools/current 作为 CLT 根',
      result.clt.root === clt && result.hvigor.probe?.ok === true && result.ohpm.probe?.ok === true,
      JSON.stringify(result.clt));
    check('PATH 反推 SDK 与嵌套 npm devecocli，跳过旧自生成包装器',
      result.sdk.apiVersion === '26' && result.devecocli.realPath === npmCli && result.ok === true,
      JSON.stringify({ sdk: result.sdk, devecocli: result.devecocli.realPath, ok: result.ok }));
    const probeEnv = toolchain.probeSpawnEnv(env, join(clt, 'node/bin/node'));
    check('探针子进程 LD_LIBRARY_PATH 同时带系统库目录',
      String(probeEnv.LD_LIBRARY_PATH || '').includes('/system/lib64'),
      probeEnv.LD_LIBRARY_PATH);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();

// 7) 静态接线
{
  const main = readFileSync(join(ROOT, 'hostcore/app/main.js'), 'utf8');
  const sh = readFileSync(join(ROOT, 'hostcore/app/dshm-pc-shell-env.cjs'), 'utf8');
  const tc = readFileSync(join(ROOT, 'hostcore/app/dshm-pc-toolchain.cjs'), 'utf8');
  const place = readFileSync(join(ROOT, 'tools/place-host-app.mjs'), 'utf8');
  const sync = readFileSync(join(ROOT, 'tools/assert-resfile-sync.mjs'), 'utf8');
  const wrappers = readFileSync(join(ROOT, 'hostcore/app/dshm-pc-deveco-env.cjs'), 'utf8');
  const ui = readFileSync(join(ROOT, 'hostcore/plugins/dshm-user-extensions/lib/client.js'), 'utf8');
  check('main.js 仅 desktop 合并登录 shell 环境',
    main.includes("if (process.env.DSHM_DEVICE_FORM === 'desktop') {\n  try {\n    PC_SHELL_ENV_STATUS = pcShellEnv.refreshPcShellEnv({"));
  check('main.js 仅 desktop 调度工具链探针',
    main.includes("if (process.env.DSHM_DEVICE_FORM === 'desktop') {\n    startupWork.request('pc-toolchain', () => pcToolchain.probeAndRecordPcToolchain({"));
  check('hdc 包装器接入本机 hdcd 通道模块',
    place.includes("FILES.push('dshm-hdc-local.cjs');") && sync.includes("'dshm-hdc-local.cjs'")
      && wrappers.includes("'dshm-hdc-local.cjs'") && main.includes('ensurePcToolchainProbe'));
  check('PC 环境 HTTP 路由仅 desktop 注册',
    main.includes("function registerPcEnvHttp(ctx) {\n  if (process.env.DSHM_DEVICE_FORM !== 'desktop') return;"));
  check('三个 PC 模块进入 place-host-app 与 assert-resfile-sync 清单',
    place.includes("FILES.push('dshm-pc-shell-env.cjs');") && place.includes("FILES.push('dshm-pc-toolchain.cjs');")
      && place.includes("FILES.push('dshm-pc-deveco-env.cjs');")
      && sync.includes("'dshm-pc-shell-env.cjs'") && sync.includes("'dshm-pc-toolchain.cjs'")
      && sync.includes("'dshm-pc-deveco-env.cjs'")
      && place.includes("FILES.push('dshm-deveco-cli.cjs');")
      && sync.includes("'dshm-deveco-cli.cjs'"));
  check('新模块不写死 CLT 版本目录',
    !/hmos-clt_[0-9]/.test(sh) && !/hmos-clt_[0-9]/.test(tc) && !/hmos-clt_[0-9]/.test(wrappers));
  check('包装器调度仅在 desktop 分支',
    main.includes("if (process.env.DSHM_DEVICE_FORM === 'desktop' && binDir.length > 0)"));
  check('node 库环境在包装器生成/探针之前设置且包装器自带 LD_LIBRARY_PATH',
    main.indexOf('addLibDir(libsDir)') > 0 && main.indexOf('addLibDir(libsDir)') < main.indexOf('installPcDevecoWrappers({')
      && wrappers.includes("export LD_LIBRARY_PATH=")
      && main.includes('nativeLibs: NATIVE_LIBS'));
  check('开发环境 UI 分区仅 desktop 注册',
    ui.includes("if (readForm() === 'desktop') {") && ui.includes("id: 'dshm-dev-env'")
      && ui.includes("id: 'dshm-user-extensions'"));
  check('PC 环境端点返回权限探针读数',
    main.includes('permissions: pcToolchain.readDevPermissionProbe(HOME_DIR)')
      && main.includes('permissions: toolchain.permissions'));
  check('开发环境 UI 展示 bm / aa 两项权限',
    ui.includes('ALLOW_USE_BM') && ui.includes('LOCAL_DEBUG_OTHER_APPS')
      && ui.includes('data.permissions') && ui.includes('perms.allowUseBm')
      && ui.includes('perms.localDebugOtherApps'));
  check('开发环境 UI 展示全盘权限并提供系统设置引导与自动刷新',
    ui.includes('ACCESS_USER_FULL_DISK') && ui.includes('perms.fullDisk')
      && ui.includes('/dshm-pc-env/request-permission') && ui.includes('去开启全盘文件权限')
      && ui.includes('awaitingGrant'));
  check('PC 全盘权限引导端点写 permission.request 且仅支持 fullDisk',
    main.includes("path: '/dshm-pc-env/request-permission'")
      && main.includes("permission.request")
      && main.includes("permission !== 'fullDisk'"));
  check('PC 环境刷新同时重跑 shellEnv / wrappers / toolchain',
    main.includes('PC_SHELL_ENV_STATUS = pcShellEnv.refreshPcShellEnv({')
      && main.includes('PC_DEVECO_WRAPPERS_STATUS = await pcDevecoEnv.probeAndRecordPcDevecoWrappers({')
      && main.includes('const toolchain = await pcToolchain.probePcToolchain({'));
  const launcher = readFileSync(join(ROOT, 'entry/src/main/ets/system/CuaLauncher.ets'), 'utf8');
  const service = readFileSync(join(ROOT, 'entry/src/main/ets/computercontrol/ComputerControlService.ets'), 'utf8');
  check('ArkTS 主进程探针写入 bm / aa / 全盘权限与权限状态',
    launcher.includes("ohos.permission.ALLOW_USE_BM")
      && launcher.includes("ohos.permission.LOCAL_DEBUG_OTHER_APPS")
      && launcher.includes("ohos.permission.ACCESS_USER_FULL_DISK")
      && launcher.includes('allowUseBm:') && launcher.includes('localDebugOtherApps:')
      && launcher.includes('fullDisk:') && launcher.includes('devPermission:')
      && launcher.includes('fullDiskPermission:'));
  check('CuaLauncher / CUA 服务均可打开全盘权限设置页（避免争抢 permission.request）',
    launcher.includes('openPermissionOnSetting(ctx, ACCESS_USER_FULL_DISK_PERMISSION)')
      && launcher.includes("requested === 'fullDisk'")
      && service.includes('openPermissionOnSetting(context, ACCESS_USER_FULL_DISK_PERMISSION)')
      && service.includes("requested === 'fullDisk'"));
  check('ArkTS CUA 服务探针同步读取 bm / aa 状态但不参与 CUA 门禁',
    service.includes("ohos.permission.ALLOW_USE_BM")
      && service.includes("ohos.permission.LOCAL_DEBUG_OTHER_APPS")
      && /allPermissionsGranted\(permissions: ControlPermissions\): boolean \{\s*return permissions\.controlDevice && permissions\.screenCapture;/.test(service));
}

console.log(`RESULT: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
