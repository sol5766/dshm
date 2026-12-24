import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

// Offline gate only. Evaluate the checked-in first-party client, never arbitrary plugins.
export function readBundledPanelData(read) {
  const folder = 'hostcore/plugins/dshm-remote-pc-entry/';
  const pkg = JSON.parse(read(folder + 'package.json'));
  const version = JSON.parse(read('hostcore/core-recipe.json')).coreVersion;
  const source = read(folder + 'lib/client.js');
  assert.equal(pkg.name, '@deepseek-ai/dshm-remote-pc-entry');
  assert.equal(pkg.exports['./client'].default, './lib/client.js');
  const registrations = [];
  let client;
  const sandbox = { __ModuleLoader__: { load(definition) {
    assert.equal(definition.id, pkg.name);
    client = definition.factory(id => { assert.equal(id, 'react'); return {}; });
  } } };
  sandbox.window = sandbox;
  runInNewContext(source, sandbox, { timeout: 1000 });
  client.apply({ effect: install => install(), slots: {
    inject: (_, install) => install(),
    register(options) { registrations.push(options); return () => {}; }
  } });
  const ids = new Set();
  const rows = registrations.filter(row => row.name === 'sidebar.panellist')
    .sort((a, b) => a.order - b.order).map(row => {
      assert.match(row.id, /^dshm-[a-z0-9-]+$/);
      assert.equal(ids.has(row.id), false);
      ids.add(row.id);
      assert.equal(registrations.filter(main => main.name === 'main' && main.key === row.id).length, 1);
      return { id: row.id, name: 'desktop_panel_' + row.id.slice(5).replaceAll('-', '_'), value: row.label() };
    });
  assert.equal(rows.length, 2);
  const dependencies = Array.from(pkg.dsh.client.inject);
  const data = [
    "const BUNDLED_PANEL_CORE: string = '" + version + "';",
    "const BUNDLED_PANEL_MODULE: string = '" + pkg.name + "';",
    "const BUNDLED_PANEL_DIGEST: string = '" + createHash('sha256').update(source).digest('hex') + "';",
    'const BUNDLED_PANEL_BYTES: number = ' + Buffer.byteLength(source) + ';',
    "const BUNDLED_PANEL_INJECT: string[] = [\n  '" + dependencies.join("',\n  '") + "'\n];",
    '',
    'function bundledPanelRegistrations(text: (resource: Resource) => string): DesktopNativeSidebarPanelSlot[] {',
    '  return [',
    rows.map(row => "    { panelId: '" + row.id + "', icon: false, trailing: false,\n" +
      "      label: text($r('app.string." + row.name + "')) }").join(',\n'),
    '  ];',
    '}'
  ].join('\n');
  return { data, rows, dependencies, owner: pkg.name, release: version.split('+')[0] };
}

const load = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

export async function checkBundledPanels(source, boot, selfTest = false, read = load) {
  const base = 'entry/src/main/';
  const code = read(base + 'ets/desktop/DesktopBundledPanels.ets').replaceAll('\r\n', '\n');
  const { data, rows, dependencies, owner, release } = readBundledPanelData(read);
  assert.ok(code.includes(data), 'Reconcile bundled panel registrations and hash with the actual client');
  await checkBundledPanelOwner(read(base+'ets/pages/DesktopWorkspace.ets'),read(base+'ets/desktop/DesktopNativePluginSurface.ets'),
    rows.map(row=>({panelId:row.id, label:row.value, icon:false, trailing:false})));
  const labels = locale => JSON.parse(read(base + 'resources/' + locale + '/element/desktop_bundled_panels.json')).string;
  assert.deepEqual(labels('base'), rows.map(({ name, value }) => ({ name, value })));
  const en = labels('en_US');
  assert.deepEqual(en.map(row => row.name), rows.map(row => row.name));
  assert.ok(en.every(row => row.value.trim()));
  const client = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
  const digest = createHash('sha256').update(client).digest('hex');
  const core = JSON.parse(read('hostcore/core-recipe.json')).coreVersion;
  const methods = code.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
    '\n({ desktopBundledPanelRows, verifiesBundledPanelClient })';
  const context = { filesDir: 'unit' };
  const stat = { size: Buffer.byteLength(client), isFile: () => true, ino: 1, ctimeNs: 3 };
  const run = async program => {
    let selected = true, hash = digest, path, after = stat;
    const api = runInNewContext(stripTypeScriptTypes(program), {
      $r: token => token, CoreStore: class { coreDir(id) { return id; } },
      resolveHostDataDir: dir => dir, isHandheldForm: () => true,
      resolveHostModulePaths: () => ({}), readBundledStorageAuthority: () => ({ version: core }),
      matchesInstalledStorageAuthority: () => selected,
      hash: { hash: (file, algorithm) => { assert.equal(file, core + '/node_modules/' + owner + '/lib/client.js');
        path = file; assert.equal(algorithm, 'sha256'); return hash; } },
      fs: { lstat: () => { const value = path ? after : stat; path = ''; return value; } },
    });
    const verify = () => api.verifiesBundledPanelClient(context);
    assert.equal(await verify(), true);
    selected = false; assert.equal(await verify(), false, 'wrong installed stamp');
    selected = true; hash = '0'.repeat(64); assert.equal(await verify(), false, 'wrong client');
    hash = digest; after = { ...stat, ctimeNs: 4 }; assert.equal(await verify(), false, 'file changed');
    after = stat;
    const row = { id: owner, inject: dependencies, thirdParty: false, immediately: false, external: [] };
    const entries = [...dependencies.map(id => ({ id })), row];
    const ok = { entriesKnown: true, hasThirdPartyClient: false, releaseVersion: release,
      clientEntries: entries, entryCount: entries.length };
    const title = key => en.find(item => key === 'app.string.' + item.name)?.value ?? '';
    const slots = (value, local = true, verified = true) =>
      Array.from(api.desktopBundledPanelRows(value, local, verified, title), r => ({...r}));
    assert.deepEqual(slots(ok), rows.map(({ id }, i) =>
      ({ panelId: id, label: en[i].value, icon: false, trailing: false })));
    assert.deepEqual(slots(ok, false), []);
    assert.deepEqual(slots(ok, true, false), []);
    for (const clientEntries of [entries.slice(1), entries.slice(0, -1), [...entries, row],
      [...entries.slice(0, -1), { ...row, inject: [] }], [...entries, { id: 'dyn/x', thirdParty: true }]]) {
      assert.deepEqual(slots({ ...ok, clientEntries, entryCount: clientEntries.length }), []);
    }
    for (const patch of [{entriesKnown:false}, {hasThirdPartyClient:true}, {releaseVersion:'unknown'}]) {
      assert.deepEqual(slots({ ...ok, ...patch }), []);
    }
  };
  await run(methods);
  const exercise = text => {
    for (const { id } of rows) {
      const listeners = new Map(), selected = [];
      const list = 'sidebar.panellist';
      const main = (key, module = owner) => ({ options: { key }, module });
      const nav = (id, module = owner) => ({ options: { id, label: id }, module });
      const registry = new Map([[list, [nav('other', 'dyn/other')]], ['main', [main('other', 'dyn/other')]]]);
      const slots = {
        entries: slot => registry.get(slot) || [], entriesOfSlot: slot => registry.get(slot) || [],
        subscribe: (name, cb) => { listeners.set(name, cb); return () => listeners.delete(name); }
      };
      const layout = { selectPanel: target => selected.push(target),
        panelInfo: { getSnapshot: () => ({ activePanelId: selected.at(-1) }) } };
      const { api, cleanups } = boot(text, 'main-panel', { ctx: { slots, layout },
        globals: { __DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__: id, setTimeout: () => 1, clearTimeout() {} },
        querySelector: selector => selector === '[data-global-panel]' ? {} : null });
      const expect = ready => {
        const state = api.snapshot();
        assert.equal(state.ready, ready);
        assert.equal(state.selected, ready ? id : '');
        if (!ready) {
          assert.equal(state.error, 'panel-not-ready');
          assert.equal(api.select('other'), false);
          assert.equal(api.select(id), false);
        }
        assert.ok(!selected.includes('other'));
      };
      expect(false);
      registry.get(list).push(nav(id)); listeners.get(list)(); expect(false);
      registry.get('main').push(main(id, 'dyn/fake')); listeners.get('main')(); expect(false);
      registry.get('main')[1] = main(id); listeners.get('main')(); expect(true);
      registry.get(list)[1] = nav(id, 'dyn/fake');
      assert.equal(api.select(id), false, 'registry changed before notification');
      listeners.get(list)(); expect(false); assert.equal(selected.at(-1), null);
      registry.get(list)[1] = nav(id); listeners.get(list)(); expect(true);
      registry.set('sidebar', [nav('root','dyn/root')]); listeners.get('sidebar')(); expect(false);
      registry.delete('sidebar'); listeners.get('sidebar')(); expect(true);
      registry.get('main').pop(); listeners.get('main')(); expect(false);
      assert.equal(selected.at(-1), null);
      cleanups.reverse().forEach(cleanup => cleanup());
      assert.equal(listeners.size, 0);
    }
  };
  exercise(source);
  if (selfTest) {
    for (const token of ['!localOwner || ', '!verifiedCore || ', 'digest === BUNDLED_PANEL_DIGEST && ',
      'manifest.hasThirdPartyClient ||', 'previous.ctimeNs === current.ctimeNs &&']) {
      assert.ok(methods.includes(token), token);
      await assert.rejects(run(methods.replace(token, '')), assert.AssertionError);
    }
    for (const token of ['if (!official.has(id)) continue;', 'if (revoked) selectMainPanel(ctx, null);',
      'if (!wantModule && SIDEBAR_DSHM_PANELS.has(panel.target) && !seen.has(panel.target)) return [];']) {
      assert.ok(source.includes(token));
      assert.throws(() => exercise(source.replace(token, '')), assert.AssertionError);
    }
  }
}

// A catalog hint from the local manifest is usable only for its original live connection.
async function checkBundledPanelOwner(text, native, rows) {
  const method = name => {
    const from = text.indexOf('  private ' + name + '('), stop = text.indexOf('\n  }',from);
    assert.ok(from > 0 && stop > from, name);
    return text.slice(from,stop + 4);
  };
  const code = ['clearBundledPanelRows','sidebarPanelActive','invalidatePanelManifest',
    'sidebarRows','readBundledPanelRows','sidebarPanelAction'].map(method).join('\n');
  const queue = [];
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n'+code+'\n})()'), {
    desktopLocalDirectoryHost: key => key === 'local', desktopSidebarPanelId: id => id,
    bundledPanelClientEnabled: manifest => !manifest.hasThirdPartyClient,
    verifiesBundledPanelClient: () => new Promise(resolve => queue.push(resolve)),
    desktopBundledPanelRows: (_,local,verified) => local && verified ? rows : []
  });
  const owner = { matchesDirectoryConnection: key=>key==='local' };
  const manifest = { rev: 'revision' };
  Object.assign(page, { data:owner, hostUrl:'local', compatibleClientPluginsGeneration:1, authenticated:false,
    pageActive:true, pageVisible:true, panel:'session', surfaceManifestKnown:true, surfaceManifestRev:manifest.rev,
    compatibleClientPlugins:false, bundledPanelSlots:[], authenticatedLocalOwner(){return this.authenticated;},
    registerChatImport(){}, surfaceCacheContext(){}, sidebarPanelSlots:[] });
  const refresh = () => page.readBundledPanelRows(manifest,page.compatibleClientPluginsGeneration,page.hostUrl);
  const finish = async ok => { queue.shift()(ok); await Promise.resolve(); };
  refresh();
  await finish(true);
  assert.equal(page.sidebarRows().length,0,'baseline not received');
  page.authenticated = true;
  assert.equal(page.sidebarRows(),rows);
  const click = page.sidebarPanelAction(rows[0].panelId,owner);
  click();
  assert.equal(page.panel,'plugin-panels');
  page.focusedPanelRow = rows[0].panelId;
  page.hoveredChromeButton = 'panel:'+rows[0].panelId;
  refresh();
  page.invalidatePanelManifest();
  await finish(true);
  click();
  assert.equal(page.panel,'session','stale catalog cannot reopen');
  assert.equal(page.focusedPanelRow,'');
  assert.equal(page.hoveredChromeButton,'');
  for (const patch of [{hostUrl:'other'}, {data:{}}, {surfaceManifestKnown:false},
    {surfaceManifestRev:'changed'}, {compatibleClientPlugins:true}]) {
    const key=Object.keys(patch)[0], old=page[key];
    refresh();
    Object.assign(page,patch);
    await finish(true);
    page[key]=old;
    assert.equal(page.sidebarRows().length,0,key);
  }
  refresh(); await finish(false);
  assert.equal(page.sidebarRows().length,0,'no verified client');
  assert.ok(method('refreshCompatibleClientPlugins').includes('this.clearBundledPanelRows()'));
  assert.ok(method('invalidateSurfaceCacheForPluginChange').includes('this.invalidatePanelManifest()'));
  assert.ok(method('acceptSurfaceManifest').includes('this.readBundledPanelRows(manifest, generation, host)'));
  assert.ok(native.includes("this.surfaceState === STATE_READY && snapshot.error === 'panel-not-ready'"));
}
