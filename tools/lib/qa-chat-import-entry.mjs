import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

function replay(source) {
  const method = name => {
    const start = source.indexOf('  ' + name + '(');
    const end = source.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, name);
    return source.slice(start, end + 4);
  };
  const block = method('private dataBlock');
  const row = method('private ImportPreference');
  assert.match(source, /this\.dataBlock\(\)\s*if \(this\.desktopShortcuts && desktopNativePluginTarget/);
  assert.match(block, /space: 10[\s\S]*desktop_settings_data_group_title[\s\S]*this\.UploadPreference\(\)[\s\S]*Divider\(\)\.strokeWidth\(DESKTOP_HAIRLINE_BORDER\)[\s\S]*this\.ImportPreference\(\)[\s\S]*borderRadius\(Radius\.XL\)/);
  for (const token of ['Row({ space: 24 })', 'Column({ space: 4 })', 'DESKTOP_TYPE_SMALL_LINE',
    'DESKTOP_TYPE_BADGE_LINE', 'height(36)', 'minWidth: 58', 'left: 14, right: 14', 'borderRadius(Radius.M)',
    '.systemMaterial(this.importMaterial)', '.hoverEffect(HoverEffect.None)', 'app.color.desktop_surface_hover',
    'app.color.composer_selector_fill', '.focusBox(desktopFocusBox()).focusOnTouch(false)',
    '.accessibilityText(', '.accessibilityDescription(', '.onClick(this.importAction(this.importVisit, this.sourceOwner))']) {
    assert.ok(row.includes(token), token);
  }
  // Replay the actual group branches, replacing only ArkUI layout and paint operations.
  const group = block.split('\n').map(line => {
    const key = line.trimStart();
    if (key.startsWith('Column(')) return '{';
    if (key.startsWith('Text(')) return 'this.record("header");';
    if (key.startsWith('Divider(')) return 'this.record("divider");';
    return key.startsWith('.') ? '' : line;
  }).join('\n');
  const program = ['aboutToAppear', 'aboutToDisappear', 'private observeImport', 'private releaseImport',
    'private importAction'].map(method).join('\n') + '\n' + group;
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n' + program + '\n})()'), {
    clearTimeout() {}, readAppVersionText: () => 'fixture'
  });
  const logs = [], watches = [];
  let opened = 0, stopped = 0;
  const owner = {
    openImport() { opened++; },
    observeImport(listener) { watches.push(listener); return () => { stopped++; listener(true); }; }
  };
  Object.assign(page, {
    getUIContext: () => ({ getMediaQuery: () => ({ matchMediaSync: () => ({ on() {}, off() {} }) }) }),
    onWidthChange() {}, loadHostPreferences() {}, extensionVisibility() {}, settingsHost: owner,
    sourceOwner: 'a', importGeneration: 0, importSerial: 0, importVisit: 0, desktopShortcuts: true,
    record: text => logs.push(text), UploadPreference: () => logs.push('upload'), ImportPreference: () => logs.push('import')
  });
  const check = (...expected) => {
    logs.length = 0;
    page.dataBlock();
    assert.deepEqual(logs, expected);
  };
  const click = () => page.importAction(page.importVisit, page.sourceOwner);
  page.aboutToAppear(); check();
  const denied = click();
  watches[0](true); check('header', 'import');
  denied(); assert.equal(opened, 0);
  const first = click();
  page.uploadDocument = {};
  watches[0](true); check('header', 'upload', 'divider', 'import');
  first(); assert.equal(opened, 1);
  page.sourceOwner = 'b'; first(); assert.equal(opened, 1);
  page.sourceOwner = 'a'; page.settingsHost = {}; first(); assert.equal(opened, 1);
  page.settingsHost = owner; page.importHovered = true;
  watches[0](false); check('header', 'upload');
  assert.equal(page.importHovered, false);
  watches[0](true); first(); assert.equal(opened, 1, 'old grant cannot open a new visit');
  const current = click();
  current(); assert.equal(opened, 2);
  page.aboutToDisappear(); assert.equal(stopped, 1);
  current(); watches[0](true); check('header', 'upload');
  page.aboutToAppear(); watches[0](true); check('header', 'upload');
  watches[1](true); check('header', 'upload', 'divider', 'import');
  assert.equal(opened, 2, 'render, reactivation and authorization alone cannot open a dialog');
  page.aboutToDisappear();
  page.desktopShortcuts = false;
  page.aboutToAppear(); check(); assert.equal(watches.length, 2);
}

function verifyAccessFeed(json, source) {
  const code = (json + '\n' + source.replace(/^import .*$/gm, '')).replace(/^export /gm, '');
  const Feed = runInNewContext(stripTypeScriptTypes(code + '\nDesktopRemoteAccessFeed'));
  const streams = [], frames = [], errors = [];
  const feed = new Feed(sink => { streams.push(sink); return () => {}; });
  const listener = () => ({
    onItem(frame) { frames.push(JSON.parse(JSON.stringify(frame))); },
    onError(code) { errors.push(code); }, onEnd() {}
  });
  // rc.4 dsh-api-remote-access/src/types.ts:139–140. An owner never carries a grants array.
  const owner = { type: 'baseline', owner: true };
  const guest = { type: 'baseline', owner: false, grants: [] };
  feed.subscribe(listener());
  streams[0].onItem(owner);
  feed.subscribe(listener());
  assert.deepEqual(frames.splice(0), [owner, owner], 'late owner must pass the same strict shape as live owner');
  assert.equal(streams.length, 1);
  streams[0].onItem({ ...owner, grants: [] });
  assert.deepEqual(errors.splice(0), ['access/invalid-baseline', 'access/invalid-baseline']);
  feed.subscribe(listener());
  streams[0].onItem(owner);
  assert.deepEqual(frames, [], 'malformed and stale generations cannot grant owner');
  streams[1].onItem({ ...owner, extra: true });
  assert.deepEqual(errors.splice(0), ['access/invalid-baseline']);
  feed.subscribe(listener());
  assert.deepEqual(frames, [], 'do not normalize malformed owner payloads into valid ones');
  streams[2].onItem(guest);
  const grant = { resource: { kind: 'global' }, actions: ['deepseekChatImport/limits'] };
  streams[2].onItem({ type: 'upsert', grant });
  feed.subscribe(listener());
  assert.deepEqual(frames.at(-1), { ...guest, grants: [grant] });
  streams[2].onItem({ type: 'remove', resource: grant.resource });
  feed.subscribe(listener());
  assert.deepEqual(frames.at(-1), guest);
  streams[2].onEnd();
  frames.length = 0;
  feed.subscribe(listener());
  streams[3].onItem(owner);
  streams[3].onItem({ type: 'upsert', grant });
  assert.deepEqual(errors.splice(0), ['access/invalid-owner-frame']);
  feed.subscribe(listener());
  assert.deepEqual(frames, [owner], 'an invalid incremental frame cannot leave owner cached');
}

export function checkChatImportEntry(root, selfTest) {
  const read = file => readFileSync(join(root, 'entry/src/main', file), 'utf8').replaceAll('\r\n', '\n');
  const source = read('ets/view/SettingsGeneral.ets');
  const access = read('ets/desktop/DesktopGeneralHostPreferences.ets');
  assert.ok(access.includes('observeImport?: (listener: (visible: boolean) => void) => () => void;'));
  assert.ok(access.includes('openImport?: () => void;'));
  for (const locale of ['base', 'en_US']) {
    const rows = JSON.parse(read('resources/' + locale + '/element/desktop_session_import_entry.json')).string;
    assert.equal(rows.length, 4);
    for (const row of rows) assert.ok(row.value.trim() && source.includes('app.string.' + row.name));
  }
  replay(source);
  const json = readFileSync(join(root, 'connection/src/main/ets/protocol/JsonValue.ets'), 'utf8');
  const feed = read('ets/desktop/DesktopRemoteAccessFeed.ets');
  verifyAccessFeed(json, feed);
  if (!selfTest) return;
  for (const token of ['if (!owner) { snapshot.grants', 'fields.length !== 2 || ', 'this.owner === true || ']) {
    const mutant = feed.replace(token, token.startsWith('if') ? '{ snapshot.grants' : '');
    assert.notEqual(mutant, feed);
    assert.throws(() => verifyAccessFeed(json, mutant), assert.AssertionError, token);
  }
  for (const [before, after] of [
    ['generation === this.importGeneration', 'true'], ['visit !== this.importVisit', 'false'],
    ['source !== this.sourceOwner', 'false'], ['owner !== this.settingsHost', 'false'],
    ['this.releaseImport();', ''], ['this.ImportPreference()', 'this.UploadPreference()'],
    ['.onClick(this.importAction(this.importVisit, this.sourceOwner))', '.onClick(this.onOpenDiagnostics)']
  ]) {
    assert.ok(source.includes(before), before);
    assert.throws(() => replay(source.replace(before, after)), assert.AssertionError, before);
  }
}
