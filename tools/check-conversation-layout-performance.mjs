import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const pane = new URL('../entry/src/main/ets/desktop/DesktopConversationPane.ets', import.meta.url);
const source = readFileSync(pane, 'utf8').replaceAll('\r', '');

// US2 · R3：MarkdownRenderer 的 span 级 ForEach 键不得再逐 span `JSON.stringify`（热路径分配）。
// 静态断言源码：三处 site 必须走 `markdownSpanKey(span, item)`，且键箭头/字面不得回退对象序列化。
const markdown = readFileSync(new URL('../entry/src/main/ets/view/MarkdownRenderer.ets', import.meta.url), 'utf8')
  .replaceAll('\r', '');

function checkSpanKeys(text) {
  const sites = (text.match(/markdownSpanKey\(span, item\)/g) ?? []).length;
  assert.ok(sites >= 3, 'span ForEach 键 helper 仅 ' + sites + ' 处，至少 3 处（应为 markdownSpanKey(span, item)）');
  assert.ok(!/item \+ ':' \+ JSON\.stringify\(span\)/.test(text),
    'span ForEach 键仍在逐 span 序列化（item + \':\' + JSON.stringify(span)）');
  const arrows = text.match(/=>[^\n]*JSON\.stringify\(span\)/g) ?? [];
  assert.equal(arrows.length, 0, 'span 键生成器仍序列化 span：' + arrows.join(' | '));
}
checkSpanKeys(markdown);
const methods = [
  'visibleOutlineTurn', 'refreshTurnOutline', 'onNodeLaneSlots', 'clearNodeLaneRects', 'chatNodeKey',
  'beforeExtent', 'recordBeforeArea', 'releaseBeforeArea', 'acceptNodeBeforeSizes', 'userSlotLayoutId', 'queueBeforeMotion',
  'isNodeProjectionCurrent', 'acceptNodeProjection', 'resetNodeProjection', 'projectedNodeRegions',
  'recordNodeLaneStepRect', 'queueNodeLanePublish', 'writeNodeLaneRect', 'shiftNodeLaneRects',
  'publishNodeLaneRects', 'aboutToDisappear', 'invalidateBeforeSizes', 'onTypographyChanged', 'reflowBeforeOnWidthChange'
].map(name => {
  const start = source.indexOf(name === 'aboutToDisappear' ? '  aboutToDisappear(' : '  private ' + name + '(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, 'Missing pane method ' + name);
  return source.slice(start, end + 4);
}).join('\n');

async function check(code) {
  let serializations = 0;
  const frames = new Map();
  let timerId = 0;
  const noop = () => {};
  const Pane = runInNewContext(stripTypeScriptTypes('class Pane {\n' + code + '\n}\nPane'), {
    DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: 'node-lane',
    Speaker: { USER: 'user' },
    JSON: { stringify(data) { serializations++; return JSON.stringify(data); } },
    desktopTurnOutlineItems: (_, entries) => entries,
    setTimeout: fn => { frames.set(++timerId, fn); return timerId; },
    clearTimeout: id => frames.delete(id), releaseDesktopHoverPointer: noop
  });
  const p = Object.assign(new Pane(), {
    outlineWide: true, visibleTranscript: [], snapshot: {}, outlineHeight: 400,
    sessionId: 'a', nodeSeatSession: '', nodeSeatRects: new Map(), nodeGeometryJson: '',
    nodePaneX: 0, nodePaneY: 0, nodePaneMeasured: true, userNodeProbeAvailable: () => true,
    nodeCommandEnabled: false, nodeToolEnabled: false, nodePublishPending: false,
    nodeBeforeEnabled: false, nodeBeforeSizes: new Map(), beforeMotionTimer: -1,
    stopSequence: { reset: noop }, closeSessionTitleContext: noop, resetComposerEnter: noop,
    cancelConversationWidth: noop, closeSessionPanelOverlay: noop, resetComposerVoiceActivity: noop,
    closeTeamDialog: noop, cancelSlashRefresh: noop, cancelReferenceLookup: noop, scheduleComposerSync: noop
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

  const before = 'conversation.chat.user.before';
  const key = '13:input-messageraw:id';
  const user = { humanPrompt: true, originalUserMessageId: 'raw:id', message: { id: 'ev-1', speaker: 'user' },
    sequence: 5, turn: 2 };
  Object.assign(p, {
    sessionId: 's', snapshot: { sessionId: 's' }, nodeSeatSession: 's', projectedNodeKeys: [],
    projectedNodeHeights: new Map(), projectedNodeGeometry: '', nodeSeatRects: new Map(), nodeGeometryJson: '',
    nodePaneX: 10, nodePaneY: 20, nodePaneMeasured: true, outlineHeight: 450,
    showsOriginalUserBefore: () => true, regionBodyReplacesNative: () => false
  });
  const area = (x, y, width, height) => ({ globalPosition: { x, y }, width, height });
  const full = area(20, 65, 480, 60);
  const measure = item => p.recordBeforeArea('s', item, false, full, false);
  p.recordBeforeArea('other', user, false, full, false);
  p.recordBeforeArea('s', user, true, full, false);
  for (const bad of [{ inheritedHistory: true }, { humanPrompt: false }, { sequence: -1 }, { turn: 0.5 },
    { originalUserMessageId: '' }, { message: { id: 'ev-1', speaker: 'agent' } }]) measure({ ...user, ...bad });
  p.snapshot.coldPaint = true;
  measure(user);
  p.snapshot.coldPaint = false;
  assert.equal(p.nodeSeatRects.size, 0, 'only a durable authenticated user target may be measured');
  measure(user);
  await Promise.resolve();
  assert.equal(p.nodeGeometryJson, '', 'no geometry before registration');
  p.onNodeLaneSlots('s', [before]);
  const first = p.nodeGeometryJson;
  const probe = JSON.parse(first).rects[0];
  const samples = serializations;
  for (let tick = 0; tick < 480; tick++) p.shiftNodeLaneRects(tick % 2 === 0 ? 1 : -1);
  assert.equal(serializations, samples, 'pure motion of hidden measurements must not republish geometry');
  assert.deepEqual(probe, { key, turn: 2, seq: 5, x: 10, y: 45, width: 480, height: 1, maxWidth: 480, measureOnly: true });
  assert.equal(p.beforeExtent(user, false, false), 0);
  p.acceptNodeProjection('s', [key], first, [0], true);
  assert.equal(p.projectedNodeKeys.length, 0, 'measurement must not receive hits');
  const natural = { key, turn: 2, seq: 5, width: 120, height: 28 };
  p.acceptNodeBeforeSizes('other', first, [natural]);
  p.acceptNodeBeforeSizes('s', first, [{ ...natural, seq: 6 }, { ...natural, turn: 3 }, { ...natural, width: 481 }]);
  assert.equal(p.beforeExtent(user, false, false), 0, 'wrong user identity or oversized measurement');
  p.acceptNodeBeforeSizes('s', first, [natural]);
  assert.equal(p.beforeExtent(user, false, false), 28, 'one natural row');
  const applied = p.nodeBeforeSizes;
  p.acceptNodeBeforeSizes('s', first, [natural]);
  assert.equal(p.nodeBeforeSizes, applied, 'no duplicate natural-size state writes');
  p.recordBeforeArea('s', user, false, area(380, 65, 120, 28), true);
  await Promise.resolve();
  const placed = p.nodeGeometryJson;
  const hit = JSON.parse(placed).rects[0];
  assert.deepEqual(hit, { ...probe, x: 370, width: 120, height: 28, measureOnly: false });
  p.acceptNodeProjection('s', [key], placed, [0], true);
  assert.equal(p.isNodeProjectionCurrent('s', placed, [hit]), true);
  assert.equal(p.isNodeProjectionCurrent('s', placed, [{ ...hit, seq: 6 }]), false, 'wrong hit identity');
  assert.deepEqual(JSON.parse(JSON.stringify(p.projectedNodeRegions())), [{ x: 370, y: 45, width: 120, height: 28 }]);
  p.shiftNodeLaneRects(4);
  assert.equal(p.projectedNodeKeys.length, 0, 'motion clears hits synchronously');
  p.acceptNodeProjection('s', [key], placed, [0], true);
  assert.equal(p.projectedNodeKeys.length, 0, 'in-flight hits during motion');
  p.shiftNodeLaneRects(-4);
  assert.equal(frames.size, 1, 'elastic motion batches proposals');
  assert.equal(p.nodeGeometryJson, placed, 'no extra geometry per delta');
  const flush = frames.get(p.beforeMotionTimer);
  frames.clear();
  flush();
  assert.notEqual(p.nodeGeometryJson, placed, 'a round trip needs a new layout version');
  p.acceptNodeBeforeSizes('s', placed, []);
  assert.equal(p.beforeExtent(user, false, false), 28, 'old sizes cannot withdraw the current row');
  assert.equal(p.isNodeProjectionCurrent('s', placed, [hit]), false);
  p.acceptNodeProjection('s', [key], p.nodeGeometryJson, [0], true);
  measure(user);
  p.shiftNodeLaneRects(100);
  assert.equal(frames.size, 1, 'confirmed partial user row remains mounted');
  frames.get(p.beforeMotionTimer)();
  frames.clear();
  const retained = JSON.parse(p.nodeGeometryJson).rects[0];
  assert.deepEqual(retained, { ...probe, y: 0 }, 'partial user row keeps the same inert owner');
  p.acceptNodeProjection('s', [key], p.nodeGeometryJson, [0], true);
  assert.equal(p.projectedNodeKeys.length, 0, 'offscreen decorations cannot acquire hits');
  assert.equal(p.beforeExtent(user, false, false), 28, 'partial row keeps its reserved height');
  p.shiftNodeLaneRects(-100);
  frames.get(p.beforeMotionTimer)();
  frames.clear();
  assert.deepEqual(JSON.parse(p.nodeGeometryJson).rects[0], hit, 'same owner returns to its measured position');
  p.shiftNodeLaneRects(106);
  assert.equal(p.nodeBeforeSizes.size, 0, 'offscreen clears measured height');
  assert.equal(p.nodeGeometryJson, '', 'offscreen clears before coordinates');
  measure(user);
  await Promise.resolve();
  p.acceptNodeBeforeSizes('s', p.nodeGeometryJson, [natural]);
  p.onNodeLaneSlots('s', []);
  assert.equal(p.beforeExtent(user, false, false), 0, 'before withdrawal');
  assert.equal(p.nodeGeometryJson, '');
  p.releaseBeforeArea('s', user);
  assert.equal(p.nodeSeatRects.size, 0);

  // US1 字号变化：必须作废旧实测尺寸（禁止按比例估算）并触发重发布。
  p.nodeCommandEnabled = false;
  p.nodeToolEnabled = false;
  p.nodeBeforeEnabled = true;
  p.sessionId = 's';
  p.snapshot = { sessionId: 's' };
  p.nodeSeatSession = 's';
  p.nodeGeometryJson = '';
  p.beforeMotionTimer = -1;
  p.nodePublishPending = false;
  const seat = { key, turn: 2, seq: 5, x: 370, y: 45, width: 120, height: 28, maxWidth: 480,
    measureOnly: false, ownerHeight: 28, confirmed: true };
  p.nodeBeforeSizes = new Map([[key, natural]]);
  p.nodeSeatRects = new Map([[key, { ...seat }]]);
  const fontSerial = serializations;
  p.onTypographyChanged();
  await Promise.resolve();
  assert.equal(p.nodeBeforeSizes.size, 0, 'font change must invalidate stale sizes');
  assert.ok(serializations > fontSerial, 'font change must republish node lane');

  // US2 窗宽 / 朝向变化：同样作废旧实测尺寸并重发布。
  p.nodeGeometryJson = '';
  p.nodePublishPending = false;
  p.beforeMotionTimer = -1;
  p.nodeBeforeSizes = new Map([[key, natural]]);
  const widthSerial = serializations;
  p.reflowBeforeOnWidthChange();
  await Promise.resolve();
  assert.equal(p.nodeBeforeSizes.size, 0, 'width change must invalidate stale sizes');
  assert.ok(serializations > widthSerial, 'width change must republish node lane');
}

await check(methods);
if (process.argv.includes('--self-test')) {
  const mutations = [
    ['hit.seq === rect.seq', 'true', /wrong hit identity/],
    ['row.confirmed = true;', 'row.confirmed = false;', /confirmed partial user row/],
    ['size.width > (rect.maxWidth ?? 0)', 'false', /oversized measurement/],
    ['geometry !== this.nodeGeometryJson || !this.nodeBeforeEnabled', 'false || !this.nodeBeforeEnabled', /old sizes/],
    ['<= this.outlineFirstVisible', '< this.outlineFirstVisible', /outline anchor/],
    ['this.queueNodeLanePublish();', 'this.publishNodeLaneRects();', /one serialization/],
    ['if (this.nodeCommandEnabled || this.nodeToolEnabled || this.nodeBeforeEnabled) { this.publishNodeLaneRects(); }',
      'if (this.nodeCommandEnabled || this.nodeToolEnabled || this.nodeBeforeEnabled) { this.queueNodeLanePublish(); }', /synchronous scroll/],
    ['rect.y - offset', 'rect.y + offset', /late registration/],
    ['if (this.nodeBeforeSizes.size !== 0) { this.nodeBeforeSizes.clear(); }',
      'if (false) { this.nodeBeforeSizes.clear(); }', /font change must invalidate stale sizes/],
    ['this.invalidateBeforeSizes();\n    this.queueNodeLanePublish();\n  }',
      'this.invalidateBeforeSizes();\n  }', /width change must republish/],
    ['aboutToDisappear(): void {\n    this.nodePublishPending = false;', 'aboutToDisappear(): void {', /pane teardown/]
  ];
  for (const [before, after, expected] of mutations) {
    assert.ok(methods.includes(before), 'missing mutation target ' + before);
    await assert.rejects(check(methods.replaceAll(before, after)), expected);
  }
  // span 键静态断言变异：把 helper 还原成旧的对象序列化键，必须判红。
  assert.throws(() => checkSpanKeys(markdown.replaceAll('markdownSpanKey(span, item)',
    "item + ':' + JSON.stringify(span)")), /至少 3 处|序列化/);
  console.log('Rejected ' + mutations.length + ' layout regressions');
}
console.log('Conversation layout checks passed');
