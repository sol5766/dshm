#!/usr/bin/env node
/**
 * 门禁：语言选择器外观对齐 + 裸 Text 动作键盘可达（2026-12-16 第 4 轮 任务 7）。
 *
 * WebUI 真源：
 *   dsh-client-locale/src/client/LanguageRow.module.css:4-10（.row gap 8 / padding 16 0 / 0.5 border-l2）、
 *     :37-57（.selector 36 高 / padding 0 14 / radius-md 12 / bg-module-platform / 14-22 label-primary /
 *     hover interactive-bg-hover）、:59-61（.chevron flex none）
 *   dsh-client-ui-agent-preset/src/client/AgentPresetSection.tsx:154-183（动作均为 `<button>`）
 *   dsh-client-ui-theme/src/styles/focus.css:2-13（可聚焦控件需能进 Tab 序列）
 *
 * 断言：
 *   L. `DesktopLanguagePreference.ets`
 *      - 行 gap 8、上下 16、底边 0.5 l2；
 *      - 选择器 36 高、左右 14、radius-md(12)、bg-module-platform=`composer_selector_fill`、
 *        hover=`desktop_surface_hover`（`HoverEffect.None` + onHover）、14/22 label-primary；
 *      - chevron 用主色（`desktop_surface_label_primary`，R55-1 B-05 对齐 WebUI `.chevron` label-primary）；
 *      - reset 为 Button(TEXTUAL)、高 28 命中区，不再是裸 Text.onClick；
 *   P. `SettingsPresets.ets`（非 viewer 分支卡脚）
 *      - 复制 / 查看·收起 / 删除·确认删除 / 取消全部为 Button(TEXTUAL)，12/18、
 *        最小 28 高命中区、tertiary / state-error-primary 色彩与 accessibilityText 保留；
 *   F. `DesktopFileSearchSettings.ets`
 *      - 规则路径 / .gitignore 标签切换为 Button(TEXTUAL)（≥28 高），保留 Checkbox 键盘流程；
 *   X. 三个文件均不得存在 `Text(...)` 链上直接挂 `.onClick(` 的裸动作。
 *
 * 范围边界：只到静态源码口径，不等于真机像素/读屏验收；不涉及 `ImmersiveMaterialKit` / `dialogMaterial()`。
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 * 用法：
 *   node tools/check-language-presets-a11y.mjs
 *   node tools/check-language-presets-a11y.mjs --root <仓库根目录>
 *   node tools/check-language-presets-a11y.mjs --self-test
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

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  language: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  presets: 'entry/src/main/ets/view/SettingsPresets.ets',
  fileSearch: 'entry/src/main/ets/desktop/DesktopFileSearchSettings.ets',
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

function expectCount(text, rel, regex, min, label, problems) {
  const count = (text.match(regex) ?? []).length;
  if (count < min) {
    problems.push(`✗ ${rel}：${label}（期望 ≥${min}，实际 ${count}）`);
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

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

/** 找出 `Text(...)` 链上直接挂 `.onClick(` 的行号（裸 Text 动作，Tab 不可达）。 */
function bareTextClickLines(text) {
  const lines = stripComments(text).split('\n');
  const hits = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!/\bText\s*\(/.test(line) || /\bButton\s*\(/.test(line)) continue;
    let chain = line;
    let j = i + 1;
    while (j < lines.length && /^\s*\./.test(lines[j])) {
      chain += lines[j];
      j += 1;
    }
    if (/\.onClick\s*\(/.test(chain)) hits.push(i + 1);
  }
  return hits;
}

function judge(root) {
  const { texts, problems } = loadSources(root);

  /* ── X. 裸 Text.onClick 清零 ─────────────────────────────────────────── */
  for (const [key, rel] of Object.entries(FILES)) {
    const text = texts[key];
    if (text.length === 0) continue;
    const hits = bareTextClickLines(text);
    if (hits.length > 0) {
      problems.push(`✗ ${rel}：仍有裸 Text 动作挂 .onClick（行 ${hits.join(', ')}），Tab 不可达`);
    }
  }

  /* ── L. 语言选择器（DesktopLanguagePreference.ets）────────────────────── */
  {
    const t = texts.language;
    const rel = FILES.language;
    if (t.length > 0) {
      expectMatch(t, rel, /Row\(\{ space: 8 \}\)[\s\S]{0,120}?desktopLanguagePreferenceTitle/,
        '语言行 gap 8（LanguageRow.module.css:4-10 `.row{gap:8px}`）', problems);
      expectMatch(t, rel, /\.width\('100%'\)\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
        '行上下 16 + 0.5 底边 l2（`.row{padding:16px 0;border-bottom:0.5px border-l2}`）', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\) \{\s*\n\s*Text\(this\.valueLabel\(\)\)/,
        '选择器按钮保留 valueLabel 子文本（`.selector`）', problems);
      expectMatch(t, rel,
        /\.key\(LANGUAGE_BUTTON_ID\)\.id\(LANGUAGE_BUTTON_ID\)\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/,
        '选择器 36 高 / 左右 14 / radius-md(12)（`.selector`）', problems);
      expectMatch(t, rel,
        /\.backgroundColor\(this\.hovered && this\.writable\(\) \?\s*\n\s*\$r\('app\.color\.desktop_surface_hover'\) : \$r\('app\.color\.composer_selector_fill'\)\)/,
        '选择器静止 bg-module-platform=`composer_selector_fill`、hover `desktop_surface_hover`（`.selector:hover`）', problems);
      expectMatch(t, rel, /Text\(this\.valueLabel\(\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
        '选择器 14/22（`.selector{font-size:14px;line-height:22px}`）', problems);
      expectMatch(t, rel, /\.fontWeight\(FontWeight\.Normal\)\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
        '选择器 label-primary 常规字重（`.selector{color:label-primary}`）', problems);
      expectMatch(t, rel, /\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{ this\.hovered = hovered; \}\)/,
        '选择器自定义 hover（`HoverEffect.None` + onHover，对齐 `.selector:hover`）', problems);
      expectMatch(t, rel,
        /Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)\.width\(14\)\.height\(14\)\s*\n\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/,
        'chevron 主色（`.chevron` / label-primary，R55-1 B-05）', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.action_reset'\)\)[\s\S]{0,420}?\.height\(28\)/,
        '语言重置动作 Button(TEXTUAL) 且 28 高命中区', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.action_reset'\)\)[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.action_reset'\)\)/,
        '语言重置动作无障碍名称', problems);
      expectMatch(t, rel, /\.onResetSetting\(this\.item\.key\);/, '语言重置回写保留', problems);
      // R12：重置动作保留（Host 字段可缺省，是清空 locale.preference 的唯一入口），色值对齐
      // WebUI 设置表单重置原语 settings-form/fields.module.css:94-113 `.reset`：label-secondary + hover label-primary。
      expectMatch(t, rel,
        /\.fontColor\(this\.resetHovered \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/,
        '语言重置动作 label-secondary / hover label-primary（`.reset`）', problems);
      expectAbsent(t, rel, /sys\.color\.brand/, '语言行仍残留 sys.color.brand（重置动作应为 label-secondary）', problems);
      expectMatch(t, rel, /\.onClick\(\(\): void => \{ this\.togglePicker\(false\); \}\)/, '语言选择器点击打开保留', problems);
      expectMatch(t, rel, /\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.buttonKey\(event\)\)/, '语言选择器键盘处理保留', problems);
    }
  }

  /* ── P. 预设卡脚动作（SettingsPresets.ets 非 viewer 分支）──────────────── */
  {
    const t = texts.presets;
    const rel = FILES.presets;
    if (t.length > 0) {
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.desktop_settings_presets_copy'\)\)[\s\S]{0,420}?\.height\(28\)/,
        '复制动作 Button(TEXTUAL) + 28 高命中区', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(this\.viewedId === p\.id \? \$r\('app\.string\.desktop_settings_presets_collapse'\) :\s*\n\s*\$r\('app\.string\.desktop_settings_presets_view'\)\)[\s\S]{0,560}?\.height\(28\)/,
        '查看·收起动作 Button(TEXTUAL) + 28 高命中区', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(this\.confirmingId === p\.id \? \$r\('app\.string\.desktop_settings_presets_confirm_delete'\) :\s*\n\s*\$r\('app\.string\.desktop_settings_presets_delete'\)\)[\s\S]{0,520}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)[\s\S]{0,220}?\.height\(28\)/,
        '删除·确认删除动作 Button(TEXTUAL)、危险色、28 高命中区', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.desktop_settings_presets_cancel'\)\)[\s\S]{0,260}?\.height\(28\)/,
        '取消动作 Button(TEXTUAL) + 28 高命中区', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_settings_presets_copy'\)\)[\s\S]{0,600}?\.accessibilityText\(\$r\('app\.string\.desktop_settings_presets_copy'\)\)/,
        '复制动作无障碍名称', problems);
      expectMatch(t, rel,
        /desktop_settings_presets_delete'\)\)[\s\S]{0,620}?\.accessibilityText\(this\.confirmingId === p\.id \?/,
        '删除·确认删除动作无障碍名称', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_settings_presets_cancel'\)\)[\s\S]{0,520}?\.accessibilityText\(\$r\('app\.string\.desktop_settings_presets_cancel'\)\)/,
        '取消动作无障碍名称', problems);
      expectCount(t, rel, /buttonStyle: ButtonStyleMode\.TEXTUAL/g, 8,
        '预设页 Button(TEXTUAL) 数量（卡脚 4 + 帮助 1 + 新建 1 + 查看主卡/图标 2）', problems);
      expectMatch(t, rel, /Row\(\{ space: 2 \}\)/, '卡脚 gap 2 布局保留（`.cardFoot`）', problems);
      expectMatch(t, rel, /this\.onCopy\(p\.id, p\.name\);/, '复制回写保留', problems);
      expectMatch(t, rel, /this\.onDelete\(p\.id\);/, '删除回写保留', problems);
      expectMatch(t, rel, /this\.readPreset\(p\.id\);/, '查看读取保留', problems);
    }
  }

  /* ── F. 文件搜索设置（DesktopFileSearchSettings.ets）───────────────────── */
  {
    const t = texts.fileSearch;
    const rel = FILES.fileSearch;
    if (t.length > 0) {
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(rule\.path\)[\s\S]{0,620}?\.constraintSize\(\{ minHeight: 28 \}\)[\s\S]{0,360}?this\.onChange\(setDesktopFileSearchRuleEnabled\(this\.rules, rule\.path, !rule\.enabled\)\);[\s\S]{0,80}?\}\)/,
        '规则路径切换 Button(TEXTUAL) ≥28 高并保留写回', problems);
      expectMatch(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.desktop_file_search_settings_gitignore'\)\)[\s\S]{0,520}?\.constraintSize\(\{ minHeight: 28 \}\)[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.desktop_file_search_settings_gitignore'\)\)(?:\.focusBox\(desktopFocusBox\(\)\))?(?:\.focusOnTouch\(false\))?\s*\.onClick\(\(\): void => \{ this\.onRespectGitignore\(!this\.respectGitignore\); \}\)/,
        '.gitignore 标签切换 Button(TEXTUAL) ≥28 高并保留写回', problems);
      expectCount(t, rel, /Checkbox\(\{ name: checkKey \}\)/g, 1, 'Checkbox 键盘流程保留', problems);
      expectMatch(t, rel, /\.accessibilityText\(label\)\.focusOnTouch\(false\)/, 'Checkbox 无障碍名称与 focusOnTouch 保留', problems);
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
    {
      name: '语言行 gap 回 12（WebUI `.row{gap:8px}`）',
      fileKey: 'language',
      mutate: (s) => s.replace('Row({ space: 8 })', 'Row({ space: 12 })'),
    },
    {
      name: '语言行内边距回 12（WebUI `padding:16px 0`）',
      fileKey: 'language',
      mutate: (s) => s.replace(".padding({ top: 16, bottom: 16 })", '.padding({ top: 12, bottom: 12 })'),
    },
    {
      name: '语言行底边回 system comp_divider（WebUI border-l2）',
      fileKey: 'language',
      mutate: (s) => s.replace("app.color.desktop_hairline_l2", 'sys.color.comp_divider'),
    },
    {
      name: '语言选择器圆角回 Radius.S(8)（WebUI radius-md=12）',
      fileKey: 'language',
      mutate: (s) => s.replace('.padding({ left: 14, right: 40 }).borderRadius(Radius.M)', '.padding({ left: 14, right: 40 }).borderRadius(Radius.S)'),
    },
    {
      name: '语言选择器高度回 32（WebUI 36）',
      fileKey: 'language',
      mutate: (s) => s.replace('.height(36).padding({ left: 14, right: 40 })', '.height(32).padding({ left: 14, right: 40 })'),
    },
    {
      name: '语言选择器底色丢 hover（WebUI interactive-bg-hover）',
      fileKey: 'language',
      mutate: (s) => s.replace("$r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill')",
        "$r('app.color.composer_selector_fill') : $r('app.color.composer_selector_fill')"),
    },
    {
      name: '语言选择器底色回透明（WebUI bg-module-platform）',
      fileKey: 'language',
      mutate: (s) => s.replaceAll('app.color.composer_selector_fill', 'app.color.workspace_canvas'),
    },
    {
      name: '语言选择器行高 22 丢失（WebUI 14/22）',
      fileKey: 'language',
      mutate: (s) => s.replace('.fontSize(Fs.SECONDARY).lineHeight(22)', '.fontSize(Fs.SECONDARY)'),
    },
    {
      name: '语言选择器 hover 回 Auto（丢自定义反馈）',
      fileKey: 'language',
      mutate: (s) => s.replace(/\.hoverEffect\(HoverEffect\.None\)\r?\n\s*\.onHover\(\(hovered: boolean\): void => \{ this\.hovered = hovered; \}\)/,
        '.hoverEffect(HoverEffect.Auto)'),
    },
    {
      name: 'chevron 颜色丢失（WebUI label-primary，R55-1 B-05）',
      fileKey: 'language',
      mutate: (s) => s.replace(/\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary'\)\)\r?\n/, ''),
    },
    {
      name: '语言重置动作退回裸 Text.onClick',
      fileKey: 'language',
      mutate: (s) => s.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{[\s\S]{0,900}?this\.onResetSetting\(this\.item\.key\);[\s\S]{0,40}?\}\)/,
        "Text($r('app.string.action_reset')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).onClick((): void => {\n              this.onResetSetting(this.item.key);\n            })"),
    },
    {
      name: '语言重置动作色回 sys.color.brand（WebUI `.reset` 是 label-secondary）',
      fileKey: 'language',
      mutate: (s) => s.replace(".fontColor(this.resetHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))",
        ".fontColor($r('sys.color.brand'))"),
    },
    {
      name: '预设「复制」退回裸 Text.onClick',
      fileKey: 'presets',
      mutate: (s) => s.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.desktop_settings_presets_copy'\)\)[\s\S]{0,760}?this\.onCopy\(p\.id, p\.name\);[\s\S]{0,40}?\}\)/,
        "Text($r('app.string.desktop_settings_presets_copy'))\n            .fontSize(Fs.CAPTION)\n            .fontColor($r('sys.color.font_tertiary'))\n            .onClick(() => {\n              this.onCopy(p.id, p.name);\n            })"),
    },
    {
      name: '预设「删除」危险色丢失',
      fileKey: 'presets',
      mutate: (s) => s.replace(/(Text\(this\.confirmingId === p\.id[\s\S]{0,240}?\.fontColor\(\$r\('app\.color\.)desktop_state_error_primary('\)\))/,
        '$1font_tertiary$2'),
    },
    {
      name: '预设「查看·收起」退回裸 Text.onClick',
      fileKey: 'presets',
      mutate: (s) => s.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(this\.viewedId === p\.id \? \$r\('app\.string\.desktop_settings_presets_collapse'\) :\s*\n\s*\$r\('app\.string\.desktop_settings_presets_view'\)\)[\s\S]{0,820}?\.onClick\(\(\): void => \{/,
        "Text(this.viewedId === p.id ? $r('app.string.desktop_settings_presets_collapse') :\n            $r('app.string.desktop_settings_presets_view'))\n            .fontSize(Fs.CAPTION)\n            .onClick(() => {"),
    },
    {
      name: '预设「取消」命中区回普通文字高',
      fileKey: 'presets',
      mutate: (s) => s.replace(/(Text\(\$r\('app\.string\.desktop_settings_presets_cancel'\)\)[\s\S]{0,260}?)\.height\(28\)/, '$1.height(20)'),
    },
    {
      name: '预设动作无障碍名称丢失',
      fileKey: 'presets',
      mutate: (s) => s.replace(".accessibilityText($r('app.string.desktop_settings_presets_copy'))\n", ''),
    },
    {
      name: '文件搜索规则路径退回裸 Text.onClick',
      fileKey: 'fileSearch',
      mutate: (s) => s.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(rule\.path\)[\s\S]{0,900}?this\.onChange\(setDesktopFileSearchRuleEnabled\(this\.rules, rule\.path, !rule\.enabled\)\);\s*\n\s*\}\)/,
        "Text(rule.path).fontSize(Fs.COMPACT).layoutWeight(1).padding({ top: 6, bottom: 6 }).wordBreak(WordBreak.BREAK_ALL)\n        .fontColor(rule.enabled ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))\n        .accessibilityLevel('no')\n        .onClick((): void => {\n          this.onChange(setDesktopFileSearchRuleEnabled(this.rules, rule.path, !rule.enabled));\n        })"),
    },
    {
      name: '.gitignore 标签退回裸 Text.onClick',
      fileKey: 'fileSearch',
      mutate: (s) => s.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.desktop_file_search_settings_gitignore'\)\)[\s\S]{0,700}?this\.onRespectGitignore\(!this\.respectGitignore\)/,
        "Text($r('app.string.desktop_file_search_settings_gitignore')).fontSize(Fs.COMPACT).layoutWeight(1)\n          .padding({ top: 6, bottom: 6, right: 6 }).accessibilityLevel('no')\n          .onClick((): void => { this.onRespectGitignore(!this.respectGitignore); })"),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-language-presets-a11y-'));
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

if (runSelfTest) {
  selfTest(root);
} else {
  console.log('# 语言选择器外观 + 裸 Text 动作键盘可达门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：语言选择器外观对齐 WebUI，卡脚/重置/文件搜索动作均为可聚焦按钮。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 CSS/TSX file:line 原值改回；本门禁只到静态口径，不等于真机像素/读屏验收。');
    process.exitCode = 1;
  }
}
