#!/usr/bin/env node
/**
 * 门禁：第六轮流式/会话性能 follow-up（r6 任务 15）。
 *
 * 覆盖审计 #1/#2/#3/#5/#6/#7/#10/#12/#13/#15 已落地的安全优化，全部钉行为等价：
 *   · MarkdownRenderer：流式追加 chunk 不再整份 releaseFormulas/pruneInlineImages/clearInlineImageGeometry，
 *     只在流式结束、正文替换或非流式编辑时完整清理；冻结前缀的 blockStamps 增量扫描（不重复 stamp 前缀，仍清过期路径）；
 *     同一行已排队的几何刷新只替换到最新 spans。
 *   · MarkdownStream：无冻结前缀时 cache 直接复用 tail 数组；同 source 命中缓存；前缀冻结跨 chunk 累积。
 *   · DesktopActionCards / DesktopConversation：流式 partial 与 live block 的 action-card 围栏隐藏走增量过滤器
 *     （无 marker 的追加 tail 不重扫前缀，marker 变化立即全扫），live 未变块复用上次渲染文本。
 *   · DesktopConversationPane：updateConversationWidth 同输入跳过几何重建；updateInputOverlaySurfaceMount
 *     早退分支状态已复位时零写入；questionToolPanels 内容未变返回同一 Map（内容变化必须换新 Map）；
 *     transcriptRowKey 引用标签段按 item 实例缓存。
 *   · DesktopFocus：desktopFocusBox 共享一份度量对象（同引用）。
 *   · DesktopReasoningHeader：shader 按输入指纹缓存、同 frame 不重建；runningDescription 只在 running 变化时 getStringSync。
 *   · DesktopTerminalPane：行级脏检查逐字段比较替代逐 cell 字符串签名（不分配字符串）。
 *   · DesktopWorkspace：updateSidebarResize / updateDockResize 同值短路。
 *
 * 用法：
 *   node tools/check-streaming-performance-2.mjs
 *   node tools/check-streaming-performance-2.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const FILES = {
  markdown: 'entry/src/main/ets/view/MarkdownRenderer.ets',
  stream: 'appstate/src/main/ets/model/MarkdownStream.ets',
  conversation: 'entry/src/main/ets/desktop/DesktopConversation.ets',
  actionCards: 'entry/src/main/ets/desktop/DesktopActionCards.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  focus: 'entry/src/main/ets/desktop/DesktopFocus.ets',
  reasoning: 'entry/src/main/ets/desktop/DesktopReasoningHeader.ets',
  terminal: 'entry/src/main/ets/desktop/DesktopTerminalPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets'
};

function readText(file) {
  return readFileSync(new URL('../' + FILES[file], import.meta.url), 'utf8').replaceAll('\r', '');
}

/** 从 prefix 处起按花括号配对截出整段（跳过字符串与注释）。 */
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

/** 截出方法/函数整段（含单行方法），并去掉 `private`。 */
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

/* ── MarkdownRenderer（#1/#3） ───────────────────────────────────── */

function checkMarkdownRenderer(text) {
  const onText = sliceMethod(text, 'onTextChanged(): void {');
  assert.ok(/const streamingAppend = this\.streaming && this\.text\.length >= this\.lastMarkdownText\.length &&\n\s+this\.text\.startsWith\(this\.lastMarkdownText\);/.test(onText),
    'onTextChanged 未识别流式追加');
  assert.ok(/if \(!streamingAppend\) \{ this\.clearInlineImageGeometry\(\); \}/.test(onText),
    '流式追加 chunk 仍在每个 chunk clearInlineImageGeometry');
  assert.ok(/if \(!streamingAppend\) \{\n\s+this\.pruneInlineImages\(\);\n\s+this\.releaseFormulas\(\);\n\s+\}/.test(onText),
    '流式追加 chunk 仍在每个 chunk pruneInlineImages/releaseFormulas');
  assert.ok(onText.includes('this.syncBlockStamps();'), 'onTextChanged 未调用 syncBlockStamps');

  const geometry = sliceMethod(text, 'private clearInlineImageGeometry(): void {');
  assert.ok(geometry.includes('if (this.inlineGeometrySpans.size > 0) { this.inlineGeometrySpans.clear(); }'),
    'clearInlineImageGeometry 未清几何 spans 暂存');

  const schedule = sliceMethod(text, 'private scheduleInlineImageGeometry(');
  assert.ok(/if \(this\.inlineGeometryTimers\.has\(key\)\) \{\n\s+this\.inlineGeometrySpans\.set\(key, spans\);\n\s+return;\n\s+\}/.test(schedule),
    'scheduleInlineImageGeometry 同 key 已排队时未替换最新 spans');
  assert.ok(/const latest = this\.inlineGeometrySpans\.get\(key\);/.test(schedule) &&
    /this\.refreshInlineImageGeometry\(latest, key\)/.test(schedule),
    '几何定时器回调未使用最新 spans');

  // 行为探针：流式追加不整份清理；结束时/替换时完整清理。
  const Probe = compileClass([onText]);
  const p = new Probe();
  const counts = { clear: 0, prune: 0, release: 0, resetCode: 0, sync: 0 };
  Object.assign(p, {
    previewLinkFocusScope: '', codeRequests: new Map(), diffRequests: new Map(),
    codeHighlights: undefined, diffLayouts: undefined, highlightedMarkdown: '',
    blocks: [], lastMarkdownText: '', streaming: true, text: '',
    cancelMentionMenu() {}, resetPreviewLinkFocus() {}, resetCodeHighlights() { counts.resetCode++; },
    readMarkdownBlocks() { return []; }, syncBlockStamps() { counts.sync++; },
    pruneInlineImages() { counts.prune++; }, releaseFormulas() { counts.release++; },
    clearInlineImageGeometry() { counts.clear++; }, refreshQuoteSelection() {}
  });
  p.text = 'hello';
  p.onTextChanged();
  p.text = 'hello world';
  p.onTextChanged();
  assert.deepEqual({ ...counts, sync: 0 }, { clear: 0, prune: 0, release: 0, resetCode: 0, sync: 0 },
    '流式追加 chunk 不得整份清理公式/图片/几何');
  p.streaming = false;
  p.text = 'hello world!';
  p.onTextChanged();
  assert.deepEqual({ clear: counts.clear, prune: counts.prune, release: counts.release },
    { clear: 1, prune: 1, release: 1 }, '流式结束那一拍必须完整清理一次');
  p.streaming = true;
  p.text = 'fresh message';
  p.onTextChanged();
  assert.deepEqual({ clear: counts.clear, prune: counts.prune, release: counts.release },
    { clear: 2, prune: 2, release: 2 }, '正文替换（非追加）必须完整清理');
  p.text = 'fresh message more';
  p.onTextChanged();
  assert.equal(counts.release, 2, '替换后再次追加仍走增量');

  // 行为探针：syncBlockStamps 冻结前缀不重复 stamp，仍清掉过期路径并正确响应代际/资源变化。
  const stampMethods = [
    sliceMethod(text, 'private syncBlockStamps(): void {'),
    sliceMethod(text, 'private stampBlockAt('),
    sliceMethod(text, 'private stampBlock(path: string, block: MdBlock): void {'),
    sliceMethod(text, 'private blockPath(containerPath: string, index: number): string {'),
    sliceMethod(text, 'private blockMediaIdentity(block: MdBlock): string {'),
    sliceMethod(text, 'private inlineIdentity(block: MdBlock, keys: string[]): void {'),
    sliceMethod(text, 'private appendInlineIdentity(')
  ];
  const StampProbe = compileClass(stampMethods);
  const s = new StampProbe();
  s.blockStamps = new Map();
  s.stampPrefixPathSet = new Set();
  s.stampFrozenCount = 0;
  s.stampGeneration = -1;
  s.stampAssets = '';
  s.assetStamp = '';
  s.assetSessionId = 's';
  s.assetDirectory = 'd';
  let stampCalls = 0;
  const originalStamp = s.stampBlock.bind(s);
  s.stampBlock = function (path, block) { stampCalls++; return originalStamp(path, block); };
  s.currentAssetStamp = () => 'asset-a';
  const para = (body) => ({ kind: 'paragraph', level: 0, ordered: false, marker: '', lang: '', closed: true,
    spans: [], text: body });
  const b0 = para('b0');
  const b1 = para('b1');
  const b2 = para('b2');
  const tailA = para('tail-a');
  const tailB = para('tail-b');
  s.blocks = [b0, b1, tailA];
  s.blockPrefixCount = 2;
  s.blockGeneration = 0;
  s.syncBlockStamps();
  assert.equal(stampCalls, 3, '首次扫描应覆盖全部块');
  assert.ok(s.blockStamps.has('0') && s.blockStamps.has('1') && s.blockStamps.has('2'), '块状态键缺失');

  stampCalls = 0;
  s.blocks = [b0, b1, tailB];
  s.syncBlockStamps();
  assert.equal(stampCalls, 1, '同代际同资源下冻结前缀不得重复 stamp');
  assert.equal(s.blockStamps.get('2').block, tailB, '尾部块状态未更新');
  assert.equal(s.blockStamps.get('0').block, b0, '冻结前缀块状态被破坏');

  stampCalls = 0;
  s.blockPrefixCount = 3;
  s.blocks = [b0, b1, b2, tailB];
  s.syncBlockStamps();
  assert.equal(stampCalls, 2, '新冻结块 + 尾部才需要重扫');
  assert.equal(s.blockStamps.size, 4, '过期路径未清理或新路径缺失');

  stampCalls = 0;
  s.blocks = [b0, b1, b2];
  s.blockPrefixCount = 3;
  s.syncBlockStamps();
  assert.equal(stampCalls, 0, '仅尾部缩短时冻结前缀也不得重扫');
  assert.equal(s.blockStamps.size, 3, '缩短后的过期尾部路径未清理');
  assert.ok(!s.blockStamps.has('3'), '过期路径 3 仍在 blockStamps');

  stampCalls = 0;
  s.blockGeneration = 1;
  s.blocks = [b0, b1, b2];
  s.syncBlockStamps();
  assert.equal(stampCalls, 3, '解析器代际变化必须整树重扫');

  stampCalls = 0;
  s.currentAssetStamp = () => 'asset-b';
  s.blocks = [b0, b1, b2];
  s.syncBlockStamps();
  assert.equal(stampCalls, 3, '资源会话变化必须整树重扫');
}

/* ── MarkdownStream（#3） ────────────────────────────────────────── */

function loadStreamParser(streamText) {
  const code = streamText.split('\n').filter((line) => !line.startsWith('import ')).join('\n')
    .replace(/^export /gm, '');
  const source = stripTypeScriptTypes(code + '\nMarkdownStreamParser');
  return runInNewContext(source, {
    MarkdownStreamParser: undefined,
    closesMarkdownCodeFence: () => false,
    MdBlockKind: { PARAGRAPH: 'paragraph', CODE: 'code', HEADING: 'heading', RULE: 'rule', LIST_ITEM: 'list', QUOTE: 'quote' },
    parseMarkdown: (source) => [{ kind: 'paragraph', level: 0, ordered: false, marker: '', lang: '', closed: true,
      spans: [], text: source }],
    parseMarkdownStreamSlice: (pending) => ({ blocks: [], ranges: [], footnoteScope: false, pending })
  });
}

function checkMarkdownStream(streamText) {
  assert.ok(/blocks: this\.frozen\.length === 0 \? tail : this\.frozen\.concat\(tail\)/.test(streamText),
    'MarkdownStream.cache 未在无冻结前缀时复用 tail 数组');
  const parseBlock = (body, start, end) => ({ kind: 'paragraph', level: 0, ordered: false, marker: '', lang: '',
    closed: true, spans: [], text: body, __range: { start, end } });
  const queue = [];
  const fixedFinal = [{ kind: 'paragraph', level: 0, ordered: false, marker: '', lang: '', closed: true, spans: [], text: 'final' }];
  const code = streamText.split('\n').filter((line) => !line.startsWith('import ')).join('\n')
    .replace(/^export /gm, '');
  const Parser = runInNewContext(stripTypeScriptTypes(code + '\nMarkdownStreamParser'), {
    closesMarkdownCodeFence: () => false,
    MdBlockKind: { PARAGRAPH: 'paragraph', CODE: 'code', HEADING: 'heading', RULE: 'rule', LIST_ITEM: 'list', QUOTE: 'quote' },
    parseMarkdown: () => fixedFinal,
    parseMarkdownStreamSlice: (pending) => {
      const next = queue.shift();
      if (next === undefined) { return { blocks: [], ranges: [], footnoteScope: false, pending }; }
      return { blocks: next.blocks, ranges: next.blocks.map((block) => block.__range), footnoteScope: false, pending };
    }
  });
  const parser = new Parser();
  // 1. 无冻结前缀时 blocks 直接复用 tail（终稿路径 parseMarkdown 返回数组）。
  const settled = parser.update('final', false);
  assert.equal(settled.blocks, fixedFinal, '无冻结前缀时 blocks 应直接复用 tail 数组');
  assert.equal(settled.frozenCount, 0, '终稿不应有冻结前缀');
  assert.equal(parser.update('final', false), settled, '同 source 必须命中缓存');
  // 2. 流式前缀冻结跨 chunk 累积，且结果复用冻结块对象。
  const p0 = parseBlock('ab', 0, 2);
  const p1 = parseBlock('cd', 4, 6);
  const p2 = parseBlock('ef', 8, 10);
  queue.push({ blocks: [p0, p1, p2] });
  const first = parser.update('ab\n\ncd\n\nef', true);
  assert.equal(first.frozenCount, 1, '首 chunk 应冻结 1 块');
  assert.equal(first.blocks.length, 3, '首 chunk 块数不符');
  assert.equal(first.blocks[0], p0, '冻结前缀块对象必须保留');
  assert.equal(parser.update('ab\n\ncd\n\nef', true), first, '同 source 流式 chunk 必须命中缓存');
  const q0 = parseBlock('cd', 2, 4);
  const q1 = parseBlock('ef', 6, 8);
  const q2 = parseBlock('gh', 10, 12);
  queue.push({ blocks: [q0, q1, q2] });
  const second = parser.update('ab\n\ncd\n\nef\n\ngh', true);
  assert.equal(second.frozenCount, 2, '第二 chunk 冻结前缀应增长');
  assert.equal(second.generation, first.generation, '同一消息追加不得重置代际');
  assert.equal(second.blocks.length, 4, '第二 chunk 块数不符');
  assert.equal(second.blocks[0], p0, '旧冻结前缀必须原样保留');
  assert.equal(second.blocks[1], q0, '新冻结块应进入前缀');
  assert.equal(second.blocks[2], q1, '尾部块顺序不符');
  // 3. 全文替换 reset：代际递增且前缀清空。
  queue.push({ blocks: [parseBlock('zz', 0, 2)] });
  const replaced = parser.update('zz', true);
  assert.equal(replaced.frozenCount, 0, '重置后不应保留旧冻结前缀');
  assert.equal(replaced.generation, first.generation + 1, '全文替换必须递增代际');
}

/* ── DesktopActionCards / DesktopConversation（#2） ─────────────── */

function compileActionFilter(actionText) {
  const hideStart = actionText.indexOf('export function desktopHideActionCardFences(');
  assert.ok(hideStart >= 0, '找不到 desktopHideActionCardFences');
  const hideEnd = actionText.indexOf('\n}', hideStart);
  assert.ok(hideEnd > hideStart, 'desktopHideActionCardFences 未闭合');
  const hideCode = actionText.slice(hideStart, hideEnd + 2).replace(/^export /, '');
  const classStart = actionText.indexOf('export class DesktopActionCardFenceFilter');
  assert.ok(classStart >= 0, '找不到 DesktopActionCardFenceFilter');
  const classEnd = actionText.indexOf('\n}', classStart);
  assert.ok(classEnd > classStart, 'DesktopActionCardFenceFilter 未闭合');
  const classCode = actionText.slice(classStart, classEnd + 2).replace(/^export /, '');
  const realHide = runInNewContext(stripTypeScriptTypes(hideCode + '\ndesktopHideActionCardFences'), {});
  let calls = 0;
  const Filter = runInNewContext(stripTypeScriptTypes(classCode + '\nDesktopActionCardFenceFilter'), {
    desktopHideActionCardFences: (value) => { calls++; return realHide(value); }
  });
  return { Filter, realHide, getCalls: () => calls, resetCalls: () => { calls = 0; } };
}

function checkActionCards(actionText) {
  assert.ok(actionText.includes('export class DesktopActionCardFenceFilter'), '缺少流式 action-card 增量过滤器');
  const { Filter, realHide, getCalls, resetCalls } = compileActionFilter(actionText);
  const filter = new Filter();
  let text = 'streaming body';
  assert.equal(filter.filter(text), text, '无 marker 文本应原样返回');
  assert.equal(getCalls(), 1, '首次调用需完整扫描一次');
  for (let i = 0; i < 40; i++) {
    text += ' more';
    assert.equal(filter.filter(text), realHide(text), '追加输出必须与完整扫描一致');
  }
  assert.equal(getCalls(), 1, '无 marker 追加不得重扫前缀');
  assert.equal(filter.filter(text), realHide(text), '相同输入命中缓存');
  assert.equal(getCalls(), 1, '相同输入不得再次扫描');
  const withFence = text + '\n```action-card\nsecret\n```\nvisible';
  assert.equal(filter.filter(withFence), realHide(withFence), '出现 action-card 围栏后输出必须与完整扫描一致');
  assert.ok(getCalls() > 1, '出现 marker 后必须重新完整扫描');
  assert.ok(!filter.filter(withFence).includes('secret'), 'action-card 围栏内容必须被隐藏');
  const grown = withFence + '\nmore visible';
  assert.equal(filter.filter(grown), realHide(grown), '出现 marker 后的追加必须继续完整扫描/隐藏围栏');
  assert.ok(!filter.filter(grown).includes('secret'), 'marker 出现后的追加不得让围栏内容泄漏');

  // 边界：marker 跨 chunk 拼出（前缀结尾 "action-" + 尾部 "card"）仍必须触发全扫。
  resetCalls();
  const split = new Filter();
  split.filter('```action-');
  const streamed = split.filter('```action-card\nx\n```');
  assert.equal(streamed, realHide('```action-card\nx\n```'), '跨边界拼出的 marker 必须判定隐藏');
  assert.equal(streamed, '');

  // reset 后状态清空。
  const reset = new Filter();
  reset.filter('```action-card\nx\n```');
  reset.reset();
  resetCalls();
  assert.equal(reset.filter('plain'), 'plain', 'reset 后应重新可用');
  assert.equal(getCalls(), 1, 'reset 后首次调用重新扫描一次');
}

function stripConversationMethods(conversationText) {
  return [
    sliceMethod(conversationText, 'private activeAssistantPresentation(): DesktopLiveAssistantAttempt | undefined {'),
    sliceMethod(conversationText, 'private liveAssistantBlockText(index: number, block: DesktopAssistantBlockState): string {')
  ];
}

function checkConversation(conversationText, actionText) {
  assert.ok(conversationText.includes('partialActionCardFilter.filter(this.partial)'),
    'publish 未用增量过滤器处理 partial');
  assert.ok(!conversationText.includes('desktopHideActionCardFences(this.partial)'),
    'publish 仍在每个 tick 全量扫描 partial');
  assert.ok(/private clearAssistantPresentation\(\): void \{[\s\S]*?this\.liveAssistantTextCache\.clear\(\);[\s\S]*?this\.liveActionCardFilters\.clear\(\);[\s\S]*?this\.partialActionCardFilter\.reset\(\);/.test(conversationText),
    'clearAssistantPresentation 未复位 live/partial 缓存');
  assert.ok(conversationText.includes('this.liveAssistantTextCache.delete(index)') &&
    conversationText.includes('this.liveActionCardFilters.delete(index)'),
    '删除 live block 时未清理对应缓存');

  const { Filter, realHide } = compileActionFilter(actionText);
  let filterCalls = 0;
  let reasoningCalls = 0;
  class CountingFilter extends Filter {
    filter(value) { filterCalls++; return super.filter(value); }
  }
  const Probe = compileClass(stripConversationMethods(conversationText), {
    desktopAssistantReasoningText: (value) => { reasoningCalls++; return value.trim(); },
    DesktopActionCardFenceFilter: CountingFilter
  });
  const p = new Probe();
  Object.assign(p, {
    liveAssistantDirty: true, liveAssistantView: undefined, liveAssistantOwner: 'attempt-1',
    liveAssistantLastBlock: 1, assistantAttempt: { id: 'attempt-1' }, liveAssistantTextCache: new Map(),
    liveActionCardFilters: new Map(), liveAssistantBlocks: new Map()
  });
  const reasonBlock = { kind: 'reasoning', text: ' think ' };
  const textBlockA = { kind: 'text', text: 'hello' };
  p.liveAssistantBlocks.set(0, reasonBlock);
  p.liveAssistantBlocks.set(1, textBlockA);
  const first = p.activeAssistantPresentation();
  assert.equal(first.blocks.length, 2, 'live blocks 数量不符');
  assert.equal(first.blocks[0].text, 'think', 'reasoning 文本裁剪结果不符');
  assert.equal(first.blocks[1].text, 'hello', 'text 块文本不符');
  assert.equal(first.blocks[1].running, true, '末块 running 标记不符');
  assert.equal(filterCalls, 1, '首次只有 text 块走 action-card 扫描');
  assert.equal(reasoningCalls, 1, '首次 reasoning 裁剪一次');

  filterCalls = 0;
  reasoningCalls = 0;
  p.liveAssistantDirty = true;
  const second = p.activeAssistantPresentation();
  assert.equal(filterCalls, 0, '未变 text 块不得重复扫描 action-card');
  assert.equal(reasoningCalls, 0, '未变 reasoning 块不得重复裁剪');
  assert.equal(second.blocks[0].text, 'think');
  assert.equal(second.blocks[1].text, 'hello');

  filterCalls = 0;
  const textBlockB = { kind: 'text', text: 'hello world' };
  p.liveAssistantBlocks.set(1, textBlockB);
  p.liveAssistantDirty = true;
  const third = p.activeAssistantPresentation();
  assert.equal(filterCalls, 1, '变化块必须重新扫描一次');
  assert.equal(third.blocks[1].text, realHide('hello world'), '变化块文本不符');
  assert.equal(third.blocks[0].text, 'think', '未变 reasoning 块应复用缓存');
  // 过滤结果与全量函数一致（含围栏隐藏）。
  filterCalls = 0;
  const fenced = { kind: 'text', text: 'answer\n```action-card\nhidden\n```\nend' };
  p.liveAssistantBlocks.set(2, fenced);
  p.liveAssistantDirty = true;
  const fourth = p.activeAssistantPresentation();
  assert.equal(fourth.blocks[2].text, realHide(fenced.text), '围栏隐藏结果必须等价');
  assert.ok(!fourth.blocks[2].text.includes('hidden'), 'action-card 围栏必须隐藏');
}

/* ── DesktopConversationPane（#5/#6/#7/#10） ───────────────────── */

function checkConversationPane(paneText) {
  assert.ok(paneText.includes('private widthLayoutKey: string = \'\';'), '缺少宽度几何输入指纹字段');
  const width = sliceMethod(paneText, 'private updateConversationWidth(): void {');
  assert.ok(/const key = this\.transcriptWidth \+ '\|' \+ \(preference === undefined \? 'n' : String\(preference\)\);/.test(width),
    'updateConversationWidth 缺少输入指纹');
  assert.ok(width.includes('if (key === this.widthLayoutKey) {'), 'updateConversationWidth 未做同值短路');
  assert.ok(width.includes('this.widthLayoutKey = key;'), 'updateConversationWidth 未记录输入指纹');

  const overlay = sliceMethod(paneText, 'private updateInputOverlaySurfaceMount(): void {');
  assert.ok(overlay.includes('this.composerSeatBox.size > 0'), '早退分支未检查空 composerSeatBox 已复位');
  assert.ok(/if \(this\.inputOverlaySurfaceMounted \|\| this\.composerSeatSurfaceMounted/.test(overlay),
    '早退分支缺少整体已复位判定');
  assert.ok(overlay.includes('if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }'),
    '早退分支仍无条件重写 @State composerSeatReadyIds');
  assert.ok(overlay.includes('if (this.composerSeatRects !== \'\') { this.composerSeatRects = \'\'; }'),
    '早退分支仍无条件重写 @State composerSeatRects');

  assert.ok(paneText.includes('private questionPanelsSignature: string = \'\';'), '缺少 questionToolPanels 内容签名缓存字段');
  const panels = sliceMethod(paneText, 'private questionToolPanels(group: DesktopProcessGroup): Map<string, DesktopProcessQuestionPanel> | undefined {');
  assert.ok(panels.includes('sameOwner && signature === this.questionPanelsSignature'), 'questionToolPanels 未按内容签名复用 Map');
  assert.ok(panels.includes('return this.questionPanelsValue;'), 'questionToolPanels 未返回缓存 Map');
  assert.ok(panels.includes('this.questionQueuedSignature(queued)'), 'questionToolPanels 签名未覆盖 queued 行内容');
  const queuedSig = sliceMethod(paneText, 'private questionQueuedSignature(row: DesktopQuestionHistoryRow): string {');
  assert.ok(queuedSig.includes('question.question') && queuedSig.includes('question.detail') &&
    queuedSig.includes('question.multiSelect') && queuedSig.includes('option.label') &&
    queuedSig.includes('option.description') && queuedSig.includes('answer.selected') &&
    queuedSig.includes('answer.custom'), 'queued 行签名遗漏渲染字段');

  const rowKey = sliceMethod(paneText, 'private transcriptRowKey(row: DesktopTranscriptRow): string {');
  assert.ok(rowKey.includes('this.transcriptReferenceKeyCache?.get(item)'), 'transcriptRowKey 未缓存引用标签段');
  assert.ok(rowKey.includes('this.transcriptReferenceKeyCache?.set(item, referenceKey)'), 'transcriptRowKey 未写回引用标签缓存');
  assert.ok(!rowKey.includes('JSON.stringify'), 'transcriptRowKey 回退为 JSON.stringify');

  /* 行为探针：updateConversationWidth 同输入跳过几何重建。 */
  const widthCalls = runInNewContext(stripTypeScriptTypes(
    'let layoutCalls = 0; let geometryCalls = 0;\n' +
    'function desktopSessionPanelLayout(column, ideal) { layoutCalls++; return { dockable: false, endInset: 0, dockedWidth: 0, overlayWidth: 0 }; }\n' +
    'function desktopConversationIdealWidth(column, preference) { return preference === undefined ? 680 : preference; }\n' +
    'function desktopConversationWidthGeometry(column, preference, inset, side) { geometryCalls++; return host.widthGeometry; }\n' +
    'const TRANSCRIPT_SIDE_INSET = 12;\n' +
    'class WidthProbe {\n' + width + '\n}\n' +
    'const host = new WidthProbe();\n' +
    'host.embedded = false; host.transcriptWidth = 800; host.savedContentWidth = undefined; host.widthDrag = undefined;\n' +
    'host.sessionPanelLayout = { dockable: false, endInset: 0, dockedWidth: 0, overlayWidth: 0 };\n' +
    'host.sessionPanelOverlay = false; host.closeSessionPanelOverlay = function () { host.closed = (host.closed || 0) + 1; };\n' +
    'host.sessionPanelInset = function () { return 0; };\n' +
    'host.widthGeometry = { idealWidth: 680, renderedWidth: 800, contentLeft: 0, rightHandleX: 0, leftHandleWidth: 0, rightHandleWidth: 0 };\n' +
    'host.updateConversationWidth();\n' +
    'const first = { layoutCalls, geometryCalls };\n' +
    'host.updateConversationWidth();\n' +
    'const second = { layoutCalls, geometryCalls };\n' +
    'host.transcriptWidth = 900;\n' +
    'host.updateConversationWidth();\n' +
    'const third = { layoutCalls, geometryCalls };\n' +
    'host.sessionPanelLayout = { dockable: true, endInset: 0, dockedWidth: 200, overlayWidth: 200 };\n' +
    'host.sessionPanelOverlay = true;\n' +
    'host.transcriptWidth = 900;\n' +
    'host.updateConversationWidth();\n' +
    '({ first, second, third, closed: host.closed || 0 })'
  ), {});
  assert.deepEqual({ ...widthCalls.first }, { layoutCalls: 1, geometryCalls: 1 }, '首次必须计算布局与几何');
  assert.deepEqual({ ...widthCalls.second }, { layoutCalls: 1, geometryCalls: 1 }, '同输入 tick 不得重建几何/布局');
  assert.deepEqual({ ...widthCalls.third }, { layoutCalls: 2, geometryCalls: 2 }, 'transcriptWidth 变化必须重算');
  assert.equal(widthCalls.closed, 1, '缓存命中分支仍需执行 dockable+overlay 关闭判定');

  /* 行为探针：updateInputOverlaySurfaceMount 早退零写入与脏状态复位。 */
  const overlayProbe = compileClass([overlay], {});
  const o = new overlayProbe();
  let clearDock = 0;
  let resetRight = 0;
  let seatMount = 0;
  Object.assign(o, {
    snapshot: undefined, inputOverlaySurfaceSession: '', sessionId: '', pluginLaunchUrl: '',
    inputOverlaySurfaceMounted: false, composerSeatSurfaceMounted: false, composerSeatProbe: false,
    heroFrameProbe: false, composerSeatReadyIds: [], composerSeatBox: new Map(), composerSeatRects: '',
    composerDockReportSession: '', composerDockReportHeight: 0, composerDockSession: '', composerDockHeight: 0,
    inputRightCaptureJson: '', inputRightWidth: 0, inputRightAnchor: '', inputLeftWidth: 0, inputLeftAnchor: '',
    clearComposerDockState() { clearDock++; o.composerDockHeight = 0; o.composerDockSession = ''; },
    resetInputRightPlaceholder() { resetRight++; o.inputRightCaptureJson = ''; },
    composerControlsVisible() { return true; }, updateComposerSeatSurfaceMount() { seatMount++; }
  });
  o.updateInputOverlaySurfaceMount();
  assert.equal(clearDock, 0, '已复位状态不得重复调用 clearComposerDockState');
  assert.equal(resetRight, 0, '已复位状态不得重复调用 resetInputRightPlaceholder');
  const readyRef = o.composerSeatReadyIds;
  o.composerSeatReadyIds = ['slot'];
  const dirty = tracked(o, 'inputOverlaySurfaceMounted', true);
  o.composerSeatRects = '{}';
  o.composerDockHeight = 10;
  o.sessionId = 's1';
  o.snapshot = { sessionId: '' };
  o.updateInputOverlaySurfaceMount();
  assert.equal(dirty.value, false, '脏状态早退必须复位 inputOverlaySurfaceMounted');
  assert.equal(o.composerSeatReadyIds.length, 0, '脏状态早退必须清空 composerSeatReadyIds');
  assert.notEqual(o.composerSeatReadyIds, readyRef, '清空应换成空表');
  assert.equal(o.composerSeatRects, '', '脏状态早退必须清空 composerSeatRects');
  assert.equal(o.composerDockHeight, 0, '脏状态早退必须清空 composerDockHeight');
  assert.equal(clearDock, 1, '脏状态早退必须清理 dock 状态');
  assert.equal(resetRight, 1, '脏状态早退必须复位侧槽占位');
  assert.equal(seatMount, 0, '早退分支不得走挂载计算');
  const writesBefore = dirty.counter.writes;
  o.updateInputOverlaySurfaceMount();
  assert.equal(dirty.counter.writes, writesBefore, '复位后再次早退不得写 @State');
  assert.equal(clearDock, 1, '复位后再次早退不得重复清理');
  assert.equal(resetRight, 1, '复位后再次早退不得重复复位');

  /* 行为探针：questionToolPanels 内容不变复用同一 Map，内容变化换新 Map。 */
  const questionMethods = [
    sliceMethod(paneText, 'private questionToolPanels(group: DesktopProcessGroup): Map<string, DesktopProcessQuestionPanel> | undefined {'),
    sliceMethod(paneText, 'private liveToolQuestion(callId: string): DesktopInteraction | undefined {'),
    sliceMethod(paneText, 'private questionQueuedSignature(row: DesktopQuestionHistoryRow): string {')
  ];
  const QuestionProbe = compileClass(questionMethods, {
    $r: (key) => ({ __resource: key })
  });
  const q = new QuestionProbe();
  q.interactions = [];
  q.questionPanelsOwner = undefined; q.questionPanelsInteractions = undefined; q.questionPanelsSession = '';
  q.questionPanelsRead = undefined; q.questionPanelsSignature = ''; q.questionPanelsValue = undefined;
  const makeHistory = (custom) => ({ id: 'h1', sessionId: 's', callId: 'c1', sequence: 1, time: 1, kind: 'queued',
    text: '{"a":1}', questions: [{ id: 'q1', question: 'Pick?', header: 'H', detail: 'D', multiSelect: false,
      options: [{ label: 'A', description: 'first' }] }],
    answers: [{ id: 'q1', selected: ['A'], custom: custom }] });
  let historyRow = makeHistory(undefined);
  q.snapshot = { sessionId: 's', readQuestionHistory: () => historyRow };
  const group = { steps: [{ id: 'c1', item: { toolName: 'ask_user_question' }, questionExit: undefined }] };
  const firstPanels = q.questionToolPanels(group);
  assert.ok(firstPanels !== undefined && firstPanels.size === 1, '首次应构建面板 Map');
  assert.equal(firstPanels.get('c1').label.__resource, 'app.string.desktop_question_tool_review', 'queued 面板标签不符');
  assert.equal(firstPanels.get('c1').queued, historyRow, 'queued 行应直接透传');
  historyRow = makeHistory(undefined);
  const secondPanels = q.questionToolPanels(group);
  assert.equal(secondPanels, firstPanels, '内容相同（对象重建）必须复用同一个 Map');
  assert.equal(secondPanels.get('c1').queued, firstPanels.get('c1').queued, '复用 Map 时应保留既有 panel 对象');
  historyRow = makeHistory('extra');
  const thirdPanels = q.questionToolPanels(group);
  assert.notEqual(thirdPanels, firstPanels, 'queued 回答内容变化必须换新 Map');
  assert.equal(thirdPanels.get('c1').queued.answers[0].custom, 'extra', '新 Map 应携带最新 queued 行');
  // live 问题存在但无历史 → 标签 answer。
  q.questionPanelsValue = undefined; q.questionPanelsSignature = '';
  q.snapshot = { sessionId: 's', readQuestionHistory: () => undefined };
  q.interactions = [{ callId: 'c1', sessionId: 's', kind: 'question' }];
  const livePanels = q.questionToolPanels(group);
  assert.equal(livePanels.get('c1').label.__resource, 'app.string.desktop_question_tool_answer', 'live 问题标签不符');
  assert.equal(livePanels.get('c1').queued, undefined, 'live 问题不应挂 queued 行');
  // 无问题步骤不分配 Map。
  const emptyGroup = { steps: [{ id: 'x', item: { toolName: 'read_file' }, questionExit: undefined }] };
  assert.equal(q.questionToolPanels(emptyGroup), undefined, '无问题步骤应返回 undefined');

  /* 行为探针：transcriptRowKey 引用标签缓存命中与无缓存上下文兼容。 */
  const RowProbe = compileClass([rowKey]);
  const r = new RowProbe();
  r.sessionId = 's';
  r.transcriptReferenceKeyCache = new WeakMap();
  let labelReads = 0;
  const labels = new Proxy(['alpha', 'beta'], {
    get(target, prop) { if (typeof prop === 'string' && /^\d+$/.test(prop)) { labelReads++; } return target[prop]; }
  });
  const row = { key: 'k', showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false,
    item: { id: 'm', referenceLabels: labels } };
  const k1 = r.transcriptRowKey(row);
  assert.equal(labelReads, 2, '首次需读取全部引用标签');
  assert.equal(k1, 's:k:ref:5:alpha:4:beta', '引用标签键格式不符');
  const k2 = r.transcriptRowKey(row);
  assert.equal(k2, k1, '缓存命中键必须一致');
  assert.equal(labelReads, 2, '缓存命中不得重扫引用标签');
  const plain = new RowProbe();
  plain.sessionId = 's';
  const bare = plain.transcriptRowKey(row);
  assert.equal(bare, k1, '无缓存上下文（离线探针）仍须得到相同键');
  const otherRow = { ...row, item: { id: 'm', referenceLabels: ['gamma'] } };
  assert.equal(r.transcriptRowKey(otherRow), 's:k:ref:5:gamma', '不同 item 的引用标签不得串用缓存');
}

/* ── DesktopFocus（#15） ────────────────────────────────────────── */

function checkFocus(focusText) {
  assert.ok(focusText.includes('let cachedFocusBox: FocusBoxStyle | undefined = undefined;'), '缺少焦点环缓存');
  const fnText = braceBlock(focusText, 'export function desktopFocusBox()').replace(/^export /, '');
  assert.ok(/if \(cachedFocusBox !== undefined\) \{ return cachedFocusBox; \}/.test(fnText), 'desktopFocusBox 未命中缓存');
  let vpCalls = 0;
  let colorCalls = 0;
  const build = runInNewContext(stripTypeScriptTypes(
    '(function (ColorMetrics, LengthMetrics, $r, DESKTOP_FOCUS_RING_WIDTH, DESKTOP_FOCUS_RING_INSET) {\n' +
    'let cachedFocusBox;\n' + fnText + '\nreturn desktopFocusBox;\n})'));
  const focusBox = build(
    { resourceColor: (resource) => ({ color: resource }) },
    { vp: (value) => { vpCalls++; return { vp: value }; } },
    (key) => ({ __resource: key }),
    2, -2);
  const a = focusBox();
  const b = focusBox();
  assert.equal(a, b, 'desktopFocusBox 每次调用必须共享同一对象');
  assert.equal(vpCalls, 2, '共享对象只应创建一次 LengthMetrics（strokeWidth + margin）');
  assert.equal(a.strokeWidth.vp, 2, '焦点环描边宽度必须保持 2vp');
  assert.equal(a.margin.vp, -2, '焦点环内缩必须保持 -2vp');
  assert.equal(a.strokeColor.color.__resource, 'app.color.desktop_state_business_primary', '焦点环取色必须保持业务主色');
  assert.equal(colorCalls, 0);
}

/* ── DesktopReasoningHeader（#12） ─────────────────────────────── */

function checkReasoning(reasoningText) {
  assert.ok(reasoningText.includes('private titleShaderKey: string = \'\';') &&
    reasoningText.includes('private previewShaderKey: string = \'\';'), '缺少 shimmer shader 输入指纹缓存字段');
  const shader = sliceMethod(reasoningText, 'private shader(preview: boolean): ShaderStyle {');
  assert.ok(shader.includes('this.titleShaderKey === key') && shader.includes('this.previewShaderKey === key'),
    'shader 未按输入指纹缓存');
  assert.ok(shader.includes('this.titleShaderStyle = style;') && shader.includes('this.previewShaderStyle = style;'),
    'shader 未写回缓存');
  assert.ok(!/this\.step ===|this\.step\)/.test(shader.slice(0, shader.indexOf('this.buildShader'))),
    'shader 缓存判断不应只看 step');
  const buildShader = sliceMethod(reasoningText, 'private buildShader(preview: boolean): ShaderStyle {');
  assert.ok(buildShader.includes('new LinearGradientStyle') && buildShader.includes('new ColorShaderStyle'),
    'buildShader 未保留原渐变/纯色构造');
  const description = sliceMethod(reasoningText, 'private runningDescription(): string {');
  assert.ok(description.includes('this.descriptionValid && this.descriptionRunning === this.running'),
    'runningDescription 未按 running 缓存');
  assert.ok(description.includes('this.descriptionText = value;'), 'runningDescription 未写回缓存');
  const refresh = sliceMethod(reasoningText, 'private refreshAppearance(): void {');
  assert.ok(refresh.includes('this.descriptionValid = false;'), 'appearance 变化未失效描述缓存');

  const helperCode = [
    braceBlock(reasoningText, 'function unit('),
    braceBlock(reasoningText, 'function shimmerIntensity('),
    braceBlock(reasoningText, 'function mixedInk(')
  ].join('\n');
  // 把顶层 helper 与类放进同一上下文。
  const Combined = runInNewContext(stripTypeScriptTypes(helperCode + '\n' + 'class Probe {\n' +
    [sliceMethod(reasoningText, 'private showPreview(): boolean {'),
      sliceMethod(reasoningText, 'private summaryStart(): number {'),
      sliceMethod(reasoningText, 'private textGroupWidth(): number {'),
      sliceMethod(reasoningText, 'private sweepStart(width: number): number {'),
      sliceMethod(reasoningText, 'private ink(): number {'),
      shader, buildShader].join('\n') + '\n}\nProbe'), {
    SUMMARY_FADE_WIDTH: 48, SEPARATOR_WIDTH: 2, SEPARATOR_GAP: 8, SHIMMER_TRAVEL_STEPS: 32,
    LIGHT_INK: 0xFF81858C, LIGHT_HOVER_INK: 0xFF61666B, DARK_INK: 0xFFADB2B8, DARK_HOVER_INK: 0xFFCFD3D6,
    ColorShaderStyle: class { constructor(color) { this.color = color; } },
    LinearGradientStyle: class { constructor(options) { this.options = options; } }
  });
  const s = new Combined();
  Object.assign(s, {
    dark: false, hovered: false, running: true, step: 3, titleWidth: 20, previewWidth: 40, expanded: false,
    preview: 'abc', titleShaderKey: '', titleShaderStyle: undefined, previewShaderKey: '', previewShaderStyle: undefined
  });
  const title1 = s.shader(false);
  assert.equal(title1, s.shader(false), '同输入 title shader 必须命中缓存');
  const title2 = s.shader(false);
  s.step = 4;
  const title3 = s.shader(false);
  assert.notEqual(title3, title2, 'step 变化必须重建 shader');
  s.hovered = true;
  const title4 = s.shader(false);
  assert.notEqual(title4, title3, 'hovered/ink 变化必须重建 shader');
  const preview1 = s.shader(true);
  assert.equal(preview1, s.shader(true), '同输入 preview shader 必须命中缓存');
  const fresh = new Combined();
  Object.assign(fresh, {
    dark: false, hovered: true, running: true, step: 4, titleWidth: 20, previewWidth: 40, expanded: false,
    preview: 'abc', titleShaderKey: '', titleShaderStyle: undefined, previewShaderKey: '', previewShaderStyle: undefined
  });
  assert.deepEqual({ color: title4.color }, { color: fresh.shader(false).color }, '缓存 shader 结果必须与直接构造一致');
  assert.deepEqual(preview1.options, fresh.shader(true).options, 'preview shader 缓存结果必须与直接构造一致');

  let reads = 0;
  const DescriptionProbe = compileClass([description], { $r: (key) => ({ id: key }) });
  const d = new DescriptionProbe();
  Object.assign(d, {
    running: true, descriptionValid: false, descriptionRunning: false, descriptionText: '',
    getUIContext() { return { getHostContext: () => ({ resourceManager: { getStringSync: () => { reads++; return 'Running'; } } }) }; }
  });
  assert.equal(d.runningDescription(), 'Running');
  assert.equal(d.runningDescription(), 'Running');
  assert.equal(reads, 1, 'runningDescription 同 running 不得重复 getStringSync');
  d.running = false;
  assert.equal(d.runningDescription(), '', 'running=false 应返回空串');
  d.running = true;
  assert.equal(d.runningDescription(), 'Running', 'running 恢复后须重新读取');
  assert.equal(reads, 2, 'running 变化后应重新读取字符串资源');
}

/* ── DesktopTerminalPane（#13） ────────────────────────────────── */

function checkTerminal(terminalText) {
  assert.ok(terminalText.includes('private paintedCells: TerminalCellPaint[][] = [];'), '缺少 paintedCells 字段');
  assert.ok(!terminalText.includes('terminalRowSignature'), '仍在用逐 cell 拼接字符串签名');
  assert.ok(terminalText.includes('terminalRowMatches(this.paintedCells[row], cells)'), 'draw 未使用逐字段行比较');
  const draw = sliceMethod(terminalText, 'private draw(): void {');
  assert.ok(draw.includes('const painted: TerminalCellPaint[][] = [];'), 'draw 未记录上一帧 cell 引用');
  assert.ok(draw.includes('this.paintedCells = painted;'), 'draw 未写回 paintedCells');
  const fnText = braceBlock(terminalText, 'function terminalRowMatches(').replace(/^export /, '');
  assert.ok(fnText.includes('previous.length !== cells.length'), '行比较必须显式比较行长度');
  const matches = runInNewContext(stripTypeScriptTypes('(function () {\n' + fnText + '\nreturn terminalRowMatches;\n})'))();
  const cell = (extra = {}) => Object.assign({
    column: 0, cells: 1, text: 'a', foreground: '#fff', background: '#000', foregroundRgb: -1, backgroundRgb: -1,
    dim: false, glyph: 0, underlineStyle: 0, overline: false, strike: false, foregroundIsRgb: false
  }, extra);
  assert.equal(matches(undefined, [cell()]), false, '无上一帧时必须重画');
  assert.equal(matches([cell()], [cell()]), true, '相同字段（新对象）应判定未变化');
  assert.equal(matches([cell()], [cell(), cell()]), false, '行长度变化必须重画');
  const variants = [
    { column: 1 }, { cells: 2 }, { text: 'b' }, { foreground: '#eee' }, { background: '#111' },
    { foregroundRgb: 1 }, { backgroundRgb: 1 }, { dim: true }, { glyph: 1 }, { underlineStyle: 1 },
    { overline: true }, { strike: true }, { foregroundIsRgb: true }
  ];
  for (const variant of variants) {
    assert.equal(matches([cell()], [cell(variant)]), false,
      '字段变化必须判定为脏行：' + Object.keys(variant)[0]);
  }
  assert.equal(matches([cell(), cell()], [cell(), cell({ text: 'b' })]), false, '任意一行 cell 变化必须重画');
  assert.equal(matches([cell({ text: 'a' }), cell({ text: 'b' })], [cell({ text: 'a' }), cell({ text: 'b' })]), true,
    '完全一致的多 cell 行应复用');
}

/* ── DesktopWorkspace（#11 窄项） ───────────────────────────────── */

function checkWorkspace(workspaceText) {
  const sidebar = sliceMethod(workspaceText, 'private updateSidebarResize(offset: number): void {');
  assert.ok(sidebar.includes('this.sidebarUserWidth === width && this.sidebarWidth === width && this.sidebarTrackWidth === width'),
    'updateSidebarResize 缺少同值短路');
  assert.ok(sidebar.includes('if (this.sidebarWidth !== width) { this.sidebarWidth = width; }'),
    'updateSidebarResize 未守卫 sidebarWidth 写入');
  const dock = sliceMethod(workspaceText, 'private updateDockResize(split: boolean, offset: number): void {');
  assert.ok(dock.includes('if (next !== this.dockDragFraction) { this.dockDragFraction = next; }'),
    'updateDockResize split 分支缺少同值守卫');
  assert.ok(dock.includes('if (next !== this.dockDragWidth) { this.dockDragWidth = next; }'),
    'updateDockResize width 分支缺少同值守卫');

  const Probe = compileClass([sidebar, dock], {
    DOCK_HANDLE_WIDTH: 8,
    desktopDockSplitFraction: (value) => Math.round(value * 1000) / 1000
  });
  const p = new Probe();
  p.dockBounds = { width: 508 };
  p.sidebarDragStart = 100;
  p.sidebarUserWidth = 100;
  p.sidebarWidth = 100;
  p.sidebarTrackWidth = 100;
  p.clampSidebarWidth = (width) => Math.min(Math.max(56, width), 320);
  p.clampDockWidth = (width) => Math.min(Math.max(240, width), 640);
  const user = tracked(p, 'sidebarUserWidth', 100);
  const width = tracked(p, 'sidebarWidth', 100);
  const track = tracked(p, 'sidebarTrackWidth', 100);
  p.updateSidebarResize(0);
  assert.equal(user.counter.writes + width.counter.writes + track.counter.writes, 0, '侧栏同宽拖动帧不得写 @State');
  p.updateSidebarResize(20);
  assert.deepEqual([user.counter.writes, width.counter.writes, track.counter.writes], [1, 1, 1],
    '侧栏宽度变化应各写一次');
  p.updateSidebarResize(20);
  assert.deepEqual([user.counter.writes, width.counter.writes, track.counter.writes], [1, 1, 1],
    '侧栏同宽重复帧不得再次写入');

  p.sessionId = 's';
  p.dockResizeSession = 's';
  p.dockResizeStart = 300;
  p.dockDragFraction = 0;
  p.dockDragWidth = 0;
  const fraction = tracked(p, 'dockDragFraction', 0);
  const dockWidth = tracked(p, 'dockDragWidth', 0);
  p.updateDockResize(true, 0);
  assert.equal(fraction.counter.writes, 1, 'dock split 首次应写入 fraction');
  p.updateDockResize(true, 0);
  assert.equal(fraction.counter.writes, 1, 'dock split 同值帧不得重复写入');
  p.updateDockResize(false, 0);
  assert.equal(dockWidth.counter.writes, 1, 'dock width 首次应写入');
  p.updateDockResize(false, 0);
  assert.equal(dockWidth.counter.writes, 1, 'dock width 同值帧不得重复写入');
  p.updateDockResize(false, 25);
  assert.equal(dockWidth.counter.writes, 2, 'dock width 变化应写入');
}

/* ── 入口 ───────────────────────────────────────────────────────── */

function judge(texts) {
  const problems = [];
  const run = (label, check) => {
    try { check(); } catch (error) { problems.push(label + '：' + error.message); }
  };
  run('MarkdownRenderer', () => checkMarkdownRenderer(texts.markdown));
  run('MarkdownStream', () => checkMarkdownStream(texts.stream));
  run('DesktopActionCards', () => checkActionCards(texts.actionCards));
  run('DesktopConversation', () => checkConversation(texts.conversation, texts.actionCards));
  run('DesktopConversationPane', () => checkConversationPane(texts.pane));
  run('DesktopFocus', () => checkFocus(texts.focus));
  run('DesktopReasoningHeader', () => checkReasoning(texts.reasoning));
  run('DesktopTerminalPane', () => checkTerminal(texts.terminal));
  run('DesktopWorkspace', () => checkWorkspace(texts.workspace));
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
    ['MarkdownRenderer 流式追加仍整份 releaseFormulas', (t) => mutate(t, 'markdown',
      '    if (!streamingAppend) {\n      this.pruneInlineImages();\n      this.releaseFormulas();\n    }',
      '    this.pruneInlineImages();\n    this.releaseFormulas();')],
    ['MarkdownRenderer 流式追加仍 clearInlineImageGeometry', (t) => mutate(t, 'markdown',
      '    if (!streamingAppend) { this.clearInlineImageGeometry(); }',
      '    this.clearInlineImageGeometry();')],
    ['MarkdownRenderer 冻结前缀不跳过 stamp', (t) => mutate(t, 'markdown',
      'const reusePrefix = frozen > 0 && this.stampGeneration === this.blockGeneration &&',
      'const reusePrefix = false && this.stampGeneration === this.blockGeneration &&')],
    ['MarkdownRenderer stamp 重用忽略代际', (t) => mutate(t, 'markdown',
      'const reusePrefix = frozen > 0 && this.stampGeneration === this.blockGeneration &&',
      'const reusePrefix = frozen > 0 && true &&')],
    ['MarkdownRenderer stamp 重用忽略资源会话', (t) => mutate(t, 'markdown',
      'this.stampAssets === this.assetStamp && this.stampFrozenCount <= frozen;',
      'true && this.stampFrozenCount <= frozen;')],
    ['MarkdownRenderer stamp 不清理过期路径', (t) => mutate(t, 'markdown',
      'if (!prefixPaths.has(path) && !live.has(path)) { stale.push(path); }',
      'if (false && !prefixPaths.has(path) && !live.has(path)) { stale.push(path); }')],
    ['MarkdownRenderer 几何定时器用旧 spans', (t) => mutate(t, 'markdown',
      'if (this.mounted && latest !== undefined) { this.refreshInlineImageGeometry(latest, key); }',
      'if (this.mounted && spans.length > 0) { this.refreshInlineImageGeometry(spans, key); }')],
    ['MarkdownStream 无冻结前缀不再复用 tail', (t) => mutate(t, 'stream',
      'blocks: this.frozen.length === 0 ? tail : this.frozen.concat(tail)',
      'blocks: this.frozen.concat(tail)')],
    ['ActionCard 过滤器无 marker 追加仍全扫', (t) => mutate(t, 'actionCards',
      'if (!/action-card/i.test(overlap + tail)) {',
      'if (false) {')],
    ['ActionCard 过滤器边界 overlap 缺失', (t) => mutate(t, 'actionCards',
      'const overlap = this.source.slice(Math.max(0, this.source.length - 12));',
      'const overlap = \'\';')],
    ['ActionCard 过滤器忽略 marker 后的失效', (t) => mutate(t, 'actionCards',
      'this.marked = /action-card/i.test(text);',
      'this.marked = false;')],
    ['DesktopConversation 未变 live 块不复用文本', (t) => mutate(t, 'conversation',
      'if (cached !== undefined && cached.block === block) { return cached.text; }',
      'if (cached !== undefined && false) { return cached.text; }')],
    ['DesktopConversation partial 回退全量扫描', (t) => mutate(t, 'conversation',
      'const partial = this.partialActionCardFilter.filter(this.partial)',
      'const partial = desktopHideActionCardFences(this.partial)')],
    ['DesktopConversationPane 宽度几何取消同值短路', (t) => mutate(t, 'pane',
      'if (key === this.widthLayoutKey) {',
      'if (false) {')],
    ['DesktopConversationPane 几何缓存命中漏掉 overlay 关闭', (t) => mutate(t, 'pane',
      'if (key === this.widthLayoutKey) {\n      if (this.sessionPanelLayout.dockable && this.sessionPanelOverlay) { this.closeSessionPanelOverlay(false); }',
      'if (key === this.widthLayoutKey) {')],
    ['DesktopConversationPane 早退分支重复写 readyIds', (t) => mutate(t, 'pane',
      'if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }\n        if (this.composerSeatBox.size > 0) { this.composerSeatBox.clear(); }',
      'this.composerSeatReadyIds = [];\n        if (this.composerSeatBox.size > 0) { this.composerSeatBox.clear(); }')],
    ['DesktopConversationPane 早退分支缺少整体复位判定', (t) => mutate(t, 'pane',
      'if (this.inputOverlaySurfaceMounted || this.composerSeatSurfaceMounted || this.composerSeatProbe ||',
      'if (true || this.inputOverlaySurfaceMounted || this.composerSeatSurfaceMounted || this.composerSeatProbe ||')],
    ['DesktopConversationPane questionToolPanels 不按内容复用', (t) => mutate(t, 'pane',
      'if (sameOwner && signature === this.questionPanelsSignature) { return this.questionPanelsValue; }',
      'if (false && sameOwner && signature === this.questionPanelsSignature) { return this.questionPanelsValue; }')],
    ['DesktopConversationPane questionToolPanels 签名漏 queued 内容', (t) => mutate(t, 'pane',
      '(queued === undefined ? \'\' : this.questionQueuedSignature(queued));',
      '\'\';')],
    ['DesktopConversationPane transcriptRowKey 引用缓存不写回', (t) => mutate(t, 'pane',
      'this.transcriptReferenceKeyCache?.set(item, referenceKey);',
      '')],
    ['DesktopFocus 焦点环每次重建', (t) => mutate(t, 'focus',
      'if (cachedFocusBox !== undefined) { return cachedFocusBox; }',
      'if (false) { return cachedFocusBox; }')],
    ['DesktopReasoningHeader shader 不命中标题缓存', (t) => mutate(t, 'reasoning',
      'if (this.titleShaderStyle !== undefined && this.titleShaderKey === key) {',
      'if (false && this.titleShaderKey === key) {')],
    ['DesktopReasoningHeader shader 缓存键忽略 step', (t) => mutate(t, 'reasoning',
      '(this.running ? \'1\' : \'0\') + \'|\' + this.step + \'|\' + this.titleWidth',
      '(this.running ? \'1\' : \'0\') + \'|\' + 0 + \'|\' + this.titleWidth')],
    ['DesktopReasoningHeader 描述缓存忽略 running', (t) => mutate(t, 'reasoning',
      'if (this.descriptionValid && this.descriptionRunning === this.running) { return this.descriptionText; }',
      'if (this.descriptionValid) { return this.descriptionText; }')],
    ['DesktopTerminalPane 行比较漏字段', (t) => mutate(t, 'terminal',
      'before.dim !== after.dim || before.glyph !== after.glyph || before.underlineStyle !== after.underlineStyle ||',
      'false || before.glyph !== after.glyph || before.underlineStyle !== after.underlineStyle ||')],
    ['DesktopTerminalPane 行比较漏长度', (t) => mutate(t, 'terminal',
      'if (previous === undefined || previous.length !== cells.length) { return false; }',
      'if (previous === undefined) { return false; }')],
    ['DesktopWorkspace 侧栏同值短路失效', (t) => mutate(t, 'workspace',
      'if (this.sidebarUserWidth === width && this.sidebarWidth === width && this.sidebarTrackWidth === width) { return; }',
      'if (false) { return; }')],
    ['DesktopWorkspace dock split 无同值守卫', (t) => mutate(t, 'workspace',
      'if (next !== this.dockDragFraction) { this.dockDragFraction = next; }',
      'this.dockDragFraction = next;')]
  ];
  let failures = 0;
  for (const [name, run] of mutants) {
    let mutated;
    try {
      mutated = run(texts);
    } catch (error) {
      console.error(`self-test 变异体【${name}】构造失败：${error.message}`);
      failures++;
      continue;
    }
    const problems = judge(mutated);
    if (problems.length === 0) {
      console.error(`self-test 变异体【${name}】未被判红`);
      failures++;
    }
  }
  if (failures > 0) {
    console.error(`self-test 失败：${failures}/${mutants.length}`);
    process.exit(1);
  }
  console.log(`check-streaming-performance-2 self-test OK（${mutants.length} 个变异体全部判红）`);
}

const texts = load();
if (process.argv.includes('--self-test')) {
  selfTest(texts);
} else {
  const problems = judge(texts);
  if (problems.length > 0) {
    for (const problem of problems) { console.error('✗ ' + problem); }
    process.exit(1);
  }
  console.log('check-streaming-performance-2 OK：流式/会话性能 follow-up 缓存命中、增量扫描与同值短路均未回退。');
}