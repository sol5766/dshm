// Replay the actual workspace menu callbacks without ArkUI, a filesystem picker, or a Host.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

function play(methods) {
  const events = [], timers = new Map(), pending = [];
  let serial = 0;
  const KeyCode = Object.fromEntries(['DPAD_DOWN', 'DPAD_UP', 'MOVE_HOME', 'MOVE_END', 'ESCAPE', 'ENTER', 'SPACE']
    .map(k => ['KEYCODE_' + k, k]));
  const picker = runInNewContext(stripTypeScriptTypes('new (class Picker {\n' + methods + '\n})()'), {
    KeyType: { Down: 1 }, KeyCode, ScrollAlign: { AUTO: 1 },
    setTimeout(fn) { timers.set(++serial, fn); return serial; },
    clearTimeout(id) { timers.delete(id); },
    desktopWorkspacePickerEntries: rows => rows.map(row => ({ row, suffix: '' })),
    desktopWorkspacePickerSearchKeys: entry => entry.row.title,
    loadDesktopPluginComponentSearch: () => ({
      then(resolve) { pending.push(() => resolve(keys => query =>
        keys.flatMap((k, i) => k.includes(query) ? [i] : []))); return { catch() {} }; }
    })
  });
  const rows = ['a', 'b'].map(id => ({ id, title: id, path: '/' + id }));
  const snapshot = { owner: 'one', disabled: false, ready: true, loading: false, selectedId: 'b',
    directoryAvailable: false, rows };
  Object.assign(picker, {
    snapshot, opened: false, menuSerial: 0, entriesRevision: 0, searchRevision: 0, query: '', hoveredRow: '',
    onPick(id) { events.push(id); }, onAdd() { events.push('add'); },
    scroller: { scrollToIndex(i) { assert.ok(i >= 0 && i < picker.visibleRows.length); } },
    getUIContext: () => ({ getFocusController: () => ({ requestFocus: key => events.push('focus-' + key) }) })
  });
  const open = () => { picker.requestOpen(true); return picker.menuSerial; };
  const key = (keyCode, search = false) => picker.popupKey({ type: 1, keyCode }, picker.menuSerial, search);
  const fire = () => { for (const fn of timers.values()) fn(); timers.clear(); };
  picker.aboutToAppear();
  const first = open();
  const old = picker.visibleRows[0];
  const hide = picker.menuStateHandler(first);
  assert.equal(picker.highlighted, -1);
  key('DPAD_UP', true);
  assert.equal(picker.highlighted, 1, 'no add permission');
  key('DPAD_DOWN');
  assert.equal(picker.highlighted, 0);
  key('MOVE_END');
  assert.equal(picker.highlighted, 1);
  picker.submit(first);
  assert.deepEqual(events.splice(0), ['a'], 'search submit picks first, not selected or highlighted');
  assert.equal(picker.entries.length, 0);
  fire();
  assert.equal(events.length, 0);

  snapshot.directoryAvailable = true;
  const menu = open();
  hide({ isVisible: false });
  picker.hoverRow('add', true, first);
  picker.changeQuery('b', first);
  picker.submit(first);
  picker.choose('a', old, first);
  picker.add(first);
  assert.equal(picker.opened, true, 'late close');
  assert.equal(picker.hoveredRow, '');
  assert.equal(picker.query, '');
  assert.equal(events.length, 0);
  picker.changeQuery('a', menu);
  key('DPAD_UP', true);
  assert.equal(picker.highlighted, -1, 'pending search');
  picker.submit(menu);
  pending.shift()();
  key('DPAD_DOWN', true);
  assert.equal(picker.highlighted, 0, 'first down must not reach Add');
  fire();
  assert.deepEqual(events.splice(0), ['focus-desktopWorkspacePickerRow-a']);
  key('DPAD_DOWN');
  assert.equal(picker.highlighted, 1);
  snapshot.directoryAvailable = false;
  picker.snapshotChanged();
  assert.equal(picker.highlighted, -1);
  picker.add(menu);
  picker.changeQuery('missing', menu);
  key('DPAD_UP', true);
  picker.submit(menu);
  assert.equal(picker.highlighted, -1);
  assert.equal(events.length, 0);
  picker.changeQuery('', menu);
  picker.hoverRow('row-a', true, menu);
  key('ESCAPE');
  fire();
  assert.deepEqual(events.splice(0), ['focus-desktopWorkspaceLandingPicker']);

  const third = open();
  const before = picker.visibleRows[0];
  snapshot.rows = [{ ...rows[0], path: '/changed' }, rows[1]];
  picker.choose('a', before, third);
  picker.snapshotChanged();
  picker.choose('a', before, third);
  assert.equal(events.length, 0, 'same id, different location');
  picker.changeQuery('b', third);
  snapshot.owner = 'two';
  picker.changeQuery('', third);
  assert.equal(picker.query, 'b', 'owner switched before watcher');
  picker.snapshotChanged();
  const fourth = open();
  pending.shift()();
  assert.equal(picker.visibleRows.length, 2, 'old async search');
  const copy = structuredClone(picker.visibleRows[0]);
  picker.choose('a', copy, fourth);
  picker.choose('a', copy, fourth);
  assert.deepEqual(events.splice(0), ['a'], 'equivalent ArkUI proxies must pick once');

  snapshot.rows = [];
  open();
  assert.equal(picker.opened, false);
  snapshot.directoryAvailable = true;
  open();
  assert.deepEqual(events.splice(0), ['add']);
  snapshot.ready = false;
  snapshot.loading = true;
  const loading = open();
  picker.activateAddFromKey({ type: 1, keyCode: 'SPACE' }, loading);
  snapshot.ready = true;
  picker.snapshotChanged();
  assert.deepEqual(events.splice(0), ['add'], 'no duplicate add when the pending list settles');
  snapshot.rows = rows;
  open();
  key('DPAD_UP', true);
  picker.aboutToDisappear();
  fire();
  open();
  assert.equal(picker.opened, false);
  assert.deepEqual(events, []);

  picker.aboutToAppear();
  picker.importField = true;
  picker.openRequest = { version: 4, focusSearch: true };
  picker.openRequested();
  assert.equal(picker.opened, false, 'an external landing request cannot open the import menu');
  assert.equal(picker.opensMenu({ type: 1, keyCode: 'ENTER' }), true);
  open();
  assert.equal(picker.opensMenu({ type: 1, keyCode: 'ENTER' }), false);
  key('ESCAPE'); fire();
  assert.deepEqual(events.splice(0), ['focus-desktopImportWorkspacePicker']);
  picker.requestOpen(false);
  picker.choose('b', picker.visibleRows[1], picker.menuSerial);
  assert.deepEqual(events, [], 'a missing import callback must never select a landing session');
  picker.onImportPick = (id, path) => events.push([id, path]);
  const imported = open();
  picker.choose('a', picker.visibleRows[0], imported);
  fire();
  assert.deepEqual(events.splice(0), [['a', '/a'], 'focus-desktopImportWorkspacePicker']);
  picker.requestOpen(false);
  assert.equal(picker.keyboard, false);
  picker.choose('b', picker.visibleRows[1], picker.menuSerial);
  fire();
  assert.deepEqual(events.splice(0), [['b', '/b']]);
  open(); key('ESCAPE'); snapshot.owner = 'three'; fire();
  assert.deepEqual(events, [], 'do not restore focus to a different host');
  snapshot.rows = []; snapshot.ready = false; snapshot.loading = true;
  open(); snapshot.ready = true; picker.snapshotChanged();
  assert.deepEqual(events, [], 'late empty result does not trigger an unsolicited directory chooser');
  open(); assert.deepEqual(events.splice(0), ['add']);
  snapshot.rows = rows;
  const add = open();
  picker.add(add); picker.add(add);
  assert.deepEqual(events.splice(0), ['add']);
  open(); key('ESCAPE'); picker.aboutToDisappear(); fire();
  assert.deepEqual(events, [], 'a dismissed dialog cannot steal focus');
}

// A button can be clicked after its parent's rows changed but before its @Prop refresh.
// Carry the original path through the actual dialog callback, not just the reused ID.
function checkImportBinding(root, methods, selfTest) {
  const read = name => readFileSync(join(root, 'entry/src/main/ets/desktop/DesktopChatImport' + name + '.ets'), 'utf8')
    .replaceAll('\r\n', '\n');
  const ui = read(''), session = read('Session');
  const props = ui.match(/DesktopWorkspacePicker\((\{\s*importField:\s*true,[\s\S]*?\})\)/)?.[1];
  assert.ok(props && props.includes('onImportPick:'));
  assert.match(ui, /@ObjectLink session: DesktopChatImportSession/);
  assert.match(session, /@Observed\s+export class DesktopChatImportSession/);
  const code = [session, 'class Dialog { field() { return ' + props + '; } }',
    'class Picker {', methods, '}', '({Dialog, Picker, DesktopChatImportSession})'].join('\n')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '').replace(/^@Observed$/gm, '');
  const check = program => {
    const { Dialog, Picker, DesktopChatImportSession } = runInNewContext(stripTypeScriptTypes(program), { clearTimeout() {} });
    let row = { id: 'same', title: 'Old', path: '/old' };
    const binding = { visit: 1, rows: () => [row], current: () => true, selected: () => '', directory: () => '' };
    const model = new DesktopChatImportSession(binding, { account: false });
    const dialog = Object.assign(new Dialog(), { session: model });
    const menu = () => Object.assign(new Picker(), dialog.field(), {
      active: true, opened: true, openOwner: model.picker.owner, menuSerial: 1, visibleRows: [{ row }]
    });
    const stale = menu();
    row = { ...row, title: 'New', path: '/new' };
    model.refreshRows();
    stale.choose(row.id, stale.visibleRows[0], 1);
    assert.equal(model.picker.selectedId, '', 'retained menu must reject a replacement path');
    const live = menu();
    live.choose(row.id, live.visibleRows[0], 1);
    assert.equal(model.picker.selectedId, row.id);
    assert.equal(dialog.field().selectedTitle, row.title);
    assert.notEqual(dialog.field().snapshot, live.snapshot, 'replace the snapshot to trigger @Prop');
  };
  check(code);
  if (selfTest) {
    const mutant = code.replace('old.path !== expectedPath || ', '');
    assert.notEqual(mutant, code);
    assert.throws(() => check(mutant), assert.AssertionError);
  }
}

export function checkWorkspacePickerEvents(root, selfTest) {
  const source = readFileSync(join(root, 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets'), 'utf8')
    .replaceAll('\r\n', '\n');
  const start = source.indexOf('  private opensMenu(');
  const methods = source.slice(source.indexOf('  aboutToAppear()'), source.indexOf('  @Builder')) +
    source.slice(start, source.indexOf('\n  }', start) + 4);
  play(methods);
  checkImportBinding(root, methods, selfTest);
  if (!selfTest) return;
  const mutations = [
    ['this.onImportPick?.(id, source.row.path); return;', 'this.onImportPick?.(id, source.row.path);'],
    ['this.onImportPick?.(id, source.row.path)', "this.onImportPick?.(id, '')"],
    ["this.importField ? 'desktopImportWorkspacePicker' : 'desktopWorkspaceLandingPicker'", "'desktopWorkspaceLandingPicker'"],
    ['this.importField && this.keyboard', 'false'],
    ['this.snapshot.owner !== owner || ', ''],
    [' || (this.importField && !gesture)', ''],
    ['!this.importField && this.openRequest.version', 'this.openRequest.version'],
    ['(this.addVisible() ? 1 : 0)', '1'],
    ['this.menuSerial === menu &&', ''],
    ['this.openOwner === this.snapshot.owner &&', ''],
    ['!event.isVisible && this.opened && this.menuSerial === menu', '!event.isVisible'],
    ['count === 0 || this.searchPending', 'count === 0'],
    ['this.visibleRows[0]', 'this.visibleRows[this.highlighted]'],
    ['source.row.path !== current.row.path', 'false'],
    ['row.path === current.row.path', 'true'],
    ['this.focusHighlighted();\n      return true;', 'return true;'],
    ['this.close(true); return true;', 'this.close(false); return true;']
  ];
  for (const [anchor, replacement] of mutations) {
    const mutant = methods.replace(anchor, replacement);
    assert.notEqual(mutant, methods, anchor);
    assert.throws(() => play(mutant), { code: 'ERR_ASSERTION' }, anchor);
  }
  console.log('PASS workspace menu event mutations ' + mutations.length);
}
