import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';

const skinPath = 'entry/src/main/ets/desktop/DesktopOriginalSkin.ets';
const dataPath = 'entry/src/main/ets/desktop/DesktopWorkspaceData.ets';
const workspacePath = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const surfacePath = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
const settingsPath = 'entry/src/main/ets/view/SettingsPane.ets';
const webAppPath = 'entry/src/main/ets/pages/WebApp.ets';
const scriptPath = 'entry/src/main/ets/desktop/DesktopWorkspaceSkinScript.ets';
const read = path => readFileSync(path, 'utf8');
const turn = () => new Promise(resolve => setImmediate(resolve));

function executableSkin(source) {
  const start = source.indexOf('@Component\nexport struct DesktopOriginalSkin {');
  const end = source.indexOf('  build() {', start);
  assert(start >= 0 && end > start, 'skin struct lifecycle methods must remain extractable');
  let code = source.slice(start, end) + '}';
  code = code.replace('@Component\n', '').replace('export struct DesktopOriginalSkin', 'class DesktopOriginalSkin');
  code = code.replace(/^\s*@Prop\s+(?:@Watch\('[^']+'\)\s+)?/gm, '  ');
  code = code.replace(/^\s*@State\s+/gm, '  ');
  code = code.replace(/^\s*@Builder\s*$/gm, '');
  code = stripTypeScriptTypes(code, { mode: 'strip' });
  return code;
}

/**
 * 把「皮肤家族」的判据本身也从源码里取出来执行：这样"判据被改成恒真"的变异体
 * 会真的进到被测逻辑里，而不是被测试侧的桩掩盖。
 */
function executableSkinPredicate(source) {
  const constAt = source.indexOf('const SKIN_PLUGIN_SEGMENT');
  const fnAt = source.indexOf('function isSkinPlugin(');
  assert(constAt >= 0 && fnAt > constAt, 'the skin family predicate must stay extractable');
  const constEnd = source.indexOf('\n', constAt) + 1;
  const fnEnd = source.indexOf('\n}', fnAt) + 2;
  const code = source.slice(constAt, constEnd) + source.slice(fnAt, fnEnd) + '\nisSkinPlugin';
  return stripTypeScriptTypes(code, { mode: 'strip' });
}

function executableStorageSignal(source) {
  const start = source.indexOf('export function desktopWorkspaceSkinStorageSignalScript(');
  const end = source.indexOf('\nexport function desktopWorkspaceSkinStart(', start);
  assert(start >= 0 && end > start, 'shared storage signal function must remain extractable');
  const code = source.slice(start, end).replace('export function desktopWorkspaceSkinStorageSignalScript',
    'function desktopWorkspaceSkinStorageSignalScript') + '\ndesktopWorkspaceSkinStorageSignalScript';
  return stripTypeScriptTypes(code, { mode: 'strip' });
}

function verifyShellStorage(surface, workspace) {
  const method = (source, name) => {
    const start = source.indexOf('  private ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  };
  const functions = ['desktopNativePluginTarget', 'desktopNativePluginOrigin', 'desktopLocalDirectoryHost'].map(name => {
    const start = surface.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    return surface.slice(start, surface.indexOf('\n}', start) + 2);
  });
  const store = read('platform/src/main/ets/system/HostStore.ets');
  const hostRule = store.match(/  static isLocalOrigin\([^]*?\n  \}/)[0];
  const modes = Object.fromEntries(Array.from(surface.matchAll(
    /export const (DESKTOP_NATIVE_PLUGIN_MODE_\w+): string = '([^']+)';/g), m => [m[1], m[2]]));
  const origin = 'http://127.0.0.1:3120';
  const launch = origin + '/?token=fixture';
  const values = new Map([['dshHostLaunchUrl', launch], ['dshSystemDirectoryHostOrigin', origin]]);
  const source = ['class HostStore {', hostRule, '}', ...functions, 'class Surface {',
    method(surface, 'shellBarMode'), method(surface, 'shareShellBarStorage'),
    method(surface, 'shellPauseChanged'), method(surface, 'webHitTest'), method(surface, 'webAccessible'),
    method(surface, 'webFocusable'), method(surface, 'overlayResponseRegion'),
    method(workspace, 'shellStorageProfile'), method(workspace, 'shellBarsVisible'),
    method(workspace, 'shellBottomInset'), method(workspace, 'shellBottomViewport'), '}', 'Surface'].join('\n');
  const Surface = runInNewContext(stripTypeScriptTypes(source), {
    ...modes, AppStorage: values, url: { URL: { parseURL: value => new URL(value) } },
    HitTestMode: { Default: 'active', None: 'none' }
  });
  function fixture(change = {}) {
    const view = Object.assign(new Surface(), {
      hostUrl: launch, launchUrl: launch, origin, directoryHostOrigin: origin, ready: true,
      pageVisible: true, startupMainWindow: true, localResumeAuthenticatedUrl: launch,
      data: { hasAuthenticatedResumeSession: () => true }, accountOnboarding: { visible: false },
      getUIContext: () => ({ getSharedLocalStorage: () => new Map([['dshStartupMainWindow', true]]) }),
      workbenchHeight: 900, shellBottomMeasured: 38, pluginShellVisible: () => false,
      shellSlotRegistered: () => true, mode: 'shell-bottom', ...change
    });
    view.shareOriginalWebStorage = view.shellStorageProfile() === 'local';
    return view;
  }
  assert.equal((workspace.match(/ForEach\(\[this\.shellStorageProfile\(\)\], \(profile: string\) =>/g) ?? []).length, 2,
    'reconstruct each Web controller on an identity boundary');
  assert.equal((workspace.match(/shareOriginalWebStorage: profile === 'local', shellBarPaused: this\.pluginShellVisible\(\)/g) ?? []).length, 2);
  assert.equal((surface.match(/this\.shellBarMode\(\) && this\.shareOriginalWebStorage && !this\.shareShellBarStorage\(\)/g) ?? []).length, 2,
    'repeat the storage check before load and on main-frame navigation');
  for (const mode of Object.values(modes)) {
    assert.equal(fixture({ mode }).shareShellBarStorage(), mode === 'shell-bottom' || mode === 'shell-leading', mode);
  }
  const current = fixture();
  assert.equal(current.shareShellBarStorage(), true);
  current.shareOriginalWebStorage = false;
  assert.equal(current.shareShellBarStorage(), false);
  for (const change of [{ startupMainWindow: false }, { localResumeAccountRevoked: true },
    { directoryHostOrigin: '' }, { data: undefined }, { data: { hasAuthenticatedResumeSession: () => false } },
    { localResumeAuthenticatedUrl: launch + '-stale' }]) {
    const isolated = fixture(change);
    assert.equal(isolated.shellStorageProfile(), 'isolated');
    assert.equal(isolated.shareShellBarStorage(), false);
    isolated.pluginShellVisible = () => true;
    assert.equal(isolated.shellBarsVisible(), false);
  }
  for (const change of [{ origin: '' }, { origin: 'https://elsewhere.invalid' },
    { launchUrl: launch + '-stale' }, { getUIContext: () => ({ getSharedLocalStorage: () => undefined }) },
    { getUIContext: () => ({ getSharedLocalStorage: () => new Map([['dshStartupMainWindow', false]]) }) }]) {
    assert.equal(fixture(change).shareShellBarStorage(), false);
  }
  const overlay = fixture();
  assert.equal(overlay.shellBottomInset(), 38);
  overlay.pluginShellVisible = () => true;
  assert.equal(overlay.shellBarsVisible(), true);
  assert.equal(overlay.shellBottomInset(), 38, 'a plugin dialog must not move the composer');
  let blurred = 0;
  const activeElement = { closest: selector => selector.includes('shell-bottom'), blur: () => { blurred++; } };
  const page = { location: { origin }, document: { activeElement } };
  page.window = page.top = page;
  Object.assign(overlay, {
    shellControls: [{ x: 4, y: 2, width: 18, height: 30 }], shellBarPaused: false, bodyReady: true,
    pageWebFocused: true, controllerAttached: true, managerSlotMode: () => false, shellSlotMode: () => true,
    controller: { runJavaScript(script) { runInNewContext(script, page); return Promise.resolve(); } }
  });
  assert.equal(overlay.webHitTest(), 'active');
  assert.equal(overlay.webFocusable(), true);
  overlay.shellBarPaused = true;
  overlay.shellPauseChanged();
  assert.equal(blurred, 1);
  assert.equal(overlay.webHitTest(), 'none');
  assert.equal(overlay.webFocusable(), false);
  assert.equal(overlay.webAccessible(), false);
  assert.equal(overlay.overlayResponseRegion().width, 0);
  assert.equal(overlay.shellBottomInset(), 38);
  assert.equal(overlay.bodyReady, true);
  page.location.origin = 'https://foreign.invalid';
  overlay.shellPauseChanged();
  assert.equal(blurred, 1, 'never act on a different document origin');
  overlay.shellBarPaused = false;
  overlay.shellPauseChanged();
  assert.equal(overlay.webHitTest(), 'none', 'a fresh measurement is required after dismissal');
  assert.equal(overlay.webFocusable(), false);
  values.set('dshSystemDirectoryHostOrigin', '');
  assert.equal(overlay.shareShellBarStorage(), false, 'explicit loopback launch cannot inherit a local profile');
  assert.equal(overlay.shellBottomInset(), 0);
  for (const remote of ['https://example.invalid', 'http://localhost:3120', 'http://127.0.0.1:70000']) {
    values.set('dshHostLaunchUrl', remote);
    values.set('dshSystemDirectoryHostOrigin', remote);
    const foreign = fixture({ hostUrl: remote, launchUrl: remote, origin: remote, localResumeAuthenticatedUrl: remote,
      directoryHostOrigin: remote });
    foreign.shareOriginalWebStorage = true;
    assert.equal(foreign.shareShellBarStorage(), false);
  }
}

// Execute the real parent and document-level checks. The synthetic envelope
// below has no Worker, route, Inspector service, real credentials or file access.
function verifyInspectorProjection(surface, workspace) {
  const method = (source, name) => {
    const start = source.indexOf('  private ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  };
  const functions = ['desktopNativePluginTarget', 'desktopNativePluginOrigin', 'desktopLocalDirectoryHost',
    'sameDesktopNativeOverlayRegions'].map(name => {
    const start = surface.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    return surface.slice(start, surface.indexOf('\n}', start) + 2);
  });
  const hostRule = read('platform/src/main/ets/system/HostStore.ets').match(/  static isLocalOrigin\([^]*?\n  \}/)[0];
  const parent = ['shellStorageProfile', 'inspectorEligible', 'inspectorProfile', 'releaseShellInspector',
    'acceptInspectorSurface', 'shellBottomViewport', 'shellBottomInset', 'shellBarsVisible'];
  const child = ['shellBarMode', 'inspectorDocument', 'shareInspectorStorage', 'inspectorInteractive',
    'withdrawInspector', 'inspectorRegions', 'consumeInspector', 'webHitTest', 'webAccessible',
    'webFocusable', 'webOpacity', 'overlayResponseRegion', 'snapshotScript'];
  const code = ['class HostStore {', hostRule, '}', ...functions, 'class Parent {',
    ...parent.map(name => method(workspace, name)), '} class Child {',
    ...child.map(name => method(surface, name)), '} ({ Parent, Child })'].join('\n');
  const origin = 'http://127.0.0.1:3120', launch = origin + '/?token=fixture';
  const values = new Map([['dshHostLaunchUrl', launch], ['dshSystemDirectoryHostOrigin', origin]]);
  const timers = [];
  const field = type => (row, key) => typeof row?.[key] === type ? row[key] : undefined;
  const { Parent, Child } = runInNewContext(stripTypeScriptTypes(code), {
    AppStorage: values, url: { URL: { parseURL: value => new URL(value) } },
    setTimeout: fn => timers.push(fn), clearTimeout() {}, parseJson: JSON.parse,
    getArray: (row, key) => Array.isArray(row?.[key]) ? row[key] : undefined,
    getRecord: field('object'), getBoolean: field('boolean'), getString: field('string'), getNumber: field('number'),
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS: 'shell-slots', DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM: 'shell-bottom',
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING: 'shell-leading', HitTestMode: { Default: 'active', None: 'none' }
  });
  const make = change => Object.assign(new Parent(), {
    startupMainWindow: true, pageVisible: true, ready: true, directoryHostOrigin: origin, localResumeAuthenticatedUrl: launch,
    hostUrl: launch, data: { hasAuthenticatedResumeSession: () => true, linkAvailable: () => true },
    inspectorGeneration: 0, inspectorHeight: 0, inspectorRequested: false, inspectorMeasured: false,
    inspectorTimer: -1, shellSlotRegistered: () => false, accountOnboarding: { visible: false },
    pluginShellVisible: () => false, workbenchHeight: 800, ...change
  });
  const attach = (host, profile = host.inspectorProfile()) => Object.assign(new Child(), {
    mode: 'shell-slots', inspectorProfile: profile, inspectorEligible: () => host.inspectorEligible() &&
      host.inspectorProfile() === profile, onInspectorSurface: (ok, h) => host.acceptInspectorSurface(profile, ok, h),
    getUIContext: () => ({ getSharedLocalStorage: () => new Map([['dshStartupMainWindow', true]]) }),
    launchUrl: launch, origin, inspectorWidth: 1, inspectorViewport: 1, shellControls: [], bodyReady: true, sections: []
  });
  assert.ok(workspace.includes('ForEach([this.inspectorProfile()], (profile: string) => {'));
  assert.ok(workspace.includes("this.inspectorMeasured && profile === 'inspector' ? HitTestMode.Transparent : HitTestMode.None"));
  assert.equal((surface.match(/this\.inspectorProfile === 'inspector' && !this\.shareInspectorStorage\(\)/g) ?? []).length, 2);
  assert.ok(surface.includes("hostMode === 'shell-slots' && this.inspectorDocument() ?"));
  assert.ok(surface.includes('globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__ = true;'));
  const launcher = { kind: 'launcher', rect: { x: 950, y: 750, width: 34, height: 34 } };
  const menu = { kind: 'menu', rect: { x: 704, y: 486, width: 280, height: 250 } };
  const panel = { kind: 'panel', rect: { x: 0, y: 440, width: 1000, height: 360 } };
  const base = { mode: 'shell-slots', ready: true, sections: [], inspectorAvailable: true, inspectorOpen: false,
    inspectorManual: false, viewportWidth: 1000, viewportHeight: 800, height: 0, controls: [launcher] };
  const deliver = (view, change = {}, authorized = true) => {
    const page = { location: { origin }, __DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__: authorized,
      __DSHM_NATIVE_PLUGIN_SURFACE__: { mode: 'shell-slots', snapshot: () => ({ ...base, ...change }) } };
    page.top = page.window = page;
    const wire = runInNewContext(view.snapshotScript(), page);
    view.consumeInspector(JSON.stringify(wire));
  };
  const host = make();
  const probe = attach(host);
  assert.equal(probe.shareInspectorStorage(), false);
  deliver(probe, {}, false);
  deliver(probe, { inspectorAvailable: false });
  assert.equal(host.inspectorRequested, false, 'no regular browser profile for missing eligibility');
  deliver(probe, { viewportWidth: 1, viewportHeight: 1, controls: [] });
  assert.equal(host.inspectorProfile(), 'inspector');
  assert.equal(probe.inspectorDocument(), false, 'old controller lost its binding');
  assert.equal(probe.webOpacity(), 0);
  const card = attach(host);
  assert.equal(card.shareInspectorStorage(), true);
  assert.equal(card.webHitTest(), 'none', 'never replay the old document geometry');
  deliver(card, { inspectorAvailable: false });
  assert.equal(host.inspectorMeasured, false);
  deliver(card, { viewportWidth: 1, viewportHeight: 1, controls: [] });
  assert.equal(host.inspectorMeasured, true);
  assert.equal(card.webOpacity(), 0);
  timers.at(-1)();
  assert.equal(host.inspectorRequested, true, 'late timeout must not discard a verified document');
  card.inspectorWidth = 1000;
  card.inspectorViewport = 800;
  deliver(card);
  assert.equal(card.webHitTest(), 'active');
  assert.equal(card.webFocusable(), true);
  assert.equal(card.webAccessible(), true);
  assert.equal(host.shellBottomInset(), 0);
  assert.deepEqual(JSON.parse(JSON.stringify(card.overlayResponseRegion())), [launcher.rect]);
  deliver(card, { controls: [launcher, menu] });
  assert.equal(card.shellControls.length, 2);
  const open = { inspectorOpen: true, inspectorManual: true, height: 360, controls: [panel] };
  for (const invalid of [{ ...open, inspectorManual: false }, { ...open, height: 799 },
    { ...open, controls: [launcher] }, { controls: [panel] }, { controls: [launcher, launcher] },
    { controls: [{ ...launcher, rect: { ...launcher.rect, x: 10 } }] },
    { viewportWidth: 960, controls: [{ ...launcher, rect: { ...launcher.rect, x: 910 } }] },
    { controls: [{ ...menu, rect: { ...menu.rect, width: 1000 } }] }, { controls: [] }]) {
    deliver(card, invalid);
    assert.equal(card.webHitTest(), 'none', JSON.stringify(invalid));
    assert.equal(host.shellBottomInset(), 0);
  }
  deliver(card, open);
  assert.equal(host.shellBottomInset(), 360);
  assert.deepEqual(JSON.parse(JSON.stringify(card.overlayResponseRegion())), [panel.rect]);
  card.shellBarPaused = true;
  assert.equal(card.webHitTest(), 'none');
  assert.equal(card.webFocusable(), false);
  assert.equal(card.webAccessible(), false);
  card.shellBarPaused = false;
  deliver(card);
  assert.equal(host.shellBottomInset(), 0);
  deliver(card, { inspectorAvailable: false });
  assert.equal(card.webOpacity(), 0);
  assert.equal(host.inspectorRequested, false);
  deliver(attach(host));
  assert.equal(host.inspectorRequested, false, 'withdrawal cannot repeatedly reload the browser');
  const timeout = make();
  deliver(attach(timeout));
  timers.at(-1)();
  deliver(attach(timeout));
  assert.equal(timeout.inspectorRequested, false, 'failed replacement must not create a reload loop');
  for (const change of [{ startupMainWindow: false }, { directoryHostOrigin: '' }, { pageVisible: false },
    { localResumeAccountRevoked: true }, { data: undefined }, { localResumeAuthenticatedUrl: launch + '-stale' },
    { data: { hasAuthenticatedResumeSession: () => false, linkAvailable: () => true } },
    { data: { hasAuthenticatedResumeSession: () => true, linkAvailable: () => false } }]) {
    const denied = make({ ...change, inspectorRequested: true });
    assert.equal(denied.inspectorProfile(), 'isolated');
    assert.equal(attach(denied, 'inspector').shareInspectorStorage(), false);
  }
  const local = make({ inspectorRequested: true });
  for (const change of [{ mode: 'shell-bottom' }, { mode: 'settings' }, { inspectorEligible: () => false },
    { getUIContext: () => ({ getSharedLocalStorage: () => undefined }) }, { origin: 'https://other.invalid' },
    { launchUrl: launch + '-stale' }]) {
    assert.equal(Object.assign(attach(local), change).shareInspectorStorage(), false);
  }
  values.set('dshSystemDirectoryHostOrigin', '');
  assert.equal(attach(local, 'inspector').shareInspectorStorage(), false, 'explicit external loopback cannot share');
}

function verifyStorageProfileBoundary(surface, settings, skin, webApp) {
  // 设置面仍需显式选择。另两处整壳控件同时核对主窗、本机发布和当前认证。
  assert.ok(surface.includes('shareOriginalWebStorage: boolean = false') &&
    surface.includes('incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() || this.sidebarFooterMode() ||\n' +
      '        this.shareShellBarStorage() || this.shareInspectorStorage() ||\n' +
      '        this.managerSlotMode() || this.approvalSurfaceMode() || this.forgeReviewMode() ||\n' +
      '        (this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS))'),
  'only explicit original settings and identity-checked shell controls may opt in');
  verifyShellStorage(surface, workspace);
  verifyInspectorProjection(surface, workspace);
  assert.equal((settings.match(/shareOriginalWebStorage:\s*true/g) ?? []).length, 1,
    'only the single shared original settings surface (plugin section ∪ interface WebUI) opts in');
  assert.equal((settings.match(/DesktopNativePluginSurface\(\{\s*launchUrl: this\.desktopPluginSurfaceUrl, compact: this\.settingsCompact,\s*shareOriginalWebStorage: true,/g) ?? []).length, 1,
    'the opt-in must be explicit and scoped to desktop settings on the single shared C');
  assert.equal((settings.match(/DesktopNativePluginSurface\(\{/g) ?? []).length, 1,
    'R36: no second plugin surface mount site may re-opt in to original storage');
  assert.ok(skin.includes("Web({ src: 'about:blank', controller: controller, incognitoMode: false })"),
    'the bounded same-origin skin sampler reads the regular browser profile');
  assert.ok(webApp.includes('this.installDesktopSkinStorageSignal(event.url)') &&
    webApp.includes('emitter.emit(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, { data: origin })'),
  'the ordinary desktop WebUI sends same-origin invalidations to an active native skin');
  const script = read(scriptPath);
  assert.ok(script.includes('if (tracked && previous !== store.getItem(key)) signalChange();') &&
    script.includes('if (existed) signalChange();') && script.includes('if (changed) signalChange();'),
  'only actual localStorage mutations signal a recapture');
  assert.ok(surface.includes('emitter.emit(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, { data: this.origin })'),
    'native settings reports only its already-bound Host origin');
}

function verifyStorageSignalBehavior(source) {
  const runStorageSignal = runInNewContext(executableStorageSignal(source), {
    DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX: '__DSHM_DESKTOP_SKIN_STORAGE__:', JSON, Object, String
  });
  const values = new Map();
  class StorageMock {
    getItem(key) { return values.has(key) ? values.get(key) : null; }
    setItem(key, value) { values.set(key, String(value)); }
    removeItem(key) { values.delete(key); }
    clear() { values.clear(); }
    get length() { return values.size; }
  }
  const messages = [];
  const localStorage = new StorageMock();
  const page = { location: { origin: 'http://127.0.0.1:8787' }, localStorage: localStorage };
  page.top = page;
  const script = runStorageSignal(page.location.origin, 'epoch-5', false);
  runInNewContext(script, {
    window: page, location: page.location, Storage: StorageMock, Object, JSON, String,
    console: { info: message => messages.push(message) }
  });
  assert.equal(localStorage.setItem('preferences', 'on'), undefined);
  assert.equal(localStorage.getItem('preferences'), 'on');
  assert.deepEqual(messages, ['__DSHM_DESKTOP_SKIN_STORAGE__:epoch-5'],
    'an actual write emits immediately, with no key or value');
  localStorage.setItem('preferences', 'on');
  assert.equal(messages.length, 1, 'writing the existing value does not emit another invalidation');
  localStorage.removeItem('missing');
  assert.equal(messages.length, 1, 'removing a missing key is not a storage change');
  localStorage.removeItem('preferences');
  assert.equal(messages.length, 2, 'removing an existing key emits one invalidation');
  localStorage.clear();
  assert.equal(messages.length, 2, 'clearing empty storage is not a storage change');
  localStorage.setItem('one', '1');
  localStorage.clear();
  assert.equal(messages.length, 4, 'clear invalidates only when storage actually changed');

  const otherMessages = [];
  const otherStorage = new StorageMock();
  const otherPage = { location: { origin: 'http://other.example' }, localStorage: otherStorage };
  otherPage.top = otherPage;
  runInNewContext(runStorageSignal(page.location.origin, 'epoch-6', false), {
    window: otherPage, location: otherPage.location, Storage: StorageMock, Object, JSON, String,
    console: { info: value => otherMessages.push(value) }
  });
  otherStorage.setItem('key', 'value');
  assert.equal(otherMessages.length, 0, 'a different origin receives no storage observer');
}

function makeSkin(source, calls = []) {
  class Cancellation { constructor() { this.cancelled = false; } cancel() { this.cancelled = true; } }
  class Controller { constructor() { this.id = Math.random(); } }
  class WebBuilder {
    constructor() { this.handlers = {}; }
    width() { return this; } height() { return this; } opacity() { return this; } position() { return this; }
    incognitoMode(value) { this.incognito = value; return this; }
    hitTestBehavior() { return this; } accessibilityLevel() { return this; } javaScriptAccess() { return this; }
    focusable() { return this; } tabIndex() { return this; }
    domStorageAccess() { return this; } databaseAccess() { return this; } fileAccess() { return this; }
    geolocationAccess() { return this; } darkMode() { return this; } forceDarkAccess() { return this; }
    mixedMode() { return this; } allowWindowOpenMethod() { return this; } multiWindowAccess() { return this; }
    runJavaScriptOnDocumentStart() { return this; }
    onControllerAttached(callback) { this.handlers.attached = callback; return this; }
    onPageBegin(callback) { this.handlers.pageBegin = callback; return this; }
    onPageEnd(callback) { this.handlers.pageEnd = callback; return this; }
    onErrorReceive(callback) { this.handlers.error = callback; return this; }
    onHttpErrorReceive(callback) { this.handlers.httpError = callback; return this; }
    onRenderExited(callback) { this.handlers.renderExited = callback; return this; }
    onLoadIntercept(callback) { this.handlers.intercept = callback; return this; }
    onConsole(callback) { this.handlers.console = callback; return this; }
    onPermissionRequest(callback) { this.handlers.permission = callback; return this; }
  }
  class Host {
    constructor(responses = []) { this.responses = responses; this.requests = []; }
    call(...args) {
      this.requests.push(args);
      calls.push(args);
      const response = this.responses.shift();
      if (typeof response === 'function') { return response(...args); }
      return Promise.resolve(response);
    }
  }
  const webBuilders = [];
  const emitterHandlers = new Map();
  const emitter = {
    on: (eventId, callback) => emitterHandlers.set(eventId, callback),
    off: (eventId, callback) => { if (emitterHandlers.get(eventId) === callback) emitterHandlers.delete(eventId); }
  };
  const Ctor = runInNewContext(executableSkin(source) + '\nDesktopOriginalSkin', {
    RpcCancellation: Cancellation,
    webview: { WebviewController: Controller },
    getBoolean: (row, key) => row?.[key], getString: (row, key) => row?.[key],
    getArray: (row, key) => Array.isArray(row?.[key]) ? row[key] : undefined, parseJson: JSON.parse,
    skinImage: value => typeof value === 'string' && value.startsWith('data:image/') ? value : '',
    desktopHostItems: result => result.items,
    desktopNativePluginTarget: value => value + '/plugin-runtime',
    desktopNativePluginOrigin: value => new URL(value).origin,
    desktopWorkspaceSkinOrigin: value => new URL(value).origin,
    DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT: 'dshm.desktop.skin.storage.invalidated',
    emitter,
    SKIN_DIAG_DOMAIN: 0, SKIN_DIAG_TAG: '', hilog: { debug() {}, info() {}, warn() {} },
    isSkinPlugin: runInNewContext(executableSkinPredicate(source), {}),
    DESKTOP_WORKSPACE_SKIN_IMAGE_CHARS: 100,
    DESKTOP_WORKSPACE_SKIN_READ: 'read',
    desktopWorkspaceSkinStart: () => 'start',
    SKIN_TIMEOUT_MS: 9000, SKIN_POLL_MS: 250,
    HitTestMode: { None: 'None' }, WebDarkMode: { Auto: 'Auto' }, MixedMode: { None: 'None' },
    Web: () => { const builder = new WebBuilder(); webBuilders.push(builder); return builder; },
    setInterval: () => 4, clearInterval: () => {}, clearTimeout: () => {},
    setTimeout: callback => { callback(); return 1; },
    Date, console, url: { URL: { parseURL: value => new URL(value) } },
    Object, Array, Promise, RegExp, Math
  });
  const item = enabled => ({ moduleName: '@smalltailqwq/dsh-client-ui-skin-maid-atelier', enabled });
  return { skin: new Ctor(), Host, item, Controller, Cancellation, webBuilders, emitterHandlers };
}

async function assertThrowsMutant(mutant, verifyMutant, label) {
  await assert.rejects(() => verifyMutant(mutant), { code: 'ERR_ASSERTION' },
    `--self-test mutant must fail an assertion: ${label}`);
}

async function verifyStaleTimeoutDoesNotCancelNewRequest(source) {
  const { skin, Host, Cancellation } = makeSkin(source);
  const oldHost = new Host();
  const activeHost = new Host([() => new Promise(() => {})]);
  skin.alive = true; skin.host = activeHost; skin.launchUrl = 'https://new.example/'; skin.appearance = 'dark';
  skin.generation = 8;
  const activeRead = new Cancellation(); skin.pluginManagerRead = activeRead;
  skin.checkPlugin(7, oldHost, 'https://old.example/', 'light');
  assert.equal(activeRead.cancelled, false);
  assert.equal(oldHost.requests.length, 0);
}

async function verifyOutOfOrderRead(source) {
  const { skin, Host, item } = makeSkin(source);
  let resolveOld;
  let resolveNew;
  const host = new Host([
    () => new Promise(resolve => { resolveOld = resolve; }),
    () => new Promise(resolve => { resolveNew = resolve; })
  ]);
  skin.alive = true; skin.host = host; skin.launchUrl = 'https://skin.example/'; skin.appearance = 'dark';
  skin.generation = 3; skin.knownEnabled = false;
  skin.checkPlugin(3, host, skin.launchUrl, skin.appearance);
  const oldRead = skin.pluginManagerRead;
  skin.checkPlugin(3, host, skin.launchUrl, skin.appearance);
  assert.equal(oldRead.cancelled, true);
  resolveNew({ ok: true, items: [item(true)] });
  await turn();
  const currentController = skin.controller;
  assert.equal(skin.webMounted, true);
  resolveOld({ ok: true, items: [item(false)] });
  await turn();
  assert.equal(skin.webMounted, true);
  assert.equal(skin.controller, currentController);
}

async function verifyNoRecaptureAndEnableDisable(source) {
  const { skin, Host, item, webBuilders } = makeSkin(source);
  const host = new Host([
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(false)] },
    { ok: true, items: [item(true)] }
  ]);
  const artwork = [];
  skin.onArtwork = value => artwork.push(value);
  skin.alive = true; skin.host = host; skin.launchUrl = 'https://skin.example/'; skin.appearance = 'dark';
  skin.generation = 1;
  skin.checkPlugin(1, host, skin.launchUrl, skin.appearance);
  await turn();
  const firstController = skin.controller;
  assert.equal(skin.webMounted, true);
  skin.pluginManagerChanged();
  await turn();
  assert.equal(skin.controller, firstController, 'unrelated plugin event must not remount ArkWeb');
  skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AA==', trim: 'trim',
    sidebarSwag: 'data:image/png;base64,AA==', sidebarCorner: 'data:image/png;base64,AA==',
    composerLace: 'data:image/png;base64,AA==' }));
  skin.pluginManagerChanged();
  await turn();
  assert.equal(skin.webMounted, false, 'unchanged manager state does not recapture after a finished sample');
  assert.equal(skin.controller, firstController);
  skin.backdrop = 'data:image/png;base64,AA=='; skin.trim = 'trim';
  skin.artworkSwag = 'swag'; skin.artworkCorner = 'corner'; skin.artworkComposerLace = 'lace';
  skin.pluginManagerChanged();
  await turn();
  assert.equal(skin.webMounted, false);
  assert.equal(skin.backdrop, ''); assert.equal(skin.trim, '');
  assert.equal(JSON.stringify(artwork.at(-1)), '{"swag":"","corner":"","composerLace":""}');
  const oldController = firstController; const oldGeneration = 1;
  skin.probeWeb(oldController, oldGeneration);
  const oldCallbacks = webBuilders.at(-1).handlers;
  skin.pluginManagerChanged();
  await turn();
  const newController = skin.controller; const newGeneration = skin.generation;
  assert.equal(skin.webMounted, true);
  assert.notEqual(newController, oldController);
  const epoch = skin.documentEpoch;
  oldCallbacks.pageBegin({});
  oldCallbacks.renderExited({});
  assert.equal(skin.webMounted, true, 'late callbacks from retired ArkWeb must not discard the new capture');
  assert.equal(skin.controller, newController);
  assert.equal(skin.documentEpoch, epoch, 'retired page-begin must not mutate the new document state');
  assert.equal(skin.generation, newGeneration);
}

async function verifyStorageInvalidationCoalescesAndKeepsDirtyState(source) {
  const { skin, Host, item, emitterHandlers } = makeSkin(source);
  const host = new Host([
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(true)] }
  ]);
  const artwork = [];
  skin.onArtwork = value => artwork.push(value);
  skin.host = host;
  skin.launchUrl = 'https://skin.example/';
  skin.appearance = 'dark';
  skin.aboutToAppear();
  await turn();
  assert.equal(skin.webMounted, true, 'enabled skin mounts a bounded sampler');
  assert.equal(skin.sampleStorageRevision, 0);
  skin.controllerAttached = true;
  skin.readyDoc = true;

  const notify = emitterHandlers.get('dshm.desktop.skin.storage.invalidated');
  assert.equal(typeof notify, 'function', 'active ArkUI skin listens to value-free invalidations');
  notify({ data: 'https://skin.example' });
  notify({ data: 'https://skin.example' });
  assert.equal(skin.storageRevision, 2);
  assert.equal(skin.webMounted, true, 'in-flight capture is not cancelled by a storage write');

  skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AA==',
    trim: '', sidebarSwag: '', sidebarCorner: '', composerLace: '' }));
  await turn();
  assert.equal(skin.webMounted, true, 'dirty revision gets one trailing bounded recapture');
  assert.equal(skin.sampleStorageRevision, 2, 'trailing sample binds to the newest dirty revision');
  skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AQ==',
    trim: '', sidebarSwag: '', sidebarCorner: '', composerLace: '' }));
  assert.equal(skin.storageDirty, false, 'successful current revision clears the dirty latch');
  assert.equal(skin.webMounted, false, 'successful capture releases ArkWeb');
  assert.equal(skin.backdrop, 'data:image/png;base64,AQ==');

  notify({ data: 'https://other.example' });
  assert.equal(skin.storageRevision, 2, 'another Host origin is ignored');
  notify({ data: 'https://skin.example' });
  await turn();
  assert.equal(skin.webMounted, true, 'a later same-origin write starts one short sample');
  assert.equal(host.requests.length, 3, 'coalesced bursts perform one current loader read each');
}

async function verifyDefaultThenStockReenable(source) {
  const { skin, Host, item, emitterHandlers } = makeSkin(source);
  const host = new Host([
    { ok: true, items: [item(true)] },
    { ok: true, items: [item(false)] },
    { ok: true, items: [item(false)] },
    { ok: true, items: [item(true)] }
  ]);
  skin.host = host;
  skin.launchUrl = 'https://skin.example/';
  skin.appearance = 'dark';
  skin.aboutToAppear();
  await turn();
  assert.equal(skin.knownEnabled, true);
  assert.equal(skin.webMounted, true);
  skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AA==', trim: '',
    sidebarSwag: 'data:image/png;base64,AA==', sidebarCorner: '', composerLace: 'data:image/png;base64,AA==' }));
  assert.equal(skin.backdrop.length > 0, true);

  skin.pluginManagerChanged();
  await turn();
  assert.equal(skin.knownEnabled, false, 'default selection is confirmed by the real disabled loader row');
  assert.equal(skin.webMounted, false, 'disabled row creates no hidden sampler');
  assert.equal(skin.backdrop, '', 'default state clears the old native art');

  const notify = emitterHandlers.get('dshm.desktop.skin.storage.invalidated');
  notify({ data: 'https://skin.example' });
  await turn();
  assert.equal(skin.knownEnabled, false, 'a reenable invalidation first rechecks the disabled Host row');
  assert.equal(skin.storageDirty, false, 'confirmed still-disabled state consumes the dirty signal');
  assert.equal(skin.webMounted, false, 'confirmed disabled state remains WebView-free');

  notify({ data: 'https://other.example' });
  assert.equal(host.requests.length, 3, 'foreign origin cannot recheck or mount another Host');
  notify({ data: 'https://skin.example' });
  await turn();
  assert.equal(skin.knownEnabled, true, 'stock reenable is confirmed by the real enabled loader row');
  assert.equal(skin.webMounted, true, 'confirmed reenable remounts the original same-origin sampler');
  assert.equal(skin.storageDirty, true, 'the new sample retains the latest storage revision until captured');
  assert.equal(host.requests.length, 4);
}

/**
 * 皮肤家族的识别不看具体包：任何模块名带 `-skin-` 的已启用插件都会让探针挂载，
 * 画不画由探针读到的图形变量决定；非皮肤插件即使启用也不挂探针。
 * 这条同时锁住"点名单一包"的退化（原生绘制只该认契约，不该认包名）。
 */
async function verifySkinFamilyGate(source) {
  const fork = makeSkin(source);
  fork.skin.alive = true;
  fork.skin.launchUrl = 'https://skin.example/'; fork.skin.appearance = 'dark';
  fork.skin.generation = 1;
  const forkHost = new fork.Host([{ ok: true, items: [{ moduleName: '@someone/another-skin-fork', enabled: true }] }]);
  fork.skin.host = forkHost;
  fork.skin.checkPlugin(1, forkHost, fork.skin.launchUrl, fork.skin.appearance);
  await turn();
  assert.equal(fork.skin.webMounted, true, 'any enabled -skin- module must start the artwork probe');

  const other = makeSkin(source);
  other.skin.alive = true;
  other.skin.launchUrl = 'https://skin.example/'; other.skin.appearance = 'dark';
  other.skin.generation = 1;
  const otherHost = new other.Host([{ ok: true, items: [
    { moduleName: '@deepseek-ai/dsh-client-ui-schedule', enabled: true },
    { moduleName: '@someone/another-skin-fork', enabled: false }
  ] }]);
  other.skin.host = otherHost;
  other.skin.checkPlugin(1, otherHost, other.skin.launchUrl, other.skin.appearance);
  await turn();
  assert.equal(other.skin.webMounted, false,
    'a disabled skin or a non-skin plugin must not start the probe');
}

async function verifySkinWarmup(source) {
  const workspace = read(workspacePath);
  const data = read(dataPath);
  assert.match(data, /onReady: \(facts: HostFacts\)[^]*?this\.onPluginManagerChanged\(\)/);
  assert.match(workspace, /data\.onPluginManagerChanged = [^]*?this\.data === data\) \{\s*[^]*?this\.skinHostConnected = true;/);
  assert.ok(workspace.includes('this.pageVisible && (this.ready || (this.skinHostConnected && !this.error && !this.hostError))'));
  assert.ok(workspace.includes('workspaceReady: this.ready,'));
  assert.ok(source.includes("@Prop @Watch('workspaceBecameReady') workspaceReady"));
  for (const scenario of ['success', 'disabled', 'pending', 'readFailure', 'pageFailure', 'lateFailure']) {
    const {skin, Host, item} = makeSkin(source);
    const success = {ok:true, items:[item(true)]};
    const host = new Host([scenario === 'readFailure' ? {ok:false} :
      scenario === 'disabled' ? {ok:true, items:[]} : success, success]);
    skin.host = host;
    skin.launchUrl = 'https://skin.example/';
    skin.appearance = 'dark';
    skin.workspaceReady = false;
    skin.aboutToAppear();
    await turn();
    if (scenario === 'success') {
      skin.consume(JSON.stringify({state:'ready', backdrop:'data:image/png;base64,AA=='}));
    }
    if (scenario === 'pageFailure') skin.discard();
    skin.workspaceReady = true;
    skin.workspaceBecameReady();
    if (scenario === 'lateFailure') skin.discard();
    await turn();
    assert.equal(host.requests.length, scenario.endsWith('Failure') ? 2 : 1, scenario);
    assert.equal(skin.webMounted, !['success','disabled'].includes(scenario), scenario);
    if (scenario === 'success') assert.ok(skin.backdrop);
  }
}

async function verifySkinSwitch(source) {
  for (const change of [{ version: '2' }, { moduleName: 'next-skin-demo' }]) {
    const { skin, Host } = makeSkin(source);
    const first = { moduleName: 'first-skin-demo', enabled: true, version: '1' };
    const next = { ...first, ...change };
    const host = new Host([first, next, next, next].map(row => ({ ok: true, items: [row] })));
    skin.host = host;
    skin.launchUrl = 'https://skin.example/';
    skin.appearance = 'dark';
    skin.aboutToAppear();
    await turn();
    const original = skin.controller;
    skin.backdrop = 'data:image/png;base64,AA==';
    skin.pluginManagerChanged();
    await turn();
    assert.equal(skin.backdrop, '', 'version or module change retires previous artwork');
    assert.notEqual(skin.controller, original);
    assert.equal(skin.webMounted, true);
    skin.backdrop = 'data:image/png;base64,AA==';
    const second = skin.controller;
    assert.ok(source.includes("@Prop @Watch('reload') accountEpoch: number"));
    skin.reload();
    assert.equal(skin.backdrop, '', 'account boundary clears synchronously');
    await turn();
    assert.notEqual(skin.controller, second);
  }
}

// Replay EntryAbility's same-window publication. The direct read has already replaced the seed
// object, and the one-shot publication key disappears before authentication completes.
async function verifyLandingPublication(start, origin, scope, binding) {
  const seed = { origin, scope, workspaceId: 'w', sessionId: '', groups: [{ id: 'w', title: 'Fixture' }] };
  const title = page => page.previewLandingWorkspaceTitle();
  for (const scenario of ['same', 'no marker', 'remote', 'scope', 'revoke', 'new owner', 'clear', 'failed']) {
    const { page, ctx } = start({
      localResumeBootstrap: seed, localWorkspaceResume: seed, seedRetained: { ...seed },
      hostUrl: '', localResumeAuthenticatedUrl: '', sessionId: '', nativeSelectionVersion: 0,
      draftSend: { phase: () => 'idle' }, reconcileEarlyGeneralOwner() {}, scheduleLocalWorkspaceResume() {},
      restoreLocalWorkspacePreview() {}, cancelLocalResumeIntent() {},
    }, seed);
    assert.equal(title(page), 'Fixture');
    ctx.publication = scenario === 'no marker' ? '' : binding;
    page.startupLocalOrigin = '';
    page.onStartupLocalOriginChanged();
    page.startupLocalScope = '';
    page.onStartupLocalScopeChanged();
    assert.equal(title(page), ctx.publication ? 'Fixture' : '');
    page.hostUrl = scenario === 'remote' ? 'https://other.example' : origin;
    if (scenario === 'new owner') page.data = {};
    page.beginLandingPublication(page.hostUrl);
    assert.equal(page.landingPublication, !['no marker', 'remote', 'new owner'].includes(scenario), scenario);
    page.data = { conversation: { discardPreparedFollow() {} }, hasAuthenticatedResumeSession: () => !!ctx.auth };
    page.startupLocalScope = scenario === 'scope' ? 'other' : scope;
    page.onStartupLocalScopeChanged();
    page.startupLocalOrigin = origin;
    page.onStartupLocalOriginChanged();
    ctx.publication = '';
    if (scenario === 'revoke') page.localResumeAccountRevoked = true;
    if (scenario === 'clear') {
      page.startupLocalOrigin = '';
      page.onStartupLocalOriginChanged();
      page.startupLocalOrigin = origin;
      page.onStartupLocalOriginChanged();
    }
    assert.equal(page.localWorkspaceResume, undefined, 'presentation must not restore a session or draft');
    assert.equal(title(page), ['same', 'failed'].includes(scenario) ? 'Fixture' : '', scenario);
    if (!['same', 'failed'].includes(scenario)) continue;
    ctx.auth = true;
    page.localResumeAuthenticatedUrl = page.hostUrl;
    page.resumeLocalPreviewAfterAuthentication();
    page.landingPublication = false;
    assert.equal(title(page), 'Fixture');
    let frame, resolve;
    const pending = new Promise(done => { resolve = done; });
    Object.assign(page, { selectionHost: origin, localResumeStoredChecked: true, localResumeSavedWorkspace: 'w',
      accountDialog: -1, groups: [{ id: 'w' }], sessionSummaries: [{ id: 'blank', blank: true }],
      archivedIds: new Set(), getUIContext: () => ({ postFrameCallback: f => { frame = f; }, getHostContext: () => ctx }) });
    const calls = [];
    page.data.savedBlankWorkspace = () => 'w';
    page.data.restoreBlankSession = id => { calls.push(id); return pending; };
    page.openSessionById = id => { calls.push(id); };
    page.restoreSavedSessionAfterFrame(undefined, undefined, false, true);
    page.ready = true;
    page.localResumeBootstrap = page.localWorkspaceResume = undefined;
    assert.deepEqual(calls, [], 'no early selection or creation');
    assert.equal(title(page), 'Fixture');
    frame.run();
    assert.equal(title(page), 'Fixture');
    assert.deepEqual(calls, ['w']);
    resolve({ id: scenario === 'same' ? 'live' : '' });
    await turn();
    assert.deepEqual(calls, scenario === 'same' ? ['w', 'live'] : ['w']);
    assert.equal(title(page), '');
  }
}

// Exercise the empty, selected session separately from the not-yet-selected landing preview.
function verifyBlankSessionHero(source) {
  const method = name => {
    const start = source.indexOf('  private ' + name + '(');
    const end = source.indexOf('\n  }', start);
    assert.ok(start > 0 && end > start, name);
    return source.slice(start, end + 4);
  };
  const constants = source.match(/^const [A-Z][A-Z0-9_]*: number = [0-9.]+;/gm) ?? [];
  assert.ok(constants.length >= 4);
  const code = read('entry/src/main/ets/desktop/DesktopConversationWidth.ets').replace(/^export /gm, '') + '\n' +
    constants.join('\n') + '\nclass Hero {\n' + method('compactHero') + '\n' +
    method('transcriptSideInset') + '\n' + method('composerSideClearance') + '\n' +
    method('transcriptContentWidth') + '\n' + method('composerContentWidth') + '\n' +
    method('embeddedTranscriptContentWidth') + '\n' + method('embeddedComposerCardWidth') + '\n' +
    method('dockContentWidth') + '\n}\n;({ Hero, desktopConversationWidthGeometry })';
  const { Hero, desktopConversationWidthGeometry } = runInNewContext(stripTypeScriptTypes(code));
  const hero = new Hero();
  let blank = true, axis = false, inset = 0;
  Object.assign(hero, { sessionPanelInset: () => inset, showsNewSessionHero: () => blank,
    hasConversationWidthAxis: () => axis, heroWindowWidth: 1100, embedded: false,
    transcriptWidth: 0, widthGeometry: desktopConversationWidthGeometry(0) });
  for (const [width, preference, reserved, expected] of [
    [813, undefined, 0, 712], [320, undefined, 0, 281], [1100, undefined, 0, 736],
    [1450, undefined, 0, 912], [1100, 820, 0, 852], [813, undefined, 200, 574]
  ]) {
    inset = reserved;
    hero.transcriptWidth = width;
    hero.widthGeometry = desktopConversationWidthGeometry(width, preference, reserved, 32);
    assert.equal(hero.composerContentWidth(), expected, 'blank session card width');
  }
  for (const [width, compact] of [[640,true],[641,false],[1100,false]]) {
    hero.heroWindowWidth = width;
    assert.equal(hero.compactHero(), compact, 'brand breakpoint uses the full window');
  }
  hero.embedded = true;
  for (const [width, transcript, card, dock] of [[600, 520, 568, 552], [1400, 880, 912, 896],
    [0, 880, 912, 896], [10, 0, 0, 0]]) {
    inset = 0;
    hero.transcriptWidth = width;
    hero.widthGeometry = desktopConversationWidthGeometry(width, undefined, 0, 32);
    assert.equal(hero.transcriptContentWidth(), transcript, 'embedded transcript width');
    assert.equal(hero.composerContentWidth(), card, 'embedded composer card width');
    assert.equal(hero.dockContentWidth(16), dock, 'embedded dock stats width');
  }
  assert.equal(hero.transcriptSideInset(), 24, 'embedded transcript side inset');
  assert.equal(hero.composerSideClearance(), 8, 'embedded composer side clearance');
  hero.embedded = false;
  blank = false;
  axis = true;
  inset = 200;
  hero.transcriptWidth = 813;
  hero.widthGeometry = desktopConversationWidthGeometry(813, undefined, 200, 32);
  assert.equal(hero.composerContentWidth(), 581, 'existing conversation has no hero gutter');
  assert.equal(hero.transcriptContentWidth(), 549, 'main transcript keeps its width axis');
  axis = false;
  assert.equal(hero.transcriptContentWidth(), 748, 'main non-width-axis transcript cap');
  assert.equal(hero.composerContentWidth(), 748, 'main non-width-axis composer cap');
  const stack = method('NewSessionHeroStack');
  const row = method('HeroWorkspaceRow');
  assert.ok(stack.indexOf('this.NewSessionHero()') < stack.indexOf('this.HeroWorkspaceRow()') &&
    stack.indexOf('this.HeroWorkspaceRow()') < stack.indexOf('this.Composer(false)'));
  for (const point of ['Row({ space: 2 })', 'DesktopWorkspacePicker({ snapshot: this.heroWorkspace',
    'onPick: this.onHeroWorkspacePick', 'onAdd: this.onHeroWorkspaceAdd', 'this.showAgentPreset()',
    'this.heroOptionsAvailable', 'this.onHeroOptions(this.sessionId)', 'maxWidth: this.composerContentWidth()',
    ".padding({ left: 4 }).margin({ top: 16 })", "this.takeComposerSeatRect('conversation.hero.workspace', area);",
    "this.dropComposerSeatRect('conversation.hero.workspace')", "this.dropComposerSeatRect('conversation.hero.agentPreset')",
    ".enabled(!this.composerSeatReady('conversation.hero.agentPreset'))"]) assert.ok(row.includes(point), point);
  assert.ok(!method('NewSessionHero').includes('conversation.hero.workspace'));
  assert.ok(stack.includes('COMPOSER_SIDE_INSET + HERO_SCROLL_GUTTER + this.sessionPanelInset()'));
}

function verifyLandingLace(workspace, pane) {
  const picker = read('entry/src/main/ets/desktop/DesktopWorkspacePicker.ets').replaceAll('\r\n','\n');
  const methods = ['caption','canOpen','importCaption'].map(name => {
    const start = picker.indexOf('  private ' + name + '(');
    assert.ok(start >= 0, name);
    return picker.slice(start, picker.indexOf('\n  }', start) + 4);
  });
  const chip = runInNewContext(stripTypeScriptTypes('new (class {\n'+methods.join('\n')+'\n})()'), { $r:key=>key });
  Object.assign(chip, {labels:()=>({chooseWorkspace:'choose'}),selectedTitle:'live', pendingTitle:'saved',
    snapshot:{selectedId:'',ready:false,loading:false,disabled:false,directoryAvailable:false,rows:[]}});
  assert.equal(chip.caption(),'saved');
  assert.equal(chip.canOpen(),false);
  assert.equal(chip.importCaption(),'app.string.desktop_chat_import_choose_workspace');
  chip.snapshot.selectedId='real';
  assert.equal(chip.caption(),'live');
  chip.selectedTitle='';
  assert.equal(chip.caption(),'choose');
  chip.snapshot.selectedId='';
  chip.pendingTitle='';
  assert.equal(chip.caption(),'choose');
  const landing = workspace.slice(workspace.indexOf('  private SessionPane('), workspace.indexOf('  private scheduleTargetSessions('));
  assert.ok(workspace.includes('this.SessionPane({ title: this.previewLandingWorkspaceTitle() })'));
  const start = workspace.indexOf('  private landingCardWidth(');
  const end = workspace.indexOf('  @Builder\n  private SessionPane(', start);
  assert.ok(start >= 0 && end > start);
  const geometry = read('entry/src/main/ets/desktop/DesktopConversationWidth.ets').replace(/^export /gm, '');
  const code = geometry + '\nclass Landing {\n' + workspace.slice(start, end) + '\n}\nnew Landing()';
  const page = runInNewContext(stripTypeScriptTypes(code), { $r: key => key });
  Object.assign(page, { sidebarTrackWidth: 280, sidebarHandleWidth: 7, ready: true,
    hoverPointer: false, hoveredChromeButton: 'landingComposer', workspacePickerLoading: () => false });
  for (const [column, preference, expected] of [
    [0, undefined, 0], [320, undefined, 281], [824, undefined, 712], [1200, undefined, 800],
    [1600, undefined, 912], [1200, 840, 872], [1200, 9999, 1056]
  ]) {
    page.workbenchWidth = column + 280 + page.sidebarHandleWidth;
    page.landingWidthPreference = preference;
    assert.equal(page.landingCardWidth(), expected);
  }
  // Both native hero paths have the same content viewport after the resize grip and stable gutter.
  for (const [width, rail, handle, x, card] of [[640, 0, 0, 16, 601], [768, 56, 0, 72, 673],
    [1024, 280, 7, 303, 698], [1100, 280, 7, 334, 712], [1366, 280, 7, 461.72, 722.56]]) {
    Object.assign(page, { workbenchWidth: width, sidebarTrackWidth: rail, sidebarHandleWidth: handle,
      landingWidthPreference: undefined });
    const inset = page.landingInsets();
    assert.equal(inset.top, 40);
    assert.equal(inset.bottom, 32);
    const available = width - rail - handle - inset.left - inset.right;
    assert.ok(Math.abs(page.landingCardWidth() - card) < 0.02, 'landing card width');
    assert.ok(Math.abs(rail + handle + inset.left + (available - card) / 2 - x) < 0.02, 'landing card x');
  }
  const border = 'app.color.desktop_workspace_landing_border';
  assert.equal(page.landingComposerBorder(), border, 'touch');
  page.hoverPointer = true;
  assert.equal(page.landingComposerBorder(), 'app.color.desktop_state_business_primary');
  page.workspaceBusy = true;
  assert.equal(page.landingComposerBorder(), border, 'busy');
  page.workspaceBusy = false;
  page.ready = false;
  assert.equal(page.landingComposerBorder(), border, 'disabled');
  page.workspacePickerLoading = () => true;
  assert.equal(page.landingComposerBorder(), 'app.color.desktop_state_business_primary');
  page.hoveredChromeButton = '';
  assert.equal(page.landingComposerBorder(), border, 'pointer left');

  for (const hook of ["Text($r('app.string.desktop_experiment_welcome')).fontFamily(this.typography.textFamily)",
    'selectedTitle: this.selectedWorkspaceTitle, pendingTitle: $$.title,', 'minHeight: 116', 'minHeight: 52',
    'maxWidth: this.landingCardWidth()', 'DesktopComposerSkinLace({ lace: this.skinArtwork().composerLace, cardWidth: this.landingCardWidth() })',
    'desktopConversationWidthPreference(readDesktopConversationWidth(context) ?? 0)',
    '.padding(this.landingInsets())', 'Column({ space: 24 })', 'Column({ space: 8 })',
    "Row({ space: this.workbenchWidth <= 640 ? 15 : 17 })", '.fontSize(this.workbenchWidth <= 640 ? 21 : 26)',
    "style: BorderStyle.Dashed, color: this.landingComposerBorder()", 'radius: 28',
    '.hoverEffect(HoverEffect.None).stateEffect(false)', "this.chromeHover('landingComposer', hovered)",
    '.opacity(0.5).hitTestBehavior(HitTestMode.None)', '.opacity(0.4).hitTestBehavior(HitTestMode.None)',
    'focusSearch: event.source !== SourceType.TouchScreen',
    '.enabled((this.ready || this.workspacePickerLoading()) && !this.creating && !this.workspaceBusy)']) {
    assert.ok(landing.includes(hook), hook);
  }
  assert.equal(landing.split('.width(32).height(32).borderRadius(16)').length, 3);
  assert.ok(!landing.includes('HoverEffect.Auto'));
  assert.ok(pane.includes('DesktopComposerSkinLace({ lace: this.composerSkinLace, cardWidth: this.composerContentWidth() })'));
  const lace = pane.slice(pane.indexOf('export function DesktopComposerSkinLace('),
    pane.indexOf('@Component\nexport struct DesktopConversationPane'));
  assert.ok(lace.includes('if ($$.lace.length > 0)') && lace.includes('Math.min(COMPOSER_SKIN_LACE_INSET, $$.cardWidth / 8)'));
  assert.equal(lace.split('.backgroundImage($$.lace, ImageRepeat.X)').length, 3);
  assert.ok(lace.includes('.backgroundImage($$.lace)') && lace.includes('.clip(true).opacity(0.38)'));
  assert.equal(lace.split('.hitTestBehavior(HitTestMode.None)').length, 5);
  assert.ok(lace.includes(".accessibilityLevel('no-hide-descendants')"));
}

// Run the production workspace and sampler together. Only the cache I/O and platform APIs are fakes.
async function verifySkinPreview(source, workspace) {
  const methods = ['refreshSkinMode', 'skinScope', 'checkSkinBinding', 'skinStorageChanged', 'invalidateSkinCache',
    'beginLandingPublication', 'checkLandingPublication', 'previewLandingWorkspaceTitle', 'restoreSavedSessionAfterFrame',
    'canShowLocalWorkspaceResumeSnapshot', 'onStartupLocalOriginChanged', 'onStartupLocalScopeChanged',
    'resumeLocalPreviewAfterAuthentication',
    'beginSkinManagerCheck', 'dropSkinPublication',
    'readPreviewSkin', 'acceptSkinVisual', 'skinArtwork', 'validatedLocalResumeOrigin',
    'currentLocalResumeOrigin', 'canKeepWorkbenchSeed', 'isPublishingSameWorkbench'].map(name => {
    const start = workspace.indexOf('  private ' + name + '(');
    const end = workspace.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, name);
    return workspace.slice(start, end + 4);
  });
  const origin = 'https://127.0.0.1:4200', scope = 'local-main', seed = { origin, scope };
  const cached = { backdrop: 'a', trim: 'b', corner: 'c', swag: 'd', composerLace: 'e' };
  const binding = origin + '|' + scope;
  const context = { resourceManager: { getConfigurationSync: () => ({ colorMode: 1 }) } };
  const Workspace = runInNewContext(stripTypeScriptTypes('class Workspace {\n' + methods.join('\n') +
    '\n}\nWorkspace', { mode: 'strip' }), {
    parseTarget: url => ({ address: { baseUrl: url, isLoopback: url === origin } }),
    desktopWorkspaceSelectionHost: url => url, desktopWorkspaceLocalPublicationKey: (o, s) => o + '|' + s,
    getDesktopDirectWorkspaceLease: () => undefined, DESKTOP_WORKSPACE_LOCAL_PUBLICATION: 'pub',
    DesktopDraftSendPhase: { Waiting: 'waiting' }, StartupFrameCallback: class { constructor(run) { this.run = run; } },
    readDesktopWorkspaceSelection: () => 'blank', readDesktopSavedChildSelection: () => undefined,
    resourceManager: { ColorMode: { DARK: 1, LIGHT: 0 } },
    readDesktopSkinAssets: (ctx, key, mode) => {
      ctx.reads++;
      return key === binding && mode === 'dark' ? cached : undefined;
    },
    clearDesktopSkinAssets: ctx => { ctx.cleared = true; },
    desktopWorkspaceSkinOrigin: url => new URL(url).origin,
    invalidateDesktopSkinIndex: ctx => { ctx.invalid = true; },
    desktopSkinAssetsMatch: (ctx, key, mode, plugins) =>
      !ctx.cleared && key === binding && mode === 'dark' && plugins === ctx.plugins,
    sameDesktopSkinAssets: async ctx => ctx.same,
    saveDesktopSkinAssets: async (ctx, key, mode, plugins, assets, retained) => {
      ctx.writes.push({ key, mode, plugins, assets, retained });
    }
  });
  function start(overrides = {}, snapshot = seed) {
    const ctx = { ...context, reads: 0, writes: [] };
    const page = Object.assign(new Workspace(), {
      startupLocalOrigin: origin, startupLocalScope: scope, startupMainWindow: true, pageActive: true,
      pageVisible: true, panel: 'session', localWorkspaceResumePage: 'session', appearance: 'system',
      skinAccountEpoch: 0, skinVisualRevision: 0, skinPluginManagerEpoch: 0, verifiedSkinManagerEpoch: -1,
      getUIContext: () => ({ getHostContext: () => ctx,
        getSharedLocalStorage: () => ({ get: () => ctx.publication }) })
    }, overrides);
    page.refreshSkinMode();
    page.readPreviewSkin(snapshot ?? undefined);
    return { page, ctx };
  }

  assert.ok(workspace.includes('this.beginLandingPublication(host);'));
  await verifyLandingPublication(start, origin, scope, binding);
  for (const blocked of [{ startupMainWindow: false }, { startupLocalScope: '' }, { switching: true },
    { localResumeAccountRevoked: true }, { hostUrl: 'https://other.example' }, { settingsOpen: true },
    { pendingDesktopLaunch: {} }, { ready: true }, { skinHostConnected: true }]) {
    assert.equal(start(blocked).ctx.reads, 0, JSON.stringify(blocked));
  }
  const remote = 'https://other.example';
  assert.equal(start({ startupLocalOrigin: remote }, { origin: remote, scope }).ctx.reads, 0);
  assert.equal(start({}, null).ctx.reads, 0, 'no configured preview');
  assert.equal(start({}, { origin, scope: 'other' }).ctx.reads, 0);
  assert.equal(start({ appearance: 'light' }).page.previewSkin, undefined);
  for (const change of [{ startupLocalScope: 'other' }, { hostUrl: remote }, { appearance: 'light' }]) {
    const { page, ctx } = start();
    Object.assign(page, change);
    page.checkSkinBinding();
    page.refreshSkinMode();
    assert.ok(ctx.cleared && !page.previewSkin, 'profile, origin or theme must revoke artwork');
  }

  // Real listPlugins rows have entryId but no version. Only a unique enabled bundle can authorize reuse.
  const row = { moduleName: 'demo-skin-blue', enabled: true, entryId: 'a' };
  const bundle = { name: 'demo', enabled: true, version: '1', rows: [row] };
  const storageCases = ['identical', 'different', 'changedAgain', 'hidden', 'badImage', 'retired',
    'pending', 'pendingRetired', 'pendingDecode'];
  for (const scenario of ['same', 'upgrade', 'ambiguous', 'unmatched', 'absent', 'disabled', 'signedOut', 'offline',
    ...storageCases]) {
    const { page, ctx } = start();
    page.readPreviewSkin(seed);
    assert.equal(ctx.reads, 1);
    assert.equal(page.previewSkin, cached);
    for (const part of ['corner', 'swag', 'composerLace']) assert.equal(page.skinArtwork()[part], cached[part]);
    ctx.publication = binding;
    page.startupLocalScope = '';
    page.checkSkinBinding();
    assert.equal(page.previewSkin, cached, 'same-workspace publication cannot flash the default skin');
    ctx.publication = '';
    ctx.plugins = JSON.stringify([JSON.stringify([row.moduleName, row.entryId, bundle.name, bundle.version])]);
    const { skin, Host } = makeSkin(source);
    const items = scenario === 'absent' ? [] : [{ ...row, enabled: scenario !== 'disabled' }];
    const bundles = scenario === 'ambiguous' ? [bundle, bundle] : scenario === 'upgrade' ? [{ ...bundle, version: '2' }] :
      scenario === 'unmatched' ? [{ ...bundle, rows: [{ ...row, entryId: 'b' }] }] : [bundle];
    const host = new Host([{ ok: true, items }, { ok: true, items: bundles },
      { ok: true, items: scenario === 'retired' ? [] : items }, { ok: true, items: bundles }]);
    Object.assign(page, { startupLocalScope: scope, hostUrl: origin, localResumeVerifiedHostUrl: origin,
      localResumeAuthenticatedUrl: origin, localResumeAccountRevoked: scenario === 'signedOut',
      data: { actions: host, hasAuthenticatedResumeSession: () => scenario !== 'offline' } });
    Object.assign(skin, { host, launchUrl: origin, appearance: 'dark', onVisual: (...args) => page.acceptSkinVisual(...args) });
    page.acceptSkinVisual(host, 'dark', -1, '', cached, 0);
    assert.equal(page.previewSkin, cached, 'stale account callbacks must not clear a new preview');
    if (scenario === 'same') page.skinStorageChanged(origin);
    skin.aboutToAppear();
    await turn();
    if (storageCases.includes(scenario)) {
      // Reproduce the device sequence: initial verification, keyless mutation during Web load, trailing capture.
      skin.previewVisible = true;
      ctx.same = scenario !== 'different';
      page.skinStorageChanged(remote);
      assert.ok(!ctx.invalid);
      page.skinStorageChanged(origin);
      skin.storageInvalidated(origin);
      assert.ok(ctx.invalid && !ctx.cleared);
      assert.equal(page.previewSkin, cached, 'storage alone cannot drop a verified visible image');
      skin.consume(JSON.stringify({ state: 'none' }));
      await turn();
      assert.equal(host.requests.length, scenario === 'retired' ? 3 : 4);
      if (scenario === 'retired') {
        assert.ok(ctx.cleared && !page.previewSkin);
        continue;
      }
      assert.equal(page.previewSkin, cached, 'the current plugin identity survives index invalidation');
      if (scenario === 'hidden') {
        skin.consume(JSON.stringify({ state: 'none' }));
        assert.ok(ctx.cleared && !page.previewSkin);
        continue;
      }
      skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AA==' }));
      await turn();
      assert.equal(page.previewSkin, cached, 'the old image remains until the replacement decodes');
      if (scenario.startsWith('pending')) {
        // A manager epoch may arrive before its child @Watch, while comparing or still decoding.
        let release;
        host.responses.push(() => new Promise(resolve => { release = resolve; }), { ok: true, items: bundles });
        if (scenario !== 'pendingDecode') skin.backdropResult(skin.backdrop, true);
        page.beginSkinManagerCheck();
        page.acceptSkinVisual(host, 'dark', 0, '', undefined, 0);
        if (scenario === 'pendingDecode') skin.backdropResult(skin.backdrop, true);
        skin.pluginManagerEpoch = page.skinPluginManagerEpoch;
        skin.pluginManagerChanged();
        await turn();
        assert.equal(ctx.writes.length, 0, 'unconfirmed manager epoch cannot publish a previous visual');
        assert.equal(page.previewSkin, cached);
        const disabled = scenario === 'pendingRetired';
        release({ ok: true, items: disabled ? [] : items });
        await turn();
        assert.equal(ctx.writes.length, disabled ? 0 : 1, 'confirmation resumes once only for the same plugin set');
        assert.equal(page.previewSkin, disabled ? undefined : cached);
        assert.equal(skin.webMounted, false, 'no additional sampler for a manager confirmation');
        assert.equal(host.requests.length, disabled ? 5 : 6);
        continue;
      }
      skin.backdropResult(skin.backdrop, scenario !== 'badImage');
      if (scenario === 'changedAgain') page.skinStorageChanged(origin);
      await turn();
      assert.equal(page.previewSkin, ctx.same && scenario !== 'badImage' ? cached : undefined, scenario);
      if (scenario === 'changedAgain' || scenario === 'badImage') assert.equal(ctx.writes.length, 0);
      else {
        assert.equal(ctx.writes.length, 1);
        assert.equal(ctx.writes[0].retained, ctx.same ? cached : undefined);
      }
      continue;
    }
    assert.equal(page.previewSkin, scenario === 'same' ? cached : undefined, scenario);
    assert.equal(!!ctx.cleared, scenario !== 'same', scenario);
    if (skin.webMounted) skin.consume(JSON.stringify({ state: 'ready', backdrop: 'data:image/png;base64,AA==' }));
    await turn();
    assert.equal(page.previewSkin, undefined);
    assert.equal(ctx.writes.length, ['same', 'upgrade'].includes(scenario) ? 1 : 0, scenario);
    if (ctx.writes.length) {
      assert.equal(ctx.writes[0].key, binding);
      assert.equal(ctx.writes[0].mode, 'dark');
      assert.equal(ctx.writes[0].plugins === ctx.plugins, scenario === 'same');
      assert.equal(ctx.writes[0].assets.backdrop, 'data:image/png;base64,AA==');
    }
  }
  assert.ok(source.includes('.opacity(this.previewVisible ? 0 : 1)'), 'no double composition during decode');
  for (const hook of ['this.readPreviewSkin(snapshot)', 'this.readPreviewSkin(preview)',
    'previewVisible: this.previewSkin !== undefined', 'this.skinStorageChanged(data.data',
    'DesktopSkinBackground({ backdrop: this.previewSkin.backdrop, trim: this.previewSkin.trim })',
    'this.skinArtwork().corner', 'this.skinArtwork().swag',
    'this.beginSkinManagerCheck();', 'this.acceptSkinVisual(host, mode, epoch, plugins, assets, managerEpoch)']) {
    assert.ok(workspace.includes(hook), hook);
  }
  // R26-3：composerSkinLace 经 mainPaneComposerSkinLace() 缓存后由 Workspace 传给 DesktopMainConversationHost，
  // Host 再原样透传给 DesktopConversationPane；三段链路缺一即断链。
  const composedLace = workspace.includes('composerSkinLace: this.skinArtwork().composerLace') ||
    (workspace.includes('composerSkinLace: this.mainPaneComposerSkinLace(),') &&
      /private mainPaneComposerSkinLace\(\): string \{\s*const value: string = this\.skinArtwork\(\)\.composerLace;/.test(workspace) &&
      workspace.includes('composerSkinLace: this.composerSkinLace,'));
  assert.ok(composedLace, 'composerSkinLace: this.skinArtwork().composerLace');
}

async function verify(source) {
  await verifySkinSwitch(source);
  await verifySkinWarmup(source);
  await verifyStaleTimeoutDoesNotCancelNewRequest(source);
  await verifyOutOfOrderRead(source);
  await verifyNoRecaptureAndEnableDisable(source);
  await verifyStorageInvalidationCoalescesAndKeepsDirtyState(source);
  await verifyDefaultThenStockReenable(source);
  await verifySkinFamilyGate(source);
}

const source = read(skinPath);
const workspace = read(workspacePath);
const pane = read('entry/src/main/ets/desktop/DesktopConversationPane.ets');
verifyBlankSessionHero(pane);
verifyLandingLace(workspace, pane);
await verifySkinPreview(source, workspace);
await verify(source);
const surfaceSource = read(surfacePath);
const settingsSource = read(settingsPath);
const webAppSource = read(webAppPath);
const storageScriptSource = read(scriptPath);
verifyStorageProfileBoundary(surfaceSource, settingsSource, source, webAppSource);
verifyStorageSignalBehavior(storageScriptSource);
if (process.argv.includes('--self-test')) {
  for (const [guard, replacement] of [
    ["this.inspectorProfile === 'inspector' && this.inspectorDocument()", 'this.inspectorDocument()'],
    ['this.inspectorEligible() &&', 'true &&'],
    ['this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS &&', 'true &&'],
    ["this.getUIContext().getSharedLocalStorage()?.get<boolean>('dshStartupMainWindow') === true &&", 'true &&'],
    ['this.origin === desktopNativePluginOrigin(this.launchUrl) &&', 'true &&'],
    ['desktopLocalDirectoryHost(this.launchUrl);', 'true;'],
    ["getBoolean(row, 'inspectorManual') === true &&", 'true &&'],
    ['kinds.has(kind) ||', 'false ||'],
    ['Math.abs(w - this.inspectorWidth) <= 1', 'true']
  ]) {
    const at = surfaceSource.indexOf('  private inspectorDocument()');
    const mutant = surfaceSource.slice(0, at) + surfaceSource.slice(at).replace(guard, replacement);
    assert.notEqual(mutant, surfaceSource, guard);
    assert.throws(() => verifyInspectorProjection(mutant, workspace), assert.AssertionError, guard);
  }
  for (const guard of ['this.data?.linkAvailable() === true', 'this.inspectorBlocked ||', '!this.inspectorMeasured) {\n          this.releaseShellInspector(true);']) {
    const start = workspace.indexOf('  private inspectorEligible()');
    const replacement = guard.includes('Blocked') ? 'false ||' : guard.includes('linkAvailable') ? 'true' :
      'true) {\n          this.releaseShellInspector(true);';
    const mutant = workspace.slice(0, start) + workspace.slice(start).replace(guard, replacement);
    assert.notEqual(mutant, workspace, guard);
    assert.throws(() => verifyInspectorProjection(surfaceSource, mutant), assert.AssertionError, guard);
  }
  for (const [before, after] of [
    ['this.shellBarMode() && this.shareOriginalWebStorage &&', 'this.shareOriginalWebStorage &&'],
    ['this.shellBarMode() && this.shareOriginalWebStorage &&', 'this.shellBarMode() &&'],
    ["this.getUIContext().getSharedLocalStorage()?.get<boolean>('dshStartupMainWindow') === true &&", ''],
    ['this.origin === desktopNativePluginOrigin(this.launchUrl) &&', ''],
    ["HostStore.isLocalOrigin(origin) &&", ''],
    ["launchUrl === AppStorage.get<string>('dshHostLaunchUrl') &&", ''],
    ['desktopLocalDirectoryHost(this.launchUrl);', 'true;']
  ]) {
    const mutant = surfaceSource.replace(before, after);
    assert.notEqual(mutant, surfaceSource, before);
    assert.throws(() => verifyShellStorage(mutant, workspace), assert.AssertionError, before);
  }
  for (const guard of ['this.startupMainWindow && ', '!this.localResumeAccountRevoked &&',
    'this.localResumeAuthenticatedUrl === this.hostUrl && ', 'this.data?.hasAuthenticatedResumeSession() === true &&']) {
    const start = workspace.indexOf('  private shellStorageProfile()');
    const mutant = workspace.slice(0, start) + workspace.slice(start).replace(guard, '');
    assert.throws(() => verifyShellStorage(surfaceSource, mutant), assert.AssertionError, guard);
  }
  for (const [needle, replacement] of [
    ['hero ? HERO_SCROLL_GUTTER : 0', '0'],
    ['this.heroWindowWidth > 0 ? this.heroWindowWidth', 'false ? this.heroWindowWidth'],
    ['this.HeroWorkspaceRow()', 'this.NewSessionHero()'],
    ["this.takeComposerSeatRect('conversation.hero.workspace', area);", ''],
    ['if (this.embedded) { return this.embeddedComposerCardWidth(); }', ''],
    ['scrollContentWidth - EMBEDDED_TRANSCRIPT_COLUMN_SIDE_INSET', 'scrollContentWidth'],
    ['onPick: this.onHeroWorkspacePick', 'onPick: () => {}']
  ]) {
    const mutant = pane.replace(needle, replacement);
    assert.notEqual(mutant, pane, needle);
    assert.throws(() => verifyBlankSessionHero(mutant), assert.AssertionError, needle);
  }
  for (const [needle, regression] of [
    ['.constraintSize({ minHeight: 116 }).padding(7)', '.constraintSize({ minHeight: 84 }).padding(7)'],
    ['this.landingWidthPreference) + 32', 'this.landingWidthPreference) + 16'],
    ['cardWidth: this.landingCardWidth()', 'cardWidth: this.workbenchWidth'],
    ['this.hoverPointer && this.hoveredChromeButton === \'landingComposer\'', "this.hoveredChromeButton === 'landingComposer'"],
    ['.opacity(0.4).hitTestBehavior(HitTestMode.None)', '.opacity(0.44).hitTestBehavior(HitTestMode.None)'],
    ['.padding(this.landingInsets())', '.padding({ left: 16, right: 16 })'],
  ]) {
    const at = workspace.indexOf('  private landingCardWidth(');
    const mutant = workspace.slice(0, at) + workspace.slice(at).replace(needle, regression);
    assert.notEqual(mutant, workspace, needle);
    assert.throws(() => verifyLandingLace(mutant, pane), assert.AssertionError, needle);
  }
  assert.throws(() => verifyLandingLace(workspace, pane.replace('if ($$.lace.length > 0)', 'if (true)')));
  assert.throws(() => verifyLandingLace(workspace, pane.replace('.backgroundImage($$.lace, ImageRepeat.X)', '')));
  for (const [guard, replacement] of [['!this.startupMainWindow || !origin ||', '!origin ||'],
    ['host === seed.origin && this.isPublishingSameWorkbench(seed)', 'host === seed.origin'],
    ['this.landingPublication && !this.localResumeAuthenticatedUrl', 'false'],
    ['.finally(releasePreview)', ''],
    ['target?.address.isLoopback === true', 'true'], ['publication === this.skinBinding', 'false'],
    ['epoch !== this.skinAccountEpoch', 'false'], ['!this.data.hasAuthenticatedResumeSession() || !plugins', '!plugins'],
    ['desktopSkinAssetsMatch(context, scope, mode, plugins)', 'true'],
    ['if (context !== undefined) { invalidateDesktopSkinIndex(context); }', 'this.invalidateSkinCache();'],
    ['if (this.resumeSkinPublication === undefined) { return; }', 'return;'],
    ['resume?.(plugins);', ''],
    ['managerEpoch !== this.skinPluginManagerEpoch &&', 'false &&'],
    ['revision !== this.skinVisualRevision', 'false']]) {
    await assertThrowsMutant(workspace.replace(guard, replacement), w => verifySkinPreview(source, w), guard);
  }
  for (const [guard, replacement] of [['matches.length === 1', 'matches.length > 0'],
    ["getString(part, 'entryId') === entryId", 'true'],
    ['this.storageRevision++;', "this.notifyVisual(''); this.storageRevision++;"],
    ['this.awaitingBackdrop = this.previewVisible &&', 'this.awaitingBackdrop = false &&']]) {
    await assertThrowsMutant(source.replace(guard, replacement), s => verifySkinPreview(s, workspace), guard);
  }
  await assertThrowsMutant(source.replace('this.warmRetry = !this.workspaceReady;', 'this.warmRetry = false;'),
    verifySkinWarmup, 'lost early page failure retry');
  await assertThrowsMutant(source.replace("getString(row, 'version') ?? ''", "''"),
    verifySkinSwitch, 'upgrade reuses old artwork');
  await assertThrowsMutant(source.replace(
    'if (!this.current(generation, host, launchUrl, appearance)) { return; }', ''),
  verifyStaleTimeoutDoesNotCancelNewRequest, 'stale setTimeout cancels current read');
  await assertThrowsMutant(source.replace(
    'if (this.probeCurrent(controller, generation)) { this.discard(); }', 'this.discard();'),
  verifyNoRecaptureAndEnableDisable, 'late error callback discards current ArkWeb');
  await assertThrowsMutant(source.replace(
    'if (previousEnabled !== undefined && !changed && !this.storageDirty) { return; }',
    'if (false) { return; }'),
  verifyNoRecaptureAndEnableDisable, 'unchanged plugin state remounts ArkWeb');
  await assertThrowsMutant(source.replace(
    'if (!this.alive || host === undefined || !originMatches)',
    'if (!this.alive || this.knownEnabled !== true || host === undefined || !originMatches)'),
  verifyDefaultThenStockReenable, 'storage invalidation cannot wake a known-disabled plugin');
  await assertThrowsMutant(source.replace(
    'if (!this.current(generation, host, launchUrl, appearance) ||\n        !this.storageDirty || this.webMounted)',
    'if (!this.current(generation, host, launchUrl, appearance) || this.knownEnabled !== true ||\n        !this.storageDirty || this.webMounted)'),
  verifyDefaultThenStockReenable, 'scheduled storage recheck cannot run while the loader is disabled');
  await assert.rejects(async () => verifyStorageProfileBoundary(
    surfaceSource.replace('this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS', 'true'),
    settingsSource, source, webAppSource), undefined, 'non-settings surfaces must remain incognito');
  await assert.rejects(async () => verifyStorageProfileBoundary(
    surfaceSource, settingsSource.replace('shareOriginalWebStorage: true,', ''), source, webAppSource),
  undefined, 'trusted settings opt-in must stay explicit');
  await assert.rejects(async () => verifyStorageProfileBoundary(
    surfaceSource, settingsSource, source.replace("incognitoMode: false", "incognitoMode: true"), webAppSource),
  undefined, 'bounded skin sampler must share the regular browser storage profile');
  const storageMutant = storageScriptSource.replace(
    'previous !== store.getItem(key)', 'true');
  assert.notEqual(storageMutant, storageScriptSource, 'storage mutation applied');
  assert.throws(() => verifyStorageSignalBehavior(storageMutant),
    'same-value writes must not trigger an invalidation loop');
  await assertThrowsMutant(source.replace(
    'isSkinPlugin(getString(row, \'moduleName\') ?? \'\') && getBoolean(row, \'enabled\') === true',
    'getString(row, \'moduleName\').length > 0 && getBoolean(row, \'enabled\') === true'),
  verifySkinFamilyGate, 'any enabled plugin mounts the skin probe');
  await assertThrowsMutant(source.replace(
    'return moduleName.includes(SKIN_PLUGIN_SEGMENT);', 'return true;'),
  verifySkinFamilyGate, 'the skin family predicate ignores the module segment');
  console.log('--self-test: all lifecycle mutants were rejected');
}

console.log('Native skin lifecycle behavior passed.');
