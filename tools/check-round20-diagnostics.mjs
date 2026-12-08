import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { patchPcOutput } from './lib/patch-pc-output.mjs';
import { installResolveCache } from '../hostcore/app/resolve-cache.cjs';

const root = new URL('../', import.meta.url);
const main = fs.readFileSync(new URL('hostcore/app/main.js', root), 'utf8');
const recipe = JSON.parse(fs.readFileSync(new URL('hostcore/core-recipe.json', root)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round20-'));
try {
  const cache = installResolveCache({ coreDir: dir, homeDir: dir });
  assert.equal(cache.stats.enabled, true);
  fs.writeFileSync(cache.stats.cacheFile, '{}');
  const older = Array.from({ length: 12 }, (_, i) => path.join(dir, `resolve-cache-core${i}_24.0.0_137_1.json`));
  for (const [i, file] of older.entries()) {
    fs.writeFileSync(file, '{}');
    fs.utimesSync(file, i + 1, i + 1);
  }
  const other = path.join(dir, 'resolve-cache-notes.json');
  fs.writeFileSync(other, '{}');
  cache.flush('ready');
  assert.deepEqual(older.filter(file => fs.existsSync(file)), older.slice(-2));
  assert(fs.existsSync(cache.stats.cacheFile) && fs.existsSync(other));

  const logs = [];
  let wall = 0, mono = 0, tick;
  const watchdog = main.slice(main.indexOf('  let dshmLastTick'), main.indexOf('  if (typeof dshmWatchdog.unref'));
  vm.runInNewContext(watchdog, { Date: { now: () => wall }, process: { hrtime: { bigint: () => BigInt(mono) * 1000000n } },
    setInterval: fn => { tick = fn; }, diag: line => logs.push(line), dshmJsTid: 1, dshmRingDump() {} });
  wall = 45000; mono = 1000; tick();
  wall += 2339; mono += 2339; tick();
  assert.match(logs[0], /^SUSPEND /);
  assert.match(logs[1], /^LOOP-GAP 2339ms/);

  const context = vm.createContext({ fs, path, process, HOME_DIR: dir, bootStage: 'BOOT_50', diag() {},
    console: { error() {} }, userRows: { writeBootFailMarker() {} }, startupWork: { stop() {} } });
  const functions = main.slice(main.indexOf('function fail(msg)'), main.indexOf('\n/**', main.indexOf('function dumpBootFailure')));
  await vm.runInContext(functions + '\nasync function start() { fail("fixture"); }\n' + main.slice(main.lastIndexOf('start().catch(')), context);
  const failures = fs.readdirSync(dir).filter(name => name.startsWith('boot-fail-'));
  assert.equal(failures.length, 1);
  const snapshot = JSON.parse(fs.readFileSync(path.join(dir, failures[0])));
  assert.equal(snapshot.stage, 'BOOT_50');
  assert.match(snapshot.reason, /fixture/);

  const tree = `dist/core/work/dsh-core-${recipe.coreVersion}/node_modules/@deepseek-ai/`;
  const grepSource = fs.readFileSync(new URL(tree + 'dsh-tool-fs-search/lib/index.js', root), 'utf8');
  const pack = fs.readFileSync(new URL('tools/pack-core.mjs', root), 'utf8');
  const formatter = grepSource.slice(grepSource.indexOf('function formatRetainedGrep('),
    grepSource.indexOf('\n}', grepSource.indexOf('function formatRetainedGrep(')) + 2);
  const grepPatch = pack.slice(pack.indexOf('  const emptyGrep ='), pack.indexOf('\n', pack.indexOf('  t = t.replace(emptyGrep')));
  const patched = formatter.includes('binary content may be skipped') ? formatter :
    vm.runInNewContext(grepPatch + '\nt', { t: formatter, die: assert.fail });
  assert.match(vm.runInNewContext(patched + '\nformatRetainedGrep({seen: 0})'), /binary content may be skipped/);
  const nodeCli = main.match(/nodeCli: (\{\s*\.\.\.NODE_CLI_STATUS,[\s\S]*?\n\s*\}),/)[1];
  const facts = vm.runInNewContext(`(${nodeCli})`, { NODE_CLI_STATUS: { requested: false, ready: false },
    bundledNodeCliStatus: { ready: true, file: '/bin/node' } });
  assert.equal(facts.scope, 'profile');
  assert.equal(facts.ready, false);
  assert.equal(facts.bundled.ready, true);
  const probe = main.slice(main.indexOf('function probeBundlePty()'), main.indexOf('function deferNativeRuntimeFacts()'));
  for (const error of [null, new Error('missing dependency'), new Error('symbol not found')]) {
    const calls = [];
    const record = vm.runInNewContext(probe + '\nprobeBundlePty()', { require(file) {
      calls.push(file);
      if (error) throw error;
    } });
    assert.deepEqual(calls, ['/data/storage/el1/bundle/libs/arm64/libpty.so']);
    assert.equal(record.ok, !error);
    assert.equal(record.name, 'bundle-dlopen');
    assert.equal(record.path, calls[0]);
    if (error) assert(record.note.includes(error.message));
  }
  // 【P0 探针恢复（复测 dshm.14）】sandbox-dlopen 不再恒"未探测"：
  //   · 默认（DSHM_PTY_DLOPEN_PROBE 未开）：不 dlopen、ok=null，note 提示开关；
  //   · 开着：process.dlopen 直测数据目录 pty.node（绕开原生库重定向），
  //     ok 随成败，note 必须带可 dlopen 白名单（包内 libs/arm64）。
  for (const enabled of [false, true]) {
    for (const denied of [false, true]) {
      const calls = [];
      const file = path.join(dir, 'node_modules/node-pty/prebuilds/openharmony-arm64/pty.node');
      const record = vm.runInNewContext(probe + '\nprobeSandboxPty()', { path, CORE_DIR: dir,
        process: { env: { DSHM_PTY_DLOPEN_PROBE: enabled ? 'on' : '' }, dlopen(mod, target) {
          calls.push(target);
          if (denied) throw new Error('access denied');
        } } });
      assert.deepEqual(calls, enabled ? [file] : []);
      assert.equal(record.name, 'sandbox-dlopen');
      assert.equal(record.path, file);
      if (!enabled) {
        assert.equal(record.ok, null);
        assert.match(record.note, /DSHM_PTY_DLOPEN_PROBE=on/);
      } else {
        assert.equal(record.ok, !denied);
        assert.match(record.note, /\/data\/storage\/el1\/bundle\/libs\/arm64/);
        if (denied) assert.match(record.note, /access denied/);
      }
    }
  }
  const summary = main.slice(main.indexOf('function writeBootSummaryAfterReady('), main.indexOf('\nfunction writeBootSummary('));
  assert.equal(vm.runInNewContext(summary + '\nwriteBootSummaryAfterReady(17277).totalMs',
    { writeBootSummary: info => info, BOOT_STAGES: {} }), 17277);
  const source = fs.readFileSync(new URL(tree + 'dsh-subprocess-local/lib/output.js', root), 'utf8');
  assert.match(source, /DSHM_PC_OUTPUT_LINES/, 'staged runner collector is missing the PC line limit');
  assert.equal(patchPcOutput(source), source);
  const { OutputCollector } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  for (const [text, tail, limit] of [
    ['\n'.repeat(200), '\n'.repeat(200), 64000],
    ['昔\r\n'.repeat(100) + '新\r\n'.repeat(200), '新\r\n'.repeat(200), 64000],
    ['\n'.repeat(401) + '\n'.repeat(198) + '尾', '\n'.repeat(199) + '尾', 64000],
    ['x'.repeat(64000) + '\nEND', 'x'.repeat(63996) + '\nEND', 64000],
    ['\n'.repeat(300) + '😀END', 'END', 5],
  ]) {
    const out = new OutputCollector(limit, 'stdout', { dir, maxBytes: 100000, onFailure: assert.fail });
    const bytes = Buffer.from(text);
    for (let i = 0; i < bytes.length; i += 13) out.push(bytes.subarray(i, i + 13));
    const result = out.finalize();
    assert.equal(result.text, tail);
    assert.equal(out.readFrom(0).text, tail);
    assert.equal(out.readFrom(0).nextOffset, bytes.length);
    assert.equal(result.truncated, text !== tail);
    if (text !== tail) {
      assert.equal(fs.readFileSync(result.spillPath, 'utf8'), text);
    } else assert.equal(result.spillPath, undefined);
  }
  const capped = new OutputCollector(64000, 'stderr', { dir, maxBytes: 500, onFailure: assert.fail });
  capped.push(Buffer.from('\n'.repeat(201)));
  const first = capped.readFrom(0);
  assert(first.lossy && fs.existsSync(first.spillPath));
  capped.push(Buffer.alloc(300, 65));
  assert.equal(capped.readFrom(first.nextOffset).text, 'A'.repeat(300));
  assert.equal(capped.finalize().spillPath, undefined);
  assert(!fs.existsSync(first.spillPath));
  console.log('PASS cache retention, watchdog, fatal snapshot, READY timing, CLI facts, bundle probe, grep wording, PC output and spill');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
