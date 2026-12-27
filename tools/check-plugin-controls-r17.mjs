#!/usr/bin/env node
/**
 * 门禁 R17（2026-12-17 用户反馈修复）：插件 UI 图标描边着色 + 插件页刷新/添加控件几何。
 *
 * 用户反馈：「刚才改后很多图标莫名其妙变成实心了，还有很多圆角也不对」。
 * 根因：
 *   1. ArkUI `Image(...).fillColor(...)` 会填充 SVG 轮廓（描边图标实心化、加号不可见、chevron 变实心三角）；
 *      正确 API 是 `.colorFilter(...)`（保留描边/透明孔/alpha）。插件范围所有 Image 图标统一 colorFilter。
 *   2. WebUI `PluginManagerPage.module.css:674-702` 用 `.addButton / .addPrimary / .addMore`
 *      覆写 Button sm 尺寸：height 32 / padding 0 12 / font 13/20 / radius-md(12)。
 *      原 ArkUI 刷新钮 h28/r8/无前景（继承系统蓝）、添加插件为单颗胶囊且无分隔线。
 *
 * 钉：
 *   A. 插件 UI 文件组内不得出现 `.fillColor(`（Image 图标全部走 colorFilter），且关键图标 colorFilter 计数不丢；
 *   B. 刷新 outline 钮：TEXTUAL + 显式 label-primary 前景 + 透明底 + 0.5px hairline-l3（radius 12）边框 +
 *      h32/pad 0 12/radius 12 + 13/20 字 + 13px refresh 图标 colorFilter；
 *   C. 添加插件 split：左主钮（h32/pad 0 12/13 20/外角 12 左、右内角 0、直接 install）+ 右箭头钮
 *      （32×32/pad 0/左内角 0、右外角 12/0.5px 30% label-primary-foreground 分隔线/加号 13、chevron 12 colorFilter）；
 *      保留双击分区（两段 Button）、弹层、键盘、无障碍、两段沉浸材质；不得回退单颗按钮 buttonWidth/点击 x 分区 hack
 *      （R388+ 后 Popup 贡献滚动区的 onAreaChange 只读 area.height 判定占位，属合法测量，不算 hack）；
 *   D. 安装进行中的页头主钮同步 addButton 覆写（h32/r12/pad 12/13 20）。
 *
 * 【对照臂（--self-test）】旧 refresh h28/r8、系统蓝无前景、单颗 add 旧 hack、内角/外角回退、分隔线丢失、
 * 加号/chevron 退 fillColor 或缺 colorFilter、插件范围回退 fillColor —— 每个变异体必须判红。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ETS = 'entry/src/main/ets/desktop/';

const FILES = {
  pane: ETS + 'DesktopPluginsPane.ets',
  addMenu: ETS + 'DesktopPluginAddMenu.ets',
};

/** 已修复的 Image→colorFilter 图标计数（插件范围 35 处）。 */
const ICON_FILES = {
  'DesktopPluginsPane.ets': 13,
  'DesktopPluginInstallDialog.ets': 7,
  'DesktopPluginMaintenanceDialog.ets': 5,
  'DesktopPluginAddMenu.ets': 2,
  'DesktopPluginMarketDetail.ets': 2,
  'DesktopPluginSettings.ets': 2,
  'DesktopCordisControl.ets': 1,
  'DesktopMarketInstallConfirm.ets': 1,
  'DesktopPluginBundleComponents.ets': 1,
  'DesktopPluginCompatibility.ets': 1,
};

function pluginUiFiles() {
  const dir = join(ROOT, ETS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ets') &&
      (/^Desktop(Plugin|Market|Cordis)/.test(name) || name === 'DesktopPluginsPane.ets' ||
        name === 'DesktopNativePluginSurface.ets'))
    .sort();
}

function loadSources() {
  const sources = {};
  for (const rel of Object.values(FILES)) {
    sources[rel] = readFileSync(join(ROOT, rel), 'utf8');
  }
  const icons = {};
  for (const name of pluginUiFiles()) {
    icons[name] = readFileSync(join(ROOT, ETS + name), 'utf8');
  }
  return { sources, icons };
}

function countOf(text, needle) {
  return text.split(needle).length - 1;
}

/** 纯函数：judge({ sources, icons })。 */
export function judge(input) {
  const problems = [];
  const { sources, icons } = input;
  const pane = sources[FILES.pane] ?? '';
  const addMenu = sources[FILES.addMenu] ?? '';

  if (!pane) problems.push('✗ 缺少文件：' + FILES.pane);
  if (!addMenu) problems.push('✗ 缺少文件：' + FILES.addMenu);

  // ── A. 插件范围 Image 图标统一 colorFilter，不得再有 fillColor ──────────────
  for (const [name, text] of Object.entries(icons)) {
    const fill = countOf(text, '.fillColor(');
    if (fill > 0) {
      problems.push(`✗ ${name}：插件 UI 仍有 ${fill} 处 .fillColor(（描边图标会变实心，须改 colorFilter）`);
    }
  }
  let iconTotal = 0;
  for (const [name, min] of Object.entries(ICON_FILES)) {
    const text = icons[name];
    if (text === undefined) {
      problems.push(`✗ 缺少插件文件：${name}`);
      continue;
    }
    const got = countOf(text, '.colorFilter(');
    iconTotal += got;
    if (got < min) {
      problems.push(`✗ ${name}：colorFilter 图标 ${got} 处，少于锚点 ${min}（图标着色被删/回退 fillColor？）`);
    }
  }
  if (iconTotal < 35) {
    problems.push(`✗ 插件范围 colorFilter 图标总数 ${iconTotal} < 35（R17 修复计数锚点）`);
  }

  // ── B. 插件页头刷新钮：WebUI .addButton 覆写（h32/pad12/r12/13-20）+ outline label-primary ──
  {
    const rKey = pane.indexOf(".key('desktopPluginRefresh')");
    const rEnd = pane.indexOf(".key('desktopPluginRefreshProgress')");
    if (rKey < 0 || rEnd < 0 || rEnd <= rKey) {
      problems.push('✗ refresh：找不到 desktopPluginRefresh 按钮链');
    } else {
      const block = pane.slice(Math.max(0, rKey - 2200), rEnd);
      const must = [
        ['Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {', 'refresh 须用 TEXTUAL 显式着色（不得继承系统蓝）'],
        [".key('desktopPluginRefresh').height(32).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).borderRadius(Radius.M)", 'refresh 几何须 h32 / pad 0 12 / r12'],
        ['.backgroundColor(this.refreshHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)', 'refresh 透明底 + hover surface_hover'],
        [".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })", 'refresh outline 0.5px hairline-l3 圆角 12 边框'],
        [".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .fontColor($r('app.color.desktop_surface_label_primary'))", 'refresh 显式 label-primary 前景（按钮链 fontColor 须精确为 app.color.desktop_surface_label_primary）'],
        ['.fontSize(Fs.COMPACT).lineHeight(20)', 'refresh 字 13/20（.addButton 覆写）'],
        ['dsh_browser_refresh_outline', 'refresh 13px 图标保留'],
        ["Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_primary'))", 'refresh 图标 colorFilter label-primary（须精确为 app.color.desktop_surface_label_primary）'],
        ['.focusBox(desktopFocusBox()).focusOnTouch(false)', 'refresh 焦点环保留'],
        ['.enabled(this.refreshEnabled())', 'refresh 禁用态保留'],
      ];
      for (const [needle, label] of must) {
        if (!block.includes(needle)) problems.push('✗ refresh：' + label);
      }
      if (!/\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)[^\n]*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/.test(block)) {
        problems.push('✗ refresh：文字须 13/20 + 显式 label-primary 前景（须精确为 app.color.desktop_surface_label_primary，不得继承系统蓝）');
      }
      if (block.includes('ButtonStyleMode.NORMAL')) problems.push('✗ refresh：不得回退 ButtonStyleMode.NORMAL（系统蓝）');
      if (block.includes('height(28)')) problems.push('✗ refresh：不得回退 h28（WebUI .addButton 覆写为 32）');
      if (block.includes('.borderRadius(Radius.S)')) problems.push('✗ refresh：不得回退 Radius.S(8)（WebUI radius-md 12）');
      if (block.includes('padding({ left: 10, right: 10 })')) problems.push('✗ refresh：不得回退 padding 10（WebUI .addButton 0 12）');
      if (/dsh_browser_refresh_outline[\s\S]{0,240}?\.fillColor\(/.test(block)) {
        problems.push('✗ refresh：刷新图标须 colorFilter（fillColor 会把描边圆变实心圆）');
      }
    }
    const taskAnchor = '.height(32).borderRadius(Radius.M).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).key(INSTALL_TRIGGER_ID).id(INSTALL_TRIGGER_ID)';
    if (!pane.includes(taskAnchor)) {
      problems.push('✗ 页头安装任务主钮：WebUI .addButton 同样覆写为 h32/pad 12/radius 12');
    }
    if (!pane.includes("Text($r('app.string.desktop_plugin_install_task')).fontSize(Fs.COMPACT).lineHeight(20)")) {
      problems.push('✗ 页头安装任务主钮：文字须 13/20（新增 .addButton 覆写）');
    }
  }

  // ── C. 添加插件 split：左主钮 + 右 32 宽箭头钮，外角 12 / 内角 0 / 0.5px 30% 分隔线 ──
  if (addMenu) {
    const buildAt = addMenu.indexOf('build() {');
    const body = buildAt >= 0 ? addMenu.slice(buildAt) : addMenu;
    const must = [
      ["Row({ space: 0 }) {", 'split 组容器 Row 存在'],
      [".key('desktopPluginOpenInstall').id('desktopPluginOpenInstall').height(32).padding(this.compact ? 0 : { left: 12, right: 12 })\n        .constraintSize(this.compact ? { minWidth: 32, maxWidth: 32 } : { minWidth: 0 })\n        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })",
        '左主钮：h32 / pad 0 12 / 外角(左上+左下) 12、右内角 0'],
      [".key('desktopPluginAddMore').id('desktopPluginAddMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })",
        '右箭头钮：宽 32 高 32 / pad 0 / 左内角 0、右外角(右上+右下) 12'],
      ["Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')",
        '0.5px 30% label-primary-foreground 左分隔线（token + opacity 合成）'],
      ['.systemMaterial(this.hovered && this.canAdd ? this.addHoverMaterial : this.addMaterial)', '左主钮沉浸材质保留'],
      ['.systemMaterial(this.moreHovered && this.canAdd ? this.moreHoverMaterial : this.moreMaterial)', '右箭头钮沉浸材质（视觉一致）'],
      ['.onClick((): void => { this.install(); })', '左主钮点击直接安装'],
      ['.onClick((): void => { this.toggle(); })', '右箭头钮点击开添加方式弹层'],
      [".accessibilityText($r('app.string.desktop_plugin_install_add'))", '左主钮读屏文案保留'],
      [".accessibilityText($r('app.string.desktop_plugin_add_method')).accessibilitySelected(this.open)", '右箭头钮读屏文案（选择添加方式 + 展开态）'],
      ['KEYCODE_DPAD_DOWN', '右箭头钮键盘 ArrowDown 开菜单保留'],
      ['.bindPopup(this.open, { builder: this.Popup(), placement: Placement.BottomRight', '添加方式弹层保留'],
    ];
    for (const [needle, label] of must) {
      if (!body.includes(needle)) problems.push('✗ add split：' + label);
    }
    const btnCount = countOf(body, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {');
    if (btnCount < 2) problems.push(`✗ add split：须为两段 Button（当前 ${btnCount} 段，仍像单颗胶囊）`);
    const moreAt = body.indexOf(".key('desktopPluginAddMore')");
    const popupAt = body.indexOf('.bindPopup(this.open');
    if (moreAt < 0 || popupAt < 0 || popupAt < moreAt) {
      problems.push('✗ add split：弹层须挂在右箭头钮上（align end）');
    }
    // 添加方式弹层外框：bindPopup 显式 radius: DESKTOP_RADIUS_LG，且保留原 systemMaterial 接线。
    const popupEnd = popupAt >= 0 ? body.indexOf('alignItems(VerticalAlign.Center)', popupAt) : -1;
    const popupBlock = popupAt >= 0 ? body.slice(popupAt, popupEnd > popupAt ? popupEnd : undefined) : '';
    if (!/\bradius\s*:\s*DESKTOP_RADIUS_LG\b/.test(popupBlock)) {
      problems.push('✗ add split：添加方式弹层 bindPopup 须显式 radius: DESKTOP_RADIUS_LG（菜单外框 16vp）');
    }
    if (!/\bsystemMaterial\s*:\s*desktopMenuOptions\(Placement\.BottomRight\)\.systemMaterial\b/.test(popupBlock)) {
      problems.push('✗ add split：添加方式弹层 bindPopup 须保留 systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial');
    }
    if (!/import\s*\{[^}]*\bDESKTOP_RADIUS_LG\b[^}]*\}\s*from\s*'\.\/DesktopSurfaceTokens'/.test(addMenu)) {
      problems.push('✗ add split：DESKTOP_RADIUS_LG 须从 ./DesktopSurfaceTokens 引入');
    }
    if (!/Image\(\$r\('app\.media\.dsh_reference_menu_plus_inverse'\)\)\.width\(13\)\.height\(13\)\.supportSvg2\(true\)\s*\n\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/.test(body)) {
      problems.push('✗ add split：加号 13px 须 colorFilter label-primary-foreground（fillColor 在白底不可见）');
    }
    if (!/Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline_inverse'\)\)\.width\(12\)\.height\(12\)\.supportSvg2\(true\)\s*\n\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/.test(body)) {
      problems.push('✗ add split：chevron 12px 须 colorFilter label-primary-foreground（fillColor 会变实心三角）');
    }
    if (!/Text\(\$r\('app\.string\.desktop_plugin_install_add'\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/.test(body)) {
      problems.push('✗ add split：主钮文字 13/20 + label-primary-foreground 前景');
    }
    if (/Image\(\$r\('app\.media\.(dsh_reference_menu_plus_inverse|dsh_queue_chevron_down_outline_inverse)'\)\)[\s\S]{0,200}?\.fillColor\(/.test(body)) {
      problems.push('✗ add split：加号/chevron 不得用 fillColor');
    }
    // 单颗按钮 hack 语义：用 buttonWidth 状态记按钮宽、点击回调按 event.x 分区，或在 build() 按钮链上用
    // onAreaChange 量按钮宽。R388+ 起 Popup 贡献滚动区的 onAreaChange 只量 area.height（内容占位），属合法用法。
    const addBuild = addMenu.includes('build() {') ? addMenu.slice(addMenu.indexOf('build() {')) : addMenu;
    if (addMenu.includes('buttonWidth') || /\bevent\s*\.\s*x\b/.test(addMenu) || addBuild.includes('onAreaChange')) {
      problems.push('✗ add split：不得回退单颗按钮 buttonWidth / 点击 x 分区 hack');
    }
    if (!addMenu.includes('const occupied: boolean = Number(area.height) > 0;')) {
      problems.push('✗ add split：弹层贡献区高度测量（onAreaChange 读 area.height 判定占位）不得删除');
    }
    // MenuRow：WebUI Menu.module.css .item 仅 hover/focus-visible，无按下底色 → 关闭系统按下态。
    const menuRowAt = addMenu.indexOf('private MenuRow(');
    const menuRowEnd = menuRowAt >= 0 ? addMenu.indexOf('.onHover((hovered: boolean)', menuRowAt) : -1;
    const menuRow = menuRowAt >= 0 && menuRowEnd > menuRowAt ? addMenu.slice(menuRowAt, menuRowEnd) : '';
    if (!menuRow.includes('.hoverEffect(HoverEffect.None).stateEffect(false)')) {
      problems.push('✗ add 弹层 MenuRow：须 hoverEffect(HoverEffect.None).stateEffect(false) 关闭系统按下材质');
    }
    // 添加方式弹层宽度：WebUI `.addMenu{width:320px;max-width:calc(100vw - 48px)}`，宽度经 viewportWidth 透传，不再锁死 320。
    if (!addMenu.includes('@Prop viewportWidth: number = 0;')) {
      problems.push('✗ add 弹层宽度：须声明 @Prop viewportWidth（缺省 0 → 320）');
    }
    if (!addMenu.includes("private popupWidth(): number {\n    if (!Number.isFinite(this.viewportWidth) || this.viewportWidth <= 0) { return 320; }\n    return Math.max(1, Math.min(320, this.viewportWidth - 48));\n  }")) {
      problems.push('✗ add 弹层宽度：无效/未测保持 320，有效正宽取 Math.max(1, Math.min(320, viewportWidth - 48))');
    }
    if (!addMenu.includes(".key('desktopPluginAddPopup').width(this.popupWidth()).padding(4)")) {
      problems.push('✗ add 弹层宽度：外框须 width(this.popupWidth()).padding(4)');
    }
    if (!pane.includes('viewportWidth: this.viewportWidth')) {
      problems.push('✗ add 弹层宽度：DesktopPluginsPane 须把 viewportWidth 透传给 DesktopPluginAddMenu');
    }
  }

  return problems;
}

function main() {
  const input = loadSources();
  const problems = judge(input);
  let colorFilterTotal = 0;
  for (const name of Object.keys(ICON_FILES)) {
    colorFilterTotal += countOf(input.icons[name] ?? '', '.colorFilter(');
  }
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log(`PASS R17 插件 UI：图标 colorFilter ${colorFilterTotal} 处（fillColor 0），刷新 addButton h32/r12/outline label-primary，` +
    '添加插件 split（左主钮+右32箭头、外12/内0、0.5px 30% 分隔线、colorFilter 加号/chevron、双段沉浸材质）');
  if (process.argv.includes('--self-test')) selfTest(input);
}

function selfTest(base) {
  const rep = (value, from, to) => {
    if (!value.includes(from)) throw new Error(`self-test 变异锚点缺失：${from}`);
    return value.replace(from, to);
  };
  const repRe = (value, re, to) => {
    const out = value.replace(re, to);
    if (out === value) throw new Error(`self-test 变异锚点缺失：${re}`);
    return out;
  };
  const paneKey = FILES.pane;
  const addKey = FILES.addMenu;
  const mutations = [
    ['refresh 回退 h28/r8/pad10', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      ".key('desktopPluginRefresh').height(32).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).borderRadius(Radius.M)",
      ".key('desktopPluginRefresh').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)") } }), /refresh：.*(h32|Radius\.S|padding 10|r12)/],
    ['refresh 回退系统蓝前景', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      ".fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .addButton 13/20\n                  .fontColor($r('app.color.desktop_surface_label_primary'))",
      ".fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .addButton 13/20\n                  .fontColor($r('sys.color.font_primary'))") } }), /refresh：.*文字/],
    ['refresh 图标回退系统蓝', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      "Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')",
      "Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('sys.color.font_primary')).draggable(false).accessibilityLevel('no')") } }), /refresh：.*图标/],
    ['refresh 按钮链回退系统蓝', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .fontColor($r('app.color.desktop_surface_label_primary'))",
      ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .fontColor($r('sys.color.font_primary'))") } }), /refresh：.*前景/],
    ['refresh 回退 NORMAL', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            Row({ space: 4 }) {\n              // WebUI `PluginManagerPage.tsx:1842-1849`：目录读取/版本检查期间",
      "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n            Row({ space: 4 }) {\n              // WebUI `PluginManagerPage.tsx:1842-1849`：目录读取/版本检查期间") } }), /NORMAL|系统蓝/],
    ['refresh 边框丢圆角', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
      ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })") } }), /refresh：.*outline/],
    ['安装任务主钮回退 h28/r8', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      '.height(32).borderRadius(Radius.M).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).key(INSTALL_TRIGGER_ID).id(INSTALL_TRIGGER_ID)',
      '.height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 }).key(INSTALL_TRIGGER_ID).id(INSTALL_TRIGGER_ID)') } }), /安装任务主钮/],
    ['add 回退单颗按钮 hack', (s) => ({ ...s, sources: { ...s.sources, [addKey]: s.sources[addKey] + '\n  @State private buttonWidth: number = 0;\n' } }), /单颗按钮/],
    ['add 点击回调回退 event.x 分区', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.onClick((): void => { this.install(); })',
      '.onClick((event: ClickEvent): void => { if (Number(event.x) < 16) { this.install(); } else { this.toggle(); } })') } }), /单颗按钮|x 分区/],
    ['add 按钮链回退 onAreaChange 量宽', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.onHover((isHover: boolean): void => { this.hovered = isHover; })',
      '.onHover((isHover: boolean): void => { this.hovered = isHover; })\n        .onAreaChange((_old: Area, area: Area): void => { this.hovered = Number(area.width) > 0; })') } }), /单颗按钮|x 分区/],
    ['add 弹层贡献区高度测量被删', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      'const occupied: boolean = Number(area.height) > 0;', 'const occupied: boolean = false;') } }), /贡献区高度测量|area\.height/],
    ['add 缺右箭头段（仍单颗胶囊）', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      ".key('desktopPluginAddMore').id('desktopPluginAddMore').width(32).height(32).padding(0)",
      ".key('desktopPluginOpenInstall').id('desktopPluginOpenInstall').height(32)") } }), /add split：/],
    ['add 主钮内角回退 12', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })',
      '.borderRadius(Radius.M)') } }), /add split：左主钮/],
    ['add 右钮内角回退 12', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })',
      '.borderRadius(Radius.M)') } }), /add split：右箭头钮/],
    ['add 分隔线丢失', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      "Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')",
      '') } }), /add split：.*分隔线/],
    ['add 加号回退 fillColor', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))",
      "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n              .fillColor($r('app.color.desktop_surface_label_primary_foreground'))") } }), /fillColor|加号/],
    ['add chevron 丢 colorFilter', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))",
      "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)") } }), /add split：.*chevron|fillColor/],
    ['add 沉浸材质丢失', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.systemMaterial(this.moreHovered && this.canAdd ? this.moreHoverMaterial : this.moreMaterial)', '') } }), /add split：.*沉浸材质/],
    ['add 弹层缺 radius DESKTOP_RADIUS_LG', (s) => ({ ...s, sources: { ...s.sources, [addKey]: repRe(s.sources[addKey],
      /\bradius\s*:\s*DESKTOP_RADIUS_LG\s*,?/, '') } }), /add split：.*radius/],
    ['add 弹层丢 systemMaterial 接线', (s) => ({ ...s, sources: { ...s.sources, [addKey]: repRe(s.sources[addKey],
      /\bsystemMaterial\s*:\s*desktopMenuOptions\(Placement\.BottomRight\)\.systemMaterial\s*,?/, '') } }), /add split：.*systemMaterial/],
    ['add 弹层宽度回退固定 320', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      ".width(this.popupWidth()).padding(4)", '.width(320).padding(4)') } }), /add 弹层宽度/],
    ['add 弹层宽度丢下限', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      'Math.max(1, Math.min(320, this.viewportWidth - 48))', 'Math.min(320, this.viewportWidth - 48)') } }), /add 弹层宽度/],
    ['add 弹层宽度未透传', (s) => ({ ...s, sources: { ...s.sources, [paneKey]: rep(s.sources[paneKey],
      'viewportWidth: this.viewportWidth,', '') } }), /add 弹层宽度/],
    ['add 菜单行恢复系统按下态', (s) => ({ ...s, sources: { ...s.sources, [addKey]: rep(s.sources[addKey],
      '.hoverEffect(HoverEffect.None).stateEffect(false)', '.hoverEffect(HoverEffect.None)') } }), /MenuRow.*stateEffect/],
    ['插件范围图标回退 fillColor', (s) => ({ ...s, icons: { ...s.icons, 'DesktopPluginSettings.ets': rep(s.icons['DesktopPluginSettings.ets'],
      ".colorFilter($r('sys.color.font_tertiary'))", ".fillColor($r('sys.color.font_tertiary'))") } }), /fillColor|colorFilter/],
  ];
  let missed = 0;
  for (const [name, mutate, expect] of mutations) {
    const mutated = mutate(base);
    const problems = judge(mutated);
    if (problems.length === 0) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
      continue;
    }
    if (!problems.some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体判红原因不符（${name}）→ ${problems[0]}`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
