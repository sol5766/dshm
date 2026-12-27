#!/usr/bin/env node
/**
 * 回放输入栏悬停、禁用、发送中状态和两档品牌材质。
 * node tools/check-composer-hover.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopConversationPane.ets');

/** 三个受控控件：锚点取各自的 `.key('…')`（块内唯一），向两侧取窗口再看判据。 */
const CONTROLS = [
  {
    label: 'hero 原版选项钮',
    anchor: ".key('desktopHeroOriginalOptions')",
    id: 'heroOptions',
    token: "$r('app.color.desktop_surface_hover')"
  },
  {
    label: '权限药丸',
    anchor: ".key('desktopComposerPermission')",
    id: 'composerPermission',
    token: "$r('app.color.desktop_surface_hover')"
  },
  {
    label: '输入区加号钮',
    anchor: ".key('desktopComposerCommands')",
    id: 'composerAdd',
    token: "$r('app.color.desktop_surface_hover_solid')"
  }
];

/** 以锚点为中心取窗口：链式调用里属性可能在 key 之前（hover 铺底）也可能在之后（accessibility）。 */
function windowAround(source, anchor, before = 900, after = 800) {
  const index = source.indexOf(anchor);
  if (index < 0) { return ''; }
  return source.slice(Math.max(0, index - before), index + after);
}

/** 取 RichEditor 编辑器自身所在块（到引用删除钮之前），不含相邻控件的 onHover。 */
function editorBlock(source) {
  const start = source.indexOf('RichEditor({ controller: this.composer.controller })');
  if (start < 0) { return ''; }
  const end = source.indexOf('ForEach(this.composerQuoteMarkers', start);
  return end < 0 ? '' : source.slice(start, end);
}

/** 只在编辑器块内做变异，避免误伤引用删除钮等相邻 onHover。 */
function mutateEditorBlock(source, mutate) {
  const start = source.indexOf('RichEditor({ controller: this.composer.controller })');
  const end = start < 0 ? -1 : source.indexOf('ForEach(this.composerQuoteMarkers', start);
  if (start < 0 || end < 0) { return source; }
  const block = source.slice(start, end);
  const mutated = mutate(block);
  return mutated === block ? source : source.slice(0, start) + mutated + source.slice(end);
}

/** 只在 clearComposerHover() 方法体内做变异。 */
function mutateClearComposerHover(source, mutate) {
  const match = source.match(/(\n  private clearComposerHover\(\): void \{)([\s\S]*?)(\n  \})/);
  if (match === null) { return source; }
  const mutated = mutate(match[2]);
  if (mutated === match[2]) { return source; }
  return source.slice(0, match.index) + match[1] + mutated + match[3] +
    source.slice(match.index + match[0].length);
}

/** 判定源文本；返回问题列表（空数组 = 通过）。 */
export function verify(source) {
  const problems = [];
  for (const control of CONTROLS) {
    const block = windowAround(source, control.anchor);
    if (block.length === 0) {
      problems.push(`${control.label}：找不到锚点 ${control.anchor}`);
      continue;
    }
    if (!block.includes(`controlHover('${control.id}'`)) {
      problems.push(`${control.label}：缺少 controlHover('${control.id}') 接线`);
    }
    if (!block.includes(`hoveredControl === '${control.id}'`)) {
      problems.push(`${control.label}：缺少 hoveredControl === '${control.id}' 的铺底条件`);
    }
    if (!block.includes(control.token)) {
      problems.push(`${control.label}：缺少铺底令牌 ${control.token}`);
    }
    if (block.includes('HoverEffect.Highlight')) {
      problems.push(`${control.label}：仍有系统灰高亮 HoverEffect.Highlight`);
    }
    if (!block.includes('HoverEffect.None')) {
      problems.push(`${control.label}：缺少 HoverEffect.None（系统高亮必须显式关掉）`);
    }
  }
  if (source.includes('.hoverEffect(HoverEffect.Highlight)')) problems.push('会话区不得叠加系统灰高亮');
  // PermissionSelect.tsx:174 <Menu> 不传 compact → MenuSurface 默认 --dsw-radius-lg(16) 外框。
  const permOptsAt = source.indexOf('  private permissionMenuOptions(): MenuOptions {');
  const permOpts = permOptsAt < 0 ? '' : source.slice(permOptsAt, permOptsAt + 500);
  if (permOpts.length === 0) {
    problems.push('找不到 permissionMenuOptions，无法确认权限菜单外框');
  } else if (!permOpts.includes('desktopMenuOptions(this.menuOptions?.placement ?? Placement.TopLeft, DESKTOP_RADIUS_LG)')) {
    problems.push('权限菜单未显式以 DESKTOP_RADIUS_LG 取外框（MenuSurface 非 compact 默认 16）');
  }
  if (!source.includes('.bindMenu(this.permissionMenuOpen, this.permissionMenuItems(), this.permissionMenuOptions())')) {
    problems.push('权限药丸 bindMenu 未接 permissionMenuOptions()');
  }
  // PermissionSelect：菜单行图标走 Regular(1px)，键盘焦点用 hover 填充且不画环（Menu.module.css:226-238,288-296）。
  const permRowAt = source.indexOf('  private permissionMenuRow(');
  const permRow = permRowAt < 0 ? '' : source.slice(permRowAt, source.indexOf('\n  }', permRowAt) + 4);
  if (!permRow.includes('focusRing: false,') || !permRow.includes('focusVisible: this.permissionMenuKeyboard,')) {
    problems.push('权限菜单行键盘焦点应沿用原版 Menu 的 hover 填充、不得画 2px 焦点环');
  }
  if (!source.includes('this.permissionMenuKeyboard = true;') || !source.includes('this.permissionMenuKeyboard = false;')) {
    problems.push('权限菜单缺少键盘打开模态记录（指针打开不得误亮键盘焦点填充）');
  }
  // 收起路径（选择 / Esc / 外部关闭）必须退出键盘模态；行为回放 @Watch 回调。
  const permCloseAt = source.indexOf('  private permissionMenuOpenChanged(');
  const permClose = permCloseAt < 0 ? '' : source.slice(permCloseAt, source.indexOf('\n  }', permCloseAt) + 4);
  if (!source.includes("@Watch('permissionMenuOpenChanged') private permissionMenuOpen") || permClose.length === 0) {
    problems.push('权限菜单收起缺少键盘模态复位（选择/Esc/外部关闭后不得保留键盘态）');
  } else {
    const closer = new (runInNewContext(stripTypeScriptTypes('(class PermissionMenuClose { ' + permClose + ' })')))();
    const closed = { permissionMenuOpen: false, permissionMenuKeyboard: true, permissionMenuKeyActivate: true };
    closer.permissionMenuOpenChanged.call(closed);
    if (closed.permissionMenuKeyboard || closed.permissionMenuKeyActivate) {
      problems.push('权限菜单收起后仍保留键盘模态');
    }
    const opened = { permissionMenuOpen: true, permissionMenuKeyboard: true, permissionMenuKeyActivate: false };
    closer.permissionMenuOpenChanged.call(opened);
    if (!opened.permissionMenuKeyboard || opened.permissionMenuKeyActivate) {
      problems.push('权限菜单展开时不应清除键盘模态');
    }
  }
  for (const [icon, stroke] of [['read_only', '1.3'], ['workspace_write', '1.3'], ['full_access', '1.3'], ['auto_review', '1.3'],
    ['read_only_regular', '1'], ['workspace_write_regular', '1'], ['full_access_regular', '1'], ['auto_review_regular', '1']]) {
    const asset = join(ROOT, 'entry', 'src', 'main', 'resources', 'base', 'media', 'dsh_permission_' + icon + '.svg');
    const svg = existsSync(asset) ? readFileSync(asset, 'utf8') : '';
    if (!svg.includes('stroke-width="' + stroke + '"')) {
      problems.push('权限图标 ' + icon + ' 缺少 ' + stroke + 'px 描边（Regular=1 / Medium=1.3，PermissionIcon.tsx）');
    }
  }
  if (!source.includes("this.hoveredControl === 'composerPermission' && !this.busy ?")) {
    problems.push('忙碌状态的权限按钮不得继续悬停');
  }
  if (!source.includes('.opacity(this.composerCommandsAvailable() ? 1 : 0.5)') ||
    source.split("this.hoveredControl === 'composerAdd' && this.composerCommandsAvailable()").length !== 3) {
    problems.push('加号的禁用态须淡化并停止实底和材质悬停');
  }
  try { checkEditorAndPermission(source); } catch (error) { problems.push(error.message); }
  try { checkSubmitStates(source); } catch (error) { problems.push(error.message); }
  try { checkHeaderToolbar(source); } catch (error) { problems.push(error.message); }
  // 离开窗口/触屏接管必须清状态。
  const hookStart = source.indexOf('private readonly onHoverPointer');
  if (hookStart < 0) {
    problems.push('找不到 onHoverPointer，无法确认 hover 状态清理');
  } else {
    const hook = source.slice(hookStart, hookStart + 400);
    if (!hook.includes("this.hoveredControl = ''")) {
      problems.push("onHoverPointer 离开时没有清 hoveredControl（触屏接管会留 hover 底）");
    }
  }
  // 编辑器自身的 onHover(false) 走 clearComposerHover()，且该清理方法必须同时收掉 composer hover 与引用文字悬停。
  const editorHover = editorBlock(source)
    .match(/\.onHover\(\(\w+: boolean\): void => \{([\s\S]*?)\}\)/);
  const clearHoverMethod = source.match(/\n  private clearComposerHover\(\): void \{([\s\S]*?)\n  \}/);
  if (editorHover === null) {
    problems.push('找不到编辑器 onHover，无法确认 composer hover 清理');
  } else {
    const body = editorHover[1].replace(/\s+/g, ' ');
    if (!/if \(!\w+\) \{[^}]*this\.clearComposerHover\(\);[^}]*\}/.test(body)) {
      problems.push('编辑器 onHover(false) 未调用 this.clearComposerHover()（离开输入区仍留 hover 底）');
    }
  }
  if (clearHoverMethod === null) {
    problems.push('找不到 clearComposerHover()，无法确认 composer hover 清理链');
  } else {
    if (!clearHoverMethod[1].includes('this.composer.clearHover();')) {
      problems.push('clearComposerHover() 未调用 this.composer.clearHover()（离开输入区仍留 hover 底）');
    }
    if (!/this\.hoveredComposerQuoteText\s*=\s*-1\s*;/.test(clearHoverMethod[1])) {
      problems.push('clearComposerHover() 未清空 hoveredComposerQuoteText（引用文字悬停残留）');
    }
  }
  return problems;
}

// 会话标题行 / 工具钮 / 更多 / 环境开关 / 定时任务 / 右坞开关：圆角、色值、hover/focus/禁用与间距。
// 基线：ConversationRoot.module.css:143-190/200-206、Button.module.css:18-48、ContextMenu Button.module.css:36-48、
// SessionPanelToggle.module.css:17-37、ScheduleCatalogAction.module.css:10-39、ExpandButton.module.css:1-12。
function headerMethod(source, name) {
  const start = source.indexOf('  private ' + name + '(');
  assert.ok(start >= 0, '找不到 header 方法 ' + name);
  return source.slice(start, source.indexOf('\n  }', start) + 4);
}

function checkHeaderToolbar(source) {
  const titleAt = source.indexOf(".key('desktopConversationTitleMenu')");
  assert.ok(titleAt > 0, '找不到会话标题锚点');
  assert.ok(source.slice(titleAt - 160, titleAt).includes('.constraintSize({ maxWidth: 220 })'),
    '标题 crumb 缺少 max-width 220（ConversationRoot.module.css:143-157）');
  const marginFrom = '.margin({ left: this.showAgentPreset() ? 20 - (this.compactHeader ? 8 : 10) :\n          (this.compactHeader ? 8 : 10) + 20 })';
  assert.ok(source.includes(marginFrom), '标题簇→工具组间距未按 CSS 盒模型换算（空 headerActions 仍占一个 gap，headerUtilities margin-left 20）');
  for (const preset of [false, true]) for (const compact of [false, true]) {
    const gap = compact ? 8 : 10;
    const left = preset ? 20 - gap : gap + 20;
    assert.equal(gap + left, preset ? 20 : 2 * gap + 20, '标题簇间距 preset=' + preset + ' compact=' + compact);
  }
  const moreAt = source.indexOf(".key('desktopSessionMore')");
  assert.ok(moreAt > 0, '找不到更多菜单锚点');
  const more = source.slice(moreAt - 500, source.indexOf('.bindMenu(this.sessionMenu()', moreAt));
  for (const fragment of ['.borderRadius(DESKTOP_RADIUS_SM)', '.hoverEffect(HoverEffect.None)',
    ".colorFilter($r('app.color.desktop_surface_label_secondary'))", ".controlHover('headerMore', hovered)",
    "this.headerUtilityHovered('headerMore', this.snapshot?.loading === false)", '.opacity(this.snapshot?.loading === false ? 1 : 0.4)']) {
    assert.ok(more.includes(fragment), '更多菜单按钮（sm ghost）：' + fragment);
  }
  const panelAt = source.indexOf('.key(SESSION_PANEL_TOGGLE_ID)');
  const panel = source.slice(panelAt, source.indexOf('.onClick((): void => { this.toggleSessionPanel(); })', panelAt));
  for (const fragment of ['.borderRadius(DESKTOP_RADIUS_SM)', '.hoverEffect(HoverEffect.None)', '.backgroundColor(this.sessionPanelToggleFill())',
    ".controlHover('headerPanel', hovered)", '.opacity(this.canShowSessionPanel() ? 1 : 0.4)', '.enabled(this.canShowSessionPanel())']) {
    assert.ok(panel.includes(fragment), '环境面板开关：' + fragment);
  }
  const scheduleAt = source.indexOf(".key('desktopSessionScheduleChip')");
  const schedule = source.slice(scheduleAt, source.indexOf('.accessibilityText(this.scheduleChipLabel())', scheduleAt));
  for (const fragment of ['.borderRadius(28)', '.hoverEffect(HoverEffect.None)', ".controlHover('headerSchedule', hovered)", '.onFocus(', '.onBlur(']) {
    assert.ok(schedule.includes(fragment), '定时任务 chip：' + fragment);
  }
  const glyphStart = source.indexOf('  private SessionPanelGlyph()');
  assert.ok(source.slice(glyphStart, glyphStart + 900).includes(".colorFilter(this.sessionPanelShown() ? $r('app.color.desktop_surface_label_primary') :"),
    '环境面板图标未按展开态升到 label-primary / 收起态 label-secondary');
  // 行为回放：hover 判定与展开/收起/禁用/悬停的铺底档位。
  const hoverFn = new (runInNewContext(stripTypeScriptTypes('(class Header { ' + headerMethod(source, 'headerUtilityHovered') + ' })')))();
  assert.equal(hoverFn.headerUtilityHovered.call({ hoverPointer: true, hoveredControl: 'headerMore' }, 'headerMore', true), true);
  assert.equal(hoverFn.headerUtilityHovered.call({ hoverPointer: true, hoveredControl: 'headerMore' }, 'headerMore', false), false, '禁用态不得铺 hover');
  assert.equal(hoverFn.headerUtilityHovered.call({ hoverPointer: false, hoveredControl: 'headerMore' }, 'headerMore', true), false);
  assert.equal(hoverFn.headerUtilityHovered.call({ hoverPointer: true, hoveredControl: 'other' }, 'headerMore', true), false);
  const fill = new (runInNewContext(stripTypeScriptTypes('(class Header { ' + headerMethod(source, 'sessionPanelToggleFill') + ' })'), {
    Color: { Transparent: 'transparent' }, $r: key => key.split('.').pop()
  }))();
  for (const [available, shown, hovered, token] of [
    [false, false, true, 'transparent'], [true, false, false, 'transparent'], [true, false, true, 'desktop_surface_hover'],
    [true, true, false, 'desktop_surface_hover'], [true, true, true, 'desktop_surface_active']
  ]) {
    const state = { canShowSessionPanel: () => available, sessionPanelShown: () => shown, headerUtilityHovered: () => hovered };
    assert.equal(fill.sessionPanelToggleFill.call(state), token, '环境开关铺底 available=' + available + ' shown=' + shown + ' hovered=' + hovered);
  }
}

// 直接回放 ArkTS 的条件和属性值，避免把相邻按钮的同名样式当作发送钮行为。
function checkSubmitStates(source) {
  const header = source.split("  private headerToolsVisible(): boolean {")[1].split('\n  }')[0];
  const visible = runInNewContext('(function() {' + header + '})');
  for (let mask = 0; mask < 8; mask++) {
    const blank = Boolean(mask & 1);
    const dock = Boolean(mask & 2);
    const tools = Boolean(mask & 4);
    assert.equal(visible.call({ blankHeaderChrome: () => blank, rightDockOpen: dock, pluginToolsOpen: tools }),
      !blank || dock || tools);
  }
  assert.equal(visible.call({ embedded: true, blankHeaderChrome: () => true,
    rightDockOpen: false, pluginToolsOpen: false }), true,
  'embedded blank header must keep the main-area entry');
  const contents = source.split('  private ConversationContents() {')[1];
  const group = contents.split('if (this.headerToolsVisible()) {')[1].split(/\n          }\n(?:          \/\/[^\n]*\n)*          if \(!this\.embedded\) \{/)[0];
  for (const key of ['desktopWorkspaceFiles', 'this.onTerminal', 'desktopSessionMore']) assert.ok(group.includes(key));
  assert.ok(group.includes(".key('desktopDockChatPromote')"), 'embedded header must keep desktopDockChatPromote');
  assert.ok(group.includes('.onClick(this.onOpenMain)'), 'embedded header must keep onOpenMain');
  assert.ok(!group.includes('desktopToggleRightDock'));
  assert.ok(contents.includes("if (!this.embedded) {\n            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n              Image($r('app.media.sidebar_toggle'))"));
  const dock = contents.split(".key('desktopToggleRightDock')")[1].split('.onClick(this.onRightDock)')[0];
  assert.ok(dock.includes(".margin({ right: -16 }).borderRadius(DESKTOP_RADIUS_SM)") &&
    dock.includes("this.controlHover('headerDock', hovered)") && dock.includes('desktop_surface_hover'));
  const tabs = source.split('  private showsViewTabs(): boolean {')[1].split('\n  }')[0];
  const showsTabs = runInNewContext('(function() {' + tabs + '})');
  for (const embedded of [false, true]) {
    assert.equal(showsTabs.call({ embedded, snapshot: { sessionId: 'session' }, developerTools: true,
      blankHeaderChrome: () => false }), !embedded, 'embedded header must not render view tabs');
    assert.equal(showsTabs.call({ embedded, snapshot: { sessionId: 'session' }, developerTools: true,
      blankHeaderChrome: () => true }), false, 'blank header must not render view tabs');
  }
  assert.ok(source.includes('this.heroOptionsAvailable && (this.pluginCompatible || this.rightDockOpen)'));

  const chain = source.split(".key('desktopComposerSubmit')")[1].split('.focusOnTouch(')[0] + '.';
  assert.ok(!source.split(".key('desktopComposerSubmit')")[1].split('.onClick(')[0].includes('.opacity('), '禁用按钮不能再次淡化');
  assert.ok(source.split(".key('desktopComposerSubmit')")[1].split('.onClick(')[0].includes('.enabled(!this.primaryDisabled())'));
  const attr = name => chain.match(new RegExp('\\.' + name + '\\(([\\s\\S]*?)\\)\\s*\\.'))[1];
  const methods = ['primaryHovered', 'primaryShowsDisabledStyle'].map(name =>
    name + '() {' + source.split('private ' + name + '(): boolean {')[1].split('\n  }')[0] + '}');
  const paint = runInNewContext('(function(inTabBar) { return [' +
    ['backgroundColor', 'systemMaterial'].map(attr).join(',') + ']; })', {
    Color: { Transparent: 'clear' }, $r: key => key.split('.').pop()
  });
  const state = runInNewContext('({' + methods.join(',') + '})');
  state.hoveredControl = 'composerSubmit';
  state.composerSendMaterial = 'base';
  for (const tab of [false, true]) for (const pointer of [false, true]) {
    for (const mode of ['enabled', 'disabled', 'sending']) {
      state.hoverPointer = pointer;
      state.primaryDisabled = () => mode !== 'enabled';
      state.promptSending = () => mode === 'sending';
      for (const tint of ['hover', undefined]) {
        state.composerSendMaterialHover = tint;
        const [color, material] = paint.call(state, tab);
        const glass = tab && mode !== 'disabled';
        const hover = pointer && mode === 'enabled';
        const fill = hover ? 'desktop_composer_submit_hover' : 'desktop_state_business_primary';
        if (color !== (glass ? 'clear' : fill) ||
          material !== (glass ? (hover && tint ? tint : 'base') : undefined)) {
          throw Error('发送钮状态错误 ' + [tab, pointer, mode, tint].join('/'));
        }
      }
    }
  }
}

// InputBar.module.css:73-92 and PermissionSelect.module.css:1-100.
function checkEditorAndPermission(source) {
  const methods = ['composerEditorFontSize', 'permissionPillGlyph', 'permissionMenuGlyph', 'permissionPillShowsText',
    'composerPermissionMaxWidth', 'composerPermissionCompact', 'composerPermissionPadding'].map(name => {
    const start = source.indexOf('  private ' + name + '(');
    assert.notEqual(start, -1, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  });
  const state = runInNewContext(stripTypeScriptTypes('new (class Editor { ' + methods.join('\n') + ' })()'), {
    $r: key => key, COMPOSER_TOOLBAR_BUTTON: 32, COMPOSER_PERMISSION_COMPACT_WIDTH: 220,
    desktopWorkspaceWriteUnavailable: id => id === 'workspace-write'
  });
  state.typography = { textSize: 14 };
  for (const [tablet, size, result] of [[false, 14, 14], [true, 14, 16], [true, 20, 20], [false, 16, 16]]) {
    state.tabletEditor = tablet;
    state.typography.textSize = size;
    assert.equal(state.composerEditorFontSize(), result, 'draft font size');
  }
  state.composerToolbarGap = () => 12;
  for (const [permission, icon] of [['read-only', 'read_only'], ['workspace-write', 'workspace_write'],
    ['danger-full-access', 'full_access'], ['auto', 'auto_review'], ['custom', '']]) {
    state.snapshot = { permission };
    assert.equal(state.permissionPillGlyph(), icon ? 'app.media.dsh_permission_' + icon : '', permission);
    assert.equal(state.permissionMenuGlyph(permission), icon ? 'app.media.dsh_permission_' + icon + '_regular' : undefined,
      'permission menu glyph must use Regular asset: ' + permission);
    for (const width of [0, 180, 460, 461, 720]) {
      state.composerToolbarInnerWidth = () => width;
      assert.equal(state.permissionPillShowsText(), !icon || permission === 'workspace-write' || width === 0 || width > 460,
        'narrow mode must preserve custom names and sandbox notices');
      if (width > 0) {
        assert.equal(state.composerPermissionMaxWidth(), permission === 'workspace-write' ? width : Math.min(width, 220));
      }
    }
  }
  state.embedded = true;
  state.composerToolbarInnerWidth = () => 180;
  assert.equal(state.composerPermissionMaxWidth(), 136);
  assert.equal(state.composerPermissionPadding().left, 8);
  assert.equal(state.composerPermissionPadding().right, 4);
  const start = source.indexOf('private ComposerControls(');
  const controls = source.slice(start, source.indexOf(".key('desktopComposerPermission')", start));
  for (const fragment of ["Image($r('app.media.dsh_composer_add')).width(14).height(14)",
    ".colorFilter($r('app.color.desktop_surface_label_primary'))", 'Image(this.permissionPillGlyph()).width(16).height(16)',
    '.height(28).flexShrink(0).borderRadius(DESKTOP_RADIUS_SM)', 'if (this.permissionPillShowsText())',
    ".fontColor($r('app.color.desktop_surface_label_secondary'))",
    ".colorFilter($r('app.color.desktop_surface_label_caption')).rotate({ angle: this.permissionMenuOpen ? 180 : 0 })"]) {
    assert.ok(controls.includes(fragment), 'permission/attachment control: ' + fragment);
  }
  const editor = source.slice(source.indexOf('.placeholder(this.composerPlaceholder()'), source.indexOf(".onReady((): void => this.prepareComposer())"));
  for (const fragment of ['size: this.composerEditorFontSize()', "fontColor: $r('app.color.desktop_surface_label_caption')",
    ".caretColor($r('app.color.desktop_state_business_primary'))", '.padding({ left: 14, right: 8, top: 7 })']) {
    assert.ok(editor.includes(fragment), 'editor style: ' + fragment);
  }
  assert.ok(source.includes('this.composerTextSize = this.composerEditorFontSize()'));
  assert.ok(source.includes('this.composerEditorFontSize(), this.typography.textFamily, (): void => {'));
  assert.ok(source.includes('textContent: this.draft.text, fontSize: this.composerEditorFontSize()'));
}

function selfTest(source) {
  const baseline = verify(source);
  const cases = [
    { name: '空白会话丢失文件与终端入口', expect: 'atLeastOne',
      mutated: source.replace('!this.blankHeaderChrome() || this.rightDockOpen ||', '!this.blankHeaderChrome() ||') },
    { name: '嵌入空白头部丢失主区域入口', expect: 'atLeastOne',
      mutated: source.replace('return this.embedded || !this.blankHeaderChrome()',
        'return !this.blankHeaderChrome()') },
    { name: '右侧栏展开按钮缺悬停状态', expect: 'atLeastOne',
      mutated: source.replace("this.controlHover('headerDock', hovered)", '') },
    { name: '右侧栏展开按钮丢失圆角', expect: 'atLeastOne',
      mutated: source.replace('.margin({ right: -16 }).borderRadius(DESKTOP_RADIUS_SM)', '.margin({ right: -16 })') },
    { name: '更多按钮丢失 hover 接线', expect: 'atLeastOne',
      mutated: source.replace(".onHover((hovered: boolean): void => { this.controlHover('headerMore', hovered); })", '') },
    { name: '更多按钮禁用不淡化', expect: 'atLeastOne',
      mutated: source.replace('.opacity(this.snapshot?.loading === false ? 1 : 0.4)', '') },
    { name: '环境开关禁用不淡化', expect: 'atLeastOne',
      mutated: source.replace('.opacity(this.canShowSessionPanel() ? 1 : 0.4)', '') },
    { name: '环境开关展开悬停退回 hover 档', expect: 'atLeastOne',
      mutated: source.replace("hovered ? $r('app.color.desktop_surface_active') : $r('app.color.desktop_surface_hover')",
        "hovered ? $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_hover')") },
    { name: '环境开关禁用仍铺 hover 底', expect: 'atLeastOne',
      mutated: source.replace('if (!this.canShowSessionPanel()) { return Color.Transparent; }', '') },
    { name: '标题 crumb 丢失 220 上限', expect: 'atLeastOne',
      mutated: source.replace('            .constraintSize({ maxWidth: 220 })\n', '') },
    { name: '标题簇间距回退 margin-left 10', expect: 'atLeastOne',
      mutated: source.replace(".margin({ left: this.showAgentPreset() ? 20 - (this.compactHeader ? 8 : 10) :\n          (this.compactHeader ? 8 : 10) + 20 })",
        '.margin({ left: 10 })') },
    { name: '定时任务 chip 退回直角', expect: 'atLeastOne',
      mutated: source.replace(".key('desktopSessionScheduleChip').width(28).height(28).padding(0).margin({ left: 4 }).focusOnTouch(false)\n    .borderRadius(28)",
        ".key('desktopSessionScheduleChip').width(28).height(28).padding(0).margin({ left: 4 }).focusOnTouch(false)") },
    { name: '禁用发送按钮再次淡化', expect: 'atLeastOne',
      mutated: source.replace(".enabled(!this.primaryDisabled())", ".opacity(0.4).enabled(!this.primaryDisabled())") },
    { name: '工作区限制提示在窄栏消失', expect: 'atLeastOne',
      mutated: source.replace("desktopWorkspaceWriteUnavailable(this.snapshot?.permission ?? '');", 'false;') },
    { name: '权限图标映射错误', expect: 'atLeastOne',
      mutated: source.replace('app.media.dsh_permission_auto_review', 'app.media.dsh_permission_read_only') },
    { name: '平板字号下限丢失', expect: 'atLeastOne',
      mutated: source.replace('this.tabletEditor ? Math.max(16,', 'this.tabletEditor ? Math.max(14,') },
    { name: '占位色退回系统三级色', expect: 'atLeastOne',
      mutated: source.replace("fontColor: $r('app.color.desktop_surface_label_caption')", "fontColor: $r('sys.color.font_tertiary')") },
    { name: '权限菜单箭头不翻转', expect: 'atLeastOne',
      mutated: source.replace('angle: this.permissionMenuOpen ? 180 : 0', 'angle: 0') },
    { name: '权限菜单外框退回默认 12', expect: 'atLeastOne',
      mutated: source.replace(
        'this.menuOptions?.placement ?? Placement.TopLeft, DESKTOP_RADIUS_LG',
        'this.menuOptions?.placement ?? Placement.TopLeft') },
    { name: '权限药丸 bindMenu 未接 permissionMenuOptions', expect: 'atLeastOne',
      mutated: source.replace(
        '.bindMenu(this.permissionMenuOpen, this.permissionMenuItems(), this.permissionMenuOptions())',
        '.bindMenu(this.permissionMenuOpen, this.permissionMenuItems(), desktopMenuOptions(Placement.TopLeft))') },
    {
      name: '对照臂：当前树零问题',
      mutated: source,
      expect: 0
    },
    {
      name: '发送中仍使用悬停色',
      mutated: source.replace("this.hoveredControl === 'composerSubmit' && !this.primaryDisabled()", "this.hoveredControl === 'composerSubmit' && !this.primaryShowsDisabledStyle()"),
      expect: 'atLeastOne'
    },
    {
      name: '沉浸分支丢失悬停色',
      mutated: source.replace(
        /(\(this\.primaryHovered\(\) && this\.composerSendMaterialHover !== undefined \?[\s\S]*?this\.)composerSendMaterialHover( : this\.composerSendMaterial\))/,
        '$1composerSendMaterial$2'),
      expect: 'atLeastOne'
    },
    {
      name: 'hero 钮铺底换成实色档（错档）',
      mutated: source.replace(
        "'heroOptions' ?\n            $r('app.color.desktop_surface_hover')",
        "'heroOptions' ?\n            $r('app.color.desktop_surface_hover_solid')"),
      expect: 'atLeastOne'
    },
    {
      name: '权限药丸退回系统高亮',
      mutated: source.replace(
        '.key(\'desktopComposerPermission\')',
        '.key(\'desktopComposerPermission\').hoverEffect(HoverEffect.Highlight)'),
      expect: 'atLeastOne'
    },
    {
      name: '加号钮丢了实色铺底令牌',
      mutated: source.replace(
        "$r('app.color.desktop_surface_hover_solid') : $r('app.color.composer_selector_fill')))",
        "$r('app.color.composer_selector_fill') : $r('app.color.composer_selector_fill')))"),
      expect: 'atLeastOne'
    },
    {
      name: '加号钮去掉 HoverEffect.None',
      mutated: source.replace(
        "// 系统 Highlight 是灰档，两套主题都不等于这个值，改成受控实色铺底（2026-12-14）。\n      .hoverEffect(HoverEffect.None)",
        '// 系统 Highlight 是灰档，两套主题都不等于这个值，改成受控实色铺底（2026-12-14）。'),
      expect: 'atLeastOne'
    },
    {
      name: 'onHoverPointer 不再清 hoveredControl',
      mutated: source.replace(
        /^[ \t]*if \(this\.hoveredControl !== ''\) \{ this\.hoveredControl = ''; \}[ \t]*\r?\n/m,
        ''),
      expect: 'atLeastOne'
    },
    {
      name: '编辑器 onHover(false) 不再调用 clearComposerHover',
      mutated: mutateEditorBlock(source, block => block.replace(
        /(\.onHover\(\(\w+: boolean\): void => \{\s*if \(!\w+\) \{)\s*this\.clearComposerHover\(\);(\s*\})/,
        '$1$2')),
      expect: 'atLeastOne'
    },
    {
      name: 'clearComposerHover 遗漏 this.composer.clearHover()',
      mutated: mutateClearComposerHover(source, body => body.replace('this.composer.clearHover();', '')),
      expect: 'atLeastOne'
    },
    {
      name: 'clearComposerHover 遗漏 hoveredComposerQuoteText 清理',
      mutated: mutateClearComposerHover(source, body => body.replace(
        /\s*if \(this\.hoveredComposerQuoteText !== -1\) \{ this\.hoveredComposerQuoteText = -1; \}/,
        '')),
      expect: 'atLeastOne'
    },
    { name: '权限菜单行误用 Medium 描边图标', expect: 'atLeastOne',
      mutated: source.replace("case 'read-only': return $r('app.media.dsh_permission_read_only_regular');",
        "case 'read-only': return $r('app.media.dsh_permission_read_only');") },
    { name: '权限菜单行键盘焦点回退 2px 环', expect: 'atLeastOne',
      mutated: source.replace('focusRing: false,\n      focusVisible: this.permissionMenuKeyboard,',
        'focusRing: true,\n      focusVisible: this.permissionMenuKeyboard,') },
    { name: '权限菜单收起保留键盘模态', expect: 'atLeastOne',
      mutated: source.replace('private permissionMenuOpenChanged(): void {\n    if (!this.permissionMenuOpen) {',
        'private permissionMenuOpenChanged(): void {\n    if (this.permissionMenuOpen) {') }
  ];
  let failed = 0;
  if (baseline.length !== 0) {
    failed += 1;
    console.log(`  FAIL  对照臂应零问题，实际 ${baseline.length} 条：${baseline.join('；')}`);
  } else {
    console.log('  ok    对照臂：当前树零问题');
  }
  for (const testCase of cases.filter(test => test.expect !== 0)) {
    if (testCase.mutated === source) {
      failed += 1;
      console.log(`  FAIL  ${testCase.name}（变异没落地：替换串没命中）`);
      continue;
    }
    const problems = verify(testCase.mutated);
    const passed = testCase.expect === 'atLeastOne' ? problems.length > 0 : problems.length === testCase.expect;
    if (passed) {
      console.log(`  ok    ${testCase.name}（判红 ${problems.length} 条）`);
    } else {
      failed += 1;
      console.log(`  FAIL  ${testCase.name}（期望判红，实际 ${problems.length} 条）`);
    }
  }
  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  console.log(`自检通过：1 个对照臂 + ${cases.length - 1} 个变异体都按预期判定`);
}

function main() {
  if (!existsSync(SOURCE)) {
    console.error(`前置缺失：${relative(ROOT, SOURCE)} 不在`);
    process.exit(3);
  }
  const source = readFileSync(SOURCE, 'utf8');
  if (process.argv.slice(2).includes('--self-test')) {
    selfTest(source);
    return;
  }
  const problems = verify(source);
  if (problems.length > 0) {
    for (const problem of problems) { console.log(`  FAIL  ${problem}`); }
    console.error(`❌ ${problems.length} 处 hover 口径不符（见上）`);
    process.exit(1);
  }
  console.log('✅ 输入区受控 hover、触屏清理和发送钮 24 个状态组合通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-composer-hover.mjs')) { main(); }
