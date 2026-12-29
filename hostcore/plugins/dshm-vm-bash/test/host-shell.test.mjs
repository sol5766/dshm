import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createHostShell } from '../../../app/host-shell.cjs';
import { patchCoreRuntimeFixes } from '../../../app/dshm-runtime-fixes.cjs';
import { apply, enabled, vmDiagnostics } from '../lib/index.js';

const ok = stdout => ({ status: 0, stdout: stdout + '\n' });
const denied = { status: null, error: { code: 'EPERM' } };
function setup(t, spawn) {
  const fixtureDir = mkdtempSync(join(tmpdir(), 'dshm-shell-'));
  const cleanups = [];
  const env = process.env;
  const host = createHostShell(fixtureDir, spawn);
  const original = globalThis.__DSHM_HOST_SHELL__;
  globalThis.__DSHM_HOST_SHELL__ = host;
  process.env = { ...env, DSHM_PLATFORM: 'ohos', DSHM_ENTRY_MODULE: 'tablet',
    DSHM_DEVICE_FORM: 'desktop', DSHM_NATIVE_TERMINAL_ONLY: '0', DSHM_VM_BASH: '',
    DSHM_VM_LIBS: fixtureDir, DSHM_VM_RESFILE: fixtureDir };
  const runtime = {
    spawn: spec => spec, spawnTerminal: async spec => spec,
    terminalEnvironment: async () => ({ defaultShell: 'original' }),
    resolveExecutable: async cmd => 'original/' + cmd,
  };
  const dispose = () => { while (cleanups.length) cleanups.pop()(); };
  t.after(() => {
    dispose();
    process.env = env;
    if (original) globalThis.__DSHM_HOST_SHELL__ = original;
    else delete globalThis.__DSHM_HOST_SHELL__;
    rmSync(fixtureDir, { recursive: true, force: true });
  });
  return { host, fixtureDir, runtime, dispose,
    start: () => apply({ subprocess: runtime, effect: fn => cleanups.push(fn()) }) };
}

test('tablet: reuse the verified relay for commands and the default PTY', async t => {
  let count = 0;
  const { host, runtime, start, dispose } = setup(t, file => {
    if (file !== '/system/bin/toybox') return denied;
    count++;
    return ok('DSHM-RELAY-SH-OK');
  });
  const original = runtime.spawn;
  start();
  host.relayProbe();
  assert.equal(count, 1);
  assert.equal(vmDiagnostics().terminal.backend, 'host-sh');
  const relay = ['/system/bin/toybox', 'env', '/system/bin/sh'];
  const cmd = 'printf "%s" "one two"\necho "$PWD"';
  const spec = { argv: ['bash', '-c', cmd], cwd: '/work dir', signal: new AbortController().signal,
    env: { LANG: 'C' }, stdio: { stdin: { data: 'abc' } } };
  assert.deepEqual(runtime.spawn(spec), { ...spec, argv: [...relay, '-c', cmd] });
  const { defaultShell } = await runtime.terminalEnvironment();
  assert.equal(await runtime.resolveExecutable(defaultShell), '/system/bin/sh');
  await assert.rejects(runtime.resolveExecutable('bash'), { name: 'SubprocessExecutableNotFoundError' });
  assert.equal(await runtime.resolveExecutable('git'), 'original/git');
  const tty = { argv: [defaultShell, '-i'], cols: 80, rows: 24 };
  assert.deepEqual(await runtime.spawnTerminal(tty), { ...tty, argv: [...relay, '-i'] });
  for (const other of [{ ...spec, stdio: { control: 'pipe' } }, { argv: ['bash', 'script'] },
    { argv: ['python', '-c', cmd] }, { argv: ['/custom/bash', '-c', cmd] }]) {
    assert.equal(runtime.spawn(other), other);
  }
  dispose();
  assert.equal(runtime.spawn, original);
  assert.equal(host.active, null);
});

test('phone: verified Bash wins, otherwise direct sh; never replay a failed command', t => {
  let bash = true;
  const { host, runtime, start, dispose, fixtureDir } = setup(t, file => {
    if (file === '/system/bin/sh') return ok('DSHM-SYSTEM-SH-OK');
    return bash ? ok('DSHM-BASH-OK') : denied;
  });
  process.env.DSHM_DEVICE_FORM = process.env.DSHM_ENTRY_MODULE = 'phone';
  let calls = 0;
  runtime.spawn = () => { calls++; throw new Error('launch failed'); };
  start();
  assert.equal(host.active.path, join(fixtureDir, 'bin', 'bash'));
  assert.throws(() => runtime.spawn({ argv: ['bash', '-c', 'echo test'] }), /launch failed/);
  assert.equal(calls, 1);
  dispose();
  bash = false;
  start();
  assert.deepEqual(host.active.argv, ['/system/bin/sh']);
});

test('native PC, disabled VM, installed UML and unverified probes are left alone', t => {
  let probes = 0;
  const { runtime, host, start } = setup(t, () => { probes++; return ok('unknown command'); });
  const original = runtime.spawn;
  process.env.DSHM_NATIVE_TERMINAL_ONLY = '1';
  start();
  process.env.DSHM_NATIVE_TERMINAL_ONLY = '0';
  process.env.DSHM_VM_BASH = 'off';
  start();
  process.env.DSHM_VM_BASH = '';
  assert.equal(enabled(process.env, { assets: () => ({ ok: true }) }).enabled, true);
  assert.equal(probes, 0);
  start();
  assert.ok(probes > 0);
  assert.equal(runtime.spawn, original);
  assert.equal(host.active, null);
});

test('workspace confinement cannot silently become host access when UML is missing', async t => {
  const { fixtureDir, start, dispose } = setup(t, () => ok('DSHM-SYSTEM-SH-OK'));
  process.env.DSHM_DEVICE_FORM = 'tablet';
  const dir = join(fixtureDir, 'node_modules/@deepseek-ai/dsh-sandbox-local/lib');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'index.js');
  writeFileSync(file, '({\n\tasync confine(argv, policy, signal) {\n\t\tsignal?.throwIfAborted();\n\t\treturn "provider";\n\t}\n})');
  assert.equal(patchCoreRuntimeFixes({ coreDir: fixtureDir }), true);
  const code = readFileSync(file, 'utf8');
  assert.equal(patchCoreRuntimeFixes({ coreDir: fixtureDir }), true);
  assert.equal(readFileSync(file, 'utf8'), code);
  const sandbox = runInNewContext(code, { process, globalThis });
  const request = mode => sandbox.confine(['bash', '-c', 'pwd'], { mode });
  start();
  await assert.rejects(request('workspace-write'), /工作区隔离/);
  assert.equal(await request('read-only'), 'provider');
  dispose();
  assert.equal((await request('workspace-write')).enforcement, 'full');
});
