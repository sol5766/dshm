// Execute the native picker and landing owner without a Host, filesystem or system picker.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

function method(src, name) {
  const match = new RegExp('  private (?:async )?' + name + '\\(').exec(src);
  assert.ok(match, name);
  const end = src.indexOf('\n  }', match.index);
  assert.ok(end >= 0);
  return src.slice(match.index, end + 4);
}

function load(root) {
  const read = name => readFileSync(join(root, name), 'utf8').replaceAll('\r\n', '\n');
  const base = 'entry/src/main/ets/';
  const workspace = read(base + 'pages/DesktopWorkspace.ets');
  const picker = read(base + 'desktop/DesktopRemoteWorkspacePicker.ets');
  const json = read('connection/src/main/ets/protocol/JsonValue.ets').replace(/^export /gm, '');
  const external = read(base + 'desktop/DesktopExternalDirectoryScript.ets');
  const origin = external.slice(external.indexOf('function externalDirectoryOrigin'), external.indexOf('export function externalDirectoryScript'));
  const data = read(base + 'desktop/DesktopWorkspaceData.ets');
  return { workspace, picker, json, origin, data };
}

function scenario({ workspace, picker, json, origin }) {
  const methods = ['addLandingWorkspace', 'externalDirectoryAvailable', 'externalDirectoryCurrent',
    'workspaceFolderScopeCurrent', 'landingDirectoryCurrent', 'adoptLandingDirectory', 'closeExternalDirectory',
    'externalDirectoryOpen', 'advanceNativeSelection', 'cancelLandingDirectory', 'LandingDirectoryPicker',
    'restoreExternalDirectoryFocus'].map(name => method(workspace, name)).join('\n');
  const chooser = picker.slice(picker.indexOf('interface RemoteFolder'), picker.indexOf('  @Builder'))
    .replace('@Component', '').replace('export struct DesktopRemoteWorkspacePicker', 'class Picker').replaceAll('@State ', '');
  const source = [json, origin, 'class Owner {', methods, '}', chooser, method(picker, 'Action'), '}', '({ Owner, Picker, remoteListing })'].join('\n');
  const host = 'https://fixture.invalid';
  const launch = host + '/?token=fixture';
  let props, button;
  const runtime = runInNewContext(stripTypeScriptTypes(source), {
    url: { URL: { parseURL: value => new URL(value) } },
    DesktopRemoteWorkspacePicker: value => { props = value; },
    DESKTOP_HAIRLINE_BORDER: 0.5, ButtonType: {}, ButtonStyleMode: {}, Radius: {}, Fs: {}, HoverEffect: {}, Color: {}, desktopFocusBox() {},
    Button(label) {
      button = { label };
      return new Proxy({}, { get: (_, name) => function(value) { button[name] = value; return this; } });
    },
    AppStorage: { get: () => launch }, Edge: { Top: 0 }, Scroller: class { scrollEdge() {} },
    RpcCancellation: class { cancel() { this.cancelled = true; } },
    $r: name => name, setTimeout: () => 0, clearTimeout() {}
  });
  const calls = [];
  const owner = new runtime.Owner();
  const data = {
    matchesDirectoryConnection: value => value === launch,
    createWorkspace: async path => { calls.push(['workspace/create', path]); return { id: 'chosen' }; }
  };
  Object.assign(owner, {
    data, panel: 'session', hostUrl: launch, externalDirectoryHost: host, externalDirectoryOwner: true,
    pageActive: true, pageVisible: true, ready: true, startupMainWindow: true, readingFocused: true,
    externalDirectoryVisit: 0, externalDirectorySerial: 0, externalDirectoryFocusTimer: -1,
    nativeSelectionVersion: 3, archivedAccessGeneration: 2, accountOnboarding: {}, accountDialog: -1,
    workbenchSessionId: () => '', groups: [{ id: 'chosen' }], scheduleSettingsOverlayPrewarm() {}, prewarmTimingLog() {},
    revealWorkspace: id => calls.push(['reveal', id]), newSession: async id => calls.push(['session', id]),
    addWorkspace: local => calls.push(['local', local])
  });
  return { ...runtime, owner, data, calls, props: () => props,
    render: (row, key, run = () => {}) => { row.Action(key, run); return button; } };
}

function ready(s, call) {
  s.owner.addLandingWorkspace();
  assert.equal(s.owner.externalDirectoryVisit, 1);
  const scope = s.owner.landingDirectoryScope;
  const picker = new s.Picker();
  s.data.actions = { call };
  s.owner.LandingDirectoryPicker(1, scope);
  Object.assign(picker, s.props(), { alive: true });
  return picker;
}

async function checkAdoptionTransport(data, json) {
  const start = data.indexOf('  async createWorkspace(path: string)');
  const end = data.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start);
  const create = data.slice(start, end + 4);
  const service = runInNewContext(stripTypeScriptTypes(json + '\nclass Data { ' + create + ' }\nnew Data()'),
    { workspaceFromHost: record => record });
  const calls = [];
  service.active = true;
  service.workspaces = [];
  service.publish = () => {};
  service.actions = { call: async (endpoint, body, timeout, limit, sensitive) => {
    calls.push([endpoint, body.path, timeout, limit, sensitive]);
    return { ok: true, value: { workspace: { id: 'chosen' } } };
  } };
  assert.equal((await service.createWorkspace('/sample')).id, 'chosen');
  assert.deepEqual(calls, [['workspace/create', '/sample', 15000, undefined, true]]);
}

async function replay(sources) {
  await checkAdoptionTransport(sources.data, sources.json);
  const { picker, workspace } = sources;
  assert.ok(workspace.includes('directoryAvailable: this.directoryAccessGranted || this.externalDirectoryAvailable()'));
  assert.ok(workspace.includes('onAdd: (): void => { this.addLandingWorkspace(); }'));
  assert.ok(workspace.includes('DesktopRemoteWorkspacePicker({'));
  assert.doesNotMatch(picker, /console\.|hilog\.|pickFolder\(|onPickWorkspaceDirectory|\.loadUrl\(/);
  assert.ok(method(workspace, 'onPanelChanged').includes('this.cancelLandingDirectory()'));
  assert.ok(method(workspace, 'onPluginShellSessionChanged').includes('this.cancelLandingDirectory()'));
  assert.ok(!workspace.includes('this.nativeSelectionVersion++;'));
  assert.ok(!picker.includes('enabled: boolean, run:'));
  const s = scenario(sources);
  const root = { name: '/', path: '/', hidden: false };
  const list = { path: '/', home: '/', crumbs: [root], entries: [{ name: '.hidden', path: '/.hidden', hidden: true }], truncated: true };
  assert.ok(s.remoteListing(list)?.truncated);
  for (const raw of [{ ...list, path: 'relative' }, { ...list, crumbs: [] }, { ...list, entries: [null] }]) {
    assert.equal(s.remoteListing(raw), undefined);
  }
  for (const invalid of [{ externalDirectoryOwner: false }, { directoryHostOrigin: 'local' }, { startupMainWindow: false },
    { settingsOpen: true }, { pageVisible: false }, { hostUrl: 'https://other.invalid/' }]) {
    const sample = scenario(sources);
    Object.assign(sample.owner, invalid);
    sample.owner.addLandingWorkspace();
    assert.equal(sample.owner.externalDirectoryVisit, 0, 'owner gate');
    assert.deepEqual(sample.calls, []);
  }
  const local = scenario(sources);
  local.owner.directoryAccessGranted = true;
  local.owner.addLandingWorkspace();
  assert.deepEqual(local.calls, [['local', true]]);
  const denied = scenario(sources);
  const off = ready(denied, async () => ({ ok: false }));
  await off.load();
  assert.equal(off.listing, undefined);
  assert.equal(off.problem, 'app.string.remote_workspace_unavailable');
  await off.open();
  assert.deepEqual(denied.calls, []);

  const child = { path: '/child', name: 'child', hidden: false };
  const seen = [];
  const p = ready(s, async (name, body, timeout, limit, sensitive, cancel) => {
    seen.push([name, JSON.parse(JSON.stringify(body)), sensitive]);
    if (name === 'directoryPicker/createDirectory') return { ok: true, value: child.path };
    assert.ok(cancel);
    return { ok: true, value: body.path ? { ...list, path: child.path, crumbs: [root, child] } : list };
  });
  assert.deepEqual(seen, []);
  await p.load();
  assert.equal(s.render(p, 'remoteParent').enabled, false);
  assert.equal(s.render(p, 'remoteHome').enabled, true);
  assert.equal(s.render(p, 'remoteOpen').enabled, true);
  assert.equal(s.render(p, 'remoteOpen').backgroundColor, 'app.color.desktop_action_fill');
  p.hovered = 'remoteOpen';
  assert.equal(s.render(p, 'remoteOpen').backgroundColor, 'app.color.desktop_approval_primary_hover');
  p.hovered = '';
  assert.equal(s.render(p, 'remoteHidden').label, 'app.string.remote_workspace_show');
  p.showHidden = true;
  assert.equal(s.render(p, 'remoteHidden').label, 'app.string.remote_workspace_hide');
  p.address = '';
  assert.equal(s.render(p, 'remoteGo').enabled, false);
  p.address = '/unverified';
  assert.equal(s.render(p, 'remoteGo').enabled, true);
  assert.equal(s.render(p, 'remoteOpen').enabled, false);
  assert.equal(s.render(p, 'remoteOpen').opacity, 0.4);
  assert.equal(s.render(p, 'remoteNew').enabled, false);
  await p.open();
  assert.deepEqual(s.calls, []);
  p.address = '/';
  p.creating = true;
  for (const name of ['', '.', '..', 'a/b', 'a\\b', 'x\0y']) { p.folder = name; await p.createFolder(); }
  assert.equal(seen.length, 1, 'bad segment');
  p.folder = '';
  let activations = 0;
  const first = s.render(p, 'remoteCreate', () => { activations++; });
  assert.equal(first.enabled, false);
  p.folder = child.name;
  assert.equal(s.render(p, 'remoteCreate').enabled, true);
  first.onClick();
  assert.equal(activations, 1, 'current text enables create');
  p.busy = true;
  first.onHover(true);
  assert.equal(p.hovered, '');
  first.onClick();
  assert.equal(activations, 1, 'late click while busy');
  assert.equal(s.render(p, 'remoteCancel').enabled, true);
  assert.equal(s.render(p, 'remoteCreate').enabled, false);
  p.busy = false;
  await p.createFolder();
  assert.deepEqual(seen, [['directoryPicker/list', {}, true],
    ['directoryPicker/createDirectory', { path: '/', name: 'child' }, true],
    ['directoryPicker/list', { path: '/child' }, true]]);
  assert.equal(s.render(p, 'remoteParent').enabled, true);
  await Promise.all([p.open(), p.open()]);
  assert.deepEqual(s.calls, [['workspace/create', '/child'], ['reveal', 'chosen'], ['session', 'chosen']]);
  assert.equal(s.owner.externalDirectoryVisit, 0);

  const reset = scenario(sources);
  const active = ready(reset, async () => ({ ok: true, value: list }));
  await active.load();
  reset.owner.advanceNativeSelection();
  assert.equal(reset.owner.externalDirectoryOpen(), false);
  assert.equal(reset.owner.landingDirectoryScope, undefined);
  active.aboutToDisappear();
  assert.equal(active.address, '');
  const staleLoad = scenario(sources);
  let resolveRead;
  const modal = ready(staleLoad, () => new Promise(resolve => { resolveRead = resolve; }));
  const inFlight = modal.load();
  staleLoad.owner.nativeSelectionVersion++;
  resolveRead({ ok: false });
  await inFlight;
  assert.equal(staleLoad.owner.externalDirectoryOpen(), false);
  assert.equal(staleLoad.owner.externalDirectoryVisit, 0);
  assert.equal(staleLoad.owner.landingDirectoryScope, undefined);
  assert.equal(modal.busy, false);
  assert.equal(modal.alive, false);

  const retired = scenario(sources);
  let complete, cancellation;
  const stale = ready(retired, (...args) => new Promise(resolve => { cancellation = args[5]; complete = resolve; }));
  const pending = stale.load();
  stale.aboutToDisappear();
  complete({ ok: true, value: list });
  await pending;
  assert.equal(cancellation.cancelled, true);
  assert.equal(stale.listing, undefined);
  for (const invalidate of [
    owner => { owner.archivedAccessGeneration++; }, owner => { owner.nativeSelectionVersion++; },
    owner => { owner.panel = 'settings'; }, owner => { owner.closeExternalDirectory(); owner.addLandingWorkspace(); },
    owner => { owner.data = { ...owner.data }; }, owner => { owner.readingFocused = false; }
  ]) {
    const r = scenario(sources);
    const flow = ready(r, async () => ({ ok: true, value: list }));
    await flow.load();
    const adoption = flow.open();
    invalidate(r.owner);
    await adoption;
    assert.deepEqual(r.calls, [['workspace/create', '/']], 'stale receipt');
    assert.equal(flow.listing, undefined);
    assert.equal(flow.address, '');
    assert.equal(flow.busy, false);
    if (r.owner.externalDirectoryVisit === 2) assert.equal(r.owner.externalDirectoryOpen(), true);
    else assert.equal(r.owner.externalDirectoryVisit, 0);
  }
}

export async function checkRemotePicker(root, selfTest) {
  const sources = load(root);
  await replay(sources);
  if (selfTest) {
    for (const [file, before, after] of [
      ['data', "this.actions.call('workspace/create', { 'path': path }, 15000, undefined, true)",
        "this.actions.call('workspace/create', { 'path': path })"],
      ['workspace', 'this.externalDirectoryOwner &&', ''],
      ['workspace', 'scope.permission === this.archivedAccessGeneration &&', ''],
      ['workspace', 'this.nativeSelectionVersion === scope.selection &&', ''],
      ['workspace', 'this.landingDirectoryScope === scope && this.externalDirectoryCurrent(visit)', 'true'],
      ['picker', 'desktop_approval_primary_hover', 'desktop_surface_hover'],
      ['picker', '.enabled(this.actionEnabled(key))', '.enabled(true)'],
      ['picker', 'this.actionEnabled(key) && (key', 'true && (key'],
      ['picker', 'return this.showHidden ?', 'return false ?'],
      ['picker', 'this.listing = undefined;', ''],
      ['workspace', 'this.cancelLandingDirectory();\n    return ++this.nativeSelectionVersion;', 'return ++this.nativeSelectionVersion;'],
      ['picker', 'this.address === this.listing.path', 'true'],
      ['picker', '!remoteFolderName(this.folder)', 'false'],
      ['picker', 'this.cancelRead?.cancel();', ''],
      ['picker', 'true, cancel);', 'false, cancel);'],
    ]) {
      assert.ok(sources[file].includes(before), before);
      await assert.rejects(replay({ ...sources, [file]: sources[file].replace(before, after) }), 'undetected: ' + before);
    }
  }
  console.log('PASS remote landing picker: owner, capability, list/create, cancellation and stale adoption');
}
