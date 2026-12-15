import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join as nativeJoin, posix, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { startupSnapshotSource } from './lib/hmr-startup-snapshot.mjs';

import { bundledOverlayStartupSource, overlayDigest, overlayIndexFile, portableOverlay } from './lib/core-overlay-startup.mjs';
import { createHash } from 'node:crypto';

function checkOverlayIndex() {
  const key = 'node_modules/@deepseek-ai/dsh-base/cordis.patch.yml';
  const core = '/signed/core';
  const yaml = '[{"config":{"enabled":true}}]';
  const entries = { [key]: [overlayDigest(yaml), JSON.parse(yaml)] };
  const payload = JSON.stringify(entries);
  const baseSource = 'function parsePatchList(binName, file, content, label) {\n\tlet parsed;\n' +
    '  parsed = JSON.parse(content); reportParse(); return parsed;\n}';
  const patched = bundledOverlayStartupSource(baseSource, entries, overlayDigest(payload));
  assert.equal(bundledOverlayStartupSource(patched, entries, overlayDigest(payload)), patched);

  function exercise(source) {
    function boot(readIndex) {
      let parses = 0;
      let indexReads = 0;
      const env = { DSHM_PLATFORM: 'ohos', DSHM_DEVICE_FORM: 'desktop', DSHM_WORKBENCH_STARTUP: '1', DSHM_CORE_DIR: core };
      const parse = runInNewContext(source + '\nparsePatchList', {
        process: { env }, join: posix.join, structuredClone,
        __require: name => { assert.equal(name, 'node:crypto'); return { createHash }; },
        readFileSync: file => {
          assert.equal(file, core + '/' + overlayIndexFile);
          indexReads++;
          return Buffer.from(readIndex());
        },
        reportParse: () => parses++,
      });
      const load = (path = core + '/' + key, text = yaml, label = 'overlay') => parse('dsh', path, text, label);
      return { env, load, parses: () => parses, indexReads: () => indexReads };
    }
    const live = boot(() => payload);
    live.load()[0].config.enabled = false;
    assert.equal(live.load()[0].config.enabled, true, 'one caller mutated another overlay');
    assert.equal(live.parses(), 0, 'identical indexed YAML should use the fast path');
    assert.equal(live.indexReads(), 1);
    assert.equal(live.load(undefined, '[{"changed":1}]')[0].changed, 1);
    assert.equal(live.parses(), 1, 'modified YAML must run the original parser');
    assert.throws(() => live.load(undefined, 'malformed YAML'), /JSON/);
    live.load('/user/cordis.patch.yml');
    live.load(core + '/node_modules/other/cordis.patch.yml');
    live.load(undefined, yaml, 'patches');
    live.env.DSHM_DEVICE_FORM = 'phone';
    live.load();
    live.env.DSHM_DEVICE_FORM = 'desktop';
    live.env.DSHM_WORKBENCH_STARTUP = '0';
    live.load();
    assert.equal(live.parses(), 6, 'external, unlisted, non-overlay and inactive scopes must use the original parser');
    for (const readIndex of [() => JSON.stringify({ [key]: [overlayDigest(yaml), []] }), () => '{', () => { throw Error('missing'); }]) {
      const invalid = boot(readIndex);
      assert.equal(invalid.load()[0].config.enabled, true);
      assert.equal(invalid.parses(), 1, 'an unverifiable packaged index must fall back');
    }
  }
  exercise(patched);
  for (const [before, after] of [
    [' === entry[0]', ' !== ""'],
    ['return structuredClone(entry[1])', 'return entry[1]'],
    [' === ' + JSON.stringify(overlayDigest(payload)), ' !== ""'],
  ]) {
    const mutant = patched.replace(before, after);
    assert.notEqual(mutant, patched);
    assert.throws(() => exercise(mutant), 'mutation escaped the behavioral checks: ' + before);
  }
  const alias = { id: 'shared' };
  const cycle = {}; cycle.self = cycle;
  assert.ok(portableOverlay([{ config: { plain: true, nil: null, order: [2, 1] } }]));
  for (const value of [[alias, alias], cycle, new Date(), Object.create(null), [, 1], { get value() { throw Error('getter executed'); } }]) {
    assert.equal(portableOverlay(value), false, 'non-JSON object or reference semantics must be rejected');
  }
}

if (process.argv.includes('--self-test')) {
  checkOverlayIndex();
  if (process.argv.includes('--overlay-only')) {
    console.log('PASS packaged overlay lookup, independent result copies and verified fallbacks');
    process.exit(0);
  }
}

const arg = process.argv.indexOf('--stage');
if (arg === -1 || !process.argv[arg + 1]) throw new Error('Use --stage <packed core tree>');
const { basename, dirname, join, relative, sep } = posix;
const root = resolve(process.argv[arg + 1], 'node_modules/@deepseek-ai');
const originalApp = readFileSync(nativeJoin(root, 'dsh-app-boot/lib/index.js'), 'utf8');
const originalHmr = readFileSync(nativeJoin(root, 'dsh-hmr/lib/index.js'), 'utf8');
if (process.argv.includes('--self-test')) {
  const core = resolve(process.argv[arg + 1]);
  const payload = readFileSync(nativeJoin(core, overlayIndexFile));
  const entries = JSON.parse(payload);
  assert.equal(bundledOverlayStartupSource(originalApp, entries, overlayDigest(payload)), originalApp,
    'packed app loader must bind the exact emitted index');
  for (const [file, [digest, overlays]] of Object.entries(entries)) {
    assert.equal(overlayDigest(readFileSync(nativeJoin(core, file))), digest, 'packed YAML changed: ' + file);
    assert.ok(portableOverlay(overlays), 'nonportable indexed overlay: ' + file);
  }
}
const app = startupSnapshotSource(originalApp, 'app');
const hmr = startupSnapshotSource(originalHmr, 'hmr');
assert.equal(app, originalApp, 'packed app boot is missing the startup snapshot');
assert.equal(hmr, originalHmr, 'packed HMR is missing the startup snapshot guard');
assert.equal(startupSnapshotSource(startupSnapshotSource(app, 'app', false), 'app'), app);
assert.equal(startupSnapshotSource(hmr, 'hmr'), hmr);

function between(source, begin, end) {
  const a = source.indexOf(begin), b = source.indexOf(end, a + begin.length);
  assert(a >= 0 && b > a, 'test anchor missing: ' + begin);
  return source.slice(a, b);
}

const coreDir = '/signed/core', profileDir = '/local/profiles/ondevice', home = '/local';
const manifestName = profileDir + '/package.json';
const patchName = profileDir + '/cordis.patch.yml', homePatchName = home + '/cordis.patch.yml';
const manifest = ' { "dsh": {"profile":{"bundles":["base"]}} }\n';
const initialPatch = ' [ ] \n';
const files = new Map([[manifestName, manifest], [patchName, initialPatch]]);
const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });
const read = path => {
  if (!files.has(path)) throw missing();
  return files.get(path);
};
const env = { DSHM_WORKBENCH_STARTUP: '1', DSHM_CORE_DIR: coreDir };
const resolution = () => ({
  localPackageNames: [], linkedRoots: [],
  entries: [{ scope: 'installation', packageDir: coreDir + '/node_modules/base' }],
});

const profileApi = runInNewContext([
  between(app, 'function readProfileManifest(', '\n/**\n* Write a profile'),
  between(app, 'function loadProfileDirectory(', '\n/**\n* Load a profile:'),
  between(app, 'function readProfilePatches(', '\n//#endregion'),
  between(app, 'function loadOptionalPatches(', '\n/** Convert inserted'),
  '({ readProfileManifest, loadProfileDirectory, readProfilePatches })',
].join('\n'), {
  readFileSync: read, existsSync: path => files.has(path), basename, join, process: { env },
  PROFILE_PATCH_FILENAME: 'cordis.patch.yml',
  dropRetiredBundles: (_dir, data) => data,
  migrateCuaBundle: (_dir, data) => data,
  readProfileVersionExemptions: () => ({}),
  evaluatePluginCompatibility: () => undefined,
  assertBundlePlatform() {},
  resolveBundleDir: () => '/signed/base',
  bundlePatchPaths: () => [],
  parsePatchList: (_bin, _file, contents) => JSON.parse(contents),
  readBundlePatches: (_bin, _context, initial) => initial.layers.flatMap(layer => layer.patches),
  resolveTelemetryPatch: () => undefined, composeEntries: () => [], structuredClone,
});
files.set('/signed/base/package.json', '{"dsh":{"bundle":{}}}');
const load = (opts = {}) => profileApi.loadProfileDirectory('dsh', profileDir, coreDir + '/package.json', opts);
function startupContext(overlayPaths = []) {
  const loaded = load();
  const profile = {
    startedBundles: loaded.layers.map(x => x.packageName),
    dir: profileDir, patchPath: patchName, home, overlayPaths,
  };
  profileApi.readProfilePatches('dsh', profile, loaded);
  return profile;
}
const context = startupContext();
assert.deepEqual({ ...context.dshmStartupSnapshot }, { manifest, profilePatch: initialPatch, homePatch: null });
const overlay = home + '/extra.yml';
files.set(overlay, '[]');
assert.equal(startupContext([overlay]).dshmStartupSnapshot, undefined);
files.delete(overlay);
assert.equal(load({ userLayer: false }).dshmStartupSnapshot, undefined);
env.DSHM_HMR_STARTUP_SNAPSHOT = '0';
assert.equal(startupContext().dshmStartupSnapshot, undefined);
delete env.DSHM_HMR_STARTUP_SNAPSHOT;

async function checkRefresh(source) {
  const create = runInNewContext([
    between(source, 'function canReuseStartupConfig(', '\nasync function findWatchRoot'),
    'function build(profile, patchFiles) {',
    between(source, '\t\t\t\tlet lastInputs;', '\t\t\t\tfor (const filename of patchFiles)'),
    'return refresh; }',
    'build',
  ].join('\n'), {
    existsSync: path => files.has(path), join, dirname, process: { env }, readFileSync: read,
    readProfileManifest: profileApi.readProfileManifest,
  });
  const profile = startupContext();
  let result = resolution(), calls = 0;
  const createRefresh = () => create.call({
    ownerContext: { get: () => ({ resolution: result }) },
    reconcileProfile: async () => { calls++; return { warnings: [], pending: [] }; },
  }, profile, [patchName, homePatchName]);
  try {
    const refresh = createRefresh();
    await refresh(false, true);
    assert.equal(calls, 0, 'default synthetic startup event may reuse the exact boot inputs');
    files.set(homePatchName, '[]');
    await refresh(false, true);
    assert.equal(calls, 1, 'new file written during startup must reload');
    files.delete(homePatchName);
    await refresh(false, true);
    assert.equal(calls, 2, 'reverting real config to startup bytes must reload');
    calls = 0;
    await createRefresh()(false, false);
    assert.equal(calls, 1, 'ordinary events must preserve original first reconciliation');
    calls = 0;
    files.set(manifestName, manifest + ' ');
    await createRefresh()(false, true);
    assert.equal(calls, 1, 'manifest edits require reconciliation even with identical bundle names');
    files.set(manifestName, manifest);
    calls = 0;
    files.set(patchName, initialPatch + ' ');
    await createRefresh()(false, true);
    assert.equal(calls, 1, 'profile patch writes during scan require reconciliation');
    files.set(patchName, initialPatch);
    for (const scope of [
      { ...resolution(), localPackageNames: ['custom'] },
      { ...resolution(), linkedRoots: [{ realPath: '/mutable/custom' }] },
      { ...resolution(), entries: [{ scope: 'installation', packageDir: '/mutable/custom' }] },
      undefined,
    ]) {
      result = scope; calls = 0;
      await createRefresh()(false, true);
      assert.equal(calls, 1, 'unproven or mutable module resolution retains startup reconciliation');
    }
    result = resolution(); calls = 0;
    files.set(profileDir + '/node_modules', '');
    await createRefresh()(false, true);
    assert.equal(calls, 1, 'local npm tree retains startup reconciliation');
  } finally {
    files.delete(homePatchName);
    files.delete(profileDir + '/node_modules');
    files.set(manifestName, manifest);
    files.set(patchName, initialPatch);
  }
}

async function checkWatcher(source, trackInitial) {
  const watcher = new EventEmitter();
  watcher.close = async () => {};
  const watchConfig = runInNewContext(between(source,
    'const registrations =', '\n//#endregion') + '\nwatchConfig', {
    watch: () => watcher, stat: async () => ({ isDirectory: () => true }), realpath: async p => p,
    resolve: posix.resolve, dirname, relative, sep,
  });
  const calls = [];
  const turn = () => new Promise(resolve => setImmediate(resolve));
  let registered = false;
  const pending = watchConfig({ effect: callback => callback(), logger: { warn() {} } },
    patchName, {}, (...args) => calls.push(args), () => false, trackInitial).then(dispose => {
    registered = true;
    return dispose;
  });
  await turn();
  watcher.emit('add', patchName);
  await turn();
  assert.equal(registered, false, 'watchConfig must wait for the initial scan even after the first file event');
  watcher.emit('ready');
  const stop = await pending;
  await turn();
  watcher.emit('change', patchName, {});
  await turn();
  watcher.emit('unlink', patchName);
  await turn();
  watcher.emit('add', patchName);
  await turn();
  await stop();
  assert.deepEqual(calls, trackInitial ? [[true], [false], [false], [false]] : [[], [], [], []]);
}

function checkBundledOverlayCache(source) {
  const root = '/signed/core';
  const bundle = root + '/node_modules/sample/overlay.yml';
  const user = '/local/profiles/ondevice/cordis.patch.yml';
  const config = { DSHM_PLATFORM: 'ohos', DSHM_DEVICE_FORM: 'desktop',
    DSHM_WORKBENCH_STARTUP: '1', DSHM_CORE_DIR: root };
  const originals = new Map([[bundle, '[{"config":{"option":{"__jsExpr":"test"}}}]'], [user, '[]']]);
  let reads = 0;
  let parses = 0;
  const load = runInNewContext(between(source, 'const dshmBundledOverlays =', '\n/** Convert inserted') +
    '\nloadOverlayPatches', {
    process: { env: config }, structuredClone,
    readFileSync: file => {
      reads++;
      if (!originals.has(file)) throw missing();
      return originals.get(file);
    },
    parsePatchList: (_bin, _file, value) => { parses++; return JSON.parse(value); },
  });
  const initial = load('dsh', bundle);
  initial[0].config.option.__jsExpr = 'changed after parse';
  const repeated = load('dsh', bundle, text => assert.equal(text, originals.get(bundle)));
  assert.equal(repeated[0].config.option.__jsExpr, 'test');
  repeated[0].config.option.__jsExpr = 'changed after reuse';
  assert.equal(load('dsh', bundle)[0].config.option.__jsExpr, 'test');
  assert.equal(reads, 3, 'a cache hit must still read the file');
  assert.equal(parses, 1, 'identical shipped overlays skip repeated parsing');
  originals.set(bundle, '[{"config":{"option":2}}]');
  assert.equal(load('dsh', bundle)[0].config.option, 2);
  originals.set(bundle, 'invalid');
  assert.throws(() => load('dsh', bundle), /Unexpected token/);
  originals.delete(bundle);
  assert.throws(() => load('dsh', bundle), /failed to read overlay/);
  load('dsh', user);
  load('dsh', user);
  assert.equal(parses, 5, 'user overlays are always parsed');
  originals.set(bundle, '[]');
  load('dsh', bundle);
  config.DSHM_DEVICE_FORM = 'phone';
  load('dsh', bundle);
  assert.equal(parses, 7, 'phone overlays bypass desktop reuse');
  config.DSHM_DEVICE_FORM = 'desktop';
  for (let i = 0; i < 24; i++) {
    const file = bundle + i;
    originals.set(file, '[]');
    load('dsh', file);
  }
  load('dsh', bundle);
  assert.equal(parses, 32, 'the oldest parsed overlay is evicted at capacity');
}

await checkRefresh(hmr);
await checkWatcher(hmr, true);
await checkWatcher(hmr, false);
checkBundledOverlayCache(app);
if (process.argv.includes('--self-test')) {
  await assert.rejects(() => checkRefresh(hmr.replace('const snapshot = initial ? startupSnapshot : undefined;',
    'const snapshot = startupSnapshot;')));
  await assert.rejects(() => checkRefresh(hmr.replace('snapshot.manifest === manifest && ', '')));
  await assert.rejects(() => checkRefresh(hmr.replace('startupSnapshot = undefined;', '')));
  await assert.rejects(() => checkWatcher(hmr.replace('onChange(path, pending)', 'onChange(path, true)'), true));
  await assert.rejects(() => checkWatcher(hmr.replace('await ready.promise;', ''), true),
    /watchConfig must wait for the initial scan/);
  assert.throws(() => startupSnapshotSource(startupSnapshotSource(app, 'app', false)
    .replace('function loadOverlayPatches(', 'function loadOverlayPatchesChanged('), 'app'));
  assert.throws(() => checkBundledOverlayCache(app.replace('cached?.content === content', 'cached !== void 0')));
  assert.throws(() => checkBundledOverlayCache(app.replace('return structuredClone(cached.patches);', 'return cached.patches;')));
  assert.throws(() => checkBundledOverlayCache(app.replace('!file.startsWith(core + "/node_modules/") || ', '')));
}
console.log('PASS HMR startup snapshot, bundled overlay reuse, concurrent writes, mutable profiles and live watcher events');
