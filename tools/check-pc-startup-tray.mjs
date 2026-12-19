#!/usr/bin/env node
/**
 * 门禁：PC/2in1「Back/scene 销毁后托盘图标残留」。
 *
 * 【背景（MateBook 14 / 2in1 真机）】
 *   PC 档 onBackPressed 对非 MAIN / 退出中实例返回 false ⇒ 系统销毁该窗口 scene；
 *   若为台账最后一个窗口，进程靠 KeepAlive / 托盘后台 Ability 存活，托盘图标
 *   （闭包绑着可能已死的主窗实例）成了点不动的死按钮残留。
 *
 * 【判据（entry 与 tablet 同款，行为用 VM 跑真实源码验证）】
 *   B1 EntryAbility.onBackPressed PC 分支 return false 前调 removeTrayIfLastWindow('Back')；
 *      该方法只认台账最后一个窗口（windowCount() !== 1 早退），写 diag 后 StatusBarTray.remove
 *      （removeFromStatusBar 的 SDK 前置是「有前台窗口」，必须趁窗口还活着摘）。
 *   B2 onWindowStageDestroy 注销台账后写最小诊断（kind/remaining，不含敏感内容），
 *      remaining === 0 且非手持档时兜底再摘一次托盘图标。
 *
 * 用法：node tools/check-pc-startup-tray.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { resolveDevecoRoot } from './lib/deveco-home.mjs';

const require = createRequire(import.meta.url);
let ts;
/* DevEco 根交给统一解析口（hnp 目录带版本号，写死会在升级后失效）。 */
const devecoRoot = resolveDevecoRoot();
const tsCandidates = ['typescript'];
if (devecoRoot !== null) {
  tsCandidates.push(join(devecoRoot, 'codelinter', 'node_modules', 'typescript'));
  /* 新版 DevEco 把 codelinter 放在 plugins/ 下。 */
  tsCandidates.push(join(devecoRoot, 'plugins', 'codelinter', 'node_modules', 'typescript'));
  tsCandidates.push(join(devecoRoot, 'tools', 'hvigor', 'hvigor', 'node_modules', 'typescript'));
}
for (const candidate of tsCandidates) {
  try { ts = require(candidate); break; } catch {}
}
assert.ok(ts, 'TypeScript parser is required (project or HarmonyOS SDK)');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SHELLS = [
  ['entry', 'entry/src/main/ets/entryability/EntryAbility.ets'],
  ['tablet', 'tablet/src/main/ets/entryability/EntryAbility.ets'],
];

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function classMethod(source, className, name) {
  const tree = ts.createSourceFile('ability.ts', source, ts.ScriptTarget.Latest, true);
  const cls = tree.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === className);
  assert.ok(cls, 'production ' + className);
  const member = cls.members.find(n => ts.isMethodDeclaration(n) && n.name.getText(tree) === name);
  assert.ok(member, `production ${className}.${name}`);
  return member.getText(tree);
}

/** 提取出的 ArkTS 方法转译成 JS 并在沙箱里定义成 Harness 类。 */
function harness(methodTexts, sandbox) {
  const code = `class Harness {\n${methodTexts.join('\n')}\n}\nHarness;`;
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return vm.runInContext(js, vm.createContext(sandbox));
}

const drain = () => new Promise(resolve => setImmediate(resolve));
const hilog = { info() {}, warn() {}, error() {}, debug() {} };

async function checkShell(label, abilitySource) {
  /* B1. removeTrayIfLastWindow：只认最后一个窗口、写诊断、摘图标、异常不外抛 */
  {
    let count = 1;
    const diag = [];
    const removed = [];
    const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'removeTrayIfLastWindow')], {
      windowCount: () => count,
      writeWindowCloseDiag: (_dir, line) => diag.push(line),
      StatusBarTray: { remove: ctx => removed.push(ctx) },
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    const ctx = { filesDir: '/data/f' };
    inst.context = ctx;
    inst.removeTrayIfLastWindow('Back');
    assert.equal(diag.length, 1, label + ': last-window Back writes the close diag');
    assert.match(diag[0], /^Back 按系统默认关窗（最后一个窗口）/, label + ': diag names the source');
    assert.deepEqual(removed, [ctx], label + ': tray icon removed while the window still lives');
    count = 2;
    inst.removeTrayIfLastWindow('Back');
    assert.equal(diag.length, 1, label + ': other windows alive: no diag noise');
    assert.equal(removed.length, 1, label + ': other windows alive: tray kept as re-entry');
    count = 1;
    inst.context = { filesDir: '/data/f' };
    assert.doesNotThrow(() => {
      const failing = harness([classMethod(abilitySource, 'EntryAbility', 'removeTrayIfLastWindow')], {
        windowCount: () => count,
        writeWindowCloseDiag: (_dir, line) => diag.push(line),
        StatusBarTray: { remove: () => { throw new Error('no foreground window'); } },
        hilog, DOMAIN: 0, TAG: ''
      });
      const probe = Object.create(failing.prototype);
      probe.context = ctx;
      probe.removeTrayIfLastWindow('Back');
    }, label + ': removal failure must not escape into the back handler');
  }

  /* B1. onBackPressed：PC 系统默认关窗前先摘托盘；被消费路径与手持档不碰托盘 */
  {
    let handheld = false;
    const storage = new Map();
    const trayCalls = [];
    const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'onBackPressed')], {
      isHandheldForm: () => handheld,
      KEY_BACK_TICK: 'dshBackTick',
      WindowKind: { MAIN: 'main' },
      AppStorage: { get: k => storage.get(k), setOrCreate: (k, v) => storage.set(k, v) },
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    inst.removeTrayIfLastWindow = source => trayCalls.push(source);
    inst.handleWindowWillClose = () => Promise.resolve(true);
    inst.context = { moveAbilityToBackground: () => Promise.resolve() };
    inst.launchParams = { kind: 'main' };
    inst.exiting = false;
    assert.equal(inst.onBackPressed(), true, label + ': desktop main Back stays consumed');
    assert.equal(trayCalls.length, 0, label + ': consumed Back never touches the tray');
    inst.launchParams = { kind: 'session' };
    assert.equal(inst.onBackPressed(), false, label + ': session Back returns to system default');
    assert.deepEqual(trayCalls, ['Back'], label + ': session Back drops the tray first');
    inst.launchParams = { kind: 'main' };
    inst.exiting = true;
    assert.equal(inst.onBackPressed(), false, label + ': exiting main Back returns to system default');
    assert.deepEqual(trayCalls, ['Back', 'Back'], label + ': exiting main drops the tray first');
    handheld = true;
    inst.exiting = false;
    assert.equal(inst.onBackPressed(), true, label + ': handheld Back goes to the page shim');
    assert.equal(storage.get('dshBackTick'), 1, label + ': handheld Back ticks the page');
    assert.equal(trayCalls.length, 2, label + ': handheld Back never touches the tray');
  }

  /* B2. onWindowStageDestroy：注销后最小诊断 + 最后一个窗口的兜底摘图标 */
  {
    let handheld = false;
    let count = 0;
    const unregistered = [];
    const diag = [];
    const removed = [];
    const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'onWindowStageDestroy')], {
      isHandheldForm: () => handheld,
      WindowKind: { MAIN: 'main' },
      desktopStartupMainStorage: undefined,
      windowCount: () => count,
      unregisterWindow: id => unregistered.push(id),
      writeWindowCloseDiag: (_dir, line) => diag.push(line),
      StatusBarTray: { remove: ctx => removed.push(ctx) },
      revokeDesktopDirectWorkspaceLease() {},
      releaseFoldableOrientation() {},
      KnockShareReceiver: { release() {} },
      clearTimeout() {},
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    const ctx = { filesDir: '/data/f' };
    Object.assign(inst, {
      revokeDecorStyle() {}, geometryTimer: -1, launchParams: { kind: 'main' },
      knockWindowId: -1, decorContentReady: true, decorStage: {}, unbindGeometry() {},
      mainWindow: undefined, windowId: 'w-1', context: ctx
    });
    inst.onWindowStageDestroy();
    assert.deepEqual(unregistered, ['w-1'], label + ': scene destroy unregisters the window');
    assert.equal(diag.length, 1, label + ': scene destroy writes one lifecycle diag line');
    assert.match(diag[0], /scene destroy：kind=main remaining=0/,
      label + ': diag records kind and remaining, nothing sensitive');
    assert.deepEqual(removed, [ctx], label + ': last scene destroy falls back to tray removal');
    count = 2;
    inst.windowId = 'w-2';
    inst.onWindowStageDestroy();
    assert.deepEqual(unregistered, ['w-1', 'w-2']);
    assert.match(diag[1], /remaining=2/);
    assert.equal(removed.length, 1, label + ': other windows alive: fallback keeps the tray');
    handheld = true;
    count = 0;
    inst.windowId = '';
    inst.onWindowStageDestroy();
    assert.equal(unregistered.length, 2, label + ': empty windowId never unregisters');
    assert.match(diag[2], /remaining=0/);
    assert.equal(removed.length, 1, label + ': handheld never touches the tray');
  }

}

const sources = SHELLS.map(([label, abilityRel]) => [label, read(abilityRel)]);

for (const [label, abilitySource] of sources) {
  await checkShell(label, abilitySource);
  console.log('PASS ' + label + ': Back/scene 销毁摘托盘与最小诊断');
}

if (process.argv.includes('--self-test')) {
  const [, entryAbility] = sources[0];
  const abilityMutations = [
    ['Back skips the pre-destroy tray removal',
      s => s.replace("        this.removeTrayIfLastWindow('Back');\n        return false;", '        return false;')],
    ['tray removal ignores the window ledger',
      s => s.replace('if (windowCount() !== 1) {', 'if (windowCount() !== 2) {')],
    ['tray removal forgets StatusBarTray.remove',
      s => s.replace('先摘托盘图标再交还系统`);\n      StatusBarTray.remove(this.context);', '先摘托盘图标再交还系统`);')],
    ['scene destroy drops the last-window fallback',
      s => s.replace('if (remaining === 0 && !isHandheldForm()) {', 'if (remaining === 0) {')],
    ['scene destroy drops the lifecycle diag',
      s => s.replace('    writeWindowCloseDiag(this.context.filesDir,\n      `scene destroy：kind=${this.launchParams.kind} remaining=${remaining}`);', '')]
  ];
  for (const [label2, mutate] of abilityMutations) {
    const mutated = mutate(entryAbility);
    assert.notEqual(mutated, entryAbility, 'mutation not applied: ' + label2);
    await assert.rejects(() => checkShell('entry', mutated),
      'mutation must be rejected: ' + label2);
    console.log('PASS mutation rejected: ' + label2);
  }
}
