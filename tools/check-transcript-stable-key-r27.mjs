#!/usr/bin/env node
/**
 * R27-3（K24-05 P2）门禁：主会话 transcript 行/推理头稳定 key，保留流式焦点。
 *
 * 钉住：
 *   · DesktopConversationPane.transcriptRowKey 只编码稳定结构身份（会话 id + row.key 消息/turn/部件 id +
 *     referenceLabels 部件 + fileMentions 部件）；不得再编码 process.version、旧式 showReasoning/previewReasoning、
 *     groupProcess/liveProcessDetail、command.completed、cordis 状态。
 *   · refreshTranscript 同稳定键换 row 对象时复用同一 cell 对象并原地换 row（清 response 分类缓存），
 *     不换 key；transcriptRowRevision @State 递增，行内 props/文案节点按 live 查表刷新最新内容。
 *   · 行内 builder 通过 liveTranscript*（读取 transcriptRowRevision 的更新作用域 helper）消费最新
 *     process / command / cordis / showReasoning / previewReasoning，旧行数据仅作兜底。
 *   · DesktopReasoningHeader 展开/折叠钮保留稳定 key + id（只认 rowKey），预览文本 key/id 只认 previewKey，
 *     展开态/预览/运行态走 props 更新，不随流式进度换 key。
 *   · R26-3 主区窄 live 通道契约仍在（不触碰 Workspace/其它文件）。
 *
 * 用法：
 *   node tools/check-transcript-stable-key-r27.mjs
 *   node tools/check-transcript-stable-key-r27.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  header: 'entry/src/main/ets/desktop/DesktopReasoningHeader.ets'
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

/* ── 1. transcriptRowKey 静态：结构身份只留稳定字段 ─────────────── */

function checkRowKeyStatic(pane) {
  const keyMethod = sliceMethod(pane, 'private transcriptRowKey(row: DesktopTranscriptRow): string {');
  assert.ok(keyMethod.includes("if (item === undefined) { return this.sessionId + ':' + row.key; }"),
    'process-disclosure 行键必须保持 sessionId:row.key');
  assert.ok(keyMethod.includes("return this.sessionId + ':' + row.key + referenceKey +"),
    '行键必须只由 sessionId + row.key（消息/turn/部件 id）+ 部件键组成');
  assert.ok(keyMethod.includes('item.fileMentions === undefined') && keyMethod.includes("':' + item.fileMentions.key"),
    'fileMentions 部件键必须保留');
  const forbidden = [
    ['process?.version', /process\??\.version/],
    ['showReasoning', /showReasoning/],
    ['previewReasoning', /previewReasoning/],
    ['groupProcess', /groupProcess/],
    ['liveProcessDetail', /liveProcessDetail/],
    ['command?.completed', /command\??\.completed/],
    ['cordis 状态', /cordis\.(resultSequence|state|superseded)/],
    ['flags 模板', /:\$\{row\.showReasoning\}/]
  ];
  const keyCode = keyMethod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const [name, pattern] of forbidden) {
    assert.ok(!pattern.test(keyCode), '行键不得再把动态状态编入 key：' + name);
  }
}

/* ── 2. transcriptRowKey 运行时：进度/展开/状态变化键不变 ───────── */

function checkRowKeyRuntime(pane) {
  const keyMethod = sliceMethod(pane, 'private transcriptRowKey(row: DesktopTranscriptRow): string {');
  const Probe = compileClass([keyMethod], {});
  const probe = new Probe();
  probe.sessionId = 's';
  probe.transcriptReferenceKeyCache = new WeakMap();
  const row = (over) => ({
    key: 'm1', showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false,
    item: { id: 'm1', message: { id: 'm1' } }, ...over
  });
  const base = probe.transcriptRowKey(row());
  assert.equal(base, 's:m1', '消息行键格式必须仍是 sessionId:row.key');
  // 流式 process.version / 旧式推理展开 / 分组与详情 / 命令进度 / cordis 状态全都不进键。
  const dynamic = [
    row({ item: { id: 'm1', message: { id: 'm1' }, process: { version: 'v1' } } }),
    row({ item: { id: 'm1', message: { id: 'm1' }, process: { version: 'v2|step' } } }),
    row({ showReasoning: true, previewReasoning: true, item: { id: 'm1', message: { id: 'm1', reasoning: 'r' } } }),
    row({ showReasoning: false, previewReasoning: true, item: { id: 'm1', message: { id: 'm1', reasoning: 'r' } } }),
    row({ groupProcess: true, liveProcessDetail: true, item: { id: 'm1', process: { version: 'v9' } } }),
    row({ item: { id: 'm1', command: { completed: -1, name: 'team' } } }),
    row({ item: { id: 'm1', command: { completed: 3, name: 'team' } } }),
    row({ item: { id: 'm1', cordis: { resultSequence: -1, state: 'running', superseded: false } } }),
    row({ item: { id: 'm1', cordis: { resultSequence: 4, state: 'done', superseded: true } } })
  ];
  for (const variant of dynamic) {
    assert.equal(probe.transcriptRowKey(variant), base, '动态状态不得改变 transcript 行 key');
  }
  // 结构身份仍区分消息 id / turn/部件 id / 会话 / 引用与提及部件。
  assert.notEqual(probe.transcriptRowKey(row({ key: 'm2', item: { id: 'm2' } })), base, '消息 id 必须进入键');
  assert.notEqual(probe.transcriptRowKey(row({ key: 'process-disclosure:2', item: { id: 'p2', process: {} } })),
    probe.transcriptRowKey(row({ key: 'process-disclosure:1', item: { id: 'p1', process: {} } })), 'turn/部件 id 必须进入键');
  probe.sessionId = 't';
  assert.notEqual(probe.transcriptRowKey(row()), base, '会话 id 必须进入键');
  probe.sessionId = 's';
  assert.equal(probe.transcriptRowKey(row({ item: { id: 'm1', referenceLabels: ['alpha', 'beta'] } })),
    's:m1:ref:5:alpha:4:beta', '引用标签部件键格式必须保持');
  assert.notEqual(probe.transcriptRowKey(row({ item: { id: 'm1', referenceLabels: ['a'] } })),
    probe.transcriptRowKey(row({ item: { id: 'm1', referenceLabels: ['b'] } })), '引用部件不同必须有不同键');
  assert.equal(probe.transcriptRowKey(row({ item: { id: 'm1', fileMentions: { key: 'f' } } })), 's:m1:f',
    'fileMentions 部件键必须保留');
}

/* ── 3. refreshTranscript：稳定键复用 cell + 状态刷新，不换 key ─── */

function checkCellReuseRuntime(pane) {
  const refresh = sliceMethod(pane, 'private refreshTranscript(force: boolean): void {');
  const keyMethod = sliceMethod(pane, 'private transcriptRowKey(row: DesktopTranscriptRow): string {');
  assert.ok(refresh.includes('const cellKey: string = previewPrefix + this.transcriptRowKey(row);'),
    'refreshTranscript 必须保留预览前缀 + 行键计算');
  assert.ok(refresh.includes('const previousCell = this.transcriptLiveCells?.get(cellKey);'),
    '缺少稳定键 cell 表查找');
  assert.ok(refresh.includes('cell = previousCell;') && refresh.includes('cell.row = row;'),
    '同稳定键换 row 必须复用 cell 对象并原地换 row');
  assert.ok(refresh.includes('cell.response = undefined;'), '行内容替换必须清 response 分类缓存');
  assert.ok(refresh.includes('this.transcriptLiveCells = nextLiveCells;') && refresh.includes('this.transcriptLiveRows = nextLiveRows;'),
    '必须更新 live cell/row 表供行内更新作用域查表');
  assert.ok(refresh.includes('if (stableRowUpdated) { this.transcriptRowRevision = (this.transcriptRowRevision || 0) + 1; }'),
    '稳定键行内容变化必须递增 @State transcriptRowRevision');
  assert.ok(pane.includes('@State private transcriptRowRevision: number = 0;'), '缺少 @State transcriptRowRevision');

  const Probe = compileClass([refresh, keyMethod], {
    desktopTranscriptRowsIncremental: () => ({ rows: currentRows }),
    desktopTranscriptItemHasReasoningBlocks: (item) => item.assistantBlocks !== undefined
  });
  let currentRows = [];
  const transcriptList = {
    items: [],
    calls: 0,
    replace(items, reset) { this.calls++; this.items = items; this.lastReset = reset; }
  };
  const p = new Probe();
  Object.assign(p, {
    sessionId: 's', transcriptList, transcriptOverrides: new Map(), expandedReasoning: new Map(),
    assistantReasoningFlags: new Map(), developerTools: false, transcriptListSession: 's',
    transcriptCellCache: new WeakMap(), transcriptRowRevision: 0,
    nodeSeatRects: new Map(), nodeSeatSession: '', reconcileCommandNodeRects() {},
    refreshMessageReveal() {}, historyRowOffset() { return 0; }
  });
  const policy = { displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final',
    stepGrouping: 'collapsed', liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true };
  p.snapshot = { sessionId: 's', transcript: [{}, {}], transcriptTurns: [], transcriptPolicy: policy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false };

  // 第一拍：process 行 + 旧式推理行。
  currentRows = [
    { key: 'proc', item: { id: 'proc', sequence: 2, turn: 1, process: { version: 'v1', steps: [] } },
      showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false },
    { key: 'm1', showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false,
      item: { id: 'm1', sequence: 3, turn: 1, message: { id: 'm1', speaker: 'assistant', body: 'a', reasoning: 'r' } } }
  ];
  p.refreshTranscript(true);
  const first = transcriptList.items.slice();
  assert.equal(first.length, 2);
  const keys = first.map((cell) => cell.key);
  assert.equal(keys[0], 's:proc');
  assert.equal(keys[1], 's:m1');
  assert.equal(p.transcriptRowRevision, 0, '首拍无就地替换不得递增刷新版本');

  // 第二拍：process.version/推理展开变化生成新 row 对象；键不变、cell 对象同一、row 原地替换。
  first[0].response = true;
  const nextProcess = { key: 'proc', item: { id: 'proc', sequence: 2, turn: 1, process: { version: 'v2', steps: [] } },
    showReasoning: false, previewReasoning: false, groupProcess: true, liveProcessDetail: true };
  const nextMessage = { key: 'm1', showReasoning: true, previewReasoning: true, groupProcess: false, liveProcessDetail: false,
    item: { id: 'm1', sequence: 3, turn: 1, message: { id: 'm1', speaker: 'assistant', body: 'a', reasoning: 'r' } } };
  currentRows = [nextProcess, nextMessage];
  p.refreshTranscript(true);
  const second = transcriptList.items.slice();
  assert.equal(second[0], first[0], 'process 版本变化必须复用同一 cell 对象（LazyForEach 不换 key/不销毁行）');
  assert.equal(second[1], first[1], '旧式推理展开必须复用同一 cell 对象（焦点不丢）');
  assert.equal(transcriptList.items[0].key, keys[0]);
  assert.equal(transcriptList.items[1].key, keys[1]);
  assert.equal(second[0].row, nextProcess, 'cell.row 必须原地换到最新 row');
  assert.equal(second[0].response, undefined, '替换 row 后必须清 response 缓存');
  assert.ok(p.transcriptRowRevision > 0, '稳定键行内容变化必须递增 transcriptRowRevision 以刷新 props/文案');

  // 行内更新作用域 helper：读 revision 后拿到最新 process/command/cordis/showReasoning/previewReasoning。
  const helpers = [
    'liveTranscriptRow', 'liveTranscriptProcess', 'liveTranscriptCommand', 'liveTranscriptCordis',
    'liveTranscriptShowReasoning', 'liveTranscriptPreviewReasoning', 'liveTranscriptStatus'
  ].map((name) => {
    const prefix = 'private ' + name + '(';
    const start = pane.indexOf(prefix);
    assert.ok(start >= 0, '缺少行内刷新 helper：' + name);
    return sliceMethod(pane, prefix + pane.slice(start + prefix.length, pane.indexOf('{', start)));
  });
  const HelperProbe = compileClass(helpers, {});
  const hp = new HelperProbe();
  hp.transcriptRowRevision = 1;
  hp.transcriptLiveRows = new Map([
    ['proc', nextProcess],
    ['m1', nextMessage],
    ['cmd', { key: 'cmd', item: { id: 'cmd', command: { id: 'c1', completed: 7, outcome: 'success', text: 'done' } } }],
    ['card', { key: 'card', item: { id: 'card', cordis: { state: 'done', resultSequence: 3, superseded: false } } }]
  ]);
  hp.transcriptStatusRows = new Map([['m1', nextMessage.item]]);
  const fallback = { key: 'x', showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false };
  assert.equal(hp.liveTranscriptProcess('proc', { version: 'v1' }).version, 'v2', 'process 必须现查最新步骤版本');
  assert.equal(hp.liveTranscriptRow('proc', fallback).groupProcess, true, 'groupProcess 必须随最新 row 更新');
  assert.equal(hp.liveTranscriptRow('proc', fallback).liveProcessDetail, true, 'liveProcessDetail 必须随最新 row 更新');
  assert.equal(hp.liveTranscriptShowReasoning('m1', false), true, '旧式 showReasoning 必须以最新 row 为准');
  assert.equal(hp.liveTranscriptPreviewReasoning('m1', false), true, '旧式 previewReasoning 必须以最新 row 为准');
  assert.equal(hp.liveTranscriptCommand('cmd', { id: 'c1', completed: -1 }).completed, 7, 'command.completed 必须现查最新值');
  assert.equal(hp.liveTranscriptCordis('card', { state: 'running' }).state, 'done', 'cordis 状态必须现查最新值');
  assert.equal(hp.liveTranscriptStatus('m1')?.id, 'm1', '状态行必须现查最新值');
  assert.equal(hp.liveTranscriptProcess('missing', { version: 'old' }).version, 'old', '缺失行必须回退旧值');
  assert.equal(hp.liveTranscriptShowReasoning('missing', true), true, '缺失行必须回退旧 showReasoning');
  hp.transcriptRowRevision = -1;
  assert.equal(hp.liveTranscriptProcess('proc', { version: 'v1' }).version, 'v1', 'revision 守卫分支必须回退旧值');
}

/* ── 4. 行内刷新接线 + 推理头稳定 id 静态 ───────────────────────── */

function checkReactiveWiring(pane, header) {
  // 每个会随进度/展开/状态变化的内容消费点必须在更新作用域里现查最新数据。
  for (const needle of [
    'DesktopProcessPane({ group: this.liveTranscriptProcess(item.id, item.process),',
    'grouped: this.liveTranscriptRow(item.id, row).groupProcess,',
    'liveProcessDetail: this.liveTranscriptRow(item.id, row).liveProcessDetail,',
    'questionPanels: this.questionToolPanels(this.liveTranscriptProcess(item.id, item.process)),',
    'DesktopCordisCardView({ runtime: this.cordis, card: this.liveTranscriptCordis(item.id, item.cordis),',
    'this.compactionCommand(this.liveTranscriptCommand(item.id, item.command))',
    'if (item.command.name === \'team\') { this.TeamCommand(item.command, item.id) }',
    'else { this.CommandCard(item.command, item.id) }'
  ]) {
    assert.ok(pane.includes(needle), '进度/状态行 builder 未接 live 查表：' + needle);
  }
  // TeamCommand / CommandCard 内部文案与条件都必须现查最新 command（不是捕获的旧参数）。
  const team = sliceMethod(pane, 'private TeamCommand(row: DesktopCommandRecord, ownerId: string) {');
  assert.ok(team.includes('this.liveTranscriptCommand(ownerId, row).completed < 0'), 'TeamCommand 进度文案未接 live 查表');
  assert.ok(team.includes('if (this.liveTranscriptCommand(ownerId, row).text &&'), 'TeamCommand 展开条件未接 live 查表');
  assert.ok(team.includes(".key('desktopTeamCommand-' + row.id)"), 'TeamCommand 按钮 key 必须只认稳定 command id');
  assert.ok(team.includes('.onClick((): void => {\n          const current = this.liveTranscriptCommand(ownerId, row);'),
    'TeamCommand 点击处理必须读取最新 command');
  const card = sliceMethod(pane, 'private CommandCard(row: DesktopCommandRecord, ownerId: string) {');
  assert.ok(card.includes('this.liveTranscriptCommand(ownerId, row).completed < 0'), 'CommandCard 状态文案未接 live 查表');
  assert.ok(card.includes('if (this.liveTranscriptCommand(ownerId, row).text) {'), 'CommandCard 正文条件未接 live 查表');
  assert.ok(card.includes('text: this.liveTranscriptCommand(ownerId, row).text'), 'CommandCard 正文未接 live 查表');
  // 旧式推理显隐与预览走 live 查表，不再依赖行 key 变化。
  assert.ok(pane.includes('if (this.liveTranscriptShowReasoning(item.id, showReasoning) &&'),
    '旧式推理头显隐必须以 live row 的 showReasoning 为准');
  assert.ok(pane.includes('preview: (index < 0 ? this.liveTranscriptPreviewReasoning(item.id, preview) :'),
    '旧式推理预览必须现查 live row 的 previewReasoning');
  // 每个 live helper 必须读取 @State transcriptRowRevision 才能建立节点更新依赖。
  for (const name of ['liveTranscriptRow', 'liveTranscriptProcess', 'liveTranscriptCommand', 'liveTranscriptCordis',
    'liveTranscriptShowReasoning', 'liveTranscriptPreviewReasoning', 'liveTranscriptStatus']) {
    const prefix = 'private ' + name + '(';
    const start = pane.indexOf(prefix);
    assert.ok(start >= 0, '缺少 live helper：' + name);
    const block = braceBlock(pane.slice(start), prefix);
    assert.ok(block.includes('if (this.transcriptRowRevision < 0) { return'), name + ' 必须读取 @State transcriptRowRevision 建立刷新依赖');
  }
  // R27-3 推理头：开合钮只认稳定 rowKey，预览文本只认稳定 previewKey；不得把展开/预览/运行态编入 key/id。
  const headerButtonKey = header.slice(header.lastIndexOf('}.height(this.bodySize + 10)'));
  assert.ok(headerButtonKey.includes('.key(this.rowKey).id(this.rowKey)'),
    '推理头展开/折叠钮必须保留稳定 key + id（只认 rowKey）');
  assert.ok(!/\.key\([^)]*(expanded|preview|running|step)/.test(headerButtonKey),
    '推理头 key 不得依赖展开/预览/运行/动画步进状态');
  const previewLine = header.split('\n').find((line) => line.includes('Text(this.preview)')) ?? '';
  assert.ok(previewLine.includes('.key(this.previewKey).id(this.previewKey)'),
    '推理头预览文本必须保留稳定 key/id（只认 previewKey）');
  assert.ok(!previewLine.includes('this.preview)') || !/\.key\([^)]*preview\b(?!Key)/.test(previewLine),
    '推理头预览文本 key 不得拼接预览内容');
  // R26-3 主区窄 live 通道契约不得被触碰。
  assert.ok(pane.includes("@Prop @Watch('onLiveSnapshotChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;"),
    'R26-3 窄 live @Prop/@Watch 不得被破坏');
  assert.ok(pane.includes('private onLiveSnapshotChanged(): void {'), 'R26-3 live 回调不得被破坏');
}

function checkAll(pane, header) {
  checkRowKeyStatic(pane);
  checkRowKeyRuntime(pane);
  checkCellReuseRuntime(pane);
  checkReactiveWiring(pane, header);
}

function selfTest() {
  const cases = [
    ['旧 key 含 process.version', 'pane', (s) => s.replace(
      "return this.sessionId + ':' + row.key + referenceKey +",
      "return this.sessionId + ':' + row.key + (item.process?.version ?? '') + referenceKey +")],
    ['旧 key 含 showReasoning/previewReasoning（旧式展开换 key）', 'pane', (s) => s.replace(
      "return this.sessionId + ':' + row.key + referenceKey +",
      "return this.sessionId + ':' + row.key + `:${row.showReasoning}:${row.previewReasoning}` + referenceKey +")],
    ['旧 key 含 command.completed/cordis 状态', 'pane', (s) => s.replace(
      "return this.sessionId + ':' + row.key + referenceKey +",
      "return this.sessionId + ':' + row.key + (item.command?.completed ?? '') + referenceKey +")],
    ['稳定键换 row 不复用 cell 对象', 'pane', (s) => s.replace('cell = previousCell;', 'cell = { key: cellKey, row: row };')],
    ['换 row 后不清 response 缓存', 'pane', (s) => s.replace('cell.response = undefined;', '')],
    ['行内容变化不递增 transcriptRowRevision（旧状态不更新）', 'pane', (s) => s.replace(
      'if (stableRowUpdated) { this.transcriptRowRevision = (this.transcriptRowRevision || 0) + 1; }', '')],
    ['旧式 showReasoning 仍读捕获旧值', 'pane', (s) => s.replace(
      'this.liveTranscriptShowReasoning(item.id, showReasoning)', 'showReasoning')],
    ['旧式 previewReasoning 仍读捕获旧值', 'pane', (s) => s.replace(
      'this.liveTranscriptPreviewReasoning(item.id, preview)', 'preview')],
    ['ProcessPane 仍拿旧 process', 'pane', (s) => s.replace(
      'DesktopProcessPane({ group: this.liveTranscriptProcess(item.id, item.process),',
      'DesktopProcessPane({ group: item.process,')],
    ['live helper 不读 @State revision', 'pane', (s) => s.replace(
      'private liveTranscriptProcess(id: string, fallback: DesktopProcessGroup): DesktopProcessGroup {\n    if (this.transcriptRowRevision < 0) { return fallback; }',
      'private liveTranscriptProcess(id: string, fallback: DesktopProcessGroup): DesktopProcessGroup {')],
    ['推理头 key 混入展开态', 'header', (s) => s.replace(
      '.key(this.rowKey).id(this.rowKey)', '.key(this.rowKey + this.expanded).id(this.rowKey)')],
    ['推理头丢失稳定 id', 'header', (s) => s.replace('.key(this.rowKey).id(this.rowKey)', '.key(this.rowKey)')],
    ['推理头预览文本丢失稳定 id', 'header', (s) => s.replace(
      'Text(this.preview).key(this.previewKey).id(this.previewKey)', 'Text(this.preview).key(this.previewKey)')]
  ];
  // 正基线必须真实跑通，否则变异循环会因基线抛错而假绿。
  checkCellReuseRuntime(pane);
  for (const [name, target, mutate] of cases) {
    let nextPane = pane;
    let nextHeader = header;
    if (target === 'pane') { nextPane = mutate(pane); } else { nextHeader = mutate(header); }
    assert.notEqual(nextPane + nextHeader, pane + header, '自测变异未生效：' + name);
    let failed = false;
    try {
      checkAll(nextPane, nextHeader);
    } catch (_err) {
      failed = true;
    }
    assert.ok(failed, '自测应判红：' + name);
  }
  console.log('check-transcript-stable-key-r27 self-test passed (' + cases.length + ' mutations rejected)');
}

const pane = readText('pane');
const header = readText('header');
if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  checkAll(pane, header);
  console.log('check-transcript-stable-key-r27 passed');
}