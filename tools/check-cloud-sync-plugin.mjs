#!/usr/bin/env node
/**
 * 门禁：云同步 UI 已迁入「鸿蒙特性设置」（不再占用设置分区），三端壳桥保持可用。
 *
 * 断言：
 *   · dshm-cloud-sync 插件仍可材料化出 apply/inject，但不再注册 settings.section；
 *   · dshm-remote-pc-entry 客户端注册「鸿蒙特性设置」主面板，内含云同步卡片：
 *     读取 cloudSyncState/cloudSyncAction，文案含「上传本机数据（全量更新）」「拉取并导入」，
 *     使用 accountLabel 显示账号，且不再出现禁用占位文案；
 *   · 三端壳 cloudSyncStateJson 走 encodeCloudState()、cloudSyncAction 走共用判定
 *     decideCloudAction()，attachSyncRoot 注入账户恢复与宿主回环地址（attachHostOrigin）。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLOUD_SRC = join(ROOT, 'hostcore', 'plugins', 'dshm-cloud-sync', 'src', 'client.src.js');
const CLOUD_LIB = join(ROOT, 'hostcore', 'plugins', 'dshm-cloud-sync', 'lib', 'client.js');
const PANEL = join(ROOT, 'hostcore', 'plugins', 'dshm-remote-pc-entry', 'lib', 'client.js');
const CLOUD_BACKUP = join(ROOT, 'platform', 'src', 'main', 'ets', 'system', 'CloudBackupSettings.ets');
const SHELLS = [
  'entry/src/main/ets/pages/WebApp.ets',
  'tablet/src/main/ets/pages/WebApp.ets',
  'phone/src/main/ets/pages/WebApp.ets',
];
const TEXT_DISABLED = '云同步功能开发中，后续开放';
const selfTest = process.argv.includes('--self-test');

/* 渲染期间也挂载兼容层，防止入口重新读取账号状态。 */
const requireHost = createRequire(import.meta.url);
const { createPluginCompat } = requireHost('../hostcore/app/dshm-plugin-compat.js');
function installCompat() {
  const build = () => createPluginCompat(globalThis.__DSHM_BRIDGES__, { shell: 'entry', onWarn: () => {} });
  globalThis.__DSHM_COMPAT__ = {
    version: 2,
    has: (name) => build().has(name),
    call: (name, ...args) => build().call(name, ...args),
    report: () => build().report(),
    expect: (name) => null,
  };
}

let passed = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { passed += 1; return true; }
  failures.push(name);
  console.log(`  FAIL  ${name}${detail ? `（${detail}）` : ''}`);
  return false;
}

function materialize(code, expectedId) {
  const captured = [];
  const noop = () => {};
  const ReactStub = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState: (init) => [typeof init === 'function' ? init() : init, noop],
    useEffect: noop,
    useRef: (init) => ({ current: init }),
  };
  const windowObj = { __ModuleLoader__: { load: (m) => captured.push(m) } };
  const documentObj = {
    createElement: () => ({ dataset: {}, appendChild: noop, textContent: '' }),
    head: { appendChild: noop },
    getElementById: () => null,
    querySelector: () => null,
    addEventListener: noop,
    removeEventListener: noop,
  };
  const savedBridge = globalThis.__DSHM_BRIDGES__;
  globalThis.__DSHM_BRIDGES__ = {};
  try {
    new Function('window', 'document', 'React', code)(windowObj, documentObj, ReactStub);
  } finally {
    globalThis.__DSHM_BRIDGES__ = savedBridge;
  }
  if (captured.length !== 1) throw new Error(`模块注册次数异常：${captured.length}`);
  const entry = captured[0];
  if (entry.id !== expectedId) throw new Error(`模块 id 不符：${entry.id}`);
  return entry.factory((id) => {
    if (id === 'react') return ReactStub;
    throw new Error('未预期的 require：' + id);
  });
}

function applyPlugin(mod, { withLayout = false } = {}) {
  const entries = [];
  const noop = () => {};
  const ctx = {
    effect: (fn) => { const off = fn(); return typeof off === 'function' ? off : noop; },
    layout: withLayout ? { selectPanel: noop } : undefined,
    slots: {
      inject: (name, fn) => fn(),
      register: (options, Component) => { entries.push({ ...options, Component }); return noop; },
    },
  };
  mod.apply(ctx);
  return entries;
}

function cloudPluginProblems(src) {
  const out = [];
  if (/ctx\.slots/.test(src)) out.push('云同步插件仍在使用 slots（应已迁出设置分区）');
  if (/name:\s*['"]settings\.section['"]/.test(src)) out.push('云同步插件仍注册 settings.section');
  return out;
}

function panelProblems(src) {
  const out = [];
  if (src.includes(TEXT_DISABLED)) out.push('源码仍含禁用占位文案');
  if (!src.includes('cloudSyncState') || !src.includes('cloudSyncAction')) out.push('未读取状态桥与动作桥');
  if (!src.includes('备份本机到云端') || !src.includes('从云端恢复')) out.push('缺少备份/恢复动作文案');
  if (!src.includes('开启云备份') || !src.includes('openCloudBackupSettings')) out.push('缺少直达系统云备份开关按钮或宿主桥');
  if (!src.includes('accountLabel')) out.push('未使用 accountLabel 显示账号');
  if (/subtitle:.*maskedUnionId|hint:.*maskedUnionId|desc:\s*'华为账号 '\s*\+\s*state\.maskedUnionId/.test(src)) out.push('退回使用脱敏 UnionID 展示');
  if (!src.includes('鸿蒙特性设置')) out.push('缺少鸿蒙特性设置主面板');
  return out;
}

function shellProblems(text, label) {
  const problems = [];
  const state = /private cloudSyncStateJson\(\): string \{([\s\S]*?)\n  \}/.exec(text);
  if (!state || !state[1].includes('encodeCloudState()') || state[1].includes(TEXT_DISABLED)) {
    problems.push(`${label} cloudSyncStateJson 未恢复 encodeCloudState()`);
  }
  const action = /private cloudSyncAction\([^\n]*\): string \{([\s\S]*?)\n  \}/.exec(text);
  if (!action || !action[1].includes('decideCloudAction(') || !action[1].includes('encodeCloudActionReply(')
    || action[1].includes(TEXT_DISABLED)) {
    problems.push(`${label} cloudSyncAction 未恢复共用判定`);
  }
  const attach = /private attachSyncRoot\(\): void \{([\s\S]*?)\n  \}/.exec(text);
  if (!attach || !attach[1].includes('SyncRoot.attach(') || !attach[1].includes('SyncEngine.attachAccount(')
    || !attach[1].includes('attachHostOrigin(')) {
    problems.push(`${label} attachSyncRoot 未注入账户恢复与宿主地址`);
  }
  return problems;
}

const cloudSrc = readFileSync(CLOUD_SRC, 'utf8');
const cloudLib = readFileSync(CLOUD_LIB, 'utf8');
const panelSrc = readFileSync(PANEL, 'utf8');

// 0) 系统云备份开关直达：云空间 → 云同步（DSHM 开关）页面跳转
{
  const backup = readFileSync(CLOUD_BACKUP, 'utf8');
  ok('云备份直达使用云空间 MainAbility + pushParams', backup.includes("bundleName: 'com.huawei.hmos.clouddrive'")
    && backup.includes("abilityName: 'MainAbility'") && backup.includes('pushParams'));
  ok('云备份直达保留系统账号页兜底', backup.includes('hms_account_home_settings'));
}

// 1) 云同步插件保留空壳，不再占设置分区
{
  const mod = materialize(cloudLib, '@deepseek-ai/dshm-cloud-sync');
  ok('云同步插件导出 apply', typeof mod.apply === 'function');
  ok('云同步插件 inject 非空', Array.isArray(mod.inject) && mod.inject.length > 0);
  ok('云同步插件 apply 不注册任何槽位', applyPlugin(mod).length === 0);
  for (const problem of cloudPluginProblems(cloudSrc)) ok(`插件源码:${problem}`, false);
  for (const problem of cloudPluginProblems(cloudLib)) ok(`插件产物:${problem}`, false);
}

// 2) 鸿蒙特性设置主面板承载云同步 UI
{
  const mod = materialize(panelSrc, '@deepseek-ai/dshm-remote-pc-entry');
  ok('面板插件导出 apply', typeof mod.apply === 'function');
  const entries = applyPlugin(mod, { withLayout: true });
  const main = entries.filter((e) => e.name === 'main' && e.key === 'dshm-floating-ball');
  ok('面板注册 dshm-floating-ball 主面板', main.length === 1, `命中 ${main.length}`);
  const sidebar = entries.filter((e) => e.name === 'sidebar.panellist' && e.id === 'dshm-floating-ball');
  ok('侧栏含鸿蒙特性设置入口', sidebar.length === 1 && sidebar[0].label() === '鸿蒙特性设置' && sidebar[0].order === 3);
  for (const problem of panelProblems(panelSrc)) ok(`面板:${problem}`, false);
}

// 3) 三端壳桥
for (const rel of SHELLS) {
  const label = rel.split('/')[0];
  const text = readFileSync(join(ROOT, rel), 'utf8');
  for (const problem of shellProblems(text, label)) ok(problem, false);
  ok(`${label} 云同步壳桥启用检查`, shellProblems(text, label).length === 0);
}

if (failures.length > 0) {
  console.error('\n❌ 云同步 UI 迁移门禁失败：' + failures.length + ' 处（通过 ' + passed + '）');
  process.exit(1);
}
console.log('✅ 通过：' + passed + ' 条判据（云同步已迁入鸿蒙特性设置，设置分区已移除，三端壳桥正常）');

if (selfTest) {
  let failed = 0;
  const cloudMutant = cloudSrc + "\nctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'dshm-cloud-sync' }, () => null));\n";
  const cloudRed = cloudPluginProblems(cloudMutant).length > 0;
  console.log((cloudRed ? '  ✓ 变异体判红：' : '  ✗ 变异体未判红：') + '云同步插件重新注册设置分区');
  if (!cloudRed) failed += 1;
  const panelMutant = panelSrc + '\nconst __disabled = "' + TEXT_DISABLED + '";\n';
  const panelRed = panelProblems(panelMutant).length > 0;
  console.log((panelRed ? '  ✓ 变异体判红：' : '  ✗ 变异体未判红：') + '面板恢复禁用占位文案');
  if (!panelRed) failed += 1;
  const shellText = readFileSync(join(ROOT, SHELLS[0]), 'utf8');
  for (const [name, mutated] of [
    ['恢复禁用状态', shellText.replace(/private cloudSyncStateJson\(\): string \{[\s\S]*?\n  \}/,
      `private cloudSyncStateJson(): string {\n    return '{"ready":false,"disabled":true,"message":"${TEXT_DISABLED}"}';\n  }`)],
    ['去掉宿主地址注入', shellText.replace(/SyncEngine\.attachHostOrigin\(hostOriginOf\(this\.launchUrl\)\);/g, '')],
  ]) {
    const red = shellProblems(mutated, 'entry').length > 0;
    console.log((red ? '  ✓ 变异体判红：' : '  ✗ 变异体未判红：') + name);
    if (!red) failed += 1;
  }
  if (failed > 0) {
    console.error('❌ 自检失败');
    process.exit(1);
  }
  console.log('✅ 自检通过');
}
