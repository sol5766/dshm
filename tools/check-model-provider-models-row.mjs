/**
 * 模型页提供方卡片内的模型行门禁。
 *
 * 为什么存在：该行在真机上必须同时支持鼠标点击与键盘 Tab/Enter/Space；
 * 2026-12-05 的 Row Native 组件夹具证明「Row + onClick」在 164812 真机中
 * Enter/Space/click 各产生一次 onSelectModel。原先的 Button 自定义内容方案
 * 不进入 Tab；因此本门禁按实际通过的 Row 语义断言，而不是要求 Button。
 * 2026-12-17 第 6 轮任务 16：审计发现 Row 只有 accessibilityRole(BUTTON) 与
 * focusOnTouch(true)，没有 focusable/tabIndex/onKeyEvent，键盘 Tab 进不来；
 * WebUI `ModelRow.tsx:156-175` 以真实按钮承载键盘与辅助技术。现补
 * focusable(true)+tabIndex(0)+focusBox(desktopFocusBox())+focusOnTouch(false)，
 * Enter/Space 走 onKeyEvent，onClick 只处理非键盘来源（SourceType.KEY 不重复计数）。
 *
 * 2026-12-06 起模型目录从页面级区块搬进提供方卡片（与随包 WebUI 一致）：
 * 行由 ProviderModels(provider) 在 expandedProvider === provider 时渲染，
 * 卡片里另有一行「N 个模型 / 展开模型目录」开关。本门禁随之改为断言这里。
 *
 * 覆盖：
 *   · 行是 Row，不是 Button；
 *   · 显式 focusable(true)、tabIndex(0)、focusBox(desktopFocusBox())、focusOnTouch(false)；
 *   · onKeyEvent 绑定 activationKey，Enter/小键盘 Enter/Space 才触发（activationKey 只响应 KeyType.Down）；
 *   · onClick 过滤 SourceType.KEY，避免键盘激活重复计数；
 *   · 行声明 accessibilityRole(BUTTON)、accessibilitySelected；
 *   · 行内只有一个 onClick、只有一个 onSelectModel(provider, modelId, effortFor(m)) 回调注入；
 *   · 数量/当前/推理档数/展开收起全部走资源键，块内没有中文字符串字面量；
 *   · 目录只在所属提供方展开时渲染，避免每个提供方卡片都铺一遍模型；
 *   · base 与 en_US 资源键齐全、占位符一致、英文不含中文；
 *   · 视觉仍在：padding、圆角、背景、maxLines(3)、ellipsis；选中行 `workspace_selection` 实底压过
 *     悬停 `desktop_surface_hover` wash（WebUI `.modelEntry:hover` = interactive-bg-hover），
 *     自绘 wash 关闭系统高亮且悬停经 onHover 回写。
 *
 * --self-test 注入退化：Button 化、第二次 onClick、删 focusable、删 tabIndex、
 * 删 focusBox、focusOnTouch 回 true、删 onKeyEvent、键盘激活缺 Space、缺 KeyType.Down、
 * 删 SourceType.KEY 过滤、删 DesktopFocus 导入、删 accessibilityRole、删 accessibilitySelected、
 * 数量写死中文、去掉展开判定、删选中底色、选中底色回退透明、悬停 wash 换实底、悬停层级盖过选中、
 * 系统 hover 高亮回 Auto；每一针都必须让门禁失败。
 *
 * 退出码：0 通过；1 断言失败；2 源/资源缺失或无法解析。
 * 用法：node tools/check-model-provider-models-row.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const VIEW = join(ROOT, 'entry/src/main/ets/view/SettingsModels.ets');
const BASE = join(ROOT, 'entry/src/main/resources/base/element/desktop_model_provider_models.json');
const EN = join(ROOT, 'entry/src/main/resources/en_US/element/desktop_model_provider_models.json');
const KEYS = [
  'desktop_model_provider_models_count',
  'desktop_model_provider_models_current',
  'desktop_model_provider_models_efforts',
  'desktop_model_provider_models_row',
  'desktop_model_provider_models_show',
  'desktop_model_provider_models_hide'
];

let failures = 0;
let quiet = false;
function check(name, ok, detail = '') {
  if (ok) {
    if (!quiet) { console.log('  ok   ' + name); }
    return;
  }
  failures += 1;
  if (!quiet) { console.error('  FAIL ' + name + (detail.length > 0 ? ' — ' + detail : '')); }
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const BLOCK_START = 'private ProviderModels(provider: string) {';
const KEY_LAMBDA = '}, (m: ModelOption) => ';

function extractBlock(source) {
  const start = source.indexOf(BLOCK_START);
  const end = source.indexOf('\n  @Builder', start);
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('cannot locate the provider card model block');
  }
  return source.slice(start, end);
}

function extractRow(block) {
  const start = block.indexOf('ForEach(this.providerModels(provider), (m: ModelOption) => {');
  const end = block.indexOf(KEY_LAMBDA, start);
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('cannot locate the model row block');
  }
  return block.slice(start, end);
}

function assertBlock(block, label, source) {
  const row = extractRow(block);
  const code = stripComments(block);
  const full = source === undefined ? block : source;
  const clickCount = (row.match(/\.onClick\(/g) ?? []).length;
  check(label + ': 目录只在所属提供方展开时渲染',
    /if \(this\.expandedProvider === provider\) \{/.test(code));
  check(label + ': 行组件不是 Button', !row.includes('Button('));
  check(label + ': 行内只有一个 onClick', clickCount === 1, 'found ' + clickCount);
  check(label + ': onSelectModel 参数仍是 (provider, modelId, effortFor(model))',
    row.includes('this.onSelectModel(m.provider, m.modelId, this.effortFor(m));'));
  check(label + ': 显式 focusable(true)', row.includes('.focusable(true)'));
  check(label + ': 显式 tabIndex(0)', row.includes('.tabIndex(0)'));
  check(label + ': 使用共享焦点环 desktopFocusBox', row.includes('.focusBox(desktopFocusBox())'));
  check(label + ': 触摸不抢焦点 focusOnTouch(false)',
    row.includes('.focusOnTouch(false)') && !row.includes('.focusOnTouch(true)'));
  check(label + ': 导入共享 desktopFocusBox',
    full.includes("import { desktopFocusBox } from '../desktop/DesktopFocus';"));
  check(label + ': onKeyEvent 绑定键盘激活',
    row.includes('.onKeyEvent((event: KeyEvent): boolean => {') && row.includes('this.activationKey(event)'));
  check(label + ': onKeyEvent 触发同一 onSelectModel',
    /\.onKeyEvent\([\s\S]*?this\.onSelectModel\(m\.provider, m\.modelId, this\.effortFor\(m\)\);[\s\S]*?return true;\s*\}\)/.test(row));
  check(label + ': 键盘激活仅响应 KeyType.Down 与 Enter/小键盘 Enter/Space',
    full.includes('private activationKey(event: KeyEvent): boolean {') &&
    /private activationKey\(event: KeyEvent\): boolean \{[\s\S]*?event\.type !== KeyType\.Down[\s\S]*?KeyCode\.KEYCODE_ENTER[\s\S]*?KeyCode\.KEYCODE_NUMPAD_ENTER[\s\S]*?KeyCode\.KEYCODE_SPACE/.test(full));
  check(label + ': onClick 过滤 SourceType.KEY 避免重复激活',
    row.includes('if (event.source !== SourceType.KEY) {'));
  check(label + ': 有 accessibilityRole(BUTTON)',
    row.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)'));
  check(label + ': 有 accessibilitySelected', row.includes('.accessibilitySelected('));
  check(label + ': accessibilityText 走资源键（2 个参数）',
    row.includes("$r('app.string.desktop_model_provider_models_row',"));
  check(label + ': 有「当前」标记资源',
    row.includes("$r('app.string.desktop_model_provider_models_current')"));
  check(label + ': 有推理档数资源（1 个参数）',
    row.includes("$r('app.string.desktop_model_provider_models_efforts', m.efforts.length)"));
  check(label + ': 有数量资源（1 个参数）',
    full.includes("$r('app.string.desktop_model_provider_models_count', this.providerModels(provider).length)"));
  check(label + ': 有展开/收起资源',
    full.includes("$r('app.string.desktop_model_provider_models_show')") &&
    full.includes("$r('app.string.desktop_model_provider_models_hide')"));
  check(label + ': 有选中态视觉（背景 + padding + 圆角）',
    row.includes('.padding(') && row.includes('.borderRadius(') && row.includes('.backgroundColor('));
  // 底色层级对齐 WebUI：`.modelEntry` 静止透明、`:has(.modelSummary:hover)` = interactive-bg-hover
  // （ModelsSection.module.css:788-792 → desktop_surface_hover），当前模型行取选中实底并压过悬停。
  const rowFlat = row.replace(/\s+/g, ' ');
  check(label + ': 选中行实底压过悬停、悬停 wash 走既有语义令牌',
    /\.backgroundColor\(m\.provider === this\.selection\.provider && m\.modelId === this\.selection\.modelId \? \$r\('app\.color\.workspace_selection'\) : this\.hoveredCatalogRow === provider \+ '\/' \+ m\.modelId \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/
      .test(rowFlat));
  check(label + ': 自绘 wash 关闭系统 hover 高亮', row.includes('.hoverEffect(HoverEffect.None)'));
  check(label + ': 悬停态经 onHover 回写', row.includes('.onHover((hovered: boolean): void => {'));
  check(label + ': 描述最多 3 行并省略',
    row.includes('.maxLines(3)') && row.includes('textOverflow({ overflow: TextOverflow.Ellipsis })'));
  const chinese = code.match(/[\u4e00-\u9fff]+/g) ?? [];
  check(label + ': 块内没有中文硬编码字面量', chinese.length === 0, chinese.join(', '));
}

function parseStrings(path) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  const values = new Map();
  for (const entry of parsed.string ?? []) {
    values.set(entry.name, entry.value);
  }
  return values;
}

function placeholders(value) {
  return (value.match(/%[0-9]*\$?[ds]/g) ?? []).sort().join(',');
}

function assertResources(base, english) {
  for (const key of KEYS) {
    check('base 有 ' + key, base.has(key));
    check('en_US 有 ' + key, english.has(key));
    if (base.has(key) && english.has(key)) {
      check(key + ': base/en 占位符一致',
        placeholders(base.get(key)) === placeholders(english.get(key)),
        placeholders(base.get(key)) + ' vs ' + placeholders(english.get(key)));
      check(key + ': en_US 不含中文', !/\p{Script=Han}/u.test(english.get(key)), english.get(key));
    }
  }
}

const MODEL_ROW_CLICK = '.onClick((event: ClickEvent): void => {\n' +
  '            if (event.source !== SourceType.KEY) {\n' +
  '              this.onSelectModel(m.provider, m.modelId, this.effortFor(m));\n' +
  '            }\n' +
  '          })';

function selfTest(source) {
  const mutants = [
    ['Button 化', source.replace('Row() {', 'Button() {')],
    ['第二次 onClick', source.replace(MODEL_ROW_CLICK,
      MODEL_ROW_CLICK + '\n          .onClick((): void => {})')],
    ['删 focusable', source.replace('.focusable(true)\n          .tabIndex(0)', '.tabIndex(0)')],
    ['删 tabIndex', source.replace('.focusable(true)\n          .tabIndex(0)', '.focusable(true)')],
    ['删 focusBox', source.replace('.focusBox(desktopFocusBox())\n          .focusOnTouch(false)', '.focusOnTouch(false)')],
    ['focusOnTouch 回 true', source.replace('.focusOnTouch(false)', '.focusOnTouch(true)')],
    ['删 onKeyEvent', source.replace(
      '.onKeyEvent((event: KeyEvent): boolean => {\n' +
      '            if (!this.activationKey(event)) { return false; }\n' +
      '            this.onSelectModel(m.provider, m.modelId, this.effortFor(m));\n' +
      '            return true;\n' +
      '          })\n          ', '')],
    ['键盘激活缺 Space', source.replace('event.keyCode === KeyCode.KEYCODE_SPACE;', 'false;')],
    ['键盘激活缺 KeyType.Down', source.replace("if (event.type !== KeyType.Down) { return false; }", '')],
    ['删 SourceType.KEY 过滤', source.replace('if (event.source !== SourceType.KEY) {', 'if (true) {')],
    ['删 DesktopFocus 导入', source.replace("import { desktopFocusBox } from '../desktop/DesktopFocus';\n", '')],
    ['删 accessibilityRole', source.replace('.accessibilityRole(AccessibilityRoleType.BUTTON)', '')],
    ['删 accessibilitySelected', source.replace('.accessibilitySelected(', '// removed(')],
    ['数量写死中文', source.replace(
      "$r('app.string.desktop_model_provider_models_count', this.providerModels(provider).length)",
      "'2 个模型'")],
    ['删 accessibilitySelected', source.replace('.accessibilitySelected(', '// removed(')],
    ['去掉展开判定', source.replace('if (this.expandedProvider === provider) {', 'if (true) {')],
    ['选中底色被删', source.replace(
      ".backgroundColor(m.provider === this.selection.provider && m.modelId === this.selection.modelId ?\n" +
      "            $r('app.color.workspace_selection') :\n" +
      "            this.hoveredCatalogRow === provider + '/' + m.modelId ?\n" +
      "              $r('app.color.desktop_surface_hover') : Color.Transparent)\n          ", '')],
    ['选中底色回退透明', source.replace("$r('app.color.workspace_selection')", 'Color.Transparent')],
    ['悬停 wash 换实底', source.replace(
      "$r('app.color.desktop_surface_hover')", "$r('app.color.workspace_selection')")],
    ['悬停层级盖过选中', source.replace(
      ".backgroundColor(m.provider === this.selection.provider && m.modelId === this.selection.modelId ?\n" +
      "            $r('app.color.workspace_selection') :\n" +
      "            this.hoveredCatalogRow === provider + '/' + m.modelId ?\n" +
      "              $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(this.hoveredCatalogRow === provider + '/' + m.modelId ?\n" +
      "            $r('app.color.desktop_surface_hover') :\n" +
      "            m.provider === this.selection.provider && m.modelId === this.selection.modelId ?\n" +
      "              $r('app.color.workspace_selection') : Color.Transparent)")],
    ['系统 hover 高亮回 Auto', source.replace('.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)')]
  ];
  for (const [label, mutant] of mutants) {
    if (mutant === source) {
      failures += 1;
      console.error('  FAIL 突变-' + label + ': 注入点不存在');
      continue;
    }
    const before = failures;
    quiet = true;
    try {
      assertBlock(extractBlock(mutant), label, mutant);
    } catch (error) {
      failures += 1;
      console.error('  突变-' + label + ' 抛出定位错误：' +
        String(error && error.message ? error.message : error));
    }
    quiet = false;
    const detected = failures > before;
    failures = before;
    if (detected) {
      console.log('  ok   突变-' + label + ': 已被拦下');
    } else {
      failures += 1;
      console.error('  FAIL 突变-' + label + ': 没有被拦下');
    }
  }
}

function main() {
  let source;
  let base;
  let english;
  try {
    source = readFileSync(VIEW, 'utf8');
    base = parseStrings(BASE);
    english = parseStrings(EN);
  } catch (error) {
    console.error('FAIL: cannot read source/resource — ' + String(error && error.message ? error.message : error));
    process.exit(2);
  }

  const block = extractBlock(source);
  console.log('# 生产行语义/键盘/视觉');
  assertBlock(block, '生产', source);
  console.log('# 资源');
  assertResources(base, english);

  if (process.argv.includes('--self-test')) { selfTest(source); }

  console.log(failures === 0 ? '\n✅ model provider models row arms pass' : '\n❌ ' + failures + ' arm(s) failed');
  process.exit(failures === 0 ? 0 : 1);
}

main();
