#!/usr/bin/env node
/**
 * 门禁：Hero 工作区选择器 1:1 度量 / 状态（任务 5，2026-12-16 第 4 轮；a11y 审计 #6）。
 *
 * 真源（dsh-core-0.3.0-rc.4+dshm.41）：
 *   · dsh-client-ui-conversation/src/client/skeleton/HeroShell.module.css:152-177
 *       `.workspace`：gap 4px；max-width: min(100%, 360px)；min-height: 28px；padding: 0 8px；
 *       border-radius: --dsw-radius-sm(8px)；color label-primary；font-size 13px / line-height 20px /
 *       font-weight 500；`[aria-expanded='true']` 与 `:hover:not(:disabled)` 背景
 *       `--dsw-alias-interactive-bg-hover`（原生镜像 `desktop_surface_hover`）；`:disabled` 只去掉指针反馈，
 *       标签保持全对比（HeroShell.module.css:179-183）。
 *   · HeroShell.module.css:197-200 `.chevron`：`color: --dsw-alias-label-caption`
 *       （原生镜像 `desktop_surface_label_caption`）；:185-188 `.folder { color: label-primary }`。
 *   · dsh-client-ui-primitives/src/client/Menu.module.css:209-238 `.item`（13/20、hover 与
 *       focus-visible 都是 `--dsw-alias-interactive-bg-hover`）；:226-230
 *       `.item:hover:not(:disabled)` = interactive-bg-hover ⇒ 弹层行与“添加工作区”行同样需要 hover wash。
 *   · dsh-client-ui-conversation/src/client/skeleton/EmptyHero.tsx:45-61：触发器 aria-expanded /
 *       aria-haspopup 语义（原生保留 accessibilitySelected(opened) + bindPopup）。
 *
 * 用法：
 *   node tools/check-workspace-picker.mjs              # 主跑
 *   node tools/check-workspace-picker.mjs --self-test  # 变异自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { checkChatImportDialog } from './lib/qa-chat-import-dialog.mjs';
import { checkChatImportModel } from './lib/qa-chat-import-model.mjs';
import { checkChatImportOwner } from './lib/qa-chat-import-owner.mjs';
import { checkChatImportSession } from './lib/qa-chat-import-session.mjs';
import { checkChatImportEntry } from './lib/qa-chat-import-entry.mjs';
import { checkChatImportTransport } from './lib/qa-chat-import-transport.mjs';
import { checkWorkspacePickerEvents } from './lib/qa-workspace-picker-events.mjs';
import { checkRemotePicker } from './lib/qa-remote-workspace-picker.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PICKER = 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets';

function slice(text, anchor, stopAnchors) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = text.length;
  for (const stop of stopAnchors) {
    const next = text.indexOf(stop, at + anchor.length);
    if (next >= 0 && next < end) { end = next; }
  }
  return text.slice(at, end);
}

// Replay the ArkTS width method with deterministic platform measurements. Two equal-length
// labels deliberately have different glyph metrics so a character count cannot pass.
function verifyMenuWidth(source) {
  const start = source.indexOf('  private workspaceMenuWidth()');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start);
  let viewport = 900;
  let calls = 0;
  const sizes = new Map([['iii', 42], ['WWW', 410], ['path', 80], ['long', 1000], ['Add', 220]]);
  const context = {
    Fs: { COMPACT: 13 },
    window: { findWindow: () => ({ getWindowProperties: () => ({ windowRect: { width: viewport * 2 } }) }) }
  };
  const sourceMethod = source.slice(start, end + 4);
  const pane = runInNewContext(stripTypeScriptTypes('new (class {\n' + sourceMethod + '\n})()'), context);
  const ui = { getWindowName: () => 'fixture', px2vp: px => px / 2, getMeasureUtils: () => ({
    measureText({ textContent, fontSize }) { assert.equal(fontSize, 13); calls++; return sizes.get(textContent); }
  }) };
  const entry = { row: { id: 'a', title: 'iii' }, suffix: '' };
  Object.assign(pane, { getUIContext: () => ui, entriesRevision: 1, snapshot: { ready: true, selectedId: '' },
    visibleRows: [entry], showSearch: () => false, addVisible: () => false, labels: () => ({ addWorkspace: 'Add' }) });
  assert.equal(pane.workspaceMenuWidth(), 144);
  assert.equal(pane.workspaceMenuWidth(), 144);
  assert.equal(calls, 1, 'stable menu should not measure a row twice');
  entry.row.title = 'WWW';
  pane.entriesRevision++;
  assert.equal(pane.workspaceMenuWidth(), 249, 'measured label');
  entry.suffix = 'path';
  pane.entriesRevision++;
  pane.snapshot.selectedId = 'a';
  assert.equal(pane.workspaceMenuWidth(), 313, 'path suffix and check');
  viewport = 280;
  assert.equal(pane.workspaceMenuWidth(), 256, 'window gutter');
  viewport = 900;
  entry.row.title = 'long';
  pane.entriesRevision++;
  assert.equal(pane.workspaceMenuWidth(), 360, 'maximum');
  pane.visibleRows = [];
  pane.searchPending = true;
  pane.showSearch = () => true;
  assert.equal(pane.workspaceMenuWidth(), 216, 'search floor');
  viewport = 205;
  assert.equal(pane.workspaceMenuWidth(), 181, 'search floor yields to available space');
  viewport = 900;
  pane.showSearch = () => false;
  pane.addVisible = () => true;
  assert.equal(pane.workspaceMenuWidth(), 154, 'add label');
}

export function judge(sources) {
  const problems = [];
  const { picker } = sources;
  const need = (ok, msg) => { if (!ok) { problems.push(msg); } };

  try { verifyMenuWidth(picker); } catch (error) { problems.push('菜单宽度错误 ' + error.message); }
  const field = slice(picker, 'private Popup(menu: number) {', ['if (!this.snapshot.ready) {']);
  for (const token of ['Row({ space: 6 })', 'dsh_workspace_search_outline', '.width(14).height(14)',
    'app.color.desktop_menu_icon', '.height(ROW_HEIGHT + 3.5)', 'bottom: 3 }).margin({ bottom: 3 })',
    'width: { bottom: 0.5 }', 'app.color.desktop_hairline_l2',
    '.padding(0).borderRadius(0).backgroundColor(Color.Transparent)', 'app.color.desktop_surface_label_primary',
    'app.color.desktop_surface_label_tertiary', '.lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)',
    'this.popupKey(event, menu, true)', 'this.submit(menu)', '.accessibilityText(this.labels().search)']) {
    need(field.includes(token), '搜索控件缺少 ' + token);
  }
  need(picker.includes('targetSpace: 4, radius: Radius.L') && picker.includes('systemMaterial: this.popupMaterial') &&
    picker.includes('desktopMenuOptions(Placement.BottomLeft).systemMaterial') &&
    picker.includes("this.popupMaterial === undefined ? $r('app.color.desktop_surface_menu_fill') : Color.Transparent"),
    '弹层材质、回退底色、圆角或间距偏离 MenuSurface');
  // WorkspacePicker 的 footer 是整宽 border-top（Menu.module.css:164-170 `.footer`），不是行间 `.separator` 的 `margin: 3px 8px`；
  // 卡片 padding 4 已由 Popup 提供，分隔线只保留上下 3vp。
  need(/Divider\(\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)\s*\.margin\(\{ top: 3, bottom: 3 \}\)/.test(picker),
    '添加入口分隔线偏差（footer 应横跨列表内容宽，仅上下 3vp，不得内缩 8vp）');

  // 1. 度量常量（逐条钉死取值，防魔数漂移）。
  need(/const WORKSPACE_PICKER_GAP = 4;/.test(picker), 'gap 常量不是 4（HeroShell `.workspace { gap: 4px }`）');
  need(/const WORKSPACE_PICKER_MAX_WIDTH = 360;/.test(picker), 'maxWidth 上限不是 360（`.workspace { max-width: min(100%, 360px) }`）');
  need(/const WORKSPACE_PICKER_MIN_HEIGHT = 28;/.test(picker), 'minHeight 不是 28（`.workspace { min-height: 28px }`）');
  need(/const WORKSPACE_PICKER_LINE_HEIGHT = 20;/.test(picker), '行高不是 20（`.workspace { font-size: 13px; line-height: 20px }`）');

  const trigger = slice(picker, 'private LandingTrigger() {', ['\n  }']);
  const importTrigger = slice(picker, 'private ImportTrigger() {', ['\n  }']);
  for (const button of [trigger, importTrigger]) {
    need(button.includes('systemMaterial: this.popupMaterial') &&
      button.includes("this.popupMaterial === undefined ? $r('app.color.desktop_surface_menu_fill') : Color.Transparent"),
      '两种触发器都必须保留系统菜单材质与回退色');
  }
  need(trigger.length > 0, '找不到首页触发器');
  need(picker.includes('@Prop importField: boolean = false;') &&
    /build\(\) \{\s*if \(this\.importField\) \{ this\.ImportTrigger\(\) \}\s*else \{ this\.LandingTrigger\(\) \}/.test(picker),
    '导入字段只能在显式指定 importField 时替代首页按钮');
  for (const token of [
    'Row({ space: 8 })', "Image($r('app.media.dsh_reference_folder')).width(16).height(16)",
    'Text(this.importCaption()).layoutWeight(1).textAlign(TextAlign.Start)',
    '.fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)', '.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })',
    "Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)", 'app.color.desktop_surface_label_secondary',
    ".key('desktopImportWorkspacePicker').id('desktopImportWorkspacePicker')",
    ".width('100%').height(36)", '.padding({ left: 12, right: 12 }).borderRadius(Radius.M)',
    ".borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l3'))",
    '.focusOnTouch(false).focusBox(desktopFocusBox())', '.enabled(this.canOpen()).accessibilitySelected(this.opened)',
    ".accessibilityText($r('app.string.desktop_chat_import_workspace')).accessibilityDescription(this.importDescription())",
    '.hoverEffect(HoverEffect.None)', 'this.hovered = hovered && this.canOpen()',
    'this.requestOpen(event.source !== SourceType.TouchScreen)', 'this.opensMenu(event)',
    'builder: this.Popup(this.menuSerial)', 'onStateChange: this.menuStateHandler(this.menuSerial)'
  ]) need(importTrigger.includes(token), '导入字段缺少 ' + token);
  need(!importTrigger.includes('folder_open') && !importTrigger.includes('.rotate('), '导入字段固定闭合文件夹与向下箭头');
  try {
    const color = importTrigger.match(/\.backgroundColor\(([\s\S]*?)\)\s*\.enabled/)[1];
    const paint = runInNewContext('(function () { return ' + color + ' })', { $r: key => key });
    for (const enabled of [true, false]) for (const hovered of [true, false]) {
      assert.equal(paint.call({ hovered, canOpen: () => enabled }), enabled && hovered ?
        'app.color.desktop_surface_hover_solid' : 'app.color.desktop_sidebar_new_session_fill');
    }
  } catch (error) { problems.push('导入字段悬停或禁用状态错误 ' + error.message); }
  if (trigger.length > 0) {
    need(/Row\(\{ space: WORKSPACE_PICKER_GAP \}\)/.test(trigger), '触发器 Row gap 未取 4（仍是旧 7）');
    need(/\.constraintSize\(\{ minHeight: WORKSPACE_PICKER_MIN_HEIGHT, maxWidth: WORKSPACE_PICKER_MAX_WIDTH \}\)/.test(trigger),
      '触发器未用 constraintSize(minHeight 28, maxWidth 360)（min(100%, 360) 的父约束收敛写法）');
    need(!/\.height\(30\)/.test(trigger), '触发器仍有固定 .height(30)（应为 min-height 28）');
    need(!/maxWidth:\s*'80%'/.test(trigger), '触发器 maxWidth 仍是 80%（应为 360 上限）');
    need(/Text\(this\.caption\(\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(WORKSPACE_PICKER_LINE_HEIGHT\)/.test(trigger),
      '触发器字号/行高不是 13/20（Fs.COMPACT + WORKSPACE_PICKER_LINE_HEIGHT）');
    need(/\.fontWeight\(FontWeight\.Medium\)/.test(trigger), '触发器文字缺少 500 字重（FontWeight.Medium）');
    need(/\.padding\(\{ left: 8, right: 8 \}\)/.test(trigger), '触发器左右内距不是 8（`.workspace { padding: 0 8px }`）');
    need(/\.borderRadius\(Radius\.S\)/.test(trigger), '触发器圆角不是 radius-sm（Radius.S = 8）');
    need(/dsh_queue_chevron_down_outline[\s\S]*?\.colorFilter\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/.test(trigger),
      'chevron 未取 label-caption 色（desktop_surface_label_caption，HeroShell.module.css:197-200）');
    need(/dsh_queue_chevron_down_outline[\s\S]*?\.width\(12\)\.height\(12\)/.test(trigger) && !trigger.includes('.rotate('),
      '首页触发器 chevron 应为 12vp 且保持朝下（HeroShell 展开态仅改变 hover 色，不得随 opened 旋转）');
    need(/\.backgroundColor\(this\.opened \|\| \(this\.hovered && this\.canOpen\(\)\) \?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(trigger),
      '触发器背景不是 opened||hovered → desktop_surface_hover（WebUI `[aria-expanded]` / `:hover:not(:disabled)` = interactive-bg-hover）');
    need(/\.onHover\(\(hovered: boolean\): void => \{ this\.hovered = hovered && this\.canOpen\(\); \}\)/.test(trigger),
      '触发器缺少受控 onHover（禁用态不应铺 hover 底）');
    need(/\.hoverEffect\(HoverEffect\.None\)/.test(trigger), '触发器未关闭系统 hover（HoverEffect.None）');
    need(/\.enabled\(this\.canOpen\(\)\)/.test(trigger), '触发器禁用语义 .enabled(this.canOpen()) 丢失');
    need(/\.accessibilitySelected\(this\.opened\)/.test(trigger), '触发器 aria-expanded 等价语义 accessibilitySelected(opened) 丢失');
    need(/\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)/.test(trigger), '触发器共享键盘焦点环 focusBox(desktopFocusBox()) 丢失');
    need(/\.onClick\(\(event: ClickEvent\): void => \{ this\.requestOpen\(event\.source !== SourceType\.TouchScreen\); \}\)/.test(trigger),
      '触发器 onClick → requestOpen 键盘判定丢失');
    need(/\.bindPopup\(this\.opened, \{ builder: this\.Popup\(this\.menuSerial\), placement: Placement\.BottomLeft,/.test(trigger),
      '触发器 bindPopup 菜单打开逻辑丢失');
    need(/\.key\('desktopWorkspaceLandingPicker'\)\.id\('desktopWorkspaceLandingPicker'\)/.test(trigger),
      '触发器 key/id desktopWorkspaceLandingPicker 丢失（焦点恢复依赖）');
  }

  // 2. 状态声明与关闭清理。
  need(/@State private hovered: boolean = false;/.test(picker), '缺少 @State hovered（触发器 hover wash）');
  need(/@State private hoveredRow: string = '';/.test(picker), '缺少 @State hoveredRow（弹层行 hover wash）');
  need(/private hoverRow\(key: string, hovered: boolean, menu: number\): void \{/.test(picker), '缺少 hoverRow 状态切换 helper');
  const close = slice(picker, 'private close(restoreFocus: boolean = false): void {', ['\n  }']);
  need(/this\.hoveredRow = '';/.test(close), 'close() 未清理 hoveredRow（弹层关闭后残留 hover 底）');
  need(/this\.opened = false;/.test(close) && close.includes("if (restoreFocus) { this.focus(this.importField ? 'desktopImportWorkspacePicker' : 'desktopWorkspaceLandingPicker'); }"),
    'close() 展开状态/焦点恢复逻辑被改动');

  // 3. 弹层条目行：保留键盘高亮 + 新增 hover wash + 关闭系统 hover。
  const row = slice(picker, 'private WorkspaceRow(entry: DesktopWorkspacePickerEntry, menu: number) {', ['\n  @Builder']);
  need(row.length > 0, '找不到 WorkspaceRow 弹层行');
  if (row.length > 0) {
    need(row.includes("this.hoveredRow === 'row-' + entry.row.id ||") &&
      row.includes('this.keyboard && this.visibleRows[this.highlighted]?.row.id === entry.row.id') &&
      row.includes("app.color.desktop_surface_hover"), '行悬停或键盘高亮丢失');
    need(/\.onHover\(\(hovered: boolean\): void => \{ this\.hoverRow\('row-' \+ entry\.row\.id, hovered, menu\); \}\)/.test(row),
      '弹层行缺少 onHover 绑定');
    need(/\.hoverEffect\(HoverEffect\.None\)/.test(row), '弹层行未关闭系统 hover（HoverEffect.None）');
    need(/\.accessibilityDescription\(entry\.row\.path\)\.accessibilitySelected\(entry\.row\.id === this\.snapshot\.selectedId\)/.test(row),
      '弹层行无障碍描述/选中语义丢失');
    need(/\.onClick\(\(\): void => \{ this\.choose\(entry\.row\.id, entry, menu\); \}\)/.test(row), '弹层行 onClick → choose 丢失');
    need(/\.enabled\(!this\.snapshot\.disabled\)/.test(row), '弹层行禁用语义丢失');
    need(/\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)\.enabled\(!this\.snapshot\.disabled\)/.test(row),
      '弹层行键盘焦点环 focusBox(desktopFocusBox()) 丢失');
  }

  // 4. 添加工作区行：同样保留键盘高亮 + hover wash + 关闭系统 hover。
  const add = slice(picker, '.key(\'desktopWorkspacePickerAdd\')', ['\n      }', '\n    }.key(\'desktopWorkspacePickerPopup\')']);
  need(add.length > 0, '找不到添加工作区行');
  if (add.length > 0) {
    need(add.includes("this.hoveredRow === 'add' ||") &&
      add.includes('this.keyboard && this.highlighted === this.visibleRows.length') &&
      add.includes("app.color.desktop_surface_hover"), '添加行悬停或键盘高亮丢失');
    need(/\.onHover\(\(hovered: boolean\): void => \{ this\.hoverRow\('add', hovered, menu\); \}\)/.test(add), '添加行缺少 onHover 绑定');
    need(/\.hoverEffect\(HoverEffect\.None\)/.test(add), '添加行未关闭系统 hover（HoverEffect.None）');
    need(/\.onClick\(\(\): void => \{ this\.add\(menu\); \}\)/.test(add), '添加行 onClick → add 丢失');
    need(/\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.activateAddFromKey\(event, menu\)\)/.test(add), '添加行键盘激活丢失');
    need(/\.enabled\(!this\.snapshot\.disabled\)/.test(add), '添加行禁用语义丢失');
    need(/\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)/.test(add), '添加行键盘焦点环 focusBox(desktopFocusBox()) 丢失');
  }

  // Keep mouse and keyboard on the same WebUI wash, even after the filter reorders a retained row.
  need(picker.includes('const ROW_HEIGHT = 34;') && picker.includes(".width(this.workspaceMenuWidth()).padding(4)"), '菜单行高或卡片内边距偏差');
  need(picker.includes("this.entriesRevision + ':' + entry.row.id") &&
    picker.includes('onStateChange: this.menuStateHandler(this.menuSerial)') &&
    picker.includes('this.changeQuery(query, menu)') && picker.includes('this.submit(menu)'), '弹层代次或行复用键丢失');
  need(trigger.includes("fontColor($r('app.color.desktop_surface_label_primary'))") &&
    trigger.includes("colorFilter($r('app.color.desktop_surface_label_primary'))"), '触发器标签及文件夹颜色偏差');
  for (const [key, chain] of [['row-b', row], ['add', add]]) {
    need(chain.includes('.borderRadius(Radius.M)') && chain.includes('.opacity(this.snapshot.disabled ? 0.4 : 1)'),
      key + ' 菜单圆角或禁用淡化丢失');
    try {
      const expression = chain.match(/\.backgroundColor\(([\s\S]+?Color\.Transparent)\)/)[1];
      const context = { $r: name => name, Color: { Transparent: '' }, entry: { row: { id: 'b' } } };
      const paint = runInNewContext('(function () {return ' + expression + '})', context);
      const state = { snapshot: { disabled: false }, highlighted: 0, keyboard: true,
        visibleRows: [{row:{id:'a'}}, {row:{id:'b'}}] };
      assert.equal(paint.call(state), '');
      state.visibleRows.reverse();
      if (key === 'add') state.highlighted = state.visibleRows.length;
      assert.equal(paint.call(state), 'app.color.desktop_surface_hover');
      state.keyboard = false;
      state.hoveredRow = key;
      assert.equal(paint.call(state), 'app.color.desktop_surface_hover');
      state.snapshot.disabled = true;
      assert.equal(paint.call(state), '');
    } catch (error) { problems.push(key + ' focus/hover: ' + error.message); }
  }

  // 5. 全文件不得残留系统 hover 动效（三处自绘 wash 承载面均须 None）。
  need(!/HoverEffect\.Auto/.test(picker), '文件内仍残留 HoverEffect.Auto（系统高亮会与自绘 wash 叠层）');

  // 6. 回调与公开契约未回退。
  need(/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(picker), '未导入共享 desktopFocusBox（DesktopFocus）');
  need(/onPick: \(id: string\) => void =/.test(picker) && /onAdd: \(\) => void =/.test(picker),
    'onPick/onAdd 回调定义丢失');
  need(/this\.onPick\(id\);/.test(picker) && /this\.onAdd\(\);/.test(picker), 'onPick/onAdd 调用丢失');
  need(picker.includes('onImportPick?: (id: string, path: string) => void;') &&
    picker.includes('if (this.importField) { this.onImportPick?.(id, source.row.path); return; }'),
    '导入回调应携带原选中路径，缺少回调时不能落到首页会话');
  need(/private requestOpen\(keyboard: boolean\): void \{/.test(picker) && /private popupKey\(event: KeyEvent, menu: number, fromSearch: boolean = false\): boolean \{/.test(picker),
    '菜单打开/键盘导航逻辑丢失');

  return problems;
}

export function loadSources(root = ROOT) {
  return { picker: readFileSync(join(root, PICKER), 'utf8') };
}

function mutate(sources, from, to) {
  assert.ok(sources.picker.includes(from), `变异锚点不存在：${from}`);
  return { ...sources, picker: sources.picker.replace(from, to) };
}

export function selfTest(sources) {
  const arms = [
    ['导入条目漏传路径', () => mutate(sources, 'this.onImportPick?.(id, source.row.path)', 'this.onImportPick?.(id)')],
    ['导入字段误用首页焦点', () => mutate(sources, ".id('desktopImportWorkspacePicker')", ".id('desktopWorkspaceLandingPicker')")],
    ['导入按钮退回首页底色', () => mutate(sources, 'app.color.desktop_sidebar_new_session_fill', 'app.color.desktop_surface_hover')],
    ['导入按钮错误悬停', () => mutate(sources, 'this.hovered && this.canOpen() ?\n', 'this.hovered ?\n')],
    ['搜索底色非透明', () => mutate(sources, '.padding(0).borderRadius(0).backgroundColor(Color.Transparent)', '.padding(0)')],
    ['搜索线过粗', () => mutate(sources, 'width: { bottom: 0.5 }', 'width: { bottom: 1 }')],
    ['放大镜消失', () => mutate(sources, 'dsh_workspace_search_outline', 'other')],
    ['菜单未用系统材质', () => mutate(sources, 'systemMaterial: this.popupMaterial', 'systemMaterial: undefined')],
    ['目录刷新未重测', () => mutate(sources, 'this.measuredRevision !== this.entriesRevision', 'false')],
    ['窗口边距丢失', () => mutate(sources, 'viewport - 24', 'viewport')],
    ['菜单宽度退回固定值', () => mutate(sources, '.width(this.workspaceMenuWidth())', '.width(312)')],
    ['footer 分隔线回行间内缩', () => mutate(sources, '.margin({ top: 3, bottom: 3 })', '.margin({ top: 3, bottom: 3, left: 8, right: 8 })')],
    ['gap 回 7', () => mutate(sources, 'const WORKSPACE_PICKER_GAP = 4;', 'const WORKSPACE_PICKER_GAP = 7;')],
    ['maxWidth 回 80%', () => mutate(sources, 'const WORKSPACE_PICKER_MAX_WIDTH = 360;', "const WORKSPACE_PICKER_MAX_WIDTH = '80%';")],
    ['minHeight 回 30', () => mutate(sources, 'const WORKSPACE_PICKER_MIN_HEIGHT = 28;', 'const WORKSPACE_PICKER_MIN_HEIGHT = 30;')],
    ['行高回 22', () => mutate(sources, 'const WORKSPACE_PICKER_LINE_HEIGHT = 20;', 'const WORKSPACE_PICKER_LINE_HEIGHT = 22;')],
    ['触发器 Row gap 回 7', () => mutate(sources, 'Row({ space: WORKSPACE_PICKER_GAP })', 'Row({ space: 7 })')],
    ['触发器回固定 height 30', () => mutate(sources,
      '.padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())\n      .backgroundColor(this.opened',
      '.height(30).padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())\n      .backgroundColor(this.opened')],
    ['触发器约束回 maxWidth 80%', () => mutate(sources,
      '.constraintSize({ minHeight: WORKSPACE_PICKER_MIN_HEIGHT, maxWidth: WORKSPACE_PICKER_MAX_WIDTH })',
      ".constraintSize({ maxWidth: '80%' })")],
    ['触发器字号回 secondary', () => mutate(sources,
      'Text(this.caption()).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)',
      'Text(this.caption()).fontSize(Fs.SECONDARY).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)')],
    ['触发器丢 500 字重', () => mutate(sources,
      '.fontWeight(FontWeight.Medium).fontColor($r(\'app.color.desktop_surface_label_primary\')).flexShrink(1)\n          .maxLines(1)',
      '.fontColor($r(\'app.color.desktop_surface_label_primary\')).flexShrink(1)\n          .maxLines(1)')],
    ['chevron 丢 caption 色', () => mutate(sources,
      ".colorFilter($r('app.color.desktop_surface_label_caption'))\n", '')],
    ['首页触发器 chevron 随展开旋转', () => mutate(sources,
      ".colorFilter($r('app.color.desktop_surface_label_caption'))\n          .accessibilityLevel('no')",
      ".colorFilter($r('app.color.desktop_surface_label_caption'))\n          .rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')")],
    ['触发器背景回 workspace_selection 且无 hover', () => mutate(sources,
      ".backgroundColor(this.opened || (this.hovered && this.canOpen()) ?\n        $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(this.opened ? $r('app.color.workspace_selection') : Color.Transparent)")],
    ['触发器丢 focusOnTouch(false)+focusBox 焦点环', () => mutate(sources,
      '.borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())\n      .backgroundColor(this.opened',
      '.borderRadius(Radius.S).focusOnTouch(false)\n      .backgroundColor(this.opened')],
    ['弹层行丢 focusBox', () => mutate(sources,
      '.focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)',
      '.focusOnTouch(false).enabled(!this.snapshot.disabled)')],
    ['添加行丢 focusBox', () => mutate(sources,
      ".padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox())\n          .opacity(this.snapshot.disabled ? 0.4 : 1)",
      ".padding({ left: 8, right: 8 }).focusOnTouch(false)\n          .opacity(this.snapshot.disabled ? 0.4 : 1)")],
    ['丢 desktopFocusBox 导入', () => mutate(sources, "import { desktopFocusBox } from './DesktopFocus';\n", '')],
    ['触发器丢 onHover', () => mutate(sources,
      '.onHover((hovered: boolean): void => { this.hovered = hovered && this.canOpen(); })\n', '')],
    ['触发器回系统 hover', () => mutate(sources,
      'onStateChange: this.menuStateHandler(this.menuSerial) }).hoverEffect(HoverEffect.None)',
      'onStateChange: this.menuStateHandler(this.menuSerial) }).hoverEffect(HoverEffect.Auto)')],
    ['触发器丢禁用语义', () => mutate(sources,
      '.enabled(this.canOpen()).accessibilitySelected(this.opened)',
      '.accessibilitySelected(this.opened)')],
    ['窗口切换后错误保留旧行', () => mutate(sources, "this.entriesRevision + ':' + entry.row.id", 'entry.row.id')],
    ['菜单行高回退', () => mutate(sources, 'const ROW_HEIGHT = 34;', 'const ROW_HEIGHT = 36;')],
    ['禁用期间仍亮起', () => mutate(sources, "!this.snapshot.disabled && (this.hoveredRow === 'add'", "(this.hoveredRow === 'add'")],
    ['弹层行丢 hover 底', () => mutate(sources, "this.hoveredRow === 'row-' + entry.row.id ||", '')],
    ['弹层行键盘高亮回旧索引', () => mutate(sources, 'this.visibleRows[this.highlighted]?.row.id === entry.row.id', 'this.highlighted === index')],
    ['弹层行回系统 hover', () => mutate(sources,
      ".onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered, menu); })\n      .hoverEffect(HoverEffect.None)",
      ".onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered, menu); })\n      .hoverEffect(HoverEffect.Auto)")],
    ['添加行丢 hover 底', () => mutate(sources, "this.hoveredRow === 'add' ||", '')],
    ['添加行丢键盘高亮', () => mutate(sources, 'this.keyboard && this.highlighted === this.visibleRows.length', 'false')],
    ['添加行回系统 hover', () => mutate(sources,
      ".onHover((hovered: boolean): void => { this.hoverRow('add', hovered, menu); })\n          .hoverEffect(HoverEffect.None)",
      ".onHover((hovered: boolean): void => { this.hoverRow('add', hovered, menu); })\n          .hoverEffect(HoverEffect.Auto)")],
    ['close 丢 hoveredRow 清理', () => mutate(sources, "    this.hoveredRow = '';\n", '')],
    ['close 丢焦点恢复', () => mutate(sources,
      "if (restoreFocus) { this.focus(this.importField ? 'desktopImportWorkspacePicker' : 'desktopWorkspaceLandingPicker'); }", '')],
    ['丢 onPick 回调调用', () => mutate(sources, 'this.onPick(id);', '')],
    ['bindPopup 菜单丢失', () => mutate(sources, ".bindPopup(this.opened, { builder: this.Popup(this.menuSerial), placement: Placement.BottomLeft,", ".bindPopup(false, { builder: this.Popup(this.menuSerial), placement: Placement.BottomLeft,")],
  ];

  let bad = 0;
  for (const [name, run] of arms) {
    let problems;
    try {
      problems = judge(run());
    } catch (err) {
      console.log(`  失败：${name}（变异未落地：${err.message}）`);
      bad++;
      continue;
    }
    const red = problems.length > 0;
    console.log(`  ${red ? '通过（判红）' : '失败（未判红）'}：${name}（${problems.length} 项命中）`);
    if (!red) { bad++; }
  }
  const baseProblems = judge(sources);
  if (baseProblems.length > 0) {
    console.log(`  失败：阴性对照（当前树应零问题，实际 ${baseProblems.length} 项）`);
    bad++;
  } else {
    console.log('  通过（阴性对照）：当前树零问题');
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!existsSync(join(ROOT, PICKER))) {
    console.error(`前置缺失：${PICKER} 不在`);
    process.exit(3);
  }
  const exercise = process.argv.includes('--self-test');
  await checkChatImportDialog(ROOT, exercise);
  checkChatImportEntry(ROOT, exercise);
  checkChatImportModel(ROOT, exercise);
  await checkChatImportOwner(ROOT, exercise);
  await checkChatImportSession(ROOT, exercise);
  await checkChatImportTransport(ROOT, exercise);
  checkWorkspacePickerEvents(ROOT, process.argv.includes('--self-test'));
  await checkRemotePicker(ROOT, process.argv.includes('--self-test'));
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== Hero 工作区选择器 度量/状态/不回退 ==');
  for (const problem of problems) { console.error('失败：' + problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：触发器 gap 4 / minHeight 28 / maxWidth 360 / 13-20-500 / padding 0 8 / radius-sm / chevron label-caption；触发器与弹层行/添加行 hover 底 desktop_surface_hover 且关闭系统 hover；键盘高亮、焦点恢复、禁用与回调保留。');
}
