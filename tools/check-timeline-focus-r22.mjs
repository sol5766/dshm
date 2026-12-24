#!/usr/bin/env node
// R22-2 门禁：Timeline 虚拟化后的报告正文刷新与详情返回焦点归还（R21 visual-a11y #1/#2、performance #2）。
// 只读 DesktopTimelinePane.ets；--self-test 对关键锚点做变异（含旧 ReportDetail 无 revision、旧单拍 30ms 焦点）并确认判红。
//
// 覆盖：
//   A. 报告详情刷新：reportDetailKey() 含 viewRevision + target id；ReportDetailHeader 文本、ReportDetailBody、
//      Discussions 包在 ForEach([reportDetailKey()]) 重建键内；report() 读取 viewRevision 登记依赖；
//      子报告仍走 LazyForEach(reportListSource) 增量通知（不整表重建）。
//   A2. ListItem 单子结构：ForEach/LazyForEach 只能放在 List 层生成 ListItem，ListItem 直接主体仅允许一个子组件
//      （防止 R22-2 的 `ListItem { ForEach(...) }` 多子编译错误复发）；顶层多兄弟组件同样判红。
//   B. 返回焦点归还：逐帧 postFrameCallback 等待滚动恢复（pendingScroll/scrollMeasured）与行挂载；
//      候选循环后先区分“行仍在数据中”与“行已删除”：前者等待并在 TIMELINE_FOCUS_WAIT_FRAMES 后
//      scrollToIndex 目标行继续重试（上限 TIMELINE_FOCUS_MAX_FRAMES），后者才显式回退 back() 末尾兜底 id；
//      超限停止不抢焦点；token 失效于 stop/导航，pushDetail/back 候选与键盘返回语义保留。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TIMELINE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';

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

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function skipString(text, i) {
  const quote = text[i];
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === '\\') { j += 2; continue; }
    if (text[j] === quote) { return j + 1; }
    j += 1;
  }
  return j;
}

// 提取每个 `ListItem() { ... }` 的直接主体（大括号配对，跳过字符串/注释）。
function listItemBodies(text) {
  const bodies = [];
  const re = /ListItem\s*\(\s*\)\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = text.indexOf('{', m.index);
    let i = open + 1;
    let depth = 1;
    while (i < text.length && depth > 0) {
      const c = text[i];
      if (c === '/' && text[i + 1] === '/') {
        const nl = text.indexOf('\n', i);
        i = nl < 0 ? text.length : nl + 1;
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? text.length : end + 2;
        continue;
      }
      if (c === "'" || c === '"' || c === '`') { i = skipString(text, i); continue; }
      if (c === '{') { depth += 1; }
      if (c === '}') { depth -= 1; }
      i += 1;
    }
    bodies.push({ line: lineOf(text, open), body: text.slice(open + 1, i - 1) });
    re.lastIndex = i;
  }
  return bodies;
}

// 列出 ListItem 主体中括号/花括号深度为 0 的顶层语句起始标识符（组件名 / if / else / ForEach / this.Xxx）。
function topLevelTokens(body) {
  const tokens = [];
  let i = 0;
  let paren = 0;
  let brace = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === '/' && body[i + 1] === '/') {
      const nl = body.indexOf('\n', i);
      i = nl < 0 ? body.length : nl + 1;
      continue;
    }
    if (c === '/' && body[i + 1] === '*') {
      const end = body.indexOf('*/', i + 2);
      i = end < 0 ? body.length : end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { i = skipString(body, i); continue; }
    if (c === '(') { paren += 1; i += 1; continue; }
    if (c === ')') { paren -= 1; i += 1; continue; }
    if (c === '{') { brace += 1; i += 1; continue; }
    if (c === '}') { brace -= 1; i += 1; continue; }
    if (paren === 0 && brace === 0 && /[A-Za-z_$]/.test(c) && (i === 0 || !/[A-Za-z0-9_$.]/.test(body[i - 1]))) {
      let j = i;
      while (j < body.length && /[A-Za-z0-9_$.]/.test(body[j])) { j += 1; }
      tokens.push(body.slice(i, j));
      i = j;
      continue;
    }
    i += 1;
  }
  return tokens;
}

// R22 任务 13：ArkTS 的 ListItem 只允许一个直接子组件；ForEach/LazyForEach 会被展开为多个子组件，必须放 List 层。
function judgeListItems(text) {
  const problems = [];
  for (const item of listItemBodies(text)) {
    const tokens = topLevelTokens(item.body);
    const components = tokens.filter((tok) => tok !== 'if' && tok !== 'else');
    if (tokens.some((tok) => tok === 'ForEach' || tok === 'LazyForEach')) {
      problems.push(`ListItem 内直接放置 ForEach/LazyForEach 会展开为多个直接子组件（第 ${item.line} 行）；应移至 List 层生成 ListItem`);
    }
    if (components.length > 1) {
      problems.push(`ListItem 含多个直接子组件（第 ${item.line} 行：${components.join(', ')}）；需包进单个 Column/Stack`);
    }
  }
  return problems;
}

export function judge(text) {
  const t = (text ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };
  const count = (needle) => t.split(needle).length - 1;
  const has = (needle) => t.includes(needle);

  // ---------- A. 报告详情正文随 viewRevision 刷新 ----------
  const detailKeyMethod = methodSlice(t, 'private reportDetailKey(): string {', ['\n  }']);
  need(has('private reportDetailKey(): string {'), '缺少报告详情重建键 reportDetailKey()');
  need(detailKeyMethod.includes('this.viewRevision') && detailKeyMethod.includes("target?.id ?? ''"),
    'reportDetailKey() 必须并入 viewRevision 与目标 id（旧 ReportDetail 无 revision 回归）');
  need(detailKeyMethod.includes('JSON.stringify('), 'reportDetailKey() 需返回稳定字符串键');
  need(count('ForEach([this.reportDetailKey()], (_key: string): void => {') === 3,
    '报告详情头部文本 / ReportDetailBody / Discussions 三处都需用 reportDetailKey() 重建键包裹');
  need(has("ForEach([this.reportDetailKey()], (_key: string): void => {\n        if (this.report(this.target()?.id ?? '') !== undefined) {"),
    'ReportDetailHeader 标题/时长分支需包在 reportDetailKey ForEach 内（避免 by-value Builder 不刷新）');
  need(has("ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }.width('100%')\n                }, (key: string): string => key)"),
    'ReportDetailBody 需由 List 层 reportDetailKey ForEach 生成单个 ListItem（正文/进度/子报告计数同步）');
  need(has("ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.Discussions('report', '', this.target()?.id ?? '')\n                  }.width('100%')\n                }, (key: string): string => key)"),
    '报告讨论需由 List 层 reportDetailKey ForEach 生成单个 ListItem（讨论计数/回复同步）');
  for (const problem of judgeListItems(t)) { problems.push(problem); }
  need(has("} else {\n                // R22-2：@Builder 按值入参不会随普通 Map 刷新"),
    '报告详情 List 的 else 分支需直接承载 ForEach/LazyForEach（不得再嵌套 ListItem 包裹 ForEach）');
  const reportMethod = methodSlice(t, 'private report(id: string): DesktopTimelineReport | undefined {', ['\n  }']);
  need(reportMethod.includes('this.viewRevision'),
    'report() 需读取 @State viewRevision 登记依赖（卡片等级条/头部条件刷新）');
  need(has('LazyForEach(this.reportListSource, (id: string): void => {') &&
    has('this.reportListSource.reset(ids, ids.map((id: string): string => this.reportRowKey(id)));') &&
    !has('ForEach(report.children'),
    '子报告列表必须仍走 LazyForEach(reportListSource) 增量通知（不得整表重建）');
  need(has('private reportRowKey(id: string): string {'), '子报告稳定 key reportRowKey 不得丢失');

  // ---------- B. 详情返回焦点归还（虚拟化离屏行） ----------
  const focusMethod = methodSlice(t, 'private focusDetailAfterRender(ids: string[]): void {', ['\n  private ']);
  need(focusMethod.length > 0, '缺少 focusDetailAfterRender(ids: string[]) 方法签名');
  need(!focusMethod.includes('setTimeout'),
    'focusDetailAfterRender 不得回退旧单拍 30ms setTimeout 焦点');
  need(focusMethod.includes('this.scheduleDetailFocusFrame('),
    'focusDetailAfterRender 需进入逐帧等待/重试（scheduleDetailFocusFrame）');
  need(has('private scheduleDetailFocusFrame(ids: string[], token: number): void {') &&
    has('this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {'),
    '焦点归还需用 postFrameCallback 逐帧等待（非单拍定时）');
  const frameMethod = methodSlice(t, 'private scheduleDetailFocusFrame(ids: string[], token: number): void {', ['\n  private ']);
  need(frameMethod.includes('this.pendingScroll !== undefined || !this.scrollMeasured'),
    '聚焦前必须等待滚动恢复落定/列表量高（pendingScroll/scrollMeasured）');
  need(frameMethod.includes('this.detailFocusAttempts++;'), '焦点帧尝试需计数（重试上限）');
  need(frameMethod.includes('for (const id of ids) {\n        try {\n          controller.requestFocus(id);\n          return;\n        } catch (_) {}\n      }'),
    '逐帧候选 id 依次 requestFocus 循环缺失');
  need(frameMethod.includes('this.continueDetailFocus(ids, token, true)'),
    '候选循环失败后需进入虚拟行挂载判断/重试（continueDetailFocus）');
  need(has('private continueDetailFocus(ids: string[], token: number, missed: boolean): void {'),
    '缺少 continueDetailFocus 挂载判断/重试 helper');
  const continueMethod = methodSlice(t, 'private continueDetailFocus(ids: string[], token: number, missed: boolean): void {', ['\n  private ']);
  need(continueMethod.includes('this.detailFocusRowId(ids)'), '重试分支需识别虚拟化行目标');
  need(has('private detailFocusRowId(ids: string[]): string {') &&
    has("id.startsWith('desktopTimelineTask-')") &&
    has("id.startsWith('desktopTimelineReportChild-')") &&
    has("id.startsWith('desktopTimelineReport-')"),
    'detailFocusRowId 需覆盖任务行/报告子行/标尺报告行');
  need(continueMethod.includes('this.detailRowExists(id)') &&
    has('private detailRowExists(rowId: string): boolean {') &&
    has('private detailRowIndex(rowId: string): number {'),
    '需区分目标行“仍在数据中”与“已删除/换树”（detailRowExists/detailRowIndex）');
  need(continueMethod.includes('this.detailFocusAttempts >= TIMELINE_FOCUS_WAIT_FRAMES'),
    '等待帧数阈值 TIMELINE_FOCUS_WAIT_FRAMES 缺失（先等滚动/挂载再滚动到目标）');
  need(continueMethod.includes('this.detailFocusScrollTried = true;') &&
    continueMethod.includes('this.scroll.scrollToIndex(index, false, ScrollAlign.CENTER);'),
    '离屏目标行未挂载时需 scrollToIndex 到目标并给出可见反馈');
  need(/const TIMELINE_FOCUS_WAIT_FRAMES = \d+;/.test(t) && /const TIMELINE_FOCUS_MAX_FRAMES = \d+;/.test(t),
    '缺少 TIMELINE_FOCUS_WAIT_FRAMES / TIMELINE_FOCUS_MAX_FRAMES 常量');
  need(count('this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES') >= 3,
    '逐帧重试需受 TIMELINE_FOCUS_MAX_FRAMES 上限约束');
  need(continueMethod.includes("this.settleDetailFocus(this.detailFocusFallback !== '');"),
    '目标行已不在数据中才显式回退末尾页签/容器兜底 id');
  need(continueMethod.includes('this.settleDetailFocus(false);'),
    '行仍在数据中但超限时需停止且不回退抢焦点（settleDetailFocus(false)）');
  need(has('private detailFocusFallbackId(ids: string[]): string {') &&
    focusMethod.includes("const fallback = this.detailFocusFallbackId(ids);") &&
    focusMethod.includes("this.detailFocusIds = fallback === '' ? ids.slice() : ids.slice(0, -1);") &&
    focusMethod.includes('this.scheduleDetailFocusFrame(this.detailFocusIds.length > 0 ? this.detailFocusIds : ids, this.detailFocusToken);'),
    '首次聚焦尝试不得把兜底页签/容器 id 混入行候选（避免抢焦点/提前落容器）');
  need(has('private settleDetailFocus(focusFallback: boolean): void {') &&
    has("if (focusFallback && fallback !== '' && this.mounted && this.active) {\n      try { this.getUIContext().getFocusController().requestFocus(fallback); } catch (_) {}"),
    'settleDetailFocus 兜底聚焦需明确守卫（仅显式回退时请求）');
  const stopMethod = methodSlice(t, 'private stopDetailFocus(): void {', ['\n  }']);
  need(stopMethod.includes('this.detailFocusToken++'),
    'stopDetailFocus 需递增 token 使挂起的逐帧焦点归还失效');
  need(!has('private detailFocus: number'), '旧单拍 detailFocus 定时器字段应移除');
  need(count('token !== this.detailFocusToken') >= 3,
    '逐帧回调需在 token 失效后中止（不抢焦点）');
  need(has('this.stopDetailFocus();\n    this.saveScroll(this.recordedScrollOffset());'),
    'selectTab 切换页签需取消挂起焦点归还');
  need(has('private selectTree(id: string): void {\n    this.stopDetailFocus();'),
    'selectTree 切换树需取消挂起焦点归还');
  need(has('if (location.task && this.task(target) === undefined) { return; }\n    this.stopDetailFocus();'),
    'applyLocation 导航需取消挂起焦点归还');
  need(has('if (sameDesktopTimelineNavigation(this.navigation(), navigation)) { return; }\n    this.stopDetailFocus();'),
    'acceptSharedView 导航变化需取消挂起焦点归还');
  need(has('this.focusDetailAfterRender([TIMELINE_DETAIL_BACK_ID]);'),
    'pushDetail 进入详情后聚焦返回钮语义不得丢失');
  need(has("ids.push('desktopTimelineTask-' + closed.id);") &&
    has("ids.push('desktopTimelineReport-' + closed.id);") &&
    has("ids.push('desktopTimelineReportChild-' + closed.id);") &&
    has('ids.push(this.rulerShown() ? this.tabFocusId(this.tab) : TIMELINE_TABPANEL_ID);'),
    'back() 归还焦点候选 id（任务行/报告行/子行/页签兜底）不得丢失');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const abs = join(ROOT, TIMELINE);
  if (!existsSync(abs)) {
    console.error(`✗ 缺少受检文件：${TIMELINE}`);
    process.exit(1);
  }
  const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const problems = judge(text);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(`✗ timeline-focus-r22 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R22-2 Timeline 报告详情刷新重建键与虚拟化列表返回焦点归还（逐帧等待/scrollToIndex/显式回退/不抢焦点）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['报告正文退回 ListItem 直调（旧 ReportDetail 无 revision）', (t) => t.replace(
        "ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }.width('100%')\n                }, (key: string): string => key)",
        "ListItem() {\n                  this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                }.width('100%')"),
        /reportDetailKey|ReportDetailBody/],
      ['报告头部退回无 key ForEach', (t) => t.replace(
        "ForEach([this.reportDetailKey()], (_key: string): void => {\n        if (this.report(this.target()?.id ?? '') !== undefined) {",
        "if (this.report(this.target()?.id ?? '') !== undefined) {"),
        /reportDetailKey|ReportDetailHeader/],
      ['报告讨论未随 key 重建', (t) => t.replace(
        "ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.Discussions('report', '', this.target()?.id ?? '')\n                  }.width('100%')\n                }, (key: string): string => key)",
        "ListItem() {\n                  this.Discussions('report', '', this.target()?.id ?? '')\n                }.width('100%')"),
        /reportDetailKey|Discussions/],
      ['ListItem 内嵌 ForEach（ReportDetailBody 编译错误回归）', (t) => t.replace(
        "ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }.width('100%')\n                }, (key: string): string => key)",
        "ListItem() {\n                  ForEach([this.reportDetailKey()], (_key: string): void => {\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }, (key: string): string => key)\n                }.width('100%')"),
        /ListItem 内直接放置 ForEach/],
      ['ListItem 内嵌 ForEach（Discussions 编译错误回归）', (t) => t.replace(
        "ForEach([this.reportDetailKey()], (_key: string): void => {\n                  ListItem() {\n                    this.Discussions('report', '', this.target()?.id ?? '')\n                  }.width('100%')\n                }, (key: string): string => key)",
        "ListItem() {\n                  ForEach([this.reportDetailKey()], (_key: string): void => {\n                    this.Discussions('report', '', this.target()?.id ?? '')\n                  }, (key: string): string => key)\n                }.width('100%')"),
        /ListItem 内直接放置 ForEach/],
      ['ListItem 多兄弟直接子组件', (t) => t.replace(
        "ListItem() {\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }.width('100%')",
        "ListItem() {\n                    Text('extra')\n                    this.ReportDetailBody(this.report(this.target()?.id ?? '')!)\n                  }.width('100%')"),
        /ListItem 含多个直接子组件/],
      ['reportDetailKey 丢失 viewRevision', (t) => t.replace(
        "return JSON.stringify([this.viewRevision, target?.id ?? '']);",
        "return JSON.stringify([target?.id ?? '']);"),
        /reportDetailKey|viewRevision/],
      ['report() 不读取 viewRevision', (t) => t.replace(
        'if (this.viewRevision < 0) { return undefined; }\n    ', ''),
        /report\(\)|viewRevision/],
      ['旧单拍 30ms 焦点归还', (t) => {
        const start = t.indexOf('  private focusDetailAfterRender(ids: string[]): void {');
        const end = t.indexOf('  private scheduleDetailFocusFrame(ids: string[], token: number): void {');
        if (start < 0 || end < 0) { return t; }
        return t.slice(0, start) + "  private focusDetailAfterRender(ids: string[]): void {\n    this.stopDetailFocus();\n    if (!this.mounted || !this.active) { return; }\n    this.detailFocus = setTimeout((): void => {\n      this.detailFocus = -1;\n      if (!this.mounted || !this.active) { return; }\n      const controller = this.getUIContext().getFocusController();\n      for (const id of ids) {\n        try {\n          controller.requestFocus(id);\n          return;\n        } catch (_) {}\n      }\n    }, 30);\n  }\n\n" + t.slice(end);
      }, /单拍|setTimeout|逐帧|scheduleDetailFocusFrame/],
      ['删除逐帧等待滚动恢复', (t) => t.replace(
        'if (this.pendingScroll !== undefined || !this.scrollMeasured) {',
        'if (false) {'),
        /pendingScroll|等待滚动恢复/],
      ['删除离屏行 scrollToIndex', (t) => t.replace(
        'try { this.scroll.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}',
        ''),
        /scrollToIndex/],
      ['删除重试上限', (t) => t.replaceAll(
        'this.detailFocusAttempts < TIMELINE_FOCUS_MAX_FRAMES',
        'this.detailFocusAttempts < 1'),
        /TIMELINE_FOCUS_MAX_FRAMES|重试需受/],
      ['兜底 id 混入首轮候选', (t) => t.replace(
        "this.detailFocusIds = fallback === '' ? ids.slice() : ids.slice(0, -1);\n    this.scheduleDetailFocusFrame(this.detailFocusIds.length > 0 ? this.detailFocusIds : ids, this.detailFocusToken);",
        "this.detailFocusIds = ids;\n    this.scheduleDetailFocusFrame(ids, this.detailFocusToken);"),
        /兜底|候选/],
      ['删除 stop token 失效', (t) => t.replace(
        'private stopDetailFocus(): void {\n    this.detailFocusToken++;',
        'private stopDetailFocus(): void {'),
        /token|失效/],
      ['selectTab 不取消挂起焦点', (t) => t.replace(
        'if (tab === this.tab) { return; }\n    this.stopDetailFocus();',
        'if (tab === this.tab) { return; }'),
        /selectTab|取消挂起/],
      ['删除帧尝试计数', (t) => t.replace(
        'this.detailFocusAttempts++;\n      ', ''),
        /计数|重试/],
      ['目标行缺失仍不显式回退', (t) => t.replace(
        "this.settleDetailFocus(this.detailFocusFallback !== '');",
        'this.settleDetailFocus(false);'),
        /回退/],
      ['删除行存在性区分', (t) => t.replace(
        'private detailRowExists(rowId: string): boolean {',
        'private detailRowGone(rowId: string): boolean {'),
        /detailRowExists|仍在数据中/],
    ];
    let missed = 0;
    for (const [label, mutate, expect] of mutations) {
      const after = mutate(text);
      if (after === text) {
        console.error(`✗ 自检：变异锚点未命中（${label}）`);
        missed += 1;
        continue;
      }
      if (!judge(after).some((p) => expect.test(p))) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（含旧 ReportDetail 无 revision、旧单拍 30ms 焦点回归）。`);
  }
}