#!/usr/bin/env node
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const appRequire = createRequire(new URL('../hostcore/app/dshm-installer.js', import.meta.url));
const root = fs.mkdtempSync(join(tmpdir(), 'review-production-'));
const read = p => fs.readFileSync(p, 'utf8');
/* R14-10：sync/* 文案已资源化到 platform HAR；按 base 资源真值解析 $r/t/tf。 */
const baseStrings = JSON.parse(read('platform/src/main/resources/base/element/string.json')).string;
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
const resDeps = { $r, t, tf };

function stripTypesCompat(code, mode) {
  if (mode !== 'transform') return stripTypeScriptTypes(code, { mode: 'strip' });
  /* Node 26 的 stripTypeScriptTypes 只接受 'strip'；这里把简单 enum 降级成 const 对象后再剥类型 */
  const withoutEnums = code.replace(/(?:export )?enum (\w+)\s*\{([\s\S]*?)\n\}/g, (m, name, body) => {
    const entries = body.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().replace(/,$/, ''))
      .filter(Boolean).map((l) => {
        const mm = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(l);
        return mm ? `${mm[1]}: ${mm[2]}` : null;
      }).filter(Boolean);
    return `const ${name} = { ${entries.join(', ')} };`;
  });
  return stripTypeScriptTypes(withoutEnums, { mode: 'strip' });
}
function ets(text, result, deps, mode = 'strip') {
  const code = text.replace(/^import[\s\S]*?from '[^']+';\n/gm, '')
    .replace(/^export \{[^\n]+\} from '[^']+';\n/gm, '').replaceAll('export ', '');
  return vm.runInNewContext(stripTypesCompat(code, mode) + '\n' + result, { ...deps });
}
try {
  const installer = read('hostcore/app/dshm-installer.js');
  const context = { require: appRequire,
    module: { exports: {} }, exports: {}, __dirname: process.cwd() + '/hostcore/app', process, console, Buffer, URL, setTimeout, clearTimeout };
  vm.runInNewContext(installer + '\nmodule.exports.dependencyValueFor = dependencyValueFor; module.exports.parseNpm = parseNpm; module.exports.parseGitHub = parseGitHub;', context);
  const api = context.module.exports;
  const manifest = ets(read('platform/src/main/ets/sync/PluginManifest.ets'), '({parsePluginManifest,toInstallPayload})', { ...resDeps });
  const restoreText = read('platform/src/main/ets/sync/PluginRestore.ets');
  const restoreStart = restoreText.indexOf('export function restoreInstallSpec(');
  const restore = ets(restoreText.slice(restoreStart, restoreText.indexOf('\n/**', restoreStart)), 'restoreInstallSpec', {});
  const cases = [
    ['demo', 'demo@^1.2.3', false], ['@scope/demo', '@scope/demo@next', false],
    ['alias', 'alias@npm:@scope/real@^1.2.3', false], ['alias', 'alias@npm:@scope/real@^1.2.3', true],
    ['demo', 'owner/repo#commit', false], ['demo', 'github.com/owner/repo', false],
    ['demo', 'github:owner/repo#commit&path:/plugin', false]
  ];
  for (const [name, spec, exact] of cases) {
    const saved = api.dependencyValueFor({ name, spec, version: '1.2.3', exact });
    const parsed = manifest.parsePluginManifest(JSON.stringify({ dependencies: { [name]: saved }, dsh: { profile: { bundles: [name] } } }));
    const wire = JSON.parse(manifest.toInstallPayload(parsed));
    const request = restore(wire.plugins[0]);
    if (api.parseGitHub(spec)) assert.equal(request, spec);
    else {
      const npm = api.parseNpm(request);
      assert.equal(npm.aliasName || npm.name, name);
      if (name === 'alias') { assert.equal(npm.name, '@scope/real'); assert.equal(npm.range, exact ? '1.2.3' : '^1.2.3'); }
    }
  }
  console.log('R4 producer→manifest→payload→restore→real parser 7/7 PASS');

  const taskText = read('platform/src/main/ets/sync/SyncTask.ets');
  const Task = ets(taskText, 'SyncTask', { ...resDeps });
  const uploadText = read('platform/src/main/ets/sync/UploadRunner.ets');
  async function cancelUpload(text, rejectHash) {
    const task = new Task();
    let sinkAfter = 0, stageCount = 0, hashCount = 0, nativePushes = 0, enableCalls = 0;
    const run = ets(text, 'runUpload', {
      ...resDeps,
      SyncTask: Task, fs: {
        accessSync: () => false, mkdirSync: () => {}, openSync: () => ({ fd: 1 }), writeSync: () => {}, closeSync: () => {},
        unlinkSync: () => {}, OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4 }
      },
      relationalStore: { SyncMode: { SYNC_MODE_CLOUD_FIRST: 1, SYNC_MODE_NATIVE_FIRST: 2 } },
      initialProgress: () => ({ succeeded: 0, failed: 0, skipped: 0, preparedBytes: 0 }),
      UploadStage: {}, UnitOutcome: { OK: 'ok', SKIPPED: 'skipped', FAILED: 'failed', CONFLICT: 'conflict' },
      UNIT_METADATA_SCHEMA: 2, UnitKind: { SESSION: 'session' },
      ReconcileAction: { ADD: 'add', UPDATE: 'update', SKIP: 'skip', DELETE: 'delete', CONFLICT: 'conflict', PULL_NEWER: 'pull_newer' },
      reconcileUnit: () => 'add',
      encodeMetadata: () => '', deviceIdNow: () => 'test-device',
      openStore: async () => ({ ok: true, value: {} }),
      enableCloudSync: async () => { enableCalls++; return { ok: true }; },
      runCloudSync: async (store, mode) => { if (mode === 2) nativePushes++; return { ok: true, error: '' }; },
      loadUnitSnapshot: async () => ({ ok: true, value: [] }),
      loadLedger: async () => ({ ok: true, value: new Map() }),
      sha256OfFile: async () => {
        if (++hashCount === 4) { task.cancel(); if (rejectHash) throw new Error('HASH_FAILED'); }
        return 'a'.repeat(64);
      },
      stageAsset: () => ({ ok: true, value: { path: '/owned/' + (++stageCount), size: '3' } }),
      discardUnregisteredAsset() {},
      insertUnit: async () => ({ ok: true, error: '' }),
      updateUnit: async () => ({ ok: true, error: '' }),
      deleteUnits: async () => ({ ok: true, value: 0 }),
      markSynced: async () => {},
      gcSyncAssets: () => {},
      statByKind: async () => ({ ok: true, value: [] })
    });
    const plan = { plans: [
      { unitId: '1', kind: 'session', workspaceId: 'w', sessionId: 's1', version: 4, sourcePath: '/1', assetName: 'a', displayName: 'u1', bytes: 3, updatedAt: 1, deviceForm: '', sourceCwd: '', role: '', inlineContent: '' },
      { unitId: '2', kind: 'session', workspaceId: 'w', sessionId: 's2', version: 4, sourcePath: '/2', assetName: 'a', displayName: 'u2', bytes: 3, updatedAt: 1, deviceForm: '', sourceCwd: '', role: '', inlineContent: '' }
    ] };
    await assert.rejects(() => run({ cacheDir: '/tmp/none', distributedFilesDir: '/assets' }, plan,
      () => { if (!task.isCurrent()) sinkAfter++; }, task));
    assert.equal(enableCalls, 1);
    assert.equal(nativePushes, 0);
    assert.equal(sinkAfter, 0);
  }
  await cancelUpload(uploadText, false); await cancelUpload(uploadText, true);
  console.log('R5 actual runner last hash resolve/reject cancellation, prior success, zero late sink/cloud 2/2 PASS');

  const keepText = read('platform/src/main/ets/notify/KeepAlive.ets');
  const className = /export class (\w+)/.exec(keepText)[1];
  async function lateAcquire(text) {
    let resolveStart;
    let stops = 0;
    const Keep = ets(text, className, {
      backgroundTaskManager: { BackgroundMode: { DATA_TRANSFER: 1, TASK_KEEPING: 9 },
        startBackgroundRunning: () => new Promise(r => { resolveStart = r; }),
        stopBackgroundRunning: async () => { stops++; } },
      wantAgent: { getWantAgent: async () => ({}), OperationType: {} },
      hilog: { info() {}, warn() {} }, setTimeout, clearTimeout, console
    });
    const keep = new Keep();
    keep.context = { abilityInfo: { bundleName: 'test', name: 'Main' } };
    keep.writeDiag = () => {};
    const job = keep.acquire();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(typeof resolveStart, 'function');
    const releasing = keep.forceRelease();
    resolveStart();
    await releasing;
    assert.equal(await job, false);
    assert.equal(keep.facts().refs, 0);
    assert.equal(keep.facts().active, false);
    assert.equal(stops, 1);
  }
  await lateAcquire(keepText);
  console.log('R6 complete production KeepAlive acquire→forceRelease→system late-success stop PASS');
  {
    const starts = [];
    let stops = 0;
    const Keep = ets(keepText, className, {
      backgroundTaskManager: { BackgroundMode: { DATA_TRANSFER: 1 },
        startBackgroundRunning: () => new Promise(resolve => starts.push(resolve)),
        stopBackgroundRunning: async () => { stops++; } },
      wantAgent: { getWantAgent: async () => ({}), OperationType: {} },
      hilog: { info() {}, warn() {} }, setTimeout, clearTimeout, console
    });
    const keep = new Keep(); keep.context = { abilityInfo: { bundleName: 't', name: 'M' } }; keep.writeDiag = () => {};
    const a = keep.acquire(); await new Promise(r => setImmediate(r));
    const release = keep.forceRelease(); const b = keep.acquire();
    await new Promise(r => setImmediate(r)); assert.equal(starts.length, 1);
    starts[0](); await a; await release; await new Promise(r => setImmediate(r));
    assert.equal(starts.length, 2); starts[1](); assert.equal(await b, true);
    assert.equal(keep.facts().active, true); assert.equal(keep.facts().refs, 1); assert.equal(stops, 1);
    console.log('N6 A→forceRelease→B cannot start until stale A stop settles; B remains active PASS');
  }
  async function releasePending(text) {
    let resolveStop;
    let starts = 0;
    const Keep = ets(text, className, {
      backgroundTaskManager: { BackgroundMode: { DATA_TRANSFER: 1 },
        startBackgroundRunning: async () => { starts++; },
        stopBackgroundRunning: () => new Promise(resolve => { resolveStop = resolve; }) },
      wantAgent: { getWantAgent: async () => ({}), OperationType: {} },
      hilog: { info() {}, warn() {} }, setTimeout, clearTimeout, console
    });
    const keep = new Keep(); keep.context = { abilityInfo: { bundleName: 't', name: 'M' } }; keep.writeDiag = () => {};
    assert.equal(await keep.acquire(), true);
    const releasing = keep.release(); await new Promise(resolve => setImmediate(resolve));
    let returned = false;
    const b = keep.acquire().then(value => { returned = true; return value; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(returned, false, 'cannot grant reference while previous stop is pending');
    resolveStop(); await releasing;
    assert.equal(await b, true);
    assert.equal(starts, 2);
    assert.equal(keep.facts().refs, 1); assert.equal(keep.facts().active, true);
  }
  await releasePending(keepText);
  console.log('N6 existing lease→release pending stop→acquire B waits and reacquires: refs1/active true PASS');
  const storeText = read('platform/src/main/ets/sync/SyncStore.ets');
  const assetRoot = root + '/assets'; fs.mkdirSync(assetRoot);
  const input = root + '/input'; fs.writeFileSync(input, 'SAME');
  const io = {
    OpenMode: {}, accessSync: fs.existsSync, mkdirSync: p => fs.mkdirSync(p, { recursive: true }),
    listFileSync: p => fs.readdirSync(p), statSync: p => fs.statSync(p),
    mkdtempSync: p => fs.mkdtempSync(p.replace('XXXXXX', '')), copyFileSync: fs.copyFileSync,
    unlinkSync: fs.unlinkSync, rmdirSync: fs.rmdirSync, renameSync: fs.renameSync
  };
  const contract = ets(read('platform/src/main/ets/sync/SyncContract.ets'),
    '({SYNC_CONTAINER,SYNC_DB_NAME,SYNC_TABLE_NAME,SYNC_CLOUD_OBJECT_TYPE,SYNC_COLUMNS,syncMigrationColumns,syncTableDdl,contractProblems,contractText})', {}, 'transform');
  const assetDeps = {
    ...resDeps,
    SYNC_TABLE_NAME: 'sync_units', SYNC_DB_NAME: 'DSHM.db',
    SYNC_CONTAINER: 'DSHM', SYNC_CLOUD_OBJECT_TYPE: 'dshmsyncunits',
    SYNC_COLUMNS: [], SYNC_COLUMN_COUNT: 12,
    contractProblems: () => [], contractText: () => '',
    fileUri: { getUriFromPath: p => require('node:url').pathToFileURL(p).href },
    fs: io, SyncTask: Task, relationalStore: { AssetStatus: {}, ConflictResolution: {} },
    ...contract,
    sha256OfFile: async p => require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex')
  };
  const assets = ets(storeText, '({stageAsset,discardUnregisteredAsset,insertUnit,reusableAsset})', assetDeps);
  const ctx = { distributedFilesDir: assetRoot };
  const first = assets.stageAsset(ctx, input, 'skill/global/unit'); assert(first.ok);
  assets.discardUnregisteredAsset(first.value); assert.equal(fs.existsSync(first.value.path), false);
  const second = assets.stageAsset(ctx, input, 'skill/global/unit'); assert(second.ok);
  let syncRow;
  let ledgerRow;
  const rowFor = (sql) => sql.includes('sync_local_assets') ? ledgerRow : syncRow;
  const resultFor = (row) => ({
    goToFirstRow: async () => row !== undefined,
    isColumnNull: () => false,
    getColumnIndex: p => p,
    getString: p => row[p],
    getAsset: p => row[p],
    close: async () => {}
  });
  await assets.insertUnit({ insert: async (table, row) => {
    if (table === 'sync_units') syncRow = row;
    else ledgerRow = row;
  } }, { unitId: 'unit', sha256: require('node:crypto').createHash('sha256').update('SAME').digest('hex') }, second.value, new Task());
  assets.discardUnregisteredAsset(second.value); assert(fs.existsSync(second.value.path));
  const reusable = await assets.reusableAsset({ querySql: async (sql) => resultFor(rowFor(sql)) },
    'unit', syncRow.sha256, new Task());
  assert.equal(reusable.path, second.value.path);
  const binary = Buffer.from([0, 255, 13, 10, 128]);
  fs.writeFileSync(input, binary);
  const staged = assets.stageAsset(ctx, input, 'attachment.bin');
  assert.equal(staged.ok, true);
  assert.deepEqual(fs.readFileSync(staged.value.path), binary);
  assert.equal(staged.value.size, String(binary.length));
  assert.equal(require('node:path').resolve(require('node:url').fileURLToPath(staged.value.uri)), require('node:path').resolve(staged.value.path));
  assets.discardUnregisteredAsset(staged.value);
  const big = root + '/large'; fs.truncateSync(input, 513 * 1024 * 1024);
  const refused = assets.stageAsset(ctx, input, 'large'); assert.equal(refused.ok, false);
  assert.match(refused.error, /512 MiB/);
  assert(fs.existsSync(second.value.path));
  console.log('R8 actual store unregistered cleanup/registered retention/verified reuse/budget refusal PASS (4)');
  if (process.argv.includes('--self-test')) {
    await assert.rejects(() => releasePending(keepText.replace('this.active && this.pendingStops === 0', 'this.active')));
    console.log('N6 pending-stop active-fastpath regression mutation rejected 1/1');
    await assert.rejects(() => lateAcquire(keepText.replaceAll('this.releaseGeneration++;', '/* generation removed */')));
    await assert.rejects(() => cancelUpload(uploadText.replace("stagedSha = await sha256OfFile(assetRes.value.path);\n      task.check();", "stagedSha = await sha256OfFile(assetRes.value.path);"), false));
    console.log('R5/R6 actual production mutations rejected 2/2');
    const badBudget = ets(storeText.replace('retainedAssetBytes(dir) + sourceBytes > ASSET_BUDGET_BYTES', 'false')
      .replace('retainedAssetBytes(dir) > ASSET_BUDGET_BYTES', 'false'), 'stageAsset', {
      ...assetDeps, fs: { ...io, copyFileSync: () => { throw new Error('MUTANT_REACHED_COPY'); } }
    });
    assert.match(badBudget(ctx, input, 'large').error, /MUTANT_REACHED_COPY/);
    const safeBudget = ets(storeText, 'stageAsset', { ...assetDeps,
      fs: { ...io, copyFileSync: () => { throw new Error('MUTANT_REACHED_COPY'); } } });
    assert.match(safeBudget(ctx, input, 'large').error, /512 MiB/);
    const badReuse = ets(storeText.replace('digest === sha && fs.statSync(asset.path).size === Number(asset.size)', 'true'), 'reusableAsset', assetDeps);
    fs.writeFileSync(second.value.path, 'EDIT');
    const rows = { querySql: async () => ({
      goToFirstRow: async () => true, isColumnNull: () => false, getColumnIndex: p => p,
      getString: p => ledgerRow[p], getAsset: () => registered.payload, close: async () => {} }) };
    assert.equal(await assets.reusableAsset(rows, 'unit', registered.sha256, new Task()), undefined);
    assert.notEqual(await badReuse(rows, 'unit', registered.sha256, new Task()), undefined);
    console.log('R8 removed-budget/unchecked-reuse mutation contrasts 2/2 PASS');
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
