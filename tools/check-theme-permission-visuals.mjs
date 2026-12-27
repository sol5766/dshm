#!/usr/bin/env node
// 第 5 轮视觉对齐·主题 / 字号 / 权限设置门禁（2026-12-16 任务 17）。
// 钉住：
//   1. 主题外观三卡的默认 / 选中底色与描边、12px 左右内距、组底 0.5 border-l2；
//   2. 字号步进器（箭头不占行内布局、layer1 75% chip 底、hover 升实色、单位 14/22、行底 l2 / 右侧 48 留白）；
//   3. 字体族宽屏 258px 输入框外框（240 内容 + 16 内距 + 2 描边，Chromium 取整 0.5px→1px/边）、34 高（32 内容 + 2 描边）+ 行底 l2；
//   4. 默认权限行（上下 16 / 底线 l2 / 右侧 48 / 选择器内 gap 12 / 标题行高 22）；
//   5. 全权限风险确认弹窗（圆角 28、18px 警告图标、header 22/24/12、按钮最小宽 72/136、勾选行 gap 6 / 14px checkbox）；
//   6. 新令牌 appearance_selected_fill / appearance_selected_border / appearance_stepper_chip 精确亮暗值，
//      新单色警告图标存在且不触碰既有 Toast 警告图标；
//   7. 兼容约束：dialogMaterial()/systemMaterial/dialogWidth(440) 与全部权限交互回调保留。
// 真源：随包 WebUI
//   AppearanceRow.module.css:3-60、FontSizeRow.module.css:5-160、FontSettingsGroup.module.css:1-4、
//   PermissionRow.module.css:3-18、RiskConfirmation.module.css:28-54、Modal.module.css:33-150、design-platform.css:191-192,346-347。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  theme: 'entry/src/main/ets/desktop/DesktopThemeSettings.ets',
  sheet: 'entry/src/main/ets/desktop/DesktopSettingsSurface.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  ability: 'entry/src/main/ets/entryability/EntryAbility.ets',
  permission: 'entry/src/main/ets/desktop/DesktopPermissionDefault.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  warningIcon: 'entry/src/main/resources/base/media/dsh_permission_warning_outline.svg',
  toastWarning: 'entry/src/main/resources/base/media/dsh_quota_warning_outline.svg',
};
const TOKENS = [
  ['appearance_selected_fill', '#EBEEF2', '#43454A',
    'design-platform.css:191,346 appearance-selected-fill / button-ghost-active-fill（亮 neutral-bluish-100 / 暗 neutral-bluish-750）'],
  ['appearance_selected_border', '#61666B', '#979DA6',
    'design-platform.css:192,347 appearance-selected-border（亮 neutral-bluish-700 / 暗 neutral-bluish-500）'],
  ['appearance_stepper_chip', '#BFFFFFFF', '#BF232324',
    'FontSizeRow.module.css:125 箭头 chip 底 bg-layer-1 75%（亮 #FFFFFF / 暗 neutral-bluish-875 #232324，alpha BF）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) { problems.push(`✗ ${label} 中 ${row.name} 重复定义`); }
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function expect(problems, rel, text, re, message) {
  if (!re.test(text)) { problems.push(`✗ ${rel}：${message}`); }
}

function slice(text, start, end) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  const stop = text.indexOf(end, at + start.length);
  return stop < 0 ? text.slice(at) : text.slice(at, stop);
}

function judge(texts) {
  const problems = [];

  if (!texts.sheet.includes('WithTheme({ colorMode: params.mode })') ||
    !texts.workspace.includes("this.appearance === 'system' ? (this.appliedPalette || this.skinMode) : this.appearance") ||
    !texts.ability.includes("AppStorage.setOrCreate<string>('dshAppliedPalette',") ||
    !texts.workspace.includes("@StorageProp('dshAppliedPalette') @Watch('onAppliedPalette')") ||
    !/private onAppliedPalette\(\)[^}]*this\.refreshSettingsSurface\(\)/.test(texts.workspace) ||
    !texts.workspace.includes('compact: this.settingsSurfaceSize?.compact ?? false, mode: mode,')) {
    problems.push('✗ 设置面须跟随实际系统颜色变更');
  }
  if (!texts.workspace.includes('applyDesktopColorMode(context as common.UIAbilityContext, appearance);')) {
    problems.push('✗ 工作台外观变更必须同步应用颜色模式');
  }

  // 一、新令牌精确亮 / 暗值。
  const base = colorMap(texts.baseColor, problems, FILES.baseColor);
  const dark = colorMap(texts.darkColor, problems, FILES.darkColor);
  for (const [name, baseValue, darkValue, source] of TOKENS) {
    const inBase = base.get(name);
    const inDark = dark.get(name);
    if (inBase !== baseValue) {
      problems.push(`✗ base ${name} 期望 ${baseValue}，实际 ${inBase ?? '缺失'}（${source}）`);
    }
    if (inDark !== darkValue) {
      problems.push(`✗ dark ${name} 期望 ${darkValue}，实际 ${inDark ?? '缺失'}（${source}）`);
    }
  }

  // 二、警告图标：新增单色资源存在、amber-500 描边；既有 Toast 警告图标不得被改动。
  if (!texts.warningIcon) {
    problems.push(`✗ 缺少单色警告图标：${FILES.warningIcon}`);
  } else {
    expect(problems, FILES.warningIcon, texts.warningIcon, /viewBox="0 0 16 16"/, '警告图标 viewBox 应为 0 0 16 16（WarningOutlineRegular）');
    expect(problems, FILES.warningIcon, texts.warningIcon, /stroke="#F59E0B"/, '警告图标应以 #F59E0B（state-warn-primary）描边');
    expect(problems, FILES.warningIcon, texts.warningIcon, /<path[^>]*stroke="#F59E0B"/, '警告图标缺少 path 描边');
  }
  if (!texts.toastWarning) {
    problems.push(`✗ 缺少既有 Toast 警告图标（不得删除/改名）：${FILES.toastWarning}`);
  } else {
    // 只验证既有共享图标仍存在、未被本任务挪用（其配色由 Toast 门禁负责，本门禁不钉死数值）。
    expect(problems, FILES.toastWarning, texts.toastWarning, /<svg[\s\S]*<\/svg>/, '既有 Toast 警告图标内容不得被清空');
  }

  // 三、DesktopThemeSettings.ets。
  const theme = texts.theme;
  if (!theme) {
    problems.push(`✗ 缺少文件：${FILES.theme}`);
  } else {
    const appearance = slice(theme, '  private AppearanceOption(value: string, icon: Resource) {', '  @Builder\n  private FontStep(');
    if (!appearance) {
      problems.push(`✗ ${FILES.theme}：找不到 AppearanceOption builder`);
    } else {
      expect(problems, FILES.theme + ' AppearanceOption', appearance,
        /padding\(\{\s*top:\s*20,\s*bottom:\s*20,\s*left:\s*12,\s*right:\s*12\s*\}\)/, '外观卡内距应为上下 20 / 左右 12（现为 32）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /borderRadius\(Radius\.XL\)/, '外观卡圆角应为 radius-xl（20）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /borderWidth\(DESKTOP_HAIRLINE_BORDER\)/, '外观卡应保留 0.5 发丝描边');
      expect(problems, FILES.theme + ' AppearanceOption', appearance,
        /borderColor\(this\.appearanceValue\(\) === value \? \$r\('app\.color\.appearance_selected_border'\) : Color\.Transparent\)/,
        '描边应为 选中 appearance_selected_border / 未选中透明（不得退回统一 workspace_border / 硬编码 #ADB2B8）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance,
        /backgroundColor\(this\.appearanceValue\(\) === value \? \$r\('app\.color\.appearance_selected_fill'\)/,
        '选中底应为 appearance_selected_fill（不得与未选中底颠倒）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /app\.color\.composer_selector_fill/,
        '未选中底应复用 bg-module-platform 等价令牌 composer_selector_fill');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /app\.color\.desktop_surface_hover/,
        '未选中 hover 应切 interactive-bg-hover（desktop_surface_hover）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /\.onHover\(/, '外观卡缺少 hover 跟踪');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /\.lineHeight\(22\)/, '外观卡文字应为 14/22');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)\.textAlign\(TextAlign\.Center\)/, '外观选项文字应取官方 label-primary 并居中可换行（WebUI 按钮文本默认换行）');
      if (/\.maxLines\(1\)/.test(appearance)) { problems.push(`✗ ${FILES.theme} AppearanceOption：文字不得 maxLines(1) 截断（WebUI 按钮文本默认换行）`); }
      if (/sys\.color\.font_primary/.test(appearance)) { problems.push(`✗ ${FILES.theme} AppearanceOption：选项文字不得用系统 font_primary 代替官方 label-primary`); }
      expect(problems, FILES.theme, theme, /Text\(this\.copy\(\)\.appearanceTitle\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(DESKTOP_TYPE_TABLE_LINE\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/, '外观组标题应取官方 label-primary');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /\.hoverEffect\(HoverEffect\.None\)/, '外观卡应显式关闭系统高亮（受控 hover）');
      expect(problems, FILES.theme + ' AppearanceOption', appearance, /\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, '外观卡键控焦点环应贴卡外沿（focus.css:2-13 + themeCube 默认 outline-offset:0，用 outlineFocusBox）');
      if (/#ADB2B8/.test(appearance)) { problems.push(`✗ ${FILES.theme} AppearanceOption：残留硬编码 #ADB2B8`); }
      if (/HoverEffect\.Auto/.test(appearance)) { problems.push(`✗ ${FILES.theme} AppearanceOption：回退 HoverEffect.Auto`); }
      if (/left:\s*32|right:\s*32/.test(appearance)) { problems.push(`✗ ${FILES.theme} AppearanceOption：左右内距回退 32`); }
    }

    const fontStep = slice(theme, '  private FontStep(spec: DesktopFontSizeSpec, delta: number) {', '  @Builder\n  private SizeRow(');
    if (!fontStep) {
      problems.push(`✗ ${FILES.theme}：找不到 FontStep builder`);
    } else {
      expect(problems, FILES.theme + ' FontStep', fontStep, /width\(17\)\.height\(12\)/, '箭头 chip 应为 17×12');
      expect(problems, FILES.theme + ' FontStep', fontStep, /borderRadius\(DESKTOP_RADIUS_XS\)/, '箭头 chip 圆角应为 radius-xs（4）');
      expect(problems, FILES.theme + ' FontStep', fontStep, /app\.color\.appearance_stepper_chip/, '箭头 chip 底应为 bg-layer-1 75%（appearance_stepper_chip）');
      expect(problems, FILES.theme + ' FontStep', fontStep, /app\.color\.desktop_surface_layer1/, '箭头 hover 底应升为实色 layer-1');
      expect(problems, FILES.theme + ' FontStep', fontStep, /app\.color\.desktop_surface_label_primary/, '箭头可用态字色应取官方 label-primary');
      expect(problems, FILES.theme + ' FontStep', fontStep, /desktop_surface_label_caption/, '箭头禁用态字色应 label-caption');
      expect(problems, FILES.theme + ' FontStep', fontStep, /\.onFocus\(\(\): void => \{ this\.stepperFocused = spec\.field; \}\)/, '箭头缺少 focus-within 跟踪');
      expect(problems, FILES.theme + ' FontStep', fontStep, /this\.stepEnabled\(spec, delta\)/, '箭头应复用 stepEnabled 禁用臂');
      expect(problems, FILES.theme + ' FontStep', fontStep, /\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, '字号步进箭头键控焦点环应贴箭头外沿（focus.css:2-13 + FontSizeRow 默认 outline-offset:0，用 outlineFocusBox）');
    }

    const sizeRow = slice(theme, '  private SizeRow(spec: DesktopFontSizeSpec) {', '\n  build() {');
    if (!sizeRow) {
      problems.push(`✗ ${FILES.theme}：找不到 SizeRow builder`);
    } else {
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /Column\(\{\s*space:\s*4\s*\}\)/, '字号行文字列 gap 应为 4');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /padding\(\{\s*right:\s*this\.rowGutter\s*\}\)/, '字号行文字列右侧留白应随窗口调整');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /Row\(\{\s*space:\s*8\s*\}\)\s*\{\s*\/\/ `\.stepper`/, '步进器 / 单位 / 展开钮间距应为 8');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /Stack\(\{ alignContent: Alignment\.End \}\)/, '箭头列应以 Stack 叠在步进器右侧（不占行内布局）');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /\.margin\(\{\s*right:\s*8\s*\}\)\.opacity\(this\.arrowsOpacity\(spec\)\)/, '箭头列应 right 8 + 受 hover/focus 不透明度控制');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /Column\(\{\s*space:\s*2\s*\}\)/, '箭头列 gap 应为 2');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /\.width\(72\)\.height\(36\)\.constraintSize\(\{\s*minWidth:\s*72\s*\}\)/, '步进器应 36 高 / 最小宽 72');
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /app\.color\.composer_selector_fill/, '步进器底应为 bg-module-platform（composer_selector_fill）');
      expect(problems, FILES.theme + ' SizeRow', sizeRow,
        /Text\(this\.sizeTitle\(spec\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/, '字号行标题应取官方 label-primary');
      expect(problems, FILES.theme + ' SizeRow', sizeRow,
        /Text\(this\.sizeHint\(spec\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/, '字号说明应取官方 label-tertiary');
      expect(problems, FILES.theme + ' SizeRow', sizeRow,
        /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)\.textAlign\(TextAlign\.Center\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/, '字号数值应取官方 label-primary');
      expect(problems, FILES.theme + ' SizeRow', sizeRow,
        /Text\(this\.copy\(\)\.sizeUnit\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)[\s\S]{0,80}?\.fontColor\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/, '单位应为 14/22 并取官方 label-secondary');
      if (/sys\.color\.font_(?:primary|secondary|tertiary)/.test(sizeRow)) { problems.push(`✗ ${FILES.theme} SizeRow：文字不得用系统 font_* 代替官方 label-*`); }
      expect(problems, FILES.theme + ' SizeRow', sizeRow, /padding\(\{\s*top:\s*16,\s*bottom:\s*16\s*\}\)/, '字号行应上下 16 内距');
      expect(problems, FILES.theme + ' SizeRow', sizeRow,
        /\.border\(\{\s*width:\s*\{\s*bottom:\s*this\.hasRowAfter\(spec\.field\) \? 0\.5 : 0\s*\},\s*color:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/, '字号行缺 0.5 border-l2 底线');
      if (/space:\s*3/.test(sizeRow)) { problems.push(`✗ ${FILES.theme} SizeRow：文字列 gap 回退 3`); }
      if (/\.width\(26\)/.test(sizeRow)) { problems.push(`✗ ${FILES.theme} SizeRow：数值仍占 26 宽内联布局`); }
      if (/fontSize\(Fs\.CAPTION\)\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(sizeRow)) {
        problems.push(`✗ ${FILES.theme} SizeRow：单位字号回退 12`);
      }
    }

    // 箭头显现逻辑：无 hover 指针常显（触屏），有 hover 时 hover / focus-within 显现。
    const helper = slice(theme, '  private arrowsOpacity(spec: DesktopFontSizeSpec): number {', '  @Builder\n  private AppearanceOption(');
    expect(problems, FILES.theme + ' arrowsOpacity', helper, /if \(!this\.hoverPointer\) \{ return 1; \}/, '无 hover 指针（触屏）时箭头应常显');
    expect(problems, FILES.theme + ' arrowsOpacity', helper, /this\.stepperHovered === spec\.field \|\| this\.stepperFocused === spec\.field \? 1 : 0/, '有 hover 指针时箭头应仅在步进器 hover / focus-within 时显现');
    expect(problems, FILES.theme, theme, /\.key\('desktopThemeStep-' \+ this\.stepKey\(spec, delta\)\)/, '步进钮稳定 key 不得丢失');
    expect(problems, FILES.theme, theme, /\.key\('desktopThemeSize-' \+ spec\.field\)/, '字号数值 key 不得丢失');
    expect(problems, FILES.theme, theme, /\.key\('desktopThemeMoreFonts'\)/, '更多字体展开钮 key 不得丢失');
    expect(problems, FILES.theme, theme, /\.key\('desktopThemeMoreFonts'\)[\s\S]{0,800}?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, '更多字体展开钮键控焦点环应贴控件外沿（用 outlineFocusBox）');
    expect(problems, FILES.theme, theme, /import \{ outlineFocusBox \} from '\.\/DesktopFocus';/, '主题设置应只导入共享 outlineFocusBox（三处键控焦点环均为外沿环）');

    // 外观组底线：AppearanceOption 与 SizeRow 各一处，加外观组一处，共 ≥3 处 border-l2 底线。
    const hairlines = (theme.match(/\.border\(\{\s*width:\s*\{\s*bottom:\s*(?:this\.divider|this\.hasRowAfter\([^)]+\)) \? 0\.5 : 0\s*\},\s*color:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/g) ?? []).length;
    if (hairlines < 3) {
      problems.push(`✗ ${FILES.theme}：行底线 desktop_hairline_l2 仅 ${hairlines} 处（需外观组 / 字号行 / 字体族行 ≥3）`);
    }
    const appearanceGroup = slice(theme, 'this.AppearanceOption(\'light\'', 'if (this.item(DESKTOP_TEXT_SIZE.field)');
    expect(problems, FILES.theme + ' 外观组', appearanceGroup,
      /\.padding\(\{\s*top:\s*16,\s*bottom:\s*16\s*\}\)\s*\.border\(\{\s*width:\s*\{\s*bottom:\s*this\.hasRowAfter\('preference'\) \? 0\.5 : 0\s*\}/, '外观组缺 0.5 border-l2 组底线');

    // 字体族行：宽屏 240px 输入框、窄屏 100%、行底 l2、14/22 标题。
    const family = slice(theme, 'struct DesktopFontFamilyRow', 'export struct DesktopThemeSettings');
    if (!family) {
      problems.push(`✗ ${FILES.theme}：找不到 DesktopFontFamilyRow`);
    } else {
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /Flex\(\{ direction: this\.wide\(\) \? FlexDirection\.Row : FlexDirection\.Column/, '字体族行应按宽/窄屏切换 Row/Column');
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.width\(this\.wide\(\) \? 258 : '100%'\)/, '字体族输入框宽屏外框应 258px（content-box 240 + 16 内距 + 2 描边）、窄屏 100%');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /Math\.max\(0, this\.rowWidth - 258 - 8\)/, '字体族文字列应扣除 258 外框与 8 间距');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /\.onAreaChange\(/, '字体族行缺宽度测量（断点 768）');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /this\.rowWidth >= 768/, '字体族宽屏断点应为 768（对应 WebUI max-width:767px）');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /padding\(\{\s*top:\s*16,\s*bottom:\s*16\s*\}\)/, '字体族行应上下 16 内距');
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.border\(\{\s*width:\s*\{\s*bottom:\s*this\.divider \? 0\.5 : 0\s*\},\s*color:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/, '字体族行缺 0.5 border-l2 底线');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /Text\(this\.label\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/, '字体族标题应为 14/22 并取官方 label-primary');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /Text\(this\.hint\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/, '字体族说明应取官方 label-tertiary');
      if (/sys\.color\.font_(?:primary|secondary|tertiary)/.test(family)) { problems.push(`✗ ${FILES.theme} FontFamilyRow：文字不得用系统 font_* 代替官方 label-*`); }
      expect(problems, FILES.theme + ' FontFamilyRow', family, /TextInput\(\{ text: \$\$this\.draft, placeholder: this\.placeholder \}\)/, 'TextInput 双向绑定契约不得变');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /\.key\('desktopThemeField-' \+ this\.field\)/, '字体族输入框 key 不得丢失');
      expect(problems, FILES.theme + ' FontFamilyRow', family, /this\.submit\(event\)/, '字体族提交行为不得丢失');
      // 输入框静态外观：复用既有 focused 改 @State 驱动 focus-within 描边；34 外框保持 content-box 口径；placeholder 取官方 label-tertiary。
      // 真源：Input.module.css:1-14,36-38；design-platform.css label-tertiary 亮 neutral-bluish-600 #81858C / 暗 neutral-bluish-400 #ADB2B8。
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /@State private focused: boolean = false;/, '字体族输入框焦点态应为 @State focused（驱动 focus-within 描边）');
      if (/\bfieldFocused\b/.test(family)) {
        problems.push(`✗ ${FILES.theme} FontFamilyRow：不得新增重复焦点状态 fieldFocused（复用 @State focused）`);
      }
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.height\(34\)\.padding\(\{ left: 8, right: 8 \}\)/, '字体族输入框应保持 34 高（content-box 32 内容 + 2 描边）');
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.border\(\{ width: 0\.5, color: this\.focused \? \$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        '输入框默认描边应取官方 border-l4（desktop_hairline_l4），focus-within 切 state-business-primary（Input.module.css:1-14）');
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)\.maxLength\(200\)/,
        '输入框底应取官方 bg-layer-1（desktop_surface_layer1，Input.module.css:1-10）');
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.placeholderColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/,
        '输入框文字应取官方 label-primary（Input.module.css:24-34）');
      if (/app\.color\.workspace_canvas/.test(family)) { problems.push(`✗ ${FILES.theme} FontFamilyRow：输入框底不得退回 workspace_canvas（暗色非 bg-layer-1）`); }
      if (/app\.color\.workspace_border/.test(family)) { problems.push(`✗ ${FILES.theme} FontFamilyRow：输入框默认描边不得退回 workspace_border（亮色非 border-l4）`); }
      expect(problems, FILES.theme + ' FontFamilyRow', family,
        /\.placeholderColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
        'placeholder 应取官方 label-tertiary（Input.module.css:36-38）');
      const field = slice(family, 'TextInput({ text:', '.onChange(');
      if (!field) {
        problems.push(`✗ ${FILES.theme} FontFamilyRow：找不到 TextInput 输入框链`);
      } else if (/sys\.color\.font_tertiary/.test(field)) {
        problems.push(`✗ ${FILES.theme} FontFamilyRow：placeholder 不得用系统 font_tertiary 代替官方 label-tertiary`);
      }
      if (/\.focusBox\(/.test(family)) {
        problems.push(`✗ ${FILES.theme} FontFamilyRow：TextInput 不得强加 focusBox（保持文本输入焦点/光标）`);
      }
    }
  }

  // 四、DesktopPermissionDefault.ets。
  const permission = texts.permission;
  if (!permission) {
    problems.push(`✗ 缺少文件：${FILES.permission}`);
  } else {
    expect(problems, FILES.permission, permission, /import \{ DESKTOP_RADIUS_PANEL, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_TABLE_LINE \} from '\.\/DesktopSurfaceTokens';/, '应复用共享 DESKTOP_RADIUS_PANEL（28）');
    expect(problems, FILES.permission, permission, /cornerRadius: DESKTOP_RADIUS_PANEL/, '确认弹窗圆角应为 panel 28（原 16）');
    if (/cornerRadius:\s*16\b/.test(permission)) { problems.push(`✗ ${FILES.permission}：圆角回退 16`); }
    expect(problems, FILES.permission, permission, /const material = dialogMaterial\(\);/, '必须保留 dialogMaterial() 沉浸光感');
    expect(problems, FILES.permission, permission, /systemMaterial: material/, '必须保留 systemMaterial 传递');
    expect(problems, FILES.permission, permission, /width: this\.dialogWidth\(440\)/, '弹窗宽度上限 440 不得变');
    expect(problems, FILES.permission, permission, /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/, '权限设置应导入共享 desktopFocusBox（DesktopFocus）');
    const permBoxes = (permission.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length;
    const permTouch = (permission.match(/\.focusOnTouch\(false\)/g) ?? []).length;
    if (permBoxes < 5 || permTouch < 5) {
      problems.push(`✗ ${FILES.permission}：默认权限选择器/确认弹窗可聚焦控件焦点环不足（focusBox ${permBoxes} / focusOnTouch ${permTouch}，需 ≥5）`);
    }

    const row = permission.slice(permission.lastIndexOf('build() {'), permission.indexOf('private WorkspaceLimit()'));
    expect(problems, FILES.permission + ' 默认权限行', row, /\.padding\(\{\s*top:\s*16,\s*bottom:\s*16\s*\}\)/, '默认权限行应上下 16 内距');
    expect(problems, FILES.permission + ' 默认权限行', row,
      /\.border\(\{\s*width:\s*\{\s*bottom:\s*this\.divider \? 0\.5 : 0\s*\},\s*color:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/, '默认权限行缺 0.5 border-l2 底线');
    expect(problems, FILES.permission + ' 默认权限行', row, /Column\(\{\s*space:\s*4\s*\}\)/, '默认权限行文字列 gap 应为 4');
    expect(problems, FILES.permission + ' 默认权限行', row, /\.layoutWeight\(1\)\.alignItems\(HorizontalAlign\.Start\)\.padding\(\{\s*right:\s*this\.rowGutter\s*\}\)/, '默认权限行文字列右侧留白应随窗口调整');
    expect(problems, FILES.permission + ' 默认权限行', row,
      /Text\(\$r\('app\.string\.desktop_default_permission_title'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/, '默认权限标题应为 14/22');
    expect(problems, FILES.permission + ' 默认权限行', row, /Row\(\{\s*space:\s*12\s*\}\)/, '选择器内间距应为 12（原 8）');
    expect(problems, FILES.permission + ' 默认权限行', row, /\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)\.borderRadius\(Radius\.M\)/, '选择器 36 高 / 14 内距 / r12 不得变');
    expect(problems, FILES.permission + ' 默认权限行', row, /\.systemMaterial\(this\.selectorMaterial\)/, '选择器材质不得丢失');
    expect(problems, FILES.permission + ' 默认权限行', row, /\.bindMenu\(this\.menuOpen, desktopSettingsChoiceMenu\(this\.choices\(\)\), this\.menuOptions\(\)\)/, '选择器菜单行为不得丢失');
      expect(problems, FILES.permission + ' 默认权限行', row, /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/, '默认权限选择器键控焦点环缺失');
    expect(problems, FILES.permission + ' 默认权限行', row,
      /this\.selectorHovered && this\.canChooseDefault\(\) \? \$r\('app\.color\.desktop_surface_hover'\) :\s*\$r\('app\.color\.composer_selector_fill'\)/,
      '默认权限选择器应显式设置常态和悬停底色');
    if (/constraintSize\(\{\s*minHeight:\s*44\s*\}\)/.test(row)) { problems.push(`✗ ${FILES.permission}：默认权限行残留 minHeight 44`); }

    const dialog = slice(permission, '  private Confirmation() {', '  build() {');
    if (!dialog) {
      problems.push(`✗ ${FILES.permission}：找不到 Confirmation builder`);
    } else {
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /Image\(\$r\('app\.media\.dsh_permission_warning_outline'\)\)\.width\(18\)\.height\(18\)/, '缺 18px 警告图标');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.margin\(\{\s*top:\s*3\s*\}\)/, '警告图标应 margin-top 3');
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /\.colorFilter\(\$r\('app\.color\.desktop_state_warn_primary'\)\)/, '警告图标应染 state-warn-primary（#F59E0B）');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /Row\(\{\s*space:\s*8\s*\}\)/, '标题与图标 gap 8 不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /\.padding\(\{\s*left:\s*24,\s*right:\s*24,\s*top:\s*22,\s*bottom:\s*12\s*\}\)/, 'header 内距应为 22/24/12');
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /Text\(\$r\('app\.string\.desktop_default_permission_confirm_title'\)\)\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(24\)/, '标题应为 16/24');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.fontWeight\(FontWeight\.Medium\)/, '标题应按 WebUI 500 字重');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /app\.media\.dsh_dock_close/, '关闭钮应使用 label-secondary 墨色的 dsh_dock_close');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/, '关闭钮应 28×28 r8');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /app\.color\.desktop_surface_hover/, '关闭钮 hover 底应为 interactive-bg-hover');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.padding\(\{\s*left:\s*24,\s*right:\s*24\s*\}\)\.margin\(\{\s*top:\s*8\s*\}\)/, '描述应左右 24 + 距 header 8');
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /Text\(\$r\('app\.string\.desktop_default_permission_confirm_description'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/, '描述应为 14/22');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /Row\(\{\s*space:\s*6\s*\}\)/, '勾选行 gap 应为 6');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.margin\(\{\s*top:\s*16\s*\}\)/, '勾选行应 margin-top 16');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.width\(14\)\.height\(14\)\.padding\(0\)\.margin\(\{\s*top:\s*3\s*\}\)/, 'checkbox 应为 14×14 + margin-top 3');
      expect(problems, FILES.permission + ' 确认弹窗', dialog,
        /Text\(\$r\('app\.string\.desktop_default_permission_confirm_ack'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(20\)/, '勾选文案应为 14/20');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /padding\(\{\s*left:\s*24,\s*right:\s*24\s*\}\)\.margin\(\{\s*top:\s*20\s*\}\)/, '底部按钮行应左右 24 + 距内容 20');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.constraintSize\(\{\s*minWidth:\s*72\s*\}\)/, '取消按钮最小宽应为 72');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.constraintSize\(\{\s*minWidth:\s*136\s*\}\)/, '确认按钮最小宽应为 136');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /padding\(\{\s*bottom:\s*24\s*\}\)/, '弹窗根 padding-bottom 应为 24（Modal 配方）');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.key\('desktopDefaultPermissionRisk'\)/, '弹窗根 key 不得丢失');
      // 行为保留：勾选、关闭、确认、Esc。
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.select\(this\.acknowledged\)/, 'checkbox 选中态绑定不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.onChange\(\(checked: boolean\): void => \{ this\.acknowledged = checked; \}\)/, 'checkbox onChange 写回不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /this\.acknowledged = !this\.acknowledged;/, '标签点击切换勾选不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /\.enabled\(this\.acknowledged && this\.writable && !this\.saving\)/, '确认钮禁用臂不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /this\.closeConfirmation\(\)/, '关闭行为不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /this\.confirmFullAccess\(\)/, '确认写回行为不得丢失');
      expect(problems, FILES.permission + ' 确认弹窗', dialog, /KeyCode\.KEYCODE_ESCAPE/, 'Esc 关闭不得丢失');
      if (/dsh_settings_close/.test(dialog)) { problems.push(`✗ ${FILES.permission} 确认弹窗：关闭图标回退 dsh_settings_close`); }
    }
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) out[key] = read(rel);
  return out;
}

function setColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

function dropColor(jsonText, name) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.filter((row) => row.name !== name);
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 主题外观 / 字号步进器 / 字体族行 / 默认权限行 / 全权限风险弹窗的几何、令牌、图标与行为均对齐 WebUI');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['sheet', t => t.replace('WithTheme({ colorMode: params.mode })', 'Column()'), /设置面须跟随实际系统颜色/],
    ['workspace', t => t.replace("this.appearance === 'system' ? (this.appliedPalette || this.skinMode) : this.appearance", 'this.appearance'), /设置面须跟随实际系统颜色/],
    ['workspace', t => t.replace('applyDesktopColorMode(context as common.UIAbilityContext, appearance);', ''), /必须同步应用颜色模式/],
    ['baseColor', (t) => setColor(t, 'appearance_selected_fill', '#EBEEF3'), /base appearance_selected_fill/],
    ['darkColor', (t) => setColor(t, 'appearance_selected_fill', '#43454B'), /dark appearance_selected_fill/],
    ['baseColor', (t) => dropColor(t, 'appearance_selected_fill'), /base appearance_selected_fill.*缺失/],
    ['baseColor', (t) => setColor(t, 'appearance_selected_border', '#61666C'), /base appearance_selected_border/],
    ['darkColor', (t) => setColor(t, 'appearance_selected_border', '#979DA7'), /dark appearance_selected_border/],
    ['darkColor', (t) => dropColor(t, 'appearance_selected_border'), /dark appearance_selected_border.*缺失/],
    ['baseColor', (t) => setColor(t, 'appearance_stepper_chip', '#FFFFFFBF'), /base appearance_stepper_chip/],
    ['darkColor', (t) => dropColor(t, 'appearance_stepper_chip'), /dark appearance_stepper_chip.*缺失/],
    ['warningIcon', () => '', /缺少单色警告图标/],
    ['warningIcon', (t) => t.replaceAll('#F59E0B', '#61666B'), /#F59E0B/],
    ['toastWarning', () => '', /缺少既有 Toast 警告图标/],
    ['theme', (t) => t.replace('left: 12, right: 12', 'left: 32, right: 32'), /左右内距应为上下 20 \/ 左右 12|回退 32/],
    ['theme', (t) => t.replace('$r(\'app.color.appearance_selected_border\') : Color.Transparent', '$r(\'app.color.workspace_border\')'), /描边应为 选中 appearance_selected_border/],
    ['theme', (t) => t.replace('$r(\'app.color.appearance_selected_fill\') :\n      (this.appearanceHover', '$r(\'app.color.composer_selector_fill\') :\n      (this.appearanceHover'), /选中底应为 appearance_selected_fill/],
    ['theme', (t) => t.replace('this.appearanceHover === value && this.canWrite(\'preference\') ?\n        $r(\'app.color.desktop_surface_hover\') : $r(\'app.color.composer_selector_fill\')', '$r(\'app.color.composer_selector_fill\')'), /hover 应切 interactive-bg-hover/],
    ['theme', (t) => t.replace('Text(this.appearanceLabel(value)).fontSize(Fs.SECONDARY).lineHeight(22)', 'Text(this.appearanceLabel(value)).fontSize(Fs.SECONDARY)'), /外观卡文字应为 14\/22/],
    ['theme', (t) => t.replaceAll('$r(\'app.color.desktop_hairline_l2\')', '$r(\'app.color.desktop_hairline_l4\')'), /desktop_hairline_l2 仅|缺 0\.5 border-l2/],
    ['theme', (t) => t.replace(/Text\(this\.copy\(\)\.sizeUnit\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/, 'Text(this.copy().sizeUnit).fontSize(Fs.CAPTION)'), /单位应为 14\/22/],
    ['theme', (t) => t.replace('layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ right: this.rowGutter })', 'layoutWeight(1).alignItems(HorizontalAlign.Start)'), /右侧留白应随窗口调整/],
    ['theme', (t) => t.replace('Row({ space: 8 }) {\n        // `.stepper`', 'Row({ space: 4 }) {\n        // `.stepper`'), /步进器 \/ 单位 \/ 展开钮间距应为 8/],
    ['theme', (t) => t.replace('$r(\'app.color.appearance_stepper_chip\'))', '$r(\'app.color.composer_selector_fill\'))'), /箭头 chip 底应为 bg-layer-1 75%/],
    ['theme', (t) => t.replace('if (!this.hoverPointer) { return 1; }\n    return this.stepperHovered === spec.field || this.stepperFocused === spec.field ? 1 : 0;', 'return 1;'), /箭头应仅在|无 hover 指针/],
    ['theme', (t) => t.replace(/width\(this\.wide\(\) \? 258 : '100%'\)/g, "width('100%')"), /输入框宽屏外框应 258px/],
    ['theme', (t) => t.replace('width(this.wide() ? 258 : \'100%\').height(34)', 'width(this.wide() ? 240 : \'100%\').height(34)'), /输入框宽屏外框应 258px/],
    ['theme', (t) => t.replace(/this\.rowWidth - 258 - 8/, 'this.rowWidth - 240 - 8'), /应扣除 258 外框/],
    ['theme', (t) => t.replace(/\.onAreaChange\(\(_previous: Area, area: Area\): void => \{\s*const width: number = Number\(area\.width\);\s*if \(width > 0 && width !== this\.rowWidth\) \{ this\.rowWidth = width; \}\s*\}\)/, ''), /缺宽度测量/],
    ['theme', (t) => t.replace('  private AppearanceOption(value: string, icon: Resource) {', '  private AppearanceOption(value: string, icon: Resource) { // #ADB2B8'), /硬编码 #ADB2B8/],
    ['permission', (t) => t.replace('cornerRadius: DESKTOP_RADIUS_PANEL', 'cornerRadius: 16'), /圆角应为 panel 28|圆角回退 16/],
    ['permission', (t) => t.replace('const material = dialogMaterial();', 'const material = undefined;'), /保留 dialogMaterial/],
    ['permission', (t) => t.replace(/padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/g, 'padding(24)'), /header 内距应为 22\/24\/12/],
    ['permission', (t) => t.replace('dsh_permission_warning_outline', 'dsh_settings_close'), /缺 18px 警告图标/],
    ['permission', (t) => t.replace('.colorFilter($r(\'app.color.desktop_state_warn_primary\'))', ''), /染 state-warn-primary/],
    ['permission', (t) => t.replace('.constraintSize({ minWidth: 72 })', ''), /取消按钮最小宽应为 72/],
    ['permission', (t) => t.replace('.constraintSize({ minWidth: 136 })', ''), /确认按钮最小宽应为 136/],
    ['permission', (t) => t.replace('Row({ space: 6 })', 'Row({ space: 8 })'), /勾选行 gap 应为 6/],
    ['permission', (t) => t.replace('.width(14).height(14).padding(0).margin({ top: 3 })', '.width(20).height(20).padding(0)'), /checkbox 应为 14×14/],
    ['permission', (t) => t.replace('.padding({ top: 16, bottom: 16 })\n      .border({ width: { bottom: this.divider ? 0.5 : 0 }, color: $r(\'app.color.desktop_hairline_l2\') })', '.padding({ top: 0, bottom: 0 })'), /上下 16 内距|缺 0\.5 border-l2/],
    ['permission', (t) => t.replace('.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ right: this.rowGutter })', '.layoutWeight(1)'), /右侧留白应随窗口调整/],
    ['permission', (t) => t.replace('Row({ space: 12 })', 'Row({ space: 8 })'), /选择器内间距应为 12/],
    ['permission', t => t.replace("this.selectorHovered && this.canChooseDefault()", "this.selectorHovered"), /默认权限选择器应显式/],
    ['permission', (t) => t.replace('Text($r(\'app.string.desktop_default_permission_title\')).fontSize(Fs.SECONDARY).lineHeight(22)', 'Text($r(\'app.string.desktop_default_permission_title\')).fontSize(Fs.SECONDARY)'), /默认权限标题应为 14\/22/],
    ['permission', (t) => t.replace('padding({ bottom: 24 })', 'padding(24)'), /padding-bottom 应为 24/],
    ['permission', (t) => t.replace('.enabled(this.acknowledged && this.writable && !this.saving)', ''), /确认钮禁用臂/],
    ['permission', (t) => t.replace('this.confirmFullAccess();', 'this.closeConfirmation();'), /确认写回行为/],
    ['permission', (t) => t.replace('KeyCode.KEYCODE_ESCAPE', 'KeyCode.KEYCODE_ENTER'), /Esc 关闭/],
    ['theme', (t) => t.replace(/AppearanceOption[\s\S]*?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, (m) => m.replace('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)')), /外观卡键控焦点环/],
    ['theme', (t) => t.replace(/AppearanceOption[\s\S]*?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, (m) => m.replace('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)')), /外观卡键控焦点环应贴卡外沿/],
    ['theme', (t) => t.replace(/FontStep[\s\S]*?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, (m) => m.replace('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)')), /字号步进箭头键控焦点环/],
    ['theme', (t) => t.replace(/FontStep[\s\S]*?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, (m) => m.replace('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)')), /字号步进箭头键控焦点环应贴箭头外沿/],
    ['theme', (t) => t.replace(/desktopThemeMoreFonts[\s\S]*?\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/, (m) => m.replace('.focusBox(outlineFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)')), /更多字体展开钮键控焦点环应贴控件外沿/],
    ['theme', (t) => t.replace("import { outlineFocusBox } from './DesktopFocus';", ''), /主题设置应只导入共享 outlineFocusBox/],
    ['theme', (t) => t.replace('.fontSize(Fs.SECONDARY).enabled(!this.locked).accessibilityText(this.label)', '.fontSize(Fs.SECONDARY).focusBox(desktopFocusBox()).enabled(!this.locked).accessibilityText(this.label)'), /TextInput 不得强加 focusBox/],
    ['theme', (t) => t.replace('@State private focused: boolean = false;', 'private focused: boolean = false;'), /@State focused/],
    ['theme', (t) => t.replace('@State private focused: boolean = false;', '@State private focused: boolean = false;\n  @State private fieldFocused: boolean = false;'), /fieldFocused/],
    ['theme', (t) => t.replace("color: this.focused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4')", "color: $r('app.color.desktop_hairline_l4')"), /state-business-primary/],
    ['theme', (t) => t.replace("desktop_surface_label_primary')).textAlign(TextAlign.Center)", "sys.color.font_primary')).textAlign(TextAlign.Center)"), /选项文字不得用系统 font_primary|外观选项文字应取官方 label-primary/],
    ['theme', (t) => t.replace('.textAlign(TextAlign.Center)', '.maxLines(1)'), /文字不得 maxLines\(1\) 截断|外观选项文字应取官方 label-primary/],
    ['theme', (t) => t.replace("this.stepEnabled(spec, delta) ? $r('app.color.desktop_surface_label_primary') :", "this.stepEnabled(spec, delta) ? $r('sys.color.font_primary') :"), /箭头可用态字色应取官方 label-primary/],
    ['theme', (t) => t.replace("Text(this.sizeHint(spec)).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))", "Text(this.sizeHint(spec)).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary'))"), /字号说明应取官方 label-tertiary|SizeRow：文字不得用系统/],
    ['theme', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_secondary'))", ".fontColor($r('sys.color.font_secondary'))"), /单位应为 14\/22 并取官方 label-secondary|SizeRow：文字不得用系统/],
    ['theme', (t) => t.replace("Text(this.hint).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))", "Text(this.hint).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary'))"), /字体族说明应取官方 label-tertiary|FontFamilyRow：文字不得用系统/],
    ['theme', (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_layer1')).maxLength(200)", ".backgroundColor($r('app.color.workspace_canvas')).maxLength(200)"), /输入框底应取官方 bg-layer-1|不得退回 workspace_canvas/],
    ['theme', (t) => t.replace("color: this.focused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4')", "color: this.focused ? $r('app.color.desktop_state_business_primary') : $r('app.color.workspace_border')"), /默认描边应取官方 border-l4|不得退回 workspace_border/],
    ['theme', (t) => t.replace(".placeholderColor($r('app.color.desktop_surface_label_tertiary')).fontColor($r('app.color.desktop_surface_label_primary'))", ".placeholderColor($r('app.color.desktop_surface_label_tertiary'))"), /输入框文字应取官方 label-primary/],
    ['theme', (t) => t.replace(".placeholderColor($r('app.color.desktop_surface_label_tertiary'))", ''), /placeholder 应取官方 label-tertiary/],
    ['theme', (t) => t.replace(".placeholderColor($r('app.color.desktop_surface_label_tertiary'))", ".placeholderColor($r('sys.color.font_tertiary'))"), /系统 font_tertiary/],
    ['theme', (t) => t.replace('.height(34).padding({ left: 8, right: 8 })', '.height(32).padding({ left: 8, right: 8 })'), /保持 34 高/],
    ['permission', (t) => t.replace(".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { if (this.canChooseDefault())", ".onClick((): void => { if (this.canChooseDefault())"), /默认权限选择器键控焦点环/],
    ['permission', (t) => t.replace('KeyCode.KEYCODE_ESCAPE', 'KeyCode.KEYCODE_ENTER'), /Esc 关闭/],
  ];
  let failed = 0;
  for (const [key, mutate, pattern] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ self-test 变异未生效：${key} ${pattern}`);
      failed += 1;
      continue;
    }
    const found = judge(mutated);
    if (!found.some((p) => pattern.test(p))) {
      console.error(`✗ self-test 漏检：${pattern}（实际 ${found.length} 条：${found[0] ?? '无'}）`);
      failed += 1;
    }
  }
  if (failed > 0) {
    console.error(`SELF-TEST FAILED：${failed}/${mutations.length} 条变异未被判红`);
    process.exit(3);
  }
  console.log(`PASS self-test：${mutations.length} 条回退变异全部判红`);
}