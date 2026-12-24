// Execute the actual session, JSON parser, cancellation and client metadata code with in-memory owners and archives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const flush = () => new Promise(resolve => setImmediate(resolve));
const pending = () => Promise.withResolvers();
const ok = { ok: true };
const unavailable = { ok: false, problem: 'fixture-private' };
const limits = { maxUploadBytes: 2048, maxSessions: 10, account: true };
const alpha = { id: 'a', title: 'Alpha', path: '/alpha' };
const beta = { id: 'b"中文', title: 'Beta', path: '/beta' };
const outcome = (target = alpha) => JSON.stringify({ type: 'outcome', outcome: { ok: true, value: {
  workspaceId: target.id, workspacePath: target.path, sessionIds: ['result'], skipped: [],
  conversationCount: 1, omittedByLimit: 0
} } });
const imported = done => JSON.stringify({ type: 'progress', done, total: 1 });
const archive = (name = 'fixture.ZIP', bytes = 1024) => ({
  name, bytes, finished: false, closes: 0, async close() { this.closes++; }
});

function runtime(source) {
  const code = [source.json, source.cancel, source.model, source.client, source.session,
    '({ DesktopChatImportSession, readChatImportLimits, RpcCancellation })'].join('\n')
    .replace(/^import .+;$/gm, '').replace(/^export /gm, '').replace(/^@Observed$/gm, '');
  let clock = 100;
  const io = { open: async () => undefined };
  const env = runInNewContext(stripTypeScriptTypes(code), {
    Date: class extends Date { static now() { return clock; } getTimezoneOffset() { return -60; } },
    openChatImportFile: (uri, max, onTooLarge) => io.open(uri, max, onTooLarge),
    readAppVersionText: () => '1.2.3 fixture', i18n: { System: { getSystemLanguage: () => 'en-US' } }
  });
  return { ...env, io, advance: ms => { clock += ms; } };
}

function make(env, offerAccount = true) {
  const state = {
    current: true, rows: [alpha, beta], grant: 'fixture-grant', revision: 2, signedIn: true, ready: true,
    rpc: [], posts: [], workspaces: [], sessions: [], observers: new Set(), refreshed: 0, profiles: 0,
    limits: async () => ({ ok: true, value: { ...limits, account: offerAccount } }),
    create: async () => ({ id: '' })
  };
  const identity = () => ({ revision: state.revision, signedIn: state.signedIn, ready: state.ready });
  const snapshot = () => ({ identity: identity(), profileLoaded: true,
    profile: { name: 'fixture-name', contact: 'fixture-contact', avatarUrl: 'fixture-avatar' } });
  state.publish = () => state.observers.forEach(fn => fn(snapshot()));
  function post(launch, target, cancel, line, extras) {
    const reply = pending();
    state.posts.push({ launch, target, cancel, line, ...extras, reply });
    return reply.promise;
  }
  const data = {
    accountNotices: {
      confirmedIdentity: identity, details: {
        observe(fn) { state.observers.add(fn); fn(snapshot()); return () => state.observers.delete(fn); },
        async refresh() { state.profiles++; }
      }
    },
    accountLanguagePreference: () => 'zh-CN',
    actions: { async call(...args) { state.rpc.push(args); return state.limits(); } },
    async createWorkspace(path) { state.workspaces.push(path); return state.create(path); },
    async newSession(id) { state.sessions.push(id); },
    async refreshSessions() { state.refreshed++; },
    importChatArchive: (launch, target, file, cancel, sent, line) => post(launch, target, cancel, line, { file, sent }),
    importChatAccount: (launch, target, client, cancel, line) => post(launch, target, cancel, line, { client })
  };
  const binding = { data, launch: 'fixture-launch', visit: 31, current: () => state.current,
    rows: () => state.rows, selected: () => alpha.id, directory: () => state.grant, signIn() {}, close() {} };
  const s = new env.DesktopChatImportSession(binding, { ...limits, account: offerAccount });
  state.s = s;
  s.connect();
  state.select = async file => {
    env.io.open = async () => file;
    await s.acceptArchive(s.beginSelection(), 'file://fixture');
  };
  return state;
}

async function start(state) {
  const count = state.posts.length;
  assert.equal(state.s.canSubmit(), true);
  const task = state.s.submit();
  await flush();
  assert.equal(state.posts.length, count + 1, 'exactly one POST');
  const request = state.posts.at(-1);
  assert.equal(request.launch, 'fixture-launch');
  return { ...request, task };
}

async function checkOversize(env, fileSource) {
  const f = make(env, false);
  let closed = 0;
  const fs = {
    OpenMode: { READ_ONLY: 1 },
    async open() { return { fd: 21, name: 'oversize.zip' }; },
    async stat() { return { isFile: () => true, size: limits.maxUploadBytes + 1, mtime: 0 }; },
    async close() { closed++; }
  };
  const implementation = fileSource.replace(/^import .+;$/gm, '').replace(/^export /gm, '');
  env.io.open = runInNewContext(stripTypeScriptTypes(implementation + '\nopenChatImportFile'), { fs });
  await f.s.acceptArchive(f.s.beginSelection(), 'file://oversize.zip');
  assert.equal(closed, 1);
  assert.equal(f.s.error, 'too-large');
  assert.equal(f.s.canSubmit(), false);
  assert.equal(f.s.busy, false);
  assert.equal(f.posts.length + f.rpc.length, 0);
  const hold = pending();
  fs.stat = () => hold.promise;
  const old = f.s.beginSelection();
  const late = f.s.acceptArchive(old, 'file://oversize.zip');
  await flush();
  f.s.finishSelection(old);
  await f.select(archive('replacement.zip'));
  hold.resolve({ isFile: () => true, size: limits.maxUploadBytes + 1, mtime: 0 });
  await late;
  assert.equal(closed, 2);
  assert.equal(f.s.fileName, 'replacement.zip');
  assert.equal(f.s.error, '', 'late size failure must not overwrite a newer pick');
  f.s.dispose();
}

async function checkSelections(env) {
  const f = make(env, false);
  const { s } = f;
  s.chooseSource(true);
  assert.equal(s.account, false);
  assert.equal(f.observers.size, 0);
  assert.equal(s.canSubmit(), false);
  const blocked = pending();
  let opened = 0;
  env.io.open = () => { opened++; return blocked.promise; };
  await s.acceptArchive(s.beginSelection(), 'https://fixture.invalid/no.zip');
  assert.equal(opened, 0);
  assert.equal(s.error, 'file-read');
  const first = s.beginSelection();
  assert.equal(s.beginSelection(), 0);
  const slow = s.acceptArchive(first, 'file://slow');
  s.finishSelection(first);
  const nextTicket = s.beginSelection();
  assert.equal(s.selectionCurrent(first), false);
  s.finishSelection(first, 'not-zip');
  assert.equal(s.selectionCurrent(nextTicket), true);
  s.finishSelection(nextTicket);
  const current = archive();
  await f.select(current);
  assert.equal(s.fileName, current.name);
  const stale = archive('old.zip');
  blocked.resolve(stale);
  await slow;
  assert.equal(stale.closes, 1);
  assert.equal(s.fileName, current.name);
  const bad = archive('bad.zip.txt');
  await f.select(bad);
  assert.equal(bad.closes, 1);
  assert.equal(s.error, 'not-zip');
  assert.equal(s.fileName, current.name, 'rc.4 keeps the earlier ZIP when a replacement is rejected');
  assert.equal(current.closes, 0);
  await f.select(undefined);
  assert.equal(s.error, 'file-read');
  const replacement = archive('new.zip');
  await f.select(replacement);
  assert.equal(current.closes, 1);
  assert.equal(s.bytes, replacement.bytes);
  const late = pending();
  env.io.open = () => late.promise;
  const choosing = s.acceptArchive(s.beginSelection(), 'file://late');
  s.dispose();
  s.dispose();
  const gone = archive();
  late.resolve(gone);
  await choosing;
  assert.equal(gone.closes, 1);
  assert.equal(replacement.closes, 1);
  assert.equal(s.canSubmit(), false);
  assert.equal(s.bytes, 0);
}

async function checkDirectories(env) {
  const f = make(env);
  const { s } = f;
  s.selectWorkspace('unexpected', alpha.path);
  assert.equal(s.picker.selectedId, alpha.id);
  s.selectWorkspace(beta.id);
  assert.equal(s.picker.selectedId, alpha.id, 'a bare ID cannot authenticate the selected row');
  s.selectWorkspace(beta.id, '/stale');
  assert.equal(s.picker.selectedId, alpha.id, 'reject an old menu callback even when the ID still exists');
  s.selectWorkspace(beta.id, beta.path);
  assert.equal(s.picker.selectedId, beta.id);
  s.selectWorkspace(alpha.id, alpha.path);
  assert.equal(s.picker.selectedId, alpha.id);
  f.rows = [alpha, { ...beta, path: '/changed' }];
  s.selectWorkspace(beta.id, beta.path);
  assert.equal(s.picker.selectedId, alpha.id, 'picker snapshot must match the current path');
  const ticket = s.beginSelection();
  assert.equal(await s.adoptDirectory(ticket, 'expired', beta.path), false);
  assert.deepEqual(f.workspaces, []);
  f.create = async () => ({ id: beta.id });
  assert.equal(await s.adoptDirectory(ticket, f.grant, beta.path), false, 'same ID in a different directory');
  s.finishSelection(ticket);
  let lostCount = 0;
  assert.equal(s.beginSelection('stale-grant'), 0);
  const lost = pending();
  f.create = () => lost.promise;
  const waiting = s.beginSelection(f.grant, () => { lostCount++; });
  const late = s.adoptDirectory(waiting, f.grant, beta.path);
  f.grant = 'changed';
  f.rows = [alpha, beta];
  s.refreshRows();
  s.refreshRows();
  assert.equal(lostCount, 1, 'grant withdrawal closes the remote picker once');
  assert.equal(s.selectionCurrent(waiting), false);
  assert.equal(s.busy, false);
  lost.resolve({ id: beta.id });
  assert.equal(await late, false);
  s.finishSelection(waiting);
  assert.equal(s.picker.selectedId, alpha.id);
  f.create = async () => ({ id: beta.id });
  assert.equal(await s.adoptDirectory(s.beginSelection(), f.grant, beta.path), true);
  assert.equal(s.selectedTitle, beta.title);
  assert.equal(s.picker.selectedId, beta.id);
  assert.deepEqual(f.sessions, []);
  assert.equal(f.posts.length + f.rpc.length, 0);
  f.rows = [alpha, { ...beta, path: '/moved' }];
  await s.submit();
  assert.equal(s.error, 'workspace-not-found');
  assert.equal(f.posts.length + f.rpc.length, 0);
  s.dispose();
}

async function checkPreflight(env) {
  for (const mode of ['disposed', 'owner', 'identity', 'path', 'access', 'exception', 'withdrawn', 'badLimits']) {
    const f = make(env);
    const { s } = f;
    const hold = pending();
    f.limits = () => hold.promise;
    const first = s.submit();
    const second = s.submit();
    assert.equal(f.rpc.length, 1);
    const [method, params, timeout, cap, readOnly, token] = f.rpc[0];
    assert.equal(method, 'deepseekChatImport/limits');
    assert.equal(JSON.stringify(params), '{}');
    assert.equal(timeout, 10000);
    assert.equal(cap, 8192);
    assert.equal(readOnly, true);
    if (mode === 'disposed') { s.dispose(); assert.equal(token.cancelled, true); }
    if (mode === 'owner') f.current = false;
    if (mode === 'identity') f.revision++;
    if (mode === 'path') f.rows = [{ ...alpha, path: '/new' }];
    if (mode === 'exception') hold.reject(new Error('private detail'));
    else if (mode === 'access') hold.resolve(unavailable);
    else if (mode === 'badLimits') hold.resolve({ ok: true, value: { ...limits, maxSessions: 0 } });
    else hold.resolve({ ok: true, value: { ...limits, account: mode !== 'withdrawn' } });
    await flush();
    assert.equal(f.posts.length, 0, mode);
    await Promise.all([first, second]);
    assert.equal(f.posts.length + f.refreshed, 0, mode);
    if (mode === 'identity' || mode === 'withdrawn') assert.equal(s.error, 'signed-out');
    if (mode === 'access' || mode === 'exception' || mode === 'badLimits') {
      assert.equal(s.error, 'preflight');
      assert.equal(s.canSubmit(), true);
    }
    if (mode === 'path') assert.equal(s.error, 'workspace-not-found');
    s.dispose();
  }
  const f = make(env, false);
  const file = archive();
  await f.select(file);
  f.limits = async () => ({ ok: true, value: { ...limits, maxUploadBytes: 10 } });
  await f.s.submit();
  assert.equal(f.s.error, 'too-large');
  assert.equal(f.s.limits.maxUploadBytes, 10);
  assert.equal(file.closes, 1);
  assert.equal(f.posts.length, 0);
}

async function checkSuccess(env) {
  const f = make(env);
  const { s } = f;
  s.connect();
  assert.equal(f.observers.size, 1);
  assert.equal(f.profiles, 1);
  assert.equal(s.accountName, 'fixture-name');
  s.selectWorkspace(beta.id, beta.path);
  const a = await start(f);
  f.publish();
  assert.equal(a.cancel.cancelled, false, 'profile updates with an unchanged identity must not abort the request');
  assert.equal(a.target, beta.id);
  assert.deepEqual({ ...a.client }, { version: '1.2.3', locale: 'zh-CN', timezoneOffsetSeconds: 3600 });
  const repeated = s.submit();
  s.chooseSource(false);
  s.selectWorkspace(alpha.id, alpha.path);
  assert.equal(s.beginSelection(), 0);
  assert.equal(s.picker.selectedId, beta.id);
  assert.equal(s.account, true);
  await flush();
  assert.equal(f.rpc.length, 1);
  assert.equal(a.line('{"type":"export","state":"waiting"}'), true);
  assert.equal(s.progress.phase, 'waiting');
  assert.equal(a.line('{"type":"download","received":3,"total":null}'), true);
  assert.equal(s.progress.done, 3);
  assert.equal(a.line(imported(0)), true);
  assert.equal(s.progress.phase, 'importing');
  assert.equal(a.line(imported(1)), true);
  assert.equal(a.line(outcome(beta)), true);
  assert.equal(s.outcome, undefined, 'wait for complete response');
  a.reply.resolve(ok);
  await Promise.all([a.task, repeated]);
  assert.equal(s.outcome.imported, 1);
  assert.equal(s.resultWorkspace, beta.title);
  assert.equal(f.refreshed, 1);
  assert.equal(s.canSubmit(), false);
  s.dispose();
  assert.equal(f.observers.size, 0);
  for (const key of ['accountName', 'accountContact', 'avatar']) assert.equal(s[key], '');

  const upload = make(env);
  upload.s.chooseSource(false);
  const file = archive();
  await upload.select(file);
  const req = await start(upload);
  assert.equal(req.file, file);
  assert.equal(upload.s.progress.phase, 'uploading');
  req.sent(10);
  assert.equal(upload.s.progress.done, 0, 'coalesce byte progress');
  env.advance(81);
  req.sent(90);
  assert.equal(upload.s.progress.done, 90);
  req.sent(91);
  assert.equal(upload.s.progress.done, 90);
  req.sent(file.bytes);
  assert.equal(upload.s.progress.done, file.bytes);
  upload.revision++;
  upload.publish();
  assert.equal(req.cancel.cancelled, false, 'account changes cannot abort a local file');
  assert.equal(req.line(imported(1)), true);
  req.sent(92);
  assert.equal(upload.s.progress.phase, 'importing');
  file.finished = true;
  assert.equal(req.line(outcome()), true);
  req.reply.resolve(ok);
  await req.task;
  assert.equal(upload.s.outcome.imported, 1);
  upload.s.dispose();
  assert.equal(file.closes, 1);
  assert.equal(upload.refreshed, 1);
}

async function checkTransport(env) {
  for (const mode of ['disconnect', 'throw', 'invalid', 'wrongWorkspace', 'wrongPath', 'truncated', 'incompleteFile',
    'identity', 'observer', 'moved', 'movedFile', 'workspaceRefresh', 'disposed', 'lostOwner']) {
    const local = mode === 'incompleteFile' || mode === 'movedFile' || mode === 'disposed';
    const f = make(env, !local);
    const { s } = f;
    const file = archive();
    if (local) await f.select(file);
    const req = await start(f);
    if (mode === 'disposed') {
      s.dispose();
      assert.equal(req.cancel.cancelled, true);
      assert.equal(req.line(imported(1)), false);
    } else if (mode === 'lostOwner') {
      f.current = false;
      assert.equal(req.line(imported(1)), false);
    } else if (mode === 'invalid') {
      assert.equal(req.line('invalid'), false);
      assert.equal(req.line(outcome()), false);
    } else if (mode === 'wrongWorkspace') {
      assert.equal(req.line(outcome(beta)), false);
    } else if (mode === 'wrongPath') {
      assert.equal(req.line(outcome({ ...alpha, path: '/elsewhere' })), false);
    } else if (mode === 'workspaceRefresh') {
      f.rows = [beta];
      s.refreshRows();
      assert.equal(req.cancel.cancelled, true);
      assert.equal(req.line(outcome()), false);
    } else if (mode === 'observer') {
      f.revision++;
      f.publish();
      assert.equal(req.cancel.cancelled, true);
      assert.equal(req.line(outcome()), false);
    } else if (mode === 'identity' || mode.startsWith('moved')) {
      file.finished = true;
      assert.equal(req.line(outcome()), true);
      if (mode === 'identity') f.revision++;
      else f.rows = [{ ...alpha, path: '/other' }];
    } else if (mode === 'incompleteFile') {
      assert.equal(req.line(outcome()), true);
    }
    if (mode === 'throw') req.reply.reject(new Error('private detail'));
    else req.reply.resolve(mode === 'disconnect' ? unavailable : ok);
    await req.task;
    assert.equal(s.outcome, undefined, mode);
    assert.equal(f.posts.length, 1);
    assert.equal(f.refreshed, 1, mode + ' may have written some sessions');
    if (s.current()) {
      assert.equal(req.line(imported(1)), false, 'late callback ' + mode);
      assert.equal(s.progress, undefined);
      assert.equal(s.error, 'transport', mode);
      assert.equal(s.canSubmit(), false, mode);
      assert.equal(s.beginSelection(), 0, mode);
      const again = s.submit();
      await flush();
      assert.equal(f.rpc.length, 1, 'uncertain result must not be replayed');
      await again;
    }
    s.dispose();
    if (local) assert.equal(file.closes, 1);
  }
  const f = make(env);
  const req = await start(f);
  assert.equal(req.line('{"type":"outcome","outcome":{"ok":false,"error":{"reason":"busy","message":"private"}}}'), true);
  req.reply.resolve(ok);
  await req.task;
  assert.equal(f.s.error, 'busy');
  assert.equal(f.s.canSubmit(), true);
  assert.equal(f.posts.length, 1);
  const manual = await start(f);
  assert.equal(req.line(imported(1)), false);
  manual.reply.resolve(unavailable);
  await manual.task;
  assert.equal(f.posts.length, 2);
  f.s.dispose();
}

async function replay(source) {
  const env = runtime(source);
  await checkOversize(env, source.file);
  await checkSelections(env);
  await checkDirectories(env);
  await checkPreflight(env);
  await checkSuccess(env);
  await checkTransport(env);
}

export async function checkChatImportSession(root, selfTest) {
  const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  const protocol = file => read('connection/src/main/ets/protocol/' + file + '.ets');
  const desktop = file => read('entry/src/main/ets/desktop/Desktop' + file + '.ets');
  const source = {
    json: protocol('JsonValue'), cancel: protocol('Types').match(/export class RpcCancellation \{[\s\S]*?\n}/)?.[0],
    model: desktop('ChatImportModel'), client: desktop('AccountClient'), session: desktop('ChatImportSession'),
    file: protocol('DeepSeekChatImportFile')
  };
  assert.ok(source.cancel);
  await replay(source);
  if (!selfTest) return;
  for (const [from, to] of [
    ['!this.uncertain && ', ''], ['!this.progress && ', ''], ['this.releaseAccount?.();', ''],
    ['ticket === this.revision', 'true'], ['await file?.close();', ''],
    ['tooLarge = true;', 'tooLarge = false;'], ['old.path !== expectedPath || ', ''],
    ['release?.();', ''],
    ['row.path === old.path', 'true'], ['row.path === path', 'true'],
    ['new DesktopChatImportReader(target, this.pickedPath)', 'new DesktopChatImportReader(target)'],
    ['identity.revision === this.identity', 'true'], ['!file.finished', 'false'],
    ['cancel !== this.submission || ', ''], ['now - this.lastProgressAt < 80', 'false'],
    ['if (sent) { this.binding.data.refreshSessions()', 'if (false) { this.binding.data.refreshSessions()']
  ]) {
    assert.ok(source.session.includes(from), from);
    await assert.rejects(replay({ ...source, session: source.session.replace(from, to) }), assert.AssertionError, from);
  }
}
