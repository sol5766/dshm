// rc.4 registry/display.ts and AgentPresetSection.tsx. Exercise ArkTS copy and grouping against both locale sets.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ids = ['standard', 'chat', 'ptc', 'minimal', 'cordis'];

function check(read, display, cards, help, locale) {
  const resources = new Map();
  for (const file of ['desktop_agent_preset', 'desktop_preset_guide']) {
    const table = JSON.parse(read('resources/' + locale + '/element/' + file + '.json')).string;
    for (const { name, value } of table) resources.set('app.string.' + name, value);
  }
  function $r(key) {
    assert.ok(resources.get(key)?.trim(), 'missing preset resource ' + key);
    return resources.get(key);
  }
  const functions = display.slice(display.indexOf('const PRESET_COPY:'), display.indexOf('@Component'));
  const guides = help.slice(help.indexOf('const GUIDES:'), help.indexOf('@Component'));
  const methods = cards.slice(cards.indexOf('private desktopBuiltIn('), cards.indexOf('private async makeDefault('));
  const code = (functions + guides).replaceAll('export function ', 'function ') +
    'class Presets { ' + methods + ' }\n' +
    '({ Presets, desktopAgentPresetName, desktopAgentPresetDescription, displayDescription, desktopPresetGuideCopy, desktopPresetGuideExamples })';
  const api = runInNewContext(stripTypeScriptTypes(code), { $r });
  const page = new api.Presets();
  page.presets = ids.map(id => ({ id, name: '', description: '' }));
  page.presets.splice(1, 0, { id: 'my-agent', name: 'My preset', description: 'Original' });
  assert.deepEqual(Array.from(page.desktopPresetRows(true), row => row.id), ids, 'built-in roster and order');
  assert.deepEqual(Array.from(page.desktopPresetRows(false), row => row.id), ['my-agent']);
  for (const id of ids) {
    assert.equal(api.desktopAgentPresetName(id), $r('app.string.desktop_agent_preset_' + id));
    const description = $r('app.string.desktop_agent_preset_' + id + '_description');
    assert.equal(api.desktopAgentPresetDescription(id, undefined, ''), description, 'shipped description ' + id);
    assert.equal(api.displayDescription({ id }), description);
    const info = api.desktopPresetGuideCopy(id);
    assert.ok(info?.intro && info.explanation, 'preset guide ' + id);
    assert.ok(api.desktopPresetGuideExamples(info.usage).length > 0, 'preset examples ' + id);
  }
  assert.equal(api.desktopAgentPresetName('chat'), locale === 'base' ? '聊天模式' : 'Chat mode');
  assert.equal(page.desktopBuiltIn({ id: 'chat', name: 'My chat' }), false, 'named declaration is custom');
  assert.equal(api.desktopAgentPresetName('chat', 'My chat'), 'My chat');
  assert.equal(api.desktopAgentPresetDescription('chat', 'My chat', 'User copy'), 'User copy');
  assert.equal(api.desktopAgentPresetDescription('new-agent', undefined, ''), $r('app.string.desktop_agent_preset_no_description'));
  const details = cards.slice(cards.indexOf('private PresetCardDetails('));
  assert.ok(details.includes('.fontWeight(600).fontColor($r(\'app.color.desktop_surface_label_primary\')).flexShrink(1)'),
    'title color and intrinsic width');
  assert.ok(details.includes('if (this.desktopViewer || p.description.length > 0)') &&
    details.includes('desktopAgentPresetDescription(p.id, p.name || undefined, p.description)'), 'desktop description binding');
  const keySource = cards.match(/\(row: AgentPresetRow\): string => (JSON\.stringify\(.*\))\)/)?.[1];
  assert.ok(keySource, 'missing card update key');
  const key = runInNewContext('row => ' + keySource);
  const row = { id: 'my-agent', name: 'One', description: 'Text' };
  for (const field of ['name', 'description', 'broken', 'isDefault']) {
    assert.notEqual(key(row), key({ ...row, [field]: 'new' }), 'stale card ' + field);
  }
}

export function checkPresetCopyStates(root, selfTest) {
  const read = path => readFileSync(join(root, 'entry/src/main', path), 'utf8').replaceAll('\r\n', '\n');
  const picker = read('ets/desktop/DesktopAgentPresetPicker.ets');
  const guide = read('ets/desktop/DesktopPresetGuide.ets');
  const settings = read('ets/view/SettingsPresets.ets');
  for (const locale of ['base', 'en_US']) check(read, picker, settings, guide, locale);
  if (selfTest) {
    const verify = (display = picker, cards = settings, help = guide) => check(read, display, cards, help, 'base');
    assert.throws(() => verify(picker.replace("id: 'chat'", "id: 'other'")), /built-in roster/);
    assert.throws(() => verify(picker.replace('copy?.description ??', '')), /shipped description/);
    assert.throws(() => verify(picker, settings.replace('!row.name && ', '')), /named declaration/);
    assert.throws(() => verify(picker, settings.replace('this.desktopViewer || p.description', 'p.description')), /desktop description/);
    assert.throws(() => verify(picker, settings.replace('fontWeight(600).fontColor', 'fontWeight(600).oldColor')), /title color/);
    assert.throws(() => verify(picker, settings.replace('row.name, row.description,', 'row.name,')), /stale card/);
    assert.throws(() => verify(picker, settings, guide.replace("id: 'chat'", "id: 'other'")), /preset guide/);
  }
  console.log('PASS preset cards, descriptions, guide and picker in both locales' + (selfTest ? ' + 7 mutations' : ''));
}
