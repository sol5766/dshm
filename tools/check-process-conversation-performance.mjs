#!/usr/bin/env node
/**
 * 门禁：ProcessPane / ConversationPane hover 隔离与行计算缓存（2026-12-16 第 5 轮任务 20）。
 *
 * 背景：第 5 轮性能审计（`dist/acceptance/20261216-r5-perf-audit/report.md`）确认：
 *   1. `DesktopProcessPane` 所有步骤行共用一个 `hoveredRow` `@State`，任一行动 hover
 *      都驱动整组行的颜色更新函数重算；
 *   2. `stepProjected` 每行 4 次 `projectedNodeKeys.includes(...)`（O(K)），且
 *      `titleText` / `stepSummaryOrBlank` 每次更新重复 `patchTargetPath` / `toolSummaryOf`
 *      （各扫一遍原始参数字符串）与 `getStringSync`；
 *   3. `DesktopConversationPane` 根节点 `onMouse` 每次指针移动调用 `noteMessagePointer`
 *      无条件写 `hoverPointer` / `touchedActionRow` 两个 `@State`（同值也触发重算）。
 *
 * 钉什么（行为等价、低风险，无新依赖/线程/计时器）：
 *   A. ProcessPane 行 hover 状态下沉到 `DesktopProcessStepRow`（每行局部 `@State hovered`，
 *      写前判等）；父层不再有 `@State hoveredRow` / `setRowHover`，`GenericStep` 不直接挂
 *      `.onHover`，也不向子组件下发父层 hover 状态；Button key / onClick / 无障碍文本 /
 *      展开面板 / 行样式（24+delta 行高、6 间距、2×2 分隔点、无行尾箭头，改为 16+delta
 *      leading 槽内 14+delta 图标/chevron-down/chevron-up 叠放透明度切换 + 100ms ease）保持；
 *   B. `stepProjected` 按 `projectedNodeKeys` 数组身份缓存 `Set<string>`（逐行查询 O(1)）；
 *      行为探针：同数组第二次调用不再读数组元素，换数组引用必须重建并反映新键；
 *   C. 行派生文案（question/kind/title/summary/status）按行对象 + `questionPanels` 引用
 *      缓存进 `WeakMap`；`titleText` / `statusText` / `stepSummaryOrBlank` /
 *      `structuredQuestion` / `kind` 统一委托，`GenericStep` 不再直接调用
 *      `toolSummaryOf` / `patchTargetPath` / `getStringSync`；
 *   D. ConversationPane：`onHoverPointer`、`noteMessagePointer`、`hoverRow`、
 *      `controlHover`、`revealRowOnTouch` 与两处触屏 Tap 写 `touchedActionRow` 全部同值短路；
 *      行为探针：`noteMessagePointer` 重复 Mouse Move 不再写 `@State`，`hoverRow` /
 *      `controlHover` 同值不写；`transcriptRowKey` 不再 `JSON.stringify`，改为长度前缀拼接，
 *      保持键唯一且随引用标签变化；
 *   E. 既有锚点不回退：`summaryInk` 失败令牌、child hover 链 `HoverEffect.None`、
 *      GroupSteps 4vp 成员间距、ProcessPane 投影隐藏/命中/无障碍四连。
 *
 * 用法：
 *   node tools/check-process-conversation-performance.mjs
 *   node tools/check-process-conversation-performance.mjs --self-test
 *
 * 退出码：0 通过；1 判红；3 前置文件缺失或自检变异未判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROCESS = join(ROOT, 'entry/src/main/ets/desktop/DesktopProcessPane.ets');
const CONVERSATION = join(ROOT, 'entry/src/main/ets/desktop/DesktopConversationPane.ets');

function read(path) {
  return existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : '';
}

/** 取 anchor 之后第一个 `{` 开始的配平块（含两端大括号）。 */
function block(text, anchor) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = text.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

function methodBlock(text, signature) {
  if (!text.includes(signature)) { return ''; }
  return signature + block(text.slice(text.indexOf(signature)), signature).slice(1);
}

function loadFunction(source, signature, jsSignature) {
  const method = methodBlock(source, signature);
  if (!method) { throw new Error('missing method: ' + signature); }
  return new Function(method.replace(signature, jsSignature) + '\nreturn ' + jsSignature.match(/function (\w+)/)[1] + ';')();
}

function propertyProbe(initial) {
  const state = { ...initial };
  const writes = {};
  const probe = { writes };
  for (const key of Object.keys(initial)) {
    writes[key] = 0;
    Object.defineProperty(probe, key, {
      get() { return state[key]; },
      set(value) { writes[key] += 1; state[key] = value; }
    });
  }
  return probe;
}

function checkStepProjected(process, problems) {
  const method = methodBlock(process, 'private stepProjected(row: DesktopToolStep): boolean {');
  if (!method) {
    problems.push('✗ 找不到 stepProjected 方法');
    return;
  }
  if (method.includes('.includes(')) {
    problems.push('✗ stepProjected 仍在逐行调用 projectedNodeKeys.includes（O(K) 回退）');
  }
  if (!/new Set<string>\(\)/.test(method) || !/this\.projectedKeySource !== this\.projectedNodeKeys/.test(method) ||
    !/this\.projectedKeySet\.has\('9:tool-call' \+ row\.id\)/.test(method)) {
    problems.push('✗ stepProjected 未按 projectedNodeKeys 数组身份缓存 Set<string>');
  }
  if (!/private projectedKeySource: string\[\] \| undefined = undefined;/.test(process) ||
    !/private projectedKeySet: Set<string> = new Set<string>\(\);/.test(process)) {
    problems.push('✗ 缺少 projectedKeySource / projectedKeySet 缓存字段');
  }
  try {
    const load = () => {
      const js = method
        .replace('private stepProjected(row: DesktopToolStep): boolean {', 'function stepProjected(row) {')
        .replace(/const keys: Set<string> = new Set<string>\(\);/g, 'const keys = new Set();');
      return new Function(js + '\nreturn stepProjected;')();
    };
    const stepProjected = load();
    let reads = 0;
    const keys = new Proxy(['9:tool-callx', '7:commandy'], {
      get(target, prop) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) { reads += 1; }
        return target[prop];
      }
    });
    const probe = { projectedNodeKeys: keys, projectedKeySource: undefined, projectedKeySet: new Set() };
    if (stepProjected.call(probe, { id: 'x' }) !== true) { problems.push('✗ stepProjected 缓存命中失败：已投影行应返回 true'); }
    if (reads === 0) { problems.push('✗ stepProjected 首次调用未读取 projectedNodeKeys'); }
    const firstReads = reads;
    if (stepProjected.call(probe, { id: 'x' }) !== true || reads !== firstReads) {
      problems.push('✗ stepProjected 同数组第二次调用仍在扫描 projectedNodeKeys（缓存未命中）');
    }
    if (stepProjected.call(probe, { id: 'other' }) !== false) { problems.push('✗ stepProjected 非投影行应返回 false'); }
    probe.projectedNodeKeys = ['9:tool-callz'];
    if (stepProjected.call(probe, { id: 'x' }) !== false || stepProjected.call(probe, { id: 'z' }) !== true) {
      problems.push('✗ stepProjected 换 projectedNodeKeys 数组引用后未重建 Set');
    }
    probe.projectedNodeKeys = [];
    if (stepProjected.call(probe, { id: 'z' }) !== false) { problems.push('✗ stepProjected 空投影必须返回 false'); }
  } catch (err) {
    problems.push('✗ stepProjected 行为探针无法运行：' + err.message);
  }
}

function checkProcessHover(process, problems) {
  const child = block(process, 'struct DesktopProcessStepRow {');
  if (!child) {
    problems.push('✗ 缺少独立行组件 DesktopProcessStepRow（行 hover 未下沉）');
    return;
  }
  if (/@State private hoveredRow: string = '';/.test(process)) {
    problems.push('✗ ProcessPane 父层仍保留共享 @State hoveredRow（hover 仍驱动全组行重算）');
  }
  if (/setRowHover\(/.test(process)) {
    problems.push('✗ ProcessPane 仍残留父层 setRowHover 全行 hover 切换');
  }
  if (!/@State private hovered: boolean = false;/.test(child)) {
    problems.push('✗ DesktopProcessStepRow 缺少行局部 @State hovered');
  }
  if (!child.includes('.onHover((active: boolean): void => { if (this.hovered !== active) { this.hovered = active; } })')) {
    problems.push('✗ DesktopProcessStepRow hover 写入未做同值短路');
  }
  if (!child.includes('.hoverEffect(HoverEffect.None)')) {
    problems.push('✗ DesktopProcessStepRow hover 链缺少 hoverEffect(HoverEffect.None)');
  }
  for (const needle of [
    'Row({ space: 6 })',
    '.fontSize(desktopSecondaryFontSize(this.bodySize)).lineHeight(24 + desktopContentFontDelta(this.bodySize))',
    'Circle().width(2).height(2).fill($r(\'app.color.desktop_surface_label_caption\'))',
    'Image(this.icon).width(14 + desktopContentFontDelta(this.bodySize))',
    'Image($r(\'app.media.dsh_queue_chevron_down_outline\')).width(14 + desktopContentFontDelta(this.bodySize))',
    'Image($r(\'app.media.dsh_queue_chevron_up_outline\')).width(14 + desktopContentFontDelta(this.bodySize))',
    '.opacity(this.leadingIconOpacity())',
    '.opacity(this.chevronDownOpacity())',
    '.opacity(this.chevronUpOpacity())',
    '.animation({ duration: this.leadingTransition(), curve: Curve.Ease })',
    'Text(this.questionTitle ? $r(\'app.string.desktop_question_tool_title\') : this.title)',
    'this.summaryInk()',
    'this.rowInk()'
  ]) {
    if (!child.includes(needle)) { problems.push('✗ DesktopProcessStepRow 行样式契约回退：' + needle); }
  }
  if (child.includes('.rotate(') || child.includes('chevron_right') || child.includes('inspected ? 90')) {
    problems.push('✗ DesktopProcessStepRow 仍保留行尾箭头（上游已改为 leading 展开箭头）');
  }
  if (!/@Prop expandable: boolean = false;/.test(child)) {
    problems.push('✗ DesktopProcessStepRow 缺少 expandable（禁用态/无可展开行不得显示箭头）');
  }
  for (const [signature, expected] of [
    ['private leadingIconOpacity(): number {', 'return !this.expandable || (!this.inspected && !this.hovered) ? 1 : 0;'],
    ['private chevronDownOpacity(): number {', 'return this.expandable && !this.inspected && this.hovered ? 1 : 0;'],
    ['private chevronUpOpacity(): number {', 'return this.expandable && this.inspected ? 1 : 0;'],
    ['private leadingTransition(): number {', 'return motionDuration(100, this.getUIContext().getHostContext());']
  ]) {
    const opacity = methodBlock(child, signature);
    if (!opacity || !opacity.includes(expected)) {
      problems.push('✗ DesktopProcessStepRow leading 展开/禁用态透明度契约回退：' + signature);
    }
  }
  if (!child.includes('if (this.summaryInterrupted) { return $r(\'app.color.desktop_state_warn_label\'); }') ||
    !child.includes('.fontColor(this.summaryInk())')) {
    problems.push('✗ DesktopProcessStepRow 失败/中止摘要色语义回退');
  }
  const step = block(process, 'private GenericStep(row: DesktopToolStep) {');
  if (!step) {
    problems.push('✗ 找不到 GenericStep builder');
    return;
  }
  if (!step.includes('DesktopProcessStepRow({')) {
    problems.push('✗ GenericStep 未挂载行局部组件 DesktopProcessStepRow');
  }
  if (!step.includes('expandable: this.stepExpandable(row)')) {
    problems.push('✗ GenericStep 未向行组件传入 stepExpandable（展开/禁用态箭头判定回退）');
  }
  if (/DesktopProcessStepRow\(\{[\s\S]{0,400}?hovered\s*:/.test(step)) {
    problems.push('✗ GenericStep 向子行下发 hovered（父层仍驱动全行 hover 依赖）');
  }
  if (step.includes('.onHover(')) {
    problems.push('✗ GenericStep / Button 仍直接挂 onHover（应由行组件局部状态承担）');
  }
  for (const needle of [
    "key('desktopProcessStep-' + row.id)",
    '.accessibilityText(this.titleText(row) + (this.structuredQuestion(row) ? \'\' : \' \' + this.statusText(row)))',
    '.accessibilityDescription(this.inspected === row.id ?',
    '.onClick((): void => {',
    'this.QuestionPanelAction(row.id)',
    'this.QueuedQuestionAnswers(',
    'this.UnansweredQuestions(',
    'this.FileReview(row)',
    'this.Details(row)'
  ]) {
    if (!step.includes(needle)) { problems.push('✗ GenericStep 既有交互/无障碍/展开面板契约回退：' + needle); }
  }
  if (!step.includes("if (this.stepProjected(row)) { return; }")) {
    problems.push('✗ GenericStep 点击未保留 stepProjected 守卫');
  }
}

function checkDerivedCache(process, problems) {
  if (!/private stepPresentations: WeakMap<DesktopToolStep, DesktopProcessStepPresentation> =/.test(process) ||
    !/new WeakMap<DesktopToolStep, DesktopProcessStepPresentation>\(\);/.test(process)) {
    problems.push('✗ 缺少按行对象的 stepPresentations WeakMap 缓存');
  }
  const presentation = block(process, 'private stepPresentation(row: DesktopToolStep): DesktopProcessStepPresentation {');
  if (!presentation) {
    problems.push('✗ 找不到 stepPresentation 行派生缓存');
  } else {
    for (const needle of [
      'const cached = this.stepPresentations.get(row);',
      'if (cached !== undefined && cached.panels === this.questionPanels) { return cached; }',
      'const kind = toolKindOf(row.item.toolName);',
      'patchTargetPath(row.item.toolArgs)',
      'toolSummaryOf(kind, row.item.toolArgs)',
      'this.resolveStatusText(row)',
      'this.stepPresentations.set(row, entry);'
    ]) {
      if (!presentation.includes(needle)) { problems.push('✗ stepPresentation 缓存契约缺失：' + needle); }
    }
  }
  const delegates = [
    ['private titleText(row: DesktopToolStep): string {', 'return this.stepPresentation(row).title;'],
    ['private statusText(row: DesktopToolStep): string {', 'return this.stepPresentation(row).status;'],
    ['private stepSummaryOrBlank(row: DesktopToolStep): ResourceStr {', 'return this.stepPresentation(row).summary;'],
    ['private structuredQuestion(row: DesktopToolStep): boolean {', 'return this.stepPresentation(row).question;']
  ];
  for (const [signature, expected] of delegates) {
    const method = methodBlock(process, signature);
    if (!method || !method.includes(expected)) {
      problems.push('✗ 行派生读取未走 stepPresentation 缓存：' + signature);
    }
  }
  const kindMethod = methodBlock(process, 'private kind(row: DesktopToolStep): ToolKind {');
  if (!kindMethod || !kindMethod.includes('return this.stepPresentation(row).kind;')) {
    problems.push('✗ kind(row) 未走 stepPresentation 缓存');
  }
  const step = block(process, 'private GenericStep(row: DesktopToolStep) {');
  if (step) {
    for (const banned of ['toolSummaryOf(', 'patchTargetPath(', 'getStringSync(', 'this.stepSummary(']) {
      if (step.includes(banned)) { problems.push('✗ GenericStep 仍直接执行行派生计算：' + banned); }
    }
  }
  if (/private stepSummary\(row: DesktopToolStep\)/.test(process)) {
    problems.push('✗ 残留未缓存的旧 stepSummary 方法');
  }
}

function checkConversationPointers(pane, problems) {
  const hover = methodBlock(pane, 'private hoverRow(id: string, active: boolean): void {');
  if (!hover.includes('if (this.hoveredRow !== id) { this.hoveredRow = id; }')) {
    problems.push('✗ ConversationPane.hoverRow 进入同值未做短路');
  }
  if (!hover.includes("else if (this.hoveredRow === id) {\n      this.hoveredRow = '';\n    }")) {
    problems.push('✗ ConversationPane.hoverRow 仅清理当前行语义回退');
  }
  const control = methodBlock(pane, 'private controlHover(id: string, hovered: boolean): void {');
  if (!control || !control.includes('if (this.hoveredControl !== id) { this.hoveredControl = id; }') ||
    !control.includes("else if (this.hoveredControl === id) {\n      this.hoveredControl = '';\n    }")) {
    problems.push('✗ ConversationPane.controlHover 同值短路或清理语义回退');
  }
  const pointerStart = pane.indexOf('private readonly onHoverPointer');
  const pointer = pointerStart < 0 ? '' : pane.slice(pointerStart, pointerStart + 400);
  if (!pointer.includes('if (this.hoverPointer !== hover) { this.hoverPointer = hover; }')) {
    problems.push('✗ ConversationPane.onHoverPointer 未做写前判等');
  }
  if (!pointer.includes("this.hoveredControl = ''") || !pointer.includes("this.hoveredRow = ''")) {
    problems.push('✗ ConversationPane.onHoverPointer 离开时未清理 hoveredControl / hoveredRow');
  }
  const note = methodBlock(pane, 'private noteMessagePointer(event: MouseEvent): void {');
  if (!note) {
    problems.push('✗ 找不到 ConversationPane.noteMessagePointer');
  } else {
    if (!note.includes("if (this.hoverPointer && this.touchedActionRow === '') { return; }")) {
      problems.push('✗ noteMessagePointer 未在已是目标状态时提前返回（每次指针移动仍写 @State）');
    }
    if (!note.includes('if (!this.hoverPointer) { this.hoverPointer = true; }') ||
      !note.includes("if (this.touchedActionRow !== '') { this.touchedActionRow = ''; }")) {
      problems.push('✗ noteMessagePointer 写 hoverPointer / touchedActionRow 前未判等');
    }
    if (note.includes("this.hoverPointer = true;\n      this.touchedActionRow = '';")) {
      problems.push('✗ noteMessagePointer 仍无条件同写两个 @State');
    }
  }
  const touch = methodBlock(pane, 'private revealRowOnTouch(id: string, event: TouchEvent): void {');
  if (!touch || !touch.includes('if (this.touchedActionRow !== id) { this.touchedActionRow = id; }')) {
    problems.push('✗ revealRowOnTouch 未对 touchedActionRow 同值短路');
  }
  if (!pane.includes('if (item.speaker === Speaker.USER && this.touchedActionRow !== item.id) { this.touchedActionRow = item.id; }') ||
    !pane.includes('if (this.touchedActionRow !== item.id) { this.touchedActionRow = item.id; }')) {
    problems.push('✗ 触屏 Tap 写 touchedActionRow 仍有未判等路径');
  }
  // 行为探针：重复 Move 不写 @State；hoverRow / controlHover 同值不写。
  try {
    const noteFn = loadFunction(pane, 'private noteMessagePointer(event: MouseEvent): void {',
      'function noteMessagePointer(event) {');
    const MouseAction = { Move: 'move', Press: 'press' };
    const SourceTool = { Finger: 'finger', Pen: 'pen', MOUSE: 'mouse', TOUCHPAD: 'touchpad' };
    const SourceType = { Mouse: 'mouse' };
    const wrap = (fn) => new Function('MouseAction', 'SourceTool', 'SourceType',
      'return (' + fn.toString() + ');')(MouseAction, SourceTool, SourceType);
    const callable = wrap(noteFn);
    const event = { action: 'move', sourceTool: 'mouse', source: 'mouse' };
    const probe = propertyProbe({ hoverPointer: false, touchedActionRow: 'row-a' });
    callable.call(probe, event);
    if (probe.hoverPointer !== true || probe.touchedActionRow !== '') {
      problems.push('✗ noteMessagePointer 首次 Mouse Move 状态迁移错误');
    }
    const before = { ...probe.writes };
    callable.call(probe, event);
    callable.call(probe, event);
    if (probe.writes.hoverPointer !== before.hoverPointer || probe.writes.touchedActionRow !== before.touchedActionRow) {
      problems.push('✗ noteMessagePointer 重复 Mouse Move 仍写 @State（同值短路失效）');
    }
    const idle = propertyProbe({ hoverPointer: true, touchedActionRow: '' });
    callable.call(idle, event);
    if (idle.writes.hoverPointer !== 0 || idle.writes.touchedActionRow !== 0) {
      problems.push('✗ noteMessagePointer 已是目标状态仍写 @State');
    }
    const touchIdle = propertyProbe({ hoverPointer: false, touchedActionRow: '' });
    callable.call(touchIdle, { action: 'move', sourceTool: 'finger', source: 'mouse' });
    if (touchIdle.writes.hoverPointer !== 0 || touchIdle.writes.touchedActionRow !== 0) {
      problems.push('✗ noteMessagePointer 触屏/手写笔误写 hover 状态');
    }

    const hoverFn = loadFunction(pane, 'private hoverRow(id: string, active: boolean): void {',
      'function hoverRow(id, active) {');
    const hoverProbe = propertyProbe({ hoveredRow: 'row-a' });
    hoverFn.call(hoverProbe, 'row-a', true);
    hoverFn.call(hoverProbe, 'row-a', false);
    if (hoverProbe.writes.hoveredRow !== 1 || hoverProbe.hoveredRow !== '') {
      problems.push('✗ hoverRow 同值进入/离开写入次数不符（应只清理当前行一次）');
    }
    hoverFn.call(hoverProbe, 'row-a', false);
    if (hoverProbe.writes.hoveredRow !== 1) { problems.push('✗ hoverRow 非当前行离开仍写 hoveredRow'); }
    hoverFn.call(hoverProbe, 'row-b', true);
    hoverFn.call(hoverProbe, 'row-b', true);
    if (hoverProbe.writes.hoveredRow !== 2 || hoverProbe.hoveredRow !== 'row-b') {
      problems.push('✗ hoverRow 进入同值未短路');
    }

    const controlFn = loadFunction(pane, 'private controlHover(id: string, hovered: boolean): void {',
      'function controlHover(id, hovered) {');
    const controlProbe = propertyProbe({ hoveredControl: '' });
    controlFn.call(controlProbe, 'add', true);
    controlFn.call(controlProbe, 'add', true);
    if (controlProbe.writes.hoveredControl !== 1 || controlProbe.hoveredControl !== 'add') {
      problems.push('✗ controlHover 进入同值未短路');
    }
    controlFn.call(controlProbe, 'other', false);
    if (controlProbe.writes.hoveredControl !== 1) { problems.push('✗ controlHover 移除非当前控件仍写 hoveredControl'); }
    controlFn.call(controlProbe, 'add', false);
    if (controlProbe.writes.hoveredControl !== 2 || controlProbe.hoveredControl !== '') {
      problems.push('✗ controlHover 离开当前控件未清理');
    }
  } catch (err) {
    problems.push('✗ ConversationPane 指针写法探针无法运行：' + err.message);
  }
}

function checkTranscriptRowKey(pane, problems) {
  const method = methodBlock(pane, 'private transcriptRowKey(row: DesktopTranscriptRow): string {');
  if (!method) {
    problems.push('✗ 找不到 transcriptRowKey');
    return;
  }
  if (method.includes('JSON.stringify')) {
    problems.push('✗ transcriptRowKey 仍在 JSON.stringify(referenceLabels)');
  }
  if (!/referenceKey \+= ':' \+ label\.length \+ ':' \+ label;/.test(method)) {
    problems.push('✗ transcriptRowKey 未用长度前缀拼接 referenceLabels');
  }
  try {
    const method = methodBlock(pane, 'private transcriptRowKey(row: DesktopTranscriptRow): string {')
      .replace('private transcriptRowKey(row: DesktopTranscriptRow): string {', 'function transcriptRowKey(row) {')
      .replace('const label: string = item.referenceLabels[i];', 'const label = item.referenceLabels[i];');
    const keyFn = new Function(method + '\nreturn transcriptRowKey;')();
    const probe = { sessionId: 's' };
    const base = { key: 'k', showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false };
    const k1 = keyFn.call(probe, { ...base, item: { id: 'm', referenceLabels: ['a', 'b'] } });
    const k2 = keyFn.call(probe, { ...base, item: { id: 'm', referenceLabels: ['a:b'] } });
    const k3 = keyFn.call(probe, { ...base, item: { id: 'm', referenceLabels: ['a', 'b'] } });
    const k4 = keyFn.call(probe, { ...base, item: { id: 'm', referenceLabels: ['a', 'bc'] } });
    const k5 = keyFn.call(probe, { ...base, item: { id: 'm' } });
    if (k1 !== k3) { problems.push('✗ transcriptRowKey 相同引用标签未得到稳定键'); }
    if (new Set([k1, k2, k4, k5]).size !== 4) {
      problems.push('✗ transcriptRowKey 长度前缀拼接存在键碰撞或漏字段');
    }
    if (!keyFn.call(probe, { ...base, item: { id: 'm', referenceLabels: ['a', 'b'], fileMentions: { key: 'f' } } })
      .includes(':f')) {
      problems.push('✗ transcriptRowKey 丢失 fileMentions 键字段');
    }
  } catch (err) {
    problems.push('✗ transcriptRowKey 行为探针无法运行：' + err.message);
  }
}

function checkContracts(process, problems) {
  const summaryInk = methodBlock(process, 'private summaryInk(row: DesktopToolStep): ResourceColor {');
  if (!summaryInk || !summaryInk.includes("return $r('app.color.desktop_state_error_primary');") ||
    !summaryInk.includes('return this.rowInk(row);')) {
    problems.push('✗ summaryInk 失败令牌/基准墨色契约回退（check-state-error-tokens 依赖）');
  }
  if (!process.includes('Column({ space: 4 }) {')) {
    problems.push('✗ 组内成员相邻间距 4vp 回退');
  }
  for (const needle of [
    '.visibility(this.stepProjected(row) ? Visibility.Hidden : Visibility.Visible)',
    '.enabled(!this.stepProjected(row))',
    '.hitTestBehavior(this.stepProjected(row) ? HitTestMode.None : HitTestMode.Default)',
    ".accessibilityLevel(this.stepProjected(row) ? 'no-hide-descendants' : 'auto')",
    '.constraintSize({ minHeight: this.stepMinHeight(row) })'
  ]) {
    if (!process.includes(needle)) { problems.push('✗ ProcessPane 投影/布局契约回退：' + needle); }
  }
}

function judge(process, conversation) {
  const problems = [];
  if (!process) { problems.push('✗ 缺少 DesktopProcessPane.ets'); return problems; }
  if (!conversation) { problems.push('✗ 缺少 DesktopConversationPane.ets'); return problems; }
  checkStepProjected(process, problems);
  checkProcessHover(process, problems);
  checkDerivedCache(process, problems);
  checkConversationPointers(conversation, problems);
  checkTranscriptRowKey(conversation, problems);
  checkContracts(process, problems);
  return problems;
}

const processSource = read(PROCESS);
const conversationSource = read(CONVERSATION);
const problems = judge(processSource, conversationSource);
if (problems.length > 0) {
  for (const problem of problems) { console.error(problem); }
  process.exit(1);
}
console.log('PASS ProcessPane / ConversationPane hover 隔离、同值短路与行派生缓存');

if (process.argv.includes('--self-test')) {
  const replace = (text, before, after) => {
    if (!text.includes(before)) { throw new Error('missing self-test mutation target: ' + before); }
    return text.replace(before, after);
  };
  const mutations = [
    ['ProcessPane 恢复共享 hoveredRow @State', (p, c) => [replace(p,
      '  @State private groupHovered: boolean = false;',
      "  @State private hoveredRow: string = '';\n  @State private groupHovered: boolean = false;"), c],
      /共享 @State hoveredRow/],
    ['行组件 hover 同值短路丢失', (p, c) => [replace(p,
      '.onHover((active: boolean): void => { if (this.hovered !== active) { this.hovered = active; } })',
      '.onHover((active: boolean): void => { this.hovered = active; })'), c],
      /hover 写入未做同值短路/],
    ['行组件 hover 链缺 HoverEffect.None', (p, c) => [replace(p,
      '    }.width(\'100%\')\n    .onHover((active: boolean): void => { if (this.hovered !== active) { this.hovered = active; } })\n    .hoverEffect(HoverEffect.None)',
      '    }.width(\'100%\')\n    .onHover((active: boolean): void => { if (this.hovered !== active) { this.hovered = active; } })'), c],
      /HoverEffect\.None/],
    ['行组件重新引入行尾旋转箭头', (p, c) => [replace(p,
      '.opacity(this.chevronUpOpacity())\n          .animation({ duration: this.leadingTransition(), curve: Curve.Ease })',
      '.opacity(this.chevronUpOpacity())\n          .rotate({ angle: this.inspected ? 90 : 0 })\n          .animation({ duration: this.leadingTransition(), curve: Curve.Ease })'), c],
      /行尾箭头/],
    ['leading 图标忽略 expandable 禁用态', (p, c) => [replace(p,
      'return !this.expandable || (!this.inspected && !this.hovered) ? 1 : 0;',
      'return !this.inspected && !this.hovered ? 1 : 0;'), c],
      /透明度契约回退/],
    ['chevron-down 忽略 expandable 禁用态', (p, c) => [replace(p,
      'return this.expandable && !this.inspected && this.hovered ? 1 : 0;',
      'return !this.inspected && this.hovered ? 1 : 0;'), c],
      /透明度契约回退/],
    ['chevron-up 忽略 expandable 禁用态', (p, c) => [replace(p,
      'return this.expandable && this.inspected ? 1 : 0;',
      'return this.inspected ? 1 : 0;'), c],
      /透明度契约回退/],
    ['GenericStep 漏传 stepExpandable', (p, c) => [replace(p,
      '            inspected: this.inspected === row.id,\n            expandable: this.stepExpandable(row)',
      '            inspected: this.inspected === row.id'), c],
      /stepExpandable/],
    ['ProcessPane 投影行禁用契约丢失', (p, c) => [replace(p,
      '    .enabled(!this.stepProjected(row))\n    .hitTestBehavior(',
      '    .hitTestBehavior('), c],
      /投影\/布局契约回退/],
    ['GenericStep 重新直接挂 onHover', (p, c) => [replace(p,
      "        .borderRadius(Radius.S)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .accessibilityText(this.titleText(row)",
      "        .borderRadius(Radius.S)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onHover((active: boolean): void => { this.groupHovered = active; })\n        .accessibilityText(this.titleText(row)"), c],
      /直接挂 onHover/],
    ['stepProjected 退化回 includes', (p, c) => [replace(p,
      "    if (this.projectedKeySource !== this.projectedNodeKeys) {\n      const keys: Set<string> = new Set<string>();\n      for (let i = 0; i < this.projectedNodeKeys.length; i++) { keys.add(this.projectedNodeKeys[i]); }\n      this.projectedKeySet = keys;\n      this.projectedKeySource = this.projectedNodeKeys;\n    }\n    return this.projectedKeySet.has('9:tool-call' + row.id);",
      "    return this.projectedNodeKeys.includes('9:tool-call' + row.id);"), c],
      /includes|缓存/],
    ['stepProjected 缓存身份判断失效', (p, c) => [replace(p,
      'if (this.projectedKeySource !== this.projectedNodeKeys) {',
      'if (false) {'), c],
      /缓存未命中|未重建/],
    ['stepPresentation 忽略 questionPanels 换引用', (p, c) => [replace(p,
      'if (cached !== undefined && cached.panels === this.questionPanels) { return cached; }',
      'if (cached !== undefined) { return cached; }'), c],
      /panels === this\.questionPanels/],
    ['titleText 绕过 stepPresentation 缓存', (p, c) => [replace(p,
      'private titleText(row: DesktopToolStep): string {\n    return this.stepPresentation(row).title;\n  }',
      'private titleText(row: DesktopToolStep): string {\n    return row.item.toolName;\n  }'), c],
      /titleText|行派生读取未走 stepPresentation/],
    ['noteMessagePointer 提前返回丢失', (p, c) => [p, replace(c,
      "      if (this.hoverPointer && this.touchedActionRow === '') { return; }\n", '')],
      /提前返回|仍写 @State/],
    ['noteMessagePointer 写 hoverPointer 未判等', (p, c) => [p, replace(c,
      'if (!this.hoverPointer) { this.hoverPointer = true; }',
      'this.hoverPointer = true;')],
      /判等|仍写 @State/],
    ['onHoverPointer 写前判等丢失', (p, c) => [p, replace(c,
      'if (this.hoverPointer !== hover) { this.hoverPointer = hover; }',
      'this.hoverPointer = hover;')],
      /onHoverPointer 未做写前判等/],
    ['hoverRow 进入同值未短路', (p, c) => [p, replace(c,
      'if (active) {\n      if (this.hoveredRow !== id) { this.hoveredRow = id; }\n    }',
      'if (active) {\n      this.hoveredRow = id;\n    }')],
      /hoverRow|进入同值/],
    ['controlHover 进入同值未短路', (p, c) => [p, replace(c,
      'if (hovered) {\n      if (this.hoveredControl !== id) { this.hoveredControl = id; }\n    }',
      'if (hovered) {\n      this.hoveredControl = id;\n    }')],
      /controlHover/],
    ['触屏 Tap 写 touchedActionRow 未判等', (p, c) => [p, replace(c,
      '.onAction((): void => {\n        if (item.speaker === Speaker.USER && this.touchedActionRow !== item.id) { this.touchedActionRow = item.id; }\n      }))',
      '.onAction((): void => {\n        if (item.speaker === Speaker.USER) { this.touchedActionRow = item.id; }\n      }))')],
      /touchedActionRow/],
    ['transcriptRowKey 退回 JSON.stringify', (p, c) => [p, replace(c,
      "    let referenceKey = '';\n    if (item.referenceLabels !== undefined) {\n      const cachedReference = this.transcriptReferenceKeyCache?.get(item);\n      if (cachedReference !== undefined) {\n        referenceKey = cachedReference;\n      } else {\n        referenceKey = ':ref';\n        for (let i = 0; i < item.referenceLabels.length; i++) {\n          const label: string = item.referenceLabels[i];\n          referenceKey += ':' + label.length + ':' + label;\n        }\n        this.transcriptReferenceKeyCache?.set(item, referenceKey);\n      }\n    }\n    return this.sessionId + ':' + row.key + referenceKey +\n      (item.fileMentions === undefined ? '' : ':' + item.fileMentions.key);",
      "    return this.sessionId + ':' + row.key +\n      (item.referenceLabels === undefined ? '' : JSON.stringify(item.referenceLabels)) +\n      (item.fileMentions === undefined ? '' : ':' + item.fileMentions.key);")],
      /JSON\.stringify|长度前缀/]
  ];
  let missed = 0;
  for (const [label, mutate, expected] of mutations) {
    try {
      const [pane, conversation] = mutate(processSource, conversationSource);
      if (pane === processSource && conversation === conversationSource) {
        console.error('✗ 自检：变异未生效（未改动文本）— ' + label);
        missed += 1;
        continue;
      }
      const result = judge(pane, conversation);
      if (!result.some((item) => expected.test(item))) {
        console.error('✗ 自检：变异体未判红 — ' + label + '（' + expected + '）');
        missed += 1;
      }
    } catch (err) {
      // 语法被破坏同样属于判红；若替换锚点缺失则由上面的 replace 抛出，单独记录。
      if (String(err.message).startsWith('missing self-test mutation target')) {
        console.error('✗ 自检：' + err.message);
        missed += 1;
      }
    }
  }
  if (missed > 0) { process.exit(3); }
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}