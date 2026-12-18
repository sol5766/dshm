#!/usr/bin/env node
/**
 * 未关闭 issue / 未合入 PR 的回归门禁（2026-12-18）。
 *
 * 覆盖本轮落地项：
 *   #16 延迟挂载对照开关与 config 覆盖合并；
 *   #18 核心服务缺失检测 + 自动停用最近启用的非内置用户行；
 *   #19 child_process.fork 改走随包 Node（主线程 + worker）；
 *   #38 平板「后台继续任务」开关与桥接；
 *   #46 工具链缺包时 place/fetch 失败、check-toolchain-sign 全 root 完整性；
 *   PR #26 superfast_js 在 entry/phone/tablet 的接线；
 *   PR #47 关于本项目 / Web 标题面接线与旧 TopBar 移除。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const problems = [];
const ok = (cond, label) => { if (!cond) problems.push(label); };
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/* #16 */
const extras = read('hostcore/plugins/dshm-boot-extras/lib/index.js');
ok(extras.includes('DSHM_DEFER_BUNDLES') && extras.includes('conf.autoDeferUserBundles === true'),
  '#16 boot-extras 未接通 DSHM_DEFER_BUNDLES=1 对照开关');
const deferred = read('hostcore/app/dshm-deferred-bundles.js');
ok(deferred.includes('readFrom(patchPath, false)') && deferred.includes('readFrom(userRowsPath, true)'),
  '#16 延迟清单未合并 profile patch 的 config 覆盖');

/* #18 */
const main = read('hostcore/app/main.js');
ok(main.includes('missingCoreServices') && main.includes("for (const serviceName of ['sessionController'])")
  && main.includes("fail(detail)"),
  '#18 runProfile 后缺少核心服务检测/失败路径');
const userRows = read('hostcore/app/dshm-user-rows.js');
ok(userRows.includes('核心服务缺失') && userRows.includes('dshm-auto-rescue.bak'),
  '#18 启动失败自愈缺少自动停用最近用户行');
{
  const dir = mkdtempSync(join(tmpdir(), 'dshm-open18-'));
  const prof = join(dir, 'profiles', 'ondevice');
  const home = join(dir, 'home');
  mkdirSync(prof, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(prof, '.dshm-plugin-rows.yml'),
    '- id: demo-plugin\n  disabled: false\n- id: other\n  disabled: true\n');
  writeFileSync(join(home, '.dshm-boot-failed'),
    '2026-12-18 stage=BOOT_50 reason=核心服务缺失：sessionController\n');
  const rows = require(join(ROOT, 'hostcore/app/dshm-user-rows.js'));
  rows.quarantineAfterBootFailure(prof, home, { diag: () => {} });
  const after = readFileSync(join(prof, '.dshm-plugin-rows.yml'), 'utf8');
  ok(after.includes('# [dshm-boot-rescue] disabled demo-plugin')
    && after.includes("- id: 'demo-plugin'\n  disabled: true"),
    '#18 自动救援未写入可恢复的停用块');
  ok(readFileSync(join(prof, '.dshm-plugin-rows.yml.dshm-auto-rescue.bak'), 'utf8').includes('disabled: false'),
    '#18 自动救援未保留原行备份');
  rmSync(dir, { recursive: true, force: true });
}

/* #19 / #9 / #7 */
ok(main.includes('cp.fork = function guardedFork') && main.includes('execPath fork 兜底')
  && main.includes('syncBuiltinESMExports()'), '#19 主线程 fork 兜底缺失');
const jitless = read('hostcore/app/jitless-env.cjs');
ok(jitless.includes('function installExecPathForkGuard')
  && jitless.includes('forkGuard: installExecPathForkGuard(log)'), '#19 worker fork 兜底缺失');
{
  const jitlessEnv = require(join(ROOT, 'hostcore/app/jitless-env.cjs'));
  ok(jitlessEnv.flatNativeName('system.node') === 'libsystem.so'
    && jitless.includes('native: installNativeRedirect'),
    '#7 system.node 原生重定向缺失');
}
const nodecli = read('hostruntime/src/main/cpp/nodecli.c');
ok(nodecli.includes('getenv("DSHM_NATIVE_LIBS")') && nodecli.includes('libnode.so.127')
  && nodecli.includes('（147/137/127）'), '#9/#19 nodecli 未读取 DSHM_NATIVE_LIBS / 127 回滚');
const provision = read('hostcore/app/node-runtime-provision.cjs');
ok(provision.includes("node-brew', 'bin'") && provision.includes('for VER in 147 137 127'),
  '#19 node-brew/bin/node 或动态 libnode 版本兜底缺失');
const coreTree = join(ROOT, 'dist/core/work/dsh-core-0.3.0-rc.4+dshm.41');
ok(String(read('tools/pack-core.mjs')).includes('addSystemAddonPackage'),
  '#9 node-addon-system 平台包补齐逻辑缺失');
if (readFileSync(join(ROOT, 'hostcore/app/main.js'), 'utf8').length > 0) {
  /* core tree 是生成物：存在时才检查，避免干净检出误红。 */
  try {
    const shim = JSON.parse(readFileSync(join(coreTree,
      'node_modules/@deepseek-ai/node-addon-system-linux-arm64/package.json'), 'utf8'));
    ok(shim.version === '0.1.2-dshm-shim', '#9 核心树内平台 shim 版本异常');
    const flock = readFileSync(join(coreTree,
      'node_modules/@deepseek-ai/node-addon-system/lib/flock.js'), 'utf8');
    ok(!flock.split('\n').some((line) => !line.trimStart().startsWith('*')
        && !line.trimStart().startsWith('//') && line.includes('process.report.getReport'))
      && /platformRaw\s*===\s*["']win32["']/.test(flock),
      '#9/#7 flock.js 未修补或仍调用 process.report');
  } catch { /* 生成物不在时跳过 */ }
}

/* #38 */
const tabletEntry = read('tablet/src/main/ets/entryability/EntryAbility.ets');
const tabletWeb = read('tablet/src/main/ets/pages/WebApp.ets');
ok(tabletEntry.includes("import { BackgroundTransfer } from 'platform';")
  && tabletEntry.includes('BackgroundTransfer.init();')
  && tabletEntry.includes('BackgroundTransfer.enabled()'), '#38 平板 EntryAbility 未接入后台继续任务开关');
ok(tabletWeb.includes("'platformBackgroundTransfer'") && tabletWeb.includes('private backgroundTransfer(action: string): string'),
  '#38 平板 WebApp 未注册后台继续任务桥');

/* #46 */
for (const [name, text] of [
  ['place', read('tools/place-toolchain.mjs')],
  ['fetch', read('tools/fetch-alpine-toolchain.mjs')],
]) {
  ok(text.includes('拒绝') || text.includes('不完整'), `#46 ${name}-toolchain 缺少缺包失败分支`);
}
{
  const dest = mkdtempSync(join(tmpdir(), 'dshm-toolchain-'));
  const req = {
    python: ['cpython-3.12.14-aarch64-musl.tar.gz'],
    git: ['git-2.47.3-r0.tar.gz'],
    tmux: ['tmux-alpine.tar.gz', 'libevent-alpine.tar.gz', 'libncursesw-alpine.tar.gz', 'ncurses-terminfo-base-alpine.tar.gz'],
    gh: ['github-cli-alpine.tar.gz', 'libssl3-alpine.tar.gz', 'libcrypto3-alpine.tar.gz'],
    bash: ['bash-alpine.tar.gz', 'readline-alpine.tar.gz', 'libncursesw-alpine.tar.gz', 'ncurses-terminfo-base-alpine.tar.gz', 'utmps-libs-alpine.tar.gz', 'skalibs-libs-alpine.tar.gz'],
    npm: ['npm-js.tar.gz'],
    pnpm: ['pnpm-js.tar.gz'],
  };
  const writeMarker = (sub) => {
    let sum = 0;
    for (const f of req[sub]) sum += 1;
    writeFileSync(join(dest, sub, 'dshm-signed.txt'), `dshm-signed-v1+${sum}\n`);
  };
  for (const [sub, files] of Object.entries(req)) {
    mkdirSync(join(dest, sub), { recursive: true });
    for (const f of files) writeFileSync(join(dest, sub, f), 'x');
    writeMarker(sub);
  }
  const run = () => spawnSync(process.execPath, [join(ROOT, 'tools/check-toolchain-sign.mjs')], {
    env: { ...process.env, DSHM_TOOLCHAIN_DEST: dest }, encoding: 'utf8',
  });
  ok(run().status === 0, '#46 工具链门禁对完整 fixture 应通过');
  rmSync(join(dest, 'tmux', 'libevent-alpine.tar.gz'));
  writeMarker('tmux');
  const missingRun = run();
  ok(missingRun.status === 1 && missingRun.stdout.includes('libevent-alpine.tar.gz'),
    '#46 缺 tmux 依赖时门禁必须判红');
  rmSync(dest, { recursive: true, force: true });
}

/* PR #26 */
for (const form of ['entry', 'phone', 'tablet']) {
  ok(read(`${form}/src/main/ets/common/ComputeView.ets`).includes('export struct ComputeView'),
    `PR #26 ${form} 缺少 ComputeView`);
  const web = read(`${form}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes("import { ComputeView } from '../common/ComputeView';") && web.includes('ComputeView()'),
    `PR #26 ${form} WebApp 未挂载 ComputeView`);
  const entry = read(`${form}/src/main/ets/entryability/EntryAbility.ets`);
  ok(entry.includes('RenderProcessMode.MULTIPLE'), `PR #26 ${form} 未切多渲染进程`);
}
const profile = read('hostcore/profile/ondevice/cordis.patch.yml');
ok(profile.includes("id: webcompute") && profile.includes("@deepseek-ai/dshm-webcompute"),
  'PR #26 profile 未登记 webcompute');
ok(read('hostcore/plugins/dshm-webcompute/package.json').includes('"@deepseek-ai/dsh-tools": "0.3.0-rc.4"'),
  'PR #26 webcompute peer 版本未对齐 rc.4');
ok(read('tools/pack-core.mjs').includes("{ name: '@deepseek-ai/dshm-webcompute', dir: 'dshm-webcompute' }"),
  'PR #26 pack-core 未登记 webcompute');

/* PR #47 */
ok(read('platform/src/main/ets/window/WebTitleSurface.ets').includes('WEB_TITLE_SURFACE_JS'),
  'PR #47 缺少 WebTitleSurface');
const accountMenu = read('dshcompat/src/main/ets/WebAccountMenu.ets');
ok(accountMenu.includes('addAbout') && accountMenu.includes('openProjectAbout'),
  'PR #47 账号菜单未接入关于本项目');
for (const form of ['entry', 'tablet']) {
  const web = read(`${form}/src/main/ets/pages/WebApp.ets`);
  ok(web.includes('WEB_TITLE_SURFACE_JS') && web.includes('bindSheet($$this.aboutOpen')
    && web.includes('openProjectAbout') && !web.includes('this.TopBar()'),
    `PR #47 ${form} WebApp 标题面/关于 Sheet/旧 TopBar 清理不完整`);
  ok(read(`${form}/src/main/ets/view/AboutPanel.ets`).includes('showLicenses'),
    `PR #47 ${form} AboutPanel 未切换到本页内关于结构`);
}

if (problems.length > 0) {
  console.error('check-open-issue-fixes FAILED:');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('check-open-issue-fixes: PASS');
