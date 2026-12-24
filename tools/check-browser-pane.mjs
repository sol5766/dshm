#!/usr/bin/env node
/**
 * 门禁：浏览器面板工具栏/地址栏令牌 1:1（2026-12-16 r2 任务 S）。
 *
 * 真源：dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/
 *   dsh-client-ui-sidebar-browser/src/client/view/Browser.module.css
 *     :11-19  .toolbar { height:38px; padding:5px 6px; border-bottom:.5px solid border-l3 }
 *     :60-70  .address { height:28px; padding:0 34px 0 9px; background:bg-layer-1;
 *                        border:.5px solid border-l2; border-radius:radius-sm(8) }
 *     :115-118 .address:focus { outline:1px solid state-business-primary; outline-offset:-1 }
 *     :218-224 .failure { padding:6px 12px; color:state-error-primary; font:11/14;
 *                        background:color-mix(in srgb,state-error-primary 8%,transparent) }
 *   dsh-client-ui-theme/src/styles/design-platform.css
 *     :182/:337 bg-layer-1 = #FFFFFF / #232324；
 *     :200/:355 border-l2 = rgba(0,0,0,.1) / rgba(255,255,255,.12)；
 *     :201/:356 border-l3 = rgba(0,0,0,.12) / rgba(255,255,255,.16)；
 *     :280/:435 state-business-primary = #4176E6 / #7AAAFF；
 *     :291/:446 state-error-primary = #EC1313 / #F25A5A。
 *
 * 判什么：
 *   ① 工具栏底边 0.5 用 desktop_chrome_divider（= border-l3），不再用 workspace_border；
 *   ② 地址栏底色 desktop_surface_layer1（= bg-layer-1），不再用 workspace_canvas；
 *   ③ 地址栏描边 失焦 desktop_hairline_l2（= border-l2）、聚焦 desktop_state_business_primary，
 *      不再用 sys.color.brand / workspace_border；
 *   ④ 地址栏内距左 9 / 右 6（右 6 + Go 钮 28 = WebUI padding-right 34）；
 *   ⑤ 错误条文字 desktop_state_error_primary（不再用 workspace_status_error），
 *      底色 desktop_state_error_background（= state-error-primary 8%，不再复用旧 desktop_error_background）；
 *   ⑥ 已对齐度量不回退：工具栏 padding 5/6、工具钮 28×28、地址高 28、圆角 Radius.S(=8)；
 *   ⑦ 交互与无障碍保留：导航/刷新/外开、地址输入与提交、Go 显现条件、加载 Progress、错误条 key；
 *   ⑧ 资源真值两档（亮/暗）与 WebUI 计算值一致。
 *
 * 退出码：0 通过；1 断言失败（或 --self-test 有变异体未被判红）。
 * 用法：
 *   node tools/check-browser-pane.mjs
 *   node tools/check-browser-pane.mjs --self-test
 */
import { readFileSync } from 'node:fs';

const PANE_FILE = 'entry/src/main/ets/desktop/DesktopBrowserPane.ets';
const RESOURCE_FILES = [
  'entry/src/main/resources/base/element/color.json',
  'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  'entry/src/main/resources/dark/element/color.json',
  'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
];

function readAll() {
  const pane = readFileSync(PANE_FILE, 'utf8');
  const resources = {};
  for (const file of RESOURCE_FILES) resources[file] = readFileSync(file, 'utf8');
  return { pane, resources };
}

/** 从指定区间（亮档 0-2 / 暗档 2-4）的 resources JSON 文本中读取令牌值（无则 undefined）。 */

function inspect(files) {
  const notes = [];
  let pass = 0;
  let fail = 0;
  const ok = (cond, msg) => {
    if (cond) { pass++; notes.push('  PASS  ' + msg); } else { fail++; notes.push('  FAIL  ' + msg); }
  };
  const pane = files.pane;
  const res = files.resources;

  // ── ① 工具栏底边 ──
  ok(/\.border\(\{\s*width:\s*\{\s*bottom:\s*0\.5\s*\},\s*color:\s*\$r\('app\.color\.desktop_chrome_divider'\)\s*\}\)/.test(pane),
    '工具栏底边 0.5 使用 desktop_chrome_divider（= border-l3）');
  ok(!/\.border\(\{\s*width:\s*\{\s*bottom:\s*0\.5\s*\},\s*color:\s*\$r\('app\.color\.workspace_border'\)/.test(pane),
    '工具栏底边不再使用 workspace_border');

  // ── ② 地址栏底色 ──
  ok(/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/.test(pane),
    '地址栏底色使用 desktop_surface_layer1（= bg-layer-1）');
  ok(!/\$r\('app\.color\.workspace_canvas'\)\s*\)/.test(pane) && !pane.includes("app.color.workspace_canvas"),
    '地址栏不再使用 workspace_canvas');

  // ── ③ 地址栏描边与聚焦 ──
  ok(/\.border\(\{\s*width:\s*this\.addressFocused\s*\?\s*1\s*:\s*0\.5,\s*\n?\s*color:\s*this\.addressFocused\s*\?\s*\$r\('app\.color\.desktop_state_business_primary'\)\s*:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/.test(pane),
    '地址栏描边：聚焦 1vp desktop_state_business_primary，失焦 0.5vp desktop_hairline_l2（= border-l2）');
  ok(!pane.includes('sys.color.brand'), '地址栏聚焦不再使用 sys.color.brand');
  ok(!pane.includes('workspace_border'), '本文件不再引用 workspace_border');

  // ── ④ 地址栏内距与度量 ──
  ok(/TextInput\(\{[\s\S]{0,200}?\.key\('desktopBrowserAddress'\)[\s\S]{0,200}?\.height\(28\)\.fontSize\(Fs\.CAPTION\)\.padding\(\{\s*left:\s*9,\s*right:\s*6\s*\}\)/.test(pane),
    '地址栏内距左 9 / 右 6（右 6 + Go 钮 28 = WebUI padding-right 34）、高 28、12 号');
  ok(/\.layoutWeight\(1\)\.borderRadius\(Radius\.S\)/.test(pane)
    && /static readonly S: number = 8;/.test(readFileSafe('platform/src/main/ets/ui/Tokens.ets')),
    '地址栏圆角 Radius.S（= 8，与 radius-sm 一致）');
  ok(/Button\(\{ buttonStyle: ButtonStyleMode\.TEXTUAL \}\)[\s\S]{0,320}?\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/.test(pane),
    '工具钮 28×28 / 内距 0 / Radius.S');
  ok(/Row\(\)\{[\s\S]{0,400}\}\.width\('100%'\)\.padding\(\{\s*top:\s*5,\s*bottom:\s*5,\s*left:\s*6,\s*right:\s*6\s*\}\)/.test(pane)
    || /\.width\('100%'\)\.padding\(\{\s*top:\s*5,\s*bottom:\s*5,\s*left:\s*6,\s*right:\s*6\s*\}\)/.test(pane),
    '工具栏 padding 5 6（高度 28+5+5=38）');
  ok(new RegExp('Row\\(\\{\\s*space:\\s*4\\s*\\}\\)').test(pane), '工具栏 gap 4');

  // ── ⑤ 错误条 ──
  ok(/Text\(this\.problem\)\.key\('desktopBrowserProblem'\)[\s\S]{0,220}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/.test(pane),
    '错误条文字使用 desktop_state_error_primary');
  ok(!pane.includes('workspace_status_error'), '错误条不再使用 workspace_status_error');
  ok(/\.backgroundColor\(\$r\('app\.color\.desktop_state_error_background'\)\)/.test(pane),
    '错误条底色使用 desktop_state_error_background（state-error-primary 8%）');
  ok(!/app\.color\.desktop_error_background/.test(pane),
    '错误条底色不再复用旧 desktop_error_background（旧错误色 10%）');
  ok(/\.fontSize\(Fs\.MICRO\)/.test(pane), '错误条字号 11（Fs.MICRO）');

  // ── ⑥ 交互与无障碍保留 ──
  for (const key of ['desktopBrowserBack', 'desktopBrowserForward', 'desktopBrowserReload',
    'desktopBrowserGo', 'desktopBrowserExternal', 'desktopBrowserAddress', 'desktopBrowserPage',
    'desktopBrowserRestore', 'desktopBrowserProblem']) {
    ok(pane.includes(`'${key}'`), `交互节点保留：${key}`);
  }
  ok(/\.onFocus\(\(\): void => \{ this\.addressFocused = true; \}\)/.test(pane)
    && /\.onBlur\(\(\): void => \{ this\.addressFocused = false; \}\)/.test(pane),
    '地址栏聚焦/失焦状态保留');
  ok(/\.onSubmit\(\(\): void => \{ this\.navigate\(this\.draft\); \}\)/.test(pane),
    '地址栏回车提交保留');
  ok(/shown:\s*this\.addressFocused \|\| this\.draft\.trim\(\)\.length > 0/.test(pane),
    'Go 按钮显现条件保留（聚焦或已有输入）');
  ok(/Progress\(\{ value: 25, total: 100, type: ProgressType\.Linear \}\)/.test(pane),
    '加载进度条保留');
  ok(/\.accessibilityText\(this\.label\)/.test(pane), '工具钮无障碍文本保留');
  ok(/\.accessibilityLevel\('no'\)/.test(pane), '装饰图标 accessibilityLevel(no) 保留');
  ok(/openExternalUrl\(this\.current \|\| this\.savedAddress\)/.test(pane), '外开逻辑保留');
  ok(/incognitoMode: true/.test(pane) && /\.onPermissionRequest\(/.test(pane),
    '浏览器内核行为保留（incognitoMode + 权限拒绝）');
  ok(pane.includes("import { desktopFocusBox } from './DesktopFocus';"),
    'BrowserPane 导入共享 desktopFocusBox');
  ok(/\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\/\/ Visibility\.Hidden[\s\S]{0,80}?\.focusable\(this\.shown && this\.usable\)/.test(pane),
    '工具钮接 focusBox/focusOnTouch(false)，且仅 shown && usable 可聚焦（Hidden Go 不进 Tab 序列）');
  ok(/\.visibility\(this\.shown \? Visibility\.Visible : Visibility\.Hidden\)/.test(pane),
    '工具钮 Visibility.Hidden 业务显隐保留');
  ok(/Button\(\$r\('app\.string\.desktop_browser_restore'\)[\s\S]{0,260}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(pane),
    '恢复按钮接 focusBox/focusOnTouch(false)');

  // ── ⑦ 资源真值（亮/暗） ──
  const expected = [
    { name: 'desktop_chrome_divider', light: '#1F000000', dark: '#29FFFFFF', label: 'border-l3（亮 12% 黑 / 暗 16% 白）' },
    { name: 'desktop_surface_layer1', light: '#FFFFFF', dark: '#232324', label: 'bg-layer-1（亮 #FFFFFF / 暗 #232324）' },
    { name: 'desktop_hairline_l2', light: '#1A000000', dark: '#1FFFFFFF', label: 'border-l2（亮 10% 黑 / 暗 12% 白）' },
    { name: 'desktop_state_business_primary', light: '#4176E6', dark: '#7AAAFF', label: 'state-business-primary（deepseek-500/400）' },
    { name: 'desktop_state_error_primary', light: '#EC1313', dark: '#F25A5A', label: 'state-error-primary（red-600/400）' },
    { name: 'desktop_state_error_background', light: '#14EC1313', dark: '#14F25A5A', label: '.failure 底色 = state-error-primary 8%（red-600/400 × 8%）' },
  ];
  for (const { name, light, dark, label } of expected) {
    // 分别取亮/暗文件值核对（RESOURCE_FILES 顺序：0-2 亮档，2-4 暗档）。
    const lightOnly = tokenValueIn(res, name, 0, 2);
    const darkOnly = tokenValueIn(res, name, 2, 4);
    ok(lightOnly === light && darkOnly === dark,
      `资源 ${name} 亮/暗 = ${light} / ${dark}（${label}，实读 ${lightOnly} / ${darkOnly}）`);
  }

  return { pass, fail, notes };
}

function tokenValueIn(res, name, from, to) {
  for (let i = from; i < to && i < RESOURCE_FILES.length; i++) {
    const text = res[RESOURCE_FILES[i]] ?? '';
    const m = text.match(new RegExp('"name"\\s*:\\s*"' + name + '"\\s*,\\s*"value"\\s*:\\s*"([^"]+)"'));
    if (m) return m[1].toUpperCase();
  }
  return undefined;
}

function readFileSafe(path) {
  try { return readFileSync(path, 'utf8'); } catch (_) { return ''; }
}

function runSelfTest() {
  const baseline = readAll();
  const base = inspect(baseline);
  if (base.fail > 0) {
    console.error('基线未通过（' + base.fail + ' 项失败）：');
    console.error(base.notes.filter((l) => l.includes('FAIL')).join('\n'));
    return false;
  }
  const mutants = [
    ['工具栏底边回 workspace_border', (f) => {
      f.pane = f.pane.replace("color: $r('app.color.desktop_chrome_divider') })", "color: $r('app.color.workspace_border') })");
    }],
    ['地址底色回 workspace_canvas', (f) => {
      f.pane = f.pane.replace(".backgroundColor($r('app.color.desktop_surface_layer1'))", ".backgroundColor($r('app.color.workspace_canvas'))");
    }],
    ['失焦描边回 workspace_border', (f) => {
      f.pane = f.pane.replace("$r('app.color.desktop_hairline_l2')", "$r('app.color.workspace_border')");
    }],
    ['聚焦色回 sys.color.brand', (f) => {
      f.pane = f.pane.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')");
    }],
    ['错误文字回 workspace_status_error', (f) => {
      f.pane = f.pane.replace("$r('app.color.desktop_state_error_primary')", "$r('app.color.workspace_status_error')");
    }],
    ['错误底色回旧 desktop_error_background', (f) => {
      f.pane = f.pane.replace("$r('app.color.desktop_state_error_background')", "$r('app.color.desktop_error_background')");
    }],
    ['error-background 亮档资源值漂移', (f) => {
      const file = 'entry/src/main/resources/base/element/color.json';
      f.resources[file] = f.resources[file].replace(
        /("name":\s*"desktop_state_error_background",\s*"value":\s*")#14EC1313(")/, '$1#1AEC1313$2');
    }],
    ['error-background 暗档资源值漂移', (f) => {
      const file = 'entry/src/main/resources/dark/element/color.json';
      f.resources[file] = f.resources[file].replace(
        /("name":\s*"desktop_state_error_background",\s*"value":\s*")#14F25A5A(")/, '$1#1AF25A5A$2');
    }],
    ['地址右内距回 3', (f) => {
      f.pane = f.pane.replace('padding({ left: 9, right: 6 })', 'padding({ left: 9, right: 3 })');
    }],
    ['地址圆角回 Radius.M', (f) => {
      f.pane = f.pane.replace('.layoutWeight(1).borderRadius(Radius.S)', '.layoutWeight(1).borderRadius(Radius.M)');
    }],
    ['工具栏 padding 回 4/8', (f) => {
      f.pane = f.pane.replace('padding({ top: 5, bottom: 5, left: 6, right: 6 })', 'padding({ top: 4, bottom: 4, left: 8, right: 8 })');
    }],
    ['去掉回车提交', (f) => {
      f.pane = f.pane.replace('.onSubmit((): void => { this.navigate(this.draft); })', '');
    }],
    ['business 资源值漂移', (f) => {
      const file = 'entry/src/main/resources/base/element/color.json';
      f.resources[file] = f.resources[file].replace(
        /("name":\s*"desktop_state_business_primary",\s*"value":\s*")#4176E6(")/, '$1#0A59F7$2');
    }],
    ['error 暗档资源值漂移', (f) => {
      const file = 'entry/src/main/resources/dark/element/color.json';
      f.resources[file] = f.resources[file].replace(
        /("name":\s*"desktop_state_error_primary",\s*"value":\s*")#F25A5A(")/, '$1#FF9794$2');
    }],
    ['layer1 暗档资源值漂移', (f) => {
      const file = 'entry/src/main/resources/dark/element/desktop_surface_tokens.json';
      f.resources[file] = f.resources[file].replace(
        /("name":\s*"desktop_surface_layer1",\s*"value":\s*")#232324(")/, '$1#151517$2');
    }],
    ['工具钮丢 focusBox', (f) => {
      f.pane = f.pane.replace(".focusBox(desktopFocusBox()).focusOnTouch(false)\n      // Visibility.Hidden", "// Visibility.Hidden");
    }],
    ['Go 丢 focusable 排除', (f) => {
      f.pane = f.pane.replace("      .focusable(this.shown && this.usable)\n", "");
    }],
    ['工具钮丢 Hidden 显隐', (f) => {
      f.pane = f.pane.replace(".visibility(this.shown ? Visibility.Visible : Visibility.Hidden)", ".visibility(Visibility.Visible)");
    }],
  ];
  let allRed = true;
  console.log(`self-test 基线：${base.pass} 通过 / ${base.fail} 失败`);
  for (const [name, mutate] of mutants) {
    const files = { pane: baseline.pane, resources: { ...baseline.resources } };
    mutate(files);
    if (files.pane === baseline.pane && JSON.stringify(files.resources) === JSON.stringify(baseline.resources)) {
      console.log(`  FAIL  变异体未生效：${name}`);
      allRed = false;
      continue;
    }
    const r = inspect(files);
    const red = r.fail > 0;
    if (!red) allRed = false;
    console.log(`  ${red ? 'PASS' : 'FAIL'}  变异体判${red ? '红' : '绿（未被捕获）'}：${name}（${r.fail} 项失败）`);
  }
  console.log(`self-test：${mutants.length} 个变异体${allRed ? '全部判红' : '存在漏判'}`);
  return allRed;
}

const selfTest = process.argv.includes('--self-test');
if (selfTest) {
  process.exit(runSelfTest() ? 0 : 1);
}

const result = inspect(readAll());
console.log(result.notes.join('\n'));
console.log(`check-browser-pane：${result.pass} 通过 / ${result.fail} 失败`);
process.exit(result.fail === 0 ? 0 : 1);