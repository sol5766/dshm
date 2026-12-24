// rc.4 registers individual General rows, not an entire settings schema.
// Replay the native projection in memory without requiring a packed runtime.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const busy = 'ui-conversation.busyEnter';
const uploads = 'ui-conversation.maxConcurrentFileUploads';
const overrides = 'general-other-overrides';

function method(source, name) {
  const start = source.indexOf('  private ' + name + '(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, name);
  return source.slice(start, end + 4);
}

function replay(source) {
  const methods = ['syncCuratedGroups', 'busyItems', 'otherGroups', 'displayGroupVisible',
    'displayRowAfterPermission', 'displayRowAfterTranscript', 'displayRowAfterRecommendations',
    'displayRowAfterCodingTools', 'previewVisible'].map(name => method(source, name));
  const page = runInNewContext(stripTypeScriptTypes('new (class General {\n' + methods.join('\n') + '\n})()'), {
    SettingKind: { CHOICE: 'choice', TEXT: 'text' }, GENERAL_OTHER_OVERRIDES: overrides,
    DESKTOP_THEME_NS: 'ui-theme', RECOMMENDATIONS_KEY: 'action-cards.enabled',
    DESKTOP_LANGUAGE_PREFERENCE_KEY: 'locale.preference', isDesktopLanguagePreference: key => key === 'locale.preference',
    hasDesktopLanguagePreference: items => items.length > 0
  });
  Object.assign(page, { desktopShortcuts: true, codingTools: { available: false }, curatedBusyItems: [] });
  const choice = { key: busy, kind: 'choice', choices: [{ value: 'queue' }, { value: 'steer' }],
    userSet: false, textValue: 'queue', hostWritable: true, readOnly: false };
  const limit = { key: uploads, kind: 'text', userSet: false, textValue: '2' };
  const conversation = (...items) => ({ title: 'ui-conversation', items });
  const existing = { title: overrides, items: [{ key: 'plugin.custom', kind: 'text', userSet: true }] };
  const groups = [conversation(choice, limit), existing];
  const original = JSON.stringify(groups);
  const keys = items => Array.from(items, item => item.key).sort();
  page.groups = groups;
  page.syncCuratedGroups();
  const first = page.busyItems();
  assert.equal(first, page.curatedBusyItems);
  assert.deepEqual(keys(first), [busy]);
  assert.deepEqual(keys(page.otherGroups().flatMap(group => group.items)), ['plugin.custom']);
  assert.ok(!page.otherGroups().some(group => group.title === 'ui-conversation'));
  assert.equal(page.busyItems(), first, 'reuse the cached projection');
  page.desktopShortcuts = false;
  assert.equal(page.otherGroups(), groups, 'non-desktop reuses groups identity when no group is empty');
  const empty = { title: 'empty-outlet', items: [] };
  page.groups = [conversation(choice), empty, existing];
  assert.deepEqual(page.otherGroups().map(group => group.title), ['ui-conversation', overrides],
    'empty groups stay hidden outside desktop (GeneralSection empty outlet rule)');
  page.groups = groups;
  assert.deepEqual(keys(page.busyItems()), []);
  page.codingTools.available = true;
  assert.deepEqual(keys(page.otherGroups()[0].items), [busy, uploads], 'retain both rows outside desktop');
  assert.deepEqual(keys(page.busyItems()), []);
  page.codingTools.available = false;
  assert.equal(JSON.stringify(groups), original, 'input descriptors must stay untouched');
  page.desktopShortcuts = true;
  assert.deepEqual(keys(page.busyItems()), [busy]);
  const saved = { ...limit, textValue: '5', userSet: true };
  const changed = { ...choice, textValue: 'steer', userSet: true, readOnly: true, hostWritable: false };
  for (const keep of [false, true]) {
    page.groups = [conversation(changed, saved), ...(keep ? [existing] : [])];
    const cards = page.otherGroups();
    assert.equal(cards.length, 1, 'merge explicit overrides into one group');
    assert.equal(cards[0].title, overrides);
    assert.deepEqual(keys(cards[0].items), keep ? ['plugin.custom', uploads] : [uploads]);
    assert.equal(cards[0].items.find(item => item.key === uploads).textValue, '5');
    assert.deepEqual(keys(page.busyItems()), [busy]);
    assert.equal(page.busyItems()[0].textValue, 'steer');
    assert.equal(page.busyItems()[0].readOnly, true);
  }
  page.groups = [conversation(limit)];
  assert.equal(page.otherGroups().length, 0, 'no heading for an empty group');
  assert.deepEqual(keys(page.busyItems()), []);
  // Only the recommendation is served. It must keep the card visible, and
  // provide a divider after a transcript entry if that entry appears later.
  page.chatPreferenceItems = () => [];
  page.usesTranscriptRows = () => false;
  page.permissionServed = false;
  assert.equal(page.displayGroupVisible(), false);
  page.recommendationDocument = { value: { enabled: false } };
  assert.equal(page.displayGroupVisible(), true);
  assert.equal(page.displayRowAfterTranscript(), true);
  assert.equal(page.displayRowAfterRecommendations(), false);
  // A late preview descriptor removes only its own generic override, even if
  // the groups reference did not change. Withdrawal must restore that override.
  const preview = 'ui-sidebar-documentpreview.newFilePreview';
  page.groups = [{ title: overrides, items: [...existing.items, { key: preview, userSet: true }] }];
  assert.deepEqual(keys(page.otherGroups()[0].items), ['plugin.custom', preview]);
  page.previewDocument = { value: { newFilePreview: false } };
  assert.deepEqual(keys(page.otherGroups()[0].items), ['plugin.custom']);
  assert.equal(page.displayRowAfterRecommendations(), true);
  page.previewDocument = undefined;
  assert.deepEqual(keys(page.otherGroups()[0].items), ['plugin.custom', preview]);
  page.groups = [conversation({ ...choice, kind: 'text' })];
  assert.deepEqual(keys(page.busyItems()), [], 'a non-choice descriptor cannot drive the busy selector');
  assert.equal(JSON.stringify(groups), original);
}

function checkOrder(source) {
  const ui = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const interaction = method(ui, 'interactionBlock');
  const display = method(ui, 'displayBlock');
  const placement = (text, names) => {
    let last = -1;
    for (const name of names) {
      const index = text.indexOf(name);
      assert.ok(index > last, name + ' must be present in WebUI registration order');
      last = index;
    }
  };
  placement(interaction, ['ForEach(this.busyItems()', 'SettingRow({', 'desktopBusySend: true',
    'this.onPickChoice(', "ForEach(this.chatPreferenceItems('ui-chat.linkOpening')", 'DesktopShortcutSettingsRow({']);
  placement(display, ['DesktopTranscriptPreferences({', 'DesktopRecommendationPreference({',
    'divider: this.displayRowAfterRecommendations()', 'this.codingToolsRow()',
    "this.chatPreferenceRow('ui-chat.performanceUsage')", 'this.previewRow()']);
  assert.equal(ui.split('DesktopRecommendationPreference({').length - 1, 1, 'no second recommendation card');
}

function busyMenu(source) {
  const names = ['busySendRows', 'busySendValue', 'busySendChoices', 'choiceWritable'];
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n' +
    names.map(name => method(source, name)).join('\n') + '\n})()'));
  const writes = [];
  const choice = { key: busy, textValue: 'queue', choices: [{ value: 'queue' }, { value: 'steer' }],
    hostWritable: true, readOnly: false };
  Object.assign(page, { item: choice, active: true, sourceOwner: 'alpha', busySendLabel: v => v,
    onPickChoice: (...args) => writes.push(args) });
  const select = page.busySendRows()[1].action;
  page.sourceOwner = 'beta';
  select();
  page.sourceOwner = 'alpha';
  choice.textValue = 'steer';
  const previous = page.busySendRows()[0].action;
  choice.textValue = 'queue';
  previous();
  choice.textValue = 'unsupported';
  select();
  choice.textValue = 'queue';
  choice.readOnly = true;
  select();
  choice.readOnly = false;
  page.active = false;
  select();
  assert.deepEqual(writes, []);
  page.active = true;
  page.busySendRows()[1].action();
  assert.deepEqual(writes, [[busy, 'queue', 'steer']]);
}

function sourceLifecycle(general) {
  const callbacks = [];
  const names = ['preferenceSourceChanged', 'pluginPoolChanged', 'queuePermissionReload', 'queueToggleReload'];
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n' +
    names.map(name => method(general, name)).join('\n') + '\n})()'), {
    setTimeout: fn => callbacks.push(fn),
  });
  let loads = 0;
  Object.assign(page, { active: true, desktopShortcuts: true, pluginPoolParked: true, writable: true,
    permissionServed: true, permissionView: {}, loadEpoch: 3, toggleReadEpoch: 2, previewToggleEpoch: 1,
    recommendationToggleEpoch: 0, uploadToggleEpoch: 0, permissionReloadTimer: -1, toggleReloadTimer: -1,
    previewSaving: true, previewDocument: {}, uploadDocument: {}, recommendationDocument: {},
    loadHostPreferences: () => { loads++; }, extensionVisibility: () => {} });
  page.preferenceSourceChanged();
  assert.equal(page.writable, false);
  assert.equal(page.previewSaving, false);
  for (const field of ['previewDocument', 'uploadDocument', 'recommendationDocument', 'permissionView']) {
    assert.equal(page[field], undefined, 'discard previous Host documents');
  }
  assert.equal(page.previewToggleEpoch, 2);
  page.queueToggleReload();
  assert.equal(callbacks.length, 0, 'no hidden timer');
  page.pluginPoolParked = false;
  page.pluginPoolChanged();
  page.queueToggleReload();
  page.pluginPoolChanged();
  assert.equal(callbacks.length, 1, 'one reload on resume');
  callbacks[0]();
  assert.equal(loads, 1);
}

function preferenceCopy(source) {
  const row = runInNewContext(stripTypeScriptTypes('new (class {\n' + method(source, 'localHintText') +
    '\n})()'), { $r: id => ({ id }) });
  const hintParts = [[{ id: 'app.string.settings_hint_host_key' }, 'ui-chat.performanceUsage'], ['min', '1']];
  row.resText = token => token.id;
  row.preferenceRow = true;
  const item = { key: 'ui-chat.performanceUsage', hintParts, hint: '' };
  assert.equal(row.localHintText(item), 'min 1', 'never append a Host key to a preference');
  row.preferenceRow = false;
  assert.ok(row.localHintText(item).includes(item.key), 'preserve schema diagnostics in ordinary rows');
}

export async function checkGeneralOrder(root, selfTest = false) {
  const source = readFileSync(join(root, 'entry/src/main/ets/view/SettingsGeneral.ets'), 'utf8').replaceAll('\r\n', '\n');
  replay(source);
  checkOrder(source);
  const row = readFileSync(join(root, 'entry/src/main/ets/view/SettingRow.ets'), 'utf8').replaceAll('\r\n', '\n');
  busyMenu(row);
  sourceLifecycle(source);
  preferenceCopy(row);
  if (selfTest) {
    assert.throws(() => sourceLifecycle(source.replace('this.previewDocument = undefined;', '')), /discard previous/);
    assert.throws(() => preferenceCopy(row.replace('this.preferenceRow || item.key', 'false || item.key')), /Host key/);
  }
  if (selfTest) {
    for (const guard of ['owner === this.sourceOwner', 'selected === this.item.textValue']) {
      assert.throws(() => busyMenu(row.replace(guard, 'true')), assert.AssertionError, guard);
    }
  }
  if (!selfTest) return;
  for (const [before, after] of [[busy, busy + 'Else'], ['item.userSet', 'true'], ['item.userSet', 'false'],
    ['this.curatedPreview === (this.previewDocument !== undefined)', 'true'],
    ['this.recommendationDocument !== undefined', 'false'], ['SettingKind.CHOICE', 'SettingKind.TEXT'],
    ["shortcuts && group.title === 'ui-conversation'", "group.title === 'ui-conversation'"],
    ['this.groups.filter((group: SettingGroup): boolean => group.items.length > 0)', 'this.groups']]) {
    const mutant = source.replaceAll(before, after);
    assert.ok(mutant !== source, before);
    assert.throws(() => replay(mutant), assert.AssertionError, before);
  }
  for (const [name, first, second] of [
    ['interactionBlock', 'this.busyItems()', "ForEach(this.chatPreferenceItems('ui-chat.linkOpening')"],
    ['displayBlock', 'DesktopRecommendationPreference({', 'this.codingToolsRow()']
  ]) {
    const original = method(source, name);
    const swapped = original.replaceAll(first, '__later__').replaceAll(second, first).replaceAll('__later__', second);
    assert.throws(() => checkOrder(source.replace(original, swapped)), assert.AssertionError, name);
  }
}
