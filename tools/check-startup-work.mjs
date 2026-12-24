import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { verifyOfficeViewIdle } from './lib/qa-office-view-idle.mjs';

const require = createRequire(import.meta.url);
const production = require('../hostcore/app/startup-work.cjs');
const main = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
const source = readFileSync(new URL('../hostcore/app/startup-work.cjs', import.meta.url), 'utf8');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

export async function verifyStartupWork(text = main, implementation = production) {
  const calls = [];
  const timers = new Set();
  const errors = [];
  let stdlib = false;
  let finishProbe;
  const probePending = new Promise(resolve => { finishProbe = resolve; });
  const workspaceRegistry = {};
  const hostContext = {
    get(name) {
      assert.equal(name, 'workspaceRegistry');
      return workspaceRegistry;
    },
  };
  const work = implementation.create({
    onError: (error) => errors.push(String(error)),
    setTimer: (run, delay) => {
      assert.equal(delay, 3000);
      const timer = { run, delay };
      timers.add(timer);
      return timer;
    },
    clearTimer: (timer) => timers.delete(timer),
  });
  const context = vm.createContext({
    PC_DEVECO_WRAPPERS_STATUS: null,
    startupWork: work,
    ensureExecutables: () => calls.push('exec'),
    ensurePythonBridge: () => calls.push('python'),
    pythonReady: () => stdlib,
    writeToolchainSelfTest: () => calls.push('toolchain'),
    writeEnvProbe: () => calls.push('runtime'),
    // 2026-11-25：工具链解包改为 startupWork.request('toolchain', …)（READY 后 3s 再跑，
    // 与 WorkBuddy「窗口先行、重活后置」同构）。这里补桩，使门禁能验证它确实被排入队列
    // （闭包引用了 resRoot/binDir，必须一并提供，否则会走 onError 变成第三个错误）。
    scheduleToolchainExtraction: () => calls.push('toolchain-extract'),
    /* 2026-12-02 D3：READY 后的启动摘要（只写文件，不参与排程断言）。 */
    readyElapsedMs: 1234,
    writeBootSummaryAfterReady: (ms) => { assert.equal(ms, 1234); calls.push('boot-summary'); },
    process: { env: { DSHM_DEVICE_FORM: 'desktop' } },
    __dirname: '/test',
    path: { join: (...parts) => parts.join('/') },
    pcDevecoEnv: {
      installPcDevecoWrappers({ binDir }) { return { binDir }; },
      async probeAndRecordPcDevecoWrappers(options) {
        assert.equal(options.env.DSHM_DEVICE_FORM, 'desktop');
        assert.equal(options.binDir, '/bin');
        calls.push('pc-deveco-wrappers');
      },
    },
    HOME_DIR: '/profile',
    ORIGINAL_HOME: '/home',
    pcToolchain: { probeAndRecordPcToolchain(options) {
      assert.equal(options.env.DSHM_DEVICE_FORM, 'desktop');
      assert.equal(options.home, '/profile');
      assert.equal(options.userHome, '/home');
      options.record('ready');
      return probePending;
    } },
    recordRuntimeProbe(key, value) {
      assert.equal(key, 'toolchain');
      assert.equal(value, 'ready');
      calls.push('pc-toolchain');
    },
    resRoot: '/res',
    binDir: '/bin',
    ctx: hostContext,
    diag: () => {},
    storageAuthority: undefined,
    preparedStorageBinding: undefined,
  });
  const requests = text.split('\n').filter((line) => /^\s*startupWork\.request\(/.test(line));
  const requestNames = requests.map(line => /^\s*startupWork\.request\('([^']+)'/.exec(line)?.[1]);
  const existingRequests = ['toolchain-selftest', 'runtime-probe', 'exec', 'python', 'toolchain', 'exec', 'python'];
  const storageRequests = [
    ['retire-workspace-writes', 'storageAuthority'],
    ['desktop-storage-binding', 'preparedStorageBinding'],
  ];
  const bootSummary = 'boot-summary';
  assert.deepEqual(requestNames, [...existingRequests, bootSummary, ...storageRequests.map(([name]) => name), 'pc-toolchain', 'pc-deveco-wrappers']);
  /* PC 两条延后请求各只出现一次（多行闭包按首行计数）。 */
  assert.equal(requests.filter((line) => /^\s*startupWork\.request\('pc-deveco-wrappers'/.test(line)).length, 1);
  assert.equal(requests.filter((line) => /^\s*startupWork\.request\('pc-toolchain'/.test(line)).length, 1);
  const ready = text.indexOf('  startupWork.markReady();');
  const bootSummaryLine = requests.find((line) => line.includes("'" + bootSummary + "'"));
  assert.ok(bootSummaryLine, 'boot-summary request missing');
  const guardedStorageRequests = storageRequests.map(([name, guard]) => {
    const match = new RegExp(
      '  if \\(' + guard + ' !== undefined\\) \\{\\n' +
      "    startupWork\\.request\\('" + name + "', async \\(\\) => \\{\\n[\\s\\S]*?\\n    \\}\\);\\n  \\}",
    ).exec(text);
    assert.ok(match && match.index > ready, name + ' must defer guarded storage work until Host readiness');
    return match[0];
  });
  const wrapper = /  if \(process\.env\.DSHM_DEVICE_FORM === 'desktop' && binDir\.length > 0\) \{\n[\s\S]*?\n  \}/.exec(text);
  assert(wrapper && wrapper[0].includes('pcDevecoEnv.installPcDevecoWrappers('));
  const probes = /  if \(process\.env\.DSHM_DEVICE_FORM === 'desktop'\) \{\n    startupWork\.request\('pc-toolchain',[\s\S]*?\n  \}/.exec(text);
  assert(probes && probes.index > text.indexOf(guardedStorageRequests.at(-1)));
  assert(probes[0].includes("startupWork.request('pc-deveco-wrappers'"));
  for (const form of ['tablet', 'phone', 'foldable', 'unknown']) {
    vm.runInNewContext(wrapper[0] + '\n' + probes[0], {
      binDir: '/bin',
      process: { env: { DSHM_DEVICE_FORM: form } },
      startupWork: { request() { assert.fail(form + ' must not schedule PC tools'); } },
    });
  }
  const requestCode = [wrapper[0], ...requests.slice(0, existingRequests.length), bootSummaryLine,
    ...guardedStorageRequests, probes[0]].join('\n');
  // 2026-11-25：工具链解包从「BOOT_10 前直接调用」改为 `startupWork.request('toolchain', …)`
  // 包裹（READY 后 3s 再跑）。锚点随之从裸调用改为这条 request，切片仍覆盖 boot 段内的
  // exec / python 两条请求。
  const bootStart = text.indexOf("startupWork.request('toolchain'");
  const boot = text.slice(bootStart, text.indexOf('\n/**', bootStart));
  const finish = text.slice(text.indexOf('  finalizeToolchain();\n  const pyOk'), text.indexOf('\n{\n', text.indexOf('  finalizeToolchain();\n  const pyOk')));
  assert.match(boot, /startupWork\.request\('exec', ensureExecutables\)/);
  assert.match(boot, /startupWork\.request\('python', ensurePythonBridge, pythonReady\)/);
  assert.match(finish, /if \(pyOk \|\| gitState === 'OK'\) \{\s*startupWork\.request\('exec', ensureExecutables\)/);
  assert.match(finish, /if \(pyOk\) \{\s*startupWork\.request\('python', ensurePythonBridge, pythonReady\)/);
  const code = text.split('\n').filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line)).join('\n');
  assert.equal((code.match(/\bensureExecutables\(/g) || []).length, 1);
  const directProbe = /\bensurePythonBridge\s*\(/g;
  let remaining = code;
  for (const site of [
    /async function ensurePythonBridge\(\)/,
    /ensurePythonSitePreset\(\);\s*try \{\s*ensurePythonBridge\(\);/,
    /if \(!pythonStatus\.ready && globalThis\.__DSHM_PYTHON_UML__\?\.workspace\?\.\(\)\) await ensurePythonBridge\(\);/,
  ]) {
    assert.match(remaining, site);
    remaining = remaining.replace(site, '');
  }
  assert.doesNotMatch(remaining, directProbe, 'unexpected direct Python probe');
  assert.equal((code.match(/\bwriteToolchainSelfTest\(/g) || []).length, 1);
  assert.equal((code.match(/\bwriteEnvProbe\(/g) || []).length, 1);
  assert(ready > text.indexOf('const result = await profileBoot.runProfile('));
  assert(ready > text.indexOf('  registerPythonHttpBridge(ctx);'));
  assert(ready > text.indexOf("  console.log('DSHM_READY '"));
  assert.match(text, /stopRequested = true;\s*startupWork\.stop\(\);/);
  assert.match(text, /if \(startupWork.stopped \|\| controller.signal.aborted\) return;/);
  assert.match(text, /res\.once\('finish',/);
  assert.match(text, /includes\('remote.mux'\)\) startupWork\.activity\(\)/);
  assert.match(text, /runtimeFacts\(\);\s*stage\('BOOT_42_NATIVE_READY'\);/);
  assert.match(code, /scheduleNativeRuntimeFacts\(startupWork\);\s*startupWork\.markReady\(\);/);
  assert.equal((code.match(/pcToolchain\.probeAndRecordPcToolchain\(/g) ?? []).length, 1);
  /* 2026-12-17：PC 专用 pc-toolchain 延后请求（仅 desktop）必须被接线。 */
  assert.match(code, /startupWork\.request\('pc-toolchain', \(\) => pcToolchain\.probeAndRecordPcToolchain\(/);
  const transaction = text.indexOf('  globalThis.__dshmUpdateTransaction =');
  assert(transaction >= 0 && transaction < text.indexOf('const result = await profileBoot.runProfile('));
  // Exercise absence of storage owners separately. Replaying the desktop block
  // here would enqueue a probe before the real boot sequence we want to test.
  vm.runInNewContext(guardedStorageRequests.join('\n'), {
    storageAuthority: undefined, preparedStorageBinding: undefined,
    startupWork: { request() { assert.fail('storage job without owner'); } },
  });
  vm.runInContext(requests.slice(0, existingRequests.length).join('\n'), context);
  await flush();
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
  stdlib = true;
  context.storageAuthority = { authority: { async recoverWorkspaceStorageWrites(registry) {
    assert.equal(registry, workspaceRegistry);
    calls.push('retire-workspace-writes');
    return { retired: 1, status: 'retired' };
  } } };
  context.preparedStorageBinding = { async publish(ctx) {
    assert.equal(ctx, hostContext);
    calls.push('desktop-storage-binding');
    return 'published';
  } };
  vm.runInContext(requestCode, context);
  await flush();
  assert.deepEqual(calls, []);
  work.markReady();
  work.markReady();
  assert.equal(timers.size, 1);
  assert.deepEqual(calls, []);
  for (const timer of timers) timer.run();
  timers.clear();
  await flush();
  assert(calls.includes('pc-toolchain'), 'desktop probe should have started');
  assert(!calls.includes('pc-deveco-wrappers'), 'second probe must wait for the first');
  assert(calls.includes('retire-workspace-writes') && calls.includes('desktop-storage-binding'),
    'a slow version probe must not delay desktop storage recovery');
  finishProbe();
  await flush();
  for (const job of ['pc-toolchain', 'pc-deveco-wrappers']) {
    assert(calls.indexOf('retire-workspace-writes') < calls.indexOf(job));
    assert(calls.indexOf('desktop-storage-binding') < calls.indexOf(job));
  }
  assert.deepEqual([...calls].sort(), [
    'boot-summary', 'desktop-storage-binding', 'exec', 'pc-deveco-wrappers', 'pc-toolchain', 'python', 'retire-workspace-writes', 'runtime',
    'toolchain', 'toolchain-extract',
  ]);
  vm.runInContext(requestCode, context);
  work.markReady();
  await flush();
  assert.equal(calls.length, 10);
  assert.equal(timers.size, 0);
  work.request('failure', () => { throw new Error('expected'); });
  work.request('rejection', async () => { throw new Error('expected async'); });
  work.request('after-failure', () => calls.push('survived'));
  await flush();
  assert.equal(errors.length, 2);
  assert.equal(calls.at(-1), 'survived');
  work.stop();
  work.request('late', () => calls.push('late'));
  work.markReady();
  await flush();
  assert(!calls.includes('late'));

  let fire;
  let latePython = 0;
  let available = false;
  const late = implementation.create({ setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => {} });
  late.request('python', () => latePython++, () => available);
  late.markReady();
  fire();
  await flush();
  assert.equal(latePython, 0);
  available = true;
  late.request('python', () => latePython++, () => available);
  await flush();
  assert.equal(latePython, 1);
  late.request('python', () => latePython++);
  assert.equal(latePython, 1);

  let cancelled = 0;
  let ran = 0;
  const stopped = implementation.create({ setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => cancelled++ });
  stopped.request('task', () => ran++);
  stopped.markReady();
  stopped.stop();
  fire();
  stopped.markReady();
  stopped.request('task2', () => ran++);
  await flush();
  assert.equal(cancelled, 1);
  assert.equal(ran, 0);

  let release;
  let following = 0;
  const inFlight = implementation.create({ setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => {} });
  inFlight.request('active', () => new Promise((resolve) => { release = resolve; }));
  inFlight.request('following', () => following++);
  inFlight.markReady();
  fire();
  await flush();
  inFlight.stop();
  release();
  await flush();
  assert.equal(following, 0);

  const activityTimers = new Set();
  let activityRuns = 0;
  const activityWork = implementation.create({
    setTimer: (run, delay) => { const item = { run, delay }; activityTimers.add(item); return item; },
    clearTimer: (item) => activityTimers.delete(item),
  });
  activityWork.request('python', () => activityRuns++);
  activityWork.request('other', () => activityRuns++);
  activityWork.activity();
  assert.equal(activityTimers.size, 0);
  activityWork.markReady();
  activityWork.activity();
  assert.deepEqual([...activityTimers].map((item) => item.delay), [1000]);
  const firstQuiet = [...activityTimers].find((item) => item.delay === 1000);
  activityWork.activity();
  assert(!activityTimers.has(firstQuiet));
  activityWork.discard('python');
  [...activityTimers].find((item) => item.delay === 1000).run();
  await flush();
  assert.equal(activityRuns, 1);
  assert.equal(activityTimers.size, 0);
  activityWork.stop();

  const stopTimers = new Set();
  const quietStop = implementation.create({
    setTimer: (run) => { stopTimers.add(run); return run; },
    clearTimer: (run) => stopTimers.delete(run),
  });
  quietStop.markReady();
  quietStop.activity();
  quietStop.stop();
  assert.equal(stopTimers.size, 0);

  let now = 0;
  const clockTimers = new Set();
  let clockRuns = 0;
  let completeTask;
  const clockWork = implementation.create({
    setTimer: (run, delay) => { const item = { run, at: now + delay }; clockTimers.add(item); return item; },
    clearTimer: (item) => clockTimers.delete(item),
  });
  const advance = async (target) => {
    while (true) {
      const next = [...clockTimers].filter((item) => item.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      clockTimers.delete(next);
      next.run();
      await flush();
    }
    now = target;
  };
  clockWork.request('first', () => { clockRuns++; return new Promise((resolve) => { completeTask = resolve; }); });
  clockWork.request('second', () => clockRuns++);
  clockWork.markReady();
  for (const time of [500, 1300, 2100, 2900]) {
    await advance(time);
    clockWork.activity();
  }
  await advance(3000);
  assert.equal(clockRuns, 0);
  await advance(3899);
  assert.equal(clockRuns, 0);
  await advance(3900);
  assert.equal(clockRuns, 1);
  clockWork.activity();
  completeTask();
  await flush();
  assert.equal(clockRuns, 1);
  await advance(4899);
  assert.equal(clockRuns, 1);
  await advance(4900);
  assert.equal(clockRuns, 2);
  assert.equal(clockTimers.size, 0);
  clockWork.stop();

  const selftestStart = text.indexOf('async function ensurePythonBridge()');
  const selftestBody = text.slice(selftestStart, text.indexOf('\n}\n', selftestStart) + 2);
  for (const outcome of ['stopped', 'preempted', 'failed', 'success']) {
    const probes = [];
    let finishRun;
    const selftestContext = vm.createContext({
      startupWork: { stopped: false },
      AbortController, pyBridgeSelftestDone: false, pythonReady: () => true,
      pythonProbe: null, pythonStatus: {},
      pythonProcess: { run: () => new Promise(resolve => { finishRun = resolve; }) },
      diag: () => {},
      log: () => {},
      recordRuntimeProbe: (key, probe) => probes.push(probe),
    });
    vm.runInContext(selftestBody, selftestContext);
    const runningSelftest = vm.runInContext('ensurePythonBridge()', selftestContext);
    await flush();
    if (outcome.startsWith('stopped')) vm.runInContext('startupWork.stopped = true', selftestContext);
    if (outcome === 'preempted') selftestContext.pythonProbe.controller.abort();
    finishRun({ ok: outcome === 'success', rc: '0', stdout: '2' });
    await runningSelftest;
    if (outcome === 'failed' || outcome === 'success' || outcome === 'error') {
      assert.equal(probes.length, 1);
      assert.equal(probes[0].selftest, outcome === 'success' ? 'ok' : 'unavailable');
    } else assert.equal(probes.length, 0);
  }

  const pyRun = text.slice(text.indexOf('async function pyBridgeRequest('), text.indexOf('function pyBridgeSendJson('));
  let userRuns = 0;
  const pyContext = vm.createContext({
    pythonProcess: { run: async () => { userRuns++; return { ok: true }; } },
    AbortController, URL, pyBridgeTimeoutSec: () => 1, pyBridgeSendJson() {}, pythonStatus: {},
    startupWork: implementation.create(),
    pythonProbe: { controller: { abort: () => calls.push('preempt-selftest') }, promise: Promise.resolve() },
  });
  vm.runInContext(pyRun, pyContext);
  await vm.runInContext('pyBridgeRequest({once(){},off(){}}, new URL("http://localhost"), ["-V"])', pyContext);
  assert.equal(userRuns, 1);
  assert(calls.includes('preempt-selftest'));
  return { preReadyDiagnostics: 0, readyDelayMs: 3000, uniqueDiagnostics: 4, lateStdlibSelftests: latePython,
    uniqueStorageJobs: storageRequests.length, userRuns };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await verifyStartupWork()));
  await verifyOfficeViewIdle(main, production, process.argv.includes('--self-test'));
  if (process.argv.includes('--self-test')) {
    const mutants = [
      source.replace('      idle = false;', ''),
      source.replace('if (task.done) continue;', ''),
      source.replace('if (!task.available()) continue;', ''),
      source.replace('if (stopped || !idle) break;', 'if (stopped) break;'),
      source.replace('stopped = true;', 'stopped = false;'),
      source.replace('setTimer(begin, 3000)', 'setTimer(begin, 30000)'),
      source.replace('idle = false;\n      if (timer !== null) clearTimer(timer);', 'idle = false;'),
    ];
    for (const mutant of mutants) {
      const sandbox = { module: { exports: {} }, setTimeout, clearTimeout };
      vm.runInNewContext(mutant, sandbox);
      await assert.rejects(() => verifyStartupWork(main, sandbox.module.exports), `scheduler mutant ${mutants.indexOf(mutant) + 1}`);
    }
    const desktopProbes = /  if \(process\.env\.DSHM_DEVICE_FORM === 'desktop'\) \{\n    startupWork\.request\('pc-toolchain',[\s\S]*?\n  \}/.exec(main)[0];
    const requestMutants = [
      main.replace(desktopProbes, '').replace('  startupWork.markReady();', '  startupWork.markReady();\n' + desktopProbes),
      main.replace("startupWork.request('pc-deveco-wrappers'", "startupWork.request('wrong-wrapper'"),
      main.replace(/if \(process\.env\.DSHM_DEVICE_FORM === 'desktop'\) \{\s*startupWork\.request\('pc-toolchain'/,
        "if (true) { startupWork.request('pc-toolchain'"),
      main.replace("startupWork.request('pc-toolchain'", "startupWork.request('not-pc-toolchain'"),
      main.replace('  if (startupWork.stopped || controller.signal.aborted) return;', ''),
      main.replace("startupWork.request('python', ensurePythonBridge, pythonReady);", 'ensurePythonBridge();'),
      main.replace('    startupWork.stop();', ''),
      main.replace("startupWork.request('retire-workspace-writes'", "startupWork.request('retire-disabled'"),
      main.replace("startupWork.request('desktop-storage-binding'", "startupWork.request('binding-disabled'"),
      main.replace(/  if \(preparedStorageBinding !== undefined\) \{\n    startupWork\.request/, '  {\n    startupWork.request'),
    ];
    for (const mutant of requestMutants) await assert.rejects(() => verifyStartupWork(mutant));
    console.log(`self-test: ${mutants.length + requestMutants.length} mutants rejected`);
  }
  const started = performance.now();
  let ranAt = null;
  const measured = production.create();
  measured.request('measurement', () => { ranAt = performance.now(); });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(ranAt, null);
  const readyAt = performance.now();
  measured.markReady();
  await new Promise((resolve) => setTimeout(resolve, 3050));
  assert.notEqual(ranAt, null);
  assert(ranAt - readyAt >= 2950);
  measured.stop();
  console.log(JSON.stringify({ productionTimers: true, preReadyObservationMs: Math.round(readyAt - started), firstDiagnosticAfterReadyMs: Math.round(ranAt - readyAt) }));
  let activityAt = null;
  const active = production.create();
  active.request('measurement', () => { activityAt = performance.now(); });
  active.markReady();
  const activityReadyAt = performance.now();
  for (const time of [500, 1300, 2100, 2900]) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, activityReadyAt + time - performance.now())));
    active.activity();
  }
  const responseFinishedAt = performance.now();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(activityAt, null);
  assert(performance.now() - activityReadyAt >= 3000);
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.notEqual(activityAt, null);
  active.stop();
  console.log(JSON.stringify({ continuousActivityAt2900Ms: true, noDiagnosticAt3000Ms: true, firstDiagnosticAfterLastActivityMs: Math.round(activityAt - responseFinishedAt), noActivityFallbackIsNotIdleEvidence: true }));
}
