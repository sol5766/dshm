import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const pane = new URL('../entry/src/main/ets/desktop/DesktopConversationPane.ets', import.meta.url);
const source = readFileSync(pane, 'utf8').replaceAll('\r', '');
const presentationSource = readFileSync(
  new URL('../entry/src/main/ets/desktop/DesktopTranscriptPresentation.ets', import.meta.url), 'utf8').replaceAll('\r', '');
const listSource = readFileSync(
  new URL('../entry/src/main/ets/desktop/DesktopTranscriptListSource.ets', import.meta.url), 'utf8').replaceAll('\r', '');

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
  'publishNodeLaneRects', 'clearNodeProjectionState', 'nodeLaneClipValue', 'nodeLaneClipTop', 'nodeLaneClipBottom',
  'aboutToDisappear', 'invalidateBeforeSizes', 'onTypographyChanged', 'reflowBeforeOnWidthChange'
].map(name => {
  const start = source.indexOf(name === 'aboutToDisappear' ? '  aboutToDisappear(' : '  private ' + name + '(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, 'Missing pane method ' + name);
  return source.slice(start, end + 4);
}).join('\n');

async function check(code) {
  let serializations = 0;
  let composerDisposed = 0;
  const releasedHover = [];
  const frames = new Map();
  let timerId = 0;
  const noop = () => {};
  const Pane = runInNewContext(stripTypeScriptTypes('class Pane {\n' + code + '\n}\nPane'), {
    DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: 'node-lane',
    Speaker: { USER: 'user' },
    JSON: { stringify(data) { serializations++; return JSON.stringify(data); } },
    desktopTurnOutlineItems: (_, entries) => entries,
    setTimeout: fn => { frames.set(++timerId, fn); return timerId; },
    clearTimeout: id => frames.delete(id),
    releaseDesktopHoverPointer: listener => { releasedHover.push(listener); }
  });
  const p = Object.assign(new Pane(), {
    outlineWide: true, visibleTranscript: [], snapshot: {}, outlineHeight: 400,
    sessionId: 'a', nodeSeatSession: '', nodeSeatRects: new Map(), nodeGeometryJson: '',
    nodePaneX: 0, nodePaneY: 0, nodePaneMeasured: true, userNodeProbeAvailable: () => true,
    nodeCommandEnabled: false, nodeToolEnabled: false, nodePublishPending: false,
    nodeBeforeEnabled: false, nodeBeforeSizes: new Map(), beforeMotionTimer: -1,
    nodeDormantShift: 0, nodeSeatTrimTick: 0, nodeLayoutRevision: 0, publishedNodeLayout: [],
    projectedNodeGeometry: '', projectedNodeKeys: [], projectedNodeHeights: new Map(),
    projectedRegionsCache: undefined, transcriptWidth: 0,
    stopSequence: { reset: noop }, closeSessionTitleContext: noop, resetComposerEnter: noop,
    cancelConversationWidth: noop, closeSessionPanelOverlay: noop, resetComposerVoiceActivity: noop,
    closeTeamDialog: noop, cancelSlashRefresh: noop, cancelReferenceLookup: noop, scheduleComposerSync: noop,
    composer: { dispose: () => { composerDisposed++; } }, onHoverPointer: () => {}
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
  assert.equal(composerDisposed, 1, 'pane teardown must dispose composer');
  assert.deepEqual(releasedHover, [p.onHoverPointer], 'pane teardown must release hover pointer');

  const before = 'conversation.chat.user.before';
  const key = '13:input-messageraw:id';
  const user = { humanPrompt: true, originalUserMessageId: 'raw:id', message: { id: 'ev-1', speaker: 'user' },
    sequence: 5, turn: 2 };
  Object.assign(p, {
    sessionId: 's', snapshot: { sessionId: 's' }, nodeSeatSession: 's', projectedNodeKeys: [],
    projectedNodeHeights: new Map(), projectedNodeGeometry: '', nodeSeatRects: new Map(), nodeGeometryJson: '',
    publishedNodeLayout: [], projectedRegionsCache: undefined, nodeLayoutRevision: 0,
    nodeDormantShift: 0, nodeSeatTrimTick: 0,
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

  // R144 裁剪链：内层 clipTop/clipBottom 归一化后与外层正文可见区取最大，半裁行带裁剪量发布，
  // 全裁行与出屏行必须从载荷、投影与响应区域里一并收回。
  Object.assign(p, {
    sessionId: 'clip', snapshot: { sessionId: 'clip' }, showTrajectory: false,
    nodeSeatSession: '', nodeSeatRects: new Map(), nodeBeforeSizes: new Map(),
    nodeGeometryJson: '', nodePublishPending: false, beforeMotionTimer: -1,
    nodeCommandEnabled: false, nodeToolEnabled: false, nodeBeforeEnabled: false,
    nodeDormantShift: 0, nodeSeatTrimTick: 0, nodePaneX: 10, nodePaneY: 20, nodePaneMeasured: true,
    outlineHeight: 100, transcriptWidth: 0, publishedNodeLayout: [], nodeLayoutRevision: 0,
    projectedNodeGeometry: '', projectedNodeKeys: [], projectedNodeHeights: new Map(),
    projectedRegionsCache: undefined
  });
  p.onNodeLaneSlots('clip', tool);
  const clipStep = (id, x, y, width, height, clipTop, clipBottom) =>
    p.recordNodeLaneStepRect(id, x, y, width, height, clipTop, clipBottom);
  const clipRects = () => (p.nodeGeometryJson ? JSON.parse(p.nodeGeometryJson).rects : []);
  const clipKey = id => p.chatNodeKey('tool-call', id);
  assert.equal(p.nodeLaneClipValue(undefined), 0);
  assert.equal(p.nodeLaneClipValue(-6), 0);
  assert.equal(p.nodeLaneClipValue(Number.NaN), 0);
  assert.equal(p.nodeLaneClipValue(Number.POSITIVE_INFINITY), 0);
  assert.equal(p.nodeLaneClipValue(4.6), 5, 'clip value rounding');

  clipStep('inner', 30, 50, 100, 40, 10, 5);
  await Promise.resolve();
  const innerKey = clipKey('inner');
  assert.deepEqual(clipRects()[0],
    { key: innerKey, x: 20, y: 30, width: 100, height: 40, clipTop: 10, clipBottom: 5 },
    'inner clip carried on published row');
  const innerGeom = p.nodeGeometryJson;
  p.acceptNodeProjection('clip', [innerKey], innerGeom, [25], true);
  assert.equal(p.projectedNodeHeights.get(innerKey), 25);
  assert.deepEqual(JSON.parse(JSON.stringify(p.projectedNodeRegions())),
    [{ x: 20, y: 40, width: 100, height: 25 }], 'projected region applies inner clip');

  clipStep('outer-top', 30, 5, 100, 40, 0, 0);
  await Promise.resolve();
  assert.deepEqual(clipRects().find(row => row.key === clipKey('outer-top')),
    { key: clipKey('outer-top'), x: 20, y: -15, width: 100, height: 40, clipTop: 15, clipBottom: 0 },
    'outer top clip uses viewport edge');
  clipStep('outer-bottom', 30, 100, 100, 40);
  await Promise.resolve();
  assert.deepEqual(clipRects().find(row => row.key === clipKey('outer-bottom')),
    { key: clipKey('outer-bottom'), x: 20, y: 80, width: 100, height: 40, clipTop: 0, clipBottom: 20 },
    'outer bottom clip uses viewport edge');
  clipStep('combined', 30, 10, 100, 100, 4, 6);
  await Promise.resolve();
  assert.deepEqual(clipRects().find(row => row.key === clipKey('combined')),
    { key: clipKey('combined'), x: 20, y: -10, width: 100, height: 100, clipTop: 10, clipBottom: 6 },
    'inner and outer clip take maximum not sum');
  clipStep('bottom-max', 30, 90, 100, 50, 0, 30);
  await Promise.resolve();
  assert.deepEqual(clipRects().find(row => row.key === clipKey('bottom-max')),
    { key: clipKey('bottom-max'), x: 20, y: 70, width: 100, height: 50, clipTop: 0, clipBottom: 30 },
    'inner bottom clip overrides smaller outer clip');

  const clipSerial = serializations;
  clipStep('bottom-max', 30, 90, 100, 50, 0, 30);
  await Promise.resolve();
  assert.equal(serializations, clipSerial, 'identical clip geometry must not republish');
  clipStep('bottom-max', 30, 90, 100, 50, 0, 35);
  await Promise.resolve();
  assert.ok(serializations > clipSerial, 'clip change must republish');

  clipStep('gone', 40, 60, 80, 30, 0, 0);
  await Promise.resolve();
  const goneKey = clipKey('gone');
  assert.ok(clipRects().some(row => row.key === goneKey), 'row visible before clip');
  const goneGeom = p.nodeGeometryJson;
  p.acceptNodeProjection('clip', [goneKey], goneGeom, [30], true);
  assert.ok(p.projectedNodeKeys.includes(goneKey));
  assert.deepEqual(JSON.parse(JSON.stringify(p.projectedNodeRegions())),
    [{ x: 30, y: 40, width: 80, height: 30 }], 'unclipped tool row projects as-is');
  clipStep('gone', 40, 60, 80, 30, 20, 10);
  await Promise.resolve();
  assert.ok(!clipRects().some(row => row.key === goneKey), 'fully clipped row withdraws');
  assert.notEqual(p.nodeGeometryJson, goneGeom, 'withdrawal publishes a new layout');
  p.resetNodeProjection();
  assert.equal(p.projectedNodeKeys.length, 0, 'clip withdrawal clears projected hits');
  assert.equal(p.isNodeProjectionCurrent('clip', goneGeom, []), false, 'stale geometry after clip withdrawal');
  assert.deepEqual(JSON.parse(JSON.stringify(p.projectedNodeRegions())),
    [{ x: 0, y: 0, width: 0, height: 0 }], 'withdrawn row has no response region');

  clipStep('edge', 30, 110, 100, 20, 0, 0);
  await Promise.resolve();
  assert.ok(clipRects().some(row => row.key === clipKey('edge')), 'edge row visible before viewport exit');
  const edgeSerial = serializations;
  clipStep('edge', 30, 140, 100, 20, 0, 0);
  await Promise.resolve();
  assert.ok(!clipRects().some(row => row.key === clipKey('edge')), 'off-viewport row withdraws');
  assert.ok(!p.nodeSeatRects.has(clipKey('edge')), 'off-viewport rect removed');
  assert.ok(serializations > edgeSerial, 'viewport exit must republish');

  const beforeClear = p.nodeGeometryJson;
  p.acceptNodeProjection('clip', [innerKey], beforeClear, [25], true);
  assert.equal(p.projectedNodeHeights.get(innerKey), 25);
  assert.deepEqual(JSON.parse(JSON.stringify(p.projectedNodeRegions())),
    [{ x: 20, y: 40, width: 100, height: 25 }], 'remaining clipped row projects with clip');
  p.clearNodeLaneRects();
  assert.equal(p.nodeGeometryJson, '', 'clear withdraws geometry');
  assert.equal(p.nodeSeatRects.size, 0, 'clear withdraws rects');
  assert.equal(p.projectedNodeGeometry, '', 'clear resets projected geometry');
  assert.equal(p.projectedNodeKeys.length, 0, 'clear resets projected keys');
  assert.equal(p.projectedNodeHeights.size, 0, 'clear resets projected heights');
  assert.equal(p.publishedNodeLayout.length, 0, 'clear resets published layout');
  assert.equal(p.projectedRegionsCache, undefined, 'clear resets region cache');
  p.acceptNodeProjection('clip', [innerKey], beforeClear, [25], true);
  assert.equal(p.projectedNodeKeys.length, 0, 'stale projection receipt rejected after clear');
  assert.equal(p.isNodeProjectionCurrent('clip', beforeClear, []), false, 'stale geometry after clear');
}

await check(methods);
const workspaceSource = readFileSync(new URL('../entry/src/main/ets/pages/DesktopWorkspace.ets', import.meta.url), 'utf8')
  .replaceAll('\r', '');

function sliceMethod(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, 'Missing method ' + prefix);
  const end = text.indexOf('\n  }', start);
  assert.ok(end > start, 'Unterminated method ' + prefix);
  return text.slice(start, end + 4);
}

// 会话行分类缓存的语义对照与缓存命中探针（response / reasoning / 空白会话）。
function checkTranscriptItemClassifiers(text) {
  const start = text.indexOf('const transcriptReasoningItems =');
  const end = text.indexOf('function keepVisible(');
  assert.ok(start >= 0 && end > start, 'Missing transcript item classifier cache helpers');
  const code = text.slice(start, end).replace(/^export /gm, '');
  const probe = runInNewContext(stripTypeScriptTypes(code +
    '\n({ desktopTranscriptItemHasReasoningBlocks, desktopTranscriptItemIsResponse })'),
    { Speaker: { USER: 'user', ASSISTANT: 'assistant' } });
  assert.ok(/new WeakMap<DesktopTranscriptItem, boolean>\(\)/.test(text),
    'transcript 分类缓存需按 item 实例 WeakMap 缓存');

  const cases = [
    [undefined, false, false, 'undefined'],
    [{ replyTail: { id: 'tail', turn: 1 } }, true, false, 'reply tail'],
    [{ assistantBlocks: [{ kind: 'reasoning', text: 'r' }, { kind: 'text', text: 'answer' }] }, true, true, 'reasoning+text'],
    [{ assistantBlocks: [{ kind: 'reasoning', text: '' }] }, false, true, 'reasoning-only'],
    [{ assistantBlocks: [{ kind: 'reasoning', text: 'r' }, { kind: 'text', text: '  \n' }] }, false, true, 'blank text'],
    [{ assistantBlocks: [{ kind: 'images', text: '' }] }, true, false, 'images'],
    [{ assistantBlocks: [{ kind: 'other', text: '' }] }, true, false, 'other'],
    [{ assistantBlocks: [] }, false, false, 'empty blocks'],
    [{ message: { speaker: 'assistant', body: 'fallback' } }, true, false, 'assistant body'],
    [{ message: { speaker: 'assistant', body: '   ' } }, false, false, 'blank body'],
    [{ message: { speaker: 'user', body: 'hello' } }, false, false, 'user body']
  ];
  for (const [item, response, reasoning, label] of cases) {
    assert.equal(probe.desktopTranscriptItemIsResponse(item), response, 'response 分类漂移：' + label);
    assert.equal(probe.desktopTranscriptItemHasReasoningBlocks(item), reasoning, 'reasoning 分类漂移：' + label);
  }

  let reasoningReads = 0;
  const reasoningItem = { id: 'reasoning-cache' };
  Object.defineProperty(reasoningItem, 'assistantBlocks', {
    get() {
      reasoningReads++;
      return [{ kind: 'reasoning', text: 'r' }, { kind: 'text', text: 'answer' }];
    }
  });
  assert.equal(probe.desktopTranscriptItemHasReasoningBlocks(reasoningItem), true);
  assert.equal(probe.desktopTranscriptItemHasReasoningBlocks(reasoningItem), true);
  assert.equal(reasoningReads, 1, 'reasoning 分类对同一 item 只读取一次 assistantBlocks 并缓存');

  let responseReads = 0;
  const responseItem = { id: 'response-cache' };
  Object.defineProperty(responseItem, 'assistantBlocks', {
    get() {
      responseReads++;
      return [{ kind: 'reasoning', text: 'r' }, { kind: 'text', text: 'answer' }];
    }
  });
  assert.equal(probe.desktopTranscriptItemIsResponse(responseItem), true);
  assert.equal(probe.desktopTranscriptItemIsResponse(responseItem), true);
  assert.equal(responseReads, 1, 'response 分类对同一 item 只读取一次 assistantBlocks 并缓存');
}

function loadProbe(methodSource, globals = {}) {
  return runInNewContext(stripTypeScriptTypes('class Probe {\n' + methodSource + '\n}\nProbe'), globals);
}

// 会话/工作台热路径缓存：行构建与头部/宽度计算不得再线性扫描数组或重复分配 reveal。
function checkHotPathCaches(paneText, workText) {
  const disclosureMethod = sliceMethod(paneText, 'private transcriptDisclosure(');
  assert.ok(!/\.find\(/.test(disclosureMethod), 'transcriptDisclosure 仍在逐行 find');
  assert.ok(/private transcriptDisclosures: Map<number, DesktopTranscriptDisclosure> =/.test(paneText),
    'missing transcriptDisclosures field');
  assert.ok(/const disclosures = new Map<number, DesktopTranscriptDisclosure>\(\);/.test(paneText) &&
    /this\.transcriptDisclosures = disclosures;/.test(paneText),
    'refreshTranscript 未重建 transcriptDisclosures');
  const DisclosureProbe = loadProbe(disclosureMethod);
  const dp = new DisclosureProbe();
  const d7 = { turn: 7, steps: [] };
  dp.transcriptDisclosures = new Map([[7, d7]]);
  dp.transcriptRows = [];
  assert.equal(dp.transcriptDisclosure(7), d7, 'transcriptDisclosure 应直接命中索引');
  assert.equal(dp.transcriptDisclosure(9), undefined, '缺少轮次返回 undefined');

  const summaryMethod = sliceMethod(paneText, 'private sessionSummaryById(');
  assert.ok(!/\.find\(/.test(summaryMethod), 'sessionSummaryById 仍在逐行 find');
  const SummaryProbe = loadProbe(summaryMethod);
  const rows = [
    { id: 'a', blank: true, title: 'first' },
    { id: 'b', blank: false, title: 'b' },
    { id: 'a', blank: false, title: 'dup' }
  ];
  let reads = 0;
  const proxied = new Proxy(rows, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) { reads++; }
      return target[key];
    }
  });
  const sp = new SummaryProbe();
  sp.presetSummaryLookup = new Map();
  sp.presetSummarySource = undefined;
  sp.sessionSummaries = proxied;
  assert.equal(sp.sessionSummaryById('a'), rows[0], '重复 id 仍取首个匹配行');
  assert.equal(sp.sessionSummaryById('missing'), undefined);
  assert.equal(sp.sessionSummaryById(undefined), undefined);
  assert.ok(reads > 0, '首次构建索引应读取 sessionSummaries');
  reads = 0;
  assert.equal(sp.sessionSummaryById('a'), rows[0]);
  assert.equal(reads, 0, '缓存命中不得再扫描 sessionSummaries');
  const nextRows = [{ id: 'a', blank: false, title: 'new' }];
  sp.sessionSummaries = nextRows;
  assert.equal(sp.sessionSummaryById('a'), nextRows[0], '数组引用变化必须重建索引');

  // 行响应分类：上下 margin 共用 cell.response 延迟缓存，不再每次 some+trim。
  const responseMethod = sliceMethod(paneText, 'private isTranscriptResponseRow(');
  assert.ok(!/\.some\(/.test(responseMethod) && !/\.trim\(/.test(responseMethod),
    'isTranscriptResponseRow 仍在逐行 some/trim');
  assert.ok(responseMethod.includes('const cached = cell.response;') &&
    responseMethod.includes('desktopTranscriptItemIsResponse(cell.row.item)') &&
    responseMethod.includes('cell.response = response;'),
    'isTranscriptResponseRow 未走 cell.response 缓存');
  assert.ok(/response\?: boolean;/.test(listSource), 'DesktopTranscriptListItem 缺少 response 延迟缓存字段');
  let classifyCalls = 0;
  const ResponseProbe = loadProbe(responseMethod, {
    desktopTranscriptItemIsResponse: item => { classifyCalls++; return item?.response === true; }
  });
  const resp = new ResponseProbe();
  const responseCell = { key: 'row-true', row: { item: { response: true } } };
  assert.equal(resp.isTranscriptResponseRow(responseCell), true, '首行响应分类');
  assert.equal(resp.isTranscriptResponseRow(responseCell), true, '命中 cell.response 缓存');
  assert.equal(classifyCalls, 1, '上下 margin 应只分类一次');
  const blankResponseCell = { key: 'row-false', row: { item: { response: false } } };
  assert.equal(resp.isTranscriptResponseRow(blankResponseCell), false);
  assert.equal(resp.isTranscriptResponseRow(blankResponseCell), false);
  assert.equal(blankResponseCell.response, false, '否定结果也需写入 cell.response');
  assert.equal(classifyCalls, 2, '落空的 margin 分类也应命中缓存');

  // refreshTranscript：reasoning 分类走缓存 helper，披露索引并入同一次 rows 遍历。
  const refreshMethod = sliceMethod(paneText, 'private refreshTranscript(');
  assert.ok(refreshMethod.includes('item.assistantBlocks !== undefined && desktopTranscriptItemHasReasoningBlocks(item)'),
    'refreshTranscript 未走 reasoning 缓存分类');
  assert.ok(!/assistantBlocks\?\.some\(/.test(refreshMethod), 'refreshTranscript 仍在逐行 assistantBlocks.some');
  assert.equal((refreshMethod.match(/disclosures\.set\(process\.turn, process\)/g) ?? []).length, 1,
    'refreshTranscript 披露索引必须在一次 rows 遍历内构建');
  assert.ok(!/for \(const row of rows\)/.test(refreshMethod), 'refreshTranscript 仍在二次遍历 rows 建披露索引');

  // 时间线草稿可否删除：空白会话判断走随 sessionSummaries 重建的 blank Set。
  const removeMethod = sliceMethod(paneText, 'private canRemoveTimelineDraft(');
  assert.ok(removeMethod.includes('this.sessionSummaryBlank(snapshot.sessionId)'),
    'canRemoveTimelineDraft 未走空白索引');
  assert.ok(!/sessionSummaries\.some\(/.test(removeMethod), 'canRemoveTimelineDraft 仍在逐行 some');
  const blankMethod = sliceMethod(paneText, 'private sessionSummaryBlank(');
  assert.ok(blankMethod.includes('this.presetBlankIds.has(id)'), 'sessionSummaryBlank 未走 blank Set');
  assert.ok(/if \(row\.blank\) \{ blankIds\.add\(row\.id\); \}/.test(paneText),
    'sessionSummaryById 未同步构建空白 id 集合');
  const BlankProbe = loadProbe(summaryMethod + '\n' + blankMethod);
  const bp = new BlankProbe();
  bp.presetSummaryLookup = new Map();
  bp.presetBlankIds = new Set();
  bp.presetSummarySource = undefined;
  const blankRows = [
    { id: 'a', blank: false, title: 'first' },
    { id: 'a', blank: true, title: 'dup' },
    { id: 'b', blank: false, title: 'b' }
  ];
  let blankReads = 0;
  const proxiedBlank = new Proxy(blankRows, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) { blankReads++; }
      return target[key];
    }
  });
  bp.sessionSummaries = proxiedBlank;
  assert.equal(bp.sessionSummaryBlank('a'), true, '重复 id 任一空白行仍视为空白');
  assert.equal(bp.sessionSummaryBlank('b'), false);
  assert.equal(bp.sessionSummaryBlank('missing'), false);
  assert.ok(blankReads > 0, '首次构建空白索引应读取 sessionSummaries');
  blankReads = 0;
  assert.equal(bp.sessionSummaryBlank('a'), true);
  assert.equal(blankReads, 0, '空白索引命中不得再扫描 sessionSummaries');
  bp.sessionSummaries = [{ id: 'a', blank: false, title: 'new' }];
  assert.equal(bp.sessionSummaryBlank('a'), false, '数组引用变化必须重建空白索引');

  const revealMethod = sliceMethod(workText, 'private sessionRowReveal(');
  let revealCalls = 0;
  const revealFn = (input) => { revealCalls++; return { ...input }; };
  const RevealProbe = loadProbe(revealMethod, {
    desktopSidebarRowReveal: revealFn,
    WORKSPACE_ARCHIVE_SESSION_ENDPOINT: 'archive',
    WORKSPACE_UNARCHIVE_SESSION_ENDPOINT: 'unarchive'
  });
  const rp = new RevealProbe();
  Object.assign(rp, {
    hoverPointer: true, hoveredSessionRow: 's1', keyboardModality: false, focusedSessionRow: '',
    menuSessionRow: '', pinned: ['p1'], sidebarPending: new Map(), archivedAccessRevision: 1,
    sessionRowActionAllowed: () => false, sessionRowPinEndpoint: () => 'pin'
  });
  const s1 = { id: 's1', blank: false };
  const first = rp.sessionRowReveal(s1, false);
  for (let i = 0; i < 6; i++) {
    assert.equal(rp.sessionRowReveal(s1, false), first, '同轮构建复用 reveal 结果');
  }
  assert.equal(revealCalls, 1, 'SessionRow 7 次调用应只计算 1 次');
  rp.hoveredSessionRow = 'other';
  assert.notEqual(rp.sessionRowReveal(s1, false), first, 'hover 变化必须重算');
  assert.equal(revealCalls, 2);
  rp.sessionRowReveal(s1, false);
  assert.equal(revealCalls, 2, '重算后再次命中');
  rp.archivedAccessRevision = 2;
  rp.sessionRowReveal(s1, false);
  assert.equal(revealCalls, 3, '授权版本变化必须重算');
  rp.pinned = ['p1'];
  rp.sessionRowReveal(s1, false);
  assert.equal(revealCalls, 4, 'pinned 引用变化必须重算');
  rp.sidebarPending = new Map([['s1', 'approval']]);
  rp.sessionRowReveal(s1, false);
  assert.equal(revealCalls, 5, 'pending 引用变化必须重算');
  rp.sessionRowReveal(s1, true);
  assert.equal(revealCalls, 6, 'archived 变化必须重算');
  rp.sessionRowReveal({ id: 's1', blank: true }, false);
  assert.equal(revealCalls, 7, 'blank 变化必须重算');

  const keyMethod = sliceMethod(workText, 'private sidebarSectionKey(');
  assert.ok(!/JSON\.stringify/.test(keyMethod), 'sidebarSectionKey 仍在逐分区 JSON.stringify');
  const KeyProbe = loadProbe(keyMethod);
  const kp = new KeyProbe();
  const keys = [
    kp.sidebarSectionKey({ group: { id: 'w1' }, depth: 0, header: true }),
    kp.sidebarSectionKey({ group: { id: 'w1' }, depth: 0, header: false }),
    kp.sidebarSectionKey({ group: { id: 'w1' }, depth: 1, header: true }),
    kp.sidebarSectionKey({ group: { id: 'w10' }, depth: 0, header: true })
  ];
  assert.equal(new Set(keys).size, 4, 'sidebarSectionKey 必须保持分区唯一');
  assert.ok(/private visibleWorkspace\(id: string\): DesktopWorkspaceGroup \| undefined \{/.test(workText),
    'missing visibleWorkspace lookup');
  assert.ok(/return this\.visibleWorkspace\(section\.group\.id\) \?\? section\.group;/.test(workText),
    'sidebarSectionGroup 未走索引');
  assert.ok(/return this\.ready \? \(this\.visibleWorkspace\(original\.id\) \?\? original\) : original;/.test(workText),
    'sidebarLiveWorkspace 未走索引');
}
checkHotPathCaches(source, workspaceSource);
checkTranscriptItemClassifiers(presentationSource);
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
    ['aboutToDisappear(): void {\n    this.nodePublishPending = false;', 'aboutToDisappear(): void {', /pane teardown/],
    ['this.composer.dispose();', '', /pane teardown must dispose composer/],
    ['releaseDesktopHoverPointer(this.onHoverPointer);', '', /pane teardown must release hover pointer/],
    ['if (!(rect.height - clipTop - clipBottom > 0)) { return; }', 'if (false) { return; }', /fully clipped row withdraws/],
    ['(previous.clipTop ?? 0) === innerClipTop && (previous.clipBottom ?? 0) === innerClipBottom', 'true',
      /clip change must republish/],
    ['const outer: number = rect.y < 0 ? -rect.y : 0;', 'const outer: number = 0;', /outer top clip uses viewport edge/],
    ['if (this.projectedNodeHeights.size > 0) { this.projectedNodeHeights = new Map<string, number>(); }',
      'if (false) { this.projectedNodeHeights = new Map<string, number>(); }', /clear resets projected heights/]
  ];
  for (const [before, after, expected] of mutations) {
    assert.ok(methods.includes(before), 'missing mutation target ' + before);
    await assert.rejects(check(methods.replaceAll(before, after)), expected);
  }
  // span 键静态断言变异：把 helper 还原成旧的对象序列化键，必须判红。
  assert.throws(() => checkSpanKeys(markdown.replaceAll('markdownSpanKey(span, item)',
    "item + ':' + JSON.stringify(span)")), /至少 3 处|序列化/);
  console.log('Rejected ' + mutations.length + ' layout regressions');
  const hotMutations = [
    [source,
      'return this.transcriptDisclosures.get(turn);',
      'return this.transcriptRows.find((row: DesktopTranscriptRow): boolean => row.process?.turn === turn)?.process;',
      /逐行 find|直接命中索引/],
    [source,
      'return this.presetSummaryLookup.get(id);',
      'return this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);',
      /逐行 find/],
    [workspaceSource,
      'if (cached !== undefined && this.revealCacheId === session.id',
      'if (false && cached !== undefined && this.revealCacheId === session.id',
      /复用 reveal 结果|只计算 1 次/],
    [workspaceSource,
      "return section.group.id.length + ':' + section.group.id + ':' + section.depth + ':' + (section.header ? 'h' : 's');",
      'return JSON.stringify([section.group.id, section.depth, section.header]);',
      /JSON\.stringify/],
    [workspaceSource,
      'return this.visibleWorkspace(section.group.id) ?? section.group;',
      'return this.visibleGroups.find((group: DesktopWorkspaceGroup): boolean => group.id === section.group.id) ?? section.group;',
      /未走索引/],
    [source,
      'const cached = cell.response;\n    if (cached !== undefined) { return cached; }',
      'const cached = cell.response;\n    if (false) { return cached; }',
      /上下 margin 应只分类一次|cell\.response/],
    [source,
      'if (item.assistantBlocks !== undefined && desktopTranscriptItemHasReasoningBlocks(item)) {',
      'if (item.assistantBlocks?.some((block: DesktopSettledAssistantBlock): boolean => block.kind === \'reasoning\')) {',
      /缓存分类|逐行 assistantBlocks\.some/],
    [source,
      'if (process !== undefined && !disclosures.has(process.turn)) { disclosures.set(process.turn, process); }',
      'if (process !== undefined) { }',
      /披露索引/],
    [source,
      'this.sessionSummaryBlank(snapshot.sessionId);',
      'this.sessionSummaries.some((row: SessionListItem): boolean => row.id === snapshot.sessionId && row.blank);',
      /空白索引|逐行 some/],
    [source,
      'return this.presetBlankIds.has(id);',
      'return false;',
      /blank Set|重复 id 任一空白行/],
    [source,
      'if (row.blank) { blankIds.add(row.id); }',
      'if (row.blank) { }',
      /空白/]
  ];
  for (const [base, before, after, expected] of hotMutations) {
    assert.ok(base.includes(before), 'missing hot-path mutation target ' + before);
    assert.throws(() => checkHotPathCaches(
      base === source ? source.replace(before, after) : source,
      base === workspaceSource ? workspaceSource.replace(before, after) : workspaceSource), expected);
  }
  console.log('Rejected ' + hotMutations.length + ' hot-path regressions');
  const presentationMutations = [
    ['const cached = transcriptReasoningItems.get(item);\n  if (cached !== undefined) { return cached; }',
      'const cached = transcriptReasoningItems.get(item);\n  if (false) { return cached; }',
      /reasoning 分类对同一 item/],
    ['const cached = transcriptResponseItems.get(item);\n  if (cached !== undefined) { return cached; }',
      'const cached = transcriptResponseItems.get(item);\n  if (false) { return cached; }',
      /response 分类对同一 item/],
    ['if (block.kind !== \'reasoning\' && (block.kind !== \'text\' || block.text.trim().length > 0)) { result = true; break; }',
      'if (block.kind === \'reasoning\' && (block.kind !== \'text\' || block.text.trim().length > 0)) { result = true; break; }',
      /response 分类漂移/],
    ['if (blocks[index].kind === \'reasoning\') { result = true; break; }',
      'if (blocks[index].kind === \'text\') { result = true; break; }',
      /reasoning 分类漂移/]
  ];
  for (const [before, after, expected] of presentationMutations) {
    assert.ok(presentationSource.includes(before), 'missing presentation mutation target ' + before);
    assert.throws(() => checkTranscriptItemClassifiers(presentationSource.replace(before, after)), expected);
  }
  console.log('Rejected ' + presentationMutations.length + ' transcript classifier regressions');
}
console.log('Conversation layout checks passed');
