// 第 9 轮 R9 非插件视觉/深色 follow-up 门禁（R8-4 非插件项 + R8-8 D8 非插件项）。
// 只读取源码与既有资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 覆盖：
//   R8-4 #1 Timeline 面板框架（DesktopTimelinePane.ets）
//   R8-4 #2 Timeline 概览卡（DesktopTimelineOverview.ets）
//   R8-4 #3 Timeline 进度条（DesktopTimelineProgressBar.ets）
//   R8-4 #4 Timeline 报告子行（DesktopTimelinePane.ets）
//   R8-4 #9/#10 设置-模型添加入口/模式切换（DesktopAddModelProvider.ets）
//   R8-4 #11/#12/#13 终端标题徽标/图标输入框/Guide 卡（DesktopTerminalChrome.ets）
//   R8-4 #17/#19 设置-插件状态色、删除 Provider 取消 outline（SettingsPlugins/DesktopModelProviderRemoval）
//   R8-8 D8-01/02/05/06/08/11/12/13/14/15/16/19/20 非插件暗色迁移
// 边界：D8-03（workspace_status_error 调用点）、D8-04（done 70% 混合）、D8-05 底 8%、
//   D8-06 6%/30% 混合、D8-07 blocked 22% 条纹、D8-18 需新增 color.json 的项保持现状。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ETS = 'entry/src/main/ets/';
const FILES = {
  pane: ETS + 'desktop/DesktopTimelinePane.ets',
  overview: ETS + 'desktop/DesktopTimelineOverview.ets',
  progress: ETS + 'desktop/DesktopTimelineProgressBar.ets',
  ruler: ETS + 'desktop/DesktopTimelineRuler.ets',
  trajectory: ETS + 'desktop/DesktopTrajectoryPane.ets',
  priority: ETS + 'desktop/DesktopTimelinePriorityControl.ets',
  addProvider: ETS + 'view/DesktopAddModelProvider.ets',
  terminal: ETS + 'desktop/DesktopTerminalChrome.ets',
  palette: ETS + 'desktop/DesktopCommandPalette.ets',
  remote: ETS + 'desktop/DesktopRemoteConnection.ets',
  plugins: ETS + 'view/SettingsPlugins.ets',
  removal: ETS + 'view/DesktopModelProviderRemoval.ets',
  mic: ETS + 'desktop/DesktopVoiceSettingsMicrophone.ets',
  prep: ETS + 'desktop/DesktopVoiceSettingsPreparation.ets',
  jobs: ETS + 'desktop/DesktopJobsControl.ets',
  subagents: ETS + 'desktop/DesktopSubagentsControl.ets',
  cloud: ETS + 'desktop/DesktopCloudSyncSettings.ets',
  fileSearch: ETS + 'desktop/DesktopFileSearchSettings.ets',
  schedule: ETS + 'desktop/DesktopSchedulePane.ets',
  files: ETS + 'desktop/DesktopFilesPane.ets',
  base: 'entry/src/main/resources/base/element/color.json',
  dark: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  baseApproval: 'entry/src/main/resources/base/element/desktop_approval_allow_style.json',
  darkApproval: 'entry/src/main/resources/dark/element/desktop_approval_allow_style.json',
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key].includes(needle)) problems.push(`\u2717 ${key}: ${label}`);
  };
  const needRe = (key, re, label) => {
    if (!re.test(t[key])) problems.push(`\u2717 ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key].includes(needle)) problems.push(`\u2717 ${key}: ${label}`);
  };

  // ── A. 资源边界与主题配色 ─────────────────────────────────────────────────────
  {
    for (const tier of ['base', 'dark']) {
      const col = t[tier];
      const checkMark = JSON.parse(col).color.find(item => item.name === 'desktop_file_search_check_mark');
      const expectedMark = tier === 'dark' ? '#3B3B3B' : '#FFFFFF';
      if (checkMark?.value !== expectedMark) {
        problems.push(`✗ A: ${tier} desktop_file_search_check_mark 应为 ${expectedMark}`);
      }
      for (const name of ['desktop_state_error_background_strong', 'desktop_state_success_primary',
        'desktop_state_warn_primary', 'desktop_state_warn_label', 'desktop_state_business_primary',
        'desktop_state_business_background', 'desktop_state_success_background',
        'desktop_state_error_primary', 'desktop_hairline_l1', 'desktop_hairline_l3']) {
        if (!col.includes(`"name": "${name}"`)) problems.push(`\u2717 A: ${tier} 缺少既有令牌 ${name}`);
      }
      const surf = t[tier + 'Surface'];
      for (const name of ['desktop_surface_hover_danger', 'desktop_surface_hover', 'desktop_surface_layer1',
        'desktop_surface_layer3', 'desktop_surface_warn_tertiary',
        'desktop_surface_label_primary_foreground', 'desktop_surface_shadow_panel']) {
        if (!surf.includes(`"name": "${name}"`)) problems.push(`\u2717 A: ${tier} 缺少既有表面令牌 ${name}`);
      }
      const approval = t[tier + 'Approval'];
      for (const name of ['desktop_approval_primary_fill', 'desktop_approval_primary_ink']) {
        if (!approval.includes(`"name": "${name}"`)) problems.push(`\u2717 A: ${tier} 缺少既有审批令牌 ${name}`);
      }
    }
  }

  // ── B. R8-4 #1 Timeline 面板框架 ─────────────────────────────────────────────
  {
    need('pane', "const DESKTOP_TL_TAB_COUNT_FONT = 9.75;", '页签计数 9.75 常量（.75em）');
    need('pane', "const DESKTOP_TL_TAB_COUNT_LINE = 10;", '页签计数 lineHeight 10');
    need('pane', 'Text(String(count)).fontSize(DESKTOP_TL_TAB_COUNT_FONT).lineHeight(DESKTOP_TL_TAB_COUNT_LINE)',
      '页签计数使用 9.75/10');
    need('pane', "Text($r('app.string.desktop_timeline_title')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Bold)",
      '面板标题 13/700');
    need('pane', "Text($r('app.string.desktop_timeline_panel_guide')).fontSize(Fs.MICRO)",
      '面板说明 11');
    need('pane', ".key('desktopTimelinePanelHeader').width('100%').alignItems(HorizontalAlign.Start).padding({ bottom: 8 })",
      '头部块补 8 间距（与外层 space 8 合计 16）');
    need('pane', ".key('desktopTimelinePane').width('100%').height('100%')\n      .padding({ left: 16, right: 16, top: 16, bottom: 16 })",
      '面板根 padding 16');
  }

  // ── C. R8-4 #2 Timeline 概览卡 ──────────────────────────────────────────────
  {
    need('overview', 'const DESKTOP_TL_OVERVIEW_TITLE_FONT = 12.35;', '标题 12.35');
    need('overview', 'const DESKTOP_TL_OVERVIEW_STATS_FONT = 10;', '统计 10');
    needRe('overview',
      /Text\(\$r\('app\.string\.desktop_timeline_metric_progress'\)\)\.fontSize\(DESKTOP_TL_OVERVIEW_TITLE_FONT\)\s*\n\s*\.lineHeight\(DESKTOP_TL_OVERVIEW_TITLE_LINE\)/,
      '标题 12.35/17.3');
    needRe('overview',
      /Text\(desktopTimelineStatus\(this\.tree\?\.status \?\? 'pending'\)\)\.fontSize\(Fs\.MICRO\)\s*\n\s*\.lineHeight\(DESKTOP_TL_OVERVIEW_TAG_LINE\)[^\n]*\n\s*\.fontWeight\(FontWeight\.Medium\)\.fontColor\(this\.statusInk\(\)\)\s*\n\s*\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)\.borderRadius\(Radius\.PILL\)/,
      '状态 Tag 11/17/500 + p1/8 + 胶囊');
    need('overview', "if (status === 'active') { return $r('app.color.desktop_state_business_primary'); }", '状态 Tag info 字色');
    need('overview', "if (status === 'done') { return $r('app.color.desktop_state_success_primary'); }", '状态 Tag success 字色');
    need('overview', "if (status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }", '状态 Tag warn 字色');
    need('overview', "if (status === 'active') { return $r('app.color.desktop_state_business_background'); }", '状态 Tag info 底');
    need('overview', "if (status === 'done') { return $r('app.color.desktop_state_success_background'); }", '状态 Tag success 底');
    need('overview', "if (status === 'blocked') { return $r('app.color.desktop_surface_warn_tint'); }", '状态 Tag warn 底');
    need('overview', "if (status === 'retired') { return $r('sys.color.font_tertiary'); }", '状态 Tag retired 字色');
    need('overview', "return $r('app.color.composer_selector_fill');", '状态 Tag neutral 底 bg-module-platform');
    needRe('overview', /Row\(\{ space: 14 \}\) \{[\s\S]{0,900}?\.lineHeight\(DESKTOP_TL_OVERVIEW_PERCENT_LINE\)\.letterSpacing\(-0\.84\)/,
      '百分比行 gap 14 + 28/34/-0.03em');
    need('overview', "Span(desktopTimelinePercent(this.tree?.progress ?? 0, this.decimals)).fontSize(28)", '百分比 28');
    need('overview', "Span('%').fontSize(16)", '% 16');
    need('overview', '.key(\'desktopTimelineTreeLeaves\').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)', '统计字号 10');
    need('overview', "}.width('100%').margin({ top: 12 })", '统计行 margin-top 12');
    need('overview', ".padding({ left: 16, right: 16, top: 14, bottom: 14 })", '卡内距 14/16');
    need('overview', '.borderRadius(Radius.M)', '卡圆角 12');
    need('overview', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", '卡描边 border-l1');
    need('overview', "}.width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 16 })", '标题行顶对齐 + 下边距 16');
    need('overview', "Span('\\u200A').fontSize(16).accessibilityLevel('no') // 1px 间距（timeline.css:91）", '百分比 % 前 1px 间距（R11-3）');
  }

  // ── D. R8-4 #3 / R8-8 D8-07 Timeline 进度条 ──────────────────────────────────
  {
    need('progress', "if (this.status === 'done') { return $r('app.color.workspace_timeline_done'); }", '非分段 done 绿');
    need('progress', "if (this.status === 'active') { return $r('app.color.desktop_state_business_primary'); }", '非分段 active business');
    need('progress', "if (this.status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }", '非分段 blocked warn');
    need('progress', "return $r('sys.color.font_secondary');", '非分段 pending/paused secondary');
    need('progress', "this.Segment('active', this.parts.active.fraction, $r('app.color.desktop_state_business_primary'))", '分段 active business');
    need('progress', "this.Segment('pending', this.parts.pending.fraction, $r('app.color.workspace_canvas'))", '分段 pending bg-base');
    need('progress', "this.Segment('blocked', this.parts.blocked.fraction, $r('app.color.workspace_canvas'))", '分段 blocked bg-base');
    need('progress', ".backgroundColor($r('app.color.desktop_surface_layer1'))", '轨道 bg-layer-1');
    need('progress', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", '轨道 0.5 border-l1');
    absent('progress', "sys.color.brand", '不得残留 sys.color.brand');
  }

  // ── E. R8-8 D8-06 Timeline 报告子行 ─────────────────────────────────────────
  {
    need('pane', 'private levelColor(level: number): Resource {', '报告行层级色 helper');
    needRe('pane',
      /private levelColor\(level: number\): Resource \{[\s\S]{0,620}?case 0: return \$r\('app\.color\.desktop_chart_messages'\);[\s\S]{0,160}?case 1: return \$r\('app\.color\.desktop_state_success_primary'\);[\s\S]{0,160}?case 2: return \$r\('app\.color\.desktop_state_done_primary'\);[\s\S]{0,160}?case 3: return \$r\('app\.color\.desktop_state_warn_primary'\);[\s\S]{0,160}?case 4: return \$r\('app\.color\.desktop_state_error_primary'\);/,
      '层级色映射与 Ruler 一致');
    need('pane', "Circle({ width: 6, height: 6 }).fill(this.levelColor(report.level)).accessibilityLevel('no')", '报告行 6px 层级圆点');
    need('pane', "fontSize(DESKTOP_TL_REPORT_TIME_FONT)", '报告行时间 .8em');
    need('pane', "Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)\n          .colorFilter($r('sys.color.font_secondary'))",
      '报告行 14px 尾部 chevron');
    need('pane', ".constraintSize({ minHeight: 38 }).padding(0).borderRadius(Radius.M)", '报告行 minHeight 38 / r12');
    need('pane', ".borderWidth({ left: 3, top: 0.5, right: 0.5, bottom: 0.5 })\n      .borderColor({ left: this.levelColor(report.level), top: this.levelBorder(report.level),\n        right: this.levelBorder(report.level), bottom: this.levelBorder(report.level) })",
      '报告行左 3px 等级竖条 + 30% 等级描边');
    need('pane', "this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)", '报告行 6%/12% 等级底（R14 R-04/P-07）');
    need('pane', ".padding({ left: 10, right: 10, top: 8, bottom: 8 })", '报告行 8/10 内距');
    absent('pane', "Text(this.time(report.end)).fontSize(Fs.MICRO)", '报告行时间不得回退 Fs.MICRO');
  }

  // ── F. R8-8 D8-05 Timeline 优先级 ───────────────────────────────────────────
  {
    need('priority', "if (this.current === 'P2') { return $r('app.color.desktop_state_business_primary'); }", 'P2 business-primary');
    absent('priority', 'sys.color.brand', 'PriorityControl 不得残留 sys.color.brand');
    need('pane', "if (head === 'P0') { return $r('app.color.desktop_state_error_primary'); }", '任务 P0 error-primary');
    need('pane', "if (head === 'P1') { return $r('app.color.desktop_state_warn_primary'); }", '任务 P1 warn-primary');
    need('pane', "if (head === 'P2') { return $r('app.color.desktop_state_business_primary'); }", '任务 P2 business-primary');
    absent('pane', "Text(task.priority).fontSize(Fs.MICRO).fontColor($r('sys.color.brand'))", '任务优先级不得残留 sys.color.brand');
    need('pane', ".padding({ left: 5, right: 5, top: 1, bottom: 1 }).borderRadius(4)", '任务优先级 p1/5 r4');
    need('pane', ".backgroundColor(this.taskPriorityBackground(task.priority))", '任务优先级 8% 底');
  }

  // ── G. R8-4 #9/#10 AddModelProvider 卡片/虚线条/分段控件 ──────────────────────
  {
    need('addProvider', ".padding({ top: 14, bottom: 14, left: 16, right: 16 }).borderRadius(Radius.XL)\n      .backgroundColor($r('app.color.composer_selector_fill'))",
      '添加卡 r20 + bg-module-platform');
    need('addProvider', ".width('100%').height(44)\n          .border({ width: 1, style: BorderStyle.Dashed, color: $r('app.color.desktop_hairline_l3') }).borderRadius(Radius.XL)",
      '虚线入口 r20 + border-l3');
    need('addProvider', ".backgroundColor(this.addHovered && this.openEnabled() ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      '虚线入口可用时才显示悬停底色');
    need('addProvider', ".padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))", '分段轨道 p4/r12/hover 底');
    need('addProvider', ".key(key).id(key).height(28).padding({ left: 16, right: 16 }).borderRadius(Radius.S)", '分段按钮 h28/p16/r8');
    need('addProvider', ".fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI SegmentedControl .tab 13/20\n        .fontWeight(FontWeight.Medium)",
      '分段按钮 13/20/500');
    need('addProvider', ".backgroundColor(this.activeMode() === mode ? $r('app.color.desktop_surface_layer1') : Color.Transparent)",
      '分段选中 layer1 指示条');
    need('addProvider', ".shadow(this.activeMode() === mode ? { radius: 16, color: $r('app.color.desktop_surface_shadow_panel'), offsetX: 0, offsetY: 4 }",
      '分段选中 soft 阴影（既有 panel 阴影令牌）');
    absent('addProvider', "borderRadius(Radius.L)", '添加入口不得回退 Radius.L');
    absent('addProvider', "borderRadius(7)", 'ModeButton 不得回退 r7');
  }

  // ── H. R8-4 #11-#13 / D8-20 TerminalChrome ──────────────────────────────────
  {
    need('terminal', "Image($r('app.media.dsh_compaction_api_outline')).width(16).height(16)\n        .colorFilter($r('sys.color.font_primary'))",
      '标题图标随主题 label-primary');
    need('terminal', ".fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17\n          .fontWeight(FontWeight.Medium)",
      '徽标 11/17/500');
    need('terminal', ".padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)", '徽标 p1/8 胶囊');
    absent('terminal', '.height(24).padding({ left: 8, right: 8 })', '徽标不得回退固定高度 24');
    need('terminal', ".lineHeight(20) // token-exempt: WebUI TerminalTitle .name 继承 13/20", '重命名输入框自然高度 20');
    need('terminal', ".backgroundColor($r('app.color.desktop_surface_layer1')).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })",
      '重命名输入框 bg-layer-1 + border-l3');
    absent('terminal', '.flexShrink(1).height(23)', '重命名输入框不得回退 height 23');
    need('terminal', "Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)\n        .colorFilter($r('sys.color.font_tertiary'))",
      'chevron label-tertiary');
    need('terminal', ".key(this.createKey).width('100%').height(this.guideHeight).padding(0).borderRadius(Radius.XL)", 'Guide 按钮铺满自适应高度');
    need('terminal', ".padding({ left: 20, right: 20, top: 14, bottom: 14 })", 'Guide 内容 14/20 内距');
    need('terminal', ".constraintSize({ minHeight: 56 })", 'Guide min-height 56');
    need('terminal', "LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary'))", '加载圈 label-tertiary');
    absent('terminal', 'sys.color.brand', 'TerminalChrome 不得残留 sys.color.brand');
    // D8-03 / R10-1：关闭确认改 WebUI primary 黑/白 + 反色前景 + hover（不再白字压红底）。
    need('terminal', ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))\n          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')\n            : $r('app.color.desktop_action_fill'))",
      'D8-03 终端关闭确认 primary 黑/白 + 反色前景 + hover');
    absent('terminal', 'Color.White', 'TerminalChrome 关闭确认不得回退白字压红底');
    absent('terminal', 'workspace_status_error', 'TerminalChrome 不得残留 workspace_status_error');
    need('terminal', '.focusBox(desktopFocusBox()).focusOnTouch(false)', 'Guide 焦点环保留');
  }

  // ── I. R8-4 #17 SettingsPlugins / R8-8 D8-15 CloudSync ──────────────────────
  {
    if (count(t.plugins, "$r('app.color.desktop_state_success_primary')") !== 3) {
      problems.push('\u2717 plugins: SettingsPlugins 状态色应为 3 处 desktop_state_success_primary');
    }
    absent('plugins', 'sys.color.confirm', 'SettingsPlugins 不得残留 sys.color.confirm');
    if (count(t.cloud, "$r('app.color.desktop_state_success_primary')") !== 4) {
      problems.push('\u2717 cloud: CloudSyncSettings 成功态应为 4 处 desktop_state_success_primary');
    }
    absent('cloud', 'sys.color.confirm', 'CloudSyncSettings 不得残留 sys.color.confirm');
  }

  // ── J. R8-4 #19 ModelProviderRemoval 取消按钮 outline ───────────────────────
  {
    need('removal', ".key('desktopModelProviderRemovalCancel').defaultFocus(true).height(36).borderRadius(Radius.M)",
      '取消钮默认焦点/几何保留');
    need('removal', ".backgroundColor(this.cancelHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      '取消钮透明底 + hover 底');
    need('removal', ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })", '取消钮 0.5 border-l3');
    need('removal', ".fontColor($r('sys.color.font_primary'))", '取消钮 label-primary');
    need('removal', '@State private cancelHovered: boolean = false;', '取消钮 hover 状态');
  }

  // ── K. R8-8 D8 非插件暗色迁移 ───────────────────────────────────────────────
  {
    need('palette', "return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');",
      '命令面板危险 hover 底（PopupSelectView 透明 / 旧视图危险底）');
    need('palette', '.backgroundColor(this.errorStripFill())', '命令面板错误条接入 errorStripFill');
    absent('palette', 'desktop_error_background', '命令面板不得残留 desktop_error_background');

    need('remote', ".backgroundColor($r('app.color.desktop_state_error_background_strong'))", '远程连接错误底 state-error 10%');
    absent('remote', 'desktop_error_background', '远程连接不得残留 desktop_error_background');
    // R8-2 F 项不回退
    if (count(t.remote, "backgroundColor($r('app.color.desktop_surface_warn_tertiary'))") !== 2) {
      problems.push('\u2717 remote: warn 提示底应保持 2 处（R8-2 F）');
    }
    // R51 F08：warn 描边改 0.5 hairline 语义档 desktop_state_warn_border；次数仍锁 2，旧 warn_primary 实芯描边必须判红。
    if (count(t.remote, ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })") !== 2) {
      problems.push('\u2717 remote: warn 描边应保持 2 处（R8-2 F）');
    }
    if (t.remote.includes(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })")) {
      problems.push('\u2717 remote: warn 描边回退为旧 desktop_state_warn_primary（R51 F08）');
    }

    need('ruler', ".fontColor($r('app.color.desktop_state_business_primary')).position({ x: 0, y: 2 }).hitTestBehavior(HitTestMode.None)",
      'Ruler 当前时间 business-primary');
    need('trajectory', ".backgroundColor($r('app.color.desktop_state_business_primary')).opacity(1).hitTestBehavior(HitTestMode.None)",
      'Trajectory 播放头 business-primary');
    absent('ruler', 'sys.color.brand', 'Ruler 不得残留 sys.color.brand');
    absent('trajectory', 'sys.color.brand', 'TrajectoryPane 不得残留 sys.color.brand');

    need('mic', ".backgroundColor(segment < this.level ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_hairline_l1'))",
      '麦克风电平 success/hairline_l1');
    absent('mic', 'sys.color.brand', '麦克风不得残留 sys.color.brand');
    if (count(t.mic, "$r('app.color.workspace_status_error')") !== 0) {
      problems.push('\u2717 mic: R10-1 旧调用点迁移后不得残留 workspace_status_error');
    }
    need('mic', "Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))",
      '设备不可用提示取 state-error-primary');
    if (count(t.mic, "$r('app.color.desktop_state_error_primary')") !== 2) {
      problems.push('\u2717 mic: 错误色应恰有 2 处 desktop_state_error_primary（预览错误 + 设备不可用）');
    }
    need('prep', ".color($r('app.color.desktop_state_business_primary')).key('desktopVoiceDownloadProgress-'", '下载进度 business-primary');
    absent('prep', 'sys.color.brand', 'VoicePreparation 不得残留 sys.color.brand');

    need('jobs', "if (state === JobDot.ONGOING) { return $r('sys.color.font_tertiary'); }", '任务运行点 label-tertiary');
    need('jobs', "if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }", '任务警告点 warn-primary');
    absent('jobs', 'sys.color.brand', 'JobsControl 不得残留 sys.color.brand');
    absent('jobs', 'sys.color.warning', 'JobsControl 不得残留 sys.color.warning');
    need('subagents', "return this.row.status === 'running' ? $r('sys.color.font_tertiary') :", '子代理行运行点 label-tertiary');
    need('subagents', "Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')",
      '团队失败点 warn-primary');
    need('subagents', "if (this.task.status === 'in_progress') { return $r('sys.color.font_tertiary'); }", '任务运行点 label-tertiary');
    absent('subagents', 'sys.color.brand', 'SubagentsControl 不得残留 sys.color.brand');
    absent('subagents', 'sys.color.warning', 'SubagentsControl 不得残留 sys.color.warning');

    // FilesBody.module.css .ruleCheck 与原版 Chromium 深浅主题采样。
    needRe('fileSearch', /Checkbox\(\{ name: checkKey \}\)\.key\(checkKey\)\.width\(14\)\.height\(14\)\.padding\(0\)\s*\.margin\(0\)/,
      '文件搜索复选框 14×14 且边距归零');
    need('fileSearch', '.width(16).height(16).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)',
      '文件搜索复选框 16×16 居中占位');
    need('fileSearch', ".shape(CheckBoxShape.ROUNDED_SQUARE).selectedColor($r('app.color.desktop_state_business_primary'))",
      '文件搜索复选框选中底 business-primary');
    need('fileSearch', ".mark({ strokeColor: $r('app.color.desktop_file_search_check_mark') })", '文件搜索复选框勾选色随主题');
    // R55-5 B-07（WebUI FilesBody.module.css:435-444 `.rule` / .addRule）：输入框未聚焦描边为 border-l3（desktop_hairline_l3）。
    need('fileSearch', ".borderColor(this.inputFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l3'))",
      '文件搜索聚焦边 business-primary，未聚焦 hairline-l3');
    absent('fileSearch', 'sys.color.comp_divider', 'FileSearchSettings 不得残留系统 comp_divider');
    absent('fileSearch', 'sys.color.brand', 'FileSearchSettings 不得残留 sys.color.brand');

    needRe('files',
      /private FileNote\(row: DesktopFileNavigatorRow\) \{[\s\S]{0,260}?\.fontSize\(Fs\.CAPTION\)\.lineHeight\(DESKTOP_TYPE_BADGE_LINE\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
      '文件提示行（含失败说明）label-tertiary');
    need('files', "Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label')).width('100%')",
      '分隔预览提示 warn-label');
    need('files', ".width('100%').padding(16).backgroundColor($r('app.color.desktop_surface_warn_tertiary'))",
      '分隔/工作簿问题块 warning 底');
    need('files', ".id('desktopFilePreviewError').fontSize(desktopSecondaryFontSize(this.typography.textSize))", '预览错误 secondary 字号');
    need('files', ".fontColor($r('app.color.desktop_surface_label_secondary')).textAlign(TextAlign.Center)", '预览错误 secondary 居中');
    absent('files', 'sys.color.warning', 'DesktopFilesPane 不得残留 sys.color.warning');

    need('schedule', ".fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))",
      '日程页签选中 business/未选 label-tertiary（R11-3 修正 R9-9 回归）');
    // R11-3（D10-15）：日程筛选页签 active 底为 interactive-bg-hover（desktop_surface_hover），非系统 comp_background_tertiary。
    need('schedule', ".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)", '日程筛选页签选中底 hover 令牌');
    absent('schedule', 'sys.color.comp_background_tertiary', '日程筛选页签不得残留系统 tertiary 底');
    // R12-1 #8：选中底线改为 2px 圆角 Row + offset y1 外探 0.5 底线（Timeline Tab 既有写法）。
    need('schedule', "if (selected) {\n          Row().width('100%').height(2).borderRadius(2)",
      '日程页签选中底线 2px 圆角 Row');
    need('schedule', ".backgroundColor($r('app.color.desktop_state_business_primary')).offset({ y: 1 })",
      '日程页签底线 business-primary 并外探底线');
    absent('schedule', 'sys.color.brand', 'SchedulePane 不得残留 sys.color.brand');
  }

  // ── L. 未改/待 lead 项与非插件范围不回退 ──────────────────────────────────────
  {
    // D8-04 完成点已由新令牌 desktop_timeline_done_status（70% 混合）承载；
    // 其余状态按 StateDot 语义迁移。
    need('pane', "if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }", 'D8-04 done 点 70% 混色令牌');
    absent('pane', 'sys.color.brand', 'TimelinePane 不得残留 sys.color.brand');
    // 概览卡 3% 状态底、报告行 6%/30% 混合、blocked 22% 条纹由新令牌承载。
    need('overview', "if (status === 'retired') { return Color.Transparent; }", 'retired 状态 Tag 无底保持');
    need('overview', ".backgroundColor(this.statusBackground())", '概览卡 3% 状态底');
    // R10-2 #15 / D10-17：blocked 段固定 3px/3px（6px 节距）条纹；比例 stop 由实测宽度换算（stripeStops），
    // 不再写死 0.04/0.08（会随条宽伸缩）。
    need('progress', ".linearGradient(id === 'blocked' ? { angle: 135, repeating: true, colors: this.stripeStops() } : undefined)",
      'blocked 条纹走 stripeStops（固定节距）');
    need('progress', "const stripe: ResourceColor = $r('app.color.desktop_timeline_blocked_stripe');", 'blocked 条纹第一色（22% 混色令牌）');
    need('progress', "const canvas: ResourceColor = $r('app.color.workspace_canvas');", 'blocked 条纹第二色 bg-base');
    need('progress', "const length = Math.max(1, (this.stripeWidth + this.thickness) * Math.SQRT1_2);", '条纹节距按渐变线长换算');
    need('progress', "const half = Math.min(0.5, 3 / length);\n    const full = Math.min(1, 6 / length);", '固定 3px/6px 节距');
    need('progress', "return [[stripe, 0], [stripe, half], [canvas, half], [canvas, full]];", 'stripeStops 返回值');
    need('progress', ".onAreaChange((_old: Area, area: Area): void => {\n          if (id === 'blocked') {", 'blocked 段实测宽度');
    absent('progress', "0.04], [$r('app.color.workspace_canvas'), 0.04], [$r('app.color.workspace_canvas'), 0.08]", '不得回退比例 stop 0.04/0.08');
    // R8-2 B 项 Ruler 层级/焦点环不回退
    if (count(t.ruler, 'focusBox(desktopFocusBox())') !== 6) {
      problems.push('\u2717 ruler: R8-2 B 项焦点环应保持 6 处');
    }
    // R8-4 已对齐项不回退：AddProvider 卡片 14/16 内距；Terminal Guide 外框。
    need('addProvider', ".padding({ top: 14, bottom: 14, left: 16, right: 16 })", '添加入口内距不回退');
    need('terminal', "Image($r('app.media.dsh_compaction_api_outline')).width(16).height(16)", '终端图标尺寸不回退');
    // 不改 ImmersiveMaterialKit/dialogMaterial（保持引用存在）
    need('pane', "import { dialogMaterial } from 'platform';", 'TimelinePane dialogMaterial 导入保留');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R9 非插件视觉/深色 follow-up（R8-4 非插件项 + R8-8 D8 非插件项）');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['pane', (t) => t.replace('const DESKTOP_TL_TAB_COUNT_FONT = 9.75;', 'const DESKTOP_TL_TAB_COUNT_FONT = 11;'), /页签计数 9\.75/],
    ['pane', (t) => t.replace('.fontWeight(FontWeight.Bold)', '.fontWeight(FontWeight.Medium)'), /面板标题 13\/700/],
    ['pane', (t) => t.replace(".padding({ left: 16, right: 16, top: 16, bottom: 16 })", '.padding(10)'), /面板根 padding 16/],
    ['pane', (t) => t.replace("if (head === 'P2') { return $r('app.color.desktop_state_business_primary'); }", "if (head === 'P2') { return $r('sys.color.brand'); }"), /任务 P2 business-primary/],
    ['pane', (t) => t.replace(".constraintSize({ minHeight: 38 }).padding(0).borderRadius(Radius.M)", '.padding(0).borderRadius(Radius.S)'), /报告行 minHeight 38/],
    ['pane', (t) => t.replace(".borderWidth({ left: 3, top: 0.5, right: 0.5, bottom: 0.5 })", ".borderWidth({ left: 0, top: 0.5, right: 0.5, bottom: 0.5 })"), /左 3px 等级竖条/],
    ['pane', (t) => t.replace("if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }", "if (status === 'done') { return $r('sys.color.brand'); }"), /D8-04 done 点/],
    ['pane', (t) => t.replace(".backgroundColor(this.taskPriorityBackground(task.priority))", ''), /任务优先级 8% 底/],
    ['overview', (t) => t.replace(".backgroundColor(this.statusBackground())", ''), /概览卡 3% 状态底/],
    ['progress', (t) => t.replace("$r('app.color.desktop_timeline_blocked_stripe')", "$r('app.color.workspace_panel')"), /blocked 22% 条纹|blocked 条纹/],
    ['overview', (t) => t.replace('const DESKTOP_TL_OVERVIEW_STATS_FONT = 10;', 'const DESKTOP_TL_OVERVIEW_STATS_FONT = 11;'), /统计 10/],
    ['overview', (t) => t.replace('.borderRadius(Radius.M)', '.borderRadius(Radius.S)'), /卡圆角 12/],
    ['overview', (t) => t.replace("if (status === 'blocked') { return $r('app.color.desktop_surface_warn_tint'); }", "if (status === 'blocked') { return $r('app.color.composer_selector_fill'); }"), /状态 Tag warn 底/],
    ['overview', (t) => t.replace(".key('desktopTimelineTreeLeaves').fontSize(DESKTOP_TL_OVERVIEW_STATS_FONT)", ".key('desktopTimelineTreeLeaves').fontSize(Fs.MICRO)"), /统计字号 10/],
    ['progress', (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_layer1'))", ".backgroundColor($r('app.color.workspace_selection'))"), /轨道 bg-layer-1/],
    ['progress', (t) => t.replace("if (this.status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }", "if (this.status === 'blocked') { return $r('app.color.workspace_selection'); }"), /非分段 blocked warn/],
    ['addProvider', t => t.replace('this.addHovered && this.openEnabled()', 'this.addHovered'), /虚线入口可用/],
    ['addProvider', (t) => t.replace('borderRadius(Radius.XL)\n      .backgroundColor($r(\'app.color.composer_selector_fill\'))', 'borderRadius(Radius.L)\n      .backgroundColor($r(\'sys.color.background_secondary\'))'), /添加卡 r20/],
    ['addProvider', (t) => t.replace(".padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))", ".padding(3).borderRadius(10).backgroundColor($r('app.color.workspace_selection'))"), /分段轨道 p4\/r12/],
    ['terminal', (t) => t.replace(".fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17", '.fontSize(Fs.CAPTION).lineHeight(18)'), /徽标 11\/17\/500/],
    ['terminal', (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_layer1')).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })", ".backgroundColor($r('app.color.workspace_canvas')).border({ width: 0.5, color: $r('app.color.workspace_border') })"), /重命名输入框 bg-layer-1/],
    ['terminal', (t) => t.replace(".constraintSize({ minHeight: 56 })", ''), /Guide min-height 56/],
    ['terminal', (t) => t.replace("LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary'))", "LoadingProgress().width(14).height(14).color($r('sys.color.brand'))"), /加载圈 label-tertiary/],
    ['plugins', (t) => t.replace("$r('app.color.desktop_state_success_primary')", "$r('sys.color.confirm')"), /desktop_state_success_primary|sys\.color\.confirm/],
    ['cloud', (t) => t.replace("$r('app.color.desktop_state_success_primary')", "$r('sys.color.confirm')"), /desktop_state_success_primary|sys\.color\.confirm/],
    ['removal', (t) => t.replace(".backgroundColor(this.cancelHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent)", '.backgroundColor(Color.Transparent)'), /取消钮透明底/],
    ['palette', (t) => t.replace("return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');", "return $r('app.color.desktop_error_background');"), /命令面板/],
    ['palette', (t) => t.replace("return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');", "return $r('app.color.desktop_surface_hover_danger');"), /命令面板/],
    ['palette', (t) => t.replace("return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');", "return this.popupSelectView() ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover_danger');"), /命令面板/],
    ['remote', (t) => t.replace(".backgroundColor($r('app.color.desktop_state_error_background_strong'))", ".backgroundColor($r('app.color.desktop_error_background'))"), /远程连接错误底/],
    ['remote', (t) => t.replace(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })"), /remote: warn 描边/],
    ['ruler', (t) => t.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')"), /Ruler 不得残留|Ruler 当前时间/],
    ['priority', (t) => t.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')"), /P2 business-primary|PriorityControl/],
    ['mic', (t) => t.replace("$r('app.color.desktop_state_success_primary') : $r('app.color.desktop_hairline_l1')", "$r('sys.color.brand') : $r('app.color.workspace_border')"), /麦克风电平/],
    ['prep', (t) => t.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')"), /下载进度 business-primary/],
    ['jobs', (t) => t.replace("if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }", "if (state === JobDot.WARNING) { return $r('sys.color.warning'); }"), /任务警告点/],
    ['subagents', (t) => t.replace("Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')", "Circle().width(7).height(7).fill($r('sys.color.warning')).accessibilityLevel('no')"), /团队失败点/],
    ['fileSearch', (t) => t.replace(".selectedColor($r('app.color.desktop_state_business_primary'))",
      ".selectedColor($r('app.color.desktop_approval_primary_fill'))"), /文件搜索复选框选中底/],
    ['fileSearch', (t) => t.replace('desktop_file_search_check_mark', 'desktop_surface_label_primary_foreground'), /文件搜索复选框勾选/],
    ['fileSearch', (t) => t.replace('.width(16).height(16).justifyContent(FlexAlign.Center)',
      '.width(14).height(14).justifyContent(FlexAlign.Center)'), /文件搜索复选框 16×16/],
    ['fileSearch', (t) => t.replace('.margin(0)', ''), /文件搜索复选框 14×14/],
    ['dark', (t) => t.replace('#3B3B3B', '#FFFFFF'), /desktop_file_search_check_mark/],
    ['fileSearch', (t) => t.replace("$r('app.color.desktop_hairline_l3'))\n      if (this.invalid.length", "$r('sys.color.comp_divider'))\n      if (this.invalid.length"), /文件搜索聚焦边|不得残留系统 comp_divider/],
    ['terminal', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_primary_foreground'))\n          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')\n            : $r('app.color.desktop_action_fill'))", "fontColor(Color.White).backgroundColor($r('app.color.workspace_status_error'))"), /D8-03 终端关闭确认|不得回退白字压红底|不得残留 workspace_status_error/],
    ['mic', (t) => t.replace("Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))", "Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.workspace_status_error'))"), /设备不可用提示|不得残留 workspace_status_error/],
    ['files', (t) => t.replace(".width('100%').padding(16).backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", ".width('100%').padding(16)"), /分隔\/工作簿问题块 warning 底/],
    ['files', (t) => t.replace("Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label')).width('100%')", "Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('sys.color.warning')).width('100%')"), /分隔预览提示/],
    ['files', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_tertiary'))\n      .width('100%')\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })", ".fontColor($r('app.color.desktop_surface_label_secondary'))\n      .width('100%')\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })"), /文件提示行（含失败说明）label-tertiary/],
    ['files', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_tertiary'))\n      .width('100%')\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })", ".fontColor(row.note === 'failed' ? $r('sys.color.font_tertiary') : $r('sys.color.font_secondary'))\n      .width('100%')\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })"), /文件提示行（含失败说明）label-tertiary/],
    ['schedule', (t) => t.replace(".fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))", ".fontColor(selected ? $r('sys.color.brand') : $r('sys.color.font_secondary'))"), /日程页签选中/],
    ['schedule', (t) => t.replace(".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)", ".backgroundColor(this.filter === item ? $r('sys.color.comp_background_tertiary') : Color.Transparent)"), /日程筛选页签选中底/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`\u2717 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    const hits = judge(mutated);
    if (!hits.some((p) => expect.test(p))) {
      console.error(`\u2717 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}
