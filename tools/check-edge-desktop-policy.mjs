#!/usr/bin/env node
/**
 * Desktop UI facts and entry-module terminal routing are independent.
 *
 * Contract:
 *   A. DeviceFacts derives form only from the system rawType (install/current
 *      form). The Edge/Pro Max/MateBook model whitelist is diagnostic only and
 *      must never force a tablet into desktop.
 *   B. The ArkTS -> Host env carries the product model and an explicit
 *      native-terminal-only policy.
 *   C. The tablet/phone HAPs use UML; native execution belongs to the desktop
 *      entry package only.
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import userRows from '../hostcore/app/dshm-user-rows.js';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const DEVICE = read('platform/src/main/ets/system/DeviceFacts.ets');
const NODE_RUNTIME = read('hostruntime/src/main/ets/runtime/NodeRuntime.ets');
const RUNTIME_PORT = read('hostruntime/src/main/ets/runtime/RuntimePort.ets');
const VM_INDEX = read('hostcore/plugins/dshm-vm-bash/lib/index.js');

const fails = [];
const ok = (cond, label) => {
  if (!cond) fails.push(label);
};

/* A. Device classification */
ok(DEVICE.includes('deviceInfo.productModel'), 'A1 productModel is read');
ok(DEVICE.includes('isDesktopPcSeriesFull'), 'A2 full desktop predicate exists');
ok(DEVICE.includes('QXS-') && DEVICE.includes('MATEPADEDGE') && DEVICE.includes('MATEBOOK'),
  'A2 predicate covers QXS / Edge / MateBook product families');
ok(DEVICE.includes('PRO_MAX_MARKET_TOKEN') && DEVICE.includes('TABLET_MARKET_TOKEN'),
  'A2 predicate covers MatePad Pro Max token variants');
ok(DEVICE.includes('readFamilyModel') && DEVICE.includes('productSeries') &&
  DEVICE.includes('productModelAlias'),
  'A2 product-family fallback is wired');
ok(/const form:\s*FormFactor\s*=\s*formOf\(rawType\)/.test(DEVICE),
  'A3 form comes only from the system rawType');
ok(/const desktopForced:\s*boolean\s*=\s*form\s*===\s*FormFactor\.DESKTOP/.test(DEVICE),
  'A3 desktopForced is only a compatibility alias of form===DESKTOP');
ok(!/desktopForced\s*\?\s*FormFactor\.DESKTOP/.test(DEVICE),
  'A3 model whitelist must not override the system tablet form');
ok(/nativeTerminalOnly\s*:\s*form\s*===\s*FormFactor\.DESKTOP/.test(DEVICE),
  'A4 desktop form is native-terminal-only when the entry package runs it');
/*
 * A5（2026-12-17）：型号族只作诊断，不得扩成 PC 白名单；`QXS` 保留为诊断标记，
 * 普通 MatePad 型号族（MRX/MRR/MRD/MRO/DRA）不得混入。
 */
function judgeTokens(deviceText) {
  const out = [];
  const m = /const EDGE_FAMILY_TOKENS: string\[\] = \[([^\]]*)\]/.exec(deviceText);
  if (m === null) {
    return ['A5 找不到 EDGE_FAMILY_TOKENS 定义'];
  }
  if (!m[1].includes("'QXS'")) {
    out.push('A5 型号族诊断标记丢了 QXS');
  }
  for (const token of ['MRX', 'MRR', 'MRD', 'MRO', 'DRA']) {
    if (m[1].includes(`'${token}'`)) {
      out.push(`A5 型号族 ${token} 不得混入 PC 能力诊断名单`);
    }
  }
  return out;
}
for (const item of judgeTokens(DEVICE)) fails.push(item);

function judgeForm(text) {
  const out = [];
  if (!/const form:\s*FormFactor\s*=\s*formOf\(rawType\)/.test(text)) {
    out.push('A3 form 不再由系统 rawType 单独决定（型号白名单又覆盖了形态）');
  }
  if (/desktopForced\s*\?\s*FormFactor\.DESKTOP/.test(text)) {
    out.push('A3 型号白名单把平板强制成 desktop（双形态平板应随安装/当前形态）');
  }
  return out;
}
for (const item of judgeForm(DEVICE)) fails.push(item);

/* B. ArkTS -> Host environment */
ok(RUNTIME_PORT.includes('deviceModel') && RUNTIME_PORT.includes('nativeTerminalOnly'),
  'B1 buildHostEnv accepts model and terminal policy');
ok(RUNTIME_PORT.includes('DSHM_DEVICE_MODEL='), 'B2 model env key is emitted');
ok(RUNTIME_PORT.includes('DSHM_NATIVE_TERMINAL_ONLY='),
  'B2 native-terminal env key is emitted');
ok(RUNTIME_PORT.includes('DSHM_VM_BASH=off') && RUNTIME_PORT.includes('DSHM_BASH_EXECUTABLE=/usr/bin/zsh'),
  'B2 native desktop disables guest VM and selects the native shell');
ok(RUNTIME_PORT.includes('DSHM_DEVICE_FAMILY=') && RUNTIME_PORT.includes('DSHM_NATIVE_LIBS='),
  'B2 product family and shared HSP native libs are forwarded');
/*
 * B3（2026-12-07）：入口模块决定终端后端，且模块名读不到时桌面形态必须兜底到原生。
 *
 * 用户口径：**只有平板和手机用 UML**，PC / 2in1 必须原生 PTY。旧实现只认
 * `entryModule === 'entry'`，一旦 abilityInfo 缺失（模块名空串）PC 会静默回落 UML
 * ——这里把「手机/平板 HAP 一律 UML + 其余（含读不到模块名的桌面形态）一律原生」
 * 钉成源码契约，任何一半丢了都判红。
 */
function judgeRuntimeRouting(text) {
  const out = [];
  if (!text.includes('abilityInfo.moduleName')) {
    out.push('B3 NodeRuntime 不再读取 HAP 模块名');
  }
  if (!text.includes("devices[0] === 'tablet' : facts.form === FormFactor.TABLET") ||
      !text.includes("const entryModule: string = tabletEntry ? 'tablet' : moduleName;")) {
    out.push('B3 原生 entry 平板须按安装清单选择手持宿主策略');
  }
  if (!text.includes("entryModule === 'entry'")) {
    out.push('B3 entry HAP（PC / 2in1）的原生终端判据丢了');
  }
  if (!text.includes("entryModule === 'phone' || entryModule === 'tablet'")) {
    out.push('B3 手机 / 平板 HAP 一律 UML 的判据丢了');
  }
  if (!text.includes('facts.form === FormFactor.DESKTOP')) {
    out.push('B3 模块名读不到时的桌面形态原生兜底丢了（PC 会回落 UML）');
  }
  if (!text.includes('facts.form, facts.productModel, nativeTerminalOnly')) {
    out.push('B3 NodeRuntime 未把原始形态与终端策略分开转交 Host');
  }
  return out;
}
for (const item of judgeRuntimeRouting(NODE_RUNTIME)) fails.push(item);

/* C. Terminal route */
ok(VM_INDEX.includes('terminalTakeoverEnabled'),
  'C1 terminal route is a separately testable decision');
ok(VM_INDEX.includes('nativeExecutionOnly'),
  'C1 one native-execution decision guards both VM command and terminal routes');
ok(VM_INDEX.includes('DSHM_NATIVE_TERMINAL_ONLY'),
  'C1 native-terminal policy is consumed by the VM plugin');
ok(VM_INDEX.includes('不接管终端') && VM_INDEX.includes('系统原生终端'),
  'C2 native-only route is visible in Host diagnostics');
ok(/if\s*\(terminalTakeoverEnabled\(process\.env\)\)/.test(VM_INDEX),
  'C2 terminal wrappers are guarded by the native-only policy');

let vm = null;
try {
  vm = await import(pathToFileURL(join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/index.js')).href);
} catch (error) {
  fails.push('C3 VM plugin imports for behavior test: ' + String(error && error.message ? error.message : error));
}

if (vm !== null && typeof vm.terminalTakeoverEnabled === 'function') {
  ok(vm.terminalTakeoverEnabled({ DSHM_NATIVE_TERMINAL_ONLY: '1' }) === false,
    'C3 native terminal policy disables terminal takeover');
  ok(vm.terminalTakeoverEnabled({ DSHM_NATIVE_TERMINAL_ONLY: '0' }) === true,
    'C3 ordinary devices keep the guest terminal route');
  const tablet = { DSHM_PLATFORM: 'ohos', DSHM_DEVICE_FORM: 'tablet', DSHM_ENTRY_MODULE: 'tablet', DSHM_DEVICE_MODEL: 'QXS-W00', DSHM_NATIVE_TERMINAL_ONLY: '0' };
  ok(vm.terminalTakeoverEnabled(tablet) && vm.enabled(tablet, { assets: () => ({ ok: true }) }).enabled,
    'C3 tablet package gets both UML terminal and command routes');
  ok(vm.terminalTakeoverEnabled({}) === true,
    'C3 missing policy keeps backward-compatible guest terminal route');
  ok(vm.terminalTakeoverEnabled({ DSHM_DEVICE_FORM: 'desktop' }) === false,
    'C3 desktop form blocks terminal takeover even without the semantic flag');
  ok(vm.enabled({ DSHM_NATIVE_TERMINAL_ONLY: '1' }).enabled === false,
    'C3 native execution also blocks the guest command/prewarm route');
}

const profileDir = mkdtempSync(join(tmpdir(), 'entry-terminal-'));
const profileFile = join(profileDir, 'cordis.patch.yml');
const previousPolicy = process.env.DSHM_NATIVE_TERMINAL_ONLY;
try {
  const seed = read('hostcore/profile/ondevice/cordis.patch.yml');
  const custom = '- id: custom-provider\n  config:\n    shellPath: /bin/bash';
  writeFileSync(profileFile, seed);
  for (const policy of ['1', '0', '0']) {
    process.env.DSHM_NATIVE_TERMINAL_ONLY = policy;
    userRows.composeUserRows(profileDir, { prevPatchText: custom });
    const text = readFileSync(profileFile, 'utf8');
    const native = policy === '1';
    ok(text.includes('- id: terminal-bash\n  config:\n    shellPath: ' + (native ? '/usr/bin/zsh' : '/bin/bash')),
      `profile ${policy} selects the backend shell`);
    ok(text.includes('    shellCandidates: ' + (native ? "['/usr/bin/zsh', 'bash', 'sh']" : "['bash', 'sh']")),
      `profile ${policy} selects controller candidates`);
    ok(text.includes(custom), `profile ${policy} preserves custom settings`);
    // Each launch copies the seed before carrying the previous user's rows.
    writeFileSync(profileFile, text.split(custom)[0]);
  }
} finally {
  rmSync(profileDir, { recursive: true, force: true });
  if (previousPolicy === undefined) delete process.env.DSHM_NATIVE_TERMINAL_ONLY;
  else process.env.DSHM_NATIVE_TERMINAL_ONLY = previousPolicy;
}

if (process.argv.includes('--self-test')) {
  const arms = [
    ['白名单加回 MRO（普通 MatePad Pro 必须判红）', DEVICE.replace(
      "const EDGE_FAMILY_TOKENS: string[] = ['QXS'];",
      "const EDGE_FAMILY_TOKENS: string[] = ['QXS', 'MRO'];")],
    ['白名单加回 MRX/MRR/MRD/DRA（必须判红）', DEVICE.replace(
      "const EDGE_FAMILY_TOKENS: string[] = ['QXS'];",
      "const EDGE_FAMILY_TOKENS: string[] = ['QXS', 'MRX', 'MRR', 'MRD', 'DRA'];")],
    ['白名单丢掉 QXS（Edge 必须判红）', DEVICE.replace(
      "const EDGE_FAMILY_TOKENS: string[] = ['QXS'];",
      "const EDGE_FAMILY_TOKENS: string[] = [];")],
    ['型号白名单重新覆盖 form（平板强制变 PC，必须判红）', DEVICE.replace(
      'const form: FormFactor = formOf(rawType);',
      'const form: FormFactor = desktopForced ? FormFactor.DESKTOP : formOf(rawType);')],
  ];
  let bad = 0;
  console.log('== 对照臂：每条变异都必须判红 ==');
  for (const [name, mutated] of arms) {
    const got = judgeTokens(mutated).concat(judgeForm(mutated));
    const good = got.length > 0 && mutated !== DEVICE;
    console.log(`  ${good ? 'ok  ' : 'FAIL'}  ${name}（问题数 ${got.length}）`);
    if (!good) bad += 1;
  }
  /* B3 对照臂：终端分流的两半都必须被钉住，去掉任一半都要判红。 */
  const routeArms = [
    ['原生平板误用 PC 策略', NODE_RUNTIME.replace("tabletEntry ? 'tablet' : moduleName", 'moduleName')],
    ['去掉桌面形态原生兜底（PC 模块名缺失时会回落 UML，必须判红）',
      NODE_RUNTIME.replace(' || facts.form === FormFactor.DESKTOP', '')],
    ['去掉手机/平板 UML 判据（平板/手机会误走原生，必须判红）',
      NODE_RUNTIME.replace("entryModule === 'phone' || entryModule === 'tablet'", 'false')],
  ];
  for (const [name, mutated] of routeArms) {
    const got = judgeRuntimeRouting(mutated);
    const good = got.length > 0 && mutated !== NODE_RUNTIME;
    console.log(`  ${good ? 'ok  ' : 'FAIL'}  ${name}（问题数 ${got.length}）`);
    if (!good) bad += 1;
  }
  if (fails.length > 0 || bad > 0) {
    console.error(`\nFAIL  主检 ${fails.length} 条 / 对照臂 ${bad} 条未判红`);
    process.exit(1);
  }
  console.log('\nPASS  自检通过：主检 0 问题，全部变异体判红。');
  process.exit(0);
}

if (fails.length === 0) {
  console.log('PASS  PC entry uses native PTY; phone and tablet entries use UML, including desktop-form tablets');
  process.exit(0);
}

console.error('FAIL  Edge desktop policy');
for (const item of fails) console.error('  - ' + item);
process.exit(1);
