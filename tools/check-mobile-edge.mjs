#!/usr/bin/env node
/**
 * 手机消息页沉浸光感与边缘渐隐门禁。
 * 顶部消息 List 保持 clip(false) + cachedCount(4, true) + contentStartOffset(0)，不挂对称 fadingEdge 或手工顶部遮罩，
 * 让上滑消息直达状态栏并由 HDS 标题栏 IMMERSIVE_GRADIENT_BLUR 原生处理；
 * 底部使用原生 linearGradientBlur(GradientDirection.Bottom) + 不拦截触摸的页面底色渐隐，长度随浮动输入区几何动态计算。
 * 附件横滑 ConversationAttachmentStrip 保留既有 18vp fadingEdge。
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

const ATTACHMENT_FADE = '.fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(18) })';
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

/** 行为校验底部渐隐长度：必须贴合浮动输入区上沿，覆盖收起/展开、附件有无、键盘与安全区且不低于 28vp。 */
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
  const titleStyle = block(source, '  private immersiveTitleBarStyle(): TitleBarStyleOptions {', '\n  }');
  const composer = block(source, '  ConversationComposer() {', '\n  }');
  const surface = block(source, '  ConversationBarSurface() {', '\n  }');
  if (!view || !destination || !titleStyle || !composer || !surface) {
    problems.push('缺少 ConversationView / ConversationDestination / immersiveTitleBarStyle / ConversationComposer / ConversationBarSurface');
    return problems;
  }

  // 1. 消息 List 本体、LazyForEach、尾部输入浮层占位与顶部贯通属性。
  const listHeader = '          List({ space: 14, scroller: this.detailScroller, initialIndex: this.conversationRowSource.totalCount() }) {';
  const listStart = view.indexOf(listHeader);
  const listEnd = view.indexOf('\n        }\n      }\n      .width(LayoutPolicy.matchParent)', listStart);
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

  const builderClose = list.indexOf('\n          }\n');
  const attrs = builderClose >= 0 ? list.slice(builderClose + '\n          }\n'.length) : '';
  for (const [needle, label] of [
    ['.width(LayoutPolicy.matchParent)', '宽度 LayoutPolicy.matchParent'],
    ['.height(LayoutPolicy.matchParent)', '高度 LayoutPolicy.matchParent'],
    ['.padding({ left: 16, right: 16 })', '左右 16vp 内边距'],
    ['.contentStartOffset(0)', '顶部 0vp 偏移（由 HDS enableComponentSafeArea 避让并让 1vp 即触发模糊）'],
    ['.cachedCount(4, true)', 'cachedCount(4, true)'],
    ['.clip(false)', 'clip(false) 开放顶部贯通'],
    ['.maintainVisibleContentPosition(true)', 'maintainVisibleContentPosition(true)'],
    ['.scrollBar(BarState.Auto)', 'scrollBar(BarState.Auto)'],
    ['.ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])', '仅底部忽略系统安全区']
  ]) {
    require(attrs.includes(needle), '消息 List 必须保留 ' + label);
  }

  // 2. 消息 List 不使用对称 fadingEdge（否则会提前把顶部 100~274vp 消息淡出，破坏 HDS 顶部模糊），改用仅底部的 linearGradientBlur + 底色渐隐。
  require(!view.includes('.fadingEdge('), 'ConversationView 不得使用对称 fadingEdge（会裁掉顶部进入状态栏模糊区的消息）');
  require(view.includes('.linearGradientBlur(26, {')
    && view.includes('direction: GradientDirection.Bottom')
    && view.includes('this.conversationBottomFadeStart()'),
    '消息列表容器必须使用仅底部的原生 linearGradientBlur 并按 conversationBottomFadeStart() 动态贴合输入区');
  require(view.includes('.height(this.conversationFadeLength() + 18)')
    && view.includes('.blendMode(BlendMode.DST_IN)')
    && view.includes('.blendMode(BlendMode.SRC_OVER, BlendApplyType.OFFSCREEN)'),
    '消息列表底部必须叠加不拦截触摸的页面底色渐隐层');
  require(!view.includes('.height(80)'), '不得保留旧版 80vp 写死顶部遮罩');

  const attachmentStrip = block(source, '  ConversationAttachmentStrip() {', '\n  }');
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
  require(source.includes('private conversationFadeLength(): number {')
    && source.includes('private conversationBottomFadeStart(): number {'),
    '必须提供 conversationFadeLength() 与 conversationBottomFadeStart() 统一计算底部渐隐几何');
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
    '输入栏必须使用 conversationCardHeight() 动态高度与 8 + conversationBottomInset() 底部避让');
  require(composer.includes('y: COMPOSER_SHADOW_TOP_ROOM + this.goalStripHeight() + 6 +')
    && composer.includes('(this.expandedComposer() ? this.conversationAttachmentStripExtra() : 0)'),
    '原生输入框位置必须同步避让展开时的附件条动态高度');
  const geometryProblems = verifyFadeGeometry(source);
  for (const problem of geometryProblems) problems.push(problem);

  // 4. 触摸穿透、滚动贴底与 HDS 沉浸标题栏（avoidLayoutSafeArea + enableComponentSafeArea + expandSafeArea）。
  require((view.match(/\.hitTestBehavior\(HitTestMode\.Transparent\)/g) || []).length === 1
    && (view.match(/\.hitTestBehavior\(HitTestMode\.None\)/g) || []).length === 1,
    '必须保留底部渐隐层 HitTestMode.None 与输入浮层 HitTestMode.Transparent 的滚动穿透');
  require(composer.includes('this.ConversationBarSurface()')
    && composer.includes("TextInput({ text: this.editorText(this.editorRevision), placeholder: '给 DSH 发消息…' })")
    && composer.includes('this.editSessionInput(text);')
    && composer.includes('this.sendDraft()'),
    '输入浮层与草稿编辑/发送接线不得被改动');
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
  require(destination.includes('.bindToScrollable([this.detailScroller])')
    && destination.includes('.titleMode(HdsNavDestinationTitleMode.MINI)')
    && destination.includes('avoidLayoutSafeArea: true')
    && destination.includes('enableComponentSafeArea: true')
    && destination.includes('style: this.immersiveTitleBarStyle()')
    && destination.includes('.expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])')
    && titleStyle.includes('ScrollEffectType.IMMERSIVE_GRADIENT_BLUR')
    && titleStyle.includes('MaterialType.IMMERSIVE')
    && titleStyle.includes('thermoCtrl: true')
    && destination.includes('.systemTransition(NavigationSystemTransitionType.DEFAULT)')
    && !/\.custom(?:NavContent)?Transition\(/.test(destination + view)
    && !/\.translate\(\{ x:/.test(destination + view),
    '保留 HDS 沉浸标题栏安全区避让、状态栏贯通、沉浸渐变模糊与系统默认转场');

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
  const inStyle = (source, from, to) => replaceIn(source, '  private immersiveTitleBarStyle(): TitleBarStyleOptions {', '\n  }', from, to);
  const inStrip = (source, from, to) => replaceIn(source, '  ConversationAttachmentStrip() {', '\n  }', from, to);
  const inHelper = (expression) => replaceOnce(shell,
    'return Math.max(28, this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM);', expression);
  const arms = [
    ['列表加回对称 fadingEdge 裁切顶部模糊', () => inView(shell, '.scrollBar(BarState.Auto)', '.fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })\n          .scrollBar(BarState.Auto)')],
    ['去掉底部 linearGradientBlur', () => inView(shell, '.linearGradientBlur(26, {', '.linearGradientBlur(0, {')],
    ['去掉底部渐隐层 HitTestMode.None', () => inView(shell, '.hitTestBehavior(HitTestMode.None)', '.hitTestBehavior(HitTestMode.Default)')],
    ['尾部占位高度改小', () => inView(shell, '.height(this.detailComposerContentHeight() + 12)', '.height(this.detailComposerContentHeight())')],
    ['回退顶部写死 contentStartOffset(68)', () => inView(shell, '.contentStartOffset(0)', '.contentStartOffset(68)')],
    ['去掉 clip(false) 阻断内容穿入状态栏', () => inView(shell, '.clip(false)\n          .maintainVisibleContentPosition(true)', '.clip(true)\n          .maintainVisibleContentPosition(true)')],
    ['关闭可见位置保持', () => inView(shell, '.maintainVisibleContentPosition(true)', '.maintainVisibleContentPosition(false)')],
    ['去掉输入浮层滚动穿透', () => inView(shell, '    .hitTestBehavior(HitTestMode.Transparent)', '    .hitTestBehavior(HitTestMode.None)')],
    ['去掉区域变化贴底跟随', () => inView(shell,
      'if (this.detailAtBottom && !this.detailScrolling && Number(oldArea.height) > 0 && Number(oldArea.height) !== Number(newArea.height)) {',
      'if (false) {')],
    ['附图横滑 fadingEdge 被改动', () => inStrip(shell, ATTACHMENT_FADE, '.fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(16) })')],
    ['附图横滑 fadingEdge 被移除', () => inStrip(shell, '\n    ' + ATTACHMENT_FADE, '')],
    ['附图横滑高度被改动', () => inStrip(shell, '.height(90)', '.height(80)')],
    ['去掉标题栏 avoidLayoutSafeArea', () => inDest(shell, 'avoidLayoutSafeArea: true,', 'avoidLayoutSafeArea: false,')],
    ['去掉标题栏 enableComponentSafeArea', () => inDest(shell, 'enableComponentSafeArea: true,', 'enableComponentSafeArea: false,')],
    ['破坏标题栏沉浸渐变模糊', () => inStyle(shell, 'ScrollEffectType.IMMERSIVE_GRADIENT_BLUR', 'ScrollEffectType.NONE')],
    ['破坏系统默认转场', () => inDest(shell, 'NavigationSystemTransitionType.DEFAULT', 'NavigationSystemTransitionType.NONE')],
    ['丢失首帧尾部 initialIndex', () => inView(shell, 'initialIndex: this.conversationRowSource.totalCount()', 'initialIndex: 0')],
    ['渐隐长度写死 64vp', () => inHelper('return 64;')],
    ['渐隐忽略展开高度', () => inHelper(
      'return Math.max(28, 56 + this.goalStripHeight() + 8 + this.conversationBottomInset());')],
    ['渐隐忽略键盘弹出', () => inHelper(
      'return Math.max(28, (this.expandedComposer() ? 102 : 56) + this.goalStripHeight() + 8 + this.bottomInset);')],
    ['渐隐去掉 28vp 下限保护', () => inHelper(
      'return this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM;')]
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
    console.log('PASS 手机消息页沉浸光感与底部渐隐：顶部贯通状态栏并由 HDS IMMERSIVE_GRADIENT_BLUR 原生处理，底部按浮动输入区动态几何使用原生 linearGradientBlur + 底色渐隐');
    process.exit(0);
  }
  process.exit(selfTest(shell) === 0 ? 0 : 1);
}
