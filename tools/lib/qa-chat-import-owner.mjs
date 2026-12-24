// Exercise the real workspace, settings binding, manifest parser and import session.
// Host responses and the platform dialog are deferred in memory. No files, sockets or accounts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

function block(source, name, end = '\n}') {
  const start = source.indexOf(name), last = source.indexOf(end, start);
  assert.ok(start >= 0 && last > start, name);
  return source.slice(start, last + end.length);
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const limits = { ok: true, value: { maxSessions: 12, maxUploadBytes: 10240, account: false } };
const entry = { id: '@deepseek-ai/dsh-deepseek-chat-import', thirdParty: false };
const local = 'http://127.0.0.1:3400';
const remote = 'https://workspace.invalid';

async function replay(program) {
  const pending = [], dialogs = [], closed = [], shown = [], focused = [], errors = [], timers = new Map();
  const prompt = {
    openCustomDialog(options) {
      const end = Promise.withResolvers();
      dialogs.push({ options, end });
      options.builder();
      return end.promise;
    },
    closeCustomDialog(id) { closed.push(id); },
    showToast(item) { errors.push(item.message); }
  };
  const storage = new Map([['dshSystemDirectoryHostOrigin', local]]);
  let timer = 0, target;
  const { page, parse, Data, Token } = runInNewContext(stripTypeScriptTypes(program), {
    clearDesktopSurfaceCache() {}, DialogAlignment: { Center: 'center' }, DESKTOP_RADIUS_PANEL: 28,
    ThemeColorMode: { SYSTEM: 0 }, dialogMaterial: () => 'glass', desktopChatImportError: () => 'failed',
    setTimeout(cb) { timers.set(++timer, cb); return timer; }, clearTimeout(id) { timers.delete(id); },
    AppStorage: { get: key => storage.get(key) }, url: { URL: { parseURL: value => new URL(value) } }
  });
  const fire = () => { for (const cb of timers.values()) cb(); timers.clear(); };
  function connect(origin) {
    target = origin + '/?token=fixture';
    storage.set('dshHostLaunchUrl', target);
    const generation = new Token();
    const owner = { accountNotices: {}, generation, bindChatImport: Data.prototype.bindChatImport,
      connection:{ getAuthenticatedReadGeneration:()=>generation }, actions: {
      call(endpoint, body, timeout, cap, abortable, cancel) {
        const end = Promise.withResolvers();
        pending.push({ end, cancel, endpoint });
        return end.promise;
      }
    }, matchesDirectoryConnection: url => url === target, hasAuthenticatedResumeSession: () => true };
    Object.assign(page, { data: owner, hostUrl: target, localResumeAuthenticatedUrl: target,
      directoryHostOrigin: origin === local ? local : '', externalDirectoryHost: origin === local ? '' : origin });
    return page.settingsSurfaceParams().generalHost;
  }
  Object.assign(page, {
    ready: true, pageActive: true, pageVisible: true, readingFocused: true, startupMainWindow: true,
    workbenchWidth: 880, externalDirectoryOwner: true, settingsSection: 'settings.general',
    settingsOpen: false, settingsClosing: false, accountOnboarding: { visible: false },
    remoteFeedback: {}, chatImportObservers: new Set(), chatImportId: -1, chatImportSerial: 0,
    nativeSelectionVersion: 2, archivedAccessGeneration: 4, compatibleClientPluginsGeneration: 1,
    sessionId: 'current', groups: [
      { id: 'a', title: 'A', path: '/a', sessions: [] },
      { id: 'b', title: 'B', path: '/b', sessions: [{ id: 'current' }] }
    ],
    accessibilityLabel: text => text, rememberLocalPage() {}, cancelLandingDirectory() {},
    prewarmTimingLog() {}, cancelSurfaceManifestRetry() {}, cancelSurfaceRoundRetry() {}, clearSurfaceDomainMirror() {},
    acceptCompatibleClientPlugins() {}, cancelSurfaceRound() {}, surfaceCacheContext() {}, readBundledPanelRows() {},
    logSurfaceState() {}, clearBundledPanelRows() {}, ChatImportDialog(session) { shown.push(session); },
    getUIContext: () => ({ getPromptAction: () => prompt, getFocusController: () => ({
      requestFocus: key => focused.push(key) }) })
  });
  const active = [];
  const access = connect(local);
  const off = access.observeImport(value => active.push(value));
  const expect = value => assert.equal(active.at(-1), value);
  const sync = props => { Object.assign(page, props); page.syncChatImport(); };
  const accept = (entries = [entry], generation = page.compatibleClientPluginsGeneration) =>
    page.acceptSurfaceManifest(parse({ ok: true, value: { ok: true, rev: 'fixture', schemaVersion: 1,
      release: { version: '0.3.0-rc.4' }, hasThirdPartyClient: false, clientEntries: entries }
    }), generation, target);
  const request = (handle = access) => {
    handle.openImport();
    const rpc = pending.shift();
    assert.equal(rpc?.endpoint, 'deepseekChatImport/limits');
    return rpc;
  };
  const present = async (handle = access) => {
    request(handle).end.resolve(limits);
    await tick();
    const dialog = dialogs.shift();
    assert.ok(dialog && page.chatImport && shown.shift() === page.chatImport);
    assert.equal(dialog.options.alignment, 'center');
    assert.equal(dialog.options.systemMaterial, 'glass');
    return dialog;
  };
  expect(false);
  accept(); expect(false);
  sync({ settingsOpen: true }); expect(true);
  for (const entries of [[], [entry, entry], [{ ...entry, thirdParty: true }], [{ ...entry, id: entry.id + '-fake' }]]) {
    accept(entries); expect(false); access.openImport();
  }
  accept([entry], 0); expect(false);
  accept(); expect(true);
  for (const flag of ['pageActive', 'pageVisible', 'settingsOpen', 'ready', 'externalDirectoryOwner', 'surfaceManifestKnown']) {
    sync({ [flag]: false }); expect(false); access.openImport(); sync({ [flag]: true }); expect(true);
  }
  for (const flag of ['settingsClosing', 'switching', 'hostError', 'localResumeAccountRevoked']) {
    sync({ [flag]: true }); expect(false); access.openImport(); sync({ [flag]: false }); expect(true);
  }
  sync({ readingFocused: false }); access.openImport(); sync({ readingFocused: true });
  assert.equal(pending.length, 0, 'blocked and inactive settings must not invoke an import');
  const late = request(); access.openImport(); assert.equal(pending.length, 0);
  sync({ externalDirectoryOwner: false }); expect(false);
  assert.ok(late.cancel.cancelled);
  sync({ externalDirectoryOwner: true }); late.end.resolve(limits); await tick();
  assert.equal(dialogs.length, 0);
  const switched = request();
  page.settingsSurfaceParams().selectSection('settings.models'); expect(false);
  assert.ok(switched.cancel.cancelled);
  page.settingsSurfaceParams().selectSection('settings.general'); expect(true);
  switched.end.resolve(limits); await tick(); assert.equal(dialogs.length, 0);
  const past = request(); page.advanceNativeSelection(); assert.ok(past.cancel.cancelled);
  past.end.resolve(limits); await tick(); assert.equal(dialogs.length, 0);
  const failed = request(); failed.end.resolve({ ok: false }); await tick();
  assert.equal(errors.length, 1); assert.equal(page.chatImportRequest, undefined);
  const delayed = await present();
  const stale = page.chatImport;
  assert.equal(stale.picker.selectedId, 'b', 'preselect current session workspace, not first');
  assert.equal(stale.picker.directoryAvailable, false);
  sync({ settingsClosing: true }); expect(false); assert.equal(stale.current(), false);
  sync({ settingsClosing: false }); expect(true);
  const current = await present();
  const visit = page.chatImport;
  current.end.resolve(12); await tick();
  delayed.end.resolve(11); await tick();
  delayed.options.onDidDisappear(); stale.binding.close();
  assert.deepEqual(closed, [11]); assert.equal(page.chatImport, visit);
  assert.equal(page.chatImportId, 12); assert.equal(visit.current(), true);
  page.groups[1].path = '/changed'; page.syncChatImport();
  assert.equal(visit.picker.selectedId, '', 'replacement path revokes selection');
  page.invalidatePanelManifest(); expect(false);
  assert.deepEqual(closed, [11, 12]); assert.equal(visit.current(), false);
  accept([entry], 1); expect(false); accept(); expect(true);
  const withdrawn = await present(); withdrawn.end.resolve(13); await tick();
  let dismiss = 0;
  withdrawn.options.onWillDismiss({ dismiss() { dismiss++; } });
  withdrawn.options.onDidDisappear(); fire();
  assert.equal(dismiss, 1); assert.deepEqual(closed, [11, 12]);
  assert.deepEqual(focused, ['desktopSessionImport']);
  // A new connection can replace the original owner on the same URL in the
  // interval between native dismissal and the deferred focus request.
  const oldOwner = page.data;
  for (const replaceBeforeClose of [false, true]) {
    const retiring = await present();
    retiring.end.resolve(15); await tick();
    if (replaceBeforeClose) page.data = { ...oldOwner };
    retiring.options.onDidDisappear();
    if (!replaceBeforeClose) page.data = { ...oldOwner };
    assert.ok(page.canOfferChatImport(page.data));
    fire();
    assert.deepEqual(focused, ['desktopSessionImport'], 'stale modal must not focus the new owner');
    page.data = oldOwner;
  }
  const previous = request();
  const peer = connect(remote);
  page.invalidatePanelManifest(); accept(); expect(false);
  previous.end.resolve(limits); await tick(); assert.equal(dialogs.length, 0);
  access.openImport(); assert.equal(pending.length, 0);
  const other = await present(peer);
  assert.equal(page.chatImport.binding.directory(), 'remote:4');
  other.end.resolve(14); await tick();
  sync({ settingsOpen: false }); fire();
  assert.deepEqual(closed, [11, 12, 14]); assert.equal(focused.length, 1);
  const rebound = connect(local);
  sync({settingsOpen:true, externalDirectoryOwner:true});
  accept();
  const oldRequest = request(rebound);
  page.data.generation.cancel();
  assert.ok(oldRequest.cancel.cancelled,'authentication generation revoked');
  oldRequest.end.resolve(limits);
  await tick();
  assert.equal(dialogs.length,0);
  const insecure = connect('http://workspace.invalid');
  sync({ settingsOpen: true }); insecure.openImport(); assert.equal(pending.length, 0);
  off(); assert.equal(page.chatImportObservers.size, 0);
}

export async function checkChatImportOwner(root, selfTest = false) {
  const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  const app = 'entry/src/main/ets/';
  const desktop = name => read(app + 'desktop/Desktop' + name + '.ets');
  const source = read(app + 'pages/DesktopWorkspace.ets');
  const method = name => block(source, '  private ' + name + '(', '\n  }');
  const native = desktop('NativePluginSurface');
  const methods = ['settingsSurfaceParams', 'canOfferChatImport', 'observeChatImport', 'syncChatImport',
    'registerChatImport', 'closeChatImport', 'chatImportDirectory', 'async openChatImport', 'advanceNativeSelection',
    'authenticatedLocalOwner', 'shellStorageProfile', 'externalDirectoryAvailable', 'workspacePickerRows',
    'acceptSurfaceManifest', 'invalidatePanelManifest'];
  const code = [read('connection/src/main/ets/protocol/JsonValue.ets'),
    block(read('connection/src/main/ets/protocol/Types.ets'), 'export class RpcCancellation {'),
    desktop('SurfaceManifest'), desktop('ChatImportModel'), desktop('ChatImportSession'),
    block(desktop('ExternalDirectoryScript'), 'export function externalDirectoryOrigin('),
    ...['desktopNativePluginTarget', 'desktopNativePluginOrigin', 'desktopLocalDirectoryHost'].map(name =>
      block(native, 'export function ' + name + '(')),
    'class HostStore {', block(read('platform/src/main/ets/system/HostStore.ets'), '  static isLocalOrigin(', '\n  }'), '}',
    'class Data {', block(desktop('WorkspaceData'),'  bindChatImport(', '\n  }'), '}',
    'class Workspace {', ...methods.map(method), '}', '({ page:new Workspace(), parse:parseDesktopSurfaceManifest, Data, Token:RpcCancellation })'
  ].join('\n').replace(/^import .*$/gm, '').replace(/^export /gm, '').replace(/^@Observed$/gm, '');
  assert.match(method('acceptLegacySurfaceFallback'), /this\.registerChatImport\(\);/);
  for (const name of ['tryOpenVisibleSettingsOverlay', 'closeVisibleSettingsOverlay', 'closeSettings',
    'withdrawExternalDirectory']) assert.ok(method(name).includes('this.syncChatImport()'), name);
  await replay(code);
  if (!selfTest) return;
  for (const [before, after] of [
    ['generation.watch(revoke)', 'generation.watch(() => {})'],
    ['entries.length === 1', 'entries.length > 0'], ['entries[0].thirdParty === false', 'true'],
    ['owner !== this.data || ', ''], ["this.settingsSection !== 'settings.general' || ", ''],
    ['if (this.chatImportRequest) { this.closeChatImport(this.chatImportRequest); }', ''],
    ['if (this.chatImportRequest !== request) { return; }', ''],
    ['const owner = this.chatImport?.binding.data ?? this.data;', 'const owner = this.data;'],
    ['!this.readingFocused || !this.canOfferChatImport(owner)', '!this.readingFocused || !this.canOfferChatImport(this.data)'],
    ['this.registerChatImport(manifest);', ''], ['current?.refreshRows();', ''],
    ['prompt.closeCustomDialog(id);', '']
  ]) {
    assert.ok(code.includes(before), before);
    await assert.rejects(replay(code.replace(before, after)), assert.AssertionError, before);
  }
}
