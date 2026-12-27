// Rows.module.css:32-111, 241-271, 326-331, 445-475. Replay the ArkTS state helpers.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

function verify(source) {
  const result = source.slice(0, source.indexOf('export struct DesktopWorkspaceSearchResults'));
  assert.ok(result.includes(".backgroundColor(this.rowFill()).hoverEffect(HoverEffect.None)"));
  assert.doesNotMatch(result, /workspace_selection|HoverEffect\.Auto/);
  assert.equal(result.match(/\.focusBox\(desktopFocusBox\(\)\)/g)?.length, 2);
  for (const anchor of [
    ".width('calc(100% - 6vp)').margin({ left: 3, right: 3 }).borderRadius(SEARCH_ROW_RADIUS)",
    'const SEARCH_ROW_RADIUS: number = 13;',
    '.height(48).padding({ left: 9, right: 9, top: 4, bottom: 4 }).borderRadius(Radius.L)',
    "LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_tertiary'))",
    'Circle().width(6).height(6).fill(this.markerColor())', '.width(10).height(10)', '.fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)',
    '.width(16).height(20)',
    '.fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)', "this.row.snippet ? '40%' : '100%'",
    '.padding({ left: 22 })', '.colorFilter(this.restoreInk())', '.enabled(this.restoreEnabled)',
    '.width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS)', '.accessibilitySelected(this.selected)',
    ".onDisAppear((): void => { this.resetPointer(); })", "@Watch('resetPointer') queryRevision",
    "@Watch('resetPointer') hoverPointer", 'this.rowHover(inside)', 'this.restoreFocused = true',
    'this.restoreFocused = false', 'if (this.showRestore())'
  ]) assert.ok(result.includes(anchor), '搜索行绑定缺失 ' + anchor);
  assert.ok(result.includes('const SEARCH_METADATA_LINE: number = 17;'));
  assert.ok(!source.includes('sys.color.'), '搜索组件不得残留系统色');
  assert.equal(result.match(/\.fontSize\(Fs\.CAPTION\)\.lineHeight\(SEARCH_METADATA_LINE\)/g)?.length, 2);
  assert.ok(source.includes('queryRevision: this.queryRevision, hoverPointer: this.hoverPointer, keyboardModality: this.keyboardModality'));
  assert.ok(source.includes('this.currentQuery = normalized;\n    this.queryRevision++;'));
  const methods = ['resetPointer','rowHover','rowFill','showRestore','restoreInk','rowInk','markerColor','refreshResults'].map(name => {
    const start = source.indexOf('private ' + name + '(');
    assert.notEqual(start, -1, name);
    return source.slice(start,source.indexOf('\n  }',start) + 4);
  });
  const Row = runInNewContext(stripTypeScriptTypes('(class Row {\n' + methods.join('\n') + '\n})'),
    { $r: key => key, Color: { Transparent: 'clear' } });
  const row = new Row();
  for (const [state, color] of [['pending', 'app.color.desktop_state_warn_primary'],
    ['failed', 'app.color.desktop_state_error_primary'], ['unread', 'app.color.desktop_state_success_primary'],
    ['', 'app.color.desktop_surface_label_tertiary']]) {
    row.marker = () => state;
    assert.equal(row.markerColor(), color, '搜索状态点取色 ' + state);
  }
  Object.assign(row,{ row:{ archived:true }, hoverPointer:true, mayRestore:true, restoreEnabled:true,
    selected:false, hovered:false, restoreHovered:false, restoreFocused:false, keyboardModality:false });
  assert.equal(row.rowFill(), 'clear');
  assert.equal(row.showRestore(), false);
  row.rowHover(true);
  assert.equal(row.showRestore(), true);
  assert.equal(row.rowFill(), 'app.color.desktop_surface_hover');
  row.restoreHovered = true;
  assert.equal(row.restoreInk(), 'app.color.desktop_surface_label_primary');
  row.restoreEnabled = false;
  assert.equal(row.restoreInk(), 'app.color.desktop_surface_label_tertiary');
  row.resetPointer();
  assert.equal(row.rowFill(), 'clear');
  assert.equal(row.restoreHovered, false);
  row.selected = true;
  assert.equal(row.rowFill(), 'app.color.desktop_surface_hover');
  row.keyboardModality = true;
  assert.equal(row.showRestore(), true);
  row.keyboardModality = false;
  row.restoreFocused = true;
  row.rowHover(false);
  assert.equal(row.showRestore(), true);
  row.restoreFocused = false;
  row.hoverPointer = false;
  row.selected = false;
  row.rowHover(true);
  assert.equal(row.hovered, false);
  assert.equal(row.rowFill(), 'clear');
  assert.equal(row.showRestore(), true);
  row.mayRestore = false;
  assert.equal(row.showRestore(), false);
  assert.equal(row.rowInk('base'), 'app.color.desktop_surface_label_caption');
  row.row.archived = false;
  assert.equal(row.rowInk('base'), 'base');
  const items = [{ id: 'one' }, { id: 'two' }];
  Object.assign(row,{ matches: items, queryRevision: 1, syncAnnouncement() {},
    index:{ results: () => ({ items: items.map(item => ({...item})) }) } });
  row.refreshResults();
  assert.equal(row.queryRevision,1);
  items.reverse();
  row.refreshResults();
  assert.equal(row.queryRevision,2);
}

export function checkWorkspaceSearchVisuals(root, selfTest) {
  const source = readFileSync(join(root,'entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets'),'utf8').replaceAll('\r\n','\n');
  verify(source);
  if (!selfTest) return 0;
  const cases = [
    ['desktop_surface_hover','workspace_selection'], ['this.selected || ',''],
    ['this.hoverPointer && inside','inside'], [' || this.keyboardModality',''], [' || this.restoreFocused',''],
    ["@Watch('resetPointer') queryRevision",'queryRevision'], ['this.restoreEnabled && this.hoverPointer', 'this.hoverPointer'],
    ['this.mayRestore &&',''], ['SEARCH_METADATA_LINE: number = 17', 'SEARCH_METADATA_LINE: number = 20'],
    ['.borderRadius(SEARCH_ROW_RADIUS)', '.borderRadius(Radius.S)'], ['SEARCH_ROW_RADIUS: number = 13', 'SEARCH_ROW_RADIUS: number = 16'],
    ['Circle().width(6).height(6)', 'Circle().width(7).height(7)'],
    ["LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_tertiary'))", "LoadingProgress().width(11).height(11).color($r('sys.color.font_tertiary'))"],
    ["$r('app.color.desktop_state_success_primary')", "$r('sys.color.font_tertiary')"],
    ['.focusBox(desktopFocusBox())',''], ['desktop_surface_label_caption','desktop_surface_label_tertiary'],
    ['next.length !== this.matches.length || next.some', 'next.length !== this.matches.length && next.some']
  ];
  for (const [from,to] of cases) {
    const changed = source.replaceAll(from,to);
    assert.notEqual(changed,source,'未命中搜索变异 ' + from);
    assert.throws(()=>verify(changed), '搜索行反例未判红 ' + from);
  }
  return cases.length;
}
