import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { installFsProbeCache } from '../hostcore/app/fs-probe-cache.cjs';
import { bundledManifests } from './lib/bundled-manifests.mjs';

const pack = readFileSync(new URL('./pack-core.mjs', import.meta.url), 'utf8');
assert.match(pack, /!omissions\.has\(r\)[^{]*\{\s*const data = readFileSync\(full\);\s*manifests\.add\(r, data\);/);
assert.match(pack, /walk\(baseDir, ''\);\s*addEntry\(.*\/dshm-manifests-v1.bin`, manifests.encode\(\), false\);/);
const main = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
const begin = main.indexOf('  const finishManifestReads =');
const end = main.indexOf("  stage('BOOT_50_DSH_INIT'", begin);
assert(begin > 0 && end > begin);

const core = mkdtempSync(join(tmpdir(), 'dshm-manifests-'));
try {
  const key = 'node_modules/@scope/a/node_modules/b/package.json';
  const file = core + '/' + key;
  const snapshot = core + '/dshm-manifests-v1.bin';
  const index = bundledManifests();
  const text = '{"name":"只读"}\n';
  index.add(key, Buffer.from(text));
  for (const relative of ['profiles/a/package.json', 'package.json', 'node_modules/../package.json',
    'node_modules/a/test/package.json', 'node_modules/a/index.js']) index.add(relative, Buffer.from('bad'));
  index.add('node_modules/large/package.json', Buffer.alloc(65537));
  const good = index.encode();
  assert.deepEqual(JSON.parse(good.subarray(32)), [[key, text]]);
  const fs = {
    existsSync: () => false,
    readFileSync: (p, options) => options ? 'live' : Buffer.from('live'),
    writeFileSync() {}, renameSync() {},
  };
  const handle = installFsProbeCache({ fs, env: {} });
  const read = () => fs.readFileSync(file, 'utf8');
  assert.equal(handle.startManifestReads(core), undefined);
  writeFileSync(snapshot, good);
  assert.equal(installFsProbeCache({ fs: {}, env: { DSHM_FS_PROBE_CACHE: 'off' } }).startManifestReads(core), undefined);
  assert.equal(read(), 'live');
  const finish = handle.startManifestReads(core);
  assert.equal(read(), text);
  assert.equal(fs.existsSync(file), true);
  assert.equal(handle.startManifestReads(core), undefined);
  for (const p of [file.replace(core, core + '-other'), core + '/profiles/a/package.json',
    file.replace('/b/', '/a/../b/'), Buffer.from(file), pathToFileURL(file)]) {
    assert.equal(fs.readFileSync(p, 'utf8'), 'live');
  }
  assert.equal(fs.readFileSync(file, { encoding: 'utf8', flag: 'r+' }), 'live');
  assert.deepEqual(fs.readFileSync(file), Buffer.from('live'));
  fs.writeFileSync(core + '-home/lock', file);
  assert.equal(read(), text);
  assert.equal(finish(), 2);
  assert.equal(read(), 'live');
  assert.equal(fs.existsSync(file), false);
  for (const invalidate of [() => fs.writeFileSync(file, 'update'), () => fs.renameSync(core + '-tmp', file),
    () => fs.writeFileSync(Buffer.from(file), 'new'), () => fs.renameSync(core, core + '-old'), () => handle.clear()]) {
    const stop = handle.startManifestReads(core);
    assert.equal(read(), text);
    invalidate();
    assert.equal(read(), 'live');
    stop();
  }

  // Exercise the host's real switch and cleanup on both resolution and rejection.
  for (const [stamp, env, profile, active, fail] of [
    ['valid', {}, 'ondevice', true, false], ['valid', {}, 'ondevice', true, true],
    ['', {}, 'ondevice', false], ['valid', { DSHM_CORE_MANIFEST_CACHE: '0' }, 'ondevice', false],
    ['valid', { DSHM_PLATFORM: 'other' }, 'ondevice', false], ['valid', {}, 'other', false],
  ]) {
    const startup = runInNewContext('(async () => {\n' + main.slice(begin, end) + '\n})', {
      archiveStamp: stamp, CORE_DIR: core, PROFILE: profile, fsProbeCacheHandle: handle,
      process: { env: { DSHM_PLATFORM: 'ohos', ...env } }, refreshSettingsRevisionsOnly: false,
      stage() {}, diag() {}, environment: {}, args: [], profileBoot: { async runProfile() {
        assert.equal(read(), active ? text : 'live');
        if (fail) throw new Error('profile failed');
      } },
    });
    if (fail) await assert.rejects(startup(), /profile failed/);
    else await startup();
    assert.equal(read(), 'live');
  }
  const invalid = Buffer.from('[["../package.json","bad"]]');
  for (const broken of [good.subarray(1), Buffer.alloc(4194305),
    Buffer.concat([createHash('sha256').update(invalid).digest(), invalid])]) {
    writeFileSync(snapshot, broken);
    assert.equal(handle.startManifestReads(core), undefined);
    assert.equal(read(), 'live');
  }
  console.log('PASS bundled manifest selection, lifetime, invalidation, switches and fallback');
} finally {
  rmSync(core, { recursive: true, force: true });
}
