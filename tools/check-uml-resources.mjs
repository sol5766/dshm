#!/usr/bin/env node
/*
 * UML 资源配额与 guest 网络护栏门禁（2026-12-04）。
 *
 * 覆盖三件在真机报告里出现过的事：
 *   ① guest vCPU / 内存过去写死 1 核 / 512 MiB（`uml-worker.cjs`），高配机上白瞎；
 *      现在由 `uml-resources.cjs` 按宿主核数与 MemAvailable 动态取值，并且必须
 *      **确实下发进启动请求**（只改计算、不接参数是最容易漏的一步）。
 *   ② `git ls-remote` 挂起会堵死 UML 串行 bash 通道；guest git 包装必须带
 *      低速阈值 + timeout，且脚本本身 `sh -n` 通过。
 *   ③ 没有用过 UML 的设备不得静默预热（"不启动就不占用"）。
 *
 * Usage: node tools/check-uml-resources.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const { planUmlResources, MIN_CPUS, MAX_CPUS, MIN_MEMORY_MIB, MAX_MEMORY_MIB, DEFAULT_CPUS, DEFAULT_MEMORY_MIB } =
  require(join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/uml-resources.cjs'));
const umlSettings = require(join(ROOT, 'hostcore/app/dshm-uml-settings.cjs'));

let passed = 0;
const ok = (label) => { passed += 1; console.log(`  ok   ${label}`); };

/* ── ① 移动端固定配额 ─────────────────────────────────────────────────── */
const high = planUmlResources({ env: {}, parallel: 8, totalMib: 16000, availableMib: 4000 });
assert.equal(high.cpus, DEFAULT_CPUS, '移动端 UML 默认 vCPU 必须为 4');
assert.equal(high.memoryMib, DEFAULT_MEMORY_MIB, '移动端 UML 默认内存必须为 1024 MiB');
assert.equal(high.bytes, 1024 * 1024 * 1024);
assert.equal(high.tier, 'performance');
ok(`默认 → ${high.cpus} vCPU / ${high.memoryMib} MiB`);

const low = planUmlResources({ env: {}, parallel: 8, totalMib: 12000, availableMib: 1600 });
assert.equal(low.cpus, DEFAULT_CPUS);
assert.equal(low.memoryMib, DEFAULT_MEMORY_MIB);
ok(`低内存读数下仍保持 ${low.cpus} vCPU / ${low.memoryMib} MiB`);

const single = planUmlResources({ env: {}, parallel: 1, totalMib: 16000, availableMib: 6000 });
assert.equal(single.cpus, DEFAULT_CPUS, '单核读数不改变默认 4 vCPU');
ok('单核读数 → 仍为默认 4 vCPU');

const override = planUmlResources({
  env: { DSHM_UML_CPUS: '99', DSHM_UML_MEMORY_MIB: '99999' }, parallel: 8, totalMib: 16000, availableMib: 6000 });
assert.equal(override.cpus, MAX_CPUS, '越界覆盖必须夹到上限');
assert.equal(override.memoryMib, MAX_MEMORY_MIB, '越界内存覆盖必须夹到上限');
const custom = planUmlResources({
  env: { DSHM_UML_CPUS: '2', DSHM_UML_MEMORY_MIB: '2048' }, parallel: 8, totalMib: 16000, availableMib: 6000 });
assert.equal(custom.cpus, 2);
assert.equal(custom.memoryMib, 2048);
ok('显式覆盖仍受夹取，不把 VM 送进不可启动状态');

const unknown = planUmlResources({ env: {}, parallel: 4, totalMib: null, availableMib: null });
assert.equal(unknown.cpus, DEFAULT_CPUS);
assert.equal(unknown.memoryMib, DEFAULT_MEMORY_MIB);
ok('读不到内存读数时仍给出默认 4 vCPU / 1024 MiB');

/* ── ② 参数确实下发（不是只算了不用）────────────────────────────────── */
const worker = readFileSync(join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/uml-worker.cjs'), 'utf8');
assert.ok(worker.includes('cpu_count: requestedCpus'), 'worker 必须把动态 vCPU 写进启动请求');
assert.ok(worker.includes('guest_memory_bytes: requestedMemory'), 'worker 必须把动态内存写进启动请求');
assert.ok(!/cpu_count:\s*1,/.test(worker), '不得残留写死的 cpu_count: 1');
assert.ok(!/guest_memory_bytes:\s*512 \* 1024 \* 1024,/.test(worker), '不得残留写死的 512 MiB');
const exec = readFileSync(join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs'), 'utf8');
assert.ok(exec.includes('planUmlResources()'), 'uml-exec 必须调用配额计算');
assert.ok(exec.includes('cpuCount: resources.cpus') && exec.includes('guestMemoryBytes: resources.bytes'),
  '配额必须随 workerData 下发');
ok('动态 vCPU / 内存确实进入 UmlShellArgs，未残留写死值');

/* ── ③ guest git 网络护栏 ───────────────────────────────────────────── */
const begin = exec.indexOf('"cat > /usr/local/bin/git');
const endMark = "'DSHM_GIT_EOF',";
const end = exec.indexOf(endMark, begin) + endMark.length;
assert.ok(begin > 0 && end > begin, 'guest git 包装必须存在');
const script = Function(`return [${exec.slice(begin, end)}]`)().slice(1).join('\n');
for (const token of ['GIT_HTTP_LOW_SPEED_TIME', 'GIT_HTTP_LOW_SPEED_LIMIT', 'timeout "$budget"',
  'ls-remote', 'rc" = "124"', 'DSHM_GIT_DEBUG']) {
  assert.ok(script.includes(token), `guest git 包装缺少护栏：${token}`);
}
const dir = mkdtempSync(join(tmpdir(), 'dshm-git-wrapper-'));
const file = join(dir, 'git');
writeFileSync(file, script + '\n');
const syntax = spawnSync('sh', ['-n', file], { encoding: 'utf8' });
assert.equal(syntax.status, 0, `guest git 包装语法错误：${syntax.stderr}`);
// 执行生成的 shell；替换最终程序以观测参数，不依赖公网速度。
const probe = script.replaceAll('/usr/bin/git', 'fakegit');
const harness = 'fakegit() { printf "%s|%s|%s\\n" "$GIT_HTTP_LOW_SPEED_LIMIT" "$GIT_HTTP_LOW_SPEED_TIME" "$*"; return "${PROBE_RC:-0}"; }; timeout() { printf "budget=%s\\n" "$1"; shift; "$@"; };\n';
for (const [args, budget] of [[['ls-remote', 'origin', 'HEAD'], 90], [['-C', '/workspace', 'fetch', 'origin'], 1800]]) {
  const run = spawnSync('sh', ['-c', harness + probe, 'git', ...args], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(run.status, 0); assert.ok(run.stdout.includes(`budget=${budget}\n1000|60|${args.join(' ')}`));
}
const fail = spawnSync('sh', ['-c', harness + probe, 'git', 'push', 'origin'], { encoding: 'utf8', env: { PATH: process.env.PATH, PROBE_RC: '128', DSHM_GIT_TIMEOUT: '120', GIT_HTTP_LOW_SPEED_LIMIT: '10', GIT_HTTP_LOW_SPEED_TIME: '80' } });
assert.equal(fail.status, 128); assert.ok(fail.stdout.includes('budget=120\n10|80|push origin')); assert.ok(fail.stderr.includes('原始错误'));
ok('guest git 包装：探测与传输分档、弱网阈值、覆盖值及错误码均通过');

/* ── ④ 未使用过 UML 的设备不预热 ────────────────────────────────────── */
const index = readFileSync(join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/index.js'), 'utf8');
assert.ok(index.includes('if (!prewarmOff && prewarmSec > 0 && prewarmForced)'), '仅本次显式选择才允许预热');
assert.ok(!index.includes('usedBefore || prewarmForced'), '历史使用不能启动 guest');
assert.ok(index.includes('DSHM_UML_PREWARM=on 可强制'), '必须留下强制开启的口子并在日志里说明');
ok('未使用过 UML 的设备不预热（不启动不占用），仍可强制开启');

/* ── ⑤ 移动端可调 UML 资源：持久化 / 环境注入接线 / UI 分区 ───────────── */
{
  assert.equal(umlSettings.MIN_CPUS, MIN_CPUS);
  assert.equal(umlSettings.MAX_CPUS, MAX_CPUS);
  assert.equal(umlSettings.MIN_MEMORY_MIB, MIN_MEMORY_MIB);
  assert.equal(umlSettings.MAX_MEMORY_MIB, MAX_MEMORY_MIB);
  assert.equal(umlSettings.DEFAULT_CPUS, DEFAULT_CPUS);
  assert.equal(umlSettings.DEFAULT_MEMORY_MIB, DEFAULT_MEMORY_MIB);
  const base = mkdtempSync(join(tmpdir(), 'dshm-uml-settings-'));
  try {
    const home = join(base, 'home');
    const snap0 = umlSettings.snapshotSettings({ home, env: {}, form: 'phone' });
    assert.equal(snap0.supported, true);
    assert.equal(snap0.configured, false);
    assert.equal(snap0.cpus, 4); assert.equal(snap0.memoryMib, 1024);
    assert.equal(snap0.activeCpus, 4); assert.equal(snap0.activeMemoryMib, 1024);
    assert.equal(snap0.pendingRestart, false);
    assert.equal(umlSettings.supported === undefined, true); // 模块导出不含误命名变量
    assert.equal(umlSettings.normalizeSettings({ cpus: 0, memoryMib: 1024 }), null);
    assert.equal(umlSettings.normalizeSettings({ cpus: 7, memoryMib: 1024 }), null);
    assert.equal(umlSettings.normalizeSettings({ cpus: 2, memoryMib: 256 }), null);
    assert.equal(umlSettings.normalizeSettings({ cpus: 2, memoryMib: 4096 }), null);
    assert.equal(umlSettings.normalizeSettings({ cpus: 2.5, memoryMib: 1024 }), null);
    assert.deepEqual(umlSettings.normalizeSettings({ cpus: 2, memoryMib: 2048 }), { cpus: 2, memoryMib: 2048 });
    umlSettings.writeUmlSettings(home, { cpus: 2, memoryMib: 2048 });
    assert.deepEqual(umlSettings.readUmlSettings(home) && {
      cpus: umlSettings.readUmlSettings(home).cpus, memoryMib: umlSettings.readUmlSettings(home).memoryMib,
    }, { cpus: 2, memoryMib: 2048 });
    const pending = umlSettings.snapshotSettings({ home, env: {}, form: 'tablet' });
    assert.equal(pending.configured, true);
    assert.equal(pending.pendingRestart, true, '保存值与当前 env 不同必须提示重启');
    const active = umlSettings.snapshotSettings({
      home, env: { DSHM_UML_CPUS: '2', DSHM_UML_MEMORY_MIB: '2048' }, form: 'tablet',
    });
    assert.equal(active.pendingRestart, false, 'env 与保存值一致后不再提示重启');
    assert.equal(active.activeCpus, 2); assert.equal(active.activeMemoryMib, 2048);
    const clamped = umlSettings.activeResourceFromEnv({ DSHM_UML_CPUS: '99', DSHM_UML_MEMORY_MIB: '99999' });
    assert.equal(clamped.cpus, MAX_CPUS); assert.equal(clamped.memoryMib, MAX_MEMORY_MIB);
    const desktop = umlSettings.snapshotSettings({ home, env: {}, form: 'desktop' });
    assert.equal(desktop.supported, false);
    umlSettings.clearUmlSettings(home);
    assert.equal(umlSettings.readUmlSettings(home), null);

    const port = readFileSync(join(ROOT, 'hostruntime/src/main/ets/runtime/RuntimePort.ets'), 'utf8');
    const runtime = readFileSync(join(ROOT, 'hostruntime/src/main/ets/runtime/NodeRuntime.ets'), 'utf8');
    const main = readFileSync(join(ROOT, 'hostcore/app/main.js'), 'utf8');
    const settingsSrc = readFileSync(join(ROOT, 'hostcore/app/dshm-uml-settings.cjs'), 'utf8');
    const client = readFileSync(join(ROOT, 'hostcore/plugins/dshm-user-extensions/lib/client.js'), 'utf8');
    const place = readFileSync(join(ROOT, 'tools/place-host-app.mjs'), 'utf8');
    const sync = readFileSync(join(ROOT, 'tools/assert-resfile-sync.mjs'), 'utf8');
    assert.ok(port.includes("UML_RESOURCE_FILENAME: string = 'dshm-uml-resources.json'"));
    assert.ok(port.includes('function parseUmlResourceConfig'));
    assert.ok(port.includes('DSHM_UML_CPUS=${config.cpus}') && port.includes('DSHM_UML_MEMORY_MIB=${config.memoryMib}'));
    assert.ok(runtime.includes('readUmlResourceEnv(homeDir)') && runtime.includes('handheldShell ? this.readUmlResourceEnv(homeDir) : []'));
    assert.ok(runtime.includes('baseEnv.concat(umlResourceEnv)'));
    assert.ok(main.includes("require('./dshm-uml-settings.cjs')") && main.includes('umlSettings.registerUmlSettings(ctx'));
    assert.ok(settingsSrc.includes("path: '/dshm-uml/settings'"));
    assert.ok(client.includes("request('/dshm-uml/settings')") && client.includes("post('/dshm-uml/settings'"));
    assert.ok(client.includes('function UmlResourceSection') && client.includes("id: 'dshm-uml-resources'"));
    assert.ok(client.includes("form === 'phone' || form === 'tablet' || form === 'foldable'"));
    assert.ok(place.includes("FILES.push('dshm-uml-settings.cjs')") && sync.includes("'dshm-uml-settings.cjs'"));
    ok('移动端 UML 资源设置：持久化/校验/夹取/重启判定/ArkTS env 注入/UI 分区/清单全部接通');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

console.log(`\nPASS ${passed} 项：UML 固定配额（4 vCPU / 1024 MiB）/ 下发 / git 护栏 / 预热闸门 / 可调资源设置`);
