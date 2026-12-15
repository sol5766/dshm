import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const pane = new URL('../entry/src/main/ets/desktop/DesktopConversationPane.ets', import.meta.url);
const source = readFileSync(pane, 'utf8').replaceAll('\r', '');
const methods = [
  'visibleOutlineTurn', 'refreshTurnOutline', 'onNodeLaneSlots', 'clearNodeLaneRects', 'chatNodeKey',
  'recordNodeLaneStepRect', 'queueNodeLanePublish', 'writeNodeLaneRect', 'shiftNodeLaneRects',
  'publishNodeLaneRects', 'aboutToDisappear'
].map(name => {
  const start = source.indexOf(name === 'aboutToDisappear' ? '  aboutToDisappear(' : '  private ' + name + '(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, 'Missing pane method ' + name);
  return source.slice(start, end + 4);
}).join('\n');

async function check(code) {
  let serializations = 0;
  const noop = () => {};
  const Pane = runInNewContext(stripTypeScriptTypes('class Pane {\n' + code + '\n}\nPane'), {
    DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: 'node-lane',
    JSON: { stringify(data) { serializations++; return JSON.stringify(data); } },
    desktopTurnOutlineItems: (_, entries) => entries,
    clearTimeout: noop, releaseDesktopHoverPointer: noop
  });
  const p = Object.assign(new Pane(), {
    outlineWide: true, visibleTranscript: [], snapshot: {}, outlineHeight: 400,
    sessionId: 'a', nodeSeatSession: '', nodeSeatRects: new Map(), nodeGeometryJson: '',
    nodePaneX: 0, nodePaneY: 0, nodePaneMeasured: true, userNodeProbeAvailable: () => true,
    nodeCommandEnabled: false, nodeToolEnabled: false, nodePublishPending: false,
    stopSequence: { reset: noop }, closeSessionTitleContext: noop, resetComposerEnter: noop,
    cancelConversationWidth: noop, closeSessionPanelOverlay: noop, resetComposerVoiceActivity: noop,
    closeTeamDialog: noop, cancelSlashRefresh: noop, cancelReferenceLookup: noop
  });

  // Turn order differs from visual order. Before the first anchor choose its first turn,
  // on a tie choose the last turn, and ignore entries outside loaded history.
  p.snapshot.turnOutline = [18, -1, 4, 4, 10].map((anchorIndex, turn) => ({ anchorIndex, turn }));
  for (const [first, turn] of [[0, 2], [4, 3], [9, 3], [10, 4], [20, 0], [3, 2]]) {
    p.outlineFirstVisible = first;
    p.refreshTurnOutline();
    assert.equal(p.outlineActiveTurn, turn, 'outline anchor');
  }
  p.snapshot.turnOutline = [];
  p.refreshTurnOutline();
  assert.equal(p.outlineActiveTurn, -1, 'stale outline');

  const tool = ['tool.call.toolview'];
  const step = (id, y) => p.recordNodeLaneStepRect(id, 2, y, 90, 16);
  const positions = () => JSON.parse(p.nodeGeometryJson || '{"rects":[]}').rects.map(row => row.y);
  p.onNodeLaneSlots('other', tool);
  step('x', 30);
  p.shiftNodeLaneRects(5);
  p.shiftNodeLaneRects(5);
  await Promise.resolve();
  assert.equal(serializations, 0, 'inactive lane');
  p.onNodeLaneSlots('a', tool);
  assert.deepEqual(positions(), [20], 'late registration');

  step('x', 31);
  step('y', 60);
  step('x', 35);
  await Promise.resolve();
  assert.equal(serializations, 2, 'one serialization per layout batch after registration');
  assert.deepEqual(positions(), [35, 60]);
  step('y', 80);
  p.shiftNodeLaneRects(55);
  assert.deepEqual(positions(), [25], 'synchronous scroll and clipping');
  await Promise.resolve();
  assert.equal(serializations, 3, 'scroll consumed pending batch');

  step('y', 70);
  p.onNodeLaneSlots('a', []);
  assert.equal(p.nodeGeometryJson, '', 'withdrawal');
  await Promise.resolve();
  assert.equal(serializations, 3, 'withdrawal cancelled batch');
  p.onNodeLaneSlots('a', tool);
  assert.deepEqual(positions(), [70]);
  p.recordNodeLaneStepRect('y', 0, 0, 0, 0);
  await Promise.resolve();
  assert.equal(p.nodeGeometryJson, '', 'unmounted step');
  step('z', 12);
  p.clearNodeLaneRects();
  p.sessionId = 'b';
  await Promise.resolve();
  assert.equal(p.nodeGeometryJson, '', 'session change');
  step('new', 15);
  p.aboutToDisappear();
  await Promise.resolve();
  assert.equal(p.nodeGeometryJson, '', 'pane teardown');
}

await check(methods);
if (process.argv.includes('--self-test')) {
  const mutations = [
    ['<= this.outlineFirstVisible', '< this.outlineFirstVisible', /outline anchor/],
    ['this.queueNodeLanePublish();', 'this.publishNodeLaneRects();', /one serialization/],
    ['if (this.nodeCommandEnabled || this.nodeToolEnabled) { this.publishNodeLaneRects(); }',
      'if (this.nodeCommandEnabled || this.nodeToolEnabled) { this.queueNodeLanePublish(); }', /synchronous scroll/],
    ['rect.y - offset', 'rect.y + offset', /late registration/],
    ['aboutToDisappear(): void {\n    this.nodePublishPending = false;', 'aboutToDisappear(): void {', /pane teardown/]
  ];
  for (const [before, after, expected] of mutations) {
    await assert.rejects(check(methods.replaceAll(before, after)), expected);
  }
  console.log('Rejected ' + mutations.length + ' layout regressions');
}
console.log('Conversation layout checks passed');
