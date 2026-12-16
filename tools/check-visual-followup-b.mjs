#!/usr/bin/env node
/**
 * 门禁：第 6 轮视觉 follow-up B（任务 14，2026-12-17）。
 *
 * 真源（随包 WebUI dsh-core-0.3.0-rc.2+dshm.40）：
 *   - dsh-client-ui-theme/src/styles/design-platform.css：file-diff-* 亮暗值；
 *   - dsh-client-ui-deliverables/src/client/FileDiff.module.css:13-29、
 *     dsh-client-ui-message-feedback/src/client/FeedbackDialog.module.css:3-90、
 *     dsh-client-ui-sidebar-browser/src/client/view/Browser.module.css:151-216、
 *     dsh-client-ui-settings-models/src/client/ModelsSection.module.css:1065-1160,1246-1308、
 *     dsh-client-ui-primitives/src/client/Modal.module.css:33-151。
 *
 * 用法：
 *   node tools/check-visual-followup-b.mjs
 *   node tools/check-visual-followup-b.mjs --self-test
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  changes: 'entry/src/main/ets/desktop/DesktopChangesPane.ets',
  feedback: 'entry/src/main/ets/desktop/DesktopFeedbackDialog.ets',
  browser: 'entry/src/main/ets/desktop/DesktopBrowserPane.ets',
  keyDialog: 'entry/src/main/ets/desktop/DesktopDeepSeekKeyDialog.ets',
  removal: 'entry/src/main/ets/view/DesktopModelProviderRemoval.ets',
  piDiscovery: 'entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
};

const DIFF_TOKENS = [
  ['desktop_diff_added', '#E6F4E7', '#1F3124'],
  ['desktop_diff_deleted', '#FCE6E2', '#3C1F1B'],
  ['desktop_diff_added_gutter', '#EDF7ED', '#132016'],
  ['desktop_diff_deleted_gutter', '#FDECE9', '#28130E'],
  ['desktop_diff_added_marker', '#01A241', '#41C977'],
  ['desktop_diff_deleted_marker', '#BA2723', '#FA423E'],
  ['desktop_diff_add_count', '#22C55E', '#22C55E'],
  ['desktop_diff_delete_count', '#EC1313', '#F25A5A'],
];

function colorMap(text) {
  try {
    const parsed = JSON.parse(text);
    const map = new Map();
    for (const row of parsed?.color ?? []) {
      if (row && typeof row.name === 'string') map.set(row.name, String(row.value).toUpperCase());
    }
    return map;
  } catch {
    return new Map();
  }
}

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

export function judge(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // ── 1. 差异视图令牌（8 个 diff token 亮暗精确值）────────────────────────────
  const base = colorMap(src.baseColor ?? '');
  const dark = colorMap(src.darkColor ?? '');
  for (const [name, valueBase, valueDark] of DIFF_TOKENS) {
    need(base.get(name) === valueBase, `diff 令牌亮档 ${name} 期望 ${valueBase}，实际 ${base.get(name) ?? '缺失'}`);
    need(dark.get(name) === valueDark, `diff 令牌暗档 ${name} 期望 ${valueDark}，实际 ${dark.get(name) ?? '缺失'}`);
  }
  need(base.get('desktop_diff_add_count') === base.get('desktop_state_success_primary'),
    'diff 增计色与 desktop_state_success_primary 不等值');
  need(base.get('desktop_diff_delete_count') === base.get('desktop_state_error_primary') &&
    dark.get('desktop_diff_delete_count') === dark.get('desktop_state_error_primary'),
    'diff 删计色与 desktop_state_error_primary 不等值');

  // ── 2. DesktopChangesPane：行底/gutter/marker/hunk 标题/计数 ────────────────
  const changes = src.changes ?? '';
  need(/kind === '\+' \? \$r\('app\.color\.desktop_diff_added'\) :\s*kind === '-' \? \$r\('app\.color\.desktop_diff_deleted'\)/.test(changes),
    'ChangesPane 行底未取 desktop_diff_added/deleted');
  need(/kind === '\+' \? \$r\('app\.color\.desktop_diff_added_gutter'\) :\s*kind === '-' \? \$r\('app\.color\.desktop_diff_deleted_gutter'\)/.test(changes),
    'ChangesPane gutter 底未取 desktop_diff_*_gutter');
  need(changes.includes("app.color.desktop_diff_added_marker") && changes.includes("app.color.desktop_diff_deleted_marker"),
    'ChangesPane marker 色未取 desktop_diff_*_marker');
  need(/private Gutter\(text: string, kind: string \| undefined, width: number, marked: boolean\)/.test(changes) &&
    /width: \{ left: marked && \(kind === '\+' \|\| kind === '-'\) \? 3 : 0 \}, color: this\.gutterInk\(kind\)/.test(changes),
    'ChangesPane Gutter 缺少 3px 首列 marker');
  need(/this\.Gutter\(row\.left === undefined \? '' : String\(row\.left\.number\),\s*row\.left\?\.kind \?\? row\.right\?\.kind, 31, true\)/.test(changes) &&
    /this\.Gutter\(cell === undefined \? '' : String\(cell\.number\), cell\?\.kind, 33, true\)/.test(changes),
    'ChangesPane 列宽（31/33）或首列 marker 接线被改动');
  need(/desktopReviewAddedCount'\)\s*\.fontSize\(Fs\.CAPTION\)\.fontFamily\(this\.codeFamily\)\.fontColor\(\$r\('app\.color\.desktop_state_success_primary'\)\)/.test(changes) &&
    /desktopReviewDeletedCount'\)\s*\.fontSize\(Fs\.CAPTION\)\.fontFamily\(this\.codeFamily\)\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/.test(changes),
    'ChangesPane 增删计数未改用 state-success/error-primary');
  const hunk = slice(changes, 'if (row.title) {', ['    } else if (this.split && this.diff?.allowSplit) {']);
  need(hunk.length > 0, 'ChangesPane 找不到 hunk 标题分支');
  need(!/backgroundColor\(/.test(hunk), 'ChangesPane hunk 标题仍残留灰底');
  need(/fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(hunk), 'ChangesPane hunk 标题字色未取 desktop_surface_label_tertiary');
  need(/padding\(\{ left: 16, right: 16, top: 4, bottom: 4 \}\)/.test(hunk), 'ChangesPane hunk 标题内距不是 4/16');
  need(/margin\(\{ top: 8 \}\)/.test(hunk), 'ChangesPane hunk 外层间距不是 8');
  need(changes.includes("padding({ bottom: 16 })"), 'ChangesPane 差异体底部缺少 16 内距');
  need(changes.includes('LazyForEach(this.rows,') && changes.includes('host.changeDiff(target.sessionId, target.sequence, index)'),
    'ChangesPane 懒加载/差异读取回退');

  // ── 3. DesktopFeedbackDialog：节奏/输入框/chips/焦点态 ─────────────────────
  const feedback = src.feedback ?? '';
  need(!/Column\(\{ space: 18 \}\)/.test(feedback), 'FeedbackDialog 仍保留统一 space 18');
  need(/width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/.test(feedback), 'FeedbackDialog header 内距不是 22/24/12');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 8 \}\)/.test(feedback), 'FeedbackDialog 分类区上距不是 8');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 18 \}\)/.test(feedback), 'FeedbackDialog 输入框上距不是 18');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 24, bottom: 24 \}\)/.test(feedback), 'FeedbackDialog 提交区节奏不是 24/24');
  need(feedback.includes("$r('app.color.desktop_surface_layer1')"), 'FeedbackDialog 输入框底色未取 desktop_surface_layer1');
  need(feedback.includes("$r('app.color.desktop_hairline_l4')") && feedback.includes("$r('app.color.desktop_hairline_l3')"),
    'FeedbackDialog 输入框/分类边框未取 hairline l4（聚焦 l3）');
  need(feedback.includes('desktop_state_business_primary') && /\.outline\(this\.noteFocused \? \{ width: 1, color: \$r\('app\.color\.desktop_state_business_primary'\)/.test(feedback),
    'FeedbackDialog 输入框聚焦外环缺失或未取 business-primary');
  need(feedback.includes("placeholderColor($r('app.color.desktop_surface_label_caption'))"), 'FeedbackDialog placeholder 未取 label-caption');
  need(feedback.includes("this.chipHovered === option.id && !this.sending ? $r('app.color.desktop_surface_hover') : Color.Transparent") &&
    /\.onHover\(\(hovered: boolean\): void => \{\s*if \(hovered\) \{ this\.chipHovered = option\.id; \}/.test(feedback) &&
    !/\.enabled\(!this\.sending\)\s*\n\s*\.accessibilitySelected\(this\.category === option\.id\)\s*\n\s*\.onClick\(\(\): void => \{ this\.category = this\.category === option\.id \? '' : option\.id; \}\)\.hoverEffect\(HoverEffect\.Auto\)/.test(feedback),
    'FeedbackDialog chip hover 底色/HoverEffect.None 未对齐');
  need(feedback.includes('.opacity(this.sending ? 0.4 : 1)'), 'FeedbackDialog chip disabled 未显式 opacity 0.4');
  for (const token of ['desktopFeedbackClose', 'this.onClose', 'this.composing', 'desktopDialogEscapeClose',
    'onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))',
    'onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))',
    'AccessibilityRoleType.DIALOG']) {
    need(feedback.includes(token), `FeedbackDialog 既有行为回退：${token}`);
  }

  // ── 4. DesktopBrowserPane：恢复态/空态 ─────────────────────────────────────
  const browser = src.browser ?? '';
  const restore = slice(browser, '} else if (this.restore && this.savedAddress) {', ['      } else {\n        // Browser.module.css:206-216']);
  need(restore.length > 0, 'BrowserPane 找不到恢复态分支');
  need(/Column\(\{ space: 10 \}\)/.test(restore) && /\.padding\(24\)/.test(restore), 'BrowserPane 恢复态 gap/padding 不是 10/24');
  need((restore.match(/Blank\(\)/g) ?? []).length >= 2, 'BrowserPane 恢复态缺少首尾 Blank（margin:auto）');
  need(/desktop_browser_previous.*fontSize\(Fs\.CAPTION\)/s.test(restore) && /fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(restore),
    'BrowserPane 恢复态 label 不是 12/tertiary');
  need(/Text\(this\.savedAddress\)\.fontSize\(Fs\.CAPTION\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/.test(restore),
    'BrowserPane 恢复态 URL 不是 12/secondary');
  need(browser.includes("Text($r('app.string.desktop_browser_start')).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_tertiary'))") &&
    /\.justifyContent\(FlexAlign\.Center\)\.alignItems\(HorizontalAlign\.Center\)\.padding\(24\)/.test(browser),
    'BrowserPane 起始态不是 13/tertiary、居中且 padding 24');
  need(browser.includes("desktopBrowserRestore').focusBox(desktopFocusBox()).focusOnTouch(false)") &&
    browser.includes('desktopBrowserRestore') && browser.includes('desktopBrowserProblem') &&
    browser.includes("border({ width: this.addressFocused ? 1 : 0.5,"),
    'BrowserPane 焦点环/地址栏/错误带/恢复行为回退');

  // ── 5. DesktopDeepSeekKeyDialog：字段与眼睛钮 ──────────────────────────────
  const key = src.keyDialog ?? '';
  need(/\.borderRadius\(Radius\.M\)\.onFocus\(\(\): void => \{ this\.inputFocused = true; \}\)/.test(key), 'KeyDialog 输入框圆角不是 Radius.M');
  need(/border\(\{ width: 0\.5, color: this\.inputFocused \? \$r\('app\.color\.desktop_state_business_primary'\) :\s*\$r\('app\.color\.desktop_hairline_l4'\) \}\)/.test(key),
    'KeyDialog 输入框描边/焦点色未取 hairline l4 + business-primary');
  need(key.includes("backgroundColor($r('app.color.desktop_surface_layer1'))") &&
    key.includes("placeholderColor($r('app.color.desktop_surface_label_tertiary'))"), 'KeyDialog 输入框底色/placeholder 未对齐');
  need(/\.key\('desktopDeepSeekKeyReveal'\)\.width\(32\)\.height\(32\)\.padding\(0\)\.borderRadius\(Radius\.M\)/.test(key),
    'KeyDialog 眼睛钮不是 32×32 / Radius.M');
  need(key.includes('desktop_surface_label_secondary') && key.includes('desktop_surface_label_primary') &&
    key.includes("this.revealHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent") &&
    key.includes('.hoverEffect(HoverEffect.None)'), 'KeyDialog 眼睛钮前景/hover 底未对齐');
  for (const token of ['desktopDeepSeekKeySave', 'desktopDeepSeekKeyLater', 'CREDENTIALS_SET_ENDPOINT', 'deepSeekApiKeyProblem']) {
    need(key.includes(token), `KeyDialog 既有逻辑回退：${token}`);
  }

  // ── 6. DesktopModelProviderRemoval：Modal 节奏 ─────────────────────────────
  const removal = src.removal ?? '';
  need(!/Column\(\{ space: 16 \}\)/.test(removal), 'ProviderRemoval 仍保留统一 space 16');
  need(!/\.padding\(24\)\s*\n\s*\.onKeyEvent/.test(removal), 'ProviderRemoval 仍保留整卡 padding(24)');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/.test(removal), 'ProviderRemoval header 内距不是 22/24/12');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 8 \}\)/.test(removal), 'ProviderRemoval 正文上距不是 8');
  need(/\.width\('100%'\)\.justifyContent\(FlexAlign\.End\)\.padding\(\{ left: 24, right: 24, top: 20, bottom: 24 \}\)/.test(removal),
    'ProviderRemoval footer 节奏不是 20 / 底 24');
  need(removal.includes('dialogMaterial()') && removal.includes('DESKTOP_RADIUS_PANEL') && removal.includes('KEYCODE_ESCAPE') &&
    removal.includes('desktopModelProviderRemovalConfirm'), 'ProviderRemoval 既有材质/圆角/Escape/写回回退');

  // ── 7. DesktopPiAiModelDiscovery：标题/节奏/空态/行高 ────────────────────────
  const pi = src.piDiscovery ?? '';
  const picker = slice(pi, 'private Picker() {', ['  private selectModel(']);
  need(picker.length > 0, 'PiAiDiscovery 找不到 Picker 片段');
  need(pi.includes("desktop_model_discover_title')).fontSize(Fs.TITLE_S).lineHeight(24)"), 'PiAiDiscovery 标题不是 16/24');
  need(!/desktop_model_discover_title'\)\.fontSize\(Fs\.TITLE_M\)/.test(pi), 'PiAiDiscovery 标题仍是 18');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/.test(picker), 'PiAiDiscovery header 内距不是 22/24/12');
  need(/\.width\('100%'\)\.padding\(\{ left: 24, right: 24, top: 8 \}\)/.test(picker), 'PiAiDiscovery 正文上距不是 8');
  need(/\.width\('100%'\)\.margin\(\{ bottom: 6 \}\)/.test(picker), 'PiAiDiscovery 工具栏下距不是 6');
  need(/\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)\s*\/\/ token-exempt: WebUI `\.candidateEmpty` 13\/20\s*\n\s*\.width\('100%'\)\.padding\(\{ left: 24, right: 24 \}\)\.margin\(\{ top: 24, bottom: 24 \}\)/.test(picker),
    'PiAiDiscovery 空态不是 13/20、margin 24/0、左右 24');
  need(/\.height\(30\)\.padding\(\{ left: 8, right: 8 \}\)\.borderRadius\(Radius\.M\)/.test(picker) &&
    /Math\.min\(320, this\.visibleCandidates\.length \* 32\)/.test(picker), 'PiAiDiscovery 候选行高/列表高度未按约 32 调整');
  need(/\.justifyContent\(FlexAlign\.End\)\.padding\(\{ left: 24, right: 24, top: 20, bottom: 24 \}\)/.test(picker), 'PiAiDiscovery footer 节奏不是 20 / 底 24');
  need(picker.includes("desktopModelDiscoveryClose').width(28).height(28).padding(0).borderRadius(Radius.S)") &&
    picker.includes('this.closePicker();') && picker.includes('KEYCODE_ESCAPE') && pi.includes('dialogMaterial()'),
    'PiAiDiscovery 关闭钮/Escape/材质回退');

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  }
  return out;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(`❌ ${p}`);
  process.exit(1);
}
console.log('PASS visual-followup-b：Diff token/gutter/marker/hunk、Feedback 节奏与焦点、Browser 空态/恢复态、KeyDialog 字段、ProviderRemoval 与 PiAi Modal 节奏均对齐。');

if (process.argv.includes('--self-test')) {
  const rep = (key, from, to) => (all) => {
    if (!all[key] || !all[key].includes(from)) throw new Error(`变异锚点未命中（${key}）：${from}`);
    return { ...all, [key]: all[key].replace(from, to) };
  };
  const arms = [
    ['diff added 回旧值', rep('baseColor', '"value": "#E6F4E7"', '"value": "#DDF4E3"'), /diff 令牌亮档 desktop_diff_added/],
    ['diff deleted 暗档漂移', rep('darkColor', '"value": "#3C1F1B"', '"value": "#462B2C"'), /diff 令牌暗档 desktop_diff_deleted/],
    ['diff gutter 缺失', rep('baseColor', '"name": "desktop_diff_added_gutter",\n      "value": "#EDF7ED"', '"name": "desktop_diff_added_gutter",\n      "value": "#EDF7EE"'), /desktop_diff_added_gutter/],
    ['diff marker 回旧', rep('darkColor', '"value": "#41C977"', '"value": "#01A241"'), /desktop_diff_added_marker/],
    ['Changes gutter 丢失', rep('changes', "gutterBackground(kind?: string): ResourceColor {\n    return kind === '+' ? $r('app.color.desktop_diff_added_gutter') :", "gutterBackground(kind?: string): ResourceColor {\n    return kind === '+' ? Color.Transparent :"), /gutter 底/],
    ['Changes marker 丢失', rep('changes', '.border({ width: { left: marked && (kind === \'+\' || kind === \'-\') ? 3 : 0 }, color: this.gutterInk(kind) })', ''), /3px 首列 marker/],
    ['Changes 计数回旧', rep('changes', "fontColor($r('app.color.desktop_state_success_primary'))", "fontColor($r('app.color.desktop_diff_add_count'))"), /增删计数/],
    ['Changes hunk 回灰底', rep('changes', '.fontColor($r(\'app.color.desktop_surface_label_tertiary\'))\n        .padding({ left: 16, right: 16, top: 4, bottom: 4 })', '.fontColor($r(\'app.color.desktop_surface_label_tertiary\'))\n        .backgroundColor($r(\'app.color.workspace_panel\'))\n        .padding({ left: 16, right: 16, top: 4, bottom: 4 })'), /hunk 标题仍残留灰底/],
    ['Feedback 节奏回 18', rep('feedback', 'Column() {\n      Row({ space: 10 })', 'Column({ space: 18 }) {\n      Row({ space: 10 })'), /space 18/],
    ['Feedback 输入底色回旧', rep('feedback', "backgroundColor($r('app.color.desktop_surface_layer1'))", "backgroundColor($r('app.color.workspace_panel'))"), /desktop_surface_layer1/],
    ['Feedback 聚焦外环丢失', rep('feedback', '.outline(this.noteFocused ? { width: 1, color: $r(\'app.color.desktop_state_business_primary\'),', '.outline({ width: 0 }), //'), /聚焦外环/],
    ['Browser 恢复态间距回 8', rep('browser', 'Column({ space: 10 })', 'Column({ space: 8 })'), /gap\/padding 不是 10\/24/],
  ];
  arms.push(['Browser 起始态回 secondary',
    rep('browser', "Text($r('app.string.desktop_browser_start')).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      "Text($r('app.string.desktop_browser_start')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))"),
    /起始态/]);
  arms.push(['Browser 焦点环丢失',
    rep('browser', "desktopBrowserRestore').focusBox(desktopFocusBox()).focusOnTouch(false)", "desktopBrowserRestore')"),
    /焦点环/]);
  arms.push(['KeyDialog 圆角回 S', rep('keyDialog', '.borderRadius(Radius.M).onFocus', '.borderRadius(Radius.S).onFocus'), /输入框圆角/]);
  arms.push(['KeyDialog 眼睛钮回 30', rep('keyDialog', "key('desktopDeepSeekKeyReveal').width(32).height(32)", "key('desktopDeepSeekKeyReveal').width(32).height(30)"), /眼睛钮/]);
  arms.push(['ProviderRemoval 顶距回 24', rep('removal', "padding({ left: 24, right: 24, top: 22, bottom: 12 })", "padding({ left: 24, right: 24, top: 24, bottom: 12 })"), /header 内距/]);
  arms.push(['PiAi 标题回 18', rep('piDiscovery', "desktop_model_discover_title')).fontSize(Fs.TITLE_S).lineHeight(24)", "desktop_model_discover_title')).fontSize(Fs.TITLE_M)"), /标题/]);
  arms.push(['PiAi 工具栏下距回 12', rep('piDiscovery', ".width('100%').margin({ bottom: 6 })", ".width('100%')"), /工具栏下距/]);
  arms.push(['PiAi 空态 margin 回 0', rep('piDiscovery', ".padding({ left: 24, right: 24 }).margin({ top: 24, bottom: 24 })", ".padding({ left: 24, right: 24 })"), /空态/]);

  // 修复上面占位数组：过滤 null 但 ensure no invalid entry
  let bad = 0;
  for (const [name, run, expect] of arms) {
    let mutated;
    try {
      mutated = run(texts);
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