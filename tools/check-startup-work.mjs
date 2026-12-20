import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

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
    resRoot: '/res',
    binDir: '/bin',
  });
  /*
   * 只把**单行** request 交给 vm 执行（多行闭包如 pc-deveco-wrappers / pc-toolchain 的
   * 首行不含闭合括号，拼进 vm 会语法错误）；PC 两条单独做文本断言，仍在生产代码里被检查。
   */
  const requestLines = text.split('\n').filter((line) => /^\s*startupWork\.request\(/.test(line));
  assert.equal(requestLines.filter((line) => /^\s*startupWork\.request\('pc-deveco-wrappers'/.test(line)).length, 1);
  assert.equal(requestLines.filter((line) => /^\s*startupWork\.request\('pc-toolchain'/.test(line)).length, 1);
  const requests = requestLines.filter((line) => /;\s*$/.test(line));
  /* 2026-12-02 D3：新增 `boot-summary` 一条（READY 后落阶段耗时摘要）。
     它属于"延后诊断"，不参与重活排程断言；这里把它排除，剩余 7 条仍按原顺序校验。 */
  const scheduleRequests = requests.filter((line) => !line.includes("'boot-summary'"));
  assert.equal(scheduleRequests.length, 7);
  assert.equal(requests.length, 8);
  assert.match(requests.join('\n'), /startupWork\.request\('boot-summary', \(\) => writeBootSummaryAfterReady\(readyElapsedMs\)/);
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
  const ready = text.indexOf('  startupWork.markReady();');
  assert(ready > text.indexOf('const result = await profileBoot.runProfile('));
  assert(ready > text.indexOf('  registerPythonHttpBridge(ctx);'));
  assert(ready > text.indexOf("  console.log('DSHM_READY '"));
  assert.match(text, /stopRequested = true;\s*startupWork\.stop\(\);/);
  assert.match(text, /if \(startupWork.stopped \|\| controller.signal.aborted\) return;/);
  assert.match(text, /res\.once\('finish',/);
  assert.match(text, /includes\('remote.mux'\)\) startupWork\.activity\(\)/);
  assert.match(text, /runtimeFacts\(\);\s*stage\('BOOT_42_NATIVE_READY'\);/);
  /* 2026-12-17：READY 后、markReady 前插入了 PC 专用 pc-toolchain 延后请求（仅 desktop）；
     scheduleNativeRuntimeFacts 与 markReady 之间允许该块，但仍要求二者顺序不变。 */
  assert.match(code, /scheduleNativeRuntimeFacts\(startupWork\);[\s\S]{0,900}?startupWork\.markReady\(\);/);
  assert.match(code, /startupWork\.request\('pc-toolchain', \(\) => pcToolchain\.probeAndRecordPcToolchain\(/);
  const transaction = text.indexOf('  globalThis.__dshmUpdateTransaction =');
  assert(transaction >= 0 && transaction < text.indexOf('const result = await profileBoot.runProfile('));
  vm.runInContext(requests.join('\n'), context);
  await flush();
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
  stdlib = true;
  vm.runInContext(requests.join('\n'), context);
  await flush();
  assert.deepEqual(calls, []);
  work.markReady();
  work.markReady();
  assert.equal(timers.size, 1);
  assert.deepEqual(calls, []);
  for (const timer of timers) timer.run();
  timers.clear();
  await flush();
  /* 2026-12-02 D3：READY 后多跑一条 boot-summary（诊断落盘），其余 5 条重活顺序不变。 */
  assert.deepEqual([...calls].sort(), ['boot-summary', 'exec', 'python', 'runtime', 'toolchain', 'toolchain-extract']);
  vm.runInContext(requests.join('\n'), context);
  work.markReady();
  await flush();
  assert.equal(calls.length, 6);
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
  return { preReadyDiagnostics: 0, readyDelayMs: 3000, uniqueDiagnostics: 4, lateStdlibSelftests: latePython, userRuns };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await verifyStartupWork()));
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
    for (const mutant of [
      main.replace('  if (startupWork.stopped || controller.signal.aborted) return;', ''),
      main.replace("startupWork.request('python', ensurePythonBridge, pythonReady);", 'ensurePythonBridge();'),
      main.replace('    startupWork.stop();', ''),
    ]) await assert.rejects(() => verifyStartupWork(mutant));
    console.log(`self-test: ${mutants.length + 3} mutants rejected`);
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
