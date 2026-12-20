import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const SETTINGS_MODEL_FILE = new URL('../../entry/src/main/ets/desktop/DesktopPluginSettingsModel.ets', import.meta.url);
const JSON_VALUE_FILE = new URL('../../connection/src/main/ets/protocol/JsonValue.ets', import.meta.url);

const METHODS = ['acceptBundleConfigRows', 'parseBundleConfigRows', 'replaceBundleConfigRows',
  'bundleConfigRowConfigurable', 'clearBundleConfigRows', 'clearActiveBundleConfigRow',
  'bundleComponentState', 'bundleComponentToggleRow', 'openComponentSettings',
  'bundleConfigRowAllowed', 'bundleConfigRowIds'];
const PROVIDED_METHODS = new Set(['hasThirdPartyBundles', 'restoreRequestedComponent', 'canManageCatalog',
  'marketText', 'bundleReadOnlyLabel', 'scrollToTop', 'requestWorktreeBackFocus', 'bundleDetailOffset']);

function method(source, name) {
  const start = source.indexOf(`  private ${name}(`);
  const end = start < 0 ? -1 : source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, `DesktopPluginsPane.ets 缺少平衡的 ${name}`);
  return source.slice(start, end + 4);
}

function methodBodies(source) {
  const bodies = [];
  const seen = new Set();
  const queue = [...METHODS];
  while (queue.length > 0) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const body = method(source, name);
    bodies.push(body);
    const called = /this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
    let match = called.exec(body);
    while (match !== null) {
      const dependency = match[1];
      if (!seen.has(dependency) && !PROVIDED_METHODS.has(dependency) &&
        source.includes(`  private ${dependency}(`)) {
        queue.push(dependency);
      }
      match = called.exec(body);
    }
  }
  return bodies.join('\n');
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
  const forgeBundle = constant(pane, 'DESKTOP_FORGE_BUNDLE', SETTINGS_MODEL_FILE);
  const maxChars = constant(pane, 'BUNDLE_CONFIG_ROWS_MAX_CHARS');
  const maxRows = constant(pane, 'BUNDLE_CONFIG_ROWS_MAX_ROWS');
  const helpers = jsonHelpers();
  const sandbox = {
    WORKTREE_SETTINGS: worktree, DESKTOP_FORGE_BUNDLE: forgeBundle,
    BUNDLE_CONFIG_ROWS_MAX_CHARS: maxChars, BUNDLE_CONFIG_ROWS_MAX_ROWS: maxRows,
    BUNDLE_CONFIG_ROW_ID_PATTERN: constant(pane, 'BUNDLE_CONFIG_ROW_ID_PATTERN'),
    DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG: target.DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
    desktopPluginManagerSlotTarget: target.desktopPluginManagerSlotTarget,
    parseJson: helpers.parseJson,
    isStringArray: helpers.isStringArray,
    toStringArray: helpers.toStringArray,
  };
  const body = methodBodies(pane);
  const Replay = runInNewContext(stripTypeScriptTypes(`(class Replay {\n${body}\n})`, { mode: 'strip' }), sandbox);
  const makeHost = (overrides = {}) => Object.assign(Object.create(Replay.prototype), {
    active: true, detailName: '@demo/pkg', bundleContributionEpoch: 6, manage: true,
    bundles: [{ id: '@demo/pkg', installed: true, enabled: true, availability: '', components: [
      { rowId: 'alpha', entryId: 'alpha', module: '' },
      { rowId: 'beta', entryId: 'beta', module: '' },
      { rowId: worktree, entryId: '', module: '' },
      { rowId: 'dup', entryId: '', module: '' },
      { rowId: 'dup', entryId: '', module: '' }
    ] }],
    plugins: [], optionalNamespaces: [],
    tab: 'bundles', settingsDetail: '', marketDetail: undefined, host: undefined,
    busy: false, catalogBusy: false,
    bundleConfigRows: [], activeConfigRowId: '', componentDetail: false, componentCardOrigin: undefined,
    pendingComponent: '',
    worktreeBackFocused: false, worktreeVisited: false, componentFocusGeneration: 0,
    componentViewCacheBundle: undefined, componentViewCacheDetail: '', componentViewCacheActive: false,
    componentViewCacheBundles: undefined, componentViewCachePlugins: undefined,
    componentViewCacheOptional: undefined, componentViewCacheConfigRows: undefined,
    componentViewCacheConfigAllowed: false, componentViewCache: [],
    thirdParty: true, restored: 0,
    hasThirdPartyBundles() { return this.thirdParty; },
    canManageCatalog() { return this.manage; },
    restoreRequestedComponent() { this.restored += 1; },
    marketText(value) { return value; },
    bundleReadOnlyLabel(value) { return value; },
    scrollToTop() {},
    bundleDetailOffset() { return 0; },
    requestWorktreeBackFocus() {},
  }, overrides);
  const json = (ids) => JSON.stringify(ids);
  const host = makeHost();
  host.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta', worktree, 'bad id', 'alpha', 'dup', 'missing']));
  assert.deepEqual(Array.from(host.bundleConfigRows), ['alpha', 'beta'], '当前启用包内唯一合法行可见，非法/重复组件ID/Worktree 应剔除');
  assert.equal(host.restored, 1, '有效回报应恢复请求组件');
  for (const rowId of ['alpha', 'beta']) assert.equal(host.bundleConfigRowConfigurable(host.bundles[0], rowId), true);
  const bundle = host.bundles[0];
  for (const [item, rowId] of [[bundle, worktree], [bundle, 'dup'], [bundle, 'bad id'], [bundle, 'missing'], [bundle, ''],
    [Object.assign({}, bundle, { id: '@other/pkg' }), 'alpha'], [Object.assign({}, bundle, { id: '@demo/pkg#x' }), 'alpha'],
    [Object.assign({}, bundle, { installed: false }), 'alpha'], [Object.assign({}, bundle, { availability: 'missing' }), 'alpha']]) {
    assert.equal(host.bundleConfigRowConfigurable(item, rowId), false, `非法/错包/未安装/缺失行不可配置：${rowId}`);
  }
  const disabledBundle = Object.assign({}, bundle, { enabled: false });
  const quietDisabled = makeHost({ bundles: [disabledBundle] });
  assert.equal(quietDisabled.bundleConfigRowConfigurable(disabledBundle, 'alpha'), false, '无有效报告的停用包不可配置');
  const quietViews = quietDisabled.bundleComponentState(disabledBundle);
  for (const rowId of ['alpha', 'beta']) {
    const view = quietViews.find((entry) => entry.component.rowId === rowId);
    assert.ok(view, `无有效报告的停用包应保留组件行：${rowId}`);
    assert.equal(view.settings, false, `无配置时不可打开：${rowId}`);
    assert.equal(view.showToggle, false, `停用包不显示行开关：${rowId}`);
    assert.equal(view.toggle, false, `停用包行开关不可切换：${rowId}`);
  }
  quietDisabled.acceptBundleConfigRows('@demo/pkg', 6, json([]));
  assert.deepEqual(Array.from(quietDisabled.bundleConfigRows), [], '空回报不提供任何可打开行');
  quietDisabled.openComponentSettings('alpha');
  assert.equal(quietDisabled.componentDetail, false, '无回报时不打开组件详情');
  assert.equal(quietDisabled.activeConfigRowId, '', '无回报时不设置活动行');
  const liveParty = { id: 'alpha', toggle: true, enabled: true, phase: '', diagnostic: '', readOnlyReason: '' };
  const liveBeta = { id: 'beta', toggle: true, enabled: true, phase: '', diagnostic: '', readOnlyReason: '' };
  const disabledHost = makeHost({
    bundles: [disabledBundle], plugins: [liveParty, liveBeta],
  });
  disabledHost.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta', worktree, 'bad id']));
  assert.deepEqual(Array.from(disabledHost.bundleConfigRows), ['alpha', 'beta'],
    '当前探针真实回报且已安装的停用包，唯一合法行可查看，同名 Worktree 仍拒绝');
  assert.equal(disabledHost.restored, 1, '停用包含法回报应恢复请求组件');
  for (const rowId of ['alpha', 'beta']) {
    assert.equal(disabledHost.bundleConfigRowConfigurable(disabledBundle, rowId), true, `已安装停用包唯一行可配置：${rowId}`);
  }
  assert.equal(disabledHost.bundleConfigRowConfigurable(disabledBundle, worktree), false, '同名 Worktree 不可走通用行配置');
  const disabledViews = disabledHost.bundleComponentState(disabledBundle);
  for (const rowId of ['alpha', 'beta']) {
    const view = disabledViews.find((entry) => entry.component.rowId === rowId);
    assert.ok(view, `已安装停用包应保留报告行：${rowId}`);
    assert.equal(view.settings, true, `停用包当前探针报告的唯一直配行可查看：${rowId}`);
    assert.equal(view.showToggle, false, `停用包行开关应保持隐藏：${rowId}`);
    assert.equal(view.toggle, false, `停用包行开关应保持禁用：${rowId}`);
    assert.equal(view.enabled, false, `停用包行状态不得显示为启用：${rowId}`);
  }
  disabledHost.openComponentSettings('alpha');
  assert.equal(disabledHost.componentDetail, true, '停用包独立设置入口不受隐藏开关影响');
  assert.equal(disabledHost.activeConfigRowId, 'alpha', '停用包独立设置入口应记录活动行');
  const manageBundle = Object.assign({}, disabledBundle);
  const manageHost = makeHost({ bundles: [manageBundle], plugins: [liveParty, liveBeta] });
  manageHost.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta', worktree, 'bad id']));
  assert.deepEqual(Array.from(manageHost.bundleConfigRows), ['alpha', 'beta'],
    '可管理性 fixture 应与已安装停用包合法回报例子一致');
  for (const manage of [true, false, true]) {
    manageHost.manage = manage;
    const manageViews = manageHost.bundleComponentState(manageBundle);
    for (const rowId of ['alpha', 'beta']) {
      const view = manageViews.find((entry) => entry.component.rowId === rowId);
      assert.ok(view, `可管理性 fixture 应保留通用行：${rowId}`);
      assert.equal(view.settings, manage, `canManageCatalog()=${manage} 时通用行 settings 应随之改变：${rowId}`);
      assert.equal(view.showToggle, false, `停用包通用行不显示行开关：${rowId}`);
      assert.equal(view.toggle, false, `停用包通用行开关不可切换：${rowId}`);
      assert.equal(view.enabled, false, `停用包通用行不得显示为启用：${rowId}`);
    }
  }
  for (const [label, patch] of [['未安装', { installed: false }], ['availability=missing', { availability: 'missing' }]]) {
    const rejectedBundle = Object.assign({}, disabledBundle, patch);
    const rejectedHost = makeHost({ bundles: [rejectedBundle], plugins: [liveParty, liveBeta] });
    rejectedHost.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'beta']));
    assert.deepEqual(Array.from(rejectedHost.bundleConfigRows), [], `${label}包应拒绝通用行回报`);
    for (const rowId of ['alpha', 'beta']) {
      assert.equal(rejectedHost.bundleConfigRowConfigurable(rejectedBundle, rowId), false,
        `${label}包通用行不可配置：${rowId}`);
    }
    for (const view of rejectedHost.bundleComponentState(rejectedBundle)) {
      if (view.component.rowId === 'alpha' || view.component.rowId === 'beta') {
        assert.equal(view.settings, false, `${label}包通用行 settings 应拒绝：${view.component.rowId}`);
        assert.equal(view.toggle, false, `${label}包通用行开关不可切换：${view.component.rowId}`);
      }
    }
  }
  const enabledComponents = [
    { rowId: 'alpha', entryId: 'alpha', module: '' },
    { rowId: 'beta', entryId: 'beta', module: '' },
    { rowId: 'no-entry', entryId: '', module: '' },
    { rowId: 'no-live', entryId: 'ghost', module: '' },
    { rowId: 'readonly', entryId: 'locked', module: '' },
    { rowId: 'dup', entryId: '', module: '' },
    { rowId: 'dup', entryId: '', module: '' }
  ];
  const enabledBundle = Object.assign({}, bundle, { enabled: true, components: enabledComponents });
  const liveAlpha = { id: 'alpha', toggle: true, enabled: true, phase: 'active', diagnostic: '', readOnlyReason: '' };
  const toggleLiveBeta = { id: 'beta', toggle: true, enabled: false, phase: '', diagnostic: '', readOnlyReason: '' };
  const liveLocked = { id: 'locked', toggle: false, enabled: true, phase: '', diagnostic: '', readOnlyReason: 'host-locked' };
  const toggleHost = makeHost({ bundles: [enabledBundle], plugins: [liveAlpha, toggleLiveBeta, liveLocked] });
  toggleHost.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha', 'no-entry', 'no-live', 'readonly', 'dup']));
  assert.deepEqual(Array.from(toggleHost.bundleConfigRows), ['alpha', 'no-entry', 'no-live', 'readonly'],
    '启用包唯一合法配置行可见，重复组件行仍因歧义剔除');
  const toggleViews = toggleHost.bundleComponentState(enabledBundle);
  const viewOf = (rowId) => toggleViews.find((entry) => entry.component.rowId === rowId);
  const alphaView = viewOf('alpha');
  assert.ok(alphaView, '启用包应保留正常组件行');
  assert.equal(alphaView.showToggle, true, '启用包正常行应显示组件开关');
  assert.equal(alphaView.toggle, true, '启用包正常行开关应可切换');
  assert.equal(alphaView.settings, true, '启用包正常唯一配置行可独立进入设置');
  const toggleRow = toggleHost.bundleComponentToggleRow(enabledBundle, 'alpha');
  assert.ok(toggleRow, '应按 entryId 找到唯一启用包组件行');
  assert.equal(toggleRow.component.rowId, 'alpha', 'toggle 行目标应与唯一 entryId 对应');
  assert.equal(toggleHost.bundleComponentToggleRow(enabledBundle, ''), undefined, '空 entryId 不得命中组件行');
  const betaToggleRow = toggleHost.bundleComponentToggleRow(enabledBundle, 'beta');
  assert.ok(betaToggleRow, '未注册配置行仍可按唯一 entryId 命中组件行');
  assert.equal(betaToggleRow.component.rowId, 'beta');
  const betaView = viewOf('beta');
  assert.ok(betaView, '启用包应保留未注册配置行的组件');
  assert.equal(betaView.showToggle, true, '未注册配置行不影响组件开关显示');
  assert.equal(betaView.toggle, true, '未注册配置行不影响组件开关可切换');
  assert.equal(betaView.settings, false, '未注册配置行不提供设置入口');
  const noEntryView = viewOf('no-entry');
  assert.ok(noEntryView, '启用包应保留空 entryId 组件行');
  assert.equal(noEntryView.showToggle, true, '空 entryId 行在启用包仍显示组件开关');
  assert.equal(noEntryView.toggle, false, '空 entryId 行开关应禁用');
  assert.equal(noEntryView.settings, true, '空 entryId 不影响独立设置入口');
  const noLiveView = viewOf('no-live');
  assert.ok(noLiveView, '启用包应保留无 live 组件行');
  assert.equal(noLiveView.showToggle, true, '无 live 行在启用包仍显示组件开关');
  assert.equal(noLiveView.toggle, false, '无 live 行开关应禁用');
  assert.equal(noLiveView.settings, true, '无 live 不影响独立设置入口');
  const readOnlyView = viewOf('readonly');
  assert.ok(readOnlyView, '启用包应保留只读组件行');
  assert.equal(readOnlyView.showToggle, true, '只读行在启用包仍显示组件开关');
  assert.equal(readOnlyView.toggle, false, '只读行开关应禁用');
  assert.equal(readOnlyView.settings, true, '只读不影响独立设置入口');
  const dupViews = toggleViews.filter((entry) => entry.component.rowId === 'dup');
  assert.equal(dupViews.length, 2, '启用包应保留重复组件行供歧义判定');
  for (const dupView of dupViews) {
    assert.equal(dupView.showToggle, true, '启用包重复行仍显示组件开关');
    assert.equal(dupView.toggle, false, '启用包空 entryId 重复行开关应禁用');
    assert.equal(dupView.settings, false, '重复组件行设置入口应因歧义关闭');
  }
  toggleHost.openComponentSettings('no-entry');
  assert.equal(toggleHost.componentDetail, true, '开关禁用的空 entryId 行仍可独立打开设置');
  assert.equal(toggleHost.activeConfigRowId, 'no-entry', '独立设置入口应记录活动行');
  toggleHost.componentDetail = false;
  toggleHost.activeConfigRowId = '';
  toggleHost.openComponentSettings('beta');
  assert.equal(toggleHost.componentDetail, false, '无设置入口的行不得打开详情');
  assert.equal(toggleHost.activeConfigRowId, '', '无设置入口的行不得设置活动行');
  const ambiguousBundle = Object.assign({}, bundle, { enabled: true, components: [
    { rowId: 'alpha', entryId: 'alpha', module: '' }
  ] });
  const ambiguousHost = makeHost({ bundles: [ambiguousBundle], plugins: [liveAlpha, Object.assign({}, liveAlpha)] });
  ambiguousHost.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha']));
  const ambiguousView = ambiguousHost.bundleComponentState(ambiguousBundle).find((entry) => entry.component.rowId === 'alpha');
  assert.ok(ambiguousView, '启用包应保留 live 歧义组件行');
  assert.equal(ambiguousView.showToggle, true, 'live 歧义时启用包仍显示组件开关');
  assert.equal(ambiguousView.toggle, false, 'live 歧义时组件开关应禁用');
  assert.equal(ambiguousView.settings, true, 'live 歧义不影响独立设置入口');
  const forgeComponents = [{ rowId: worktree, entryId: '', module: '@deepseek-ai/dsh-experimental-worktree' }];
  const forgeDisabled = makeHost({ detailName: forgeBundle, optionalNamespaces: [worktree],
    bundles: [{ id: forgeBundle, installed: true, enabled: false, availability: '', components: forgeComponents }] });
  forgeDisabled.openComponentSettings(worktree);
  assert.equal(forgeDisabled.componentDetail, false, '停用 Worktree 专用路径不得打开');
  assert.equal(forgeDisabled.worktreeVisited, false, '停用 Worktree 不设置专用标记');
  assert.equal(forgeDisabled.bundleConfigRowConfigurable(forgeDisabled.bundles[0], worktree), false,
    'Worktree 同名通用行也不得绕过');
  const forgeEnabled = makeHost({ detailName: forgeBundle, optionalNamespaces: [worktree],
    bundles: [{ id: forgeBundle, installed: true, enabled: true, availability: '', components: forgeComponents }] });
  forgeEnabled.openComponentSettings(worktree);
  assert.equal(forgeEnabled.componentDetail, true, '启用 Worktree 专用路径应可打开');
  assert.equal(forgeEnabled.worktreeVisited, true, '启用 Worktree 走专用路径');
  assert.equal(forgeEnabled.activeConfigRowId, '', 'Worktree 专用路径不占用通用配置行');
  host.thirdParty = false; assert.equal(host.bundleConfigRowConfigurable(bundle, 'alpha'), false, '非第三方环境不可配置');
  const noThirdParty = makeHost({ thirdParty: false, bundles: [disabledBundle] });
  noThirdParty.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha']));
  assert.deepEqual(Array.from(noThirdParty.bundleConfigRows), [], '无第三方总门控应拒绝停用包含法行回报');
  assert.equal(noThirdParty.restored, 0);
  host.thirdParty = true;
  const noManage = makeHost({ manage: false, bundles: [disabledBundle] });
  noManage.acceptBundleConfigRows('@demo/pkg', 6, json(['alpha']));
  assert.deepEqual(Array.from(noManage.bundleConfigRows), [], '无宿主管理权限不得接受行回报');
  assert.equal(noManage.bundleConfigRowConfigurable(disabledBundle, 'alpha'), false, '无宿主管理权限不可配置');
  assert.equal(noManage.restored, 0);
  disabledHost.manage = false;
  assert.equal(disabledHost.bundleConfigRowConfigurable(disabledBundle, 'alpha'), false, '失去宿主管理权限后已有行也不可打开');
  disabledHost.manage = true;
  host.active = false;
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
  for (const state of [{ bundles: [] },
    { bundles: [{ id: '@demo/pkg', installed: false, enabled: false, components: [] }] },
    { bundles: [{ id: '@demo/pkg', installed: true, enabled: true, availability: 'missing', components: [] }] },
    { thirdParty: false }]) {
    const revoked = makeHost(Object.assign({ bundleConfigRows: ['alpha'], activeConfigRowId: 'alpha', componentDetail: true }, state));
    revoked.acceptBundleConfigRows('@demo/pkg', 6, json(['beta']));
    assert.deepEqual(Array.from(revoked.bundleConfigRows), [], '缺失/已撤销/文件缺失/非第三方环境应撤销行');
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
