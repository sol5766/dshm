/** Run only extracted UI owners with synthetic services. No system selection or Host RPC. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const root = new URL('../../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const plugin = read('hostcore/plugins/dshm-directory-flow/lib/client.js');

// A clean CI checkout has no packed npm tree. Exercise the actual local outlet
// and its cleanup with an opaque leaf instead of copying an upstream picker.
function verifyFlowLifetime() {
  const entries = new Map();
  const effects = [];
  const results = [];
  let api;
  const react = {
    useRef: current => ({ current }),
    useLayoutEffect: fn => effects.push(fn()),
    createElement: (component, props) => component(props)
  };
  const loader = { load(spec) { api = spec.factory(() => react); } };
  runInNewContext(plugin, { window: { __ModuleLoader__: loader }, __DSH_DIRECTORY_PICKER__: { pick() {} } });
  function register(options, component) {
    assert.ok(!entries.has(options.name));
    entries.set(options.name, props => component({ ...options.inject?.(), ...props }));
  }
  const ctx = {
    slots: { inject: (_name, fn) => fn(), register, registerFactory: register },
    remoteAccess: { whenAccess(name, callback) {
      assert.equal(name, 'directoryPicker/pick');
      Array.from(callback());
    } },
    effect: fn => fn()
  };
  api.apply(ctx);
  api.apply(ctx);
  assert.equal(entries.size, 4);
  function renderFactorySlot(name, props) {
    if (name === 'directory.browser.native') return props;
    assert.equal(name, 'directory.browser');
    return entries.get(name)({ ...props, renderFactorySlot });
  }
  const open = id => entries.get('sidebar.workspaces.directoryFlow')({
    open: true, busy: false, renderFactorySlot,
    onPicked: value => results.push([id, value]),
    onCancel: () => results.push([id, 'cancel']),
    onError: () => results.push([id, 'error'])
  });
  const stale = open(1);
  effects.pop()();
  const current = open(2);
  stale.onPicked('late');
  stale.onError('late');
  current.onCancel();
  current.onPicked('duplicate');
  assert.deepEqual(results, [[2, 'cancel']]);
  effects.pop()();
}

async function verifyNative(openWorkspaceOwner) {
  const ets = n => read('entry/src/main/ets/' + n + '.ets');
  const ws = ets('pages/DesktopWorkspace'), view = ets('desktop/DesktopNativePluginSurface');
  assert.match(view, /\$\{this\.directoryScript\(\)\}/);
  assert.match(view, /\.onConsole\(.*this\.directorySignal\(event\)/);
  assert.match(view, /private focusInputOverlayPageOnPress\(\): void \{\s*this\.recordDirectoryPress\(\);/);
  assert.match(ets('desktop/DesktopConversationPane'), /mode: DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS,[^}]+onPickWorkspaceDirectory: this\.onPickWorkspaceDirectory/);
  assert.match(ets('desktop/DesktopSidebarSlotMount'), /mode: DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT,[^}]+onPickWorkspaceDirectory: this\.onPickWorkspaceDirectory/);
  // R26-3：DesktopConversationPane 改由同文件 DesktopMainConversationHost 挂载并读取实例级 handlers；
  // 仅在 handlers 单例仍把 onPickWorkspaceDirectory 绑定到 pickPluginWorkspaceDirectory() 时放行这条等价接线。
  const handlersStart = ws.indexOf('private mainPaneHandlers(): DesktopMainPaneHandlers {');
  const handlersEnd = handlersStart < 0 ? -1 : ws.indexOf('this.mainPaneHandlersCache = handlers;', handlersStart);
  const handlersBindDirectory = handlersStart >= 0 && handlersEnd > handlersStart &&
    ws.slice(handlersStart, handlersEnd).includes('onPickWorkspaceDirectory: (): Promise<string> => this.pickPluginWorkspaceDirectory(),');
  for (const component of ['DesktopConversationPane', 'DesktopSidebarSlotMount', 'DesktopNativePluginSurface']) {
    assert.ok(ws.split(component + '({').slice(1).some(call =>
      call.split('}')[0].includes('onPickWorkspaceDirectory: (): Promise<string> => this.pickPluginWorkspaceDirectory()') ||
      (component === 'DesktopConversationPane' && handlersBindDirectory &&
        call.split('}')[0].includes('onPickWorkspaceDirectory: this.handlers.onPickWorkspaceDirectory'))), component);
  }
  const testMethods = (code, names, env) => runInNewContext(stripTypeScriptTypes('class Fixture {\n' + names.map(name => {
    const at = code.indexOf(' ' + name + '(');
    assert.ok(at >= 0, name);
    return code.slice(code.lastIndexOf('\n', at) + 1, code.indexOf('\n  }', at) + 4);
  }).join('\n') + '\n}\nnew Fixture()'), env);
  const O = 'http://127.0.0.1:3120';
  const launch = O + '/?token=fixture';
  const storage = new Map();
  const AppStorage = { get: key => storage.get(key), setOrCreate: (key, value) => storage.set(key, value) };
  const store = read('platform/src/main/ets/system/HostStore.ets');
  const HostStore = runInNewContext(stripTypeScriptTypes('class Store {\n' +
    store.match(/  static isLocalOrigin\([^]*?\n  \}/)[0] + '\n}\nStore'));
  const source = ['desktopNativePluginTarget', 'desktopNativePluginOrigin', 'desktopLocalDirectoryHost'].map(name => {
    const at = view.indexOf('export function ' + name + '(');
    assert.ok(at >= 0, name);
    return view.slice(at + 'export '.length, view.indexOf('\n}', at) + 2);
  }).join('\n');
  const trust = runInNewContext(stripTypeScriptTypes(source + '\n({ desktopNativePluginOrigin, desktopLocalDirectoryHost })'),
    { HostStore, AppStorage, url: { URL: { parseURL: value => new URL(value) } } });
  const ability = ets('entryability/EntryAbility');
  const env = {
    AppStorage, HostStore, KEY_DIRECTORY_HOST_ORIGIN: 'dshSystemDirectoryHostOrigin',
    KEY_HOST_LAUNCH_URL: 'dshHostLaunchUrl', KEY_HOST_URL: 'base', KEY_HOST_TOKEN: 'token',
    KEY_HOST_TOKEN_STATE: 'state', KEY_HOST_AUTOCONNECT: 'connect', KEY_LAUNCH_HOST: 'dshHost',
    KEY_LAUNCH_TOKEN: 'dshToken', desktopStartupExternalHostRequested: false, desktopStartupMainStorage: undefined,
    getDesktopDirectWorkspaceLease() {}, clearDesktopStartupLocalOrigin() {}, startupMarks: { mark() {} },
    StartupPhase: {}, hilog: { info() {}, warn() {} }, DOMAIN: 0, TAG: '', TOKEN_REFILL_RETRY: 1
  };
  const host = testMethods(ability, ['stripTokenQuery', 'adoptLocalHost', 'applyDesktopStartupIntent'], env);
  Object.assign(host, { persistConnectedHost() {}, setDesktopStartupLocalOrigin() {}, refillLocalHostToken() {} });
  for (const invalid of ['https://foreign.invalid/?token=fixture', O + '/unexpected?token=fixture', O]) {
    host.adoptLocalHost(invalid, 'fixture');
    assert.equal(trust.desktopLocalDirectoryHost(invalid), false);
  }
  host.adoptLocalHost(launch, 'fixture');
  assert.equal(storage.get(env.KEY_DIRECTORY_HOST_ORIGIN), O);
  assert.equal(trust.desktopLocalDirectoryHost(launch), true);
  assert.equal(trust.desktopLocalDirectoryHost(O + '/?token=another'), false);
  const pendingPick = [];
  // refreshDirectoryAccess() 在权限代数变化后复核文件行目标；本夹具只跑目录授权链，
  // 真实源仍有该私有方法（下方断言），这里只补无副作用 stub（fileRow 服务不在本夹具范围）。
  assert.ok(ws.includes('private reconcileFileRowTarget(): void {'), 'real source must keep reconcileFileRowTarget');
  const W = testMethods(ws, ['addWorkspace', 'pickPluginWorkspaceDirectory', 'workspaceFolderScopeCurrent',
    'directoryAccessAllowed', 'refreshDirectoryAccess'], {
    ...trust,
    pickFolder: () => new Promise(resolve => pendingPick.push(resolve)), PickOutcome: { CANCELLED: 'cancel', PICKED: 'success' }
  });
  let grant = true;
  Object.assign(W, { data: { createWorkspace: () => assert.fail('owner must create exactly once') },
    getUIContext: () => ({ getHostContext: () => ({}) }),
    reconcileFileRowTarget: () => {},
    hostUrl: launch, directoryHostOrigin: O, archivedAccessRevision: 1, sessionRowAccess: { allowsDirectoryPicker: () => grant },
    pageVisible: true, pageActive: true, ready: true, directoryAccessGeneration: 3, nativeSelectionVersion: 4, panel: 'session' });
  W.refreshDirectoryAccess();
  const V = testMethods(view, ['recordDirectoryPress', 'directoryOwner', 'directoryScript', 'directorySignal', 'resolveDirectory', 'current', 'canOpenFileSelector'], {
    $r: k => k, ...trust, DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS: 'seats', DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL: 'main',
    DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT: 'sidebar', HitTestMode: { Default: 1 }
  });
  const doc = { location: { origin: O }, crypto: webcrypto, console: { info() { } }, document: { visibilityState: 'visible' },
    navigator: { userActivation: { isActive: true } }, setTimeout: () => 0, clearTimeout() { } };
  doc.window = doc;
  doc.top = doc;
  Object.assign(V, { folderKey: webcrypto.randomUUID(), launchUrl: launch, hostVisible: true, text: () => 'unavailable',
    onPickWorkspaceDirectory: () => W.pickPluginWorkspaceDirectory(), origin: O, alive: true, controllerAttached: true, readyDoc: true,
    revision: 2, documentEpoch: 8, mode: 'settings', webHitTest: () => 1, acceptDocument: href => href === O, controller: { getUrl: () => O, runJavaScript: async (s) => { const res = runInNewContext(s, doc); return W.nativeSelectionVersion % 2 === 0 ? JSON.stringify(res) : res; } } });
  assert.equal(V.directoryScript(), '');
  V.mode = 'sidebar';
  V.presetSidebarSlotId = 'sidebar.settings';
  assert.equal(V.directoryScript(), '');
  V.mode = 'seats';
  for (const external of [true, false]) {
    const other = { location: { origin: external ? 'https://foreign.invalid' : O } };
    other.window = other;
    other.top = external ? other : {};
    runInNewContext(V.directoryScript(), other);
    assert.equal(other.__DSH_DIRECTORY_PICKER__, undefined);
  }
  runInNewContext(V.directoryScript(), doc);
  const picker = doc.__DSH_DIRECTORY_PICKER__;
  assert.equal(typeof picker.pick, 'function');
  doc.navigator.userActivation.isActive = false;
  assert.equal(await picker.pick(), null);
  doc.navigator.userActivation.isActive = true;
  const signal = { message: { getMessage: () => 'DSHM_WORKSPACE_DIRECTORY_REQUEST' } };
  const other = { ...doc, location: { origin: O }, window: undefined };
  delete other.__DSH_DIRECTORY_PICKER__;
  delete other.__DSHM_FOLDER_OWNER__;
  other.window = other;
  other.top = other;
  const otherSurface = Object.assign(Object.create(Object.getPrototypeOf(V)), V, { folderKey: webcrypto.randomUUID() });
  runInNewContext(otherSurface.directoryScript(), other);
  const isolated = other.__DSH_DIRECTORY_PICKER__.pick();
  const target = other.__DSHM_FOLDER_OWNER__;
  assert.equal(target.claim(V.folderKey), '');
  const ticket = target.claim(otherSurface.folderKey);
  assert.match(ticket, /^[a-f0-9]{32}$/);
  target.reply(V.folderKey, ticket, 'wrong-window', false);
  target.reply(otherSurface.folderKey, 'stale', 'wrong-ticket', false);
  target.reply(otherSurface.folderKey, ticket, '', false);
  assert.equal(await isolated, null);
  for (const invalid of ['absent', 'stale', 'document']) {
    const reply = picker.pick();
    assert.equal(doc.__DSHM_FOLDER_OWNER__.claim('wrong'), '');
    if (invalid === 'stale') {
      V.recordDirectoryPress();
      V.directoryPress -= 9000;
    }
    if (invalid === 'document') {
      V.recordDirectoryPress();
      V.documentEpoch++;
    }
    V.directorySignal(signal);
    await new Promise(setImmediate);
    assert.equal(pendingPick.length, 0);
    assert.equal(await reply, null);
  }
  V.documentEpoch = 8;
  grant = false;
  W.refreshDirectoryAccess();
  const denied = picker.pick();
  V.recordDirectoryPress();
  V.directorySignal(signal);
  await new Promise(setImmediate);
  assert.equal(pendingPick.length, 0);
  assert.equal(await denied, null);
  grant = true;
  W.refreshDirectoryAccess();
  if (openWorkspaceOwner) {
    for (let i = 0; i < 3; i++) {
      const answers = [];
      const stop = openWorkspaceOwner(picker, i, { open: true, busy: false, onPicked: name => answers.push(['picked', name]), onCancel: () => answers.push(['cancel']), onError: () => answers.push(['error']) });
      V.recordDirectoryPress();
      V.directorySignal(signal);
      await new Promise(setImmediate);
      assert.equal(pendingPick.length, 1);
      pendingPick.shift()({ outcome: ['success', 'cancel', 'failed'][i], path: 'synthetic', reason: 'error' });
      await new Promise(setImmediate);
      assert.deepEqual(answers, [[['picked', 'synthetic'], ['cancel'], ['error']][i]]);
      stop();
    }
    console.log('PASS end-to-end isolated callbacks through three upstream owner bindings, directory.browser, stock native picker, document script and ArkTS method bodies');
  }
  for (const change of ['cancel', 'permission', 'session', 'hidden', 'selected', 'error', 'epoch']) {
    const reply = picker.pick();
    assert.equal(await picker.pick(), null);
    V.recordDirectoryPress();
    V.directorySignal(signal);
    V.directorySignal(signal);
    await new Promise(setImmediate);
    assert.equal(pendingPick.length, 1);
    if (change === 'hidden')
      V.hostVisible = false;
    if (change === 'permission') {
      grant = false;
      W.refreshDirectoryAccess();
      grant = true;
      W.refreshDirectoryAccess();
    }
    if (change === 'session')
      W.nativeSelectionVersion++;
    if (change === 'epoch')
      V.documentEpoch++;
    pendingPick.shift()({ outcome: change === 'cancel' ? 'cancel' : change === 'error' ? 'failed' : 'success', path: 'synthetic', reason: 'denied' });
    if (change === 'error') {
      await assert.rejects(reply, /unavailable/);
      continue;
    }
    await new Promise(setImmediate);
    if (change === 'epoch')
      assert.equal(await Promise.race([reply, Promise.resolve('unanswered')]), 'unanswered');
    else
      assert.equal(await reply, change === 'selected' ? 'synthetic' : null);
    assert.equal(W.workspaceBusy, false);
    V.hostVisible = true;
  }
  const late = W.pickPluginWorkspaceDirectory();
  assert.equal(pendingPick.length, 1);
  host.applyDesktopStartupIntent({ parameters: { dshHost: O } }, {});
  W.directoryHostOrigin = storage.get(env.KEY_DIRECTORY_HOST_ORIGIN);
  W.refreshDirectoryAccess();
  assert.equal(V.directoryScript(), '');
  assert.equal(W.directoryAccessAllowed(), false);
  pendingPick.shift()({ outcome: 'success', path: 'discard' });
  assert.equal(await late, '');
  host.adoptLocalHost(launch, 'fixture');
  assert.equal(trust.desktopLocalDirectoryHost(launch), false, 'external launch wins across windows including loopback');
  assert.equal(await W.pickPluginWorkspaceDirectory(), '');
  assert.equal(pendingPick.length, 0);
  console.log('PASS ArkTS methods: local Host publication, gesture, single-flight, permission generation, session, window and document isolation');
}
export async function checkDirectoryOwners({ localOnly = false } = {}) {
  verifyFlowLifetime();
  const version = JSON.parse(read('hostcore/core-recipe.json')).coreVersion;
  const core = 'dist/core/work/dsh-core-' + version + '/';
  if (localOnly || !existsSync(new URL(core, root))) {
    await verifyNative();
    console.log('No upstream owner replay in local-only mode or without materialized core');
    return;
  }
  // Load shipped UI code only. Domain services, RPC and React side effects
  // are supplied below so this test cannot create a real workspace.
  const pkg = name => read(core + 'node_modules/@deepseek-ai/dsh-' + name + '/lib/client.js');
  const native = pkg('client-ui-directory-picker-native');
  const browse = pkg('client-ui-directory-picker-browse');
  const workspace = pkg('client-ui-workspace');
  const renderer = pkg('client-ui-renderer');
  const exec = pkg('client-ui-exec-host');
  const forge = pkg('experimental-client-ui-forge');
  const surface = read('hostcore/plugins/dshm-native-plugin-surface/lib/client.js');
  const profile = read(core + 'profiles/ondevice/cordis.patch.yml');
  assert.match(profile, /- id: directory-picker\s+disabled: true/);
  assert.match(profile, /name: '@deepseek-ai\/dshm-directory-flow'/);
  const web = read(core + 'node_modules/@deepseek-ai/dsh-web-app/cordis.patch.yml');
  for (const kind of ['native', 'browse'])
    assert.ok(web.includes('dsh-client-ui-directory-picker-' + kind));
  function slice(source, start, end) {
    const i = source.indexOf(start), j = source.indexOf(end, i + start.length);
    assert.ok(i >= 0 && j > i, start + ' ... ' + end);
    return source.slice(i, j);
  }
  const jsx = (type, props, key) => ({ type, props, key });
  const runtime = { jsx, jsxs: jsx };
  let life;
  const react = { createElement: jsx, useCallback: f => f, useRef: value => ({ current: value }),
    useEffect: f => life.passive.push(f), useLayoutEffect: f => life.layout.push(f) };
  function load(source, globals) {
    let module;
    const req = name => name === 'react' ? react : name === 'react/jsx-runtime' ? runtime : {};
    runInNewContext(source, { ...globals, window: { __ModuleLoader__: { load: spec => { module = spec.factory(req); } } } }, { timeout: 1500 });
    return module;
  }
  const flowNames = ['conversation.hero.workspace.directoryFlow', 'sidebar.workspaces.directoryFlow', 'workspace.picker.directoryFlow'];
  function registry(granted = true) {
    const entries = new Map(), factories = new Map(), calls = [], effects = [], targets = [];
    const add = (table, opts, component) => { assert.ok(!table.has(opts.name), 'duplicate ' + opts.name); table.set(opts.name, { opts, component }); return () => table.delete(opts.name); };
    const ctx = { effect: f => effects.push(f()), locale: { bind: () => x => x, register: () => () => { } },
      uiWorkspace: { listDirectory: (p, s) => { targets.push(['local', p, s]); return []; }, createDirectory: () => assert.fail('creation'), pickDirectory: () => assert.fail('unexpected host picker') },
      remoteAccess: { whenAccess: (name, open) => { assert.equal(name, 'directoryPicker/pick'); if (granted) {
          const result = open();
          if (typeof result === 'function')
            effects.push(result);
          else
            effects.push(...result);
        } } },
      slots: { inject: (_, f) => f(), register: (opts, c) => add(entries, opts, c), registerFactory: (opts, c) => add(factories, opts, c) } };
    const bound = runInNewContext(slice(renderer, 'function boundRenderFactorySlot(', 'const renderSlotCache=') + ';boundRenderFactorySlot', { factoryRenderCache: new WeakMap(), react_jsx_runtime: runtime, FactoryOutlet: 'factory' });
    function render(node) {
      if (!node)
        return node;
      if (typeof node.type === 'function' && node.type.name === 'ActiveFlow')
        return render(node.type(node.props));
      if (node.type !== 'factory')
        return node;
      const { name, inputProps, caller } = node.props;
      const f = factories.get(name);
      assert.ok(f, 'missing ' + name);
      calls.push([caller.name, name]);
      const kit = f.opts.inject();
      for (const k in kit)
        assert.ok(!(k in inputProps));
      return render(f.component({ ...kit, ...inputProps, renderFactorySlot: bound(f.opts) }));
    }
    function mount(name, owner) {
      const e = entries.get(name);
      const instance = { layout: [], passive: [], cleanups: [] };
      life = instance;
      const result = render(e.component({ ...owner, renderFactorySlot: bound(e.opts) }));
      for (const effect of [...instance.layout, ...instance.passive]) {
        const off = effect();
        if (off)
          instance.cleanups.push(off);
      }
      return { result, close: () => instance.cleanups.splice(0).forEach(f => f()) };
    }
    return { ctx, entries, factories, calls, targets, mount, dispose: () => effects.reverse().forEach(f => f?.()) };
  }
  const events = [];
  const owner = id => ({ open: true, busy: false, onPicked: path => events.push([id, 'picked', path]), onCancel: () => events.push([id, 'cancel']), onError: e => events.push([id, 'error', e]) });
  const pending = [];
  const globals = { __DSH_DIRECTORY_PICKER__: { pick: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) } };
  function init(g, grant = true) {
    const r = registry(grant);
    for (const s of [native, browse, plugin]) {
      const p = load(s, g);
      p.apply(r.ctx);
      if (s === plugin)
        p.apply(r.ctx);
    }
    return r;
  }
  for (const n of flowNames)
    assert.ok(workspace.includes('renderSlot(\u0060' + n + '\u0060,owner)'));
  const real = init(globals);
  assert.deepEqual([...real.entries.keys()], flowNames);
  for (const [i, name] of flowNames.entries()) {
    real.mount(name, { ...owner('closed'), open: false });
    assert.equal(pending.length, 0);
    const retired = real.mount(name, owner('retired'));
    retired.close();
    const active = real.mount(name, owner(name));
    assert.equal(pending.length, 2);
    pending.shift().resolve('discard');
    const p = pending.shift();
    if (i === 0)
      p.resolve('synthetic');
    if (i === 1)
      p.resolve(null);
    if (i === 2)
      p.reject('synthetic failure');
    await new Promise(setImmediate);
    active.close();
  }
  assert.deepEqual(events, [[flowNames[0], 'picked', 'synthetic'], [flowNames[1], 'cancel'], [flowNames[2], 'error', 'synthetic failure']]);
  assert.equal(real.calls.filter(([a, b]) => a === 'directory.browser' && b === 'directory.browser.native').length, 6);
  real.dispose();
  assert.equal(real.entries.size, 0);
  assert.equal(init(globals, false).entries.size, 0);
  assert.equal(init({}).entries.size, 0);
  assert.equal(init({ __DSH_DIRECTORY_PICKER_BACKEND__: { kind: 'browse' }, __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'main-panel' }).entries.size, 0);
  const browser = init({ __DSH_DIRECTORY_PICKER_BACKEND__: { kind: 'browse' } });
  const w = browser.mount(flowNames[0], owner('web'));
  const other = browser.mount(flowNames[2], owner('other'));
  assert.equal(w.result.type.name, 'DirectoryBrowser');
  w.result.props.listDirectory('synthetic', 'signal');
  assert.deepEqual(browser.targets, [['local', 'synthetic', 'signal']]);
  w.result.props.onClose();
  w.result.props.onOpen('too late');
  other.result.props.onOpen('other path');
  assert.deepEqual(events.slice(3), [['web', 'cancel'], ['other', 'picked', 'other path']]);
  assert.ok(browser.calls.some(([a, b]) => a === 'directory.browser' && b === 'directory.browser.web'));
  console.log('PASS three real workspace renderSlot sites, factory dispatch through renderer binding, denied/unavailable, native success/cancel/error, retired owner, web selection/cancel and duplicate suppression');
  assert.ok(exec.includes('name:`conversation.hero.options`,id:ID'));
  assert.ok(surface.includes('hero-options-target-mismatch'));
  const remoteCalls = [];
  function mountExec(target) {
    const values = [], refs = [];
    let n = 0, m = 0;
    const hooks = { useState: x => { const i = n++; if (!(i in values))
        values[i] = x; return [values[i], y => { values[i] = y; }]; }, useCallback: f => f,
      useRef: x => refs[m++] ??= { current: x } };
    const ready = runInNewContext(slice(exec, 'function browserListing(', '}function') + '}' + slice(exec, 'function ExecHostOption(', 'var ExecHostRow_module_css_default') + ';ExecHostOption', {
      react: hooks, react_jsx_runtime: runtime, AbortController, AbortSignal, LOCAL: 'local', HOST: 'host:', tipOf: () => '', hostIcon: null,
      ExecHostOption_module_css_default: {}, _deepseek_ai_dsh_client_ui_primitives_client: {}
    });
    const factory = browser.factories.get('directory.browser.dialog');
    const props = {
      useExecHost: () => ({ status: 'ready', state: { selection: null, hosts: [{ handle: target, displayName: 'synthetic' }] } }),
      ensure() { }, t: key => key, clear() { assert.fail('clear'); },
      listDirectories: async (host, path, signal) => { remoteCalls.push(['list', host, path, signal]); return { ok: true, value: { path, directories: ['synthetic'] } }; },
      select: async (host, path) => { remoteCalls.push(['select', host, path]); return { ok: true }; },
      renderFactorySlot(name, input) { assert.equal(name, 'directory.browser.dialog'); return factory.component({ ...factory.opts.inject(), ...input }); }
    };
    function render() { n = 0; m = 0; const wrap = ready(props); return wrap.type(wrap.props).props.children; }
    render()[0].props.onSelect('host:' + target);
    return render;
  }
  const execA = mountExec('A'), execB = mountExec('B');
  const left = execA()[2], right = execB()[2];
  assert.equal(left.type.name, 'DirectoryBrowser');
  assert.equal(left.props.create, undefined);
  assert.deepEqual((await left.props.listDirectory('folderA')).entries, ['synthetic']);
  await right.props.listDirectory('folderB');
  left.props.onClose();
  assert.equal(execA()[2], null);
  assert.equal(remoteCalls[0][3].aborted, true);
  assert.equal(remoteCalls[1][3].aborted, false);
  right.props.onOpen('folderB');
  await new Promise(setImmediate);
  assert.deepEqual(remoteCalls.map(row => row.slice(0, 3)), [['list', 'A', 'folderA'], ['list', 'B', 'folderB'], ['select', 'B', 'folderB']]);
  assert.equal(browser.targets.length, 1);
  console.log('PASS actual ExecHostOption / ReadyOption / directory.browser.dialog. Two host targets, abort isolation, remote selection, no local selection or create');
  const fixtureForge = runInNewContext(slice(forge, 'const REVIEW_PANEL=`forge-review`;', 'const UNDO_HOLD_MS=') +
    slice(forge, 'function ReviewPage(props)', 'const FILE_ADDRESS_PREFIX=') +
    slice(forge, 'function ReviewDetailPane(props)', 'function ReviewTabDetail(') +
    slice(forge, 'const REVIEW_KIND=`forge-review`;', 'function ReviewTabTitle(') +
    ';registerReviewPage', {
    react: { useCallback: f => f, useMemo: f => f(), useEffect() { }, useState: x => [x, () => { }] },
    react_jsx_runtime: runtime, URL, NS: 'forge', actionReporter: () => () => { }, ViewedFiles: class {
    },
    _deepseek_ai_dsh_client_store: { createSnapshotStore: () => ({}) }, createStreamSource: () => ({ close() { } }), pageVisibility: {},
    createReviewStore: () => ({}), ReviewTabTitle() { }, ReviewConversation() { }, ReviewNavIcon() { }, ReviewNavCount() { },
    useMinuteClock: () => 0, scopeRepository: () => null, useHostStream: () => ({}), ReviewPage_module_css_default: {}, clsx: () => '',
    ReviewList() { }, ReviewTabDetail() { }, ReviewDetailView() { }
  });
  function fn(name) {
    const start = surface.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    return surface.slice(start, surface.indexOf('\n}', start) + 2) + '\n';
  }
  function mountForge(access) {
    const items = new Map(), selected = [], requests = [];
    const ctx = { locale: { bind: () => key => key }, effect: f => f(), inject() { }, layout: { selectPanel: id => selected.push(id) },
      remote: { forgePanel: { reviewChangeRequest: (url, signal) => requests.push([url, signal]) } },
      remoteAccess: { whenAccess(name, f) { assert.equal(name, 'forgePanel/reviewLists'); if (access)
          Array.from(f()); } },
      sidebarRightTabs: { register: def => items.set('resource', def) },
      slots: { registerFactory: (options, c) => items.set(options.name, { options, c }), inject: (_, f) => f(),
        register: (options, c) => items.set(options.name, { options, c }), entries: name => items.has(name) ? [items.get(name)] : [] } };
    fixtureForge(ctx, { notices: { report() { } } });
    let dom = null;
    const evaluate = runInNewContext(['liveEntries', 'readMainKeys', 'selectMainPanel', 'evaluateForgeReview'].map(fn).join('\n') + 'evaluateForgeReview', {
      MAIN_SLOT: 'main', FORGE_REVIEW_PANEL: 'forge-review', MODE_FORGE_REVIEW: 'forge-review', FORGE_REVIEW_SLOT: 'forge.review.conversation',
      FORGE_REVIEW_PAGE_SELECTOR: '[data-forge-review-page]', document: { querySelector: selector => selector === '[data-forge-review-page]' ? dom : null }
    });
    const state = { ctx, selected: false, sessionId: 'test-session' };
    return { items, selected, requests, probe: () => evaluate(state), page: x => { dom = x; } };
  }
  const denied = mountForge(false);
  assert.equal(denied.probe().registered, false);
  assert.equal(denied.items.size, 0);
  const review = mountForge(true);
  assert.equal(review.probe().ready, false);
  assert.deepEqual(review.selected, ['forge-review']);
  const detail = review.items.get('forge.review.detail');
  assert.equal(detail.options.children['forge.review.conversation'].scope, 'session');
  const main = review.items.get('main'), tab = review.items.get('sidebar.right.pane.tab');
  assert.equal(main.options.key, 'forge-review');
  function renderFactorySlot(name, props) { assert.equal(name, 'forge.review.detail'); return detail.c({ ...detail.options.inject(), ...props }); }
  const actions = [];
  const urlA = 'https://example.invalid/review/1', urlB = 'https://example.invalid/review/2';
  const mountPage = url => main.c({ ...main.options.inject(), useStore: f => f({ selected: url, unseenQuotes: {}, conversations: {} }),
    useLocale: () => 'en', useMediaQuery: () => false, usePluginNavigation: () => false, renderFactorySlot, t: x => x,
    actions: { conversed: (u, id) => actions.push([u, id]), select: to => actions.push(['back', to]) } });
  const page = mountPage(urlA);
  assert.ok('data-forge-review-page' in page.props);
  review.page(page);
  assert.equal(review.probe().ready, true);
  assert.deepEqual(review.selected, ['forge-review']);
  const viewA = page.props.children.props.children[1], viewB = mountPage(urlB).props.children.props.children[1];
  assert.equal(viewA.type.name, 'ReviewDetailView');
  assert.equal(viewA.key, urlA);
  assert.equal(viewB.key, urlB);
  viewB.props.onConversation('session-B');
  viewA.props.onConversation('session-A');
  viewA.props.navigation.onBack();
  assert.deepEqual(actions, [[urlB, 'session-B'], [urlA, 'session-A'], ['back', null]]);
  const fromTab = (url, id, visible) => tab.c({ useTabInfo: () => ({ tab: { contentId: 'dsh-resource://forge-review/' + encodeURIComponent(url), id, visible } }), renderFactorySlot }).props.children;
  const tabB = fromTab(urlB, 'tab-B', false);
  assert.equal(tabB.type.name, 'ReviewTabDetail');
  assert.equal(tabB.key, urlB);
  assert.equal(tabB.props.tabId, 'tab-B');
  assert.equal(tabB.props.visible, false);
  assert.throws(() => fromTab('file:///synthetic', 'tab-C', true), /not a review address/);
  tabB.props.openChangeRequest(urlB, 'signal-B');
  assert.deepEqual(review.requests, [[urlB, 'signal-B']]);
  console.log('PASS actual forge registration under access, native panel gate, page/tab factory dispatch, URL/session binding, back and invalid address');
  function openWorkspaceOwner(picker, index, owner) {
    const r = init({ __DSH_DIRECTORY_PICKER__: picker });
    const renderSlot = (name, props) => { assert.equal(name, flowNames[index]); return r.mount(name, props); };
    const [hero, factory] = runInNewContext(slice(workspace, 'function surfaceFlow(', 'const EXPAND_SLIDE_MS=') + ';[WorkspacePicker,WorkspacePickerFactory]', { react_jsx_runtime: runtime, WorkspacePickFlow: 'WorkspacePickFlow' });
    const callback = index === 1 ? runInNewContext(slice(workspace, 'owner=>renderSlot(`sidebar.workspaces.directoryFlow`,owner)', ',[renderSlot])'), { renderSlot }) :
      (index === 0 ? hero : factory)({ renderSlot }).props.renderDirectoryFlow;
    const mounted = callback(owner);
    assert.deepEqual(r.calls, [[flowNames[index], 'directory.browser'], ['directory.browser', 'directory.browser.native']]);
    return () => { mounted.close(); r.dispose(); };
  }
  await verifyNative(openWorkspaceOwner);
}
