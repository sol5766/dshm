#!/usr/bin/env node
/**
 * 门禁：第九轮任务 3 —— Workspace 剩余无障碍（R8-5 条目 12/13）+ 侧栏视图菜单图标（D7-13）+ 侧栏暗色资源（D8-17）。
 *
 * 全部钉行为等价：
 *   · DesktopWorkspace：搜索框读屏名沿用 `desktop_workspace_search_placeholder`；归档提示 @Watch 单次播报
 *     （status，不打断，同一文案去重、消失复位，展示与播报共用 archiveNoticeText）；归档提示撤销/筛选按钮共享键盘焦点环；
 *     DockGuide 入口与「更多工具」、落地输入卡补齐 focusBox（保留 focusOnTouch(false) 与既有读屏名）；
 *     保留 R7-12 工作区 a11y 与 R8-3 chatLive 窄状态。
 *   · DesktopWorkspaceSearch：结果行 / 取消归档按钮补共享焦点环；结果集变化按 WebUI WorkspaceBrowser.tsx:886-919
 *     播报 pending / failed / empty / hasMore：waiting/empty/hasMore 用 NotInterrupt（status），failed 用
 *     announceForAccessibility（alert），同状态不重播，清空/换查询/卸载复位；保留选中态、状态描述与既有语义。
 *   · 侧栏视图菜单（WorkspaceBrowser.tsx:152-195 ViewOptionsMenu）：8 项均用 `--dsw-alias-menu-icon`
 *     专用图标资源（base #353638 / dark #EBEEF2）；D7-13 的 4 个（workspace / archive_off / queue / archive_check）
 *     新增 *_menu 资源且几何与源图标一致，不篡改共享图标；树/平铺/手动/更新时间 4 个沿用 R6 资源。
 *   · dsh_sidebar_panel_outline.svg 亮档 #575B64 -> #61666B（label-secondary），暗档保持 #CFD3D6。
 *
 * 用法：
 *   node tools/check-workspace-a11y-2.mjs
 *   node tools/check-workspace-a11y-2.mjs --self-test
 */
import { readFileSync } from 'node:fs';

const FILES = {
  terminal: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  search: 'entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets',
  stringsBase: 'entry/src/main/resources/base/element/string.json',
  stringsEn: 'entry/src/main/resources/en_US/element/string.json',
  panelBase: 'entry/src/main/resources/base/media/dsh_sidebar_panel_outline.svg',
  panelDark: 'entry/src/main/resources/dark/media/dsh_sidebar_panel_outline.svg',
  iconBaseWorkspace: 'entry/src/main/resources/base/media/dsh_sidebar_workspace.svg',
  iconDarkWorkspace: 'entry/src/main/resources/dark/media/dsh_sidebar_workspace.svg',
  iconBaseArchiveOff: 'entry/src/main/resources/base/media/dsh_session_archive_off_outline.svg',
  iconDarkArchiveOff: 'entry/src/main/resources/dark/media/dsh_session_archive_off_outline.svg',
  iconBaseQueue: 'entry/src/main/resources/base/media/dsh_queue_queue_outline.svg',
  iconDarkQueue: 'entry/src/main/resources/dark/media/dsh_queue_queue_outline.svg',
  iconBaseArchiveCheck: 'entry/src/main/resources/base/media/dsh_session_archive_check_outline.svg',
  iconDarkArchiveCheck: 'entry/src/main/resources/dark/media/dsh_session_archive_check_outline.svg',
  menuBaseWorkspace: 'entry/src/main/resources/base/media/dsh_sidebar_workspace_menu.svg',
  menuDarkWorkspace: 'entry/src/main/resources/dark/media/dsh_sidebar_workspace_menu.svg',
  menuBaseArchiveOff: 'entry/src/main/resources/base/media/dsh_session_archive_off_outline_menu.svg',
  menuDarkArchiveOff: 'entry/src/main/resources/dark/media/dsh_session_archive_off_outline_menu.svg',
  menuBaseQueue: 'entry/src/main/resources/base/media/dsh_queue_queue_outline_menu.svg',
  menuDarkQueue: 'entry/src/main/resources/dark/media/dsh_queue_queue_outline_menu.svg',
  menuBaseArchiveCheck: 'entry/src/main/resources/base/media/dsh_session_archive_check_outline_menu.svg',
  menuDarkArchiveCheck: 'entry/src/main/resources/dark/media/dsh_session_archive_check_outline_menu.svg'
};

const MENU_ICON_FILES = [
  ['workspace', 'menuBaseWorkspace', 'menuDarkWorkspace', 'iconBaseWorkspace', 'iconDarkWorkspace'],
  ['archiveOff', 'menuBaseArchiveOff', 'menuDarkArchiveOff', 'iconBaseArchiveOff', 'iconDarkArchiveOff'],
  ['queue', 'menuBaseQueue', 'menuDarkQueue', 'iconBaseQueue', 'iconDarkQueue'],
  ['archiveCheck', 'menuBaseArchiveCheck', 'menuDarkArchiveCheck', 'iconBaseArchiveCheck', 'iconDarkArchiveCheck']
];

const MENU_ITEMS = [
  ['desktopSidebarGroupWorkspace', 'dsh_sidebar_workspace_menu'],
  ['desktopSidebarGroupTree', 'dsh_sidebar_tree'],
  ['desktopSidebarGroupFlat', 'dsh_sidebar_flat'],
  ['desktopSidebarOrderManual', 'dsh_sidebar_manual'],
  ['desktopSidebarOrderUpdated', 'dsh_sidebar_updated'],
  ['desktopSidebarArchiveHide', 'dsh_session_archive_off_outline_menu'],
  ['desktopSidebarArchiveAll', 'dsh_queue_queue_outline_menu'],
  ['desktopSidebarArchiveOnly', 'dsh_session_archive_check_outline_menu']
];

const SHARED_MENU_ICONS = [
  'dsh_sidebar_workspace',
  'dsh_session_archive_off_outline',
  'dsh_queue_queue_outline',
  'dsh_session_archive_check_outline'
];

const MENU_ICON_LIGHT = '#353638';
const MENU_ICON_DARK = '#EBEEF2';

function readText(file) {
  return readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r', '');
}

function loadSources() {
  const src = {};
  for (const [key, file] of Object.entries(FILES)) {
    src[key] = readText(file);
  }
  return src;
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

function hexColors(svg) {
  return [...new Set((svg.match(/#[0-9A-Fa-f]{6}\b/g) || []).map((c) => c.toUpperCase()))];
}

function canonSvg(svg) {
  return svg
    .replaceAll(MENU_ICON_LIGHT, '#COLOR')
    .replaceAll(MENU_ICON_DARK, '#COLOR')
    .replaceAll('#81858C', '#COLOR')
    .replaceAll('#ADB2B8', '#COLOR')
    .replaceAll('#61666B', '#COLOR')
    .replaceAll('#CFD3D6', '#COLOR')
    .replaceAll('-menu-mask', '-mask');
}

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };
  const ws = src.workspace || '';
  const search = src.search || '';
  let stringsBase = {};
  let stringsEn = {};
  try { stringsBase = JSON.parse(src.stringsBase || '{}'); } catch (_) { problems.push('[E] base string.json 解析失败'); }
  try { stringsEn = JSON.parse(src.stringsEn || '{}'); } catch (_) { problems.push('[E] en_US string.json 解析失败'); }
  const baseMap = Object.fromEntries((stringsBase.string || []).map((x) => [x.name, x.value]));
  const enMap = Object.fromEntries((stringsEn.string || []).map((x) => [x.name, x.value]));

  // ---------- A. Workspace 主文件剩余无障碍 ----------
  need('A', ws.includes("import { accessibility } from '@kit.AccessibilityKit';"),
    `${FILES.workspace}：未导入 AccessibilityKit（归档提示/搜索播报依赖）`);
  need('A', ws.includes("import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';"),
    `${FILES.workspace}：未导入共享 desktopFocusBox / outlineFocusBox`);

  const searchInput = slice(ws, 'TextInput({ text: this.query, placeholder:',
    ['.onChange((value: string): void => { this.query = desktopWorkspaceSearchQuery(value); })']);
  need('A', searchInput.includes(".key('desktopWorkspaceSearch').id('desktopWorkspaceSearch')"),
    `${FILES.workspace}：搜索框 key/id 丢失（焦点恢复依赖）`);
  need('A', searchInput.includes(".accessibilityText($r('app.string.desktop_workspace_search_placeholder'))"),
    `${FILES.workspace}：搜索框缺少读屏名称 desktop_workspace_search_placeholder`);

  need('A', ws.includes("@State @Watch('onArchiveNoticeChanged') private archiveNotice: DesktopArchiveNotice | undefined = undefined;"),
    `${FILES.workspace}：archiveNotice 缺少 @Watch('onArchiveNoticeChanged')`);
  const noticeWatch = slice(ws, 'private onArchiveNoticeChanged(): void {', ['private announceWorkspaceStatus(']);
  need('A', noticeWatch.includes('const message = this.archiveNoticeText(notice);') &&
    noticeWatch.includes('if (message === this.announcedArchiveNotice) { return; }') &&
    noticeWatch.includes('this.announcedArchiveNotice = message;') &&
    noticeWatch.includes('this.announceWorkspaceStatus(message, false);'),
    `${FILES.workspace}：归档提示 @Watch 未做同一文案去重 + status 单次播报`);
  need('A', noticeWatch.includes("this.announcedArchiveNotice = '';"),
    `${FILES.workspace}：归档提示消失后未复位去重键`);
  const noticeText = slice(ws, 'private archiveNoticeText(notice: DesktopArchiveNotice): string {', ['private onArchiveNoticeChanged']);
  need('A', noticeText.includes('archiveNoticeStopped') && noticeText.includes('archiveNoticeArchived') &&
    noticeText.includes('archiveNoticeCanRestore'),
    `${FILES.workspace}：archiveNoticeText 未沿用既有归档文案键`);
  need('A', ws.includes('Text(this.archiveNoticeText(notice))'),
    `${FILES.workspace}：归档提示展示未与播报共用 archiveNoticeText`);
  const announceHelper = slice(ws, 'private announceWorkspaceStatus(message: string, urgent: boolean): void {',
    ['private pauseArchiveNotice(']);
  need('A', announceHelper.includes('new accessibility.EventInfo(') &&
    announceHelper.includes("'announceForAccessibility'") &&
    announceHelper.includes("'announceForAccessibilityNotInterrupt'") &&
    announceHelper.includes('event.textAnnouncedForAccessibility = message;') &&
    announceHelper.includes('accessibility.sendAccessibilityEvent(event)'),
    `${FILES.workspace}：announceWorkspaceStatus 未按 status/alert 走 AccessibilityKit 播报`);

  const undo = slice(ws, ".key('desktopArchiveUndo')", ['if (this.archiveFilter === DesktopArchiveFilter.HIDE) {']);
  need('A', undo.includes('.focusBox(desktopFocusBox())') && undo.includes('.focusOnTouch(false)'),
    `${FILES.workspace}：归档提示「撤销」按钮缺少共享键盘焦点环`);
  need('A', undo.includes('.enabled(!this.workspaceBusy)') && undo.includes('this.restoreSession(notice.id)'),
    `${FILES.workspace}：归档提示「撤销」按钮原有行为回退`);
  const filter = slice(ws, ".key('desktopArchiveNoticeFilter')", ['}.padding({ left: 14, right: 10, top: 4, bottom: 4 })']);
  need('A', filter.includes('.focusBox(desktopFocusBox())') && filter.includes('.focusOnTouch(false)'),
    `${FILES.workspace}：归档提示「筛选」按钮缺少共享键盘焦点环`);
  need('A', filter.includes('this.setArchiveFilter(DesktopArchiveFilter.ALL, notice.id)'),
    `${FILES.workspace}：归档提示「筛选」按钮原有行为回退`);

  const terminal = src.terminal.split('export struct DesktopTerminalGuide')[1] || '';
  need('A', terminal.includes(".key(this.createKey).width('100%').height(this.guideHeight)") &&
    terminal.includes('.onHover(') && terminal.includes('desktop_surface_hover') &&
    terminal.includes('DesktopTerminalShellPicker({'), '终端入口高度或独立 Shell 菜单回退');
  const guideEntry = slice(ws, 'private DockGuideEntry(key: string, title: Resource, artwork: Resource, description: Resource,',
    ["private DockGuide(index: number, guideId: string = '') {"]);
  need('A', guideEntry.includes('.focusBox(desktopFocusBox())') && guideEntry.includes('.focusOnTouch(false)'),
    `${FILES.workspace}：DockGuide 入口缺少共享键盘焦点环`);
  need('A', guideEntry.includes('.accessibilityText(title).accessibilityDescription(description)') &&
    guideEntry.includes('.onClick(action)'),
    `${FILES.workspace}：DockGuide 入口读屏名/描述或点击行为回退`);
  const guideMore = slice(ws, ".key('desktopDockGuideMore-' + index)", ['.bindMenu(this.dockGuideMoreItems']);
  need('A', [guideEntry, guideMore].every(b => b.includes('desktop_surface_hover') && b.includes('.onHover(')),
    '右栏卡片悬停底色缺失');
  need('A', guideMore.includes('.focusBox(desktopFocusBox())') && guideMore.includes('.focusOnTouch(false)'),
    `${FILES.workspace}：DockGuide「更多工具」按钮缺少共享键盘焦点环`);
  need('A', guideMore.includes(".accessibilityText($r('app.string.desktop_plugin_entry_more_tools'))"),
    `${FILES.workspace}：DockGuide「更多工具」读屏名回退`);

  const landing = slice(ws, ".key('desktopWorkspaceLandingComposer')", ['DesktopComposerSkinLace({']);
  need('A', landing.includes('.focusBox(desktopFocusBox())') && landing.includes('.focusOnTouch(false)'),
    `${FILES.workspace}：落地输入卡缺少共享键盘焦点环`);
  need('A', landing.includes(".accessibilityText($r('app.string.desktop_workspace_landing_prompt'))") &&
    landing.includes('.onClick((event: ClickEvent): void => {') &&
    landing.includes('.enabled((this.ready || this.workspacePickerLoading()) && !this.creating && !this.workspaceBusy)'),
    `${FILES.workspace}：落地输入卡读屏名/启用条件/点击行为回退`);

  // 保留 R7-12 工作区 a11y / R8-3 窄状态
  need('A', ws.includes("@State private chatLive: DesktopConversationLiveSnapshot | undefined = undefined;") &&
    ws.includes('if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }'),
    `${FILES.workspace}：R8-3 chatLive 窄状态同值守卫回退`);
  need('A', ws.includes("$r('app.string.desktop_a11y_workspace_row_expanded')") &&
    ws.includes("$r('app.string.desktop_a11y_workspace_row_collapsed')"),
    `${FILES.workspace}：R7-12 工作区行展开/折叠读屏状态回退`);

  // ---------- B. 侧栏搜索结果（DesktopWorkspaceSearch.ets） ----------
  need('B', search.includes("import { accessibility } from '@kit.AccessibilityKit';"),
    `${FILES.search}：未导入 AccessibilityKit`);
  need('B', search.includes("import { desktopFocusBox } from './DesktopFocus';"),
    `${FILES.search}：未导入共享 desktopFocusBox`);
  const resultRow = slice(search, ".key('desktopWorkspaceSearchResult-' + this.row.id)",
    ['.onClick((): void => { this.onOpen(this.row.id); })']);
  need('B', resultRow.includes('.focusBox(desktopFocusBox())') && resultRow.includes('.focusOnTouch(false)'),
    `${FILES.search}：搜索结果行缺少共享键盘焦点环`);
  need('B', resultRow.includes('.accessibilitySelected(this.selected)') &&
    resultRow.includes('.accessibilityDescription(this.stateDescription())'),
    `${FILES.search}：搜索结果行选中/状态描述语义回退`);
  const restore = slice(search, ".key('desktopWorkspaceSearchRestore-' + this.row.id)",
    ['.onClick((): void => { this.onRestore(this.row.id); })']);
  need('B', restore.includes('.focusBox(desktopFocusBox())') && restore.includes('.focusOnTouch(false)'),
    `${FILES.search}：搜索取消归档按钮缺少共享键盘焦点环`);
  need('B', restore.includes(".accessibilityText($r('app.string.desktop_workspace_search_restore'))") &&
    restore.includes('.enabled(this.restoreEnabled)'),
    `${FILES.search}：搜索取消归档按钮读屏名/禁用态回退`);

  need('B', search.includes("private announcedState: string = '';"),
    `${FILES.search}：搜索播报缺少去重键字段 announcedState`);
  const refresh = slice(search, 'private refreshResults(): void {', ['private syncAnnouncement(): void {']);
  need('B', refresh.includes('this.syncAnnouncement();'),
    `${FILES.search}：refreshResults 未在结果变化后同步播报`);
  const sync = slice(search, 'private syncAnnouncement(): void {', ['private queryChanged(): void {']);
  need('B', sync.includes('if (key === this.announcedState) { return; }') &&
    sync.includes('this.announcedState = key;') && sync.includes("if (key === '') { return; }"),
    `${FILES.search}：搜索播报未做同状态去重/清空复位`);
  need('B', sync.includes("key = 'failed:' + this.currentQuery;") &&
    sync.includes(".desktop_workspace_search_unavailable") && sync.includes('urgent = true;') &&
    sync.includes("'announceForAccessibility'") && sync.includes("'announceForAccessibilityNotInterrupt'"),
    `${FILES.search}：搜索失败未走 alert（announceForAccessibility），其余状态未走 status`);
  need('B', sync.includes('this.pending') && sync.includes("desktop_workspace_search_pending") &&
    sync.includes('this.matches.length === 0') && sync.includes("desktop_workspace_search_empty") &&
    sync.includes('this.hasMore') && sync.includes("desktop_workspace_search_has_more") &&
    sync.includes('DESKTOP_WORKSPACE_SEARCH_LIMIT'),
    `${FILES.search}：搜索等待/无匹配/上限播报分支不完整`);
  need('B', sync.includes('event.textAnnouncedForAccessibility = message;') ||
    sync.includes('event.textAnnouncedForAccessibility = message; }'),
    `${FILES.search}：播报未写入 textAnnouncedForAccessibility`);
  need('B', sync.includes('event.textResourceAnnouncedForAccessibility = message;') &&
    sync.includes('accessibility.sendAccessibilityEvent(event)'),
    `${FILES.search}：资源播报未写入 textResourceAnnouncedForAccessibility / 未发送事件`);
  const disappear = slice(search, 'aboutToDisappear(): void {', ['private prepareIndex(): void {']);
  need('B', disappear.includes("this.announcedState = '';"),
    `${FILES.search}：卸载时未复位搜索播报去重键`);

  // ---------- C. 侧栏视图菜单图标（D7-13）与暗色资源（D8-17） ----------
  const menu = slice(ws, 'private SidebarViewMenu() {', ['private WorkspaceSearchButton() {']);
  need('C', menu.length > 0, `${FILES.workspace}：找不到 SidebarViewMenu 构建区`);
  for (const [key, icon] of MENU_ITEMS) {
    const at = menu.indexOf(`.key('${key}')`);
    need('C', at >= 0, `${FILES.workspace}：SidebarViewMenu 缺少 ${key}`);
    const before = at >= 0 ? menu.slice(Math.max(0, at - 320), at) : '';
    need('C', before.includes(`startIcon: $r('app.media.${icon}')`),
      `${FILES.workspace}：视图菜单 ${key} 未使用菜单图标 ${icon}（应为 --dsw-alias-menu-icon 专用资源）`);
  }
  for (const shared of SHARED_MENU_ICONS) {
    need('C', !menu.includes(`'app.media.${shared}')`),
      `${FILES.workspace}：视图菜单仍直接引用共享图标 ${shared}（颜色语义为 label-secondary/tertiary，非 menu-icon）`);
  }

  for (const [name, baseKey, darkKey, sharedBaseKey, sharedDarkKey] of MENU_ICON_FILES) {
    const base = src[baseKey] || '';
    const dark = src[darkKey] || '';
    const sharedBase = src[sharedBaseKey] || '';
    const sharedDark = src[sharedDarkKey] || '';
    need('C', base.length > 0, `${FILES[baseKey]}：缺少亮档菜单图标`);
    need('C', dark.length > 0, `${FILES[darkKey]}：缺少暗档菜单图标`);
    need('C', JSON.stringify(hexColors(base)) === JSON.stringify([MENU_ICON_LIGHT]),
      `${FILES[baseKey]}：亮档菜单图标颜色应为 ${MENU_ICON_LIGHT}`);
    need('C', JSON.stringify(hexColors(dark)) === JSON.stringify([MENU_ICON_DARK]),
      `${FILES[darkKey]}：暗档菜单图标颜色应为 ${MENU_ICON_DARK}`);
    need('C', sharedBase.length > 0 && sharedDark.length > 0 && canonSvg(base) === canonSvg(sharedBase) &&
      canonSvg(dark) === canonSvg(sharedDark),
      `${name} 菜单图标几何未与源图标保持一致（仅允许改描边颜色与 mask id）`);
  }
  const sharedExpected = [
    ['iconBaseWorkspace', 'iconDarkWorkspace', '#81858C', '#ADB2B8'],
    ['iconBaseArchiveOff', 'iconDarkArchiveOff', '#61666B', '#CFD3D6'],
    ['iconBaseQueue', 'iconDarkQueue', '#61666B', '#CFD3D6'],
    ['iconBaseArchiveCheck', 'iconDarkArchiveCheck', '#61666B', '#CFD3D6']
  ];
  for (const [baseKey, darkKey, baseColor, darkColor] of sharedExpected) {
    need('C', (src[baseKey] || '').toUpperCase().includes(baseColor) &&
      (src[darkKey] || '').toUpperCase().includes(darkColor),
      `共享图标 ${FILES[baseKey]} / ${FILES[darkKey]} 被篡改（应保留 ${baseColor}/${darkColor}）`);
  }

  const panelBase = src.panelBase || '';
  const panelDark = src.panelDark || '';
  need('C', hexColors(panelBase).includes('#61666B') && !panelBase.toUpperCase().includes('#575B64'),
    `${FILES.panelBase}：亮档 panel_outline 颜色应为 #61666B（label-secondary）`);
  need('C', hexColors(panelDark).includes('#CFD3D6'),
    `${FILES.panelDark}：暗档 panel_outline 颜色应保持 #CFD3D6`);

  // ---------- D. 文案键齐全（不新增键，沿用既有中文/英文） ----------
  for (const key of ['desktop_workspace_search_placeholder', 'desktop_workspace_search_pending',
    'desktop_workspace_search_empty', 'desktop_workspace_search_has_more', 'desktop_workspace_search_unavailable']) {
    need('D', typeof baseMap[key] === 'string' && baseMap[key].length > 0, `base string.json 缺少 ${key}`);
    need('D', typeof enMap[key] === 'string' && enMap[key].length > 0, `en_US string.json 缺少 ${key}`);
  }
  need('D', typeof baseMap.desktop_workspace_search_has_more === 'string' &&
    baseMap.desktop_workspace_search_has_more.includes('%d'),
    'base string.json：desktop_workspace_search_has_more 缺少 %d 占位');

  return problems;
}

function selfTest(base) {
  if (judge(base).length !== 0) {
    console.error('基线源未通过：\n' + judge(base).join('\n'));
    process.exit(1);
  }
  const mutations = [
    ['Workspace 丢 AccessibilityKit 导入', (s) => { s.workspace = s.workspace.replace("import { accessibility } from '@kit.AccessibilityKit';\n", ''); }],
    ['搜索框丢读屏名', (s) => { s.workspace = s.workspace.replace("\n        .accessibilityText($r('app.string.desktop_workspace_search_placeholder'))", ''); }],
    ['归档提示丢 @Watch', (s) => { s.workspace = s.workspace.replace("@State @Watch('onArchiveNoticeChanged') private archiveNotice", '@State private archiveNotice'); }],
    ['归档提示丢去重', (s) => { s.workspace = s.workspace.replace('if (message === this.announcedArchiveNotice) { return; }', ''); }],
    ['归档提示丢播报', (s) => { s.workspace = s.workspace.replace('this.announceWorkspaceStatus(message, false);', ''); }],
    ['归档撤销钮丢 focusBox', (s) => { s.workspace = s.workspace.replace(".enabled(!this.workspaceBusy)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onFocus((): void => this.pauseArchiveNotice(true))", ".enabled(!this.workspaceBusy)\n          .onFocus((): void => this.pauseArchiveNotice(true))"); }],
    ['归档筛选钮丢 focusBox', (s) => { s.workspace = s.workspace.replace(".height(30).padding({ left: 5, right: 5 })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", ".height(30).padding({ left: 5, right: 5 })"); }],
    ['右栏卡片丢 focusBox', s => { s.workspace = s.workspace.replace(/(private DockGuideEntry\(key:[\s\S]*?)\.focusBox\(desktopFocusBox\(\)\)/, '$1'); }],
    ['更多工具丢 focusBox', s => { s.workspace = s.workspace.replace(/(\.key\('desktopDockGuideMore-'[\s\S]*?)\.focusBox\(desktopFocusBox\(\)\)/, '$1'); }],
    ['终端入口误占整个视口', s => { s.terminal = s.terminal.replace('.height(this.guideHeight)', ".height('100%')"); }],
    ['落地输入卡丢 focusBox', (s) => { s.workspace = s.workspace.replace(".backgroundColor($r('app.color.desktop_workspace_landing_fill')).focusOnTouch(false).focusBox(desktopFocusBox())", ".backgroundColor($r('app.color.desktop_workspace_landing_fill')).focusOnTouch(false)"); }],
    ['R8-3 chatLive 丢同值守卫', (s) => { s.workspace = s.workspace.replaceAll('if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }', 'this.chatLive = live;'); }],
    ['视图菜单改回共享 workspace 图标', (s) => { s.workspace = s.workspace.replace("startIcon: $r('app.media.dsh_sidebar_workspace_menu')", "startIcon: $r('app.media.dsh_sidebar_workspace')"); }],
    ['视图菜单改回共享 queue 图标', (s) => { s.workspace = s.workspace.replace("startIcon: $r('app.media.dsh_queue_queue_outline_menu')", "startIcon: $r('app.media.dsh_queue_queue_outline')"); }],
    ['搜索结果行丢 focusBox', (s) => { s.search = s.search.replace('.focusOnTouch(false).focusBox(desktopFocusBox())\n      .accessibilitySelected(this.selected)', '.focusOnTouch(false)\n      .accessibilitySelected(this.selected)'); }],
    ['搜索取消归档丢 focusBox', (s) => { s.search = s.search.replace('.focusOnTouch(false).enabled(this.restoreEnabled).focusBox(desktopFocusBox())', '.focusOnTouch(false).enabled(this.restoreEnabled)'); }],
    ['搜索刷新未播报', (s) => { s.search = s.search.replace('    this.hasMore = result?.hasMore ?? false;\n    this.syncAnnouncement();', '    this.hasMore = result?.hasMore ?? false;'); }],
    ['搜索失败未走 alert', (s) => { s.search = s.search.replace('urgent = true;', 'urgent = false;'); }],
    ['搜索播报丢去重', (s) => { s.search = s.search.replace('if (key === this.announcedState) { return; }', ''); }],
    ['搜索上限丢失 limit 参数', (s) => { s.search = s.search.replace("$r('app.string.desktop_workspace_search_has_more', String(DESKTOP_WORKSPACE_SEARCH_LIMIT))", "$r('app.string.desktop_workspace_search_has_more')"); }],
    ['搜索卸载未复位去重键', (s) => { s.search = s.search.replace("    this.currentQuery = '';\n    this.announcedState = '';", "    this.currentQuery = '';"); }],
    ['亮档菜单图标颜色错', (s) => { s.menuBaseWorkspace = s.menuBaseWorkspace.replaceAll('#353638', '#61666B'); }],
    ['暗档菜单图标缺失颜色', (s) => { s.menuDarkQueue = s.menuDarkQueue.replaceAll('#EBEEF2', '#353638'); }],
    ['亮档菜单图标几何被改', (s) => { s.menuBaseQueue = s.menuBaseQueue.replace('M5 6.75H11', 'M5 6.25H11'); }],
    ['共享 workspace 图标被改色', (s) => { s.iconBaseWorkspace = s.iconBaseWorkspace.replaceAll('#81858C', '#353638'); }],
    ['亮档 panel_outline 退回 #575B64', (s) => { s.panelBase = s.panelBase.replaceAll('#61666B', '#575B64'); }],
    ['暗档 panel_outline 颜色错', (s) => { s.panelDark = s.panelDark.replaceAll('#CFD3D6', '#ADB2B8'); }],
    ['文案键丢失', (s) => { s.stringsBase = s.stringsBase.replace('"desktop_workspace_search_has_more"', '"desktop_workspace_search_has_more_removed"'); }]
  ];
  let failed = 0;
  for (const [name, mutate] of mutations) {
    const copy = { ...base };
    mutate(copy);
    const hits = judge(copy);
    if (hits.length === 0) {
      failed++;
      console.error(`自检失败（变异未被判红）：${name}`);
    }
  }
  if (failed > 0) { process.exit(1); }
  console.log(`check-workspace-a11y-2 self-test 通过：${mutations.length} 项变异均判红`);
}

const sources = loadSources();
if (process.argv.includes('--self-test')) {
  selfTest(sources);
} else {
  const problems = judge(sources);
  if (problems.length > 0) {
    console.error('check-workspace-a11y-2 失败：\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('check-workspace-a11y-2 通过：Workspace 剩余无障碍、搜索播报与侧栏菜单/暗色资源均达标');
}