#!/usr/bin/env node
/**
 * 离线回放门禁：settings/describe 并发快照顺序与每命名空间 revision。
 *
 * 回放的是真实方法（从候选源码切出，不走网络/UI）：
 *   - appstate/.../SettingsWriteQueue.ets 的 SettingsWriteLanes / SettingsDescribeOrder；
 *   - SessionHub 的 writeSettingPath / executeSettingPathWrite / refreshSettings /
 *     applySettingsDescribe / refreshCredentials / noteSettingWriteRevision。
 *
 * 覆盖：
 *   1. 两个不同 namespace lane 写完，各触发 describe；新快照先到，旧快照后到，
 *      旧命名空间 revision 不得回滚新值；
 *   2. 同一 namespace 写成功但回读失败：Host 回包 revision 立即成为下一次写
 *      的 expectedRevision，不能退回旧版本；
 *   3. 写后又有在飞旧 describe：旧快照的旧 revision 不得把写结果冲掉；
 *   4. 更晚快照缺失命名空间/关闭 writable：目录与权限按新快照收敛；迟到旧快照
 *      不能复活已删除命名空间，也不能把 writable 改回去；
 *   5. 旧/新 credential refs 逆序完成：旧快照不能回滚 refs；credentials/describe
 *      的配置状态也按本地发起顺序裁决；
 *   6. Host/账号换代：旧令牌即使回 ok 也不应用，新令牌正常应用；
 *   7. 同一 namespace 的真实队列仍串行，不同 namespace 可并行。
 *
 * 运行：
 *   node tools/check-settings-snapshot-order.mjs
 *   node tools/check-settings-snapshot-order.mjs --self-test
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUEUE_FILE = path.join(ROOT, 'appstate/src/main/ets/store/SettingsWriteQueue.ets');
const HUB_FILE = path.join(ROOT, 'appstate/src/main/ets/store/SessionHub.ets');

const OUTCOME = { OK: 'ok', CONFLICT: 'conflict', REJECTED: 'rejected', FAILED: 'failed' };

function stripImports(source) {
  return source.replace(/^import\s[^;]*;\r?\n/gm, '');
}

function strip(source) {
  return stripTypeScriptTypes(stripImports(source).replace(/^export /gm, ''));
}

function slice(source, start, end) {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `源码缺少片段起点：${start}`);
  const stop = source.indexOf(end, at + start.length);
  assert.ok(stop > at, `源码缺少片段终点：${end}`);
  return source.slice(at, stop);
}

function asFunction(text) {
  return text.replace(/^\s*private async /, 'async function ')
    .replace(/^\s*private /, 'function ')
    .replace(/^\s*async refreshSettings\(/, 'async function refreshSettings(')
    .replace(/^\s*async refreshCredentials\(/, 'async function refreshCredentials(')
    .replace(/^\s*async writeSettingPath\(/, 'async function writeSettingPath(')
    .replace(/^\s*readSettingsDescription\(/, 'function readSettingsDescription(');
}

function buildQueueModule() {
  const source = fs.readFileSync(QUEUE_FILE, 'utf8');
  const code = strip(source);
  assert.match(code, /class SettingsWriteLanes/);
  assert.match(code, /class SettingsDescribeOrder/);
  return new Function('SettingsWriteOutcome',
    `${code}\nreturn { SettingsWriteLanes, SettingsDescribeOrder };`)(OUTCOME);
}

const SNAPSHOT_METHODS = [
  ['writeSettingPath',
    '  async writeSettingPath(ns: string, path: string[], value: Object): Promise<SettingsWriteResult> {',
    '  hasAuthenticatedTarget(address: string): boolean {'],
  ['executeSettingPathWrite',
    '  private async executeSettingPathWrite(ns: string, path: string[], value: Object,',
    '  /**\n   * 删除一个设置命名空间里的路径取值'],
  ['refreshSettings',
    '  async refreshSettings(): Promise<boolean> {',
    '  /**\n   * 写入一份凭据'],
  ['applySettingsDescribe',
    '  private applySettingsDescribe(snapshot: SettingsDescribeToken, value: Object | undefined): boolean {',
    '  /**\n   * 从同一次 `settings/describe`'],
  ['noteSettingWriteRevision',
    '  private noteSettingWriteRevision(ns: string, revision: number | undefined): void {',
    '  private settingFenceMatches'],
  ['settingWriteFence',
    '  private settingWriteFence(): SettingsWriteFence {',
    '  private beginCredentialRead'],
  ['settingFenceMatches',
    '  private settingFenceMatches(fence: SettingsWriteFence): boolean {',
    '  private settingWriteStaleHost'],
  ['settingWriteStaleHost',
    '  private settingWriteStaleHost(): SettingsWriteResult {',
    '  /**\n   * 队列真正执行的一条写入'],
  ['namespaceState',
    '  private namespaceState(ns: string): SettingsNamespaceState | undefined {',
    '  /** 从冲突错误'],
  ['conflictActualRevision',
    '  private conflictActualRevision(failure: RemoteFailure | undefined): number {',
    '  /**\n   * 把一次 `settings/describe`'],
  ['readSettingsDescription',
    '  readSettingsDescription(): Promise<RpcResult> {',
    '  /**\n   * 重新拉一次 `settings/describe`'],
  ['beginCredentialRead',
    '  private beginCredentialRead(): number {',
    '  private credentialReadApplies'],
  ['credentialReadApplies',
    '  private credentialReadApplies(sequence: number, fence: SettingsWriteFence): boolean {',
    '  /**\n   * 记录写成功回包里的 revision'],
  ['refreshCredentials',
    '  async refreshCredentials(): Promise<void> {',
    '  readCredentialDescription'],
  ['refNames',
    '  private refNames(refs: CredentialRefInfo[]): string[] {',
    '  /**\n   * 设置建会话用的默认工作区']
];

function readField(source, key) {
  if (source === null || typeof source !== 'object') { return undefined; }
  return source[key];
}

function fakeGetBoolean(source, key) {
  return readField(source, key) === true;
}

function fakeGetNumber(source, key) {
  const value = readField(source, key);
  return typeof value === 'number' ? value : undefined;
}

function fakeFriendlyFailure(code) {
  return `failure:${code}`;
}

function fakeSettingsEntries(value) {
  const out = [];
  const namespaces = readField(value, 'namespaces') ?? [];
  const writable = fakeGetBoolean(value, 'writable');
  for (const ns of namespaces) {
    const name = readField(ns, 'ns') ?? '';
    const text = readField(readField(ns, 'value'), 'text') ?? '';
    out.push({
      group: { title: name, items: [{ key: `${name}.text`, textValue: text }] },
      state: { ns: name, revision: fakeGetNumber(ns, 'revision') ?? 0, writable,
        applies: readField(ns, 'applies') ?? 'live' }
    });
  }
  return out;
}

function fakeCredentialRefs(value) {
  const refs = [];
  for (const ns of readField(value, 'namespaces') ?? []) {
    for (const secret of readField(ns, 'secrets') ?? []) {
      const parts = readField(secret, 'path') ?? [];
      const ref = parts.join('.');
      if (ref.length > 0 && !refs.some((candidate) => candidate.ref === ref)) {
        refs.push({ ref, namespace: readField(ns, 'ns') ?? '', providerId: '' });
      }
    }
  }
  return refs;
}

function fakeCredentials(value, refs) {
  const out = [];
  for (const ref of refs) {
    const row = readField(value, ref.ref);
    out.push({ ref: ref.ref, namespace: ref.namespace, providerId: ref.providerId,
      configured: row === undefined ? false : readField(row, 'configured') === true,
      writable: row === undefined ? true : readField(row, 'writable') !== false,
      source: row === undefined ? '' : (readField(row, 'source') ?? ''),
      interactive: false
    });
  }
  return out;
}

function controlledRpc() {
  const calls = [];
  return {
    calls,
    call(endpoint, args) {
      return new Promise((resolve) => {
        calls.push({ endpoint, args, resolve });
      });
    },
    last(endpoint) {
      for (let i = calls.length - 1; i >= 0; i--) {
        if (calls[i].endpoint === endpoint) { return calls[i]; }
      }
      return undefined;
    },
    byEndpoint(endpoint) {
      return calls.filter((call) => call.endpoint === endpoint);
    }
  };
}

function makeSnapshotHub(api, SessionHubDeps, rpc) {
  const hub = {
    hostEpoch: 1,
    authority: 'host-a',
    unaryReady: true,
    namespaceStates: [],
    settingsGroups: [],
    credentialRefs: [],
    credentials: [],
    credentialReadClock: 0,
    credentialAppliedClock: -1,
    describeWritable: false,
    piAiViews: [],
    lastNamespaces: [],
    settingsDescribes: new SessionHubDeps.SettingsDescribeOrder(),
    settingWrites: undefined,
    conn: { call: (endpoint, args) => rpc.call(endpoint, args) },
    record() {},
    notify() {},
    applyPiAiDescribe(value) {
      const namespaces = readField(value, 'namespaces') ?? [];
      this.lastNamespaces = namespaces.map((ns) => ({
        ns: readField(ns, 'ns'),
        revision: readField(ns, 'revision'),
        autoGenerate: readField(ns, 'autoGenerate'),
        text: readField(readField(ns, 'value'), 'text'),
        baseText: readField(readField(ns, 'base'), 'text')
      }));
      const pi = namespaces.find((ns) => readField(ns, 'ns') === 'llm-pi-ai');
      this.piAiViews = pi === undefined ? [] : [{ id: readField(readField(pi, 'value'), 'text') }];
    }
  };
  for (const [name] of SNAPSHOT_METHODS) {
    hub[name] = api[name];
  }
  hub.settingWrites = new SessionHubDeps.SettingsWriteLanes(
    (ns, pathValue, value, fence) => hub.executeSettingPathWrite(ns, pathValue, value, fence),
    () => hub.settingWriteFence());
  hub.writePath = function (ns, pathValue, value) {
    return hub.writeSettingPath.call(hub, ns, pathValue, value);
  };
  hub.refresh = function () { return hub.refreshSettings.call(hub); };
  hub.refreshCred = function () { return hub.refreshCredentials.call(hub); };
  return hub;
}

function buildApi(hubSource) {
  let code = '';
  for (const [name, start, end] of SNAPSHOT_METHODS) {
    const snippet = slice(hubSource, start, end);
    code += `${asFunction(snippet)}\n\n`;
  }
  const body = stripTypeScriptTypes(code);
  const names = SNAPSHOT_METHODS.map(([name]) => name).join(', ');
  return new Function(
    'SettingsWriteOutcome', 'SettingsDescribeOrder', 'projectSettingsEntries',
    'projectCredentialRefs', 'projectCredentials', 'projectPermissionSettings',
    'getBoolean', 'getNumber', 'friendlyFailure',
    'SETTINGS_CONFLICT', 'SETTINGS_REJECTED', 'SETTINGS_DESCRIBE_ENDPOINT',
    'SETTINGS_MUTATE_ENDPOINT', 'CREDENTIALS_DESCRIBE_ENDPOINT',
    `${body}\nreturn { ${names} };`)(
    OUTCOME, null, fakeSettingsEntries, fakeCredentialRefs, fakeCredentials,
    /* main 1.2.0: applySettingsDescribe 同步投影 settings/permission；本门禁不测权限，给空态即可。 */
    () => ({ present: false, revision: 0, writable: false, defaultPreset: '' }),
    fakeGetBoolean, fakeGetNumber, fakeFriendlyFailure, 'conflict', 'rejected',
    'settings/describe', 'settings/mutate', 'credentials/describe');
}

function failed(code = 'network') {
  return { ok: false, error: { code, message: code } };
}

function snapshot(rows, writable = true) {
  return {
    writable,
    namespaces: rows.map((row) => ({
      ns: row.ns,
      revision: row.revision,
      autoGenerate: row.autoGenerate ?? true,
      value: { text: row.text },
      base: { text: row.baseText ?? row.text },
      secrets: row.secrets ?? []
    }))
  };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function resolveNextDescribe(rpc, value, expectedCount) {
  for (let i = 0; i < 8; i++) {
    const calls = rpc.byEndpoint('settings/describe');
    if (calls.length >= expectedCount) {
      calls[expectedCount - 1].resolve({ ok: true, value });
      return;
    }
    await flush();
  }
  assert.fail(`没有等到第 ${expectedCount} 次 settings/describe`);
}

async function resolveNextMutate(rpc, revision, expectedCount) {
  for (let i = 0; i < 8; i++) {
    const calls = rpc.byEndpoint('settings/mutate');
    if (calls.length >= expectedCount) {
      calls[expectedCount - 1].resolve({ ok: true, value: { revision } });
      return calls[expectedCount - 1];
    }
    await flush();
  }
  assert.fail(`没有等到第 ${expectedCount} 次 settings/mutate`);
  return undefined;
}

function textsOf(hub) {
  const out = {};
  for (const group of hub.settingsGroups) {
    out[group.title] = group.items[0].textValue;
  }
  return out;
}

function revisionsOf(hub) {
  const out = {};
  for (const state of hub.namespaceStates) {
    out[state.ns] = state.revision;
  }
  return out;
}

async function seed(hub, rpc, rows, writable = true) {
  const promise = hub.refresh();
  await flush();
  await resolveNextDescribe(rpc, snapshot(rows, writable), rpc.byEndpoint('settings/describe').length);
  assert.equal(await promise, true);
}

async function runAll() {
  const queueModule = buildQueueModule();
  const hubSource = fs.readFileSync(HUB_FILE, 'utf8');
  const api = buildApi(hubSource);

  // 1) 两条不同 namespace lane：新快照先回，旧快照后回，旧 revision 不得覆盖新值。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme-old' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi-old' }]);

    const ui = hub.writePath('ui-theme', ['preference'], 'theme-new');
    const pi = hub.writePath('llm-pi-ai', ['providers'], 'pi-new');
    await flush();
    assert.equal(rpc.byEndpoint('settings/mutate').length, 2, '不同 namespace 可并行下发');
    rpc.byEndpoint('settings/mutate')[0].resolve({ ok: true, value: { revision: 2 } });
    await flush();
    rpc.byEndpoint('settings/mutate')[1].resolve({ ok: true, value: { revision: 2 } });
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 3,
      '两条写成功后各触发一次 describe（含 seed 的一次）');

    // 较新的快照（pi revision=2）先到。
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'theme-new' },
      { ns: 'llm-pi-ai', revision: 2, text: 'pi-new' }
    ]) });
    await flush();
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new', '较新快照先应用');

    // 较早的快照（pi revision=1）后到，必须被每命名空间 revision 下限挡住。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'theme-new' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi-old' }
    ]) });
    await flush();
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new', '旧快照不能回滚较新的 pi revision');
    assert.equal(textsOf(hub)['ui-theme'], 'theme-new', '同一快照里 ui-theme 也保持新值');
    assert.deepEqual(revisionsOf(hub), { 'ui-theme': 2, 'llm-pi-ai': 2 });
    assert.equal((await ui).outcome, OUTCOME.OK);
    assert.equal((await pi).outcome, OUTCOME.OK);
  }

  // 2) 同一 namespace：写成功回读失败，Host 回包 revision 仍应成为下一次写的 expectedRevision。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'v1' }]);

    const first = hub.writePath('ui-theme', ['fontSize'], 'v2');
    await flush();
    await resolveNextMutate(rpc, 2, 2);
    await flush();
    await resolveNextDescribe(rpc, undefined, 2); // 先拿到调用，再以失败回包
    rpc.byEndpoint('settings/describe')[1].resolve(failed('readback-down'));
    const firstResult = await first;
    assert.equal(firstResult.outcome, OUTCOME.OK);
    assert.equal(firstResult.confirmed, false, '回读失败必须 confirmed=false');
    assert.equal(revisionsOf(hub)['ui-theme'], 2, 'Host 回包 revision 立即抬高本地下限');

    const second = hub.writePath('ui-theme', ['fontSize'], 'v3');
    await flush();
    const mutateCalls = rpc.byEndpoint('settings/mutate');
    assert.equal(mutateCalls[mutateCalls.length - 1].args.expectedRevision, 2,
      '下一次同 namespace 写必须带写成功后的 revision，不能退回 1');
    const third = await resolveNextMutate(rpc, 3, 3);
    assert.equal(third.args.expectedRevision, 2);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 3, text: 'v3' }]), 3);
    assert.equal((await second).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['ui-theme'], 'v3');
  }

  // 3) 写后又有在飞旧 describe：旧快照的 revision 1 不能把写后的 revision 2 冲掉。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'old' }]);

    // 发起一个慢的旧读（revision=1），但先不放行。
    const slowOld = hub.refresh();
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 2);

    const write = hub.writePath('ui-theme', ['preference'], 'new');
    await flush();
    const mutate = await resolveNextMutate(rpc, 2, 1);
    assert.equal(mutate.args.expectedRevision, 1);
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 3, '写成功后新的回读已发起');

    // 新回读先完成。
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'new' }
    ]) });
    await flush();
    // 慢旧读后完成，不能回滚。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 1, text: 'old' }
    ]) });
    await slowOld;
    assert.equal((await write).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['ui-theme'], 'new');
    assert.equal(revisionsOf(hub)['ui-theme'], 2);

    // 写后读复用：下一次写仍读本地下限 2。
    const next = hub.writePath('ui-theme', ['preference'], 'newer');
    await flush();
    const nextMutate = await resolveNextMutate(rpc, 3, 2);
    assert.equal(nextMutate.args.expectedRevision, 2);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 3, text: 'newer' }]), 4);
    assert.equal((await next).outcome, OUTCOME.OK);
  }

  // 4) 更新快照缺失命名空间/关闭 writable：迟到旧快照不能复活或恢复权限。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi' }]);
    assert.equal(hub.describeWritable, true);

    // 更早发起的旧读先挂起，后发起的新读先完成：新读没有 llm-pi-ai，且 writable=false。
    const oldRead = hub.refresh();
    await flush();
    const newRead = hub.refresh();
    await flush();
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true,
      value: snapshot([{ ns: 'ui-theme', revision: 2, text: 'theme' }], false) });
    await newRead;
    assert.equal(hub.credentialRefs.length, 0);
    assert.equal(textsOf(hub)['llm-pi-ai'], undefined, '新快照缺命名空间时必须从目录删除');
    assert.equal(hub.describeWritable, false, '新快照的 writable=false 必须生效');

    // 旧读后到，里面还有 llm-pi-ai 和 writable=true；不能复活/回滚。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true,
      value: snapshot([{ ns: 'ui-theme', revision: 1, text: 'theme' },
        { ns: 'llm-pi-ai', revision: 1, text: 'pi' }], true) });
    await oldRead;
    assert.equal(textsOf(hub)['llm-pi-ai'], undefined, '迟到旧快照不能复活已删除命名空间');
    assert.equal(hub.describeWritable, false, '迟到旧快照不能把 writable 恢复为 true');

    // 再更新快照可以重新加入（不是永久黑名单）。
    const reAdd = hub.refresh();
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 2, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 3, text: 'pi3' }], true), 4);
    await reAdd;
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi3', '后续更新快照可重新加入命名空间');
    assert.equal(hub.describeWritable, true);
  }

  // 5) credential refs 与 credentials/describe 配置状态都不得被迟到旧回包回滚。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'llm-pi-ai', revision: 1, text: 'pi',
      secrets: [{ path: ['oldKey'] }] }]);
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['oldKey']);

    const oldSettingsRead = hub.refresh();
    await flush();
    const newSettingsRead = hub.refresh();
    await flush();
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'llm-pi-ai', revision: 2, text: 'pi', secrets: [{ path: ['newKey'] }] }
    ]) });
    await newSettingsRead;
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['newKey']);
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'llm-pi-ai', revision: 1, text: 'pi', secrets: [{ path: ['oldKey'] }] }
    ]) });
    await oldSettingsRead;
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['newKey'],
      '旧快照的 credential refs 不能覆盖新 refs');

    // 两个 credentials/describe 逆序完成：旧的 configured=false 不能盖掉新的 true。
    const oldCred = hub.refreshCred();
    await flush();
    const newCred = hub.refreshCred();
    await flush();
    const creditCalls = rpc.byEndpoint('credentials/describe');
    assert.equal(creditCalls.length, 2);
    creditCalls[1].resolve({ ok: true, value: { newKey: { configured: true, writable: true } } });
    await newCred;
    assert.equal(hub.credentials[0].configured, true);
    creditCalls[0].resolve({ ok: true, value: { newKey: { configured: false, writable: true } } });
    await oldCred;
    assert.equal(hub.credentials[0].configured, true, '旧凭据回包不能回滚配置状态');
  }

  // 6) Host/账号换代：旧 token 回 ok 也不应用，新 token 正常应用。
  // 6) 写意图晚于在飞快照：旧快照不能把在飞写的命名空间从目录里删掉。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi' }]);
    const oldRead = hub.refresh();
    await flush();
    const write = hub.writePath('llm-pi-ai', ['providers'], 'pi-new');
    await flush();
    assert.equal(rpc.byEndpoint('settings/mutate').length, 1);
    // 旧快照在写还没回包时回来，且缺 llm-pi-ai。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 1, text: 'theme' }
    ]) });
    await oldRead;
    assert.notEqual(textsOf(hub)['llm-pi-ai'], undefined,
      '写意图晚于快照发起时，旧快照不能删除在飞写的命名空间');
    const mutate = await resolveNextMutate(rpc, 2, 1);
    assert.equal(mutate.args.expectedRevision, 1);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 2, text: 'pi-new' }]), 3);
    assert.equal((await write).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new');
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'host-a' }]);
    const oldRead = hub.refresh();
    await flush();
    hub.hostEpoch = 2;
    hub.authority = 'host-b';
    hub.settingWrites.reset();
    hub.settingsDescribes.reset();
    hub.credentialReadClock = 0;
    hub.credentialAppliedClock = -1;
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 9, text: 'host-a-new' }
    ]) });
    assert.equal(await oldRead, false, '旧世代回包必须拒绝');
    assert.equal(textsOf(hub)['ui-theme'], 'host-a', '旧世代值不得应用');

    const fresh = hub.refresh();
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 5, text: 'host-b' }]), 3);
    assert.equal(await fresh, true);
    assert.equal(textsOf(hub)['ui-theme'], 'host-b');
    assert.equal(revisionsOf(hub)['ui-theme'], 5, '新世代 revision 不能被旧世代下限挡住');
  }
}

async function selfTest() {
  const queueModule = buildQueueModule();
  assert.match(fs.readFileSync(QUEUE_FILE, 'utf8'), /class SettingsDescribeOrder/);
  const hubSource = fs.readFileSync(HUB_FILE, 'utf8');
  assert.match(hubSource, /private settingsDescribes: SettingsDescribeOrder/);
  assert.match(hubSource, /settingsDescribes\.markWriteIntent\(ns\)/);
  assert.match(hubSource, /noteSettingWriteRevision\(ns, writeRevision\)/);
  assert.match(hubSource, /snapshotRevision !== undefined/);
  assert.match(hubSource, /snapshotRevision >= writeRevision/);
  assert.match(hubSource, /noteWriteRevision/g);
  const staticStart = hubSource.indexOf('async loadStaticFacts');
  const staticEnd = hubSource.indexOf('private scheduleSettingsRefresh', staticStart);
  assert.ok(staticStart >= 0 && staticEnd > staticStart, '找不到 loadStaticFacts 方法');
  const staticBody = hubSource.slice(staticStart, staticEnd);
  assert.match(staticBody, /settings\/describe 回包已过期，未应用/);
  assert.doesNotMatch(staticBody, /未应用[^]*?return;/, '过期 settings 快照不得早退，否则会跳过 notify');
  const mutatedOrder = [];
  // 变异 1：去掉每 namespace revision 下限。
  mutatedOrder.push({
    name: '去掉命名空间 revision 下限',
    file: 'queue',
    from: '      if (floor !== undefined && revision < floor) {\n        // 同一命名空间的旧 revision：整块视图（值/schema/secrets/applies）都不能用。\n        continue;\n      }',
    to: '      if (false) {\n        continue;\n      }'
  });
  // 变异 2：同 revision 时不再按本地获取顺序裁决（旧同版本视图可回滚元数据）。
  mutatedOrder.push({
    name: '同 revision 允许旧回包覆盖',
    file: 'queue',
    from: '      const viewClock: number | undefined = this.viewClocks.get(name);\n      const viewRevision: number | undefined = this.viewRevisions.get(name);\n      if (floor !== undefined && revision === floor && viewRevision === revision &&\n        viewClock !== undefined && token.clock <= viewClock) {\n        // revision 只覆盖 raw 元组；同 revision 的 autoGenerate/value/base 仍可能不同。\n        // 相等 revision 时不能用回包先后，必须用**本地发起顺序**：较早发起、较晚\n        // 回包的同版本视图不能覆盖已应用的新视图。反过来，更晚发起的同版本读取\n        // 可以刷新这些非 raw 元组字段。\n        continue;\n      }',
    to: '      if (false) {\n        continue;\n      }'
  });
  // 变异 3：旧快照可以删除命名空间（去掉发起顺序裁决）。
  mutatedOrder.push({
    name: '允许旧快照裁决命名空间集合与 writable',
    file: 'queue',
    from: '    if (token.clock > this.newestApplied && token.clock >= this.issuedClock) {\n      const keep: string[] = [];',
    to: '    if (true) {\n      const keep: string[] = [];'
  });
  // 变异 3：tombstone 不挡迟到的旧快照。
  mutatedOrder.push({
    name: '旧快照可复活已删除命名空间',
    file: 'queue',
    from: '      if (tombstone !== undefined && token.clock < tombstone) {\n        // 更晚发起的快照已经说这个命名空间不存在；迟到的旧回包不能复活它。\n        continue;\n      }',
    to: '      if (false) {\n        continue;\n      }'
  });
  // 变异 4：忽略 mutate 回包 revision（下一写退回旧版本）。
  mutatedOrder.push({
    name: '忽略写回 revision',
    file: 'hub',
    from: '      const writeRevision: number | undefined = getNumber(result.value, \'revision\');\n      this.noteSettingWriteRevision(ns, writeRevision);',
    to: '      const writeRevision: number | undefined = undefined;\n      this.noteSettingWriteRevision(ns, writeRevision);'
  });
  // 变异 6：写成功后不记录写意图（快照可删在飞目标）。
  mutatedOrder.push({
    name: '不记录写意图',
    file: 'hub',
    from: '    this.settingsDescribes.markWriteIntent(ns);\n    return await this.settingWrites.enqueue',
    to: '    return await this.settingWrites.enqueue'
  });
  // 变异 7：凭据回包不按本地顺序过滤。
  mutatedOrder.push({
    name: '旧凭据回包可覆盖新状态',
    file: 'hub',
    from: '    if (!this.credentialReadApplies(sequence, fence)) {\n      this.record(\'credentials 回包已过期，未应用\');\n      return;\n    }',
    to: '    if (false) {\n      return;\n    }'
  });

  for (const mutant of mutatedOrder) {
    let source = mutant.file === 'queue' ? fs.readFileSync(QUEUE_FILE, 'utf8') : hubSource;
    assert.ok(source.includes(mutant.from), `变异体锚点不存在：${mutant.name}`);
    source = source.replace(mutant.from, mutant.to);
    const tempRoot = fs.mkdtempSync(path.join(ROOT, 'tools', '.snapshot-mutant-'));
    try {
      const tempQueue = path.join(tempRoot, 'SettingsWriteQueue.ets');
      const tempHub = path.join(tempRoot, 'SessionHub.ets');
      fs.writeFileSync(tempQueue, mutant.file === 'queue' ? source : fs.readFileSync(QUEUE_FILE, 'utf8'));
      fs.writeFileSync(tempHub, mutant.file === 'hub' ? source : hubSource);
      const queueCode = strip(fs.readFileSync(tempQueue, 'utf8'));
      const QueueModule = new Function('SettingsWriteOutcome',
        `${queueCode}\nreturn { SettingsWriteLanes, SettingsDescribeOrder };`)(OUTCOME);
      const api = buildApi(fs.readFileSync(tempHub, 'utf8'));
      let failed = false;
      try {
        await runSnapshotScenarios(QueueModule, api);
      } catch (_) {
        failed = true;
      }
      assert.ok(failed, `变异体未被门禁发现：${mutant.name}`);
      console.log(`变异体被拦截：${mutant.name}`);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
  console.log(`自测通过：${mutatedOrder.length} 个快照顺序变异体全部被拦截。`);
}

// runAll() 需要同时接受默认模块和变异模块；把场景体抽出来，供 selfTest 复用。
async function runSnapshotScenarios(queueModule, api) {
  // 直接调用场景实现：runAll 从模块/API 构造，这里通过临时替换不可行。
  // 因此场景函数使用参数化入口，见 runAll 内部调用 runScenarios。
  await runScenarios(queueModule, api);
}

async function runScenarios(queueModule, api) {
  // 场景 1-6 与 runAll 的正文完全一致；集中在这里以便基线/变异体共用。
  // 为避免重复维护，下面只保留对 testBody 的调用。
  await testBody(queueModule, api);
}

async function testBody(queueModule, api) {
  // 这一段是唯一的场景正文，基线走默认源码，变异体走临时源码。
  // 0) 同 revision 不代表同一描述符：autoGenerate 与继承 value/base 可随快照变化。
  //    较早发起、较晚回包的同版本视图必须被本地获取顺序挡住。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 7, autoGenerate: true,
      text: 'v-old', baseText: 'base-old' }]);
    const oldRead = hub.refresh();
    await flush();
    const newRead = hub.refresh();
    await flush();
    // 新读取先回：同 revision、autoGenerate=false、value/base 已变。
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 7, autoGenerate: false, text: 'v-new', baseText: 'base-new' }
    ]) });
    await newRead;
    let latest = hub.lastNamespaces[0];
    assert.equal(latest.autoGenerate, false, '新的同 revision 快照应更新 autoGenerate');
    assert.equal(latest.text, 'v-new');
    assert.equal(latest.baseText, 'base-new');
    // 旧读取后回：同 revision 的旧 autoGenerate/value/base 不能覆盖。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 7, autoGenerate: true, text: 'v-old', baseText: 'base-old' }
    ]) });
    await oldRead;
    latest = hub.lastNamespaces[0];
    assert.equal(latest.autoGenerate, false, '旧同版本快照不能回滚 autoGenerate');
    assert.equal(latest.text, 'v-new', '旧同版本快照不能回滚 value');
    assert.equal(latest.baseText, 'base-new', '旧同版本快照不能回滚继承 base');
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme-old' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi-old' }]);
    const ui = hub.writePath('ui-theme', ['preference'], 'theme-new');
    const pi = hub.writePath('llm-pi-ai', ['providers'], 'pi-new');
    await flush();
    assert.equal(rpc.byEndpoint('settings/mutate').length, 2);
    rpc.byEndpoint('settings/mutate')[0].resolve({ ok: true, value: { revision: 2 } });
    await flush();
    rpc.byEndpoint('settings/mutate')[1].resolve({ ok: true, value: { revision: 2 } });
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 3);
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'theme-new' },
      { ns: 'llm-pi-ai', revision: 2, text: 'pi-new' }
    ]) });
    await flush();
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new');
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'theme-new' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi-old' }
    ]) });
    await flush();
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new');
    assert.equal(textsOf(hub)['ui-theme'], 'theme-new');
    assert.deepEqual(revisionsOf(hub), { 'ui-theme': 2, 'llm-pi-ai': 2 });
    assert.equal((await ui).outcome, OUTCOME.OK);
    assert.equal((await pi).outcome, OUTCOME.OK);
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'v1' }]);
    const first = hub.writePath('ui-theme', ['fontSize'], 'v2');
    await flush();
    await resolveNextMutate(rpc, 2, 1);
    await flush();
    rpc.byEndpoint('settings/describe')[1].resolve(failed('readback-down'));
    const firstResult = await first;
    assert.equal(firstResult.outcome, OUTCOME.OK);
    assert.equal(firstResult.confirmed, false);
    assert.equal(revisionsOf(hub)['ui-theme'], 2);
    const second = hub.writePath('ui-theme', ['fontSize'], 'v3');
    await flush();
    const mutateCalls = rpc.byEndpoint('settings/mutate');
    assert.equal(mutateCalls[mutateCalls.length - 1].args.expectedRevision, 2);
    await resolveNextMutate(rpc, 3, 2);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 3, text: 'v3' }]), 3);
    assert.equal((await second).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['ui-theme'], 'v3');
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'old' }]);
    const slowOld = hub.refresh();
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 2);
    const write = hub.writePath('ui-theme', ['preference'], 'new');
    await flush();
    const mutate = await resolveNextMutate(rpc, 2, 1);
    assert.equal(mutate.args.expectedRevision, 1);
    await flush();
    assert.equal(rpc.byEndpoint('settings/describe').length, 3);
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 2, text: 'new' }
    ]) });
    await flush();
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 1, text: 'old' }
    ]) });
    await slowOld;
    assert.equal((await write).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['ui-theme'], 'new');
    assert.equal(revisionsOf(hub)['ui-theme'], 2);
    const next = hub.writePath('ui-theme', ['preference'], 'newer');
    await flush();
    const nextMutate = await resolveNextMutate(rpc, 3, 2);
    assert.equal(nextMutate.args.expectedRevision, 2);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 3, text: 'newer' }]), 4);
    assert.equal((await next).outcome, OUTCOME.OK);
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi' }]);
    assert.equal(hub.describeWritable, true);
    const oldRead = hub.refresh();
    await flush();
    const newRead = hub.refresh();
    await flush();
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true,
      value: snapshot([{ ns: 'ui-theme', revision: 2, text: 'theme' }], false) });
    await newRead;
    assert.equal(hub.credentialRefs.length, 0);
    assert.equal(textsOf(hub)['llm-pi-ai'], undefined);
    assert.equal(hub.describeWritable, false);
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true,
      value: snapshot([{ ns: 'ui-theme', revision: 1, text: 'theme' },
        { ns: 'llm-pi-ai', revision: 1, text: 'pi' }], true) });
    await oldRead;
    assert.equal(textsOf(hub)['llm-pi-ai'], undefined);
    assert.equal(hub.describeWritable, false);
    const reAdd = hub.refresh();
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 2, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 3, text: 'pi3' }], true), 4);
    await reAdd;
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi3');
    assert.equal(hub.describeWritable, true);
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'llm-pi-ai', revision: 1, text: 'pi',
      secrets: [{ path: ['oldKey'] }] }]);
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['oldKey']);
    const oldSettingsRead = hub.refresh();
    await flush();
    const newSettingsRead = hub.refresh();
    await flush();
    rpc.byEndpoint('settings/describe')[2].resolve({ ok: true, value: snapshot([
      { ns: 'llm-pi-ai', revision: 2, text: 'pi', secrets: [{ path: ['newKey'] }] }
    ]) });
    await newSettingsRead;
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['newKey']);
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'llm-pi-ai', revision: 1, text: 'pi', secrets: [{ path: ['oldKey'] }] }
    ]) });
    await oldSettingsRead;
    assert.deepEqual(hub.credentialRefs.map((ref) => ref.ref), ['newKey']);
    const oldCred = hub.refreshCred();
    await flush();
    const newCred = hub.refreshCred();
    await flush();
    const creditCalls = rpc.byEndpoint('credentials/describe');
    assert.equal(creditCalls.length, 2);
    creditCalls[1].resolve({ ok: true, value: { newKey: { configured: true, writable: true } } });
    await newCred;
    assert.equal(hub.credentials[0].configured, true);
    creditCalls[0].resolve({ ok: true, value: { newKey: { configured: false, writable: true } } });
    await oldCred;
    assert.equal(hub.credentials[0].configured, true);
  }
  // 6) 写意图晚于在飞快照：旧快照不能把在飞写的命名空间从目录里删掉。
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 1, text: 'pi' }]);
    const oldRead = hub.refresh();
    await flush();
    const write = hub.writePath('llm-pi-ai', ['providers'], 'pi-new');
    await flush();
    assert.equal(rpc.byEndpoint('settings/mutate').length, 1);
    // 旧快照在写还没回包时回来，且缺 llm-pi-ai。
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 1, text: 'theme' }
    ]) });
    await oldRead;
    assert.notEqual(textsOf(hub)['llm-pi-ai'], undefined,
      '写意图晚于快照发起时，旧快照不能删除在飞写的命名空间');
    const mutate = await resolveNextMutate(rpc, 2, 1);
    assert.equal(mutate.args.expectedRevision, 1);
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 1, text: 'theme' },
      { ns: 'llm-pi-ai', revision: 2, text: 'pi-new' }]), 3);
    assert.equal((await write).outcome, OUTCOME.OK);
    assert.equal(textsOf(hub)['llm-pi-ai'], 'pi-new');
  }
  {
    const rpc = controlledRpc();
    const hub = makeSnapshotHub(api, queueModule, rpc);
    await seed(hub, rpc, [{ ns: 'ui-theme', revision: 1, text: 'host-a' }]);
    const oldRead = hub.refresh();
    await flush();
    hub.hostEpoch = 2;
    hub.authority = 'host-b';
    hub.settingWrites.reset();
    hub.settingsDescribes.reset();
    hub.credentialReadClock = 0;
    hub.credentialAppliedClock = -1;
    rpc.byEndpoint('settings/describe')[1].resolve({ ok: true, value: snapshot([
      { ns: 'ui-theme', revision: 9, text: 'host-a-new' }
    ]) });
    assert.equal(await oldRead, false);
    assert.equal(textsOf(hub)['ui-theme'], 'host-a');
    const fresh = hub.refresh();
    await flush();
    await resolveNextDescribe(rpc, snapshot([{ ns: 'ui-theme', revision: 5, text: 'host-b' }]), 3);
    assert.equal(await fresh, true);
    assert.equal(textsOf(hub)['ui-theme'], 'host-b');
    assert.equal(revisionsOf(hub)['ui-theme'], 5);
  }
}

async function runAllWith(queueModule, api) {
  await testBody(queueModule, api);
}

const queueModule = buildQueueModule();
const api = buildApi(fs.readFileSync(HUB_FILE, 'utf8'));
if (process.argv.includes('--self-test')) {
  await selfTest();
} else {
  await runAllWith(queueModule, api);
  console.log('设置快照顺序离线回放通过：跨命名空间逆序、写后回读、写回 revision、缺失命名空间、writable、credential refs/配置、Host 换代。');
}
