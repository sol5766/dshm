#!/usr/bin/env node
/**
 * 门禁：Workspace / TrajectoryInspector 无障碍 + 零使用清理（2026-12-17 第 7 轮任务 12）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-workspace/src/client/rows/Rows.tsx:216-217`：工作区行 treeitem 的 aria-expanded；
 *  - `Rows.tsx:452-454 / 598-600`：搜索/会话行 aria-selected + archived aria-description；
 *  - `WorkspaceBrowser.tsx:1286-1291`：搜索钮 aria-label/aria-expanded；`:1315-1318` 清空钮 aria-label；
 *  - `dsh-client-ui-trajectory/src/client/TrajectoryTable.tsx:3265-3267`：Inspector aside aria-label=details.event；
 *    `:3404-3428`：tablist aria-label + role=tab + aria-selected + tabpanel；
 *    `:2071-2095`：复制钮 aria-label 随 copied/failed 状态切换；
 *    `:325-342`：开始时间切换是 button（键盘可达）；`:3480-3489` 错误字段带“错误”标签。
 *
 * 钉什么：
 *  A. Shared DesktopFocus helper；侧栏每个 Button（装饰性折叠槽除外）都接 focusBox + focusOnTouch(false)；
 *  B. 工作区行标题钮有 accessibilityText + 展开/折叠 accessibilityStateDescription + focusBox，
 *     会话行保留可访问名/描述/选中态 + focusBox，交互链（toggle/open/rename/drag/popup）不回退；
 *  C. R7-4 性能不变量（扁平 LazyForEach key、maintainVisibleContentPosition、滚动开关）与 R6-23
 *     ConversationPane 隐藏焦点/播报/TeamDisable、R7-2 SettingsPane 焦点环保留；
 *  D. TrajectoryInspector：根/页签组名、TAB_BAR 角色、页签 accessibilitySelected、四类按钮 focusBox、
 *     复制状态可访问名与 polite 播报、错误标签与去重播报、空页签播报、开始时间键盘/焦点环/状态名；
 *  E. 新文案 base/en_US key 齐全、非空、占位符一致，且被 ETS 引用的 key 都存在（回退检测）；
 *  F. 三个文件的零使用清理（无残留 import / 私有方法 / @Prop workspaceTitle），不碰插件文件。
 *
 * 用法：
 *   node tools/check-workspace-a11y.mjs              # 主跑
 *   node tools/check-workspace-a11y.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  conversation: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  inspector: 'entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets',
  stringsBase: 'entry/src/main/resources/base/element/string.json',
  stringsEn: 'entry/src/main/resources/en_US/element/string.json'
};

const NEW_KEYS = {
  desktop_trace_event_details: { zh: '事件详情', en: 'Event details' },
  desktop_a11y_workspace_row_expanded: { zh: '已展开', en: 'Expanded' },
  desktop_a11y_workspace_row_collapsed: { zh: '已折叠', en: 'Collapsed' }
};

// 侧栏里允许不接环的装饰性按钮：工作区图标槽 focusable(false) + accessibilityLevel('no')，由标题钮承担语义。
const SIDEBAR_RING_EXEMPT = ['desktopWorkspaceToggle-'];

// 已清理的零使用声明（只允许出现在注释里，不得再作为代码/导入出现）。
const REMOVED = {
  workspace: [
    'DesktopDirectTranscriptView',
    'EMPTY_DESKTOP_SHORTCUT',
    'measureDirectWorkspaceRead',
    'directPreviewPlacing',
    'observeDirectPreviewSize',
    'acknowledgeDirectPreviewScroll',
    'localResumeMeasured',
    'mainDraftWriter',
    'workbenchWorkspaceTitle',
    'private ShortcutLabel('
  ],
  conversation: ['desktopScheduleNextTime', '@Prop workspaceTitle'],
  settings: ["import { SettingRow } from './SettingRow';"]
};

const INSPECTOR_BUTTON_ANCHORS = [
  ["Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Image($r('app.media.dsh_session_copy'))", '复制钮'],
  [".key('desktopTraceRequestAssistant')", '请求助手/压缩跳转钮'],
  [".key('desktopTraceInspectorClose')", '关闭详情钮'],
  [".key('desktopTraceInspectorTab-' + tab)", '页签']
];

const SIDEBAR_ANCHORS = [
  ['workspace', 'private IconButton(', 'private SidebarShortcut(', '头部图标钮'],
  ['workspace', 'private SidebarShortcut(', 'private SidebarIconLabel(', '侧栏快捷行'],
  ['workspace', ".key('desktopSidebarNewSession')", 'private unpinScheduleLauncher(', '新建会话钮'],
  ['workspace', ".key('desktopSidebarScheduleLauncher')", 'if (!this.sidebarCollapsed) {', '日程入口钮'],
  ['workspace', ".key('desktopSidebarScheduleUnpin')", 'onHover((hovered: boolean): void => {\n        if (hovered)', '日程取消钉住钮'],
  ['workspace', ".key('desktopSidebarMoreSchedule')", 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Image($r(\'app.media.dsh_session_pin_outline\'))', '更多菜单日程行'],
  ['workspace', ".key('desktopSidebarMoreSchedulePin')", 'Button({ type:', '更多菜单钉住钮'],
  ['workspace', ".key('desktopSidebarPanelMenu')", 'private SidebarAccountMenu(', '侧栏面板菜单钮'],
  ['workspace', 'private SidebarAccountMenu()', 'private AccountLauncherAvatar(', '页脚账户菜单钮'],
  ['workspace', 'private TopBar()', 'private workspaceDragParents()', '标题菜单钮'],
  ['workspace', ".key('desktopWorkspaceNewSession-' + group.id)", '.onClick((): void => { this.newSession(group.id); })', '工作区行内新建钮'],
  ['workspace', ".key(key + session.id)", 'private SessionRow(', '会话行快捷钮'],
  ['workspace', ".key('desktopRestoreSession-' + session.id)", 'if (!session.blank) {', '会话恢复钮'],
  ['workspace', ".key('desktopSessionMenu-' + session.id)", ".accessibilityText(desktopWorkspaceActionName(this.menuLabels().sessionActions", '会话菜单钮'],
  ['workspace', ".key(this.sidebarRowMenuId(true, group.id))", 'private RenameDialog(', '工作区行菜单钮'],
  ['workspace', ".key('desktopWorkspaceSearchToggle')", 'private WorkspaceSearchField()', '搜索切换钮'],
  ['workspace', ".key('desktopWorkspaceSearchClear')", 'private WorkspaceTree()', '搜索清空钮'],
  ['workspace', ".key('desktopWorkspaceArchiveFilter')", '.bindMenu(this.SidebarViewMenu, this.sidebarViewMenuOptions())', '归档筛选钮'],
  ['workspace', 'Button(this.menuLabels().viewOtherSessions', '} else {', '查看其他会话钮'],
  ['workspace', ".key('desktopSidebarOverflow-' + section.group.id)", 'private SidebarSkinCorner(', '更多/收起行钮'],
  ['workspace', ".key('desktopSidebarPluginLauncher')", 'private SidebarRowSlotProjection(', '插件入口钮'],
  ['workspace', 'private SidebarContent()', 'if (this.sidebarSlotHit(\'sidebar.toggle.badge\'))', '侧栏折叠钮'],
  ['workspace', 'private SidebarSecurityCenter()', 'private externalDirectoryOpen()', '安全中心入口钮']
];

function count(text, re) {
  return (text.match(re) || []).length;
}

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };
  const has = (key, needle, code, msg) => {
    const text = src[key] || '';
    need(code, text.includes(needle), `${FILES[key] || key}：${msg}`);
  };
  const ring = (key, seg, label, outline = false) => {
    const box = outline ? 'outlineFocusBox()' : 'desktopFocusBox()';
    const other = outline ? 'desktopFocusBox()' : 'outlineFocusBox()';
    need('A', seg !== '' && seg.includes(`.focusBox(${box})`) && !seg.includes(`.focusBox(${other})`) &&
      seg.includes('.focusOnTouch(false)'),
      `${FILES[key] || key}：${label} 缺少共享键盘焦点环（focusBox(${box}) + focusOnTouch(false)）`);
  };
  const ws = src.workspace || '';
  const conv = src.conversation || '';
  const settings = src.settings || '';
  const ins = src.inspector || '';
  const base = src.stringsBase || {};
  const en = src.stringsEn || {};

  // ---------- A. Workspace 侧栏按钮焦点环 ----------
  has('workspace', "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';", 'A',
    '未从共享 DesktopFocus 导入 desktopFocusBox / outlineFocusBox');
  for (const [key, start, end, label] of SIDEBAR_ANCHORS) {
    const seg = slice(src[key] || '', start, [end]);
    ring(key, seg, label, start.includes('desktopSidebarOverflow-'));
  }
  const catalog = slice(ws, 'private SidebarPanelMenuBody()', ['private SidebarPanelMenu()']);
  need('A', catalog.includes("MenuItem({ content: $r('app.string.desktop_experiment_plugin_panels')") &&
    catalog.includes(".key('desktopSidebarPluginPanelsLauncher').selectIcon(true).selected(this.sidebarPanelActive(''))") &&
    catalog.includes(".enabled(!this.switching).accessibilityText($r('app.string.desktop_experiment_plugin_panels'))") &&
    catalog.includes('if (!this.switching) { this.openPanelDirectory(); }') && catalog.includes('this.sidebarActions(false)'),
    '更多菜单中缺少原生插件目录、读屏或选中态');
  // 侧栏区段（IconButton .. SessionContent）内所有 Button 都必须接环，装饰性折叠槽除外。
  {
    const body = slice(ws, 'private IconButton(', ['private SessionContent()']);
    need('A', body.length > 0, `${FILES.workspace}：找不到侧栏构建区（IconButton..SessionContent）`);
    const lines = body.split('\n');
    let checked = 0;
    for (let i = 0; i < lines.length; i++) {
      if (!/(?<![A-Za-z])Button\s*\(/.test(lines[i])) { continue; }
      let end = Math.min(lines.length, i + 60);
      for (let j = i + 1; j < end; j++) {
        if (/(?<![A-Za-z])Button\s*\(/.test(lines[j])) { end = j; break; }
      }
      const window = lines.slice(i, end).join('\n');
      let exempt = false;
      for (const token of SIDEBAR_RING_EXEMPT) {
        if (window.includes(token)) { exempt = true; }
      }
      if (exempt) { continue; }
      checked++;
      const overflow = window.includes(".key('desktopSidebarOverflow-' + section.group.id)");
      const box = overflow ? 'outlineFocusBox()' : 'desktopFocusBox()';
      const other = overflow ? 'desktopFocusBox()' : 'outlineFocusBox()';
      need('A', window.includes(`.focusBox(${box})`) && !window.includes(`.focusBox(${other})`) &&
        window.includes('.focusOnTouch(false)'),
        `${FILES.workspace}：侧栏第 ${i + 1} 行附近的 Button 焦点环应为 focusBox(${box}) + focusOnTouch(false)`);
    }
    need('A', checked >= 20, `${FILES.workspace}：侧栏 Button 锚点过少（${checked}），可能切片失效`);
    const toggle = slice(ws, ".key('desktopWorkspaceToggle-' + group.id)", ['Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Text(']);
    need('A', toggle.includes('.focusable(false)') && toggle.includes(".accessibilityLevel('no')") && !toggle.includes('desktopFocusBox()'),
      `${FILES.workspace}：工作区图标槽应保持 focusable(false)/accessibilityLevel('no') 且不接环`);
  }

  // ---------- B. 工作区行 / 会话行语义 ----------
  {
    const rowTitle = slice(ws, ".key(this.sidebarRowBodyId(true, group.id)).id(this.sidebarRowBodyId(true, group.id))", ['if (group.id) {']);
    need('B', rowTitle.includes('.accessibilityText(this.accessibilityLabel(this.sidebarLiveWorkspace(group).title))'),
      `${FILES.workspace}：工作区行标题钮可访问名回退`);
    need('B', rowTitle.includes('.accessibilityStateDescription(this.workspaceExpanded(group.id) ?') &&
      rowTitle.includes("$r('app.string.desktop_a11y_workspace_row_expanded')") &&
      rowTitle.includes("$r('app.string.desktop_a11y_workspace_row_collapsed')"),
      `${FILES.workspace}：工作区行标题钮缺少展开/折叠 accessibilityStateDescription`);
    ring('workspace', rowTitle, '工作区行标题钮');
    need('B', rowTitle.includes('.onClick((event: ClickEvent): void => {') &&
      rowTitle.includes('this.toggleWorkspaceEntry(group.id);'), `${FILES.workspace}：工作区行点击展开/折叠逻辑回退`);
    need('B', rowTitle.includes('.onFocus((): void => { this.workspaceRowFocus(group.id, true); })') &&
      rowTitle.includes('.bindPopup(this.sidebarRowMenuShown(true, group.id, this.sidebarRowBodyId(true, group.id)),'),
      `${FILES.workspace}：工作区行焦点/上下文菜单链回退`);
    need('B', ws.includes('private WorkspaceRow(group: DesktopWorkspaceGroup, depth: number)') &&
      ws.includes('.onKeyPreIme((event: KeyEvent): boolean => this.sidebarRowContextKey(event, true, group.id))'),
      `${FILES.workspace}：工作区行键盘上下文入口回退`);

    const sessionBody = slice(ws, '.key(this.sidebarRowBodyId(false, session.id)).id(this.sidebarRowBodyId(false, session.id))', ['if (this.sessionRowActionSlotReady']);
    need('B', sessionBody.includes('.accessibilityText(this.accessibilityLabel(desktopSidebarSessionLabel(this.sidebarLiveSession(session))))') &&
      sessionBody.includes('.accessibilityDescription(this.sidebarSessionDescription(session, archived))') &&
      sessionBody.includes('.accessibilitySelected(this.sessionId === session.id || this.seedRowSelected(session.id))'),
      `${FILES.workspace}：会话行可访问名/描述/选中态回退`);
    ring('workspace', sessionBody, '会话行标题钮');
    need('B', sessionBody.includes('this.openSessionById(session.id);') && sessionBody.includes('this.selectSeedSession(session.id);'),
      `${FILES.workspace}：会话行打开逻辑回退`);
    need('B', ws.includes('this.SessionRow(section.group.id, section.depth, session, this.archivedIds.has(session.id))'),
      `${FILES.workspace}：会话行挂载点回退`);
  }

  // ---------- C. 性能 / 既有无障碍不回退 ----------
  has('workspace', 'LazyForEach(this.flatSessions, (row: DesktopFlatSessionRow): void => {', 'C', 'R7-4 扁平会话 LazyForEach 回退');
  has('workspace', '}, (row: DesktopFlatSessionRow): string => row.key)', 'C', 'R7-4 扁平会话业务 key 回退');
  has('workspace', '.maintainVisibleContentPosition(true)', 'C', 'R7-4 列表位置保持回退');
  has('workspace', '.enableScrollInteraction(this.sessionDrag === undefined && !this.workspaceDragId)', 'C', 'R7-4 拖拽期间滚动开关回退');
  has('workspace', 'this.sidebarLiveWorkspace(group)', 'C', '侧栏行 live 投影回退');
  has('workspace', 'this.sessionRowReveal(session, archived).showQuickPin', 'C', '会话行 pinned/quick 动作显隐回退');
  has('workspace', 'this.sidebarRowBodyId(true, group.id)', 'C', '侧栏行本体 id 回退');
  has('workspace', 'private workspaceDragParents(): Map<string, string>', 'C', '侧栏拖拽树逻辑回退');

  has('conversation', "'announceForAccessibilityNotInterrupt'", 'C', 'R6-23 ConversationPane 播报事件回退');
  has('conversation', 'private TeamDisableDialog(owner: string)', 'C', 'R6-23 ConversationPane TeamDisable 弹层回退');
  has('conversation', ".key('desktopTeamDisableDialog')", 'C', 'R6-23 ConversationPane TeamDisable 锚点回退');
  has('conversation', 'settledLinkFocusOwner: string', 'C', 'ConversationPane 隐藏焦点 owner 链回退');
  has('conversation', 'this.confirmTeamDisable(owner)', 'C', 'R6-23 TeamDisable 触发链回退');

  has('settings', "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';", 'C', 'SettingsPane 焦点环导入回退');
  need('C', count(settings, /desktopFocusBox\(\)/g) >= 2, `${FILES.settings}：R7-2 设置行焦点环调用回退`);
  {
    // desktopNavCell 依 WebUI 使用外沿 outlineFocusBox()；其余设置焦点环保持内缩 desktopFocusBox()，全文件外沿仅此一处。
    const navCell = slice(settings, 'private desktopNavCell(id: string, index: number) {', ['\n  @Builder\n']);
    need('C', navCell.includes('.focusBox(outlineFocusBox())') && !navCell.includes('desktopFocusBox()') &&
      navCell.includes('.focusOnTouch(false)'),
      `${FILES.settings}：desktopNavCell 焦点环应为外沿 outlineFocusBox() + focusOnTouch(false)`);
    need('C', count(settings, /outlineFocusBox\(\)/g) === 1 && count(settings, /\.focusBox\(outlineFocusBox\(\)\)/g) === 1,
      `${FILES.settings}：outlineFocusBox() 仅允许用于 desktopNavCell，其余设置焦点环应保持 desktopFocusBox()`);
    const chip = slice(settings, 'tabChip(key: string, label: ResourceStr)', ['\n  @Builder\n']);
    need('C', chip.includes('.focusBox(desktopFocusBox())') && !chip.includes('outlineFocusBox()') &&
      chip.includes('.focusOnTouch(false)'),
      `${FILES.settings}：tabChip 焦点环应保持内缩 desktopFocusBox() + focusOnTouch(false)`);
  }
  has('settings', 'tabChip(key: string, label: ResourceStr)', 'C', 'R7-2 SettingsPane 页签 chip 回退');
  has('settings', '@State private hoveredChipId: string = \'\';', 'C', 'R7-2 SettingsPane chip hover 状态回退');

  // ---------- G. 侧栏“展开其余会话 / 收起”行（R290，对齐打包 WorkspaceBrowser.module.css:517-539） ----------
  {
    const overflow = slice(ws, ".key('desktopSidebarOverflow-' + section.group.id)", ['private SidebarSkinCorner(']);
    need('G', overflow.length > 0, `${FILES.workspace}：找不到侧栏溢出导出行`);
    need('G', overflow.includes(".width('100%').height(28)"), `${FILES.workspace}：溢出行高度应为 28vp`);
    need('G', overflow.includes('padding({ left: 34 + Math.min(7, section.depth) * 12, right: 12 })'),
      `${FILES.workspace}：溢出行左 34+depth*12 / 右 12 内距回退`);
    need('G', overflow.includes('.fontSize(12)') && overflow.includes("? $r('app.color.desktop_surface_label_secondary')") &&
      overflow.includes(": $r('app.color.desktop_surface_label_tertiary'))"),
      `${FILES.workspace}：溢出行默认 tertiary / hover secondary 语义色回退`);
    need('G', overflow.includes('.backgroundColor(Color.Transparent)') && overflow.includes('.hoverEffect(HoverEffect.None)') &&
      overflow.includes('.stateEffect(false)'), `${FILES.workspace}：溢出行透明底 / 无系统 hover 与按压态回退`);
    need('G', overflow.includes('.focusOnTouch(false)') && overflow.includes('.focusBox(outlineFocusBox())'),
      `${FILES.workspace}：溢出行焦点环应为 offset 0 的 outlineFocusBox()（原版未声明 outline-offset）`);
    need('G', overflow.includes("this.chromeHover('desktopSidebarOverflow-' + section.group.id, hovered)") &&
      /\.onDisAppear\(\(\): void => \{\s*this\.sidebarOverflowBounds\.delete\(section\.group\.id\);\s*this\.chromeHover\('desktopSidebarOverflow-' \+ section\.group\.id, false\);\s*\}\)/.test(overflow),
      `${FILES.workspace}：溢出行 hover 指针过滤 / 消失清理回退`);
    need('G', overflow.includes('.borderRadius(Radius.S)') && !overflow.includes('Radius.M'),
      `${FILES.workspace}：溢出行圆角应为 Radius.S（8vp），不得回退 Radius.M`);
    need('G', /\n          \}\n          \.margin\(\{ top: -2 \}\)\n        \}/.test(overflow),
      `${FILES.workspace}：溢出行 ListItem 缺少对 List({ space: 2 }) 的 2vp 间距补偿（margin.top -2）`);
  }

  // ---------- D. TrajectoryInspector ----------
  has('inspector', "import { accessibility } from '@kit.AccessibilityKit';", 'D', 'Inspector 未引入 AccessibilityKit 动态播报');
  has('inspector', "import { desktopFocusBox } from './DesktopFocus';", 'D', 'Inspector 未从共享 DesktopFocus 导入 desktopFocusBox');
  need('D', count(ins, /\.focusBox\(desktopFocusBox\(\)\)/g) >= count(ins, /(?<![A-Za-z])Button\s*\(/g),
    `${FILES.inspector}：focusBox 覆盖不足`);
  need('D', count(ins, /\.focusOnTouch\(false\)/g) >= count(ins, /\.focusBox\(desktopFocusBox\(\)\)/g),
    `${FILES.inspector}：focusBox 缺少配套 focusOnTouch(false)`);
  for (const [start, label] of INSPECTOR_BUTTON_ANCHORS) {
    const seg = slice(ins, start, ['.onClick', '.hoverEffect', '}, (tab: string): string => tab)']);
    ring('inspector', seg, label);
  }
  {
    const root = slice(ins, ".key('desktopTraceInspector').width('100%').height('100%')", ['.border({ width:']);
    need('D', root.includes(".accessibilityText($r('app.string.desktop_trace_event_details'))"),
      `${FILES.inspector}：Inspector 根缺少 aside 名称（事件详情）`);
    const tabs = slice(ins, 'Row({ space: 4 }) {', ['Scroll() {']);
    need('D', tabs.includes('.accessibilityRole(AccessibilityRoleType.TAB_BAR)') &&
      tabs.includes(".accessibilityText($r('app.string.desktop_trace_event_details'))"),
      `${FILES.inspector}：页签组缺少 TAB_BAR 角色或组名`);
    need('D', tabs.includes('.accessibilitySelected(this.active === tab)') &&
      tabs.includes('.onClick((): void => { this.choose(tab); })'),
      `${FILES.inspector}：页签选中态/切换链路回退`);
    has('inspector', 'private copyAccessibility(): Resource', 'D', '复制钮可访问名辅助方法回退');
    has('inspector', "return this.copyFeedback ?? $r('app.string.desktop_trace_copy');", 'D', '复制钮可访问名未随 copied/failed 状态切换');
    has('inspector', '.accessibilityText(this.copyAccessibility())', 'D', '复制钮未接状态可访问名');
    has('inspector', "this.announce(message);", 'D', '复制回执未动态播报');
    has('inspector', "'announceForAccessibilityNotInterrupt'", 'D', 'Inspector 动态播报未用 polite 事件');
    has('inspector', 'event.textResourceAnnouncedForAccessibility = message;', 'D', 'Inspector 播报缺少 textResourceAnnouncedForAccessibility');
    has('inspector', 'private announcedProblem: string = \'\';', 'D', '错误播报缺少去重签名');
    has('inspector', 'this.announceProblem();', 'D', '错误播报未接到 updateSelection');
    need('D', count(ins, /this\.announceProblem\(\);/g) >= 1 && ins.includes('if (problem === this.announcedProblem) { return; }'),
      `${FILES.inspector}：错误播报去重逻辑回退`);
    has('inspector', ".accessibilityText($r('app.string.message_error_a11y', request.problem))", 'D', '错误字段缺少“错误：”可访问标签');
    has('inspector', 'private isTabEmpty(tab: string): boolean', 'D', 'Inspector 空页签判据回退');
    has('inspector', 'if (this.isTabEmpty(tab)) {', 'D', 'Inspector 空页签播报未接到 choose');
    has('inspector', "this.announce(tab === 'usage' ? $r('app.string.desktop_trace_usage_unreported') :", 'D', '空页签播报文案回退');
    has('inspector', '.focusable(true).focusOnTouch(false).focusBox(desktopFocusBox())', 'D', '开始时间切换缺少键盘焦点/焦点环');
    has('inspector', '.accessibilityText(this.startedAsUnix ? $r(\'app.string.desktop_trace_unix_time\') :', 'D', '开始时间切换可访问名未随状态切换');
    need('D', ins.includes('event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_SPACE)) { return false; }') &&
      ins.includes('this.startedAsUnix = !this.startedAsUnix;'), `${FILES.inspector}：开始时间切换键盘操作回退`);
    has('inspector', ".key('desktopTraceToolOutput')", 'D', '结果文本键回退');
    has('inspector', "RESULT_ENDPOINT: string = 'toolResults/watch'", 'D', '结果流端点回退');
    has('inspector', 'this.host?.watch(RESULT_ENDPOINT', 'D', '结果流监听回退');
    has('inspector', ".key('desktopTraceInspectorTab-' + tab)", 'D', '页签 key 回退');
    has('inspector', ".key('desktopTraceInspectorBody')", 'D', '正文 key 回退');
  }

  // ---------- E. 文案资源 ----------
  {
    const mapBase = new Map(Object.entries(base));
    const mapEn = new Map(Object.entries(en));
    for (const [key, values] of Object.entries(NEW_KEYS)) {
      need('E', mapBase.get(key) === values.zh, `string.json(base)：${key} 缺失或文案不符`);
      need('E', mapEn.get(key) === values.en, `en_US/element/string.json：${key} 缺失或文案不符`);
    }
    const keys = ['desktop_trace_event_details', 'desktop_a11y_workspace_row_expanded', 'desktop_a11y_workspace_row_collapsed',
      'message_error_a11y'];
    const ph = (text) => (String(text).match(/%(\d+\$)?[sd]/g) || []).sort().join(',');
    for (const key of keys) {
      need('E', mapBase.has(key) && mapEn.has(key) && mapBase.get(key).length > 0 && mapEn.get(key).length > 0,
        `string key ${key} 缺少 base/en 文案`);
      need('E', ph(mapBase.get(key)) === ph(mapEn.get(key)), `string key ${key} 的 base/en 占位符不一致`);
    }
    // ETS 引用的每个 app.string.* key 都要在 base 和 en_US 中存在。
    for (const [name, text] of [['workspace', ws], ['inspector', ins]]) {
      const refs = new Set();
      for (const m of text.matchAll(/\$r\('app\.string\.([A-Za-z0-9_]+)'/g)) { refs.add(m[1]); }
      for (const key of refs) {
        // AppScope 只有 base（如 app_name），其余 key 必须 entry 的 base/en_US 成对存在。
        const appScopeOnly = key === 'app_name';
        need('E', mapBase.has(key) && (mapEn.has(key) || appScopeOnly),
          `${name}：引用的字符串 key ${key} 未同时存在于 base/en_US`);
      }
    }
  }

  // ---------- F. 零使用清理不回退 ----------
  for (const [name, tokens] of Object.entries(REMOVED)) {
    const text = src[name] || '';
    for (const token of tokens) {
      // 注释里允许保留历史说明；只盯代码/导入迹象。
      const codeOnly = text.split('\n').filter((line) => {
        const trimmed = line.trim();
        return !trimmed.startsWith('//') && !trimmed.startsWith('*') && !trimmed.startsWith('/*');
      }).join('\n');
      need('F', !codeOnly.includes(token), `${FILES[name]}：零使用项 ${token} 已残留`);
    }
  }
  need('F', !ws.includes('workspaceTitle: this.workbenchWorkspaceTitle()'), `${FILES.workspace}：仍向 ConversationPane 传入已删除的 workspaceTitle`);
  need('F', !/^\s*@Prop workspaceTitle/m.test(conv), `${FILES.conversation}：仍声明 @Prop workspaceTitle`);
  need('F', !settings.includes("import { SettingRow } from './SettingRow';"), `${FILES.settings}：仍导入未使用的 SettingRow`);
  need('F', !ws.includes("import lazy { DesktopDirectTranscriptView }"), `${FILES.workspace}：仍 lazy 导入未使用的 DesktopDirectTranscriptView`);

  return problems;
}

function mergeStrings(dir, out) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) { return; }
  for (const name of readdirSync(abs)) {
    if (!name.endsWith('.json')) { continue; }
    const parsed = JSON.parse(readFileSync(join(abs, name), 'utf8'));
    const list = Array.isArray(parsed.string) ? parsed.string : [];
    for (const item of list) { out[item.name] = item.value; }
  }
}

function loadStrings(locale) {
  const out = {};
  mergeStrings('entry/src/main/resources/' + locale + '/element', out);
  mergeStrings('AppScope/resources/' + locale + '/element', out);
  return out;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件 ${rel}`);
      process.exit(2);
    }
    if (key === 'stringsBase') {
      out[key] = loadStrings('base');
    } else if (key === 'stringsEn') {
      out[key] = loadStrings('en_US');
    } else {
      out[key] = readFileSync(abs, 'utf8');
    }
  }
  return out;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const original = load();
  const problems = judge(original);
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS 第 7 轮 Workspace / TrajectoryInspector 无障碍与零使用清理');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['工作区行丢展开/折叠状态', 'workspace',
        '.accessibilityStateDescription(this.workspaceExpanded(group.id) ?',
        '.accessibilitySelected(this.workspaceExpanded(group.id) ?', /展开\/折叠/],
      ['工作区行丢可访问名', 'workspace',
        '.accessibilityText(this.accessibilityLabel(this.sidebarLiveWorkspace(group).title))\n      .accessibilityStateDescription',
        '.accessibilityText(\'\')\n      .accessibilityStateDescription', /可访问名回退/],
      ['工作区行标题丢 focusBox', 'workspace',
        'stateEffect(false).focusOnTouch(false)\n      .focusBox(desktopFocusBox())\n      .accessibilityText(this.accessibilityLabel(this.sidebarLiveWorkspace(group).title))',
        'stateEffect(false).focusOnTouch(false)\n      .accessibilityText(this.accessibilityLabel(this.sidebarLiveWorkspace(group).title))', /焦点环|\[A\]/],
      ['新建会话钮丢 focusBox', 'workspace',
        '.enabled(this.canStartNewSession()).focusOnTouch(false)\n      .focusBox(desktopFocusBox())\n      .accessibilityStateDescription(this.newSessionEntryState())',
        '.enabled(this.canStartNewSession()).focusOnTouch(false)\n      .accessibilityStateDescription(this.newSessionEntryState())', /焦点环|\[A\]/],
      ['非溢出行焦点环换外环', 'workspace',
        '.enabled(this.canStartNewSession()).focusOnTouch(false)\n      .focusBox(desktopFocusBox())\n      .accessibilityStateDescription(this.newSessionEntryState())',
        '.enabled(this.canStartNewSession()).focusOnTouch(false)\n      .focusBox(outlineFocusBox())\n      .accessibilityStateDescription(this.newSessionEntryState())', /焦点环/],
      ['会话行丢选中态', 'workspace',
        '.accessibilitySelected(this.sessionId === session.id || this.seedRowSelected(session.id))',
        '.accessibilitySelected(false)', /会话行可访问名\/描述\/选中态回退/],
      ['工作区折叠槽误接桥', 'workspace',
        ".focusable(false).focusOnTouch(false).accessibilityLevel('no')\n      .onClick((): void => { this.toggleWorkspaceEntry(group.id); })",
        ".focusable(true).focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityLevel('no')\n      .onClick((): void => { this.toggleWorkspaceEntry(group.id); })", /图标槽/],
      ['R7-4 扁平 key 回退', 'workspace',
        '}, (row: DesktopFlatSessionRow): string => row.key)',
        '}, (row: DesktopFlatSessionRow): string => String(row.session.id))', /R7-4 扁平会话业务 key/],
      ['Inspector 根丢 aside 名', 'inspector',
        ".key('desktopTraceInspector').width('100%').height('100%').padding({ left: 10, right: 10 })\n      .accessibilityText($r('app.string.desktop_trace_event_details'))",
        ".key('desktopTraceInspector').width('100%').height('100%').padding({ left: 10, right: 10 })", /aside 名称/],
      ['Inspector 页签丢 TAB_BAR', 'inspector',
        '.accessibilityRole(AccessibilityRoleType.TAB_BAR)',
        '.accessibilityRole(AccessibilityRoleType.BUTTON)', /TAB_BAR/],
      ['Inspector 页签丢选中态', 'inspector',
        '.accessibilitySelected(this.active === tab)',
        '.accessibilitySelected(false)', /页签选中态/],
      ['Inspector 关闭钮丢 focusBox', 'inspector',
        ".key('desktopTraceInspectorClose').width(32).height(32).padding(0)\n          .focusOnTouch(false).focusBox(desktopFocusBox())\n          .accessibilityText($r('app.string.desktop_trace_close_details'))",
        ".key('desktopTraceInspectorClose').width(32).height(32).padding(0)\n          .focusOnTouch(false)\n          .accessibilityText($r('app.string.desktop_trace_close_details'))", /关闭详情钮|\[D\]/],
      ['Inspector 复制回执不播报', 'inspector',
        '    this.announce(message);\n', '', /复制回执未动态播报/],
      ['Inspector 复制态名回退', 'inspector',
        "return this.copyFeedback ?? $r('app.string.desktop_trace_copy');",
        "return $r('app.string.desktop_trace_copy');", /复制钮可访问名/],
      ['Inspector 错误不播报', 'inspector',
        '    this.announceProblem();\n  }\n\n  private choose', '  }\n\n  private choose', /错误播报未接到/],
      ['Inspector 错误去重丢失', 'inspector',
        'if (problem === this.announcedProblem) { return; }', 'if (false) { return; }', /错误播报去重/],
      ['Inspector 错误标签丢失', 'inspector',
        ".accessibilityText($r('app.string.message_error_a11y', request.problem))", '', /错误字段/],
      ['Inspector 空页签不播报', 'inspector',
        'if (this.isTabEmpty(tab)) {', 'if (false) {', /空页签播报/],
      ['Inspector 开始时间丢键盘焦点', 'inspector',
        '.focusable(true).focusOnTouch(false).focusBox(desktopFocusBox())\n          .accessibilityText(this.startedAsUnix',
        '.focusable(false).focusOnTouch(false)\n          .accessibilityText(this.startedAsUnix', /开始时间切换/],
      ['溢出行高回 30', 'workspace',
        ".key('desktopSidebarOverflow-' + section.group.id).width('100%').height(28)",
        ".key('desktopSidebarOverflow-' + section.group.id).width('100%').height(30)", /高度应为 28vp/],
      ['溢出行左内距回 24/8', 'workspace',
        'padding({ left: 34 + Math.min(7, section.depth) * 12, right: 12 })',
        'padding({ left: 24 + Math.min(7, section.depth) * 12, right: 8 })', /溢出行左 34/],
      ['溢出行丢 stateEffect(false)', 'workspace',
        '.hoverEffect(HoverEffect.None).stateEffect(false).borderRadius(Radius.S)',
        '.hoverEffect(HoverEffect.None).borderRadius(Radius.S)', /按压态回退/],
      ['溢出行 hover 回系统态', 'workspace',
        '.hoverEffect(HoverEffect.None).stateEffect(false).borderRadius(Radius.S)',
        '.hoverEffect(HoverEffect.Auto).stateEffect(false).borderRadius(Radius.S)', /按压态回退/],
      ['溢出行焦点环回内缩', 'workspace',
        '.focusBox(outlineFocusBox())', '.focusBox(desktopFocusBox())', /offset 0 的 outlineFocusBox/],
      ['溢出行半径回 Radius.M', 'workspace',
        '.stateEffect(false).borderRadius(Radius.S)', '.stateEffect(false).borderRadius(Radius.M)', /Radius\.S/],
      ['溢出行丢 2vp 间距补偿', 'workspace',
        '          }\n          .margin({ top: -2 })\n        }', '          }\n        }', /2vp 间距补偿/],
      ['溢出行消失不清 hover', 'workspace',
        "                this.chromeHover('desktopSidebarOverflow-' + section.group.id, false);\n", '', /消失清理回退/],
      ['零使用方法回潮', 'workspace',
        'private directWorkspaceBodyOwnerCurrent(',
        'private measureDirectWorkspaceRead(area: Area): void {}\n\n  private directWorkspaceBodyOwnerCurrent(', /零使用项/],
      ['零使用 import 回潮', 'conversation',
        "import { DesktopScheduleCatalog, desktopScheduleSessionTaskIds } from './DesktopScheduleCatalog';",
        "import { DesktopScheduleCatalog, desktopScheduleNextTime, desktopScheduleSessionTaskIds } from './DesktopScheduleCatalog';", /零使用项/],
      ['ConversationPane workspaceTitle 回潮', 'conversation',
        '@Prop sessionOpenInApp?: DesktopOpenInAppMenu;',
        '@Prop sessionOpenInApp?: DesktopOpenInAppMenu;\n  @Prop workspaceTitle: ResourceStr = \'\';', /workspaceTitle/],
      ['SettingsPane SettingRow import 回潮', 'settings',
        "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';",
        "import { SettingRow } from './SettingRow';\nimport { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';", /SettingRow/],
      ['SettingsPane 丢 outlineFocusBox 导入', 'settings',
        "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';",
        "import { desktopFocusBox } from '../desktop/DesktopFocus';", /导入回退/],
      ['SettingsPane 导航行外沿环回内缩', 'settings',
        '      .focusBox(outlineFocusBox())\n      .focusOnTouch(false)',
        '      .focusBox(desktopFocusBox())\n      .focusOnTouch(false)', /desktopNavCell|outlineFocusBox/],
      ['SettingsPane 内缩环被换成外沿', 'settings',
        '      .hoverEffect(HoverEffect.None)\n      .focusBox(desktopFocusBox())',
        '      .hoverEffect(HoverEffect.None)\n      .focusBox(outlineFocusBox())', /tabChip|outlineFocusBox/]
    ];
    for (const [label, key, from, to, expect] of mutations) {
      const changed = (original[key] || '').replace(from, to);
      if (changed === original[key]) {
        console.error(`✗ 自检锚点未命中：${label}`);
        process.exit(3);
      }
      const found = judge({ ...original, [key]: changed });
      if (!found.some((p) => expect.test(p))) {
        console.error(`✗ 自检变异体未判红：${label}`);
        process.exit(3);
      }
    }
    // 字符串变异体：删掉新 key / 改英文占位符，必须判红。
    const stringMutations = [
      ['base 缺新 key', { ...original.stringsBase }, (o) => { const c = { ...o.stringsBase }; delete c.desktop_a11y_workspace_row_expanded; return c; }, /desktop_a11y_workspace_row_expanded/],
      ['en 文案不符', { ...original.stringsBase }, (o) => ({ ...o.stringsEn, desktop_trace_event_details: 'Events' }), /desktop_trace_event_details|占位符|文案/]
    ];
    for (const [label, , mutate, expect] of stringMutations) {
      const next = mutate(original);
      if (JSON.stringify(next) === JSON.stringify(original.stringsEn) && label === 'en 文案不符') {
        console.error(`✗ 自检锚点未命中：${label}`);
        process.exit(3);
      }
      const changedKey = label === 'base 缺新 key' ? 'stringsBase' : 'stringsEn';
      const found = judge({ ...original, [changedKey]: next });
      if (!found.some((p) => expect.test(p))) {
        console.error(`✗ 自检变异体未判红：${label}`);
        process.exit(3);
      }
    }
    console.log('PASS', mutations.length + stringMutations.length, 'workspace-a11y mutations rejected');
  }
}