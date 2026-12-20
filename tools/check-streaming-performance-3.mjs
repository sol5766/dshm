#!/usr/bin/env node
/**
 * 门禁：第七轮流式 / 会话性能残余（r7 任务 4，审计 #5 / #6 安全部分 / #11 剩余 / #14）。
 *
 * 全部钉行为等价：
 *   · DesktopConversationPane.onSnapshotChanged：结构引用未变（仅 partial / liveAttempt / preparingTool 等 live 字段在动）
 *     时走 structureUnchanged early-out：跳过 updateConversationWidth / refreshTurnOutline / updateHistoryPaging /
 *     transcriptRowCount 重算；仍更新 liveBlocks / partial / preparing 并保留尾部跟随。
 *   · DesktopConversationPane.refreshTranscript：非强制重投影且逐项输入等价（transcript 元素、turns 元素、policy 字段、
 *     pending、previewPrefix、developerTools、expandedReasoning、historyRowVisible、sessionId 全同）时复用上次投影结果，
 *     不重扫 / 不重拼键；强制刷新与任何输入变化必须重投影。
 *   · DesktopTranscriptPresentation：reply / hasReasoning 按已结算 item 实例 WeakMap 缓存；turns 已有序时不再 filter + sort。
 *   · DesktopTranscriptListSource.replace：同一 items 数组 + reset=false 直接 no-op，reset=true 仍发 RELOAD。
 *   · DesktopConversationPane.Message：正文扫描（@ / 密钥 / 引用 / 技能）按事件载荷 WeakMap 缓存并随正文变化失效；
 *     assistantBlocks reasoning / response 拆分按数组实例缓存；userSlotRegistered 用 Set 镜像 O(1) 查表（未同步时回退线性扫描）。
 *   · DesktopWorkspace：侧栏 / 右坞 / 浮窗 resize 与收展、拖拽定位的同值写入守卫。
 *
 * 用法：
 *   node tools/check-streaming-performance-3.mjs
 *   node tools/check-streaming-performance-3.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  presentation: 'entry/src/main/ets/desktop/DesktopTranscriptPresentation.ets',
  list: 'entry/src/main/ets/desktop/DesktopTranscriptListSource.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets'
};

function readText(file) {
  return readFileSync(new URL('../' + FILES[file], import.meta.url), 'utf8').replaceAll('\r', '');
}

function braceBlock(text, prefix) {
  const start = text.indexOf(prefix);
  if (start < 0) { return ''; }
  let i = text.indexOf('{', start);
  if (i < 0) { return ''; }
  let depth = 0;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') { i++; }
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') { i++; }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) { break; }
      i = end + 1;
      continue;
    }
    if (ch === '{') { depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return '';
}

function sliceMethod(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, '找不到方法：' + prefix);
  const block = braceBlock(text.slice(start), prefix);
  assert.ok(block.length > 0, '方法未闭合：' + prefix);
  return block.replace(/^\s*private /, '');
}

function compileClass(methods, context = {}) {
  const source = stripTypeScriptTypes('class Probe {\n' + methods.join('\n') + '\n}\nProbe');
  return runInNewContext(source, context);
}

function tracked(target, key, initial) {
  let value = initial;
  const counter = { writes: 0 };
  Object.defineProperty(target, key, {
    configurable: true,
    get() { return value; },
    set(next) { counter.writes++; value = next; }
  });
  return { counter, get value() { return value; }, seed(next) { value = next; } };
}

/* ── #5 结构未变 early-out ─────────────────────────────────────── */

function checkStructureEarlyOut(pane) {
  const snapshotChanged = sliceMethod(pane, 'private onSnapshotChanged(): void {');
  const method = sliceMethod(pane, 'private structureUnchanged(snapshot: DesktopConversationSnapshot | undefined): boolean {');
  assert.ok(pane.includes('const structureSame = sameSession && !transcriptChanged && this.structureUnchanged(this.snapshot);'),
    'onSnapshotChanged 缺少结构未变 early-out 判定');
  assert.ok(snapshotChanged.includes('this.reconcileStartupHistory(newSubmission);\n    this.refreshTranscript(!sameSession);'),
    'reconcileStartupHistory 与 refreshTranscript 的相邻契约被破坏（native-plugin-surface 探针依赖）');
  assert.ok(snapshotChanged.includes('const count = structureSame ? this.messageCount : this.transcriptRowCount();'),
    '结构未变时仍重算 transcriptRowCount');
  assert.ok(snapshotChanged.includes('this.liveBlocks = live?.blocks ?? [];'), '流式 live 块更新被移除');
  assert.ok(snapshotChanged.includes('if (sameSession && !liveChanged && count === this.messageCount && partial === this.partial &&'),
    '尾部跟随判定被改写');
  assert.ok(snapshotChanged.includes('this.scheduleTailFollow();'), '尾部跟随被移除');
  const elseIndex = snapshotChanged.indexOf('} else {\n      this.updateConversationWidth();\n      this.refreshTurnOutline();\n      this.updateHistoryPaging();\n    }');
  assert.ok(elseIndex >= 0, 'updateConversationWidth / refreshTurnOutline / updateHistoryPaging 必须在结构变化分支执行');
  const sameIndex = snapshotChanged.indexOf('const structureSame = sameSession && !transcriptChanged');
  assert.ok(snapshotChanged.indexOf('const transcriptChanged = transcriptBefore !== this.visibleTranscript;') > 0 &&
    snapshotChanged.indexOf('const transcriptChanged = transcriptBefore !== this.visibleTranscript;') < sameIndex,
  'transcript 重投影结果必须参与结构判定');
  assert.ok(snapshotChanged.indexOf('this.composerNoticeChanged();') > 0 &&
    snapshotChanged.indexOf('this.composerNoticeChanged();') < snapshotChanged.indexOf('this.scheduleTailFollow();'),
  'composerNoticeChanged 必须在尾部跟随前执行');

  const Probe = compileClass([method]);
  const p = new Probe();
  Object.assign(p, { widthLayoutKey: '100|n', embedded: false, structureValid: false, structureFlags: '' });
  const transcript = [];
  const turns = [];
  const policy = {};
  const echoes = [];
  const outline = [];
  const subagents = [];
  const summaries = [];
  const base = {
    sessionId: 's', loading: false, historyPaging: false, historyError: '', hasEarlier: false, coldPaint: false,
    historyLoaded: true, running: false, runningPaused: false, runningHolding: false, waitingForInput: false,
    error: '', transcript: transcript, transcriptTurns: turns, transcriptPolicy: policy, submissionEchoes: echoes,
    inboxSteering: undefined, turnOutline: outline, subagents: subagents
  };
  p.sessionSummaries = summaries;
  const tick = (extra = {}) => ({ ...base, ...extra });

  assert.equal(p.structureUnchanged(tick()), false, '首次调用必须建立基线并走完整刷新');
  assert.equal(p.structureUnchanged(tick()), true, '结构引用与标量均未变时应 early-out');
  assert.equal(p.structureUnchanged(tick({ partial: 'abc', liveAttempt: { attemptId: 'a', blocks: [] }, preparingTool: 'x' })),
    true, '仅 partial / liveAttempt / preparingTool 变化的流式 tick 应 early-out');

  const fresh = () => {
    const probe = new Probe();
    Object.assign(probe, { widthLayoutKey: '100|n', embedded: false, structureValid: false, structureFlags: '' });
    probe.sessionSummaries = summaries;
    assert.equal(probe.structureUnchanged(tick()), false, '新实例首次必须建立基线');
    assert.equal(probe.structureUnchanged(tick()), true, '新实例基线应命中');
    return probe;
  };
  let probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ running: true })), false, 'running 变化必须使结构指纹失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ transcript: [] })), false, 'transcript 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ transcriptTurns: [] })), false, 'transcriptTurns 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ transcriptPolicy: {} })), false, 'transcriptPolicy 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ submissionEchoes: [] })), false, 'submissionEchoes 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ inboxSteering: [] })), false, 'inboxSteering 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ turnOutline: [] })), false, 'turnOutline 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ subagents: [] })), false, 'subagents 引用变化必须失效');
  probe = fresh();
  probe.sessionSummaries = [];
  assert.equal(probe.structureUnchanged(tick()), false, 'sessionSummaries 引用变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ sessionId: 't' })), false, 'sessionId 变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(tick({ error: 'boom' })), false, 'error 变化必须失效');
  probe = fresh();
  assert.equal(probe.structureUnchanged(undefined), false, '快照消失必须走完整路径');
  assert.equal(probe.structureUnchanged(undefined), true, '连续无快照 tick 保持稳定');

  const q = new Probe();
  Object.assign(q, { widthLayoutKey: '', embedded: false, structureValid: false, structureFlags: '' });
  q.sessionSummaries = summaries;
  assert.equal(q.structureUnchanged(tick()), false, '宽度键未建立时不得 early-out');
  assert.equal(q.structureUnchanged(tick()), false, '宽度键未建立时持续走完整路径');
  q.embedded = true;
  assert.equal(q.structureUnchanged(tick()), false, '嵌入态首次建立基线');
  assert.equal(q.structureUnchanged(tick()), true, '嵌入态不依赖宽度键');
}

/* ── #6 投影 memo ──────────────────────────────────────────────── */

function checkRefreshMemo(pane) {
  const method = sliceMethod(pane, 'private refreshTranscript(force: boolean): void {');
  assert.ok(method.includes('if (!force && cachedProjection !== undefined && snapshot !== undefined) {'),
    'refreshTranscript 缺少 non-force 投影复用分支');
  assert.ok(method.includes('if (reusableProjection) {\n      this.refreshMessageReveal();\n      return;\n    }'),
    '投影命中必须跳过重投影并保持 reveal 刷新');
  assert.ok(method.includes('item.assistantBlocks !== undefined && desktopTranscriptItemHasReasoningBlocks(item)'),
    'reasoning 块判定被改写');
  assert.ok(!method.includes('for (const row of rows)'), 'refreshTranscript 不得改回 for..of rows');

  let rowCalls = 0;
  let replaceCalls = 0;
  let revealCalls = 0;
  const rowsFor = (items) => items.map((item, index) => ({
    key: 'r' + index, item: item, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false
  }));
  const Probe = compileClass([method], {
    desktopTranscriptRowsIncremental: (previous, items) => { rowCalls++; return { rows: rowsFor(items) }; },
    desktopTranscriptItemHasReasoningBlocks: () => false
  });
  const p = new Probe();
  const transcriptList = {
    items: [],
    replace(items, reset) { replaceCalls++; this.items = items; this.lastReset = reset; }
  };
  Object.assign(p, {
    sessionId: 's', transcriptList: transcriptList, transcriptOverrides: new Map(), expandedReasoning: new Map(),
    assistantReasoningFlags: new Map(), developerTools: false, transcriptListSession: 's',
    nodeSeatRects: new Map(), nodeSeatSession: '',
    reconcileCommandNodeRects() {},
    refreshMessageReveal() { revealCalls++; }, historyRowOffset() { return 0; },
    transcriptRowKey(row) { return this.sessionId + ':' + row.key; }
  });
  const policy = {
    displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final', stepGrouping: 'collapsed',
    liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true
  };
  const itemA = { id: 'a', sequence: 1, message: { id: 'a', speaker: 'user', body: 'hi' } };
  const itemB = { id: 'b', sequence: 2, message: { id: 'b', speaker: 'assistant', body: 'ok' } };
  const turn = { turn: 1, startSequence: 1, endSequence: -1, inputSequences: [1] };

  p.snapshot = { sessionId: 's', transcript: [itemA], transcriptTurns: [], transcriptPolicy: policy, submissionEchoes: [],
    coldPaint: false, wasPartialHistory: false };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 1, '首次投影应调用 desktopTranscriptRows');
  assert.equal(replaceCalls, 1, '首次投影应替换 LazyForEach 列表');
  p.refreshTranscript(false);
  assert.equal(rowCalls, 1, '同引用快照应早退不重投影');
  assert.equal(replaceCalls, 1, '同引用快照不得再次 replace');

  p.snapshot = { sessionId: 's', transcript: [itemA], transcriptTurns: [], transcriptPolicy: policy, submissionEchoes: [],
    coldPaint: false, wasPartialHistory: false };
  const revealsBefore = revealCalls;
  p.refreshTranscript(false);
  assert.equal(rowCalls, 1, '数组重建但逐项输入等价时必须复用投影');
  assert.equal(replaceCalls, 1, '投影命中不得重拼键 / replace 列表');
  assert.equal(revealCalls, revealsBefore + 1, '投影命中仍应刷新 reveal');

  p.refreshTranscript(true);
  assert.equal(rowCalls, 2, '强制刷新必须重投影（不接受 memo）');
  assert.equal(replaceCalls, 2, '强制刷新必须重建列表');

  p.snapshot = { sessionId: 's', transcript: [itemA, itemB], transcriptTurns: [], transcriptPolicy: policy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 3, '正文条目变化必须重投影');
  const itemC = { id: 'c', sequence: 2, message: { id: 'c', speaker: 'assistant', body: 'changed' } };
  p.snapshot = { sessionId: 's', transcript: [itemA, itemC], transcriptTurns: [], transcriptPolicy: policy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 4, '同长度但条目实例替换必须重投影');
  p.snapshot = { sessionId: 's', transcript: [itemA, itemB], transcriptTurns: [], transcriptPolicy: policy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 5, '条目恢复必须重投影');
  p.refreshTranscript(false);
  assert.equal(rowCalls, 5, '恢复后同引用快照应早退');

  const snapshotBase = { sessionId: 's', transcript: [itemA, itemB], transcriptTurns: [], transcriptPolicy: policy,
    coldPaint: false, wasPartialHistory: false };
  p.snapshot = { ...snapshotBase, submissionEchoes: [{ placement: 'transcript' }] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 6, 'pendingTranscriptInput 变化必须重投影');
  p.snapshot = { ...snapshotBase, submissionEchoes: [{ placement: 'transcript' }] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 6, '稳定 pending 状态应复用投影');

  p.snapshot = { ...snapshotBase, submissionEchoes: [{ placement: 'transcript' }], transcriptPolicy: { ...policy, foldCompletedTurns: false } };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 7, 'policy 字段变化必须重投影');
  p.snapshot = { ...snapshotBase, submissionEchoes: [{ placement: 'transcript' }],
    transcriptPolicy: { ...policy, foldCompletedTurns: false }, transcriptTurns: [turn] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 8, 'turns 内容变化必须重投影');
  p.snapshot = { ...snapshotBase, submissionEchoes: [{ placement: 'transcript' }],
    transcriptPolicy: { ...policy, foldCompletedTurns: false }, transcriptTurns: [turn] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, 8, 'turns 数组重建但元素等价时必须复用投影');

  const rowsBeforeExpanded = rowCalls;
  p.expandedReasoning = new Map();
  // 新 turns 数组（元素等价）绕过早退，但 expandedReasoning 是新 Map → memo 必须失效。
  p.snapshot = { ...p.snapshot, transcriptTurns: [turn] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, rowsBeforeExpanded + 1, 'expandedReasoning 引用变化必须重投影');

  const rowsBeforeDev = rowCalls;
  p.developerTools = true;
  p.snapshot = { ...p.snapshot, transcript: [itemA, itemB] };
  p.refreshTranscript(false);
  assert.equal(rowCalls, rowsBeforeDev + 1, 'developerTools 变化必须重投影');
  const rowsBeforePreview = rowCalls;
  p.snapshot = { ...p.snapshot, transcript: [itemA, itemB], coldPaint: true };
  p.refreshTranscript(false);
  assert.equal(rowCalls, rowsBeforePreview + 1, 'coldPaint 预览前缀变化必须重投影');
}

/* ── #6 行级派生缓存 / turns 有序快速路径 ─────────────────────── */

function loadPresentation(presentation) {
  const slice = presentation.slice(presentation.indexOf('function itemTurn(')).replace(/^export /gm, '');
  const code = stripTypeScriptTypes(slice +
    '\n;({ desktopTranscriptRows, desktopTranscriptItemHasReasoningBlocks, desktopTranscriptItemIsResponse, reply, hasReasoning })');
  return runInNewContext(code, {
    Speaker: { USER: 'user', ASSISTANT: 'assistant' },
    TrajectoryKind: { ERROR: 'error', REASONING: 'reasoning' },
    ToolState: { PENDING: 'pending', RUNNING: 'running', FAILED: 'failed', REJECTED: 'rejected' }
  });
}

function transcriptFixture() {
  const turn1 = { turn: 1, startSequence: 1, endSequence: 5, startTime: 1000, endTime: 4000, endReason: 'completed',
    inputSequences: [1], latestStep: 1, assistantSequence: 4, answerSequence: 4 };
  const turn2 = { turn: 2, startSequence: 6, endSequence: -1, startTime: 5000, endTime: -1, endReason: '',
    inputSequences: [6], latestStep: 0, assistantSequence: -1, answerSequence: -1 };
  const items = [
    { id: 'u1', sequence: 1, message: { id: 'u1', speaker: 'user', body: 'hi' } },
    { id: 'a3', sequence: 3, turn: 1, assistantBlocks: [{ kind: 'reasoning', index: 0, text: 'think' },
      { kind: 'text', index: 1, text: 'older answer' }], message: { id: 'a3', speaker: 'assistant', body: 'older answer' } },
    { id: 'a4', sequence: 4, turn: 1, assistantBlocks: [{ kind: 'reasoning', index: 0, text: 'think2' },
      { kind: 'text', index: 1, text: 'answer' }], message: { id: 'a4', speaker: 'assistant', body: 'answer' } },
    { id: 't5', sequence: 5, turn: 1, replyTail: { turn: 1, messageId: 'a4', endSeq: 5, text: 'answer' } },
    { id: 'u6', sequence: 6, message: { id: 'u6', speaker: 'user', body: 'again' } },
    { id: 'a7', sequence: 7, turn: 2, message: { id: 'a7', speaker: 'assistant', body: 'stream' } }
  ];
  const policy = { displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final', stepGrouping: 'collapsed',
    liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true };
  return { turn1, turn2, items, policy };
}

const shapeRows = (rows) => JSON.parse(JSON.stringify(Array.from(rows, (row) => ({
  k: row.key, item: row.item?.id, proc: row.process?.turn, open: row.process?.open, can: row.process?.canToggle,
  show: row.showReasoning, prev: row.previewReasoning, grp: row.groupProcess, det: row.liveProcessDetail
}))));

function checkPresentationCaches(presentation) {
  assert.ok(presentation.includes('const transcriptReplyItems = new WeakMap<DesktopTranscriptItem, boolean>();'),
    '缺少 reply 的 item WeakMap 缓存');
  assert.ok(presentation.includes('const transcriptReasoningItems = new WeakMap<DesktopTranscriptItem, boolean>();'),
    '缺少 reasoning 块存在性 WeakMap 缓存（exported 门面）');
  assert.ok(presentation.includes('const transcriptReplyReasoningItems = new WeakMap<DesktopTranscriptItem, boolean>();'),
    '缺少 hasReasoning 的 item WeakMap 缓存');
  assert.ok(presentation.includes('let startedSorted = true;'), '缺少 turns 有序快速路径');
  assert.ok(presentation.includes('const started = startedSorted ? turns :'), 'turns 快速路径未复用入参');

  const mod = loadPresentation(presentation);
  const { turn1, turn2, items, policy } = transcriptFixture();
  const expectedDefault = [
    { k: 'u1', item: 'u1', show: false, prev: true, grp: true, det: false },
    { k: 'process-disclosure:1', proc: 1, open: false, can: true, show: false, prev: false, grp: false, det: false },
    { k: 'a4', item: 'a4', show: false, prev: true, grp: true, det: false },
    { k: 't5', item: 't5', show: false, prev: true, grp: true, det: false },
    { k: 'u6', item: 'u6', show: true, prev: true, grp: true, det: true },
    { k: 'a7', item: 'a7', show: true, prev: true, grp: true, det: true }
  ];
  const first = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map(), false);
  assert.deepEqual(shapeRows(first), expectedDefault, '折叠态投影结果必须保持等价');
  const second = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map(), false);
  assert.deepEqual(shapeRows(second), expectedDefault, '命中 item WeakMap 缓存后结果必须不变');

  const openRows = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map([[1, true]]), false);
  assert.deepEqual(Array.from(openRows, (row) => row.item?.id ?? ('p' + row.process?.turn)),
    ['u1', 'p1', 'a3', 'a4', 't5', 'u6', 'a7'], '展开覆盖后应露出折叠项');
  assert.equal(openRows[1].process.open, true, '展开覆盖必须生效');
  assert.equal(openRows[1].process.canToggle, true, '可折叠轮次应保持可切换');

  const unsorted = mod.desktopTranscriptRows(items, [turn2, turn1], policy, new Map(), false);
  assert.deepEqual(shapeRows(unsorted), expectedDefault, '乱序 turns 输入必须按 startSequence 排序得到同一投影');

  const cloned = items.map((item) => ({ ...item }));
  assert.deepEqual(shapeRows(mod.desktopTranscriptRows(cloned, [turn1, turn2], policy, new Map(), false)), expectedDefault,
    '全新 item 实例（缓存未命中）与缓存命中结果必须一致');

  const verbose = { ...policy, displayMode: 'verbose', foldCompletedTurns: false, stepGrouping: 'none' };
  const verboseIds = Array.from(mod.desktopTranscriptRows(items, [turn1, turn2], verbose, new Map(), false),
    (row) => row.item?.id ?? ('p' + row.process?.turn));
  assert.deepEqual(verboseIds, ['u1', 'p1', 'a3', 'a4', 't5', 'u6', 'a7'], 'verbose 档不得折叠任何行');
  assert.equal(mod.desktopTranscriptItemIsResponse(items[2]), true, 'assistant 正文应答分类保持');
  assert.equal(mod.desktopTranscriptItemIsResponse(items[0]), false, '用户消息不算应答行');
  assert.equal(mod.desktopTranscriptItemHasReasoningBlocks(items[2]), true, 'reasoning 块存在性保持');
  assert.equal(mod.desktopTranscriptItemHasReasoningBlocks(items[2]), true, 'reasoning 判定缓存命中后结果保持一致');
  assert.equal(mod.desktopTranscriptItemHasReasoningBlocks(items[0]), false, '无 assistantBlocks 不算 reasoning');
  const reasoningOnly = { id: 'r1', sequence: 8, assistantBlocks: [{ kind: 'reasoning', index: 0, text: 'think' }],
    message: { id: 'r1', speaker: 'assistant', body: '' } };
  assert.equal(mod.reply(reasoningOnly), false, '纯 reasoning 消息不算正文应答');
  assert.equal(mod.hasReasoning(reasoningOnly), true, '纯 reasoning 消息应判定存在 reasoning');
  assert.equal(mod.hasReasoning(reasoningOnly), true, 'reasoning 缓存命中后结果保持一致');
  assert.equal(mod.reply(items[2]), true, '带正文块的消息算应答');
  assert.equal(mod.reply(items[2]), true, 'reply 缓存命中后结果保持一致');
}

/* ── #6 LazyForEach 列表源 ─────────────────────────────────────── */

function checkListSource(listText) {
  const code = stripTypeScriptTypes(listText.slice(listText.indexOf('export class DesktopTranscriptListSource')).replace(/^export /, ''));
  const cls = runInNewContext(code + '\n;DesktopTranscriptListSource', {
    DataOperationType: { RELOAD: 'reload', ADD: 'add', DELETE: 'delete', CHANGE: 'change' }
  });
  const source = new cls();
  const events = [];
  source.registerDataChangeListener({ onDatasetChange(operations) { events.push(...operations); } });
  const cell = (key) => ({ key: key, row: { key: key, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false } });
  const a = [cell('a'), cell('b')];
  source.replace(a, false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'add', index: 0, count: 2 }]), '首次装载应发 ADD');
  assert.equal(source.totalCount(), 2);
  assert.equal(source.getData(1).key, 'b');

  source.replace(a, false);
  assert.equal(events.length, 0, '同一 items 数组重复 replace 必须 no-op');
  source.replace(a, true);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'reload' }]), '同一 items 数组 reset=true 仍须 RELOAD');

  const ab = [cell('a'), cell('b')];
  source.replace(ab, false);
  assert.equal(events.length, 0, '键完全相同的新数组不得发事件');
  const abc = [cell('a'), cell('b'), cell('c')];
  source.replace(abc, false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'add', index: 2, count: 1 }]), '尾部追加应发 ADD');
  const axc = [cell('a'), cell('x'), cell('c')];
  source.replace(axc, false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'change', index: 1, key: 'x' }]),
    '中间单行换键应发 CHANGE');
}

/* ── #14 消息扫描缓存 / 块拆分缓存 / 槽名 Set ──────────────────── */

function checkMessageCaches(pane) {
  const scanConst = 'const desktopMessageBodyScans: WeakMap<Object, DesktopMessageBodyScan> = new WeakMap<Object, DesktopMessageBodyScan>();';
  const splitConst = 'const desktopAssistantBlockSplits: WeakMap<Object, DesktopAssistantBlockSplit> =\n  new WeakMap<Object, DesktopAssistantBlockSplit>();';
  assert.ok(pane.includes(scanConst), '缺少正文扫描 WeakMap 缓存');
  assert.ok(pane.includes(splitConst.replaceAll('\n', '\r\n')) || pane.includes(splitConst), '缺少 assistantBlocks 拆分缓存');
  const scanFn = braceBlock(pane, 'function desktopMessageBodyScan(');
  const splitFn = braceBlock(pane, 'function desktopAssistantBlockSplit(');
  assert.ok(scanFn.length > 0 && splitFn.length > 0, '缺少消息扫描 / 块拆分缓存函数');

  let secretCalls = 0;
  let quoteCalls = 0;
  let skillCalls = 0;
  const code = stripTypeScriptTypes([scanConst, splitConst, scanFn, splitFn].join('\n') +
    '\n;({ desktopMessageBodyScan, desktopAssistantBlockSplit })');
  const mod = runInNewContext(code, {
    desktopSecretRanges: (body) => { secretCalls++; return body.includes('sk-') ? [[0, 3]] : []; },
    desktopMessageQuotes: (body) => { quoteCalls++; return body.includes('>') ? [{}] : []; },
    desktopMayHaveSkillReference: (body) => { skillCalls++; return body.includes('/'); }
  });
  const item = { id: 'm1' };
  const body = 'hi @alice /skill sk-123 > q';
  const first = mod.desktopMessageBodyScan(item, body);
  assert.deepEqual({ ...first }, { body: body, at: true, secret: true, quote: true, skill: true }, '扫描结果应与直接判定一致');
  assert.deepEqual([secretCalls, quoteCalls, skillCalls], [1, 1, 1], '首次扫描各调一次');
  const again = mod.desktopMessageBodyScan(item, body);
  assert.equal(again, first, '同 item 同正文必须命中缓存返回同一对象');
  assert.deepEqual([secretCalls, quoteCalls, skillCalls], [1, 1, 1], '缓存命中不得重复扫描');

  const changed = mod.desktopMessageBodyScan(item, 'plain body');
  assert.deepEqual({ ...changed }, { body: 'plain body', at: false, secret: false, quote: false, skill: false },
    '正文变化必须重扫并返回新结果');
  assert.deepEqual([secretCalls, quoteCalls, skillCalls], [2, 2, 2], '正文变化应各重扫一次');
  mod.desktopMessageBodyScan(item, 'plain body');
  assert.deepEqual([secretCalls, quoteCalls, skillCalls], [2, 2, 2], '新正文缓存应命中');
  mod.desktopMessageBodyScan({ id: 'm2' }, 'plain body');
  assert.deepEqual([secretCalls, quoteCalls, skillCalls], [3, 3, 3], '不同 item 各自缓存');

  const blocks = [
    { kind: 'reasoning', index: 0, text: 'r0' }, { kind: 'text', index: 1, text: 't1' },
    { kind: 'reasoning', index: 2, text: 'r2' }, { kind: 'images', index: 3 }, { kind: 'text', index: 4, text: 't4' }
  ];
  const split = mod.desktopAssistantBlockSplit(blocks);
  assert.equal(JSON.stringify(split.reasoning.map((b) => b.index)), JSON.stringify([0, 2]), 'reasoning 拆分顺序保持');
  assert.equal(JSON.stringify(split.response.map((b) => b.index)), JSON.stringify([1, 3, 4]), 'response 拆分顺序保持');
  assert.equal(mod.desktopAssistantBlockSplit(blocks), split, '同数组实例必须复用拆分结果');
  const other = mod.desktopAssistantBlockSplit([{ kind: 'text', index: 9, text: 'x' }]);
  assert.notEqual(other, split, '不同数组不得共用缓存');
  assert.equal(split.reasoning.length, 2, 'reasoning 拆分长度');
  assert.equal(other.reasoning.length, 0, '无 reasoning 时为空');
  assert.equal(JSON.stringify(other.response.map((b) => b.index)), JSON.stringify([9]), 'response 分到正文块');

  const messageBody = pane.slice(pane.indexOf('private Message(item:'), pane.indexOf('private hoverRow('));
  assert.ok(messageBody.length > 0, '找不到 Message builder');
  assert.ok(messageBody.includes('this.messageNeedsReferenceBody(item, referenceLabels)'), 'Message 未接入正文扫描缓存');
  assert.ok(messageBody.includes('this.messageHasAtReference(item, referenceLabels)'), 'nodeKey 未复用 @ 扫描结果');
  assert.ok(!messageBody.includes('desktopSecretRanges(item.body)') && !messageBody.includes('desktopMessageQuotes(item.body)'),
    'Message 不得在重建时直接全量扫描正文');
  assert.ok(messageBody.includes('this.messageReasoningBlocks(assistantBlocks)') &&
    messageBody.includes('this.messageResponseBlocks(assistantBlocks)'), 'Message 未接入块拆分缓存');
  assert.ok(!messageBody.includes('assistantBlocks.filter('), 'Message 不得每次重建 filter 块数组');
  assert.ok(pane.includes('private messageNeedsReferenceBody(') && pane.includes('private messageHasAtReference(') &&
    pane.includes('private messageReasoningBlocks(') && pane.includes('private messageResponseBlocks('),
  '缺少消息缓存辅助方法');

  // 门禁等价：引用渲染条件与旧内联式同序语义（referenceLabels 优先短路，其次扫描标记）。
  const needs = sliceMethod(pane, 'private messageNeedsReferenceBody(item: TrajectoryItem, referenceLabels: string[]): boolean {');
  assert.ok(needs.includes('if (scan.at || scan.secret || scan.quote) { return true; }') &&
    needs.includes('return scan.skill && this.snapshot?.subagent === undefined;'), '引用渲染条件语义被改写');
  const hasAt = sliceMethod(pane, 'private messageHasAtReference(item: TrajectoryItem, referenceLabels: string[]): boolean {');
  assert.ok(hasAt.includes('.at;'), 'nodeKey @ 判定被改写');

  // 槽名 Set：O(1) 查表、未同步时回退线性扫描；上报 / 重置同步。
  const slotProbe = compileClass([
    sliceMethod(pane, 'private userSlotSourceName(mode: string): string {'),
    sliceMethod(pane, 'private userNodeSlotsExact(): boolean {'),
    sliceMethod(pane, 'private userSlotRegistered(mode: string): boolean {'),
    sliceMethod(pane, 'private onUserNodeSeatSlotNames(session: string, names: string[]): void {'),
    sliceMethod(pane, 'private sameUserNodeSlotNames(next: string[]): boolean {'),
    sliceMethod(pane, 'private isUserNodeSlotName(name: string): boolean {'),
    sliceMethod(pane, 'private resetUserNodeSlots(): void {')
  ], {
    DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS: 'm-actions', DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES: 'm-images',
    DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT: 'm-content', DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT: 'm-text',
    DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE: 'm-text-node'
  });
  const sp = new slotProbe();
  Object.assign(sp, {
    sessionId: 's', snapshot: { sessionId: 's' }, embedded: false, userNodeSlotNames: [],
    userNodeSlotsKnown: false, userNodeSlotsSession: ''
  });
  sp.onUserNodeSeatSlotNames('s', ['conversation.user.text.node', 'bogus', 'conversation.user.text.node']);
  assert.equal(JSON.stringify(sp.userNodeSlotNames), JSON.stringify(['conversation.user.text.node']),
    '槽名上报应去重并只留白名单');
  assert.ok(sp.userSlotNameSet !== undefined && typeof sp.userSlotNameSet.has === 'function' &&
    sp.userSlotNameSet.has('conversation.user.text.node'), '槽名上报必须同步 Set 镜像');
  assert.equal(sp.userSlotRegistered('m-text-node'), true, '已注册槽应放行');
  assert.equal(sp.userSlotRegistered('m-text'), false, '未注册槽必须拒绝');

  let someCalls = 0;
  sp.userNodeSlotNames = { length: 1, some() { someCalls++; return true; }, includes() { return true; } };
  assert.equal(sp.userSlotRegistered('m-text-node'), true, 'Set 镜像命中时应返回已注册');
  assert.equal(someCalls, 0, 'Set 镜像命中时不得线性扫描槽名数组');
  sp.userSlotNameSet = undefined;
  assert.equal(sp.userSlotRegistered('m-text-node'), true, 'Set 缺失时回退线性扫描仍须正确');
  assert.equal(someCalls, 1, 'Set 缺失时必须回退线性扫描');

  sp.userNodeSlotNames = ['conversation.user.text.node'];
  sp.userNodeSlotNames = sp.userNodeSlotNames;
  sp.userNodeSlotNames = ['conversation.user.text.node'];
  const namesRef = sp.userNodeSlotNames;
  sp.onUserNodeSeatSlotNames('s', ['conversation.user.text.node']);
  assert.equal(sp.userNodeSlotNames, namesRef, '同槽集合重报不得重写 @State');
  sp.resetUserNodeSlots();
  assert.equal(sp.userNodeSlotNames.length, 0, '重置应清空槽名');
  assert.equal(sp.userSlotNameSet, undefined, '重置应清空 Set 镜像');
  assert.ok(pane.includes('this.userSlotNameSet = new Set<string>(next);') &&
    pane.includes('this.userSlotNameSet = undefined;'), '缺少 Set 同步锚点');
}

/* ── #11 Workspace resize / 收展同值守卫 ─────────────────────── */

function checkWorkspaceResize(workspaceText) {
  for (const anchor of [
    'if (this.sidebarWidth !== next) { this.sidebarWidth = next; }\n    if (this.sidebarTrackWidth !== next) { this.sidebarTrackWidth = next; }',
    'if (this.dockDragWidth !== 0) { this.dockDragWidth = 0; }\n    if (this.dockDragFraction !== 0) { this.dockDragFraction = 0; }',
    'const nextX = Math.max(0, Math.min(this.workbenchWidth - 160, x + 12));\n    const nextY = Math.max(0, Math.min(this.workbenchHeight - 28, y + 9));\n    if (this.dockDragX !== nextX) { this.dockDragX = nextX; }\n    if (this.dockDragY !== nextY) { this.dockDragY = nextY; }',
    'if (this.sidebarTrackWidth !== trackWidth) { this.sidebarTrackWidth = trackWidth; }\n    const handleWidth = collapsed ? 0 : SIDEBAR_HANDLE_WIDTH;\n    if (this.sidebarHandleWidth !== handleWidth) { this.sidebarHandleWidth = handleWidth; }',
    'if (prior === undefined || prior.x !== next.x || prior.y !== next.y ||',
    'if (this.sidebarWidth !== nextSidebar) { this.sidebarWidth = nextSidebar; }',
    'if (this.sidebarContentWidth !== collapseWidth) { this.sidebarContentWidth = collapseWidth; }',
    'if (this.sessionDropPane !== nextPane) { this.sessionDropPane = nextPane; }',
    'if (this.dockDropCue !== nextCue) { this.dockDropCue = nextCue; }'
  ]) {
    assert.ok(workspaceText.includes(anchor), 'DesktopWorkspace 缺少同值/合并写入锚点：' + anchor.split('\n')[0]);
  }

  const finishSidebar = sliceMethod(workspaceText, 'private finishSidebarResize(commit: boolean): void {');
  const finishDock = sliceMethod(workspaceText, 'private finishDockResize(commit: boolean): void {');
  const positionDrag = sliceMethod(workspaceText, 'private positionSidebarDrag(x: number, y: number): void {');
  const collapseNow = sliceMethod(workspaceText, 'private setSidebarCollapsedNow(collapsed: boolean): void {');
  const updateFloat = sliceMethod(workspaceText, 'private updateFloatResize(dx: number, dy: number): void {');
  const finishFloat = sliceMethod(workspaceText, 'private finishFloatResize(commit: boolean): void {');
  let saved = 0;
  const Probe = compileClass([finishSidebar, finishDock, positionDrag, collapseNow, updateFloat, finishFloat], {
    SIDEBAR_COLLAPSED_WIDTH: 56,
    SIDEBAR_HANDLE_WIDTH: 6,
    saveDesktopSidebarWidth: () => { saved++; },
    desktopDockResize: (dock, width, fraction) => ({ ...dock, width, fraction })
  });
  const p = new Probe();
  Object.assign(p, {
    workbenchWidth: 1000, workbenchHeight: 800,
    getUIContext: () => ({ getHostContext: () => ({}) }),
    cancelSidebarAnimation: () => {}, suspendRowProjection: () => {},
    constrainFloat: (rect) => rect, setDock: () => {},
    clampSidebarWidth: (value) => Math.min(Math.max(56, value), 320)
  });

  p.sidebarDragStart = 120;
  const user = tracked(p, 'sidebarUserWidth', 120);
  const width = tracked(p, 'sidebarWidth', 120);
  const track = tracked(p, 'sidebarTrackWidth', 120);
  const resizing = tracked(p, 'sidebarResizing', false);
  p.finishSidebarResize(false);
  assert.equal(user.counter.writes + width.counter.writes + track.counter.writes + resizing.counter.writes, 0,
    '取消拖动但宽度未变时不得写 @State');
  p.sidebarDragStart = 100;
  p.finishSidebarResize(false);
  assert.deepEqual([user.counter.writes, width.counter.writes, track.counter.writes], [1, 1, 1],
    '取消拖动回到起始宽时应各写一次');
  p.finishSidebarResize(false);
  assert.deepEqual([user.counter.writes, width.counter.writes, track.counter.writes], [1, 1, 1],
    '重复收尾不得再次写入');
  p.sidebarDragStart = 100;
  const user2 = tracked(p, 'sidebarUserWidth', 100);
  p.finishSidebarResize(true);
  assert.equal(user2.counter.writes, 0, '提交同宽不得重写 sidebarUserWidth');
  assert.equal(saved, 1, '提交仍须持久化一次');
  p.finishSidebarResize(true);
  assert.equal(saved, 2, '每次提交都持久化（行为保持）');

  p.sessionId = 's';
  const dockWidth = tracked(p, 'dockDragWidth', 0);
  const dockFraction = tracked(p, 'dockDragFraction', 0);
  p.finishDockResize(false);
  assert.equal(dockWidth.counter.writes + dockFraction.counter.writes, 0, '无拖动收尾不得写 dock 拖动状态');
  p.finishDockResize(false);
  assert.equal(dockWidth.counter.writes + dockFraction.counter.writes, 0, '重复无拖动收尾不得写入');
  p.dockDragWidth = 250;
  p.dockDragFraction = 0.5;
  dockWidth.seed(250);
  dockFraction.seed(0.5);
  dockWidth.counter.writes = 0;
  dockFraction.counter.writes = 0;
  p.finishDockResize(false);
  assert.equal(dockWidth.counter.writes, 1, '清理非零 dockDragWidth 应写入一次');
  assert.equal(dockFraction.counter.writes, 1, '清理非零 dockDragFraction 应写入一次');
  p.finishDockResize(false);
  assert.equal(dockWidth.counter.writes + dockFraction.counter.writes, 2, '已清零后不得再写');

  const dragX = tracked(p, 'dockDragX', 0);
  const dragY = tracked(p, 'dockDragY', 0);
  p.positionSidebarDrag(10, 10);
  assert.deepEqual([dragX.counter.writes, dragY.counter.writes], [1, 1], '首次定位应写入');
  p.positionSidebarDrag(10, 10);
  assert.deepEqual([dragX.counter.writes, dragY.counter.writes], [1, 1], '同坐标定位帧不得重复写入');
  p.positionSidebarDrag(20, 10);
  assert.deepEqual([dragX.counter.writes, dragY.counter.writes], [2, 1], '横坐标变化只写该轴');

  p.sidebarCollapsed = false;
  p.sidebarWidth = 200;
  const collapsed = tracked(p, 'sidebarCollapsed', false);
  const expandTrack = tracked(p, 'sidebarTrackWidth', 200);
  const handle = tracked(p, 'sidebarHandleWidth', 6);
  p.setSidebarCollapsedNow(false);
  assert.equal(collapsed.counter.writes + expandTrack.counter.writes + handle.counter.writes, 0,
    '同收起态落位不得重复写 @State');
  p.setSidebarCollapsedNow(true);
  assert.deepEqual([collapsed.counter.writes, expandTrack.counter.writes, handle.counter.writes], [1, 1, 1],
    '切换收起应各写一次');
  p.setSidebarCollapsedNow(true);
  assert.deepEqual([collapsed.counter.writes, expandTrack.counter.writes, handle.counter.writes], [1, 1, 1],
    '重复同态不得再写');

  p.floatOrigin = { x: 10, y: 10, width: 200, height: 150 };
  const preview = tracked(p, 'floatPreview', undefined);
  p.updateFloatResize(0, 0);
  assert.equal(preview.counter.writes, 1, '浮窗 resize 首帧应写入预览');
  p.updateFloatResize(0, 0);
  assert.equal(preview.counter.writes, 1, '浮窗 resize 同尺寸帧不得重复写入');
  p.updateFloatResize(5, 0);
  assert.equal(preview.counter.writes, 2, '浮窗尺寸变化应写入');
  const gesture = tracked(p, 'floatGestureTab', 'tab');
  p.finishFloatResize(false);
  assert.equal(gesture.counter.writes, 1, '结束浮窗手势应清空 gesture tab');
  assert.equal(preview.counter.writes, 3, '结束浮窗手势应清空预览');
  p.finishFloatResize(false);
  assert.equal(gesture.counter.writes + preview.counter.writes, 4, '已清空后重复收尾不得再写');
}

/* ── 入口 ─────────────────────────────────────────────────────── */

function judge(texts) {
  const problems = [];
  const run = (label, check) => {
    try { check(); } catch (error) { problems.push(label + '：' + error.message); }
  };
  run('结构未变 early-out', () => checkStructureEarlyOut(texts.pane));
  run('投影 memo', () => checkRefreshMemo(texts.pane));
  run('行级派生缓存', () => checkPresentationCaches(texts.presentation));
  run('列表源 replace', () => checkListSource(texts.list));
  run('消息扫描 / 槽名缓存', () => checkMessageCaches(texts.pane));
  run('Workspace resize', () => checkWorkspaceResize(texts.workspace));
  return problems;
}

function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) { texts[key] = readText(key); }
  return texts;
}

function mutate(texts, file, target, replacement) {
  assert.ok(texts[file].includes(target), `变异锚点不存在：${FILES[file]} :: ${target}`);
  return { ...texts, [file]: texts[file].replace(target, replacement) };
}

function selfTest(texts) {
  const baseline = judge(texts);
  if (baseline.length > 0) {
    console.error('self-test 基线应为绿，实际：');
    for (const problem of baseline) { console.error('  ' + problem); }
    process.exit(1);
  }
  const mutants = [
    ['结构 early-out 忽略标量指纹', (t) => mutate(t, 'pane', 'this.structureFlags === flags)', 'true)')],
    ['结构 early-out 忽略宽度键', (t) => mutate(t, 'pane',
      'if (this.widthLayoutKey.length === 0 && !this.embedded) { return false; }',
      'if (false) { return false; }')],
    ['结构 early-out 忽略 inbox 引用', (t) => mutate(t, 'pane',
      '&& this.structureInbox === inbox &&', '&& true &&')],
    ['onSnapshotChanged transcript 变化不走完整刷新', (t) => mutate(t, 'pane',
      'const structureSame = sameSession && !transcriptChanged && this.structureUnchanged(this.snapshot);',
      'const structureSame = sameSession && this.structureUnchanged(this.snapshot);')],
    ['onSnapshotChanged 结构变化分支漏跑 outline', (t) => mutate(t, 'pane',
      'this.updateConversationWidth();\n      this.refreshTurnOutline();\n      this.updateHistoryPaging();',
      'this.updateConversationWidth();\n      this.updateHistoryPaging();')],
    ['投影 memo 忽略 force', (t) => mutate(t, 'pane',
      'if (!force && cachedProjection !== undefined && snapshot !== undefined) {',
      'if (cachedProjection !== undefined && snapshot !== undefined) {')],
    ['投影 memo 忽略 pending', (t) => mutate(t, 'pane',
      'this.developerTools === cachedProjection.developerTools && pending === cachedProjection.pending &&',
      'this.developerTools === cachedProjection.developerTools && true &&')],
    ['投影 memo 忽略 policy 字段', (t) => mutate(t, 'pane',
      'policyNow.foldCompletedTurns === cachedProjection.foldCompletedTurns &&', 'true &&')],
    ['投影 memo 忽略 expandedReasoning', (t) => mutate(t, 'pane',
      'this.expandedReasoning === cachedProjection.expandedReasoning &&', 'true &&')],
    ['投影 memo 忽略条目内容比较', (t) => mutate(t, 'pane',
      'if (previousItems[index] !== itemsNow[index]) { reusableProjection = false; break; }',
      'if (false) { reusableProjection = false; break; }')],
    ['turns 有序快速路径忽略乱序', (t) => mutate(t, 'presentation',
      'const started = startedSorted ? turns :', 'const started = turns;')],
    ['reply 缓存命中取反', (t) => mutate(t, 'presentation',
      'const cached = transcriptReplyItems.get(item);\n  if (cached !== undefined) { return cached; }',
      'const cached = transcriptReplyItems.get(item);\n  if (cached !== undefined) { return !cached; }')],
    ['hasReasoning 缓存命中取反', (t) => mutate(t, 'presentation',
      'const cached = transcriptReasoningItems.get(item);\n  if (cached !== undefined) { return cached; }',
      'const cached = transcriptReasoningItems.get(item);\n  if (cached !== undefined) { return !cached; }')],
    ['hasReasoningBlocks 缓存命中取反', (t) => mutate(t, 'presentation',
      'const cached = transcriptReasoningItems.get(item);\n  if (cached !== undefined) { return cached; }',
      'const cached = transcriptReasoningItems.get(item);\n  if (cached !== undefined) { return !cached; }')],
    ['列表源同数组 reset 丢 RELOAD', (t) => mutate(t, 'list',
      'if (items === this.items) {\n      if (reset) { this.notify([{ type: DataOperationType.RELOAD }]); }\n      return;\n    }',
      'if (items === this.items) { return; }')],
    ['正文扫描缓存忽略正文变化', (t) => mutate(t, 'pane',
      'if (cached !== undefined && cached.body === body) { return cached; }',
      'if (cached !== undefined) { return cached; }')],
    ['正文扫描缓存忽略密钥标记', (t) => mutate(t, 'pane',
      'secret: desktopSecretRanges(body).length > 0,', 'secret: false,')],
    ['块拆分缓存不命中', (t) => mutate(t, 'pane',
      'const cached = desktopAssistantBlockSplits.get(blocks);\n  if (cached !== undefined) { return cached; }',
      'const cached = desktopAssistantBlockSplits.get(blocks);\n  if (false) { return cached; }')],
    ['槽名 Set 未同步', (t) => mutate(t, 'pane',
      'this.userSlotNameSet = new Set<string>(next);', 'this.userSlotNameSet = undefined;')],
    ['槽名 Set 查表回退成线性扫描', (t) => mutate(t, 'pane',
      'if (names !== undefined) { return names.has(slot); }', 'if (false) { return names.has(slot); }')],
    ['finishSidebarResize 取消轨道守卫', (t) => mutate(t, 'workspace',
      'if (this.sidebarTrackWidth !== next) { this.sidebarTrackWidth = next; }',
      'this.sidebarTrackWidth = next;')],
    ['finishDockResize 无条件清两次', (t) => mutate(t, 'workspace',
      'if (this.dockDragWidth !== 0) { this.dockDragWidth = 0; }', 'this.dockDragWidth = 0;')],
    ['positionSidebarDrag 丢掉同值守卫', (t) => mutate(t, 'workspace',
      'if (this.dockDragX !== nextX) { this.dockDragX = nextX; }', 'this.dockDragX = nextX;')],
    ['setSidebarCollapsedNow 丢掉手柄守卫', (t) => mutate(t, 'workspace',
      'if (this.sidebarHandleWidth !== handleWidth) { this.sidebarHandleWidth = handleWidth; }',
      'this.sidebarHandleWidth = handleWidth;')],
    ['updateFloatResize 丢掉预览同值守卫', (t) => mutate(t, 'workspace',
      'if (prior === undefined || prior.x !== next.x || prior.y !== next.y ||',
      'if (true || prior.x !== next.x || prior.y !== next.y ||')],
    ['finishFloatResize 无条件清预览', (t) => mutate(t, 'workspace',
      'if (this.floatPreview !== undefined) { this.floatPreview = undefined; }',
      'this.floatPreview = undefined;')]
  ];
  for (const [label, build] of mutants) {
    const changed = build(texts);
    const problems = judge(changed);
    assert.ok(problems.length > 0, 'self-test 未拒绝变异：' + label);
  }
  console.log('PASS', mutants.length, 'streaming/session performance residual regressions rejected');
}

const texts = load();
const problems = judge(texts);
if (problems.length > 0) {
  console.error('check-streaming-performance-3 失败：');
  for (const problem of problems) { console.error('  ' + problem); }
  process.exit(1);
}
if (process.argv.includes('--self-test')) { selfTest(texts); }
console.log('check-streaming-performance-3 OK：结构 early-out、投影 memo、行级缓存、列表源、消息扫描与 resize 同值守卫行为等价。');