#!/usr/bin/env node
/** Offline replay of the phone composer and SessionHub. No HTTP, device or user files. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const mobile = read('phone/src/main/ets/mobile/MobileShell.ets');
const hub = read('appstate/src/main/ets/store/SessionHub.ets');
const helpers = read('phone/src/main/ets/mobile/MobileHelpers.ets');
const method = (source, name) => {
  const m = source.match(new RegExp('^  (?:private )?(?:async )?' + name + '\\([\\s\\S]*?^  \\}', 'm'));
  assert.ok(m, 'missing method ' + name);
  return m[0];
};

function compile(shellSource, hubSource) {
  const text = shellSource.match(/^class MobileTextDraft [\s\S]*?^\}/m)?.[0];
  const home = shellSource.match(/^class MobileHomeDraft [\s\S]*?^\}/m)?.[0];
  const actionError = helpers.match(/^export (function actionError\([\s\S]*?^\})/m)?.[1];
  assert.ok(text && home && actionError, 'missing draft classes or actionError');
  const shellMethods = ['bindComposerHost', 'selectComposer', 'syncEditor', 'editSessionInput', 'acknowledgeSessionInput', 'clearAttachmentPreviews',
    'sendDraft', 'showSendFailure', 'homeCanSend', 'stillSendingHome', 'quickSend', 'submitHome'].map(n => method(shellSource, n));
  const hubMethods = ['bindMobileHost', 'createSession', 'refreshSessions', 'attachLocalFile',
    'refreshCommands', 'executeCommand', 'refreshGoal', 'createGoal', 'newPromptId',
    'sendPrompt', 'promptWasQueuedOffline', 'sendPreparedPrompt', 'sendPromptNow', 'flushOutbox']
    .map(n => method(hubSource, n));
  const source = [text, home, actionError, 'class Shell {', ...shellMethods, '}', 'class Hub {',
    ...hubMethods, '}', '({ Shell, Hub, MobileTextDraft, MobileHomeDraft })'].join('\n');
  let sequence = 0;
  return runInNewContext(stripTypeScriptTypes(source), {
    TAB_HOME: 'home', HubPhase: { LIVE: 'live' }, PromptMode: { QUEUE: 'queue', STEER: 'steer' },
    SESSION_CREATE_ENDPOINT: 'create', SESSION_LIST_ENDPOINT: 'list', SESSION_PROMPT_ENDPOINT: 'prompt',
    GOALS_GET_ENDPOINT: 'getGoal', GOALS_CREATE_ENDPOINT: 'goal', goalTextFromReply: x => x.objective,
    commandsListEndpoint: () => 'catalog', commandsListPayload: agentId => ({ agentId }), projectCommands: x => x,
    commandsExecuteEndpoint: () => 'command', commandsExecutePayload: (agentId, line) => ({ agentId, line }),
    notice: code => ({ code, params: {} }), noticeWith: (code, key, value) => ({ code, params: { [key]: value } }),
    getContext: () => ({}), localized: (_, id) => id, $r: id => id,
    argsFor: (_, args) => args, getString: (obj, key) => obj[key], mintRequestId: () => 'r' + ++sequence,
    projectSessionList: x => x, projectFileUpload: x => x, projectSessionPrompt: x => x,
    fileUploadEndpoint: () => 'upload', fileUploadPayload: (sid, _, name) => ({ sid, name }),
    textPart: text => text, filePart: receipt => receipt,
    promptPayload: (key, sid, mode, parts) => ({ key, sid, mode, parts: Array.from(parts) }),
    friendlyFailure: code => code
  });
}

const failure = { ok: false, error: { code: 'simulated', message: '' } };
const file = name => ({ name, bytes: 1, mediaType: 'text/plain', base64: 'YQ==' });

function fixture(classes) {
  const api = new classes.Hub(), ui = new classes.Shell();
  const log = [], hooks = new Map();
  const events = name => log.filter(x => x.name === name).map(x => x.args);
  function perform(name, args, reply) {
    log.push({ name, args });
    const hook = hooks.get(name);
    return hook ? hook(reply) : reply;
  }
  function pause(name) {
    const { promise, resolve } = Promise.withResolvers();
    hooks.set(name, reply => {
      hooks.delete(name);
      return promise.then(value => value ?? reply);
    });
    return resolve;
  }
  function rpc(name, args) {
    let value;
    switch (name) {
      case 'create': value = { sessionId: 'new-' + (events(name).length + 1) }; break;
      case 'list': value = { items: [{ id: 'new-1' }] }; break;
      case 'upload': value = { file: file(args.name), receiptId: 'file-' + (events(name).length + 1) }; break;
      case 'catalog': value = [args.agentId]; break;
      case 'command': value = {}; break;
      case 'getGoal': value = { objective: 'goal of ' + args.agentId }; break;
      case 'goal': value = { objective: args.request.objective }; break;
      case 'prompt': value = { accepted: true }; break;
      default: throw new Error('unexpected endpoint ' + name);
    }
    return perform(name, args, { ok: true, value });
  }
  function select(id) {
    if (id !== api.selectedSessionId) {
      api.attachmentList = [];
      api.running = false;
    }
    api.selectedSessionId = ui.snap.selectedSessionId = id;
    ui.selectComposer(id);
  }
  function changeHost(id) {
    ui.connectGeneration++;
    ui.activeHostId = id;
    ui.bindComposerHost();
    api.bindMobileHost(id);
    select('');
  }
  Object.assign(api, {
    mobileHostId: '', hostRevision: 0, selectedSessionId: '', workspaceId: '', defaultWorkspace: '',
    unaryReady: true, lastError: '', outboxList: [], attachmentList: [], parkedOutboxes: new Map(),
    followEpoch: 0, conn: { call: rpc }, selectSession: select, snapshot: () => ({ ...api, attachments: api.attachmentList }),
    stopRunWatch() {}, startRunWatch() {}, captureRunStart() {}, notify() {}, record() {},
    selectSessionModel: () => perform('model', api.selectedSessionId, { code: 'model.selected' }),
    setSessionPermission: preset => perform('permission', preset, { code: 'permission.session.set' }),
    commandsFor: '', commands: [], goalText: '', goalNote: ''
  });
  Object.assign(ui, {
    hub: api, active: true, tab: 'home', sending: false, snap: { phase: 'live' }, connectGeneration: 1,
    activeHostId: '', composerHost: '', composerKey: '', notice: '', newPermissionPreset: '',
    expandedReasons: [], expandedTools: [], sessionDrafts: new Map(), homeDrafts: new Map(), selectedWorkspacePath: 'workspace',
    attachmentPreviews: new Map(), dictation: undefined, dictationTargetHome: false, dictationPermissionBusy: false,
    dictationPermissionHome: false, dictationActive() { return false; }, cancelDictation() { this.dictationTargetHome = false; },
    editorRevision: 0, sessionHasText: false, sessionInput: new classes.MobileTextDraft(), homeInput: new classes.MobileHomeDraft(),
    currentModelProvider: 'provider', currentModelId: 'model', currentModelEffort: '',
    busySendSteers: () => false, findCommandForText: t => t.startsWith('/') ? {} : undefined,
    prepareWorkspaceForNewSession: () => true, flushSnapshotNow() {}, scrollConversationToBottomNow() {},
    beginDetailOpen: () => perform('open', api.selectedSessionId)
  });
  select('A');
  return { ui, api, events, pause, hooks, select, changeHost };
}

async function verify(shellSource, hubSource) {
  assert.match(method(shellSource, 'startOrRefresh'), /hub\.bindMobileHost\(hostId\)/);
  assert.match(method(shellSource, 'applySnapshot'), /this\.selectComposer\(snapshot\.selectedSessionId\)/);
  assert.match(method(shellSource, 'onActiveHostStorageChanged'), /this\.bindComposerHost\(\)/);
  const classes = compile(shellSource, hubSource);
  const make = () => fixture(classes);

  {
    const { ui, select, pause } = make();
    const revision = ui.editorRevision;
    ui.editSessionInput(' ');
    assert.equal(ui.sessionHasText, false);
    for (const text of ['a', 'ab', 'abc', 'ab', 'a', 'abc']) ui.editSessionInput(text);
    assert.equal(ui.sessionHasText, true);
    assert.equal(ui.editorRevision, revision, 'IME input must not be rebound on each key');
    select('B');
    assert.equal(ui.sessionInput.text, '');
    assert.equal(ui.sessionHasText, false);
    select('A');
    assert.equal(ui.sessionInput.text, 'abc');
    assert.equal(ui.sessionHasText, true);
    const confirm = pause('prompt');
    const sending = ui.sendDraft();
    await nextTurn();
    ui.editSessionInput('abcd');
    confirm();
    await sending;
    assert.equal(ui.editorRevision, revision + 2, 'draft version changed: stale acknowledgement must not reset IME');
    assert.equal(ui.sessionInput.text, 'abcd');
    await ui.sendDraft();
    assert.equal(ui.editorRevision, revision + 3, 'current acknowledgement must clear IME');
    assert.equal(ui.sessionHasText, false);
  }

  {
    // The previous command catalog remains cached until B's commands/list resolves.
    const { api, select, pause, events } = make();
    await api.refreshCommands();
    assert.equal(api.commandsFor, 'A');
    select('B');
    const release = pause('catalog');
    const pending = api.refreshCommands();
    await api.executeCommand('/plan');
    await api.createGoal('goal B');
    await api.refreshGoal();
    assert.deepEqual(events('catalog').map(x => x.agentId), ['A', 'B']);
    for (const call of ['command', 'goal', 'getGoal']) {
      assert.deepEqual(events(call).map(x => x.agentId), ['B'], call + ' used stale command catalog');
    }
    assert.equal(api.goalText, 'goal of B');
    release();
    await pending;
    assert.equal(api.commandsFor, 'B');
  }
  for (const otherHost of [false, true]) {
    const { api, pause, changeHost, select } = make();
    const releaseList = pause('catalog'), releaseGet = pause('getGoal'), releaseCreate = pause('goal');
    const list = api.refreshCommands(), get = api.refreshGoal(), create = api.createGoal('stale');
    if (otherHost) changeHost('remote');
    select(otherHost ? 'A' : 'B');
    await api.refreshCommands();
    await api.createGoal('current');
    releaseList({ ok: true, value: ['stale'] });
    releaseGet();
    await Promise.all([list, get]);
    assert.deepEqual(Array.from(api.commands), [api.selectedSessionId], 'late catalog replaced current commands');
    assert.equal(api.goalText, 'current', 'late goals/get overwrote current session');
    releaseCreate();
    await create;
    assert.equal(api.goalText, 'current', 'late goals/create overwrote current session');
  }
  for (const text of ['send', '/command']) {
    const { ui, pause, events } = make();
    ui.sessionInput.edit(text);
    const kind = text.startsWith('/') ? 'command' : 'prompt';
    const accept = pause(kind);
    const pending = ui.sendDraft();
    await ui.sendDraft();
    ui.sessionInput.edit('next');
    ui.sessionInput.edit(text);
    accept();
    await pending;
    assert.equal(events(kind).length, 1, 'double tap');
    assert.equal(ui.sessionInput.text, text, 'draft version changed despite identical text');
    assert.equal(ui.sending, false);
  }
  {
    const { ui, api, events, hooks } = make();
    ui.sessionInput.edit('message');
    hooks.set('prompt', () => failure);
    await ui.sendDraft();
    await ui.sendDraft();
    assert.equal(events('prompt')[0].key, events('prompt')[1].key, 'detail retry changed request id');
    api.attachmentList = [{ receiptId: 'added' }];
    hooks.clear();
    ui.attachmentPreviews.set('added', 'file://added');
    await ui.sendDraft();
    assert.notEqual(events('prompt')[1].key, events('prompt')[2].key, 'different receipt needs a new request id');
    assert.deepEqual(events('prompt')[2].parts, ['message', 'added']);
    assert.equal(api.attachmentList.length, 0);
    assert.equal(ui.attachmentPreviews.size, 0, 'sent attachment preview should be dropped');
  }
  {
    const { ui, events } = make();
    ui.homeInput.edit('dictated home');
    ui.sessionInput.edit('dictated session');
    ui.dictation = {};
    ui.dictationActive = () => true;
    await ui.quickSend();
    await ui.sendDraft();
    assert.equal(events('create').length + events('prompt').length, 0, 'dictation must block both senders');
    assert.equal(ui.homeInput.text, 'dictated home');
    assert.equal(ui.sessionInput.text, 'dictated session');
    assert.equal(ui.sending, false);
  }
  for (const successful of [true, false]) {
    const { ui, api, pause, select } = make();
    ui.homeInput.edit('home');
    ui.sessionInput.edit('A text');
    const finish = pause('prompt');
    const sent = ui.sendDraft();
    select('B');
    ui.sessionInput.edit('B text');
    api.attachmentList = [{ receiptId: 'B attachment' }];
    finish(successful ? undefined : failure);
    await sent;
    assert.equal(ui.sessionInput.text, 'B text');
    assert.equal(ui.homeInput.text, 'home');
    assert.equal(api.running, false, 'late prompt changed B running state');
    assert.equal(ui.notice + api.lastError, '', 'late error leaked into B');
    assert.equal(api.attachmentList[0].receiptId, 'B attachment');
    select('A');
    assert.equal(ui.sessionInput.text, successful ? '' : 'A text');
  }
  {
    const { ui, api, pause, events, changeHost, select } = make();
    ui.homeInput.edit('local home');
    ui.sessionInput.edit('local A');
    const finish = pause('prompt');
    const pending = ui.sendDraft();
    ui.attachmentPreviews.set('old', 'file://old');
    changeHost('remote');
    assert.equal(ui.attachmentPreviews.size, 0, 'host change should clear attachment previews');
    select('A');
    assert.equal(ui.sessionInput.text + ui.homeInput.text, '', 'same id on a different host');
    ui.sessionInput.edit('remote A');
    finish();
    await pending;
    assert.equal(api.running, false, 'late same-id response across hosts');
    assert.equal(ui.sessionInput.text, 'remote A');
    changeHost('');
    select('A');
    assert.equal(ui.homeInput.text, 'local home');
    assert.equal(ui.sessionInput.text, '');
    ui.sessionInput.edit('try');
    ui.snap.selectedSessionId = 'B';
    await ui.sendDraft();
    assert.equal(events('prompt').length, 1, 'stale selection sent');
  }
  for (const stage of ['create', 'list', 'model', 'upload']) {
    const { ui, api, pause, events, select } = make();
    ui.homeInput.edit('private A');
    ui.homeInput.files = [file('one')];
    const release = pause(stage);
    const pending = ui.quickSend();
    await nextTurn();
    assert.equal(events(stage).length, 1, 'must reach ' + stage);
    select('B');
    release();
    await pending;
    assert.equal(api.selectedSessionId, 'B', 'late selection at ' + stage);
    assert.equal(events('prompt').length, 0, 'wrong-session send at ' + stage);
    assert.equal(events('open').length, 0);
    assert.equal(ui.homeInput.text, 'private A');
    assert.equal(ui.homeInput.files.length, 1);
    assert.equal(ui.sending, false);
  }
  {
    const { ui, api, changeHost, pause, events } = make();
    const release = pause('list');
    ui.homeInput.edit('local');
    const pending = ui.quickSend();
    await nextTurn();
    changeHost('remote');
    ui.homeInput.edit('remote');
    release();
    await pending;
    assert.equal(api.sessions.length, 0, 'late list from old host');
    assert.equal(events('prompt').length, 0);
    assert.equal(ui.homeInput.text, 'remote');
    changeHost('');
    assert.equal(ui.homeInput.text, 'local');
  }
  {
    const { ui, api, hooks, pause, events } = make();
    ui.homeInput.edit('text');
    ui.newPermissionPreset = 'preset';
    Object.assign(ui.homeInput, { files: [file('a'), file('b')], goal: 'goal', plan: true });
    hooks.set('upload', reply => events('upload').length === 2 ? failure : reply);
    await ui.quickSend();
    assert.match(ui.notice, /b/);
    assert.equal(events('prompt').length, 0);
    assert.equal(api.attachmentList.length, 0, 'staging polluted detail');
    assert.equal(ui.homeInput.files.length, 2, 'second upload must preserve both files');
    hooks.set('prompt', () => ({ ok: true, value: { accepted: false } }));
    await ui.quickSend();
    assert.equal(ui.homeInput.text, 'text');
    assert.equal(ui.homeInput.files.length, 2, 'unaccepted send must preserve both files');
    assert.equal(events('open').length, 0);
    assert.equal(api.outboxList.length, 0);
    const finish = pause('prompt');
    const pending = ui.quickSend();
    await nextTurn();
    ui.homeInput.edit('next');
    ui.homeInput.files.push(file('c'));
    finish();
    await pending;
    assert.equal(events('create').length, 1, 'retry reuses session');
    assert.deepEqual(events('permission'), ['preset']);
    assert.deepEqual(events('goal').map(x => x.request.objective), ['goal']);
    assert.deepEqual(events('command').map(x => x.line), ['/plan']);
    assert.deepEqual(events('upload').map(x => x.name), ['a', 'b', 'a', 'b', 'a', 'b']);
    assert.deepEqual(events('prompt').map(x => x.parts), [
      ['text', 'file-3', 'file-4'], ['text', 'file-5', 'file-6']
    ], 'retry requires fresh receipts');
    assert.equal(events('prompt')[1].key, events('prompt')[0].key, 'retry with fresh receipts reused request id');
    assert.deepEqual(events('open'), ['new-1']);
    assert.equal(ui.homeInput.text, 'next');
    assert.deepEqual(Array.from(ui.homeInput.files, x => x.name), ['c']);
  }
  {
    const { ui, hooks, events } = make();
    ui.homeInput.edit('retry');
    hooks.set('prompt', () => { throw new Error('offline'); });
    await ui.quickSend();
    assert.equal(ui.sending, false);
    assert.equal(ui.homeInput.text, 'retry');
    await ui.quickSend();
    const first = events('prompt')[0].key;
    assert.ok(first, 'new prompt needs an id');
    assert.equal(events('prompt')[1].key, first, 'ambiguous failure needs the same request id');
    ui.homeInput.edit('different');
    hooks.clear();
    await ui.quickSend();
    assert.notEqual(events('prompt')[2].key, first, 'edited draft must not reuse request id');
    assert.equal(ui.homeInput.text, '');
    assert.equal(events('create').length, 1);
  }
  for (const acrossHost of [true, false]) {
    const { api, pause, changeHost, select } = make();
    const finish = pause('upload');
    const pending = api.attachLocalFile('a', 'YQ==', 1, 'text/plain');
    if (acrossHost) changeHost('remote');
    select(acrossHost ? 'A' : 'B');
    finish();
    assert.equal((await pending).ok, false, 'late attachment accepted');
    assert.equal(api.attachmentList.length, 0);
  }
  {
    const { api, ui, select, events, changeHost } = make();
    api.unaryReady = false;
    ui.sessionInput.edit('offline A');
    await ui.sendDraft();
    assert.equal(ui.sessionInput.text, '');
    assert.equal(api.outboxList.length, 1);
    assert.equal(await api.sendPreparedPrompt('A', 'home', [], api.newPromptId()), false);
    assert.equal(api.outboxList.length, 1, 'home must not enqueue in addition to retry');
    changeHost('remote');
    api.unaryReady = true;
    await api.flushOutbox();
    assert.equal(events('prompt').length, 0, 'outbox crossed hosts');
    changeHost('');
    select('B');
    api.attachmentList = [{ receiptId: 'B only' }];
    await api.flushOutbox();
    assert.equal(api.outboxList.length, 0);
    assert.equal(events('prompt')[0].sid, 'A');
    assert.deepEqual(events('prompt')[0].parts, ['offline A'], 'offline text leaked receipts');
    assert.equal(api.attachmentList[0].receiptId, 'B only');
    assert.equal(api.running, false);
  }
  {
    // A reconnect can start a second flush before the first host's reply arrives.
    const { api, changeHost, select, pause, events } = make();
    api.unaryReady = false;
    await api.sendPrompt('first');
    await api.sendPrompt('second');
    api.unaryReady = true;
    const oldAck = pause('prompt');
    const oldFlush = api.flushOutbox();
    changeHost('other');
    changeHost('');
    select('A');
    const newAck = pause('prompt');
    const newFlush = api.flushOutbox();
    oldAck();
    newAck();
    await Promise.all([oldFlush, newFlush]);
    const requests = events('prompt');
    assert.ok(requests.some(x => x.parts[0] === 'second'), 'late outbox ack discarded the next message');
    assert.equal(new Set(requests.map(x => x.key)).size, 2, 'retries must reuse request ids');
    assert.equal(api.outboxList.length, 0);
  }
}

await verify(mobile, hub);
if (process.argv.includes('--self-test')) {
  await assert.rejects(verify(mobile.replace('input.promptId(this.hub);', 'this.hub.newPromptId();'), hub),
    /fresh receipts/);
  await assert.rejects(verify(mobile, hub.replace('const agent: string = this.selectedSessionId;',
    'const agent: string = this.commandsFor;')), /stale command catalog/);
  await assert.rejects(verify(mobile, hub.replace('queue[0] === entry', 'true')), /late outbox ack/);
  await assert.rejects(verify(mobile.replace('this.version === version', 'true'), hub), /draft version/);
  await assert.rejects(verify(mobile, hub.replace('agentId !== this.selectedSessionId) {\n      return { ok: false, name',
    'false) {\n      return { ok: false, name')), /late attachment/);
  await assert.rejects(verify(mobile, hub.replace('entry.text, PromptMode.QUEUE, []', 'entry.text, PromptMode.QUEUE')),
    /offline text leaked receipts/);
}
console.log('PASS phone drafts, delayed replies, scoped goals and commands, retry ids and offline attachments');
