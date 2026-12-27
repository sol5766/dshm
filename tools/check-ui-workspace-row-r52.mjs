#!/usr/bin/env node
/**
 * R52-3 门禁：UI F16 工作区行操作钮对齐 WebUI（Rows.module.css `.iconButton` / `.rowActions`）。
 *
 * 受检范围（仅 DesktopWorkspace.ets）：
 *   F16      RowMenu 与「新会话」快捷钮统一 24×24 / padding 0 / r-xs=4 / margin -4 / icon 14，
 *            两钮包在 `Row({ space: 12 })` 动作槽（`.rowActions` gap 12）；行右 padding 8
 *            接住负 margin 外扩（末钮命中面右缘 = 行边缘内 4vp，与 WebUI `.projectRow` 一致）。
 *            RowMenu 保留 `.key/.id`、透明底、HoverEffect.None、stateEffect(false)、
 *            focusBox(desktopFocusBox()) + focusOnTouch(false)、a11y 名、enabled 守卫、
 *            visibility 菜单焦点臂、onFocus/onBlur 菜单槽与行焦点、toggleSidebarRowMenu、bindPopup。
 *            新会话钮保留 key、visibility(workspaceRowActionsVisible)、focusBox + focusOnTouch(false)、
 *            enabled(canStartNewSession)、a11y 名/状态、onFocus/onBlur、onClick newSession。
 *   HOVER    行内图标钮 hover 只改图标颜色不铺底（Rows.module.css `.iconButton` / context-menu
 *            Button.module.css `.row`：静止 `--dsw-alias-label-tertiary`，hover `--dsw-alias-label-primary`）：
 *            RowMenu 两态取 app.color.desktop_surface_label_tertiary/primary，新会话钮 hover 取
 *            app.color.desktop_surface_label_primary；两钮背景恒 Transparent，hover 走 chromeHover 各槽，不写行槽。
 *   LAYOUT   Rows.module.css `.projectRow` 静态几何：悬停箭头取 label-caption（文件夹仍 label-tertiary）；
 *            图标槽按钮宽 25 把左侧 9 内缩纳入折叠点击区（图标仍 16 宽、视觉位置不变）；
 *            标题按钮左 padding 6 接 label-gap、动作槽隐藏时右侧负 margin -8 覆盖行右 padding 8
 *            （文案区止于内容右缘），动作槽可见时右 margin 6 对齐 flex gap；行圆角 9 =
 *            --dsw-radius-md 12 - paint-inset 3（background-clip: padding-box 的内圆角）。
 *   INTERACT 旧工作区交互不回退：整行点击 toggleWorkspaceEntry、标题 focus/上下文 bindPopup、
 *            onKeyPreIme 右键菜单、onMouse/onTouch 按下整行底色、拖拽手势、行 onHover 路由；
 *            工作区菜单（重命名/删除）端点与调用链保留。
 *   R31     保留 K24-02 原生侧栏根槽接管后的 focusable / tabIndex / 读屏隔离（opacity/hitTest 同步）。
 *
 * 用法：
 *   node tools/check-ui-workspace-row-r52.mjs
 *   node tools/check-ui-workspace-row-r52.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceInRegion(text, start, end, needle, replacement, label) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`self-test 区域未命中（${label}）：${start.slice(0, 80)}`);
  const region = text.slice(a, b);
  const at = region.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (region.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, a) + region.slice(0, at) + replacement + region.slice(at + needle.length) + text.slice(b);
}

function replaceAllInRegion(text, start, end, needle, replacement, label) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`self-test 区域未命中（${label}）：${start.slice(0, 80)}`);
  const region = text.slice(a, b);
  if (!region.includes(needle)) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  return text.slice(0, a) + region.split(needle).join(replacement) + text.slice(b);
}

const ROW_START = 'private WorkspaceRow(group: DesktopWorkspaceGroup, depth: number) {';
const ROW_END = 'private canDragSession(';
const MENU_START = 'private RowMenu(group: DesktopWorkspaceGroup, label: string) {';
const MENU_END = 'private RenameDialog(';

export function judge(data) {
  const workspace = String(data?.workspace ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  const row = sliceBetween(workspace, ROW_START, [ROW_END]);
  const menu = sliceBetween(workspace, MENU_START, [MENU_END]);
  const newSessionStart = "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            if (this.rowIconHovered('desktopWorkspaceNewSession-'";
  const newSession = sliceBetween(row, newSessionStart, ['\n        }\n      }\n    }']);
  const actions = sliceBetween(row, 'Row({ space: 12 }) {', ['\n      }\n    }\n    // WebUI `.projectRow:hover']);
  const menuActions = sliceBetween(workspace, 'private workspaceActions(group: DesktopWorkspaceGroup): DesktopMenuEntry[] {', ['\n  @Builder\n  private WorkspaceRemovalContent(']);
  const sidebar = sliceBetween(workspace, 'private Sidebar() {', ['\n  @Builder']);

  // ── F16：RowMenu 24×24 / r4 / margin -4 / 图标 14 + 交互/焦点保留 ──────────────────────────
  need('F16', menu.length > 0, '找不到 RowMenu 构建器');
  need('F16', menu.includes('.width(24).height(24).padding(0).borderRadius(4)') &&
    menu.includes('.margin({ left: -4, right: -4, top: -4, bottom: -4 })'),
    'RowMenu 未按 `.iconButton` 收敛为 24×24 / padding0 / r4 / margin -4');
  need('F16', !/\.width\(28\)|\.height\(28\)|\.borderRadius\(8\)/.test(menu),
    'RowMenu 残留旧 28 / r8 度量');
  need('F16', menu.includes('.backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)') &&
    menu.includes('.stateEffect(false)'),
    'RowMenu 透明底 / HoverEffect.None / stateEffect(false) 回退');
  need('F16', menu.includes('.focusOnTouch(false).focusBox(desktopFocusBox())') &&
    menu.includes('.accessibilityText(label).enabled(!this.workspaceBusy)'),
    'RowMenu 共享焦点环 / 无障碍名 / enabled 守卫回退');
  need('F16', menu.includes('this.focusedWorkspaceMenu === group.id ?\n      Visibility.Visible : Visibility.None'),
    'RowMenu 菜单焦点可见臂回退');
  need('F16', menu.includes('.onClick((): void => { this.toggleSidebarRowMenu(true, group.id); })') &&
    menu.includes('.bindPopup(this.sidebarRowMenuShown(true, group.id, this.sidebarRowMenuId(true, group.id)),') &&
    menu.includes('Placement.BottomRight'),
    'RowMenu 菜单开关 / bindPopup 锚点回退');
  need('F16', menu.includes('.onFocus((): void => { this.focusedWorkspaceMenu = group.id; this.workspaceRowFocus(group.id, true); })') &&
    menu.includes("if (this.focusedWorkspaceMenu === group.id) { this.focusedWorkspaceMenu = ''; }") &&
    menu.includes('this.workspaceRowFocus(group.id, false);'),
    'RowMenu 菜单焦点槽 / 行焦点路由回退');

  // ── F16：新会话快捷钮 24×24 / r4 / margin -4 / 图标 14 ───────────────────────────────────
  need('F16', newSession.length > 0, '找不到工作区行新会话钮');
  need('F16', newSession.includes(".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)") &&
    newSession.includes('.margin({ left: -4, right: -4, top: -4, bottom: -4 })'),
    '新会话钮未按 `.iconButton` 收敛为 24×24 / padding0 / r4 / margin -4');
  need('F16', !/\.width\(28\)|\.height\(30\)|\.borderRadius\(8\)/.test(newSession),
    '新会话钮残留旧 28×30 / r8 度量');
  need('F16', newSession.includes('.hoverEffect(HoverEffect.None).stateEffect(false)') &&
    newSession.includes('.focusOnTouch(false).focusBox(desktopFocusBox()).enabled(this.canStartNewSession())'),
    '新会话钮焦点环 / HoverEffect / stateEffect / enabled 回退');
  need('F16', newSession.includes('.visibility(this.workspaceRowActionsVisible(group) ? Visibility.Visible : Visibility.None)') &&
    newSession.includes('.accessibilityStateDescription(this.newSessionEntryState())') &&
    newSession.includes('.accessibilityText(desktopWorkspaceActionName(this.menuLabels().createInWorkspace,') &&
    newSession.includes('.onClick((): void => { this.newSession(group.id); })'),
    '新会话钮可见性 / a11y / newSession 点击回退');
  need('F16', newSession.includes('.onFocus((): void => { this.workspaceRowFocus(group.id, true); })') &&
    newSession.includes('.onBlur((): void => { this.workspaceRowFocus(group.id, false); })'),
    '新会话钮行焦点路由回退');
  const iconCount = (newSession.match(/Image\(\$r\('app\.media\.dsh_sidebar_workspace_new_chat'\)\)\.width\(14\)\.height\(14\)/g) || []).length;
  need('F16', iconCount === 2 && newSession.includes('.colorFilter($r(\'app.color.desktop_surface_label_primary\'))'),
    '新会话图标未保持两分支 14×14 + hover label-primary（WebUI .iconButton:hover）');

  // ── F16：动作槽 Row(space 12) + 行右 padding 8（负 margin 外扩补偿） ──────────────────────
  need('F16', actions.length > 0 && actions.includes('this.RowMenu(') &&
    actions.includes("desktopWorkspaceNewSession-' + group.id"),
    '工作区行动作槽缺少 `Row({ space: 12 })` 或未同时包住 RowMenu / 新会话钮');
  need('F16', row.includes('.padding({ left: Math.min(7, depth) * 12, right: 8 }).borderRadius(9)'),
    '工作区行未保留 padding 左缩进/圆角 9（padding-box 12-3），或缺少右侧 8 补偿');
  need('F16', row.includes(".colorFilter($r('app.color.desktop_surface_label_caption')).draggable(false).accessibilityLevel('no')") &&
    !row.includes(".colorFilter($r('app.color.desktop_workspace_glyph')).draggable(false).accessibilityLevel('no')\n            .rotate("),
    '工作区悬停箭头未取 label-caption（WebUI `.chevron`）或误与文件夹 glyph 混用');
  need('F16', row.includes(".key('desktopWorkspaceToggle-' + group.id)") &&
    row.includes('.width(25).height(32).padding({ left: 9 })'),
    '折叠/展开图标槽未把左侧 9 内缩纳入点击区（应 25 宽 + 左 padding 9，图标仍 16）');
  need('F16', row.includes(".padding({ left: 6, right: this.workspaceRowActionsVisible(group) ? 0 : 8 }).borderRadius(12)") &&
    row.includes(".margin({ right: this.workspaceRowActionsVisible(group) ? 6 : -8 })"),
    '标题按钮右侧让位未按 `.projectRow` 处理：静止 -8 覆盖行右 padding，动作槽可见时留 gap 6');

  // ── HOVER：仅图标变色、不铺底、不写行槽 ──────────────────────────────────────────────────
  need('HOVER', menu.includes('this.rowIconHovered(this.sidebarRowMenuId(true, group.id)) ?') &&
    menu.includes("$r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary')") &&
    menu.includes(".onHover((hovered: boolean): void => {\n      this.chromeHover(this.sidebarRowMenuId(true, group.id), hovered);\n    })") &&
    !menu.includes('chromeHoverFill('),
    'RowMenu hover 仅图标变色 / chrome 槽路由回退');
  need('HOVER', newSession.includes("this.rowIconHovered('desktopWorkspaceNewSession-' + group.id)") &&
    newSession.includes('.colorFilter($r(\'app.color.desktop_surface_label_primary\'))') &&
    newSession.includes(".onHover((hovered: boolean): void => {\n              this.chromeHover('desktopWorkspaceNewSession-' + group.id, hovered);\n            })") &&
    !newSession.includes('chromeHoverFill('),
    '新会话钮 hover 仅图标变色 / chrome 槽路由回退');
  need('HOVER', row.includes('.backgroundColor(this.workspaceRowFilled(group.id) ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)') &&
    row.includes('.onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })'),
    '工作区行 hover 整行 wash / 路由回退');

  // ── INTERACT：旧工作区行点击 / 焦点 / 右键 / 按下 / 拖拽 / 读写操作菜单不回退 ────────────
  need('INTERACT', row.includes('.key(this.sidebarRowBodyId(true, group.id)).id(this.sidebarRowBodyId(true, group.id))') &&
    row.includes('.onClick((event: ClickEvent): void => {\n        if (this.sidebarRowClickBlocked(true, group.id, event)) { return; }\n        this.toggleWorkspaceEntry(group.id);\n      })') &&
    row.includes('.onFocus((): void => { this.workspaceRowFocus(group.id, true); })') &&
    row.includes('.onBlur((): void => { this.workspaceRowFocus(group.id, false); })') &&
    row.includes('.bindPopup(this.sidebarRowMenuShown(true, group.id, this.sidebarRowBodyId(true, group.id)),'),
    '工作区行标题点击/焦点/上下文菜单链回退');
  need('INTERACT', row.includes('.onKeyPreIme((event: KeyEvent): boolean => this.sidebarRowContextKey(event, true, group.id))') &&
    row.includes('.onMouse((event: MouseEvent): void => {\n      if (event.action === MouseAction.Press) { this.workspaceRowPress(group.id, true); }') &&
    row.includes('.onTouch((event: TouchEvent): void => {\n      this.workspaceRowPress(group.id, event.type === TouchType.Down);\n    })') &&
    row.includes('.priorityGesture(GestureGroup(GestureMode.Exclusive,') &&
    row.includes('this.beginWorkspaceDrag(event, group);'),
    '工作区行键盘上下文/按下/拖拽交互回退');
  need('INTERACT', row.includes('.onAreaChange((_, area: Area): void => { this.workspaceHeaderBounds.set(group.id, area); })') &&
    row.includes('this.dropSidebarRowHold(true, group.id);'),
    '工作区行几何追踪 / 长按释放清理回退');
  need('INTERACT', menuActions.length > 0 &&
    menuActions.includes('append(WORKSPACE_RENAME_ENDPOINT, labels.rename,') &&
    menuActions.includes('this.showRename(latest.id, true, this.accessibilityLabel(latest.title));') &&
    menuActions.includes('append(WORKSPACE_DELETE_ENDPOINT, labels.deleteWorkspace,') &&
    menuActions.includes('this.openWorkspaceRemoval(latest);') &&
    menuActions.includes('this.workspaceRowActionAllowed(group.id, endpoint)'),
    '工作区操作菜单（编辑/重命名/删除）端点与守卫回退');

  // ── R31：K24-02 原生侧栏根槽接管后的焦点 / Tab / 读屏隔离 ───────────────────────────────
  need('R31', sidebar.length > 0, '找不到 Sidebar 构建器');
  need('R31', sidebar.includes('.opacity(this.sidebarRootSlotReady ? 0 : 1)') &&
    sidebar.includes('.hitTestBehavior(this.sidebarRootSlotReady ? HitTestMode.None : HitTestMode.Default)') &&
    sidebar.includes('.focusable(!this.sidebarRootSlotReady)') &&
    sidebar.includes('.tabIndex(this.sidebarRootSlotReady ? -1 : 0)') &&
    sidebar.includes(".accessibilityLevel(this.sidebarRootSlotReady ? 'no-hide-descendants' : 'auto')"),
    'R31 K24-02 侧栏根槽接管焦点/Tab/读屏隔离回退');
  need('R31', !sidebar.includes('.enabled(!this.sidebarRootSlotReady)') &&
    !sidebar.includes('.enabled(this.sidebarRootSlotReady') &&
    sidebar.includes('if (this.sidebarRootSlotReady !== ready) { this.sidebarRootSlotReady = ready; }'),
    'R31 K24-02 禁用 enabled 冻结或根槽就绪回写丢失');

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'RowMenu 尺寸回退 28×28',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        '.width(24).height(24).padding(0).borderRadius(4)',
        '.width(28).height(28).padding(0).borderRadius(4)', 'RowMenu size') }),
    },
    {
      name: 'RowMenu 圆角回退 8',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        '.width(24).height(24).padding(0).borderRadius(4)',
        '.width(24).height(24).padding(0).borderRadius(8)', 'RowMenu radius') }),
    },
    {
      name: 'RowMenu 负 margin 被移除',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        '.margin({ left: -4, right: -4, top: -4, bottom: -4 })', '.margin(0)', 'RowMenu margin') }),
    },
    {
      name: 'RowMenu 焦点环被移除',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        '.focusOnTouch(false).focusBox(desktopFocusBox())', '.focusOnTouch(false)', 'RowMenu focus') }),
    },
    {
      name: 'RowMenu 菜单开关点击被改',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        'this.toggleSidebarRowMenu(true, group.id);', 'this.closeSidebarRowContext();', 'RowMenu click') }),
    },
    {
      name: '新会话钮尺寸回退 28×30',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        ".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)",
        ".key('desktopWorkspaceNewSession-' + group.id).width(28).height(30).padding(0).borderRadius(4)", 'new session size') }),
    },
    {
      name: '新会话钮圆角回退 8',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        ".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)",
        ".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(8)", 'new session radius') }),
    },
    {
      name: '新会话钮负 margin 被移除',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        ".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)\n            .margin({ left: -4, right: -4, top: -4, bottom: -4 })",
        ".key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)", 'new session margin') }),
    },
    {
      name: '新会话图标从 14 放大',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceAllInRegion(d.workspace,
        "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            if (this.rowIconHovered('desktopWorkspaceNewSession-'",
        '\n        }\n      }\n    }',
        "Image($r('app.media.dsh_sidebar_workspace_new_chat')).width(14).height(14)",
        "Image($r('app.media.dsh_sidebar_workspace_new_chat')).width(16).height(16)", 'new session icon') }),
    },
    {
      name: '动作槽 gap 12 被移除',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        'Row({ space: 12 }) {', 'Row() {', 'actions gap') }),
    },
    {
      name: '行右 padding 8 补偿被移除',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.padding({ left: Math.min(7, depth) * 12, right: 8 }).borderRadius(9)',
        '.padding({ left: Math.min(7, depth) * 12 }).borderRadius(9)', 'row padding') }),
    },
    {
      name: '工作区行圆角回退 12（padding-box 应为 9）',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.padding({ left: Math.min(7, depth) * 12, right: 8 }).borderRadius(9)',
        '.padding({ left: Math.min(7, depth) * 12, right: 8 }).borderRadius(12)', 'row radius') }),
    },
    {
      name: '悬停箭头回退文件夹 glyph 色',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        ".colorFilter($r('app.color.desktop_surface_label_caption')).draggable(false).accessibilityLevel('no')",
        ".colorFilter($r('app.color.desktop_workspace_glyph')).draggable(false).accessibilityLevel('no')", 'chevron color') }),
    },
    {
      name: '图标槽丢掉左侧 9 点击区',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.width(25).height(32).padding({ left: 9 })',
        '.width(16).height(32).padding(0).margin({ left: 9 })', 'toggle hit area') }),
    },
    {
      name: '标题动作槽可见时丢掉 gap 6',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.margin({ right: this.workspaceRowActionsVisible(group) ? 6 : -8 })',
        '.margin({ right: 0 })', 'title actions gap') }),
    },
    {
      name: '标题静止时不吃进行右 padding',
      expect: /\[F16\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.padding({ left: 6, right: this.workspaceRowActionsVisible(group) ? 0 : 8 })',
        '.padding({ left: 6, right: 8 })', 'title rest inset') }),
    },
    {
      name: '新会话 hover 图标色回退系统令牌',
      expect: /\[HOVER\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        ".colorFilter($r('app.color.desktop_surface_label_primary'))",
        ".colorFilter($r('sys.color.font_primary'))", 'new session hover color') }),
    },
    {
      name: 'RowMenu hover 改成铺底',
      expect: /\[HOVER\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        '.backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)',
        '.backgroundColor(this.chromeHoverFill(this.sidebarRowMenuId(true, group.id))).hoverEffect(HoverEffect.None)', 'RowMenu hover fill') }),
    },
    {
      name: 'RowMenu 图标色回退系统令牌',
      expect: /\[HOVER\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, MENU_START, MENU_END,
        "$r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary')",
        "$r('sys.color.font_primary') : $r('sys.color.font_tertiary')", 'RowMenu icon color') }),
    },
    {
      name: '新会话 hover 路由断掉',
      expect: /\[HOVER\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        "this.chromeHover('desktopWorkspaceNewSession-' + group.id, hovered);", '', 'new session hover') }),
    },
    {
      name: '工作区行点击展开/折叠回退',
      expect: /\[INTERACT\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        'if (this.sidebarRowClickBlocked(true, group.id, event)) { return; }\n        this.toggleWorkspaceEntry(group.id);',
        'if (this.sidebarRowClickBlocked(true, group.id, event)) { return; }\n        this.newSession(group.id);', 'row click') }),
    },
    {
      name: '工作区行键盘上下文入口回退',
      expect: /\[INTERACT\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, ROW_START, ROW_END,
        '.onKeyPreIme((event: KeyEvent): boolean => this.sidebarRowContextKey(event, true, group.id))', '', 'row context key') }),
    },
    {
      name: '工作区重命名菜单项被移除',
      expect: /\[INTERACT\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace,
        'private workspaceActions(group: DesktopWorkspaceGroup): DesktopMenuEntry[] {', '\n  @Builder\n  private WorkspaceRemovalContent(',
        "append(WORKSPACE_RENAME_ENDPOINT, labels.rename, $r('app.media.dsh_dock_edit'),\n      (latest: DesktopWorkspaceGroup): void => { this.showRename(latest.id, true, this.accessibilityLabel(latest.title)); },\n      false, 'workspace.rename/rename');",
        '', 'rename action') }),
    },
    {
      name: '工作区删除菜单项被移除',
      expect: /\[INTERACT\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace,
        'private workspaceActions(group: DesktopWorkspaceGroup): DesktopMenuEntry[] {', '\n  @Builder\n  private WorkspaceRemovalContent(',
        "append(WORKSPACE_DELETE_ENDPOINT, labels.deleteWorkspace, $r('app.media.dsh_dock_trash'),\n      (latest: DesktopWorkspaceGroup): void => { this.openWorkspaceRemoval(latest); }, true, 'workspace.delete/delete');",
        '', 'delete action') }),
    },
    {
      name: 'R31 侧栏根槽读屏隔离回退',
      expect: /\[R31\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        ".accessibilityLevel(this.sidebarRootSlotReady ? 'no-hide-descendants' : 'auto')",
        ".accessibilityLevel('auto')", 'R31 a11y isolate') }),
    },
    {
      name: 'R31 侧栏被 enabled(false) 冻结',
      expect: /\[R31\]/,
      mutate: (d) => ({ workspace: replaceInRegion(d.workspace, 'private Sidebar() {', '\n  @Builder',
        '.focusable(!this.sidebarRootSlotReady)', '.focusable(!this.sidebarRootSlotReady).enabled(!this.sidebarRootSlotReady)', 'R31 enabled freeze') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R52-3 工作区行操作钮（F16）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R52-3 工作区行操作钮：F16 24×24/r4/margin -4/chrome hover/focusBox 保留 + R31 侧栏焦点隔离/旧工作区交互不回归');
}