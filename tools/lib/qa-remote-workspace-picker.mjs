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
  const methods = ['workspacePickerRows', 'heroWorkspaceSessionReady', 'mainPaneHeroWorkspace', 'currentHeroWorkspace',
    'pickHeroWorkspace', 'addHeroWorkspace', 'draftSendPageVisible', 'addLandingWorkspace', 'externalDirectoryAvailable', 'externalDirectoryCurrent',
    'workspaceFolderScopeCurrent', 'landingDirectoryCurrent', 'adoptLandingDirectory', 'closeExternalDirectory',
    'externalDirectoryOpen', 'advanceNativeSelection', 'cancelLandingDirectory', 'LandingDirectoryPicker',
    'restoreExternalDirectoryFocus'].map(name => method(workspace, name)).join('\n');
  const chooser = picker.slice(picker.indexOf('interface RemoteFolder'), picker.indexOf('  @Builder'))
    .replace('@Component', '').replace('export struct DesktopRemoteWorkspacePicker', 'class Picker').replaceAll('@State ', '');
  const source = [json, origin, 'class Owner {', methods, '}', chooser, method(picker, 'Action'), '}', '({ Owner, Picker, remoteListing })'].join('\n');
  const host = 'https://fixture.invalid';
  const launch = host + '/?token=fixture';
  const timers = new Map();
  let sequence = 0;
  function schedule(fn, ms) { timers.set(++sequence, { fn, ms }); return sequence; }
  function fire(ms) {
    const due = [...timers].find(([, task]) => task.ms === ms);
    assert.ok(due, 'missing timer ' + ms);
    timers.delete(due[0]);
    due[1].fn();
  }
  let props, button;
  const runtime = runInNewContext(stripTypeScriptTypes(source), {
    url: { URL: { parseURL: value => new URL(value) } },
    EMPTY_HERO_WORKSPACE: { owner: '', rows: [] }, DesktopDraftSendPhase: { Idle: 0 },
    KeyCode: { KEYCODE_TAB: 2049, KEYCODE_ESCAPE: 2070 }, KeyType: { Down: 1 }, dialogMaterial: () => undefined,
    DesktopRemoteWorkspacePicker: value => { props = value; },
    DESKTOP_HAIRLINE_BORDER: 0.5, ButtonType: {}, ButtonStyleMode: {}, Radius: {}, Fs: {}, HoverEffect: {}, Color: {}, desktopFocusBox() {},
    Button(label) {
      button = { label };
      return new Proxy({}, { get: (_, name) => function(value) { button[name] = value; return this; } });
    },
    AppStorage: { get: () => launch }, Edge: { Top: 0 }, ScrollAlign: { AUTO: 0 }, Scroller: class { scrollEdge() {} scrollToIndex() {} },
    RpcCancellation: class { cancel() { this.cancelled = true; } },
    $r: name => name, setTimeout: schedule, clearTimeout: id => timers.delete(id)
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
  return { ...runtime, owner, data, calls, timers, fire, props: () => props,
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

async function checkMiller(sources) {
  const ctx = scenario(sources);
  const entry = path => ({ path, name: path.split('/').at(-1) || '/', hidden: path.includes('/.') });
  const root = entry('/'), home = entry('/home'), alpha = entry('/home/A'), hidden = entry('/home/.local');
  const leaf = entry('/home/A/Work');
  const listing = (crumbs, entries) => ({ path: crumbs.at(-1).path, home: home.path, crumbs, entries, truncated: false });
  const levels = new Map([
    [home.path, listing([root, home], [alpha, hidden, entry('/home/other')])],
    [alpha.path, listing([root, home, alpha], [leaf, entry('/home/A/two')])],
    [leaf.path, listing([root, home, alpha, leaf], [])],
    [hidden.path, listing([root, home, hidden], [])]
  ]);
  const calls = [];
  const p = ready(ctx, async (endpoint, body, timeout, limit, sensitive) => {
    calls.push([endpoint, body.path, sensitive]);
    return { ok: true, value: levels.get(body.path?.replace(/\/$/, '') ?? home.path) };
  });
  const rows = source => Array.from({ length: source.totalCount() }, (_, i) => source.getData(i).name);
  await p.load();
  assert.deepEqual(Array.from(p.crumbs, x => x.path), ['/home']);
  assert.deepEqual(rows(p.leftRows), ['A','other']);
  const old = p.leftRows.getData(0);
  const oldKey = p.leftRows.key(old);
  p.beginEdit();
  p.editAddress('/home/a');
  assert.deepEqual(rows(p.leftRows), ['A']);
  assert.equal(p.actionEnabled('remoteOpen'), false);
  assert.equal(p.actionEnabled('remoteNew'), false);
  p.editAddress('/home/miss');
  assert.deepEqual(rows(p.leftRows), ['A','other']);
  p.editAddress('/home/.');
  assert.deepEqual(rows(p.leftRows), ['.local']);
  assert.equal(p.leftRows.key(old), oldKey);
  await p.pick(old, false);
  assert.equal(calls.length, 1, 'stale filtered row');
  await p.pick(p.leftRows.getData(0), false);
  assert.equal(p.selectedPath, hidden.path);
  assert.deepEqual(rows(p.leftRows), ['A','.local','other']);
  assert.equal(p.rightRows.totalCount(), 0);
  await p.pick(p.leftRows.getData(0), false);
  assert.equal(p.selectedPath, alpha.path);
  assert.deepEqual(rows(p.leftRows), ['A','other']);
  assert.deepEqual(rows(p.rightRows), ['Work','two']);
  assert.deepEqual(Array.from(p.crumbs, x => x.name), ['home','A']);
  p.beginEdit();
  p.editAddress('/home/A/wo');
  assert.deepEqual(rows(p.rightRows), ['Work']);
  await p.pick(p.rightRows.getData(0), true);
  assert.equal(p.selectedPath, leaf.path);
  assert.deepEqual(rows(p.leftRows), ['Work','two']);
  await p.load(home.path);
  assert.equal(p.parentLevel, undefined);
  assert.equal(p.selectedPath, '');
  p.beginEdit();
  p.editAddress('/home/A/');
  p.editAddress('/home/A/wo');
  assert.equal(ctx.timers.size, 1);
  ctx.fire(250);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(p.listing.path, alpha.path);
  assert.equal(p.address, '/home/A/wo');
  assert.deepEqual(rows(p.rightRows), ['Work']);
  p.endEdit();
  assert.equal(p.address, alpha.path);
  assert.ok(calls.every(([id,,privateBody]) => id === 'directoryPicker/list' && privateBody));
  await p.open();
  assert.equal(ctx.calls[0][1], alpha.path);

  const corpus = scenario(sources);
  const large = listing([root, home], Array.from({length: 1000}, (_,i) => entry('/home/item' + i)));
  const m = ready(corpus, async () => ({ ok: true, value: large }));
  let reloads = 0;
  const listener = { onDataReloaded() { reloads++; } };
  m.leftRows.registerDataChangeListener(listener);
  await m.load();
  assert.equal(m.leftRows.totalCount(), 1000);
  m.beginEdit();
  m.editAddress('/home/i');
  m.editAddress('/home/ite');
  m.editAddress('/home/ITEM');
  assert.equal(reloads, 1, 'stable 1000-row projection');
  m.editAddress('/home/ITEM99');
  assert.equal(m.leftRows.totalCount(), 11);
  assert.equal(reloads, 2);
  m.editAddress('/home/other/');
  m.aboutToDisappear();
  assert.equal(corpus.timers.size, 0);
  assert.equal(m.leftRows.totalCount(), 0);

  const slow = scenario(sources);
  let resolveParent, pendingCancel;
  const r = ready(slow, async (_, body, __, ___, ____, cancel) => {
    if (body.path === home.path) {
      pendingCancel = cancel;
      return new Promise(resolve => { resolveParent = resolve; });
    }
    return { ok: true, value: levels.get(alpha.path) };
  });
  const pending = r.load(alpha.path);
  await new Promise(resolve => setImmediate(resolve));
  slow.fire(200);
  assert.equal(r.busy, false);
  assert.equal(r.listing.path, alpha.path);
  assert.equal(r.parentLevel, undefined);
  const adopting = r.open();
  assert.equal(pendingCancel.cancelled, true);
  await adopting;
  resolveParent({ ok: true, value: levels.get(home.path) });
  await pending;
  assert.equal(r.parentLevel, undefined);

  const win = scenario(sources);
  const drive = { name: 'D:', path: 'D:\\', hidden: false };
  const tools = { name: 'Tools', path: 'D:\\Tools', hidden: false };
  const inside = { ...tools, path: 'D:\\tools' };
  const w = ready(win, async (_, body) => ({ ok: true, value: body.path === drive.path ?
    { path: drive.path, home: drive.path, crumbs: [drive], entries: [tools], truncated: false } :
    { path: inside.path, home: drive.path, crumbs: [drive, inside], entries: [
      { name: 'One', path: 'D:\\tools\\One', hidden: false },
      { name: 'Two', path: 'D:\\tools\\Two', hidden: false }], truncated: false } }));
  await w.load('D:/tools/', undefined, true);
  assert.equal(w.selectedPath, tools.path);
  w.editAddress('D:/tools/O');
  assert.deepEqual(rows(w.rightRows), ['One']);
  assert.equal(win.timers.size, 0);
}

// Capture the real TextInput callbacks with the primitive epoch passed into
// their @Builder. The component is reused across canceled/reopened drafts.
function editorCallbacks(source, picker, field) {
  const editor = method(source, field === 'folder' ? 'CreateDialog' : 'AddressEditor');
  const chain = editor.slice(editor.indexOf('TextInput({ text: this.' + field));
  const change = chain.match(/\.onChange\((\(value: string,[\s\S]*?\n\s*\})\)/)[1];
  const submit = chain.match(/\.onSubmit\((\(\): void => \{.*?\})\)/)[1];
  return runInNewContext(stripTypeScriptTypes('(function(epoch: number){return {change:' + change +
    ',submit:' + submit + '};})')).call(picker, picker.editorEpoch);
}

async function checkRemoteTargets(sources) {
  const ctx = scenario(sources);
  const root = { name: '/', path: '/', hidden: false };
  const alias = { name: 'alias', path: '/alias', hidden: false };
  const real = { name: 'real', path: '/real', hidden: false };
  const level = (crumbs, entries) => ({ path: crumbs.at(-1).path, home: '/', crumbs, entries, truncated: false });
  const parent = level([root], [alias, real]);
  const calls = [];
  let reply = level([root, real], []);
  const picker = ready(ctx, async (verb, args) => {
    calls.push(verb);
    return { ok: true, value: args.path === undefined || args.path === '/' ? parent : reply };
  });
  await picker.load();
  picker.beginEdit();
  const pathInput = editorCallbacks(sources.picker, picker, 'address');
  picker.endEdit();
  picker.beginEdit();
  pathInput.change('/stale');
  pathInput.submit();
  assert.equal(picker.address, '/');
  picker.endEdit();
  picker.beginCreate();
  const first = editorCallbacks(sources.picker, picker, 'folder');
  first.change('valid');
  assert.equal(picker.folder, 'valid');
  picker.cancelCreate();
  first.change('late');
  assert.equal(picker.folder, '');
  picker.beginCreate();
  const second = editorCallbacks(sources.picker, picker, 'folder');
  second.change('current');
  first.change('stale');
  first.submit();
  assert.equal(picker.folder, 'current');
  assert.deepEqual(calls, ['directoryPicker/list'], 'retired editor callback');
  picker.cancelCreate();

  // A Host may normalize explicit input. It cannot redirect a selection under
  // a different crumb, including a symlink whose real path differs.
  await picker.pick(picker.leftRows.getData(0), false);
  await picker.open();
  assert.equal(picker.canUseDirectory(), false, 'redirected row');
  assert.deepEqual(ctx.calls, []);
  reply = level([root, real, alias], []);
  await picker.pick(picker.leftRows.getData(0), false);
  assert.equal(picker.canUseDirectory(), false, 'wrong parent');
  reply = level([root, alias], []);
  await picker.pick(picker.leftRows.getData(0), false);
  assert.equal(picker.listing.path, alias.path);
  assert.equal(picker.canUseDirectory(), true);
  reply = level([root, real], []);
  picker.beginEdit();
  const input = editorCallbacks(sources.picker, picker, 'address');
  input.change('/alias/../real');
  await picker.load(picker.address);
  assert.equal(picker.listing.path, real.path, 'normalization of typed path');
  await picker.load('/');
  assert.equal(picker.listing.path, '/');
  picker.dismiss();
  second.change('after-close');
  second.submit();
  assert.equal(picker.folder, '');
  assert.ok(calls.every(name => name === 'directoryPicker/list'));
}

async function checkSelectedHero(sources) {
  const setup = () => {
    const s = scenario(sources);
    const o = s.owner;
    s.data.linkAvailable = () => true;
    Object.assign(o, { sessionId: 's', workspaceId: 'original', heroWorkspaceSerial: 0, sessionMenuLanguage: 'en',
      sessionSummaries: [{ id: 's', blank: true }], chat: { sessionId: 's', transcript: [] }, busySessions: [],
      archivedIds: new Set(), quotaDialogToken: -1, workspaceBusy: false, creating: false, settingsOpen: false,
      pluginShellTarget: '', accountOnboarding: { visible: false }, draftSend: { phase: () => 0 },
      workbenchSeedOwns: () => false, workbenchSessionId: () => o.sessionId, accessibilityLabel: text => text,
      groups: [{ id: 'original', title: 'First', path: '/one' }, { id: 'chosen', title: 'Second', path: '/two' }] });
    return s;
  };
  const { owner, calls } = setup();
  const menu = owner.mainPaneHeroWorkspace();
  assert.ok(menu.owner && !menu.owner.includes(owner.hostUrl) && !menu.disabled);
  for (let i = 0; i < 100; i++) assert.equal(owner.mainPaneHeroWorkspace(), menu, 'cache menu on stable projection');
  owner.settingsOpen = true;
  assert.equal(owner.mainPaneHeroWorkspace().rows, menu.rows, 'modal changes reuse rows');
  owner.settingsOpen = false;
  owner.mainPaneHeroWorkspace();
  owner.pickHeroWorkspace('original');
  owner.pickHeroWorkspace('absent');
  assert.deepEqual(calls, []);
  owner.pickHeroWorkspace('chosen');
  assert.deepEqual(calls, [['session','chosen']]);
  owner.nativeSelectionVersion++;
  assert.notEqual(owner.mainPaneHeroWorkspace().owner, menu.owner, 'new selection generation');
  for (const invalidate of [
    o => { o.data = {}; }, o => { o.nativeSelectionVersion++; }, o => { o.sessionId = 'other'; },
    o => { o.groups[1].path = '/different'; }, o => { o.chat.running = true; }, o => { o.chat.loading = true; },
    o => { o.chat.transcript.push({}); }, o => { o.readingFocused = false; }, o => { o.settingsOpen = true; },
    o => { o.archivedIds.add('s'); }, o => { o.data.linkAvailable = () => false; },
    o => { o.draftSend.phase = () => 2; }, o => { o.latestChatLive = { sessionId:'s', partial:'busy' }; },
    o => { o.workbenchSeedOwns = () => true; }, o => { o.chat.coldPaint = true; }
  ]) {
    const sample = setup();
    sample.owner.mainPaneHeroWorkspace();
    invalidate(sample.owner);
    sample.owner.pickHeroWorkspace('chosen');
    assert.deepEqual(sample.calls, [], String(invalidate));
  }
  const local = setup();
  local.owner.directoryAccessGranted = true;
  local.owner.addWorkspace = (picker, callback, session) => local.calls.push([picker, callback, session]);
  local.owner.mainPaneHeroWorkspace();
  local.owner.addHeroWorkspace();
  assert.deepEqual(local.calls, [[true, undefined, 's']]);
  for (const valid of [false,true]) {
    const s = setup();
    s.owner.mainPaneHeroWorkspace();
    s.owner.addHeroWorkspace();
    const scope = s.owner.landingDirectoryScope;
    assert.equal(scope.heroSession, 's');
    assert.equal(s.owner.landingDirectoryCurrent(1, scope), true);
    if (!valid) s.owner.chat.running = true;
    assert.equal(await s.owner.adoptLandingDirectory(1, scope, '/target'), valid, 'running session invalidates picker');
    assert.deepEqual(s.calls, valid ? [['workspace/create','/target'],['reveal','chosen'],['session','chosen']] : []);
  }
}

async function replay(sources) {
  await checkRemoteTargets(sources);
  await checkMiller(sources);
  assert.ok(sources.picker.includes('LazyForEach(source,') && sources.picker.includes('this.Level(this.rightRows, true)'));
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
    if (body.path === '/') return { ok: true, value: { ...list, entries: [child] } };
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
  assert.equal(p.actionLabel('remoteHidden'), 'app.string.remote_workspace_show');
  assert.equal(p.hiddenTone(), 'app.color.desktop_surface_label_secondary');
  p.showHidden = true;
  assert.equal(p.actionLabel('remoteHidden'), 'app.string.remote_workspace_show');
  assert.equal(p.hiddenTone(), 'app.color.desktop_surface_label_primary');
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
  const focus = [];
  p.getUIContext = () => ({ getFocusController: () => ({ requestFocus: id => {
    p.focusKey = id;
    focus.push(id);
  } }) });
  function key(code, shift = false) {
    let stopped = false;
    const handled = p.dialogKey({ type: 1, keyCode: code, getModifierKeyState: keys => shift && keys.includes('Shift'),
      stopPropagation: () => { stopped = true; } });
    assert.equal(handled, true);
    assert.ok(stopped);
  }
  for (const token of [
    '.enabled(!this.creating).focusable(!this.creating)',
    '.hitTestBehavior(this.creating ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)',
    ".accessibilityLevel(this.creating ? 'no-hide-descendants' : 'auto')",
    '.systemMaterial(this.createMaterial)', '.systemMaterial(this.pickerMaterial)',
    '.constraintSize({ maxWidth: 380 })', '.accessibilitySelected(this.showHidden)',
    'Flex({ wrap: FlexWrap.Wrap', '.justifyContent(FlexAlign.End).flexGrow(1).flexShrink(0)'
  ]) assert.ok(picker.includes(token), token);
  p.beginCreate();
  assert.equal(p.creating, true);
  s.fire(30);
  assert.equal(p.focusKey, 'remoteFolder');
  assert.equal(p.actionEnabled('remoteOpen'), false);
  assert.equal(p.actionEnabled('remoteCancel'), false);
  assert.equal(p.hiddenTone(), 'app.color.desktop_surface_label_caption');
  key(2049);
  key(2049);
  assert.deepEqual(focus, ['remoteFolder', 'remoteAbortCreate', 'remoteFolder']);
  p.folder = 'name';
  key(2049, true);
  assert.equal(p.focusKey, 'remoteCreate');
  p.composing = true;
  assert.equal(p.actionEnabled('remoteCreate'), false);
  key(2070);
  assert.equal(p.creating, true);
  p.composing = false;
  p.busy = true;
  key(2070);
  assert.equal(p.creating, true);
  p.busy = false;
  key(2070, true);
  assert.equal(p.creating, true);
  key(2070);
  s.fire(30);
  assert.equal(p.creating, false);
  assert.equal(p.focusKey, 'remoteNew');
  assert.equal(p.folder, '');
  assert.equal(s.owner.externalDirectoryVisit, 1);
  p.beginCreate();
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
  assert.equal(s.render(p, 'remoteCancel').enabled, false);
  assert.equal(s.render(p, 'remoteCreate').enabled, false);
  p.busy = false;
  await p.createFolder();
  assert.deepEqual(seen, [['directoryPicker/list', {}, true],
    ['directoryPicker/createDirectory', { path: '/', name: 'child' }, true],
    ['directoryPicker/list', { path: '/child' }, true], ['directoryPicker/list', { path: '/' }, true]]);
  assert.equal(p.selectedPath, child.path);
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
  await checkSelectedHero(sources);
  await replay(sources);
  if (selfTest) {
    for (const [file, before, after] of [
      ['workspace', 'scope.selection !== this.nativeSelectionVersion || scope.snapshot.selectedId', 'scope.snapshot.selectedId'],
      ['workspace', 'group.id === id && group.path === row.path', 'group.id === id'],
      ['workspace', 'this.draftSend.phase() !== DesktopDraftSendPhase.Idle || !scope.owner.linkAvailable()', '!scope.owner.linkAvailable()'],
      ['workspace', 'this.addWorkspace(true, undefined, heroSession)', 'this.addWorkspace(true)'],
      ['workspace', '(!scope.heroSession || this.heroWorkspaceSessionReady(scope.heroSession))', 'true'],
      ['workspace', 'this.addLandingWorkspace(scope.session);', 'this.addLandingWorkspace();'],
    ]) {
      assert.ok(sources[file].includes(before), before);
      await assert.rejects(checkSelectedHero({ ...sources, [file]: sources[file].replace(before, after) }),
        assert.AssertionError, 'undetected hero mutation: ' + before);
    }
    for (const [file, before, after] of [
      ['data', "this.actions.call('workspace/create', { 'path': path }, 15000, undefined, true)",
        "this.actions.call('workspace/create', { 'path': path })"],
      ['workspace', 'this.externalDirectoryOwner && this.externalDirectoryHost.length', 'this.externalDirectoryHost.length'],
      ['workspace', 'scope.permission === this.archivedAccessGeneration &&', ''],
      ['workspace', 'this.nativeSelectionVersion === scope.selection &&', ''],
      ['workspace', 'this.landingDirectoryScope === scope && this.externalDirectoryCurrent(visit)', 'true'],
      ['picker', 'desktop_approval_primary_hover', 'desktop_surface_hover'],
      ['picker', '.enabled(this.actionEnabled(key))', '.enabled(true)'],
      ['picker', 'this.actionEnabled(key) && (key', 'true && (key'],
      ['picker', 'return this.showHidden ||', 'return false ||'],
      ['picker', '.enabled(!this.creating).focusable(!this.creating)', '.enabled(true)'],
      ['picker', 'HitTestMode.BLOCK_DESCENDANTS', 'HitTestMode.Default'],
      ['picker', "this.creating ? 'no-hide-descendants'", "false ? 'no-hide-descendants'"],
      ['picker', '.systemMaterial(this.createMaterial)', ''],
      ['picker', 'Flex({ wrap: FlexWrap.Wrap', 'Flex({ wrap: FlexWrap.NoWrap'],
      ['picker', "    this.focusAfterLayout('remoteNew');", ''],
      ['picker', 'this.creating || this.busy) { return; }\n    this.folder', 'this.creating) { return; }\n    this.folder'],
      ['picker', "if (this.actionEnabled('remoteCreate')) { ids.push('remoteCreate'); }", "ids.push('remoteCreate');"],
      ['picker', 'this.listing = undefined;', ''],
      ['workspace', 'this.cancelLandingDirectory();\n    return ++this.nativeSelectionVersion;', 'return ++this.nativeSelectionVersion;'],
      ['picker', 'this.address === this.listing.path', 'true'],
      ['picker', '!remoteFolderName(this.folder)', 'false'],
      ['picker', 'epoch === this.editorEpoch &&', ''],
      ['picker', 'if (!this.editorCurrent(epoch, true)) { return; }', ''],
      ['picker', "this.editorCurrent(epoch, true) && this.actionEnabled('remoteCreate')", "this.actionEnabled('remoteCreate')"],
      ['picker', 'target.path !== path ||', ''],
      ['picker', 'target.crumbs[target.crumbs.length - 2].path !== from.path', 'false'],
      ['picker', '!this.mismatchedSelection &&', ''],
      ['picker', 'this.cancelRead.cancel();', ''],
      ['picker', 'this.Level(this.rightRows, true)', ''],
      ['picker', "needle.startsWith('.')", 'false'],
      ['picker', 'row.path === selected ||', ''],
      ['picker', 'this.rows.includes(row)', 'true'],
      ['picker', 'if (!changed && next.length', 'if (false && next.length'],
      ['picker', 'this.stopScan();\n    const token: number = ++this.serial;', 'const token: number = ++this.serial;'],
      ['picker', 'this.address !== value', 'this.address === value'],
      ['picker', 'windows ? row.path.toLowerCase() : row.path', 'row.path'],
      ['picker', 'if (!anchor) {', 'if (!older) {'],
      ['picker', 'true, cancel);', 'false, cancel);'],
    ]) {
      assert.ok(sources[file].includes(before), before);
      await assert.rejects(replay({ ...sources, [file]: sources[file].replace(before, after) }), 'undetected: ' + before);
    }
  }
  console.log('PASS remote landing picker: owner, capability, list/create, cancellation and stale adoption');
}
