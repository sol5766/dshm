import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// node tools/bench-home-patch.mjs <baseline-module> <candidate-module> <unpacked-core>
const [baseline, candidate, core, worker] = process.argv.slice(2);
if (worker) {
  const { sanitizeHomePatch } = createRequire(import.meta.url)(resolve(baseline));
  const counts = {};
  for (const key of ['existsSync', 'statSync', 'readdirSync', 'readFileSync']) {
    const original = fs[key];
    counts[key] = 0;
    fs[key] = function (...args) { counts[key]++; return original.apply(this, args); };
  }
  const start = performance.now();
  const result = sanitizeHomePatch(resolve(core), worker);
  const ms = performance.now() - start;
  assert.deepEqual(result, { quarantined: false });
  console.log(JSON.stringify({ ms, counts }));
} else {
  const dir = fs.mkdtempSync(join(tmpdir(), 'home-patch-bench-'));
  try {
    fs.writeFileSync(join(dir, 'cordis.patch.yml'), '# @deepseek-ai/dsh-app-boot\n');
    for (let i = 0; i < 8; i++) {
      for (const module of i % 2 ? [candidate, baseline] : [baseline, candidate]) {
        const run = spawnSync(process.execPath, ['--jitless', process.argv[1], module, candidate, core, dir], { encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        console.log(module, run.stdout.trim());
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
