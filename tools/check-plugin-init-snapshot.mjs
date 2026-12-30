import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { pluginSnapshotSource, preparePluginSnapshot, serializePluginRows } from './lib/plugin-init-snapshot.mjs';

const host = fs.readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
const pack = fs.readFileSync(new URL('./pack-core.mjs', import.meta.url), 'utf8');
assert.match(pack, /patchHmrStartupSnapshot\(STAGE\);[\s\S]*await preparePluginSnapshot\(STAGE\)[\s\S]*const packed = pack\(\);/);
const start = host.indexOf('function installPluginSnapshot(');
const end = host.indexOf('async function start()', start);
assert(start > 0 && end > start);
const helper = host.slice(start, end);
const enabled = { DSHM_PLATFORM: 'ohos', DSHM_WORKBENCH_STARTUP: '1' };
function fixture(core, env = {}, stamp = 'bundled', profile = 'ondevice') {
  const logs = [];
  const context = createContext({ core, stamp, fs, path, crypto, PROFILE: profile,
    diag: line => logs.push(line), process: { env: { ...enabled, ...env } } });
  runInContext(helper + '\ninstallPluginSnapshot(core, stamp);', context);
  return { context, logs, lookup: context.__dshmPluginSnapshot };
}

const original = `function parsePatchList(binName, file, content, label) {
	let parsed;
	try {
		parsed = parseEntryYaml(content);
	} catch (err) { throw err; }
	return parsed;
}`;
const patched = pluginSnapshotSource(original);
assert.notEqual(patched, original);
assert.equal(pluginSnapshotSource(patched), patched);
assert.equal(pluginSnapshotSource(patched, false), original);
for (const drift of [original + original, original.replace('parseEntryYaml', 'anotherParser')]) {
  assert.throws(() => pluginSnapshotSource(drift), /Review/);
}
const shared = { enabled: true };
for (const lossy of [[shared, shared], [undefined], [-0], [NaN], [Infinity], { invalid: true }]) {
  assert.equal(serializePluginRows(lossy), undefined);
}
const temp = fs.mkdtempSync(path.join(tmpdir(), 'dshm-plugin-init-'));
try {
  const name = 'node_modules/@deepseek-ai/dsh-base/cordis.patch.yml';
  const core = temp.split(path.sep).join('/');
  const file = core + '/' + name;
  const content = '- insert: []';
  const rows = [{ insert: [{ name: 'sample', disabled: { __jsExpr: 'ctx.disabled' } }] }];
  const snapshot = path.join(core, 'dshm-plugin-init-v1.bin');
  function encode(key, json) {
    const payload = Buffer.from(JSON.stringify([[key, content, json]]));
    return Buffer.concat([crypto.createHash('sha256').update(payload).digest(), payload]);
  }
  const bytes = encode(name, serializePluginRows(rows));
  assert.equal(fixture(core).lookup, undefined);
  // Minimal staged modules allow CI to exercise the actual packer without SDK
  // assets. One parser disagreement and a non-bundled package must stay out.
  const packages = path.join(temp, 'node_modules/@deepseek-ai');
  function write(relative, value) {
    const dest = path.join(packages, relative);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, value);
  }
  for (const pkg of ['dsh-base', 'dsh-web-app', 'external']) {
    write(pkg + '/package.json', JSON.stringify({ dsh: { bundle: { patch: 'cordis.patch.yml' } } }));
    write(pkg + '/cordis.patch.yml', pkg);
  }
  for (const pkg of ['dsh-app-boot', 'cordis-plugin-include']) {
    write(pkg + '/package.json', '{"type":"module"}');
  }
  write('cordis-plugin-include/lib/index.js', 'export const parseEntryYaml = content => [{ name: content }];');
  write('dsh-app-boot/lib/index.js', original + `
    import { join } from 'node:path';
    export const bundlePatchPaths = (dir, bundle) => [join(dir, bundle.patch)];
    export const loadOverlayPatches = () => [{ name: 'dsh-base' }];
  `);
  const boot = path.join(packages, 'dsh-app-boot/lib/index.js');
  assert.equal(await preparePluginSnapshot(temp), 1);
  assert(fs.readFileSync(boot, 'utf8').includes(patched));
  const built = fs.readFileSync(snapshot);
  assert.equal(await preparePluginSnapshot(temp), 1);
  assert.deepEqual(fs.readFileSync(snapshot), built);
  const compiled = fixture(core);
  assert.equal(compiled.lookup(file, 'dsh-base')[0].name, 'dsh-base');
  assert.equal(compiled.lookup(file.replace('dsh-base', 'dsh-web-app'), 'dsh-web-app'), undefined);
  assert.equal(compiled.lookup(file.replace('dsh-base', 'external'), 'external'), undefined);
  compiled.lookup.finish();

  for (const data of [bytes.subarray(1), Buffer.alloc(1024 * 1024 + 1), encode('../profile', '[]')]) {
    fs.writeFileSync(snapshot, data);
    assert.equal(fixture(core).lookup, undefined);
  }
  fs.writeFileSync(snapshot, encode(name, '{'));
  assert.equal(fixture(core).lookup(file, content), undefined);
  fs.writeFileSync(snapshot, bytes);
  for (const opts of [[{}, ''], [{}, 'bundled', 'other'], [{ DSHM_PLATFORM: 'other' }],
    [{ DSHM_WORKBENCH_STARTUP: '0' }], [{ DSHM_PLUGIN_SNAPSHOT: '0' }]]) {
    assert.equal(fixture(core, ...opts).lookup, undefined);
  }
  const { context, logs } = fixture(core);
  context.parseEntryYaml = text => {
    if (text === 'broken') throw new Error('parse failure');
    return 'live';
  };
  const parse = runInContext(patched + '\nparsePatchList', context);
  const read = (p = file, text = content) => parse('dsh', p, text, 'overlay');
  read()[0].insert[0].name = 'mutated';
  assert.equal(JSON.stringify(read()), JSON.stringify(rows));
  assert.equal(read(file, content + ' '), 'live');
  assert.equal(read(core + '/profiles/ondevice/cordis.patch.yml'), 'live');
  assert.equal(read(file.replace('dsh-base', 'user-plugin')), 'live');
  assert.throws(() => read(file, 'broken'), /parse failure/);
  context.__dshmPluginSnapshot.finish();
  assert.equal(read(), 'live');
  assert.deepEqual(logs, ['DSHM-PLUGIN-SNAPSHOT hits=2 files=1']);

  const begin = host.indexOf('  installPluginSnapshot(CORE_DIR, archiveStamp);');
  const stop = host.indexOf("  stage('BOOT_50_DSH_INIT'", begin);
  assert(begin > 0 && stop > begin);
  for (const reject of [false, true]) {
    Object.assign(context, { CORE_DIR: core, archiveStamp: 'bundled', environment: {}, args: [],
      stage() {}, fsProbeCacheHandle: null, profileBoot: { async runProfile() {
        assert.equal(JSON.stringify(read()), JSON.stringify(rows));
        if (reject) throw new Error('profile failed');
      } } });
    const result = runInContext('(async () => {\n' + host.slice(begin, stop) + '\n})()', context);
    if (reject) await assert.rejects(result, /profile failed/);
    else await result;
    assert.equal(context.__dshmPluginSnapshot, undefined);
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

if (process.argv.includes('--stage')) {
  const stage = path.resolve(process.argv[process.argv.indexOf('--stage') + 1]);
  const file = path.join(stage, 'node_modules/@deepseek-ai/dsh-app-boot/lib/index.js');
  const snapshot = path.join(stage, 'dshm-plugin-init-v1.bin');
  const source = fs.readFileSync(file, 'utf8');
  const bytes = fs.readFileSync(snapshot);
  assert.equal(pluginSnapshotSource(source), source);
  const boot = await import(pathToFileURL(file).href);
  const entries = JSON.parse(bytes.subarray(32));
  assert(entries.length > 0);
  const { lookup, logs } = fixture(stage.split(path.sep).join('/'));
  for (const [key, content, json] of entries) {
    const filename = path.join(stage, key);
    assert.equal(fs.readFileSync(filename, 'utf8'), content);
    const live = boot.loadOverlayPatches('dsh', filename);
    assert.deepEqual(JSON.parse(json), live);
    assert.equal(JSON.stringify(lookup(filename.split(path.sep).join('/'), content)), json);
  }
  lookup.finish();
  console.log('PASS real bundled overlay equivalence', logs[0]);
}
console.log('PASS plugin snapshot selection, fresh values, fallback, host cleanup and drift');
