// 第 17 轮任务 1 门禁：描线 SVG 图标着色回归 + Schedule「新建」split 几何。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 背景：R16 真机截图里消息操作条（copy/like/share/read）、工具栏刷新、加号、chevron 等
// 描线 SVG 变成了实心图形 / 不可见 / 实心三角。根因是 entry 里对 `Image($r('app.media.*'))`
// 用了 `.fillColor(...)`：ArkUI 的 fillColor 是「填充」API，会把 `fill="none"` 的描线轮廓填死；
// 正确口径是 `.colorFilter(...)`（保留描边、透明孔与 alpha，填充型图标同样可着色）。
//
// 覆盖：
//   1) 非插件 entry 源码里 `Image` 节点不得再出现 `.fillColor(`（`this.fillColor()` 这类方法调用不算）。
//   2) DesktopReplyActions 消息操作条 Icon 用 `.colorFilter(this.iconColor(actionId, active))`；
//      对应 outline 资源确为 `fill="none"` + `stroke=` 的描线 SVG。
//   3) 动态资源 Image 图标（BrowserPane/ VoiceInput/ GoalBar/ ProcessPane/ InteractionPane/
//      Workspace sidebar_toggle/ DirectoryOpenButton primaryIcon）用 colorFilter，且
//      DirectoryOpenButton 的彩色位图应用图标分支保持不着色。
//   4) DesktopSchedulePane「新建」按 WebUI `TaskManagerPage.tsx` `.createGroup` + module.css
//      `.headerAction/.createPrimary/.createMore` 拆成两段：
//        左主钮 32 高 / padding 0 12 / 左上+左下 radius-md(12)、右内角 0；
//        右箭头钮 32×32 / padding 0 / 左内角 0、右侧 radius-md(12)；
//        右钮内左侧 0.5px 分隔线（foreground token + opacity 0.3 = color-mix 30% transparent）；
//        两段都保留 actionButtonMaterial + systemMaterial、hover 底色、focusBox、enabled；
//        主钮直接 openDraft，右钮独立 bindMenu 开「创建方式」；不再有整颗按钮命中区宽度分流。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ETS_ROOT = join(ROOT, 'entry/src/main/ets');
const MEDIA_ROOT = join(ROOT, 'entry/src/main/resources/base/media');
const PLUGIN_RE = /^(DesktopPlugin|DesktopMarket|DesktopCordis|DesktopNativePlugin)/;

const REPLY = 'desktop/DesktopReplyActions.ets';
const SCHEDULE = 'desktop/DesktopSchedulePane.ets';
const BROWSER = 'desktop/DesktopBrowserPane.ets';
const VOICE = 'desktop/DesktopVoiceInput.ets';
const GOAL = 'desktop/DesktopGoalBar.ets';
const PROCESS = 'desktop/DesktopProcessPane.ets';
const INTERACTION = 'desktop/DesktopInteractionPane.ets';
const WORKSPACE = 'pages/DesktopWorkspace.ets';
const DIR_OPEN = 'desktop/DesktopDirectoryOpenButton.ets';

// 描线（stroke-only）资源：fill="none" + stroke=，用 fillColor 会被填实。
const STROKE_ONLY = [
  'dsh_feedback_like_outline',
  'dsh_feedback_dislike_outline',
  'dsh_session_copy',
  'dsh_browser_refresh_outline',
  'dsh_reply_share',
  'dsh_reply_read_aloud',
  'dsh_reference_menu_plus_inverse',
  'dsh_queue_chevron_down_outline_inverse',
  'dsh_voice_microphone_outline',
];

function walk(dir, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith('.ets')) out.push(p);
  }
  return out;
}

function isPluginFile(p) {
  return PLUGIN_RE.test(basename(p)) || basename(p) === 'DesktopSettingsPlugins.ets';
}

function relKey(p) {
  return relative(ETS_ROOT, p).split(sep).join('/');
}

function loadAll() {
  const norm = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const out = {};
  for (const p of walk(ETS_ROOT, [])) {
    if (!isPluginFile(p)) out[relKey(p)] = norm(p);
  }
  for (const name of STROKE_ONLY) {
    const p = join(MEDIA_ROOT, name + '.svg');
    if (existsSync(p)) out['svg:' + name] = norm(p);
  }
  return out;
}

/** 取从 anchor 起、到下一个同级 `@Builder`（或文件尾）前的源码块。 */
function builderBlock(text, anchor) {
  const start = text.indexOf(anchor);
  if (start < 0) return '';
  const rest = text.slice(start + anchor.length);
  const next = rest.search(/\n  @Builder\b|\n  private [A-Za-z0-9_]+\(/);
  return start >= 0 ? text.slice(start, next < 0 ? text.length : start + anchor.length + next) : '';
}

export function judge(sources) {
  const problems = [];
  const check = (ok, msg) => { if (!ok) problems.push('✗ ' + msg); };
  const textOf = (key) => (typeof sources[key] === 'string' ? sources[key] : '');
  const need = (key, needle, msg) => check(textOf(key).includes(needle), msg);
  const absent = (key, needle, msg) => check(typeof sources[key] === 'string' && !textOf(key).includes(needle), msg);

  // ── 1) 全局：非插件 entry 里 Image 节点不得残留 .fillColor( ──────────────────────
  let colorFilterCount = 0;
  const fillHits = [];
  for (const [key, text] of Object.entries(sources)) {
    if (key.startsWith('svg:')) continue;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.includes('.colorFilter(')) colorFilterCount += 1;
      if (!line.includes('.fillColor(')) continue;
      // 允许：非 Image 的方法调用，例如 DesktopDialogButton 的 `this.fillColor()`。
      if (line.includes('this.fillColor(')) continue;
      fillHits.push(`${key}:${i + 1}`);
    }
  }
  check(fillHits.length === 0,
    `非插件 entry 的 Image 节点仍残留 .fillColor（会把描线 SVG 填实，应改 .colorFilter）：${fillHits.slice(0, 8).join(', ')}${fillHits.length > 8 ? ` 等 ${fillHits.length} 处` : ''}`);
  check(colorFilterCount >= 60, `entry 非插件 .colorFilter 调用数异常（${colorFilterCount} < 60），疑似批量回退到 fillColor`);

  // ── 2) 描线 SVG 资源确证 + 消息操作条 ────────────────────────────────────────────
  for (const name of STROKE_ONLY) {
    const svg = textOf('svg:' + name);
    check(svg.length > 0, `缺少描线 SVG 资源 ${name}.svg`);
    check(svg.includes('fill="none"') && /\bstroke=/.test(svg),
      `${name}.svg 不是 fill="none" + stroke= 的描线图标（资源被改动？）`);
  }
  need(REPLY,
    "Image(resource).width(this.bodySize + 2).height(this.bodySize + 2).supportSvg2(true).draggable(false).accessibilityLevel('no')\n      .colorFilter(this.iconColor(actionId, active))",
    'DesktopReplyActions：消息操作 Icon 应以 colorFilter(this.iconColor(...)) 着色（保留描边与透明孔）');
  absent(REPLY, '.fillColor(', 'DesktopReplyActions：不得再对 Image 使用 .fillColor');
  need(REPLY, 'private iconColor(actionId: string, active: boolean): ResourceColor {',
    'DesktopReplyActions：iconColor 状态色函数保留');
  const REPLY_ICONS = [
    'dsh_dock_check', 'dsh_session_copy', 'dsh_feedback_like_outline', 'dsh_feedback_like_fill',
    'dsh_feedback_dislike_outline', 'dsh_feedback_dislike_fill', 'dsh_session_branch_outline',
    'dsh_cordis_stop_fill', 'dsh_reply_read_aloud', 'dsh_reply_share', 'dsh_plugin_pinwheel_outline',
  ];
  for (const name of REPLY_ICONS) {
    need(REPLY, `$r('app.media.${name}')`, `DesktopReplyActions：缺少图标资源引用 ${name}`);
    check(existsSync(join(MEDIA_ROOT, name + '.svg')), `DesktopReplyActions：${name} 不是 SVG 资源`);
  }

  // ── 3) 动态资源 Image 图标 ───────────────────────────────────────────────────────
  need(BROWSER,
    "Image(this.icon).width(this.iconSize).height(this.iconSize).supportSvg2(true)\n        .colorFilter(this.iconColor())\n        .accessibilityLevel('no')",
    'DesktopBrowserPane：动态 Image(this.icon) 应用 colorFilter(this.iconColor())');
  absent(BROWSER, '.fillColor(', 'DesktopBrowserPane：不得再对 Image 使用 .fillColor');
  need(VOICE,
    "Image(icon).width(size).height(size).colorFilter($r('app.color.desktop_surface_label_primary'))",
    'DesktopVoiceInput：动态 Image(icon) 应用 colorFilter(label_primary)');
  need(VOICE,
    "          Image($r('app.media.dsh_voice_microphone_outline')).width(18).height(18)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))",
    'DesktopVoiceInput：麦克风描线图标应用 colorFilter(label_primary)');
  absent(VOICE, '.fillColor(', 'DesktopVoiceInput：不得再对 Image 使用 .fillColor');
  need(GOAL,
    "Image(resource).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')\n      .colorFilter($r('app.color.desktop_surface_label_tertiary'))",
    'DesktopGoalBar：Glyph(resource) 动态图标应用 colorFilter(label_tertiary)');
  need(GOAL, ".colorFilter(this.hoveredButton === id && active && !this.busy ?",
    'DesktopGoalBar：IconButton(resource) 动态图标应用 colorFilter(hover 状态色)');
  absent(GOAL, '.fillColor(', 'DesktopGoalBar：不得再对 Image 使用 .fillColor');
  need(PROCESS,
    "        Image(this.processIcon(view.activity)).width(this.processIconSize(view.activity))\n          .height(this.processIconSize(view.activity)).supportSvg2(true).colorFilter(this.groupInk())",
    'DesktopProcessPane：动态 processIcon(view.activity) 应用 colorFilter(this.groupInk())');
  need(PROCESS, ".supportSvg2(true).colorFilter(this.groupInk()).draggable(false).accessibilityLevel('no')",
    'DesktopProcessPane：chevron 动态图标应用 colorFilter(this.groupInk())');
  absent(PROCESS, '.fillColor(', 'DesktopProcessPane：不得再对 Image 使用 .fillColor');
  need(INTERACTION,
    "      Image(icon).width(size).height(size).supportSvg2(true).draggable(false).accessibilityLevel('no')\n        .colorFilter($r('sys.color.font_secondary'))",
    'DesktopInteractionPane：IconButton(icon) 动态图标应用 colorFilter(font_secondary)');
  absent(INTERACTION, '.fillColor(', 'DesktopInteractionPane：不得再对 Image 使用 .fillColor');
  need(WORKSPACE,
    "              Image($r('app.media.sidebar_toggle')).width(this.sidebarCollapsed ? 18 : 16).height(this.sidebarCollapsed ? 18 : 16)\n                .colorFilter(this.sidebarCollapsed ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))",
    'DesktopWorkspace：sidebar_toggle 按 sidebarCollapsed 用 colorFilter 切色');
  // DirectoryOpenButton：SVG 分支才 colorFilter；宿主注入的彩色位图图标保持原色。
  need(DIR_OPEN, 'private primaryIconIsRaster(): boolean {', 'DesktopDirectoryOpenButton：缺少位图应用图标分支判定 primaryIconIsRaster');
  check(textOf(DIR_OPEN).split('Image(this.primaryIcon())').length - 1 === 2,
    'DesktopDirectoryOpenButton：primaryIcon 应分 SVG 着色 / 位图原色两支 Image');
  need(DIR_OPEN,
    "Image(this.primaryIcon())\n                  .width(this.prominent ? 18 : 13).height(this.prominent ? 18 : 13)\n                  // 描线 SVG 用 colorFilter 着色，保留描边与透明孔；fillColor 会把轮廓填实。\n                  .colorFilter($r('sys.color.font_primary'))",
    'DesktopDirectoryOpenButton：默认描线 SVG 主图标应用 colorFilter(font_primary)');
  need(DIR_OPEN,
    "if (this.primaryIconIsRaster()) {\n                // 宿主注入的应用图标是彩色位图字符串，保持原色（描线 SVG 才整图着色）。\n                Image(this.primaryIcon())\n                  .width(this.prominent ? 18 : 13).height(this.prominent ? 18 : 13)\n                  .supportSvg2(true).draggable(false).accessibilityLevel('no')",
    'DesktopDirectoryOpenButton：彩色位图应用图标分支不得加 colorFilter');
  need(DIR_OPEN,
    "            Image($r('app.media.dsh_queue_chevron_down_outline'))\n              .width(this.prominent ? 14 : 13).height(this.prominent ? 14 : 13)\n              .colorFilter($r('sys.color.font_secondary'))",
    'DesktopDirectoryOpenButton：chevron 描线图标应用 colorFilter(font_secondary)');
  absent(DIR_OPEN, '.fillColor(', 'DesktopDirectoryOpenButton：不得再对 Image 使用 .fillColor');

  // ── 4) SchedulePane「新建」split（对齐 WebUI .createGroup/.headerAction/.createPrimary/.createMore） ──
  const sched = textOf(SCHEDULE);
  const createBlock = builderBlock(sched, 'private CreateButtons()');
  check(createBlock.length > 0, 'DesktopSchedulePane：缺少 CreateButtons builder');
  check(createBlock.split("Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })").length - 1 === 2,
    'DesktopSchedulePane：「新建」应拆成左右两颗 Button（WebUI .createPrimary + .createMore）');
  check(createBlock.includes('Row({ space: 0 }) {'),
    'DesktopSchedulePane：「新建」split 两段应并排在 Row({ space: 0 }) 内无缝贴合');
  need(SCHEDULE, "this.createMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));",
    'DesktopSchedulePane：主按钮沉浸材质 actionButtonMaterial(label_primary) 保留');
  need(SCHEDULE, "this.createMoreMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));",
    'DesktopSchedulePane：箭头钮沉浸材质 actionButtonMaterial(label_primary) 保留');
  need(SCHEDULE, '@State private createHovered: boolean = false;', 'DesktopSchedulePane：主按钮 hover 状态保留');
  need(SCHEDULE, '@State private createMoreHovered: boolean = false;', 'DesktopSchedulePane：箭头钮 hover 状态');
  // 左主钮：.headerAction.createPrimary = 32 高 / padding 0 12 / 13 号字 / 左上+左下 radius-md(12)、右内角 0。
  need(SCHEDULE,
    ".key('desktopScheduleNew').height(32).padding({ left: 12, right: 12 })\n        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })",
    'DesktopSchedulePane：主按钮几何应为 32 高 / padding 0 12 / 圆角 12,12,0,0（WebUI .headerAction.createPrimary）');
  // 右箭头钮：.createMore = 32×32 / padding 0 / 左内角 0、右侧 radius-md(12)。
  need(SCHEDULE,
    ".key('desktopScheduleNewMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })",
    'DesktopSchedulePane：箭头钮几何应为 32×32 / padding 0 / 圆角 0,0,12,12（WebUI .createMore）');
  // .createMore border-left: 0.5px solid color-mix(in srgb, label-primary-foreground 30%, transparent)。
  need(SCHEDULE,
    "Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')",
    'DesktopSchedulePane：split 中间应有 0.5px 30% label-primary-foreground 分隔线');
  // 前景/图标：反色 foreground + colorFilter（描线 SVG 不得 fillColor）。
  need(SCHEDULE,
    "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n            .colorFilter($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')",
    'DesktopSchedulePane：主按钮加号图标应用 colorFilter(label_primary_foreground)');
  need(SCHEDULE,
    "Text($r('app.string.desktop_schedule_creation_new')).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
    'DesktopSchedulePane：主按钮文字反色前景 label-primary-foreground');
  need(SCHEDULE,
    "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))",
    'DesktopSchedulePane：箭头图标应用 colorFilter(label_primary_foreground)');
  absent(SCHEDULE, '.fillColor(', 'DesktopSchedulePane：不得再对 Image 使用 .fillColor');
  // 底色 / hover / 材质 / 焦点 / 启用态。
  need(SCHEDULE,
    ".backgroundColor(this.createHovered ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_surface_label_primary'))",
    'DesktopSchedulePane：主按钮 fill/hover 底色保留（label_primary / approval_primary_hover）');
  need(SCHEDULE,
    ".backgroundColor(this.createMoreHovered ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_surface_label_primary'))",
    'DesktopSchedulePane：箭头钮 fill/hover 底色（label_primary / approval_primary_hover）');
  need(SCHEDULE,
    ".onHover((hovered: boolean): void => { this.createHovered = hovered; })\n        .systemMaterial(this.createMaterial)\n        .enabled(!this.busy && !this.draftBusy)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)",
    'DesktopSchedulePane：主按钮 hover + systemMaterial + enabled + focusBox 保留');
  need(SCHEDULE,
    ".onHover((hovered: boolean): void => { this.createMoreHovered = hovered; })\n        .systemMaterial(this.createMoreMaterial)\n        .enabled(!this.busy && !this.draftBusy)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)",
    'DesktopSchedulePane：箭头钮 hover + systemMaterial + enabled + focusBox');
  // 交互分区：主钮直接新建，右钮只开菜单；不得回退到整颗按钮的命中区宽度分流。
  need(SCHEDULE,
    ".onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); })",
    'DesktopSchedulePane：主按钮点击直接 openDraft 新建');
  need(SCHEDULE,
    ".bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())\n        .onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })",
    'DesktopSchedulePane：箭头钮独立 bindMenu 菜单命中区');
  need(SCHEDULE, ".accessibilityText($r('app.string.desktop_schedule_creation_create_method'))",
    'DesktopSchedulePane：箭头钮无障碍名称 label（选择创建方式）');
  absent(SCHEDULE, 'createButtonWidth', 'DesktopSchedulePane：不得再保留整颗按钮命中区宽度 createButtonWidth');
  absent(SCHEDULE, '.padding({ left: 12, right: 10 })', 'DesktopSchedulePane：旧单颗胶囊 padding 0 12/10 不得回退');
  check(!createBlock.includes('onAreaChange'), 'DesktopSchedulePane：CreateButtons 内旧 onAreaChange 命中区量宽不得回退');

  return problems;
}

const sources = loadAll();
const problems = judge(sources);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`判红 ${problems.length} 条。`);
  process.exit(1);
}
let cf = 0;
for (const [k, v] of Object.entries(sources)) {
  if (k.startsWith('svg:')) continue;
  cf += v.split('.colorFilter(').length - 1;
}
console.log(`PASS R17 图标着色（非插件 entry Image 0 处 fillColor，${cf} 处 colorFilter）+ Schedule 新建 split 几何`);

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['ReplyActions 消息操作图标回 fillColor', REPLY, (t) => t.replace('.colorFilter(this.iconColor(actionId, active))', '.fillColor(this.iconColor(actionId, active))'), /fillColor|ReplyActions/],
    ['任意 Image 注入 fillColor', 'desktop/DesktopThemeSettings.ets', (t) => t.replace('.colorFilter(', '.fillColor('), /fillColor/],
    ['BrowserPane 动态图标回 fillColor', BROWSER, (t) => t.replace('.colorFilter(this.iconColor())', '.fillColor(this.iconColor())'), /BrowserPane|fillColor/],
    ['VoiceInput 动态图标丢 colorFilter', VOICE, (t) => t.replace(".colorFilter($r('app.color.desktop_surface_label_primary'))", ".accessibilityText($r('app.color.desktop_surface_label_primary'))"), /VoiceInput/],
    ['GoalBar 动态图标丢 colorFilter', GOAL, (t) => t.replace(".colorFilter($r('app.color.desktop_surface_label_tertiary'))", ".accessibilityText($r('app.color.desktop_surface_label_tertiary'))"), /GoalBar/],
    ['ProcessPane 动态图标丢 colorFilter', PROCESS, (t) => t.replace('.supportSvg2(true).colorFilter(this.groupInk())', '.supportSvg2(true)'), /ProcessPane/],
    ['Workspace sidebar_toggle 丢动态 colorFilter', WORKSPACE, (t) => t.replace(".colorFilter(this.sidebarCollapsed ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))", ".accessibilityText(this.sidebarCollapsed ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))"), /DesktopWorkspace/],
    ['DirectoryOpenButton 丢位图分支判定', DIR_OPEN, (t) => t.replace('private primaryIconIsRaster(): boolean {', 'private primaryIconIsRasterX(): boolean {'), /DirectoryOpenButton/],
    ['描线 SVG 被改成填充型', 'svg:dsh_feedback_like_outline', (t) => t.replace('fill="none"', 'fill="#FFFFFF"'), /描线图标/],
    ['Schedule 主按钮回旧单颗胶囊几何', SCHEDULE, (t) => t.replace(".key('desktopScheduleNew').height(32).padding({ left: 12, right: 12 })\n        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })", ".key('desktopScheduleNew').height(32).padding({ left: 12, right: 10 }).borderRadius(Radius.M)"), /主按钮几何/],
    ['Schedule 箭头钮圆角退化成胶囊', SCHEDULE, (t) => t.replace('.borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })', '.borderRadius(Radius.M)'), /箭头钮几何/],
    ['Schedule 分隔线丢 30% opacity', SCHEDULE, (t) => t.replace("Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')", "Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')"), /分隔线/],
    ['Schedule 主按钮丢 colorFilter', SCHEDULE, (t) => t.replace("Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n            .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))", "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n            .fillColor($r('app.color.desktop_surface_label_primary_foreground'))"), /fillColor|Schedule|colorFilter/],
    ['Schedule 箭头钮丢沉浸材质', SCHEDULE, (t) => t.replace("this.createMoreMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));", 'this.createMoreMaterial = undefined;'), /材质/],
    ['Schedule 回退整颗按钮命中区宽度分流', SCHEDULE, (t) => t.replace('@State private createMoreHovered: boolean = false;', '@State private createMoreHovered: boolean = false;\n  private createButtonWidth: number = 0;'), /createButtonWidth|命中区|旧 onAreaChange/],
    ['Schedule 箭头钮丢独立菜单', SCHEDULE, (t) => t.replace("        .bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())\n        .onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })", "        .onClick((): void => { this.createMenuOpen = true; })"), /菜单/],
    ['Schedule 箭头钮丢系统材质挂载', SCHEDULE, (t) => t.replace('        .systemMaterial(this.createMoreMaterial)\n', ''), /箭头钮 hover \+ systemMaterial/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    const orig = sources[key];
    if (typeof orig !== 'string') { console.error(`✗ 自检：${name} 源不存在（${key}）`); missed += 1; continue; }
    const changed = mutate(orig);
    if (changed === orig) { console.error(`✗ 自检：变异锚点未命中（${name}）`); missed += 1; continue; }
    const mutated = { ...sources, [key]: changed };
    const hit = judge(mutated).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}