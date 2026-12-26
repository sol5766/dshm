#!/usr/bin/env node
/**
 * 门禁：键盘焦点环第二批接入（2026-12-16 第 5 轮任务 3）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-theme/src/styles/focus.css:2-13`：2px 环、`state-business-primary`；
 *  - 各控件/工具栏 `outline-offset: -2px`（queue/dock/file tree/plugin 控件），
 *    指针输入模态不画环（`focus.css:18-21`）→ 原生共享 `desktopFocusBox()` + `focusOnTouch(false)`；
 *  - `dsh-client-ui-sidebar-browser/src/client/view/Browser.module.css:72-83,115-118`：
 *    Go 按钮 `visibility:hidden` 且禁用时不进入键盘序列；地址框聚焦 1px business 描边；
 *  - `dsh-client-ui-conversation/src/client/queue/QueueDock.module.css:79-81,240-242`：
 *    header / action 2px 内缩环。
 *
 * 钉什么：
 *  A. 5 个目标文件均从共享 `DesktopFocus` 导入 `desktopFocusBox`（禁止本地复制几何/取色）；
 *  B. Dock：页签 chip / 关闭靶 / 更多菜单 / 加页签 / 分栏 / 全屏 / 收起 / 浮板返回与关闭均接环，
 *     且保留激活底、hover、键盘切页、无障碍与原 focusable 语义；
 *  C. Files：搜索设置/隐藏/清除、重试/提示、头部返回/搜索/刷新/关闭、预览工具、文件树行与标题行接环，
 *     树行仍按 `row.openable` 控制 focusable/tabIndex；hover/当前行 wash 不回退；
 *  D. Browser：工具钮接环且 `focusable(this.shown && this.usable)` 排除 Hidden/禁用 Go；
 *     保留 Visibility.Hidden、无障碍文本、地址框聚焦描边；
 *  E. Queue：Action 与页签/头部 toggle 接环并保留 hover/禁用/点击命令；
 *  F. Plugins：主页分段页签（DesktopPluginPageTabs）/ 二级入口、工具栏可键控按钮、分类/详情/市场/页头等 Button 均接环，
 *     保留 focusable/tabIndex 与 onClick/命令；禁止回退旧页签 bindMenu 下拉。
 *
 * 用法：
 *   node tools/check-focus-ring-2.mjs              # 主跑
 *   node tools/check-focus-ring-2.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  files: 'entry/src/main/ets/desktop/DesktopFilesPane.ets',
  browser: 'entry/src/main/ets/desktop/DesktopBrowserPane.ets',
  queue: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
  plugins: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  pluginTabs: 'entry/src/main/ets/desktop/DesktopPluginPageTabs.ets'
};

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

function requireBoth(problems, label, seg) {
  if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(seg)) {
    problems.push(`${label} 未接共享 focusBox(desktopFocusBox())`);
  }
  if (!/\.focusOnTouch\(false\)/.test(seg)) {
    problems.push(`${label} 缺少 focusOnTouch(false)`);
  }
}

/** 从真实 ArkTS 源码抽取纯几何方法 tabScrollOffset，去类型标注后回放行为负例。 */
function loadTabScrollOffset(src) {
  const at = src.indexOf('private tabScrollOffset(');
  if (at < 0) { return null; }
  const end = src.indexOf('\n  }', at);
  if (end < 0) { return null; }
  const body = src.slice(at, end + 4)
    .replace(/^private\s+/, 'function ')
    .replace(/:\s*number\b/g, '');
  try {
    const fn = runInNewContext(`(${body})`, {});
    return typeof fn === 'function' ? fn : null;
  } catch (_) {
    return null;
  }
}

export function judge(src) {
  const problems = [];

  // A. 每个目标文件都从共享 helper 导入（Workspace 路径 ../desktop，其余 ./）。
  if (!/import \{ desktopFocusBox, outlineFocusBox \} from '\.\.\/desktop\/DesktopFocus';/.test(src.workspace || '')) {
    problems.push('A: DesktopWorkspace 未导入共享 desktopFocusBox/outlineFocusBox');
  }
  for (const [key, name] of [['files', 'DesktopFilesPane'], ['browser', 'DesktopBrowserPane'],
    ['queue', 'DesktopQueueDock'], ['plugins', 'DesktopPluginsPane'],
    ['pluginTabs', 'DesktopPluginPageTabs']]) {
    if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(src[key] || '')) {
      problems.push(`A: ${name} 未导入共享 desktopFocusBox`);
    }
  }

  // B. DesktopWorkspace 右坞页签与页签控制按钮。
  const ws = src.workspace || '';
  const dockTab = slice(ws, 'private DockTab(index: number, tab: DesktopDockTab) {', ['\n  @Builder']);
  if (!dockTab) {
    problems.push('B: 找不到 DockTab（锚点漂移？）');
  } else {
    const chip = slice(dockTab, "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {",
      ['\n      }\n      if (this.dockTabMayClose']);
    if (!chip) {
      problems.push('B: 找不到 DockTab chip Button');
    } else {
      requireBoth(problems, 'B: Dock 页签 chip', chip);
      if (!/\.accessibilitySelected\(/.test(chip) || !/this\.selectDockTab\(index, tab\.id\)/.test(chip) ||
        !/this\.dockTabKey\(event, index, tab\.id\)/.test(chip)) {
        problems.push('B: Dock 页签 chip 丢失激活态/切页/键盘语义');
      }
      const dockInk = slice(ws, 'private dockTabInkColor(index: number, tabId: string): ResourceColor {', ['\n  }']);
      if (!/this\.rightDock\.panes\[index\]\?\.active === tabId \|\| this\.dockTabQuiet\(index, tabId\) \?\s*\$r\('app\.color\.desktop_surface_label_primary'\)\s*:\s*\$r\('app\.color\.desktop_surface_label_secondary'\)/.test(dockInk) ||
        !/\.fontColor\(this\.dockTabInkColor\(index, tab\.id\)\)/.test(chip)) {
        problems.push('B: Dock 页签 chip 激活/安静标签字色回退');
      }
      if (!/\.onFocus\(\(\): void => \{ this\.dockTabFocus\('dockTab-' \+ index \+ '-' \+ tab\.id, true\); \}\)/.test(chip) ||
        !/\.onBlur\(\(\): void => \{ this\.dockTabFocus\('dockTab-' \+ index \+ '-' \+ tab\.id, false\); \}\)/.test(chip)) {
        problems.push('B: Dock 页签 chip 焦点路由回退');
      }
    }
    const outerRow = slice(dockTab, '}.height(28).borderRadius(8).hoverEffect(HoverEffect.None)', ['\n  }']);
    if (!outerRow) {
      problems.push('B: 找不到 DockTab 外层 Row');
    } else {
      if (!/\.backgroundColor\(this\.dockTabQuiet\(index, tab\.id\) \? Color\.Transparent :\s*this\.dockTabHovered\(index, tab\.id\) \? \$r\('app\.color\.desktop_surface_hover'\) :\s*this\.rightDock\.panes\[index\]\?\.active === tab\.id \? \$r\('app\.color\.desktop_dock_tab_active'\) : Color\.Transparent\)/.test(outerRow) ||
        !/\.onHover\(\(hovered: boolean\): void => \{ this\.dockTabRowHover\(index, tab\.id, hovered\); \}\)/.test(outerRow)) {
        problems.push('B: Dock 页签外层 Row 受控 wash 回退');
      }
    }
    if (!/dockTabFocused\(index: number, tabId: string\): boolean \{[\s\S]*?focused === 'dockTab-' \+ index \+ '-' \+ tabId/.test(ws)) {
      problems.push('B: DockTab 焦点路由 helper 回退');
    }
    const close = slice(dockTab, "}.key('desktopDockClose-' + index + '-' + tab.id)", ['\n      }\n      if (this.rightDock']);
    if (!close) {
      problems.push('B: 找不到 Dock 关闭按钮');
    } else {
      requireBoth(problems, 'B: Dock 关闭按钮', close);
      if (!/\.width\(DOCK_TAB_CLOSE_WIDTH\)\.height\(DOCK_TAB_CLOSE_WIDTH\)/.test(close) ||
        !/this\.closeDockTab\(index, tab\.id\)/.test(close)) {
        problems.push('B: Dock 关闭按钮命中靶或关闭命令回退');
      }
    }
    const more = slice(dockTab, "}.width(DOCK_TAB_MORE_WIDTH).height(24).padding(0)", ['\n      }\n    }']);
    if (!more) {
      problems.push('B: 找不到 Dock 页签更多菜单按钮');
    } else {
      requireBoth(problems, 'B: Dock 页签更多菜单按钮', more);
      if (!/bindMenu\(this\.dockTabMenu\(index, tab\)/.test(more)) {
        problems.push('B: Dock 页签更多菜单 bindMenu 回退');
      }
    }
  }
  const dockPane = slice(ws, 'private DockPane(index: number) {', ['\n  @Builder']);
  if (!dockPane) {
    problems.push('B: 找不到 DockPane');
  } else {
    const controls = [
      ["desktopDockAdd-' + index", 'Dock 加页签按钮', /setDock\(this\.dockWithGuide/],
      ["(this.rightDock.panes.length === 2 ? 'desktopDockMerge-' : 'desktopDockSplit-') + index", 'Dock 分栏按钮', /splitDock\(\)|desktopDockMerge/],
      ['desktopDockFullscreen', 'Dock 全屏按钮', /toggleDockFullscreen\(\)/],
      ['desktopDockCollapse', 'Dock 收起按钮', /toggleRightDock\(\)/]
    ];
    for (const [anchor, label, keep] of controls) {
      const start = dockPane.indexOf(anchor);
      const seg = start < 0 ? '' : dockPane.slice(Math.max(0, start - 120), start + 700);
      if (!seg) {
        problems.push(`B: 找不到 ${label}`);
        continue;
      }
      requireBoth(problems, `B: ${label}`, seg);
      if (!keep.test(seg)) {
        problems.push(`B: ${label} 点击命令回退`);
      }
    }
  }
  const floatPane = slice(ws, 'private FloatingDockPane(panel: DesktopDockFloat) {', ['\n  @Builder']);
  if (!floatPane) {
    problems.push('B: 找不到 FloatingDockPane');
  } else {
    const seat = slice(floatPane, "}.width(31).height(30).padding(0).key('desktopDockFloatSeat-' + panel.tab.id)",
      ['\n          Button']);
    requireBoth(problems, 'B: 浮板返回按钮', seat);
    if (!/desktopDockSeatFloat/.test(seat)) { problems.push('B: 浮板返回命令回退'); }
    const close = slice(floatPane, "}.width(29).height(30).padding(0).key('desktopDockFloatClose-' + panel.tab.id)",
      ['\n        }.height(36)']);
    requireBoth(problems, 'B: 浮板关闭按钮', close);
    if (!/closeDockTab\(-1, panel\.tab\.id\)/.test(close)) { problems.push('B: 浮板关闭命令回退'); }
  }

  // C. Files 工具/搜索/树行。
  const files = src.files || '';
  const searchBar = slice(files, 'private SearchBar() {', ['private EmptyHintPopup()']);
  if (!searchBar) {
    problems.push('C: 找不到 Files SearchBar');
  } else {
    const tools = [
      ["key('desktopFileSearchSettingsToggle')", '搜索设置按钮'],
      ["key('desktopFileSearchHidden')", '隐藏文件按钮'],
      ["key('desktopFileSearchClear')", '清除搜索按钮']
    ];
    for (const [anchor, label] of tools) {
      const at = searchBar.indexOf(anchor);
      const seg = at < 0 ? '' : searchBar.slice(Math.max(0, at - 200), at + 800);
      if (!seg) { problems.push(`C: 找不到 Files ${label}`); continue; }
      requireBoth(problems, `C: Files ${label}`, seg);
    }
    if (!/desktopFileSearchSettingsToggle/.test(searchBar) || !/desktopFileSearchHidden/.test(searchBar)) {
      problems.push('C: Files 搜索工具键回退');
    }
  }
  const fileLine = slice(files, 'private FileLine(row: DesktopFileNavigatorRow) {', ['private FileNote(']);
  if (!fileLine) {
    problems.push('C: 找不到 Files FileLine');
  } else {
    requireBoth(problems, 'C: Files 文件树行', fileLine);
    if (!/\.focusable\(row\.openable\)\.tabIndex\(row\.openable \? 0 : -1\)/.test(fileLine)) {
      problems.push('C: Files 文件树行丢失按 row.openable 控制 focusable/tabIndex');
    }
    if (!/this\.fileRowBackground\(row\)/.test(fileLine) || !/this\.hoveredFileRow = row\.path/.test(fileLine)) {
      problems.push('C: Files 文件树行 hover/选中 wash 回退');
    }
  }
  const heading = slice(files, 'private FileContextHeading() {', ['private fileRowInk(']);
  if (!heading) {
    problems.push('C: 找不到 Files FileContextHeading');
  } else {
    requireBoth(problems, 'C: Files 标题行', heading);
    if (!/\.focusable\(true\)\.tabIndex\(0\)/.test(heading)) {
      problems.push('C: Files 标题行 focusable/tabIndex 语义回退');
    }
  }
  const previewTools = [
    ["key('desktopFilePreviewWrap')", '预览换行按钮'],
    ["key('desktopFilePreviewReload')", '预览刷新按钮'],
    ["key('desktopFilePreviewNavigatorToggle')", '预览导航开关'],
    ["key('desktopSearchToggle')", '搜索开关'],
    ["key('desktopFileSearchToggle')", '搜索开关'],
    ["key('desktopFileSearchRetry')", '搜索重试'],
    ["key('desktopFileSearchEmptyHint')", '搜索空态提示']
  ];
  for (const [anchor, label] of previewTools) {
    const at = files.indexOf(anchor);
    if (at < 0) { continue; }
    const seg = files.slice(Math.max(0, at - 350), at + 900);
    requireBoth(problems, `C: Files ${label}`, seg);
  }
  const closeAt = files.indexOf("desktop_files_close_panel");
  const headerClose = closeAt < 0 ? '' : files.slice(Math.max(0, closeAt - 350), closeAt + 250);
  requireBoth(problems, 'C: Files 关闭面板按钮', headerClose);
  if (!/onClick\(this\.onHide\)/.test(headerClose)) { problems.push('C: Files 关闭面板命令回退'); }
  const refreshAnchor = ".key('desktopFileListReload')";
  if (files.split(refreshAnchor).length !== 2) { problems.push('C: Files 刷新锚点不唯一'); }
  const headerRefresh = slice(files, refreshAnchor, ['if (!this.previewOnly)']);
  requireBoth(problems, 'C: Files 刷新按钮', headerRefresh);
  if (!/this\.refresh\(\)/.test(headerRefresh)) { problems.push('C: Files 刷新命令回退'); }

  // D. Browser 工具栏与 Go 焦点排除。
  const browser = src.browser || '';
  const tool = slice(browser, 'struct DesktopBrowserTool {', ['\n@Component']);
  if (!tool) {
    problems.push('D: 找不到 DesktopBrowserTool');
  } else {
    const build = slice(tool, 'build() {', ['\n}\n\n@Component']);
    requireBoth(problems, 'D: Browser 工具钮', build);
    if (!/\.focusable\(this\.shown && this\.usable\)/.test(build)) {
      problems.push('D: Browser 工具钮未按 shown && usable 排除 Hidden/禁用按钮（Go 可能进 Tab 序列）');
    }
    if (!/\.visibility\(this\.shown \? Visibility\.Visible : Visibility\.Hidden\)/.test(build)) {
      problems.push('D: Browser 工具钮 Visibility.Hidden 业务显隐回退');
    }
    if (!/\.accessibilityText\(this\.label\)\.enabled\(this\.usable\)\.onClick\(this\.activate\)/.test(build)) {
      problems.push('D: Browser 工具钮无障碍/禁用/点击命令回退');
    }
  }
  if (!/this\.addressFocused \? \$r\('app\.color\.desktop_state_business_primary'\)\s*:\s*\n?\s*\$r\('app\.color\.desktop_hairline_l2'\)/.test(browser)) {
    problems.push('D: Browser 地址框聚焦描边回退');
  }
  const restore = slice(browser, "Button($r('app.string.desktop_browser_restore')", ['\n          } else {']);
  requireBoth(problems, 'D: Browser 恢复按钮', restore);

  // E. QueueDock Action / header toggle。
  const queue = src.queue || '';
  const action = slice(queue, 'private Action(icon: Resource, label: Resource, key: string, enabled: boolean, action: () => void) {',
    ['\n  @Builder']);
  if (!action) {
    problems.push('E: 找不到 QueueDock Action');
  } else {
    requireBoth(problems, 'E: QueueDock Action', action);
    if (!/\.width\(28\)\.height\(28\)/.test(action) || !/this\.hoveredAction === key/.test(action) ||
      !/this\.working/.test(action) || !/\.onClick\(action\)/.test(action)) {
      problems.push('E: QueueDock Action 度量/hover/禁用/点击回退');
    }
  }
  const toggle = slice(queue, "}.key('desktopQueueToggle')", ['\n      }', '\n      if (this.listVisible()']);
  if (!toggle) {
    problems.push('E: 找不到 QueueDock header toggle');
  } else {
    requireBoth(problems, 'E: QueueDock header toggle', toggle);
    if (!/\.height\(36\)/.test(toggle) || !/this\.expanded = !this\.expanded/.test(toggle)) {
      problems.push('E: QueueDock header 高度或展开命令回退');
    }
  }

  // F. PluginsPane 分段页签（专用组件）/ 二级菜单 / R289 动态目录契约 / 按钮 / 可键控行。
  const plugins = src.plugins || '';
  const buttonCount = (plugins.match(/(?<![A-Za-z])Button\(/g) || []).length;
  const focusCount = (plugins.match(/\.focusBox\(desktopFocusBox\(\)\)/g) || []).length;
  if (buttonCount === 0) {
    problems.push('F: 找不到 PluginsPane Button');
  } else if (focusCount < buttonCount) {
    problems.push(`F: PluginsPane 仍有按钮未接 focusBox（Button ${buttonCount} / focusBox ${focusCount}）`);
  }
  const focusTouchCount = (plugins.match(/\.focusOnTouch\(false\)/g) || []).length;
  if (focusTouchCount < focusCount) {
    problems.push(`F: PluginsPane 有 focusBox 缺少配套 focusOnTouch(false)（${focusCount} vs ${focusTouchCount}）`);
  }
  const pluginAnchors = [
    [".key(MARKET_LABELS_ID)", '市场标签筛选'],
    [".key(MARKET_SORT_ID)", '市场排序'],
    [".key(MARKET_REFRESH_ID)", '市场刷新'],
    [".key(MARKET_MANAGE_ID)", '管理索引源'],
    ["'desktopPluginDiscoverCategory-' + id", '市场分类'],
    ["'desktopPluginBundle-' + row.id", '插件卡片'],
    [".key(this.settingsBasicCardId(scope))", '内置插件配置行'],
    [".key('desktopPluginRefresh')", '页头刷新'],
    [".key(INSTALL_TRIGGER_ID)", '添加插件']
  ];
  for (const [anchor, label] of pluginAnchors) {
    const at = plugins.indexOf(anchor);
    if (at < 0) { problems.push(`F: 找不到 PluginsPane ${label}`); continue; }
    const seg = plugins.slice(Math.max(0, at - 250), at + 800);
    if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(seg) || !/\.focusOnTouch\(false\)/.test(seg)) {
      problems.push(`F: PluginsPane ${label} 未接 focusBox/focusOnTouch(false)`);
    }
  }
  // R286 静态 + 动态：主页页签改为原版分段条；禁止回退旧 bindMenu 下拉，页签与二级菜单必须接共享环。
  const pluginTabs = src.pluginTabs || '';
  if (/\.bindMenu\(\[\s*\n\s*\{ value: \$r\('app\.string\.desktop_plugin_list_tab'\)/.test(plugins)) {
    problems.push('F: PluginsPane 页签下拉菜单回退');
  }
  if (!plugins.includes('this.PluginPageNavigation()') ||
    !/DesktopPluginPageTabs\(\{\s*\n\s*tabs: this\.pluginPageTabs\(\),\s*\n\s*selectedId: this\.pluginPageSelectedId\(\),\s*\n\s*tabsEnabled: !this\.busy,\s*\n\s*hoverPointer: this\.hoverPointer,\s*\n\s*trackWidth: this\.pluginTabTrackWidth\(\),\s*\n\s*containerWidth: this\.pluginPageContentWidth\(\)/.test(plugins)) {
    problems.push('F: PluginsPane 主页分段页签未接入 PluginPageNavigation / DesktopPluginPageTabs（tabsEnabled / trackWidth / containerWidth）');
  }
  const tabsAnchor = ".key(this.tabKey(tab.id)).id(this.tabKey(tab.id))";
  const tabsAt = pluginTabs.indexOf(tabsAnchor);
  if (tabsAt < 0) {
    problems.push('F: DesktopPluginPageTabs 找不到分段页签按钮');
  } else {
    const seg = pluginTabs.slice(tabsAt, tabsAt + 1100);
    if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(seg) || !/\.focusOnTouch\(false\)/.test(seg)) {
      problems.push('F: DesktopPluginPageTabs 分段页签未接 focusBox/focusOnTouch(false)');
    }
  }
  if (!/private TabButton\(tab: DesktopPluginPageTab\)/.test(pluginTabs) ||
    !/this\.isSelected\(tab\.id\)/.test(pluginTabs) || /IndicatorCell/.test(pluginTabs) ||
    /selected: boolean/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 选中块回退为 ForEach selected 快照或重复 indicator');
  }
  if (!/app\.color\.desktop_surface_label_primary/.test(pluginTabs) ||
    !/app\.color\.desktop_surface_label_secondary/.test(pluginTabs) ||
    /sys\.color\.font_(primary|secondary)/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 选中/hover 主题精确色回退');
  }
  if (!/Scroll\(this\.tabScroller\)/.test(pluginTabs) || !/\.scrollable\(ScrollDirection\.Horizontal\)/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 多标签窄窗横向滚动回退');
  }
  if ((pluginTabs.match(/ForEach\(/g) || []).length !== 1) {
    problems.push('F: DesktopPluginPageTabs 不应有重复 indicator / 按钮循环');
  }
  const enabledChangedAt = pluginTabs.indexOf('private tabsEnabledChanged(): void {');
  const enabledChangedEnd = pluginTabs.indexOf('\n  }', Math.max(0, enabledChangedAt));
  const enabledChangedBlock = enabledChangedAt >= 0 && enabledChangedEnd > enabledChangedAt ?
    pluginTabs.slice(enabledChangedAt, enabledChangedEnd) : '';
  if (!/@Prop @Watch\('tabsEnabledChanged'\) tabsEnabled: boolean = true;/.test(pluginTabs) || /@Prop\s+enabled\b/.test(pluginTabs) ||
    /^\s*enabled:\s*!this\.busy,/m.test(plugins)) {
    problems.push('F: DesktopPluginPageTabs 禁用属性必须为 tabsEnabled，避免与 ArkUI enabled 成员冲突');
  }
  if (!enabledChangedBlock.includes('if (!this.tabsEnabled') || !enabledChangedBlock.includes("this.hoveredId = '';")) {
    problems.push('F: DesktopPluginPageTabs tabsEnabledChanged 必须在禁用时清掉 hoveredId，避免禁用期间指针移开后残留 hover 视觉');
  }
  if (pluginTabs.includes('this.tabScroller.scrollTo(0, 0, false)') ||
    pluginTabs.includes('this.tabScroller.scrollTo(offset, 0, false)') ||
    !pluginTabs.includes('this.tabScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });') ||
    !pluginTabs.includes('this.tabScroller.scrollTo({ xOffset: offset, yOffset: 0, animation: false });')) {
    problems.push('F: DesktopPluginPageTabs scrollTo 必须使用无动效的 { xOffset, yOffset, animation: false } 对象参数');
  }
  if (!/@Prop @Watch\('trackWidthChanged'\) trackWidth: number/.test(pluginTabs) ||
    !/private trackWidthChanged\(\): void \{\s*\n\s*this\.scrollSelectedIntoView\(\);/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 未监听 trackWidth 变化重对齐滚动');
  }
  if (!/private tabItemKey\(tab: DesktopPluginPageTab\): string/.test(pluginTabs) ||
    !/return String\(tab\.id\.length\) \+ ':' \+ tab\.id \+ ':' \+ label;/.test(pluginTabs) ||
    !/=> this\.tabItemKey\(tab\)/.test(pluginTabs) ||
    !/private tabsSignature\(\): string/.test(pluginTabs) ||
    !/if \(signature === this\.tabsSigLast\) \{ return; \}/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 键/签名未含解析标签（@Builder 按值缓存或改名/切语言不刷新）');
  }
  if (!/@Prop @Watch\('containerWidthChanged'\) containerWidth: number = PAGE_TAB_MIN_WIDTH_BREAKPOINT;/.test(pluginTabs) ||
    !/const PAGE_TAB_MIN_WIDTH_BREAKPOINT: number = 372;/.test(pluginTabs) ||
    !/getMeasureUtils\(\)\.measureText\(/.test(pluginTabs) ||
    !/const minimum = this\.containerWidth >= PAGE_TAB_MIN_WIDTH_BREAKPOINT \? PAGE_TAB_MIN_WIDTH : 0;/.test(pluginTabs) ||
    !/Math\.ceil\(widest \* count\) \+ PAGE_TAB_PADDING_X \* 2 \* count \+ PAGE_TAB_INSET \* 2/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 未按原版 fit-content 实际标签测宽 / 372 断点 / 长标签等宽列（containerWidth 须响应式监听）');
  }
  // R310 针对性：选中项按当前滚动偏移最小位移；已完整可见不跳动、仅被裁切时滚动、长标签贴齐起点、宽度变化后重对齐。
  const tabScrollOffset = loadTabScrollOffset(pluginTabs);
  // 真实目录晚于初始布局到达时，首轮 @Watch 只看得到旧滚动范围。
  const afterResize = /\.onSizeChange\([^{}]+\{\s*if \(size\.width !== previous\.width\) \{ this\.scrollSelectedIntoView\(\); \}/g;
  if ((pluginTabs.match(afterResize) ?? []).length !== 2) {
    problems.push('F: 页签滚动区和内容行都应在实际宽度变化后再次检查可见性');
  }
  const scrollAt = pluginTabs.indexOf('private scrollSelectedIntoView(): void {');
  const scrollEnd = pluginTabs.indexOf('\n  @Builder', Math.max(0, scrollAt));
  const scrollBlock = scrollAt >= 0 && scrollEnd > scrollAt ? pluginTabs.slice(scrollAt, scrollEnd) : '';
  if (!/@Prop @Watch\('containerWidthChanged'\) containerWidth: number = PAGE_TAB_MIN_WIDTH_BREAKPOINT;/.test(pluginTabs) ||
    !/private containerWidthChanged\(\): void \{\s*\n\s*this\.scrollSelectedIntoView\(\);/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 未监听 containerWidth 变化重对齐滚动');
  }
  if (!scrollBlock ||
    !scrollBlock.includes('const current = this.currentScrollX();') ||
    !scrollBlock.includes('const offset = this.tabScrollOffset(index, count, content, viewport, current);') ||
    !scrollBlock.includes('if (Math.abs(offset - current) < 0.5) { return; }') ||
    /index \* \(content \/ count\)/.test(scrollBlock)) {
    problems.push('F: DesktopPluginPageTabs 选中对齐未按 currentOffset 最小位移（或回退为无条件 index*slot 跳动）');
  }
  if (!/private currentScrollX\(\): number \{[\s\S]*?this\.tabScroller\.currentOffset\(\)\.xOffset/.test(pluginTabs) ||
    !/\.onAppear\(\(\): void => \{ this\.scrollSelectedIntoView\(\); \}\)/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs 缺少当前滚动偏移读取或首次出现对齐');
  }
  if (!tabScrollOffset) {
    problems.push('F: DesktopPluginPageTabs 缺少可回放的最小位移几何 tabScrollOffset');
  } else {
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const behavior = [
      ['已完整可见页签保持当前位置（不横向跳动）', [1, 3, 720, 400, 100], 100],
      ['右侧被裁切只滚动到刚露出终点', [1, 3, 720, 400, 0], 80],
      ['左侧被裁切贴齐页签起点', [0, 3, 720, 400, 200], 0],
      ['选中中间项左侧被裁切贴齐起点', [1, 3, 720, 400, 320], 240],
      ['视口变窄后选中项被裁切最小位移', [2, 6, 720, 200, 0], 160],
      ['视口变宽后超界偏移回收并贴齐可见起点', [1, 3, 720, 800, 320], 0],
      ['长标签首项贴齐起点', [0, 2, 1200, 400, 100], 0],
      ['长标签后项贴齐起点且不被终点对齐吞掉', [1, 2, 1200, 400, 0], 600],
      ['长标签可达内容末端上限', [1, 2, 1200, 400, 800], 600],
      ['非法索引保持夹紧后的当前偏移', [-1, 3, 720, 400, 999], 320],
      ['空表保持夹紧后的当前偏移', [0, 0, 720, 400, -5], 0]
    ];
    for (const [name, args, want] of behavior) {
      let got = NaN;
      try { got = tabScrollOffset(...args); } catch (_) {}
      if (!Number.isFinite(got) || !near(got, want)) {
        problems.push(`F: DesktopPluginPageTabs 选中对齐行为不符：${name}（期望 ${want}，实得 ${got}）`);
      }
    }
  }
  const selectAt = pluginTabs.indexOf('private selectTabId(id: string): void {');
  const selectMoveAt = pluginTabs.indexOf('private moveSelectionByKey', Math.max(0, selectAt));
  const selectBlock = selectAt >= 0 && selectMoveAt > selectAt ? pluginTabs.slice(selectAt, selectMoveAt) : '';
  if (!selectBlock.includes('const index = this.indexOfTab(id);') || !selectBlock.includes('if (index < 0) { return; }') ||
    /selectIndex\(this\.indexOfTab\(id\)\)/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs selectTabId 未精确拒绝未知 id（indexOfTab -1 被 wrap 误选）');
  }
  const selectIndexAt = pluginTabs.indexOf('private selectIndex(index: number): void {');
  const selectIndexEnd = pluginTabs.indexOf('private selectTabId', Math.max(0, selectIndexAt));
  const selectIndexBlock = selectIndexAt >= 0 && selectIndexEnd > selectIndexAt ?
    pluginTabs.slice(selectIndexAt, selectIndexEnd) : '';
  if (!/this\.onSelect\(target\.id\);/.test(selectIndexBlock) || /target\.id !== this\.selectedId/.test(selectIndexBlock)) {
    problems.push('F: DesktopPluginPageTabs selectIndex 必须始终 onSelect(target.id)，二级页（运行中/配置）点已安装由父层 guard 判断');
  }
  if (/\bselectedIndex\(/.test(pluginTabs)) {
    problems.push('F: DesktopPluginPageTabs selectedIndex 与 indexOfTab 遍历重复');
  }
  const menuAnchor = ".key(PLUGIN_PAGE_MENU_ID).id(PLUGIN_PAGE_MENU_ID)";
  const menuAt = plugins.indexOf(menuAnchor);
  if (menuAt < 0) {
    problems.push('F: PluginsPane 找不到运行中 / 配置二级菜单入口');
  } else {
    const seg = plugins.slice(menuAt, menuAt + 900);
    if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(seg) || !/\.focusOnTouch\(false\)/.test(seg)) {
      problems.push('F: PluginsPane 二级菜单入口未接 focusBox/focusOnTouch(false)');
    }
    if (!/desktop_plugin_list_running/.test(plugins.slice(menuAt - 1400, menuAt + 1400)) ||
      !/desktop_plugin_settings_plugin_configuration/.test(plugins.slice(menuAt - 1400, menuAt + 1400))) {
      problems.push('F: PluginsPane 二级菜单丢失运行中 / 配置可达入口');
    }
  }
  if (!/import type \{ DesktopNativePluginManagerTab \} from '\.\/DesktopNativePluginSurface'/.test(plugins) ||
    !/onManagerTabs: this\.managerTabsSink\(\)/.test(plugins) ||
    !/managerTabsOnly: true/.test(plugins) || !/target: ''/.test(plugins) ||
    !/probeOnly: true/.test(plugins) || !/private ManagerTabDirectoryRead\(\)/.test(plugins)) {
    problems.push('F: PluginsPane 未按 R289 契约接入 onManagerTabs / 一次性只读 managerTabsOnly 槽');
  }
  const reservedAt = plugins.indexOf('private managerTabReserved(id: string): boolean {');
  const reservedEnd = plugins.indexOf('private cleanManagerTabs(', Math.max(0, reservedAt));
  const reservedBlock = reservedAt >= 0 && reservedEnd > reservedAt ? plugins.slice(reservedAt, reservedEnd) : '';
  if (!reservedBlock.includes("id === 'installed'") || /'(bundles|entries|settings|market)'/.test(reservedBlock)) {
    problems.push('F: managerTabReserved 应只过滤 installed，放行合法贡献 id（market/bundles/entries/settings）');
  }
  const contributedAt = plugins.indexOf('private contributedPageTabs(): DesktopPluginPageTab[] {');
  const contributedEnd = plugins.indexOf('private pluginPageTabs(', Math.max(0, contributedAt));
  const contributedBlock = contributedAt >= 0 && contributedEnd > contributedAt ?
    plugins.slice(contributedAt, contributedEnd) : '';
  if (!/tabs\.push\(\{ id: this\.managerTabPageId\(entry\.id\), label: entry\.label \}\)/.test(contributedBlock) ||
    !/if \(entry\.id === 'discover'\)/.test(contributedBlock)) {
    problems.push('F: contributedPageTabs 未对非 discover 贡献 id 走 manager-tab: 映射并只用真实 label');
  }
  const acceptAt = plugins.indexOf('private acceptManagerTabs(');
  const acceptEnd = plugins.indexOf('private fallbackFromManagerTab(', Math.max(0, acceptAt));
  const acceptBlock = acceptAt >= 0 && acceptEnd > acceptAt ? plugins.slice(acceptAt, acceptEnd) : '';
  if (!/host === undefined \|\| this\.host !== host/.test(acceptBlock) || !/session !== this\.managerTabSession/.test(acceptBlock) ||
    !/epoch !== this\.slotPluginEpoch/.test(acceptBlock) ||
    !/readToken !== 0 && \(!this\.managerTabReadActive \|\| readToken !== this\.managerTabReadToken\)/.test(acceptBlock)) {
    problems.push('F: acceptManagerTabs 旧 host / session / epoch / readToken 守卫回退');
  }
  if (!/const clean = this\.cleanManagerTabs\(tabs\);\s*\n\s*this\.managerTabLedger = clean;\s*\n\s*this\.managerTabDirectoryEpoch = epoch;/.test(acceptBlock) ||
    /clean\.length === 0/.test(acceptBlock)) {
    problems.push('F: PluginsPane 未对完成态权威目录（含首次空数组）在同一 epoch 立即刷新清理');
  }
  if (/MANAGER_TAB_RECONCILE_DELAY_MS|managerTabReconcileTimer|managerTabPendingLedger|pendingManagerTabs|commitPendingManagerTabs|cancelPendingManagerTabs/.test(plugins) ||
    !/MANAGER_TAB_READ_TIMEOUT_MS/.test(plugins)) {
    problems.push('F: PluginsPane 残留 1.2s 稳定窗 / 多余目录缓存或 timer');
  }
  if (/contributedPageTabs\(\): DesktopPluginPageTab\[\] \{\s*\n\s*return \[/.test(plugins)) {
    problems.push('F: PluginsPane 伪造静态 contributedPageTabs 回退');
  }

  // R291 针对性：TabButton 圆角必须由 .border({ radius }) 承载，不能先 borderRadius 再被 .border 覆盖；
  // contributions 为空时隐藏单段条，但保留二级菜单；仅二级页（entries/settings）显示「已安装」作为返回入口。
  const tabButtonAt = pluginTabs.indexOf('private TabButton(tab: DesktopPluginPageTab) {');
  const tabButtonEnd = pluginTabs.indexOf('\n  build() {', Math.max(0, tabButtonAt));
  const tabButtonBlock = tabButtonAt >= 0 && tabButtonEnd > tabButtonAt ? pluginTabs.slice(tabButtonAt, tabButtonEnd) : '';
  const tabBorderAt = tabButtonBlock.indexOf('.border({');
  const tabBorderEnd = tabBorderAt >= 0 ? tabButtonBlock.indexOf('})', tabBorderAt) : -1;
  const tabBorderBlock = tabBorderAt >= 0 && tabBorderEnd > tabBorderAt ? tabButtonBlock.slice(tabBorderAt, tabBorderEnd + 2) : '';
  if (!tabButtonBlock) {
    problems.push('F: DesktopPluginPageTabs 找不到 TabButton');
  } else if (!/\bradius:\s*Radius\.M\b/.test(tabBorderBlock) || /\.borderRadius\(Radius\.M\)/.test(tabButtonBlock)) {
    problems.push('F: DesktopPluginPageTabs TabButton 圆角必须写入 .border({ radius: Radius.M })，不得前置 borderRadius 被 .border 覆盖');
  }
  if (!/width:\s*this\.isSelected\(tab\.id\)\s*\?\s*DESKTOP_HAIRLINE_BORDER\s*:\s*0/.test(tabBorderBlock) ||
    !/color:\s*this\.isSelected\(tab\.id\)\s*\?\s*\$r\('app\.color\.desktop_hairline_l3'\)\s*:\s*Color\.Transparent/.test(tabBorderBlock)) {
    problems.push('F: DesktopPluginPageTabs 选中态 0.5 hairline_l3 边框回退');
  }
  const shownAt = plugins.indexOf('private pluginPageTabsShown(): boolean {');
  const shownEnd = plugins.indexOf('private pluginPageContentWidth(', Math.max(0, shownAt));
  const shownBlock = shownAt >= 0 && shownEnd > shownAt ? plugins.slice(shownAt, shownEnd) : '';
  if (!shownBlock.includes('return this.hasContributedPageTabs() ||') ||
    !shownBlock.includes("this.tab === 'entries'") || !shownBlock.includes("this.tab === 'settings'")) {
    problems.push('F: pluginPageTabsShown 必须在 contributions 为空时隐藏单段条，并仅在二级页（entries/settings）保留已安装入口');
  }
  const hasContribAt = plugins.indexOf('private hasContributedPageTabs(): boolean {');
  const hasContribEnd = plugins.indexOf('private pluginPageContentWidth(', Math.max(0, hasContribAt));
  const hasContribBlock = hasContribAt >= 0 && hasContribEnd > hasContribAt ?
    plugins.slice(hasContribAt, hasContribEnd) : '';
  if (!hasContribBlock ||
    !hasContribBlock.includes('if (!this.hasThirdPartyBundles() || this.managerTabDirectoryEpoch < 0) { return true; }') ||
    !hasContribBlock.includes('return this.managerTabLedger.length > 0;') ||
    /this\.contributedPageTabs\(/.test(shownBlock) || /this\.contributedPageTabs\(/.test(hasContribBlock)) {
    problems.push('F: hasContributedPageTabs/pluginPageTabsShown 必须无分配地按第三方包 / 目录 epoch / ledger 判定，不得每次重绘分配 contributedPageTabs()');
  }
  // R312：页签行只在 pluginPageTabsShown() 时渲染（单次判定，无重复嵌套）；无贡献页签时
  // PluginSecondaryMenu 只在页头 PageHeader 显示（entries/settings 仍保留「已安装」返回），页签行尾菜单仅在
  // hasContributedPageTabs() 时渲染；一次性只读 DirectoryRead 常驻根布局 overlay，不随页签行隐藏被卸载。
  const pageNavAt = plugins.indexOf('private PluginPageNavigation() {');
  const pageNavEnd = plugins.indexOf('\n  build() {', Math.max(0, pageNavAt));
  const pageNavBlock = pageNavAt >= 0 && pageNavEnd > pageNavAt ? plugins.slice(pageNavAt, pageNavEnd) : '';
  const shownChecks = (pageNavBlock.match(/if \(this\.pluginPageTabsShown\(\)\)/g) || []).length;
  if (!pageNavBlock ||
    !pageNavBlock.includes('if (this.pluginPageTabsVisible())') ||
    shownChecks !== 1 ||
    !/if \(this\.pluginPageTabsShown\(\)\) \{\s*\n\s*Stack\(\{ alignContent: Alignment\.TopStart \}\) \{\s*\n\s*Row\(\{ space: PLUGIN_PAGE_MENU_GAP \}\) \{\s*\n\s*DesktopPluginPageTabs\(\{/.test(pageNavBlock) ||
    !/if \(this\.hasContributedPageTabs\(\)\) \{\s*\n\s*this\.PluginSecondaryMenu\(\)/.test(pageNavBlock) ||
    /ManagerTabDirectoryRead/.test(pageNavBlock)) {
    problems.push('F: PluginPageNavigation 必须单次 pluginPageTabsShown() 判定、仅在 hasContributedPageTabs() 时渲染页签行尾 PluginSecondaryMenu，且不把一次性 DirectoryRead 绑在隐藏页签行内');
  }
  const headerAt = plugins.indexOf('private PageHeader() {');
  const headerEnd = plugins.indexOf('private detailBarTitle(', Math.max(0, headerAt));
  const headerBlock = headerAt >= 0 && headerEnd > headerAt ? plugins.slice(headerAt, headerEnd) : '';
  if (!headerBlock) {
    problems.push('F: 找不到 PluginsPane PageHeader');
  } else {
    if (!/if \(!this\.hasContributedPageTabs\(\)\) \{\s*\n\s*this\.PluginSecondaryMenu\(\)/.test(headerBlock) ||
      !/Row\(\{ space: 16 \}\) \{\s*\n\s*if \(!this\.headerCompact\(\)\) \{\s*\n\s*this\.VersionScanNote\(\)/.test(headerBlock)) {
      problems.push('F: PageHeader 无贡献页签时必须只在页头渲染 PluginSecondaryMenu，且工具栏列间距 16vp');
    }
    if (/sys\.color\.font_(primary|secondary)/.test(headerBlock) ||
      !headerBlock.includes("$r('app.color.desktop_surface_label_primary')") ||
      !headerBlock.includes("$r('app.color.desktop_surface_label_secondary')")) {
      problems.push('F: PageHeader 标题/介绍/刷新必须使用 label-primary / label-secondary 精确色');
    }
    const headerCompactAt = plugins.indexOf('private headerCompact(): boolean {');
    const headerCompactEnd = plugins.indexOf('\n  }', Math.max(0, headerCompactAt));
    const headerCompactBlock = headerCompactAt >= 0 && headerCompactEnd > headerCompactAt ? plugins.slice(headerCompactAt, headerCompactEnd) : '';
    if (!/return this\.pluginPageContentWidth\(\) < PLUGIN_HEADER_COMPACT_WIDTH;/.test(headerCompactBlock) ||
      /paneWidth/.test(headerCompactBlock)) {
      problems.push('F: headerCompact 必须按 pluginPageContentWidth() < PLUGIN_HEADER_COMPACT_WIDTH 判定（原版 .pageBar 容器断点），不得用 paneWidth');
    }
    const infoAt = plugins.indexOf("key('desktopPluginPageInfo')");
    const infoSeg = infoAt < 0 ? '' : plugins.slice(Math.max(0, infoAt - 300), infoAt + 1100);
    if (!infoSeg ||
      !/\.backgroundColor\(this\.infoHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(infoSeg) ||
      !/\.onHover\(\(isHover: boolean\): void => \{ this\.infoHovered = isHover; \}\)/.test(infoSeg) ||
      !/\.focusOnTouch\(false\)/.test(infoSeg) || !/this\.pageInfoOpen = !this\.pageInfoOpen/.test(infoSeg)) {
      problems.push('F: PageHeader info 按钮 hover 只能叠加 desktop_surface_hover，并保留焦点环与点击交互');
    }
  }
  const introAt = plugins.indexOf("key('desktopPluginPageIntro')");
  const introSeg = introAt < 0 ? '' : plugins.slice(Math.max(0, introAt - 120), introAt + 260);
  if (!introSeg || !introSeg.includes("$r('app.color.desktop_surface_label_secondary')") || /sys\.color\.font_(primary|secondary)/.test(introSeg)) {
    problems.push('F: PageHeader 标题/介绍/刷新必须使用 label-primary / label-secondary 精确色');
  }
  const buildAt = plugins.indexOf('\n  build() {');
  const buildBlock = buildAt >= 0 ? plugins.slice(buildAt) : '';
  if (!/\.overlay\(this\.ManagerTabDirectoryRead\(\)/.test(buildBlock)) {
    problems.push('F: 一次性只读 ManagerTabDirectoryRead 必须常驻挂在根布局 overlay 上，不能因无贡献页签隐藏页签行而被卸载');
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8');
  }
  return out;
}

function mutate(sources, key, from, to) {
  if (!sources[key] || !sources[key].includes(from)) {
    throw new Error(`变异锚点未命中（${key}）：${from}`);
  }
  return { ...sources, [key]: sources[key].replace(from, to) };
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(`❌ ${p}`);
  process.exit(1);
}
console.log('PASS focus-ring-2：Dock 页签/控制、Files 工具与树行、Browser 工具/Go、Queue Action/header、Plugins 页签/按钮均接共享 2px 内缩焦点环。');

if (process.argv.includes('--self-test')) {
  const arms = [
    ['Workspace 去掉 import', () => mutate(texts, 'workspace',
      "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';", ''), /DesktopWorkspace 未导入/],
    ['Dock chip 去掉 focusBox', () => mutate(texts, 'workspace',
      "          .constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)",
      "          .constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })"), /Dock 页签 chip.*focusBox/],
    ['Dock chip 去掉 focusOnTouch(false)', () => mutate(texts, 'workspace',
      "          .constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)",
      "          .constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })\n          .focusBox(desktopFocusBox())"), /Dock 页签 chip.*focusOnTouch/],
    ['Dock 关闭按钮去掉 focusBox', () => mutate(texts, 'workspace',
      ".hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)\n            .focusOnTouch(false)"), /Dock 关闭按钮.*focusBox/],
    ['Dock chip 激活/安静标签字色回退', () => mutate(texts, 'workspace',
      '.fontColor(this.dockTabInkColor(index, tab.id))',
      ".fontColor($r('app.color.desktop_surface_label_secondary'))"), /激活\/安静标签字色/],
    ['Dock 墨色 helper 丢 quiet', () => mutate(texts, 'workspace',
      'return this.rightDock.panes[index]?.active === tabId || this.dockTabQuiet(index, tabId) ?',
      'return this.rightDock.panes[index]?.active === tabId ?'), /激活\/安静标签字色/],
    ['Dock 外层 Row 受控 wash 回退', () => mutate(texts, 'workspace',
      "      .backgroundColor(this.dockTabQuiet(index, tab.id) ? Color.Transparent :\n        this.dockTabHovered(index, tab.id) ? $r('app.color.desktop_surface_hover') :\n        this.rightDock.panes[index]?.active === tab.id ? $r('app.color.desktop_dock_tab_active') : Color.Transparent)",
      "      .backgroundColor(Color.Transparent)"), /外层 Row 受控 wash/],
    ['Dock 外层 Row 悬停路由回退', () => mutate(texts, 'workspace',
      ".onHover((hovered: boolean): void => { this.dockTabRowHover(index, tab.id, hovered); })",
      ".onHover((): void => {})"), /外层 Row 受控 wash/],
    ['Dock chip 焦点路由回退', () => mutate(texts, 'workspace',
      "          .onFocus((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, true); })\n          .onBlur((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, false); })",
      "          .onFocus((): void => {}).onBlur((): void => {})"), /chip 焦点路由/],
    ['DockTab 焦点路由 helper 回退', () => mutate(texts, 'workspace',
      "return focused === 'dockTab-' + index + '-' + tabId || focused === 'dockClose-' + index + '-' + tabId ||",
      "return focused === '' ||"), /helper 回退/],
    ['Dock 分栏按钮去掉 focusBox', () => mutate(texts, 'workspace',
      ".height(28).width(28).padding(0).borderRadius(8)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            // WebUI SidebarRight.module.css:174-178：图标钮 hover 用 interactive-bg-hover 填充。\n            .backgroundColor(this.chromeHoverFill('dockSplit-' + index))",
      ".height(28).width(28).padding(0).borderRadius(8)\n            // WebUI SidebarRight.module.css:174-178：图标钮 hover 用 interactive-bg-hover 填充。\n            .backgroundColor(this.chromeHoverFill('dockSplit-' + index))"), /Dock 分栏按钮.*focusBox/],
    ['Dock 浮板关闭按钮去掉 focusBox', () => mutate(texts, 'workspace',
      ".width(29).height(30).padding(0).key('desktopDockFloatClose-' + panel.tab.id)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".width(29).height(30).padding(0).key('desktopDockFloatClose-' + panel.tab.id)"), /浮板关闭按钮.*focusBox/],
    ['Files 去掉 import', () => mutate(texts, 'files',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopFilesPane 未导入/],
    ['Files 搜索设置去掉 focusBox', () => mutate(texts, 'files',
      ".onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })\n        .focusBox(desktopFocusBox()).focusOnTouch(false).onClick",
      ".onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })\n        .focusOnTouch(false).onClick"), /搜索设置按钮.*focusBox/],
    ['Files 树行去掉 focusBox', () => mutate(texts, 'files',
      ".focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusOnTouch(false)"), /文件树行.*focusBox/],
    ['Files 树行放开不可打开行', () => mutate(texts, 'files',
      ".focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)"), /focusable\/tabIndex/],
    ['Files 标题行去掉 focusBox', () => mutate(texts, 'files',
      ".focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)\n        .key('desktopFileContextHeading-' + this.headerFileTarget().key)",
      ".focusable(true).tabIndex(0).focusOnTouch(false)\n        .key('desktopFileContextHeading-' + this.headerFileTarget().key)"), /标题行.*focusBox/],
    ['Files 关闭按钮去掉 focusBox', () => mutate(texts, 'files',
      "}.width(32).padding(0)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r('app.string.desktop_files_close_panel'))",
      "}.width(32).padding(0)\n          .accessibilityText($r('app.string.desktop_files_close_panel'))"), /关闭面板按钮.*focusBox/],
    ['Browser 去掉 import', () => mutate(texts, 'browser',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopBrowserPane 未导入/],
    ['Browser 工具钮去掉 focusBox', () => mutate(texts, 'browser',
      ".hoverEffect(HoverEffect.None)\n      .focusBox(desktopFocusBox()).focusOnTouch(false)\n      // Visibility.Hidden",
      ".hoverEffect(HoverEffect.None)\n      // Visibility.Hidden"), /Browser 工具钮.*focusBox/],
    ['Browser Go 丢掉 focusable 排除', () => mutate(texts, 'browser',
      "      .focusable(this.shown && this.usable)\n", ''), /排除 Hidden/],
    ['Browser 工具钮丢掉 Visible/Hidden 显隐', () => mutate(texts, 'browser',
      ".visibility(this.shown ? Visibility.Visible : Visibility.Hidden)", ".visibility(Visibility.Visible)"), /Visibility\.Hidden/],
    ['Browser 恢复按钮去掉 focusBox', () => mutate(texts, 'browser',
      ".key('desktopBrowserRestore').focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".key('desktopBrowserRestore')"), /恢复按钮.*focusBox/],
    ['Queue 去掉 import', () => mutate(texts, 'queue',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopQueueDock 未导入/],
    ['Queue Action 去掉 focusBox', () => mutate(texts, 'queue',
      ".key(key).width(28).height(28).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".key(key).width(28).height(28).padding(0).focusOnTouch(false)"), /QueueDock Action.*focusBox/],
    ['Queue toggle 去掉 focusBox', () => mutate(texts, 'queue',
      ".borderRadius(Radius.M).focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.interactionActive())",
      ".borderRadius(Radius.M).focusOnTouch(false).enabled(!this.interactionActive())"), /header toggle.*focusBox/],
    ['Plugins 去掉 import', () => mutate(texts, 'plugins',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopPluginsPane 未导入/],
    ['Plugins 分段页签去掉 focusBox', () => mutate(texts, 'pluginTabs',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n    .stateEffect(false).hoverEffect(HoverEffect.None)\n    .accessibilitySelected(this.isSelected(tab.id))",
      ".focusOnTouch(false)\n    .stateEffect(false).hoverEffect(HoverEffect.None)\n    .accessibilitySelected(this.isSelected(tab.id))"), /分段页签.*focusBox/],
    ['Plugins 分段页签主题色回退', () => mutate(texts, 'pluginTabs',
      "$r('app.color.desktop_surface_label_primary')", "$r('sys.color.font_primary')"), /主题精确色/],
    ['Plugins 分段页签横向滚动回退', () => mutate(texts, 'pluginTabs',
      ".scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).edgeEffect(EdgeEffect.None)",
      ".scrollBar(BarState.Off).edgeEffect(EdgeEffect.None)"), /横向滚动/],
    ['Plugins 分段页签键丢标签（按值缓存）', () => mutate(texts, 'pluginTabs',
      "}, (tab: DesktopPluginPageTab): string => this.tabItemKey(tab))",
      "}, (tab: DesktopPluginPageTab): string => tab.id)"), /键\/签名未含解析标签/],
    ['Plugins 分段页签未知 id 误选', () => mutate(texts, 'pluginTabs',
      "const index = this.indexOfTab(id);\n    if (index < 0) { return; }\n    this.selectIndex(index);",
      "this.selectIndex(this.indexOfTab(id));"), /indexOfTab -1/],
    ['Plugins 二级页点已安装被子层拦截', () => mutate(texts, 'pluginTabs',
      "    this.onSelect(target.id);",
      "    if (target.id !== this.selectedId) { this.onSelect(target.id); }"), /selectIndex 必须始终 onSelect/],
    ['Plugins 分段页签 enabled 成员冲突', () => mutate(texts, 'plugins',
      "tabsEnabled: !this.busy,", "enabled: !this.busy,"), /tabsEnabled/],
    ['Plugins 分段页签 scrollTo 旧签名', () => mutate(texts, 'pluginTabs',
      "this.tabScroller.scrollTo({ xOffset: offset, yOffset: 0, animation: false });",
      "this.tabScroller.scrollTo(offset, 0, false);"), /scrollTo/],
    ['Plugins 分段页签未监听 trackWidth', () => mutate(texts, 'pluginTabs',
      "@Prop @Watch('trackWidthChanged') trackWidth: number = PAGE_TAB_MIN_WIDTH;",
      "@Prop trackWidth: number = PAGE_TAB_MIN_WIDTH;"), /trackWidth/],
    ['Plugins 分段页签按实际标签测宽回退', () => mutate(texts, 'pluginTabs',
      "const PAGE_TAB_MIN_WIDTH_BREAKPOINT: number = 372;",
      "const PAGE_TAB_MIN_WIDTH_BREAKPOINT: number = 240;"), /372 断点/],
    ['Plugins 分段页签父重渲染重置滚动', () => mutate(texts, 'pluginTabs',
      "const signature = this.tabsSignature();\n    if (signature === this.tabsSigLast) { return; }",
      "const signature = this.tabsSignature();"), /键\/签名未含解析标签/],
    ['Plugins 分段页签未监听 containerWidth', () => mutate(texts, 'pluginTabs',
      "@Prop @Watch('containerWidthChanged') containerWidth: number = PAGE_TAB_MIN_WIDTH_BREAKPOINT;",
      "@Prop containerWidth: number = PAGE_TAB_MIN_WIDTH_BREAKPOINT;"), /containerWidth/],
    ['Plugins 分段页签 containerWidth 变化不重对齐', () => mutate(texts, 'pluginTabs',
      "  private containerWidthChanged(): void {\n    this.scrollSelectedIntoView();\n  }",
      "  private containerWidthChanged(): void {\n  }"), /containerWidth/],
    ['Plugins 分段页签已可见选择仍跳动', () => mutate(texts, 'pluginTabs',
      "    let target = current;", "    let target = 0;"), /最小位移|行为不符/],
    ['Plugins 分段页签裁切项回退贴齐起点', () => mutate(texts, 'pluginTabs',
      "      target = end - viewport;", "      target = start;"), /行为不符|最小位移/],
    ['Plugins 分段页签长标签回退终点对齐', () => mutate(texts, 'pluginTabs',
      "    if (end - start >= viewport || start < current) {", "    if (start < current) {"), /行为不符/],
    ['Plugins 分段页签忽略当前滚动偏移', () => mutate(texts, 'pluginTabs',
      "      const x: number = this.tabScroller.currentOffset().xOffset;", "      const x: number = 0;"), /缺少当前滚动偏移|最小位移/],
    ['Plugins 分段页签已可见时仍调用 scrollTo', () => mutate(texts, 'pluginTabs',
      "    if (Math.abs(offset - current) < 0.5) { return; }\n", ""), /最小位移/],
    ['Plugins 分段页签宽度变大不回收偏移', () => mutate(texts, 'pluginTabs',
      "    return Math.max(0, Math.min(maxOffset, target));", "    return target;"), /行为不符/],
    ['Plugins 分段页签首次出现不对齐', () => mutate(texts, 'pluginTabs',
      "      .onAppear((): void => { this.scrollSelectedIntoView(); })\n", ""), /首次出现/],
    ['Plugins 合法贡献 id 误过滤', () => mutate(texts, 'plugins',
      "return id.length === 0 || id !== id.trim() || id === 'installed';",
      "return id.length === 0 || id !== id.trim() || id === 'installed' || id === 'market';"), /合法贡献 id/],
    ['Plugins 完成态空目录被忽略', () => mutate(texts, 'plugins',
      "const clean = this.cleanManagerTabs(tabs);\n    this.managerTabLedger = clean;",
      "const clean = this.cleanManagerTabs(tabs);\n    if (clean.length === 0) { return; }\n    this.managerTabLedger = clean;"), /完成态权威目录/],
    ['Plugins 残留稳定窗目录缓存', () => mutate(texts, 'plugins',
      "this.managerTabReadKey = '';\n  }\n\n  private syncManagerTabsForCatalog",
      "this.managerTabReadKey = '';\n    this.managerTabPendingLedger = undefined;\n  }\n\n  private syncManagerTabsForCatalog"), /稳定窗/],
    ['Plugins 二级菜单去掉 focusBox', () => mutate(texts, 'plugins',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n    .stateEffect(false).hoverEffect(HoverEffect.None)\n    .accessibilityText($r('app.string.desktop_plugin_page_more_menu'))",
      ".focusOnTouch(false)\n    .stateEffect(false).hoverEffect(HoverEffect.None)\n    .accessibilityText($r('app.string.desktop_plugin_page_more_menu'))"), /二级菜单入口.*focusBox/],
    ['Plugins 一次性只读槽回退', () => mutate(texts, 'plugins',
      "managerTabsOnly: true,\n          probeOnly: true,", "managerTabsOnly: false,\n          probeOnly: true,"), /R289 契约/],
    ['Plugins 可键控排序去掉 focusBox', () => mutate(texts, 'plugins',
      ".focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)\n          .constraintSize({ maxWidth: Math.max(1, Math.min(220, this.paneWidth - 40)) })",
      ".focusable(true).tabIndex(0)\n          .constraintSize({ maxWidth: Math.max(1, Math.min(220, this.paneWidth - 40)) })"), /市场排序.*focusBox|Button.*focusBox/],
    ['Plugins 插件卡片去掉 focusBox', () => mutate(texts, 'plugins',
      ".id(this.bundleCardId(row.id)).focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".id(this.bundleCardId(row.id))"), /插件卡片.*focusBox|Button.*focusBox/],
    ['Plugins 页签圆角漏写 border.radius', () => mutate(texts, 'pluginTabs',
      "      color: this.isSelected(tab.id) ? $r('app.color.desktop_hairline_l3') : Color.Transparent,\n      radius: Radius.M\n    })",
      "      color: this.isSelected(tab.id) ? $r('app.color.desktop_hairline_l3') : Color.Transparent\n    })"), /圆角必须写入/],
    ['Plugins 页签圆角回退为前置 borderRadius', () => mutate(texts, 'pluginTabs',
      "    .backgroundColor(this.isSelected(tab.id) ? $r('app.color.desktop_surface_layer3') : Color.Transparent)\n    .border({\n      width: this.isSelected(tab.id) ? DESKTOP_HAIRLINE_BORDER : 0,\n      color: this.isSelected(tab.id) ? $r('app.color.desktop_hairline_l3') : Color.Transparent,\n      radius: Radius.M\n    })",
      "    .borderRadius(Radius.M)\n    .backgroundColor(this.isSelected(tab.id) ? $r('app.color.desktop_surface_layer3') : Color.Transparent)\n    .border({\n      width: this.isSelected(tab.id) ? DESKTOP_HAIRLINE_BORDER : 0,\n      color: this.isSelected(tab.id) ? $r('app.color.desktop_hairline_l3') : Color.Transparent\n    })"), /圆角必须写入/],
    ['Plugins 页签选中态边框丢失', () => mutate(texts, 'pluginTabs',
      "      width: this.isSelected(tab.id) ? DESKTOP_HAIRLINE_BORDER : 0,",
      "      width: 0,"), /选中态 0\.5 hairline_l3 边框回退/],
    ['Plugins 单段条无条件显示', () => mutate(texts, 'plugins',
      "    return this.hasContributedPageTabs() || this.tab === 'entries' || this.tab === 'settings';",
      "    return true;"), /pluginPageTabsShown/],
    ['Plugins 二级页丢已安装返回入口', () => mutate(texts, 'plugins',
      "    return this.hasContributedPageTabs() || this.tab === 'entries' || this.tab === 'settings';",
      "    return this.hasContributedPageTabs();"), /pluginPageTabsShown/],
    ['Plugins 页签显隐判定重复分配数组', () => mutate(texts, 'plugins',
      "    return this.managerTabLedger.length > 0;",
      "    return this.contributedPageTabs().length > 0;"), /无分配地/],
    ['Plugins 无分配判定漏掉未拿到目录过渡', () => mutate(texts, 'plugins',
      "    if (!this.hasThirdPartyBundles() || this.managerTabDirectoryEpoch < 0) { return true; }",
      "    if (!this.hasThirdPartyBundles()) { return true; }"), /无分配地/],
    ['Plugins 禁用页签不清残留 hover', () => mutate(texts, 'pluginTabs',
      "    if (!this.tabsEnabled && this.hoveredId.length > 0) { this.hoveredId = ''; }",
      "    if (false) { this.hoveredId = ''; }"), /tabsEnabledChanged/],
    ['Plugins 禁用属性丢 Watch', () => mutate(texts, 'pluginTabs',
      "@Prop @Watch('tabsEnabledChanged') tabsEnabled: boolean = true;",
      "@Prop tabsEnabled: boolean = true;"), /tabsEnabled/],
    ['Plugins 页签行绕过单段隐藏条件', () => mutate(texts, 'plugins',
      "      if (this.pluginPageTabsShown()) {\n        Stack({ alignContent: Alignment.TopStart }) {",
      "      if (true) {\n        Stack({ alignContent: Alignment.TopStart }) {"), /PluginPageNavigation 必须/],
    ['Plugins 无贡献时页签行仍渲染二级菜单', () => mutate(texts, 'plugins',
      "            if (this.hasContributedPageTabs()) {\n              this.PluginSecondaryMenu()",
      "            if (true) {\n              this.PluginSecondaryMenu()"), /PluginPageNavigation 必须/],
    ['Plugins 重复嵌套 pluginPageTabsShown 判定', () => mutate(texts, 'plugins',
      "          Row({ space: PLUGIN_PAGE_MENU_GAP }) {\n            DesktopPluginPageTabs({",
      "          Row({ space: PLUGIN_PAGE_MENU_GAP }) {\n            if (this.pluginPageTabsShown()) {\n            DesktopPluginPageTabs({"), /PluginPageNavigation 必须/],
    ['Plugins 一次性只读槽回退到隐藏页签行内', () => mutate(texts, 'plugins',
      "    .overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart })",
      "    .overlay(this.PluginSecondaryMenu(), { align: Alignment.TopStart })"), /ManagerTabDirectoryRead 必须常驻/],
    ['Plugins 页签行内挂 DirectoryRead', () => mutate(texts, 'plugins',
      "          }.width('100%').alignItems(VerticalAlign.Center)\n        }\n        .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH })",
      "          }.width('100%').alignItems(VerticalAlign.Center)\n          this.ManagerTabDirectoryRead()\n        }\n        .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH })"), /PluginPageNavigation 必须/],
    ['Plugins 无贡献页签时页头丢二级菜单', () => mutate(texts, 'plugins',
      "        if (!this.hasContributedPageTabs()) {\n          this.PluginSecondaryMenu()",
      "        if (!this.pluginPageTabsShown()) {\n          this.PluginSecondaryMenu()"), /PageHeader 无贡献页签时/],
    ['Plugins 工具栏列间距回退 8vp', () => mutate(texts, 'plugins',
      "      Row({ space: 16 }) {\n        if (!this.headerCompact()) {\n          this.VersionScanNote()",
      "      Row({ space: 8 }) {\n        if (!this.headerCompact()) {\n          this.VersionScanNote()"), /工具栏列间距 16vp/],
    ['Plugins 介绍字色回退系统 token', () => mutate(texts, 'plugins',
      "                .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_surface_label_secondary')).flexShrink(1) // token-exempt: WebUI parity lineHeight",
      "                .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_secondary')).flexShrink(1) // token-exempt: WebUI parity lineHeight"), /label-primary/],
    ['Plugins headerCompact 回退 paneWidth', () => mutate(texts, 'plugins',
      "    return this.pluginPageContentWidth() < PLUGIN_HEADER_COMPACT_WIDTH;",
      "    return this.paneWidth < PLUGIN_HEADER_COMPACT_WIDTH;"), /headerCompact 必须按/],
    ['Plugins info hover 未叠 desktop_surface_hover', () => mutate(texts, 'plugins',
      "                .backgroundColor(this.infoHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      "                .backgroundColor(Color.Transparent)"), /info 按钮 hover/]
  ];

  let bad = 0;
  for (const [name, run, expect] of arms) {
    let mutated;
    try {
      mutated = run();
    } catch (error) {
      console.error(`❌ 自检：变异锚点未命中（${name}）：${error instanceof Error ? error.message : String(error)}`);
      bad++;
      continue;
    }
    const found = judge(mutated);
    const red = found.length > 0 && found.some((p) => expect.test(p));
    console.log(`  ${red ? '✅' : '❌'} ${name} → ${red ? `判红（${found.length} 项）` : '未判红（门禁没牙）'}`);
    if (!red) bad++;
  }
  if (bad > 0) process.exit(3);
  console.log(`自检通过：${arms.length} 个变异体全部判红。`);
}
