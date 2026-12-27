#!/usr/bin/env node
// 会话面板输入卡回退底色与 business 交互蓝门禁（2026-12-16 任务 U）：
// 1. 钉住 desktop_surface_layer2（= WebUI `--dsw-specific-input-major`）与
//    desktop_state_business_primary（= WebUI `--dsw-alias-state-business-primary`）的 base+dark 取值。
// 2. 钉住 DesktopConversationPane.ets 中已确认的 WebUI 语义对应点：
//    · 输入卡非 tabBar 材质回退底色取 desktop_surface_layer2（InputBar.module.css:71；
//      design-platform.css:317,471），保留 inTabBar 材质分支；
//    · 视图页签激活字色与 2px 下划线、会话分节拖入插入线取 desktop_state_business_primary
//      （ConversationRoot.module.css:276-285；SessionPanel.module.css:173-190）；
//    · 输入卡拖入描边取 desktop_state_business_primary（R15 D15-10/V15-06 收口；WebUI 输入卡拖入是
//      全屏 DropOverlay 蒙层不画卡边，原生以 business 品牌蓝近似投放目标高亮，不再用 sys.color.brand）；
//    · 品牌主按钮（提交钮材质 tint / 非材质回退）仍取 sys.color.brand，不得被本次替换波及。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCE_FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};
const PANE = 'entry/src/main/ets/desktop/DesktopConversationPane.ets';
const DOCK_FILES = {
  todoDock: 'entry/src/main/ets/desktop/DesktopTodoDock.ets',
  queueDock: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
};
const EXPECTED = [
  ['desktop_surface_layer2', '#FFFFFF', '#2C2C2E',
    'design-platform.css:317,471 --dsw-specific-input-major（亮 bluish-00 白 / 暗 bluish-850 #2C2C2E）'],
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF',
    'design-platform.css:280,435 --dsw-alias-state-business-primary（亮 deepseek-500 / 暗 deepseek-400）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function sliceOf(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function judge(texts) {
  const problems = [];
  const base = new Map([
    ...colorMap(texts.baseColor, problems, RESOURCE_FILES.baseColor),
    ...colorMap(texts.baseSurface, problems, RESOURCE_FILES.baseSurface),
  ]);
  const dark = new Map([
    ...colorMap(texts.darkColor, problems, RESOURCE_FILES.darkColor),
    ...colorMap(texts.darkSurface, problems, RESOURCE_FILES.darkSurface),
  ]);

  for (const [name, baseValue, darkValue, source] of EXPECTED) {
    if (base.get(name) !== baseValue) {
      problems.push(`✗ base ${name} 期望 ${baseValue}，实际 ${base.get(name) ?? '缺失'}（${source}）`);
    }
    if (dark.get(name) !== darkValue) {
      problems.push(`✗ dark ${name} 期望 ${darkValue}，实际 ${dark.get(name) ?? '缺失'}（${source}）`);
    }
  }

  const pane = texts.pane;
  if (!pane) {
    problems.push(`✗ 缺少 ${PANE}`);
    return problems;
  }

  // ---- 输入卡：非材质回退底色 = desktop_surface_layer2，保留 inTabBar 材质分支 ----
  const composer = sliceOf(pane, 'private Composer(inTabBar: boolean)', 'private ComposerDock(inTabBar: boolean)');
  if (!composer) {
    problems.push('✗ 未找到 Composer(inTabBar: boolean) 构建函数');
  } else {
    if (!composer.includes(".backgroundColor(inTabBar ? Color.Transparent : $r('app.color.desktop_surface_layer2'))")) {
      problems.push('✗ 输入卡非材质回退底色未取 desktop_surface_layer2（InputBar.module.css:71 --dsw-specific-input-major）');
    }
    if (composer.includes(".backgroundColor(inTabBar ? Color.Transparent : $r('app.color.workspace_panel'))")) {
      problems.push('✗ 输入卡非材质回退底色回退到 workspace_panel（亮 #F4F5F6 ≠ input-major #FFFFFF）');
    }
    if (!composer.includes('.systemMaterial(inTabBar ? this.composerSystemMaterial : undefined)')) {
      problems.push('✗ 输入卡 inTabBar 沉浸材质分支被改动（systemMaterial 必须保留）');
    }
  }

  // ---- 输入卡拖入描边：desktop_state_business_primary ----
  if (!/\.border\(\{\s*width:\s*DESKTOP_HAIRLINE_BORDER,\s*radius:\s*28,\s*color: this\.attachmentOver \? \$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/.test(pane)) {
    problems.push('✗ 输入卡拖入描边未取 desktop_state_business_primary（R15 D15-10：不再用 sys.color.brand）');
  }
  if (pane.includes("this.attachmentOver ? $r('sys.color.brand') : $r('app.color.desktop_hairline_l2')")) {
    problems.push('✗ 输入卡拖入描边仍用 sys.color.brand（系统蓝 ≠ business #4176E6/#7AAAFF）');
  }

  // ---- 视图页签激活字色与 2px 下划线 = state-business-primary ----
  // 页签改版后 2px 下划线由 Text(label) 自身底边框承载（对齐 .tab::after 仅盖文字宽、圆角 2，
  // ConversationRoot.module.css:265-274），按钮只保留左右 10 的点击区。激活字色与下划线仍必须取
  // desktop_state_business_primary；非激活字色取 desktop_surface_label_tertiary，不得回退
  // sys.color.brand 或 sys.color.font_tertiary。
  const viewTab = sliceOf(pane, 'private ViewTab(label: Resource, trajectory: boolean, key: string)', 'private selectView(trajectory: boolean)');
  if (!viewTab) {
    problems.push('✗ 未找到 ViewTab(label, trajectory, key) 构建函数');
  } else {
    const tabText = sliceOf(viewTab, 'Text(label).fontSize(Fs.COMPACT)', '}.key(key)');
    if (!tabText) {
      problems.push('✗ 未找到 ViewTab 的 Text(label) 页签正文');
    } else {
      if (!/\.fontColor\(this\.showTrajectory === trajectory \? \$r\('app\.color\.desktop_state_business_primary'\) :\s*\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(tabText)) {
        problems.push('✗ 视图页签激活字色未取 desktop_state_business_primary（ConversationRoot.module.css:280 .tabActive）');
      }
      if (!/\.border\(\{\s*width:\s*\{\s*bottom:\s*2\s*\},\s*color:\s*this\.showTrajectory === trajectory \? \$r\('app\.color\.desktop_state_business_primary'\) : Color\.Transparent,\s*radius:\s*\{\s*bottomLeft:\s*2,\s*bottomRight:\s*2\s*\}\s*\}\)/.test(tabText)) {
        problems.push('✗ 视图页签激活下划线未取 desktop_state_business_primary（ConversationRoot.module.css:284 .tabActive::after / :265-274 .tab::after 2px 圆角 2）');
      }
    }
    if (viewTab.includes('sys.color.brand')) {
      problems.push('✗ 视图页签仍用 sys.color.brand（系统蓝 ≠ business #4176E6/#7AAAFF）');
    }
    if (viewTab.includes('sys.color.font_tertiary')) {
      problems.push('✗ 视图页签非激活字色仍用 sys.color.font_tertiary（应取 desktop_surface_label_tertiary）');
    }
  }
  if (pane.includes(".fontColor(this.showTrajectory === trajectory ? $r('sys.color.brand') : $r('sys.color.font_tertiary'))")) {
    problems.push('✗ 视图页签激活字色仍用 sys.color.brand（系统蓝 ≠ business #4176E6/#7AAAFF）');
  }
  if (/\.border\(\{\s*width:\s*\{\s*bottom:\s*2\s*\},\s*color: this\.showTrajectory === trajectory \? \$r\('sys\.color\.brand'\) : Color\.Transparent\s*\}\)/.test(pane)) {
    problems.push('✗ 视图页签激活下划线仍用 sys.color.brand（系统蓝 ≠ business #4176E6/#7AAAFF）');
  }

  // ---- 会话分节拖入插入线 = state-business-primary ----
  const dropLine = (edge) => new RegExp(
    `Row\\(\\)\\.height\\(2\\)\\.position\\(\\{ left: 6, right: 6, ${edge}: 0 \\}\\)\\.borderRadius\\(1\\)\\s*\\n\\s*`
    + `\\.backgroundColor\\(\\$r\\('app\\.color\\.desktop_state_business_primary'\\)\\)\\.hitTestBehavior\\(HitTestMode\\.None\\)`);
  if (!dropLine('bottom').test(pane)) {
    problems.push('✗ 会话分节拖入插入线（after）未取 desktop_state_business_primary（SessionPanel.module.css:173-190）');
  }
  if (!dropLine('top').test(pane)) {
    problems.push('✗ 会话分节拖入插入线（before）未取 desktop_state_business_primary（SessionPanel.module.css:173-190）');
  }
  if (/Row\(\)\.height\(2\)\.position\(\{ left: 6, right: 6, (?:top|bottom): 0 \}\)\.borderRadius\(1\)\s*\n\s*\.backgroundColor\(\$r\('sys\.color\.brand'\)\)/.test(pane)) {
    problems.push('✗ 会话分节拖入插入线仍用 sys.color.brand（系统蓝 ≠ business #4176E6/#7AAAFF）');
  }

  // ---- 品牌主按钮不回退：提交钮材质 tint 与非材质回退保持 desktop_state_business_primary ----
  // R11-4（D10-03）：WebUI InputBar.module.css:392-405 `.primary` 取 --dsw-alias-button-info-fill
  // （design-platform.css:215,370 = state-business-primary #4176E6/#7AAAFF）。
  if (!pane.includes("private readonly composerSendMaterial = composerButtonMaterial($r('app.color.desktop_state_business_primary'));")) {
    problems.push('✗ 提交钮常驻材质 tint 被改动（品牌主按钮保持 desktop_state_business_primary）');
  }
  if (!pane.includes("$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')")) {
    problems.push('✗ 提交钮非材质回退被改动（品牌主按钮保持 desktop_state_business_primary）');
  }
  // ---- composer 栈 dock 宽度：Todo / Queue 与 GoalBar 一样由调用方扣 4×dock-inset ----
  // TodoPanel.module.css:6-21（2×side + 4×8）、QueueDock.module.css:7-25（2×8 + padding 0 8）、
  // GoalBar.module.css:7-15（4×8）面板上限均为卡片上限 - 32；组件内不二次扣减。
  const composerDock = sliceOf(pane, 'private ComposerDock(inTabBar: boolean)', 'private ComposerTabBar()');
  if (!composerDock) {
    problems.push('✗ 未找到 ComposerDock(inTabBar: boolean) 构建函数');
  } else {
    const todoCall = /DesktopTodoDock\(\{[\s\S]*?\}\)/.exec(composerDock)?.[0] ?? '';
    if (!todoCall.includes('contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET)')) {
      problems.push('✗ 待办坞调用方宽度未扣 4×dock-inset（TodoPanel.module.css:6-21 面板上限 = 卡片上限 - 32）');
    }
    const queueCall = /DesktopQueueDock\(\{[\s\S]*?\}\)/.exec(composerDock)?.[0] ?? '';
    if (!queueCall.includes('contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET)')) {
      problems.push('✗ 队列坞调用方宽度未扣 4×dock-inset（QueueDock.module.css:7-25 面板上限 = 卡片上限 - 32）');
    }
  }
  for (const [key, label] of [['todoDock', 'DesktopTodoDock'], ['queueDock', 'DesktopQueueDock']]) {
    const dock = texts[key] ?? '';
    if (!dock.includes('.constraintSize({ maxWidth: this.contentMaxWidth })') || /this\.contentMaxWidth\s*-/.test(dock)) {
      problems.push(`✗ ${label} 组件内重复扣宽（调用方已按 4×dock-inset 传入，组件应直接用 contentMaxWidth，窄屏下避免负宽）`);
    }
  }
  return problems;
}

function load() {
  const texts = { pane: read(PANE) };
  for (const [key, rel] of Object.entries(RESOURCE_FILES)) texts[key] = read(rel);
  for (const [key, rel] of Object.entries(DOCK_FILES)) texts[key] = read(rel);
  return texts;
}

function setColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

function dropColor(jsonText, name) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.filter((row) => row.name !== name);
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 输入卡回退底色 / business 交互蓝令牌值与使用点');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['baseSurface', (t) => setColor(t, 'desktop_surface_layer2', '#F4F5F6'), /base desktop_surface_layer2/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_layer2', '#353638'), /dark desktop_surface_layer2/],
    ['baseColor', (t) => setColor(t, 'desktop_state_business_primary', '#0A59F7'), /base desktop_state_business_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_business_primary', '#0A59F7'), /dark desktop_state_business_primary/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_layer2'), /dark desktop_surface_layer2.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_business_primary'), /dark desktop_state_business_primary.*缺失/],
    ['pane', (t) => t.replace(
      ".backgroundColor(inTabBar ? Color.Transparent : $r('app.color.desktop_surface_layer2'))",
      ".backgroundColor(inTabBar ? Color.Transparent : $r('app.color.workspace_panel'))"), /回退底色.*workspace_panel/],
    ['pane', (t) => t.replace(
      ".backgroundColor(inTabBar ? Color.Transparent : $r('app.color.desktop_surface_layer2'))",
      '.backgroundColor(Color.Transparent)'), /回退底色未取 desktop_surface_layer2/],
    ['pane', (t) => t.replace(
      '.systemMaterial(inTabBar ? this.composerSystemMaterial : undefined)',
      '.systemMaterial(undefined)'), /inTabBar 沉浸材质分支/],
    ['pane', (t) => t.replace(
      "color: this.attachmentOver ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l2')",
      "color: this.attachmentOver ? $r('sys.color.brand') : $r('app.color.desktop_hairline_l2')"),
      /拖入描边仍用 sys\.color\.brand/],
    ['pane', (t) => t.replace(
      ".fontColor(this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary') :\n          $r('app.color.desktop_surface_label_tertiary'))",
      ".fontColor(this.showTrajectory === trajectory ? $r('sys.color.brand') :\n          $r('app.color.desktop_surface_label_tertiary'))"),
      /视图页签仍用 sys\.color\.brand/],
    ['pane', (t) => t.replace(
      "$r('app.color.desktop_surface_label_tertiary'))\n        .height(26).padding({ bottom: 8 })",
      "$r('sys.color.font_tertiary'))\n        .height(26).padding({ bottom: 8 })"),
      /非激活字色仍用 sys\.color\.font_tertiary/],
    ['pane', (t) => t.replace(
      "color: this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary') : Color.Transparent,\n          radius: { bottomLeft: 2, bottomRight: 2 } })",
      "color: this.showTrajectory === trajectory ? $r('app.color.desktop_hairline_l2') : Color.Transparent,\n          radius: { bottomLeft: 2, bottomRight: 2 } })"),
      /视图页签激活下划线未取 desktop_state_business_primary/],
    ['pane', (t) => t.replace(
      "color: this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary') : Color.Transparent,\n          radius: { bottomLeft: 2, bottomRight: 2 } })",
      "color: this.showTrajectory === trajectory ? $r('sys.color.brand') : Color.Transparent,\n          radius: { bottomLeft: 2, bottomRight: 2 } })"),
      /视图页签仍用 sys\.color\.brand/],
    ['pane', (t) => t.replace(
      ".border({ width: { bottom: 2 },\n          color: this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary')",
      ".backgroundColor(this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary')"),
      /视图页签激活下划线未取 desktop_state_business_primary/],
    ['pane', (t) => t.replace(
      "Row().height(2).position({ left: 6, right: 6, bottom: 0 }).borderRadius(1)\n          .backgroundColor($r('app.color.desktop_state_business_primary'))",
      "Row().height(2).position({ left: 6, right: 6, bottom: 0 }).borderRadius(1)\n          .backgroundColor($r('sys.color.brand'))"),
      /插入线（after）/],
    ['pane', (t) => t.replace(
      "Row().height(2).position({ left: 6, right: 6, top: 0 }).borderRadius(1)\n          .backgroundColor($r('app.color.desktop_state_business_primary'))",
      "Row().height(2).position({ left: 6, right: 6, top: 0 }).borderRadius(1)\n          .backgroundColor($r('sys.color.brand'))"),
      /插入线（before）/],
    ['pane', (t) => t.replace(
      "private readonly composerSendMaterial = composerButtonMaterial($r('app.color.desktop_state_business_primary'));",
      "private readonly composerSendMaterial = composerButtonMaterial($r('sys.color.brand'));"),
      /提交钮常驻材质 tint/],
    ['pane', (t) => t.replace(
      "$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')",
      "$r('app.color.desktop_composer_submit_hover') : $r('sys.color.brand')"),
      /提交钮非材质回退/],
    ['pane', (t) => t.replace('panelVisible: this.composerControlsVisible(), contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET) })',
      'panelVisible: this.composerControlsVisible(), contentMaxWidth: this.dockContentWidth(2 * COMPOSER_DOCK_INSET) })'),
      /待办坞调用方宽度未扣 4×dock-inset/],
    ['pane', (t) => t.replace("DesktopQueueDock({ sessionId: this.sessionId, rows: this.snapshot?.queue ?? [],\n          contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET),",
      "DesktopQueueDock({ sessionId: this.sessionId, rows: this.snapshot?.queue ?? [],\n          contentMaxWidth: this.dockContentWidth(2 * COMPOSER_DOCK_INSET),"),
      /队列坞调用方宽度未扣 4×dock-inset/],
    ['todoDock', (t) => t.replace('.constraintSize({ maxWidth: this.contentMaxWidth })',
      '.constraintSize({ maxWidth: this.contentMaxWidth - 16 })'),
      /DesktopTodoDock 组件内重复扣宽/],
    ['queueDock', (t) => t.replace('.constraintSize({ maxWidth: this.contentMaxWidth })',
      '.constraintSize({ maxWidth: this.contentMaxWidth - 16 })'),
      /DesktopQueueDock 组件内重复扣宽/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}