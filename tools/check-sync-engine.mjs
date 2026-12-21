import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const engineSource = readFileSync(new URL('../platform/src/main/ets/sync/SyncEngine.ets', import.meta.url), 'utf8');
const taskSource = readFileSync(new URL('../platform/src/main/ets/sync/SyncTask.ets', import.meta.url), 'utf8');
const panelSource = readFileSync(new URL('../platform/src/main/ets/view/CloudSyncSettings.ets', import.meta.url), 'utf8');
/* R14-10：sync/* 文案已资源化到 platform HAR。这里按 base 资源真值解析 $r/t/tf，
   旧断言（已登录 / 工作区 / 已有同步任务在进行 / 同步任务已取消 …）继续对真实文案生效。 */
const baseStrings = JSON.parse(readFileSync(new URL('../platform/src/main/resources/base/element/string.json', import.meta.url), 'utf8')).string;
const baseMap = new Map(baseStrings.map((item) => [item.name, item.value]));
const resName = (ref) => String(ref && ref.id ? ref.id : ref).replace(/^app\.string\./, '');
const $r = (name) => ({ id: resName(name) });
const t = (ctx, ref, fallback) => baseMap.get(resName(ref)) ?? fallback ?? '';
const tf = (ctx, ref, args, fallback) => {
  let text = baseMap.get(resName(ref)) ?? fallback ?? '';
  for (let i = 0; i < (args || []).length; i++) {
    text = text.split('%' + (i + 1) + '$d').join(String(args[i])).split('%' + (i + 1) + '$s').join(String(args[i]));
  }
  return text;
};
const bindStringsContext = () => {};
const eraseTypes = (source) => stripTypeScriptTypes(source, { mode: 'strip' }).replace(/^export /gm, '');
const engineCode = eraseTypes(engineSource.replace(/^import[\s\S]*?;\r?\n/gm, ''));
const taskCode = eraseTypes(taskSource.replace(/^import[\s\S]*?;\r?\n/gm, ''));
const panelMethod = (name) => {
  const match = new RegExp(`^  (?:private )?(?:async )?${name}\\(`, 'm').exec(panelSource);
  assert.ok(match, `Missing native settings method: ${name}`);
  const end = panelSource.indexOf('\n  }', match.index);
  assert.ok(end > match.index);
  return panelSource.slice(match.index, end + 4);
};
const panelCode = eraseTypes(`class NativeSettingsHarness {
  loginBusy = false;
  autoLogin = false;
  refreshTimer = -1;
  notice = '';
  noticeSeq = 0;
  summary = '';
  pluginRestoreText = '';
  engineState = {};
  progress = null;
  trCache = new Map();
  trfCache = new Map();
  tr(id) { return t(undefined, id, ''); }
  trf(id, args) { return tf(undefined, id, args, ''); }
  setNotice(text, isError) { this.notice = text; this.noticeIsError = isError; this.noticeSeq += 1; }
  confirmSignIn() { this.confirmed = true; }
  ${['signIn', 'refresh', 'refreshState', 'aboutToAppear', 'aboutToDisappear', 'sameEngineState', 'sameProgress'].map(panelMethod).join('\n')}
}`);
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const drain = async () => {
  for (let i = 0; i < 30; i++) { await Promise.resolve(); }
};
const progress = (task) => ({
  task, stage: '', total: 2, succeeded: 2, failed: 0, skipped: 0,
  currentUnitId: '', note: '', preparedBytes: 8, finished: false
});
const saved = { account: 'account-a', label: 'Account A', enabled: true, pendingAction: 'pull' };

function fixture(seed = {}) {
  let cache = { ...seed };
  let disk = { ...seed };
  const env = {
    openFailures: 0, putFailures: 0, flushFailures: 0, opens: 0, silentCalls: 0,
    activeFlushes: 0, maxActiveFlushes: 0, holdFlush: false, flushes: [], timers: new Map(),
    signIn: () => Promise.resolve({ kind: 'ok', unionId: 'account-a' }),
    profile: () => Promise.resolve({ ok: true, label: 'Account A' }),
    openStore: async () => ({ ok: true, value: {}, error: '' }),
    enable: async () => ({ ok: true }),
    cloud: async () => ({ ok: true }),
    discover: async () => [],
    restorePlugins: async () => ({ ok: true, summary: 'Plugins restored', outcomes: [], needsRestart: false }),
    upload: async (ctx, plan, sink) => {
      const p = progress('upload');
      sink(p);
      return { ok: true, summary: 'Upload complete', cloudError: '', progress: p, results: [] };
    },
    import: async (ctx, root, candidates, mappings, sink) => {
      const p = progress('import');
      sink(p);
      return { ok: true, summary: 'Import complete', progress: p, outcomes: [], needsRestart: false };
    }
  };
  const store = {
    getSync: (key, fallback) => {
      if (env.unreadableKey === key) { throw new Error('read failed'); }
      return cache[key] ?? fallback;
    },
    putSync: (key, value) => {
      if (env.putFailures > 0) { env.putFailures--; throw new Error('write failed'); }
      cache[key] = value;
    },
    flush: () => {
      const snapshot = { ...cache };
      const job = deferred();
      env.activeFlushes++;
      env.maxActiveFlushes = Math.max(env.maxActiveFlushes, env.activeFlushes);
      env.flushes.push({ snapshot, resolve: job.resolve, reject: job.reject });
      if (!env.holdFlush) {
        queueMicrotask(() => {
          if (env.flushFailures > 0) { env.flushFailures--; job.reject(new Error('flush failed')); }
          else { job.resolve(); }
        });
      }
      return job.promise.then(() => { disk = snapshot; env.activeFlushes--; }, (error) => {
        env.activeFlushes--;
        throw error;
      });
    }
  };
  const sandbox = {
    $r, t, tf, bindStringsContext,
    maskUnionId: (id) => id.length > 0 ? '****test' : '',
    preferences: { getPreferencesSync: () => {
      env.opens++;
      if (env.openFailures > 0) { env.openFailures--; throw new Error('open failed'); }
      return store;
    } },
    silentSignIn: (ctx, interactive) => { env.silentCalls++; return env.signIn(ctx, interactive); },
    SilentSignInKind: { OK: 'ok', NOT_SIGNED_IN: 'not-signed-in', CANCELED: 'canceled' },
    initialProgress: (task) => ({ ...progress(task), total: 0, succeeded: 0, preparedBytes: 0 }),
    deviceInfo: { deviceType: 'tablet' },
    UnitOutcome: { PENDING: 'pending', OK: 'ok', SKIPPED: 'skipped', FAILED: 'failed', CONFLICT: 'conflict' },
    planWorkspaces: () => ({}),
    markSynced: async () => {},
    buildManifest: () => ({ sessionCount: 1, totalBytes: 8 }),
    mergePlans: () => ({}), planSessions: () => ({}), planAttachments: () => ({}), planSkills: () => ({}),
    runUpload: (...args) => env.upload(...args),
    openStore: (...args) => env.openStore(...args),
    enableCloudSync: (...args) => env.enable(...args),
    runCloudSync: (...args) => env.cloud(...args),
    discoverImportCandidates: (...args) => env.discover(...args),
    runImport: (...args) => env.import(...args),
    runPluginRestore: (...args) => env.restorePlugins(...args),
    statByKind: async () => ({ ok: true, value: [] }),
    relationalStore: { SyncMode: { SYNC_MODE_CLOUD_FIRST: 1 } },
    fileIo: {}, fs: { listFileSync: () => [], accessSync: () => false, readTextSync: () => '' },
    fetchAccountDisplayName: (...args) => env.profile(...args),
    getContext: () => ({}), px2vp: (value) => value,
    window: { getLastWindow: async () => ({ getWindowProperties: () => ({ windowRect: { height: 800 } }) }) },
    setInterval: (callback) => { const id = env.timers.size + 1; env.timers.set(id, callback); return id; },
    clearInterval: (id) => { env.timers.delete(id); }
  };
  const classes = runInNewContext(`${taskCode}\n${engineCode}\n${panelCode}\n({ SyncEngine, NativeSettingsHarness });`, sandbox);
  const engine = classes.SyncEngine;
  engine.attachSessionsRoot('/home/sessions');
  return { engine, env, disk: () => disk, panel: () => new classes.NativeSettingsHarness() };
}

test('Preferences reopen after failure even after login, retaining account and pending action', async () => {
  const f = fixture();
  f.env.openFailures = 1;
  f.engine.attachAccount({});
  f.engine.adoptLogin('account-a');
  f.engine.adoptAccountLabel('Account A');
  await f.engine.setEnabled(true);
  f.env.upload = async () => { throw new Error('offline'); };
  await f.engine.syncNow({});
  f.engine.attachAccount({});
  await drain();
  assert.equal(f.env.opens, 2);
  assert.deepEqual(f.disk(), { ...saved, pendingAction: 'upload' });
  assert.equal(f.env.silentCalls, 0);
});

test('Sign-out before Preferences opens persists clearing despite restore suppression', async () => {
  const f = fixture(saved);
  f.env.openFailures = 1;
  f.engine.attachAccount({});
  f.engine.signOut();
  f.engine.adoptAccountLabel('Late account label');
  f.engine.attachAccount({});
  await drain();
  assert.deepEqual(f.disk(), { account: '', label: '', enabled: false, pendingAction: '' });
  assert.equal(f.env.silentCalls, 0);
});

for (const failure of ['put', 'flush']) {
  test(`${failure} failure retains the latest state for a later attach retry`, async () => {
    const f = fixture();
    f.engine.attachAccount({});
    f.env[`${failure}Failures`] = 1;
    f.engine.adoptLogin('account-a');
    await drain();
    assert.equal(f.disk().account, undefined);
    f.engine.attachAccount({});
    await drain();
    assert.deepEqual(f.disk(), { account: 'account-a', label: '', enabled: false, pendingAction: '' });
    assert.equal(f.engine.restoreNote, '');
  });
}

test('A delayed flush cannot acknowledge or overwrite newer sign-out state', async () => {
  const f = fixture();
  f.engine.attachAccount({});
  f.env.holdFlush = true;
  f.engine.adoptLogin('account-a');
  f.engine.adoptAccountLabel('Account A');
  await f.engine.setEnabled(true);
  f.engine.signOut();
  assert.equal(f.env.flushes.length, 1);
  f.env.flushes[0].resolve();
  await drain();
  assert.equal(f.env.flushes.length, 2);
  f.env.flushes[1].resolve();
  await drain();
  assert.deepEqual(f.disk(), { account: '', label: '', enabled: false, pendingAction: '' });
  assert.equal(f.env.maxActiveFlushes, 1);
});

test('A failed in-flight flush immediately writes the newer sign-out', async () => {
  const f = fixture();
  f.engine.attachAccount({});
  f.env.holdFlush = true;
  f.engine.adoptLogin('account-a');
  f.engine.signOut();
  f.env.flushes[0].reject(new Error('flush failed'));
  await drain();
  assert.equal(f.env.flushes.length, 2);
  f.env.flushes[1].resolve();
  await drain();
  assert.deepEqual(f.disk(), { account: '', label: '', enabled: false, pendingAction: '' });
  assert.equal(f.engine.restoreNote, '');
  const restarted = fixture(f.disk());
  restarted.engine.attachAccount({});
  assert.equal(restarted.env.silentCalls, 0);
});

test('Successful silent restore preserves label, enabled state and pending action in the first save', async () => {
  const f = fixture(saved);
  let interactive;
  f.env.signIn = async (ctx, value) => { interactive = value; return { kind: 'ok', unionId: 'account-a' }; };
  f.engine.attachAccount({});
  await drain();
  assert.equal(interactive, false);
  assert.equal(f.engine.state().signedIn, true);
  assert.equal(f.engine.state().enabled, true);
  assert.equal(f.engine.state().accountLabel, saved.label);
  assert.equal(f.engine.retryAction, 'pull');
  assert.equal(f.engine.currentProgress().finished, true);
  assert.equal(f.engine.currentProgress().stage, 'failed');
  assert.deepEqual(f.env.flushes[0].snapshot, saved);
  assert.deepEqual(f.disk(), saved);
});

test('Restore refuses a different system account without changing persisted settings', async () => {
  const f = fixture(saved);
  f.env.signIn = async () => ({ kind: 'ok', unionId: 'account-b' });
  f.engine.attachAccount({});
  await drain();
  assert.equal(f.engine.state().signedIn, false);
  assert.equal(f.engine.authExpired, true);
  assert.deepEqual(f.disk(), saved);
});

for (const change of ['signOut', 'switchAccount']) {
  test(`Late restore cannot undo ${change}`, async () => {
    const f = fixture(saved);
    const login = deferred();
    f.env.signIn = () => login.promise;
    f.engine.attachAccount({});
    if (change === 'signOut') { f.engine.signOut(); }
    else { f.engine.adoptLogin('account-b'); }
    login.resolve({ kind: 'ok', unionId: 'account-a' });
    await drain();
    assert.equal(f.engine.state().signedIn, change === 'switchAccount');
    assert.equal(f.disk().account, change === 'signOut' ? '' : 'account-b');
    assert.equal(f.disk().label, '');
  });
}

const failures = [
  ['upload exception', 'upload', (f) => { f.env.upload = async () => { throw new Error('upload failed'); }; }],
  ['upload report', 'upload', (f) => { f.env.upload = async () => ({ ok: false, summary: 'Cloud failed', cloudError: 'offline' }); }],
  ['store open', 'pull', (f) => { f.env.openStore = async () => ({ ok: false, value: null, error: 'Store failed' }); }],
  ['enable cloud', 'pull', (f) => { f.env.enable = async () => ({ ok: false, error: 'Enable failed' }); }],
  ['pull cloud', 'pull', (f) => { f.env.cloud = async () => ({ ok: false, error: 'Cloud failed' }); }],
  ['discovery', 'pull', (f) => { f.env.discover = async () => { throw new Error('Discovery failed'); }; }],
  ['import exception', 'pull', (f) => { f.env.import = async () => { throw new Error('Import failed'); }; }],
  ['import report', 'pull', (f) => { f.env.import = async () => ({ ok: false, summary: 'Import partially failed', outcomes: [], needsRestart: false }); }]
];
for (const [name, action, configure] of failures) {
  test(`${name} converges progress, result and persisted retry action`, async () => {
    const f = fixture();
    f.engine.attachAccount({});
    f.engine.adoptLogin('account-a');
    await f.engine.setEnabled(true);
    await drain();
    configure(f);
    const result = action === 'upload' ? await f.engine.syncNow({}) : await f.engine.pullAndImport({});
    await drain();
    assert.ok(result.length > 0);
    assert.equal(f.engine.retryAction, action);
    assert.equal(f.disk().pendingAction, action);
    assert.equal(f.engine.currentProgress().stage, 'failed');
    assert.equal(f.engine.currentProgress().finished, true);
    assert.equal(f.engine.currentProgress().note, result);
    assert.equal(f.engine.state().lastSyncText, result);
    assert.equal(f.engine.isRunning(), false);
  });
}

for (const action of ['upload', 'pull']) {
  test(`${action} success clears persisted retry state and finishes progress`, async () => {
    const f = fixture();
    f.engine.attachAccount({});
    f.engine.adoptLogin('account-a');
    await f.engine.setEnabled(true);
    const result = action === 'upload' ? await f.engine.syncNow({}) : await f.engine.pullAndImport({});
    await drain();
    assert.equal(result, '');
    assert.equal(f.engine.retryAction, '');
    assert.equal(f.disk().pendingAction, '');
    assert.equal(f.engine.currentProgress().stage, 'done');
    assert.equal(f.engine.currentProgress().finished, true);
    assert.equal(f.engine.currentProgress().note, f.engine.state().lastSyncText);
    assert.equal(f.engine.isRunning(), false);
  });
}

for (const change of ['unchanged', 'signOut', 'switchAccount']) {
  test(`Native label completion respects ${change}`, async () => {
    const f = fixture();
    const profile = deferred();
    f.env.profile = () => profile.promise;
    const panel = f.panel();
    await panel.signIn();
    if (change === 'signOut') { f.engine.signOut(); }
    else if (change === 'switchAccount') { f.engine.adoptLogin('account-b'); }
    profile.resolve({ ok: true, label: 'Original label' });
    await drain();
    assert.equal(f.engine.state().accountLabel, change === 'unchanged' ? 'Original label' : '已登录');
  });
}

test('Interactive same-account login wins over background restore and keeps settings', async () => {
  const f = fixture(saved);
  const stale = deferred();
  f.env.signIn = () => stale.promise;
  f.engine.attachAccount({});
  f.env.signIn = async () => ({ kind: 'ok', unionId: saved.account });
  await f.panel().signIn();
  stale.resolve({ kind: 'ok', unionId: 'other' });
  await drain();
  assert.deepEqual(f.disk(), saved);
  assert.equal(f.engine.authExpired, false);
});

for (const form of ['entry', 'phone', 'tablet', 'panel']) {
  test(`${form} drops login result after sign-out`, async () => {
    const f = fixture();
    const late = deferred();
    f.env.signIn = () => late.promise;
    if (form === 'panel') { f.panel().signIn(); }
    else {
      const src = readFileSync(new URL(`../${form}/src/main/ets/pages/WebApp.ets`, import.meta.url), 'utf8');
      const method = src.match(/^  private runSilentLogin\(\)[\s\S]*?^  }/m)[0];
      runInNewContext(eraseTypes(`class Shell { ${method} }\nnew Shell().runSilentLogin()`), {
        SyncEngine: f.engine, getContext: () => ({}), silentSignIn: f.env.signIn,
        SilentSignInKind: { OK: 'ok' }
      });
    }
    f.engine.signOut();
    late.resolve({ kind: 'ok', unionId: saved.account });
    await drain();
    assert.equal(f.engine.state().signedIn, false);
  });
}

test('Unreadable account settings leave the disk snapshot available for a later login', async () => {
  const f = fixture(saved);
  f.env.unreadableKey = 'label';
  f.engine.attachAccount({});
  const panel = f.panel();
  await panel.signIn();
  assert.equal(panel.noticeIsError, true);
  assert.equal(f.engine.state().signedIn, false);
  assert.deepEqual(f.disk(), saved);
  f.env.unreadableKey = undefined;
  await panel.signIn();
  await drain();
  assert.equal(f.engine.state().signedIn, true);
  assert.deepEqual(f.disk(), saved);
});

for (const outcome of ['success', 'failure', 'exception']) {
  test(`Plugin restore ${outcome} converges its progress and result`, async () => {
    const f = fixture();
    f.engine.adoptLogin('account-a');
    if (outcome === 'failure') {
      f.env.restorePlugins = async () => ({ ok: false, summary: 'Plugin install failed', outcomes: [], needsRestart: false });
    } else if (outcome === 'exception') {
      f.env.restorePlugins = async () => { throw new Error('Plugin install failed'); };
    }
    const result = await f.engine.restorePlugins({}, [{ name: 'test-plugin', spec: '1.0.0' }]);
    assert.equal(result.ok, outcome === 'success');
    assert.equal(f.engine.currentProgress().stage, outcome === 'success' ? 'done' : 'failed');
    assert.equal(f.engine.currentProgress().finished, true);
    assert.equal(f.engine.currentProgress().note, result.summary);
    assert.equal(f.engine.state().lastSyncText, result.summary);
    assert.equal(f.engine.isRunning(), false);
  });
}

test('Native settings observe restore completion and release their refresh timer', async () => {
  const f = fixture(saved);
  const login = deferred();
  f.env.signIn = () => login.promise;
  const panel = f.panel();
  panel.aboutToAppear();
  assert.equal(panel.engineState.signedIn, false);
  assert.equal(f.env.timers.size, 1);
  login.resolve({ kind: 'ok', unionId: 'account-a' });
  await drain();
  for (const callback of f.env.timers.values()) { callback(); }
  assert.equal(panel.engineState.signedIn, true);
  assert.equal(panel.engineState.enabled, true);
  assert.equal(panel.engineState.accountLabel, saved.label);
  assert.equal(panel.restoreNote, '');
  panel.aboutToDisappear();
  assert.equal(f.env.timers.size, 0);
});
