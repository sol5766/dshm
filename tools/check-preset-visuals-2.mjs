#!/usr/bin/env node
/**
 * 门禁：预设卡 Tag / 预设引导 SegmentedTabs 与排版 / 关闭钮与 hover（2026-12-16 第 5 轮任务 18）。
 *
 * 真源（随包核心树 `dist/core/work/dsh-core-0.3.0-rc.4+dshm.41/node_modules/@deepseek-ai/`）：
 *   - `dsh-client-ui-primitives/src/client/Tag.module.css:4-29`
 *     `.tag` = 999px 圆角、padding 1px 8px、11/17/500；solid = label-primary 底 + bg-layer-3 字；
 *     outline = 0.5 border-l4 + label-tertiary 字；neutral = bg-module-platform 底 + label-secondary 字。
 *   - `dsh-client-ui-agent-preset/src/client/AgentPresetSection.tsx:164-166`
 *     默认预设 `Tag tone="solid"`、内置/自定义 `Tag tone="outline"`；
 *     `AgentPresetSection.module.css:285-301` `.helpButton:hover/:focus-visible` 墨色 label-primary，
 *     且它是 ghost 按钮（`Button.module.css` `.ghost:hover` 底 interactive-bg-hover）；
 *     `:303-323` `.iconButton:hover` 底 bg-layer-1 + 墨色 label-primary。
 *   - `dsh-client-ui-primitives/src/client/SegmentedTabs.module.css:1-49`
 *     `.tabs` padding 4 / radius-lg(16) / bg-module-platform；`.indicator` 0.5 border-l3 /
 *     radius-md(12) / bg-layer-3；`.tab` 高 34、padding 0 12、14/20、radius-md(12)，
 *     未选中 label-secondary、选中 label-primary 500、hover 转 label-primary、等分两列。
 *   - `dsh-client-ui-agent-preset/src/client/PresetGuideDialog.module.css:43-50,57-117`
 *     `.guideClose` 32×32 / radius-md(12) / color label-tertiary；
 *     `.guidePanel` 16px + `p` line-height 1.625（= 26）；h3 16/24/600；
 *     `.guideExampleTag` = neutral Tag + 12 icon + gap 4。
 *   - `dsh-client-ui-primitives/src/client/Modal.module.css:102-121`
 *     `.close` 28×28 / radius-sm(8) / color label-secondary / hover 底 interactive-bg-hover。
 *
 * 覆盖 ArkTS 文案、分组与双语资源回放，以及卡片和引导的静态视觉检查。
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 * 用法：
 *   node tools/check-preset-visuals-2.mjs
 *   node tools/check-preset-visuals-2.mjs --root <仓库根目录>
 *   node tools/check-preset-visuals-2.mjs --self-test
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { checkPresetCopyStates } from './lib/preset-copy-states.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  presets: 'entry/src/main/ets/view/SettingsPresets.ets',
  guide: 'entry/src/main/ets/desktop/DesktopPresetGuide.ets',
  viewer: 'entry/src/main/ets/desktop/DesktopPresetViewer.ets',
};

function loadSources(root) {
  const texts = {};
  const problems = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`✗ 缺少受检文件：${rel}`);
      texts[key] = '';
      continue;
    }
    texts[key] = readFileSync(abs, 'utf8');
  }
  return { texts, problems };
}

function expectMatch(text, rel, regex, label, problems) {
  if (!regex.test(text)) {
    problems.push(`✗ ${rel}：缺 ${label}`);
    return false;
  }
  return true;
}

function expectAbsent(text, rel, regex, label, problems) {
  if (regex.test(text)) {
    problems.push(`✗ ${rel}：仍存在 ${label}`);
    return false;
  }
  return true;
}

function expectCount(text, rel, regex, min, label, problems) {
  const count = (text.match(regex) ?? []).length;
  if (count < min) {
    problems.push(`✗ ${rel}：${label}（期望 ≥${min}，实际 ${count}）`);
    return false;
  }
  return true;
}

function judge(root) {
  const { texts, problems } = loadSources(root);

  /* ── 1. SettingsPresets：Tag 药丸 / 帮助钮与查看钮 hover / 写回保留 ─────── */
  {
    const t = texts.presets;
    const rel = FILES.presets;
    if (t.length > 0) {
      // 默认标签 Tag solid。
      expectMatch(t, rel,
        /Text\(this\.desktopViewer \? \$r\('app\.string\.desktop_preset_default_in_use'\) :[\s\S]{0,80}?desktop_settings_presets_default_badge'\)\)[\s\S]{0,320}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\)/,
        '默认标签 Tag solid 药丸（11/17/500、1/8、r999、label-primary 底、bg-layer-3 字；Tag.module.css:4-24）', problems);
      // 内置 / 自定义标签 Tag outline。
      expectMatch(t, rel,
        /desktop_preset_group_built_in'\)[\s\S]{0,600}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        '内置/自定义标签 Tag outline 药丸（0.5 border-l4 + label-tertiary；Tag.module.css:4-19）', problems);
      expectAbsent(t, rel, /desktop_settings_presets_default_badge'\)\)\s*\n\s*\.fontSize\(Fs\.CAPTION\)/,
        '旧裸 Text 默认标签（fontSize CAPTION / sys.color.brand）', problems);
      expectMatch(t, rel, /if \(p\.isDefault\) \{/, 'isDefault 语义保留', problems);
      expectMatch(t, rel, /if \(!this\.desktopViewer \|\| !p\.isDefault\) \{/, '旧列表双标签分支条件保留', problems);
      // 帮助钮 hover / focus（`.helpButton` + ghost hover）。
      // 两个帮助动作共用 GuideAction：WebUI Button 未传 size 默认 md 36px、Radius.M，`.helpButton` 的 28 是 min-height。
      expectMatch(t, rel,
        /private GuideAction\(row: AgentPresetRow, usage: boolean\)[\s\S]{0,1200}?Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{[\s\S]{0,200}?Text\(usage \? \$r\('app\.string\.desktop_preset_guide_usage'\) : \$r\('app\.string\.desktop_preset_guide_explanation'\)\)[\s\S]{0,120}?\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[ \t]*(?:\/\/[^\r\n]*)?\r?\n[ \t]*\.fontColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \|\|[\s\S]{0,700}?\.padding\(\{ left: 6, right: 6, top: 5, bottom: 5 \}\)\.height\(36\)\.borderRadius\(Radius\.M\)/,
        '帮助钮 GuideAction 内嵌 Text 12/18、按钮 6-5 内距 / 36 高 / radius-md（ButtonAttribute 不支持 lineHeight；`.helpButton` 的 28 是 min-height）', problems);
      expectMatch(t, rel,
        /\.fontColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \|\|[\s\S]{0,160}?\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/,
        '帮助钮 hover/focus 墨色 tertiary→primary（`.helpButton:hover` / `:focus-visible`）', problems);
      expectMatch(t, rel,
        /\.backgroundColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \?[\s\S]{0,120}?\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
        '帮助钮 hover 底 interactive-bg-hover（ghost `.ghost:hover`）', problems);
      expectMatch(t, rel,
        /\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*const key = this\.guideActionId\(row\.id, usage\);/,
        '帮助钮禁用系统 HoverEffect.Auto（自绘 hover 承载面必须 None）', problems);
      expectMatch(t, rel,
        /\.onFocus\(\(\): void => \{ this\.helpFocusKey = this\.guideActionId\(row\.id, usage\); \}\)[\s\S]{0,220}?\.onClick\(\(\): void => \{ this\.viewPresetGuide\(row, usage\); \}\)/,
        '帮助钮 onFocus 追踪与帮助点击保留', problems);
      // 查看（浏览）图标钮 hover（`.iconButton`）。
      expectMatch(t, rel,
        /\.colorFilter\(this\.browseHoverId === p\.id \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/,
        '查看钮 hover 墨色 tertiary→primary（`.iconButton:hover`）', problems);
      expectMatch(t, rel,
        /\.key\('desktopPresetView-' \+ p\.id\)\.id\('desktopPresetView-' \+ p\.id\)\s*\n\s*\.width\(28\)\.height\(28\)\.borderRadius\(Radius\.S\)\.padding\(6\)\s*\n\s*\.backgroundColor\(this\.browseHoverId === p\.id \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)\s*\n\s*\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{/,
        '查看钮 28×28 / radius-sm / padding 6、hover 底 desktop_surface_hover、hoverEffect(None) 与 onHover（`.iconButton`）', problems);
      expectMatch(t, rel,
        /\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*if \(hovered\) \{ this\.browseHoverId = p\.id; \} else if \(this\.browseHoverId === p\.id\) \{ this\.browseHoverId = ''; \}\s*\n\s*\}\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_preset_view_action', this\.presetLabel\(p\)\)\)\s*\n\s*\.onClick\(\(\): void => \{ this\.viewPresetComposition\(p\); \}\)/,
        '查看钮无障碍名称与查看点击保留', problems);
      expectAbsent(t, rel, /HoverEffect\.Auto/, '系统 HoverEffect.Auto 叠层', problems);
      // 既有操作 / 沉浸光感不回归。
      expectMatch(t, rel, /this\.onCopy\(p\.id, p\.name\);/, '复制写回保留', problems);
      expectMatch(t, rel, /this\.onDelete\(p\.id\);/, '删除写回保留', problems);
      expectMatch(t, rel, /this\.readPreset\(p\.id\);/, '查看读取保留', problems);
      expectMatch(t, rel, /private async makeDefault\(row: AgentPresetRow\): Promise<void> \{/, '设为默认写回保留', problems);
      expectMatch(t, rel, /import \{ dialogMaterial \} from 'platform';/, 'dialogMaterial 导入保留（沉浸光感）', problems);
      expectMatch(t, rel, /const material = dialogMaterial\(\);/, 'dialogMaterial() 调用保留（沉浸光感）', problems);
      expectMatch(t, rel, /systemMaterial: material,/, 'systemMaterial 透传保留（沉浸光感）', problems);
      expectMatch(t, rel, /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/, '应导入共享 desktopFocusBox（DesktopFocus）', problems);
      if ((t.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length < 8 || (t.match(/\.focusOnTouch\(false\)/g) ?? []).length < 8) {
        problems.push(`✗ ${rel}：预设卡/卡脚按钮键盘焦点环不足（focusBox/focusOnTouch 需各 ≥8；focus.css:2-13）`);
      }
    }
  }

  /* ── 2. DesktopPresetGuide：SegmentedTabs / 用例标签 / 16/26 排版 / 关闭钮 ── */
  {
    const t = texts.guide;
    const rel = FILES.guide;
    if (t.length > 0) {
      // 容器：底 bg-module-platform、radius 16、padding 4。
      expectMatch(t, rel,
        /Stack\(\{ alignContent: Alignment\.TopStart \}\) \{\s*\n\s*Row\(\) \{\s*\n\s*Row\(\)\.layoutWeight\(1\)\.height\(34\)\.borderRadius\(Radius\.M\)\s*\n\s*\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)\s*\n\s*\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)\s*\n\s*\.visibility\(this\.showingUsage \? Visibility\.Hidden : Visibility\.Visible\)\s*\n\s*Row\(\)\.layoutWeight\(1\)\.height\(34\)\.borderRadius\(Radius\.M\)\s*\n\s*\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)\s*\n\s*\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)\s*\n\s*\.visibility\(this\.showingUsage \? Visibility\.Visible : Visibility\.Hidden\)\s*\n\s*\}\.width\('100%'\)\.padding\(4\)\.hitTestBehavior\(HitTestMode\.None\)/,
        'SegmentedTabs 选中滑块（两列等分、高 34、0.5 border-l3、radius 12、bg-layer-3、padding 4、不接指针；SegmentedTabs.module.css:1-20）', problems);
      expectMatch(t, rel,
        /Row\(\) \{\s*\n\s*this\.GuideTab\(false\)\s*\n\s*this\.GuideTab\(true\)\s*\n\s*\}\.width\('100%'\)\.padding\(4\)\s*\n\s*\}\.width\('100%'\)\.borderRadius\(Radius\.L\)\.backgroundColor\(\$r\('app\.color\.composer_selector_fill'\)\)/,
        'SegmentedTabs 容器 radius-lg(16) + bg-module-platform（composer_selector_fill）', problems);
      expectMatch(t, rel,
        /\.key\('desktopPresetGuideTabs'\)\.width\('100%'\)\.padding\(\{ left: 28, right: 28, bottom: 22 \}\)\s*\n\s*\.accessibilityDescription\(\$r\('app\.string\.desktop_preset_guide_sections'\)\)/,
        '页签容器位置 28 / 28 / 22 与无障碍描述保留（`.guideTabs`）', problems);
      // 页签：34 高、12 内距、radius 12、14/20、secondary/primary 500、等分、无系统 hover。
      expectMatch(t, rel,
        /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(20\)[\s\S]{0,120}?\.fontWeight\(this\.showingUsage === usage \? FontWeight\.Medium : FontWeight\.Normal\)\s*\n\s*\.fontColor\(this\.showingUsage === usage \|\| this\.hoveredTab === this\.tabId\(usage\) \?\s*\n\s*\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/,
        '页签 14/20、选中 500 primary、未选中 secondary、hover 转 primary（SegmentedTabs.module.css:22-49）', problems);
      expectMatch(t, rel,
        /\.key\(this\.tabKey\(usage\)\)\.id\(this\.tabKey\(usage\)\)\.defaultFocus\(this\.initialUsage === usage\)\.layoutWeight\(1\)\s*\n\s*\.height\(34\)\.padding\(\{ left: 12, right: 12 \}\)\.borderRadius\(Radius\.M\)\s*\n\s*\.backgroundColor\(Color\.Transparent\)\s*\n\s*\.accessibilitySelected\(this\.showingUsage === usage\)\s*\n\s*\.hoverEffect\(HoverEffect\.None\)/,
        '页签 34 高 / 0 12 内距 / radius-md / 透明底 / 等分 / accessibilitySelected / hoverEffect(None)', problems);
      expectMatch(t, rel,
        /\.onClick\(\(\): void => \{ this\.showingUsage = usage; \}\)\s*\n\s*\.onKeyEvent\(\(event: KeyEvent\): boolean => \{[\s\S]{0,340}?this\.getUIContext\(\)\.getFocusController\(\)\.requestFocus\(this\.tabKey\(!usage\)\);/,
        '页签左右键切换与焦点移交保留', problems);
      // 用例标签：neutral Tag。
      expectMatch(t, rel,
        /Row\(\{ space: 4 \}\) \{\s*\n\s*Image\(\$r\('app\.media\.dsh_preset_guide_example'\)\)\.width\(12\)\.height\(12\)\.supportSvg2\(true\)[\s\S]{0,140}?Text\(\$r\('app\.string\.desktop_preset_guide_example'\)\)\.fontSize\(Fs\.MICRO\)\.lineHeight\(17\)[\s\S]{0,80}?\.fontWeight\(FontWeight\.Medium\)\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)\s*\n\s*\}\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)\.borderRadius\(Radius\.PILL\)\s*\n\s*\.backgroundColor\(\$r\('app\.color\.composer_selector_fill'\)\)/,
        '用例标签 neutral Tag（12 icon + gap 4、11/17/500、1/8、r999、bg-module-platform、label-secondary；PresetGuideDialog.tsx:72-75）', problems);
      expectAbsent(t, rel, /workspace_selection/, '旧用例标签底 workspace_selection（应为 bg-module-platform）', problems);
      // 排版：16/26 通过已公开 typography 参数透传，不改 MarkdownRenderer。
      expectMatch(t, rel,
        /const PRESET_GUIDE_TYPOGRAPHY: DesktopTypography = \{\s*\n\s*textSize: Fs\.BODY, codeSize: 11, terminalSize: 13,/,
        '引导正文 typography（textSize Fs.BODY=16 ⇒ MarkdownRenderer 行高 16+10=26；PresetGuideDialog.module.css:57-92）', problems);
      expectMatch(t, rel,
        /MarkdownRenderer\(\{ text: this\.explanation, typography: PRESET_GUIDE_TYPOGRAPHY \}\)/,
        '说明页正文 MarkdownRenderer 透传 typography（16/26）', problems);
      expectMatch(t, rel,
        /MarkdownRenderer\(\{ text: example\.markdown, typography: PRESET_GUIDE_TYPOGRAPHY \}\)/,
        '用例正文 MarkdownRenderer 透传 typography（16/26）', problems);
      // 关闭钮：dsh_dock_close + label-tertiary + 受控 hover 底。
      expectMatch(t, rel,
        /Image\(\$r\('app\.media\.dsh_dock_close'\)\)\.width\(18\)\.height\(18\)\.supportSvg2\(true\)\s*\n\s*\.colorFilter\(\$r\('sys\.color\.font_tertiary'\)\)/,
        '引导关闭图标 dsh_dock_close 18 + colorFilter label-tertiary（`.guideClose`；PresetGuideDialog.module.css:43-50）', problems);
      expectMatch(t, rel,
        /\.key\('desktopPresetGuideClose'\)\.width\(32\)\.height\(32\)\.padding\(0\)\.borderRadius\(Radius\.M\)\s*\n\s*\.backgroundColor\(this\.closeHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.a11y_close_preset_guide'\)\)\.onClick\(this\.onClose\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)\.hoverEffect\(HoverEffect\.None\)/,
        '引导关闭钮 32×32 / radius-md / hover 底 desktop_surface_hover / 点击与无障碍名称保留', problems);
      expectAbsent(t, rel, /dsh_settings_close/, '旧关闭图标 dsh_settings_close（primary 墨色）', problems);
      expectAbsent(t, rel, /HoverEffect\.Auto/, '系统 HoverEffect.Auto 叠层', problems);
      // 既有行为不回归。
      expectMatch(t, rel, /event\.keyCode !== KeyCode\.KEYCODE_ESCAPE/, '引导 Escape 关闭保留', problems);
      expectMatch(t, rel, /this\.onClose\(\);/, '引导关闭回调保留', problems);
      expectMatch(t, rel, /\.accessibilitySelected\(this\.showingUsage === usage\)\s*\n\s*\.hoverEffect\(HoverEffect\.None\)\s*\n(?:\s*\/\/[^\n]*\n)?\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/,
        '页签键盘焦点环保留（SegmentedTabs.module.css:61-62 + focus.css:2-13）', problems);
      expectMatch(t, rel, /\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/,
        '引导关闭钮键盘焦点环保留（focus.css:2-13）', problems);
    }
  }

  /* ── 3. DesktopPresetViewer：关闭钮 ───────────────────────────────────── */
  {
    const t = texts.viewer;
    const rel = FILES.viewer;
    if (t.length > 0) {
      expectMatch(t, rel,
        /Image\(\$r\('app\.media\.dsh_dock_close'\)\)\.width\(14\)\.height\(14\)\.supportSvg2\(true\)\s*\n\s*\.colorFilter\(\$r\('sys\.color\.font_secondary'\)\)/,
        '查看器关闭图标 dsh_dock_close 14 + colorFilter label-secondary（Modal.module.css:102-115）', problems);
      expectMatch(t, rel,
        /\.key\('desktopPresetViewerHeaderClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)\s*\n\s*\.backgroundColor\(this\.closeHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.a11y_close_preset_viewer'\)\)\.onClick\(this\.onClose\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)\.hoverEffect\(HoverEffect\.None\)/,
        '查看器关闭钮 28×28 / radius-sm / hover 底 desktop_surface_hover / hoverEffect(None) / 点击与无障碍名称保留（Modal.module.css:102-121）', problems);
      expectAbsent(t, rel, /dsh_settings_close/, '旧关闭图标 dsh_settings_close（primary 墨色）', problems);
      expectMatch(t, rel, /event\.keyCode !== KeyCode\.KEYCODE_ESCAPE/, '查看器 Escape 关闭保留', problems);
      expectMatch(t, rel, /this\.yaml/, '查看器 YAML 正文保留', problems);
      expectMatch(t, rel, /\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/,
        '查看器关闭钮键盘焦点环保留（Modal.module.css:102-121 + focus.css:2-13）', problems);
      expectMatch(t, rel, /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/, '查看器应导入共享 desktopFocusBox（DesktopFocus）', problems);
    }
  }

  return problems;
}

function parseArgv(argv) {
  const result = { root: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      result.root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--self-test') {
      result.selfTest = true;
    }
  }
  return result;
}

function selfTest(sourceRoot) {
  const mutants = [
    { name: '默认 Tag 圆角回 Radius.S(8)', fileKey: 'presets',
      mutate: (s) => s.replace(/(\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)\s*\n\s*\.borderRadius\(Radius\.)PILL(\)\s*\n\s*\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\))/, '$1S$2') },
    { name: '默认 Tag 字色回 label-primary', fileKey: 'presets',
      mutate: (s) => s.replaceAll(".fontColor($r('app.color.desktop_surface_layer3'))", ".fontColor($r('sys.color.font_primary'))") },
    { name: 'outline Tag 描边回 1px', fileKey: 'presets',
      mutate: (s) => s.replace(/\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/, ".border({ width: 1, color: $r('app.color.desktop_hairline_l4') })") },
    { name: 'outline Tag 字号回 12', fileKey: 'presets',
      mutate: (s) => s.replace(/(desktop_settings_presets_custom_badge'\)\)\)\s*\n\s+\.fontSize\(Fs\.)MICRO(\))/, '$1CAPTION$2') },
    { name: '帮助钮高度/圆角回 28/Radius.S', fileKey: 'presets',
      mutate: (s) => s.replace('.padding({ left: 6, right: 6, top: 5, bottom: 5 }).height(36).borderRadius(Radius.M)', '.padding({ left: 6, right: 6, top: 5, bottom: 5 }).height(28).borderRadius(Radius.S)') },
    { name: '帮助钮 hover 底丢失', fileKey: 'presets',
      mutate: (s) => s.replace(/this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \?\s*\n\s+\$r\('app\.color\.desktop_surface_hover'\)/, "false ?\n        $r('app.color.desktop_surface_hover')") },
    { name: '帮助钮残留 HoverEffect.Auto', fileKey: 'presets',
      mutate: (s) => s.replace(/(\.hoverEffect\(HoverEffect\.)None(\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*const key = this\.guideActionId)/, '$1Auto$2') },
    { name: '帮助钮 hover 墨色丢失', fileKey: 'presets',
      mutate: (s) => s.replace(/\.fontColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \|\|\s*\n\s*this\.helpFocusKey === this\.guideActionId\(row\.id, usage\) \?\s*\n\s*\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/, ".fontColor($r('sys.color.font_tertiary'))") },
    { name: '查看钮 hover 底丢失', fileKey: 'presets',
      mutate: (s) => s.replace(/this\.browseHoverId === p\.id \? \$r\('app\.color\.desktop_surface_hover'\)/, "false ? $r('app.color.desktop_surface_hover')") },
    { name: '查看钮 hover 墨色丢失', fileKey: 'presets',
      mutate: (s) => s.replace(/\.colorFilter\(this\.browseHoverId === p\.id \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/, ".colorFilter($r('sys.color.font_tertiary'))") },
    { name: 'dialogMaterial 调用丢失（沉浸光感回退）', fileKey: 'presets',
      mutate: (s) => s.replace('const material = dialogMaterial();', 'const material = undefined;') },
    { name: 'SegmentedTabs 容器底回 workspace_selection', fileKey: 'guide',
      mutate: (s) => s.replace(".width('100%').borderRadius(Radius.L).backgroundColor($r('app.color.composer_selector_fill'))", ".width('100%').borderRadius(Radius.L).backgroundColor($r('app.color.workspace_selection'))") },
    { name: 'SegmentedTabs 滑块描边回 l4', fileKey: 'guide',
      mutate: (s) => s.replaceAll("color: $r('app.color.desktop_hairline_l3')", "color: $r('app.color.desktop_hairline_l4')") },
    { name: 'SegmentedTabs 滑块底回透明', fileKey: 'guide',
      mutate: (s) => s.replaceAll(".backgroundColor($r('app.color.desktop_surface_layer3'))", '.backgroundColor(Color.Transparent)') },
    { name: 'SegmentedTabs 页签高度回 32', fileKey: 'guide',
      mutate: (s) => s.replace('.height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)', '.height(32).padding({ left: 12, right: 12 }).borderRadius(Radius.M)') },
    { name: 'SegmentedTabs 页签行高回 24', fileKey: 'guide',
      mutate: (s) => s.replace('.fontSize(Fs.SECONDARY).lineHeight(20)', '.fontSize(Fs.SECONDARY).lineHeight(24)') },
    { name: 'SegmentedTabs 页签残留 HoverEffect.Auto', fileKey: 'guide',
      mutate: (s) => s.replace(/(\.hoverEffect\(HoverEffect\.)None(\)\s*\n(?:\s*\/\/[^\n]*\n)?\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*const id = this\.tabId\(usage\);)/, '$1Auto$2') },
    { name: '用例标签回旧样式（圆角 6 + workspace_selection）', fileKey: 'guide',
      mutate: (s) => s.replace('.padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)\n          .backgroundColor($r(\'app.color.composer_selector_fill\'))', ".padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.XS)\n          .backgroundColor($r('app.color.workspace_selection'))") },
    { name: '用例标签字号回 12', fileKey: 'guide',
      mutate: (s) => s.replace("Text($r('app.string.desktop_preset_guide_example')).fontSize(Fs.MICRO)", "Text($r('app.string.desktop_preset_guide_example')).fontSize(Fs.CAPTION)") },
    { name: '引导正文 typography 透传丢失（回 16/24）', fileKey: 'guide',
      mutate: (s) => s.replaceAll(', typography: PRESET_GUIDE_TYPOGRAPHY', '') },
    { name: '引导关闭图标回 dsh_settings_close', fileKey: 'guide',
      mutate: (s) => s.replace("Image($r('app.media.dsh_dock_close')).width(18).height(18)", "Image($r('app.media.dsh_settings_close')).width(18).height(18)") },
    { name: '引导关闭钮 hover 底丢失', fileKey: 'guide',
      mutate: (s) => s.replace("this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent", 'Color.Transparent') },
    { name: '引导关闭钮残留 HoverEffect.Auto', fileKey: 'guide',
      mutate: (s) => s.replace(/(\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)\.hoverEffect\(HoverEffect\.)None(\))/, '$1Auto$2') },
    { name: '查看器关闭图标回 dsh_settings_close', fileKey: 'viewer',
      mutate: (s) => s.replace("Image($r('app.media.dsh_dock_close')).width(14).height(14)", "Image($r('app.media.dsh_settings_close')).width(14).height(14)") },
    { name: '查看器关闭钮 colorFilter 丢失', fileKey: 'viewer',
      mutate: (s) => s.replace("            .colorFilter($r('sys.color.font_secondary'))\n", '') },
    { name: '查看器关闭钮 hover 底丢失', fileKey: 'viewer',
      mutate: (s) => s.replace("this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent", 'Color.Transparent') },
    { name: '查看器关闭钮残留 HoverEffect.Auto', fileKey: 'viewer',
      mutate: (s) => s.replace(/(\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)\.hoverEffect\(HoverEffect\.)None(\))/, '$1Auto$2') },
    { name: '预设卡脚按钮去掉 focusBox', fileKey: 'presets',
      mutate: (s) => s.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)') },
    { name: '引导页签去掉 focusBox', fileKey: 'guide',
      mutate: (s) => s.replace('      .focusBox(desktopFocusBox()).focusOnTouch(false)\n      .onHover(', '      .onHover(') },
    { name: '引导关闭钮去掉 focusBox', fileKey: 'guide',
      mutate: (s) => s.replace('            .focusBox(desktopFocusBox()).focusOnTouch(false)\n        }.width(\'100%\')', '        }.width(\'100%\')') },
    { name: '查看器关闭钮去掉 focusBox', fileKey: 'viewer',
      mutate: (s) => s.replace('          .focusBox(desktopFocusBox()).focusOnTouch(false)\n      }.width(\'100%\')', '      }.width(\'100%\')') },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-preset-visuals-2-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetAbs = join(dir, FILES[mutant.fileKey]);
      const original = readFileSync(targetAbs, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const problems = judge(dir);
      if (problems.length > 0) {
        console.log(`  ✅ ${mutant.name} ⇒ 判红（${problems.length} 处）`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ 未判红（变异没被任何断言抓住）`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红。');
    process.exitCode = 0;
  } else {
    console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
    process.exitCode = 3;
  }
}

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);
checkPresetCopyStates(root, runSelfTest);

if (runSelfTest) {
  selfTest(root);
} else {
  console.log('# 预设卡 Tag / 预设引导视觉门禁（第 5 轮任务 18）');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：预设 Tag 药丸、引导 SegmentedTabs / 标签 / 16/26 排版、关闭钮与 hover 均与 WebUI 真源同档。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 CSS file:line 原值改回；本门禁只到静态口径，不等于真机像素验收。');
    process.exitCode = 1;
  }
}
