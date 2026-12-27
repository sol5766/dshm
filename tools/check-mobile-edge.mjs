#!/usr/bin/env node
/**
 * 手机消息页边缘渐隐门禁。
 * 只允许 ConversationView 的消息 List 与独立附件横滑 ConversationAttachmentStrip 使用系统 fadingEdge：
 * 消息 List 长度必须随浮动输入区几何（收起/展开、目标条、键盘避让、底部安全区、展开时附件条动态高度）
 * 动态计算并从现有 28vp 提高，使渐隐范围贴合浮动输入区上沿；附件横滑保留既有 18vp 渐隐。
 * 不改标题栏、输入浮层、滚动穿透、尾部占位、贴底与键盘避让，也不接受固定 28vp、用蒙层/手工渐变替代系统 API。
 * 支持 --self-test（内存变异体必须全部判红）与 --source=<path>（校验指定副本，默认当前源码）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function block(source, first, end) {
  const i = source.indexOf(first);
  const j = source.indexOf(end, i);
  return i >= 0 && j > i ? source.slice(i, j + end.length) : '';
}

const EXPECTED_FADE = "        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(this.conversationFadeLength()) })";
const ATTACHMENT_FADE = ".fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(18) })";
const FORBIDDEN_TOKENS = [
  '.mask(', '.maskShape(', '.linearGradientBlur(', '.radialGradient(', '.sweepGradient(',
  '.backdropBlur(', '.overlay(', '.foregroundFilter(', '.backgroundFilter(', '.blendMode(',
  '.opacity(', '.foregroundBlurStyle(', '.backgroundBlurStyle('
];
const FADE_METHODS = [
  ['private conversationBottomInset(): number {', 'conversationBottomInset'],
  ['private conversationAttachmentStripExtra(): number {', 'conversationAttachmentStripExtra'],
  ['private conversationCardHeight(): number {', 'conversationCardHeight'],
  ['private conversationBarHeight(): number {', 'conversationBarHeight'],
  ['private conversationFadeLength(): number {', 'conversationFadeLength']
];
const FADE_ROOM = 14;
const ATTACHMENT_STRIP_EXTRA = 92;

function extractMethodBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = source.indexOf('{', start + signature.length - 1);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return '';
}

function compileMethod(source, signature, name) {
  const body = extractMethodBody(source, signature);
  if (!body) return null;
  try {
    return new Function('COMPOSER_SHADOW_TOP_ROOM',
      'return function ' + name + '() {' + body + '\n};')(FADE_ROOM);
  } catch (error) {
    return null;
  }
}

function makeFadeState(source, options) {
  const fns = {};
  for (const [signature, name] of FADE_METHODS) {
    const fn = compileMethod(source, signature, name);
    if (!fn) return null;
    fns[name] = fn;
  }
  const opts = options === undefined ? {} : options;
  const attachments = opts.attachments === undefined ? 0 : opts.attachments;
  const attachmentList = [];
  for (let i = 0; i < attachments; i++) attachmentList.push(i);
  const state = {
    keyboardOpen: opts.keyboardOpen === true,
    sessionHasText: opts.hasText === true,
    bottomInset: opts.bottomInset === undefined ? 0 : opts.bottomInset,
    goal: opts.goal === true,
    snap: { attachments: attachmentList },
    expandedComposer() { return this.keyboardOpen || this.sessionHasText || this.snap.attachments.length > 0; },
    goalStripHeight() { return this.goal ? 44 : 0; },
    conversationBottomInset: fns.conversationBottomInset,
    conversationAttachmentStripExtra: fns.conversationAttachmentStripExtra,
    conversationCardHeight: fns.conversationCardHeight,
    conversationBarHeight: fns.conversationBarHeight,
    conversationFadeLength: fns.conversationFadeLength
  };
  if (opts.overrides !== undefined) Object.assign(state, opts.overrides);
  return state;
}

/** 行为校验渐隐长度：必须贴合浮动输入区上沿（会话栏高减阴影透明区），覆盖收起/展开、附件有无、键盘与安全区且不低于 28vp。 */
function verifyFadeGeometry(source) {
  const problems = [];
  const probe = makeFadeState(source);
  if (!probe) {
    problems.push('缺少可解析的 conversationBottomInset / conversationAttachmentStripExtra / conversationCardHeight / conversationBarHeight / conversationFadeLength');
    return problems;
  }
  const expandedStates = [
    { keyboardOpen: false, hasText: false, attachments: 0 },
    { keyboardOpen: false, hasText: true, attachments: 0 },
    { keyboardOpen: false, hasText: false, attachments: 2 },
    { keyboardOpen: false, hasText: true, attachments: 1 },
    { keyboardOpen: true, hasText: false, attachments: 0 },
    { keyboardOpen: true, hasText: false, attachments: 1 },
    { keyboardOpen: true, hasText: true, attachments: 1 }
  ];
  for (const expandedState of expandedStates) {
    for (const goal of [false, true]) {
      for (const bottomInset of [0, 18, 31, 48]) {
        const state = makeFadeState(source, {
          keyboardOpen: expandedState.keyboardOpen,
          hasText: expandedState.hasText,
          attachments: expandedState.attachments,
          goal,
          bottomInset
        });
        const expanded = expandedState.keyboardOpen || expandedState.hasText || expandedState.attachments > 0;
        const stripExtra = expanded && expandedState.attachments > 0 ? ATTACHMENT_STRIP_EXTRA : 0;
        const pillHeight = expanded ? 102 + stripExtra : 56;
        const goalHeight = goal ? 44 : 0;
        const safeInset = expandedState.keyboardOpen ? 0 : bottomInset;
        const expectedFade = pillHeight + goalHeight + 8 + safeInset;
        const expectedBar = expectedFade + FADE_ROOM;
        const actualCard = state.conversationCardHeight();
        const actualBar = state.conversationBarHeight();
        const actualFade = state.conversationFadeLength();
        const label = `键盘=${expandedState.keyboardOpen} 草稿=${expandedState.hasText} 附件=${expandedState.attachments} `
          + `目标=${goal} 安全区=${bottomInset}`;
        if (Math.abs(actualCard - pillHeight) > 0.001) {
          problems.push(`输入卡高度偏离既有几何（${label}）：期望 ${pillHeight}，实际 ${actualCard}`);
        }
        if (Math.abs(actualBar - expectedBar) > 0.001) {
          problems.push(`会话栏高度偏离既有几何（${label}）：期望 ${expectedBar}，实际 ${actualBar}`);
        }
        if (Math.abs(actualFade - expectedFade) > 0.001) {
          problems.push(`渐隐长度未贴合浮动输入区上沿（${label}）：期望 ${expectedFade}，实际 ${actualFade}`);
        }
        if (!(actualFade > 28)) {
          problems.push(`渐隐长度必须高于原 28vp（${label}）：实际 ${actualFade}`);
        }
      }
    }
  }
  for (const [barHeight, expectedFade] of [[10, 28], [42, 28], [43, 29], [120, 106], [216, 202]]) {
    const guard = makeFadeState(source, { overrides: { conversationBarHeight() { return barHeight; } } });
    if (!guard || Math.abs(guard.conversationFadeLength() - expectedFade) > 0.001) {
      problems.push(`渐隐长度缺少 28vp 下限保护：会话栏 ${barHeight} 时应为 ${expectedFade}`);
    }
  }
  return problems;
}

export function judge(source) {
  const problems = [];
  const require = (condition, message) => {
    if (!condition) problems.push(message);
  };

  const view = block(source, '  ConversationView() {', '\n  }');
  const destination = block(source, '  ConversationDestination(_name: string, _params: Object) {', '\n  }');
  const composer = block(source, '  ConversationComposer() {', '\n  }');
  const surface = block(source, '  ConversationBarSurface() {', '\n  }');
  if (!view || !destination || !composer || !surface) {
    problems.push('缺少 ConversationView / ConversationDestination / ConversationComposer / ConversationBarSurface');
    return problems;
  }

  // 1. 消息 List 本体、LazyForEach 与尾部输入浮层占位保持原样。
  const listHeader = '        List({ space: 14, scroller: this.detailScroller, initialIndex: this.conversationRowSource.totalCount() }) {';
  const listStart = view.indexOf(listHeader);
  const listEnd = view.indexOf('\n      }\n\n      // 背后有高对比正文时只压低亮度', listStart);
  if (listStart < 0 || listEnd < listStart) {
    problems.push('ConversationView 消息 List 结构被改写（必须保留 space:14、detailScroller 与 initialIndex 尾部定位）');
    return problems;
  }
  const list = view.slice(listStart, listEnd);
  require(/LazyForEach\(this\.conversationRowSource, \(row: ConversationRow\) => \{/.test(list)
    && list.includes('this.ConversationRowItem(row)')
    && list.includes('}, (row: ConversationRow) => row.key)'),
    '消息列表必须继续用 LazyForEach 按 row.key 渲染');
  require(/ListItem\(\) \{\s*Column\(\)\s*\.width\('100%'\)\s*\.height\(this\.detailComposerContentHeight\(\) \+ 12\)\s*\}/.test(list),
    '尾部输入浮层留白占位必须保留 detailComposerContentHeight() + 12');

  const builderClose = list.indexOf('\n        }\n');
  const attrs = builderClose >= 0 ? list.slice(builderClose + '\n        }\n'.length) : '';
  for (const [needle, label] of [
    [".width('100%')", '宽度 100%'],
    [".height('100%')", '高度 100%'],
    ['.padding({ left: 16, right: 16 })', '左右 16vp 内边距'],
    ['.contentStartOffset(68)', '顶部 68vp 内容偏移（避开 HDS 标题栏）'],
    ['.cachedCount(4)', 'cachedCount(4)'],
    ['.maintainVisibleContentPosition(true)', 'maintainVisibleContentPosition(true)'],
    ['.scrollBar(BarState.Auto)', 'scrollBar(BarState.Auto)']
  ]) {
    require(attrs.includes(needle), '消息 List 必须保留 ' + label);
  }

  // 2. 仅消息 List 属性链使用一条系统 fadingEdge，长度由浮动输入框几何动态计算。
  const fadeLines = attrs.split('\n').filter(line => line.trim().startsWith('.fadingEdge('));
  require(fadeLines.length === 1 && fadeLines[0] === EXPECTED_FADE,
    '消息 List 必须仅设置一条动态系统渐隐：' + EXPECTED_FADE.trim());
  const fadeAt = attrs.indexOf(EXPECTED_FADE);
  require(fadeAt > attrs.indexOf('.maintainVisibleContentPosition(true)')
    && fadeAt < attrs.indexOf('.scrollBar(BarState.Auto)'),
    'fadingEdge 必须位于 List 属性链的 maintainVisibleContentPosition 与 scrollBar 之间');
  require(!attrs.includes('LengthMetrics.vp(28)') && !attrs.includes('LengthMetrics.vp(0)'),
    '消息 List 不得回退为固定 28vp 或 0vp 渐隐');

  const attachmentStrip = block(source, '  ConversationAttachmentStrip() {', '\n  }');
  const viewFades = view.split('\n').filter(line => line.includes('.fadingEdge(')).map(line => line.trim());
  require(viewFades.length === 1 && viewFades[0] === EXPECTED_FADE.trim(),
    'ConversationView 只允许消息 List 使用一条动态 fadingEdge，不得在视图内追加其他渐隐');
  require(attachmentStrip.length > 0
    && attachmentStrip.includes(ATTACHMENT_FADE)
    && attachmentStrip.includes('.height(90)')
    && attachmentStrip.includes('.scrollable(ScrollDirection.Horizontal)')
    && attachmentStrip.includes('this.removeAttachment(att.receiptId)'),
    '附件横滑 ConversationAttachmentStrip 必须保留 90vp 高度、横向滚动与既有 18vp fadingEdge');
  require(!composer.includes('fadingEdge') && !surface.includes('fadingEdge') && !destination.includes('fadingEdge'),
    '输入浮层、输入栏表面与导航目标不得添加 fadingEdge');
  require(surface.includes('if (this.expandedComposer() && this.snap.attachments.length > 0) {')
    && surface.includes('this.ConversationAttachmentStrip()'),
    '附件条必须仅在展开且有附件时挂载到输入栏表面');

  // 3. 渐隐长度必须跟随会话栏几何：收起/展开、附件条动态高度、目标条、键盘避让与底部安全区。
  require(source.includes('private conversationFadeLength(): number {'),
    '必须提供 conversationFadeLength() 统一计算消息列表渐隐长度');
  require(source.includes('return this.keyboardOpen ? 0 : this.bottomInset;'),
    '键盘弹出时底部避让必须仍归零（保留 keyboardOpen 与安全区联动）');
  require(source.includes('private expandedComposer(): boolean {')
    && source.includes('return this.keyboardOpen || this.sessionHasText || this.snap.attachments.length > 0;'),
    '保留输入栏展开判定（键盘、草稿与附件）');
  require(source.includes('private goalStripHeight(): number {')
    && source.includes('return this.snap.goalText.length > 0 || this.snap.planActive ? 44 : 0;'),
    '保留目标条 44vp 高度判定');
  require(!surface.includes('.height(this.expandedComposer() ? 102 : 56)')
    && surface.includes('.height(this.conversationCardHeight())')
    && surface.includes('.padding({ left: 12, right: 12, top: COMPOSER_SHADOW_TOP_ROOM, bottom: 8 + this.conversationBottomInset() })'),
    '输入栏必须使用 conversationCardHeight() 动态高度与 8 + conversationBottomInset() 底部避让，渐隐长度才与输入框上沿精确相接');
  require(composer.includes('y: COMPOSER_SHADOW_TOP_ROOM + this.goalStripHeight() + 6 +')
    && composer.includes('(this.expandedComposer() ? this.conversationAttachmentStripExtra() : 0)'),
    '原生输入框位置必须同步避让展开时的附件条动态高度');
  const geometryProblems = verifyFadeGeometry(source);
  for (const problem of geometryProblems) problems.push(problem);

  // 4. 禁止手工渐变/蒙层替代系统 API；顶部原有 80vp 标题栏遮罩保持唯一。
  for (const token of FORBIDDEN_TOKENS) {
    require(!view.includes(token), 'ConversationView 禁止使用 ' + token + ' 手工渐隐或追加蒙层');
  }
  require((view.match(/\.linearGradient\(/g) || []).length === 1
    && /\.height\(80\)\s*\.linearGradient\(\{\s*angle: 180,\s*colors: \[/.test(view)
    && view.includes('.hitTestBehavior(HitTestMode.None)'),
    '顶部原有 80vp 标题栏渐变遮罩必须保留且不得新增第二处渐变');

  // 5. 输入浮层滚动穿透、不透明底色与外层结构不变；不追加尾部蒙层。
  require((view.match(/\.hitTestBehavior\(HitTestMode\.Transparent\)/g) || []).length === 1
    && (view.match(/\.hitTestBehavior\(HitTestMode\.None\)/g) || []).length === 1,
    '必须保留顶部遮罩 HitTestMode.None 与输入浮层 HitTestMode.Transparent 的滚动穿透');
  const compactView = view.replace(/^\s*\/\/[^\n]*|\/\*[\s\S]*?\*\//gm, '').replace(/\s+/g, '');
  require(compactView.endsWith(".hitTestBehavior(HitTestMode.Transparent)}.width('100%').height('100%').backgroundColor(this.nativeDark?'#101010':'#FFFFFF')}"),
    '输入浮层外层结构、滚动穿透与不透明底色不得改动或追加蒙层');
  require(composer.includes('this.ConversationBarSurface()')
    && composer.includes("TextInput({ text: this.editorText(this.editorRevision), placeholder: '给 DSH 发消息…' })")
    && composer.includes('this.editSessionInput(text);')
    && composer.includes('this.sendDraft()'),
    '输入浮层与草稿编辑/发送接线不得被渐隐改动');

  // 6. 贴底判定、键盘避让与顶部标题栏/系统转场保持既有实现。
  require(attrs.includes('.onAreaChange((oldArea: Area, newArea: Area) => {')
    && attrs.includes('if (this.detailAtBottom && !this.detailScrolling && Number(oldArea.height) > 0 && Number(oldArea.height) !== Number(newArea.height)) {')
    && attrs.includes('this.scrollConversationToBottom();'),
    '保留区域变化时仅手动滚动解除贴底的贴底跟随');
  require(attrs.includes('.onScrollStop(() => {')
    && attrs.includes('this.detailScrolling = false;')
    && attrs.includes('.onScrollStart(() => {')
    && attrs.includes('this.detailScrolling = true;')
    && attrs.includes('this.detailScrollFrame = undefined;')
    && attrs.includes('.onScrollIndex((_start: number, end: number, _center: number) => {')
    && attrs.includes('const atBottom: boolean = total <= 0 || end >= total;')
    && attrs.includes('this.detailHasNew = false;'),
    '保留滚动状态跟踪与末尾留白项贴底判定');
  require(source.includes('private conversationBottomInset(): number {')
    && source.includes('return this.keyboardOpen ? 0 : this.bottomInset;')
    && source.includes('private onComposerKeyboardChanged(): void {')
    && source.includes('this.rootKeyboardOpen = !this.detailOpen && this.keyboardOpen;'),
    '保留键盘避让（bottomInset 与键盘高度联动贴底）');
  require(destination.includes('.bindToScrollable([this.detailScroller])')
    && destination.includes('.titleMode(HdsNavDestinationTitleMode.MINI)')
    && destination.includes('ScrollEffectType.IMMERSIVE_GRADIENT_BLUR')
    && destination.includes('MaterialType.IMMERSIVE')
    && destination.includes('thermoCtrl: true')
    && destination.includes('.systemTransition(NavigationSystemTransitionType.DEFAULT)')
    && !/\.custom(?:NavContent)?Transition\(/.test(destination + view)
    && !/\.translate\(\{ x:/.test(destination + view),
    '保留 HDS 沉浸标题栏绑定、沉浸渐变模糊与系统默认转场');

  return problems;
}

function replaceOnce(source, from, to) {
  if (!source.includes(from)) return source;
  return source.replace(from, to);
}

function selfTest(shell) {
  console.log('--self-test：变异体必须判红 --');
  let failures = 0;
  const replaceIn = (source, first, end, from, to) => {
    const i = source.indexOf(first);
    const j = source.indexOf(end, i);
    if (i < 0 || j < i) return source;
    const region = source.slice(i, j + end.length);
    if (!region.includes(from)) return source;
    return source.slice(0, i) + region.replace(from, to) + source.slice(j + end.length);
  };
  const inView = (source, from, to) => replaceIn(source, '  ConversationView() {', '\n  }', from, to);
  const inDest = (source, from, to) => replaceIn(source, '  ConversationDestination(_name: string, _params: Object) {', '\n  }', from, to);
  const inStrip = (source, from, to) => replaceIn(source, '  ConversationAttachmentStrip() {', '\n  }', from, to);
  const inHelper = (expression) => replaceOnce(shell,
    'return Math.max(28, this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM);', expression);
  const arms = [
    ['缺少消息 List fadingEdge', () => inView(shell, EXPECTED_FADE + '\n', '')],
    ['fadingEdge 被关闭', () => inView(shell, EXPECTED_FADE, EXPECTED_FADE.replace('fadingEdge(true', 'fadingEdge(false'))],
    ['省略 fadingEdgeLength', () => inView(shell, EXPECTED_FADE, '        .fadingEdge(true)')],
    ['渐隐回退为固定 28vp', () => inView(shell, EXPECTED_FADE,
      '        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })')],
    ['渐隐挪到输入浮层外层', () => inView(
      inView(shell, EXPECTED_FADE + '\n', ''),
      '    .hitTestBehavior(HitTestMode.Transparent)',
      '    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(this.conversationFadeLength()) })\n    .hitTestBehavior(HitTestMode.Transparent)')],
    ['手工底部渐变蒙层代替系统 API', () => inView(
      inView(shell, EXPECTED_FADE + '\n', ''),
      '      // 底部输入浮层：覆盖在列表上方',
      '      Column().height(28).linearGradient({ angle: 180, colors: [[Color.Transparent, 0], [Color.White, 1]] })\n      // 底部输入浮层：覆盖在列表上方')],
    ['尾部占位高度改小', () => inView(shell, '.height(this.detailComposerContentHeight() + 12)', '.height(this.detailComposerContentHeight())')],
    ['顶部内容偏移被清零', () => inView(shell, '.contentStartOffset(68)', '.contentStartOffset(0)')],
    ['关闭可见位置保持', () => inView(shell, '.maintainVisibleContentPosition(true)', '.maintainVisibleContentPosition(false)')],
    ['去掉输入浮层滚动穿透', () => inView(shell, '    .hitTestBehavior(HitTestMode.Transparent)', '    .hitTestBehavior(HitTestMode.None)')],
    ['去掉顶部遮罩 HitTestMode.None', () => inView(shell, '        .hitTestBehavior(HitTestMode.None)', '        .hitTestBehavior(HitTestMode.Default)')],
    ['去掉区域变化贴底跟随', () => inView(shell,
      'if (this.detailAtBottom && !this.detailScrolling && Number(oldArea.height) > 0 && Number(oldArea.height) !== Number(newArea.height)) {',
      'if (false) {')],
    ['附图横滑 fadingEdge 被改动', () => inStrip(shell, ATTACHMENT_FADE, '.fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(16) })')],
    ['附图横滑 fadingEdge 被移除', () => inStrip(shell, '\n    ' + ATTACHMENT_FADE, '')],
    ['附图横滑高度被改动', () => inStrip(shell, '.height(90)', '.height(80)')],
    ['破坏标题栏沉浸渐变模糊', () => inDest(shell, 'ScrollEffectType.IMMERSIVE_GRADIENT_BLUR', 'ScrollEffectType.NONE')],
    ['破坏系统默认转场', () => inDest(shell, 'NavigationSystemTransitionType.DEFAULT', 'NavigationSystemTransitionType.NONE')],
    ['丢失首帧尾部 initialIndex', () => inView(shell, 'initialIndex: this.conversationRowSource.totalCount()', 'initialIndex: 0')],
    ['缺少 conversationFadeLength 方法', () => replaceOnce(shell,
      '  private conversationFadeLength(): number {', '  private conversationFadeLengthRemoved(): number {')],
    ['渐隐长度写死 64vp', () => inHelper('return 64;')],
    ['渐隐忽略展开高度', () => inHelper(
      'return Math.max(28, 56 + this.goalStripHeight() + 8 + this.conversationBottomInset());')],
    ['渐隐忽略目标条', () => inHelper(
      'return Math.max(28, (this.expandedComposer() ? 102 : 56) + 8 + this.conversationBottomInset());')],
    ['渐隐忽略键盘弹出', () => inHelper(
      'return Math.max(28, (this.expandedComposer() ? 102 : 56) + this.goalStripHeight() + 8 + this.bottomInset);')],
    ['渐隐忽略底部安全区', () => inHelper(
      'return Math.max(28, (this.expandedComposer() ? 102 : 56) + this.goalStripHeight() + 8);')],
    ['渐隐多扣阴影透明区', () => inHelper('return Math.max(28, this.conversationBarHeight());')],
    ['渐隐去掉 28vp 下限保护', () => inHelper(
      'return this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM;')],
    ['会话栏高度忽略安全区', () => replaceOnce(shell,
      'return this.conversationCardHeight() + this.goalStripHeight() + COMPOSER_SHADOW_TOP_ROOM + 8 + this.conversationBottomInset();',
      'return this.conversationCardHeight() + this.goalStripHeight() + COMPOSER_SHADOW_TOP_ROOM + 8;')],
    ['键盘避让未把底部安全区归零', () => replaceOnce(shell,
      'return this.keyboardOpen ? 0 : this.bottomInset;', 'return this.bottomInset;')],
    ['输入栏底部安全区避让被移除', () => replaceOnce(shell,
      '.padding({ left: 12, right: 12, top: COMPOSER_SHADOW_TOP_ROOM, bottom: 8 + this.conversationBottomInset() })',
      '.padding({ left: 12, right: 12, top: COMPOSER_SHADOW_TOP_ROOM, bottom: 8 })')],
    ['输入卡展开高度偏离 102vp', () => replaceOnce(shell,
      'return this.expandedComposer() ? 102 + this.conversationAttachmentStripExtra() : 56;',
      'return this.expandedComposer() ? 96 + this.conversationAttachmentStripExtra() : 56;')],
    ['有附件时未计入附件条高度', () => replaceOnce(shell,
      'return this.snap.attachments.length > 0 ? 92 : 0;', 'return 0;')],
    ['无附件时仍叠加附件条高度', () => replaceOnce(shell,
      'return this.snap.attachments.length > 0 ? 92 : 0;', 'return 92;')],
    ['附件条额外高度偏离 92vp', () => replaceOnce(shell,
      'return this.snap.attachments.length > 0 ? 92 : 0;', 'return this.snap.attachments.length > 0 ? 90 : 0;')],
    ['输入卡高度忽略附件条增量', () => replaceOnce(shell,
      'return this.expandedComposer() ? 102 + this.conversationAttachmentStripExtra() : 56;',
      'return this.expandedComposer() ? 102 : 56;')],
    ['附件条挂载条件被放宽到收起态', () => replaceOnce(shell,
      'if (this.expandedComposer() && this.snap.attachments.length > 0) {',
      'if (this.snap.attachments.length > 0) {')],
    ['输入框未避让附件条高度', () => replaceOnce(shell,
      '(this.expandedComposer() ? this.conversationAttachmentStripExtra() : 0)', '0')],
    ['输入栏退回固定展开高度', () => replaceOnce(shell,
      '.height(this.conversationCardHeight())', '.height(this.expandedComposer() ? 102 : 56)')]
  ];
  for (const [name, mutate] of arms) {
    const mutated = mutate();
    if (mutated === shell) {
      failures++;
      console.error(`  ✗ ${name}：变异未生效（锚点漂了）`);
      continue;
    }
    const found = judge(mutated);
    if (found.length === 0) {
      failures++;
      console.error(`  ✗ ${name}：判据没判红`);
    } else {
      console.log(`  ✓ ${name} ⇒ 判红（${found[0]}）`);
    }
  }
  console.log(failures === 0 ? '✅ 自检通过' : `❌ 自检失败（${failures}）`);
  return failures;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const sourceArg = process.argv.find(arg => arg.startsWith('--source='));
  const shell = sourceArg
    ? readFileSync(resolve(sourceArg.slice('--source='.length)), 'utf8')
    : read('phone/src/main/ets/mobile/MobileShell.ets');
  const problems = judge(shell);
  const selfTestFlag = process.argv.includes('--self-test');

  if (problems.length > 0) {
    console.error(`❌ 手机消息页边缘渐隐门禁未通过（${problems.length} 处）：`);
    for (const problem of problems) console.error('   - ' + problem);
    process.exit(1);
  }
  if (!selfTestFlag) {
    console.log('PASS 手机消息页渐隐：仅 ConversationView 消息 List 使用系统 fadingEdge，长度随浮动输入区几何动态计算（收起/展开、目标条、键盘、安全区，高于 28vp），标题栏/输入浮层/滚动穿透/尾部占位/贴底/键盘避让保持不变');
    process.exit(0);
  }
  process.exit(selfTest(shell) === 0 ? 0 : 1);
}