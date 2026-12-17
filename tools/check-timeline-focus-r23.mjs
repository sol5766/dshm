#!/usr/bin/env node
// R23-6 门禁：Timeline 报告详情返回标尺焦点回归（V23-01 P2）与详情内容指纹优化（V23-02 / R23-7 N-3）。
// 只读 DesktopTimelinePane.ets + DesktopTimelineRuler.ets；--self-test 判红旧无 id / 旧误判 / 旧 pendingScroll 等待陷阱 /
// 旧焦点丢失路径 / 退回无条件 viewRevision 重建。
//
// 覆盖：
//   A. 标尺报告块：DesktopTimelineRuler Block 必须同时有 .key 与稳定 .id('desktopTimelineReport-' + block.report.id)。
//   B. 返回焦点归还：detailRowExists 标尺报告行要求 rulerShown && rulerVisited && 报告存在；
//      moveScroll 在标尺视图不挂起 pendingScroll；逐帧尝试对标尺旁路滚动恢复/量高等待；
//      标尺报告行超限仍不可聚焦时显式回退报告页签（虚拟行仍不抢焦点）；兜底/候选/token 取消保留。
//   C. R23-6 内容指纹：accept() 只在当前详情可见内容（整份报告/任务对象 + 目标讨论）指纹变化时递增 viewRevision；
//      保留 reportDetailKey() 的 [viewRevision, targetId] 契约与三处重建键、LazyForEach 子报告列表。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';
const RULER = 'entry/src/main/ets/desktop/DesktopTimelineRuler.ets';

function methodSlice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

export function judge(paneText, rulerText) {
  const p = (paneText ?? '').replace(/\r\n/g, '\n');
  const r = (rulerText ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };
  const has = (t, needle) => t.includes(needle);

  // ---------- A. 标尺报告块稳定 id ----------
  const blockMethod = methodSlice(r, 'private Block(block: DesktopTimelineRulerBlock) {', ['\n  @Builder']);
  need(blockMethod.length > 0, 'DesktopTimelineRuler 缺少 Block(block) 构建器');
  need(blockMethod.includes(".key('desktopTimelineReport-' + block.report.id).id('desktopTimelineReport-' + block.report.id)"),
    'R23-6：标尺报告块必须同时带 .key 与稳定 .id(\'desktopTimelineReport-\' + block.report.id)（旧无 id 回归导致返回标尺无法 requestFocus）');
  need(blockMethod.includes('Button(') && blockMethod.includes('.focusBox(desktopFocusBox())') &&
    blockMethod.includes('.focusOnTouch(false)'),
    '标尺报告块需保持可聚焦 Button（focusBox/focusOnTouch(false)）');

  // ---------- B. 返回标尺焦点归还 ----------
  need(has(p, "ids.push('desktopTimelineReport-' + closed.id);") &&
    has(p, "ids.push('desktopTimelineReportChild-' + closed.id);") &&
    has(p, 'ids.push(this.rulerShown() ? this.tabFocusId(this.tab) : TIMELINE_TABPANEL_ID);'),
    'back() 报告详情返回焦点候选（报告行/子报告行/页签兜底）不得丢失');

  const existsMethod = methodSlice(p, 'private detailRowExists(rowId: string): boolean {', ['\n  /**', '\n  private ']);
  need(existsMethod.includes('this.tab === \'reports\' && this.rulerShown() && this.rulerVisited && this.report(id) !== undefined'),
    'R23-6：detailRowExists 标尺报告行必须要求 rulerShown && rulerVisited && 报告存在（旧误判行仍存在会裁掉页签兜底）');

  const moveMethod = methodSlice(p, 'private moveScroll(offset: number): void {', ['\n  }']);
  need(/private moveScroll\(offset: number\): void \{\n\s*if \(this\.rulerShown\(\)\) \{[\s\S]*?this\.pendingScroll = undefined;[\s\S]*?return;/.test(p),
    'R23-6：moveScroll 在标尺视图必须清除并跳过 pendingScroll（旧挂起在标尺永不落定，焦点归还一直等待）');

  const frameMethod = methodSlice(p, 'private scheduleDetailFocusFrame(ids: string[], token: number): void {', ['\n  private ']);
  need(frameMethod.length > 0, '缺少 scheduleDetailFocusFrame 逐帧尝试方法');
  need(/if \(this\.rulerShown\(\)\) \{[\s\S]*?\} else if \(this\.pendingScroll !== undefined \|\| !this\.scrollMeasured\) \{/.test(frameMethod),
    'R23-6：逐帧尝试需对标尺视图旁路 pendingScroll/scrollMeasured 等待（旧等待陷阱导致标尺返回永不尝试 requestFocus）');
  need(frameMethod.includes('this.continueDetailFocus(ids, token, false);'),
    '非标尺视图未落定滚动恢复/量高时仍需继续等待下一帧');
  need(/for \(const id of ids\) \{\s*try \{\s*controller\.requestFocus\(id\);\s*return;\s*\} catch \(_\) \{\}\s*\}/.test(frameMethod),
    '逐帧候选 id requestFocus 循环不得丢失');

  const continueMethod = methodSlice(p, 'private continueDetailFocus(ids: string[], token: number, missed: boolean): void {', ['\n  private ']);
  need(continueMethod.includes("this.settleDetailFocus(this.detailFocusFallback !== '');"),
    '目标行已从数据删除时需显式回退末尾页签/容器兜底 id');
  need(continueMethod.includes("} else if (existing.startsWith('desktopTimelineReport-')) {") &&
    continueMethod.includes("this.settleDetailFocus(existing !== '' && this.detailFocusFallback !== '');"),
    'R23-6：标尺报告行超限仍不可聚焦（如不在标尺可视时间窗）时需显式回退报告页签，避免焦点丢失');
  need(/} else \{\s*\/\/ 行仍在数据中但迟迟不可聚焦：不把焦点强行落到列表容器（不抢用户焦点）。\s*this\.settleDetailFocus\(false\);\s*\}/.test(continueMethod),
    '虚拟列表行超限仍需停止重试且不强落列表容器（不抢焦点：settleDetailFocus(false)）');
  need(continueMethod.includes('this.scroll.scrollToIndex(index, false, ScrollAlign.CENTER);') &&
    continueMethod.includes('this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES'),
    '虚拟化行 scrollToIndex 与逐帧上限 TIMELINE_FOCUS_MAX_FRAMES 保留');

  const stopMethod = methodSlice(p, 'private stopDetailFocus(): void {', ['\n  }']);
  need(stopMethod.includes('this.detailFocusToken++'), 'stopDetailFocus 需递增 token 使挂起焦点归还失效（取消挂起保留）');
  need(has(p, 'private selectTab(tab: string): void {\n    if (tab === this.tab) { return; }\n    this.stopDetailFocus();'),
    'selectTab 切换页签需取消挂起焦点归还');

  // ---------- C. 详情内容指纹优化（V23-02 / R23-7 N-3），保留 R22-2 刷新契约 ----------
  const acceptMethod = methodSlice(p, 'private accept(source: DesktopTimelineSource): void {', ['\n  private ']);
  need(acceptMethod.includes('const nextDetailFingerprint = this.detailContentFingerprint();') &&
    acceptMethod.includes('if (nextDetailFingerprint !== this.detailFingerprint) {') &&
    acceptMethod.includes('this.viewRevision++;'),
    'R23-6：accept() 需按当前详情内容指纹变化才递增 viewRevision（避免无关推送整块重建详情/讨论）');
  need(!/for \(const row of this\.view\.reports\) \{ this\.reportById\.set\(row\.id, row\); \}\n\s*this\.viewRevision\+\+;/.test(acceptMethod),
    'accept() 不得退回无条件 viewRevision++（每次时间线推送整块重建 ReportDetailBody/Discussions）');
  const fpMethod = methodSlice(p, 'private detailContentFingerprint(): string {', ['\n  }']);
  need(fpMethod.length > 0, '缺少 detailContentFingerprint() 详情内容指纹方法');
  need(fpMethod.includes('JSON.stringify(task)') && fpMethod.includes('JSON.stringify(report)'),
    '详情指纹需序列化整份任务/报告对象（不挑字段，新增字段也能触发刷新）');
  need(fpMethod.includes("this.targetAnnotations('task', target.tree, target.id)") &&
    fpMethod.includes("this.targetAnnotations('report', '', target.id)"),
    '详情指纹需包含目标讨论 annotations（讨论新增/回复仍须刷新）');
  need(fpMethod.includes('if (target === undefined) { return \'\'; }'),
    '未打开详情（列表/标尺）指纹应为空，不触发详情重建');
  need(acceptMethod.includes('if (this.detailFingerprint !== nextDetailFingerprint)') ||
    acceptMethod.includes('if (nextDetailFingerprint !== this.detailFingerprint)') &&
    p.includes('private detailFingerprint: string = \'\';'),
    '需要 detailFingerprint 字段记录上次指纹');
  const detailKeyMethod = methodSlice(p, 'private reportDetailKey(): string {', ['\n  }']);
  need(detailKeyMethod.includes('return JSON.stringify([this.viewRevision, target?.id ?? \'\']);'),
    'reportDetailKey() 需保留 [viewRevision, targetId] 契约（R22-2 报告正文刷新不回退）');
  need(p.split('ForEach([this.reportDetailKey()], (_key: string): void => {').length - 1 === 3,
    '报告详情头部文本 / ReportDetailBody / Discussions 三处重建键不得丢失');
  need(has(p, 'LazyForEach(this.reportListSource, (id: string): void => {') &&
    !has(p, 'ForEach(report.children'),
    '子报告列表必须仍走 LazyForEach(reportListSource) 增量通知');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const paneAbs = join(ROOT, PANE);
  const rulerAbs = join(ROOT, RULER);
  for (const [abs, rel] of [[paneAbs, PANE], [rulerAbs, RULER]]) {
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件：${rel}`);
      process.exit(1);
    }
  }
  const paneText = readFileSync(paneAbs, 'utf8').replace(/\r\n/g, '\n');
  const rulerText = readFileSync(rulerAbs, 'utf8').replace(/\r\n/g, '\n');
  const problems = judge(paneText, rulerText);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    console.error(`✗ timeline-focus-r23 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R23-6 Timeline 报告详情返回标尺焦点归还（标尺块稳定 id/pendingScroll 旁路/超限回退页签）与详情内容指纹防无关重建');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['标尺报告块退回无 .id（V23-01 旧缺陷）', 'ruler', (t) => t.replace(
        ".key('desktopTimelineReport-' + block.report.id).id('desktopTimelineReport-' + block.report.id)",
        ".key('desktopTimelineReport-' + block.report.id)"),
        /\.id|稳定 id|旧无 id/],
      ['detailRowExists 退回不要求 rulerVisited（旧误判）', 'pane', (t) => t.replace(
        "this.tab === 'reports' && this.rulerShown() && this.rulerVisited && this.report(id) !== undefined",
        "this.tab === 'reports' && this.rulerShown() && this.report(id) !== undefined"),
        /rulerVisited|误判/],
      ['moveScroll 退回标尺仍挂起 pendingScroll', 'pane', (t) => t.replace(
        "if (this.rulerShown()) {\n      // R23-6：标尺不经面板 List 的 Scroller，不挂起滚动恢复（否则返回标尺时 pendingScroll 永不落定，焦点归还一直等待）。\n      this.pendingScroll = undefined;\n      return;\n    }\n    this.pendingScroll = Math.max(0, offset);",
        'this.pendingScroll = Math.max(0, offset);'),
        /pendingScroll|挂起/],
      ['逐帧尝试退回不旁路标尺等待（旧等待陷阱）', 'pane', (t) => t.replace(
        "if (this.rulerShown()) {\n        // R23-6：标尺视图不是面板 List，无滚动恢复/量高等待；直接尝试聚焦标尺报告行（缺失时由 continueDetailFocus 回退页签）。\n      } else if (this.pendingScroll !== undefined || !this.scrollMeasured) {",
        'if (this.pendingScroll !== undefined || !this.scrollMeasured) {'),
        /旁路|rulerShown|等待陷阱/],
      ['标尺报告行超限退回不显式回退（旧焦点丢失路径）', 'pane', (t) => t.replace(
        "} else if (existing.startsWith('desktopTimelineReport-')) {\n        // R23-6：标尺报告行不是虚拟列表行（全量块、带稳定 id）；超限仍不可聚焦（例如暂不在标尺可视时间窗）时回退报告页签，避免焦点丢失。\n        this.settleDetailFocus(existing !== '' && this.detailFocusFallback !== '');\n      } else {",
        '} else {'),
        /超限|回退报告页签|焦点丢失/],
      ['行缺失不回退兜底页签', 'pane', (t) => t.replace(
        "this.settleDetailFocus(this.detailFocusFallback !== '');",
        'this.settleDetailFocus(false);'),
        /回退/],
      ['虚拟行超限改为强落容器（抢焦点）', 'pane', (t) => t.replace(
        '      } else {\n        // 行仍在数据中但迟迟不可聚焦：不把焦点强行落到列表容器（不抢用户焦点）。\n        this.settleDetailFocus(false);\n      }',
        '      } else {\n        this.settleDetailFocus(this.detailFocusFallback !== \'\');\n      }'),
        /不抢焦点/],
      ['删除 stop token 失效', 'pane', (t) => t.replace(
        'private stopDetailFocus(): void {\n    this.detailFocusToken++;',
        'private stopDetailFocus(): void {'),
        /token|失效/],
      ['back() 丢失报告行候选', 'pane', (t) => t.replace(
        "        ids.push('desktopTimelineReport-' + closed.id);\n", ''),
        /候选|back\(\)/],
      ['accept() 退回无条件 viewRevision++（整块重建回归）', 'pane', (t) => t.replace(
        "    // R23-6：只在当前打开的详情可见内容（正文/讨论）实际变化时递增重建键，无关子树推送不重建详情 ListItem。\n    const nextDetailFingerprint = this.detailContentFingerprint();\n    if (nextDetailFingerprint !== this.detailFingerprint) {\n      this.detailFingerprint = nextDetailFingerprint;\n      this.viewRevision++;\n    }",
        '    this.viewRevision++;'),
        /指纹|detailContentFingerprint|无条件/],
      ['指纹丢弃报告讨论 annotations', 'pane', (t) => t.replace(
        "return JSON.stringify([this.tab, target.id, reportRow, this.targetAnnotations('report', '', target.id)]);",
        'return JSON.stringify([this.tab, target.id, reportRow]);'),
        /讨论|annotations/],
      ['指纹不再序列化整份报告/任务对象', 'pane', (t) => t.replace(
        "const reportRow = report === undefined ? '' : JSON.stringify(report);",
        "const reportRow = report === undefined ? '' : report.id;"),
        /整份|新增字段/],
      ['reportDetailKey 丢失 viewRevision（R22-2 刷新契约回退）', 'pane', (t) => t.replace(
        "return JSON.stringify([this.viewRevision, target?.id ?? '']);",
        "return JSON.stringify([target?.id ?? '']);"),
        /reportDetailKey|viewRevision/],
    ];
    let missed = 0;
    for (const [label, which, mutate, expect] of mutations) {
      const nextPane = which === 'pane' ? mutate(paneText) : paneText;
      const nextRuler = which === 'ruler' ? mutate(rulerText) : rulerText;
      if ((which === 'pane' && nextPane === paneText) || (which === 'ruler' && nextRuler === rulerText)) {
        console.error(`✗ 自检：变异锚点未命中（${label}）`);
        missed += 1;
        continue;
      }
      if (!judge(nextPane, nextRuler).some((problem) => expect.test(problem))) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（含旧无 id、旧误判、旧 pendingScroll 等待陷阱、旧焦点丢失路径、无条件重建回归）。`);
  }
}