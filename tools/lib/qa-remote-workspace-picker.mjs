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

function editMethod(source, name, change) {
  const match = new RegExp('  private (?:async )?' + name + '\\(').exec(source);
  assert.ok(match, name);
  const start = match.index;
  const end = source.indexOf('\n  }', start);
  assert.ok(end >= 0, name);
  return source.slice(0, start) + change(source.slice(start, end + 4)) + source.slice(end + 4);
}

function prependMethod(source, name, code) {
  return editMethod(source, name, block => {
    const brace = block.indexOf('{');
    assert.ok(brace >= 0, name);
    return block.slice(0, brace + 1) + '\n' + code + block.slice(brace + 1);
  });
}

function appendMethod(source, name, code) {
  return editMethod(source, name, block => {
    const end = block.lastIndexOf('\n  }');
    assert.ok(end >= 0, name);
    return block.slice(0, end) + '\n' + code + block.slice(end);
  });
}

function replaceMethodBody(source, name, body) {
  return editMethod(source, name, block => {
    const brace = block.indexOf('{');
    assert.ok(brace >= 0, name);
    return block.slice(0, brace + 1) + '\n' + body + '\n  }';
  });
}

function injectFunction(source, name, code) {
  const marker = 'function ' + name + '(';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, name);
  const brace = source.indexOf('{', start);
  assert.ok(brace >= 0, name);
  return source.slice(0, brace + 1) + '\n' + code + source.slice(brace + 1);
}

function wrapCreateFolder(source, wrapper) {
  const header = '  private async createFolder(): Promise<void> {';
  const at = source.indexOf(header);
  assert.ok(at >= 0, 'createFolder header');
  return source.slice(0, at) + wrapper +
    source.slice(at).replace(header, '  private async __qaCreateFolder(): Promise<void> {');
}

function checkPaneGeometry(sources) {
  const picker = sources.picker;
  for (const token of [
    'const REMOTE_PANE_MIN_WIDTH: number = 256;',
    'const REMOTE_PANE_GAP: number = 12;',
    'const REMOTE_DUAL_PANE_MIN_WIDTH: number =\n  REMOTE_PANE_MIN_WIDTH * 2 + REMOTE_PANE_GAP * 2 + DESKTOP_HAIRLINE_BORDER;',
    '.constraintSize({ minWidth: REMOTE_PANE_MIN_WIDTH }).layoutWeight(1).padding({ right: Sp.S })',
    'Row({ space: REMOTE_PANE_GAP }) {', 'Divider().vertical(true).strokeWidth(DESKTOP_HAIRLINE_BORDER)',
    'Math.max(this.paneWidth,\n        this.parentLevel === undefined ? REMOTE_PANE_MIN_WIDTH : REMOTE_DUAL_PANE_MIN_WIDTH'
  ]) { assert.ok(picker.includes(token), token); }
  assert.equal(2 * 256 + 2 * 12 + 0.5, 536.5, '双栏最小宽度应为 2×256 + 2×12 + 0.5 = 536.5');
  const left = picker.indexOf('this.Level(this.leftRows, false)');
  const divider = picker.indexOf('Divider().vertical(true).strokeWidth(DESKTOP_HAIRLINE_BORDER)');
  const right = picker.indexOf('this.Level(this.rightRows, true)');
  assert.ok(left >= 0 && left < divider && divider < right, 'PaneStrip 顺序应为左栏、分隔线、右栏');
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
  const source = [json, origin, 'class Owner {', methods, '}', chooser, method(picker, 'Action'), '}', '({ Owner, Picker, remoteListing, directoryPart, directoryAnswers, trail })'].join('\n');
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
  return { ...runtime, directoryPart: runtime.directoryPart, directoryAnswers: runtime.directoryAnswers,
    trail: runtime.trail, owner, data, calls, timers, fire, props: () => props,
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
  p.beginEdit();
  p.address = '';
  assert.equal(s.render(p, 'remoteGo').enabled, false);
  p.address = '/unverified';
  assert.equal(s.render(p, 'remoteGo').enabled, true);
  assert.equal(s.render(p, 'remoteOpen').enabled, false);
  assert.equal(s.render(p, 'remoteOpen').opacity, 0.4);
  assert.equal(s.render(p, 'remoteNew').enabled, false);
  await p.open();
  assert.deepEqual(s.calls, []);
  p.endEdit();
  p.address = '/unverified';
  assert.equal(p.canUseDirectory(), false);
  await p.open();
  assert.deepEqual(s.calls, []);
  p.address = p.listing.path;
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
    'Flex({ wrap: FlexWrap.Wrap',
    "      }\n      this.HiddenToggle()\n      Row().flexBasis(0).flexGrow(1).flexShrink(1)\n" +
      "      this.Action('remoteCancel', (): void => { this.dismiss(); })\n" +
      "      this.Action('remoteOpen', (): void => { this.open(); })"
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
    ['directoryPicker/list', { path: '/' }, true], ['directoryPicker/list', { path: '/child' }, true]]);
  assert.equal(p.selectedPath, child.path);
  assert.equal(s.render(p, 'remoteParent').enabled, true);
  const pendingOpen = p.open();
  assert.equal(s.render(p, 'remoteCancel').enabled, false);
  key(2070);
  assert.equal(p.alive, true);
  assert.equal(s.owner.externalDirectoryOpen(), true);
  await Promise.all([pendingOpen, p.open()]);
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
  await checkRemoteListingAndEdit(sources);
  await checkRemoteCreateEdges(sources);
}

async function checkRemoteListingAndEdit(sources) {
  const probe = scenario(sources);
  const root = { name: '/', path: '/', hidden: false };
  const srv = { name: 'srv', path: '/srv', hidden: false };
  const work = { name: 'work', path: '/srv/work', hidden: false };
  const posixRaw = { path: work.path, crumbs: [root, srv, work], entries: [], truncated: false };
  const posixLevel = probe.remoteListing(posixRaw);
  assert.ok(posixLevel, 'omitted home listing');
  assert.equal(posixLevel.home, undefined, 'omitted home stays absent');
  for (const home of [null, 7, true, ['/srv']]) {
    assert.equal(probe.remoteListing({ ...posixRaw, home }), undefined, 'wrong home type ' + String(home));
  }
  assert.equal(probe.remoteListing({ ...posixRaw, home: '' }), undefined, 'empty home');
  assert.equal(probe.remoteListing({ ...posixRaw, home: 'relative' }), undefined, 'relative home');
  assert.ok(probe.remoteListing({ ...posixRaw, home: '/srv' }), 'string home');
  assert.equal(probe.directoryPart(posixLevel, '/srv/work/alpha'), '/srv/work/');
  assert.equal(probe.directoryPart(posixLevel, 'alpha'), '');
  assert.equal(probe.directoryAnswers(posixLevel, '/srv/work/', ''), true);
  assert.equal(probe.directoryAnswers(posixLevel, '', ''), false);

  const winRoot = { name: 'D:', path: 'D:\\', hidden: false };
  const winWork = { name: 'Work', path: 'D:\\Work', hidden: false };
  const winRaw = { path: winWork.path, crumbs: [winRoot, winWork], entries: [
    { name: 'One', path: 'D:\\Work\\One', hidden: false },
    { name: 'Two words', path: 'D:\\Work\\Two words', hidden: false }], truncated: false };
  const winLevel = probe.remoteListing(winRaw);
  assert.ok(winLevel, 'windows omitted home listing');
  assert.equal(winLevel.home, undefined);
  assert.equal(probe.directoryPart(winLevel, 'D:\\Work\\Sub\\child'), 'D:\\Work\\Sub\\');
  assert.equal(probe.directoryPart(winLevel, 'D:/Work/Sub/child'), 'D:/Work/Sub/');
  assert.equal(probe.directoryPart(winLevel, 'child'), '');
  assert.equal(probe.directoryAnswers(winLevel, 'D:\\Work\\', ''), true);

  const names = source => Array.from({ length: source.totalCount() }, (_, i) => source.getData(i).name);
  const alpha = { name: 'alpha', path: '/srv/work/alpha', hidden: false };
  const twoWords = { name: 'two words', path: '/srv/work/two words', hidden: false };
  const posixListing = { ...posixRaw, entries: [alpha, twoWords] };
  const posixState = scenario(sources);
  const posix = ready(posixState, async () => ({ ok: true, value: posixListing }));
  await posix.load();
  assert.equal(posix.listing.home, undefined);
  assert.deepEqual(Array.from(posix.crumbs, row => row.path), ['/', '/srv', '/srv/work']);
  assert.deepEqual(names(posix.leftRows), ['alpha', 'two words']);
  posix.beginEdit();
  assert.equal(posix.editing, true);
  assert.equal(posix.address, '/srv/work/', 'edit prefills directory with trailing separator');
  posix.editAddress('/srv/work/t');
  assert.deepEqual(names(posix.leftRows), ['two words']);
  posix.editAddress('alpha');
  assert.deepEqual(names(posix.leftRows), ['alpha', 'two words']);
  posix.endEdit();
  assert.equal(posix.address, '/srv/work');

  const winState = scenario(sources);
  const win = ready(winState, async () => ({ ok: true, value: winRaw }));
  await win.load();
  assert.equal(win.listing.home, undefined);
  win.beginEdit();
  assert.equal(win.address, 'D:\\Work\\');
  win.editAddress('D:\\Work\\O');
  assert.deepEqual(names(win.leftRows), ['One']);
  win.editAddress('plain');
  assert.deepEqual(names(win.leftRows), ['One', 'Two words']);
  win.endEdit();

  const rootState = scenario(sources);
  const rootListing = { path: '/', home: '/', crumbs: [root], entries: [], truncated: false };
  const rootPicker = ready(rootState, async () => ({ ok: true, value: rootListing }));
  await rootPicker.load();
  rootPicker.beginEdit();
  assert.equal(rootPicker.address, '/');
  rootPicker.endEdit();

  const manualListing = { path: '/manual/dir', home: '/manual', crumbs: [
    { name: 'dir', path: '/manual/dir', hidden: false }], entries: [], truncated: false };
  const failState = scenario(sources);
  let failCalls = 0;
  const failPicker = ready(failState, async (endpoint, body) => {
    failCalls++;
    if (body.path === '/manual/dir') return { ok: true, value: manualListing };
    return { ok: false };
  });
  await failPicker.load();
  assert.equal(failPicker.listing, undefined);
  assert.equal(failPicker.problem, 'app.string.remote_workspace_unavailable');
  failPicker.beginEdit();
  assert.equal(failPicker.editing, true);
  assert.equal(failPicker.address, '');
  const manualInput = editorCallbacks(sources.picker, failPicker, 'address');
  manualInput.change('/manual/dir');
  assert.equal(failPicker.address, '/manual/dir');
  assert.equal(failState.render(failPicker, 'remoteGo').enabled, true, 'remoteGo on manual absolute path');
  manualInput.submit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failCalls, 2);
  assert.equal(failPicker.listing?.path, '/manual/dir');
  assert.equal(failPicker.selectedPath, '');
  assert.equal(failPicker.address, '/manual/dir');
  assert.equal(failPicker.editing, false);

  const homeListing = { path: '/', home: '/', crumbs: [root], entries: [], truncated: false };
  const backState = scenario(sources);
  const backCalls = [];
  const backPicker = ready(backState, async (endpoint, body) => {
    backCalls.push(body.path);
    if (backCalls.length === 1) return { ok: false };
    return { ok: true, value: homeListing };
  });
  await backPicker.load();
  assert.equal(backPicker.listing, undefined);
  backPicker.beginEdit();
  assert.equal(backPicker.editing, true);
  assert.equal(backPicker.address, '');
  backPicker.endEdit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(backCalls.length, 2);
  assert.equal(backCalls[1], undefined);
  assert.equal(backPicker.listing?.path, '/');
  assert.equal(backPicker.editing, false);
  assert.equal(backPicker.address, '/');

  const slowState = scenario(sources);
  const slowBodies = [];
  let resolveSlow;
  let cancelSlow;
  const slowPicker = ready(slowState, (endpoint, body, timeout, limit, sensitive, cancel) => {
    slowBodies.push(body.path);
    if (slowBodies.length === 1) {
      cancelSlow = cancel;
      return new Promise(resolve => { resolveSlow = resolve; });
    }
    return Promise.resolve({ ok: true, value: homeListing });
  });
  const pendingSlow = slowPicker.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(slowPicker.busy, true);
  slowPicker.beginEdit();
  assert.equal(slowPicker.editing, true);
  assert.equal(slowPicker.address, '');
  assert.equal(slowPicker.busy, false);
  assert.equal(cancelSlow.cancelled, true);
  resolveSlow({ ok: false });
  await pendingSlow;
  assert.equal(slowPicker.editing, true);
  assert.equal(slowPicker.listing, undefined);
  slowPicker.endEdit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(slowBodies.length, 2);
  assert.equal(slowBodies[1], undefined);
  assert.equal(slowPicker.listing?.path, '/');
}

async function checkRemoteCreateEdges(sources) {
  const names = source => Array.from({ length: source.totalCount() }, (_, i) => source.getData(i).name);
  const fresh = scenario(sources);
  const freshRoot = { name: '/', path: '/', hidden: false };
  const freshChild = { name: 'child', path: '/child', hidden: false };
  const freshCalls = [];
  let freshCreated = false;
  const freshPicker = ready(fresh, async (endpoint, body) => {
    freshCalls.push([endpoint, body.path]);
    if (body.path === freshChild.path) {
      return { ok: true, value: { path: freshChild.path, home: freshRoot.path,
        crumbs: [freshRoot, freshChild], entries: [], truncated: false } };
    }
    return { ok: true, value: { path: freshRoot.path, home: freshRoot.path, crumbs: [freshRoot],
      entries: freshCreated ? [freshChild] : [], truncated: false } };
  });
  await freshPicker.load();
  assert.deepEqual(names(freshPicker.leftRows), []);
  freshCreated = true;
  await freshPicker.load(freshChild.path);
  assert.deepEqual(freshCalls, [
    ['directoryPicker/list', undefined],
    ['directoryPicker/list', freshChild.path],
    ['directoryPicker/list', freshRoot.path]
  ], 'stale parent cache refreshes on missing anchor');
  assert.equal(freshPicker.selectedPath, freshChild.path);
  assert.equal(freshPicker.parentLevel?.path, freshRoot.path);
  assert.equal(freshPicker.listing?.path, freshChild.path);
  assert.deepEqual(Array.from(freshPicker.crumbs, row => row.path), [freshRoot.path, freshChild.path]);
  assert.deepEqual(names(freshPicker.leftRows), ['child']);
  const work = { name: 'work', path: '/work', hidden: false };
  const parentListing = { path: '/work', home: '/', crumbs: [work], entries: [], truncated: false };
  const setupCreate = async createImpl => {
    const state = scenario(sources);
    let listCalls = 0;
    let createCalls = 0;
    const p = ready(state, async (endpoint, body) => {
      if (endpoint === 'directoryPicker/createDirectory') {
        createCalls++;
        return createImpl(body);
      }
      listCalls++;
      return { ok: true, value: parentListing };
    });
    await p.load();
    const baseline = listCalls;
    p.beginCreate();
    p.folder = 'Sub';
    return { state, p, baseline, counts: () => ({ listCalls, createCalls }) };
  };
  for (const badPath of ['/other', '/work/Other', '/other/Sub', '/workX/Sub', '/work/Sub/extra', 'relative']) {
    const { p, baseline, counts } = await setupCreate(() => ({ ok: true, value: badPath }));
    await p.createFolder();
    assert.equal(counts().createCalls, 1, badPath + ' create attempts');
    assert.equal(counts().listCalls, baseline, badPath + ' must not list returned path');
    assert.equal(p.listing?.path, '/work', badPath + ' keeps parent listing');
    assert.equal(p.selectedPath, '', badPath + ' must not select');
    assert.equal(p.address, '/work', badPath + ' keeps address');
    assert.equal(p.problem, 'app.string.remote_workspace_create_failed', badPath + ' failure');
  }
  for (const failure of [
    () => ({ ok: false }),
    () => { throw new Error('create failed'); }
  ]) {
    const { p, baseline, counts } = await setupCreate(failure);
    await p.createFolder();
    assert.equal(counts().createCalls, 1, 'failed create not retried');
    assert.equal(counts().listCalls, baseline, 'failed create does not list');
    assert.equal(p.problem, 'app.string.remote_workspace_create_failed');
    assert.equal(p.selectedPath, '');
    assert.equal(p.listing?.path, '/work');
    p.cancelCreate();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(counts().createCalls, 1, 'cancel after failure does not retry');
    assert.equal(counts().listCalls, baseline);
  }
  for (const [label, invalidate] of [
    ['retired', d => d.p.aboutToDisappear()],
    ['selection revoked', d => d.state.owner.advanceNativeSelection()],
    ['access revoked', d => { d.state.owner.archivedAccessGeneration++; }]
  ]) {
    const state = scenario(sources);
    let listCalls = 0;
    let createCalls = 0;
    let resolveCreate;
    const pendingPicker = ready(state, (endpoint, body, timeout, limit, sensitive, cancel) => {
      if (endpoint === 'directoryPicker/createDirectory') {
        createCalls++;
        return new Promise(resolve => { resolveCreate = resolve; });
      }
      listCalls++;
      return Promise.resolve({ ok: true, value: parentListing });
    });
    await pendingPicker.load();
    const baseline = listCalls;
    pendingPicker.beginCreate();
    pendingPicker.folder = 'Sub';
    const creating = pendingPicker.createFolder();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(createCalls, 1, label + ' create started');
    invalidate({ state, p: pendingPicker });
    resolveCreate({ ok: true, value: '/work/Sub' });
    await creating;
    assert.equal(createCalls, 1, label + ' create not retried');
    assert.equal(listCalls, baseline, label + ' stale create does not list');
    assert.deepEqual(state.calls, [], label + ' stale create does not adopt');
    assert.equal(pendingPicker.listing, undefined, label + ' stale listing cleared');
  }

  const spaceState = scenario(sources);
  const spacedExisting = { name: ' existing ', path: '/work/ existing ', hidden: false };
  const spacedChild = { name: '  New Child  ', path: '/work/  New Child  ', hidden: false };
  const spacedParent = { path: '/work', home: '/', crumbs: [work], entries: [spacedExisting], truncated: false };
  const spacedChildListing = { path: spacedChild.path, home: '/', crumbs: [work, spacedChild], entries: [], truncated: false };
  const spaceRequests = [];
  let spaceCreated = false;
  const spacePicker = ready(spaceState, async (endpoint, body) => {
    spaceRequests.push([endpoint, body.path, body.name]);
    if (endpoint === 'directoryPicker/createDirectory') {
      spaceCreated = true;
      return { ok: true, value: body.path + '/' + body.name };
    }
    if (body.path === spacedChild.path) return { ok: true, value: spacedChildListing };
    if (body.path === '/work' && spaceCreated) {
      return { ok: true, value: { ...spacedParent, entries: [spacedExisting, spacedChild] } };
    }
    return { ok: true, value: spacedParent };
  });
  await spacePicker.load();
  assert.deepEqual(names(spacePicker.leftRows), [' existing ']);
  spacePicker.beginCreate();
  spacePicker.folder = '  New Child  ';
  await spacePicker.createFolder();
  const createAt = spaceRequests.findIndex(([endpoint]) => endpoint === 'directoryPicker/createDirectory');
  assert.ok(createAt >= 0);
  assert.deepEqual(spaceRequests[createAt], ['directoryPicker/createDirectory', '/work', '  New Child  ']);
  const afterCreate = spaceRequests.slice(createAt + 1)
    .filter(([endpoint]) => endpoint === 'directoryPicker/list').map(([, path]) => path);
  assert.deepEqual(afterCreate, ['/work', spacedChild.path], 'create refreshes parent before child');
  assert.equal(spacePicker.selectedPath, spacedChild.path);
  assert.equal(spacePicker.listing?.path, spacedChild.path);
  assert.equal(spacePicker.address, spacedChild.path);
  await spacePicker.open();
  assert.equal(spaceState.calls[0][1], spacedChild.path);
}

export async function checkRemotePicker(root, selfTest) {
  const sources = load(root);
  checkPaneGeometry(sources);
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
      ['picker', "      }\n      this.HiddenToggle()\n      Row().flexBasis(0).flexGrow(1).flexShrink(1)\n",
        "        this.HiddenToggle()\n      }\n      Row().flexGrow(1).flexShrink(0)\n"],
      ['picker', "    this.focusAfterLayout('remoteNew');", ''],
      ['picker', 'this.creating || this.busy) { return; }\n    this.folder', 'this.creating) { return; }\n    this.folder'],
      ['picker', "if (this.actionEnabled('remoteCreate')) { ids.push('remoteCreate'); }", "ids.push('remoteCreate');"],
      ['picker', 'this.listing = undefined;', ''],
      ['workspace', 'this.cancelLandingDirectory();\n    if (this.chatImportRequest)', 'if (this.chatImportRequest)'],
      ['picker', 'this.address === this.listing.path', 'true'],
      ['picker', '!remoteFolderName(name)', 'false'],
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
    const mutations = [
      ['home 可缺省被拒绝', s => ({ ...s, picker: injectFunction(s.picker, 'remoteListing',
        "if (raw && typeof raw === 'object' && raw.home === undefined) { return undefined; }") })],
      ['home 显式错类型被接受', s => ({ ...s, picker: injectFunction(s.picker, 'remoteListing',
        "if (raw && typeof raw === 'object' && raw.home !== undefined && typeof raw.home !== 'string') { raw.home = '/'; }") })],
      ['无 home 分隔符未按首面包屑推断', s => ({ ...s, picker: injectFunction(s.picker, 'directoryPart',
        "if (level.home === undefined) { return ''; }") })],
      ['无 home 目录答案未按首面包屑推断', s => ({ ...s, picker: injectFunction(s.picker, 'directoryAnswers',
        "if (level.home === undefined) { return false; }") })],
      ['面包屑替换缺失 home', s => ({ ...s, picker: injectFunction(s.picker, 'trail',
        "if (level.home === undefined) { return level.crumbs.slice(level.crumbs.length - 1); }") })],
      ['初始失败或慢响应拒绝 beginEdit', s => ({ ...s, picker: prependMethod(s.picker, 'beginEdit',
        "if (this.listing === undefined || this.busy) { return; }") })],
      ['编辑地址未补尾分隔符或不为空', s => ({ ...s, picker: appendMethod(s.picker, 'beginEdit',
        "if (this.listing === undefined) { this.address = 'stale'; } else { this.address = this.listing.path; }") })],
      ['remoteGo 无 listing 不可用', s => ({ ...s, picker: prependMethod(s.picker, 'actionEnabled',
        "if (key === 'remoteGo' && this.listing === undefined) { return false; }") })],
      ['endEdit 无 listing 不重读首页', s => ({ ...s, picker: prependMethod(s.picker, 'endEdit',
        "if (this.listing === undefined) { this.stopScan(); this.editing = false; this.composing = false; this.address = ''; this.problem = undefined; this.refreshRows(); return; }") })],
      ['新建顺序或返回校验回退旧实现', s => ({ ...s, picker: prependMethod(s.picker, 'createFolder',
        "if (this.host !== undefined && this.listing !== undefined && this.creating && this.folder) {\n" +
        "      const __qaParent = this.listing;\n" +
        "      const __qaHost = this.host;\n" +
        "      this.busy = true;\n" +
        "      const __qaResult = await __qaHost.call('directoryPicker/createDirectory', { 'path': __qaParent.path, 'name': this.folder }, 15000, 65536, true);\n" +
        "      if (__qaResult && __qaResult.ok && typeof __qaResult.value === 'string') {\n" +
        "        this.creating = false;\n" +
        "        this.busy = false;\n" +
        "        this.folder = '';\n" +
        "        this.address = __qaResult.value;\n" +
        "        await this.load(__qaResult.value);\n" +
        "      } else {\n" +
        "        this.busy = false;\n" +
        "        this.problem = $r('app.string.remote_workspace_create_failed');\n" +
        "      }\n" +
        "      return;\n" +
        "    }") })],
      ['创建失败自动重试', s => ({ ...s, picker: wrapCreateFolder(s.picker,
        "  private async createFolder(): Promise<void> {\n" +
        "    await this.__qaCreateFolder();\n" +
        "    if (this.creating && this.problem !== undefined && this.listing !== undefined) {\n" +
        "      await this.__qaCreateFolder();\n" +
        "    }\n" +
        "  }\n") })],
      ['过期或撤销后仍回写创建结果', s => ({ ...s, picker: replaceMethodBody(s.picker, 'live', 'return true;') })],
      ['新建目录名丢失首尾空格', s => ({ ...s, picker: prependMethod(s.picker, 'createFolder',
        "if (typeof this.folder === 'string') { this.folder = this.folder.trim(); }") })],
    ];
    for (const [name, mutate] of mutations) {
      const mutated = mutate(sources);
      assert.notEqual(mutated.picker, sources.picker, 'mutation applied: ' + name);
      await assert.rejects(replay(mutated), 'undetected: ' + name);
    }
    for (const [name, before, after] of [
      ['双栏最小宽度回退 512.5', 'REMOTE_PANE_MIN_WIDTH * 2 + REMOTE_PANE_GAP * 2 + DESKTOP_HAIRLINE_BORDER', '512.5'],
      ['单栏最小宽度回退 252', 'const REMOTE_PANE_MIN_WIDTH: number = 256;', 'const REMOTE_PANE_MIN_WIDTH: number = 252;'],
      ['双栏分隔线两侧间距缺失', 'Row({ space: REMOTE_PANE_GAP }) {', 'Row({ space: 0 }) {'],
      ['双栏分隔线仅单侧间距 12', 'Row({ space: REMOTE_PANE_GAP }) {\n        this.Level(this.leftRows, false)\n        if (this.parentLevel !== undefined) {\n          Divider().vertical(true).strokeWidth(DESKTOP_HAIRLINE_BORDER)',
        'Row() {\n        this.Level(this.leftRows, false)\n        if (this.parentLevel !== undefined) {\n          Divider().vertical(true).margin({ left: REMOTE_PANE_GAP }).strokeWidth(DESKTOP_HAIRLINE_BORDER)'],
      ['分隔线粗细偏离 hairline', 'strokeWidth(DESKTOP_HAIRLINE_BORDER)', 'strokeWidth(1)']
    ]) {
      const mutated = { ...sources, picker: sources.picker.replace(before, after) };
      assert.notEqual(mutated.picker, sources.picker, 'mutation applied: ' + name);
      assert.throws(() => checkPaneGeometry(mutated), 'undetected: ' + name);
    }
  }
  console.log('PASS remote landing picker: owner, capability, list/create, cancellation and stale adoption');
}
