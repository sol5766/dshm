#!/usr/bin/env node
/**
 * 回归门禁：OTel 打包分块不能丢 ExecutionEnvironmentCollector；遥测插件失败不能触发
 * 全量紧急抢备；紧急备份轮换默认只留最近 1 份并支持总大小上限。
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { splitExecutionEnvironment } from './lib/profile-plugin-startup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const rescueDir = join(root, 'hostcore/plugins/dshm-boot-rescue/lib');

/* 1) OTel 懒加载分块：ExecutionEnvironmentCollector 必须留在 entry，不能只待在 reporters 中。 */
{
  const entry = 'import { Service } from "@deepseek-ai/cordis";\n//#region lib/types/index.js\nvar OTel = class {};\n';
  const reporters = [
    'import { addAbortListener } from "node:events";',
    '//#region lib/types/transport.js',
    'function createLogExporter() {}',
    '//#endregion',
    '//#region lib/types/probe.js',
    'function probeShell() {}',
    '//#endregion',
    '//#region lib/types/execution-environment.js',
    'var ExecutionEnvironmentCollector = class {};',
    '//#endregion',
    '//#region lib/types/session-log.js',
    'class SessionLogReporter {}',
    '//#endregion',
    'export { EventLogReporter, SessionLogReporter };',
    '',
  ].join('\n');
  const split = splitExecutionEnvironment(entry, reporters);
  assert(split.entry.includes('ExecutionEnvironmentCollector') && split.entry.includes('function probeShell()'));
  assert(!split.reporters.includes('ExecutionEnvironmentCollector') && !split.reporters.includes('lib/types/probe.js'));
  assert(split.reporters.includes('createLogExporter') && split.reporters.includes('SessionLogReporter'));
  assert(split.entry.includes('//#region lib/types/index.js\nvar OTel'));
  assert.throws(() => splitExecutionEnvironment(entry, 'no regions'), /unexpected execution-environment layout/);
}

/* 2) 遥测/非关键失败只诊断，不触发紧急抢备；真正影响启动的失败仍触发。 */
const service = await import(pathToFileURL(join(rescueDir, 'backup-service.js')).href);
const loaderOf = (entries) => ({
  async await() {},
  entries() { return entries; },
});
const failed = (id, name) => ({ options: { id, name }, fiber: { state: 3 } });
const noFiber = (id, name) => ({ options: { id, name } });

const telemetryScan = service.scanHostLoaderEntries(loaderOf([
  failed('otel', '@deepseek-ai/dsh-otel'),
  failed('session-telemetry-otel', '@deepseek-ai/dsh-session-telemetry-otel'),
  noFiber('pending-plugin', 'pending-plugin'),
]));
assert.equal(telemetryScan.ok, true);
assert.equal(telemetryScan.failedEntries.length, 0, 'telemetry failures must not enter critical failedEntries');
assert.equal(telemetryScan.nonCriticalFailedEntries.length, 2);
assert.equal(telemetryScan.noFiberEntries.length, 1);
assert.equal(telemetryScan.failedCount, 0);
assert.equal(telemetryScan.nonCriticalFailedCount, 2);

const criticalScan = service.scanHostLoaderEntries(loaderOf([
  failed('otel', '@deepseek-ai/dsh-otel'),
  failed('subprocess', '@deepseek-ai/dsh-subprocess-local'),
]));
assert.equal(criticalScan.failedEntries.length, 1);
assert.equal(criticalScan.failedEntries[0].id, 'subprocess');
assert.equal(criticalScan.nonCriticalFailedEntries.length, 1);

function fakeRuntime(entries) {
  return {
    ctx: { get: (name) => (name === 'loader' ? loaderOf(entries) : undefined) },
    logger: { error() {}, info() {} },
    diag: { loader: 'pending' },
    config: { emergency: { enabled: true, minIntervalMs: 600000, maxTotalBytes: 256 * 1024 * 1024 }, __autoWritePaused: false },
    state: {},
    bootId: 'boot-test',
    readOnly: true,
    writeBlocked: false,
    job: null,
    paths: { statePath: '/nonexistent/state.json', backupDir: '/nonexistent/backups' },
  };
}

{
  const runtime = fakeRuntime([failed('otel', '@deepseek-ai/dsh-otel'), noFiber('pending-plugin', 'pending-plugin')]);
  const result = await service.detectHostSidePluginFailuresForTests(runtime);
  assert.equal(result.decision, 'diagnostic-only');
  assert.equal(result.triggerSource, null);
  assert.equal(runtime.state.lastPluginFailure.decision, 'diagnostic-only');
  assert.match(runtime.state.lastPluginFailure.reason, /遥测\/非关键/);
  assert.equal(runtime.state.lastPluginFailure.failedEntries.length, 0);
  assert.equal(runtime.state.lastPluginFailure.nonCriticalFailedEntries.length, 1);
  assert.equal(runtime.state.lastPluginFailure.emergency, null);
}
{
  const runtime = fakeRuntime([failed('subprocess', '@deepseek-ai/dsh-subprocess-local')]);
  const result = await service.detectHostSidePluginFailuresForTests(runtime);
  assert.equal(result.decision, 'triggered');
  assert.equal(result.triggerSource, 'host-loader-failure');
  assert.equal(runtime.state.lastPluginFailure.decision, 'triggered');
  assert.equal(runtime.state.lastPluginFailure.failedEntries.length, 1);
  assert.equal(runtime.state.lastPluginFailure.emergency.started, false);
  assert.match(runtime.state.lastPluginFailure.emergency.reason, /只读状态/);
}
{
  const runtime = fakeRuntime([noFiber('pending-plugin', 'pending-plugin')]);
  const result = await service.detectHostSidePluginFailuresForTests(runtime);
  assert.equal(result.decision, 'diagnostic-only');
  assert.match(runtime.state.lastPluginFailure.reason, /only no-fiber|只有 no-fiber/);
}

/* 3) 紧急备份轮换：默认只留 1 份、总大小上限生效、手动备份永不删除。 */
const backup = await import(pathToFileURL(join(rescueDir, 'backup.js')).href);
const dir = mkdtempSync(join(tmpdir(), 'dshm-emergency-rotate-'));
try {
  const makeBackup = (name, size, mtimeSec) => {
    const file = join(dir, name);
    writeFileSync(file, Buffer.alloc(size, 1));
    writeFileSync(file + '.sha256', '0'.repeat(64) + '  ' + name + '\n');
    utimesSync(file, mtimeSec, mtimeSec);
    return file;
  };
  const oldest = makeBackup('dshm-backup-emergency-20261217-072733-old.zip', 100, 1000);
  const middle = makeBackup('dshm-backup-emergency-20261218-055652-mid.zip', 80, 2000);
  const newest = makeBackup('dshm-backup-emergency-20261218-062756-new.zip', 50, 3000);
  const manual = makeBackup('dshm-backup-manual-20261218-070000-user.zip', 40, 4000);
  const runtime = {
    paths: { backupDir: dir },
    config: { keepEmergency: 1, emergency: { maxTotalBytes: 256 * 1024 * 1024 } },
    logger: { info() {}, error() {} },
  };
  const defaultRotation = await backup.rotateBackups(runtime, 'emergency');
  assert.equal(defaultRotation.removed.length, 2);
  assert.equal(defaultRotation.failed.length, 0);
  assert(!existsSync(oldest) && !existsSync(middle));
  assert(existsSync(newest) && existsSync(newest + '.sha256') && existsSync(manual));
  assert(!existsSync(oldest + '.sha256') && !existsSync(middle + '.sha256'));

  // 指定保留多份时，总大小上限仍会裁掉最旧的一份（最新一份始终保留）。
  const capDir = mkdtempSync(join(tmpdir(), 'dshm-emergency-cap-'));
  try {
    const mk = (name, size, mtimeSec) => {
      const file = join(capDir, name);
      writeFileSync(file, Buffer.alloc(size, 1));
      writeFileSync(file + '.sha256', '0'.repeat(64) + '  ' + name + '\n');
      utimesSync(file, mtimeSec, mtimeSec);
      return file;
    };
    const a = mk('dshm-backup-emergency-1-old.zip', 60, 1000);
    const b = mk('dshm-backup-emergency-2-mid.zip', 60, 2000);
    const c = mk('dshm-backup-emergency-3-new.zip', 60, 3000);
    const capRuntime = {
      paths: { backupDir: capDir },
      config: { keepEmergency: 5, emergency: { maxTotalBytes: 120 } },
      logger: { info() {}, error() {} },
    };
    const capped = await backup.rotateBackups(capRuntime, 'emergency');
    assert.equal(capped.removed.length, 1);
    assert(!existsSync(a) && existsSync(b) && existsSync(c));
  } finally {
    rmSync(capDir, { recursive: true, force: true });
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

/* 4) 配置默认值与启动时轮换接线（源码级防回退）。 */
const serviceSource = readFileSync(join(rescueDir, 'backup-service.js'), 'utf8');
assert.match(serviceSource, /keepEmergency:\s*1,/);
assert.match(serviceSource, /maxTotalBytes:\s*256 \* 1024 \* 1024/);
assert.match(serviceSource, /rotateBackups\(runtime,\s*"emergency"\)\.catch/);

console.log('PASS otel split, telemetry diagnostic-only, critical trigger, emergency rotation cap');
