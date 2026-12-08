import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const recipe = JSON.parse(fs.readFileSync('hostcore/core-recipe.json'));
const stage = resolve(`dist/core/work/dsh-core-${recipe.coreVersion}`);
const root = fs.mkdtempSync(join(tmpdir(), 'facts-startup-'));
try {
  const core = join(root, JSON.parse(fs.readFileSync(join(stage, 'dshm-core.json'))).coreVersion);
  fs.symlinkSync(stage, core, 'dir');
  const home = join(root, 'home');
  fs.mkdirSync(home);
  fs.writeFileSync(join(home, 'cordis.patch.yml'), '[]\n');
  const file = join(home, 'runtime-facts.json');
  fs.writeFileSync(file, '{"stale":true}');
  const host = spawn(process.execPath, ['--jitless', '--expose-internals', resolve('hostcore/app/main.js')], {
    cwd: root, stdio: 'ignore', env: { ...process.env, DSHM_CORE_DIR: core, HOME: root,
      DSHM_HOME: home, DSHM_SANDBOX_HOME: home, DSHM_PROFILE: 'ondevice', DSHM_PORT: '32879' },
  });
  const exited = new Promise(resolve => host.once('exit', resolve));
  try {
    let initial;
    const deadline = Date.now() + 45000;
    for (;;) {
      assert(host.exitCode === null && Date.now() < deadline, 'Host did not publish startup and deferred runtime facts');
      const facts = JSON.parse(fs.readFileSync(file));
      if (facts.pid === host.pid) {
        assert.deepEqual(Object.keys(facts).sort(), ['pid', 'runtime', 'source', 'startedAt', 'updatedAt']);
        assert.equal(facts.source, join(home, 'host-ready.json'));
        if (!initial) {
          assert.equal(facts.runtime.natives.length, 0);
          initial = facts;
        } else if (facts.runtime.natives.some(probe => probe.name === 'sharp')) {
          assert.equal(facts.startedAt, initial.startedAt);
          assert(facts.updatedAt > initial.updatedAt);
          console.log('PASS stale snapshot replaced on Host startup and refreshed after deferred probes');
          break;
        }
      }
      await delay(20);
    }
  } finally { host.kill('SIGKILL'); await exited; }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
