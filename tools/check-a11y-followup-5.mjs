#!/usr/bin/env node
/**
 * 第 12 轮任务 12：R12-7 独占文件残留 a11y / 深色项落地门禁。
 *
 * 覆盖：
 *  A. DesktopConversationPane：插件轨迹就绪后原生兜底表隐藏时禁用后代、移出 Tab 与无障碍树
 *     （enabled/focusable/tabIndex/hitTestBehavior/accessibilityLevel），插件层自身守卫不回退；
 *  B. DesktopConversationPane：Cordis preparing 标题改 desktop_state_business_primary（不再 sys.color.brand）、
 *     Cordis/通用 preparing/historyRepair 3 处 LoadingProgress 全为 label-tertiary；全文件无漏色 spinner；
 *  C. DesktopSchedulePane：删除/清理确认框 ALERT_DIALOG + 标题（保留 Escape/focusable）；
 *     目录加载/搜索 pending/保存执行中 3 处 LoadingProgress 全为 label-tertiary；全文件无漏色 spinner；
 *  D. DesktopTimelinePane：任务折叠钮 / 任务历史开关补展开状态描述（复用 desktop_a11y_section_expanded/collapsed），
 *     保留旧 accessibilityText/onClick/焦点环；讨论提交 spinner 为 label-tertiary；全文件无漏色 spinner；
 *  E. DesktopFeedbackDialog：类别容器 role="group" aria-label 等价语义（accessibilityGroup(false) +
 *     accessibilityLevel('yes') + accessibilityText），保留 DIALOG 角色/标题与芯片选中态；
 *  F. DesktopAccountPane：首屏挂载即触发一次 feedbackChanged，使 status==='' 的「加载中」初始态也被播报，
 *     保留既有去重播报/焦点环/主按钮令牌；
 *  G. 文案资源 desktop_a11y_section_expanded/collapsed 存在且非空；不引入伪 API accessibilityExpanded；
 *     日程弹窗 dialogMaterial() 保留（未改 ImmersiveMaterialKit）。
 *
 * 用法：node tools/check-a11y-followup-5.mjs [--self-test]
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  conversation: D + 'DesktopConversationPane.ets',
  schedule: D + 'DesktopSchedulePane.ets',
  timeline: D + 'DesktopTimelinePane.ets',
  feedback: D + 'DesktopFeedbackDialog.ets',
  account: D + 'DesktopAccountPane.ets'
};
const STRING_FILES = [
  'entry/src/main/resources/base/element/string.json',
  'entry/src/main/resources/en_US/element/string.json'
];

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
  }
  return out;
}

function loadStrings() {
  const read = (rel) => {
    const abs = join(ROOT, rel);
    return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
  };
  return { baseText: read(STRING_FILES[0]), enText: read(STRING_FILES[1]) };
}

function parseStrings(text) {
  const map = new Map();
  const data = JSON.parse(text);
  for (const entry of (data.string || [])) {
    if (entry && typeof entry.name === 'string') map.set(entry.name, entry.value || '');
  }
  return map;
}

function slice(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = endAnchor === undefined ? text.length : text.indexOf(endAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

/** 每个 LoadingProgress() 链都必须带 .color(（R11/R12 深色漏色防回退）。 */
function uncoloredSpinners(text) {
  const bad = [];
  let at = 0;
  while ((at = text.indexOf('LoadingProgress()', at)) >= 0) {
    let end = text.indexOf('LoadingProgress()', at + 1);
    if (end < 0) end = text.length;
    const chain = text.slice(at, Math.min(end, at + 260));
    if (!chain.includes('.color(')) bad.push(chain.split('\n')[0].trim());
    at += 'LoadingProgress()'.length;
  }
  return bad;
}

function judge(src, strings) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };

  for (const [key, rel] of Object.entries(FILES)) {
    if (!src[key]) problems.push(`[FILES] 缺少受检文件 ${rel}`);
  }

  let base = new Map();
  let en = new Map();
  try {
    base = parseStrings(strings.baseText);
    en = parseStrings(strings.enText);
  } catch (error) {
    bad('G', 'string.json 无法解析：' + error.message);
  }

  // ---- A. 会话面板隐藏轨迹兜底表不可聚焦 / 不进无障碍树 ----
  {
    const t = src.conversation;
    const stack = slice(t, 'if (this.showTrajectory) {', '// 命令 / 工具**共用一条原位通道**');
    need('A', stack.length > 0, '找不到轨迹承载 Stack 片段');
    need('A', stack.includes('Column() {\n            DesktopTrajectoryPane({ host: this.host'),
      '原生轨迹表未被外层 Column 包裹（需容器承载 enabled/accessibilityLevel 等属性）');
    need('A', stack.includes(".visibility(this.trajectoryPluginReady ? Visibility.Hidden : Visibility.Visible)"),
      '原生轨迹表 visibility 切换回退');
    need('A', stack.includes('.enabled(!this.trajectoryPluginReady)'),
      '插件就绪时原生轨迹表未禁用后代（缺 .enabled(!trajectoryPluginReady)）');
    const trajectoryStart = stack.indexOf('Column() {\n            DesktopTrajectoryPane');
    const trajectoryEnd = trajectoryStart >= 0 ? stack.indexOf('if (this.trajectoryPluginAvailable())', trajectoryStart) : -1;
    const trajectoryColumn = trajectoryStart >= 0 && trajectoryEnd > trajectoryStart ?
      stack.slice(trajectoryStart, trajectoryEnd) : '';
    need('A', trajectoryColumn.length > 0, '找不到原生轨迹表外层 Column 片段');
    need('A', trajectoryColumn.includes('.focusable(false)'),
      '原生轨迹表容器不得可聚焦（应恒 .focusable(false)，避免 Tab 落入无意义停靠点）');
    need('A', !trajectoryColumn.includes('.focusable(!this.trajectoryPluginReady)'),
      '原生轨迹表容器不得恢复条件 focusable（R13 a11y #4）');
    need('A', stack.includes('.tabIndex(this.trajectoryPluginReady ? -1 : 0)'),
      '插件就绪时原生轨迹表未移出 Tab 序列（tabIndex 应为 -1）');
    need('A', stack.includes(".hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.None : HitTestMode.Default)"),
      '插件就绪时原生轨迹表仍可命中（hitTestBehavior 应为 None）');
    need('A', stack.includes(".accessibilityLevel(this.trajectoryPluginReady ? 'no-hide-descendants' : 'auto')"),
      '插件就绪时原生轨迹表未移出无障碍树（缺 no-hide-descendants）');
    // 插件层自身守卫不回退。
    need('A', stack.includes('.opacity(this.trajectoryPluginReady ? 1 : 0)'), '插件层 opacity 守卫回退');
    need('A', stack.includes('.hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.Default : HitTestMode.None)'),
      '插件层未就绪时拦指针守卫回退');
    need('A', stack.includes(".accessibilityLevel(this.trajectoryPluginReady ? 'auto' : 'no-hide-descendants')"),
      '插件层未就绪时无障碍树守卫回退');
  }

  // ---- B. 会话面板 Cordis 标题色 + spinner 漏色 + 防回退 ----
  {
    const t = src.conversation;
    const preparing = slice(t, "} else if (desktopCordisAction(this.currentPreparingTool())) {",
      'if (this.snapshot?.running || this.snapshot?.runningHolding)');
    need('B', preparing.length > 0, '找不到 Cordis preparing 行片段');
    need('B', !/sys\.color\.brand/.test(preparing), 'Cordis preparing 仍残留 sys.color.brand');
    need('B', /Text\(desktopCordisCardTitle\(desktopCordisAction\(this\.currentPreparingTool\(\)\)\)\)\.fontSize\(Fs\.SECONDARY\)\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(preparing),
      'Cordis preparing 标题未改 desktop_state_business_primary');
    need('B', /LoadingProgress\(\)\.key\('desktopCordisPreparing-' \+ this\.currentPreparingTool\(\)\)\.width\(14\)\.height\(14\)\n\s*\.color\(\$r\('sys\.color\.font_tertiary'\)\)/.test(preparing),
      'Cordis preparing spinner 未设 label-tertiary');
    need('B', preparing.includes('.accessibilityText($r(\'app.string.desktop_cordis_card_preparing\'))'),
      'Cordis preparing spinner 旧读屏文案回退');
    need('B', preparing.includes("LoadingProgress().width(16).height(16)\n                    .color($r('sys.color.font_tertiary'))"),
      '通用 preparing spinner 未设 label-tertiary');
    need('B', t.includes("LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')"),
      'historyRepair loading spinner 未设 label-tertiary');
    need('B', uncoloredSpinners(t).length === 0,
      'ConversationPane 仍有未设色 LoadingProgress：' + uncoloredSpinners(t).join(' | '));
  }

  // ---- C. 日程面板弹窗角色/标题 + spinner ----
  {
    const t = src.schedule;
    const dialog = slice(t, "}.key('desktopScheduleClearConfirm').width('100%').alignItems(HorizontalAlign.Start)",
      "private dialogWidth(");
    need('C', dialog.length > 0, '找不到日程删除/清理确认框根节点片段');
    need('C', dialog.includes('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)'),
      '日程删除/清理确认框缺 ALERT_DIALOG 角色');
    need('C', dialog.includes('.accessibilityText(row === undefined ? $r(\'app.string.desktop_schedule_clear\') :\n        $r(\'app.string.desktop_schedule_delete\'))'),
      '日程删除/清理确认框缺可读标题（清理/删除按 row 分支）');
    need('C', dialog.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.deleteDialogEscape(event, row))'),
      '日程确认框 Escape/focusable 接线回退');
    need('C', t.includes("if (this.catalogLoading) { LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')) }"),
      '目录加载 spinner 未设 label-tertiary');
    need('C', t.includes("LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')).key('desktopScheduleSearchPending')"),
      '搜索 pending spinner 未设 label-tertiary');
    need('C', t.includes("if (this.busy) { LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')) }"),
      '保存/执行中 spinner 未设 label-tertiary');
    need('C', uncoloredSpinners(t).length === 0,
      'SchedulePane 仍有未设色 LoadingProgress：' + uncoloredSpinners(t).join(' | '));
    need('C', t.includes('const material = dialogMaterial();'), '日程确认弹窗 dialogMaterial() 沉浸材质回退');
  }

  // ---- D. 时间线折叠/历史展开状态 + spinner ----
  {
    const t = src.timeline;
    const fold = slice(t, "}.width(20).height(28).padding(0).key('desktopTimelineFold-' + task.id)",
      '} else {\n          // WebUI timeline.css:154-158');
    need('D', fold.length > 0, '找不到任务折叠钮片段');
    need('D', fold.includes(".accessibilityStateDescription(this.isFolded(task.id) ?\n              $r('app.string.desktop_a11y_section_collapsed') : $r('app.string.desktop_a11y_section_expanded'))"),
      '任务折叠钮缺展开/折叠状态描述');
    need('D', fold.includes(".accessibilityText($r('app.string.desktop_a11y_timeline_fold', task.title)).onClick((): void => { this.fold(task.id); })"),
      '任务折叠钮旧读屏名/点击回退');
    need('D', fold.includes('.focusOnTouch(false).focusBox(desktopFocusBox())'), '任务折叠钮焦点环回退');
    const history = slice(t, "}.key('desktopTimelineTaskHistoryToggle').borderRadius(Radius.M).height(34)",
      'if (this.historyKey === key) {');
    need('D', history.length > 0, '找不到任务历史开关片段');
    need('D', history.includes(".accessibilityStateDescription(this.historyKey === key ?\n        $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))"),
      '任务历史开关缺展开/折叠状态描述');
    need('D', history.includes('.focusOnTouch(false).focusBox(desktopFocusBox())'), '任务历史开关焦点环回退');
    need('D', history.includes(".onClick((): void => { this.historyKey = this.historyKey === key ? '' : key; })"),
      '任务历史开关点击行为回退');
    need('D', t.includes("LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary'))"),
      '时间线讨论/编辑提交中 spinner 未设 label-tertiary');
    need('D', uncoloredSpinners(t).length === 0,
      'TimelinePane 仍有未设色 LoadingProgress：' + uncoloredSpinners(t).join(' | '));
  }

  // ---- E. 反馈弹层类别容器组语义 ----
  {
    const t = src.feedback;
    need('E', t.includes(".accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_feedback_category'))"),
      '反馈类别容器缺 group 可识别语义（accessibilityLevel yes + 组名）');
    need('E', t.includes('.accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r(\'app.string.desktop_feedback_title\'))'),
      '反馈弹层 DIALOG 角色/标题回退');
    need('E', t.includes('.accessibilitySelected(this.category === option.id)'), '反馈分类芯片选中态回退');
    need('E', !/sys\.color\.brand/.test(t), 'FeedbackDialog 不得残留品牌蓝');
  }

  // ---- F. 账户面板首屏加载初始播报 ----
  {
    const t = src.account;
    const appear = slice(t, 'aboutToAppear(): void {', 'aboutToDisappear(): void {');
    need('F', appear.length > 0, '找不到 AccountPane aboutToAppear 片段');
    need('F', appear.includes('this.feedbackChanged();'), 'AccountPane 挂载时未触发首屏反馈检查（首帧加载不播报）');
    need('F', appear.indexOf('this.feedbackChanged();') < appear.indexOf('this.connectWatch();') ||
      appear.indexOf('this.connectWatch();') < 0, 'feedbackChanged 应在挂载初期调用');
    const changed = slice(t, 'private feedbackChanged(): void {', 'aboutToAppear(): void {');
    need('F', changed.includes("this.status.length === 0 && !this.signOutMode"), 'AccountPane 加载态分支回退');
    need('F', changed.includes("this.announceFeedback('loading', $r('app.string.desktop_account_settings_loading'))"),
      'AccountPane 加载态播报文案回退');
    need('F', changed.includes("this.announceFeedback('failure:' + this.failure, this.failure)") &&
      changed.includes("this.announceFeedback('signout', $r('app.string.desktop_account_sign_out_failed'))"),
      'AccountPane 既有失败/退出失败播报回退');
    need('F', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(t),
      'AccountPane 播报送达缺失');
  }

  // ---- G. 文案资源 + 卫生 ----
  for (const key of ['desktop_a11y_section_expanded', 'desktop_a11y_section_collapsed']) {
    const bv = base.get(key);
    const ev = en.get(key);
    need('G', typeof bv === 'string' && bv.length > 0, `base 缺资源 ${key}`);
    need('G', typeof ev === 'string' && ev.length > 0, `en_US 缺资源 ${key}`);
    if (typeof ev === 'string') need('G', !/[\u3400-\u9fff]/.test(ev), `en_US ${key} 含中文`);
  }
  for (const [key, text] of Object.entries(src)) {
    need('G', !/\.accessibilityExpanded\(/.test(text), `${key} 引入了不存在的 accessibilityExpanded`);
  }
  return problems;
}

function runMain() {
  const sources = load();
  const strings = loadStrings();
  const problems = judge(sources, strings);
  if (problems.length > 0) {
    console.log(`❌ check-a11y-followup-5 判红 ${problems.length} 条：`);
    for (const p of problems) console.log('  ✗ ' + p);
    return 1;
  }
  console.log('✓ check-a11y-followup-5 通过：R12-7 独占文件残留 a11y/深色项（隐藏轨迹表/弹窗角色/展开状态/spinner 色/Cordis 色/反馈组/账户首屏播报）锚点齐全');
  return 0;
}

function runSelfTest() {
  const sources = load();
  const strings = loadStrings();
  const baseline = judge(sources, strings);
  if (baseline.length > 0) {
    console.log(`✗ 自检前置失败：基线本应通过，实际 ${baseline.length} 条`);
    for (const p of baseline.slice(0, 10)) console.log('  ✗ ' + p);
    return 1;
  }
  const mutations = [
    ['隐藏轨迹表未禁用后代', (s) => ({ ...s, conversation: s.conversation.replace('.enabled(!this.trajectoryPluginReady)\n', '') }), /\[A\]/],
    ['隐藏轨迹表仍可聚焦', (s) => ({ ...s, conversation: s.conversation.replace('.enabled(!this.trajectoryPluginReady)\n            .focusable(false)\n', '.enabled(!this.trajectoryPluginReady)\n') }), /\[A\]/],
    ['隐藏轨迹表恢复条件 focusable', (s) => ({ ...s, conversation: s.conversation.replace('.enabled(!this.trajectoryPluginReady)\n            .focusable(false)\n', '.enabled(!this.trajectoryPluginReady)\n            .focusable(!this.trajectoryPluginReady)\n') }), /\[A\]/],
    ['隐藏轨迹表未移出 Tab', (s) => ({ ...s, conversation: s.conversation.replace('.tabIndex(this.trajectoryPluginReady ? -1 : 0)\n', '') }), /\[A\]/],
    ['隐藏轨迹表未移出无障碍树', (s) => ({ ...s, conversation: s.conversation.replace(".accessibilityLevel(this.trajectoryPluginReady ? 'no-hide-descendants' : 'auto')\n", '') }), /\[A\]/],
    ['Cordis 标题退回 sys.color.brand', (s) => ({ ...s, conversation: s.conversation.replace(".fontColor($r('app.color.desktop_state_business_primary'))\n                  LoadingProgress().key('desktopCordisPreparing-'", ".fontColor($r('sys.color.brand'))\n                  LoadingProgress().key('desktopCordisPreparing-'") }), /\[B\]/],
    ['Cordis spinner 漏色', (s) => ({ ...s, conversation: s.conversation.replace("LoadingProgress().key('desktopCordisPreparing-' + this.currentPreparingTool()).width(14).height(14)\n                    .color($r('sys.color.font_tertiary'))\n", "LoadingProgress().key('desktopCordisPreparing-' + this.currentPreparingTool()).width(14).height(14)\n") }), /\[B\]/],
    ['准备中 spinner 漏色', (s) => ({ ...s, conversation: s.conversation.replace("LoadingProgress().width(16).height(16)\n                    .color($r('sys.color.font_tertiary'))\n                  Text(desktopConversationTemplate", "LoadingProgress().width(16).height(16)\n                  Text(desktopConversationTemplate") }), /\[B\]/],
    ['historyRepair spinner 漏色', (s) => ({ ...s, conversation: s.conversation.replace("LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')", "LoadingProgress().width(14).height(14).accessibilityLevel('no')") }), /\[B\]/],
    ['会话面板新增漏色 spinner', (s) => ({ ...s, conversation: s.conversation + '\nconst probe = LoadingProgress().width(8).height(8);\n' }), /\[B\]/],
    ['日程目录加载 spinner 漏色', (s) => ({ ...s, schedule: s.schedule.replace("if (this.catalogLoading) { LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')) }", "if (this.catalogLoading) { LoadingProgress().width(18).height(18) }") }), /\[C\]/],
    ['日程搜索 spinner 漏色', (s) => ({ ...s, schedule: s.schedule.replace("LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')).key('desktopScheduleSearchPending')", "LoadingProgress().width(18).height(18).key('desktopScheduleSearchPending')") }), /\[C\]/],
    ['日程保存 spinner 漏色', (s) => ({ ...s, schedule: s.schedule.replace("if (this.busy) { LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')) }", "if (this.busy) { LoadingProgress().width(20).height(20) }") }), /\[C\]/],
    ['日程弹窗丢 ALERT_DIALOG', (s) => ({ ...s, schedule: s.schedule.replace("      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n", '') }), /\[C\]/],
    ['日程弹窗丢标题', (s) => ({ ...s, schedule: s.schedule.replace("      .accessibilityText(row === undefined ? $r('app.string.desktop_schedule_clear') :\n        $r('app.string.desktop_schedule_delete'))\n", '') }), /\[C\]/],
    ['折叠钮丢展开状态', (s) => ({ ...s, timeline: s.timeline.replace("            .accessibilityStateDescription(this.isFolded(task.id) ?\n              $r('app.string.desktop_a11y_section_collapsed') : $r('app.string.desktop_a11y_section_expanded'))\n", '') }), /\[D\]/],
    ['历史开关丢展开状态', (s) => ({ ...s, timeline: s.timeline.replace("      .accessibilityStateDescription(this.historyKey === key ?\n        $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))\n", '') }), /\[D\]/],
    ['时间线 spinner 漏色', (s) => ({ ...s, timeline: s.timeline.replace("LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary'))", "LoadingProgress().width(16).height(16)") }), /\[D\]/],
    ['反馈类别容器丢组语义', (s) => ({ ...s, feedback: s.feedback.replace(".accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_feedback_category'))", ".accessibilityGroup(false).accessibilityText($r('app.string.desktop_feedback_category'))") }), /\[E\]/],
    ['反馈弹层丢 DIALOG 角色', (s) => ({ ...s, feedback: s.feedback.replace('.accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r(\'app.string.desktop_feedback_title\'))', '') }), /\[E\]/],
    ['账户首屏不播报加载', (s) => ({ ...s, account: s.account.replace('    this.feedbackChanged();\n    this.connectWatch();', '    this.connectWatch();') }), /\[F\]/],
    ['账户加载分支回退', (s) => ({ ...s, account: s.account.replace("    if (this.status.length === 0 && !this.signOutMode) {\n      this.announceFeedback('loading', $r('app.string.desktop_account_settings_loading'));\n      return;\n    }\n", '') }), /\[F\]/],
    ['伪 API accessibilityExpanded 注入', (s) => ({ ...s, timeline: s.timeline + '\n.probe { .accessibilityExpanded(true) }\n' }), /\[G\]/]
  ];

  let missed = 0;
  for (const [name, mutate, expect] of mutations) {
    const mutated = mutate({ ...sources });
    const changed = Object.keys(mutated).some((key) => mutated[key] !== sources[key]);
    if (!changed) {
      console.log(`✗ 自检锚点未命中：${name}`);
      missed++;
      continue;
    }
    const result = judge(mutated, strings);
    if (result.length === 0 || !result.some((p) => expect.test(p))) {
      console.log(`✗ 自检变异体未判红：${name}（得到 ${result.length} 条问题）`);
      missed++;
    } else {
      console.log(`✓ 自检判红：${name}`);
    }
  }
  if (missed > 0) {
    console.log(`自检失败：${missed}/${mutations.length} 个变异体未判红或锚点未命中`);
    return 3;
  }
  console.log(`Self-test passed (${mutations.length} mutations).`);
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rc = process.argv.includes('--self-test') ? runSelfTest() : runMain();
  process.exit(rc);
}