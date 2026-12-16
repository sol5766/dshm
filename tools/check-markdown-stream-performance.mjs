// 流式 Markdown 性能回归门禁（r5 任务 13）。
//
// 直接提取生产 `MarkdownRenderer.ets` 的方法在 node:vm 里执行：
//   - 无活动选区时不得每个 chunk 重复调用 clearTextSelection；
//   - 块树事实扫描按不可变块对象与顶层数组引用缓存，冻结前缀块不重复下钻；
//   - 纯文本块分类与 blockKey 派生键命中缓存；
//   - 空 @State/空集合在每 chunk 路径上不再重复写入。
// 运行：node tools/check-markdown-stream-performance.mjs [--self-test]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../entry/src/main/ets/view/MarkdownRenderer.ets', import.meta.url), 'utf8')
  .replaceAll('\r', '');

function sliceMethod(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, 'missing method ' + prefix);
  const end = text.indexOf('\n  }', start);
  assert.ok(end > start, 'unterminated method ' + prefix);
  return text.slice(start, end + 4);
}

function checkSource(text) {
  assert.ok(!/private hasBlock\(/.test(text), '递归 hasBlock 扫描仍在源码中');
  const refresh = sliceMethod(text, 'private refreshQuoteSelection(');
  assert.ok(!refresh.includes('this.hasBlock('), 'refreshQuoteSelection 仍在递归扫描全块');
  assert.ok(/if \(this\.quoteSelectionActive\) \{[\s\S]*?clearTextSelection\(\)/.test(refresh),
    'refreshQuoteSelection 未按活动选区守卫 clearTextSelection');
  assert.ok(/if \(this\.mentionSelections\.size > 0\)/.test(refresh),
    'refreshQuoteSelection 未守卫空 mentionSelections 清理');
  assert.ok(/if \(this\.selectedMentionRows\.length > 0\) \{ this\.selectedMentionRows = \[\]; \}/.test(refresh),
    'refreshQuoteSelection 未守卫空 selectedMentionRows 写入');
  assert.ok(/if \(this\.crossBlockSelection !== crossBlock\) \{ this\.crossBlockSelection = crossBlock; \}/.test(refresh),
    'refreshQuoteSelection 未对 crossBlockSelection 做相等守卫');
  assert.ok(refresh.includes('this.scanBlockFacts()'), 'refreshQuoteSelection 未走块事实缓存');
  const copy = sliceMethod(text, 'private copyWithoutMentionGlyphs(');
  assert.ok(copy.includes('this.scanBlockFacts().images') && !copy.includes('hasBlock('),
    'copyWithoutMentionGlyphs 未复用块事实缓存');
  assert.ok(text.includes('this.quoteSelectionActive = parts.length > 0;'),
    'SelectionContainer onTextSelectionChange 未同步 quoteSelectionActive');
  const clears = (text.match(/this\.quoteSelectionActive = false;/g) ?? []).length;
  assert.ok(clears >= 3, '引用菜单/跨块引用清除选区后未复位 quoteSelectionActive');
  assert.ok(/private cancelMentionMenu\(\): void \{[\s\S]*?if \(this\.mentionMenu !== undefined\) \{ this\.mentionMenu = undefined; \}/.test(text),
    'cancelMentionMenu 无条件写入 @State mentionMenu');
  assert.ok(/private clearInlineImageGeometry\(\): void \{[\s\S]*?if \(this\.inlineDragAreas !== undefined\) \{ this\.inlineDragAreas = undefined; \}/.test(text),
    'clearInlineImageGeometry 无条件写入 @State inlineDragAreas');
  assert.ok(/private releaseFormulas\(\): void \{[\s\S]*?if \(formulas === undefined\) \{ return; \}/.test(text),
    'releaseFormulas 无条件写入 @State formulas');
}

const METHODS = [
  'private refreshQuoteSelection(',
  'private scanBlockFacts(',
  'private blockFacts(',
  'private blockHasImages(',
  'private hasMarkdownImages(',
  'private copyWithoutMentionGlyphs(',
  'private plainTextBlock(',
  'private blockKey(',
  'private blockPath(',
  'private blockStampVersion(',
  'private cancelMentionMenu(',
  'private clearInlineImageGeometry(',
  'private releaseFormulas('
];

const KIND = {
  HEADING: 'heading', PARAGRAPH: 'paragraph', LIST_ITEM: 'list', CODE: 'code', QUOTE: 'quote',
  TABLE: 'table', MATH: 'math', FOOTNOTES: 'footnotes', RULE: 'rule'
};

function compile(text) {
  const counters = { clearCalls: 0, constructs: 0, clearedTimers: [], copies: [] };
  const deviceInfo = { sdkApiVersion: 26 };
  const code = METHODS.map(prefix => sliceMethod(text, prefix)).join('\n');
  const Probe = runInNewContext(stripTypeScriptTypes('class Probe {\n' + code + '\n}\nProbe'), {
    deviceInfo,
    MdBlockKind: KIND,
    SelectionContainerController: class {
      constructor() { counters.constructs++; }
      clearTextSelection() { counters.clearCalls++; }
    },
    clearTimeout: id => counters.clearedTimers.push(id),
    copyText: value => { counters.copies.push(value); }
  });
  return { Probe, counters, deviceInfo };
}

function mdBlock(kind, extra = {}) {
  return Object.assign({ kind, level: 0, ordered: false, marker: '', lang: '', closed: true,
    spans: [], text: '' }, extra);
}

function para(text = 'x') {
  return mdBlock(KIND.PARAGRAPH, { text, spans: [{ text, href: '' }] });
}

function countingBlock(kind, extra, counts, getterKey) {
  const block = mdBlock(kind, extra);
  if (getterKey === 'spans' || extra.spans !== undefined) {
    const spans = extra.spans ?? [];
    Object.defineProperty(block, 'spans', {
      enumerable: true,
      get() { counts.spans++; return spans; }
    });
  }
  if (getterKey === 'children') {
    const children = extra.children;
    Object.defineProperty(block, 'children', {
      enumerable: true,
      get() { counts.children++; return children; }
    });
  }
  return block;
}

function baseProbe(Probe) {
  const p = new Probe();
  Object.assign(p, {
    mounted: true, blocks: [], quoteOwner: 'owner', selectionController: { clearTextSelection() {} },
    quoteSelectionActive: false, mentionSelections: new Map(), selectedMentionRows: [],
    blockFactsCache: new WeakMap(), blockFactsBlocks: undefined, blockFactsTop: undefined,
    plainTextBlockCache: new WeakMap(), blockKeyMemo: new WeakMap(), blockStamps: new Map(),
    previewLinkFocusScope: '', previewLinkGeneration: 0, streaming: true,
    formulaLoads: new Map(), formulaForeground: undefined, formulas: undefined,
    inlineGeometryGeneration: 0, inlineGeometryTimers: new Map(), inlineGeometrySpans: new Map(),
    inlineDragAreas: undefined,
    mentionMenu: undefined, mentionMenuSerial: 0, pendingMentionAction: undefined
  });
  return p;
}

function tracked(target, key, initial) {
  let value = initial;
  const counter = { writes: 0 };
  Object.defineProperty(target, key, {
    configurable: true,
    get() { return value; },
    set(next) { counter.writes++; value = next; }
  });
  return {
    counter,
    get value() { return value; },
    // 测试夹具直接写入底层值，不经过被测代码的赋值路径，避免污染写入计数。
    seed(next) { value = next; }
  };
}

function check(text) {
  checkSource(text);
  const { Probe, counters, deviceInfo } = compile(text);

  // 1. 选区清理只在存在活动选区时发生一次；状态写入有相等守卫。
  {
    const p = baseProbe(Probe);
    p.blocks = [para('a'), para('b')];
    let controllerClears = 0;
    p.selectionController = { clearTextSelection() { controllerClears++; } };
    const cross = tracked(p, 'crossBlockSelection', false);
    p.refreshQuoteSelection();
    assert.equal(cross.value, true, '多块文档应启用跨块选区');
    assert.equal(cross.counter.writes, 1, '首次进入跨块选区应写入一次');
    assert.equal(controllerClears, 0, '没有选区时不得调用 clearTextSelection');
    p.refreshQuoteSelection();
    assert.equal(controllerClears, 0, '无选区重复刷新仍不得清理');
    assert.equal(cross.counter.writes, 1, 'crossBlockSelection 相等时不得重复写入 @State');
    p.quoteSelectionActive = true;
    const mentions = new Map([['a', {}]]);
    const rows = ['先选中的一段'];
    p.mentionSelections = mentions;
    p.selectedMentionRows = rows;
    p.refreshQuoteSelection();
    assert.equal(controllerClears, 1, '存在活动选区时清一次 clearTextSelection');
    assert.equal(p.quoteSelectionActive, false, '清理后选区活动标记复位');
    assert.equal(mentions.size, 0, 'mentionSelections 应清空');
    assert.equal(p.selectedMentionRows.length, 0, 'selectedMentionRows 应清空');
    assert.notEqual(p.selectedMentionRows, rows, '清空时应换新数组');
    p.refreshQuoteSelection();
    p.refreshQuoteSelection();
    assert.equal(controllerClears, 1, '清空后后续 chunk 不得重复 clearTextSelection');
    const emptyRows = [];
    p.selectedMentionRows = emptyRows;
    p.refreshQuoteSelection();
    assert.equal(p.selectedMentionRows, emptyRows, '空 selectedMentionRows 不得重新分配数组');
    p.quoteOwner = '';
    p.refreshQuoteSelection();
    assert.equal(cross.value, false, '无 quoteOwner 应关闭跨块选区');
    const writes = cross.counter.writes;
    p.refreshQuoteSelection();
    assert.equal(cross.counter.writes, writes, '关闭态重复刷新不得写 @State');
  }

  // 2. 资格判定语义与旧实现一致（嵌套 TABLE / 未闭合 CODE / SDK / 外层块数）。
  {
    const table = mdBlock(KIND.TABLE, { table: { header: [], rows: [] } });
    const quoteWithTable = mdBlock(KIND.QUOTE, { children: [table] });
    const openCode = mdBlock(KIND.CODE, { closed: false });
    const quoteWithOpenCode = mdBlock(KIND.QUOTE, { children: [openCode] });
    const closedCode = mdBlock(KIND.CODE, { closed: true });

    let p = baseProbe(Probe);
    p.selectionController = undefined;
    p.blocks = [quoteWithTable];
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, true, '单块但含嵌套 TABLE 应启用跨块选区');
    assert.equal(counters.constructs, 1, '应创建 SelectionContainerController');

    p = baseProbe(Probe);
    p.blocks = [para('a')];
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, false, '单段落无 TABLE 不启用跨块选区');

    p = baseProbe(Probe);
    p.blocks = [quoteWithOpenCode, para('b')];
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, false, '嵌套未闭合 CODE 禁止跨块选区');

    p = baseProbe(Probe);
    p.blocks = [quoteWithTable, closedCode];
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, true, '已闭合 CODE 允许跨块选区');

    p = baseProbe(Probe);
    deviceInfo.sdkApiVersion = 25;
    p.blocks = [para('a'), para('b')];
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, false, 'API < 26 不启用跨块选区');
    deviceInfo.sdkApiVersion = 26;
  }

  // 3. 块事实缓存：顶层同引用短路、冻结块 WeakMap 命中、新数组只下钻新尾块。
  {
    const counts = { children: 0, spans: 0 };
    const table = countingBlock(KIND.TABLE, { table: { header: [], rows: [] } }, counts);
    const quoteRoot = countingBlock(KIND.QUOTE, { children: [table] }, counts, 'children');
    const p = baseProbe(Probe);
    p.blocks = [quoteRoot];

    const originalBlockFacts = Probe.prototype.blockFacts;
    let factsCalls = 0;
    p.blockFacts = function (block) {
      factsCalls++;
      return originalBlockFacts.call(this, block);
    };
    p.refreshQuoteSelection();
    assert.equal(p.crossBlockSelection, true, '嵌套 TABLE 事实');
    assert.equal(counts.children, 1, '首次扫描应下钻一次 children');
    const firstCalls = factsCalls;
    p.refreshQuoteSelection();
    assert.equal(factsCalls, firstCalls, '同一 blocks 引用必须命中顶层事实缓存');
    assert.equal(counts.children, 1, '顶层缓存命中不得再读 children');

    // 模拟下一 chunk：新 blocks 数组，冻结前缀块对象仍是同一个。
    const tailCounts = { children: 0, spans: 0 };
    const tail = countingBlock(KIND.PARAGRAPH, { spans: [{ text: 'tail', href: '' }] }, tailCounts);
    const nextBlocks = [quoteRoot, tail];
    p.blocks = nextBlocks;
    p.refreshQuoteSelection();
    assert.equal(counts.children, 1, '冻结前缀块的 children 不得重复下钻');
    assert.equal(tailCounts.spans, 1, '新尾块只扫描一次');
    const afterChunk = factsCalls;
    p.blocks = nextBlocks;
    p.refreshQuoteSelection();
    assert.equal(factsCalls, afterChunk, '新数组引用首次汇总后同引用再次命中');
  }

  // 4. 图片事实：表格单元格与嵌套 children 都计入；copyWithoutMentionGlyphs 复用缓存。
  {
    const imageSpan = { text: '', href: '', image: { destination: 'd', alt: 'a' } };
    const tableImage = mdBlock(KIND.TABLE, {
      table: { header: [{ spans: [] }], rows: [[{ spans: [imageSpan] }]] }
    });
    const nested = mdBlock(KIND.QUOTE, { children: [tableImage] });
    const p = baseProbe(Probe);
    p.blocks = [para('a'), nested];
    assert.equal(p.scanBlockFacts().images, true, '表格单元格图片应被图片事实捕获');
    assert.equal(baseProbe(Probe).scanBlockFacts().images, false, '普通块无图片');

    p.mentionSelections.set('k', { raw: ' ', plain: 'x', quote: 'x', decoration: true, image: false });
    let selectedCalls = 0;
    p.selectedWithoutMentionGlyphs = () => { selectedCalls++; return ''; };
    assert.equal(p.copyWithoutMentionGlyphs('x'), true, '含图片时 copyWithoutMentionGlyphs 直接放行');
    assert.equal(selectedCalls, 0, '含图片时不得进入 mention 纠正分支');

    const plain = baseProbe(Probe);
    plain.blocks = [para('a')];
    plain.mentionSelections.set('k', { raw: ' ', plain: 'x', quote: 'x', decoration: true, image: false });
    let plainCalls = 0;
    plain.selectedWithoutMentionGlyphs = () => { plainCalls++; return 'corrected'; };
    assert.equal(plain.copyWithoutMentionGlyphs('a'), false, '纠正后复制应返回 false');
    assert.equal(plainCalls, 1, '无图片时继续走 mention 纠正分支');
    assert.deepEqual(counters.copies, ['corrected'], '纠正后的文本应写回剪贴板');
  }

  // 5. plainTextBlock 分类缓存：同块只读一次 spans；scope 非空直接判否。
  {
    const counts = { spans: 0 };
    const plainBlock = countingBlock(KIND.PARAGRAPH, { spans: [{ text: 'hello', href: '' }] }, counts, 'spans');
    const codeSpanBlock = countingBlock(KIND.PARAGRAPH, { spans: [{ text: 'let', href: '', code: true }] },
      counts, 'spans');
    const p = baseProbe(Probe);
    assert.equal(p.plainTextBlock(plainBlock), true, '纯文本段落分类');
    assert.equal(p.plainTextBlock(plainBlock), true, '缓存命中仍为 true');
    assert.equal(counts.spans, 1, 'plainTextBlock 第二次调用不得重读 spans');
    assert.equal(p.plainTextBlock(codeSpanBlock), false, '行内 code 段落不走纯文本块');
    assert.equal(p.plainTextBlock(codeSpanBlock), false, '缓存命中仍为 false');
    assert.equal(counts.spans, 2, '行内 code 段落 spans 只读一次');
    p.previewLinkFocusScope = 'doc';
    assert.equal(p.plainTextBlock(plainBlock), false, '预览链接 scope 非空必须走富文本分支');
    assert.equal(p.plainTextBlock(mdBlock(KIND.LIST_ITEM)), false, '非标题段落类别不走纯文本块');
  }

  // 6. blockKey 派生键缓存与失效条件。
  {
    const p = baseProbe(Probe);
    let pathCalls = 0;
    p.blockPath = function (containerPath, index) {
      pathCalls++;
      return containerPath ? containerPath + '-' + index : String(index);
    };
    p.blockStamps.set('0', { version: 3 });
    const b = mdBlock(KIND.PARAGRAPH);
    const first = p.blockKey(b, 0, '');
    assert.equal(first, '0:paragraph:3', '基础块键格式');
    assert.equal(pathCalls, 1, '首次生成键需计算 path');
    assert.equal(p.blockKey(b, 0, ''), first, '重复调用键一致');
    assert.equal(pathCalls, 1, '键输入未变必须命中 blockKey 缓存');
    p.blockStamps.get('0').version = 4;
    assert.equal(p.blockKey(b, 0, ''), '0:paragraph:4', '块版本变化必须重算键');
    assert.equal(pathCalls, 2, '版本失效后重新计算 path');
    p.streaming = false;
    assert.equal(p.blockKey(b, 0, ''), 'f:0:paragraph:4', '定稿模式键前缀变化');
    p.streaming = true;
    p.previewLinkFocusScope = 'scope';
    p.previewLinkGeneration = 2;
    assert.equal(p.blockKey(b, 0, ''), '2:0:paragraph:4', '预览链接代际进入键');
    p.previewLinkGeneration = 3;
    assert.equal(p.blockKey(b, 0, ''), '3:0:paragraph:4', '预览代际变化必须重算键');
    const code = mdBlock(KIND.CODE, { lang: 'ts', closed: false });
    p.previewLinkFocusScope = '';
    assert.equal(p.blockKey(code, 1, ''), '1:code:0:ts:open', '未闭合代码块键');
    code.closed = true;
    assert.equal(p.blockKey(code, 1, ''), '1:code:0:ts:closed', '闭合状态变化必须重算键');
  }

  // 7. 空状态/空集合守卫：每 chunk 路径不重复写 @State 或清空定时器。
  {
    const p = baseProbe(Probe);
    const formulas = tracked(p, 'formulas', undefined);
    p.releaseFormulas();
    p.releaseFormulas();
    assert.equal(formulas.counter.writes, 0, 'formulas 为 undefined 时不得写 @State');
    const released = [];
    formulas.seed(new Map([['m', { picture: { release: () => { released.push(1); return Promise.resolve(); } } }]]));
    p.formulaLoads.set('pending', { source: 'x', display: false, size: 14, color: '#000', version: 1 });
    p.releaseFormulas();
    assert.equal(formulas.counter.writes, 1, '存在公式时释放并置 undefined');
    assert.equal(formulas.value, undefined, '公式清空');
    assert.equal(released.length, 1, '公式位图释放');
    assert.equal(p.formulaLoads.size, 0, '挂起公式请求清空');
    assert.equal(p.formulaForeground, undefined, '公式前景色复位');

    const drag = tracked(p, 'inlineDragAreas', undefined);
    p.clearInlineImageGeometry();
    p.clearInlineImageGeometry();
    assert.equal(drag.counter.writes, 0, 'inlineDragAreas 为 undefined 时不得写 @State');
    assert.equal(p.inlineGeometryGeneration, 2, '几何代际仍逐次递增以作废旧异步回调');
    assert.equal(counters.clearedTimers.length, 0, '空定时器表不得遍历');
    p.inlineGeometryTimers.set(1, 11);
    p.inlineGeometryTimers.set(2, 22);
    drag.seed(new Map([['a', []]]));
    p.clearInlineImageGeometry();
    assert.deepEqual(counters.clearedTimers, [11, 22], '几何定时器应被清理');
    assert.equal(p.inlineGeometryTimers.size, 0, '定时器表清空');
    assert.equal(drag.counter.writes, 1, '存在拖拽区域时写 undefined');
    assert.equal(drag.value, undefined);

    const menu = tracked(p, 'mentionMenu', undefined);
    p.pendingMentionAction = 'copy';
    p.cancelMentionMenu();
    p.cancelMentionMenu();
    assert.equal(menu.counter.writes, 0, 'mentionMenu 为 undefined 时不得写 @State');
    assert.equal(p.mentionMenuSerial, 2, 'mentionMenuSerial 逐次递增');
    assert.equal(p.pendingMentionAction, undefined, '挂起菜单动作清空');
    menu.seed({ serial: 1, key: 'k', owner: 'o', path: 'p', absolute: '', copyPath: '', offset: { x: 0, y: 0 } });
    p.cancelMentionMenu();
    assert.equal(menu.counter.writes, 1, '存在菜单时写 undefined 关闭');
    assert.equal(menu.value, undefined);
  }
}

check(source);
if (process.argv.includes('--self-test')) {
  const mutations = [
    ['this.quoteSelectionActive = parts.length > 0;', 'this.quoteSelectionActive = false;', /quoteSelectionActive/],
    [/if \(this\.quoteSelectionActive\) \{\n\s+this\.quoteSelectionActive = false;\n\s+this\.selectionController\?\.clearTextSelection\(\);\n\s+\}/,
      'this.quoteSelectionActive = false;\n    this.selectionController?.clearTextSelection();', /clearTextSelection/],
    ['if (this.selectedMentionRows.length > 0) { this.selectedMentionRows = []; }',
      'this.selectedMentionRows = [];', /selectedMentionRows/],
    ['if (this.crossBlockSelection !== crossBlock) { this.crossBlockSelection = crossBlock; }',
      'this.crossBlockSelection = crossBlock;', /crossBlockSelection/],
    ['if (cachedTop !== undefined && this.blockFactsBlocks === this.blocks) { return cachedTop; }',
      'if (cachedTop !== undefined && false) { return cachedTop; }', /顶层事实缓存/],
    ['const cached = this.blockFactsCache.get(block);\n    if (cached !== undefined) { return cached; }',
      'const cached = this.blockFactsCache.get(block);\n    if (cached !== undefined && false) { return cached; }',
      /冻结前缀块/],
    ['if (this.mentionSelections.size === 0 || this.scanBlockFacts().images) { return true; }',
      'if (this.mentionSelections.size === 0 || false) { return true; }', /图片|copyWithoutMentionGlyphs/],
    ['const cached = this.plainTextBlockCache.get(block);\n    if (cached !== undefined) { return cached; }',
      'const cached = this.plainTextBlockCache.get(block);\n    if (cached !== undefined && false) { return cached; }',
      /plainTextBlock/],
    ['if (cached !== undefined && cached.index === index', 'if (cached !== undefined && false && cached.index === index',
      /blockKey 缓存/],
    ['if (formulas === undefined) { return; }',
      'if (formulas === undefined) { this.formulas = undefined; return; }', /formulas/],
    ['if (this.inlineDragAreas !== undefined) { this.inlineDragAreas = undefined; }',
      'this.inlineDragAreas = undefined;', /inlineDragAreas/],
    ['if (this.mentionMenu !== undefined) { this.mentionMenu = undefined; }',
      'this.mentionMenu = undefined;', /mentionMenu/],
    ['if (this.mentionSelections.size > 0) { this.mentionSelections.clear(); }',
      'this.mentionSelections.clear();', /空 mentionSelections/]
  ];
  for (const [before, after, expected] of mutations) {
    const changed = typeof before === 'string' ? source.replace(before, after) : source.replace(before, after);
    assert.notEqual(changed, source, 'missing mutation anchor ' + before);
    assert.throws(() => check(changed), expected, 'mutation did not turn gate red: ' + before);
  }
  console.log('Rejected ' + mutations.length + ' markdown stream performance regressions');
}
console.log('Markdown stream performance checks passed.');