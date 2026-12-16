#!/usr/bin/env node
/**
 * 门禁：第九轮任务 4 —— transcript 按 turn / 项前缀增量重投影、LazyForEach 列表增量与 TextController 决策。
 *
 * 全部钉行为等价：
 *   · DesktopTranscriptPresentation.desktopTranscriptRowsIncremental 与全量 desktopTranscriptRows 逐行等价
 *     （键 / 顺序 / 行 flags / disclosure 字段 / 空行数量 / 当前 item 引用），覆盖：
 *     首次全量、输入未变快路径、等价重建 wrapper、尾部追加/替换/删除、边界对象更新、历史插入、
 *     waitForInput 跨轮切换、override/policy/pending 变更、turns 乱序、items 序列非单调、
 *     进程状态变更（同 version）与 wrapper 重建、多类型 item / 多策略矩阵、随机序列差分。
 *   · 稳定前缀的轮次不重扫：受影响轮次之前、引用稳定的 item 的投影字段不被读取，行对象按引用复用；
 *     新建但内容等价的 wrapper 不会让 UI 继续引用旧 wrapper（row.item 始终是当前输入项）。
 *   · DesktopTranscriptListSource.replace：引用相同前缀不读 key；追加/前插/中间增删/改键/同键重排语义不变。
 *   · DesktopConversationPane：refreshTranscript 经增量投影线程化 transcriptRowsState，换会话清空；
 *     保留 LazyForEach(this.transcriptList) 与 cell.key 键；TextController 仍逐次渲染新建、不跨行缓存。
 *
 * 用法：
 *   node tools/check-streaming-performance-5.mjs
 *   node tools/check-streaming-performance-5.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  presentation: 'entry/src/main/ets/desktop/DesktopTranscriptPresentation.ets',
  list: 'entry/src/main/ets/desktop/DesktopTranscriptListSource.ets'
};

const PROJECTION_GLOBALS = {
  Speaker: { USER: 'user', ASSISTANT: 'assistant' },
  TrajectoryKind: { ERROR: 'error', REASONING: 'reasoning', NORMAL: 'normal', TOOL: 'tool' },
  ToolState: { PENDING: 'pending', RUNNING: 'running', SUCCESS: 'success', FAILED: 'failed', REJECTED: 'rejected' }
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
    if (ch === '{') { depth++; } else if (ch === '}') {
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

function loadProjection(presentation) {
  const slice = presentation.slice(presentation.indexOf('function itemTurn(')).replace(/^export /gm, '');
  const code = stripTypeScriptTypes(slice +
    '\n;({ desktopTranscriptRows, desktopTranscriptRowsIncremental, sameTranscriptItem })');
  return runInNewContext(code, { ...PROJECTION_GLOBALS });
}

function loadList(listText) {
  const code = stripTypeScriptTypes(listText.slice(listText.indexOf('export class DesktopTranscriptListSource'))
    .replace(/^export /, ''));
  return runInNewContext(code + '\n;DesktopTranscriptListSource', {
    DataOperationType: { RELOAD: 'reload', ADD: 'add', DELETE: 'delete', CHANGE: 'change' }
  });
}

/* ── 夹具 ─────────────────────────────────────────────────────── */

function policy(over) {
  return Object.assign({
    displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final',
    stepGrouping: 'collapsed', liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true
  }, over || {});
}

function turn(number, startSequence, endSequence, over) {
  return Object.assign({
    turn: number, startSequence, endSequence, endReason: endSequence >= 0 ? 'completed' : '',
    startTime: endSequence >= 0 ? 1000 : 0, endTime: endSequence >= 0 ? 4200 : -1,
    latestStep: endSequence >= 0 ? endSequence : -1, answerSequence: endSequence >= 0 ? endSequence : -1,
    inputSequences: []
  }, over || {});
}

function userItem(sequence, turnNumber, body) {
  const id = 'u' + sequence;
  return { id, sequence, turn: turnNumber, message: { id, speaker: 'user', kind: 'normal', body, reasoning: '' } };
}

function assistantItem(sequence, turnNumber, body, reasoning) {
  const id = 'a' + sequence;
  return {
    id, sequence, turn: turnNumber,
    message: { id, speaker: 'assistant', kind: 'normal', body, reasoning: reasoning || '' }
  };
}

function processItem(sequence, turnNumber, options) {
  const opts = options || {};
  const step = {
    id: 'step' + sequence, sequence, interrupted: opts.interrupted === true,
    error: opts.error === true ? 'failed' : '',
    item: { toolName: opts.toolName || 'read_file', toolState: opts.toolState || 'success' }
  };
  return {
    id: 'p' + sequence, sequence,
    process: {
      id: 'p' + sequence, sequence, turn: turnNumber, version: opts.version || 'v1',
      steps: [step], closed: opts.closed === true
    }
  };
}

function cloneProcessItem(item, over) {
  const next = Object.assign({}, item, {
    process: Object.assign({}, item.process, {
      steps: item.process.steps.map((step) => Object.assign({}, step, {
        item: Object.assign({}, step.item, (over || {}).stepItem || {})
      }))
    })
  });
  if (over && over.process) { Object.assign(next.process, over.process); }
  return next;
}

function shapeRows(rows, items) {
  return Array.from(rows, (row) => row.process !== undefined ? {
    kind: 'disclosure', key: row.key, turn: row.turn,
    process: {
      turn: row.process.turn, anchorSequence: row.process.anchorSequence, status: row.process.status,
      elapsedMs: row.process.elapsedMs, open: row.process.open, canToggle: row.process.canToggle
    }
  } : {
    kind: 'item', key: row.key, itemIndex: items.indexOf(row.item), turn: row.turn,
    showReasoning: row.showReasoning, previewReasoning: row.previewReasoning,
    groupProcess: row.groupProcess, liveProcessDetail: row.liveProcessDetail
  });
}

function assertEquivalent(mod, items, turns, projectionPolicy, overrides, pending, state, label) {
  const expected = mod.desktopTranscriptRows(items, turns, projectionPolicy, overrides, pending);
  const next = mod.desktopTranscriptRowsIncremental(state, items, turns, projectionPolicy, overrides, pending);
  assert.equal(JSON.stringify(shapeRows(next.rows, items)), JSON.stringify(shapeRows(expected, items)), label);
  for (const row of next.rows) {
    if (row.item !== undefined) {
      assert.ok(items.includes(row.item), label + '：行必须引用当前输入的 item 实例');
    }
  }
  return next;
}

/* ── #1 增量和全量逐行等价 + 类型/策略矩阵 ─────────────────────── */

function matrixFixture() {
  const turns = [
    turn(1, 1, 9, { endReason: 'completed', inputSequences: [1, 7] }),
    turn(2, 10, -1, { endReason: '', inputSequences: [10] })
  ];
  const items = [
    userItem(1, 1, 'prompt'),
    { id: 'att1', sequence: 2, turn: 1, attachments: [{ name: 'shot.png' }] },
    { id: 'ctx2', sequence: 3, turn: 1, contextMessage: { kind: 'context' } },
    processItem(4, 1, { toolState: 'failed', error: true, interrupted: true }),
    { id: 'ntc5', sequence: 5, turn: 1, notice: { kind: 'retry' } },
    {
      id: 'a6', sequence: 6, turn: 1,
      message: { id: 'a6', speaker: 'assistant', kind: 'normal', body: 'answer', reasoning: 'think' },
      assistantBlocks: [{ kind: 'reasoning', text: 'think' }, { kind: 'text', text: 'answer' }]
    },
    userItem(7, 1, 'steer'),
    { id: 'err8', sequence: 8, turn: 1, message: { id: 'err8', speaker: 'assistant', kind: 'error', body: '', reasoning: '' } },
    { id: 'tail9', sequence: 9, turn: 1, replyTail: { turn: 1, endSeq: 9, messageId: 'a6', text: 'answer' } },
    userItem(10, 2, 'next'),
    { id: 'plan11', sequence: 11, turn: 2, plan: { id: 'plan' } },
    { id: 'art12', sequence: 12, turn: 2, artifacts: { turn: 2, files: [{ path: 'a.ts' }], changeSequence: 1 } },
    { id: 'cmd13', sequence: 13, turn: 2, command: { id: 'cmd', completed: true } },
    { id: 'wf14', sequence: 14, turn: 2, workflow: { name: 'flow' } },
    { id: 'cor15', sequence: 15, turn: 2, cordis: { id: 'cordis' } },
    { id: 'ntc16', sequence: 16, turn: 2, notice: { kind: 'info' } },
    { id: 'q17', sequence: 17, turn: 2, questionReply: { answer: 'yes' } },
    { id: 'cmp18', sequence: 18, turn: 2, compaction: { id: 'cmp' } },
    { id: 'h19', sequence: 19, turn: 2, inheritedHistory: true, message: { id: 'h19', speaker: 'user', kind: 'normal', body: 'old', reasoning: '' } }
  ];
  return { turns, items };
}


function checkPrefixReuseFrom(presentation) {
  const mod = loadProjection(presentation);
  const projectionPolicy = policy();
  const turns = [
    turn(1, 1, 2, { inputSequences: [1] }),
    turn(2, 3, -1, { inputSequences: [3] })
  ];
  const items = [userItem(1, 1, 'first'), assistantItem(2, 1, 'answer', 'why'), userItem(3, 2, 'second'),
    assistantItem(4, 2, 'partial', '')];
  const overrides = new Map();
  let state = mod.desktopTranscriptRowsIncremental(undefined, items, turns, projectionPolicy, overrides, false);
  assertEquivalent(mod, items, turns, projectionPolicy, overrides, false, state, '前缀夹具首次');
  const rewrapped = items.map((item, index) => {
    if (index === 1) {
      return Object.assign({}, item, {
        message: Object.assign({}, item.message, { reasoning: item.message.reasoning }),
        assistantBlocks: [{ kind: 'reasoning', text: 'why' }, { kind: 'text', text: 'answer' }]
      });
    }
    return Object.assign({}, item);
  });
  const rewrappedTurns = turns.map((row) => Object.assign({}, row, { inputSequences: row.inputSequences.slice() }));
  state = assertEquivalent(mod, rewrapped, rewrappedTurns, projectionPolicy, overrides, false, state, '等价 wrapper');
  for (const row of state.rows) {
    if (row.item !== undefined) { assert.ok(rewrapped.includes(row.item), '等价 wrapper 不得沿用旧 item 引用'); }
  }
  const stableKeys = state.rows.map((row) => row.key);
  const nextTurn2 = Object.assign({}, rewrappedTurns[1], { latestStep: 5 });
  const appended = rewrapped.concat([assistantItem(5, 2, 'tail', '')]);
  const nextTurns = [rewrappedTurns[0], nextTurn2];
  const previousRows = state.rows.slice();
  state = assertEquivalent(mod, appended, nextTurns, projectionPolicy, overrides, false, state, '尾部追加');
  assert.equal(JSON.stringify(Array.from(state.rows, (row) => row.key).slice(0, stableKeys.length)),
    JSON.stringify(Array.from(stableKeys)), '稳定前缀键必须保持不变');
  const turn1Indexes = [];
  previousRows.forEach((row, index) => {
    const rowTurn = row.process !== undefined ? row.process.turn : row.turn;
    if (rowTurn === 1) { turn1Indexes.push(index); }
  });
  assert.ok(turn1Indexes.length > 0, '夹具必须包含 turn1 行');
  for (const index of turn1Indexes) {
    assert.equal(state.rows[index], previousRows[index], '未受影响轮次的行对象必须按引用复用');
  }

  const readCounter = { reads: 0 };
  const stableMessage = { id: 'a2', speaker: 'assistant', kind: 'normal', body: 'answer', reasoning: 'why' };
  const tracked = {
    id: 'a2', sequence: 2, turn: 1, message: stableMessage,
    assistantBlocks: [{ kind: 'reasoning', text: 'why' }, { kind: 'text', text: 'answer' }]
  };
  // id/sequence/turn 是结构排序字段，前缀边界校验允许读取；投影载荷字段一律不得重读。
  for (const field of ['message', 'assistantBlocks', 'process', 'notice', 'replyTail', 'artifacts',
    'contextMessage', 'questionReply', 'attachments', 'plan', 'cordis', 'command', 'workflow']) {
    const value = tracked[field];
    Object.defineProperty(tracked, field, {
      configurable: true, enumerable: true,
      get() { readCounter.reads++; return value; }
    });
  }
  const readTurns = [
    turn(1, 1, 2, { endReason: 'completed', inputSequences: [1] }),
    turn(2, 3, -1, { inputSequences: [3] })
  ];
  const readItems = [userItem(1, 1, 'first'), tracked, userItem(3, 2, 'second'), assistantItem(4, 2, 'partial', '')];
  let readState = mod.desktopTranscriptRowsIncremental(undefined, readItems, readTurns, projectionPolicy, overrides,
    false);
  readCounter.reads = 0;
  const readNextTurns = [readTurns[0], Object.assign({}, readTurns[1], { latestStep: 5 })];
  const readNextItems = readItems.concat([assistantItem(5, 2, 'tail', '')]);
  readCounter.reads = 0;
  const measured = mod.desktopTranscriptRowsIncremental(readState, readNextItems, readNextTurns, projectionPolicy,
    overrides, false);
  const readsAfterIncremental = readCounter.reads;
  const expectedRows = mod.desktopTranscriptRows(readNextItems, readNextTurns, projectionPolicy, overrides, false);
  assert.equal(JSON.stringify(shapeRows(measured.rows, readNextItems)),
    JSON.stringify(shapeRows(expectedRows, readNextItems)), '稳定前缀不重扫后的投影必须与全量等价');
  assert.equal(readsAfterIncremental, 0, '增量重投影不得读取未受影响轮次稳定 item 的投影字段');
  assert.ok(measured.rows.length > 0);
}

function checkGlobalWith(presentation) {
  const mod = loadProjection(presentation);
  const projectionPolicy = policy({
    collapseTiming: 'next-input', stepGrouping: 'history', foldedReplies: 'final',
    liveProcessDetail: true, settledReasoningPreview: false, foldCompletedTurns: true
  });
  const overrides = new Map();
  const items = [userItem(1, 1, 'go'), processItem(2, 1, { toolState: 'success' }),
    assistantItem(3, 1, 'done', '')];
  const turns = [turn(1, 1, 3, { inputSequences: [1] })];
  let state = mod.desktopTranscriptRowsIncremental(undefined, items, turns, projectionPolicy, overrides, false);
  assertEquivalent(mod, items, turns, projectionPolicy, overrides, false, state, 'waitForInput 初始');
  const firstDisclosure = state.rows.find((row) => row.process !== undefined && row.process.turn === 1);
  assert.ok(firstDisclosure !== undefined, 'turn1 应产生披露行');
  assert.equal(firstDisclosure.process.open, true, '等待输入时默认展开（waitForInput=true）');
  const nextItems = items.concat([userItem(4, 2, 'again'), assistantItem(5, 2, 'working', '')]);
  const nextTurns = [turns[0], turn(2, 4, -1, { inputSequences: [4] })];
  state = assertEquivalent(mod, nextItems, nextTurns, projectionPolicy, overrides, false, state, 'lastInputTurn 跨轮切换');
  const nextDisclosure = state.rows.find((row) => row.process !== undefined && row.process.turn === 1);
  assert.equal(nextDisclosure.process.open, false, '输入进入下一轮后上一轮必须折叠（waitForInput=false）');
  overrides.set(1, true);
  state = assertEquivalent(mod, nextItems, nextTurns, projectionPolicy, overrides, false, state, 'override 原地切换');
  const reopened = state.rows.find((row) => row.process !== undefined && row.process.turn === 1);
  assert.equal(reopened.process.open, true, 'override 展开必须生效');
  overrides.delete(1);
  state = assertEquivalent(mod, nextItems, nextTurns, projectionPolicy, overrides, false, state, 'override 清除');
  state = assertEquivalent(mod, nextItems, nextTurns, Object.assign({}, projectionPolicy), overrides, false, state,
    '策略新对象同字段');
  const foldedPolicy = Object.assign({}, projectionPolicy, { foldedReplies: 'all', stepGrouping: 'collapsed' });
  state = assertEquivalent(mod, nextItems, nextTurns, foldedPolicy, overrides, false, state, '策略字段变化');
  state = assertEquivalent(mod, nextItems, nextTurns, foldedPolicy, overrides, true, state, 'pending 切换');
  state = assertEquivalent(mod, nextItems, nextTurns, foldedPolicy, overrides, false, state, 'pending 还原');

  const bareItems = [userItem(6, 3, 'only'), { id: 'ctx7', sequence: 7, turn: 3, contextMessage: { kind: 'context' } }];
  const bareTurns = [turn(3, 6, -1, { inputSequences: [6] })];
  const bareOverrides = new Map();
  let bareState = mod.desktopTranscriptRowsIncremental(undefined, bareItems, bareTurns, projectionPolicy,
    bareOverrides, false);
  assertEquivalent(mod, bareItems, bareTurns, projectionPolicy, bareOverrides, false, bareState, '无锚点开轮');
  const closedTurns = [turn(3, 6, 7, { endReason: 'completed', inputSequences: [6] })];
  bareState = assertEquivalent(mod, bareItems, closedTurns, projectionPolicy, bareOverrides, false, bareState, '无锚点关轮');
}

function checkFallbackWith(presentation) {
  const mod = loadProjection(presentation);
  const projectionPolicy = policy();
  const overrides = new Map();

  const contextTurns = [turn(1, 1, 3, { endReason: 'completed', inputSequences: [1] })];
  const contextItems = [userItem(1, 1, 'go'), { id: 'ctx2', sequence: 2, turn: 1, contextMessage: { kind: 'context' } },
    assistantItem(3, 1, 'reply', '')];
  const foldOverrides = new Map([[1, false]]);
  let state = mod.desktopTranscriptRowsIncremental(undefined, contextItems, contextTurns, projectionPolicy,
    foldOverrides, false);
  assertEquivalent(mod, contextItems, contextTurns, projectionPolicy, foldOverrides, false, state, '删除前');
  const shortened = contextItems.slice(0, 2);
  state = assertEquivalent(mod, shortened, contextTurns, projectionPolicy, foldOverrides, false, state, '尾部删除');
  assert.ok(state.rows.some((row) => row.item !== undefined && row.item.id === 'ctx2'),
    '删除尾部回复后 context 行必须重新可见');

  const startedTurns = [turn(1, 1, 1, { endReason: 'completed', inputSequences: [1] })];
  const startedItems = [userItem(1, 1, 'go'),
    { id: 'ctx2', sequence: 2, contextMessage: { kind: 'context' } }];
  let startedState = mod.desktopTranscriptRowsIncremental(undefined, startedItems, startedTurns, projectionPolicy,
    overrides, false);
  assertEquivalent(mod, startedItems, startedTurns, projectionPolicy, overrides, false, startedState, 'started 初始');
  assert.ok(startedState.rows.some((row) => row.item !== undefined && row.item.id === 'ctx2' && row.turn === undefined));
  const overlapTurns = [startedTurns[0], turn(2, 1, -1, { inputSequences: [] })];
  const overlapItems = startedItems;
  startedState = assertEquivalent(mod, overlapItems, overlapTurns, projectionPolicy, overrides, false, startedState,
    'started 重叠回退');
  assert.ok(startedState.rows.some((row) => row.item !== undefined && row.item.id === 'ctx2' && row.turn === 2),
    'started 重叠后无显式 turn 的项必须按新区间归属 turn2');

  const nonMonoTurns = [turn(1, 1, 10, { endReason: 'completed', inputSequences: [] }),
    turn(2, 11, -1, { inputSequences: [] })];
  const nonMonoItems = [
    { id: 'ctx12', sequence: 12, contextMessage: { kind: 'context' } },
    { id: 'ctx3', sequence: 3, contextMessage: { kind: 'context' } }
  ];
  let nonMonoState = mod.desktopTranscriptRowsIncremental(undefined, nonMonoItems, nonMonoTurns, projectionPolicy,
    overrides, false);
  assertEquivalent(mod, nonMonoItems, nonMonoTurns, projectionPolicy, overrides, false, nonMonoState, '非单调初始');
  const grownNonMono = nonMonoItems.concat([{ id: 'ctx5', sequence: 5, contextMessage: { kind: 'context' } }]);
  nonMonoState = assertEquivalent(mod, grownNonMono, nonMonoTurns, projectionPolicy, overrides, false,
    nonMonoState, '非单调尾部追加');
  assert.ok(nonMonoState.rows.some((row) => row.item !== undefined && row.item.id === 'ctx5' && row.turn === 2),
    '非单调输入必须回退全量语义（ctx5 归属 turn2）');

  const unsortedTurnA = turn(2, 3, -1, {});
  const unsortedTurnB = turn(1, 1, 2, { endReason: 'completed', inputSequences: [1] });
  const unsortedItems = [userItem(1, 1, 'a'), assistantItem(2, 1, 'b', ''), userItem(3, 2, 'c')];
  let unsortedState = mod.desktopTranscriptRowsIncremental(undefined, unsortedItems, [unsortedTurnA, unsortedTurnB],
    projectionPolicy, overrides, false);
  assertEquivalent(mod, unsortedItems, [unsortedTurnA, unsortedTurnB], projectionPolicy, overrides, false,
    unsortedState, '乱序 turns 初始');
  const unsortedNextTurns = [Object.assign({}, unsortedTurnA, { latestStep: 3 }), unsortedTurnB];
  const unsortedNextItems = unsortedItems.concat([assistantItem(4, 2, 'd', '')]);
  unsortedState = assertEquivalent(mod, unsortedNextItems, unsortedNextTurns, projectionPolicy, overrides, false,
    unsortedState, '乱序 turns 追加');
  assert.ok(unsortedState.rows.length > 0);

  const historicalTurns = [turn(0, -5, -3, { endReason: 'completed', inputSequences: [-4] }),
    turn(1, 1, 2, { endReason: 'completed', inputSequences: [1] }),
    turn(2, 3, -1, { inputSequences: [3] })];
  const historicalItems = [
    { id: 'old', sequence: -4, turn: 0, message: { id: 'old', speaker: 'user', kind: 'normal', body: 'old', reasoning: '' } },
    ...unsortedItems];
  let historicalState = mod.desktopTranscriptRowsIncremental(undefined, historicalItems, historicalTurns,
    projectionPolicy, overrides, false);
  historicalState = assertEquivalent(mod, historicalItems, historicalTurns, projectionPolicy, overrides, false,
    historicalState, '历史前插');
  assert.ok(historicalState.rows.length > 0);

  const toolTurns = [turn(1, 1, 3, { endReason: 'completed', inputSequences: [1] }),
    turn(2, 4, -1, { inputSequences: [4] })];
  const pendingProcess = processItem(2, 1, { toolState: 'pending', version: 'v1', closed: false });
  const toolItems = [userItem(1, 1, 'go'), pendingProcess, assistantItem(3, 1, 'done', ''),
    userItem(4, 2, 'next')];
  const toolOverrides = new Map([[1, false]]);
  let toolState = mod.desktopTranscriptRowsIncremental(undefined, toolItems, toolTurns, projectionPolicy,
    toolOverrides, false);
  assertEquivalent(mod, toolItems, toolTurns, projectionPolicy, toolOverrides, false, toolState, 'process 初始');
  const successProcess = cloneProcessItem(pendingProcess, { stepItem: { toolState: 'success' } });
  const toolNextItems = [toolItems[0], successProcess, toolItems[2], toolItems[3], assistantItem(5, 2, 'tail', '')];
  const toolNextTurns = [toolTurns[0], Object.assign({}, toolTurns[1], { latestStep: 5 })];
  toolState = assertEquivalent(mod, toolNextItems, toolNextTurns, projectionPolicy, toolOverrides, false, toolState,
    'process toolState 变化');
  assert.equal(mod.sameTranscriptItem(pendingProcess, successProcess), false,
    'process toolState 变化必须判不等价');
}

function mulberry(seed) {
  let value = seed | 0;
  return () => {
    value = value + 0x6D2B79F5 | 0;
    let t = Math.imul(value ^ value >>> 15, 1 | value);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function checkRandomWith(presentation) {
  const mod = loadProjection(presentation);
  const rand = mulberry(20261218);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  let sequence = 1;
  let turns = [];
  let items = [];
  let overrides = new Map();
  let projectionPolicy = policy();
  let pending = false;
  let state;
  const cloneTurn = (row) => Object.assign({}, row, { inputSequences: row.inputSequences.slice() });
  const append = (item) => { items = items.concat([item]); };
  const newTurn = () => {
    const number = turns.length + 1;
    const next = turn(number, sequence, -1, { inputSequences: [] });
    turns = turns.concat([next]);
    return next;
  };
  const bumpTurn = (number, change) => {
    turns = turns.map((row) => row.turn === number ? Object.assign(cloneTurn(row), change(row)) : row);
  };
  for (let step = 0; step < 240; step++) {
    const action = rand();
    if (turns.length === 0 || action < 0.12) {
      const next = newTurn();
      if (rand() < 0.8) {
        append(userItem(sequence, next.turn, 'hello ' + step));
        bumpTurn(next.turn, (row) => ({ inputSequences: row.inputSequences.concat([sequence]) }));
        sequence++;
      }
    } else if (action < 0.26) {
      const active = turns[turns.length - 1];
      append(userItem(sequence, active.turn, 'u' + step));
      bumpTurn(active.turn, (row) => ({ inputSequences: row.inputSequences.concat([sequence]) }));
      sequence++;
    } else if (action < 0.44) {
      const active = turns[turns.length - 1];
      append(assistantItem(sequence, active.turn, 'a' + step, rand() < 0.5 ? 'why' : ''));
      if (rand() < 0.4) { bumpTurn(active.turn, () => ({ answerSequence: sequence, latestStep: sequence })); }
      sequence++;
    } else if (action < 0.58) {
      const active = turns[turns.length - 1];
      append(processItem(sequence, active.turn, {
        toolState: pick(['pending', 'running', 'success', 'failed', 'rejected']),
        error: rand() < 0.2, interrupted: rand() < 0.2, version: 'v' + Math.floor(rand() * 3)
      }));
      bumpTurn(active.turn, () => ({ latestStep: sequence }));
      sequence++;
    } else if (action < 0.68 && turns.length > 0) {
      const active = turns[turns.length - 1];
      if (active.endSequence < 0 && rand() < 0.5) {
        bumpTurn(active.turn, () => ({
          endSequence: sequence, endReason: pick(['completed', 'aborted', 'error', 'interrupted', '']),
          endTime: active.startTime + 2000
        }));
      } else {
        bumpTurn(active.turn, () => ({
          latestStep: rand() < 0.5 ? sequence : active.latestStep,
          answerSequence: rand() < 0.5 ? sequence - 1 : active.answerSequence
        }));
      }
    } else if (action < 0.74 && items.length > 0) {
      const index = Math.floor(rand() * items.length);
      const next = items.slice();
      const item = items[index];
      next[index] = item.process !== undefined ? cloneProcessItem(item) : Object.assign({}, item);
      items = next;
    } else if (action < 0.79 && items.length > 0) {
      const index = items.length - 1;
      const item = items[index];
      const next = items.slice();
      if (item.message !== undefined) {
        next[index] = Object.assign({}, item, {
          message: Object.assign({}, item.message, { body: item.message.body + '!' })
        });
      } else if (item.process !== undefined) {
        next[index] = cloneProcessItem(item, { process: { version: item.process.version + ':' + step } });
      }
      items = next;
    } else if (action < 0.82) {
      overrides = new Map(overrides);
      const target = turns.length > 0 ? pick(turns).turn : 1;
      if (overrides.has(target) && rand() < 0.5) { overrides.delete(target); } else { overrides.set(target, rand() < 0.5); }
    } else if (action < 0.84) {
      projectionPolicy = policy({
        collapseTiming: rand() < 0.5 ? 'next-input' : 'immediate',
        stepGrouping: pick(['collapsed', 'history', 'none']),
        foldedReplies: pick(['final', 'all', 'none']),
        foldCompletedTurns: rand() < 0.7
      });
    } else if (action < 0.86) {
      pending = !pending;
    } else if (action < 0.89 && items.length > 2) {
      items = items.slice(0, items.length - 1);
    } else if (action < 0.92 && items.length > 0) {
      const index = Math.floor(rand() * items.length);
      const item = items[index];
      const next = items.slice();
      next[index] = item.message !== undefined ?
        Object.assign({}, item, { message: Object.assign({}, item.message, { body: item.message.body + '?' }) }) :
        cloneProcessItem(item, { stepItem: { toolState: pick(['pending', 'success']) } });
      items = next;
    } else if (action < 0.95) {
      items = items.map((item) => item.process !== undefined ? cloneProcessItem(item) : Object.assign({}, item));
    } else if (action < 0.97 && turns.length > 0) {
      const target = turns.length > 1 ? 0 : turns.length - 1;
      turns = turns.map((row, index) => index === target ? cloneTurn(row) : row);
    } else {
      turns = turns.length > 1 ? [cloneTurn(turns[0])].concat(turns.slice(1)) : turns;
    }
    state = assertEquivalent(mod, items, turns, projectionPolicy, overrides, pending, state,
      '随机差分 #' + step);
  }
  assert.ok(state !== undefined);
}

function checkListWith(listText) {
  const list = loadList(listText);
  const events = [];
  const cell = (key) => {
    let reads = 0;
    const item = { row: { key, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false } };
    Object.defineProperty(item, 'key', { enumerable: true, configurable: true, get() { reads++; return key; } });
    item.reads = () => reads;
    return item;
  };
  const source = new list();
  source.registerDataChangeListener({ onDatasetChange(operations) { events.push(...operations); } });
  const a = cell('a');
  const b = cell('b');
  const c = cell('c');
  const d = cell('d');
  source.replace([a, b], false);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'add', index: 0, count: 2 }]));
  let before = a.reads() + b.reads();
  source.replace([a, b], false);
  assert.equal(events.length, 0);
  assert.equal(a.reads() + b.reads(), before, '引用相同前缀不得重读 key');
  // 同一数组引用：不重通知（reset 时 RELOAD）。
  source.replace(source['items'], false);
  assert.equal(events.length, 0);
  source.replace(source['items'], true);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'reload' }]));
  source.replace([a, b, c], false);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'add', index: 2, count: 1 }]));
  source.replace([d, a, b, c], false);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'add', index: 0, count: 1 }]));
  source.replace([d, a, b], false);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'delete', index: 3, count: 1 }]));
  const e = cell('e');
  source.replace([d, e, b], false);
  const middle = Array.from(events.splice(0));
  assert.ok(middle.some((op) => op.type === 'change' && op.key === 'e'), '中间换键必须发 CHANGE');
  assert.ok(!middle.some((op) => op.type === 'reload'), '小范围同键替换不整表 RELOAD');
  source.replace([e, d, b], false);
  assert.equal(JSON.stringify(Array.from(events.splice(0))), JSON.stringify([{ type: 'reload' }]));
}

function checkPaneWith(pane) {
  assert.ok(pane.includes('desktopTranscriptRowsIncremental(this.transcriptRowsState, snapshot.transcript,'),
    'refreshTranscript 必须经 transcriptRowsState 增量投影');
  assert.ok(pane.includes('this.transcriptRowsState = projectedState;'), 'refreshTranscript 必须保存增量检查点');
  assert.ok(pane.includes('this.transcriptOverrides.clear();\n      this.transcriptRowsState = undefined;'),
    '换会话必须清空增量检查点');
  assert.ok(pane.includes('LazyForEach(this.transcriptList, (cell: DesktopTranscriptListItem): void => {'),
    '列表必须保持 LazyForEach + transcriptList 数据源');
  assert.ok(pane.includes('}, (cell: DesktopTranscriptListItem): string => cell.key)'),
    'LazyForEach 必须显式用 cell.key 作为键');
  assert.ok(!pane.includes('ForEach(this.transcriptRows'), '不得回退为 ForEach(transcriptRows) 全量渲染');
  assert.ok(pane.includes('new TextController()'), 'PlainUserMessage 仍应按渲染新建 TextController');
  assert.ok(!/TextController\s*>\s*(Map|WeakMap)/.test(pane), '不得缓存 TextController 实例（选择/IME/焦点串扰）');
  assert.ok(!pane.includes('textControllerCache'), '不得引入 TextController 复用缓存');

  const method = sliceMethod(pane, 'private refreshTranscript(force: boolean): void {');
  const calls = [];
  const itemsA = [{ id: 'a' }];
  const itemsB = [{ id: 'a' }, { id: 'b' }];
  const Probe = compileClass([method], {
    desktopTranscriptRowsIncremental: (previous, items, turns, policyNow, overrides, pending) => {
      calls.push({ previous, items, pending, overrides });
      return { rows: items.map((item, index) => ({
        key: 'r' + index, item, showReasoning: false, previewReasoning: false,
        groupProcess: false, liveProcessDetail: false
      })) };
    },
    desktopTranscriptItemHasReasoningBlocks: () => false
  });
  const transcriptList = { items: [], replace(items) { this.items = items; } };
  const view = new Probe();
  Object.assign(view, {
    sessionId: 's', transcriptList, transcriptOverrides: new Map([[1, false]]), expandedReasoning: new Map(),
    assistantReasoningFlags: new Map(), developerTools: false, transcriptListSession: 's',
    transcriptCellCache: new WeakMap(), refreshMessageReveal() {}, historyRowOffset() { return 0; },
    transcriptRowKey(row) { return this.sessionId + ':' + row.key; }
  });
  const projectionPolicy = policy();
  view.snapshot = {
    sessionId: 's', transcript: itemsA, transcriptTurns: [], transcriptPolicy: projectionPolicy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false
  };
  view.refreshTranscript(false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].previous, undefined, '首次投影无检查点');
  assert.equal(calls[0].overrides.get(1), false, '覆盖映射必须原样传入');
  const firstState = view.transcriptRowsState;
  view.snapshot = {
    sessionId: 's', transcript: itemsB, transcriptTurns: [], transcriptPolicy: projectionPolicy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false
  };
  view.refreshTranscript(true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].previous, firstState, '刷新必须把上一轮检查点传给增量投影');
  const secondState = view.transcriptRowsState;
  view.refreshTranscript(true);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].previous, secondState, '连续刷新必须串联同一检查点');
}

function judgeTexts(texts) {
  const problems = [];
  const run = (label, check) => {
    try { check(); } catch (error) {
      problems.push(label + '：' + (error && error.message ? error.message : String(error)));
    }
  };
  run('多类型/多策略矩阵差分', () => {
    const mod = loadProjection(texts.presentation);
    const fixture = matrixFixture();
    const projectionPolicy = policy();
    const overrides = new Map([[1, false]]);
    let state = mod.desktopTranscriptRowsIncremental(undefined, fixture.items, fixture.turns, projectionPolicy,
      overrides, false);
    const grown = fixture.items.concat([assistantItem(20, 2, 'more', '')]);
    state = assertEquivalent(mod, grown, fixture.turns, projectionPolicy, overrides, false, state, '矩阵');
    assert.ok(state.rows.length > 0);
  });
  run('前缀复用与不重扫', () => checkPrefixReuseFrom(texts.presentation));
  run('全局输入状态切换', () => checkGlobalWith(texts.presentation));
  run('回退与边界输入', () => checkFallbackWith(texts.presentation));
  run('随机序列差分', () => checkRandomWith(texts.presentation));
  run('列表源增量', () => checkListWith(texts.list));
  run('面板集成与 TextController 决策', () => checkPaneWith(texts.pane));
  return problems;
}

function mutate(texts, file, target, replacement) {
  assert.ok(texts[file].includes(target), `变异锚点不存在：${FILES[file]} :: ${target.slice(0, 90)}`);
  return { ...texts, [file]: texts[file].replace(target, replacement) };
}

function selfTest(texts) {
  const baseline = judgeTexts(texts);
  if (baseline.length > 0) {
    console.error('self-test 基线应为绿，实际：');
    for (const problem of baseline) { console.error('  ' + problem); }
    process.exit(1);
  }
  const mutants = [
    ['增量忽略 overrides 变化', (t) => mutate(t, 'presentation',
      'previous.overridesKey !== overridesKey || !sameTranscriptRowsPolicy(previous, policy)',
      '!sameTranscriptRowsPolicy(previous, policy)')],
    ['增量忽略策略字段变化', (t) => mutate(t, 'presentation',
      '!sameTranscriptRowsPolicy(previous, policy)) {\n    return fallback();',
      'false) {\n    return fallback();')],
    ['等价 wrapper 复用旧行（旧 item 引用）', (t) => mutate(t, 'presentation',
      'if (index < refEnd) {\n      for (let rowIndex = begin; rowIndex < end; rowIndex++) { rows.push(previous.rows[rowIndex]); }\n    } else {',
      'if (index < eqEnd) {\n      for (let rowIndex = begin; rowIndex < end; rowIndex++) { rows.push(previous.rows[rowIndex]); }\n    } else {')],
    ['增量把所有项当等价前缀', (t) => mutate(t, 'presentation',
      'while (eqEnd < minItems && sameTranscriptItem(previous.items[eqEnd], items[eqEnd])) { eqEnd++; }',
      'while (eqEnd < minItems) { eqEnd++; }')],
    ['lastInputTurn 变化漏标旧轮次', (t) => mutate(t, 'presentation',
      'if (previous.lastInputTurn !== lastInputTurn) {\n      markTurn(previous.lastInputTurn);\n      markTurn(lastInputTurn);\n    }',
      'if (previous.lastInputTurn !== lastInputTurn) {\n      markTurn(lastInputTurn);\n    }')],
    ['尾部删除漏标旧 owner 轮次', (t) => mutate(t, 'presentation',
      'const owner = previous.owners[index];\n    if (owner !== undefined && owner !== -1) {',
      'const owner = -1;\n    if (owner !== undefined && owner !== -1) {')],
    ['started 前缀变化未回退', (t) => mutate(t, 'presentation',
      'if (firstAffectedItem > 0 && minChangedStart <= items[firstAffectedItem - 1].sequence) { return fallback(); }',
      'if (false) { return fallback(); }')],
    ['非单调输入未回退', (t) => mutate(t, 'presentation',
      'if (!previous.monotonic) { return fallback(); }', 'if (false) { return fallback(); }')],
    ['进程状态变化被误判等价', (t) => mutate(t, 'presentation',
      'if (a.item.toolState !== b.item.toolState || a.item.toolName !== b.item.toolName) { return false; }',
      'if (a.item.toolName !== b.item.toolName) { return false; }')],
    ['面板刷新不传检查点', (t) => mutate(t, 'pane',
      'desktopTranscriptRowsIncremental(this.transcriptRowsState, snapshot.transcript',
      'desktopTranscriptRowsIncremental(undefined, snapshot.transcript')],
    ['换会话未清空检查点', (t) => mutate(t, 'pane',
      'this.transcriptOverrides.clear();\n      this.transcriptRowsState = undefined;\n      this.structureValid = false;',
      'this.transcriptOverrides.clear();\n      this.structureValid = false;')],
    ['TextController 被跨行缓存', (t) => mutate(t, 'pane',
      'new TextController()', 'this.textControllerCache.get(item.id)')],
    ['列表源引用前缀短路失效', (t) => mutate(t, 'list',
      'while (first < oldEnd && first < newEnd && previous[first] === items[first]) { first++; }',
      'while (false && previous[first] === items[first]) { first++; }')],
    ['LazyForEach 回退为全量 ForEach', (t) => mutate(t, 'pane',
      'LazyForEach(this.transcriptList, (cell: DesktopTranscriptListItem): void => {',
      'ForEach(this.transcriptRows, (cell: DesktopTranscriptListItem): void => {')]
  ];
  for (const [label, build] of mutants) {
    const changed = build(texts);
    const problems = judgeTexts(changed);
    assert.ok(problems.length > 0, 'self-test 未拒绝变异：' + label);
  }
  console.log('PASS', mutants.length, 'R9 增量前缀/回退/线程化/TextController/列表增量退化被拒绝');
}

const texts = {
  pane: readText('pane'),
  presentation: readText('presentation'),
  list: readText('list')
};
const problems = judgeTexts(texts);
if (problems.length > 0) {
  console.error('check-streaming-performance-5 失败：');
  for (const problem of problems) { console.error('  ' + problem); }
  process.exit(1);
}
if (process.argv.includes('--self-test')) { selfTest(texts); }
console.log('check-streaming-performance-5 OK：transcript 前缀/turn 增量重投影与全量等价、行/键稳定、回退安全、TextController 不跨行缓存。');