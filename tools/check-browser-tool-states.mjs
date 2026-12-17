#!/usr/bin/env node
/**
 * 门禁：浏览器工具栏工具钮 hover / disabled 交互态（2026-12-16 r4 任务 8）。
 *
 * 真源：dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/
 *   dsh-client-ui-sidebar-browser/src/client/view/Browser.module.css
 *     :22-34  .tool { width:28px; height:28px; padding:0; color:label-secondary;
 *                     background:transparent; border:0; border-radius:radius-sm }
 *     :36-42  @media (hover:hover) .tool:hover:not(:disabled) {
 *                     color:label-primary; background:interactive-bg-hover }
 *     :44-47  .tool:disabled { color:label-quaternary; cursor:default }
 *     :72-83  .addressGo { visibility:hidden; opacity:0 }
 *             .addressBox:focus-within .addressGo { visibility:visible; opacity:1 }
 *   令牌：
 *     label-secondary  → sys.color.font_secondary（原生既有工具钮基准色）
 *     label-primary    → sys.color.font_primary
 *     interactive-bg-hover → app.color.desktop_surface_hover
 *     label-quaternary → WebUI 令牌在随包 CSS 中无定义；原生取最接近的 sys.color.font_tertiary
 *
 * 判什么：
 *   ① DesktopBrowserTool 有 hovered 状态 + onHover 回调，且回调按 usable 门控；
 *   ② 按钮链保留 hoverEffect(HoverEffect.None)（自绘 wash，不用系统高亮）；
 *   ③ hover 底 desktop_surface_hover 仅在 hovered && usable 时铺，其余 Transparent；
 *   ④ 图标色三态：禁用 font_tertiary / hover font_primary / 静止 font_secondary；
 *   ⑤ 禁用语义不变：.enabled(this.usable) 保留，且 hover 态不改变禁用表现；
 *   ⑥ 尺寸/布局/可达性不回退：28×28、内距 0、Radius.S、Visibility.Hidden 占位、
 *      accessibilityText(label)、图标 accessibilityLevel('no')；
 *   ⑦ 工具栏命令不回退：后退/前进/刷新/Go/外开与地址栏提交、key、加载进度、错误条保留。
 *
 * 退出码：0 通过；1 断言失败（或 --self-test 有变异体未被判红）。
 * 用法：
 *   node tools/check-browser-tool-states.mjs
 *   node tools/check-browser-tool-states.mjs --self-test
 */
import { readFileSync } from 'node:fs';

const PANE_FILE = 'entry/src/main/ets/desktop/DesktopBrowserPane.ets';

function readAll() {
  return { pane: readFileSync(PANE_FILE, 'utf8') };
}

/** 取 DesktopBrowserTool 组件体（struct 到下一个 @Component / export struct 之前）。 */
function toolBody(pane) {
  const start = pane.indexOf('struct DesktopBrowserTool');
  if (start < 0) return '';
  const end = pane.indexOf('export struct DesktopBrowserPane', start);
  return pane.slice(start, end < 0 ? undefined : end);
}

function inspect(files) {
  const notes = [];
  let pass = 0;
  let fail = 0;
  const ok = (cond, msg) => {
    if (cond) { pass++; notes.push('  PASS  ' + msg); } else { fail++; notes.push('  FAIL  ' + msg); }
  };
  const pane = files.pane;
  const tool = toolBody(pane);

  // ── ① hover 状态与事件 ──
  ok(/@State\s+private\s+hovered:\s*boolean\s*=\s*false;/.test(tool),
    'DesktopBrowserTool 声明 @State private hovered = false');
  ok(/\.onHover\(\(hovered:\s*boolean\):\s*void\s*=>\s*\{\s*this\.hovered\s*=\s*hovered\s*&&\s*this\.usable;\s*\}\)/
    .test(tool),
    'onHover 回调按 usable 门控写入 hovered（禁用时不留 hover 态）');

  // ── ② 自绘 wash，关掉系统 hover 高亮 ──
  const buttonChain = tool.slice(tool.indexOf('Button({'));
  ok(/Button\(\{\s*buttonStyle:\s*ButtonStyleMode\.TEXTUAL\s*\}\)/.test(tool),
    '工具钮仍为 Button(TEXTUAL)');
  ok(/\.hoverEffect\(HoverEffect\.None\)/.test(buttonChain),
    '工具钮链保留 hoverEffect(HoverEffect.None)（自绘 wash，无系统高亮）');
  ok(!/HoverEffect\.(Auto|Highlight|Scale)/.test(buttonChain),
    '工具钮不使用系统 HoverEffect.Auto/Highlight/Scale');

  // ── ③ hover 背景 ──
  ok(/\.backgroundColor\(this\.hovered\s*&&\s*this\.usable\s*\?\s*\$r\('app\.color\.desktop_surface_hover'\)\s*:\s*Color\.Transparent\)/
    .test(buttonChain),
    '底色：hovered && usable 时 desktop_surface_hover（= interactive-bg-hover），否则 Transparent');
  ok(!/\.backgroundColor\(this\.hovered\s*\?/.test(buttonChain),
    '底色未被 hovered 单独触发（禁用按钮不铺 hover 底）');

  // ── ④ 图标三态 ──
  ok(/private\s+iconColor\(\):\s*ResourceColor\s*\{[\s\S]*?if\s*\(!this\.usable\)\s*\{\s*return\s+\$r\('sys\.color\.font_tertiary'\);\s*\}[\s\S]*?return\s+this\.hovered\s*\?\s*\$r\('sys\.color\.font_primary'\)\s*:\s*\$r\('sys\.color\.font_secondary'\);\s*\}/
    .test(tool),
    '图标色：禁用 font_tertiary / hover font_primary / 静止 font_secondary');
  ok(/Image\(this\.icon\)[\s\S]{0,240}?\.colorFilter\(this\.iconColor\(\)\)/.test(tool),
    '工具栏 Image 使用 iconColor() 着色');

  // ── ⑤ 禁用语义 ──
  ok(/\.enabled\(this\.usable\)/.test(buttonChain), '按钮保留 .enabled(this.usable)');
  ok(/\.onClick\(this\.activate\)/.test(buttonChain), '按钮保留 onClick(this.activate)');

  // ── ⑥ 尺寸/布局/可达性不回退 ──
  ok(/\.key\(this\.nodeKey\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/.test(buttonChain),
    '度量不回退：key(nodeKey) / 28×28 / 内距 0 / Radius.S');
  ok(/\.visibility\(this\.shown\s*\?\s*Visibility\.Visible\s*:\s*Visibility\.Hidden\)/.test(buttonChain),
    'Go 按钮 Visibility.Hidden 占位保留（同 WebUI visibility:hidden 不改布局）');
  ok(/\.accessibilityText\(this\.label\)/.test(buttonChain), '工具钮 accessibilityText(label) 保留');
  ok(/\.accessibilityLevel\('no'\)/.test(tool), '装饰图标 accessibilityLevel(no) 保留');

  // ── ⑦ 工具栏命令/地址栏/内核保留 ──
  for (const key of ['desktopBrowserBack', 'desktopBrowserForward', 'desktopBrowserReload',
    'desktopBrowserGo', 'desktopBrowserExternal', 'desktopBrowserAddress', 'desktopBrowserPage',
    'desktopBrowserRestore', 'desktopBrowserProblem']) {
    ok(pane.includes(`'${key}'`), `交互节点保留：${key}`);
  }
  const expectedCalls = [
    ['后退命令保留', /nodeKey:\s*'desktopBrowserBack'[\s\S]{0,260}?this\.moveHistory\(-1\)/],
    ['前进命令保留', /nodeKey:\s*'desktopBrowserForward'[\s\S]{0,260}?this\.moveHistory\(1\)/],
    ['刷新命令保留', /nodeKey:\s*'desktopBrowserReload'[\s\S]{0,260}?this\.refresh\(\)/],
    ['Go 命令保留', /nodeKey:\s*'desktopBrowserGo'[\s\S]{0,300}?this\.navigate\(this\.draft\)/],
    ['外开命令保留', /nodeKey:\s*'desktopBrowserExternal'[\s\S]{0,300}?openExternalUrl\(this\.current \|\| this\.savedAddress\)/],
  ];
  for (const [label, re] of expectedCalls) ok(re.test(pane), label);
  ok(/shown:\s*this\.addressFocused \|\| this\.draft\.trim\(\)\.length > 0/.test(pane),
    'Go 显现条件保留（聚焦或已有输入）');
  ok(/\.onSubmit\(\(\):\s*void\s*=>\s*\{\s*this\.navigate\(this\.draft\);\s*\}\)/.test(pane),
    '地址栏回车提交保留');
  ok(/Progress\(\{\s*value:\s*25,\s*total:\s*100,\s*type:\s*ProgressType\.Linear\s*\}\)/.test(pane),
    '加载进度条保留');
  ok(/incognitoMode:\s*true/.test(pane) && /\.onPermissionRequest\(/.test(pane),
    '浏览器内核行为保留（incognitoMode + 权限拒绝）');
  ok(/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/.test(pane)
    && /\$r\('app\.color\.desktop_state_error_background'\)/.test(pane)
    && !/app\.color\.desktop_error_background/.test(pane),
    '上一轮地址栏底色与错误条底色保留（不回退）');

  return { pass, fail, notes };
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
    ['去掉 hovered 状态', (f) => {
      f.pane = f.pane.replace('@State private hovered: boolean = false;', '');
    }],
    ['去掉 onHover 回调', (f) => {
      f.pane = f.pane.replace('.onHover((hovered: boolean): void => { this.hovered = hovered && this.usable; })', '');
    }],
    ['onHover 不再按 usable 门控', (f) => {
      f.pane = f.pane.replace('this.hovered = hovered && this.usable;', 'this.hovered = hovered;');
    }],
    ['hoverEffect 回 Auto', (f) => {
      f.pane = f.pane.replace('.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)');
    }],
    ['hover 底缺少 usable 门控', (f) => {
      f.pane = f.pane.replace(
        '.backgroundColor(this.hovered && this.usable ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)',
        '.backgroundColor(this.hovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)');
    }],
    ['hover 底退回恒定透明', (f) => {
      f.pane = f.pane.replace(
        '.backgroundColor(this.hovered && this.usable ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)',
        '.backgroundColor(Color.Transparent)');
    }],
    ['hover 底换错令牌', (f) => {
      f.pane = f.pane.replace("app.color.desktop_surface_hover", "app.color.desktop_surface_hover_solid");
    }],
    ['hover 图标色回退 secondary', (f) => {
      f.pane = f.pane.replace(
        "return this.hovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary');",
        "return $r('sys.color.font_secondary');");
    }],
    ['禁用图标色回退 secondary', (f) => {
      f.pane = f.pane.replace(
        "if (!this.usable) { return $r('sys.color.font_tertiary'); }",
        "if (!this.usable) { return $r('sys.color.font_secondary'); }");
    }],
    ['去掉禁用 enabled 门控', (f) => {
      f.pane = f.pane.replace('.enabled(this.usable)', '');
    }],
    ['去掉图标 iconColor 接线', (f) => {
      f.pane = f.pane.replace('.colorFilter(this.iconColor())', '');
    }],
    ['去掉 accessibilityText', (f) => {
      f.pane = f.pane.replace('.accessibilityText(this.label)', '');
    }],
    ['去掉图标 accessibilityLevel(no)', (f) => {
      f.pane = f.pane.replace(".accessibilityLevel('no')", '');
    }],
    ['去掉 Visibility.Hidden 占位', (f) => {
      f.pane = f.pane.replace(
        '.visibility(this.shown ? Visibility.Visible : Visibility.Hidden)',
        '.visibility(this.shown ? Visibility.Visible : Visibility.None)');
    }],
    ['工具钮高度回退 24', (f) => {
      f.pane = f.pane.replace(
        '.key(this.nodeKey).width(28).height(28).padding(0).borderRadius(Radius.S)',
        '.key(this.nodeKey).width(28).height(24).padding(0).borderRadius(Radius.S)');
    }],
    ['工具钮圆角回退 Radius.M', (f) => {
      f.pane = f.pane.replace(
        '.key(this.nodeKey).width(28).height(28).padding(0).borderRadius(Radius.S)',
        '.key(this.nodeKey).width(28).height(28).padding(0).borderRadius(Radius.M)');
    }],
    ['Go 命令丢失', (f) => {
      f.pane = f.pane.replace(
        "nodeKey: 'desktopBrowserGo', iconSize: 16, usable: !!this.draft.trim(),\n            shown: this.addressFocused || this.draft.trim().length > 0,\n            activate: (): void => { this.navigate(this.draft); } })",
        "nodeKey: 'desktopBrowserGo', iconSize: 16, usable: !!this.draft.trim(),\n            shown: this.addressFocused || this.draft.trim().length > 0,\n            activate: (): void => {} })");
    }],
    ['地址栏回车提交丢失', (f) => {
      f.pane = f.pane.replace('.onSubmit((): void => { this.navigate(this.draft); })', '');
    }],
    ['上一轮错误条底色回退', (f) => {
      f.pane = f.pane.replace("app.color.desktop_state_error_background", "app.color.desktop_error_background");
    }],
  ];
  let allRed = true;
  console.log(`self-test 基线：${base.pass} 通过 / ${base.fail} 失败`);
  for (const [name, mutate] of mutants) {
    const files = { pane: baseline.pane };
    mutate(files);
    if (files.pane === baseline.pane) {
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
console.log(`check-browser-tool-states：${result.pass} 通过 / ${result.fail} 失败`);
process.exit(result.fail === 0 ? 0 : 1);