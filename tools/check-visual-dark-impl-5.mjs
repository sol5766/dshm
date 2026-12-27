// 第 10 轮任务 1 门禁：主按钮 primary token 收口 + 文件预览/状态错误色残留。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 覆盖：
//   - color.json / desktop_surface_tokens.json / desktop_approval_allow_style.json 亮暗精确值：
//     desktop_action_fill 收口为 WebUI primary 黑/白（亮 #0F1115 / 暗 #F9FAFB，= button-primary-fill = brand-primary）；
//     primary 前景 / hover / 旧错误色 / warn 令牌不回退；主按钮 fill×ink、fill×hover 对比度 ≥ 7。
//   - DesktopPluginAddMenu.ets：文字/加号/下箭头取 desktop_surface_label_primary_foreground，
//     容器底色走 desktop_action_fill + hover，保留沉浸材质/菜单/键盘/无障碍锚点，不得回退 ON_BRAND_TEXT。
//   - DesktopTerminalChrome.ets：关闭确认从白字压红底改为 WebUI primary 黑/白 + 反色前景 + hover，
//     保留焦点环/ALERT_DIALOG/Escape/取消默认焦点。
//   - 旧 workspace_status_error 调用点（DesktopVoiceSettingsMicrophone / DesktopThemeSettings /
//     DesktopTimelineDock）迁移 desktop_state_error_primary；插件面保留两处通知不回退。
//   - DesktopFilesPane.ets：D8-11 树注释 failed / 分隔预览 notice（warn-label + warn-tertiary 底）/
//     预览错误与状态文案 secondary 不回退。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ETS = 'entry/src/main/ets/desktop/';
const FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  baseApproval: 'entry/src/main/resources/base/element/desktop_approval_allow_style.json',
  darkApproval: 'entry/src/main/resources/dark/element/desktop_approval_allow_style.json',
  pluginAdd: ETS + 'DesktopPluginAddMenu.ets',
  terminal: ETS + 'DesktopTerminalChrome.ets',
  voiceMic: ETS + 'DesktopVoiceSettingsMicrophone.ets',
  theme: ETS + 'DesktopThemeSettings.ets',
  dock: ETS + 'DesktopTimelineDock.ets',
  files: ETS + 'DesktopFilesPane.ets',
  nativePlugin: ETS + 'DesktopNativePluginSurface.ets',
};

const OLD = 'workspace_status_error';
const NEW = 'desktop_state_error_primary';

// 亮 / 暗精确值（WebUI design-platform.css:198,261,262,263,291,332,373,415,446 真源）。
const TOKENS = [
  ['baseColor', 'desktop_action_fill', '#0F1115', '#F9FAFB', 'WebUI button-primary-fill = brand-primary（neutral-bluish-1000/50）'],
  ['baseSurface', 'desktop_surface_label_primary', '#0F1115', '#F9FAFB', 'WebUI label-primary'],
  ['baseSurface', 'desktop_surface_label_primary_foreground', '#FFFFFF', '#0F1115', 'WebUI label-primary-foreground'],
  ['baseApproval', 'desktop_approval_primary_hover', '#43454A', '#EBEEF2', 'WebUI button-primary-hover（中性 bluish-700/200）'],
  ['baseApproval', 'desktop_approval_primary_fill', '#0F1115', '#F9FAFB', '审批/主按钮 fill'],
  ['baseApproval', 'desktop_approval_primary_ink', '#FFFFFF', '#0F1115', '审批/主按钮 ink'],
  ['baseColor', OLD, '#EC1313', '#F25A5A', '旧错误色语义值（仅插件面通知保留消费）'],
  ['baseColor', NEW, '#EC1313', '#F25A5A', 'WebUI state-error-primary（red-600/400）'],
  ['baseColor', 'desktop_state_warn_label', '#DD8629', '#DD8629', 'WebUI state-warn-label（amber-600）'],
  ['baseSurface', 'desktop_surface_warn_tertiary', '#FEF5E7', '#27241F', 'WebUI state-warn-tertiary（amber-100/900）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) { problems.push(`✗ 缺少资源文件 ${label}`); return map; }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}
function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function luminance(hex) {
  const raw = hex.replace('#', '');
  const rgb = raw.length === 8 ? raw.slice(2) : raw;
  const r = parseInt(rgb.slice(0, 2), 16);
  const g = parseInt(rgb.slice(2, 4), 16);
  const b = parseInt(rgb.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}
function walkEts(dir, out) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return;
  for (const name of readdirSync(abs)) {
    const rel = join(dir, name).replace(/\\/g, '/');
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) walkEts(rel, out);
    else if (name.endsWith('.ets')) out.push(rel);
  }
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const needPattern = (key, pattern, label) => {
    if (!pattern.test(t[key])) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };

  // ── A. 资源令牌：亮暗精确值 + 主按钮对比度 ───────────────────────────────────
  {
    const maps = {
      baseColor: colorMap(t.baseColor, problems, FILES.baseColor),
      darkColor: colorMap(t.darkColor, problems, FILES.darkColor),
      baseSurface: colorMap(t.baseSurface, problems, FILES.baseSurface),
      darkSurface: colorMap(t.darkSurface, problems, FILES.darkSurface),
      baseApproval: colorMap(t.baseApproval, problems, FILES.baseApproval),
      darkApproval: colorMap(t.darkApproval, problems, FILES.darkApproval),
    };
    for (const [key, name, b, d, source] of TOKENS) {
      const baseActual = key === 'baseSurface' ? maps.baseSurface.get(name)
        : key === 'baseApproval' ? maps.baseApproval.get(name) : maps.baseColor.get(name);
      const darkActual = key === 'baseSurface' ? maps.darkSurface.get(name)
        : key === 'baseApproval' ? maps.darkApproval.get(name) : maps.darkColor.get(name);
      if (baseActual !== b) problems.push(`✗ base ${name} 期望 ${b}，实际 ${baseActual ?? '缺失'}（${source}）`);
      if (darkActual !== d) problems.push(`✗ dark ${name} 期望 ${d}，实际 ${darkActual ?? '缺失'}（${source}）`);
    }
    // 旧品牌蓝不得回流。
    if (t.baseColor.includes('#E60A59F7') || t.darkColor.includes('#E60A59F7')) {
      problems.push('✗ 颜色资源残留旧品牌蓝 #E60A59F7（desktop_action_fill 已收口为 primary 黑/白）');
    }
    // 主按钮 fill / ink / hover 的对比度必须足够（避免重演白字压暗红的 3.3:1）。
    for (const [tier, fill, ink, hover] of [
      ['base', '#0F1115', '#FFFFFF', '#43454A'],
      ['dark', '#F9FAFB', '#0F1115', '#EBEEF2'],
    ]) {
      const rest = contrast(fill, ink);
      const hovered = contrast(hover, ink);
      if (rest < 7) problems.push(`✗ ${tier} primary fill×ink 对比 ${rest.toFixed(2)} < 7`);
      if (hovered < 7) problems.push(`✗ ${tier} primary hover×ink 对比 ${hovered.toFixed(2)} < 7`);
    }
    // 桌面语义唯一：desktop_action_fill 与 desktop_surface_label_primary 同档同值。
    for (const [label, color, surface] of [
      ['base', maps.baseColor, maps.baseSurface],
      ['dark', maps.darkColor, maps.darkSurface],
    ]) {
      if (color.get('desktop_action_fill') !== surface.get('desktop_surface_label_primary')) {
        problems.push(`✗ ${label} desktop_action_fill 与 desktop_surface_label_primary 不一致`);
      }
    }
  }

  // ── B. DesktopPluginAddMenu：primary 前景/图标/hover + 保留材质/菜单/键盘/无障碍 ──
  {
    need('pluginAdd', "actionButtonMaterial($r('app.color.desktop_action_fill'))", '沉浸材质仍取 primary fill');
    // 仅容忍链式换行与缩进变化（R305 后图标/文字位于 Row/Stack 内）；仍要求同一控件紧邻的 colorFilter/fontColor 精确取反色前景 token。
    needPattern('pluginAdd',
      /Image\(\$r\('app\.media\.dsh_reference_menu_plus_inverse'\)\)\.width\(13\)\.height\(13\)\.supportSvg2\(true\)\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/,
      '加号图标取反色前景（colorFilter 保留描边）');
    needPattern('pluginAdd',
      /Text\(\$r\('app\.string\.desktop_plugin_install_add'\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/,
      '按钮文字取反色前景');
    need('pluginAdd', "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))",
      '下箭头取反色前景（colorFilter 保留描边）');
    need('pluginAdd', '@State private hovered: boolean = false;', 'hover 状态');
    need('pluginAdd', ".backgroundColor(this.hovered && this.canAdd ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_action_fill'))",
      '主按钮 fill/hover 黑/白（禁用臂不回 hover）');
    need('pluginAdd', '.onHover((isHover: boolean): void => { this.hovered = isHover; })', 'hover 接线');
    // 结构与交互保留
    need('pluginAdd', ".key('desktopPluginOpenInstall').id('desktopPluginOpenInstall').height(32).padding(this.compact ? 0 : { left: 12, right: 12 })\n        .constraintSize(this.compact ? { minWidth: 32, maxWidth: 32 } : { minWidth: 0 })\n        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })",
      '主按钮 split 左段几何/key/id（外角 12、右内角 0）');
    need('pluginAdd', ".key('desktopPluginAddMore').id('desktopPluginAddMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })",
      'split 右箭头段几何（宽 32、左内角 0、右外角 12）');
    need('pluginAdd', "this.addHoverMaterial = actionButtonMaterial($r('app.color.desktop_approval_primary_hover'))", 'addHover 沉浸材质初始化');
    need('pluginAdd', "this.moreHoverMaterial = actionButtonMaterial($r('app.color.desktop_approval_primary_hover'))", 'moreHover 沉浸材质初始化');
    need('pluginAdd', ".systemMaterial(this.hovered && this.canAdd ? this.addHoverMaterial : this.addMaterial)", '沉浸材质挂点保持');
    need('pluginAdd', ".systemMaterial(this.moreHovered && this.canAdd ? this.moreHoverMaterial : this.moreMaterial)", 'split 右段沉浸材质挂点');
    need('pluginAdd', '.enabled(this.canAdd)', 'enabled 保持');
    need('pluginAdd', ".accessibilityText($r('app.string.desktop_plugin_add_method')).accessibilitySelected(this.open)", '右段无障碍锚点（选择添加方式 + 展开态）');
    need('pluginAdd', '.bindPopup(this.open, { builder: this.Popup(), placement: Placement.BottomRight', '添加方式弹层保持');
    need('pluginAdd', "/** 工作台根区宽度（vp），用于弹层宽度自适应；0 或无效值沿用 320。 */\n  @Prop viewportWidth: number = 0;",
      '弹层宽度来源 viewportWidth（旧调用缺省 0）');
    need('pluginAdd', "private popupWidth(): number {\n    if (!Number.isFinite(this.viewportWidth) || this.viewportWidth <= 0) { return 320; }\n    return Math.max(1, Math.min(320, this.viewportWidth - 48));\n  }",
      '弹层宽度纯函数：有效正宽 max(1,min(320,vw-48))，无效/未测 320');
    need('pluginAdd', ".key('desktopPluginAddPopup').width(this.popupWidth()).padding(4)", '弹层几何走自适应宽度并保留 pad4');
    absent('pluginAdd', 'HarmonyColor.ON_BRAND_TEXT', '不得残留品牌白字');
    absent('pluginAdd', 'Color.White', '不得硬编码白字/白图标');
    absent('pluginAdd', '#E60A59F7', '不得写死旧品牌蓝');
  }

  // ── C. DesktopTerminalChrome：关闭确认改 primary，白字压红底不回退 ──────────────
  {
    need('terminal', '@State private confirmHovered: boolean = false;', '关闭确认 hover 状态');
    need('terminal', "type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL\n        }).key('desktopTerminalCloseConfirm').height(36).padding({ left: 14, right: 14 })",
      '关闭确认改 TEXTUAL 与主按钮几何');
    need('terminal', ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))\n          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')\n            : $r('app.color.desktop_action_fill'))",
      '关闭确认 primary 黑/白 + 反色前景');
    need('terminal', '.onHover((isHover: boolean): void => { this.confirmHovered = isHover; })', '关闭确认 hover 接线');
    need('terminal', '.focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onConfirm)', '关闭确认焦点环与回调保持');
    need('terminal', '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)', '关闭确认 ALERT_DIALOG 角色保持');
    need('terminal', ".key('desktopTerminalCloseCancel')", '取消钮保持');
    absent('terminal', 'Color.White', '关闭确认不得回退白字压红底');
    absent('terminal', OLD, '不得残留旧错误色调用');
    absent('terminal', 'ButtonStyleMode.EMPHASIZED', '关闭确认不得回退系统蓝 EMPHASIZED');
  }

  // ── D. 旧 workspace_status_error 调用点迁移 ──────────────────────────────────
  {
    need('voiceMic', `Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))`,
      '设备不可用提示取 state-error-primary');
    need('voiceMic', `Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}')).layoutWeight(1)`, '预览错误保持 state-error-primary');
    if (count(t.voiceMic, `$r('app.color.${NEW}')`) !== 2) problems.push('✗ voiceMic: 应恰有 2 处 desktop_state_error_primary');
    absent('voiceMic', OLD, '不得残留旧错误色');

    need('theme', `Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}')).padding({ top: 8, bottom: 16 })`, '主题写入错误取 state-error-primary');
    absent('theme', OLD, '不得残留旧错误色');

    need('dock', `Text($r('app.string.desktop_timeline_dock_remove_failed')).fontSize(Fs.CAPTION).key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.${NEW}')).padding({ left: 12 })`,
      '停靠移除失败行取 state-error-primary');
    absent('dock', OLD, '不得残留旧错误色');

    // 插件面（非本轮授权）保留两处原生通知；其余 ets 不得再消费旧错误色。
    if (count(t.nativePlugin, `$r('app.color.${OLD}')`) !== 2) {
      problems.push(`✗ nativePlugin: 插件面应保留 2 处 ${OLD} 通知（不得被本轮改动）`);
    }
    const legacy = [];
    walkEts('entry/src/main/ets', legacy);
    const strays = [];
    for (const rel of legacy) {
      if (rel === FILES.nativePlugin) continue;
      if (read(rel).includes(OLD)) strays.push(rel);
    }
    if (strays.length) problems.push(`✗ 仍残留 ${OLD} 调用的非插件文件：${strays.join(', ')}`);
  }

  // ── E. DesktopFilesPane：D8-11 文件预览/树注释/Excel notice 颜色 ───────────────
  {
    // R632 起树注释提示行统一为 WebUI FileTree.module.css:109-114 的 label-tertiary（含 failed），不再按 failed/非 failed 分档。
    need('files', ".key('desktopFileNote-' + this.rowKey(row))\n      .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)\n      .fontColor($r('app.color.desktop_surface_label_tertiary'))", '树注释（含 failed）取 label-tertiary');
    need('files', "Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label')).width('100%')",
      '分隔/工作簿问题提示取 warn-label');
    need('files', ".width('100%').padding(16).backgroundColor($r('app.color.desktop_surface_warn_tertiary'))",
      '问题块底取 state-warn-tertiary（Excel .notice）');
    need('files', ".id('desktopFilePreviewError').fontSize(desktopSecondaryFontSize(this.typography.textSize))", '预览错误 secondary 字号');
    need('files', ".fontColor($r('app.color.desktop_surface_label_secondary')).textAlign(TextAlign.Center)", '预览错误 secondary 居中');
    need('files', "Text($r('app.string.desktop_files_preview_unreachable'))\n          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(12)", '预览不可达 secondary');
    need('files', "Text(this.previewError).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(12)", '预览失败 secondary');
    need('files', "Text($r('app.string.desktop_html_preview_failed')).key('desktopHtmlPreviewProblem')\n          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(16)", 'HTML 预览失败 secondary');
    absent('files', 'sys.color.warning', '不得残留 sys.color.warning');
    absent('files', OLD, '不得残留旧错误色');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R10-1 主按钮 primary token 收口 + 文件预览/状态错误色残留（DesktopPluginAddMenu / TerminalChrome 关闭确认 / 旧错误色迁移 / FilesPane D8-11）');

if (process.argv.includes('--self-test')) {
  const setColor = (text, name, value) => {
    const parsed = JSON.parse(text);
    parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
    return JSON.stringify(parsed, null, 2);
  };
  const dropColor = (text, name) => {
    const parsed = JSON.parse(text);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const mutations = [
    ['baseColor', (t) => setColor(t, 'desktop_action_fill', '#E60A59F7'), /base desktop_action_fill|旧品牌蓝/],
    ['darkColor', (t) => setColor(t, 'desktop_action_fill', '#0F1115'), /dark desktop_action_fill/],
    ['baseColor', (t) => dropColor(t, 'desktop_action_fill'), /base desktop_action_fill.*缺失/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary_foreground', '#FEFEFE'), /base desktop_surface_label_primary_foreground/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_label_primary'), /dark desktop_surface_label_primary.*缺失/],
    ['baseApproval', (t) => setColor(t, 'desktop_approval_primary_hover', '#EBEEF2'), /base desktop_approval_primary_hover|base primary hover/],
    ['darkApproval', (t) => setColor(t, 'desktop_approval_primary_hover', '#43454A'), /dark desktop_approval_primary_hover/],
    ['baseColor', (t) => setColor(t, NEW, '#F25A5A'), /base desktop_state_error_primary/],
    ['darkColor', (t) => setColor(t, OLD, '#FF9794'), /dark workspace_status_error/],
    ['baseColor', (t) => setColor(t, 'desktop_state_warn_label', '#DD862A'), /base desktop_state_warn_label/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_warn_tertiary', '#27241E'), /dark desktop_surface_warn_tertiary/],
    ['pluginAdd', (t) => t.replace("Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20)\n              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))", "Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20).fontColor(HarmonyColor.ON_BRAND_TEXT)"), /pluginAdd: 按钮文字取反色前景|不得残留品牌白字/],
    ['pluginAdd', (t) => t.replace("Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))", "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)"), /pluginAdd: 加号图标/],
    ['pluginAdd', (t) => t.replace(".colorFilter($r('app.color.desktop_surface_label_primary_foreground'))", ".colorFilter($r('app.color.desktop_surface_label_primary'))"), /pluginAdd: 加号图标/],
    ['pluginAdd', (t) => t.replace("Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))", "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)"), /pluginAdd: 下箭头/],
    ['pluginAdd', (t) => t.replace(".backgroundColor(this.hovered && this.canAdd ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_action_fill'))", ".backgroundColor($r('app.color.desktop_action_fill'))"), /pluginAdd: 主按钮 fill\/hover/],
    ['pluginAdd', (t) => t.replace('.onHover((isHover: boolean): void => { this.hovered = isHover; })', ''), /pluginAdd: hover 接线/],
    ['pluginAdd', (t) => t.replace(".key('desktopPluginAddPopup').width(this.popupWidth()).padding(4)", ".key('desktopPluginAddPopup').width(320).padding(4)"), /pluginAdd: 弹层几何/],
    ['pluginAdd', (t) => t.replace('Math.max(1, Math.min(320, this.viewportWidth - 48))', 'Math.min(320, this.viewportWidth)'), /pluginAdd: 弹层宽度纯函数/],
    ['pluginAdd', (t) => t.split("actionButtonMaterial($r('app.color.desktop_action_fill'))").join("actionButtonMaterial($r('app.color.desktop_surface_label_primary'))"), /pluginAdd: 沉浸材质/],
    ['pluginAdd', (t) => t.replace('.systemMaterial(this.hovered && this.canAdd ? this.addHoverMaterial : this.addMaterial)', ''), /pluginAdd: 沉浸材质挂点/],
    ['pluginAdd', (t) => t.replace('.systemMaterial(this.moreHovered && this.canAdd ? this.moreHoverMaterial : this.moreMaterial)', ''), /pluginAdd: split 右段沉浸材质挂点/],
    ['pluginAdd', (t) => t.replace('this.hovered && this.canAdd ? this.addHoverMaterial', 'this.hovered ? this.addHoverMaterial'), /pluginAdd: 沉浸材质挂点/],
    ['pluginAdd', (t) => t.replace('this.moreHovered && this.canAdd ? this.moreHoverMaterial', 'this.moreHovered ? this.moreHoverMaterial'), /pluginAdd: split 右段沉浸材质挂点/],
    ['pluginAdd', (t) => t.split("actionButtonMaterial($r('app.color.desktop_approval_primary_hover'))").join("actionButtonMaterial($r('app.color.desktop_action_fill'))"), /pluginAdd: .*沉浸材质/],
    ['terminal', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_primary_foreground'))\n          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')\n            : $r('app.color.desktop_action_fill'))", ".fontColor(Color.White).backgroundColor($r('app.color.workspace_status_error'))"), /terminal: 关闭确认 primary/],
    ['terminal', (t) => t.replace('.onHover((isHover: boolean): void => { this.confirmHovered = isHover; })', ''), /terminal: 关闭确认 hover/],
    ['terminal', (t) => t.replace('type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL\n        }).key(\'desktopTerminalCloseConfirm\')', 'type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED\n        }).key(\'desktopTerminalCloseConfirm\')'), /terminal: 关闭确认/],
    ['voiceMic', (t) => t.replace(`.fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))\n      } else if`, `.fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}'))\n      } else if`), /voiceMic: 设备不可用提示|不得残留旧错误色/],
    ['theme', (t) => t.replace(`Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))`, `Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}'))`), /theme: 主题写入错误|不得残留旧错误色/],
    ['dock', (t) => t.replace(`.key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.${NEW}'))`, `.key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.${OLD}'))`), /dock: 停靠移除失败行|不得残留旧错误色/],
    ['nativePlugin', (t) => t.replace(`$r('app.color.${OLD}')`, "$r('sys.color.font_tertiary')"), /nativePlugin: 插件面应保留 2 处/],
    ['files', (t) => t.replace(".key('desktopFileNote-' + this.rowKey(row))\n      .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)\n      .fontColor($r('app.color.desktop_surface_label_tertiary'))", ".key('desktopFileNote-' + this.rowKey(row))\n      .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)\n      .fontColor($r('app.color.desktop_surface_label_secondary'))"), /files: 树注释/],
    ['files', (t) => t.replace(".width('100%').padding(16).backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", ".width('100%').padding(16)"), /files: 问题块底/],
    ['files', (t) => t.replace("Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label')).width('100%')", "Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('sys.color.warning')).width('100%')"), /files: 分隔\/工作簿问题提示/],
    ['files', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_secondary')).textAlign(TextAlign.Center)",
      ".fontColor($r('app.color.desktop_surface_label_tertiary')).textAlign(TextAlign.Center)"), /files: 预览错误 secondary/],
    ['files', (t) => t.replace(".id('desktopFilePreviewError').fontSize(desktopSecondaryFontSize(this.typography.textSize))",
      ".id('desktopFilePreviewError').fontSize(Fs.COMPACT)"), /files: 预览错误 secondary 字号/],
    ['files', (t) => t.replace("Text($r('app.string.desktop_html_preview_failed')).key('desktopHtmlPreviewProblem')\n          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(16)", "Text($r('app.string.desktop_html_preview_failed')).key('desktopHtmlPreviewProblem')\n          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary')).padding(16)"), /files: HTML 预览失败 secondary/],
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
