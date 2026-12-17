// 第 21 轮任务 2 门禁：插件 / 自动化组件暗色与 hover 残差（R20 dark audit #2/#5/#8/#9/#10 + R19 #6）。
// 只读源码，不修改任何文件；--self-test 将各锚点变异回旧值并确认判红。
//
// 范围（仅 5 文件）：
//   1) DesktopNativePluginSurface.ets：
//      · 设置分区 NavCell（WebUI SettingsRoot.module.css:173-200 `.navCell{border:none}`、
//        `:hover{background:interactive-bg-hover}`）→ 去未选中描边、自绘 desktop_surface_hover + HoverEffect.None；
//      · 插件面失败态重试钮（WebUI Button.module.css:2-25 通用 md：h36 / radius-md 12 / 14-22 / 0 14）→ 14 / r12。
//   2) DesktopPluginManagerSlot.ets：失败卡重试 TEXTUAL 无前景（系统蓝）→ desktop_state_business_primary
//      （design-platform.css:280/435 state-business-primary：亮 #4176E6 / 暗 #7AAAFF）。
//   3) DesktopPluginAddMenu.ets：弹层行（Menu.module.css:223-228 `.item:hover`、:295 `.itemIcon{color:menu-icon}`）
//      → 自绘 desktop_surface_hover + HoverEffect.None；图标 colorFilter desktop_surface_label_primary_dimmed。
//   4) DesktopCordisControl.ets：折叠入口（CordisPanel.module.css:19-35 `.badge{color:label-primary}`）
//      → 图标 colorFilter + 文本 fontColor 均绑 sys.color.font_primary；R19 文字动作胶囊保留。
//   5) DesktopSchedulePane.ets：筛选 chip（TaskManagerPage.module.css:181-185 `.filterTab:hover`）
//      → 自绘 desktop_surface_hover + HoverEffect.None；R20 虚拟化/group/新建 split 保留。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  addMenu: 'entry/src/main/ets/desktop/DesktopPluginAddMenu.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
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
  const need = (cond, msg) => { if (!cond) problems.push('✗ ' + msg); };

  // ── 1. DesktopNativePluginSurface：NavCell + 失败重试钮 ──────────────────────
  {
    const s = t.surface ?? '';
    need(s.includes("@State private sectionHover: string = '';"), 'surface：缺少分区导航 hover 状态 sectionHover');
    const seg = slice(s,
      'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n              Text(safeDesktopNativePluginLabel(row.label, row.id))',
      ['.onClick((): void => { this.choose(row.id); })']) ?? '';
    need(seg.length > 0, 'surface：找不到设置分区导航钮段');
    if (seg.length > 0) {
      need(!seg.includes('.border('), 'surface：NavCell 仍画未选中描边（WebUI .navCell border:none）');
      need(seg.includes("this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :"),
        'surface：NavCell 选中态底色 desktop_settings_nav_selected 回退');
      need(seg.includes("this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent)"),
        'surface：NavCell 未选中 hover 应自绘 desktop_surface_hover');
      need(seg.includes(".hoverEffect(HoverEffect.None)") && !seg.includes("HoverEffect.Auto"),
        'surface：NavCell 须 HoverEffect.None（关闭系统灰底）');
      need(seg.includes(".onHover((hovered: boolean): void => {"), 'surface：NavCell 缺少 onHover 接线');
      // R19 几何/字重/无障碍保留
      need(seg.includes('.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)'),
        'surface：NavCell 14/22/400 回退');
      need(seg.includes('.height(40)') &&
        seg.includes('.padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)'),
        'surface：NavCell h40/r12/pad 9 16 9 12 回退');
      need(seg.includes('.accessibilitySelected(this.selected === row.id)') &&
        seg.includes('safeDesktopNativePluginLabel(row.label, row.id)'),
        'surface：NavCell 选中态/读屏名回退');
    }

    const retry = slice(s, '.key(\'desktopNativePluginSurfaceRetry\')', ['.onClick((): void => { this.reload(); })']) ?? '';
    need(retry.length > 0, 'surface：找不到插件面失败态重试钮');
    if (retry.length > 0) {
      need(retry.includes('.height(36).fontSize(Fs.SECONDARY)'), 'surface 重试钮：应为 h36 / 14 号（Button.md）');
      need(retry.includes('.borderRadius(Radius.M)'), 'surface 重试钮：应为 r12（Radius.M）');
      need(!retry.includes('borderRadius(10)'), 'surface 重试钮：残留旧 borderRadius(10)');
      need(!retry.includes('fontSize(Fs.COMPACT)'), 'surface 重试钮：残留旧 13 号（Fs.COMPACT）');
      need(retry.includes('.fontColor($r(\'sys.color.font_primary\'))') &&
        retry.includes("border({ width: 0.5, color: $r('app.color.workspace_border') })"),
        'surface 重试钮：正文/描边回退');
    }
  }

  // ── 2. DesktopPluginManagerSlot：失败卡重试前景 ──────────────────────────────
  {
    const s = t.slot ?? '';
    const retry = slice(s, "Button($r('app.string.desktop_plugin_manager_slot_retry')",
      ['.onClick((): void => { this.retry(); })']) ?? '';
    need(retry.length > 0, 'slot：找不到失败卡重试按钮');
    if (retry.length > 0) {
      need(retry.includes(".fontColor($r('app.color.desktop_state_business_primary'))"),
        'slot 重试钮：前景应取 desktop_state_business_primary（不得继承系统蓝）');
      need(!retry.includes('ButtonStyleMode.EMPHASIZED'), 'slot 重试钮：不得回退系统强调样式');
      need(retry.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
        'slot 重试钮：焦点环回退');
    }
  }

  // ── 3. DesktopPluginAddMenu：弹层行 hover + 图标前景 ─────────────────────────
  {
    const s = t.addMenu ?? '';
    need(s.includes("@State private hoverRow: string = '';"), 'addMenu：缺少弹层行 hover 状态 hoverRow');
    const row = slice(s, 'private MenuRow(', ['@Builder\n  private Popup()']) ?? '';
    need(row.length > 0, 'addMenu：找不到 MenuRow builder');
    if (row.length > 0) {
      need(row.includes(".colorFilter($r('app.color.desktop_surface_label_primary_dimmed'))"),
        'addMenu 弹层行：图标应 colorFilter 到菜单图标档案（desktop_surface_label_primary_dimmed）');
      need(row.includes('this.hoverRow === id && this.rowEnabled(creatorRow) ?') &&
        row.includes("$r('app.color.desktop_surface_hover') : Color.Transparent)"),
        'addMenu 弹层行：hover 应自绘 desktop_surface_hover（禁用行不亮）');
      need(row.includes('.hoverEffect(HoverEffect.None)') && !row.includes('hoverEffect(HoverEffect.Auto)'),
        'addMenu 弹层行：须 HoverEffect.None（关闭系统灰底）');
      need(row.includes('.onHover((hovered: boolean): void => {'), 'addMenu 弹层行：缺少 onHover 接线');
      need(row.includes('.accessibilityText(title).accessibilityDescription(this.actionDescription(creatorRow, this.creator))') &&
        row.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
        row.includes('if (creatorRow) { this.create(); }') && row.includes('this.install();'),
        'addMenu 弹层行：读屏/焦点环/点击动作回退');
    }
    // split group 语义保留（R20 focus-roles）
    need(s.includes(".accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_install_add'))"),
      'addMenu：split 分组语义回退');
  }

  // ── 4. DesktopCordisControl：折叠入口前景 ────────────────────────────────────
  {
    const s = t.cordis ?? '';
    const entry = slice(s, "Image($r('app.media.dsh_cordis_plugin_outline'))", ['if (!this.collapsed) {']) ?? '';
    need(entry.length > 0, 'cordis：找不到折叠入口图标');
    if (entry.length > 0) {
      need(entry.includes(".colorFilter($r('sys.color.font_primary'))"),
        'cordis 折叠入口：图标应 colorFilter 到 sys.color.font_primary（.badge label-primary）');
    }
    need(s.includes("Text('Cordis Plugin').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))"),
      'cordis 折叠入口：文本应显式 fontColor(sys.color.font_primary)');
    need(s.includes(".key('desktopCordisToggle')"), 'cordis：折叠入口 key 回退');
    need(s.includes(".hoverEffect(HoverEffect.None)"), 'cordis：折叠入口应 HoverEffect.None');
    // R19 文字动作胶囊保留
    need(s.includes("Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary'))"),
      'cordis：R19 文字动作胶囊 11/18 label-secondary 回退');
  }

  // ── 5. DesktopSchedulePane：筛选 chip hover ─────────────────────────────────
  {
    const s = t.schedule ?? '';
    need(s.includes("@State private filterHover: string = '';"), 'schedule：缺少筛选 chip hover 状态 filterHover');
    const chip = slice(s, ".key('desktopScheduleFilter-' + item)",
      ['.onClick((): void => {\n              this.takePendingLocation();']) ?? '';
    need(chip.length > 0, 'schedule：找不到筛选 chip 段');
    if (chip.length > 0) {
      need(chip.includes('.backgroundColor(this.filter === item || this.filterHover === item ?') &&
        chip.includes("$r('app.color.desktop_surface_hover') : Color.Transparent)"),
        'schedule 筛选 chip：选中/未选中 hover 均应取 desktop_surface_hover');
      need(chip.includes('.hoverEffect(HoverEffect.None)') && !chip.includes('hoverEffect(HoverEffect.Auto)'),
        'schedule 筛选 chip：须 HoverEffect.None（关闭系统灰底）');
      need(chip.includes('.onHover((hovered: boolean): void => {'), 'schedule 筛选 chip：缺少 onHover 接线');
      need(chip.includes('.accessibilitySelected(this.filter === item)') &&
        chip.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
        'schedule 筛选 chip：选中态/焦点环回退');
    }
    // R20 虚拟化 / 新建 split 保留
    need(s.includes('LazyForEach(this.rowSource,') && s.includes(".key('desktopScheduleNewMore')"),
      'schedule：R20 虚拟化或新建 split 回退');
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

const sources = load();
const problems = judge(sources);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`判红 ${problems.length} 条。`);
  process.exit(1);
}
console.log('PASS plugin-dark-r21（NavCell 去描边+自绘 hover、失败重试蓝/r12-14、AddMenu 行 hover+menu-icon、Cordis 入口 primary、Schedule 筛选 chip hover）');

if (process.argv.includes('--self-test')) {
  const S = 'surface';
  const L = 'slot';
  const A = 'addMenu';
  const C = 'cordis';
  const P = 'schedule';
  const mutations = [
    ['NavCell 回未选中描边', S, (t) => t.replace(
      "              .backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :\n                (this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))",
      "              .backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') : Color.Transparent)\n              .border({ width: this.selected === row.id ? 0 : 0.5, color: $r('app.color.workspace_border') })"), /描边/],
    ['NavCell hover 回 Auto', S, (t) => t.replace(
      "              .hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }",
      "              .hoverEffect(HoverEffect.Auto)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }"), /NavCell/],
    ['NavCell 丢自绘 hover 底', S, (t) => t.replace(
      "(this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))",
      "Color.Transparent)"), /NavCell/],
    ['surface 重试钮回 13/r10', S, (t) => t.replace(
      ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.SECONDARY)\n              .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
      ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.COMPACT)\n              .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(10)"), /重试钮/],
    ['slot 重试钮丢前景', L, (t) => t.replace(
      "          .fontColor($r('app.color.desktop_state_business_primary'))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.retry(); })",
      "          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.retry(); })"), /slot/],
    ['AddMenu 行 hover 回 Auto', A, (t) => t.replace(
      "      }).hoverEffect(HoverEffect.None)\n      .onHover((hovered: boolean): void => {\n        if (hovered && this.rowEnabled(creatorRow)) { this.hoverRow = id; }",
      "      }).hoverEffect(HoverEffect.Auto)\n      .onHover((hovered: boolean): void => {\n        if (hovered && this.rowEnabled(creatorRow)) { this.hoverRow = id; }"), /弹层行/],
    ['AddMenu 行丢自绘 hover 底', A, (t) => t.replace(
      ".backgroundColor(this.hoverRow === id && this.rowEnabled(creatorRow) ?\n        $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(Color.Transparent)"), /弹层行/],
    ['AddMenu 图标丢着色', A, (t) => t.replace(
      "        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')\n          .colorFilter($r('app.color.desktop_surface_label_primary_dimmed'))",
      "        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')"), /图标/],
    ['Cordis 入口图标丢着色', C, (t) => t.replace(
      "            .colorFilter($r('sys.color.font_primary'))\n            .draggable(false).accessibilityLevel('no')",
      "            .draggable(false).accessibilityLevel('no')"), /折叠入口/],
    ['Cordis 入口文本丢前景', C, (t) => t.replace(
      "Text('Cordis Plugin').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))\n              .layoutWeight(1).maxLines(1)",
      "Text('Cordis Plugin').fontSize(Fs.SECONDARY).layoutWeight(1).maxLines(1)"), /文本/],
    ['Schedule 筛选 chip 回 Auto', P, (t) => t.replace(
      "            .hoverEffect(HoverEffect.None)\n            .onHover((hovered: boolean): void => {\n              if (hovered) { this.filterHover = item; }",
      "            .hoverEffect(HoverEffect.Auto)\n            .onHover((hovered: boolean): void => {\n              if (hovered) { this.filterHover = item; }"), /筛选 chip/],
    ['Schedule 筛选 chip 丢 hover 底', P, (t) => t.replace(
      ".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(this.filter === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)"), /筛选 chip/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    const orig = sources[key];
    const changed = mutate(orig);
    if (changed === orig) { console.error(`✗ 自检：变异锚点未命中（${name}）`); missed += 1; continue; }
    const hit = judge({ ...sources, [key]: changed }).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}