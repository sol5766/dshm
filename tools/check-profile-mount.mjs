import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { profileMountSource } from './lib/profile-mount.mjs';
import { cordisStartupSource, serviceMountSource } from './lib/cordis-startup.mjs';
import { workbenchSource } from './lib/workbench-startup.mjs';

const host = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
const start = host.indexOf('  const refreshSettingsRevisionsOnly =');
const finish = host.indexOf("  stage('BOOT_50_DSH_INIT'", start);
assert(start >= 0 && finish > start);
for (const mode of ['on', 'reject', 'disabled', 'other']) {
  const enabled = mode === 'on' || mode === 'reject';
  const env = { DSHM_PLATFORM: 'ohos', DSHM_WORKBENCH_STARTUP: '1',
    DSHM_DEVICE_FORM: 'phone', DSHM_PROFILE_MOUNT: mode === 'disabled' ? '0' : undefined };
  let calls = 0;
  const ctx = { process: { env }, PROFILE: mode === 'other' ? 'other' : 'ondevice', environment: {}, args: [],
    stage() {}, archiveStamp: undefined, profileBoot: { async runProfile() {
      calls++;
      assert.equal(!!ctx.__dshmProfileMount, enabled);
      if (mode === 'reject') throw new Error('startup failed');
    } } };
  const promise = runInNewContext('(async () => {\n' + host.slice(start, finish) + '\n})()', ctx);
  if (mode === 'reject') await assert.rejects(promise, /startup failed/);
  else await promise;
  assert.equal(calls, 1);
  assert(!('__dshmProfileMount' in ctx));
}

// Verify the service fast path even on CI hosts without a packaged core.
const service = `({
  update() {
    for (const key of Reflect.ownKeys(this.ctx.reflect.store)) {
      const impl = this.ctx.reflect.store[key];
      if (impl.ctx.fiber === this) this.ctx.isolate(impl.name, impl.isolate).reflect.notify([impl.name]);
    }
  },
  notify(names) {
    for (const runtime of this.ctx.registry.values()) for (const fiber of runtime.fibers) {
      fiber.check(names);
    }
  }
})`;
const patchedService = serviceMountSource(service);
assert.equal(serviceMountSource(patchedService, false), service);
assert.equal(serviceMountSource(patchedService), patchedService);
assert.throws(() => serviceMountSource(service + service));
const hooks = runInNewContext(patchedService, { __dshmProfileMount: true });
let scans = 0;
const events = [];
const store = new Proxy({}, { ownKeys(target) { scans++; return Reflect.ownKeys(target); } });
const provider = { provisions: new Set(), ctx: {
  reflect: { store }, registry: { values() { scans++; return []; } },
  isolate: () => ({ reflect: { notify: names => events.push(...names) } }),
} };
hooks.notify.call(provider, []);
hooks.update.call(provider);
const first = { name: 'first', isolate: Symbol(), ctx: { fiber: provider } };
provider.provisions.add(first);
store[first.isolate] = first;
hooks.update.call(provider);
assert.deepEqual(events, ['first']);
delete store[first.isolate];
hooks.update.call(provider);
assert.deepEqual(events, ['first']);
assert.equal(scans, 0);
const second = { name: 'second', isolate: Symbol(), ctx: { fiber: provider } };
provider.provisions.add(second);
store[second.isolate] = second;
store[first.isolate] = first;
hooks.update.call(provider);
assert.equal(scans, 1);
assert.deepEqual(events, ['first', 'second', 'first']);

function check(name, source) {
  const patched = profileMountSource(name, source);
  assert.notEqual(patched, source);
  assert.equal(profileMountSource(name, patched), patched);
  assert.equal(profileMountSource(name, patched, false), source);
  assert.throws(() => profileMountSource(name, source + source));
  assert.throws(() => profileMountSource(name, 'changed'));
  return patched;
}

const probe = check('cordis-plugin-loader', `
var Entry = class Entry {
  done() {
    if (this.loader.getTasks().length) return;
    return 'ready';
  }
};`);
let reads = 0;
class Tree {
  *entries() { for (const entry of this.rows) { reads++; yield entry; } }
  getTasks() { return [...this.entries()].map(e => e._initTask || e.fiber?.inertia).filter(x => x != null); }
}
const scope = { EntryTree: Tree, isNonNullable: x => x != null, __dshmProfileMount: true };
const entry = runInNewContext(probe + '\nnew Entry()', scope);
const tree = entry.loader = new Tree();
tree.rows = [{ _initTask: {} }, {}, { fiber: { inertia: {} } }];
assert.equal(entry.done(), undefined);
assert.equal(reads, 1);
assert.equal(tree.getTasks().length, 2);
tree.rows[0]._initTask = undefined;
assert.equal(entry.done(), undefined);
tree.rows[2].fiber.inertia = null;
assert.equal(entry.done(), 'ready');
tree.getTasks = () => [{}];
assert.equal(entry.done(), undefined);
delete tree.getTasks;
scope.__dshmProfileMount = false;
tree.rows[0]._initTask = {};
reads = 0;
entry.done();
assert.equal(reads, 3);

const seed = check('dsh-typert-loader', `async (ctx, configured, dirty, flush) => {
  const qualifies = (entryName) => {
    if (configured.has(entryName)) return true;
    for (const entry of ctx.loader.entries()) if (entry.options.name === entryName && entry.fiber !== void 0 && !entry.disabled) return true;
    return false;
  };
  for (const entry of ctx.loader.entries()) dirty.add(entry.options.name);
  const failures = [];
  await Promise.all(flush((err) => {
		failures.push(err);
	}));
  return qualifies;
}`);
// Capture the same predicate used by processOne during and after flush.
for (const fast of [false, true]) {
  const api = { __dshmProfileMount: fast };
  const init = runInNewContext(seed.replace('const failures = [];', 'globalThis.active = qualifies; const failures = [];'), api);
  const row = (name, disabled) => ({ options: { name }, fiber: {}, disabled });
  const rows = [row('x', true), row('x', false), row('y', true)];
  let scans = 0;
  const qualifies = await init({ loader: { entries() { scans++; return rows; } } }, new Set(['z']), new Set(), () => {
    assert(api.active('x') && !api.active('y') && api.active('z'));
    assert.equal(scans, fast ? 1 : 3);
    return [Promise.resolve().then(() => {
      rows.splice(0, rows.length, row('y', false));
      assert(!api.active('x') && api.active('y'));
    })];
  });
  assert(qualifies('y'));
}
console.log('PASS profile mount scope, service notifications, task probe, initial index and live recheck');


// Exercise the same adapters as pack-core with the actual bundled packages.
const stage = process.argv.indexOf('--stage');
if (stage >= 0) {
  const root = resolve(process.argv[stage + 1], 'node_modules/@deepseek-ai');
  const file = name => join(root, name, 'lib/index.js');
  for (const name of ['cordis-plugin-loader', 'dsh-typert-loader']) {
    const source = readFileSync(file(name), 'utf8');
    assert.equal(check(name, profileMountSource(name, source, false)), source);
  }
  const cordis = readFileSync(file('cordis'), 'utf8');
  assert.equal(cordisStartupSource(cordisStartupSource(cordis, false)), cordis);
  const { Context } = await import(pathToFileURL(file('cordis')).href);
  async function exercise(fast) {
    const root = new Context();
    const changes = [];
    if (fast) globalThis.__dshmProfileMount = true;
    try {
      root.on('internal/service', name => changes.push(name), { global: true });
      root.reflect.notify([]);
      await root.plugin(() => {});
      const child = root.isolate('alpha');
      const users = [];
      const dependent = child.plugin({ inject: ['alpha'], apply(ctx) { users.push(ctx.alpha); } });
      const outer = await root.plugin(ctx => { ctx.provide('alpha', 1); });
      assert.deepEqual(users, []);
      const inner = await child.plugin(ctx => { ctx.provide('alpha', 2); });
      await dependent;
      assert.deepEqual(users, [2]);
      assert.equal(root.get('alpha'), 1);
      const pair = await root.plugin(ctx => { ctx.provide('first', 3); ctx.provide('second', 4); });
      assert.equal(root.get('second'), 4);
      await pair.dispose();
      await inner.dispose();
      await outer.dispose();
      assert.equal(root.get('alpha'), undefined);
      assert.equal(child.get('alpha'), undefined);
      assert(changes.includes('alpha') && changes.includes('first') && changes.includes('second'));
      return changes;
    } finally {
      delete globalThis.__dshmProfileMount;
      await root.fiber.dispose();
    }
  }
  assert.deepEqual(await exercise(true), await exercise(false));

  const client = readFileSync(file('dsh-client-modules'), 'utf8');
  assert.equal(workbenchSource('dsh-client-modules/lib/index.js', client), client);
  const loop = client.match(/for \(const \[resourceUrl, response\] of this\.responses\) if .*responses\.set\(resourceUrl, response\);/)?.[0];
  assert(loop);
  const chunk = '/plugins/@test/one/client.part.js?rev=abc';
  const urls = ['/plugins/??@test/one/client.js&rev=abc', '/plugins/??a/client.js.map&rev=abc', chunk];
  for (const fast of [true, false]) {
    let probes = 0;
    const retained = new Map();
    const registry = { responses: new Map(urls.map(url => [url, url])), chunkRequest(url) {
      probes++;
      if (url.pathname + url.search === chunk) return {};
    } };
    runInNewContext('(function(){' + loop + '}).call(registry)', {
      registry, responses: retained, URL, PLUGIN_ROUTE: '/plugins', __dshmProfileMount: fast,
    });
    assert.deepEqual([...retained.keys()], [chunk]);
    assert.equal(probes, fast ? 1 : 3);
  }
  console.log('PASS packed core, dependency activation, isolated services, teardown and HMR chunk retention');
}
