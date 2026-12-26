#!/usr/bin/env node
/**
 * 门禁：右坞 / 工作台 1:1 残差（任务 B / 任务 J 第二轮）。
 *
 * 真源（dsh-core-0.3.0-rc.4+dshm.51）：
 *   · dsh-client-ui-dockkit/src/client/components/dockkit.module.css
 *       :239-250 `.tabStrip`（38 = 10 上内外 + 28 带；左 10 / 右 6；不画底部发丝线）
 *       :290-315 `.stripTabs`（--dsh-dockkit-strip-fade: 24px）
 *       :366-391 `.slot` / `.slot::before`（固定 10×28 槽；仅当相邻两项均非活动时显示居中 0.5×14
 *                `var(--dsw-alias-border-l4)` 发丝线；`.slotHide` 只匹配 `.tabActive`，`.tab:hover` 只改 chip 底色）
 *       :403-420 `.tab`（max-width 170 / min-width 80 内容盒 + 左右 10 padding；secondary 13px；radius-sm 8；
 *                @media (hover:hover) `.tab:hover` 以 0,2,0 覆盖 `.tabActive` 0,1,0 的底色）
 *       :428-437 `.tabTitle`（gap 5px；mask-image：末端 16px 渐隐）；:443-452 激活/悬停加宽到 30/14（关闭钮压在标题末端 14px 上）
 *       :456-476 `.tabClose`（20 × 20 命中靶、radius-sm 8；常态透明且 pointer-events:none，active/hover 显，hover 换 label-primary）
 *       :527-530 `.tabActive`（color label-primary + background markdown-tag）
 *       :535-547 `.tab.tabQuiet`（单窗格唯一不可关闭页签：无激活底、无悬停底、字色 label-primary；
 *                0,2,0 优先级压过 `.tabActive`）
 *       :841-849 `.floatTitle`（浮板标题：无 tabActive/tabQuiet，走 `.tabTitle` 基础 16px 渐隐；但浮板走
 *                玻璃材质 `TabStrip`/`FloatHeader`，原生用不透明底层渐隐会破坏系统材质 ⇒ 保留现状）
 *   · dsh-client-ui-dockkit/src/client/components/TabPanel.tsx
 *       :108-123 `chipToFocus`：水平页签条 Left/Right 环绕、Home/End 跳两端（手动激活，只用焦点移动）；
 *       :285-288 `quiet = !closable && pane.tabs.length === 1`
 *       :289-294 `onKeyDown`：Ctrl/Alt/Meta/Shift 组合不拦截，单页签仍消费导航键，空窗格无 chip 不消费。
 *       :295-303 每个 index>0 的 chip 前插入 `.slot`（相邻页签之间 N-1 个槽）。
 *   · dsh-client-ui-sidebar-right/src/client/stores.ts
 *       :68-72 `canCloseTab`：唯一 GUIDE 且为单窗格唯一停靠页签时不可关闭
 *   · dsh-client-ui-theme/src/styles/design-platform.css
 *       :57-75 静态中性蓝阶；:275 / :430 `--dsw-alias-markdown-tag` = neutral-bluish-75 / 850
 *       = rgb(241,243,245) / rgb(44,44,46)
 *   · dsh-client-ui-dockkit/src/client/engine/constraints.ts
 *       :10 MAX_DOCK_PANES = 4（嵌套 split 树）；:13 MIN_PANE_FRACTION = 0.12 是 engine 通用默认；
 *       :19 FLOAT_MIN_SIZE = 220 × 140
 *      原生为水平两分栏（单 fraction、version 1 偏好、只渲染 panes[0..1]），保持 2 并锁定三处一致性。
 *   · dsh-client-ui-sidebar-right/src/client/shell/SidebarRight.tsx:366-368
 *      右坞嵌入层 `minPaneFraction={0.2}` 且栏数 < 2；stores.ts:518 resize `planResizeSplit(splitId, sizes, 0.2)`
 *      ⇒ 右坞分栏份额 0.2–0.8（总份额 1），不是 engine 的 0.12。
 *   · dshm-native-plugin-surface/lib/client.js:8447-8465 覆盖层只露出 `[data-plugin-config]`，
 *     原版详情头部（PluginManagerPage.tsx DetailTop 的 chevron + 包名）被隐藏 ⇒ 原生补最小壳。
 *
 * 用法：node tools/check-workspace-dock.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  dock: 'entry/src/main/ets/desktop/DesktopRightDock.ets',
  preference: 'entry/src/main/ets/desktop/DesktopRightDockPreference.ets',
  baseline: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkTokens: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  lightColors: 'entry/src/main/resources/base/element/color.json',
  darkColors: 'entry/src/main/resources/dark/element/color.json',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
};

function sliceUntil(text, anchor, stopAnchors) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = text.length;
  for (const stop of stopAnchors) {
    const next = text.indexOf(stop, at + anchor.length);
    if (next >= 0 && next < end) { end = next; }
  }
  return text.slice(at, end);
}

export function judge(sources) {
  const problems = [];
  const { workspace, dock, preference, baseline, darkTokens, lightColors, darkColors, surface } = sources;

  // 1. chip 最大宽 = WebUI 170 内容盒 + 20 padding；最小宽 = 80 内容盒 + 20 padding。
  if (!/const DOCK_TAB_TITLE_MAX_WIDTH: number = 190;/.test(workspace)) {
    problems.push('chip 最大宽不是 190（dockkit `.tab` max-width 170 + padding 20）');
  }
  if (!/const DOCK_TAB_MIN_WIDTH: number = 100;/.test(workspace)) {
    problems.push('chip 最小宽不是 100（dockkit `.tab` min-width 80 内容盒 + padding 20）');
  }
  if (!/const DOCK_TAB_TITLE_GAP: number = 5;/.test(workspace)) {
    problems.push('标题图标间距不是 5（dockkit `.tabTitle` gap: 5px）');
  }
  // 2. 渐隐带宽 = 24。
  if (!/const DOCK_TAB_STRIP_FADE: number = 24;/.test(workspace) ||
    !/\.fadingEdge\(true, \{ fadingEdgeLength: LengthMetrics\.vp\(DOCK_TAB_STRIP_FADE\) \}\)/.test(workspace)) {
    problems.push('页签条渐隐带宽没有取 24（dockkit --dsh-dockkit-strip-fade）');
  }

  const tab = sliceUntil(workspace, 'private DockTab(index: number, tab: DesktopDockTab) {',
    ['\n  @Builder']);
  if (tab.length === 0) {
    problems.push('找不到 DockTab（坞页签）');
  } else {
    if (!/\.fontSize\(desktopSecondaryFontSize\(this\.typography\.textSize\)\)/.test(tab)) {
      problems.push('chip 字号未取 secondary 档（desktopSecondaryFontSize）');
    }
    if (!/\.key\('desktopDockClose-'.*?\)\.width\(DOCK_TAB_CLOSE_WIDTH\)\.height\(DOCK_TAB_CLOSE_WIDTH\)/.test(tab)) {
      problems.push('关闭按钮命中靶不是 20 × 20');
    }
    if (!/\.borderRadius\(8\)\.backgroundColor\(this\.chromeHoverFill\('dockClose-/.test(tab)) {
      problems.push('关闭按钮圆角不是 radius-sm(8)');
    }
    if (!/\.height\(28\)\.borderRadius\(8\)/.test(tab)) {
      problems.push('chip 外框高度不是 28（dockkit `.tab` 28px 带）');
    }
    if (!workspace.includes("import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';")) {
      problems.push('DesktopWorkspace 未导入共享 desktopFocusBox / outlineFocusBox');
    }
    if (!/\.constraintSize\(\{ minWidth: DOCK_TAB_MIN_WIDTH - this\.dockTabActionWidth\(index, tab\), maxWidth: this\.dockTabTitleMaxWidth\(index, tab\) \}\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(tab)) {
      problems.push('Dock 页签 chip 未接 minWidth(100 - 动作预算)/maxWidth 且紧接 focusBox/focusOnTouch(false)');
    }
    if (!/\.hoverEffect\(HoverEffect\.None\)\.borderRadius\(Radius\.S\)/.test(tab)) {
      problems.push('Dock 页签标题 Button 链终端圆角不是 Radius.S');
    }
    if (!/Row\(\{ space: DOCK_TAB_TITLE_GAP \}\)/.test(tab)) {
      problems.push('标题行图标与文字间距未取 tabTitle gap 5');
    }
    if (!/\.backgroundColor\(this\.dockTabQuiet\(index, tab\.id\) \? Color\.Transparent :\s*this\.dockTabHovered\(index, tab\.id\) \? \$r\('app\.color\.desktop_surface_hover'\) :\s*this\.rightDock\.panes\[index\]\?\.active === tab\.id \? \$r\('app\.color\.desktop_dock_tab_active'\) : Color\.Transparent\)/.test(tab)) {
      problems.push('chip 外底未按 quiet / hover wash（覆盖 active hover）/ 激活底顺序绘制');
    }
    if (!/\.colorFilter\(this\.hoveredChromeButton === 'dockClose-' \+ index \+ '-' \+ tab\.id \?\s*\$r\('app\.color\.desktop_surface_label_primary'\) : \$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(tab)) {
      problems.push('关闭按钮 hover 字色未从 label-tertiary 换到 label-primary');
    }
    if (!/\.opacity\(this\.dockTabCloseShown\(index, tab\.id\) \? 1 : 0\)/.test(tab) ||
      !/\.hitTestBehavior\(this\.dockTabCloseShown\(index, tab\.id\) \? HitTestMode\.Default : HitTestMode\.None\)/.test(tab)) {
      problems.push('关闭按钮未按 active/悬停显隐，隐藏时仍可命中');
    }
    if (!/\.borderRadius\(8\)\.backgroundColor\(this\.chromeHoverFill\('dockClose-[\s\S]{0,220}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(tab)) {
      problems.push('Dock 关闭按钮未接 focusBox/focusOnTouch(false)');
    }
    const focusButton = (id) => new RegExp(
      "\\.onFocus\\(\\(\\): void => \\{ this\\.dockTabFocus\\('" + id + "-' \\+ index \\+ '-' \\+ tab\\.id, true\\); \\}\\)\\s*\\n\\s*" +
      "\\.onBlur\\(\\(\\): void => \\{ this\\.dockTabFocus\\('" + id + "-' \\+ index \\+ '-' \\+ tab\\.id, false\\); \\}\\)");
    if (!focusButton('dockTab').test(tab) || !focusButton('dockClose').test(tab) || !focusButton('dockMore').test(tab)) {
      problems.push('页签标题/关闭/更多按钮未按精确元素（index + tabId）追踪 onFocus/onBlur');
    }
    if (/requestFocus\(/.test(tab)) {
      problems.push('DockTab 焦点追踪不应新增 focus 请求');
    }
    const closeSlot = sliceUntil(tab, 'if (this.dockTabMayClose(index, tab)) {',
      ["\n      }\n      if (this.rightDock.panes[index]?.active === tab.id)"]);
    const closeHit = sliceUntil(tab, 'if (!this.dockTabCloseShown(index, tab.id)) {', ['\n          }']);
    if (closeSlot.length === 0 ||
      !/Stack\(\{ alignContent: Alignment\.Center \}\) \{[\s\S]*?\}\.width\(DOCK_TAB_CLOSE_WIDTH\)\.height\(DOCK_TAB_CLOSE_WIDTH\)/.test(closeSlot)) {
      problems.push('关闭槽 Stack 未与关闭钮等宽（隐藏兜底/真实关闭钮必须同尺寸）');
    }
    if (closeHit.length === 0 ||
      !/Row\(\)\s*\.key\('desktopDockCloseHit-' \+ index \+ '-' \+ tab\.id\)\s*\.width\(DOCK_TAB_CLOSE_WIDTH\)\.height\(DOCK_TAB_CLOSE_WIDTH\)\s*\.backgroundColor\(Color\.Transparent\)\s*\.accessibilityLevel\('no'\)\.focusable\(false\)\s*\.onClick\(\(\): void => \{ this\.selectDockTab\(index, tab\.id\); \}\)/.test(closeHit)) {
      problems.push('隐藏关闭钮的透明兜底命中未只 selectDockTab（不得关闭页签）');
    }
    if (!/\.onHover\(\(hovered: boolean\): void => \{ this\.dockTabRowHover\(index, tab\.id, hovered\); \}\)/.test(tab)) {
      problems.push('DockTab 外 Row 未挂 dockTabRowHover 维持悬停态');
    }
  }

  const actionWidth = sliceUntil(workspace, 'private dockTabActionWidth(index: number, tab: DesktopDockTab): number {', ['\n  }']);
  if (!actionWidth ||
    !/let extras: number = DOCK_TAB_START_BORDER;/.test(actionWidth) ||
    !/if \(this\.dockTabMayClose\(index, tab\)\) \{ extras \+= DOCK_TAB_CLOSE_WIDTH \+ DOCK_TAB_ACTION_GAP; \}/.test(actionWidth) ||
    !/if \(this\.rightDock\.panes\[index\]\?\.active === tab\.id\) \{ extras \+= DOCK_TAB_MORE_WIDTH \+ DOCK_TAB_ACTION_GAP; \}/.test(actionWidth)) {
    problems.push('dockTabActionWidth 未按关闭/更多动作靶与间距累计动作预算');
  }
  const titleMaxWidth = sliceUntil(workspace, 'private dockTabTitleMaxWidth(index: number, tab: DesktopDockTab): number {', ['\n  }']);
  if (!titleMaxWidth ||
    !/const extras: number = this\.dockTabActionWidth\(index, tab\);/.test(titleMaxWidth) ||
    !/const cap: number = DOCK_TAB_TITLE_MAX_WIDTH - extras;/.test(titleMaxWidth) ||
    !/return available >= DOCK_TAB_TITLE_HEIGHT \?\s*\n\s*Math\.max\(DOCK_TAB_MIN_WIDTH - extras, Math\.min\(cap, available\)\) : cap;/.test(titleMaxWidth)) {
    problems.push('dockTabTitleMaxWidth 未按 cap = 190 - extras 与 min = 100 - extras 计算标题宽');
  }

  if (!/@State private focusedDockTabButton: string = '';/.test(workspace)) {
    problems.push('缺少 focusedDockTabButton 状态，无法按页签内部焦点显示关闭钮');
  }
  const focusHelper = sliceUntil(workspace, 'private dockTabFocus(id: string, focused: boolean): void {', ['\n  }']);
  if (!focusHelper ||
    !/if \(focused\) \{ this\.focusedDockTabButton = id; return; \}/.test(focusHelper) ||
    !/if \(this\.focusedDockTabButton === id\) \{ this\.focusedDockTabButton = ''; \}/.test(focusHelper)) {
    problems.push('dockTabFocus 未按精确元素记录焦点，或 onBlur 会清掉其它元素');
  }
  const focusedHelper = sliceUntil(workspace, 'private dockTabFocused(index: number, tabId: string): boolean {', ['\n  /**']);
  if (!focusedHelper ||
    !/const focused = this\.focusedDockTabButton;/.test(focusedHelper) ||
    !/focused === 'dockTab-' \+ index \+ '-' \+ tabId/.test(focusedHelper) ||
    !/focused === 'dockClose-' \+ index \+ '-' \+ tabId/.test(focusedHelper) ||
    !/focused === 'dockMore-' \+ index \+ '-' \+ tabId/.test(focusedHelper) ||
    (focusedHelper.match(/index \+ '-' \+ tabId/g) || []).length !== 3) {
    problems.push('dockTabFocused 未把焦点严格限定在 dockTab/dockClose/dockMore + index + tabId');
  }

  // 关闭后焦点续接（WebUI close-focus.ts `closeWithPaneFocus`）：只在实际 removeDockTab 后调度，
  // 下一帧握手 page/session/host/layout、未转移焦点与同 pane.id active/空 pane 合并回退。
  if (!/private dockTabFocusContinuation: number = 0;/.test(workspace)) {
    problems.push('缺少关闭后焦点续接令牌，无法作废晚到的 after-layout 回调');
  }
  const removeFocus = sliceUntil(workspace, 'private removeDockTab(index: number, id: string): void {', ['\n  }']);
  if (removeFocus.length === 0 ||
    !/const closing = pane\?\.tabs\.find\(\(tab: DesktopDockTab\): boolean => tab\.id === id\);/.test(removeFocus) ||
    !/const closedFocus = this\.focusedDockTabButton;/.test(removeFocus) ||
    !/const continueFocus = pane !== undefined && closing !== undefined && this\.dockTabFocused\(index, id\);/.test(removeFocus) ||
    !/const next = index < 0 \? desktopDockCloseFloat\(layout, id\) : desktopDockCloseTab\(layout, index, id\);/.test(removeFocus) ||
    !/this\.setDock\(next\);\s*const committed = this\.rightDock;\s*if \(continueFocus && pane !== undefined && next !== layout\) \{\s*this\.scheduleDockTabFocusContinuation\(committed, pane\.id, id, closedFocus, owner, host, session\);/.test(removeFocus)) {
    problems.push('removeDockTab 未先记录被移除页签 chrome 焦点、只在实际移除后调度续接（关闭被拒/未变布局不调度）');
  }
  const closeOnly = sliceUntil(workspace, 'private closeDockTab(index: number, id: string): void {', ['\n  }']);
  if (closeOnly.length === 0 || /scheduleDockTabFocusContinuation/.test(closeOnly) ||
    !/if \(terminalId\) \{ this\.closeDockTerminal\(this\.sessionId, id, terminalId\); \}\s*else \{ this\.removeDockTab\(index, id\); \}/.test(closeOnly)) {
    problems.push('closeDockTab 不应直接调度焦点续接（异步终端关闭须在实际 removeDockTab 成功后判定）');
  }
  const continuation = sliceUntil(workspace,
    'private scheduleDockTabFocusContinuation(layout: DesktopDockLayout, paneId: number, removedId: string,', ['\n  /**']);
  if (continuation.length === 0 ||
    !/this\.getUIContext\(\)\.postFrameCallback\(new StartupFrameCallback\(\(\): void => \{/.test(continuation) ||
    !/this\.getUIContext\(\)\.getFocusController\(\)\.requestFocus\(key\);/.test(continuation) ||
    !/if \(token !== this\.dockTabFocusContinuation \|\| !this\.pageActive \|\| !this\.pageVisible \|\|\s*this\.panel !== 'session' \|\| this\.settingsOpen \|\| this\.switching \|\| !this\.readingFocused\) \{ return; \}/.test(continuation) ||
    !/if \(this\.data !== owner \|\| this\.data\?\.actions !== host \|\| this\.sessionId !== session\) \{ return; \}/.test(continuation) ||
    !/if \(this\.rightDock !== layout \|\| !this\.rightDock\.expanded \|\| this\.rightDock\.focusedFloat\.length > 0\) \{ return; \}/.test(continuation) ||
    !/if \(this\.focusedDockTabButton\.length > 0 && this\.focusedDockTabButton !== closedFocus\) \{ return; \}/.test(continuation) ||
    !/this\.focusedSessionRow\.length > 0 \|\| this\.focusedWorkspaceRow\.length > 0/.test(continuation) ||
    !/this\.scheduleLauncherFocus \|\| this\.schedulePinFocus \|\| this\.sidebarRowContext !== undefined/.test(continuation) ||
    !/this\.searchOpen \|\| this\.renameOpen \|\| this\.logDialog >= 0/.test(continuation) ||
    !/const samePaneIndex: number = layout\.panes\.findIndex\(\(pane: DesktopDockPane\): boolean => pane\.id === paneId\);/.test(continuation) ||
    !/const targetIndex: number = samePaneIndex >= 0 \? samePaneIndex : layout\.focus;/.test(continuation) ||
    !/if \(samePaneIndex >= 0 && pane\.id !== paneId\) \{ return; \}/.test(continuation) ||
    !/if \(samePaneIndex < 0 && pane\.id === paneId\) \{ return; \}/.test(continuation) ||
    !/pane\.active !== target/.test(continuation) ||
    !/pane\.tabs\.some\(\(tab: DesktopDockTab\): boolean => tab\.id === target\)/.test(continuation)) {
    problems.push('关闭后焦点续接未按 WebUI closeWithPaneFocus 在 after-layout 握手后才 requestFocus（同 pane.id active / 空 pane 合并回退 / 焦点已转移保护）');
  }
  if (!/this\.focusedDockTabButton = '';\s*this\.dockTabFocusContinuation\+\+;/.test(workspace)) {
    problems.push('会话切换未作废关闭后焦点续接令牌');
  }
  const closeShown = sliceUntil(workspace, 'private dockTabCloseShown(index: number, tabId: string): boolean {', ['\n  }']);
  if (!closeShown ||
    !/return this\.dockTabHovered\(index, tabId\) \|\| this\.dockTabFocused\(index, tabId\) \|\|\s*this\.rightDock\.panes\[index\]\?\.active === tabId;/.test(closeShown)) {
    problems.push('dockTabCloseShown 未合并页签内部焦点（hover / focus-within / active）');
  }
  const rowHover = sliceUntil(workspace, 'private dockTabRowHover(index: number, tabId: string, hovered: boolean): void {', ['\n  }']);
  if (!rowHover ||
    !/if \(!this\.hoverPointer\) \{ return; \}/.test(rowHover) ||
    !/const id: string = 'dockTab-' \+ index \+ '-' \+ tabId;/.test(rowHover) ||
    !/if \(hovered\) \{\s*if \(this\.hoveredDockTabRow !== id\) \{ this\.hoveredDockTabRow = id; \}\s*return;\s*\}/.test(rowHover) ||
    !/if \(this\.hoveredDockTabRow === id\) \{ this\.hoveredDockTabRow = ''; \}/.test(rowHover)) {
    problems.push('dockTabRowHover 未按同一 id 记录/清理行悬停（防止关闭钮显隐自动抖动）');
  }
  const sessionChanged = sliceUntil(workspace, 'private onPluginShellSessionChanged(): void {', ['\n  }']);
  if (!sessionChanged ||
    !/this\.focusedDockTabButton = '';/.test(sessionChanged) ||
    !/this\.hoveredDockTabRow = '';/.test(sessionChanged) ||
    !/const hoveredDockButton: string = this\.hoveredChromeButton;/.test(sessionChanged) ||
    !/hoveredDockButton\.startsWith\('dockTab-'\) \|\| hoveredDockButton\.startsWith\('dockClose-'\) \|\|\s*hoveredDockButton\.startsWith\('dockMore-'\)/.test(sessionChanged) ||
    !/this\.hoveredChromeButton = '';/.test(sessionChanged)) {
    problems.push('会话切换未清空 focusedDockTabButton / hoveredDockTabRow / 所属 dockChrome 悬停');
  }

  // 3. 页签条：左 10 / 右 6 / 上 10，且不画底部发丝线。
  if (!/\.width\('100%'\)\.height\(38\)\.padding\(\{ left: 10, right: 6, top: 10 \}\)/.test(workspace)) {
    problems.push('页签条内距不是 10/6/10（dockkit `.tabStrip` padding: 10px 6px 0 10px）');
  }
  const strip = sliceUntil(workspace, "}.width('100%').height(38).padding({ left: 10, right: 6, top: 10 })",
    ['\n      Stack() {']);
  if (strip.length > 0 && /\.border\(/.test(strip)) {
    problems.push('页签条仍画边框（dockkit 明示 strip 不画线，由 body 自己画）');
  }

  // 4. PLUGIN 页签标题优先 TabRecord.title。
  const title = sliceUntil(workspace, 'private dockTabTitle(tab: DesktopDockTab): ResourceStr {',
    ['\n  private dockTabTitleMaxWidth']);
  if (title.length === 0) {
    problems.push('找不到 dockTabTitle');
  } else if (!/if \(tab\.kind === DesktopDockKind\.PLUGIN\) \{[\s\S]*?return tab\.title\.length > 0 \? tab\.title : \$r\('app\.string\.desktop_native_plugin_dock_title'\);/.test(title)) {
    problems.push('PLUGIN 页签标题没有先取已打开页签标题、再回退定义标题');
  }

  // 5. 分栏份额 0.2–0.8（SidebarRight.tsx:368 minPaneFraction={0.2}；stores.ts:518 resize 夹 0.2）：
  //    divide/split/resize/decode 统一走 desktopDockSplitFraction。
  if (!/export const DESKTOP_DOCK_MIN_PANE_FRACTION: number = 0\.2;/.test(dock) ||
    !/export const DESKTOP_DOCK_MAX_PANE_FRACTION: number = 1 - DESKTOP_DOCK_MIN_PANE_FRACTION;/.test(dock)) {
    problems.push('分栏份额常量不是下限 0.2 / 镜像上限 1 - 下限（SidebarRight.tsx:368 minPaneFraction={0.2}）');
  }
  const splitFraction = sliceUntil(dock, 'export function desktopDockSplitFraction(fraction: number): number {', ['\n}']);
  if (splitFraction.length === 0 ||
    !/Number\.isFinite\(fraction\)/.test(splitFraction) ||
    !/Math\.min\(DESKTOP_DOCK_MAX_PANE_FRACTION, Math\.max\(DESKTOP_DOCK_MIN_PANE_FRACTION, fraction\)\)/.test(splitFraction) ||
    !/: 0\.5;/.test(splitFraction)) {
    problems.push('desktopDockSplitFraction 未用共享常量夹取 0.2–0.8 或兜底 0.5 被改');
  }
  if (/Math\.(?:min|max)\(0\.(?:88|12)/.test(dock)) {
    problems.push('DesktopRightDock 仍残留 0.12–0.88 硬编码夹取（右坞嵌入层为 0.2）');
  }
  const dockResize = sliceUntil(dock,
    'export function desktopDockResize(layout: DesktopDockLayout, width: number, fraction: number): DesktopDockLayout {', ['\n}']);
  if (dockResize.length === 0 || !/fraction: desktopDockSplitFraction\(fraction\) \};/.test(dockResize)) {
    problems.push('desktopDockResize 未经过 desktopDockSplitFraction 夹取（resize 口径须与拖拽一致）');
  }
  if (!/layout\.fraction = rows\.length === 2 \? desktopDockSplitFraction\(getNumber\(state, 'fraction'\) \?\? 0\.5\) : 0\.5;/.test(preference)) {
    problems.push('右坞偏好解码未经过 desktopDockSplitFraction 夹取（decode 口径须与拖拽一致）');
  }
  // 6. 浮板最小尺寸 220 × 140（dockkit FLOAT_MIN_SIZE）。
  if (!/Math\.min\(220, maxWidth\)/.test(dock) || !/Math\.min\(140, maxHeight\)/.test(dock)) {
    problems.push('浮板最小尺寸不是 220 × 140（dockkit FLOAT_MIN_SIZE）');
  }

  // 7. plugin-config 覆盖层最小壳：标出包名（原版头部被隐）。
  if (!/this\.pluginConfigMode\(\) && this\.pluginConfigBundle\.trim\(\)\.length > 0/.test(surface) ||
    !/Text\(this\.pluginConfigBundle\.trim\(\)\)\.key\('desktopPluginStockConfigBundle'\)/.test(surface)) {
    problems.push('plugin-config 覆盖层缺少包名壳（原版详情面包屑被隐）');
  }

  // 8. 激活 chip 底色 = WebUI `--dsw-alias-markdown-tag`（neutral-bluish-75 / 850）。
  const tokenValue = (text, name) => {
    try {
      const parsed = JSON.parse(text);
      const row = (parsed.color ?? []).find((entry) => entry.name === name);
      return row?.value?.toUpperCase() ?? '';
    } catch {
      return '';
    }
  };
  if (tokenValue(baseline, 'desktop_dock_tab_active') !== '#F1F3F5') {
    problems.push('desktop_dock_tab_active 亮档不是 #F1F3F5（WebUI markdown-tag = neutral-bluish-75 rgb(241,243,245)）');
  }
  if (tokenValue(darkTokens, 'desktop_dock_tab_active') !== '#2C2C2E') {
    problems.push('desktop_dock_tab_active 暗档不是 #2C2C2E（WebUI markdown-tag = neutral-bluish-850 rgb(44,44,46)）');
  }

  // 9. 标题 16px 末端渐隐（dockkit `.tabTitle` mask-image）与激活字色（`.tabActive` label-primary）。
  if (!/const DOCK_TAB_TITLE_FADE: number = 16;/.test(workspace)) {
    problems.push('标题渐隐宽不是 16（dockkit `.tabTitle` mask-image calc(100% - 16px)）');
  }
  if (!/\.overlay\(this\.DockTabTitleFade\(index, tab\.id\), \{ align: Alignment\.End \}\)/.test(tab)) {
    problems.push('chip 标题行没有挂末端渐隐覆盖层');
  }
  const fade = sliceUntil(workspace, 'private DockTabTitleFade(index: number, tabId: string) {', ['\n  @Builder']);
  if (fade.length === 0) {
    problems.push('找不到 DockTabTitleFade');
  } else {
    if (!/linearGradient\(\{ direction: GradientDirection\.Right, colors: \[\s*\[Color\.Transparent, 0\], \[this\.dockTabFadeFill\(index, tabId\), 1\]/.test(fade)) {
      problems.push('标题渐隐覆盖层不是左透明 → 右 chip 底色的 16px 渐变');
    }
    if (!/this\.dockTabHovered\(index, tabId\)/.test(fade) ||
      !/\[Color\.Transparent, 0\], \[\$r\('app\.color\.desktop_surface_hover'\), 1\]/.test(fade)) {
      problems.push('悬停 chip 的标题渐隐层没有补上桌面 hover wash');
    }
    if (!/\.width\(DOCK_TAB_TITLE_FADE\)\.height\('100%'\)\.hitTestBehavior\(HitTestMode\.None\)\.accessibilityLevel\('no'\)/.test(fade)) {
      problems.push('标题渐隐覆盖层宽度不是 16 或会拦截命中/进入无障碍树');
    }
  }
  const fadeFill = sliceUntil(workspace, 'private dockTabFadeFill(index: number, tabId: string): ResourceColor {',
    ['\n  /**']);
  if (!/if \(this\.rightDock\.panes\[index\]\?\.active === tabId && !this\.dockTabHovered\(index, tabId\)\) \{\s*return \$r\('app\.color\.desktop_dock_tab_active'\);\s*\}/.test(fadeFill) ||
    !/if \(this\.dockDropCue === 'pane-' \+ index\) \{ return \$r\('app\.color\.workspace_selection'\); \}/.test(fadeFill) ||
    !/return \$r\('app\.color\.start_window_background'\);/.test(fadeFill)) {
    problems.push('标题渐隐层底色没有跟随 chip 实际底色（markdown-tag / hover wash / 拖拽提示 / 坞底）');
  }
  const tabInk = sliceUntil(workspace, 'private dockTabInkColor(index: number, tabId: string): ResourceColor {', ['\n  }']);
  if (!/\.fontColor\(this\.dockTabInkColor\(index, tab\.id\)\)/.test(tab) || tabInk.length === 0 ||
    !/return this\.rightDock\.panes\[index\]\?\.active === tabId \|\| this\.dockTabQuiet\(index, tabId\) \?\s*\$r\('app\.color\.desktop_surface_label_primary'\) : \$r\('app\.color\.desktop_surface_label_secondary'\);/.test(tabInk)) {
    problems.push('chip 字色没有随激活态/quiet 切到 label-primary（dockkit `.tabActive`/`.tab.tabQuiet`）');
  }

  // 11. quiet 页签（TabPanel.tsx:285-288 `!closable && pane.tabs.length === 1`，原生即单窗格唯一 GUIDE）：
  //     dockkit.module.css:535-547 `.tab.tabQuiet` 无激活底、无悬停底、字色恒 label-primary。
  if (!/private dockTabMayClose\(index: number, tab: DesktopDockTab\): boolean \{\s*return tab\.kind !== DesktopDockKind\.GUIDE \|\| index < 0 \|\| this\.rightDock\.panes\.length > 1 \|\|\s*\(this\.rightDock\.panes\[index\]\?\.tabs\.length \?\? 0\) > 1;/.test(workspace)) {
    problems.push('dockTabMayClose 判定被改动（quiet 依赖 WebUI canCloseTab：唯一 GUIDE 且单窗格唯一页签不可关闭）');
  }
  const quiet = sliceUntil(workspace, 'private dockTabQuiet(index: number, tabId: string): boolean {',
    ['\n  private ', '\n  @Builder']);
  if (quiet.length === 0 || !/if \(pane === undefined \|\| pane\.tabs\.length !== 1\) \{ return false; \}/.test(quiet) ||
    !/return tab\.id === tabId && !this\.dockTabMayClose\(index, tab\);/.test(quiet)) {
    problems.push('dockTabQuiet 未按 TabPanel.tsx:286-288 以“单页签 + 不可关闭”判定 quiet');
  }
  if (!/\.backgroundColor\(this\.dockTabQuiet\(index, tab\.id\) \? Color\.Transparent :\s*this\.dockTabHovered\(index, tab\.id\) \? \$r\('app\.color\.desktop_surface_hover'\) :\s*this\.rightDock\.panes\[index\]\?\.active === tab\.id \? \$r\('app\.color\.desktop_dock_tab_active'\) : Color\.Transparent\)/.test(tab)) {
    problems.push('quiet 页签未抑制激活/悬停底色（dockkit.module.css:535-547 quiet 无底色）');
  }
  if (fadeFill.indexOf('if (this.dockTabQuiet(index, tabId)) {') < 0 ||
    !/if \(this\.dockTabQuiet\(index, tabId\)\) \{\s*return this\.dockDropCue === 'pane-' \+ index \?\s*\$r\('app\.color\.workspace_selection'\) :\s*\$r\('app\.color\.start_window_background'\);\s*\}/.test(fadeFill)) {
    problems.push('quiet 页签标题渐隐底色没有落在坞底/拖拽提示（无激活底）');
  }
  if (fadeFill.indexOf('if (this.dockTabQuiet(index, tabId)) {') >= 0 &&
    fadeFill.indexOf('if (this.dockTabQuiet(index, tabId)) {') >
    fadeFill.indexOf("if (this.rightDock.panes[index]?.active === tabId && !this.dockTabHovered(index, tabId)) {")) {
    problems.push('quiet 页签渐隐底色分支必须排在激活底分支之前');
  }
  if (!/if \(!this\.dockTabQuiet\(index, tabId\) && this\.dockTabHovered\(index, tabId\)\)/.test(fade)) {
    problems.push('quiet 页签标题渐隐层仍叠悬停 wash（dockkit.module.css:541-547 quiet hover 无底色）');
  }

  // 12. 浮板标题：WebUI `.floatTitle`（FloatLayer.tsx:326 + dockkit.module.css:841-849）仍走 `.tabTitle` 基础 16px 渐隐，
  //     但原生浮板头部承载 `controlMaterial()` 玻璃材质，`DockTabTitleFade` 的不透明底色覆盖层会压住玻璃 ⇒ 保留现状。
  const floatPane = sliceUntil(workspace, 'private FloatingDockPane(panel: DesktopDockFloat) {', ['\n  @Builder']);
  if (floatPane.length === 0) {
    problems.push('找不到 FloatingDockPane（浮板外壳）');
  } else {
    if (!/\.systemMaterial\(controlMaterial\(\)\)/.test(floatPane)) {
      problems.push('浮板头部不再使用 controlMaterial() 玻璃材质（沉浸光感不得删除）');
    }
    if (/DockTabTitleFade/.test(floatPane)) {
      problems.push('浮板标题叠加了不透明 DockTabTitleFade 覆盖层（会压住 controlMaterial 玻璃材质）');
    }
  }

  // 12b. 右坞页签菜单外框对齐 WebUI MenuOverlay 默认 Menu（--dsw-radius-lg = 16vp），
  //      经 desktopMenuOptions 可选 radius（默认仍为 DESKTOP_MENU_RADIUS = 12，不改其它菜单）。
  const dockTabOptions = sliceUntil(workspace, 'private dockTabContextOptions(pane: number, tab: string): MenuOptions {', ['\n  }']);
  if (dockTabOptions.length === 0 ||
    !/const options = desktopMenuOptions\(Placement\.BottomLeft, DESKTOP_RADIUS_LG\);/.test(dockTabOptions) ||
    !/options\.offset = menu\.offset;/.test(dockTabOptions) ||
    !/options\.onDisappear = \(\): void => \{/.test(dockTabOptions)) {
    problems.push('dockTabContextOptions 未以 DESKTOP_RADIUS_LG 取菜单外框（或丢失 offset/onDisappear 行为）');
  }
  if (!workspace.includes('.bindMenu(this.dockTabMenu(index, tab), desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG))')) {
    problems.push('DockTab 更多钮 bindMenu(DockTabMenu) 未以 DESKTOP_RADIUS_LG 取菜单外框');
  }
  // 现行右坞页签菜单为共享 DesktopMenuRow 的 @Builder（沿用 dockTabMenu 名字）：固定 builder 主体、
  // 关闭项 page.close 标识与快捷尾标取值，防止回退系统 MenuElement[] 数组或丢共享行。
  const dockTabMenu = sliceUntil(workspace,
    '@Builder\n  private dockTabMenu(index: number, tab: DesktopDockTab) {', ['\n  /**', '\n  private ']);
  if (dockTabMenu.length === 0 || !/Menu\(\) \{/.test(dockTabMenu) ||
    !/DesktopMenuRow\(\{/.test(dockTabMenu) || !/this\.dockTabMenuRows\(index, tab\)/.test(dockTabMenu) ||
    /MenuElement\[\]/.test(dockTabMenu)) {
    problems.push('dockTabMenu 不再是共享 DesktopMenuRow 的 @Builder Menu（回退系统数组或丢共享行）');
  } else if (!/shortcutLabel: this\.dockTabMenuShortcutLabel\(row\.item\)/.test(dockTabMenu)) {
    problems.push('dockTabMenu 共享行未把快捷尾标传给 DesktopMenuRow shortcutLabel');
  }
  // 关闭项复用 page.close 快捷标识；尾标只读当前活跃绑定且跳过禁用/已占用。
  const dockTabMenuItems = sliceUntil(workspace,
    'private dockTabMenuItems(index: number, tab: DesktopDockTab): DesktopMenuEntry[] {', ['\n  }']);
  if (dockTabMenuItems.length === 0 ||
    !/value: \$r\('app\.string\.desktop_dock_close_tab'\)[\s\S]{0,160}?enabled: close, shortcutId: DesktopShortcut\.CLOSE_DOCK_TAB,/.test(dockTabMenuItems)) {
    problems.push('dockTabMenuItems 关闭项未声明 page.close（DesktopShortcut.CLOSE_DOCK_TAB）快捷标识');
  }
  const dockTabShortcut = sliceUntil(workspace,
    'private dockTabMenuShortcutLabel(item: DesktopMenuEntry): string {', ['\n  }']);
  if (dockTabShortcut.length === 0 ||
    !/item\.enabled === false/.test(dockTabShortcut) ||
    !/this\.shortcutBindings\.find\(/.test(dockTabShortcut) ||
    !/!binding\.occupiedBy/.test(dockTabShortcut) ||
    !/desktopShortcutLabels\(row\.binding\)/.test(dockTabShortcut)) {
    problems.push('dockTabMenuShortcutLabel 未按 shortcutBindings 的 disabled/occupiedBy 取关闭行尾标');
  }

  // 12c. 受控右坞页签菜单：onAppear 首次聚焦首个启用行；Esc 是唯一回焦入口，
  //      按 occurrence/session/host/pane 守卫后还原原 chrome 焦点；外点/消失只取消租约不夺焦。
  if (!/private dockTabContextRestore\?: DesktopDockTabContext = undefined;/.test(workspace)) { problems.push('缺少 dockTabContextRestore 回焦租约状态'); }
  const menuFocus = sliceUntil(workspace,
    'private focusDockTabMenuItem(menu: DesktopDockTabContext, attempt: number): void {', ['\n  }']);
  if (menuFocus.length === 0 || !/postFrameCallback\(new StartupFrameCallback\(/.test(menuFocus) ||
    !/this\.dockTabContext\?\.serial !== menu\.serial/.test(menuFocus) ||
    !/this\.dockTabContextRestore !== undefined/.test(menuFocus) ||
    !/this\.dockTabContextLivePane\(menu\) === undefined/.test(menuFocus) ||
    !/if \(tab === undefined\) \{ return; \}/.test(menuFocus) ||
    !/const rows = this\.dockTabMenuRows\(menu\.pane, tab\);/.test(menuFocus) ||
    /dockTabMenuRows\(menu\.pane, menu\.tab\)/.test(menuFocus) ||
    !/row\.item\.enabled !== false/.test(menuFocus) ||
    !/desktopDockTabMenuItem-' \+ menu\.pane \+ '-' \+ menu\.tab \+ '-' \+ position/.test(menuFocus) ||
    !/requestDockTabFocus\(focusId\)/.test(menuFocus)) {
    problems.push('focusDockTabMenuItem 未在 after-layout 守卫菜单身份后聚焦首个已启用菜单行（含失败补帧）');
  }
  if (!/options\.onAppear = \(\): void => \{ this\.focusDockTabMenuItem\(menu, 0\); \};/.test(dockTabOptions)) { problems.push('dockTabContextOptions 未在 onAppear 触发菜单初次焦点'); }
  const livePane = sliceUntil(workspace,
    'private dockTabContextLivePane(menu: DesktopDockTabContext): DesktopDockPane | undefined {', ['\n  }']);
  if (livePane.length === 0 || !/this\.dockTabContextSerial !== menu\.serial/.test(livePane) ||
    !/this\.sessionId !== menu\.session/.test(livePane) || !/this\.hostUrl !== menu\.host/.test(livePane) ||
    !/pane\.id !== menu\.paneId/.test(livePane) || !/pane\.tabs\.some\(/.test(livePane) ||
    !/return pane;/.test(livePane)) {
    problems.push('dockTabContextLivePane 未校验菜单 occurrence/session/host/pane.id 与页签存在');
  }
  if (!/onKeyRow: \(event: KeyEvent\): boolean => this\.dockTabMenuKey\(event, index, tab\.id\)/.test(dockTabMenu)) { problems.push('dockTabMenu 未把菜单行 onKeyRow 接到 dockTabMenuKey（Esc 单次归还入口）'); }
  const menuKey = sliceUntil(workspace,
    'private dockTabMenuKey(event: KeyEvent, pane: number, tab: string): boolean {', ['\n  }']);
  if (menuKey.length === 0 || !/event\.keyCode !== KeyCode\.KEYCODE_ESCAPE/.test(menuKey) ||
    !/if \(!this\.dismissDockTabContextByEscape\(\)\) \{ return false; \}/.test(menuKey) ||
    !/event\.stopPropagation\(\)/.test(menuKey)) {
    problems.push('dockTabMenuKey 未只消费菜单行 Esc 并单次调用 dismissDockTabContextByEscape');
  }
  const escDismiss = sliceUntil(workspace,
    'private dismissDockTabContextByEscape(): boolean {', ['\n  }']);
  if (escDismiss.length === 0 || !/if \(menu === undefined\) \{ return false; \}/.test(escDismiss) ||
    !/this\.dockTabContextRestore = menu;/.test(escDismiss) ||
    !/this\.dockTabContext = undefined;/.test(escDismiss) ||
    !/this\.restoreDockTabContextFocus\(menu, 0\);/.test(escDismiss)) {
    problems.push('dismissDockTabContextByEscape 未只在活动菜单存在时建立一次回焦租约并调度归还');
  }
  if (!/this\.dockTabContext !== undefined[\s\S]{0,180}?KEYCODE_ESCAPE[\s\S]{0,80}?this\.dismissDockTabContextByEscape\(\)/.test(workspace)) { problems.push('页面级 Esc 未单次调用 dismissDockTabContextByEscape'); }
  const escRestore = sliceUntil(workspace,
    'private restoreDockTabContextFocus(menu: DesktopDockTabContext, attempt: number): void {', ['\n  }']);
  if (escRestore.length === 0 || !/postFrameCallback\(new StartupFrameCallback\(/.test(escRestore) ||
    !/this\.dockTabContextRestore !== menu/.test(escRestore) ||
    !/this\.dockTabContextLivePane\(menu\)/.test(escRestore) ||
    !/this\.dockTabChromeFocusKey\(menu\.chromeFocus\)/.test(escRestore) ||
    !/requestDockTabFocus\(original\)/.test(escRestore) || !/requestDockTabFocus\(titleKey\)/.test(escRestore) ||
    !/attempt < 2/.test(escRestore) || !/this\.cancelDockTabContextRestore\(\)/.test(escRestore)) {
    problems.push('Esc 归还未在 after-layout 按租约与菜单身份还原原 chrome 焦点，缺失则回退触发页签标题');
  }
  const disappear = sliceUntil(dockTabOptions, 'options.onDisappear = (): void => {', ['\n    };']);
  const pointerModality = sliceUntil(workspace, 'private notePointerModality(): void {', ['\n  }']);
  const setDock = sliceUntil(workspace, 'private setDock(layout: DesktopDockLayout): void {', ['\n  }']);
  const restoreCalls = workspace.match(/this\.restoreDockTabContextFocus\(/g) || [];
  const leaseWrites = workspace.match(/this\.dockTabContextRestore\s*=\s*menu;/g) || [];
  if (disappear.length === 0 || !/this\.cancelDockTabContextRestore\(\)/.test(disappear) ||
    /requestDockTabFocus|restoreDockTabContextFocus/.test(disappear) ||
    pointerModality.length === 0 || !/this\.cancelDockTabContextRestore\(\)/.test(pointerModality) ||
    /requestDockTabFocus|restoreDockTabContextFocus/.test(pointerModality) ||
    setDock.length === 0 || !/this\.cancelDockTabContextRestore\(\)/.test(setDock) ||
    /requestDockTabFocus|restoreDockTabContextFocus/.test(setDock) ||
    restoreCalls.length !== 2 || leaseWrites.length !== 1 ||
    !/this\.restoreDockTabContextFocus\(menu, attempt \+ 1\);/.test(escRestore)) {
    problems.push('外点消失/按下/布局提交未取消回焦租约或 Esc 之外出现归还入口');
  }

  // 10. 分栏上限保持 2：偏好恢复 / 模型拆分 / 宿主渲染三处一致（MAX_DOCK_PANES=4 需嵌套 split 树，原生为单 fraction 两分栏）。
  if (!/if \(rows\.length > 2\) \{ return layout; \}/.test(preference) ||
    !/fraction: panes\.length === 2 \? layout\.fraction : 0\.5/.test(preference)) {
    problems.push('右坞偏好恢复/保存不再统一按两分栏处理（4 分栏需完整 split 树与迁移，不能半套）');
  }
  if (!/if \(layout\.panes\.length > 1\) \{ return layout; \}/.test(dock) ||
    !/if \(layout\.panes\.length !== 2 \|\| target < 0 \|\| target > 1\) \{ return layout; \}/.test(dock)) {
    problems.push('分栏模型护栏被改动（desktopDockSplit / desktopDockMerge 仅支持两栏）');
  }
  const rightDock = sliceUntil(workspace, 'private RightDock() {', ['\n  @Builder']);
  if (rightDock.length === 0 ||
    !/Row\(\) \{\s*Row\(\) \{\s*this\.DockPane\(0\)\s*if \(this\.rightDock\.panes\.length === 2\) \{\s*this\.DockResizeHandle\(true\)\s*this\.DockPane\(1\)\s*\}\s*\}\.width\('100%'\)\.height\('100%'\)/.test(rightDock)) {
    problems.push('右坞两栏宿主必须在行轴 Row 内同级渲染 DockPane(0)/DockResizeHandle(true)/DockPane(1)（不能竖排 Column）');
  }
  const dockPane = sliceUntil(workspace, 'private DockPane(index: number) {', ['\n  @Builder']);
  if (dockPane.length === 0 ||
    !/\.key\('desktopDockPane-' \+ index\)\.layoutWeight\(this\.dockPaneWeight\(index\)\)\.height\('100%'\)/.test(dockPane)) {
    problems.push('右坞两窗格未按 dockPaneWeight 分配同级 layoutWeight 并竖向满高');
  }
  const resizeHandle = sliceUntil(workspace, 'private DockResizeHandle(split: boolean) {', ['\n  private ']);
  if (resizeHandle.length === 0 ||
    !/Divider\(\)\.vertical\(true\)\.height\('100%'\)/.test(resizeHandle) ||
    !/\.width\(DOCK_HANDLE_WIDTH\)\.height\('100%'\)/.test(resizeHandle) ||
    !/PanGesture\(\{ direction: PanDirection\.Horizontal, distance: 1 \}\)/.test(resizeHandle)) {
    problems.push('右坞分隔把手不是竖向满高细分隔或已丢水平拖曳方向');
  }

  // 13. 页签键盘（TabPanel.tsx:108-123,289-294）：水平条左右环绕 + Home/End 仅移焦点（手动激活）；
  //     组合键不拦截、单页签仍消费、空窗格不消费，且只在本窗格 tabs 内取目标。
  const navTarget = sliceUntil(workspace, 'private dockTabNavTarget(pane: number, tab: string, code: number): string {', ['\n  }']);
  if (navTarget.length === 0 ||
    !/const tabs = this\.rightDock\.panes\[pane\]\?\.tabs \?\? \[\];/.test(navTarget) ||
    !/const count = tabs\.length;/.test(navTarget) ||
    !/if \(count === 0\) \{ return ''; \}/.test(navTarget) ||
    !/const index = tabs\.findIndex\(\(item: DesktopDockTab\): boolean => item\.id === tab\);/.test(navTarget) ||
    !/if \(index < 0\) \{ return ''; \}/.test(navTarget) ||
    !/if \(code === KeyCode\.KEYCODE_DPAD_LEFT\) \{ target = \(index \+ count - 1\) % count; \}/.test(navTarget) ||
    !/else if \(code === KeyCode\.KEYCODE_DPAD_RIGHT\) \{ target = \(index \+ 1\) % count; \}/.test(navTarget) ||
    !/else if \(code === KeyCode\.KEYCODE_MOVE_HOME\) \{ target = 0; \}/.test(navTarget) ||
    !/else if \(code === KeyCode\.KEYCODE_MOVE_END\) \{ target = count - 1; \}/.test(navTarget) ||
    !/else \{ return ''; \}/.test(navTarget) ||
    !/return tabs\[target\]\.id;/.test(navTarget)) {
    problems.push('页签键盘导航未按 TabPanel.tsx:108-123 在同一窗格内实现左右环绕/Home/End（空窗格不消费）');
  }
  const dockTabKey = sliceUntil(workspace, 'private dockTabKey(event: KeyEvent, pane: number, tab: string): boolean {', ['\n  }']);
  const navKeys = sliceUntil(dockTabKey, 'if (!key.ctrl && !key.alt && !key.shift) {', ['\n    if (key.ctrl || key.alt ||']);
  if (dockTabKey.length === 0 ||
    !/if \(this\.dockOccurrenceShortcut\(event, pane, tab\)\) \{ return true; \}/.test(dockTabKey) ||
    !/if \(event\.type !== KeyType\.Down \|\| event\.metaKey === 1\) \{ return false; \}/.test(dockTabKey) ||
    !/const key = desktopShortcutFromEvent\(event\);\s*if \(!key\.ctrl && !key\.alt && !key\.shift\) \{/.test(dockTabKey) ||
    navKeys.length === 0 ||
    !/const target = this\.dockTabNavTarget\(pane, tab, key\.code\);/.test(navKeys) ||
    !/if \(target\.length > 0\) \{/.test(navKeys) ||
    !/if \(target !== tab\) \{[\s\S]*?requestFocus\('desktopDockTab-' \+ pane \+ '-' \+ target\);/.test(navKeys) ||
    !/event\.stopPropagation\(\);\s*return true;/.test(navKeys) ||
    /selectDockTab\(|closeDockTab\(/.test(navKeys) ||
    !/if \(key\.ctrl \|\| key\.alt \|\| !\(key\.code === KeyCode\.KEYCODE_MENU \|\| \(key\.code === KeyCode\.KEYCODE_F10 && key\.shift\)\)\) \{\s*return false;\s*\}[\s\S]*?showDockTabContext\(pane, tab, \{ x: 0, y: 0 \}\)/.test(dockTabKey)) {
    problems.push('页签键盘未按 TabPanel.tsx:108-123,289-294 保持手动激活/组合键放过/单页签消费与菜单键行为');
  }

  // 14. R279-DOCK-01 / R280：右坞每个 pane 的相邻页签间补官方 10vp 分隔槽（dockkit TabPanel.tsx:295-303 /
  //     dockkit.module.css:366-391）。所有槽固定占位 10×28；只有相邻两项均非活动时画居中 0.5×14
  //     `desktop_hairline_l4` 发丝线。内层 Row 间距交给槽，外层加号工具行保留 4vp；2vp DropCue 不动。
  if (!/const DOCK_TAB_SLOT_WIDTH: number = 10;/.test(workspace) ||
    !/const DOCK_TAB_SLOT_RULE_WIDTH: number = 0\.5;/.test(workspace) ||
    !/const DOCK_TAB_SLOT_RULE_HEIGHT: number = 14;/.test(workspace)) {
    problems.push('R280 页签分隔槽常量不是 10 宽 / 0.5 × 14 发丝线');
  }
  if (tokenValue(lightColors, 'desktop_hairline_l4') !== '#29000000' ||
    tokenValue(darkColors, 'desktop_hairline_l4') !== '#33FFFFFF') {
    problems.push('desktop_hairline_l4 亮暗值偏离 border-l4（亮 #29000000 / 暗 #33FFFFFF）');
  }
  const pane = sliceUntil(workspace, 'private DockPane(index: number) {', ['\n  @Builder']);
  if (pane.length === 0 || !pane.includes('Column() {\n      Row({ space: 4 }) {')) {
    problems.push('DockPane 外层加号工具行不再保留 4vp 间距');
  }
  const stripRow = sliceUntil(pane, 'Scroll(this.dockTabScrollers[index]) {',
    ["}.key('desktopDockTabStrip-' + index)"]);
  const stripCode = stripRow.replace(/\/\/[^\n]*/g, '');
  if (stripCode.length === 0 || /Row\(\{ space:/.test(stripCode) ||
    !/Scroll\(this\.dockTabScrollers\[index\]\) \{\s*Row\(\) \{\s*ForEach\(this\.rightDock\.panes\[index\]\?\.tabs \?\? \[\], \(tab: DesktopDockTab\): void => \{\s*if \(this\.dockTabPosition\(index, tab\.id\) > 0\) \{\s*this\.DockTabSlot\(index, tab\)\s*\}\s*this\.DockTab\(index, tab\)\s*\}, \(tab: DesktopDockTab\): string => this\.sessionId \+ ':' \+ tab\.id \+ ':' \+ tab\.title\)\s*\}\s*$/.test(stripCode)) {
    problems.push('Dock 页签内 Row 未把间距交给每个非首项前的 10vp 槽（或页签 ForEach 稳定键被改）');
  }
  const slotPosition = sliceUntil(workspace, 'private dockTabPosition(index: number, tabId: string): number {', ['\n  }']);
  if (slotPosition.length === 0 ||
    !/const pane: DesktopDockPane \| undefined = this\.rightDock\.panes\[index\];\s*if \(pane === undefined\) \{ return -1; \}/.test(slotPosition) ||
    !/return pane\.tabs\.findIndex\(\(tab: DesktopDockTab\): boolean => tab\.id === tabId\);/.test(slotPosition)) {
    problems.push('dockTabPosition 未按稳定 tabId 查找当前位置并在空 pane 安全返回');
  }
  const slotRule = sliceUntil(workspace, 'private dockTabSlotRule(index: number, tabId: string): boolean {', ['\n  }']);
  if (slotRule.length === 0 ||
    !/const pane: DesktopDockPane \| undefined = this\.rightDock\.panes\[index\];\s*if \(pane === undefined\) \{ return false; \}/.test(slotRule) ||
    !/const position: number = this\.dockTabPosition\(index, tabId\);\s*if \(position <= 0\) \{ return false; \}/.test(slotRule) ||
    !/const current: DesktopDockTab \| undefined = pane\.tabs\[position\];\s*const previous: DesktopDockTab \| undefined = pane\.tabs\[position - 1\];/.test(slotRule) ||
    !/if \(current === undefined \|\| previous === undefined \|\| current\.id !== tabId\) \{ return false; \}/.test(slotRule) ||
    !/return previous\.id !== pane\.active && current\.id !== pane\.active;/.test(slotRule) ||
    /hover/i.test(slotRule)) {
    problems.push('dockTabSlotRule 未安全读取前一项、按稳定 tabId 校验，或叠加 hover 规则/未要求相邻两项均非活动');
  }
  const slot = sliceUntil(workspace, 'private DockTabSlot(index: number, tab: DesktopDockTab) {', ['\n  @Builder']);
  if (slot.length === 0 ||
    !/Stack\(\{ alignContent: Alignment\.Center \}\) \{/.test(slot) ||
    !/if \(this\.dockTabSlotRule\(index, tab\.id\)\) \{\s*Row\(\)\s*\.width\(DOCK_TAB_SLOT_RULE_WIDTH\)\s*\.height\(DOCK_TAB_SLOT_RULE_HEIGHT\)\s*\.backgroundColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)\s*\}/.test(slot) ||
    !/\.key\('desktopDockTabSlot-' \+ index \+ '-' \+ tab\.id\)\s*\.width\(DOCK_TAB_SLOT_WIDTH\)\.height\(DOCK_TAB_TITLE_HEIGHT\)\s*\.hitTestBehavior\(HitTestMode\.None\)\.accessibilityLevel\('no'\)/.test(slot) ||
    /(?:\.animation\(|\.transition\(|animateTo\(|\.onClick\(|\.onTouch\(|\.onHover\(|\.gesture\(|\.bindMenu\()/.test(slot)) {
    problems.push('DockTabSlot 未保持 10×28 固定占位/居中 0.5×14 hairline_l4，或会拦截命中/带动效');
  }
  if (!/const DOCK_TAB_START_BORDER: number = 2;/.test(workspace) ||
    !/\.border\(\{ width: \{ left: DOCK_TAB_START_BORDER \}, color: this\.dockDropCue === tab\.id \?\s*\$r\('app\.color\.desktop_state_business_primary'\) : Color\.Transparent \}\)/.test(workspace)) {
    problems.push('DockTab 2vp 拖放落点提示被改动');
  }

  // 15. R373-DOCK-UI：页签标题里的 currentColor 单色图标（浏览器 globe / 插件 pinwheel / guide 罗盘）
  //     与 addTab 加号必须按原版取墨色，不能停在资源里写死的 light secondary `#61666B`。
  //     · dockkit.module.css:412 `.tab` color label-secondary；:528 `.tabActive` / :536 `.tab.tabQuiet`
  //       label-primary；TabTitle.tsx:9-11 图标为 currentColor；BrowserTitle.tsx / PluginsPanelIcon 传入。
  //     · GuideBody.module.css `.titleIcon { color: var(--dsw-alias-label-tertiary) }` 固定 tertiary。
  //     · FilesTitle.tsx 用多色 FileTypeIcon(folder,16)（#f7ad31），不得套 colorFilter。
  //     · :494-514 `.addTab` color label-secondary，hover 换 label-primary + interactive-bg-hover。
  const ink = sliceUntil(workspace, 'private dockTabInkColor(index: number, tabId: string): ResourceColor {', ['\n  }']);
  if (ink.length === 0 ||
    !/return this\.rightDock\.panes\[index\]\?\.active === tabId \|\| this\.dockTabQuiet\(index, tabId\) \?\s*\$r\('app\.color\.desktop_surface_label_primary'\) : \$r\('app\.color\.desktop_surface_label_secondary'\);/.test(ink)) {
    problems.push('R373 dockTabInkColor 未按 激活|quiet→label_primary、其余→label_secondary 取 currentColor 墨色');
  }
  const icon = sliceUntil(workspace, 'private DockTitleIcon(kind: DesktopDockKind, key: string, title: string, ink: ResourceColor) {', ['\n  }\n']);
  const guideIcon = sliceUntil(icon, "if (kind === DesktopDockKind.GUIDE) {", ['} else if (kind === DesktopDockKind.FILES)']);
  const filesIcon = sliceUntil(icon, "} else if (kind === DesktopDockKind.FILES) {", ['} else if (kind === DesktopDockKind.BROWSER)']);
  const browserIcon = sliceUntil(icon, "} else if (kind === DesktopDockKind.BROWSER) {", ['} else if (kind === DesktopDockKind.PLAN)']);
  const pluginIcon = sliceUntil(icon, "} else if (kind === DesktopDockKind.PLUGIN) {", ['\n    }']);
  if (icon.length === 0 ||
    !/dsh_right_guide_compass/.test(guideIcon) || !/\.colorFilter\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(guideIcon) ||
    !/dsh_file_folder/.test(filesIcon) || /colorFilter/.test(filesIcon) ||
    !/dsh_browser_globe_outline/.test(browserIcon) || !/\.width\(14\)\.height\(14\)\.supportSvg2\(true\)\s*\.colorFilter\(ink\)/.test(browserIcon) ||
    !/dsh_plugin_pinwheel_outline/.test(pluginIcon) || !/\.colorFilter\(ink\)/.test(pluginIcon)) {
    problems.push('R373 DockTitleIcon 未给 currentColor 图标（guide=tertiary、browser/plugin=chip 墨色）着色，或误染多色文件图标');
  }
  if (!/this\.DockTitleIcon\(tab\.kind, 'desktopDockTabIcon-' \+ index \+ '-' \+ tab\.id, tab\.title,\s*this\.dockTabInkColor\(index, tab\.id\)\)/.test(workspace)) {
    problems.push('R373 DockTab 标题图标未传入当前页签墨色');
  }
  const titleInk = sliceUntil(tab, 'Text(this.dockTabTitle(tab.kind === DesktopDockKind.PLAN',
    ['}.overlay(this.DockTabTitleFade(']);
  if (titleInk.length === 0 || !/\.fontColor\(this\.dockTabInkColor\(index, tab\.id\)\)/.test(titleInk)) {
    problems.push('R373 DockTab 标题字色未与 currentColor 图标共用 dockTabInkColor');
  }
  if (!/this\.DockTitleIcon\(panel\.tab\.kind, 'desktopDockFloatIcon-' \+ panel\.tab\.id, panel\.tab\.title,\s*\$r\('app\.color\.desktop_surface_label_primary'\)\)/.test(workspace)) {
    problems.push('R373 浮板标题图标未保持 label_primary（.floatTitle）');
  }
  const addTab = sliceUntil(workspace, 'Image($r(\'app.media.dsh_reference_menu_plus\')).width(14).height(14).supportSvg2(true)',
    ["}.key('desktopDockAdd-' + index)"]);
  if (addTab.length === 0 ||
    !/\.colorFilter\(this\.hoveredChromeButton === 'dockAdd-' \+ index \?\s*\$r\('app\.color\.desktop_surface_label_primary'\) : \$r\('app\.color\.desktop_surface_label_secondary'\)\)/.test(addTab) ||
    /#61666B/i.test(addTab)) {
    problems.push('R373 新增页签加号未按 addTab / addTab:hover 切换 label_secondary→label_primary 墨色');
  }

  return problems;
}

export function loadSources(root = ROOT) {
  return {
    workspace: readFileSync(join(root, FILES.workspace), 'utf8'),
    dock: readFileSync(join(root, FILES.dock), 'utf8'),
    preference: readFileSync(join(root, FILES.preference), 'utf8'),
    baseline: readFileSync(join(root, FILES.baseline), 'utf8'),
    darkTokens: readFileSync(join(root, FILES.darkTokens), 'utf8'),
    lightColors: readFileSync(join(root, FILES.lightColors), 'utf8'),
    darkColors: readFileSync(join(root, FILES.darkColors), 'utf8'),
    surface: readFileSync(join(root, FILES.surface), 'utf8'),
  };
}

function mutate(sources, file, from, to) {
  assert.ok(sources[file].includes(from), `变异锚点不存在：${file} :: ${from}`);
  return { ...sources, [file]: sources[file].replace(from, to) };
}

function selfTest(sources) {
  const arms = [
    ['chip 最大宽回 126', () => mutate(sources, 'workspace',
      'const DOCK_TAB_TITLE_MAX_WIDTH: number = 190;', 'const DOCK_TAB_TITLE_MAX_WIDTH: number = 126;')],
    ['渐隐带宽回 32', () => mutate(sources, 'workspace',
      'const DOCK_TAB_STRIP_FADE: number = 24;', 'const DOCK_TAB_STRIP_FADE: number = 32;')],
    ['关闭靶回 20 × 24', () => mutate(sources, 'workspace',
      ".key('desktopDockClose-' + index + '-' + tab.id).width(DOCK_TAB_CLOSE_WIDTH).height(DOCK_TAB_CLOSE_WIDTH)",
      ".key('desktopDockClose-' + index + '-' + tab.id).width(DOCK_TAB_CLOSE_WIDTH).height(24)")],
    ['关闭钮圆角回 6', () => mutate(sources, 'workspace',
      ".borderRadius(8).backgroundColor(this.chromeHoverFill('dockClose-",
      ".borderRadius(6).backgroundColor(this.chromeHoverFill('dockClose-")],
    ['chip 高度回 30', () => mutate(sources, 'workspace',
      ".height(28).borderRadius(8).hoverEffect(HoverEffect.None)\n      .border({ width: { left: DOCK_TAB_START_BORDER }",
      ".height(30).borderRadius(8).hoverEffect(HoverEffect.None)\n      .border({ width: { left: DOCK_TAB_START_BORDER }")],
    ['页签条内距丢上 10', () => mutate(sources, 'workspace',
      ".width('100%').height(38).padding({ left: 10, right: 6, top: 10 })",
      ".width('100%').height(38).padding({ left: 10, right: 6 })")],
    ['页签条回画底部发丝线', () => mutate(sources, 'workspace',
      "}.width('100%').height(38).padding({ left: 10, right: 6, top: 10 })\n        .backgroundColor(",
      "}.width('100%').height(38).padding({ left: 10, right: 6, top: 10 })\n        .border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })\n        .backgroundColor(")],
    ['PLUGIN 标题丢 TabRecord.title', () => mutate(sources, 'workspace',
      'return tab.title.length > 0 ? tab.title : $r(\'app.string.desktop_native_plugin_dock_title\');',
      'return $r(\'app.string.desktop_native_plugin_dock_title\');')],
    ['分栏份额下限回 0.12', () => mutate(sources, 'dock',
      'export const DESKTOP_DOCK_MIN_PANE_FRACTION: number = 0.2;',
      'export const DESKTOP_DOCK_MIN_PANE_FRACTION: number = 0.12;')],
    ['分栏份额夹取回 0.12–0.88', () => mutate(sources, 'dock',
      'Math.min(DESKTOP_DOCK_MAX_PANE_FRACTION, Math.max(DESKTOP_DOCK_MIN_PANE_FRACTION, fraction))',
      'Math.min(0.88, Math.max(0.12, fraction))')],
    ['分栏份额上限非镜像', () => mutate(sources, 'dock',
      'export const DESKTOP_DOCK_MAX_PANE_FRACTION: number = 1 - DESKTOP_DOCK_MIN_PANE_FRACTION;',
      'export const DESKTOP_DOCK_MAX_PANE_FRACTION: number = 0.88;')],
    ['resize 绕过共享夹取', () => mutate(sources, 'dock',
      'fraction: desktopDockSplitFraction(fraction) };', 'fraction: fraction };')],
    ['偏好解码绕过共享夹取', () => mutate(sources, 'preference',
      "layout.fraction = rows.length === 2 ? desktopDockSplitFraction(getNumber(state, 'fraction') ?? 0.5) : 0.5;",
      "layout.fraction = rows.length === 2 ? getNumber(state, 'fraction') ?? 0.5 : 0.5;")],
    ['浮板最小宽回 240', () => mutate(sources, 'dock',
      'Math.min(220, maxWidth)', 'Math.min(240, maxWidth)')],
    ['浮板最小高回 180', () => mutate(sources, 'dock',
      'Math.min(140, maxHeight)', 'Math.min(180, maxHeight)')],
    ['覆盖层丢包名壳', () => mutate(sources, 'surface',
      "Text(this.pluginConfigBundle.trim()).key('desktopPluginStockConfigBundle')",
      "Text(this.pluginConfigBundle.trim()).key('desktopPluginStockConfigBundleX')")],
    ['亮档激活底偏离 markdown-tag', () => mutate(sources, 'baseline',
      '{ "name": "desktop_dock_tab_active", "value": "#F1F3F5" }',
      '{ "name": "desktop_dock_tab_active", "value": "#ECEEF0" }')],
    ['暗档激活底偏离 markdown-tag', () => mutate(sources, 'darkTokens',
      '{ "name": "desktop_dock_tab_active", "value": "#2C2C2E" }',
      '{ "name": "desktop_dock_tab_active", "value": "#2D2D2E" }')],
    ['标题渐隐宽回 12', () => mutate(sources, 'workspace',
      'const DOCK_TAB_TITLE_FADE: number = 16;', 'const DOCK_TAB_TITLE_FADE: number = 12;')],
    ['标题渐隐方向反转', () => mutate(sources, 'workspace',
      '[Color.Transparent, 0], [this.dockTabFadeFill(index, tabId), 1]',
      '[this.dockTabFadeFill(index, tabId), 0], [Color.Transparent, 1]')],
    ['标题渐隐层拦截命中', () => mutate(sources, 'workspace',
      ".width(DOCK_TAB_TITLE_FADE).height('100%').hitTestBehavior(HitTestMode.None).accessibilityLevel('no')",
      ".width(DOCK_TAB_TITLE_FADE).height('100%')")],
    ['标题渐隐层活动态底色回退', () => mutate(sources, 'workspace',
      "if (this.rightDock.panes[index]?.active === tabId && !this.dockTabHovered(index, tabId)) {\n      return $r('app.color.desktop_dock_tab_active');\n    }",
      "if (this.rightDock.panes[index]?.active === tabId && !this.dockTabHovered(index, tabId)) {\n      return $r('app.color.start_window_background');\n    }")],
    ['激活 chip 字色回退 secondary', () => mutate(sources, 'workspace',
      "      $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary');",
      "      $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_secondary');")],
    ['偏好恢复放行超过两栏', () => mutate(sources, 'preference',
      'if (rows.length > 2) { return layout; }', 'if (rows.length > 4) { return layout; }')],
    ['分栏模型放行超过两栏', () => mutate(sources, 'dock',
      'if (layout.panes.length > 1) { return layout; }', 'if (layout.panes.length > 3) { return layout; }')],
    ['右坞宿主渲染第三栏但无模型支持', () => mutate(sources, 'workspace',
      'if (this.rightDock.panes.length === 2) {\n          this.DockResizeHandle(true)\n          this.DockPane(1)',
      'if (this.rightDock.panes.length === 3) {\n          this.DockResizeHandle(true)\n          this.DockPane(1)')],
    ['右坞两栏宿主改回竖排 Column', () => mutate(sources, 'workspace',
      'private RightDock() {\n    Row() {\n      Row() {',
      'private RightDock() {\n    Row() {\n      Column() {')],
    ['quiet 判定放开多页签窗格', () => mutate(sources, 'workspace',
      'if (pane === undefined || pane.tabs.length !== 1) { return false; }',
      'if (pane === undefined || pane.tabs.length < 1) { return false; }')],
    ['quiet 判定丢不可关闭条件', () => mutate(sources, 'workspace',
      'return tab.id === tabId && !this.dockTabMayClose(index, tab);',
      'return tab.id === tabId;')],
    ['quiet 页签回铺激活底', () => mutate(sources, 'workspace',
      'this.dockTabQuiet(index, tab.id) ? Color.Transparent :\n        this.dockTabHovered(index, tab.id)',
      'this.dockTabQuiet(index, tab.id) ? $r(\'app.color.desktop_dock_tab_active\') :\n        this.dockTabHovered(index, tab.id)')],
    ['quiet 页签回铺悬停 wash', () => mutate(sources, 'workspace',
      'this.dockTabQuiet(index, tab.id) ? Color.Transparent :\n        this.dockTabHovered(index, tab.id) ? $r(\'app.color.desktop_surface_hover\') :',
      'this.dockTabHovered(index, tab.id) ? $r(\'app.color.desktop_surface_hover\') :')],
    ['quiet 页签字色回退 secondary', () => mutate(sources, 'workspace',
      '.fontColor(this.dockTabInkColor(index, tab.id))',
      ".fontColor($r('app.color.desktop_surface_label_secondary'))")],
    ['quiet 渐隐底色回激活底', () => mutate(sources, 'workspace',
      "if (this.dockTabQuiet(index, tabId)) {\n      return this.dockDropCue === 'pane-' + index ? $r('app.color.workspace_selection') :\n        $r('app.color.start_window_background');\n    }",
      "if (this.dockTabQuiet(index, tabId)) {\n      return this.dockDropCue === 'pane-' + index ? $r('app.color.workspace_selection') :\n        $r('app.color.desktop_dock_tab_active');\n    }")],
    ['quiet 渐隐层叠悬停 wash', () => mutate(sources, 'workspace',
      'if (!this.dockTabQuiet(index, tabId) && this.dockTabHovered(index, tabId)) {',
      'if (this.dockTabHovered(index, tabId)) {')],
    ['浮板头部丢玻璃材质', () => mutate(sources, 'workspace',
      '.systemMaterial(controlMaterial())\n          .border({ width: { bottom: 0.5 }',
      '.systemMaterial(undefined)\n          .border({ width: { bottom: 0.5 }')],
    ['浮板标题叠不透明渐隐覆盖层', () => mutate(sources, 'workspace',
      ".backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)",
      ".overlay(this.DockTabTitleFade(-1, panel.tab.id), { align: Alignment.End })\n          .backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)")],
    ['Dock chip 丢 focusBox', () => mutate(sources, 'workspace',
      '.constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })')],
    ['漏扣 min 动作宽', () => mutate(sources, 'workspace',
      'minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab)',
      'minWidth: DOCK_TAB_MIN_WIDTH')],
    ['Dock 关闭按钮丢 focusBox', () => mutate(sources, 'workspace',
      ".borderRadius(8).backgroundColor(this.chromeHoverFill('dockClose-' + index + '-' + tab.id))\n            .hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".borderRadius(8).backgroundColor(this.chromeHoverFill('dockClose-' + index + '-' + tab.id))\n            .hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)")],
    ['chip 最小宽回 80', () => mutate(sources, 'workspace',
      'const DOCK_TAB_MIN_WIDTH: number = 100;', 'const DOCK_TAB_MIN_WIDTH: number = 80;')],
    ['标题图标间距回 4', () => mutate(sources, 'workspace',
      'const DOCK_TAB_TITLE_GAP: number = 5;', 'const DOCK_TAB_TITLE_GAP: number = 4;')],
    ['隐藏关闭钮仍可命中', () => mutate(sources, 'workspace',
      '.hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)',
      '.hitTestBehavior(HitTestMode.Default)')],
    ['关闭钮忽略页签内部焦点', () => mutate(sources, 'workspace',
      "return this.dockTabHovered(index, tabId) || this.dockTabFocused(index, tabId) ||\n      this.rightDock.panes[index]?.active === tabId;",
      "return this.dockTabHovered(index, tabId) ||\n      this.rightDock.panes[index]?.active === tabId;")],
    ['焦点显示漏掉更多钮', () => mutate(sources, 'workspace',
      "return focused === 'dockTab-' + index + '-' + tabId || focused === 'dockClose-' + index + '-' + tabId ||\n      focused === 'dockMore-' + index + '-' + tabId;",
      "return focused === 'dockTab-' + index + '-' + tabId || focused === 'dockClose-' + index + '-' + tabId;")],
    ['迟到的 blur 无条件清空焦点', () => mutate(sources, 'workspace',
      "if (this.focusedDockTabButton === id) { this.focusedDockTabButton = ''; }",
      "this.focusedDockTabButton = '';")],
    ['焦点键丢页签作用域', () => mutate(sources, 'workspace',
      ".onFocus((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, true); })\n          .onBlur((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, false); })",
      ".onFocus((): void => { this.dockTabFocus('dockTab', true); })\n          .onBlur((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, false); })")],
    ['更多钮丢焦点追踪', () => mutate(sources, 'workspace',
      ".onFocus((): void => { this.dockTabFocus('dockMore-' + index + '-' + tab.id, true); })\n          .onBlur((): void => { this.dockTabFocus('dockMore-' + index + '-' + tab.id, false); })",
      ".onBlur((): void => { this.dockTabFocus('dockMore-' + index + '-' + tab.id, false); })")],
    ['隐藏兜底命中改关页签', () => mutate(sources, 'workspace',
      ".accessibilityLevel('no').focusable(false)\n              .onClick((): void => { this.selectDockTab(index, tab.id); })",
      ".accessibilityLevel('no').focusable(false)\n              .onClick((): void => { this.closeDockTab(index, tab.id); })")],
    ['页签键盘丢左环绕', () => mutate(sources, 'workspace',
      'if (code === KeyCode.KEYCODE_DPAD_LEFT) { target = (index + count - 1) % count; }',
      'if (code === KeyCode.KEYCODE_DPAD_LEFT) { target = Math.max(0, index - 1); }')],
    ['页签键盘丢右环绕', () => mutate(sources, 'workspace',
      'else if (code === KeyCode.KEYCODE_DPAD_RIGHT) { target = (index + 1) % count; }',
      'else if (code === KeyCode.KEYCODE_DPAD_RIGHT) { target = Math.min(count - 1, index + 1); }')],
    ['页签键盘丢 Home', () => mutate(sources, 'workspace',
      'else if (code === KeyCode.KEYCODE_MOVE_HOME) { target = 0; }',
      'else if (code === KeyCode.KEYCODE_MOVE_HOME) { target = index; }')],
    ['页签键盘丢 End', () => mutate(sources, 'workspace',
      'else if (code === KeyCode.KEYCODE_MOVE_END) { target = count - 1; }',
      'else if (code === KeyCode.KEYCODE_MOVE_END) { target = index; }')],
    ['页签键盘空窗格仍消费', () => mutate(sources, 'workspace',
      "if (count === 0) { return ''; }", 'if (count === 0) { return tab; }')],
    ['页签键盘跨窗格取页签', () => mutate(sources, 'workspace',
      'const tabs = this.rightDock.panes[pane]?.tabs ?? [];',
      'const tabs = this.rightDock.panes.flatMap((item: DesktopDockPane): DesktopDockTab[] => item.tabs);')],
    ['页签键盘不放过组合键', () => mutate(sources, 'workspace',
      'if (!key.ctrl && !key.alt && !key.shift) {', 'if (key.ctrl || key.alt || key.shift) {')],
    ['页签键盘单页签不消费', () => mutate(sources, 'workspace',
      'const target = this.dockTabNavTarget(pane, tab, key.code);\n      if (target.length > 0) {',
      'const target = this.dockTabNavTarget(pane, tab, key.code);\n      if (target.length > 0 && target !== tab) {')],
    ['页签键盘焦点键丢窗格', () => mutate(sources, 'workspace',
      "requestFocus('desktopDockTab-' + pane + '-' + target)",
      "requestFocus('desktopDockTab-0-' + target)")],
    ['页签键盘导航误激活页签', () => mutate(sources, 'workspace',
      'if (target !== tab) {\n          try {',
      'if (target !== tab) {\n          this.selectDockTab(pane, target);\n          try {')],
    ['页签键盘丢 F10+Shift 菜单键', () => mutate(sources, 'workspace',
      'key.code === KeyCode.KEYCODE_MENU || (key.code === KeyCode.KEYCODE_F10 && key.shift)',
      'key.code === KeyCode.KEYCODE_MENU')],
    ['关闭续接丢 after-layout 调度', () => mutate(sources, 'workspace',
      'const token: number = ++this.dockTabFocusContinuation;\n    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {',
      'const token: number = ++this.dockTabFocusContinuation;\n    ((): void => {')],
    ['关闭续接不判定真实移除页签焦点', () => mutate(sources, 'workspace',
      'const continueFocus = pane !== undefined && closing !== undefined && this.dockTabFocused(index, id);',
      'const continueFocus = pane !== undefined && closing !== undefined;')],
    ['关闭续接绕过未实际移除判定', () => mutate(sources, 'workspace',
      'if (continueFocus && pane !== undefined && next !== layout) {',
      'if (continueFocus && pane !== undefined) {')],
    ['关闭续接传原始 next 而非提交态引用', () => mutate(sources, 'workspace',
      'this.scheduleDockTabFocusContinuation(committed, pane.id, id, closedFocus, owner, host, session);',
      'this.scheduleDockTabFocusContinuation(next, pane.id, id, closedFocus, owner, host, session);')],
    ['关闭续接忽略宿主切换', () => mutate(sources, 'workspace',
      'if (this.data !== owner || this.data?.actions !== host || this.sessionId !== session) { return; }',
      'if (this.sessionId !== session) { return; }')],
    ['关闭续接忽略布局/浮板变化', () => mutate(sources, 'workspace',
      'if (this.rightDock !== layout || !this.rightDock.expanded || this.rightDock.focusedFloat.length > 0) { return; }',
      'if (!this.rightDock.expanded || this.rightDock.focusedFloat.length > 0) { return; }')],
    ['关闭续接夺其它 dock 焦点', () => mutate(sources, 'workspace',
      'if (this.focusedDockTabButton.length > 0 && this.focusedDockTabButton !== closedFocus) { return; }',
      'if (false) { return; }')],
    ['关闭续接空 pane 合并回退索引 0', () => mutate(sources, 'workspace',
      'const targetIndex: number = samePaneIndex >= 0 ? samePaneIndex : layout.focus;',
      'const targetIndex: number = samePaneIndex >= 0 ? samePaneIndex : 0;')],
    ['关闭续接忽略同 pane.id', () => mutate(sources, 'workspace',
      'if (samePaneIndex >= 0 && pane.id !== paneId) { return; }',
      'if (false) { return; }')],
    ['关闭续接丢 page/panel 握手', () => mutate(sources, 'workspace',
      "if (token !== this.dockTabFocusContinuation || !this.pageActive || !this.pageVisible ||\n        this.panel !== 'session' || this.settingsOpen || this.switching || !this.readingFocused) { return; }",
      "if (token !== this.dockTabFocusContinuation || !this.panel !== 'session') { return; }")],
    ['DockTab 页签菜单外框回退 12', () => mutate(sources, 'workspace',
      'const options = desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG);',
      'const options = desktopMenuOptions(Placement.BottomLeft);')],
    ['DockTab 更多钮菜单外框回退 12', () => mutate(sources, 'workspace',
      '.bindMenu(this.dockTabMenu(index, tab), desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG))',
      '.bindMenu(this.dockTabMenu(index, tab), desktopMenuOptions(Placement.BottomLeft))')],
    ['DockTab 菜单选项丢 offset', () => mutate(sources, 'workspace',
      '    options.offset = menu.offset;\n', '')],
    ['closeDockTab 直接调度续接', () => mutate(sources, 'workspace',
      'else { this.removeDockTab(index, id); }',
      "else { this.removeDockTab(index, id); this.scheduleDockTabFocusContinuation(this.rightDock, 0, id, '', this.data, undefined, this.sessionId); }")],
    ['dockTabMenu 回退系统数组', () => mutate(sources, 'workspace',
      '@Builder\n  private dockTabMenu(index: number, tab: DesktopDockTab) {',
      'private dockTabMenu(index: number, tab: DesktopDockTab): MenuElement[] {')],
    ['DockTab 关闭项丢 page.close 标识', () => mutate(sources, 'workspace',
      'enabled: close, shortcutId: DesktopShortcut.CLOSE_DOCK_TAB,',
      'enabled: close,')],
    ['DockTab 关闭尾标忽略已占用键位', () => {
      const body = sliceUntil(sources.workspace,
        'private dockTabMenuShortcutLabel(item: DesktopMenuEntry): string {', ['\n  }']);
      const from = 'binding.id === item.shortcutId && !binding.occupiedBy';
      assert.ok(body.includes(from), '找不到 dockTabMenuShortcutLabel 占用判断');
      return mutate(sources, 'workspace', body, body.replace(from, 'binding.id === item.shortcutId'));
    }],
    ['DockTab 菜单丢 onAppear 初次焦点', () => mutate(sources, 'workspace',
      'options.onAppear = (): void => { this.focusDockTabMenuItem(menu, 0); };',
      'options.onAppear = undefined;')],
    ['DockTab 菜单 Esc 归还丢 serial/host 守卫', () => mutate(sources, 'workspace',
      'if (this.dockTabContextSerial !== menu.serial || this.sessionId !== menu.session ||\n      this.dockSessionId !== this.sessionId || this.hostUrl !== menu.host ||',
      'if (this.sessionId !== menu.session ||\n      this.dockSessionId !== this.sessionId ||')],
    ['DockTab 菜单外点消失触发夺焦', () => mutate(sources, 'workspace',
      'this.dockTabContext = undefined;\n        this.cancelDockTabContextRestore();\n      }\n    };',
      'this.dockTabContext = undefined;\n        this.restoreDockTabContextFocus(menu, 0);\n      }\n    };')],
    ['R280 删除页签间分隔槽', () => mutate(sources, 'workspace',
      'if (this.dockTabPosition(index, tab.id) > 0) {\n                this.DockTabSlot(index, tab)\n              }\n              this.DockTab(index, tab)',
      'this.DockTab(index, tab)')],
    ['R280 分隔槽宽回 4vp', () => mutate(sources, 'workspace',
      'const DOCK_TAB_SLOT_WIDTH: number = 10;', 'const DOCK_TAB_SLOT_WIDTH: number = 4;')],
    ['R280 发丝线换错令牌', () => mutate(sources, 'workspace',
      "          .backgroundColor($r('app.color.desktop_hairline_l4'))\n      }\n    }.key('desktopDockTabSlot-",
      "          .backgroundColor($r('app.color.desktop_surface_hover'))\n      }\n    }.key('desktopDockTabSlot-")],
    ['R280 相邻活动仍画发丝线', () => mutate(sources, 'workspace',
      'return previous.id !== pane.active && current.id !== pane.active;',
      'return previous.id !== pane.active;')],
    ['R280 停靠内 Row 回 4vp 间距', () => mutate(sources, 'workspace',
      'Scroll(this.dockTabScrollers[index]) {\n          Row() {',
      'Scroll(this.dockTabScrollers[index]) {\n          Row({ space: 4 }) {')],
    ['R280 槽发丝线拦截命中', () => mutate(sources, 'workspace',
      ".key('desktopDockTabSlot-' + index + '-' + tab.id)\n      .width(DOCK_TAB_SLOT_WIDTH).height(DOCK_TAB_TITLE_HEIGHT)\n      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')",
      ".key('desktopDockTabSlot-' + index + '-' + tab.id)\n      .width(DOCK_TAB_SLOT_WIDTH).height(DOCK_TAB_TITLE_HEIGHT)\n      .hitTestBehavior(HitTestMode.Default).accessibilityLevel('no')")],
    ['R280 前一项读取丢下标守卫', () => mutate(sources, 'workspace',
      'if (position <= 0) { return false; }', 'if (false) { return false; }')],
    ['R280 槽叠加 hover 同态规则', () => mutate(sources, 'workspace',
      'return previous.id !== pane.active && current.id !== pane.active;',
      'return previous.id !== pane.active && current.id !== pane.active && !this.dockTabHovered(index, tabId);')],
    ['R280 暗档 hairline_l4 错值', () => mutate(sources, 'darkColors',
      '{ "name": "desktop_hairline_l4", "value": "#33FFFFFF" }',
      '{ "name": "desktop_hairline_l4", "value": "#33FFFFFE" }')],
    ['R373 guide 罗盘丢 tertiary 滤镜', () => mutate(sources, 'workspace',
      "dsh_right_guide_compass')).key(key).width(16).height(16).supportSvg2(true)\n        .colorFilter($r('app.color.desktop_surface_label_tertiary'))",
      "dsh_right_guide_compass')).key(key).width(16).height(16).supportSvg2(true)\n        .colorFilter(ink)")],
    ['R373 浏览器图标丢墨色滤镜', () => mutate(sources, 'workspace',
      "dsh_browser_globe_outline')).key(key).width(14).height(14).supportSvg2(true)\n        .colorFilter(ink).accessibilityLevel('no')",
      "dsh_browser_globe_outline')).key(key).width(14).height(14).supportSvg2(true).accessibilityLevel('no')")],
    ['R373 插件风车丢墨色滤镜', () => mutate(sources, 'workspace',
      ".colorFilter(ink).draggable(false).accessibilityLevel('no')",
      ".draggable(false).accessibilityLevel('no')")],
    ['R373 多色文件图标被误加滤镜', () => mutate(sources, 'workspace',
      "Image($r('app.media.dsh_file_folder')).key(key).width(16).height(16).supportSvg2(true).accessibilityLevel('no')",
      "Image($r('app.media.dsh_file_folder')).key(key).width(16).height(16).supportSvg2(true).colorFilter(ink).accessibilityLevel('no')")],
    ['R373 页签墨色忽略 quiet', () => mutate(sources, 'workspace',
      'return this.rightDock.panes[index]?.active === tabId || this.dockTabQuiet(index, tabId) ?',
      'return this.rightDock.panes[index]?.active === tabId ?')],
    ['R373 DockTab 图标传固定 secondary', () => mutate(sources, 'workspace',
      "this.DockTitleIcon(tab.kind, 'desktopDockTabIcon-' + index + '-' + tab.id, tab.title,\n                this.dockTabInkColor(index, tab.id))",
      "this.DockTitleIcon(tab.kind, 'desktopDockTabIcon-' + index + '-' + tab.id, tab.title,\n                $r('app.color.desktop_surface_label_secondary'))")],
    ['R373 浮板标题图标误用页签墨色', () => mutate(sources, 'workspace',
      "this.DockTitleIcon(panel.tab.kind, 'desktopDockFloatIcon-' + panel.tab.id, panel.tab.title,\n                    $r('app.color.desktop_surface_label_primary'))",
      "this.DockTitleIcon(panel.tab.kind, 'desktopDockFloatIcon-' + panel.tab.id, panel.tab.title,\n                    $r('app.color.desktop_surface_label_secondary'))")],
    ['R373 加号 hover 不变墨色', () => mutate(sources, 'workspace',
      ".colorFilter(this.hoveredChromeButton === 'dockAdd-' + index ?\n                $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))",
      ".colorFilter($r('app.color.desktop_surface_label_secondary'))")],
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
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== 右坞 / 工作台 1:1 残差 ==');
  for (const problem of problems) { console.error('失败：' + problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：chip 尺寸/最小宽/圆角/标题间距与字色/激活与悬停底/关闭钮显隐与配色/末端渐隐、页签分隔槽、页签条内距与渐隐、分栏份额与两栏一致性、浮板最小尺寸、plugin-config 包名壳均已对齐。');
}
