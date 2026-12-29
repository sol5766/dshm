import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createHostShell } from '../../../app/host-shell.cjs';
import { patchCoreRuntimeFixes } from '../../../app/dshm-runtime-fixes.cjs';
import { apply, enabled, vmDiagnostics } from '../lib/index.js';
import { UML_ASSETS } from '../lib/paths.js';
import uml from '../lib/uml-exec.cjs';
import rows from '../../../app/dshm-user-rows.js';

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
    DSHM_BASH_EXECUTABLE: '', DSHM_VM_LIBS: fixtureDir, DSHM_VM_RESFILE: fixtureDir };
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
  assert.equal(host.route, null);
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
  assert.equal(host.route.shell.path, join(fixtureDir, 'bin', 'bash'));
  assert.throws(() => runtime.spawn({ argv: ['bash', '-c', 'echo test'] }), /launch failed/);
  assert.equal(calls, 1);
  dispose();
  bash = false;
  start();
  assert.deepEqual(host.route.shell.argv, ['/system/bin/sh']);
});

test('explicit native-only and VM off skip probing; bogus probe output cannot select a shell', t => {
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
  assert.equal(host.route, null);
});

function sandboxFixture(fixtureDir) {
  const dir = join(fixtureDir, 'node_modules/@deepseek-ai/dsh-sandbox-local/lib');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'index.js');
  writeFileSync(file, '({\n\tasync confine(argv, policy, signal) {\n\t\tsignal?.throwIfAborted();\n\t\treturn "provider";\n\t}\n})');
  assert.equal(patchCoreRuntimeFixes({ coreDir: fixtureDir }), true);
  const code = readFileSync(file, 'utf8');
  assert.equal(patchCoreRuntimeFixes({ coreDir: fixtureDir }), true);
  assert.equal(readFileSync(file, 'utf8'), code);
  return runInNewContext(code, { process, globalThis });
}

test('workspace isolation fails closed without UML, even in tablet desktop mode', async t => {
  const { fixtureDir, start, dispose } = setup(t, () => ok('DSHM-SYSTEM-SH-OK'));
  const sandbox = sandboxFixture(fixtureDir);
  const request = mode => sandbox.confine(['bash', '-c', 'pwd'], { mode });
  start();
  await assert.rejects(request('workspace-write'), /工作区隔离/);
  assert.equal(await request('read-only'), 'provider');
  dispose();
  await assert.rejects(request('workspace-write'), /工作区隔离/);
  delete globalThis.__DSHM_HOST_SHELL__;
  await assert.rejects(request('workspace-write'), /工作区隔离/);
});

function installGuest(t, dir, profile = 'hostfs') {
  for (const asset of UML_ASSETS) writeFileSync(join(dir, asset.name), 'fixture');
  // No real kernel or workspace. A hostfs image must still be selected before a grant exists.
  t.mock.method(uml, 'umlStartupDecision', () => ({
    enabled: false, artifacts: { profile }, reason: 'test workspace unavailable',
  }));
}

test('native Bash wins over installed UML; confined commands and PTYs still require the guest', async t => {
  const { fixtureDir, start, runtime, dispose } = setup(t, () => ok('DSHM-BASH-OK'));
  installGuest(t, fixtureDir);
  const sandbox = sandboxFixture(fixtureDir);
  const original = runtime.spawn;
  start();
  const bash = join(fixtureDir, 'bin', 'bash');
  assert.equal((await runtime.terminalEnvironment()).defaultShell, bash);
  assert.equal(uml.umlStartupDecision.mock.callCount(), 0);
  const argv = ['bash', '-c', 'pwd'];
  const policy = { mode: 'workspace-write' };
  const script = { argv: ['bash', 'script.sh'] };
  assert.equal(runtime.spawn(script), script);
  const confined = await sandbox.confine(argv, policy);
  const tty = await sandbox.confine([bash, '-i'], policy);
  assert.deepEqual(runtime.spawn({ argv }).argv, [bash, '-c', 'pwd']);
  assert.deepEqual(confined.argv, ['/bin/bash', '-c', 'pwd']);
  assert.deepEqual(tty.argv, ['/bin/bash', '-i']);
  assert.throws(() => runtime.spawn({ argv: confined.argv }), /工作区/);
  const terminal = await runtime.spawnTerminal({ argv: tty.argv });
  let output = '';
  terminal.output.on('data', chunk => { output += chunk; });
  await terminal.write('pwd\n');
  await new Promise(resolve => setImmediate(resolve)); // UML reads input on its command queue.
  await terminal.terminate();
  assert.match(output, /UML 终端不可用/);
  assert.deepEqual((await runtime.spawnTerminal({ argv: ['bash', '-i'] })).argv, [bash, '-i']);
  assert.deepEqual(runtime.spawn({ argv }).argv, [bash, '-c', 'pwd']);
  dispose();
  assert.equal(runtime.spawn, original);
});

test('PC prefers verified zsh and uses the same default for its menu, SDK and commands', async t => {
  const seen = [];
  const { fixtureDir, start, runtime } = setup(t, (file, args) => {
    seen.push(file);
    assert.match(args.at(-1), /ZSH_VERSION/);
    return ok('DSHM-ZSH-OK');
  });
  installGuest(t, fixtureDir);
  delete process.env.DSHM_NATIVE_TERMINAL_ONLY;
  process.env.DSHM_ENTRY_MODULE = 'entry';
  process.env.DSHM_BASH_EXECUTABLE = '/usr/bin/zsh';
  const config = join(fixtureDir, 'cordis.patch.yml');
  writeFileSync(config, readFileSync(new URL('../../../profile/ondevice/cordis.patch.yml', import.meta.url)));
  rows.composeUserRows(fixtureDir);
  const seed = readFileSync(config, 'utf8');
  assert.match(seed, /shellPath: bash\b/);
  assert.doesNotMatch(seed, /shell: \{ path: \/usr\/bin\/zsh/);
  start();
  const zsh = '/usr/bin/zsh';
  assert.deepEqual(seen, [zsh]);
  assert.equal((await runtime.terminalEnvironment()).defaultShell, zsh);
  assert.equal(await runtime.resolveExecutable(zsh), zsh);
  assert.deepEqual((await runtime.spawnTerminal({ argv: [zsh, '-i'] })).argv, [zsh, '-i']);
  assert.deepEqual(runtime.spawn({ argv: ['bash', '-c', 'pwd'] }).argv, [zsh, '-c', 'pwd']);
  assert.equal(vmDiagnostics().terminal.backend, 'host-zsh');
});

test('no native shell: hostfs UML precedes system sh, including PC and before workspace grant', async t => {
  const seen = [];
  const { fixtureDir, runtime, start } = setup(t, file => {
    seen.push(file);
    return file === '/system/bin/sh' ? ok('DSHM-SYSTEM-SH-OK') : denied;
  });
  delete process.env.DSHM_NATIVE_TERMINAL_ONLY;
  process.env.DSHM_ENTRY_MODULE = 'entry';
  process.env.DSHM_BASH_EXECUTABLE = '/usr/bin/zsh';
  installGuest(t, fixtureDir);
  start();
  assert.equal(seen.includes('/system/bin/sh'), false);
  assert.equal(vmDiagnostics().terminal.backend, 'uml-command-mode');
  assert.equal((await runtime.terminalEnvironment()).defaultShell, '/bin/sh');
  assert.equal(await runtime.resolveExecutable('bash'), '/bin/bash');
  assert.throws(() => runtime.spawn({ argv: ['bash', '-c', 'pwd'] }), /工作区/);
});

test('a boot-only image cannot run workspace commands, fall back to sh before execution', async t => {
  const { fixtureDir, start, runtime } = setup(t, file => file === '/system/bin/sh' ? ok('DSHM-SYSTEM-SH-OK') : denied);
  installGuest(t, fixtureDir, 'boot-only');
  start();
  assert.equal((await runtime.terminalEnvironment()).defaultShell, '/system/bin/sh');
  assert.deepEqual(runtime.spawn({ argv: ['bash', '-c', 'pwd'] }).argv, ['/system/bin/sh', '-c', 'pwd']);
});
