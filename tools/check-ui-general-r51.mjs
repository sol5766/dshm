#!/usr/bin/env node
// R51-5（UI A）/ F01：通用设置页壳对齐门禁。
// 锁：页面标题 18/28/500、页根 8/28 间距、常规/会话偏好卡壳 r20 + padding 0 16 +
// settings-card-fill/stroke、主题旧 r12/workspace_panel 回归、深/浅语义色、行内分隔、
// 按钮度量与焦点/a11y 旧契约。--self-test 做变异回测。
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SG = 'entry/src/main/ets/view/SettingsGeneral.ets';
const PERM = 'entry/src/main/ets/desktop/DesktopPermissionDefault.ets';
const LANG = 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets';
const THEME = 'entry/src/main/ets/desktop/DesktopThemeSettings.ets';

function readDefault(file) {
  return readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
}

function between(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return '';
  const b = endNeedle ? src.indexOf(endNeedle, a + startNeedle.length) : -1;
  return src.slice(a, b < 0 ? src.length : b);
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function lastBuilder(src) {
  const i = src.lastIndexOf('build() {');
  return i < 0 ? '' : src.slice(i);
}


function method(source, name) {
  const start = source.indexOf('private ' + name + '(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, name);
  return source.slice(start, end + 4);
}

function checkGroupStates(general, theme) {
  const groupMethods = ['displayGroupVisible', 'displayRowAfterPermission', 'displayRowAfterTranscript',
    'displayRowAfterRecommendations', 'displayRowAfterCodingTools', 'previewVisible'].map(name => method(general, name));
  const Group = runInNewContext(stripTypeScriptTypes('(class { ' + groupMethods.join('\n') + ' })'));
  const row = new Group();
  row.usesTranscriptRows = () => true;
  for (let mask = 0; mask < 128; mask++) {
    row.desktopShortcuts = Boolean(mask & 1);
    row.permissionServed = Boolean(mask & 2);
    row.otherGroups = () => mask & 4 ? [{}] : [];
    row.codingTools = { available: Boolean(mask & 8) };
    row.chatPreferenceItems = () => mask & 16 ? [{}] : [];
    row.recommendationDocument = mask & 32 ? {} : undefined;
    row.previewDocument = mask & 64 ? {} : undefined;
    const preview = row.desktopShortcuts && Boolean(mask & 64);
    const recommended = row.desktopShortcuts && Boolean(mask & 32);
    const later = Boolean(mask & 28) || recommended || preview;
    assert.equal(row.previewVisible(), preview);
    assert.equal(row.displayRowAfterCodingTools(), Boolean(mask & 16) || preview);
    assert.equal(row.displayRowAfterRecommendations(), Boolean(mask & 24) || preview);
    assert.equal(row.displayRowAfterTranscript(), Boolean(mask & 24) || recommended || preview);
    assert.equal(row.displayRowAfterPermission(), later);
    assert.equal(row.displayGroupVisible(), (mask & 3) === 3 || later);
  }
  const fields = ['preference', 'text', 'textFontFamily', 'codeFontFamily', 'code', 'terminalFontFamily', 'term'];
  const constants = theme.slice(theme.indexOf('const THEME_DETAIL_FIELDS:'));
  const Theme = runInNewContext(stripTypeScriptTypes(constants + '\n(class { ' + method(theme, 'hasRowAfter') + ' })'),
    { DESKTOP_TEXT_SIZE: { field: 'text' }, DESKTOP_CODE_SIZE: { field: 'code' }, DESKTOP_TERMINAL_SIZE: { field: 'term' } });
  const instance = new Theme();
  for (let mask = 1; mask < 128; mask++) {
    instance.item = field => mask & (1 << fields.indexOf(field)) ? {} : undefined;
    for (const expanded of [false, true]) {
      instance.expanded = expanded;
      const visible = fields.filter((key, i) => (expanded || i < 2) && instance.item(key));
      for (const problem of ['', 'failed']) {
        instance.problem = problem;
        for (const key of visible) assert.equal(instance.hasRowAfter(key), !!problem || key !== visible.at(-1));
      }
    }
  }
}

export function evaluate(overrides = new Map()) {
  const rd = (f) => (overrides.has(f) ? overrides.get(f) : readDefault(f));
  const sg = rd(SG), perm = rd(PERM), lang = rd(LANG), theme = rd(THEME);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg) => {
    if (!re.test(src)) bad(code, msg);
  };

  // ── SettingsGeneral：标题 + 页根 8 + 组距 28 + 分组共用卡壳 ──
  const build = between(sg, 'build() {', 'diagnosticsEntry() {');
  const titleIdx = sg.search(/Text\(\$r\('app\.string\.desktop_settings_general_title'\)\)/);
  if (titleIdx < 0) bad('SG_TITLE', '缺页面标题 Text($r(app.string.desktop_settings_general_title))');
  else {
    const line = sg.slice(titleIdx, sg.indexOf('\n', titleIdx));
    if (!/\.fontSize\(Fs\.TITLE_M\)/.test(line)) bad('SG_TITLE_SIZE', '标题字号应为 Fs.TITLE_M(18)（WebUI .title 18px）');
    if (!/\.lineHeight\(28\)/.test(line)) bad('SG_TITLE_LH', '标题行高应为 28');
    if (!/\.fontWeight\(FontWeight\.Medium\)/.test(line)) bad('SG_TITLE_WEIGHT', '标题字重应为 Medium(500)');
    if (!/\.margin\(\{ bottom: 10 \}\)/.test(line)) bad('SG_TITLE_GAP', '标题 bottom 10 + 首卡 top 14 应合 24（WebUI gap 28 - 4）');
    if (!/\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(line)) bad('SG_TITLE_COLOR', '标题应使用动态 font_primary（深/浅色一致）');
  }
  need(build, /\.padding\(\{ top: 8, bottom: 8 \}\)/, 'SG_ROOT_PAD', '页根缺 .padding({ top: 8, bottom: 8 })（WebUI .section padding 8px 0）');
  const general = between(sg, 'private generalBlock()', 'private displayGroupVisible()');
  const display = between(sg, 'private displayBlock()', 'private interactionBlock()');
  need(build, /this\.generalBlock\(\)\s*this\.displayBlock\(\)[\s\S]*?this\.interactionBlock\(\)/, 'SG_ORDER', '常规、会话偏好、交互分组顺序回退');
  need(general, /if \(this\.languageAvailable\(\) \|\| this\.themeItems\(\)\.length > 0\)/, 'SG_EMPTY', '常规空组必须隐藏');
  need(general, /desktop_settings_general_group_title[\s\S]*?DesktopLanguagePreference\(\{[\s\S]*?divider: this\.themeItems\(\)\.length > 0[\s\S]*?DesktopThemeSettings\(\{/, 'SG_GENERAL', '常规标题、语言、外观顺序或分隔回退');
  need(display, /desktop_settings_chat_group_title[\s\S]*?if \(this\.desktopShortcuts && this\.permissionServed\)[\s\S]*?DesktopPermissionDefault\(\{[\s\S]*?divider: this\.displayRowAfterPermission\(\)[\s\S]*?this\.savePermission\(id, acknowledged\)[\s\S]*?DesktopTranscriptPreferences\(\{/, 'SG_PERMISSION', '默认权限应为会话偏好首行，保留写入与分隔');
  for (const [w, label] of [[general, '常规'], [display, '会话偏好']]) {
    need(w, /Column\(\{ space: 10 \}\)/, 'SG_CARD_GAP', label + '标题距卡片应为 10');
    need(w, /\.width\('100%'\)\s*\.padding\(\{ left: 16, right: 16 \}\)/, 'SG_CARD_PAD', label + '卡缺 padding 0 16');
    need(w, /\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/, 'SG_CARD_STROKE_W', label + '卡缺 0.5 描边');
    need(w, /\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)/, 'SG_CARD_STROKE_C', label + '卡缺 l4 描边');
    need(w, /\.borderRadius\(Radius\.XL\)/, 'SG_CARD_RADIUS', label + '卡缺 r20');
    need(w, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)/, 'SG_CARD_FILL', label + '卡缺 layer2');
    need(w, /\.margin\(\{ top: 14, bottom: 14 \}\)/, 'SG_CARD_GAP', label + '组上下间距应为 14');
    if ((w.match(/\.borderRadius\(Radius\.XL\)/g) ?? []).length !== 1) bad('SG_CARD_COUNT', label + '应共享一张卡');
  }
  for (const component of ['DesktopLanguagePreference', 'DesktopPermissionDefault', 'DesktopThemeSettings']) {
    if (sg.split(component + '({').length !== 2) bad('SG_DUPLICATE', component + '必须只挂载一次');
  }
  if (/\.borderRadius\(Radius\.(M|XL)\)|\.backgroundColor\(|\.padding\(\{ left: (12|16), right:/.test(stripComments(lastBuilder(theme)))) {
    bad('THEME_NESTED', '外观组件不能重复套卡或左右留白');
  }
  if (/workspace_panel/.test(stripComments(theme))) bad('THEME_OLD_TOKEN', '主题块仍引用旧 workspace_panel');
  need(sg, /matchMediaSync\('\(max-width: 767vp\)'\)/, 'SG_WIDTH', '通用组窄屏断点回退');
  need(sg, /this\.rowGutter = result\.matches \? 16 : 48/, 'SG_WIDTH', '窄屏/宽屏沟槽回退');
  need(sg, /this\.widthQuery\?\.off\('change', this\.onWidthChange\)/, 'SG_WIDTH', '缺少断点监听解绑');
  if (!['DesktopLanguagePreference', 'DesktopPermissionDefault', 'DesktopThemeSettings'].every(name =>
    between(sg, name + '({', '})').includes('rowGutter: this.rowGutter'))) bad('SG_WIDTH', '语言、权限、主题须接收实时沟槽');
  need(perm, /this\.problem \|\| !this\.currentModeUnavailable\(\)/, 'PERM_LIMIT', '不可用模式也必须保留保存失败提示');
  need(perm, /if \(this\.currentModeUnavailable\(\)\) \{\s*this\.WorkspaceLimit\(\)/, 'PERM_LIMIT', '缺少命令受限提示');
  need(perm, /desktop_default_permission_limit_show[\s\S]*?this\.limitExpanded = !this\.limitExpanded[\s\S]*?if \(this\.limitExpanded\)[\s\S]*?desktop_sandbox_workspace_unavailable_desc/, 'PERM_LIMIT', '权限说明必须可展开查看完整限制');
  need(perm, /label: this\.optionText\(option\) \+ \(unavailable \? this\.unavailableSuffix\(\) : ''\)/, 'PERM_LIMIT', '菜单必须在选择前标注限制');
  need(perm, /this\.selectorHovered && this\.canChooseDefault\(\) \? \$r\('app\.color\.desktop_surface_hover'\)/, 'PERM_HOVER', '默认权限悬停不得作用到禁用按钮');
  try { checkGroupStates(sg, theme); } catch (error) { bad('SG_STATE', error.message); }

  // ── 深浅色：四个文件新增/卡片区域不得出现硬编码色值；必须走动态资源 ──
  for (const [src, name] of [[sg, 'SettingsGeneral'], [perm, 'DesktopPermissionDefault'], [lang, 'DesktopLanguagePreference'], [theme, 'DesktopThemeSettings']]) {
    if (/(backgroundColor|borderColor|fontColor)\(\s*['"]#[0-9a-fA-F]{3,8}['"]\s*\)/.test(src)) {
      bad('DARK_RAW_HEX', `${name} 出现硬编码十六进制色值，破坏深/浅模式`);
    }
  }
  const darkColors = readFileSync(join(ROOT, 'entry/src/main/resources/dark/element/color.json'), 'utf8')
    + '\n' + readFileSync(join(ROOT, 'entry/src/main/resources/dark/element/desktop_surface_tokens.json'), 'utf8');
  for (const tok of ['desktop_surface_layer2', 'desktop_hairline_l4', 'desktop_hairline_l2']) {
    if (!darkColors.includes(`"${tok}"`)) bad('DARK_TOKEN', `dark 颜色资源缺 ${tok}`);
  }
  const baseColors = readFileSync(join(ROOT, 'entry/src/main/resources/base/element/color.json'), 'utf8')
    + '\n' + readFileSync(join(ROOT, 'entry/src/main/resources/base/element/desktop_surface_tokens.json'), 'utf8');
  for (const tok of ['desktop_surface_layer2', 'desktop_hairline_l4']) {
    if (!baseColors.includes(`"${tok}"`)) bad('LIGHT_TOKEN', `base 颜色资源缺 ${tok}`);
  }

  // ── 行内已有分隔逻辑保留（避免被误删/重复） ──
  const permRow = lastBuilder(perm);
  need(permRow, /\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.border\(\{ width: \{ bottom: this\.divider \? 0\.5 : 0 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/, 'PERM_ROW_DIVIDER', '权限行 padding16 + 0.5 hairline_l2 分隔回归');
  const langRow = lastBuilder(lang);
  need(langRow, /\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/, 'LANG_ROW_DIVIDER', '语言行 padding16 + 0.5 desktop_hairline_l2 分隔回归（R55-1 B-05）');
  const hairlines = (theme.match(/\.border\(\{ width: \{ bottom: (?:this\.divider|this\.hasRowAfter\([^)]+\)) \? 0\.5 : 0 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/g) || []).length;
  if (hairlines < 3) bad('THEME_ROW_DIVIDER', `主题块行分隔仅 ${hairlines} 处（需 ≥3）`);
  const permPads = (permRow.match(/padding\(\{ top: 16, bottom: 16 \}\)/g) || []).length;
  if (permPads < 1) bad('PERM_ROW_PAD', '权限行缺 padding 16');

  // ── 按钮度量 / 焦点 / a11y 旧契约 ──
  for (const [src, name, focusBox] of [
    [perm, 'DesktopPermissionDefault', 'desktopFocusBox'],
    [lang, 'DesktopLanguagePreference', 'desktopFocusBox'],
    [theme, 'DesktopThemeSettings', 'outlineFocusBox']
  ]) {
    need(src, new RegExp(`\\.focusBox\\(${focusBox}\\(\\)\\)\\.focusOnTouch\\(false\\)`), 'A11Y_FOCUSBOX', `${name} 缺 focusBox(${focusBox}()).focusOnTouch(false)`);
    need(src, /Button\(\{ type: ButtonType\.Normal/, 'BTN_NORMAL', `${name} 按钮应为 ButtonType.Normal`);
  }
  need(perm, /Button\(\$r\('[^']+'\),\s*\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\)[\s\S]{0,400}?\.height\(36\)\.borderRadius\(Radius\.M\)/, 'PERM_BTN_METRICS', '权限确认/取消按钮度量(h36/r12)回归');
  need(perm, /\.key\('desktopDefaultPermission'\)\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)\.borderRadius\(Radius\.M\)/, 'PERM_SELECTOR_METRICS', '权限选择器 h36/pad14/r12 回归');
  need(lang, /\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/, 'LANG_BTN_METRICS', '语言选择按钮 h36/pad14-40/r12 回归');
  need(lang, /\.accessibilityText\(this\.title\(\)\)\.accessibilityDescription\(this\.valueLabel\(\)\)/, 'LANG_A11Y', '语言按钮 a11y 文案回归');
  need(theme, /\.accessibilityText\(this\.appearanceLabel\(value\)\)\.accessibilitySelected\(this\.appearanceValue\(\) === value\)/, 'THEME_A11Y', '外观选项 a11y 选中态回归');
  // SettingsGeneral 里 diagnosticsEntry 的既有 Normal 按钮（r41 残留台账：合并 main 后行号会随设置页改动位移，按 builder 锚点锁定）
  const lines = sg.split('\n');
  const residualIdx = lines.findIndex((line, i) => /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\)/.test(line)
    && lines.slice(Math.max(0, i - 4), i).join('\n').includes('diagnosticsEntry()'));
  if (residualIdx < 0) {
    bad('R41_RESIDUAL', 'SettingsGeneral diagnosticsEntry 的 r41 Normal 按钮残留丢失或变形');
  }
  return v;
}

function selfTest() {
  let ok = true;
  const report = (name, passed, detail) => {
    console.log(`${passed ? 'PASS' : 'FAIL'} self-test ${name}${detail ? ' :: ' + detail : ''}`);
    if (!passed) ok = false;
  };
  const base = evaluate();
  report('baseline-green', base.length === 0, base.length ? `${base.length} violations (${base[0].code}: ${base[0].msg})` : '0 violations');
  const files = { [SG]: readDefault(SG), [PERM]: readDefault(PERM), [LANG]: readDefault(LANG), [THEME]: readDefault(THEME) };
  const expectRed = (name, code, file, fn) => {
    const m = new Map([[file, fn(files[file])]]);
    const v = evaluate(m);
    const hit = v.find((x) => x.code === code);
    report(name, Boolean(hit), hit ? hit.msg : `期望 ${code}，实际 [${[...new Set(v.map((x) => x.code))].join(',') || '无违规'}]`);
  };
  expectRed('title-size', 'SG_TITLE_SIZE', SG, (s) => s.replace('.fontSize(Fs.TITLE_M).lineHeight(28)', '.fontSize(Fs.TITLE_S).lineHeight(28)'));
  expectRed('title-gap', 'SG_TITLE_GAP', SG, (s) => s.replace(".width('100%').margin({ bottom: 10 })", ".width('100%')"));
  expectRed('root-pad', 'SG_ROOT_PAD', SG, (s) => s.replace('.padding({ top: 8, bottom: 8 })', ''));
  expectRed('card-radius', 'SG_CARD_RADIUS', SG, (s) => s.replaceAll('.borderRadius(Radius.XL)', '.borderRadius(Radius.M)'));
  expectRed('card-stroke', 'SG_CARD_STROKE_C', SG, (s) => s.replace(/desktop_hairline_l4/g, 'desktop_hairline_l2'));
  expectRed('card-fill', 'SG_CARD_FILL', SG, (s) => s.replace(/desktop_surface_layer2/g, 'workspace_panel'));
  expectRed('theme-old-token', 'THEME_OLD_TOKEN', THEME, s => s.replace('appearance_selected_fill', 'workspace_panel'));
  expectRed('theme-nested-card', 'THEME_NESTED', THEME, s => s.replace('this.AppearanceOption(\'light\'', '.borderRadius(Radius.XL)\n          this.AppearanceOption(\'light\''));
  expectRed('dark-raw-hex', 'DARK_RAW_HEX', SG, s => s.replace(".backgroundColor($r('app.color.desktop_surface_layer2'))", ".backgroundColor('#ffffff')"));
  expectRed('general-order', 'SG_ORDER', SG, s => s.replace('this.generalBlock()', 'this.interactionBlock()'));
  expectRed('general-duplicate', 'SG_DUPLICATE', SG, s => s + '\nDesktopLanguagePreference({})');
  expectRed('permission-only', 'SG_STATE', SG, s => s.replace('return (this.desktopShortcuts && this.permissionServed) || ', 'return '));
  expectRed('theme-trailing-divider', 'SG_STATE', THEME, s => s.replace('if (!this.expanded) { return false; }', 'if (!this.expanded) { return true; }'));
  expectRed('risk-hidden', 'PERM_LIMIT', PERM, s => s.replace('this.WorkspaceLimit()', ''));
  expectRed('risk-no-details', 'PERM_LIMIT', PERM, s => s.replace('desktop_sandbox_workspace_unavailable_desc', 'desktop_default_permission_description'));
  expectRed('narrow-gutter', 'SG_WIDTH', SG, s => s.replace('result.matches ? 16 : 48', '48'));
  expectRed('disabled-hover', 'PERM_HOVER', PERM, s => s.replace('this.selectorHovered && this.canChooseDefault()', 'this.selectorHovered'));
  expectRed('perm-divider', 'PERM_ROW_DIVIDER', PERM, (s) => s.replace("color: $r('app.color.desktop_hairline_l2')", "color: $r('sys.color.comp_divider')"));
  expectRed('lang-divider', 'LANG_ROW_DIVIDER', LANG, (s) => s.replace(".borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))", ".borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('sys.color.comp_divider'))"));
  expectRed('perm-btn-metrics', 'PERM_BTN_METRICS', PERM, (s) => s.replaceAll('.height(36).borderRadius(Radius.M)', '.height(40).borderRadius(Radius.M)'));
  expectRed('focusbox', 'A11Y_FOCUSBOX', LANG, (s) => s.replace(/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/g, ''));
  expectRed('theme-focusbox-anchor', 'A11Y_FOCUSBOX', THEME, (s) => s.replaceAll('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)'));
  expectRed('r41-residual', 'R41_RESIDUAL', SG, (s) => s.replace('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })', 'Button({ type: ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL })'));
  if (!ok) { console.error('FAIL R51-5 UI general gate self-test'); process.exit(1); }
  console.log('PASS R51-5 UI general gate self-test');
}

if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  const v = evaluate();
  if (v.length) {
    console.error(`FAIL R51-5 UI A 通用设置壳门禁：${v.length} 项违规`);
    for (const x of v) console.error(` - [${x.code}] ${x.msg}`);
    process.exit(1);
  }
  console.log('PASS R51-5 UI A 通用设置壳门禁：标题/8-28 间距/卡片壳/主题 token/深浅色/行分隔/按钮-a11y 全部锁定');
}