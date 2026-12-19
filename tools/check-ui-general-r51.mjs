#!/usr/bin/env node
// R51-5（UI A）/ F01：通用设置页壳对齐门禁。
// 锁：页面标题 18/28/500、页根 8/28 间距、权限/语言/主题卡壳 r20 + padding 0 16 +
// settings-card-fill/stroke、主题旧 r12/workspace_panel 回归、深/浅语义色、行内分隔、
// 按钮度量与焦点/a11y 旧契约。--self-test 做变异回测。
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

export function evaluate(overrides = new Map()) {
  const rd = (f) => (overrides.has(f) ? overrides.get(f) : readDefault(f));
  const sg = rd(SG), perm = rd(PERM), lang = rd(LANG), theme = rd(THEME);
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const need = (src, re, code, msg) => {
    if (!re.test(src)) bad(code, msg);
  };

  // ── SettingsGeneral：标题 + 页根 8 + 组距 28 + 三张卡壳 ──
  const build = between(sg, 'build() {', 'diagnosticsEntry() {');
  const titleIdx = sg.search(/Text\(\$r\('app\.string\.settings_general'\)\)/);
  if (titleIdx < 0) bad('SG_TITLE', '缺页面标题 Text($r(app.string.settings_general))');
  else {
    const line = sg.slice(titleIdx, sg.indexOf('\n', titleIdx));
    if (!/\.fontSize\(Fs\.TITLE_M\)/.test(line)) bad('SG_TITLE_SIZE', '标题字号应为 Fs.TITLE_M(18)（WebUI .title 18px）');
    if (!/\.lineHeight\(28\)/.test(line)) bad('SG_TITLE_LH', '标题行高应为 28');
    if (!/\.fontWeight\(FontWeight\.Medium\)/.test(line)) bad('SG_TITLE_WEIGHT', '标题字重应为 Medium(500)');
    if (!/\.margin\(\{ bottom: 10 \}\)/.test(line)) bad('SG_TITLE_GAP', '标题 bottom 10 + 首卡 top 14 应合 24（WebUI gap 28 - 4）');
    if (!/\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(line)) bad('SG_TITLE_COLOR', '标题应使用动态 font_primary（深/浅色一致）');
  }
  need(build, /\.padding\(\{ top: 8, bottom: 8 \}\)/, 'SG_ROOT_PAD', '页根缺 .padding({ top: 8, bottom: 8 })（WebUI .section padding 8px 0）');
  const margins = (build.match(/\.margin\(\{ top: 14, bottom: 14 \}\)/g) || []).length;
  if (margins < 4) bad('SG_GAP28', `卡片 margin top/bottom 14 仅 ${margins} 处（需 ≥4 以维持 28 组距）`);

  const wrapOf = (needle) => {
    const i = build.indexOf(needle);
    if (i < 0) return '';
    const start = build.lastIndexOf('Column() {', i);
    if (start < 0) return '';
    // 下一个同缩进（10 空格）的顶层 if ( 才是块边界；组件内部的 if ( 更深缩进。
    const rest = build.slice(i);
    const m = /\n {10}if \(/.exec(rest);
    return build.slice(start, m ? i + m.index : i + 900);
  };
  for (const [needle, label] of [
    ['DesktopPermissionDefault(', '权限'],
    ['DesktopLanguagePreference(', '语言']
  ]) {
    const w = wrapOf(needle);
    if (!w) { bad('SG_CARD_MISSING', `${label}块缺卡壳 Column 包裹`); continue; }
    need(w, /\.width\('100%'\)\.padding\(\{ left: 16, right: 16 \}\)/, 'SG_CARD_PAD', `${label}卡缺 padding 0 16`);
    need(w, /\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/, 'SG_CARD_STROKE_W', `${label}卡缺 0.5 描边宽度`);
    need(w, /\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)/, 'SG_CARD_STROKE_C', `${label}卡缺 settings-card-stroke(l4)`);
    need(w, /\.borderRadius\(Radius\.XL\)/, 'SG_CARD_RADIUS', `${label}卡圆角应为 Radius.XL(20)`);
    need(w, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)/, 'SG_CARD_FILL', `${label}卡缺 settings-card-fill(layer2)`);
    need(w, /\.margin\(\{ top: 14, bottom: 14 \}\)/, 'SG_CARD_GAP', `${label}卡缺 14/14 组距`);
  }
  // 外观/字体块：卡片壳在 DesktopThemeSettings 根（下方锁），外层只要求 100% + 14/14 组距。
  const themeWrap = wrapOf('DesktopThemeSettings(');
  if (!themeWrap) bad('SG_CARD_MISSING', '外观/字体块缺外层 Column 包裹');
  else {
    need(themeWrap, /\.width\('100%'\)/, 'SG_THEME_WRAP', '外观/字体外层缺 width 100%');
    need(themeWrap, /\.margin\(\{ top: 14, bottom: 14 \}\)/, 'SG_CARD_GAP', '外观/字体卡缺 14/14 组距');
  }

  // ── DesktopThemeSettings 块根：r20 / padding 0 16 / layer2 / hairline_l4；禁用旧 r12+workspace_panel ──
  const tBuild = lastBuilder(theme);
  const tRoot = tBuild.slice(Math.max(0, tBuild.lastIndexOf('Column(') - 80));
  if (!/\.padding\(\{ left: 16, right: 16, top: 0, bottom: 0 \}\)/.test(tRoot)) bad('THEME_ROOT_PAD', '主题块根 padding 应为 0 16（旧 12）');
  if (/\.padding\(\{ left: 12, right: 12/.test(theme)) bad('THEME_OLD_PAD12', '主题块仍在用旧左右 12 内缩');
  if (/workspace_panel/.test(stripComments(theme))) bad('THEME_OLD_TOKEN', '主题块仍引用旧 workspace_panel');
  if (!/\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/.test(tRoot)) bad('THEME_ROOT_STROKE_W', '主题块根缺 0.5 描边');
  if (!/\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)/.test(tRoot)) bad('THEME_ROOT_STROKE_C', '主题块根缺 settings-card-stroke(l4)');
  if (!/\.borderRadius\(Radius\.XL\)/.test(tRoot)) bad('THEME_ROOT_RADIUS', '主题块根圆角应为 Radius.XL(20)');
  if (/\.borderRadius\(Radius\.M\)/.test(tRoot)) bad('THEME_OLD_R12', '主题块根仍在用旧 Radius.M(12)');
  if (!/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)/.test(tRoot)) bad('THEME_ROOT_FILL', '主题块根缺 settings-card-fill(layer2)');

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
  need(permRow, /\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.border\(\{ width: \{ bottom: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/, 'PERM_ROW_DIVIDER', '权限行 padding16 + 0.5 hairline_l2 分隔回归');
  const langRow = lastBuilder(lang);
  need(langRow, /\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.borderWidth\(\{ bottom: 0\.5 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/, 'LANG_ROW_DIVIDER', '语言行 padding16 + 0.5 desktop_hairline_l2 分隔回归（R55-1 B-05）');
  const hairlines = (theme.match(/\.border\(\{ width: \{ bottom: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/g) || []).length;
  if (hairlines < 3) bad('THEME_ROW_DIVIDER', `主题块行分隔仅 ${hairlines} 处（需 ≥3）`);
  const permPads = (permRow.match(/padding\(\{ top: 16, bottom: 16 \}\)/g) || []).length;
  if (permPads < 1) bad('PERM_ROW_PAD', '权限行缺 padding 16');

  // ── 按钮度量 / 焦点 / a11y 旧契约 ──
  for (const [src, name] of [[perm, 'DesktopPermissionDefault'], [lang, 'DesktopLanguagePreference'], [theme, 'DesktopThemeSettings']]) {
    need(src, /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/, 'A11Y_FOCUSBOX', `${name} 缺 focusBox(desktopFocusBox()).focusOnTouch(false)`);
    need(src, /Button\(\{ type: ButtonType\.Normal/, 'BTN_NORMAL', `${name} 按钮应为 ButtonType.Normal`);
  }
  need(perm, /Button\(\$r\('[^']+'\),\s*\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\)[\s\S]{0,400}?\.height\(36\)\.borderRadius\(Radius\.M\)/, 'PERM_BTN_METRICS', '权限确认/取消按钮度量(h36/r12)回归');
  need(perm, /\.key\('desktopDefaultPermission'\)\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)\.borderRadius\(Radius\.M\)/, 'PERM_SELECTOR_METRICS', '权限选择器 h36/pad14/r12 回归');
  need(lang, /\.height\(36\)\.padding\(\{ left: 14, right: 38 \}\)\.borderRadius\(Radius\.M\)/, 'LANG_BTN_METRICS', '语言选择按钮 h36/pad14-38/r12 回归');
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
  expectRed('card-radius', 'SG_CARD_RADIUS', SG, (s) => s.replace('.borderRadius(Radius.XL)', '.borderRadius(Radius.M)'));
  expectRed('card-stroke', 'SG_CARD_STROKE_C', SG, (s) => s.replace(/desktop_hairline_l4/g, 'desktop_hairline_l2'));
  expectRed('card-fill', 'SG_CARD_FILL', SG, (s) => s.replace(/desktop_surface_layer2/g, 'workspace_panel'));
  expectRed('theme-old-token', 'THEME_OLD_TOKEN', THEME, (s) => s.replace('desktop_surface_layer2', 'workspace_panel'));
  expectRed('theme-old-r12', 'THEME_OLD_R12', THEME, (s) => s.replaceAll('Radius.XL', 'Radius.M'));
  expectRed('theme-old-pad12', 'THEME_OLD_PAD12', THEME, (s) => s.replace('left: 16, right: 16, top: 0, bottom: 0', 'left: 12, right: 12, top: 0, bottom: 0'));
  expectRed('dark-raw-hex', 'DARK_RAW_HEX', THEME, (s) => s.replace(".backgroundColor($r('app.color.desktop_surface_layer2'))", ".backgroundColor('#ffffff')"));
  expectRed('perm-divider', 'PERM_ROW_DIVIDER', PERM, (s) => s.replace("color: $r('app.color.desktop_hairline_l2')", "color: $r('sys.color.comp_divider')"));
  expectRed('lang-divider', 'LANG_ROW_DIVIDER', LANG, (s) => s.replace(".borderWidth({ bottom: 0.5 }).borderColor($r('app.color.desktop_hairline_l2'))", ".borderWidth({ bottom: 0.5 }).borderColor($r('sys.color.comp_divider'))"));
  expectRed('perm-btn-metrics', 'PERM_BTN_METRICS', PERM, (s) => s.replaceAll('.height(36).borderRadius(Radius.M)', '.height(40).borderRadius(Radius.M)'));
  expectRed('focusbox', 'A11Y_FOCUSBOX', LANG, (s) => s.replace(/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/g, ''));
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