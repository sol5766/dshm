import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync('entry/src/main/ets/desktop/' + name + '.ets', 'utf8');
const cache = read('DesktopSkinVisualCache');
const sampler = read('DesktopWorkspaceSkinScript');
const compile = source => stripTypeScriptTypes(source.replace(/^import .*$/gm, '').replace(/^export /gm, ''));
const limit = 384 * 1024;

// Execute the actual URL filter in the script injected into the original WebUI.
function verifySampler(source) {
  const start = runInNewContext(compile(source) + '\ndesktopWorkspaceSkinStart');
  const origin = 'http://127.0.0.1:1234';
  const script = start(origin, 'dark');
  const filter = script.slice(script.indexOf('function asset('), script.indexOf('async function readImage('));
  const asset = runInNewContext(filter + '\nasset', { URL, document: { baseURI: origin }, location: { origin } });
  const path = '/skin-assets/maid-atelier/' + 'a'.repeat(64);
  for (const ext of ['png', 'webp', 'jpg']) assert.equal(asset('url(' + path + '.' + ext + ')').origin, origin);
  for (const url of ['https://example.invalid' + path + '.png', 'http://user@127.0.0.1:1234' + path + '.png',
    path + '.svg', path + '.png?x', path + '.png#x', path + '0.png', '/other' + path + '.png', 'data:text/html,test']) {
    assert.equal(asset('url(' + url + ')'), null, url);
  }
  assert(script.includes('const limit = ' + limit + ';'));
  assert(script.includes("redirect: 'error'") && script.includes('if (bytes > limit)'));
}

// Real 2x2 raster fixtures. ImageKit metadata is simulated, including invalid sizes and animation.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAC0lEQVR4nGNgQAYAAA4AAamRc7EAAAAASUVORK5CYII=';
const webp = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAIAAgA0JaQAA3AA/vv9UAA=';
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABLAAEBAAAAAAAAAAAAAAAAAAAACAEBAAAAAAAAAAAAAAAAAAAAABABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAIAAgMBIgACEQADEQD/2gAMAwEAAhEDEQA/AJ/AB//Z';
const assets = { backdrop: png, trim: webp, swag: jpeg, corner: '', composerLace: png };
const ctx = { cacheDir: '/sandbox' };
const dir = ctx.cacheDir + '/desktop-skin-visual';
const index = dir + '/current';
const scope = 'loopback/account-A';
const plugins = 'sample-skin@1/config-A';

async function verifyCache(source) {
  const files = new Map();
  let symlink, pause, pauseList, shortWrite = false, versionCode = 1, frames = 1, size = { width: 2, height: 2 };
  let scheme = 'file://', now = 1800000000000;
  const reads = [], paths = [], writes = [];
  let stamp = 1n, decodes = 0;
  function stat(path) {
    paths.push(path);
    if (path !== dir && !files.has(path)) throw Error('missing');
    return { isDirectory: () => path === dir && path !== symlink, isFile: () => path !== dir && path !== symlink,
      size: files.get(path)?.length, ino: 1n, mtime: 1, ctime: 1, mtimeNs: stamp };
  }
  const fs = {
    lstatSync: stat, lstat: stat, mkdir() {}, OpenMode: { NOFOLLOW: 1 },
    readTextSync(path, options) { reads.push([path, options.length]); return files.get(path).toString(); },
    open(path, flags) { if (!(flags & 1)) throw Error('NOFOLLOW required'); return { fd: path }; },
    read(path, buffer) { new Uint8Array(buffer).set(files.get(path)); return files.get(path).length; },
    async write(path, data) {
      writes.push(path);
      if (pause && path.endsWith('.tmp')) await pause();
      files.set(path, Buffer.from(data));
      return shortWrite ? 0 : data.byteLength;
    },
    close() {}, renameSync(from, to) { files.set(to, files.get(from)); files.delete(from); },
    async listFile() {
      if (pauseList) await pauseList();
      return Array.from(files.keys(), path => path.slice(dir.length + 1));
    },
    unlink: path => files.delete(path), unlinkSync: path => files.delete(path)
  };
  const code = compile(source) + '\n({ readDesktopSkinAssets, saveDesktopSkinAssets, clearDesktopSkinAssets, ' +
    'desktopSkinAssetsMatch, invalidateDesktopSkinIndex, sameDesktopSkinAssets })';
  const load = () => runInNewContext(code, {
    fs, fileUri: { getUriFromPath: path => scheme + path }, Date: { now: () => now },
    bundleManager: { BundleFlag: {}, getBundleInfoForSelfSync: () => ({ versionCode }) },
    cryptoFramework: { createMd() {
      const hash = createHash('sha256');
      return { updateSync: blob => hash.update(blob.data), digestSync: () => ({ data: hash.digest() }) };
    } },
    util: { generateRandomUUID: randomUUID, TextEncoder: class { encodeInto(s) { return new TextEncoder().encode(s); } },
      Base64Helper: class {
        decode(s) { decodes++; return Buffer.from(s, 'base64'); }
        encodeToString(bytes) { return Buffer.from(bytes).toString('base64'); }
      } },
    image: { createImageSource: () => ({ getImageInfo: () => ({ size }), getFrameCount: () => frames, release() {} }) }
  });
  const api = load();
  const save = (images = assets, set = plugins, mode = 'dark') => api.saveDesktopSkinAssets(ctx, scope, mode, set, images);
  const get = (target = api, key = scope, mode = 'dark') => target.readDesktopSkinAssets(ctx, key, mode);
  const match = set => api.desktopSkinAssetsMatch(ctx, scope, 'dark', set);

  assert(!get());
  await save();
  const first = get(load());
  assert(first && !first.corner);
  for (const [slot, data] of Object.entries(assets)) {
    if (!data) continue;
    assert(first[slot].startsWith('file://' + dir + '/'));
    assert.deepEqual(files.get(first[slot].slice(7)), Buffer.from(data.split(',')[1], 'base64'));
  }
  const original = files.get(index).toString();
  assert(!original.includes(scope) && !original.includes(plugins));
  assert(!get(api, 'loopback/account-B') && !get(api, scope, 'light') && !get(api, ''));
  assert(match(plugins) && !match('sample-skin@2/config-A') && !match('sample-skin@1/config-B'));
  versionCode++; assert(!get(load())); versionCode--;
  now += 86400000; assert(!get()); now -= 86400001; assert(!get()); now++;
  for (const corrupted of ['x'.repeat(513), original.replace(/\|[a-f0-9]{32}\|/, '|../../evil|'),
    original.replace('png:', 'svg:'), original.replace(/png:\d+/, 'png:1234')]) {
    files.set(index, Buffer.from(corrupted));
    assert(!get());
  }
  files.set(index, Buffer.from(original));
  for (symlink of [dir, index, first.trim.slice(7)]) assert(!get());
  symlink = undefined;
  scheme = 'https://'; assert(!get()); scheme = 'file://';
  assert(reads.every(([path, length]) => path === index && length <= 512));
  assert(paths.every(path => path === dir || path === index ||
    (path.startsWith(dir + '/') && /^[a-f0-9]{32}-[0-4]\.(png|jpeg|webp)$/.test(path.slice(dir.length + 1)))));
  files.delete(first.swag.slice(7)); assert(!get());

  for (const backdrop of ['', 'file:///input', png.replace('png', 'svg+xml'), png.replace('png', 'webp'),
    webp.replace('webp', 'png'), webp.replace('webp', 'jpeg'),
    'data:image/png;base64,' + Buffer.concat([Buffer.from(png.split(',')[1], 'base64'), Buffer.alloc(limit)]).subarray(0, limit + 1).toString('base64')]) {
    await save({ ...assets, backdrop });
    assert(!get() && !files.has(index), 'invalid raster published');
  }
  await save(assets, plugins, 'auto'); assert(!files.has(index));
  await save(assets, ''); assert(!files.has(index));
  frames = 2; await save(); assert(!get()); frames = 1;
  size = { width: 4097, height: 4096 }; await save(); assert(!get());
  size = { width: 8193, height: 1 }; await save(); assert(!get());
  size = { width: 2, height: 2 };
  shortWrite = true; await save(); assert(!get()); shortWrite = false;
  await save(); assert(get());

  // Stop just before publishing the index. Uninstall must win even after the old write resumes.
  const started = Promise.withResolvers(), held = Promise.withResolvers();
  pause = () => { started.resolve(); return held.promise; };
  const old = save();
  await Promise.race([started.promise, old.then(() => assert.fail('missing staged index write'))]);
  assert(get(), 'previous generation lost before commit');
  api.clearDesktopSkinAssets(ctx);
  assert(!get() && !get(load()));
  held.resolve();
  await old;
  assert(!get() && !get(load()), 'stale writer revived cleared index');
  pause = undefined;
  await Promise.all([save(), save(assets, 'latest')]);
  assert(match('latest') && !match(plugins));
  assert.equal(files.size, 5, 'orphaned cache files');
  await save();

  // Storage-only invalidation keeps the current URI even when an older sweep is already awaiting listFile.
  const preview = get();
  const same = () => api.sameDesktopSkinAssets(ctx, preview, assets);
  assert(await same());
  assert(!await api.sameDesktopSkinAssets(ctx, { ...preview, trim: 'file:///outside' }, assets));
  assert(!await api.sameDesktopSkinAssets(ctx, preview, { ...assets, corner: png }));
  assert(!await api.sameDesktopSkinAssets(ctx, preview, { ...assets, trim: webp.slice(0, -3) + 'AB=' }));
  const listing = Promise.withResolvers(), resume = Promise.withResolvers();
  pauseList = () => { listing.resolve(); return resume.promise; };
  const sweeping = save();
  await Promise.race([listing.promise, sweeping.then(() => assert.fail('missing sweep'))]);
  api.invalidateDesktopSkinIndex(ctx);
  assert(!get() && !get(load()));
  assert(match(plugins), 'storage signal before first plugin list lost the displayed preview');
  assert(!match('other') && !api.desktopSkinAssetsMatch(ctx, 'other', 'dark', plugins));
  assert(!api.desktopSkinAssetsMatch(ctx, scope, 'light', plugins));
  assert(!api.desktopSkinAssetsMatch({ cacheDir: '/elsewhere' }, scope, 'dark', plugins));
  assert(!load().desktopSkinAssetsMatch(ctx, scope, 'dark', plugins));
  now += 86400000; assert(!match(plugins)); now -= 86400001; assert(!match(plugins)); now++;
  assert(!get() && !files.has(index), 'matching must never republish revoked files');
  resume.resolve();
  await sweeping;
  pauseList = undefined;
  assert(await same(), 'older sweep deleted a visible image');
  const staged = Promise.withResolvers(), release = Promise.withResolvers();
  pause = () => { staged.resolve(); return release.promise; };
  const pending = save();
  await Promise.race([staged.promise, pending.then(() => assert.fail('missing staged sample'))]);
  api.invalidateDesktopSkinIndex(ctx);
  release.resolve();
  await pending;
  pause = undefined;
  assert(!get(load()) && await same(), 'revoked sample republished or deleted the preview');
  assert(!Array.from(files.keys()).some(path => path.endsWith('.tmp')));
  const retained = () => api.saveDesktopSkinAssets(ctx, scope, 'dark', plugins, assets, preview);
  writes.length = 0;
  await api.saveDesktopSkinAssets(ctx, 'other', 'dark', plugins, assets, preview);
  assert(await same());
  await api.saveDesktopSkinAssets(ctx, scope, 'dark', 'other', assets, preview);
  assert(await same());
  await api.saveDesktopSkinAssets(ctx, scope, 'dark', plugins, assets, { ...preview, trim: 'file:///outside' });
  assert(await same());
  await api.saveDesktopSkinAssets(ctx, scope, 'dark', plugins, { ...assets, trim: jpeg }, preview);
  assert.equal(writes.length, 0, 'unverified renewal');
  assert(await same());
  stamp++;
  await retained();
  assert(!get(load()), 'file changed after comparison');
  stamp--;
  assert(await same());
  shortWrite = true;
  await retained();
  assert(!get() && await same(), 'failed publish deleted a visible image');
  shortWrite = false;
  writes.length = 0;
  decodes = 0;
  now += 5000;
  await retained();
  assert.equal(get(load()).backdrop, preview.backdrop);
  assert.equal(files.get(index).toString().split('|')[0], String(now));
  assert.equal(decodes, 0);
  assert.equal(writes.length, 1);
  assert(writes[0].endsWith('.tmp'));
  assert(await same());
  const renewing = Promise.withResolvers(), finish = Promise.withResolvers();
  pause = () => { renewing.resolve(); return finish.promise; };
  const renewal = retained();
  await Promise.race([renewing.promise, renewal.then(() => assert.fail('missing renewal'))]);
  api.invalidateDesktopSkinIndex(ctx);
  finish.resolve();
  await renewal;
  pause = undefined;
  assert(!get(load()) && await same(), 'stale renewal revived revoked index');
  const comparing = same();
  api.invalidateDesktopSkinIndex(ctx);
  assert(!await comparing, 'old comparison survived revocation');
  writes.length = 0;
  await save({ ...assets, corner: jpeg });
  assert.equal(writes.length, 6, 'changed image must publish five files and an index');
  assert(!files.has(preview.backdrop.slice(7)), 'replacement did not retire the old preview');
  const current = get();
  api.clearDesktopSkinAssets(ctx);
  assert(!match(plugins), 'hard clear retained preview authority');
  await new Promise(resolve => setImmediate(resolve));
  assert(!files.has(current.backdrop.slice(7)), 'hard clear left a retained image');
}

verifySampler(sampler);
await verifyCache(cache);
if (process.argv.includes('--self-test')) {
  const mutants = [
    ['age >= TTL', 'false'], ['items[2] !== binding(scope, mode)', 'false'],
    ['pluginDigest(pluginSet) !== items[3]', 'false'], ['!checkMagic(bytes, format)', 'false'],
    ['bytes.length > MAX_IMAGE', 'false'], ['await source.getFrameCount() !== 1', 'false'],
    ["!new RegExp('^[a-f0-9]{32}$').test(items[1])", 'false'],
    ['!stat.isFile() || stat.size > MAX_IMAGE', 'stat.size > MAX_IMAGE'],
    ["!uri.startsWith('file://')", 'false'], ['revision++;', ''],
    ["previewId && name.startsWith(previewId + '-')", 'false'], ['files[i] !== previewFiles[i]', 'false'],
    ['previewFields[2] !== binding(scope, mode)', 'false'], ['proof.uris[i] !== uris[i]', 'false'],
    ['age >= 0 && age < TTL', 'true'], ['previewFields[3] === pluginDigest(pluginSet)', 'true'],
    ["encoded !== data.slice(data.indexOf(',') + 1)", 'false']
  ];
  for (const [guard, replacement] of mutants) {
    assert(cache.includes(guard), guard);
    await assert.rejects(verifyCache(cache.replace(guard, replacement)), assert.AssertionError, guard);
  }
  assert.throws(() => verifySampler(sampler.replace('url.origin !== location.origin ||', '')), assert.AssertionError);
  console.log('Skin cache self-test rejected ' + (mutants.length + 1) + ' mutants.');
}
console.log('Desktop skin cache regression checks passed.');
