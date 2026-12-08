import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Arguments: unpacked core, baseline user-rows module, candidate user-rows module.
const [stage, baseline, candidate] = process.argv.slice(2).map(p => resolve(p));
const root = fs.mkdtempSync(join(tmpdir(), 'profile-ready-'));
try {
  const version = JSON.parse(fs.readFileSync(join(stage, 'dshm-core.json'))).coreVersion;
  const core = join(root, version);
  fs.symlinkSync(stage, core, 'dir');
  const app = join(root, 'app');
  fs.cpSync(resolve('hostcore/app'), app, { recursive: true });
  for (const arm of [baseline, candidate, candidate, baseline, baseline, candidate, candidate, baseline]) {
    const home = join(root, 'home');
    const packages = join(home, 'profiles/ondevice/node_modules');
    fs.mkdirSync(packages, { recursive: true });
    // Isolated package links exercise the preflight without modifying the staged core.
    for (const name of fs.readdirSync(join(stage, 'node_modules')).sort()) {
      if (name.startsWith('.') || name.startsWith('@')) continue;
      const source = join(stage, 'node_modules', name);
      if (fs.existsSync(join(source, 'package.json'))) fs.symlinkSync(source, join(packages, name), 'dir');
    }
    fs.writeFileSync(join(home, 'cordis.patch.yml'), '[]\n');
    fs.copyFileSync(arm, join(app, 'dshm-user-rows.js'));
    const start = performance.now();
    const child = spawn(process.execPath, ['--jitless', '--expose-internals', join(app, 'main.js')], {
      cwd: root, stdio: 'ignore', env: { ...process.env, DSHM_CORE_DIR: core, DSHM_HOME: home,
        DSHM_SANDBOX_HOME: home, DSHM_PROFILE: 'ondevice', DSHM_PORT: '32875' },
    });
    const exited = new Promise(r => child.once('exit', r));
    try {
      const ready = join(home, 'host-ready.json');
      while (!fs.existsSync(ready)) {
        assert(child.exitCode === null && performance.now() - start < 90000, 'Host failed to publish URL');
        await delay(10);
      }
      const ms = Math.round(performance.now() - start);
      assert(JSON.parse(fs.readFileSync(ready)).token);
      console.log(arm === baseline ? 'baseline' : 'candidate', ms);
    } finally {
      child.kill('SIGKILL');
      await exited;
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
