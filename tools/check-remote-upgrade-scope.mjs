import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { scopeRemoteUpgradeProbe } from './lib/remote-upgrade-scope.mjs';

const source = readFileSync(new URL('../hostcore/thirdparty/ds-harness-remote/dist/index.js', import.meta.url), 'utf8');
const scoped = scopeRemoteUpgradeProbe(source);
assert.notEqual(scoped, source);
assert.equal(scopeRemoteUpgradeProbe(scoped), scoped);
assert.throws(() => scopeRemoteUpgradeProbe(source.replace('async readReady()', 'async changed()')), /Review/);
assert.throws(() => scopeRemoteUpgradeProbe(source.replace('return bundleUpdatable(await manager.listBundles()', 'return false && probe()')), /Review/);
assert.equal(scoped.replace('manager.listBundles({ names: [REMOTE_PLUGIN_PACKAGE] })', 'manager.listBundles()'), source);

function makeProbe(text) {
  const start = text.indexOf('var REMOTE_PLUGIN_PACKAGE = "ds-harness-remote";');
  const end = text.indexOf('// packages/plugin/src/tui-event-source.ts', start);
  assert(start >= 0 && end > start);
  const Upgrade = runInNewContext(text.slice(start, end) + '\nLocalPluginUpgrade');
  return manager => new Upgrade(null, () => manager, null, () => 'unused').readReady();
}

const original = makeProbe(source);
const probe = makeProbe(scoped);
const name = 'ds-harness-remote';
for (const target of [null, { update: 'registry' }, { update: 'local', updatable: true }, { updatable: true }, { updatable: false }]) {
  const inventory = [{ name: 'another', update: 'registry' }, ...(target ? [{ name, ...target }] : [])];
  const calls = [];
  const filtered = await probe({ listBundles(options) {
    calls.push(Array.from(options.names));
    return inventory.filter(row => options.names.includes(row.name));
  } });
  assert.deepEqual(calls, [[name]]);
  assert.equal(filtered, await original({ listBundles: () => inventory }));
  assert.equal(await probe({ listBundles: () => inventory }), filtered); // Older manager ignores the filter.
}
assert.equal(await probe(undefined), false);
assert.equal(await probe({ listBundles: async () => { throw new Error('offline'); } }), false);
assert.match(readFileSync(new URL('./pack-core.mjs', import.meta.url), 'utf8'),
  /embedOssRemotePlugin\(\);\s*patchRemoteUpgradeProbe\(STAGE\);[\s\S]*const packed = pack\(\);/);
console.log('PASS scoped remote upgrade readiness, unchanged explicit update, compatibility and anchor drift');
