#!/usr/bin/env node
/** 在内存中执行手机详情页的快照、缓存、滚动和数据源逻辑，隔离设备及 Host。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../phone/src/main/ets/mobile/' + name + '.ets', import.meta.url), 'utf8');
const page = read('MobileShell');
const models = read('MobileModels');
const helpers = read('MobileHelpers');
const settings = read('MobileSettingsCopy');

function block(source, start, end) {
  const lo = source.indexOf(start);
  const hi = source.indexOf(end, lo);
  assert(lo >= 0 && hi > lo, '找不到实际方法 ' + start);
  return source.slice(lo, hi + end.length);
}

function fixture(shell, data) {
  const logic = ['applySnapshot', 'conversationEntries', 'conversationEntryKey', 'pendingForSelected',
    'rebuildConversationRows', 'findSettingItem', 'settingTextValue', 'syncChatTypography', 'onAppForeground',
    'onComposerKeyboardChanged', 'scrollConversationToBottomNow', 'scrollConversationToBottom']
    .map(name => block(shell, '  private ' + name + '(', '\n  }'));
  const view = block(shell, '  ConversationView() {', '\n  }');
  assert.match(view, /LazyForEach\(this\.conversationRowSource,/);
  assert.match(view, /this\.detailHasNew[\s\S]*this\.scrollConversationToBottomNow\(\)/);
  for (const handler of ['onAreaChange', 'onScrollStart', 'onScrollStop', 'onScrollIndex']) {
    const callback = block(view, '.' + handler + '(', '\n        })');
    logic.push(handler + ' = ' + callback.slice(handler.length + 2, -1) + ';');
  }
  const util = ['newConversationEntry', 'joinConversationText', 'conversationEntryHash', 'conversationEntryHasContent']
    .map(name => block(helpers, 'function ' + name + '(', '\n}'));
  for (const name of ['conversationBodyFontSize', 'conversationCodeFontSize']) {
    util.push(block(settings, 'function ' + name + '(', '\n}'));
  }
  const source = [...util, block(shell, 'class ConversationFrame extends FrameCallback', '\n}'), block(data, 'class ConversationRowDataSource ', '\n}'),
    'const hash = conversationEntryHash;',
    'conversationEntryHash = (entry) => { counts.hash++; return hash(entry); };',
    'class Detail {', ...logic, '}', '({ state: new Detail(), rows: new ConversationRowDataSource() })'];
  const counts = { hash: 0, setData: 0, resume: 0, taskUpdates: 0 };
  const timers = new Map();
  let serial = 0;
  const { state, rows } = runInNewContext(stripTypeScriptTypes(source.join('\n')), {
    DataOperationType: { ADD: 'add', DELETE: 'delete', CHANGE: 'change', RELOAD: 'reload' },
    FrameCallback: class {}, counts, TAB_ME: 'me', HubPhase: { LIVE: 'live' }, ScrollAlign: { END: 'end' },
    TrajectoryKind: { MESSAGE: 'message', TOOL: 'tool', REASONING: 'reasoning', ERROR: 'error' },
    Speaker: { USER: 'user' },
    setTimeout() { throw Error('贴底不能用固定延时'); }
  });
  const events = [];
  const scrolls = [];
  const listener = {
    onDatasetChange(operations) {
      assert.equal(operations.length, 1);
      const { type, index, count } = operations[0];
      events.push(type === 'reload' ? type : [type, index, ...(count > 1 ? [count] : [])].join(':'));
    }
  };
  rows.registerDataChangeListener(listener);
  rows.registerDataChangeListener(listener);
  const publish = rows.setData.bind(rows);
  rows.setData = list => { counts.setData++; publish(list); };
  Object.assign(state, {
    detailOpen: true, detailAtBottom: true, detailHasNew: false, detailScrollFrame: undefined, detailScrollKey: '',
    lastSelectedSession: '', pendingCreatedSessionPermissionId: '', snapshotVersion: 0,
    chatBodyFontSize: 15, chatCodeFontSize: 13, permissionBootRefreshed: true,
    active: true, tab: 'sessions', launchUrl: 'fixture', conversationRowSource: rows,
    getUIContext: () => ({ postFrameCallback(frame) { timers.set(++serial, () => frame.onFrame(0)); } }),
    detailScroller: { scrollToIndex(index, smooth, align) { scrolls.push([index, smooth, align]); } },
    hub: { async resumeAfterForeground() { counts.resume++; } },
    rebuildTaskRows() { counts.taskUpdates++; }
  });
  state.phoneGeneralGroups = groups => groups;
  for (const name of ['refreshVisiblePlugins', 'selectComposer', 'rebuildMeRows', 'rebuildSettingRows', 'publishActiveSession',
    'rebuildGroups', 'reconcileCachedPermission', 'cachePermissionCatalogFromSnapshot', 'syncPermissionChipLabel',
    'reconcileCachedWorkspace', 'reconcileThemeFromHostSnapshot', 'resolveNativeLaunch']) {
    state[name] = () => {};
  }
  const tick = () => {
    for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
  };
  return { state, rows, counts, tick, events, scrolls, listener, timers };
}

const message = i => ({
  id: String(i), at: i, kind: 'message', speaker: i % 2 ? 'assistant' : 'user',
  body: String(i).padEnd(1024, 'x'), reasoning: '', model: '', streaming: false, title: '', progress: ''
});

async function run(shell, data) {
  const { state, rows, counts, tick, events, scrolls, listener, timers } = fixture(shell, data);
  const apply = patch => state.applySnapshot({ ...state.snap, ...patch });
  const expectEvents = (...expected) => assert.deepEqual(events.splice(0), expected);
  const trajectory = Array.from({ length: 200 }, (_, i) => message(i));
  apply({ phase: 'live', selectedSessionId: 'A', running: false, trajectory, pending: [], sessions: [],
    settings: [], plugins: [], models: [], archivedSessionIds: [] });
  tick();
  assert.equal(rows.totalCount(), 200);
  assert.equal(counts.hash, 200, '首次展示应实际执行正文摘要计算');
  expectEvents('reload');
  assert.deepEqual(scrolls.splice(0), [[200, false, 'end']]);

  const cached = state.conversationEntries();
  const before = { ...counts };
  for (let i = 0; i < 10; i++) {
    apply({ running: !state.snap.running });
    assert.equal(state.conversationEntries() === cached, true, '仅运行状态变化时复用对话缓存');
    tick();
  }
  assert.equal(counts.taskUpdates - before.taskUpdates, 10, '任务状态仍须更新');
  assert.equal(counts.hash - before.hash, 0, '运行态不重复计算摘要');
  assert.equal(counts.setData - before.setData, 0, '运行态不得反复提交相同列表');
  expectEvents();
  assert.equal(scrolls.length, 0);

  const oldFirst = rows.getData(0);
  apply({ trajectory: trajectory.map(item => ({ ...item })) });
  assert.equal(counts.hash, before.hash, '等价的新历史对象不应让全部消息重新计算摘要');
  assert.equal(rows.getData(0), oldFirst);
  expectEvents();

  const tail = { ...trajectory[199], body: 'new'.padEnd(1024, 'x'), streaming: true };
  apply({ trajectory: [...trajectory.slice(0, -1), tail] });
  assert.equal(rows.getData(199).entry.body, tail.body);
  assert.equal(counts.hash - before.hash, 1, '仅末行变化时只应计算一次摘要');
  expectEvents('change:199');
  tick();
  assert.deepEqual(scrolls.splice(0), [[200, false, 'end']]);
  apply({ trajectory: state.snap.trajectory.slice() });
  expectEvents();
  const historyHashes = counts.hash;
  let key = rows.getData(0).key;
  for (const font of ['fontSize', 'codeFontSize']) {
    const items = state.snap.settings.flatMap(group => group.items);
    items.push({ key: 'ui-theme.' + font, textValue: '17' });
    apply({ settings: [{ items }] });
    assert.notEqual(rows.getData(0).key, key, '字形设置变化必须更新可见行 ' + font);
    key = rows.getData(0).key;
    expectEvents('reload');
  }
  assert.equal(counts.hash, historyHashes, '仅字号变化复用正文摘要');
  assert.equal(timers.size, 0);

  const approval = { id: 'approve', sessionId: 'A', kind: 'approval', title: 'check' };
  const other = { ...approval, id: 'foreign', sessionId: 'B' };
  apply({ pending: [other] });
  expectEvents();
  assert.equal(timers.size, 0, '其他会话的审批不应抢滚动');
  apply({ pending: [other, approval] });
  expectEvents('add:200');
  tick();
  assert.deepEqual(scrolls.splice(0), [[201, false, 'end']]);
  const replacement = { ...approval, title: 'revised' };
  apply({ pending: [other, replacement] });
  expectEvents('change:200');
  assert.equal(rows.getData(200).pending, replacement);
  apply({ pending: [other] });
  expectEvents('delete:200');
  assert.equal(counts.hash, historyHashes, '仅审批变化复用正文摘要');
  assert.equal(timers.size, 0);

  // 在待执行的贴底操作前开始手动滚动，迟到的回调不能把用户拉回底部。
  state.onScrollIndex(192, 198, 195);
  assert.equal(state.detailAtBottom, true, '布局缩短不能作为用户离底');
  state.onAreaChange({ height: 800 }, { height: 460 });
  assert.equal(timers.size, 1);
  const firstFrame = state.detailScrollFrame;
  state.onComposerKeyboardChanged();
  state.scrollConversationToBottom();
  assert.equal(state.detailScrollFrame, firstFrame, '同帧多次请求不得推迟原回调');
  assert.equal(timers.size, 1, '贴底时键盘改变应重新定位浮层上方');
  state.onScrollStart();
  state.onScrollIndex(10, 18, 14);
  state.onScrollStop();
  state.detailAtBottom = true;
  tick();
  assert.equal(scrolls.length, 0, '过期帧即使回到底部也不得执行');
  state.detailAtBottom = false;
  state.onAreaChange({ height: 460 }, { height: 800 });
  tick();
  assert.equal(state.detailAtBottom, false);
  assert.equal(scrolls.length, 0);
  state.onComposerKeyboardChanged();
  assert.equal(timers.size, 0, '阅读历史时键盘不能抢滚动');
  const savedKey = state.detailScrollKey;
  state.onAppForeground();
  await Promise.resolve();
  tick();
  assert.equal(counts.resume, 1);
  assert.equal(state.detailScrollKey, savedKey);
  assert.equal(state.detailAtBottom, false);
  assert.equal(state.detailHasNew, false);
  assert.equal(scrolls.length, 0, '前台恢复保留阅读位置');
  apply({ trajectory: state.snap.trajectory.concat(message(200)) });
  expectEvents('add:200');
  tick();
  assert.equal(state.detailHasNew, true);
  assert.equal(scrolls.length, 0, '离底新增只显示提示');
  state.scrollConversationToBottomNow();
  tick();
  assert.equal(state.detailHasNew, false);
  assert.deepEqual(scrolls.splice(0), [[201, false, 'end']]);
  state.onScrollStart();
  state.onScrollIndex(10, 18, 14);
  state.onScrollStop();
  apply({ pending: [other, approval] });
  assert.equal(state.detailHasNew, true, '离底时也提示新增审批');
  expectEvents('add:201');
  state.onScrollIndex(194, 202, 198);
  assert.equal(state.detailHasNew, false);
  state.scrollConversationToBottom();
  state.detailOpen = false;
  tick();
  assert.equal(scrolls.length, 0, '关闭后取消迟到的滚动');
  const prefixed = fixture(shell, data);
  const short = trajectory.slice(140);
  const snapshot = { ...state.snap, trajectory: short, pending: [], selectedSessionId: 'B' };
  prefixed.state.applySnapshot(snapshot);
  prefixed.tick();
  const firstLoaded = prefixed.rows.getData(0).entry;
  prefixed.state.onScrollStart();
  prefixed.state.onScrollIndex(2, 6, 4);
  prefixed.state.onScrollStop();
  prefixed.state.applySnapshot({ ...snapshot, trajectory });
  prefixed.tick();
  assert.equal(prefixed.rows.getData(140).entry, firstLoaded);
  assert.deepEqual(prefixed.events, ['reload', 'add:0:140'], '补历史只通知头部插入');
  assert.equal(prefixed.counts.hash, 200);
  assert.deepEqual(prefixed.scrolls, [[60, false, 'end']]);
  assert.equal(prefixed.state.detailHasNew, false, '前插历史不能显示有新回复');
  rows.unregisterDataChangeListener(listener);
  rows.setData([]);
  expectEvents();
}

async function verifyNavigation(shell) {
  const funcs = ['onChromeLayoutChanged', 'showSelectedConversation', 'beginDetailOpen',
    'openSession', 'openSubagentSession', 'closeDetail', 'flushSnapshotNow',
    'onShellBackTick'].map(n => block(shell, '  private ' + n + '(', '\n  }'));
  const log = [];
  const state = runInNewContext(stripTypeScriptTypes('new class {\n' + funcs.join('\n') + '\n}'), {
    TAB_SESSIONS: 'sessions', TAB_TASKS: 'tasks', clearTimeout() {},
    setTimeout() { throw new Error('系统转场不应依赖固定毫秒数'); }
  });
  let id = 'A', depth = 0;
  const snap = () => ({ selectedSessionId: id, selectedTitle: 'title-' + id });
  const select = async target => { id = target; };
  Object.assign(state, {
    snap: snap(), pendingSnapshot: snap(), snapshotFlushTimer: 77, active: true,
    tab: 'sessions', detailOpen: false, sheet: '', hostPickerOpen: false, featureSheetVisible: false,
    cancelSessionSearchTimers() {}, stopReadAloud() {}, resetSheetState() {}, onNeedLightChrome() {},
    hub: {snapshot: snap, selectSession: select, selectSubagent: (parent, child) => select(child), async refreshGoal() {}},
    applySnapshot(snapshot) { this.snap = snapshot; },
    rebuildConversationRows() { log.push('draw:' + this.snap.selectedSessionId); },
    conversationEntries() { return [{key: id}]; },
    scrollConversationToBottom() { log.push('follow:' + this.snap.selectedSessionId); },
    hdsStack: {size: () => depth, pushPathByName(route, sid, animated) {
      assert.equal(route, 'conversation');
      assert.equal(animated, true);
      log.push('push:' + sid);
      depth++;
    }, pop(animated) {
      assert.equal(animated, true);
      log.push('pop');
      depth--;
    }}
  });
  state.openSession({id:'B'});
  state.onChromeLayoutChanged();
  state.onChromeLayoutChanged();
  assert.deepEqual(log, ['draw:B','push:B'], '首帧不得绘制旧会话，也不能延迟跳底');
  assert.equal(state.pendingSnapshot, undefined);
  state.openSubagentSession({subagentId:'C',parentId:'B',subagentMode:'continuable'});
  state.onChromeLayoutChanged();
  assert.deepEqual(log.slice(2), ['draw:C','follow:C']);
  assert.equal(depth, 1, '切换通知目标不能重复压栈');
  state.onShellBackTick();
  state.onChromeLayoutChanged();
  assert.equal(depth, 0);
  state.openSession({id:'C'});
  state.onChromeLayoutChanged();
  assert.deepEqual(log.slice(-3), ['pop','draw:C','push:C']);
  assert.equal(state.detailAtBottom, true);
  state.closeDetail();
  state.onChromeLayoutChanged();
  await Promise.resolve();
}

await verifyNavigation(page);
await run(page, models);
if (process.argv.includes('--self-test')) {
  await assert.rejects(verifyNavigation(page.replace('    this.flushSnapshotNow();\n    if (this.snap.selectedSessionId === id)', '    if (this.snap.selectedSessionId === id)')), {code:'ERR_ASSERTION'});
  await assert.rejects(verifyNavigation(page.replace('this.hdsStack.size() === 0', 'true')), {code:'ERR_ASSERTION'});
  const mutations = [
    [page, 'if (this.detailScrollFrame !== frame) {', 'if (false) {'],
    [page, 'if (historyChanged) {', 'if (tasksChanged) {'],
    [page, 'this.detailOpen && (historyChanged || pendingChanged', 'this.detailOpen && (tasksChanged || pendingChanged'],
    [models, 'type: DataOperationType.CHANGE', 'type: DataOperationType.RELOAD'],
    [models, 'count: added', 'count: 1'],
    [models, 'a.pending === b.pending', 'true'],
    [page, 'oldCode !== this.chatCodeFontSize', 'false'],
    [page, 'this.hub.resumeAfterForeground()', 'this.scrollConversationToBottomNow(); this.hub.resumeAfterForeground()'],
    [page, 'this.detailHasNew = true;', 'this.detailHasNew = false;']
  ];
  for (const [source, oldText, replacement] of mutations) {
    const mutant = source.replace(oldText, replacement);
    assert.notEqual(mutant, source, '变异未生效 ' + oldText);
    await assert.rejects(run(source === page ? mutant : page, source === models ? mutant : models),
      { code: 'ERR_ASSERTION' }, '未检出回归 ' + oldText);
  }
}
console.log('通过手机会话检查，200 条 × 1024 字符，运行态切换 10 次，新增摘要计算 0 次，列表重载 0 次。');
