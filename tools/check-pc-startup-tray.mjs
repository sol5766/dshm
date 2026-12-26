#!/usr/bin/env node
/**
 * 门禁：PC/2in1「桌宠自动拉起 / 宿主窗摆位」与「Back/scene 销毁后托盘图标残留」。
 *
 * 【背景（MateBook 14 / 2in1 真机）】
 *   A. 桌宠自动拉起：2026-12-07 曾用 StartOptions.startupVisibility = STARTUP_HIDE 来避免
 *      「启动闪双窗」。但平台 NAPI 解析 StartOptions 时只要出现 startupVisibility 就要求
 *      同时给 processMode；缺 processMode 会同步抛 invalid startOptions，被 EntryAbility
 *      外层 catch 吞成「dsh-pet 桌面宿主启动异常」，PetAbility 永远拉不起来。PetAbility
 *      必须与 EntryAbility 同进程共享 AppStorage（dshLastHostUrl/Token），而 ProcessMode
 *      的公开取值都会新开进程或绑定托盘，所以自动拉起退回裸 Want 启动。本闸用平台同款
 *      StartOptions 校验锁住这一点。
 *   B. Back/托盘残留：PC 档 onBackPressed 对非 MAIN / 退出中实例返回 false ⇒ 系统销毁该
 *      窗口 scene；若为台账最后一个窗口，进程靠 KeepAlive / 托盘后台 Ability 存活，
 *      托盘图标（闭包绑着可能已死的主窗实例）成了点不动的死按钮残留。
 *
 * 【判据（entry 与 tablet 同款，行为用 VM 跑真实源码验证）】
 *   A1 startPetAbility 用裸 Want 同进程启动（不得只传 startupVisibility 而缺 processMode；
 *      moduleName 既有差异不在本闸：entry 钉 'entry'、tablet 钉 abilityInfo.moduleName）；
 *      同步/异步启动失败都会复位 petStarted 以便重试。
 *   A2 PetAbility.setup() 在 sub.showWindow() 之前：host.moveWindowTo(宠物中心) →
 *      host.showWindow()（先摆位再显示宿主，最后亮子窗，避免错位小框/子窗先出现）。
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
  /* A1. startPetAbility：同进程裸 Want 启动 + 守卫 + 失败复位；平台同款 StartOptions 校验 */
  {
    const started = [];
    let handheld = false;
    const Harness = harness([classMethod(abilitySource, 'EntryAbility', 'startPetAbility')], {
      isHandheldForm: () => handheld,
      contextConstant: { StartupVisibility: { STARTUP_HIDE: 'STARTUP_HIDE' } },
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    inst.petStarted = false;
    inst.context = {
      abilityInfo: { bundleName: 'com.dshm.dshclient', moduleName: contextModuleName },
      startAbility: (want, options) => {
        /* 平台 UnwrapProcessOptions：带 startupVisibility 必须同时带合法 processMode，否则同步抛。 */
        if (options !== undefined && options !== null
          && options.startupVisibility !== undefined && options.processMode === undefined) {
          throw { code: 401, message: 'Parse param startOptions failed' };
        }
        started.push({ want, options });
        return Promise.resolve();
      }
    };
    inst.startPetAbility();
    assert.equal(started.length, 1, label + ': pet host launched once');
    assert.equal(started[0].want.abilityName, 'PetAbility');
    assert.equal(started[0].want.moduleName, contextModuleName, label + ': pet host targets its own module');
    assert.ok(started[0].options !== undefined && started[0].options.windowCreateParams !== undefined,
      label + ': pet host starts with windowCreateParams');
    assert.equal(started[0].options.windowCreateParams.minimizeOnStart, true,
      label + ': pet host main window starts minimized so no blank host window flashes');
    assert.equal(started[0].options.windowCreateParams.excludeFromDock, true,
      label + ': pet host excludes the blank host window from the dock');
    assert.equal(started[0].options.windowCreateParams.excludeFromRecent, true,
      label + ': pet host excludes the blank host window from recents');
    assert.equal(started[0].options.startupVisibility, undefined,
      label + ': pet host must not use startupVisibility (it requires processMode)');
    assert.equal(inst.petStarted, true);
    inst.petStarted = false;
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
      startAbility: () => { throw { code: 401, message: 'Parse param startOptions failed' }; }
    };
    assert.doesNotThrow(() => inst.startPetAbility(), label + ': synchronous throw is contained');
    assert.equal(inst.petStarted, false, label + ': synchronous failure resets petStarted for retry');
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
      windowCount: () => count,
      unregisterWindow: id => unregistered.push(id),
      writeWindowCloseDiag: (_dir, line) => diag.push(line),
      StatusBarTray: { remove: ctx => removed.push(ctx) },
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
      getWindowProperties: () => ({ windowRect: { left: 0, top: 0, width: 24, height: 24 } }),
      setWindowBackgroundColor: record('host.setWindowBackgroundColor'),
      setWindowShadowEnabled: record('host.setWindowShadowEnabled'),
      setWindowContainerColor: record('host.setWindowContainerColor'),
      setWindowDecorVisible: record('host.setWindowDecorVisible'),
      setWindowTitleButtonVisible: record('host.setWindowTitleButtonVisible'),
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
      setWindowShadowRadius: record('sub.setWindowShadowRadius'),
      setWindowCornerRadius: record('sub.setWindowCornerRadius'),
      setRelativePositionToParentWindowEnabled: record('sub.setRelativePositionToParentWindowEnabled'),
      setWindowFocusable: record('sub.setWindowFocusable'),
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
          : (key === 'dshLastHostToken' ? 'tok' : undefined),
        setOrCreate: record('AppStorage.setOrCreate')
      },
      PetWindowHolder: holder,
      PET_VIEW_SCALE: 0.78,
      setInterval: () => 7,
      setTimeout: () => 9,
      clearTimeout: () => {},
      window: { WindowAnchor: { TOP_START: 0 } },
      hilog, DOMAIN: 0, TAG: ''
    });
    const inst = Object.create(Harness.prototype);
    Object.assign(inst, {
      hostWin: undefined, petSub: undefined, syncTimer: -1, revealed: false, revealTimer: -1,
      context: { terminateSelf: () => Promise.resolve(), filesDir: '/data/f' },
      syncHostUnderPet() {}, applyBorderMask() {}
    });
    await inst.setup({ createSubWindowWithOptions: () => Promise.resolve(sub) }, host);
    const order = calls.map(c => c[0]);
    const at = name => order.indexOf(name);
    assert.ok(at('host.moveWindowTo') >= 0,
      label + ': hidden host window is positioned while minimized');
    assert.equal(at('host.showWindow'), -1,
      label + ': setup must not show the host window before PetWeb first bounds');
    assert.ok(at('sub.showWindow') >= 0,
      label + ': transparent subwindow is shown early so ArkWeb loads probe.html');
    assert.equal(typeof holder.onPetReady, 'function',
      label + ': setup registers PetWindowHolder.onPetReady for deferred reveal');
    const hostMove = calls.find(c => c[0] === 'host.moveWindowTo');
    /* 显示 2560×1600、petSize 620：petX=1863、petY=788，宿主 24×24 居中偏移 298 */
    assert.deepEqual(hostMove.slice(1), [1863 + 298, 788 + 298],
      label + ': host sits centered on the pet body before reveal');
    assert.equal(inst.petSub, sub, label + ': setup keeps the sub window');
    assert.equal(holder.sub, sub, label + ': setup publishes the sub window to the holder');
    assert.equal(holder.host, host, label + ': setup publishes the host window to the holder');
    assert.equal(holder.hostW, 24, label + ': host width comes from the real window rect');
    assert.equal(holder.hostH, 24, label + ': host height comes from the real window rect');
    assert.match(petSource, /win\.setWindowBackgroundColor\('#00000000'\)/,
      label + ': pet host window background is cleared to transparent before setup');
    assert.match(petSource, /PetWindowHolder\.followCenter|PetWindowHolder\.resyncHost/,
      label + ': pet host follows the pet bounding box without waiting for the 100ms timer');
    assert.ok(at('host.setWindowShadowEnabled') >= 0, label + ': host window shadow is disabled');
    assert.ok(at('host.setWindowContainerColor') >= 0, label + ': host container color is set');
    assert.equal(holder.relMode, true, label + ': subwindow follows host via relative positioning');
    assert.ok(at('sub.setRelativePositionToParentWindowEnabled') >= 0,
      label + ': relative positioning is enabled on the sub window');
  }

  /*
   * A3. 桌宠默认尺寸裁剪 / 锚点空白窗：ArkWeb controller.zoom 在 PC 上实测未生效，
   * 必须由 PetWeb 在页面脚本前注入 CSS zoom 与 devicePixelRatio，使探针页的 scale
   * (=density*PET_VIEW_SCALE) 与真实 CSS 物理比例一致，避免宠物底部被裁以及 70×70
   * 白色锚点主窗（DSHM beta 空白窗口）从透明区露出。
   */
  const petWebPath = label === 'entry'
    ? 'entry/src/main/ets/pages/PetWeb.ets'
    : 'tablet/src/main/ets/pages/PetWeb.ets';
  const petWeb = read(petWebPath);
  assert.ok(petWeb.includes('.javaScriptOnDocumentStart(this.dprScripts())')
    && petWeb.includes('dprScripts(): ScriptItem[]')
    && petWeb.includes('dshm-pet-zoom') && petWeb.includes('html{zoom:')
    && petWeb.includes('devicePixelRatio'), label + ': PetWeb must inject CSS zoom + dpr fix');
}

const sources = SHELLS.map(([label, abilityRel, petRel, moduleName]) =>
  [label, read(abilityRel), read(petRel), moduleName]);

for (const [label, abilitySource, petSource, moduleName] of sources) {
  await checkShell(label, abilitySource, petSource, moduleName);
  console.log('PASS ' + label + ': 同进程启动、宿主窗摆位后显示、Back/scene 销毁摘托盘与最小诊断');
}

if (process.argv.includes('--self-test')) {
  const [, entryAbility, entryPet] = sources[0];
  const abilityMutations = [
    ['startPetAbility passes startupVisibility without processMode',
      s => s.replace("      const startOptions: StartOptions = {\n        windowCreateParams: {\n          minimizeOnStart: true,\n          needAnimation: false,\n          excludeFromDock: true,\n          excludeFromRecent: true\n        }\n      };",
        '      const startOptions: StartOptions = { startupVisibility: 0 };')],
    ['startPetAbility stops minimizing the pet host window',
      s => s.replace('minimizeOnStart: true', 'minimizeOnStart: false')],
    ['startPetAbility drops the synchronous-failure reset',
      s => s.replace('    } catch (e) {\n      this.petStarted = false;', '    } catch (e) {')],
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
  const petMutations = [
    ['pet host shown before PetWeb is ready',
      s => s.replace('      PetWindowHolder.onPetReady = (): void => {',
        '      await host.showWindow();\n      PetWindowHolder.onPetReady = (): void => {')],
    ['pet ready callback not registered',
      s => s.replace('      PetWindowHolder.onPetReady = (): void => {',
        '      const _unusedReady = (): void => {')],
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
}
