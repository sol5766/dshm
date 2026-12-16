#!/usr/bin/env node
/**
 * 门禁：设置子页（模型 / 预设 / DeepSeek 提供方 / 移除确认）残差 1:1 契约。
 *
 * 【为什么需要】`check-settings-pixel-scale.mjs` 只钉设置通用页 / 插件字段卡 / 提供方卡片的
 *   主刻度；本门禁钉本轮（2026-12-16 第 2 轮，任务 G）在这些子页里补上的残差，防止回退：
 *   - 语义错误色统一到 `desktop_state_error_primary`（WebUI `--dsw-alias-state-error-primary`），
 *     不再散落旧 `workspace_status_error` / `sys.color.alert`；
 *   - 提供方卡的编辑态 `.rowCardOpen`、DeepSeek `.setupCard` / `.rowCard` 的填充 / 圆角 / 描边 / 内距；
 *   - 模型条目 `.modelEntry` 的 6/6/6/12 内距、`.input` 32 高 / md 圆角 / l4 / layer1；
 *   - 折叠区 `.fold` / `.modelEmpty` / `.addModelButton`、预设卡 `.cardMain` 单层内距与头行结构、
 *     `.cardFoot` / `.group` / `.creatorButton`、移除弹窗 `.deleteConfirm` 危险描边与 hover。
 *
 * WebUI 真源：
 *   dsh-client-ui-settings-models/src/client/ModelsSection.module.css
 *   dsh-client-ui-settings-models/src/client/DeepSeekModelsEditor.tsx / FoldSection.tsx / ModelRow.tsx
 *   dsh-client-ui-agent-preset/src/client/AgentPresetSection.module.css
 *   dsh-client-ui-primitives/src/client/Checkbox.module.css
 *
 * 范围边界：只到静态源码口径，不等于真机像素验收；不涉及 `ImmersiveMaterialKit` / `dialogMaterial()`。
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 * 用法：
 *   node tools/check-settings-subpages.mjs
 *   node tools/check-settings-subpages.mjs --root <仓库根目录>
 *   node tools/check-settings-subpages.mjs --self-test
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
  settingsModels: 'entry/src/main/ets/view/SettingsModels.ets',
  settingsPresets: 'entry/src/main/ets/view/SettingsPresets.ets',
  deepSeekProvider: 'entry/src/main/ets/view/DesktopDeepSeekProvider.ets',
  deepSeekEditor: 'entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets',
  providerRemoval: 'entry/src/main/ets/view/DesktopModelProviderRemoval.ets',
  modelRow: 'entry/src/main/ets/view/PiAiModelSettingsRow.ets',
  modelReasoning: 'entry/src/main/ets/view/PiAiModelReasoning.ets',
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

function judge(root) {
  const { texts, problems } = loadSources(root);

  /* ── 0. 语义错误色：七份子页文件不再散落旧错误/系统告警红 ───────────────── */
  const stateErrorMin = {
    settingsModels: 3,
    settingsPresets: 7,
    deepSeekProvider: 5,
    deepSeekEditor: 1,
    providerRemoval: 3,
    modelRow: 2,
    modelReasoning: 1,
  };
  for (const [key, rel] of Object.entries(FILES)) {
    const text = texts[key];
    if (text.length === 0) continue;
    expectAbsent(text, rel, /workspace_status_error|sys\.color\.alert/,
      '旧错误/告警色（WebUI `.error` / `.cardBroken` / `.deleteConfirm` / `.credentialDotMissing` 用 state-error-primary）', problems);
    expectCount(text, rel, /app\.color\.desktop_state_error_primary/g, stateErrorMin[key],
      '错误语义色 `desktop_state_error_primary`', problems);
  }

  /* ── P. 预设页（SettingsPresets.ets）─────────────────────────────────────
   * WebUI AgentPresetSection.module.css：
   *   :1-7 `.section{gap:24}`；:9-27 `.title`/`.intro`；:178-192 `.cardMain{padding:14px 16px 12px;gap:12}`；
   *   :203-266 `.cardHead`/`.cardIdentity`/`.cardId`；:268-301 `.cardFoot{padding:6px 10px;gap:2;border-top:0.5 l2}`；
   *   :285-291 `.helpButton`；:25-51 `.group{gap:10}`；:390-417 `.creatorButton`；:53-100 `.card`/`.cardBroken`/`.brokenBadge`。
   */
  {
    const t = texts.settingsPresets;
    const rel = FILES.settingsPresets;
    if (t.length > 0) {
      expectMatch(t, rel, /Column\(\{ space: Sp\.XL \}\)/, '分区根节距 24（`.section{gap:24}`）', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_preset_section_intro'\)\)[\s\S]{0,180}?\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/,
        '分区引言 tertiary 墨色（`.intro`）', problems);
      expectMatch(t, rel,
        /p\.broken !== undefined \? \$r\('app\.color\.desktop_state_error_primary'\)/,
        'broken 卡描边 state-error-primary（`.cardBroken`）', problems);
      expectMatch(t, rel,
        /\.fontColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)[\s\S]{0,220}?\.backgroundColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
        'broken 徽标 state-error-primary 底 + bg-layer-3 字（`.brokenBadge`）', problems);
      expectMatch(t, rel, /\.padding\(\{ left: 16, right: 16, top: 14, bottom: 12 \}\)/,
        '卡片正文单层内距 14/16/12（`.cardMain`）', problems);
      expectMatch(t, rel, /\.constraintSize\(\{ maxWidth: '35%' \}\)/,
        '预设 id 最宽 35%（`.cardId`）', problems);
      expectMatch(t, rel,
        /\.borderWidth\(\{ top: DESKTOP_HAIRLINE_BORDER \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
        '卡脚上边线 0.5 border-l2（`.cardFoot`）', problems);
      expectMatch(t, rel, /Row\(\{ space: 2 \}\)/, '卡脚 gap 2（`.cardFoot`）', problems);
      expectMatch(t, rel, /Column\(\{ space: 10 \}\)/, '预设组节距 10（`.group`）', problems);
      expectMatch(t, rel, /style: BorderStyle\.Dashed, color: \$r\('app\.color\.desktop_hairline_l3'\)/,
        '新建卡 1px dashed border-l3（`.creatorButton`）', problems);
      expectMatch(t, rel,
        /\.fontSize\(Fs\.CAPTION\)[\s\S]{0,80}?\.padding\(\{ left: 6, right: 6, top: 5, bottom: 5 \}\)\.height\(28\)[\s\S]{0,120}?\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/,
        '卡脚帮助钮 12/18 tertiary、6/5 内距、高 28（`.helpButton`）', problems);
    }
  }

  /* ── M. 模型页提供方卡（SettingsModels.ets）──────────────────────────────
   * WebUI ModelsSection.module.css :53-70 `.rowCard` / `.rowCardOpen`。
   */
  {
    const t = texts.settingsModels;
    const rel = FILES.settingsModels;
    if (t.length > 0) {
      expectMatch(t, rel,
        /\.padding\(\{ left: 14, right: 14, top: 12, bottom: 12 \}\)\.borderRadius\(Radius\.XL\)[\s\S]{0,260}?app\.color\.desktop_surface_layer2/,
        '提供方卡静止态 12/14 内距 + XL 圆角 + layer2 底（`.rowCard`）', problems);
      expectMatch(t, rel,
        /\.padding\(\{ left: 16, right: 16, top: 14, bottom: 14 \}\)\.borderRadius\(Radius\.XL\)[\s\S]{0,180}?app\.color\.composer_selector_fill/,
        '提供方卡编辑态 14/16 内距 + XL 圆角 + module-platform 底（`.rowCardOpen`）', problems);
      expectMatch(t, rel,
        /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: Color\.Transparent \}\)/,
        '编辑态发丝清透明（`.rowCardOpen` border-color transparent）', problems);
    }
  }

  /* ── D. DeepSeek 提供方（DesktopDeepSeekProvider.ets）────────────────────
   * WebUI ModelsSection.module.css :506-516 `.setupCard`、:53-70 `.rowCard`/`.rowCardOpen`、
   *   :253-258 `.editor`、:300-305 `.field`、:563-571 `.fieldLabel`、:600-612 `.helpButton`、
   *   :614-637 `.input`、:1186 `.error`。
   */
  {
    const t = texts.deepSeekProvider;
    const rel = FILES.deepSeekProvider;
    if (t.length > 0) {
      expectMatch(t, rel,
        /\.borderRadius\(Radius\.XL\)\n\s+\.backgroundColor\(this\.automaticSetup \|\| this\.isOpen \? \$r\('app\.color\.composer_selector_fill'\) :/,
        'setupCard/rowCardOpen XL 圆角 + module-platform 底（`.setupCard` / `.rowCardOpen`）', problems);
      expectMatch(t, rel,
        /\.border\(\{ width: this\.automaticSetup \? 0 : DESKTOP_HAIRLINE_BORDER,/,
        'setupCard 无描边 / rowCard 0.5 l4 发丝', problems);
      expectMatch(t, rel,
        /\.padding\(\{ top: this\.automaticSetup \|\| this\.isOpen \? 14 : 12/,
        'card 内距 14/16（打开）与 12/14（静止）', problems);
      expectMatch(t, rel, /Column\(\{ space: 14 \}\)/, '编辑器 gap 14（`.editor`）', problems);
      expectMatch(t, rel,
        /\.width\(16\)\.height\(16\)\.padding\(0\)[\s\S]{0,160}?\.fontSize\(Fs\.MICRO\)/,
        '帮助钮 16×16 / 11 号（`.helpButton`）', problems);
      expectCount(texts.deepSeekProvider, rel, /Column\(\{ space: 6 \}\)/g, 2,
        '凭据/端点字段组 gap 6（`.field`）', problems);
      expectMatch(t, rel,
        /desktop_deepseek_key_label'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
        '字段标签 12/18（`.fieldLabel`）', problems);
      expectMatch(t, rel,
        /\.height\(32\)\.fontSize\(Fs\.SECONDARY\)\.borderRadius\(Radius\.M\)/,
        '输入框 32 高 / 14 号 / md 圆角（`.input`）', problems);
      expectMatch(t, rel,
        /\.height\(22\)\.padding\(\{ left: 4, right: 4, top: 2, bottom: 2 \}\)\.margin\(\{ left: -4 \}\)/,
        '折叠摘要 12/18/500、2/4 内距、radius-sm（`.customizedSummary`）', problems);
    }
  }

  /* ── E. DeepSeek 模型目录编辑（DesktopDeepSeekModelsEditor.ets）───────────
   * WebUI ModelsSection.module.css :537-594 FoldSection、:652-660 `.modelEmpty`、:1040-1063 `.addModelButton`。
   */
  {
    const t = texts.deepSeekEditor;
    const rel = FILES.deepSeekEditor;
    if (t.length > 0) {
      expectMatch(t, rel, /Column\(\{ space: Sp\.M \}\)/, '折叠区 gap 12（`.fold` / `.foldBody`）', problems);
      expectMatch(t, rel,
        /\.padding\(\{ top: 12 \}\)[\s\S]{0,140}?\.borderWidth\(\{ top: DESKTOP_HAIRLINE_BORDER \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
        '折叠区上 padding 12 + 0.5 border-l2（`.fold`）', problems);
      expectMatch(t, rel, /\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)/,
        '折叠标题 13/20（`.foldToggle` / `.foldTitle`）', problems);
      expectMatch(t, rel, /style: BorderStyle\.Dashed, color: \$r\('app\.color\.desktop_hairline_l3'\)/,
        '空列表 1px dashed border-l3（`.modelEmpty`）', problems);
      expectMatch(t, rel, /\.height\(32\)\.padding\(\{ left: 10, right: 10 \}\)\.margin\(\{ top: 4 \}\)/,
        '新增模型按钮 32 高 / 0 10 内距 / margin-top 4（`.addModelButton`）', problems);
      expectMatch(t, rel, /\.decoration\(\{ type: TextDecorationType\.Underline \}\)/,
        '恢复默认下划线文字动作（`.textAction`）', problems);
    }
  }

  /* ── R. 模型条目（PiAiModelSettingsRow.ets）──────────────────────────────
   * WebUI ModelsSection.module.css :614-645 `.input`、:678-687 `.modelEntry`、:890-922 `.iconButton`、
   *   :924-930 `.modelAdvanced`、:968-1000 `.modelField` / `.modelFieldLabel` / `.modelInputChoices`；
   *   Checkbox.module.css:1-9 gap 8、14/20。
   */
  {
    const t = texts.modelRow;
    const rel = FILES.modelRow;
    if (t.length > 0) {
      expectMatch(t, rel,
        /\.padding\(\{ left: 12, right: 6, top: 6, bottom: 6 \}\)\.borderRadius\(Radius\.L\)/,
        '模型条目 6/6/6/12 内距 + r16（`.modelEntry`）', problems);
      expectCount(t, rel, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/g, 3,
        '三处输入框 bg-layer-1 底（`.input`）', problems);
      expectCount(t, rel, /\.height\(32\)/g, 3,
        '三处输入框 32 高（`.input`）', problems);
      expectMatch(t, rel, /Column\(\{ space: 16 \}\)/, '高级区 row-gap 16（`.modelAdvanced`）', problems);
      expectMatch(t, rel, /\.padding\(\{ top: 16, bottom: 6 \}\)/, '高级区 padding 16 0 6（`.modelAdvanced`）', problems);
      expectMatch(t, rel, /Row\(\{ space: 16 \}\)[\s\S]{0,140}?InputChoice\('text'/,
        '输入模态选项 gap 16（`.modelInputChoices`）', problems);
      expectMatch(t, rel, /Row\(\{ space: 8 \}\)[\s\S]{0,100}?Checkbox/,
        'Checkbox 标签 gap 8（Checkbox.module.css）', problems);
      expectMatch(t, rel,
        /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: !this\.deepSeekMode && this\.invalidCapacity\(field\) \?/,
        '容量非法输入框 state-error-primary 描边（`[aria-invalid]`）', problems);
    }
  }

  /* ── Q. 推理档位（PiAiModelReasoning.ets）────────────────────────────────
   * WebUI ModelsSection.module.css :326-340 `.helpButton`、:1002-1038 `.modelReasoning*`、
   *   :1040-1063 `.addModelButton`、:1065-1078 `.input`。
   */
  {
    const t = texts.modelReasoning;
    const rel = FILES.modelReasoning;
    if (t.length > 0) {
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_model_reasoning_title'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
        '推理标题 12/18（`.modelFieldLabel`）', problems);
      expectMatch(t, rel, /\.width\(16\)\.height\(16\)/, '帮助钮 16×16（`.helpButton`）', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_model_reasoning_level'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
        '档位列标签 12/18（`.modelFieldLabel`）', problems);
      expectMatch(t, rel,
        /\.fontSize\(Fs\.COMPACT\)\.height\(32\)\.layoutWeight\(1\)\s*\n\s+\.fontFamily\('monospace'\)/,
        'wire 输入框 32 高 + 13 号等宽（`.modelReasoningValueInput`）', problems);
      expectMatch(t, rel, /\.height\(32\)\.padding\(\{ left: 10, right: 10 \}\)\.margin\(\{ top: 4 \}\)/,
        '新增档位按钮 32 高 / 0 10 内距 / margin-top 4（`.addModelButton`）', problems);
    }
  }

  /* ── X. 移除确认弹窗（DesktopModelProviderRemoval.ets）────────────────────
   * WebUI ModelsSection.module.css :147-162 `.deleteConfirm`、:1186 `.error`。
   */
  {
    const t = texts.providerRemoval;
    const rel = FILES.providerRemoval;
    if (t.length > 0) {
      expectMatch(t, rel, /\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(24\)/, '弹窗标题 16/24', problems);
      expectMatch(t, rel,
        /\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[\s\S]{0,160}?desktop_state_error_primary/,
        '错误说明 12/18 state-error-primary（`.error`）', problems);
      expectCount(t, rel, /\.height\(36\)\.borderRadius\(Radius\.M\)/g, 2,
        '取消/确认按钮 36 高 / md(12) 圆角', problems);
      expectMatch(t, rel, /\$r\('app\.color\.desktop_surface_hover_danger'\)/,
        '确认按钮 hover 危险底（interactive-bg-hover-danger）', problems);
      expectMatch(t, rel,
        /width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_state_error_primary'\)/,
        '确认按钮 0.5 state-error-primary 描边（`.deleteConfirm`）', problems);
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
    { name: '预设根节距回 12', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('Column({ space: Sp.XL })', 'Column({ space: Sp.M })') },
    { name: '预设引言墨色回 secondary', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/(desktop_preset_section_intro[\s\S]{0,160}?\.fontColor\(\$r\('sys\.color\.)font_tertiary/, '$1font_secondary') },
    { name: '预设 broken 描边回旧错误色', fileKey: 'settingsPresets',
      mutate: (s) => s.replace("p.broken !== undefined ? $r('app.color.desktop_state_error_primary')", "p.broken !== undefined ? $r('app.color.workspace_status_error')") },
    { name: 'broken 徽标字色回 ON_BRAND_TEXT', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(".fontColor($r('app.color.desktop_surface_layer3'))", '.fontColor(HarmonyColor.ON_BRAND_TEXT)') },
    { name: '预设正文内距回 Sp.M', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('.padding({ left: 16, right: 16, top: 14, bottom: 12 })', '.padding(Sp.M)') },
    { name: '预设 id 最宽回 50%', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(".constraintSize({ maxWidth: '35%' })", ".constraintSize({ maxWidth: '50%' })") },
    { name: '卡脚上边线回 workspace_border', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(".borderColor($r('app.color.desktop_hairline_l2'))", ".borderColor($r('app.color.workspace_border'))") },
    { name: '卡脚 gap 回 12', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('Row({ space: 2 })', 'Row({ space: 12 })') },
    { name: '预设组节距回 12', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('Column({ space: 10 })', 'Column({ space: Sp.M })') },
    { name: '新建卡虚线回 workspace_border', fileKey: 'settingsPresets',
      mutate: (s) => s.replace("style: BorderStyle.Dashed, color: $r('app.color.desktop_hairline_l3')", "style: BorderStyle.Dashed, color: $r('app.color.workspace_border')") },
    { name: '预设帮助钮内距回 8', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('.padding({ left: 6, right: 6, top: 5, bottom: 5 }).height(28)', '.padding({ left: 8, right: 8 }).height(28)') },
    { name: '提供方卡静止内距回 12 全边', fileKey: 'settingsModels',
      mutate: (s) => s.replace('.padding({ left: 14, right: 14, top: 12, bottom: 12 }).borderRadius(Radius.XL)', '.padding({ left: 12, right: 12, top: 12, bottom: 12 }).borderRadius(Radius.XL)') },
    { name: '提供方卡编辑态底回 layer2', fileKey: 'settingsModels',
      mutate: (s) => s.replace("$r('app.color.composer_selector_fill')", "$r('app.color.desktop_surface_layer2')") },
    { name: '提供方卡编辑态描边回 l4', fileKey: 'settingsModels',
      mutate: (s) => s.replace('.border({ width: DESKTOP_HAIRLINE_BORDER, color: Color.Transparent })', ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })") },
    { name: '提供方错误色回旧令牌', fileKey: 'settingsModels',
      mutate: (s) => s.replaceAll('desktop_state_error_primary', 'workspace_status_error') },
    { name: 'DeepSeek 卡圆角回 12', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('.borderRadius(Radius.XL)\n', '.borderRadius(Radius.M)\n') },
    { name: 'DeepSeek setupCard 描边不归零', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('this.automaticSetup ? 0 : DESKTOP_HAIRLINE_BORDER', 'DESKTOP_HAIRLINE_BORDER') },
    { name: 'DeepSeek card 内距回固定 12/14', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('this.automaticSetup || this.isOpen ? 14 : 12', '12').replace('this.automaticSetup || this.isOpen ? 16 : 14', '14') },
    { name: 'DeepSeek 编辑器 gap 回 8', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('Column({ space: 14 })', 'Column({ space: Sp.S })') },
    { name: 'DeepSeek 帮助钮回 24', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('.width(16).height(16).padding(0)', '.width(24).height(24).padding(0)') },
    { name: 'DeepSeek 字段组 gap 回 8', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replaceAll('Column({ space: 6 })', 'Column({ space: Sp.S })') },
    { name: 'DeepSeek 字段标签回 13 号', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace("desktop_deepseek_key_label')).fontSize(Fs.CAPTION)", "desktop_deepseek_key_label')).fontSize(Fs.COMPACT)") },
    { name: 'DeepSeek 输入框回 44 高', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('.height(32).fontSize(Fs.SECONDARY).borderRadius(Radius.M)', '.height(44).fontSize(Fs.SECONDARY).borderRadius(Radius.M)') },
    { name: 'DeepSeek 折叠摘要回默认按钮尺寸', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('.height(22).padding({ left: 4, right: 4, top: 2, bottom: 2 }).margin({ left: -4 })', '.height(32)') },
    { name: 'DeepSeek 错误色回旧令牌', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replaceAll('desktop_state_error_primary', 'workspace_status_error') },
    { name: '模型目录折叠 gap 回 4', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('Column({ space: Sp.M })', 'Column({ space: Sp.XS })') },
    { name: '模型目录折叠上边线回 workspace_border', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace("top: DESKTOP_HAIRLINE_BORDER }).borderColor($r('app.color.desktop_hairline_l2'))", "top: DESKTOP_HAIRLINE_BORDER }).borderColor($r('app.color.workspace_border'))") },
    { name: '模型目录标题回 14 号', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('.fontSize(Fs.COMPACT).lineHeight(20)', '.fontSize(Fs.SECONDARY).lineHeight(20)') },
    { name: '空列表描边回实线', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('style: BorderStyle.Dashed', 'style: BorderStyle.Solid') },
    { name: '新增模型按钮回 34 高', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('.height(32).padding({ left: 10, right: 10 }).margin({ top: 4 })', '.height(34).padding({ left: 10, right: 10 }).margin({ top: 4 })') },
    { name: '恢复默认下划线丢失', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('type: TextDecorationType.Underline', 'type: TextDecorationType.None') },
    { name: '模型条目内距回全 6', fileKey: 'modelRow',
      mutate: (s) => s.replace('.padding({ left: 12, right: 6, top: 6, bottom: 6 })', '.padding(6)') },
    { name: '模型输入底色回 layer3', fileKey: 'modelRow',
      mutate: (s) => s.replaceAll("app.color.desktop_surface_layer1", "app.color.desktop_surface_layer3") },
    { name: '模型输入高度回 44', fileKey: 'modelRow',
      mutate: (s) => s.replaceAll('.height(32)', '.height(44)') },
    { name: '模型高级区 gap 回 4', fileKey: 'modelRow',
      mutate: (s) => s.replace('Column({ space: 16 })', 'Column({ space: Sp.XS })') },
    { name: '模型高级区底部 padding 丢失', fileKey: 'modelRow',
      mutate: (s) => s.replace('.padding({ top: 16, bottom: 6 })', '.padding({ top: 16 })') },
    { name: '输入模态选项 gap 回 12', fileKey: 'modelRow',
      mutate: (s) => s.replace("Row({ space: 16 }) {\n            this.InputChoice('text'", "Row({ space: 12 }) {\n            this.InputChoice('text'") },
    { name: 'Checkbox 行 gap 回 4', fileKey: 'modelRow',
      mutate: (s) => s.replace('Row({ space: 8 })', 'Row({ space: 4 })') },
    { name: '容量非法描边丢失', fileKey: 'modelRow',
      mutate: (s) => s.replace('!this.deepSeekMode && this.invalidCapacity(field) ?\n          $r(\'app.color.desktop_state_error_primary\') :', 'false ?\n          $r(\'app.color.desktop_state_error_primary\') :') },
    { name: '推理标题回 13 号', fileKey: 'modelReasoning',
      mutate: (s) => s.replace("desktop_model_reasoning_title')).fontSize(Fs.CAPTION)", "desktop_model_reasoning_title')).fontSize(Fs.COMPACT)") },
    { name: '推理帮助钮回 22', fileKey: 'modelReasoning',
      mutate: (s) => s.replace('.width(16).height(16)', '.width(22).height(22)') },
    { name: '推理档位标签回默认墨色', fileKey: 'modelReasoning',
      mutate: (s) => s.replace("desktop_model_reasoning_level')).fontSize(Fs.CAPTION).lineHeight(18)", "desktop_model_reasoning_level')).fontSize(Fs.CAPTION)") },
    { name: 'wire 输入框等宽丢失', fileKey: 'modelReasoning',
      mutate: (s) => s.replace(".fontFamily('monospace')", ".fontFamily('sans-serif')") },
    { name: '新增档位按钮回 34 高', fileKey: 'modelReasoning',
      mutate: (s) => s.replace('.height(32).padding({ left: 10, right: 10 }).margin({ top: 4 })', '.height(34).padding({ left: 10, right: 10 }).margin({ top: 4 })') },
    { name: '移除弹窗标题行高丢失', fileKey: 'providerRemoval',
      mutate: (s) => s.replace('.fontSize(Fs.TITLE_S).lineHeight(24)', '.fontSize(Fs.TITLE_S)') },
    { name: '移除错误色回旧令牌', fileKey: 'providerRemoval',
      mutate: (s) => s.replaceAll('desktop_state_error_primary', 'workspace_status_error') },
    { name: '移除按钮圆角回 8', fileKey: 'providerRemoval',
      mutate: (s) => s.replaceAll('.height(36).borderRadius(Radius.M)', '.height(36).borderRadius(Radius.S)') },
    { name: '移除确认 hover 危险底回透明', fileKey: 'providerRemoval',
      mutate: (s) => s.replace("$r('app.color.desktop_surface_hover_danger')", 'Color.Transparent') },
    { name: '移除确认描边回 1px', fileKey: 'providerRemoval',
      mutate: (s) => s.replace("width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_state_error_primary')", "width: 1, color: $r('app.color.desktop_state_error_primary')") },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-settings-subpages-'));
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
  console.log('# 设置子页（模型 / 预设 / 提供方 / 移除确认）残差 1:1 门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：子页语义错误色、编辑态卡面、模型输入与预设卡结构均与 WebUI 真源同档。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 CSS file:line 原值改回；本门禁只到静态口径，不等于真机像素验收。');
    process.exitCode = 1;
  }
}