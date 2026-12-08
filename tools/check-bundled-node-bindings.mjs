import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wireBundledNodeBindings } from './lib/bundled-node-bindings.mjs';

const recipe = JSON.parse(readFileSync(new URL('../hostcore/core-recipe.json', import.meta.url)));
const core = process.argv[2] || `dist/core/work/dsh-core-${recipe.coreVersion}`;
const stage = mkdtempSync(join(tmpdir(), 'node-bindings-'));
try {
  for (const pkg of ['node-pty', 'koffi']) {
    cpSync(join(core, 'node_modules', pkg), join(stage, 'node_modules', pkg), { recursive: true });
  }
  wireBundledNodeBindings(stage);
  wireBundledNodeBindings(stage);
  for (const mode of ['success', 'denied', 'phone', 'tablet']) {
    execFileSync(process.execPath, ['-e', `
      const assert = require('node:assert/strict');
      const mode = process.argv[1];
      const mobile = ['phone', 'tablet'].includes(mode);
      Object.defineProperty(process, 'arch', {value: 'arm64'});
      const events = [];
      require('node:diagnostics_channel').subscribe('dshm.native-binding', event => events.push(event));
      const calls = [];
      process.dlopen = (mod, file) => {
        calls.push(file);
        if (mode !== 'success') throw Error('platform denied');
        mod.exports = { version: '3.2.1', type: () => ({size: 4}) };
      };
      for (const [pkg, library] of [['koffi', 'libkoffi.so'], ['node-pty', 'libpty.so']]) {
        const file = '/data/storage/el1/bundle/libs/arm64/' + library;
        if (mode === 'success') {
          const api = require(pkg);
          if (pkg === 'koffi') assert.equal(api.sizeof('int'), 4);
          else assert.equal(typeof api.spawn, 'function');
        } else if (mobile) {
          try { require(pkg); } catch {}
          assert.ok(!calls.includes(file));
          continue;
        } else assert.throws(() => require(pkg), /platform denied/);
        assert.equal(calls.at(-1), file);
        assert.deepEqual(events.at(-1), mode === 'success' ? {file, ok:true} : {file, ok:false, error:'platform denied'});
      }
      if (mobile) assert.equal(events.length, 0);
      else assert.equal(calls.length, 2);
      if (mode === 'success') import('koffi').then(api => {
        assert.equal(api.sizeof('int'), 4);
        assert.equal(calls.length, 2);
      });
    `, mode], { cwd: stage, env: { ...process.env, DSHM_PLATFORM: 'ohos',
      DSHM_DEVICE_FORM: ['phone', 'tablet'].includes(mode) ? mode : 'desktop', DSHM_NATIVE_LIBS: '/data/untrusted' } });
  }
  console.log('Bundled Node package entry points passed (desktop success/denial, phone, tablet).');
} finally {
  rmSync(stage, { recursive: true, force: true });
}
