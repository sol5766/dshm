import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const SETTINGS_MODEL_FILE = new URL('../../entry/src/main/ets/desktop/DesktopPluginSettingsModel.ets', import.meta.url);
const JSON_VALUE_FILE = new URL('../../connection/src/main/ets/protocol/JsonValue.ets', import.meta.url);

const METHODS = ['acceptBundleConfigRows', 'parseBundleConfigRows', 'replaceBundleConfigRows',
  'bundleConfigRowConfigurable', 'clearBundleConfigRows', 'clearActiveBundleConfigRow'];

function method(source, name) {
  const start = source.indexOf(`  private ${name}(`);
  const end = start < 0 ? -1 : source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, `DesktopPluginsPane.ets 缺少平衡的 ${name}`);
  return source.slice(start, end + 4);
}

function constant(source, name, importedFile) {
  const pattern = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?const\\s+${name}\\b[^=\\n]*=\\s*([^;\\n]+);`);
  let match = pattern.exec(source);
  if (!match && importedFile !== undefined) match = pattern.exec(readFileSync(importedFile, 'utf8'));
  assert.ok(match, `DesktopPluginsPane.ets 缺常量 ${name}`);
  return runInNewContext(`(${match[1].trim()})`);
}

function targetApi(slot) {
  const start = slot.indexOf('export const DESKTOP_PLUGIN_MANAGER_SLOT_TAB');
  const constantsEnd = slot.indexOf('export const DESKTOP_PLUGIN_MANAGER_SLOT_MODE', start);
  const helpersStart = slot.indexOf('const MAX_PLUGIN_MANAGER_SLOT_TARGET_CHARS', constantsEnd);
  const end = slot.indexOf('export function desktopPluginManagerSlotHeight', helpersStart);
  assert.ok(start >= 0 && constantsEnd > start, 'DesktopPluginManagerSlot.ets 缺少槽位常量段');
  assert.ok(helpersStart > constantsEnd && end > helpersStart, 'DesktopPluginManagerSlot.ets 缺少目标归一化段');
  const code = (slot.slice(start, constantsEnd) + '\n' + slot.slice(helpersStart, end))
    .replace(/^export /gm, '') +
    '\n;({ desktopPluginManagerSlotTarget, DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG })';
  return runInNewContext(stripTypeScriptTypes(code, { mode: 'strip' }), {});
}

function jsonHelpers() {
  const source = readFileSync(JSON_VALUE_FILE, 'utf8');
  const start = source.indexOf('export function isStringArray');
  const end = source.indexOf('export function readPath', start);
  const parseStart = source.indexOf('export function parseJson', end);
  const parseEnd = source.indexOf('export function stringifyJson', parseStart);
  assert.ok(start >= 0 && end > start && parseStart > end && parseEnd > parseStart,
    'JsonValue.ets 缺少字符串数组/JSON解析辅助函数');
  const code = (source.slice(start, end) + '\n' + source.slice(parseStart, parseEnd))
    .replace(/^export /gm, '') + '\n;({ isStringArray, toStringArray, parseJson })';
  return runInNewContext(stripTypeScriptTypes(code, { mode: 'strip' }), {});
}

export function checkManagerConfigRows(surface, slot, pane) {
  for (const value of [surface, slot, pane]) assert.equal(typeof value, 'string');
  assert.ok(surface.includes('__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__'), 'DesktopNativePluginSurface.ets 缺管理器槽位宿主门');
  const target = targetApi(slot);
  const worktree = constant(pane, 'WORKTREE_SETTINGS', SETTINGS_MODEL_FILE);
  const maxChars = constant(pane, 'BUNDLE_CONFIG_ROWS_MAX_CHARS');
  const maxRows = constant(pane, 'BUNDLE_CONFIG_ROWS_MAX_ROWS');
  const helpers = jsonHelpers();
  const sandbox = {
    WORKTREE_SETTINGS: worktree, BUNDLE_CONFIG_ROWS_MAX_CHARS: maxChars, BUNDLE_CONFIG_ROWS_MAX_ROWS: maxRows,
    BUNDLE_CONFIG_ROW_ID_PATTERN: constant(pane, 'BUNDLE_CONFIG_ROW_ID_PATTERN'),
    DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG: target.DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
    desktopPluginManagerSlotTarget: target.desktopPluginManagerSlotTarget,
    parseJson: helpers.parseJson,
    isStringArray: helpers.isStringArray,
    toStringArray: helpers.toStringArray,
  };
  const body = METHODS.map((name) => method(pane, name)).join('\n');
  const Replay = runInNewContext(stripTypeScriptTypes(`(class Replay {\n${body}\n})`, { mode: 'strip' }), sandbox);
  const makeHost = (overrides = {}) => Object.assign(Object.create(Replay.prototype), {
    active: true, detailName: '@demo/pkg', bundleContributionEpoch: 6,
    bundles: [{ id: '@demo/pkg', enabled: true, components: [
      { rowId: 'alpha' }, { rowId: 'beta' }, { rowId: worktree }, { rowId: 'dup' }, { rowId: 'dup' }
    ] }],
    bundleConfigRows: [], activeConfigRowId: '', componentDetail: false, componentCardOrigin: undefined,
    pendingComponent: '',
    worktreeBackFocused: false, worktreeVisited: false, componentFocusGeneration: 0,
    thirdParty: true, restored: 0,
    hasThirdPartyBundles() { return this.thirdParty; },
    restoreRequestedComponent() { this.restored += 1; },
  }, overrides);
  const json = (ids) => JSON.stringify(ids);
  const host = makeHost();
  host.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta', worktree, 'bad id', 'alpha', 'dup', 'missing']));
  assert.deepEqual(Array.from(host.bundleConfigRows), ['alpha', 'beta'], '当前启用包内唯一合法行可见，非法/重复组件ID/Worktree 应剔除');
  assert.equal(host.restored, 1, '有效回报应恢复请求组件');
  for (const rowId of ['alpha', 'beta']) assert.equal(host.bundleConfigRowConfigurable(host.bundles[0], rowId), true);
  const bundle = host.bundles[0];
  for (const [item, rowId] of [[bundle, worktree], [bundle, 'dup'], [bundle, 'bad id'], [bundle, 'missing'], [bundle, ''],
    [Object.assign({}, bundle, { id: '@other/pkg' }), 'alpha'], [Object.assign({}, bundle, { enabled: false }), 'alpha']]) {
    assert.equal(host.bundleConfigRowConfigurable(item, rowId), false, `非法/错包/未启用行不可配置：${rowId}`);
  }
  host.thirdParty = false; assert.equal(host.bundleConfigRowConfigurable(bundle, 'alpha'), false, '非第三方环境不可配置');
  host.thirdParty = true; host.active = false;
  assert.equal(host.bundleConfigRowConfigurable(bundle, 'alpha'), false, '失活页面不可配置');
  host.active = true;
  const accepted = host.bundleConfigRows;
  host.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta']));
  assert.equal(host.bundleConfigRows, accepted, '等价回报不得重建数组');
  const guarded = makeHost({ bundleConfigRows: ['alpha'], activeConfigRowId: 'alpha' });
  for (const [scope, epoch, active] of [['@other/pkg', 6, true], ['@demo/pkg', 5, true], ['@demo/pkg', 6, false], ['', 6, true]]) {
    guarded.active = active; guarded.acceptBundleConfigRows(scope, epoch, json(['beta']));
  }
  assert.deepEqual(Array.from(guarded.bundleConfigRows), ['alpha'], '错包/过期 epoch/失活回报不得改写');
  assert.equal(guarded.activeConfigRowId, 'alpha'); assert.equal(guarded.restored, 0, '被拒回报不得恢复组件');
  for (const rows of ['', '{', '{}', '["alpha",1]', 'x'.repeat(maxChars + 1), json(Array(maxRows + 1).fill('alpha'))]) {
    guarded.acceptBundleConfigRows('@demo/pkg', 6, rows);
  }
  assert.deepEqual(Array.from(guarded.bundleConfigRows), ['alpha'], '非法 JSON/超长/超行数回报不得改写');
  assert.equal(guarded.restored, 0);
  for (const state of [{ bundles: [] }, { bundles: [{ id: '@demo/pkg', enabled: false, components: [] }] }, { thirdParty: false }]) {
    const revoked = makeHost(Object.assign({ bundleConfigRows: ['alpha'], activeConfigRowId: 'alpha', componentDetail: true }, state));
    revoked.acceptBundleConfigRows('@demo/pkg', 6, json(['beta']));
    assert.deepEqual(Array.from(revoked.bundleConfigRows), [], '缺失/未启用/非第三方环境应撤销行');
    assert.equal(revoked.activeConfigRowId, '', '撤销应清理活动行');
    assert.equal(revoked.componentDetail, false); assert.equal(revoked.restored, 0);
  }
  const cleared = makeHost({ bundleConfigRows: ['alpha', 'beta'], activeConfigRowId: 'alpha', componentDetail: true, componentCardOrigin: 'origin', componentFocusGeneration: 2 });
  cleared.replaceBundleConfigRows(['beta']);
  assert.deepEqual(Array.from(cleared.bundleConfigRows), ['beta']); assert.equal(cleared.activeConfigRowId, '', '活动行被移除时应清理');
  assert.equal(cleared.componentDetail, false); assert.equal(cleared.componentCardOrigin, undefined);
  assert.equal(cleared.worktreeBackFocused, false); assert.equal(cleared.componentFocusGeneration, 3);
  const kept = makeHost({ bundleConfigRows: ['alpha', 'beta'], activeConfigRowId: 'alpha', componentDetail: true, componentFocusGeneration: 2 });
  kept.replaceBundleConfigRows(['alpha']);
  assert.equal(kept.activeConfigRowId, 'alpha'); assert.equal(kept.componentDetail, true); assert.equal(kept.componentFocusGeneration, 2);
  const empty = makeHost({ activeConfigRowId: 'alpha', componentDetail: true }); empty.clearBundleConfigRows();
  assert.deepEqual(Array.from(empty.bundleConfigRows), []); assert.equal(empty.activeConfigRowId, '', '撤销时即使行数组已空也应清理活动行');
  assert.equal(empty.componentDetail, false);
  const worktreeHost = makeHost({ bundleConfigRows: ['alpha'], activeConfigRowId: 'alpha', componentDetail: true, worktreeVisited: true, componentFocusGeneration: 2 });
  worktreeHost.clearBundleConfigRows();
  assert.deepEqual(Array.from(worktreeHost.bundleConfigRows), []); assert.equal(worktreeHost.activeConfigRowId, '');
  assert.equal(worktreeHost.componentDetail, true, '特殊 Worktree 只清活动行，不得收起组件详情'); assert.equal(worktreeHost.componentFocusGeneration, 2);
  const stalePending = makeHost({ pendingComponent: 'gamma' });
  stalePending.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta']));
  assert.equal(stalePending.pendingComponent, '', '普通待恢复组件不在非空清单时应清空');
  assert.deepEqual(Array.from(stalePending.bundleConfigRows), ['alpha', 'beta']);
  assert.equal(stalePending.restored, 1);
  const keptPending = makeHost({ pendingComponent: 'beta' });
  keptPending.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta']));
  assert.equal(keptPending.pendingComponent, 'beta', '待恢复组件仍在清单中时应保留');
  const worktreePending = makeHost({ pendingComponent: worktree, worktreeVisited: true });
  worktreePending.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta']));
  assert.equal(worktreePending.pendingComponent, worktree, 'Worktree 等待不得被非空清单清空');
  assert.deepEqual(Array.from(worktreePending.bundleConfigRows), ['alpha', 'beta']);
  assert.equal(worktreePending.restored, 1);
  const emptyPending = makeHost({ pendingComponent: 'gamma' });
  emptyPending.acceptBundleConfigRows('@demo/pkg', 6, json([worktree]));
  assert.equal(emptyPending.pendingComponent, 'gamma', '清单为空时不得清空待恢复组件');
}
