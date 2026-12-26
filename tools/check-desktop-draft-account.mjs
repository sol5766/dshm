import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const desktop = '../entry/src/main/ets/desktop/';
const store = readFileSync(new URL(desktop + 'DesktopComposerDraftStore.ets', import.meta.url), 'utf8');
const notices = readFileSync(new URL(desktop + 'DesktopAccountNotices.ets', import.meta.url), 'utf8');
const data = readFileSync(new URL(desktop + 'DesktopWorkspaceData.ets', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('../entry/src/main/ets/pages/DesktopWorkspace.ets', import.meta.url), 'utf8');
const oldHost = 'http://127.0.0.1:41231';
const otherHost = 'http://127.0.0.1:41232';
const session = 'same-synthetic-session';
const oldKey = JSON.stringify([oldHost, session]);
const fenceKey = 'draftFence:' + oldHost;

function replayStore(source) {
  let blockWrite = false;
  const values = new Map();
  const operations = [];
  const storage = {
    getSync(key, fallback) { return values.get(key) ?? fallback; },
    putSync(key, value) {
      if (blockWrite) throw Error('synthetic preference write failure');
      values.set(key, value);
      operations.push(['put', key]);
    },
    deleteSync(key) { values.delete(key); operations.push(['delete', key]); },
    async flush() {}
  };
  const core = source.replace(/^import [^\n]*\r?\n/gm, '').replace(/^export /gm, '');
  function restart() {
    const create = new Function('preferences', 'cryptoFramework', 'util', 'parseJson', 'getArray', 'getNumber', 'getString',
      'desktopNormalizeDraftCommand', 'EMPTY_DESKTOP_DRAFT', 'sameDesktopDraft', 'hilog',
      stripTypeScriptTypes(core) + '\nreturn DesktopComposerDraftStore;');
    return create(
      { getPreferencesSync: () => storage },
      { createMd: () => {
        const hash = createHash('sha256');
        return { updateSync: blob => hash.update(blob.data), digestSync: () => ({ data: hash.digest() }) };
      } },
      { TextEncoder: class { encodeInto(text) { return new TextEncoder().encode(text); } } },
      (raw) => { try { return JSON.parse(raw); } catch { return undefined; } },
      (object, key) => Array.isArray(object?.[key]) ? object[key] : undefined,
      (object, key) => typeof object?.[key] === 'number' ? object[key] : undefined,
      (object, key) => typeof object?.[key] === 'string' ? object[key] : undefined,
      draft => draft, { text: '', references: [] }, (one, two) => JSON.stringify(one) === JSON.stringify(two),
      { info: () => {} }
    );
  }
  return { values, operations, restart, blockWrite: value => { blockWrite = value; } };
}

async function verifyStore(source) {
  const { values, operations, restart, blockWrite } = replayStore(source);
  const context = { filesDir: '/synthetic-app' };
  const LegacyStore = restart();
  const first = new LegacyStore(context);
  const peer = new LegacyStore(context);
  const oldDraft = { text: 'draft before change', references: [] };
  const currentDraft = { text: 'draft after change', references: [] };
  first.write(oldHost, session, oldDraft);
  first.write(otherHost, session, currentDraft);
  assert.equal(first.noteAccount(oldHost, 'synthetic-account-a', true), false);
  // The initial identity latch is not a boundary, but it flushes queued drafts.
  // Take the legacy-byte baseline after that expected first account write.
  const before = values.get(oldKey);
  assert.notEqual(before, undefined, 'initial identity confirmation must flush the queued legacy draft');
  assert.deepEqual(peer.read(oldHost, session), oldDraft);
  assert.equal(first.noteAccount(oldHost, '', true), false);
  assert.equal(first.noteAccount(oldHost, 'synthetic-account-a', true), false);
  assert.deepEqual(first.read(oldHost, session), oldDraft);
  blockWrite(true);
  assert.equal(first.noteAccount(oldHost, 'synthetic-account-b', true), true);
  assert.equal(peer.read(oldHost, session).text, '');
  blockWrite(false);
  assert.equal(first.noteAccount(oldHost, 'synthetic-account-b', true), false);
  assert.deepEqual(first.read(otherHost, session), currentDraft);
  assert.equal(values.get(oldKey), before);
  assert.doesNotMatch(values.get(fenceKey), /synthetic-account-/);
  first.write(oldHost, session, currentDraft);
  await first.flush();
  const NewStore = restart();
  const reopened = new NewStore(context);
  assert.deepEqual(reopened.read(oldHost, session), currentDraft);
  assert.equal(reopened.noteAccount(oldHost, '', false), true);
  assert.equal(reopened.noteAccount(oldHost, '', false), false);
  assert.equal(reopened.read(oldHost, session).text, '');
  assert.equal(values.get(oldKey), before);
  assert.ok(!operations.some(([operation]) => operation === 'delete'));
  values.set(fenceKey, '{unreadable');
  const UnreadableStore = restart();
  assert.equal(new UnreadableStore(context).read(oldHost, session).text, '');
}

function verifyWorkspace(source, accountNotices) {
  const start = source.indexOf('  private mainComposerActionGuard(');
  const end = source.indexOf('  private clearArchivedAccess()', start);
  assert.ok(start >= 0 && end > start);
  const closureSource = source.slice(start, end).replace('private mainComposerActionGuard(', 'function mainComposerActionGuard(');
  const closure = new Function(stripTypeScriptTypes(closureSource) + '\nreturn mainComposerActionGuard;')();
  const page = { draftFenceEpoch: 0, sessionId: session, chat: { sessionId: session },
    panel: 'session', sessionActionCurrent: () => true };
  const allowed = closure.call(page, {}, session);
  assert.equal(allowed(session, 'file upload'), true);
  page.draftFenceEpoch++;
  assert.equal(allowed(session, 'file upload'), false);
  assert.match(source, /owner\.accountNotices\.confirmedIdentity\(\)/);
  assert.match(source, /draftEpoch === this\.draftFenceEpoch && this\.sessionId === dockOwner/);
  assert.match(source, /\[this\.hostUrl, this\.selectionHost, this\.workspaceId, id, generation\]/);
  assert.match(source, /this\.draftFenceEpoch\+\+;\s*this\.composerWriterLeaseEpoch\+\+;\s*this\.clearColdDraftPromotion\(\);\s*this\.draft = EMPTY_DESKTOP_DRAFT/);
  assert.match(accountNotices, /if \(interrupted\) \{ return; \}\s*this\.identityConfirmed = false;/);
  assert.match(accountNotices, /this\.identityConfirmed = true;\s*this\.publishAccount\(state\)/);
}

function verifyDraftWriter(source) {
  const hostChangedStart = source.indexOf('  private onHostChanged(): void {');
  const coldBindingStart = source.indexOf('    const coldHostBinding: boolean =', hostChangedStart);
  const hostPatchStart = source.indexOf('    if (this.composerDraftHost !== host) {', coldBindingStart);
  const hostPatchEnd = source.indexOf('\n    this.dockTabContext = undefined;', hostPatchStart);
  const selectionPatchStart = source.indexOf('    if (host && host !== this.selectionHost) {', hostPatchEnd);
  const selectionPatchEnd = source.indexOf('\n    this.closeAccount();', selectionPatchStart);
  const dataCreateStart = source.indexOf('this.data = new DesktopWorkspaceData(', hostChangedStart);
  const dataOwnerStart = source.indexOf('    if (this.coldDraftPromotionPending && this.pageActive &&', dataCreateStart);
  const dataOwnerEnd = source.indexOf('\n    const data = this.data;', dataOwnerStart);
  const clearSessionStart = source.indexOf('  private clearSession(forgetSaved: boolean = false): void {');
  const clearSessionEnd = source.indexOf('\n  private canStartNewSession(): boolean {', clearSessionStart);
  const pickWorkspaceStart = source.indexOf('  private pickWorkspace(group: DesktopWorkspaceGroup): void {');
  const pickWorkspaceEnd = source.indexOf('\n  /**\n   * The single system folder picker entry', pickWorkspaceStart);
  const selectSessionStart = source.indexOf('  private selectSession(group: DesktopWorkspaceGroup, session: SessionListItem,');
  const selectSessionEnd = source.indexOf('\n  private openSubagent(', selectSessionStart);
  const pendingOpenStart = source.indexOf('  private openPendingNewSession(): void {');
  const pendingOpenEnd = source.indexOf('\n  private createPluginDraft(', pendingOpenStart);
  assert.ok(hostChangedStart >= 0 && coldBindingStart > hostChangedStart && hostPatchStart > coldBindingStart &&
    hostPatchEnd > hostPatchStart && selectionPatchStart > hostPatchEnd && selectionPatchEnd > selectionPatchStart &&
    dataCreateStart > hostChangedStart && dataOwnerStart > dataCreateStart && dataOwnerEnd > dataOwnerStart &&
    clearSessionStart >= 0 && clearSessionEnd > clearSessionStart && pickWorkspaceStart >= 0 &&
    pickWorkspaceEnd > pickWorkspaceStart && selectSessionStart >= 0 && selectSessionEnd > selectSessionStart &&
    pendingOpenStart >= 0 && pendingOpenEnd > pendingOpenStart,
  'first Host binding, pending data-owner promotion, workspace clear, and same-session reselection must remain extractable');
  const hostBindingSource = [source.slice(coldBindingStart, source.indexOf('\n', coldBindingStart)),
    source.slice(hostPatchStart, hostPatchEnd), source.slice(selectionPatchStart, selectionPatchEnd)].join('\n');
  const dataOwnerSource = source.slice(dataOwnerStart, dataOwnerEnd);
  const selectionStart = source.indexOf('  private cancelLandingDirectory(): void {');
  const selectionEnd = source.indexOf('  private addLandingWorkspace(', selectionStart);
  const restoreStart = source.indexOf('  private cancelDockTabContextRestore(): void {');
  const restoreEnd = source.indexOf('\n  private requestDockTabFocus(', restoreStart);
  assert.ok(selectionStart >= 0 && selectionEnd > selectionStart && restoreStart >= 0 && restoreEnd > restoreStart,
    'selection invalidation and dock tab context restore cancellation must remain extractable');
  const sessionLifecycleSource = source.slice(selectionStart, selectionEnd) + source.slice(restoreStart, restoreEnd) +
    source.slice(clearSessionStart, clearSessionEnd) +
    source.slice(pickWorkspaceStart, pickWorkspaceEnd) + source.slice(selectSessionStart, selectSessionEnd) +
    source.slice(pendingOpenStart, pendingOpenEnd);
  const leaseStart = source.indexOf('  private clearColdDraftPromotion(): void {');
  const leaseEnd = source.indexOf('\n  /**\n   * The pane\'s write entry', leaseStart);
  const writerStart = source.indexOf('  private workbenchDraftWriter():', leaseEnd);
  const writerEnd = source.indexOf('\n  /**\n   * The host now lists a session', writerStart);
  assert.ok(leaseStart >= 0 && leaseEnd > leaseStart && writerStart > leaseEnd && writerEnd > writerStart,
    'cold-to-live draft writer lease methods must remain extractable');
  const methods = source.slice(leaseStart, leaseEnd) + source.slice(writerStart, writerEnd) + sessionLifecycleSource +
    `\n  bindColdHost(host: string): void {\n${hostBindingSource}\n  }\n` +
    `\n  bindDraftDataOwner(): void {\n${dataOwnerSource}\n  }\n`;
  const writerClass = stripTypeScriptTypes(`class DraftWriterReplay {\n${methods}\n}`);
  const Writer = new Function('desktopWorkbenchSeedHasSession', 'DesktopDraftSendPhase', 'EMPTY_DESKTOP_DRAFT', 'desktopSubagentFromSummary',
    'desktopDockTerminalIds', 'readDesktopDock', 'emptyDesktopDock', 'emptyDesktopTimelineBrowse', 'DesktopTimelineSharedView',
    `${writerClass}\nreturn DraftWriterReplay;`)(
    (seed, id) => Array.isArray(seed?.sessions) && seed.sessions.includes(id), { Waiting: 'waiting' },
    { text: '', references: [] },
    (_session) => undefined, (_dock) => [], (_context, _host, _session) => ({}), () => ({}),
    () => ({}), class DesktopTimelineSharedView {});
  const makePage = (host, activeSession, data, seed, epoch = 8, fence = 3) => {
    const writes = [];
    const page = new Writer();
    page.pageActive = true;
    page.composerDraftHost = host;
    page.sessionId = activeSession;
    page.data = data;
    page.selectionHost = host;
    page.startupLocalScope = seed?.scope ?? '';
    page.seed = seed;
    page.composerWriterLeaseEpoch = epoch;
    page.draftFenceEpoch = fence;
    page.draftSendUserEdits = 0;
    page.seedDrafts = new Map();
    page.seedDraftOrigin = '';
    page.draft = { text: '', references: [] };
    page.draftSend = { sentDraft: () => undefined, phase: () => 'idle', cancel: () => {} };
    page.draftStore = () => ({
      write: (writeHost, session, value) => writes.push({ host: writeHost, session, value }),
      flush: () => Promise.resolve()
    });
    page.composerDraftStore = { flush: () => Promise.resolve() };
    page.readDraft = () => ({ text: '', references: [] });
    page.traceDraftFlow = () => {};
    page.workbenchSeedModel = () => page.seed;
    page.workbenchSessionId = () => page.sessionId || page.seed?.sessionId || '';
    page.cancelDraftSend = () => {};
    page.refreshDraftSendView = () => {};
    page.clearDirectWorkspaceBodyHandoff = () => {};
    page.rememberSession = () => {};
    page.rememberChildSession = () => {};
    page.closeFeedback = () => {};
    page.resetSessionFeedbackNotices = () => {};
    page.closeImagePreview = () => {};
    page.resetTimelineLocation = () => {};
    page.clearDockGesture = () => {};
    page.syncAgentTerminalWatch = () => {};
    page.syncDraftSend = () => {};
    page.closeSidebarRowContext = () => {};
    page.closeSidebarDrawer = () => {};
    page.closeSearch = () => {};
    page.filterGroups = () => {};
    page.revealWorkspace = () => {};
    page.setSidebarCollapsedNow = () => {};
    page.sessionLabel = row => row.title;
    page.timelineBrowses = new Map();
    page.timelineSharedViews = new Map();
    page.attachmentsBySession = new Map();
    page.archivedIds = new Set();
    page.pressedDockShortcuts = new Set();
    page.docks = new Map();
    page.rightDock = {};
    page.dockTabContext = undefined;
    page.dockTabContextRestore = undefined;
    page.getUIContext = () => ({ getHostContext: () => ({}) });
    if (page.data !== undefined) {
      page.data.conversation = { open: () => {} };
      page.data.terminalRetentions = { setTabs: () => {} };
    }
    return { page, writes };
  };

  const previousHost = 'http://127.0.0.1:41231';
  const liveHost = 'http://127.0.0.1:41232';
  const longSession = 'synthetic-400-turn-seed';
  const sessionA = 'synthetic-session-A';
  const sessionB = 'synthetic-session-B';
  const sessionC = 'synthetic-session-C';
  const data = {};
  const seed = { scope: 'local-scope', origin: previousHost, sessionId: longSession, sessions: [longSession] };
  const { page, writes } = makePage('', '', undefined, seed);
  page.selectionHost = previousHost;
  page.sessionId = '';
  page.workspaceId = 'prior-workspace';
  const retainedWriter = page.workbenchDraftWriter();
  assert.equal(page.seedDrafts.size, 0, 'the cold long-session fixture must have no cold-typed draft buffer');

  // Execute the production first-bind sequence with an empty active session and
  // a prior persisted selectionHost. Do not hand-seed any promotion tuple.
  page.bindColdHost(liveHost);
  assert.equal(page.sessionId, '', 'the initial Host bind may happen before a session is active');
  assert.equal(page.composerDraftHost, liveHost);
  assert.equal(page.selectionHost, liveHost);
  assert.equal(page.coldDraftPromotionPending, true,
    'first Host bind must park promotion while the workspace data owner is not ready');
  assert.equal(page.coldDraftPromotionPendingHost, liveHost);
  assert.equal(page.coldDraftPromotionPendingSelectionHost, liveHost);
  assert.equal(page.coldDraftPromotionPendingLease, page.composerWriterLeaseEpoch);

  // DesktopWorkspace receives its first live data object after Host selection;
  // run its actual one-time data-owner latch before selecting B.
  page.data = data;
  page.data.conversation = { open: () => {} };
  page.data.terminalRetentions = { setTabs: () => {} };
  page.bindDraftDataOwner();
  assert.equal(page.coldDraftPromotionPending, false);
  assert.equal(page.coldDraftPromotionHost, liveHost);
  assert.equal(page.coldDraftPromotionSelectionHost, liveHost);
  assert.equal(page.coldDraftPromotionLease, page.composerWriterLeaseEpoch);
  assert.equal(page.coldDraftPromotionData, data);
  page.sessionId = sessionB;
  assert.equal(seed.sessions.includes(sessionB), false, 'live B is absent from the cold 400-turn seed');
  const bDraft = { text: 'first native edit in B', references: [] };
  retainedWriter(sessionB, bDraft);
  assert.deepEqual(writes, [{ host: liveHost, session: sessionB, value: bDraft }],
    'the retained cold writer must promote once and persist B even though B is absent from the seed');
  assert.equal(page.seedDrafts.size, 0, 'live B must go to the Host store, never the cold seed buffer');

  // The same closure follows warm session selections only through the active
  // owner tuple, while an out-of-order callback from the old session is denied.
  page.sessionId = sessionA;
  const aDraft = { text: 'warm edit in A', references: [] };
  retainedWriter(sessionA, aDraft);
  assert.equal(writes.at(-1)?.session, sessionA);
  page.sessionId = sessionB;
  const laterBDraft = { text: 'warm edit in B', references: [] };
  retainedWriter(sessionB, laterBDraft);
  assert.equal(writes.at(-1)?.value, laterBDraft);
  const beforeStaleSession = writes.length;
  retainedWriter(sessionA, { text: 'late A callback', references: [] });
  assert.equal(writes.length, beforeStaleSession, 'a previous session callback cannot write into current B');

  // This is the real blank-session workspace path: a different workspace makes
  // openPendingNewSession() call pickWorkspace(), which calls clearSession(),
  // then selectSession() selects the same B session ID. Keep using the same
  // editor callback to model the retained composer view across that round trip.
  page.ready = true;
  page.panel = 'session';
  page.workspaceId = 'workspace-A';
  page.nativeSelectionVersion = 41;
  page.archivedIds = new Set();
  const reopenedSession = { id: sessionB, title: 'B', cwd: '/synthetic/B', blank: true,
    createdAt: 0, updatedAt: 0, running: false, raw: '' };
  page.groups = [{ id: 'workspace-B', title: 'Workspace B', path: '/synthetic/B', sessions: [reopenedSession] }];
  page.pendingNewSession = { id: sessionB, workspace: 'workspace-B', sourceSession: sessionB,
    sourceWorkspace: 'workspace-A', sourcePanel: 'session', sourceVersion: 41, prompt: '' };
  const beforeClearSession = page.composerWriterLeaseEpoch;
  const realSelectSession = page.selectSession;
  let sawClearedGap = false;
  page.selectSession = function(group, session, subagent, preparedOwner) {
    assert.equal(this.sessionId, '', 'clearSession must actually clear the active session before reselection');
    assert.equal(this.draft.text, '', 'clearSession must clear the painted draft during the gap');
    const beforeGapWrite = writes.length;
    retainedWriter(sessionB, { text: 'must not write during clear gap', references: [] });
    assert.equal(writes.length, beforeGapWrite, 'a callback is rejected while the session owner is empty');
    sawClearedGap = true;
    return realSelectSession.call(this, group, session, subagent, preparedOwner);
  };
  page.openPendingNewSession();
  assert.ok(sawClearedGap, 'openPendingNewSession must traverse the real clearSession gap before selecting B');
  assert.equal(page.composerWriterLeaseEpoch, beforeClearSession,
    'a same-Host workspace handoff must keep the retained composer writer lease valid');
  assert.equal(page.sessionId, sessionB, 'the real pending-session route must reselect the same B ID');
  assert.equal(page.composerWriterSessionCleared, false, 'selectSession must reopen the same-session writer gate');
  const beforeReopenedWrite = writes.length;
  const reopenedDraft = { text: 'draft after blank-session re-open', references: [] };
  retainedWriter(sessionB, reopenedDraft);
  assert.equal(writes.length, beforeReopenedWrite + 1,
    'the retained callback must persist a new B edit after clearSession and same-ID reselect');
  assert.deepEqual(writes.at(-1), { host: liveHost, session: sessionB, value: reopenedDraft });

  const staleHost = makePage(liveHost, sessionB, data, undefined);
  const staleHostWriter = staleHost.page.workbenchDraftWriter();
  staleHost.page.bindColdHost('http://127.0.0.1:41233');
  staleHostWriter(sessionB, bDraft);
  assert.equal(staleHost.writes.length, 0, 'a writer captured under another nonempty Host must be rejected');

  const oldLiveHost = makePage(liveHost, sessionB, data, undefined);
  const oldHostWriter = oldLiveHost.page.workbenchDraftWriter();
  oldLiveHost.page.bindColdHost('');
  oldLiveHost.page.bindColdHost(liveHost);
  oldLiveHost.page.bindDraftDataOwner();
  oldHostWriter(sessionB, bDraft);
  assert.equal(oldLiveHost.writes.length, 0,
    'a prior Host1 closure must stay stale across Host1→empty→Host1 rebind');

  const staleAccount = makePage(liveHost, sessionB, data, undefined);
  const staleAccountWriter = staleAccount.page.workbenchDraftWriter();
  staleAccount.page.draftFenceEpoch++;
  staleAccountWriter(sessionB, bDraft);
  assert.equal(staleAccount.writes.length, 0, 'an account-generation change must reject an older writer');

  const staleSelection = makePage(liveHost, sessionB, data, undefined);
  const staleSelectionWriter = staleSelection.page.workbenchDraftWriter();
  staleSelection.page.sessionId = sessionC;
  staleSelectionWriter(sessionB, bDraft);
  assert.equal(staleSelection.writes.length, 0, 'a callback for a no-longer-selected session must be rejected');
}

function verifyOnboardingStartup(source) {
  assert.doesNotMatch(source, /probeCotTranslation|cotTranslation\/(?:limits|translate)|DSHM-COT/,
    'workspace startup must never run a diagnostic translation');
  const start = source.indexOf('private async readConversationPreferences(');
  const end = source.indexOf('private applyTimelinePreferences(', start);
  assert(start >= 0 && end > start);
  const reader = source.slice(start, end);
  const failed = reader.indexOf('this.onboarding.observeSettings();');
  const locale = reader.indexOf('this.onboarding.setLocale(language);');
  const notify = reader.indexOf('this.onboarding.observeSettings(result.value);');
  const inventory = reader.indexOf('await this.actions.call(PLUGIN_INVENTORY_ENDPOINT');
  assert(failed >= 0 && failed < locale && locale < notify && notify < inventory,
    'notify onboarding from the accepted settings snapshot before optional plugin inventory');
  assert.match(reader.slice(failed, locale), /!this.active \|\| version !== this.conversationPreferencesVersion/);
  assert.equal(reader.lastIndexOf('this.onboarding.observeSettings(result.value);'), notify);
}

verifyOnboardingStartup(data);
await verifyStore(store);
verifyWorkspace(workspace, notices);
verifyDraftWriter(workspace);
if (process.argv.includes('--self-test')) {
  assert.throws(() => verifyOnboardingStartup(data + '\nawait this.probeCotTranslation();'));
  const late = data.replace('this.onboarding.observeSettings(result.value);', '')
    .replace('this.codingTools.observeSettings(result.value);', 'this.onboarding.observeSettings(result.value);');
  assert.throws(() => verifyOnboardingStartup(late));
  const staleKey = store.replace('const generation = this.generation(host);', 'const generation = 0;');
  await assert.rejects(verifyStore(staleKey));
  const staleCallback = workspace.replace('=> epoch === this.draftFenceEpoch && id === session', '=> id === session');
  assert.throws(() => verifyWorkspace(staleCallback, notices));
  const coldBindLosesPromotion = workspace.replace(
    'if (!coldHostBinding) {\n          this.composerWriterLeaseEpoch++;\n          this.clearColdDraftPromotion();\n        }',
    'this.composerWriterLeaseEpoch++;\n        this.clearColdDraftPromotion();');
  assert.ok(coldBindLosesPromotion !== workspace,
    'expected first Host-bind cold-promotion guard anchor was not found');
  assert.throws(() => verifyDraftWriter(coldBindLosesPromotion));
  const clearSessionRevokesRetainedWriter = workspace.replace(
    'this.composerWriterSessionCleared = true;\n    // Closing the session drops the painted transcript and the pending send.',
    'this.composerWriterSessionCleared = true;\n    this.composerWriterLeaseEpoch++;\n    this.clearColdDraftPromotion();\n' +
      '    // Closing the session drops the painted transcript and the pending send.');
  assert.ok(clearSessionRevokesRetainedWriter !== workspace,
    'expected clearSession writer-lease mutation anchor was not found');
  assert.throws(() => verifyDraftWriter(clearSessionRevokesRetainedWriter));
}
console.log('PASS account onboarding startup, draft generation, durable retry, unchanged legacy bytes, unknown profile, restart and stale composer callbacks');
