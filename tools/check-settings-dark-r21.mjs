#!/usr/bin/env node
/**
 * 门禁 R21-3（2026-12-17 设置/工作区/云同步/Timeline 暗色与视觉残差）：
 * 1. view/SettingsPane.ets 分段 tab：
 *    WebUI SegmentedControl.module.css:60-64 `.tab:hover:not(:disabled){color:label-primary}`，
 *    补 hover 前景切换 + HoverEffect.None（无系统灰底胶囊），保留 13/20/500、h28/r8 与键盘 roving。
 * 2. pages/DesktopWorkspace.ets 搜索：
 *    WebUI WorkspaceBrowser.module.css:78/208/252/262-264：搜索图标 label-tertiary、
 *    输入字 label-primary、占位 label-tertiary；保留 R19 36 高 header 包裹 32 高字段（R143 左右 4 内缩）。
 * 3. desktop/DesktopCloudSyncSettings.ets「登录」主钮：
 *    WebUI Button.module.css:36-44 primary：desktop_action_fill 底 + 反色前景 +
 *    desktop_approval_primary_hover hover + HoverEffect.None（替换默认系统蓝胶囊）。
 * 4. desktop/DesktopTimelinePane.ets 讨论历史开关（R19 #7）：
 *    WebUI timeline.css:243 `summary`：min-height 30 / padding 4 6 / radius-md 12（原 h34/r7）；
 *    保留 R20 List/LazyForEach 虚拟化。
 *
 * 用法：node tools/check-settings-dark-r21.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  cloud: 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelinePane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // 1. SettingsPane 分段 tab hover：label-primary + HoverEffect.None
  {
    const src = t[FILES.settings] ?? '';
    need(src.includes('@State private hoveredPluginViewTab: string = \'\';'),
      '✗ settings：缺少分段 tab hover 状态 hoveredPluginViewTab');
    const seg = slice(src, 'private pluginInterfaceSection() {', ['if (!this.nativePluginFieldsAvailable())']);
    need(seg !== undefined, '✗ settings：找不到 pluginInterfaceSection');
    if (seg !== undefined) {
      need(seg.includes('this.useNativePluginFields() || this.hoveredPluginViewTab === \'native\''),
        '✗ settings：原生 tab hover 未提升前景到 label-primary（SegmentedControl .tab:hover）');
      need(seg.includes('!this.useNativePluginFields() || this.hoveredPluginViewTab === \'web\''),
        '✗ settings：Web tab hover 未提升前景到 label-primary（SegmentedControl .tab:hover）');
      need(seg.includes('.fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium).maxLines(1)'),
        '✗ settings：分段 tab 13/20/500 字号回退');
      need((seg.match(/\.hoverEffect\(HoverEffect\.None\)/g) || []).length === 2,
        '✗ settings：分段 tab 需显式 HoverEffect.None（避免系统灰底胶囊）');
      need((seg.match(/\.onHover\(\(hovered: boolean\): void => \{/g) || []).length === 2,
        '✗ settings：分段 tab 缺 onHover 前景状态接线');
      need(seg.includes("this.hoveredPluginViewTab = 'native';") &&
        seg.includes("this.hoveredPluginViewTab = 'web';") &&
        (seg.match(/this\.hoveredPluginViewTab = '';/g) || []).length === 2,
        '✗ settings：分段 tab hover 进出状态清理回退');
      need(seg.includes(".fontColor(this.useNativePluginFields() ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))") === false,
        '✗ settings：分段 tab 仍为无 hover 的旧前景表达式');
    }
  }

  // 2. Workspace 搜索图标/输入/占位 token
  {
    const src = t[FILES.workspace] ?? '';
    const toggle = slice(src, 'private WorkspaceSearchButton() {', ['private WorkspaceSearchField() {']);
    need(toggle !== undefined, '✗ workspace：找不到 WorkspaceSearchButton');
    if (toggle !== undefined) {
      need(toggle.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))'),
        '✗ workspace：折叠态搜索图标未着色 label-tertiary（WorkspaceBrowser .sectionHeader）');
    }
    const field = slice(src, 'private WorkspaceSearchField() {', ['private WorkspaceTree() {']);
    need(field !== undefined, '✗ workspace：找不到 WorkspaceSearchField');
    if (field !== undefined) {
      need(field.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))'),
        '✗ workspace：展开搜索放大镜未着色 label-tertiary（WorkspaceBrowser .searchExpanded）');
      need(field.includes('.fontColor($r(\'app.color.desktop_surface_label_primary\'))'),
        '✗ workspace：搜索输入字未绑定 label-primary（WorkspaceBrowser .searchInput）');
      need(field.includes('.placeholderColor($r(\'app.color.desktop_surface_label_tertiary\'))'),
        '✗ workspace：搜索占位未绑定 label-tertiary（WorkspaceBrowser ::placeholder）');
      need(field.includes(".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)"),
        '✗ workspace：R19 32 高展开字段几何回退');
    }
    const tree = slice(src, 'private WorkspaceTree() {', ['if (this.ready && this.query.trim().length > 0) {']);
    need(tree !== undefined && tree.includes("Row() {\n        this.WorkspaceSearchField()\n      }\n      .width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })\n      .alignItems(VerticalAlign.Center)"),
      '✗ workspace：R19 36 高搜索 header 包裹回退（含 R143 左右 4 内缩）');
  }

  // 3. CloudSync 登录主钮：desktop primary 反色 + hover
  {
    const src = t[FILES.cloud] ?? '';
    need(src.includes('@State private signInHovered: boolean = false;'),
      '✗ cloud：缺少登录钮 hover 状态 signInHovered');
    const btn = slice(src, ".key('desktopCloudSignIn')", ['.onClick(', '}\n    }']);
    const seg = slice(src, "Button(this.loginBusy ? $r('app.string.desktop_cloud_signing_in')", ['.onClick(']);
    need(seg !== undefined, '✗ cloud：找不到登录钮');
    if (seg !== undefined) {
      const chain = slice(src, "Button(this.loginBusy ? $r('app.string.desktop_cloud_signing_in')", ['\n    }']);
      need(chain !== undefined && chain.includes('.backgroundColor(this.signInHovered && !this.loginBusy ?\n          $r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\'))'),
        '✗ cloud：登录钮未绑定 desktop_action_fill / hover desktop_approval_primary_hover');
      need(chain !== undefined && chain.includes('.fontColor($r(\'app.color.desktop_surface_label_primary_foreground\'))'),
        '✗ cloud：登录钮前景未用反色 desktop_surface_label_primary_foreground');
      need(chain !== undefined && chain.includes(".onHover((hovered: boolean): void => { this.signInHovered = hovered; })"),
        '✗ cloud：登录钮缺 onHover 状态接线');
      need(chain !== undefined && chain.includes('.hoverEffect(HoverEffect.None)'),
        '✗ cloud：登录钮需 HoverEffect.None（不用系统高亮）');
      need(chain !== undefined && chain.includes(".key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID)"),
        '✗ cloud：登录钮 key/id 焦点锚点回退');
    }
    void btn;
  }

  // 4. Timeline 讨论历史开关几何（R19 #7）
  {
    const src = t[FILES.timeline] ?? '';
    const seg = slice(src, "private SessionDiscussions(reportRoot: boolean) {", ['private canImport()']);
    need(seg !== undefined, '✗ timeline：找不到 SessionDiscussions');
    if (seg !== undefined) {
      need(seg.includes(".key('desktopTimelineDiscussionHistoryToggle').constraintSize({ minHeight: 30 })"),
        '✗ timeline：讨论历史开关应为 min-height 30（timeline.css:243 summary）');
      need(seg.includes('.padding({ top: 4, bottom: 4, left: 6, right: 6 }).borderRadius(Radius.M)'),
        '✗ timeline：讨论历史开关应为 padding 4 6 / radius-md 12');
      need(!seg.includes(".key('desktopTimelineDiscussionHistoryToggle').height(34).borderRadius(7)"),
        '✗ timeline：讨论历史开关残留旧 h34/r7');
      need(seg.includes('.focusOnTouch(false).focusBox(desktopFocusBox())'),
        '✗ timeline：讨论历史开关焦点环回退');
    }
    need(src.includes('LazyForEach(this.taskListSource, (task: DesktopTimelineTask): void => {') &&
      src.includes('LazyForEach(this.reportListSource, (id: string): void => {'),
      '✗ timeline：R20 List/LazyForEach 虚拟化回退');
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutate(texts, file, from, to) {
  const next = { ...texts };
  if (!next[file].includes(from)) return undefined;
  next[file] = next[file].split(from).join(to);
  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-dark-r21（设置分段 tab hover primary + HoverEffect.None、Workspace 搜索 tertiary/primary token、CloudSync 登录 primary 反色+hover、Timeline 讨论历史开关 min-height30/r12/pad4 6）');

  if (process.argv.includes('--self-test')) {
    const settings = FILES.settings;
    const workspace = FILES.workspace;
    const cloud = FILES.cloud;
    const timeline = FILES.timeline;
    const mutations = [
      ['设置 tab 原生回无 hover 旧表达式', settings,
        "this.useNativePluginFields() || this.hoveredPluginViewTab === 'native' ?\n                $r('sys.color.font_primary') : $r('sys.color.font_secondary')",
        "this.useNativePluginFields() ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')",
        /原生 tab hover/],
      ['设置 tab Web 回无 hover 旧表达式', settings,
        "!this.useNativePluginFields() || this.hoveredPluginViewTab === 'web' ?\n                $r('sys.color.font_primary') : $r('sys.color.font_secondary')",
        "!this.useNativePluginFields() ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')",
        /Web tab hover/],
      ['设置 tab 丢 HoverEffect.None', settings,
        ".hoverEffect(HoverEffect.None)\n            .onHover((hovered: boolean): void => {\n              if (hovered) { this.hoveredPluginViewTab = 'native'; }",
        ".onHover((hovered: boolean): void => {\n              if (hovered) { this.hoveredPluginViewTab = 'native'; }",
        /HoverEffect\.None/],
      ['Workspace 折叠搜索图标丢 colorFilter', workspace,
        ".height(this.sidebarCollapsed ? 18 : 14).supportSvg2(true).accessibilityLevel('no')\n        // WebUI WorkspaceBrowser.module.css:78/208：`.sectionHeader`/`.searchExpanded` 图标随 label-tertiary。\n        .colorFilter($r('app.color.desktop_surface_label_tertiary'))",
        ".height(this.sidebarCollapsed ? 18 : 14).supportSvg2(true).accessibilityLevel('no')",
        /折叠态搜索图标/],
      ['Workspace 搜索占位丢 token', workspace,
        ".fontColor($r('app.color.desktop_surface_label_primary')).placeholderColor($r('app.color.desktop_surface_label_tertiary'))",
        ".fontColor($r('app.color.desktop_surface_label_primary'))",
        /搜索占位未绑定/],
      ['Workspace 展开搜索 header 丢包裹', workspace,
        "Row() {\n        this.WorkspaceSearchField()\n      }\n      .width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })\n      .alignItems(VerticalAlign.Center)",
        "this.WorkspaceSearchField()",
        /36 高搜索 header/],
      ['CloudSync 登录钮丢 primary 反色', cloud,
        ".backgroundColor(this.signInHovered && !this.loginBusy ?\n          $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))\n        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
        "",
        /desktop_action_fill|反色前景/],
      ['CloudSync 登录钮回系统 hover', cloud,
        ".onHover((hovered: boolean): void => { this.signInHovered = hovered; })\n        .hoverEffect(HoverEffect.None)",
        ".hoverEffect(HoverEffect.Auto)",
        /onHover 状态|HoverEffect\.None/],
      ['Timeline 开关回 h34/r7', timeline,
        ".key('desktopTimelineDiscussionHistoryToggle').constraintSize({ minHeight: 30 })\n          // WebUI timeline.css:243 `summary`：min-height 30 / padding 4 6 / radius-md 12。\n          .padding({ top: 4, bottom: 4, left: 6, right: 6 }).borderRadius(Radius.M)",
        ".key('desktopTimelineDiscussionHistoryToggle').height(34).borderRadius(7)",
        /min-height 30|h34\/r7/],
      ['Timeline 开关丢 padding 4 6', timeline,
        ".padding({ top: 4, bottom: 4, left: 6, right: 6 }).borderRadius(Radius.M)",
        ".borderRadius(Radius.M)",
        /padding 4 6/],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = judge(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}