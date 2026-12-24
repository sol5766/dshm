#!/usr/bin/env node
/**
 * 门禁 R19-1（2026-12-18 设置/插件设置排版 + Workspace 搜索 header）：
 * 1. DesktopNativePluginSurface.ets 设置分区导航钮 .navCell 文案：
 *    WebUI SettingsRoot.module.css:171-190 `.navCell` → 14/22/400（原 12/500）。
 *    几何/选中态/无障碍保持：h40 / r12 / padding 9 16 9 12 / 选中 neutral 底。
 * 2. view/SettingsPane.ets 插件页分段 tab：
 *    WebUI SegmentedControl.module.css:48-50 `.tab` → 13/20/500（原 12/400 无行高）。
 *    几何/选中态/焦点/方向键保持：h28 / padding 0 16 / r8 / 外框 padding 4 + r12。
 * 3. pages/DesktopWorkspace.ets 展开搜索：
 *    WebUI WorkspaceBrowser.module.css:66-79 `.sectionHeader` 恒 36 高、align-items:center，
 *    :200-209 `.searchExpanded` h32/r12/0.5 border-l4/padding 0 4 0 0 在 36 高 header 内居中；
 *    展开态 header 沿用 R143 的侧栏搜索横向内缩 4vp（左右 padding 4）；
 *    收起态 header 保持 h36/top8/左 11，右侧扩大到 right 1，并以 width calc(100% + 4vp)
 *    与 margin-right -4 做 4vp 右外扩（左对齐，对齐 WebUI margin-right:-4）。
 *    原直接渲染 32 高字段导致列表上移 4vp。搜索逻辑/无障碍/折叠行为不变。
 *
 * 用法：node tools/check-settings-typography-r19.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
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

  // 1. 插件设置 NavCell：label 14/22/400（SettingsRoot.module.css:171-190）
  {
    const src = t[FILES.surface] ?? '';
    const seg = slice(src,
      'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n              Text(safeDesktopNativePluginLabel(row.label, row.id))',
      ['}, (row: DesktopNativePluginSection): string => row.id)']);
    need(seg !== undefined, '✗ surface：找不到设置分区导航钮（Button + Text 文案）');
    if (seg !== undefined) {
      need(seg.includes('.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)'),
        '✗ surface：导航钮文案应为 14/22/400（SettingsRoot .navCell；原 12/500）');
      need(!seg.includes('Fs.CAPTION'), '✗ surface：导航钮残留 Fs.CAPTION(12) 字号');
      need(!seg.includes('FontWeight.Medium'), '✗ surface：导航钮选中态不应加粗（.navCell 恒 400）');
      need(seg.includes(".fontColor($r('sys.color.font_primary'))"), '✗ surface：导航钮文字应为 label-primary');
      need(seg.includes('.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })'), '✗ surface：导航钮长文案应单行省略（.navLabel）');
      need(seg.includes('\n              .height(40)'), '✗ surface：导航钮高度应为 40');
      need(seg.includes('.constraintSize({ minWidth: 64, maxWidth: 220 })'), '✗ surface：导航钮 min/max 宽度约束回退');
      need(seg.includes('.padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)'),
        '✗ surface：导航钮内距 9 16 9 12 / r12 几何回退');
      // R21-2：`.navCell{border:none}` 未选中行不再画 0.5px 描边；`:hover` 走 desktop_surface_hover 自绘 wash。
      need(seg.includes(".backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :\n                (this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))"),
        '✗ surface：导航钮选中态底色/未选中 hover 底回退');
      need(!seg.includes('.border('), '✗ surface：导航钮应无描边（.navCell border:none，R21-2）');
      need(seg.includes('.hoverEffect(HoverEffect.None)') &&
        seg.includes('.onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }\n                else if (this.sectionHover === row.id) { this.sectionHover = \'\'; }\n              })'),
        '✗ surface：导航钮 hover 自绘（HoverEffect.None + sectionHover）回退');
      need(seg.includes('.accessibilitySelected(this.selected === row.id)') &&
        seg.includes('.accessibilityText(safeDesktopNativePluginLabel(row.label, row.id))') &&
        seg.includes('.onClick((): void => { this.choose(row.id); })'),
        '✗ surface：导航钮无障碍选中态/读屏名/点击回退');
      need(!/\.height\(32\)/.test(seg) && !/\.borderRadius\(Radius\.S\)/.test(seg), '✗ surface：导航钮残留旧 32/r8');
    }
    need(!src.includes('Button(safeDesktopNativePluginLabel(row.label, row.id)'),
      '✗ surface：分区导航钮仍为旧 Button(label) 形式（无法承载 22 行高）');
  }

  // 2. 插件页分段 tab：13/20/500（SegmentedControl.module.css:48-50）
  {
    const src = t[FILES.settings] ?? '';
    const seg = slice(src, 'private pluginInterfaceSection() {', ['if (!this.nativePluginFieldsAvailable())']);
    need(seg !== undefined, '✗ settings：找不到 pluginInterfaceSection');
    if (seg !== undefined) {
      const tabs = [
        { key: 'desktopPluginViewNative', res: 'desktop_plugin_fields_native' },
        { key: 'desktopPluginViewWeb', res: 'desktop_plugin_fields_web' },
      ];
      for (const { key, res } of tabs) {
        const tab = slice(seg, `Text($r('app.string.${res}'))`, [`.key('${key}')`]);
        need(tab !== undefined, `✗ settings：分段 tab ${key} 缺少 Text 文案`);
        if (tab !== undefined) {
          need(tab.includes('.fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium)'),
            `✗ settings：分段 tab ${key} 文案应为 13/20/500（SegmentedControl .tab；原 12/400 无行高）`);
          need(!/\.fontSize\(12\)/.test(tab) && !tab.includes('Fs.CAPTION'),
            `✗ settings：分段 tab ${key} 残留 12 字号`);
        }
        need(seg.includes(`.key('${key}').id('${key}').height(28)`), `✗ settings：分段 tab ${key} 应为 h28`);
        need(new RegExp(`\\.key\\('${key}'\\)\\.id\\('${key}'\\)\\.height\\(28\\)\\n\\s+\\.constraintSize\\(\\{ minWidth: 72 \\}\\)\\.padding\\(\\{ left: 16, right: 16 \\}\\)\\.borderRadius\\(Radius\\.S\\)`).test(seg),
          `✗ settings：分段 tab ${key} 应为 padding 0 16 / r8（minWidth 72 保持）`);
      }
      // R21-3：选中态或 hover 前景提升到 label-primary。
      need(seg.includes(".fontColor(this.useNativePluginFields() || this.hoveredPluginViewTab === 'native' ?\n                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))"),
        '✗ settings：原生 tab 文字颜色（选中/hover label-primary / 未选 label-secondary）回退');
      need(seg.includes(".fontColor(!this.useNativePluginFields() || this.hoveredPluginViewTab === 'web' ?\n                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))"),
        '✗ settings：Web tab 文字颜色（选中/hover label-primary / 未选 label-secondary）回退');
      need(seg.includes('.hoverEffect(HoverEffect.None)') &&
        seg.includes("this.hoveredPluginViewTab = 'native';") && seg.includes("this.hoveredPluginViewTab = 'web';"),
        '✗ settings：分段 tab hover 自绘（HoverEffect.None + hoveredPluginViewTab）回退');
      need((seg.match(/\.backgroundColor\((?:!)?this\.useNativePluginFields\(\) \? \$r\('app\.color\.desktop_surface_layer1'\) : Color\.Transparent\)/g) || []).length === 2,
        '✗ settings：分段 tab 选中指示块底色（desktop_surface_layer1）回退');
      need((seg.match(/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/g) || []).length === 2,
        '✗ settings：分段 tab 焦点环回退');
      need((seg.match(/\.accessibilitySelected\(/g) || []).length === 2, '✗ settings：分段 tab 选中态无障碍回退');
      need(seg.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(true, event))') &&
        seg.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(false, event))'),
        '✗ settings：分段 tab 方向键接线回退');
      need(seg.includes('.onClick((): void => { this.pluginInterfaceNative = true; })') &&
        seg.includes('.onClick((): void => { this.pluginInterfaceNative = false; })'),
        '✗ settings：分段 tab 点击切换回退');
      need(seg.includes('}.padding(4).borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_surface_hover\'))'),
        '✗ settings：分段控件外框 padding 4 / r12 / 轨道底色回退');
      need(seg.includes('.accessibilityRole(AccessibilityRoleType.TAB_BAR)'), '✗ settings：分段控件 TAB_BAR 角色回退');
    }
  }

  // 3. Workspace 展开搜索：36 高 header 包裹 32 高 .searchExpanded
  {
    const src = t[FILES.workspace] ?? '';
    const field = slice(src, 'private WorkspaceSearchField() {', ['private WorkspaceTree() {']);
    need(field !== undefined, '✗ workspace：找不到 WorkspaceSearchField');
    if (field !== undefined) {
      need(field.includes(".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)"),
        '✗ workspace：展开搜索框应为 h32 / r12 / padding 左 9 右 4（.searchExpanded）');
      need(field.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })"),
        '✗ workspace：展开搜索框缺 0.5px border-l4 描边');
      need(!field.includes('.margin({ top: 14 })'),
        '✗ workspace：展开搜索框不应自带 margin-top 14（应由 36 高 header 承担）');
      need(!field.includes('.height(36)'), '✗ workspace：展开搜索框残留折叠头部 h36');
      need(field.includes(".key('desktopWorkspaceSearch')") &&
        field.includes(".onChange((value: string): void => { this.query = desktopWorkspaceSearchQuery(value); })") &&
        field.includes('event.keyCode === KeyCode.KEYCODE_ESCAPE') &&
        field.includes('this.closeSearch(true);') &&
        field.includes('if (this.searchOpen && !this.query.trim()) { this.closeSearch(); }'),
        '✗ workspace：搜索输入/ESC/失焦关闭逻辑回退');
      need(field.includes(".key('desktopWorkspaceSearchClear')") && field.includes('.onClick((): void => { this.closeSearch(); })') &&
        field.includes(".accessibilityText($r('app.string.desktop_workspace_search_clear'))"),
        '✗ workspace：搜索清空钮逻辑/无障碍回退');
    }
    const tree = slice(src, 'private WorkspaceTree() {', ['if (this.ready && this.query.trim().length > 0) {']);
    need(tree !== undefined, '✗ workspace：找不到 WorkspaceTree');
    if (tree !== undefined) {
      need(tree.includes('if (this.searchOpen) {\n      // WebUI WorkspaceBrowser.module.css:66-79 `.sectionHeader`'),
        '✗ workspace：搜索态分支缺少 .sectionHeader 包裹说明');
      need(tree.includes('Row() {\n        this.WorkspaceSearchField()\n      }\n      .width(\'100%\').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })\n      .alignItems(VerticalAlign.Center)'),
        '✗ workspace：展开搜索态缺 36 高 header 包裹（.sectionHeader 恒 36 / 32 高字段垂直居中；R143 左右 4 内缩）');
      need(!/if \(this\.searchOpen\) \{\s*(?:\/\/[^\n]*\n\s*)*this\.WorkspaceSearchField\(\)/.test(tree),
        '✗ workspace：搜索态仍直接渲染 32 高字段（旧 header，列表上移 4vp）');
      need(tree.includes(".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)"),
        '✗ workspace：关闭态折叠 header 应为 calc(100% + 4vp) / h36 / top8 / 左 11 / right 1 / margin-right -4 / alignSelf Start（4vp 右外扩）');
      need(!tree.includes(".padding({ left: 11, right: 3 })"),
        '✗ workspace：关闭态折叠 header 残留旧右边距 3（应仅右侧扩大到 right 1）');
      const addRow = [
        '        if (this.directoryAccessGranted || this.externalDirectoryAvailable()) {',
        '          Row() {',
        "            this.IconButton($r('app.media.dsh_reference_menu_plus'), $r('app.string.desktop_experiment_add_workspace'),",
        '              (): void => { this.requestWorkspaceAdd(); })',
        '          }.width(28).height(28)',
        '        }',
      ].join('\n');
      need(tree.includes(addRow),
        '✗ workspace：添加 Workspace Row 应仅在 if (this.directoryAccessGranted || this.externalDirectoryAvailable()) 下条件挂载（避免无能力时 Visibility.Hidden 占位）');
      need(!tree.includes('this.directoryAccessGranted || this.externalDirectoryAvailable() ? Visibility.Visible : Visibility.Hidden'),
        '✗ workspace：添加 Workspace Row 不应以 Visibility.Hidden 占位替代条件挂载');
    }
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
  console.log('PASS settings-typography-r19（插件 NavCell 14/22/400、设置分段 tab 13/20/500、Workspace 搜索 36 高 header 包裹 32 高字段）');

  if (process.argv.includes('--self-test')) {
    const navOld = '.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)';
    const nativeText = "Text($r('app.string.desktop_plugin_fields_native'))\n              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium).maxLines(1)";
    const wrap = "Row() {\n        this.WorkspaceSearchField()\n      }\n      .width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })\n      .alignItems(VerticalAlign.Center)";
    const header = ".width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })\n      .alignItems(VerticalAlign.Center)";
    const addRow = "        if (this.directoryAccessGranted || this.externalDirectoryAvailable()) {\n          Row() {\n            this.IconButton($r('app.media.dsh_reference_menu_plus'), $r('app.string.desktop_experiment_add_workspace'),\n              (): void => { this.requestWorkspaceAdd(); })\n          }.width(28).height(28)\n        }";
    const closedHeader = ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)";
    const mutations = [
      ['NavCell 回 12/400', FILES.surface, navOld, '.fontSize(Fs.CAPTION).fontWeight(FontWeight.Normal)', /导航钮文案/],
      ['NavCell 选中加粗', FILES.surface, navOld, '.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium)', /导航钮文案/],
      ['NavCell 丢行高 22', FILES.surface, navOld, '.fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)', /导航钮文案/],
      ['NavCell 回 h32', FILES.surface, '.height(40)\n              .constraintSize({ minWidth: 64, maxWidth: 220 })', '.height(32)\n              .constraintSize({ minWidth: 64, maxWidth: 220 })', /导航钮高度/],
      ['NavCell 丢 ellipsis', FILES.surface, '.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })', '', /单行省略/],
      ['NavCell 回描边', FILES.surface, '.hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }', ".border({ width: 0.5, color: $r('app.color.workspace_border') })\n              .hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }", /导航钮应无描边/],
      ['NavCell 丢 hover 自绘', FILES.surface, '.hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }', '.onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }', /hover 自绘/],
      ['分段 tab hover 前景回退', FILES.settings, "this.useNativePluginFields() || this.hoveredPluginViewTab === 'native' ?", 'this.useNativePluginFields() ?', /原生 tab 文字颜色/],
      ['分段 tab 原生回 12', FILES.settings, nativeText, "Text($r('app.string.desktop_plugin_fields_native'))\n              .fontSize(12)", /desktopPluginViewNative/],
      ['分段 tab 原生丢 500', FILES.settings, nativeText, "Text($r('app.string.desktop_plugin_fields_native'))\n              .fontSize(Fs.COMPACT).lineHeight(20).maxLines(1)", /desktopPluginViewNative/],
      ['分段 tab Web 回 12/400', FILES.settings,
        "Text($r('app.string.desktop_plugin_fields_web'))\n              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium).maxLines(1)",
        "Text($r('app.string.desktop_plugin_fields_web'))\n              .fontSize(12)", /desktopPluginViewWeb/],
      ['分段 tab 回 h32', FILES.settings, ".key('desktopPluginViewNative').id('desktopPluginViewNative').height(28)", ".key('desktopPluginViewNative').id('desktopPluginViewNative').height(32)", /desktopPluginViewNative/],
      ['展开搜索旧结构（直接渲染 32 高字段）', FILES.workspace, wrap, 'this.WorkspaceSearchField()', /36 高 header|旧 header/],
      ['展开搜索字段自带 margin-top 14', FILES.workspace, ".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)", ".width('100%').height(32).margin({ top: 14 }).padding({ left: 9, right: 4 }).borderRadius(12)", /margin-top 14/],
      ['搜索 header 回 32 高', FILES.workspace, header, ".width('100%').height(32).margin({ top: 14 }).alignItems(VerticalAlign.Center)", /36 高 header/],
      ['搜索 header 丢垂直居中', FILES.workspace, header, ".width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })", /垂直居中/],
      ['搜索 header 丢 R143 左右 4 内缩', FILES.workspace, header,
        ".width('100%').height(36).margin({ top: 8 })\n      .alignItems(VerticalAlign.Center)", /R143|36 高 header/],
      ['折叠 header 回 right 3（旧右边距）', FILES.workspace, closedHeader,
        ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 3 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)", /折叠 header/],
      ['折叠 header 左侧也被扩大', FILES.workspace, closedHeader,
        ".width('calc(100% + 4vp)').height(36).padding({ left: 7, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)", /折叠 header/],
      ['折叠 header 回 h32', FILES.workspace, closedHeader,
        ".width('calc(100% + 4vp)').height(32).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)", /折叠 header/],
      ['折叠 header 丢 top 8', FILES.workspace, closedHeader,
        ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ right: -4 })\n      .alignSelf(ItemAlign.Start)", /折叠 header/],
      ['折叠 header 丢 4vp 右外扩（width 回 100%）', FILES.workspace, closedHeader,
        ".width('100%').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)", /折叠 header/],
      ['添加 Row 取消能力守卫（无条件挂载）', FILES.workspace, addRow,
        "          Row() {\n            this.IconButton($r('app.media.dsh_reference_menu_plus'), $r('app.string.desktop_experiment_add_workspace'),\n              (): void => { this.requestWorkspaceAdd(); })\n          }.width(28).height(28)", /条件挂载/],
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