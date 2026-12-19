import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

function part(text, start, stop) {
  const a = text.indexOf(start);
  const b = text.indexOf(stop, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return text.slice(a, b);
}

export function checkWorkspaceRowCost(root, selfTest = false) {
  const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  const source = read('entry/src/main/ets/pages/DesktopWorkspace.ets');
  const helper = (file, name) => part(read('entry/src/main/ets/desktop/' + file + '.ets'), 'function ' + name + '(', '\n}') + '\n}';
  const helpers = [
    read('connection/src/main/ets/protocol/JsonValue.ets').replace(/^export /gm, ''),
    helper('DesktopWorkbenchSeed', 'desktopWorkbenchSeedHasSession'),
    helper('DesktopScheduleCatalog', 'desktopScheduleTaskCountsEqual'),
    helper('DesktopSidebarStatus', 'desktopRunningSidebarChildren')
  ].join('\n');
  function replay(text) {
    const methods = ['workspaceContainsCurrent', 'workbenchSessionId', 'sameArchivedIds']
      .map(name => part(text, '  private ' + name + '(', '\n  }') + '\n  }').join('\n');
    const code = [
      helpers, 'class Pane {', part(text, '  private readonly workspacePositions:', '\n'), methods,
      'reset() {', part(text, '    this.attachments = [];\n    this.workspacePositions.clear();', '    this.codingTools ='), '}',
      'update(workspaces, sessions) { const selection = {};',
      part(text, '    const byMember = new Map<string, DesktopWorkspaceGroup>();', '    if (selection !== undefined)'), '}',
      'snapshot(snapshot) { const priorPins = new Set();',
      part(text, '      const newPins = this.ready ?', '      this.collectSidebarAttention();'), '}',
      '}\nnew Pane()'
    ].join('\n');
    const p = runInNewContext(stripTypeScriptTypes(code), { $r: id => id });
    let reads = 0, seeds = 0, writes = 0;
    const seed = { sessionId: 'a', sessionIds: new Set(['a', 'b']) };
    Object.assign(p, { ready: false, sessionId: '', seedSelection: 'b', visibleGroups: [], archivedIds: new Set(['b']),
      runningSidebarChildren: new Map(), workbenchSeedModel() { seeds++; return seed; }, reconcileStoredLocalResume() {} });
    const row = id => ({ id });
    const group = (id, ...sessionIds) => ({ id, sessionIds, title: 'same title' });
    p.update([group('A', 'a'), group('A', 'b'), group('B', 'a'), group('C', 'c')], ['a','b','c'].map(row));
    assert.equal(p.workspaceContainsCurrent('A'), false, 'duplicate group: first wins');
    assert.equal(p.workspaceContainsCurrent(''), false);
    p.seedSelection = 'missing';
    assert.equal(p.workspaceContainsCurrent('A'), true, 'seed fallback, source not visible rows');
    assert.equal(p.workspaceContainsCurrent('B'), false, 'duplicate member');
    p.ready = true; p.sessionId = 'c'; p.chat = { sessionId: 'a' };
    assert.ok(p.workspaceContainsCurrent('A') && p.workspaceContainsCurrent('C'), 'chat and selection');
    const size = 128;
    const groups = Array.from({ length: size }, (_, i) => group('g' + i, ...Array.from({ length: 16 }, (_, j) => i + '/' + j)));
    p.update(groups, groups.flatMap(g => g.sessionIds.map(row)));
    assert.equal(p.workspacePositions.size, size);
    for (const group of p.groups) {
      const id = group.id;
      Object.defineProperty(group, 'id', { get() { reads++; return id; } });
    }
    seeds = 0;
    for (const g of groups) assert.equal(p.workspaceContainsCurrent(g.id), false);
    assert.ok(reads <= size * 2 && seeds <= size, 'linear lookup budget');
    p.reset();
    assert.equal(p.workspacePositions.size, 0, 'host reset');
    for (const key of ['archivedIds', 'runningSidebarChildren']) {
      let value = p[key];
      Object.defineProperty(p, key, { get: () => value, set(next) { writes++; value = next; } });
    }
    const snapshot = { archivedIds: ['a','b'], pinned: [], unlistedRunning: ['x'],
      sessions: [{ id: 'p', raw: { projections: { values: { subagentCatalog: [row('x'), row('y')] } } } }] };
    for (let i = 0; i < 20; i++) p.snapshot(snapshot);
    assert.equal(writes, 2, 'repeated snapshot writes');
    assert.equal(p.runningSidebarChildren.get('p'), 1);
    p.snapshot({ ...snapshot, archivedIds: ['b','a'], unlistedRunning: ['x','y'] });
    assert.deepEqual([...p.archivedIds], ['b','a']);
    assert.equal(p.runningSidebarChildren.get('p'), 2);
  }
  replay(source);
  if (selfTest) for (const [needle, mutation, reason] of [
    ['row.id && !this.workspacePositions.has(row.id)', 'row.id', /duplicate group/],
    ['const index = this.workspacePositions.get(id);', 'const index = groups.findIndex(row => row.id === id);', /linear lookup/],
    ['if (displayed === undefined) { displayed =', 'if (true) { displayed =', /linear lookup/],
    ['if (!this.sameArchivedIds(snapshot.archivedIds))', 'if (true)', /snapshot writes/],
    ['if (!desktopScheduleTaskCountsEqual(running, this.runningSidebarChildren))', 'if (true)', /snapshot writes/]
  ]) assert.throws(() => replay(source.replace(needle, mutation)), reason, needle);
}
