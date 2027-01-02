#!/usr/bin/env node
/**
 * 临时构建 com.dshm.dshmbeta beta 测试包。
 *
 * 纪律：
 *   1. 只在构建期间临时替换包名/Profile，结束后在 finally 中逐字恢复；
 *   2. 不接触正式 App ID、正式签名物料或设备数据；
 *   3. 口径与 AGC 完全一致：**三个交付面** —— `entry`(2in1)、`tablet`(tablet)、`phone`(phone)，
 *      共享 `hostruntime`；默认一次 `assembleApp` 产出三端合一 .app，并另备 2in1 / tablet / phone
 *      三个单入口安装目录供 hdc 侧载（本地安装器拒收 .app）；
 *   4. debug 侧载保持正式权限面，不删任何权限。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEVECO_ROOT_MARKER, DEVECO_ROOT_MARKER_CLT, devecoPath, resolveDevecoRoot } from './lib/deveco-home.mjs';
import { assertPermissions, permissions } from './lib/permission-surface.mjs';
import { checkBetaPermissionOptions } from './lib/beta-permission-options.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { hardRemove, prepareBuildCache, withBuildExclusions } from './lib/build-cache.mjs';
import { runTool } from './lib/deveco-exec.mjs';
import { buildCommand, toolEnv } from './lib/deveco-components.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CORE_VERSION = JSON.parse(
  readFileSync(join(ROOT, 'hostcore', 'core-recipe.json'), 'utf8')).coreVersion;
const APP_SCOPE_TEXT = readFileSync(join(ROOT, 'AppScope', 'app.json5'), 'utf8');
const APP_VERSION = /"versionName"\s*:\s*"([^"]+)"/.exec(APP_SCOPE_TEXT)?.[1] ?? '';
const APP_VERSION_CODE = /"versionCode"\s*:\s*(\d+)/.exec(APP_SCOPE_TEXT)?.[1] ?? '';
if (APP_VERSION.length === 0 || APP_VERSION_CODE.length === 0) {
  throw new Error('无法从 AppScope/app.json5 读取版本号');
}
const PROD_BUNDLE = 'com.dshm.dshclient';
const BETA_BUNDLE = 'com.dshm.dshmbeta';
const BETA_APP_ID = '6918745051729970584';
/** AGC 当前 DSHM Beta 应用 ID（com.dshm.dshmbeta，项目 101653523864823442）；Push client_id 用这个。 */
const BETA_PUSH_CLIENT_ID = '6917619917870725140';
const PROD_APP_ID = '6917614360926110054';
/*
 * 品牌显示名（与 AppScope/entry/phone 的 string.json 同源）。
 * 正式名统一为「DSHM」，中英文一致；Beta 只替换当前正式名，不再为旧品牌保留
 * 额外映射——旧名一旦混进来，会让出包断言与实际资源对不上。
 * 包名仍由上面的 PROD_BUNDLE/BETA_BUNDLE 处理，互不相干。
 */
const PROD_LABEL = 'DSHM';
const BETA_LABEL = 'DSHM beta';
/*
 * 2026-12-01：beta 改用 DevEco 自动签名生成的**新 debug Profile**（dshmbeta，5 条 ACL，
 * 含 JIT）。该 Profile 绑定 6 台测试机 UDID、有效至 2027-12-01，已收进仓库
 * `.certs/beta-20261201/` 作为稳定路径。它用的是**新钥匙对**（新 .cer/.p12，密码由
 * DevEco 加密写进 build-profile），因此 beta 不再用旧 signing/debug 重签，直接沿用
 * hvigor（build-profile signingConfig）签名。
 */
function configuredBetaProfile() {
  try {
    const text = readFileSync(join(ROOT, 'build-profile.json5'), 'utf8');
    const match = /"name"\s*:\s*"debug"[\s\S]{0,1200}?"profile"\s*:\s*"([^"]+)"/.exec(text);
    if (match) {
      const value = match[1];
      return value.startsWith('/') ? value : join(ROOT, value.replace(/^\.\//, ''));
    }
  } catch { /* fall back below */ }
  return join(ROOT, '.certs/beta-20261207/beta-float-20261207.p7b');
}
const BETA_PROFILE = configuredBetaProfile();
/* 本机实际使用的 signingConfig Profile（beta 构建里按 signingConfig 覆盖）。 */
let betaExpectedProfile = BETA_PROFILE;
/*
 * 【beta 签名必须整套用 signing/debug（2026-11-26）】
 * BETA_PROFILE 里的 development-certificate 指纹是 signing/debug 的 debugKey 证书
 * （SHA-256 D9:A6:…:E6），而 build-profile 默认的 `.certs/debug-local/xiaobai` 是
 * **另一对密钥**（subject 同为王志豪，但指纹 8A:76:…:F8）。混用会被设备判
 * `9568322 signature verification failed due to not trusted app source`——
 * 也就是"包能编出来但装不上"。所以构建期把 p12/cer/alias/密码一并换成
 * signing/debug 那一套（密码从 signing/debug-p12-password.txt 读，不写进源码）。
 */
const BETA_SIGN_P12 = './signing/debug/default_desktop.ohos.arm64_H6ERYybQIgIZaVstkvwvtC9vr-nLxAUfZBhCBJKkRhw=.p12';
const BETA_SIGN_CER = './signing/debug/default_desktop.ohos.arm64_H6ERYybQIgIZaVstkvwvtC9vr-nLxAUfZBhCBJKkRhw=.cer';
const BETA_SIGN_ALIAS = 'debugKey';
const BETA_SIGN_PASSWORD_FILE = join(ROOT, 'signing/debug-p12-password.txt');

/** 读取 signing/debug P12 的明文密码（仅构建期注入 build-profile，finally 逐字恢复）。 */
function betaSigningPassword() {
  let text;
  try {
    text = readFileSync(BETA_SIGN_PASSWORD_FILE, 'utf8');
  } catch (e) {
    throw new Error(`找不到 ${BETA_SIGN_PASSWORD_FILE}（beta 构建需要 signing/debug 的 P12 密码）`);
  }
  const match = /^passwd=(.+)$/m.exec(text);
  if (!match || match[1].trim().length === 0) {
    throw new Error(`${BETA_SIGN_PASSWORD_FILE} 缺少 passwd= 行`);
  }
  return match[1].trim();
}

/*
 * beta 侧载件的最终签名（2026-11-26）。
 *
 * 【为什么不在 build-profile 里换】hvigor 只接受 ≥32 字符的 DevEco 加密口令，
 * signing/debug 的明文口令（11 字符）会被 `00303116` 直接拒；而把 p12 换成
 * signing/debug 却仍用 `.certs/debug-local/xiaobai` 的加密口令又解不开。
 *
 * 【为什么不重新生成加密口令】DevEco 的 material 加密组件可以做到，但要复刻
 * 它的 PBKDF2/AES-GCM 流程，风险大于收益。侧载只需要 HAP + HSP，重签是确定性的：
 *   · hvigor 照常出包（xiaobai 签名，能过编译期的身份/权限断言）；
 *   · 拷贝到侧载目录后，用 hap-sign-tool + signing/debug 的 p12/cer/p7b 重签；
 *   · `.app` 保持 hvigor 签名（AGC/DevEco 用），侧载目录里的那份才是本机可装的。
 *
 * 【为什么必须重签】BETA_PROFILE 的 development-certificate 指纹是 debugKey
 * （D9:A6:…），与 xiaobai（8A:76:…）不同；混用会在设备侧报
 * `9568322 signature verification failed due to not trusted app source`。
 */
const BETA_COMPATIBLE_VERSION = '60100023'; // = build-profile compatibleSdkVersion 6.1.0(23)

function resignArtifact(file) {
  const tool = join(devecoRoot, 'sdk/default/openharmony/toolchains/lib/hap-sign-tool');
  if (!existsSync(tool)) {
    throw new Error(`找不到 hap-sign-tool：${tool}`);
  }
  const password = betaSigningPassword();
  const temp = file + '.resign';
  run(tool, [
    'sign-app', '-mode', 'localSign',
    '-keyAlias', BETA_SIGN_ALIAS,
    '-signAlg', 'SHA256withECDSA',
    '-appCertFile', BETA_SIGN_CER,
    '-profileFile', BETA_PROFILE,
    '-inFile', file,
    '-outFile', temp,
    '-keystoreFile', BETA_SIGN_P12,
    '-keystorePwd', password,
    '-keyPwd', password,
    '-profileSigned', '1',
    '-compatibleVersion', BETA_COMPATIBLE_VERSION,
  ]);
  renameSync(temp, file);
}
/*
 * beta debug Profile **必须**覆盖的 ACL（多于此列表的 ACL 允许存在：Profile 可以
 * 为后续能力预留）。JIT 是必需项。
 */
const BETA_ACLS = [
  'ohos.permission.ACCESS_USER_FULL_DISK',
  'ohos.permission.ALLOW_EXTERNAL_NATIVE_CODE',
  'ohos.permission.CUSTOM_SANDBOX',
  'ohos.permission.READ_WRITE_DESKTOP_DIRECTORY',
  'ohos.permission.READ_PASTEBOARD',
  'ohos.permission.USE_FLOAT_BALL',
  'ohos.permission.CONTROL_DEVICE',
  /* 2026-12-22：PC/2in1 本地应用调测（bm / aa），与 release Profile DSHM1222 对齐。 */
  'ohos.permission.ALLOW_USE_BM',
  'ohos.permission.LOCAL_DEBUG_OTHER_APPS',
  /* 2026-12-30：beta 测试用全局浮窗（TYPE_FLOAT，tablet）与系统闪控窗（floatView，phone）承载桌宠；正式包不声明。 */
  'ohos.permission.SYSTEM_FLOAT_WINDOW',
  'ohos.permission.FLOAT_VIEW',
];
const BETA_ACL_JIT = 'ohos.permission.kernel.ALLOW_WRITABLE_CODE_MEMORY';
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const argOf = (name, fallback = '') => {
  const index = argv.indexOf(name);
  return index >= 0 ? (argv[index + 1] ?? fallback) : fallback;
};
const SIDELOAD_ONLY = flag('--sideload-only');
const SKIP_CLEAN = flag('--skip-clean');
const CORE_ARCHIVE_OVERRIDE = argOf('--core-archive');
/* 【2026-11-08 两口径】Beta 与 AGC 看齐：不再有独立 pc 壳，也不再按端分 product。
   固定单 product（entry 2in1 / tablet tablet / phone phone / hostruntime 共享），一次出三端合一包。
   旧命令里的 `--combined-app` 仍接受（等价于默认行为）；`--pc-only` 明确拒绝。 */
if (flag('--pc-only')) {
  throw new Error('--pc-only 已废弃：2in1 由 entry 承载（entry=deviceTypes 2in1），请直接构建默认三端包');
}
const COMBINED_APP = true;
checkBetaPermissionOptions(argv, process.env);
const BUILD_IDENTITY = ['beta', BETA_BUNDLE, CORE_VERSION, 'fulldisk=1', 'jit=1'].join('|');
const FORCE_CLEAN = flag('--clean');

/**
 * Beta 专用：只在构建期临时注入桌宠测试权限。
 *   · tablet：SYSTEM_FLOAT_WINDOW（TYPE_FLOAT 全局浮窗，沿用上一轮思路）；
 *   · phone ：FLOAT_VIEW（API 26 系统闪控窗 floatView，FLOAT_VIEW 为 user_grant）；
 * 正式源码的 module.json5 仍保持生产权限面（permission-surface 断言）；finally 逐字恢复。
 */
const BETA_TABLET_FLOAT_PERMISSION = 'ohos.permission.SYSTEM_FLOAT_WINDOW';
const BETA_PHONE_FLOAT_VIEW_PERMISSION = 'ohos.permission.FLOAT_VIEW';
const BETA_PET_TEST_PERMISSION = new Map([
  ['tablet', BETA_TABLET_FLOAT_PERMISSION],
  ['phone', BETA_PHONE_FLOAT_VIEW_PERMISSION],
]);
function injectBetaFloatPermission(text, permission) {
  if (text.includes(permission)) return text;
  const marker = '      {\n        "name": "ohos.permission.USE_FLOAT_BALL",';
  if (!text.includes(marker)) {
    throw new Error(`未找到 USE_FLOAT_BALL 权限块，无法注入 beta ${permission}`);
  }
  const block = '      {\n'
    + `        "name": "${permission}",\n`
    + '        "reason": "$string:perm_float_ball_reason",\n'
    + '        "usedScene": {\n'
    + '          "abilities": [\n'
    + '            "EntryAbility"\n'
    + '          ],\n'
    + '          "when": "always"\n'
    + '        }\n'
    + '      },\n';
  return text.replace(marker, block + marker);
}

/**
 * beta 产物权限校验：tablet 必须带 SYSTEM_FLOAT_WINDOW、phone 必须带 FLOAT_VIEW，
 * 其余权限仍与生产 permission-surface 精确一致；entry/hostruntime 不变。
 */
function assertBetaBuildPermissions(name, module) {
  const required = BETA_PET_TEST_PERMISSION.get(name);
  if (required === undefined) {
    assertPermissions(name, module);
    return;
  }
  const requests = module.requestPermissions ?? [];
  if (!requests.some((item) => item?.name === required)) {
    throw new Error(`beta ${name} 缺少测试权限 ${required}`);
  }
  const filtered = requests.filter((item) => item?.name !== required);
  assertPermissions(name, { ...module, requestPermissions: filtered });
}

const TEXT_EDITS = [
  'AppScope/app.json5',
  'AppScope/resources/base/element/string.json',
  'build-profile.json5',
  'phone/src/main/resources/base/profile/agent_config.json',
  'phone/src/main/resources/base/profile/shortcuts_config.json',
  'phone/src/main/module.json5',
  'phone/src/main/resources/base/element/string.json',
  'phone/src/main/resources/en_US/element/string.json',
  'entry/src/main/ets/entryability/EntryAbility.ets',
  'entry/src/main/resources/base/profile/shortcuts_config.json',
  'entry/src/main/resources/base/element/string.json',
  'entry/src/main/resources/en_US/element/string.json',
  'hostruntime/src/main/ets/runtime/NodeRuntime.ets',
  'hostcore/app/dshm-installer.js',
  'entry/src/main/module.json5',
  'hostruntime/src/main/module.json5',
  /*
   * 【2026-12-01 补漏】三端拆分后 beta 会构建 tablet 模块，而 injectJitPermission()
   * 与包名替换都会写到 tablet 的文件里。这些文件此前**不在备份清单**中 ⇒ finally
   * 不会恢复，等同"每构建一次就把 tablet 源码改脏一次"（与 NodeRuntime 那次事故同类）。
   */
  'tablet/src/main/module.json5',
  'tablet/src/main/ets/entryability/EntryAbility.ets',
  'tablet/src/main/resources/base/profile/agent_config.json',
  'tablet/src/main/resources/base/profile/shortcuts_config.json',
  'tablet/src/main/resources/base/element/string.json',
  'tablet/src/main/resources/en_US/element/string.json',
];

/*
 * 【2026-12-01 加固：备份落盘，进程被杀也能恢复】
 *
 * 原来 originals 只是**内存** Map：构建期间如果被 Ctrl-C / 被上层工具中止，
 * finally 不执行 ⇒ TEXT_EDITS 里那些"改成 beta 包名"的正文就永久留在源码里。
 * 真机事故：`PROD_BUNDLE_NAME` 被改成 com.dshm.dshmbeta，正式包的端口隔离判据
 * 随之失效，而 `check-host-port-isolation` 只会报"正式包 bundle 常量存在"失败，
 * 极难联想到是上一次 beta 构建留下的。
 *
 * 现在：备份同时写到 dist/backups/beta-textedit-live/（保留相对路径），
 * 并且**每次启动先自愈**——发现该目录就说明上次没走完 finally，先逐字恢复再继续。
 */
const LIVE_BACKUP = join(ROOT, 'dist/backups/beta-textedit-live');
const backupMeta = new Map();

function selfHealFromInterruptedRun() {
  if (!existsSync(LIVE_BACKUP)) return 0;
  let meta = null;
  try { meta = JSON.parse(readFileSync(join(LIVE_BACKUP, '_meta.json'), 'utf8')); } catch (e) { meta = null; }
  let restored = 0;
  let skipped = 0;
  for (const rel of TEXT_EDITS) {
    const saved = join(LIVE_BACKUP, rel);
    if (!existsSync(saved)) continue;
    const target = join(ROOT, rel);
    const savedBytes = readFileSync(saved);
    const curBytes = existsSync(target) ? readFileSync(target) : null;
    if (curBytes !== null && curBytes.equals(savedBytes)) continue;
    if (meta && meta[rel]) {
      const curSha = curBytes === null ? '' : createHash('sha256').update(curBytes).digest('hex');
      const betaSha = String(meta[rel].beta || '');
      const origSha = String(meta[rel].orig || '');
      if (curSha !== betaSha && curSha !== origSha) {
        console.warn(`⚠ 自愈跳过 ${rel}：文件在中断后已被人工修改（既不是正式态也不是 beta 态）`);
        skipped += 1;
        continue;
      }
    }
    writeFileSync(target, savedBytes);
    restored += 1;
  }
  console.warn(`⚠ 检测到上次 beta 构建被中断，已从 ${LIVE_BACKUP} 逐字恢复 ${restored} 个文件`
    + (skipped > 0 ? `（跳过 ${skipped} 个被人工修改的文件）` : ''));
  /*
   * 清理失败**不能**中断构建：本机有 safe-delete 钩子，递归 rm 可能被拦下并抛错。
   * 残留目录是幂等的（内容就是正式态），下次启动再自愈一次即可，无副作用。
   */
  try {
    hardRemove(LIVE_BACKUP);
  } catch (e) {
    console.warn(`⚠ 清理 ${LIVE_BACKUP} 失败（不影响构建，下次会再自愈）：${String(e).slice(0, 100)}`);
  }
  return restored;
}

const originals = new Map();

/*
 * 【本机兼容：没有 devecocli 时退回 CLT 自带的 hvigorw】
 *
 * 2026-12-02 现场：本机只装了 hmos-clt_1.0.0（hvigor/sdk/ohpm/node），没有
 * `devecocli`。spawnSync 找不到命令时 `status === null`，旧写法只报
 * 「失败（exit=null）」，看不出是"命令不存在"还是"构建报错"。
 * 这里给出两条明确路径，并在两条路径都不可用时直接说清楚，不产生半成品。
 */
/*
 * 【2026-12-13 M3】构建入口改走 lib/deveco-exec 的统一解析：不再 spawnSync('devecocli')
 * 探 PATH（非登录 shell 里那一步恒失败，失败原因只是 exit=null，看不出根因）。
 * 两条路径不变：devecocli 优先，CLT 自带 hvigorw 兜底。
 */
function resolveBuildCommand() {
  const cliArgs = ['build', '--product', 'default', '--build-mode', 'debug'];
  if (buildCommand('devecocli', cliArgs) !== null) {
    return { tool: 'devecocli', args: cliArgs, label: 'devecocli' };
  }
  /* assembleApp 是**工程级**任务：`--mode module` 会报 00306054（任务不存在）。 */
  const hvigorArgs = ['--mode', 'project', '-p', 'product=default', '-p', 'buildMode=debug', 'assembleApp'];
  if (buildCommand('hvigor', hvigorArgs) !== null) {
    return { tool: 'hvigor', args: hvigorArgs, label: 'hvigorw(CLT)' };
  }
  throw new Error('找不到构建入口：既没有 devecocli，也没有 CLT 的 hvigor/bin/hvigorw');
}
if (!existsSync(BETA_PROFILE)) throw new Error(`找不到 beta debug Profile：${BETA_PROFILE}`);
const devecoRoot = resolveDevecoRoot();
const json5 = createRequire(import.meta.url)(
  join(devecoRoot, 'hvigor', 'hvigor-ohos-plugin', 'node_modules', 'json5'));

function run(command, args, env = process.env) {
  const r = spawnSync(command, args, { cwd: ROOT, env, stdio: 'inherit' });
  /* spawnSync 找不到可执行文件时 status=null 且带 error；分开报，别都写成"失败" */
  if (r.error) throw new Error(`${command} 无法执行：${r.error.message}`);
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')} 失败（exit=${r.status}）`);
}

function zipText(file, member) {
  const r = spawnSync('unzip', ['-p', file, member], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`读取 ${file}:${member} 失败`);
  return r.stdout;
}

function zipBytes(file, member) {
  const r = spawnSync('unzip', ['-p', file, member], {
    cwd: ROOT,
    maxBuffer: 192 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) throw new Error(`读取 ${file}:${member} 失败`);
  return r.stdout;
}

function assertDeviceControlCoreArchive(archivePath) {
  const root = `dsh-core-${CORE_VERSION}`;
  const profile = zipText(archivePath, `${root}/profiles/ondevice/cordis.patch.yml`);
  if (!/^- insert:\r?\n[ \t]+- id: dshm-remote-pc-entry\r?\n[ \t]+name: '@deepseek-ai\/dshm-remote-pc-entry'\s*$/m.test(profile)
      || /^- id: dshm-remote-pc-entry\r?\n[ \t]+disabled: true\s*$/m.test(profile)) {
    throw new Error('beta HSP 核心 profile 未启用设备操控入口');
  }
  const clientPath = `${root}/node_modules/@deepseek-ai/dshm-remote-pc-entry/lib/client.js`;
  const client = zipBytes(archivePath, clientPath);
  if (!client.equals(readFileSync(join(ROOT, 'hostcore/plugins/dshm-remote-pc-entry/lib/client.js')))) {
    throw new Error('beta HSP 核心中的设备操控客户端与源码不一致');
  }
}

function assertPhoneDeviceControl(phoneHap, hsp) {
  const abc = zipBytes(phoneHap, 'ets/modules.abc');
  if (!abc.includes(Buffer.from('deviceControlDiscover')) || !abc.includes(Buffer.from('startDeviceDiscover'))) {
    throw new Error('phone HAP 缺少设备端点发现桥');
  }
  const archiveName = `dsh-core-${CORE_VERSION}-openharmony-arm64.zip`;
  const archive = zipBytes(hsp, `resources/resfile/${archiveName}`);
  const scratch = mkdtempSync(join(tmpdir(), 'dshm-beta-device-control-'));
  try {
    const archivePath = join(scratch, archiveName);
    writeFileSync(archivePath, archive);
    assertDeviceControlCoreArchive(archivePath);
  } finally {
    hardRemove(scratch);
  }
}

const CORE_ARCHIVE_NAME = `dsh-core-${CORE_VERSION}-openharmony-arm64.zip`;
const CORE_ARCHIVE_TARGET = join(ROOT, 'hostruntime/src/main/resources/resfile', CORE_ARCHIVE_NAME);
const LIVE_CORE_BACKUP = join(ROOT, 'dist/backups/beta-core-archive-live');
let coreArchiveOverrideStaged = false;

function selfHealCoreArchiveOverride() {
  const backup = join(LIVE_CORE_BACKUP, CORE_ARCHIVE_NAME);
  if (!existsSync(backup)) return;
  copyFileSync(backup, CORE_ARCHIVE_TARGET);
  if (!readFileSync(CORE_ARCHIVE_TARGET).equals(readFileSync(backup))) {
    throw new Error(`beta 构建中断后核心容器恢复校验失败：${backup}`);
  }
  console.warn(`⚠ 检测到上次 beta 构建中断，已恢复 ${CORE_ARCHIVE_TARGET}`);
  hardRemove(LIVE_CORE_BACKUP);
}

function stageCoreArchiveOverride() {
  if (CORE_ARCHIVE_OVERRIDE.length === 0) return;
  const source = resolve(ROOT, CORE_ARCHIVE_OVERRIDE);
  if (basename(source) !== CORE_ARCHIVE_NAME || !existsSync(source)) {
    throw new Error(`--core-archive 必须指向现存的 ${CORE_ARCHIVE_NAME}`);
  }
  assertDeviceControlCoreArchive(source);
  mkdirSync(LIVE_CORE_BACKUP, { recursive: true });
  copyFileSync(CORE_ARCHIVE_TARGET, join(LIVE_CORE_BACKUP, CORE_ARCHIVE_NAME));
  coreArchiveOverrideStaged = true;
  copyFileSync(source, CORE_ARCHIVE_TARGET);
}

function restoreCoreArchiveOverride() {
  if (!coreArchiveOverrideStaged) return;
  const backup = join(LIVE_CORE_BACKUP, CORE_ARCHIVE_NAME);
  try {
    copyFileSync(backup, CORE_ARCHIVE_TARGET);
    if (!readFileSync(CORE_ARCHIVE_TARGET).equals(readFileSync(backup))) {
      throw new Error('原核心容器回读校验不一致');
    }
    hardRemove(LIVE_CORE_BACKUP);
  } catch (error) {
    console.error(`⚠ beta 核心容器恢复失败；备份保留在 ${LIVE_CORE_BACKUP}：${String(error)}`);
    process.exitCode = 5;
  }
}

/**
 * 静态快捷方式的目标必须是当前 HAP 自己的模块。
 *
 * 2026-10-26 AGC 审核反馈：手机 HAP 的模块名已是 phone，快捷方式却仍指向
 * 旧模块 entry。系统能显示菜单，但点击时找不到目标模块，表现为完全无响应。
 * 本检查直接读**即将进入 beta APP 的已签 HAP**，防止源码配置正确而产物回退。
 */
function assertShortcutSurface(hap, expectedModule, forbidMeeting) {
  const member = 'resources/base/profile/shortcuts_config.json';
  const parsed = JSON.parse(zipText(hap, member));
  const shortcuts = parsed?.shortcuts;
  if (!Array.isArray(shortcuts) || shortcuts.length === 0) {
    throw new Error(`${hap}:${member} 没有 shortcuts`);
  }
  const newSession = shortcuts.find((s) => s?.shortcutId === 'id_new_session');
  if (!newSession || newSession.visible !== true) {
    throw new Error(`${expectedModule} beta 快捷方式缺少可见的 id_new_session`);
  }
  if (forbidMeeting && shortcuts.some((s) => s?.shortcutId === 'id_meeting')) {
    throw new Error('phone beta 快捷方式不得再声明 id_meeting');
  }
  for (const shortcut of shortcuts) {
    const wants = shortcut?.wants;
    if (!Array.isArray(wants) || wants.length === 0) {
      throw new Error(`${expectedModule} 快捷方式 ${shortcut?.shortcutId ?? '(无 id)'} 缺少 wants`);
    }
    for (const want of wants) {
      if (want?.bundleName !== BETA_BUNDLE
          || want?.moduleName !== expectedModule
          || want?.abilityName !== 'EntryAbility') {
        throw new Error(
          `${expectedModule} 快捷方式 ${shortcut?.shortcutId ?? '(无 id)'} 目标错误：`
          + `${JSON.stringify(want?.bundleName)}/${JSON.stringify(want?.moduleName)}/`
          + `${JSON.stringify(want?.abilityName)}，期望 ${BETA_BUNDLE}/${expectedModule}/EntryAbility`);
      }
      if (typeof want?.parameters?.dshAction !== 'string'
          || want.parameters.dshAction.length === 0) {
        throw new Error(`${expectedModule} 快捷方式 ${shortcut?.shortcutId ?? '(无 id)'} 缺少 dshAction`);
      }
    }
  }
}

function verifyBetaProfileAcls() {
  for (const name of Object.keys(permissions)) assertPermissions(name, json5.parse(read(`${name}/src/main/module.json5`)).module);
  const text = readFileSync(BETA_PROFILE, 'latin1');
  if (!text.includes(`"bundle-name":"${BETA_BUNDLE}"`)
      || !text.includes(`"app-identifier":"${BETA_APP_ID}"`)
      || !text.includes('"type":"debug"')) {
    throw new Error('beta debug Profile 的 bundle / App ID / type 不正确');
  }
  const block = text.match(/"allowed-acls":\[([\s\S]*?)\]/)?.[1] ?? '';
  const actual = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const actualSet = new Set(actual);
  /*
   * 【必需集，不是精确集】Profile 允许多批 ACL（为后续能力预留）；这里只要求
    * 必需项都在，包含 JIT。
   */
  const required = [...BETA_ACLS, BETA_ACL_JIT];
  const missing = required.filter((name) => !actualSet.has(name));
  if (missing.length > 0) {
    const message = `beta profile missing required ACLs: ${missing.join(', ')}`;
    throw new Error(message);
  }
}



function backup(rel) {
  const path = join(ROOT, rel);
  const bytes = readFileSync(path);
  originals.set(path, bytes);
  backupMeta.set(rel, createHash('sha256').update(bytes).digest('hex'));
  /* 同时落盘：进程被杀时靠它自愈（见 selfHealFromInterruptedRun）。 */
  const saved = join(LIVE_BACKUP, rel);
  mkdirSync(dirname(saved), { recursive: true });
  writeFileSync(saved, bytes);
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function write(rel, text) {
  writeFileSync(join(ROOT, rel), text);
}

function restoreAll() {
  for (const [path, bytes] of originals) writeFileSync(path, bytes);
  for (const [path, bytes] of originals) {
    if (!readFileSync(path).equals(bytes)) throw new Error(`正式文件逐字恢复失败：${path}`);
  }
  const place = spawnSync(process.execPath, [join(ROOT, 'tools/place-host-app.mjs')], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  if (place.status !== 0) {
    console.error('⚠ 正式 host app 资源恢复失败，请立即运行 node tools/place-host-app.mjs');
  }
  /*
   * 【2026-12-07 修复：只清理**本轮自己创建**的备份】
   *
   * 曾踩过：上一轮被中断 ⇒ LIVE_BACKUP 里是"上一轮的正式态"；本轮在备份循环之前就
   * 因门禁失败 ⇒ originals 为空 ⇒ 旧代码照样 hardRemove(LIVE_BACKUP)。结果备份被删、
   * 源码却仍是上一轮留下的 beta 改名态，等于"恢复数据被自己清掉"。
   * 现在：只有确实备份过（originals.size > 0，且已逐字恢复成功）才清理。
   */
  if (originals.size === 0) {
    return;
  }
  /* 逐字恢复成功 ⇒ 清掉落盘备份，避免下次启动误判为"上次被中断"。
     清理失败不影响结论（源码已逐字校验一致），只告警。 */
  try {
    hardRemove(LIVE_BACKUP);
  } catch (e) {
    console.warn(`⚠ 清理 ${LIVE_BACKUP} 失败（源码已恢复，不影响）：${String(e).slice(0, 100)}`);
  }
}

let signalRestoring = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    if (signalRestoring) return;
    signalRestoring = true;
    try {
      if (originals.size > 0) restoreAll();
    } catch (e) {
      console.error(`⚠ 收到 ${sig}，恢复正式文件失败：${e && e.message ? e.message : e}`);
    }
    process.exit(sig === 'SIGINT' ? 130 : sig === 'SIGHUP' ? 129 : 143);
  });
}

const defaultStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
const outDir = resolve(argOf(
  '--out',
  join(ROOT, 'dist/beta', `DSHM-beta-${APP_VERSION}-${APP_VERSION_CODE}-${defaultStamp}`),
));

try {
  if (existsSync(outDir)) throw new Error(`beta 输出目录已存在，拒绝覆盖：${outDir}`);
  selfHealCoreArchiveOverride();
  /*
   * 【2026-12-07 顺序修复】中断自愈**必须先于正式态门禁**。
   * 曾踩过：上一轮被中断留下 beta 改名态，而本函数原先排在 check-host-port-isolation
   * 之后 ⇒ 门禁必然判红、构建早退（同时触发 restoreAll 的老缺陷删掉备份）。
   */
  selfHealFromInterruptedRun();
  verifyBetaProfileAcls();
  run(process.execPath, [join(ROOT, 'tools/check-host-port-isolation.mjs')]);
  run(process.execPath, [join(ROOT, 'tools/build-node-cli.mjs')]);
  /* 随包 libnode 必须带 .codesign，否则 exec 域 dlopen 被拒（见 tools/sign-bundled-libs.mjs 头注）。 */
  run(process.execPath, [join(ROOT, 'tools/sign-bundled-libs.mjs')]);
  run(process.execPath, [join(ROOT, 'tools/place-ffmpeg.mjs')]);
  run(process.execPath, [join(ROOT, 'tools/place-uml-poc-assets.mjs')]);
  /* 【2026-12-02 增量复用】与 build-agc 同策略：build 目录是可复用缓存，不再每次全清
     （每轮 3.3G 往回收站堆会把磁盘塞满）。身份不变 → 零删除；身份变化 → 仅清编译输出；
     --clean → 全清；--skip-clean → 强制复用（旧参数兼容，现不再是死代码）。
     详见 tools/lib/build-cache.mjs。 */
  prepareBuildCache({
    root: ROOT, identity: BUILD_IDENTITY, forceClean: FORCE_CLEAN, skipClean: SKIP_CLEAN,
  });
  /* 源码已是正式态（selfHealFromInterruptedRun 已在门禁前完成），这里直接建本轮备份。 */
  for (const rel of TEXT_EDITS) backup(rel);

  for (const rel of TEXT_EDITS) {
    let text = read(rel);
    text = text.split(PROD_BUNDLE).join(BETA_BUNDLE);
    if (rel === 'build-profile.json5') {
      text = text.replaceAll(
        './.certs/multihap-20261024/DSHM-multihap-debug-pc-phone-20261024.p7b',
        './signing/debug/default_desktop.ohos.arm64_H6ERYybQIgIZaVstkvwvtC9vr-nLxAUfZBhCBJKkRhw=.p7b');
      // 注意：这里**只换 profile**，让 hvigor 正常出包；p7b 与 build-profile 默认的
      // `.certs/debug-local/xiaobai` 不是同一对密钥，直接装会被设备判 9568322。
      // 真正的可安装签名在拷贝到侧载目录后用 hap-sign-tool + signing/debug 重签
      // （见 resignArtifact()；hvigor 不允许 <32 字符的明文口令，不能在这里换 P12）。
    }
    if (rel.endsWith('/element/string.json')) {
      text = text.replaceAll(`"value": "${PROD_LABEL}"`, `"value": "${BETA_LABEL}"`);
    }
    if (rel === 'entry/src/main/module.json5' || rel === 'phone/src/main/module.json5'
        || rel === 'tablet/src/main/module.json5') {
      /* Account Kit / Push Kit client_id 必须与包对应的 AGC 应用一致，否则登录超时或 getToken 报 1000900010。 */
      text = text.replaceAll(PROD_APP_ID, BETA_PUSH_CLIENT_ID);
    }
    if (rel === 'tablet/src/main/module.json5') {
      text = injectBetaFloatPermission(text, BETA_TABLET_FLOAT_PERMISSION);
    }
    if (rel === 'phone/src/main/module.json5') {
      text = injectBetaFloatPermission(text, BETA_PHONE_FLOAT_VIEW_PERMISSION);
    }
    write(rel, text);
  }
  {
    const profile = json5.parse(read('build-profile.json5'));
    const base = profile.app.products[0];
    const moduleTarget = (name) => profile.modules.find((m) => m.name === name)?.targets?.[0];
    const entryTarget = moduleTarget('entry');     // entry = 2in1（PC）
    const tabletTarget = moduleTarget('tablet');   // tablet = 平板
    const phoneTarget = moduleTarget('phone');     // phone = 手机
    const hostTarget = moduleTarget('hostruntime'); // 共享 HSP：三设备面
    if (!entryTarget || !tabletTarget || !phoneTarget || !hostTarget) {
      throw new Error('build-profile 缺少 entry / tablet / phone / hostruntime 模块 target');
    }
    /* 单 product = AGC 的三端合一组合；不再有 pc product / pc 模块。
       历史 build-profile 若还残留 pc，这里直接剔除，保证 Beta 结构 == AGC。 */
    const combined = JSON.parse(JSON.stringify(base));
    combined.name = 'default';
    combined.signingConfig = (profile.app.signingConfigs ?? []).some((item) => item.name === 'debug') ? 'debug' : 'default';
    combined.bundleName = BETA_BUNDLE;
    profile.app.products = [combined];
    profile.modules = profile.modules.filter((module) => module.name !== 'pc');
    entryTarget.applyToProducts = ['default'];
    tabletTarget.applyToProducts = ['default'];
    phoneTarget.applyToProducts = ['default'];
    hostTarget.applyToProducts = ['default'];
    const usedSigning = (profile.app.signingConfigs ?? []).find((item) => item.name === combined.signingConfig);
    const usedProfile = usedSigning?.material?.profile ?? '';
    if (usedProfile.length > 0 && existsSync(usedProfile)) betaExpectedProfile = usedProfile;
    write('build-profile.json5', JSON.stringify(profile, null, 2) + '\n');
  }
  {
    const meta = {};
    for (const rel of TEXT_EDITS) {
      meta[rel] = {
        orig: backupMeta.get(rel) ?? '',
        beta: createHash('sha256').update(readFileSync(join(ROOT, rel))).digest('hex'),
      };
    }
    writeFileSync(join(LIVE_BACKUP, '_meta.json'), JSON.stringify(meta), 'utf8');
  }
  run(process.execPath, [join(ROOT, 'tools/place-host-app.mjs')]);
  stageCoreArchiveOverride();
  const stagedInstaller = read('hostruntime/src/main/resources/resfile/resources/app/dshm-installer.js');
  if (!stagedInstaller.includes(BETA_BUNDLE)) {
    throw new Error('beta 临时 Host 资源未写入 beta 包名');
  }
  const entry = resolveBuildCommand();
  console.log(`[build-beta] 构建入口：${entry.label}`);
  runTool(entry.tool, entry.args, {
    env: withBuildExclusions(toolEnv(devecoRoot, {
      DEVECO_HOME: devecoRoot,
      DEVECO_SDK_HOME: join(devecoRoot, 'sdk'),
      NODE_HOME: join(devecoRoot, 'node', 'bin'),
    }), ROOT),
  });
  /* 单 product 已同时包含 entry + phone + hostruntime ⇒ 不再有第二遍 product=phone 构建。 */

  const phoneVariant = 'default';
  const hapSrc = join(ROOT, `phone/build/${phoneVariant}/outputs/default/phone-default-signed.hap`);
  const entrySrc = join(ROOT, 'entry/build/default/outputs/default/entry-default-signed.hap');
  /* 【2026-11-27 三端拆分】tablet 独立 HAP（deviceTypes=tablet）
     【2026-12-01 修复】三端拆分后这个 HAP 一直是必需的（平板只能装它），
     但产物清单里漏了它、profile 又把 tablet 模块剔掉了 ⇒ beta 包根本没有平板壳。 */
  const tabletSrc = join(ROOT, 'tablet/build/default/outputs/default/tablet-default-signed.hap');
  const hspDefaultSrc = join(ROOT, 'hostruntime/build/default/outputs/default/hostruntime-default-signed.hsp');
  const requiredOutputs = [hapSrc, entrySrc, tabletSrc, hspDefaultSrc];
  for (const src of requiredOutputs) {
    if (!existsSync(src)) throw new Error(`缺少 beta 构建产物：${src}`);
  }
  for (const [name, path] of Object.entries({entry: entrySrc, tablet: tabletSrc, phone: hapSrc, hostruntime: hspDefaultSrc})) {
    const {app, module} = JSON.parse(zipText(path, 'module.json'));
    if (module?.name !== name || app?.bundleName !== BETA_BUNDLE || String(app.versionCode) !== APP_VERSION_CODE
        || app.buildMode !== 'debug' || app.debug !== true) throw new Error('Invalid beta module: ' + name);
    assertBetaBuildPermissions(name, module);
  }
  assertShortcutSurface(hapSrc, 'phone', true);
  assertShortcutSurface(entrySrc, 'entry', false);
  for (const [label, path] of [['entry', entrySrc], ['phone', hapSrc], ['tablet', tabletSrc]]) {
    const parsed = JSON.parse(zipText(path, 'module.json'));
    const metadata = Array.isArray(parsed?.module?.metadata) ? parsed.module.metadata : [];
    const clientId = metadata.find((item) => item && item.name === 'client_id');
    if (!clientId || clientId.value !== BETA_PUSH_CLIENT_ID) {
      throw new Error(`${label} beta HAP 的 Account Kit / Push Kit client_id 必须是 beta 应用标识 ${BETA_PUSH_CLIENT_ID}，实际 ${JSON.stringify(clientId)}`);
    }
  }
  for (const hap of [entrySrc, hapSrc]) {
    const resources = spawnSync('unzip', ['-p', hap, 'resources.index'], {
      cwd: ROOT,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (resources.status !== 0 || !resources.stdout.includes(Buffer.from(BETA_LABEL, 'utf8'))) {
      throw new Error(`beta HAP 未编译出可见名称 ${BETA_LABEL}：${hap}`);
    }
  }
  /* 单 product ⇒ 只产 default 一个 HSP（三设备面），与 AGC 一致。 */
  for (const hspSrc of [hspDefaultSrc]) {
    const hspInstaller = zipText(hspSrc, 'resources/resfile/resources/app/dshm-installer.js');
    if (!hspInstaller.includes(BETA_BUNDLE) || hspInstaller.includes(PROD_BUNDLE)) {
      throw new Error('beta HSP 的 Host 资源没有完全切到 beta 包名');
    }
  }
  assertPhoneDeviceControl(hapSrc, hspDefaultSrc);
  const appSources = [{
    dir: 'combined',
    path: join(ROOT, 'build/outputs/default/DSHM-deveco-workspace-default-signed.app'),
  }];
  for (const item of appSources) {
    if (!existsSync(item.path)) throw new Error(`缺少 beta debug APP：${item.path}`);
    const scratch = mkdtempSync(join(tmpdir(), 'dshm-beta-verify-'));
    try {
      const tool = join(devecoRoot, 'sdk/default/openharmony/toolchains/lib/hap-sign-tool');
      const profile = join(scratch, 'profile.p7b');
      const expectedProfile = readFileSync(betaExpectedProfile);
      for (const artifact of [item.path, ...requiredOutputs]) {
        run(tool, ['verify-app', '-inFile', artifact, '-outProfile', profile, '-outCertChain', join(scratch, 'chain.cer')]);
        if (!readFileSync(profile).equals(expectedProfile)) throw new Error('Unexpected signing profile: ' + artifact);
      }
      for (const name of Object.keys(permissions)) {
        const member = name + (name === 'hostruntime' ? '-default.hsp' : '-default.hap');
        run('unzip', ['-q', item.path, member, '-d', scratch]);
        assertBetaBuildPermissions(name, JSON.parse(zipText(join(scratch, member), 'module.json')).module);
      }
    } finally { hardRemove(scratch); }
    const appPack = JSON.parse(zipText(item.path, 'pack.info', 32 * 1024 * 1024));
    const summary = appPack.summary;
    const modules = summary?.modules ?? [];
    const entries = modules.filter((m) => m.distro?.moduleType === 'entry');
    const actualNames = entries.map((m) => m.distro?.moduleName).sort();
    /* 【2026-12-01】三端拆分后 APP 必须含 tablet（平板只能装 tablet HAP）。 */
    if (summary?.app?.bundleName !== BETA_BUNDLE
        || String(summary?.app?.version?.code) !== APP_VERSION_CODE
        || JSON.stringify(actualNames) !== JSON.stringify(['entry', 'phone', 'tablet'])) {
      throw new Error(`${item.dir} beta APP 结构不正确：`
        + `${JSON.stringify(actualNames)}，期望 ["entry","phone","tablet"]`);
    }
    /* 与 AGC 包同一份结构断言：entry=2in1、tablet=tablet、phone=phone、hostruntime 三设备面。 */
    const expectedTypes = new Map([
      ['entry', ['2in1']],
      ['tablet', ['tablet']],
      ['phone', ['phone']],
      ['hostruntime', ['phone', 'tablet', '2in1']],
    ]);
    for (const [name, types] of expectedTypes) {
      const module = modules.find((m) => m.distro?.moduleName === name);
      if (!module || JSON.stringify(module.deviceType) !== JSON.stringify(types)) {
        throw new Error(`beta APP 模块 ${name} 的 deviceType 不正确：${JSON.stringify(module?.deviceType)}`);
      }
    }
    if (modules.some((m) => m.distro?.moduleName === 'pc')) {
      throw new Error('beta APP 不应包含 pc 模块（2in1 由 entry 承载）');
    }
  }
  mkdirSync(outDir, { recursive: true });
  const appSrc = appSources[0].path;
  const appDst = join(outDir, `DSHM-beta-${APP_VERSION}-${APP_VERSION_CODE}-combined-debug.app`);
  copyFileSync(appSrc, appDst);
  const staged = [appDst];
  /*
   * 侧载目录：每个目录恰好一个 entry HAP + 一个共享 HSP（本地安装器拒收 .app）。
   * 2in1 / tablet / phone 三个目录各放各自独立 HAP —— 与 AGC 的
   * entry=[2in1]、tablet=[tablet]、phone=[phone] 完全一致；不再生成 pc 目录 / pc 模块。
   */
  const targets = [
    /* 2026-11-27 三端拆分：2in1 与 tablet 各自独立 HAP，不再共用 entry 那一份。 */
    { dir: '2in1', hap: entrySrc, hsp: hspDefaultSrc, name: `DSHM-${APP_VERSION}-beta-2in1-debug.hap` },
    /* 【2026-12-01 修复】这里原来错用 entrySrc（deviceTypes=2in1）⇒ 平板装的是 2in1 壳，
       既装不进平板、也永远拿不到 tablet 档的侧栏/终端形态。改用真正的 tablet HAP。 */
    { dir: 'tablet', hap: tabletSrc, hsp: hspDefaultSrc, name: `DSHM-${APP_VERSION}-beta-tablet-debug.hap` },
    { dir: 'phone', hap: hapSrc, hsp: hspDefaultSrc, name: `DSHM-${APP_VERSION}-beta-phone-debug.hap` },
  ];
  for (const target of targets) {
    mkdirSync(join(outDir, target.dir), { recursive: true });
    const hapDst = join(outDir, target.dir, target.name);
    const hspDst = join(outDir, target.dir, `DSHM-${APP_VERSION}-beta-hostruntime-debug.hsp`);
    copyFileSync(target.hap, hapDst);
    copyFileSync(target.hsp, hspDst);
    /* hvigor 用项目 signingConfig（DevEco 自动签名）出包，侧载目录直接复用。 */
    staged.push(hapDst, hspDst);
  }
  const sums = staged.map((file) => {
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    return `${hash}  ${file.slice(outDir.length + 1)}`;
  });
  writeFileSync(join(outDir, 'SHA256SUMS'), sums.join('\n') + '\n', 'utf8');
  /* 第17轮：把"本包与 AGC 的权限面差异"写在产物旁边（见 TEXT_EDITS 上方说明）。 */
  writeFileSync(join(outDir, 'PARITY.txt'), `# 本 beta 与 AGC 包的权限面对照（构建期实测，非估计）
entry ${permissions.entry.length} / tablet ${permissions.tablet.length} / phone ${permissions.phone.length} / hostruntime ${permissions.hostruntime.length}. Full disk: entry/2in1 only. JIT: entry and tablet only.
`, 'utf8');
  writeFileSync(join(outDir, 'README.txt'), `DSHM ${APP_VERSION} beta / ${APP_VERSION_CODE}

Bundle: ${BETA_BUNDLE}
AGC App ID: ${BETA_APP_ID}
Core: ${CORE_VERSION}
Signing: debug
Profile: 2068255084709442560
Install: exactly ONE device directory (one entry HAP + one shared HSP); never uninstall.

This build is structurally identical to the AGC package:
  entry-default.hap       deviceTypes: 2in1
  tablet-default.hap      deviceTypes: tablet
  phone-default.hap       deviceTypes: phone
  hostruntime-default.hsp deviceTypes: phone, tablet, 2in1

Side-load directories (local hdc / installer):
  2in1:   deviceTypes 2in1 的设备（PC / 2in1，按系统类型安装）（entry HAP）
  tablet: 平板（tablet HAP）
  phone:  手机（phone HAP）

双形态平板按当前形态选目录：PC 模式用 2in1/（entry HAP），平板模式用 tablet/（tablet HAP）。
本地安装一次只接收一个 entry HAP：不要把 combined .app 或整个 beta 目录交给
hdc / bm / DevEco / Hokit（多个 entry HAP 会报 9568287 install invalid number of entry hap）。

Label: ${BETA_LABEL}
Permissions: entry ${permissions.entry.length}, tablet ${permissions.tablet.length}, phone ${permissions.phone.length}, hostruntime ${permissions.hostruntime.length}. Full disk: entry/2in1 only.
The ffmpeg/ffprobe toolchain is inside the entry HAP, not the shared HSP.

Expected checks after cover-install:
  1. First launch installs ${CORE_VERSION}; a new turn has no
     "node-addon-system-linux-arm64/bin/musl/system.node" error.
  2. Existing beta sessions, workspaces and plugins remain visible.
  3. Install one plugin and confirm the install result is produced.
${CORE_ARCHIVE_OVERRIDE.length > 0 ? `
Phone device-control entry check:
  1. Cover-install the phone side-load package and open DSHM beta.
  2. Open the sidebar, select 「操控设备」, accept the one-session consent, then request local debug endpoint discovery.
  3. This package exposes endpoint discovery only; HDC system authorization and AI device actions are not implemented.
` : ''}

  node tools/update-device.mjs --skip-build --target <connect-key> \\
    --bundle ${BETA_BUNDLE} --module entry \\
    --hap 2in1/DSHM-${APP_VERSION}-beta-2in1-debug.hap \\
    --hsp 2in1/DSHM-${APP_VERSION}-beta-hostruntime-debug.hsp

  # deviceTypes 2in1 (PC / 2in1): use 2in1/ and --module entry
  # tablet: use tablet/ and --module tablet
  # phone:  use phone/ and --module phone
`, 'utf8');
  if (SIDELOAD_ONLY) {
    const zipName = `${basename(outDir)}.zip`;
    const zip = spawnSync('zip', ['-qr', zipName, basename(outDir)], {
      cwd: dirname(outDir),
      encoding: 'utf8',
    });
    if (zip.status !== 0) {
      throw new Error(`侧载 ZIP 打包失败：${zip.stderr || zip.stdout}`);
    }
    console.log(`ZIP: ${join(dirname(outDir), zipName)}`);
  }
  /*
   * 【2026-10-29 加：产物必须晚于源码（docs/282 §9-6 / 283 §5-4）】
   * 真机踩过：17:06:50 改的源码，被测的是 17:02:58 出的包 ⇒ 整轮验收结论作废。
   * 构建刚跑完，正常来说产物一定是最新的；这里只做**事后自证**并打印两侧 mtime，
   * 让人一眼看到"这个包对应哪份源码"。若发现产物比源码旧（例如产物目录被复用），
   * 直接判失败而不是让人带着错误结论去装机。
   */
  const SOURCE_FILES = [
    'entry/src/main/ets/pages/WebApp.ets',
    'phone/src/main/ets/pages/WebApp.ets',
    'hostruntime/src/main/cpp/dshhost.cc',
    'platform/src/main/ets/ui/ImmersiveMaterialKit.ets',
    'entry/src/main/ets/entryability/EntryAbility.ets',
    'tablet/src/main/ets/entryability/EntryAbility.ets',
  ];
  const appFile = readdirSync(outDir).filter((f) => f.endsWith('.app'))[0];
  if (appFile !== undefined) {
    const appMtime = statSync(join(outDir, appFile)).mtimeMs;
    for (const rel of SOURCE_FILES) {
      const p = join(ROOT, rel);
      if (!existsSync(p)) { continue; }
      const srcMtime = statSync(p).mtimeMs;
      if (srcMtime > appMtime) {
        console.error(`\n❌ 产物比源码旧：${rel}（${new Date(srcMtime).toISOString()}）`
          + ` > ${appFile}（${new Date(appMtime).toISOString()}）`);
        console.error('   本次包不含该文件的改动 —— 不要把它的结论当真机结论。');
        process.exitCode = 4;
      }
    }
    console.log(`   产物时间戳: ${new Date(appMtime).toISOString()}（已核对晚于 ${SOURCE_FILES.length} 个关键源码文件）`);
  }
  console.log(`\nBETA OK: ${outDir}`);
} finally {
  restoreAll();
  restoreCoreArchiveOverride();
}
