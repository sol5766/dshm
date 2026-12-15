#!/usr/bin/env node
/**
 * 门禁：PC/2in1「启动闪双窗」与「Back/scene 销毁后托盘图标残留」两项收口（2026-12-07）。
 *
 * 【背景（MateBook 14 / 2in1 真机）】
 *   A. 启动闪双窗：EntryAbility.startPetAbility 裸 Want 启动 PetAbility ⇒ 宿主主窗按系统
 *      默认尺寸先显示，直到 PetAbility.setup() 才缩成 24×24 —— 启动期闪出第二个整窗。
 *   B. Back/托盘残留：PC 档 onBackPressed 对非 MAIN / 退出中实例返回 false ⇒ 系统销毁该
 *      窗口 scene；若为台账最后一个窗口，进程靠 KeepAlive / 托盘后台 Ability 存活，
 *      托盘图标（闭包绑着可能已死的主窗实例）成了点不动的死按钮残留。
 *
 * 【判据（entry 与 tablet 同款，行为用 VM 跑真实源码验证）】
 *   A1 entry 的 startPetAbility 用 NEW_PROCESS_ATTACH_TO_PARENT + STARTUP_SHOW，显式浮窗支持、
 *      24px 初始尺寸与无动画启动；tablet 保留原有 STARTUP_HIDE。Want 只在内部交接 Host 快照。
 *   A2 PetAbility.setup() 在 sub.showWindow() 之前：host.moveWindowTo(宠物中心) →
 *      host.showWindow()（entry 显示小浮窗后先摆位；tablet 继续显式显示隐藏启动的宿主窗）。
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
if (devecoRoot !== null) tsCandidates.push(join(devecoRoot, 'codelinter', 'node_modules', 'typescript'));
for (const candidate of tsCandidates) {
  try { ts = require(candidate); break; } catch {}
}
assert.ok(ts, 'TypeScript parser is required (project or HarmonyOS SDK)');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SHELLS = [
  ['entry', 'entry/src/main/ets/entryability/EntryAbility.ets',
    'entry/src/main/ets/entryability/PetAbility.ets', 'entry'],
  ['tablet', 'tablet/src/main/ets/entryability/EntryAbility.ets',
    'tablet/src/main/ets/entryability/PetAbility.ets', 'tablet'],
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

async function checkShell(label, abilitySource, petSource, contextModuleName) {
  /* A1. entry 小浮窗前台启动；tablet 仍沿用隐藏启动基线 */
  {
    const started = [];
    const logLines = [];
    let handheld = false;
    const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'startPetAbility')], {
      isHandheldForm: () => handheld,
      AppStorage: {
        get: key => ({
          dshLastHostUrl: 'http://127.0.0.1:8787',
          dshLastHostToken: 'pet-start-private-token',
          dshLastHostTokenState: 'found'
        })[key]
      },
      contextConstant: {
        ProcessMode: { NEW_PROCESS_ATTACH_TO_PARENT: 'NEW_PROCESS_ATTACH_TO_PARENT' },
        StartupVisibility: { STARTUP_HIDE: 'STARTUP_HIDE', STARTUP_SHOW: 'STARTUP_SHOW' }
      },
      bundleManager: { SupportWindowMode: { FLOATING: 2 } },
      KEY_HOST_URL: 'dshLastHostUrl',
      KEY_HOST_TOKEN: 'dshLastHostToken',
      KEY_HOST_TOKEN_STATE: 'dshLastHostTokenState',
      hilog: { info: (...args) => logLines.push(args.join(' ')),
        warn: (...args) => logLines.push(args.join(' ')), error() {}, debug() {} }, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    inst.petStarted = false;
    if (label === 'entry') {
      inst.petManagerEnabled = true;
      inst.petManagerRevision = 1;
      inst.petManagerEpoch = 1;
      inst.petStartPending = false;
      inst.petStopPending = false;
      inst.petChildSerial = 1000;
      inst.schedulePetPoll = () => {};
    }
    inst.context = {
      abilityInfo: { bundleName: 'com.dshm.dshclient', moduleName: contextModuleName },
      startAbility: (want, options) => { started.push({ want, options }); return Promise.resolve(); }
    };
    inst.startPetAbility();
    assert.equal(started.length, 1, label + ': pet host launched once');
    assert.equal(started[0].want.abilityName, 'PetAbility');
    assert.equal(started[0].want.moduleName, contextModuleName, label + ': pet host targets its own module');
    if (label === 'entry') {
      assert.equal(started[0].options?.startupVisibility, 'STARTUP_SHOW',
        label + ': pet host must enter a foreground scene before showing its window');
      assert.equal(started[0].options?.processMode, 'NEW_PROCESS_ATTACH_TO_PARENT',
        label + ': STARTUP_SHOW must pair with NEW_PROCESS_ATTACH_TO_PARENT');
      assert.equal(started[0].options?.supportWindowModes.length, 1,
        label + ': startup options select one supported window mode');
      assert.equal(started[0].options?.supportWindowModes[0], 2,
        label + ': the supported startup window mode is floating');
      assert.equal(started[0].options?.windowWidth, 24, label + ': initial width is constrained');
      assert.equal(started[0].options?.windowHeight, 24, label + ': initial height is constrained');
      assert.equal(started[0].options?.minWindowWidth, 1, label + ': small minimum width is explicit');
      assert.equal(started[0].options?.minWindowHeight, 1, label + ': small minimum height is explicit');
      assert.equal(started[0].options?.withAnimation, false, label + ': startup animation is disabled');
      assert.equal(started[0].options?.startWindowBackgroundColor, '#00000000',
        label + ': startup background remains transparent');
      assert.equal(started[0].want.parameters.dshPetHostUrl, 'http://127.0.0.1:8787',
        label + ': isolated PetAbility receives the current Host URL privately');
      assert.equal(started[0].want.parameters.dshPetHostToken, 'pet-start-private-token',
        label + ': isolated PetAbility receives the current Host token privately');
      assert.equal(started[0].want.parameters.dshPetManagerEpoch, 1,
        label + ': isolated PetAbility receives its Host generation');
      assert.equal(started[0].want.parameters.dshPetManagerRevision, 1,
        label + ': isolated PetAbility receives the authoritative row revision');
      assert.ok(started[0].want.parameters.dshPetManagerChildId > 0,
        label + ': each child instance receives a unique identity for stale stop/ack filtering');
      assert.ok(!logLines.join(' ').includes('pet-start-private-token'),
        label + ': startup diagnostics must not print the handed-off token');
    } else {
      assert.equal(started[0].options?.startupVisibility, 'STARTUP_HIDE',
        label + ': tablet startup visibility remains on its original baseline');
    }
    assert.equal(inst.petStarted, true);
    if (label === 'entry') { inst.petStartPending = false; }
    inst.petStarted = false;
    if (label === 'entry') {
      inst.petManagerEnabled = false;
      inst.petStopPending = false;
      inst.startPetAbility();
      assert.equal(started.length, 1, label + ': disabled loader row blocks PetAbility startup');
      inst.petManagerEnabled = true;
    }
    handheld = true;
    inst.startPetAbility();
    assert.equal(started.length, 1, label + ': handheld never starts the pet host');
    handheld = false;
    inst.petStarted = true;
    inst.startPetAbility();
    assert.equal(started.length, 1, label + ': petStarted guard blocks relaunch');
    inst.petStarted = false;
    inst.context = {
      abilityInfo: { bundleName: 'com.dshm.dshclient', moduleName: contextModuleName },
      startAbility: () => Promise.reject({ code: 16000001, message: 'launch failed' })
    };
    inst.startPetAbility();
    assert.equal(inst.petStarted, true, label + ': petStarted set synchronously');
    await drain();
    assert.equal(inst.petStarted, false, label + ': failed launch resets petStarted for retry');
  }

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

  /* A2. PetAbility.setup：宿主窗先摆到宠物中心再显示，子窗最后亮 */
  {
    const calls = [];
    const record = name => (...args) => { calls.push([name, ...args]); return Promise.resolve(); };
    const host = {
      setWindowLimits: record('host.setWindowLimits'),
      resize: record('host.resize'),
      setWindowDecorVisible: record('host.setWindowDecorVisible'),
      setWindowTitleButtonVisible: record('host.setWindowTitleButtonVisible'),
      setWindowBackgroundColor: record('host.setWindowBackgroundColor'),
      setWindowTopmost: record('host.setWindowTopmost'),
      setWindowFocusable: record('host.setWindowFocusable'),
      moveWindowTo: record('host.moveWindowTo'),
      showWindow: record('host.showWindow')
    };
    const sub = {
      resize: record('sub.resize'),
      moveWindowTo: record('sub.moveWindowTo'),
      setUIContent: record('sub.setUIContent'),
      setWindowBackgroundColor: record('sub.setWindowBackgroundColor'),
      setWindowFocusable: record('sub.setWindowFocusable'),
      setWindowTouchable: record('sub.setWindowTouchable'),
      showWindow: record('sub.showWindow')
    };
    const holder = {};
    const Harness = harness([
      classMethod(petSource, 'PetAbility', 'buildUrl'),
      classMethod(petSource, 'PetAbility', 'setup')
    ], {
      display: { getDefaultDisplaySync: () => ({ densityPixels: 2, width: 2560, height: 1600 }) },
      AppStorage: {
        get: key => key === 'dshLastHostUrl' ? 'http://127.0.0.1:8787/'
          : (key === 'dshLastHostToken' ? 'pet-url-private-token' : undefined),
        setOrCreate: record('AppStorage.setOrCreate')
      },
      PetWindowHolder: holder,
      setInterval: () => 7,
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    const helperUrl = inst.buildUrl();
    if (label === 'entry') {
      assert.ok(!helperUrl.includes('pet-url-private-token') && !helperUrl.includes('token='),
        label + ': renderer helper URL must not contain the startup token');
    }
    Object.assign(inst, {
      hostWin: undefined, petSub: undefined, syncTimer: -1,
      context: { terminateSelf: () => Promise.resolve(), filesDir: '/data/f' },
      syncHostUnderPet() {}, applyBorderMask() {},
      waitForPetPageReady: () => {
        calls.push(['helper.pageReady']);
        sub.setWindowTouchable(true);
        return Promise.resolve(true);
      }
    });
    await inst.setup({ createSubWindowWithOptions: () => Promise.resolve(sub) }, host, Date.now() + 30000);
    const order = calls.map(c => c[0]);
    const at = name => order.indexOf(name);
    assert.ok(at('host.moveWindowTo') >= 0 && at('host.showWindow') >= 0,
      label + ': host window is placed and shown');
    if (label === 'entry') {
      assert.ok(at('sub.setWindowTouchable') >= 0 &&
        calls[at('sub.setWindowTouchable')][1] === false,
        label + ': transparent subwindow starts non-touchable before the helper is ready');
      assert.ok(at('sub.setUIContent') < at('sub.setWindowTouchable') &&
        at('sub.setWindowTouchable') < at('sub.showWindow'),
        label + ': helper mounts while touch is disabled before the transparent subwindow is shown');
      const helperReadyAt = order.indexOf('helper.pageReady');
      const touchEnableAt = order.lastIndexOf('sub.setWindowTouchable');
      assert.ok(at('host.setWindowBackgroundColor') >= 0 &&
        calls[at('host.setWindowBackgroundColor')][1] === '#00000000' &&
        at('host.setWindowBackgroundColor') < at('host.showWindow'),
        label + ': parent host starts with a transparent background');
      assert.ok(at('sub.showWindow') < helperReadyAt && helperReadyAt < touchEnableAt &&
        calls[touchEnableAt][1] === true,
        label + ': transparent subwindow is visible without touch until the helper becomes ready');
      const lifecycle = classMethod(petSource, 'PetAbility', 'waitAndSetup');
      assert.ok(lifecycle.indexOf('await this.setup(stage, host, deadline);') <
        lifecycle.indexOf('this.startPetCheck();'),
      label + ': runtime config watcher starts only after helper/window setup completes');
    }
    assert.ok(at('host.moveWindowTo') < at('host.showWindow'),
      label + ': host is moved to the pet center before it becomes visible');
    if (label === 'entry') {
      assert.ok(!petSource.includes('startSelf('),
        label + ': unsupported API 26 startSelf is not used in the floating foreground path');
    }
    assert.ok(at('host.showWindow') < at('sub.showWindow'),
      label + ': pet subwindow is shown only after the host is visible');
    const hostMove = calls.find(c => c[0] === 'host.moveWindowTo');
    /* 显示 2560×1600、petSize 620：petX=1863、petY=788，宿主 24×24 居中偏移 298 */
    assert.deepEqual(hostMove.slice(1), [1863 + 298, 788 + 298],
      label + ': host sits centered on the pet body before it becomes visible');
    assert.equal(inst.petSub, sub, label + ': setup keeps the sub window');
    assert.equal(holder.sub, sub, label + ': setup publishes the sub window to the holder');
  }
}

function checkPetManagerContract(abilitySource, petSource) {
  assert.ok(abilitySource.includes("managerConnection.call('pluginManager/listPlugins', args)"),
    'pet manager state must come from the Host loader list RPC');
  assert.ok(abilitySource.includes("getString(row, 'moduleName') !== 'dsh-pet'") &&
    abilitySource.includes("getBoolean(row, 'enabled')"),
  'pet state must match the exact module row and enabled boolean');
  assert.ok(abilitySource.includes("getString(frame, 'event') === EVENT_PLUGIN_MANAGER_CHANGED"),
    'plugin manager events only invalidate and trigger the authoritative list read');
  assert.ok(abilitySource.includes('this.petManagerReadSerial !== serial') &&
    abilitySource.includes('this.petManagerConnection !== managerConnection') &&
    abilitySource.includes('this.petManagerEpoch !== epoch'),
  'stale Host bindings and list reads must not change lifecycle state');
  assert.ok(classMethod(abilitySource, 'EntryAbility', 'startPetAbility').includes('this.petManagerEnabled !== true') &&
    classMethod(abilitySource, 'EntryAbility', 'ensurePetAbilityStarted').includes('this.petManagerEnabled !== true') &&
    classMethod(abilitySource, 'EntryAbility', 'ensurePetAbilityStarted').includes('this.petStopPending'),
  'unknown/disabled manager state and pending native termination must gate starts');
  assert.ok(abilitySource.includes('publisherBundleName: ownBundle') &&
    abilitySource.includes('bundleName: this.context.abilityInfo.bundleName') &&
    abilitySource.includes('data.bundleName !== undefined && data.bundleName.length > 0 && data.bundleName !== ownBundle') &&
    abilitySource.includes("data: String(epoch) + ':' + String(revision) + ':' + String(childId)"),
  'targeted subscriber accepts empty publisher metadata but rejects a different nonempty publisher');
  assert.ok(abilitySource.includes('PET_MANAGER_ACK_EVENT') &&
    abilitySource.includes('this.petStopPending = false') &&
    abilitySource.includes('childId === this.petStopChildId') &&
    abilitySource.includes('revision <= this.petStopRevision'),
  're-enable must wait for the exact child termination acknowledgement, including natural exit');
  const childSignal = classMethod(petSource, 'PetAbility', 'subscribePetManagerState');
  assert.ok(childSignal.includes('publisherBundleName: ownBundle') &&
    childSignal.includes('data.bundleName !== undefined && data.bundleName.length > 0 && data.bundleName !== ownBundle') &&
    childSignal.includes('epoch !== this.managerEpoch') &&
    childSignal.includes('childId !== this.managerChildId') &&
    childSignal.includes('revision <= this.managerRevision') &&
    childSignal.includes('this.context.terminateSelf()') &&
    classMethod(petSource, 'PetAbility', 'onDestroy').includes('PET_MANAGER_ACK_EVENT') &&
    classMethod(petSource, 'PetAbility', 'onDestroy').includes('this.managerChildId'),
  'child must accept only a fresh same-bundle signal for its Host generation and terminate natively');
}

async function checkPetManagerBehavior(abilitySource) {
  const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'refreshPetManagerState')], {
    desktopHostItems: result => Array.isArray(result.value) ? result.value : [],
    getString: (row, key) => typeof row?.[key] === 'string' ? row[key] : undefined,
    getBoolean: (row, key) => typeof row?.[key] === 'boolean' ? row[key] : undefined,
    hilog, DOMAIN: 0, TAG: ''
  });
  let response = { ok: true, value: [{ moduleName: 'dsh-pet', enabled: true }] };
  const connection = { call: () => Promise.resolve(response) };
  const inst = Object.create(Harness.prototype);
  const scheduled = [];
  const stopped = [];
  Object.assign(inst, {
    petManagerConnection: connection, petManagerEpoch: 7, petManagerReadSerial: 0,
    petManagerEnabled: undefined, petManagerRevision: 0, petStarted: false, petStartPending: false,
    schedulePetPoll: delay => scheduled.push(delay),
    requestPetAbilityStop: (epoch, revision) => stopped.push([epoch, revision])
  });
  inst.refreshPetManagerState(connection, 7);
  await drain();
  assert.equal(inst.petManagerEnabled, true, 'authoritative enabled loader row starts eligible');
  assert.equal(inst.petManagerRevision, 1);
  assert.deepEqual(scheduled, [0]);

  response = { ok: true, value: [{ moduleName: 'dsh-pet', enabled: false }] };
  inst.petStarted = true;
  inst.refreshPetManagerState(connection, 7);
  await drain();
  assert.equal(inst.petManagerEnabled, false, 'authoritative disabled loader row stops the child');
  assert.deepEqual(stopped, [[7, 2]], 'stop targets the same Host generation and fresh revision');

  response = { ok: false };
  const beforeRevision = inst.petManagerRevision;
  inst.refreshPetManagerState(connection, 7);
  await drain();
  assert.equal(inst.petManagerEnabled, false, 'transient RPC errors retain the last known state');
  assert.equal(inst.petManagerRevision, beforeRevision, 'transient errors do not advance state revision');

  let resolveStale;
  const pendingConnection = { call: () => new Promise(resolve => { resolveStale = resolve; }) };
  inst.petManagerConnection = pendingConnection;
  inst.petManagerEpoch = 8;
  inst.refreshPetManagerState(pendingConnection, 8);
  inst.petManagerConnection = connection;
  resolveStale({ ok: true, value: [{ moduleName: 'dsh-pet', enabled: true }] });
  await drain();
  assert.equal(inst.petManagerEnabled, false, 'late Host query cannot revive a stale child');
  assert.equal(inst.petManagerRevision, beforeRevision, 'late result cannot advance revision');
}

const sources = SHELLS.map(([label, abilityRel, petRel, moduleName]) =>
  [label, read(abilityRel), read(petRel), moduleName]);

for (const [label, abilitySource, petSource, moduleName] of sources) {
  await checkShell(label, abilitySource, petSource, moduleName);
  if (label === 'entry') {
    checkPetManagerContract(abilitySource, petSource);
    await checkPetManagerBehavior(abilitySource);
  }
  const startupMode = label === 'entry' ? '小浮窗 STARTUP_SHOW' : '原 STARTUP_HIDE';
  console.log('PASS ' + label + ': ' + startupMode + '、宿主窗摆位后显示、Back/scene 销毁摘托盘与最小诊断');
}

if (process.argv.includes('--self-test')) {
  const [, entryAbility, entryPet] = sources[0];
  const abilityMutations = [
    ['entry floating startup regressed to hidden',
      s => s.replace('startupVisibility: contextConstant.StartupVisibility.STARTUP_SHOW',
        'startupVisibility: contextConstant.StartupVisibility.STARTUP_HIDE')],
    ['entry drops the floating-window support mode',
      s => s.replace('supportWindowModes: [bundleManager.SupportWindowMode.FLOATING],\n', '')],
    ['entry re-enables startup animation',
      s => s.replace('withAnimation: false', 'withAnimation: true')],
    ['entry loses its small startup dimensions',
      s => s.replace('windowWidth: 24,\n        windowHeight: 24,', 'windowWidth: 620,\n        windowHeight: 620,')],
    ['hidden startup mode is no longer paired with parent process mode',
      s => s.replace('        processMode: contextConstant.ProcessMode.NEW_PROCESS_ATTACH_TO_PARENT,\n        startupVisibility:',
        '        startupVisibility:')],
    ['isolated PetAbility no longer receives its Host snapshot',
      s => s.replace('        parameters: {\n          dshPetHostUrl: hostUrl,\n          dshPetHostToken: hostToken,\n          dshPetManagerEpoch: this.petManagerEpoch,\n          dshPetManagerRevision: this.petManagerRevision,\n          dshPetManagerChildId: childId\n        }', '')],
    ['startAbility drops the startup options',
      s => s.replace('this.context.startAbility(want, options)', 'this.context.startAbility(want)')],
    ['Back skips the pre-destroy tray removal',
      s => s.replace("        this.removeTrayIfLastWindow('Back');\n        return false;", '        return false;')],
    ['tray removal ignores the window ledger',
      s => s.replace('if (windowCount() !== 1) {', 'if (windowCount() !== 2) {')],
    ['tray removal forgets StatusBarTray.remove',
      s => s.replace('先摘托盘图标再交还系统`);\n      StatusBarTray.remove(this.context);', '先摘托盘图标再交还系统`);')],
    ['scene destroy drops the last-window fallback',
      s => s.replace('if (remaining === 0 && !isHandheldForm()) {', 'if (remaining === 0) {')],
    ['scene destroy drops the lifecycle diag',
      s => s.replace('    writeWindowCloseDiag(this.context.filesDir,\n      `scene destroy：kind=${this.launchParams.kind} remaining=${remaining}`);', '')],
    ['pet host can start without a confirmed enabled loader row',
      s => {
        const index = s.indexOf('private startPetAbility');
        return s.slice(0, index) + s.slice(index).replace(' || this.petManagerEnabled !== true', '');
      }]
  ];
  const petMutations = [
    ['Pet helper URL leaks the auth token',
      s => s.replace("const configUrl: string = origin + '/dsh-pet-7340/config';",
        "const configUrl: string = origin + '/dsh-pet-7340/config?token=' + encodeURIComponent(AppStorage.get<string>('dshLastHostToken') ?? '');")],
    ['PetAbility reintroduces unsupported startSelf',
      s => s.replace('      await host.showWindow();', '      await this.context.startSelf();\n      await host.showWindow();')],
    ['pet host stays hidden forever',
      s => s.replace('      await host.showWindow();', '')],
    ['pet host shown before being placed',
      s => s.replace('      await host.moveWindowTo(petX + Math.round((petSize - 24) / 2), petY + Math.round((petSize - 24) / 2));\n      await host.showWindow();',
        '      await host.showWindow();\n      await host.moveWindowTo(petX + Math.round((petSize - 24) / 2), petY + Math.round((petSize - 24) / 2));')],
    ['pet host placed off the pet center',
      s => s.replace('petX + Math.round((petSize - 24) / 2), petY + Math.round((petSize - 24) / 2)', 'petX, petY')]
  ];
  for (const [label2, mutate] of abilityMutations) {
    const mutated = mutate(entryAbility);
    assert.notEqual(mutated, entryAbility, 'mutation not applied: ' + label2);
    await assert.rejects(() => checkShell('entry', mutated, entryPet, 'entry'),
      'mutation must be rejected: ' + label2);
    console.log('PASS mutation rejected: ' + label2);
  }
  for (const [label2, mutate] of petMutations) {
    const mutated = mutate(entryPet);
    assert.notEqual(mutated, entryPet, 'mutation not applied: ' + label2);
    await assert.rejects(() => checkShell('entry', entryAbility, mutated, 'entry'),
      'mutation must be rejected: ' + label2);
    console.log('PASS mutation rejected: ' + label2);
  }
  const managerMutations = [
    ['manager query accepts a stale read', s => s.replace('this.petManagerReadSerial !== serial || ', '')],
    ['manager event directly decides state without exact row check', s => s.replace("getString(row, 'moduleName') !== 'dsh-pet'", "getString(row, 'moduleName') !== 'dsh-pet-other'")],
    ['child trusts a different nonempty publisher bundle', s =>
      s.replace('data.bundleName !== undefined && data.bundleName.length > 0 && data.bundleName !== ownBundle', 'false')],
    ['child rejects SDK-empty publisher metadata', s =>
      s.replace('data.bundleName !== undefined && data.bundleName.length > 0 && ', '')],
    ['child navigates instead of terminating natively', s => s.replace('this.context.terminateSelf()', 'this.context.startAbility({})')]
  ];
  for (const [label2, mutate] of managerMutations) {
    const mutatedAbility = mutate(entryAbility);
    const mutatedPet = mutate(entryPet);
    assert.ok(mutatedAbility !== entryAbility || mutatedPet !== entryPet, 'mutation not applied: ' + label2);
    assert.throws(() => checkPetManagerContract(mutatedAbility, mutatedPet),
      'mutation must be rejected: ' + label2);
    console.log('PASS mutation rejected: ' + label2);
  }
}
