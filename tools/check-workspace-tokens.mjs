#!/usr/bin/env node
/**
 * 门禁：工作区侧栏 hover / 文件夹激活图标 / 对话框窄屏宽度（2026-12-16 任务 V 第二轮）。
 *
 * 真源（dsh-core-0.3.0-rc.4+dshm.41）：
 *   · dsh-client-ui-workspace/src/client/rows/Rows.module.css
 *       :18-22 `.projectRow:hover` → `--dsw-alias-interactive-bg-hover`
 *       :354-359 `.projectRow.menuOpen` 同一 hover wash
 *       :151-153 `.folderActive` → `--dsw-alias-state-business-primary`
 *   · dsh-client-ui-theme/src/styles/design-platform.css
 *       :245 / :400 `--dsw-alias-interactive-bg-hover` = rgba(38,49,72,0.06) / rgba(255,255,255,0.08)
 *       :280 / :435 `--dsw-alias-state-business-primary` = deepseek-500 rgb(65,118,230)
 *       / deepseek-400 rgb(122,170,255)
 *   · dsh-client-ui-primitives/src/client/StateDot.module.css
 *       :17-19 `.dot[data-state='done']` → `--dsw-alias-state-success-primary`
 *       :25-27 `.dot[data-state='error']` → `--dsw-alias-state-error-primary`
 *       （Rows.tsx:346-348：未读失败 = error，未读完成 = done）
 *   · dsh-client-ui-primitives/src/client/Modal.module.css
 *       :14 `.viewport { padding: max(24px, overlay-top) 24px }`（视口左右各 24，共 48）
 *       :40 `.dialog { width: min(380px, 100%) }`
 *
 * 第 4 轮：会话未读完成态按 StateDot.module.css:17-19 由 sys.color.brand 迁到
 * `desktop_state_success_primary`（design-platform.css:294,449 = static-green-500 #22C55E）；
 * DesktopShortcutDialog 的 panelWidth 按 Modal.module.css:14 左右各 24 收敛为 workbenchWidth - 48
 * （Reference.module.css:56 `width: min(480px, 100%)`）。
 * 既有 `sys.color.brand` 的系统控件 / 主按钮语义（对话框确认字色、会话运行 LoadingProgress）不在本范围，钉住不回退。
 *
 * 用法：node tools/check-workspace-tokens.mjs [--self-test]
 */
import { checkSidebarLocalSearch, checkSidebarSearchRequest } from './lib/qa-sidebar-local-search.mjs';
import { checkWorkspaceRowCost } from './lib/qa-workspace-row-cost.mjs';
import { checkWorkspaceSearchVisuals } from './lib/qa-workspace-search-visuals.mjs';
import { checkSecurityCenter } from './lib/qa-security-center.mjs';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  marquee: 'entry/src/main/ets/desktop/DesktopSidebarMarquee.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

/** 需要对齐 WebUI Modal.module.css:14 左右各 24 的 8 处 openCustomDialog（含既有正确 2 处做护栏）。 */
const DIALOG_WIDTHS = [
  ['this.ChatImportDialog(visit);', 'Math.max(1, Math.min(420, this.workbenchWidth - 48))', 'DeepSeek 会话导入'],
  ['this.RenameDialog(version);', 'Math.max(220, Math.min(380, this.workbenchWidth - 48))', '重命名对话框'],
  ['this.WorkspaceRemovalContent(title, version);', 'Math.max(220, Math.min(380, this.workbenchWidth - 48))', '删除工作区对话框'],
  ['this.ArchiveConfirmationContent(request);', 'Math.max(220, Math.min(380, this.workbenchWidth - 48))', '归档确认对话框'],
  ['this.ImagePreviewContent(sessionId, row, height);', 'Math.max(220, Math.min(760, this.workbenchWidth - 48))', '图片预览对话框'],
  ['this.FeedbackContent(target, scope, version, feedback);', 'Math.max(230, Math.min(488, this.workbenchWidth - 48))', '反馈对话框'],
  ['this.LogDialogContent();', 'Math.max(220, Math.min(448, this.workbenchWidth - 48))', '日志对话框'],
  ['this.WorkspaceFolderErrorContent(scope, message);', 'Math.max(220, Math.min(380, this.workbenchWidth - 48))', '工作区文件夹错误对话框（R55-3 B-11 WebUI Modal min(380px,100%)）'],
  ['this.AccountDialog(owner, callbackOrigin, signOutMode, signOutImpact);', 'Math.max(220, Math.min(440, this.workbenchWidth - 48))', '账号对话框'],
  ['this.AccountKeyDialog(owner, target);', 'Math.max(220, Math.min(600, this.workbenchWidth - 48))', 'DeepSeek Key 对话框（既有 -48）'],
  ['this.QuotaDialog(owner, token);', 'Math.max(220, Math.min(380, this.workbenchWidth - 48))', '配额对话框（既有 -48）'],
];

/** R14 D13：DesktopWorkspace 内不再保留任何 sys.color.brand（切草稿动作改 business 语义令牌）。 */
const BRAND_KEEP = [];
/** R14 D13：拖放指示线 / 会话插入线 / 停靠拖放提示用 business；pending 点用 warn；chatError 用 error。 */
const D13_EXPECTED = [
  ["{ text: $r('app.string.desktop_web_switch_draft_proceed'), color: $r('app.color.desktop_state_business_primary') }", '切草稿动作字色 business'],
  ["Divider().width(Math.max(0, cue.band.right - cue.band.left)).strokeWidth(2)\n      .color($r('app.color.desktop_state_business_primary'))", '工作区拖放指示线 business'],
  ["color: this.sessionDropPane === index ? $r('app.color.desktop_state_business_primary') :", '会话面板拖放虚线框 business'],
  ["Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).key('desktopSessionPending-' + session.id)", '会话 pending 点 warn'],
  ["bottom: this.sessionInsertion?.id === session.id && this.sessionInsertion?.after ? 2 : 0 },\n      color: $r('app.color.desktop_state_business_primary') })", '会话拖放插入线 business'],
  ["color: this.dockDropCue === tab.id ? $r('app.color.desktop_state_business_primary') : Color.Transparent", '停靠页签拖放提示 business'],
  ["Text(this.chatError).fontSize(13).fontColor($r('app.color.desktop_state_error_primary'))", 'chatError error'],
];
/** R11-3（D10-09）：会话行运行 spinner 取 StateDot ongoing = label-tertiary。 */
const RUNNING_SPINNER = "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)";

const COLOR_EXPECTED = [
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF',
    'design-platform.css:280,435 state-business-primary（亮 deepseek-500 / 暗 deepseek-400）'],
  ['desktop_state_error_primary', '#EC1313', '#F25A5A',
    'design-platform.css:291,446 state-error-primary（亮 red-600 / 暗 red-400）'],
  ['desktop_state_success_primary', '#22C55E', '#22C55E',
    'design-platform.css:294,449 state-success-primary = static-green-500（:36,:122 rgb(34,197,94)，亮暗同值）'],
  ['desktop_surface_hover', '#0F263148', '#14FFFFFF',
    'design-platform.css:245,400 interactive-bg-hover（亮 rgba(38,49,72,0.06) / 暗 rgba(255,255,255,0.08)）'],
];

function sliceFrom(text, startMarker, endMarker) {
  const at = text.indexOf(startMarker);
  if (at < 0) { return ''; }
  const end = text.indexOf(endMarker, at + startMarker.length);
  return end < 0 ? text.slice(at) : text.slice(at, end);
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
      if (map.has(row.name)) {
        problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      }
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

// Replay the actual ArkTS handlers with a fake Scroll. No timers or render surface required.
function verifyMarquee(source) {
  const constants = source.slice(source.indexOf('const MIN_REVEAL'), source.indexOf('@Component'));
  const methods = source.slice(source.indexOf('private activeChanged('), source.indexOf('@Builder'));
  const Probe = runInNewContext(stripTypeScriptTypes(constants + '(class { ' + methods + ' })'),
    { Curve: { Linear: 1 }, motionDuration: (ms, reduced) => reduced ? 0 : ms });
  const probe = new Probe();
  let reduced = false;
  const calls = [];
  probe.getUIContext = () => ({ getHostContext: () => reduced });
  probe.scroller = { scrollTo: options => calls.push(options), currentOffset: () => ({ xOffset: 12 }) };
  probe.active = true;
  probe.contentWidth = 108;
  probe.viewportWidth = 0;
  probe.start();
  probe.viewportWidth = 100;
  probe.start();
  assert.equal(calls.length, 0);
  probe.contentWidth = 109;
  probe.start();
  assert.equal(calls[0].animation.duration, 300);
  probe.contentWidth = 130;
  probe.start();
  probe.start();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].animation.duration, 600);
  probe.viewportWidth = 126;
  probe.start();
  assert.equal(calls[2].xOffset, 0);
  assert.equal(probe.travelling, false);
  reduced = true;
  probe.viewportWidth = 100;
  probe.start();
  assert.equal(calls[3].xOffset, 30);
  assert.equal(calls[3].animation.duration, 0);
  probe.active = false;
  probe.activeChanged();
  assert.equal(probe.travelling, false);
  assert.equal(probe.applied, 0);
  assert.ok(source.includes('fadingEdgeLength: LengthMetrics.vp(12)'));
}

// AppFrame.module.css reserves the title row and rounded content corner only with data-windows-titlebar.
// Replay the actual workspace guards for tablet, PC and the unknown-device fallback.
function verifyTitleAndLeading(source) {
  const field = source.match(/private readonly tabletWorkbench: boolean = [^;]+;/)?.[0];
  assert.ok(field?.includes('readDeviceFacts().form === FormFactor.TABLET'), 'title bar must follow DeviceFacts');
  const methods = ['shellLeadingWidth', 'shellLeadingVisible', 'shellBarsVisible', 'shellSlotRegistered',
    'dockWindowMenuVisible', 'dockFullscreen', 'dockAutoFullscreen'].map(name =>
      sliceFrom(source, 'private ' + name + '(', '\n  }') + '\n  }');
  const content = sliceFrom(source, 'private WorkbenchContent()', 'this.SidebarResizeHandle()');
  assert.match(content, /if \(!this\.tabletWorkbench\) \{\s*this\.TopBar\(\)\s*\} else if \(this\.tabletDrawerLeadingVisible\(\)\) \{[\s\S]*?this\.SidebarDrawerOpener\(\)[\s\S]*?\} else if \(this\.shellLeadingVisible\(\)\) \{[^}]*this\.ShellLeading\(\)/);
  assert.ok(source.includes('.borderRadius({ topLeft: this.tabletWorkbench ? 0 : 16 }).clip(true)'));
  const title = sliceFrom(source, 'private TopBar()', 'private WindowMenuButton()');
  assert.ok(title.includes('this.WindowMenuButton()') && title.includes('if (this.shellLeadingVisible()) { this.ShellLeading() }'));
  assert.ok(title.includes('.height(38).padding({ left: 10, right: 132 })'));
  const leading = sliceFrom(source, 'private ShellLeading()', 'private workspaceDragParents()');
  for (const token of ['ForEach([this.shellStorageProfile()]', 'shareOriginalWebStorage: profile === \'local\'',
    'shellBarPaused: this.pluginShellVisible()', 'mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING',
    '.width(this.shellLeadingWidth()).height(38)', 'HitTestMode.Transparent']) assert.ok(leading.includes(token), token);
  assert.ok(source.includes('if (this.dockWindowMenuVisible(index)) { this.WindowMenuButton() }'));
  assert.ok(source.includes('this.SidebarAccountMenu()'));
  assert.equal(source.match(/\.bindMenu\(this\.sidebarActions\(true\),/g)?.length, 2);
  let form = 'tablet';
  const Pane = runInNewContext(stripTypeScriptTypes('(class { ' + field + '\n' + methods.join('\n') + ' })'), {
    readDeviceFacts: () => ({ form }), FormFactor: { TABLET: 'tablet' },
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING: 'shell-leading'
  });
  for (form of ['tablet', 'desktop', 'unknown']) {
    const tablet = form === 'tablet';
    const page = Object.assign(new Pane(), {
      ready: true, pageVisible: true, hostUrl: 'local', accountOnboarding: { visible: false },
      shellSlotModes: '', pluginShellVisible: () => false, shellStorageProfile: () => 'isolated',
      workbenchWidth: 400, panel: 'session', rightDock: { expanded: true, fullscreen: false },
      dockAvailableWidth: () => 600, dockMinimumWidth: () => 300
    });
    assert.equal(page.tabletWorkbench, tablet);
    assert.equal(page.shellLeadingVisible(), false, 'no registration');
    page.shellSlotModes = 'shell-bottom,shell-leading';
    for (const width of [184, 185, 320, 767, 768, 1024]) {
      page.workbenchWidth = width;
      assert.equal(page.shellLeadingVisible(), width > 184 && width < 768, 'leading at ' + width);
      assert.equal(page.shellLeadingWidth(), Math.min(320, width - (tablet ? 24 : 184)));
    }
    page.workbenchWidth = 400;
    page.settingsOpen = true;
    assert.equal(page.shellLeadingVisible(), false, 'settings overlay');
    page.settingsOpen = false;
    page.pluginShellVisible = () => true;
    assert.equal(page.shellLeadingVisible(), false, 'isolated shell');
    page.shellStorageProfile = () => 'local';
    assert.equal(page.shellLeadingVisible(), true, 'shared shell owner stays mounted while paused');
    assert.equal(page.dockWindowMenuVisible(0), false);
    page.rightDock.fullscreen = true;
    assert.equal(page.dockWindowMenuVisible(0), tablet, 'explicit fullscreen');
    assert.equal(page.dockWindowMenuVisible(1), false, 'no duplicate on split pane');
    page.rightDock.fullscreen = false;
    page.dockAvailableWidth = () => 290;
    assert.equal(page.dockWindowMenuVisible(0), tablet, 'auto fullscreen');
    page.panel = 'plugins';
    assert.equal(page.dockWindowMenuVisible(0), false, 'sidebar still present');
  }
}

function verifySidebarMetrics(source) {
  const top = sliceFrom(source, 'private SidebarContent()', 'private mainPaneSessionTitleActions(');
  for (const token of [
    'Column({ space: this.sidebarCollapsed ? 12 : 0 })', 'Row({ space: 8 })',
    'fontSize(Fs.SUBHEAD).fontWeight(650).lineHeight(Fs.SUBHEAD).letterSpacing(0.4)',
    'height(this.sidebarCollapsed ? 36 : 60)', 'margin({ bottom: this.sidebarCollapsed ? 0 : 16 })',
    'Column({ space: this.sidebarCollapsed ? 12 : 2 })', "this.SidebarSlotProjection('sidebar.panellist.actions'",
    "this.SidebarSlotProjection('sidebar.session.action'", 'this.SidebarNewSession()'
  ]) assert.ok(top.includes(token), token);
  assert.ok(!top.includes("key('desktopSidebarPluginPanelsLauncher')") &&
    !top.includes("this.SidebarShortcut($r('app.media.dsh_settings_trigger')"));
  assert.ok(top.includes("this.SidebarSlotProjection('sidebar.settings', this.sidebarCollapsed, false)"));
  assert.ok(top.indexOf('this.SidebarPanelMenu()') < top.indexOf('this.SidebarSecurityCenter()'));
  const actions = sliceFrom(source, 'private sidebarActions(', 'private sidebarSectionKey(');
  assert.equal((actions.match(/this\.openSettings\(\)/g) ?? []).length, 2);
  const nav = sliceFrom(source, 'private SidebarIconLabel(', 'private SidebarNewSession(');
  assert.ok(nav.includes('Row({ space: 6 })') && nav.includes('lineHeight(DESKTOP_TYPE_TABLE_LINE)') &&
    nav.includes('app.color.desktop_surface_label_primary'));
  const tree = sliceFrom(source, 'private WorkspaceTree()', 'private SidebarSectionRows()');
  const toolbar = tree.indexOf('this.WorkspaceSearchButton()');
  const filter = tree.indexOf("key('desktopWorkspaceArchiveFilter')");
  assert.ok(toolbar > 0 && filter > toolbar && tree.indexOf('this.requestWorkspaceAdd()') > filter);
  assert.ok(tree.includes(".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)"),
    '折叠工作区 toolbar 应收起态右扩几何：width +4vp / height 36 / padding 11,1 / margin top8,right -4 / alignSelf Start');
  assert.ok(tree.includes('hoverPointer: this.hoverPointer, keyboardModality: this.keyboardModality'));
}

export function judge(sources) {
  const problems = [];
  const { workspace } = sources;
  if (!workspace) {
    problems.push('✗ 缺少 DesktopWorkspace.ets');
    return problems;
  }

  try { verifySidebarMetrics(workspace); } catch (e) { problems.push('侧栏尺寸或顺序偏差 ' + e.message); }
  try { verifyTitleAndLeading(workspace); } catch (e) { problems.push('✗ 工作台顶栏、插件位或全屏菜单 ' + e.message); }
  try { verifyMarquee(sources.marquee); } catch (e) { problems.push('✗ 侧栏标题滚动偏离 Marquee.tsx 或 CSS ' + e.message); }
  for (const state of ["this.panel === 'plugins'", "this.sidebarPanelMenuOpen || this.sidebarPanelActive('')"]) {
    if (!workspace.includes(".backgroundColor(" + state + " ? $r('app.color.desktop_surface_hover') :")) {
      problems.push('✗ 侧栏面板激活或菜单展开底色偏离 SidebarRoot.module.css ' + state);
    }
  }
  // ---- 新 SidebarScheduleLauncher：本地激活与各 hover/focus 态整行共用 hover wash，图钉透明底无系统 Auto ----
  const scheduleLauncher = sliceFrom(workspace, 'private SidebarScheduleLauncher() {', 'private sidebarMoreOptions()');
  if (!scheduleLauncher) {
    problems.push('✗ 找不到 SidebarScheduleLauncher 构建器');
  } else {
    const fillStart = scheduleLauncher.indexOf('.backgroundColor(');
    const fillEnd = scheduleLauncher.indexOf('Color.Transparent)', fillStart);
    const scheduleRowFill = fillStart >= 0 && fillEnd > fillStart
      ? scheduleLauncher.slice(fillStart, fillEnd + 'Color.Transparent)'.length) : '';
    if (!scheduleRowFill) {
      problems.push('✗ 找不到 SidebarScheduleLauncher 整行底色');
    } else {
      const fillExpr = scheduleRowFill.slice('.backgroundColor('.length, scheduleRowFill.indexOf('?')).trim();
      const fillArms = fillExpr.split('||').map((arm) => arm.trim());
      if (fillArms.length !== 6) {
        problems.push(`✗ SidebarScheduleLauncher 整行底色条件应为 6 项且无额外条件，实际 ${fillArms.length} 项`);
      }
      for (const [arm, label] of [
        ["this.panel === 'schedule'", '日程本地入口激活'],
        ['this.scheduleLauncherHover', '入口悬停'],
        ['this.scheduleLauncherFocus', '入口焦点'],
        ['this.schedulePinFocus', '图钉焦点'],
        ["this.hoveredChromeButton === 'navSchedule'", '入口按钮悬停'],
        ["this.hoveredChromeButton === 'navSchedulePin'", '图钉悬停'],
      ]) {
        if (!fillArms.includes(arm)) {
          problems.push(`✗ SidebarScheduleLauncher 整行底色丢失${label}条件（应保证 desktop_surface_hover）`);
        }
      }
      if (!scheduleRowFill.includes("? $r('app.color.desktop_surface_hover') : Color.Transparent)")) {
        problems.push('✗ SidebarScheduleLauncher 整行底色应为 desktop_surface_hover / Color.Transparent');
      }
    }
    const pinButton = "}.key('desktopSidebarScheduleUnpin').width(28).height(28).padding(0).borderRadius(8)\n" +
      "          .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)";
    if (!scheduleLauncher.includes(pinButton)) {
      problems.push('✗ 图钉按钮应使用透明底与 HoverEffect.None');
    }
    if (!/\.colorFilter\(this\.hoveredChromeButton === 'navSchedulePin' \? \$r\('app\.color\.desktop_surface_label_primary'\) :\s*\$r\('app\.color\.desktop_surface_label_caption'\)\)/.test(scheduleLauncher)) {
      problems.push('✗ 图钉应随 navSchedulePin 悬停在 primary / caption 间变色');
    }
    if (scheduleLauncher.includes('HoverEffect.Auto')) {
      problems.push('✗ SidebarScheduleLauncher 仍残留系统 HoverEffect.Auto');
    }
  }
  if (!workspace.includes("tone: archived ? $r('app.color.desktop_surface_label_caption') : $r('app.color.desktop_surface_label_primary')")) {
    problems.push('✗ 会话标题归档色偏离 Rows.module.css');
  }

  // ---- 令牌值与 base/dark 对称 ----
  const baseColor = colorMap(sources.baseColor, problems, FILES.baseColor);
  const darkColor = colorMap(sources.darkColor, problems, FILES.darkColor);
  const baseSurface = colorMap(sources.baseSurface, problems, FILES.baseSurface);
  const darkSurface = colorMap(sources.darkSurface, problems, FILES.darkSurface);
  const tiers = [
    ['base', new Map([...baseColor, ...baseSurface]), [baseColor, baseSurface]],
    ['dark', new Map([...darkColor, ...darkSurface]), [darkColor, darkSurface]],
  ];
  for (const [tier, merged, files] of tiers) {
    for (const [name, baseValue, darkValue, source] of COLOR_EXPECTED) {
      const want = tier === 'base' ? baseValue : darkValue;
      const definitions = files.filter((file) => file.has(name)).length;
      if (definitions > 1) {
        problems.push(`✗ ${tier} ${name} 在多份资源文件中重复定义（须唯一）`);
      }
      const actual = merged.get(name);
      if (actual !== want) {
        problems.push(`✗ ${tier} ${name} 期望 ${want}，实际 ${actual ?? '缺失'}（${source}）`);
      }
    }
  }

  // ---- 工作区行 hover：interactive-bg-hover（desktop_surface_hover），不再用选中实底 ----
  const workspaceRow = sliceFrom(workspace, 'private WorkspaceRow(group: DesktopWorkspaceGroup, depth: number) {',
    '\n  private canDragSession(');
  if (!workspaceRow) {
    problems.push('✗ 找不到 WorkspaceRow 构建器');
  } else {
    if (!workspaceRow.includes('.backgroundColor(this.workspaceRowFilled(group.id) ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)')) {
      problems.push('✗ 工作区行 hover 底色不是 desktop_surface_hover（WebUI Rows.module.css:18-22,354-359 interactive-bg-hover）');
    }
    if (workspaceRow.includes('workspaceRowFilled(group.id) ? $r(\'app.color.workspace_selection\')')) {
      problems.push('✗ 工作区行仍用不透明 workspace_selection 作悬停/行填充');
    }

    // ---- 文件夹激活图标：state-business-primary（Rows.module.css:151-153 .folderActive） ----
    if (!/this\.workspaceContainsCurrent\(group\.id\)\)\s*\{[\s\S]*?\.colorFilter\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(workspaceRow)) {
      problems.push('✗ 当前工作区文件夹图标未取 desktop_state_business_primary（Rows.module.css:151-153）');
    }
    if (workspaceRow.includes("sys.color.brand")) {
      problems.push('✗ WorkspaceRow 内仍有 sys.color.brand（工作区文件夹激活色应为 business 令牌）');
    }
    if (!/else\s*\{[\s\S]*?\.colorFilter\(\$r\('app\.color\.desktop_workspace_glyph'\)\)/.test(workspaceRow)) {
      problems.push('✗ 非激活工作区文件夹图标未保留 desktop_workspace_glyph');
    }
  }

  // ---- 键盘焦点/按下/菜单态仍共用同一 wash 臂（不丢焦点区分） ----
  const filled = sliceFrom(workspace, 'private workspaceRowFilled(id: string): boolean {', '\n  }');
  if (!filled) {
    problems.push('✗ 找不到 workspaceRowFilled');
  } else {
    for (const [token, label] of [
      ['this.hoveredWorkspaceRow === id', '悬停'],
      ['this.pressedWorkspaceRow.length > 0 && this.pressedWorkspaceRow === id', '按下'],
      ['this.focusedWorkspaceRow === id', '键盘焦点'],
      ['this.menuWorkspaceRow === id', '菜单打开'],
      ['this.sidebarRowContextMatches(true, id)', '上下文菜单'],
    ]) {
      if (!filled.includes(token)) {
        problems.push(`✗ workspaceRowFilled 丢失工作区行${label}臂`);
      }
    }
  }

  // Rows.module.css .sessionRow.selected / .menuOpen 与 hover 共享半透明底色。
  const sessionFill = '.backgroundColor(this.sessionId === session.id || this.seedRowSelected(session.id) ||\n' +
    '      this.sessionRowHighlighted(session.id) ?\n' +
    "      $r('app.color.desktop_surface_hover') : Color.Transparent)";
  if (!workspace.includes(sessionFill)) {
    problems.push('✗ 会话行选中、展开菜单和悬停未共享 WebUI 半透明底色');
  }

  // ---- 会话未读/失败点：WebUI StateDot.module.css:25-27 error 态取 state-error-primary ----
  const sessionDot = sliceFrom(workspace,
    'private SidebarSessionDot(session: SessionListItem, archived: boolean) {',
    '\n  @Builder\n  private SessionRowQuickAction');
  if (!sessionDot) {
    problems.push('✗ 找不到 SidebarSessionDot 构建器');
  } else {
    if (!/failed === true \?\s*\$r\('app\.color\.desktop_state_error_primary'\)\s*:\s*\$r\('app\.color\.desktop_state_success_primary'\)\)\.key\('desktopSessionUnread-' \+ session\.id\)/.test(sessionDot)) {
      problems.push('✗ 会话行未读点应为失败 desktop_state_error_primary / 完成 desktop_state_success_primary（StateDot.module.css:17-27 / Rows.tsx:346-348）');
    }
    if (sessionDot.includes("$r('sys.color.brand')).key('desktopSessionUnread-'")) {
      problems.push('✗ 会话行未读点仍引用 sys.color.brand（完成态应取 desktop_state_success_primary）');
    }
    if (sessionDot.includes('workspace_status_error')) {
      problems.push('✗ 会话行未读点回退到旧 workspace_status_error');
    }
    if (sessionDot.includes('desktop_state_business_primary')) {
      problems.push('✗ 会话行未读点误取 business 令牌（失败态为 error-primary，完成态为 success-primary）');
    }
  }

  // ---- 11 处 openCustomDialog 宽度：视口左右各 24（Modal.module.css:14） ----
  for (const [builder, expectedWidth, label] of DIALOG_WIDTHS) {
    const at = workspace.indexOf(builder);
    if (at < 0) {
      problems.push(`✗ 找不到对话框 builder：${label}`);
      continue;
    }
    const window = workspace.slice(at, at + 600);
    const match = window.match(/\bwidth:\s*(Math\.max\([^\n]*?\)\))/);
    if (!match) {
      problems.push(`✗ ${label} 找不到宽度表达式`);
    } else if (match[1].trim() !== expectedWidth) {
      problems.push(`✗ ${label} 宽度应为 ${expectedWidth}，实际 ${match[1].trim()}`);
    }
  }
  const dialogOpenCount = (workspace.match(/openCustomDialog\(\{/g) ?? []).length;
  if (dialogOpenCount !== DIALOG_WIDTHS.length) {
    problems.push(`✗ openCustomDialog 数量为 ${dialogOpenCount}，与锁定清单 ${DIALOG_WIDTHS.length} 不一致（新增对话框需同步本门禁）`);
  }
  const customDialogSites = workspace.split('openCustomDialog({').slice(1);
  for (const site of customDialogSites) {
    const match = site.slice(0, 600).match(/\bwidth:\s*(Math\.max\([^\n]*?\)\))/);
    if (match && match[1].includes('workbenchWidth - 32')) {
      problems.push(`✗ 仍有对话框宽度使用 workbenchWidth - 32：${match[1]}`);
    }
  }

  // ---- 额度弹窗圆角：Modal.module.css:41 radius-panel 28（DESKTOP_RADIUS_PANEL），不再用 16 ----
  const quotaAt = workspace.indexOf('this.QuotaDialog(owner, token);');
  if (quotaAt < 0) {
    problems.push('✗ 找不到配额对话框 builder');
  } else {
    const quotaWindow = workspace.slice(quotaAt, quotaAt + 700);
    if (!/cornerRadius:\s*DESKTOP_RADIUS_PANEL/.test(quotaWindow)) {
      problems.push('✗ 配额对话框圆角应为 DESKTOP_RADIUS_PANEL（Modal.module.css:41 radius-panel 28）');
    }
    if (/cornerRadius:\s*(16|20)\b/.test(quotaWindow)) {
      problems.push('✗ 配额对话框仍使用旧圆角 16/20');
    }
  }

  // ---- DesktopShortcutDialog 面板宽度：视口左右各 24（Modal.module.css:14 / Reference.module.css:56） ----
  if (!workspace.includes("panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 48))")) {
    problems.push('✗ DesktopShortcutDialog 面板宽度应为 Math.max(250, Math.min(480, this.workbenchWidth - 48))（Reference.module.css:56 width: min(480px, 100%)，外层左右各 24）');
  }
  if (workspace.includes('panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 32))')) {
    problems.push('✗ DesktopShortcutDialog 面板宽度仍按 -32 计算（应留左右各 24 即 -48）');
  }

  // ---- 既有 sys.color.brand 语义（系统控件/主按钮）只保留原三处，不误迁 business ----
  const brandCount = (workspace.match(/sys\.color\.brand/g) ?? []).length;
  if (brandCount !== BRAND_KEEP.length) {
    problems.push(`✗ DesktopWorkspace.ets 中 sys.color.brand 出现 ${brandCount} 次，期望仅保留 ${BRAND_KEEP.length} 处系统控件/主按钮语义`);
  }
  for (const [snippet, label] of BRAND_KEEP) {
    if (!workspace.includes(snippet)) {
      problems.push(`✗ 既有非 business 语义被改动：${label}（应保留 sys.color.brand）`);
    }
  }
  for (const [snippet, label] of D13_EXPECTED) {
    if (!workspace.includes(snippet)) {
      problems.push(`✗ R14 D13 深色语义令牌缺失或回退：${label}`);
    }
  }
  for (const stale of ["sys.color.ohos_id_color_activated", "sys.color.warning"]) {
    if (workspace.includes(stale)) {
      problems.push(`✗ DesktopWorkspace.ets 残留 ${stale}（R14 D13 应改用语义令牌）`);
    }
  }
  if (!workspace.includes(RUNNING_SPINNER)) {
    problems.push('✗ 会话行运行 LoadingProgress 未取 sys.color.font_tertiary（StateDot ongoing = label-tertiary）');
  }

  return problems;
}

export function loadSources(root = ROOT) {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    out[key] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  }
  return out;
}

function mutate(sources, file, from, to) {
  assert.ok(sources[file].includes(from), `变异锚点不存在：${file} :: ${from}`);
  return { ...sources, [file]: sources[file].replace(from, to) };
}

function setToken(text, name, value) {
  const parsed = JSON.parse(text);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

export function selfTest(sources) {
  const scheduleRowFill = ".backgroundColor(this.panel === 'schedule' || this.scheduleLauncherHover || this.scheduleLauncherFocus ||\n" +
    "          this.schedulePinFocus || this.hoveredChromeButton === 'navSchedule' ||\n" +
    "          this.hoveredChromeButton === 'navSchedulePin' ? $r('app.color.desktop_surface_hover') : Color.Transparent)";
  const pinBase = "}.key('desktopSidebarScheduleUnpin').width(28).height(28).padding(0).borderRadius(8)\n" +
    "          .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)";
  const arms = [
    ['导入窗口误用默认宽度', () => mutate(sources, 'workspace', 'Math.max(1, Math.min(420, this.workbenchWidth - 48))', 'Math.max(1, Math.min(380, this.workbenchWidth - 48))')],
    ['侧栏沿用了 Windows 标题栏', () => mutate(sources, 'workspace',
      'height(this.sidebarCollapsed ? 36 : 60)', 'height(this.sidebarCollapsed ? 36 : 40)')],
    ['侧栏品牌标题回退', () => mutate(sources, 'workspace', '.fontWeight(650).lineHeight(Fs.SUBHEAD)', '.fontWeight(400).lineHeight(Fs.SUBHEAD)')],
    ['首项与新会话间距回退', () => mutate(sources, 'workspace',
      'margin({ bottom: this.sidebarCollapsed ? 0 : 16 })', 'margin({ bottom: 4 })')],
    ['搜索按钮从工具栏移除', () => mutate(sources, 'workspace', '        this.WorkspaceSearchButton()', '')],
    ['折叠工作区 toolbar 右扩回退', () => mutate(sources, 'workspace',
      ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })",
      ".width('100%').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })")],
    ['折叠工作区 toolbar 右边距回退', () => mutate(sources, 'workspace',
      ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })",
      ".width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 3 }).margin({ top: 8 })")],
    ['折叠工作区 toolbar 对齐回退', () => mutate(sources, 'workspace',
      ".margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Start)",
      ".margin({ top: 8, right: -4 })\n      .alignSelf(ItemAlign.Center)")],
    ['平板重复顶栏', () => mutate(sources, 'workspace', 'if (!this.tabletWorkbench) {', 'if (true) {')],
    ['平板窄窗抽屉 opener 丢失', () => mutate(sources, 'workspace', '              this.SidebarDrawerOpener()\n', '')],
    ['窄窗未注册插件仍占位', () => mutate(sources, 'workspace',
      'this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING);', 'true;')],
    ['平板仍保留 PC 右侧三键空间', () => mutate(sources, 'workspace', 'this.tabletWorkbench ? 24 : 184', '184')],
    ['分栏重复窗口菜单', () => mutate(sources, 'workspace', 'this.tabletWorkbench && index === 0 &&', 'this.tabletWorkbench &&')],
    ['平板左上角沿用 PC 圆角', () => mutate(sources, 'workspace', 'topLeft: this.tabletWorkbench ? 0 : 16', 'topLeft: 16')],
    ['全屏时菜单入口消失', () => mutate(sources, 'workspace',
      'if (this.dockWindowMenuVisible(index)) { this.WindowMenuButton() }', '')],
    ['短溢出误滚动', () => mutate(sources, 'marquee', 'distance <= MIN_REVEAL', 'distance < MIN_REVEAL')],
    ['滚动速率偏移', () => mutate(sources, 'marquee', 'number = 0.03;', 'number = 0.036;')],
    ['面板选中误用实底', () => mutate(sources, 'workspace', "this.panel === 'plugins' ? $r('app.color.desktop_surface_hover')", "this.panel === 'plugins' ? $r('app.color.workspace_selection')")],
    ['日程入口本地激活丢失整行 hover', () => mutate(sources, 'workspace', scheduleRowFill,
      ".backgroundColor(this.scheduleLauncherHover || this.scheduleLauncherFocus ||\n" +
      "          this.schedulePinFocus || this.hoveredChromeButton === 'navSchedule' ||\n" +
      "          this.hoveredChromeButton === 'navSchedulePin' ? $r('app.color.desktop_surface_hover') : Color.Transparent)")],
    ['日程入口 hover 丢失整行底色', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace('this.scheduleLauncherHover', 'this.scheduleLauncherHoverX'))],
    ['日程入口焦点丢失整行底色', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace('this.scheduleLauncherFocus', 'this.scheduleLauncherFocusX'))],
    ['日程图钉焦点丢失整行底色', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace('this.schedulePinFocus', 'this.schedulePinFocusX'))],
    ['日程入口按钮悬停丢失整行底色', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace("this.hoveredChromeButton === 'navSchedule'", "this.hoveredChromeButton === 'navScheduleX'"))],
    ['日程图钉悬停丢失整行底色', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace("this.hoveredChromeButton === 'navSchedulePin'", "this.hoveredChromeButton === 'navSchedulePinX'"))],
    ['日程整行 hover 回退选中实底', () => mutate(sources, 'workspace', scheduleRowFill,
      scheduleRowFill.replace('desktop_surface_hover', 'workspace_selection'))],
    ['日程图钉回退非透明底', () => mutate(sources, 'workspace', pinBase,
      pinBase.replace('backgroundColor(Color.Transparent)', "backgroundColor($r('app.color.desktop_surface_hover'))"))],
    ['日程图钉回退系统 HoverEffect.Auto', () => mutate(sources, 'workspace', pinBase,
      pinBase.replace('HoverEffect.None', 'HoverEffect.Auto'))],
    ['日程图钉主色回退系统令牌', () => mutate(sources, 'workspace',
      "this.hoveredChromeButton === 'navSchedulePin' ? $r('app.color.desktop_surface_label_primary') :",
      "this.hoveredChromeButton === 'navSchedulePin' ? $r('sys.color.font_primary') :")],
    ['日程图钉副色回退系统令牌', () => ({
      ...sources,
      workspace: sources.workspace.replace(
        /(\.colorFilter\(this\.hoveredChromeButton === 'navSchedulePin' \? \$r\('app\.color\.desktop_surface_label_primary'\) :\s*)\$r\('app\.color\.desktop_surface_label_caption'\)\)/,
        "$1$r('sys.color.font_secondary'))"),
    })],
    ['日程入口残留系统 HoverEffect.Auto', () => mutate(sources, 'workspace',
      '      }).hoverEffect(HoverEffect.None)\n  }\n\n  private sidebarMoreOptions',
      '      }).hoverEffect(HoverEffect.Auto)\n  }\n\n  private sidebarMoreOptions')],
    ['工作区行 hover 回不透明选中底', () => mutate(sources, 'workspace',
      ".backgroundColor(this.workspaceRowFilled(group.id) ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(this.workspaceRowFilled(group.id) ? $r('app.color.workspace_selection') : Color.Transparent)")],
    ['文件夹激活图标回 sys.color.brand', () => mutate(sources, 'workspace',
      ".colorFilter($r('app.color.desktop_state_business_primary'))",
      ".colorFilter($r('sys.color.brand'))")],
    ['非激活文件夹误改 business', () => mutate(sources, 'workspace',
      ".width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')\n            .colorFilter($r('app.color.desktop_workspace_glyph'))",
      ".width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')\n            .colorFilter($r('app.color.desktop_state_business_primary'))")],
    ['图片预览宽度回 -32', () => mutate(sources, 'workspace',
      'Math.max(220, Math.min(760, this.workbenchWidth - 48))',
      'Math.max(220, Math.min(760, this.workbenchWidth - 32))')],
    ['重命名对话框最大宽被改', () => mutate(sources, 'workspace',
      "builder: (): void => { this.RenameDialog(version); },\n        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(380, this.workbenchWidth - 48))",
      "builder: (): void => { this.RenameDialog(version); },\n        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(400, this.workbenchWidth - 48))")],
    ['反馈对话框最小宽被改', () => mutate(sources, 'workspace',
      'Math.max(230, Math.min(488, this.workbenchWidth - 48))',
      'Math.max(220, Math.min(488, this.workbenchWidth - 48))')],
    ['既有 -48 对话框回退 -32', () => mutate(sources, 'workspace',
      'Math.max(220, Math.min(600, this.workbenchWidth - 48))',
      'Math.max(220, Math.min(600, this.workbenchWidth - 32))')],
    ['Shortcut 面板宽度回退 -32', () => mutate(sources, 'workspace',
      'panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 48))',
      'panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 32))')],
    ['会话行选中回退到实底', () => mutate(sources, 'workspace',
      "this.sessionRowHighlighted(session.id) ?\n      $r('app.color.desktop_surface_hover')",
      "this.sessionRowHighlighted(session.id) ?\n      $r('app.color.workspace_selection')")],
    ['工作区行丢失键盘焦点臂', () => mutate(sources, 'workspace',
      'return this.hoveredWorkspaceRow === id || pressed || this.focusedWorkspaceRow === id ||',
      'return this.hoveredWorkspaceRow === id || pressed ||')],
    ['切草稿动作回退 sys.color.brand', () => mutate(sources, 'workspace',
      "{ text: $r('app.string.desktop_web_switch_draft_proceed'), color: $r('app.color.desktop_state_business_primary') }",
      "{ text: $r('app.string.desktop_web_switch_draft_proceed'), color: $r('sys.color.brand') }")],
    ['工作区拖放指示线回退系统激活色', () => mutate(sources, 'workspace',
      "Divider().width(Math.max(0, cue.band.right - cue.band.left)).strokeWidth(2)\n      .color($r('app.color.desktop_state_business_primary'))",
      "Divider().width(Math.max(0, cue.band.right - cue.band.left)).strokeWidth(2)\n      .color($r('sys.color.ohos_id_color_activated'))")],
    ['会话 pending 点回退 sys.color.warning', () => mutate(sources, 'workspace',
      "Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).key('desktopSessionPending-' + session.id)",
      "Circle().width(7).height(7).fill($r('sys.color.warning')).key('desktopSessionPending-' + session.id)")],
    ['chatError 回退 sys.color.warning', () => mutate(sources, 'workspace',
      "Text(this.chatError).fontSize(13).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(this.chatError).fontSize(13).fontColor($r('sys.color.warning'))")],
    ['会话面板拖放框回退系统激活色', () => mutate(sources, 'workspace',
      "color: this.sessionDropPane === index ? $r('app.color.desktop_state_business_primary') :",
      "color: this.sessionDropPane === index ? $r('sys.color.ohos_id_color_activated') :")],
    ['运行 LoadingProgress 回退 sys.color.brand', () => mutate(sources, 'workspace',
      "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary'))",
      "LoadingProgress().width(13).height(13).color($r('sys.color.brand'))")],
    ['未读失败点回退 workspace_status_error', () => mutate(sources, 'workspace',
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)",
      "$r('app.color.workspace_status_error') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)")],
    ['未读失败点误迁 business', () => mutate(sources, 'workspace',
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)",
      "$r('app.color.desktop_state_business_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)")],
    ['未读完成态回退 sys.color.brand', () => mutate(sources, 'workspace',
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)",
      "$r('app.color.desktop_state_error_primary') : $r('sys.color.brand')).key('desktopSessionUnread-' + session.id)")],
    ['未读完成态误迁 business', () => mutate(sources, 'workspace',
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)",
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_business_primary')).key('desktopSessionUnread-' + session.id)")],
    ['error 亮档令牌偏离 design-platform', () => ({ ...sources,
      baseColor: setToken(sources.baseColor, 'desktop_state_error_primary', '#B33232') })],
    ['error 暗档令牌偏离 design-platform', () => ({ ...sources,
      darkColor: setToken(sources.darkColor, 'desktop_state_error_primary', '#FF9794') })],
    ['success 亮档令牌偏离 design-platform', () => ({ ...sources,
      baseColor: setToken(sources.baseColor, 'desktop_state_success_primary', '#4ED17E') })],
    ['success 暗档令牌偏离 design-platform', () => ({ ...sources,
      darkColor: setToken(sources.darkColor, 'desktop_state_success_primary', '#4ED17E') })],
    ['business 亮档令牌偏离 design-platform', () => ({ ...sources,
      baseColor: setToken(sources.baseColor, 'desktop_state_business_primary', '#0A59F7') })],
    ['business 暗档令牌偏离 design-platform', () => ({ ...sources,
      darkColor: setToken(sources.darkColor, 'desktop_state_business_primary', '#4176E6') })],
    ['hover 亮档令牌偏离 interactive-bg-hover', () => ({ ...sources,
      baseSurface: setToken(sources.baseSurface, 'desktop_surface_hover', '#14ECEEF0') })],
    ['额度弹窗圆角回退 16', () => mutate(sources, 'workspace',
      'width: Math.max(220, Math.min(380, this.workbenchWidth - 48)), cornerRadius: DESKTOP_RADIUS_PANEL,',
      'width: Math.max(220, Math.min(380, this.workbenchWidth - 48)), cornerRadius: 16,')],
  ];
  let bad = 0;
  for (const [name, run] of arms) {
    const problems = judge(run());
    console.log(`  ${problems.length ? '通过' : '失败'}：${name}（${problems.length} 项命中）`);
    if (!problems.length) { bad++; }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await checkSecurityCenter(ROOT, process.argv.includes('--self-test'));
  await checkSidebarSearchRequest(ROOT, process.argv.includes('--self-test'));
  checkSidebarLocalSearch(ROOT, process.argv.includes('--self-test'));
  checkWorkspaceRowCost(ROOT, process.argv.includes('--self-test'));
  checkWorkspaceSearchVisuals(ROOT, process.argv.includes('--self-test'));
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== 工作区侧栏 hover / 文件夹图标 / 对话框窄屏宽度 ==');
  for (const problem of problems) { console.error(problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：工作区行 hover wash、文件夹激活 business 令牌、11 处对话框宽度（含 8 处 -48 修复）、会话未读 success/error 与事件 Shortcut -48 面板宽度均已对齐。');
}