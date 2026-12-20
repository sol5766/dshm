#!/usr/bin/env node
/**
 * 门禁：设置子页（模型 / 预设 / DeepSeek 提供方 / 移除确认）残差 1:1 契约。
 *
 * 【为什么需要】`check-settings-pixel-scale.mjs` 只钉设置通用页 / 插件字段卡 / 提供方卡片的
 *   主刻度；本门禁钉在设置子页（模型 / 预设 / 提供方 / 移除确认 / 共享密钥输入）里补上的残差，
 *   防止回退（2026-12-16 第 2 轮 G + 第 3 轮任务 6）：
 *   - 语义错误色统一到 `desktop_state_error_primary`（WebUI `--dsw-alias-state-error-primary`），
 *     不再散落旧 `workspace_status_error` / `sys.color.alert`；
 *   - 提供方卡的编辑态 `.rowCardOpen`、DeepSeek `.setupCard` / `.rowCard` 的填充 / 圆角 / 描边 / 内距；
 *   - 共享密钥输入 `DesktopProviderSecret` 的 `.input` 外壳（32 高 / md 圆角 / l4 / layer1 / 焦点
 *     business / 错误 error / disabled 0.6）、`.keyToggle` 32×30 内嵌与 focus-ring，以及调用方契约；
 *   - DeepSeek 提供方按 WebUI 顺序「凭据 → 模型折叠区 → 高级设置折叠区」，高级区用 `.foldToggle`
 *     （13/20/500 primary、chevron 在后、radius-sm、hover）而非 `.customizedSummary`；
 *   - 模型条目 `.modelEntry` 的 6/6/6/12 内距、`.input` 32 高 / md 圆角 / l4 / layer1 / 焦点 business；
 *   - 折叠区 `.fold` / `.foldHead` / `.foldToggle` / `.modelEmpty` / `.addModelButton`、预设卡
 *     `.cardMain` 单层内距与头行结构、`.cardFoot` / `.group` / `.creatorButton`、移除弹窗
 *     `.deleteConfirm` 危险描边与 hover。
 *
 * WebUI 真源：
 *   dsh-client-ui-settings-models/src/client/ModelsSection.module.css
 *   dsh-client-ui-settings-models/src/client/ProviderEditor.tsx / DeepSeekModelsEditor.tsx / FoldSection.tsx / ModelRow.tsx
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
  providerSecret: 'entry/src/main/ets/view/DesktopProviderSecret.ets',
  providerRowHead: 'entry/src/main/ets/view/DesktopModelProviderRowHead.ets',
  providerSheet: 'entry/src/main/ets/view/PiAiProviderSheet.ets',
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
    deepSeekProvider: 4,
    deepSeekEditor: 1,
    providerSecret: 1,
    providerRowHead: 2,
    providerRemoval: 3,
    modelRow: 2,
    modelReasoning: 1,
  };
  for (const [key, rel] of Object.entries(FILES)) {
    // PiAiProviderSheet 不在旧错误色清理范围（其 fieldError/notice 颜色不在本任务清单），
    // 仅参与下方 S 段的 fieldHeight 清理与调用绑定断言。
    if (key === 'providerSheet') continue;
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
   *   :285-291 `.helpButton`（CSS 12/18、6/5、min-height 28、r-sm；Button 默认 md 36/r-md 覆盖）:25-51 `.group{gap:10}`；:390-417 `.creatorButton`；:53-100 `.card`/`.cardBroken`/`.brokenBadge`。
   */
  {
    const t = texts.settingsPresets;
    const rel = FILES.settingsPresets;
    if (t.length > 0) {
      expectMatch(t, rel, /Column\(\{ space: Sp\.XL \}\)/, '分区根节距 24（`.section{gap:24}`）', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_preset_section_intro'\)\)[\s\S]{0,180}?\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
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
        /private GuideAction\(row: AgentPresetRow, usage: boolean\)[\s\S]{0,1200}?Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{[\s\S]{0,200}?Text\(usage \? \$r\('app\.string\.desktop_preset_guide_usage'\) : \$r\('app\.string\.desktop_preset_guide_explanation'\)\)[\s\S]{0,120}?\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[\s\S]{0,700}?\.padding\(\{ left: 6, right: 6, top: 5, bottom: 5 \}\)\.height\(36\)\.borderRadius\(Radius\.M\)/,
        '卡脚帮助钮 GuideAction 内嵌 Text 12/18、按钮 6/5 内距、高 36、radius-md（ButtonAttribute 不支持 lineHeight；Button 默认 md 36/r12 覆盖 `.helpButton` 的 min-height 28/r-sm）', problems);
      expectMatch(t, rel,
        /\.fontColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \|\|[\s\S]{0,160}?\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/,
        '卡脚帮助钮 hover/focus 墨色 tertiary→primary（`.helpButton:hover` / `:focus-visible`）', problems);
      expectMatch(t, rel,
        /\.backgroundColor\(this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \?[\s\S]{0,120}?\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
        '卡脚帮助钮 hover 底 interactive-bg-hover（ghost `.ghost:hover`）', problems);
      expectMatch(t, rel,
        /\.hoverEffect\(HoverEffect\.None\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*const key = this\.guideActionId\(row\.id, usage\);[\s\S]{0,420}?\.onFocus\(\(\): void => \{ this\.helpFocusKey = this\.guideActionId\(row\.id, usage\); \}\)[\s\S]{0,220}?\.onClick\(\(\): void => \{ this\.viewPresetGuide\(row, usage\); \}\)/,
        '卡脚帮助钮显式 HoverEffect.None 且保留帮助点击', problems);
      // 第 5 轮任务 18：默认 / 内置 / 自定义标签从裸 Text 换成 WebUI Tag 药丸。
      expectMatch(t, rel,
        /Text\(this\.desktopViewer \? \$r\('app\.string\.desktop_preset_default_in_use'\) :[\s\S]{0,80}?desktop_settings_presets_default_badge'\)\)[\s\S]{0,320}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\)/,
        '默认标签 Tag solid 药丸（底 label-primary、字 bg-layer-3、11/17/500、1/8、r999）', problems);
      expectMatch(t, rel,
        /desktop_preset_group_built_in'\)[\s\S]{0,600}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        '内置/自定义标签 Tag outline 药丸（0.5 border-l4 + label-tertiary）', problems);
      expectAbsent(t, rel, /desktop_settings_presets_default_badge'\)\)\s*\n\s*\.fontSize\(Fs\.CAPTION\)/,
        '旧裸 Text 默认标签（sys.color.brand）', problems);
      expectMatch(t, rel, /if \(p\.isDefault\) \{/, 'isDefault 语义保留', problems);
      expectMatch(t, rel, /if \(!this\.desktopViewer \|\| !p\.isDefault\) \{/, '旧列表双标签分支条件保留', problems);
      expectMatch(t, rel,
        /this\.browseHoverId === p\.id \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/,
        '查看（浏览）钮 hover 底 interactive-bg-hover（`.iconButton:hover`）', problems);
      expectMatch(t, rel,
        /\.colorFilter\(this\.browseHoverId === p\.id \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/,
        '查看（浏览）钮 hover 墨色 tertiary→primary（`.iconButton:hover`）', problems);
      expectAbsent(t, rel, /HoverEffect\.Auto/, '预设页残留系统 HoverEffect.Auto 叠层', problems);
      expectMatch(t, rel, /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/,
        '预设页应导入共享 desktopFocusBox（DesktopFocus）', problems);
      if ((t.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length < 8 ||
        (t.match(/\.focusOnTouch\(false\)/g) ?? []).length < 8) {
        problems.push(`✗ ${rel}：预设页按钮键盘焦点环不足（focusBox/focusOnTouch 需各 ≥8；focus.css:2-13）`);
      }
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
   * WebUI ProviderEditor.tsx:568-597（顺序：凭据 → 模型折叠 → 高级设置折叠）、
   *   ModelsSection.module.css:53-70 `.rowCard`/`.rowCardOpen`、:262-271 `.editor`、:310-314 `.field`、
   *   :316-324 `.fieldLabel`、:326-340 `.helpButton`、:537-579 `.fold`/`.foldHead`/`.foldToggle`、
   *   :1065-1103 `.input`、:1181-1186 `.error`。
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
        /\.width\(16\)\.height\(16\)\.padding\(0\)[\s\S]{0,200}?\.fontSize\(Fs\.MICRO\)/,
        '帮助钮 16×16 / 11 号（`.helpButton`）', problems);
      expectCount(texts.deepSeekProvider, rel, /Column\(\{ space: 6 \}\)/g, 2,
        '凭据/端点字段组 gap 6（`.field`）', problems);
      expectMatch(t, rel,
        /desktop_deepseek_key_label'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
        '字段标签 12/18（`.fieldLabel`）', problems);
      expectMatch(t, rel,
        /\.height\(32\)\.fontSize\(Fs\.SECONDARY\)\.borderRadius\(Radius\.M\)/,
        '输入框 32 高 / 14 号 / md 圆角（`.input`）', problems);
      const modelsAt = t.indexOf('DesktopDeepSeekModelsEditor({');
      const advancedAt = t.indexOf("desktopDeepSeekProviderAdvanced'");
      if (modelsAt < 0 || advancedAt < 0 || modelsAt > advancedAt) {
        problems.push(`✗ ${rel}：缺 模型折叠区在高级设置折叠区之前（ProviderEditor.tsx:568-597）`);
      }
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_deepseek_advanced'\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)[\s\S]{0,900}?\.padding\(\{ left: 4, right: 2, top: 2, bottom: 2 \}\)\.margin\(\{ left: -4 \}\)/,
        '高级设置折叠按钮 13/20/500 primary、2/4 内距、margin-left -4（`.foldToggle`）', problems);
      expectMatch(t, rel,
        /desktop_deepseek_advanced'\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)[\s\S]{0,260}?fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
        '高级设置折叠标题 label-primary（`.foldToggle`）', problems);
      expectMatch(t, rel,
        /\.borderRadius\(Radius\.S\)\s*\n\s+\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s+\.backgroundColor\(this\.advancedHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
        '高级设置折叠按钮 radius-sm + hover interactive-bg-hover（`.foldToggle`）', problems);
      expectMatch(t, rel,
        /\.padding\(\{ top: 12 \}\)\s*\n\s+\.borderWidth\(\{ top: DESKTOP_HAIRLINE_BORDER \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
        '高级设置 `.fold` 上 padding 12 + 0.5 border-l2', problems);
      expectMatch(t, rel,
        /this\.endpointFocused \?\s*\n\s+\$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\)/,
        '端点输入框聚焦描边 state-business-primary（`.input:focus`）', problems);
      expectMatch(t, rel,
        /DesktopProviderSecret\(\{[\s\S]{0,260}?invalid: this\.keyProblem\(\) !== ''[\s\S]{0,260}?onEdit:/,
        '共享密钥输入传入 invalid 并保留 onEdit 写回', problems);
    }
  }

  /* ── S. 共享密钥输入外壳（DesktopProviderSecret.ets）─────────────────────
   * WebUI ApiKeyInput（ApiKeyInput.tsx:44-119）+ ModelsSection.module.css:
   *   :1065-1103 `.input`（32 高 / 0 10 内距 / 0.5 l4 / radius-md / layer1 / 14-22 / label-primary /
   *   placeholder tertiary / focus business / invalid error / disabled 0.6）；
   *   :1105-1165 `.keyInput` / `.keyInputFilled`（右 40）/ `.keyToggle`（inset 1px、32 宽、radius-md、
   *   focus-visible 2px focus-ring 内描边）。
   * 调用方：DesktopDeepSeekProvider（密文回写 + invalid）与 PiAiProviderSheet（只读核对，未改）。
   */
  {
    const t = texts.providerSecret;
    const rel = FILES.providerSecret;
    if (t.length > 0) {
      expectAbsent(t, rel, /fieldHeight/, '已清理的 fieldHeight 兼容 prop（壳高固定 32）', problems);
      expectMatch(t, rel, /@Prop fieldFontSize: number = 14;/, '密钥字号默认 14（`.input`）', problems);
      expectMatch(t, rel,
        /\.key\(this\.fieldKey\)\.width\('100%'\)\.height\(32\)\.fontSize\(this\.fieldFontSize\)/,
        '密钥输入固定 32 高 / 14 号（`.input`）', problems);
      expectAbsent(t, rel, /\.height\(this\.fieldHeight\)/, '用 fieldHeight 改变壳高（WebUI 固定 32）', problems);
      expectMatch(t, rel,
        /\.borderRadius\(Radius\.M\)\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/,
        '输入端 md(12) 圆角 + bg-layer-1 底（`.input`）', problems);
      expectMatch(t, rel,
        /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: this\.invalid \?\s*\n\s+\$r\('app\.color\.desktop_state_error_primary'\) : this\.focused \?\s*\n\s+\$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        '输入框 0.5 发丝：invalid error / focus business / 默认 l4（`.input`）', problems);
      expectMatch(t, rel, /\.padding\(\{ left: 10, right: this\.canReveal\(\) \? 40 : 10 \}\)/,
        '输入框内距 0 10，有眼睛钮时右 40（`.input` / `.keyInputFilled`）', problems);
      expectMatch(t, rel,
        /\.fontColor\(\$r\('sys\.color\.font_primary'\)\)[\s\S]{0,900}?\.placeholderColor\(\$r\('sys\.color\.font_tertiary'\)\)[\s\S]{0,140}?\.opacity\(this\.editable \? 1 : 0\.6\)/,
        '字色 label-primary / 占位 tertiary / disabled opacity 0.6（`.input`）', problems);
      expectMatch(t, rel,
        /\.onFocus\(\(\): void => \{ this\.focused = true; \}\)\s*\n\s+\.onBlur\(\(\): void => \{ this\.focused = false; \}\)/,
        '输入框焦点态追踪（`.input:focus`）', problems);
      expectMatch(t, rel, /\.type\(InputType\.Password\)\.showPasswordIcon\(false\)\.showPassword\(this\.canReveal\(\) && this\.revealed\)/,
        '密码态与明文切换保留', problems);
      expectMatch(t, rel, /\.enableAutoFill\(false\)\.copyOption\(this\.draft\.length > 0 \? CopyOptions\.LocalDevice : CopyOptions\.None\)/,
        '禁自动填充 / 复制策略保留', problems);
      expectMatch(t, rel, /\.onChange\(\(value: string\): void => \{ this\.edit\(value\); \}\)/,
        '双向回写经 edit（保留 revealed 复位）', problems);
      expectMatch(t, rel, /\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.onKey\(event\)\)/,
        '按键透传 onKey 保留', problems);
      expectMatch(t, rel, /\.accessibilityText\(this\.getUIContext\(\)\.getHostContext\(\)\?\.resourceManager\.getStringSync\(this\.accessibleLabel\.id\) \?\? ''\)/,
        '无障碍标签保留', problems);
      expectMatch(t, rel,
        /\.width\(32\)\.height\(30\)\.padding\(0\)\.margin\(\{ right: 1 \}\)\.borderRadius\(Radius\.M\)/,
        '眼睛钮 32×30、inset 右 1、radius-md(12)（`.keyToggle`）', problems);
      expectMatch(t, rel,
        /const SECRET_FOCUS_RING_WIDTH: number = 2;[\s\S]{0,6000}?\.border\(\{ width: this\.toggleFocused \? SECRET_FOCUS_RING_WIDTH : 0,\s*\n\s+color: \$r\('app\.color\.desktop_surface_focus_ring'\) \}\)/,
        '眼睛钮 focus-visible 2px focus-ring 内描边（`.keyToggle`）', problems);
      expectMatch(t, rel,
        /\.accessibilityText\(this\.revealed \? \$r\('app\.string\.desktop_deepseek_setup_key_hide'\) :\s*\n\s+\$r\('app\.string\.desktop_deepseek_setup_key_reveal'\)\)\.accessibilitySelected\(this\.revealed\)/,
        '眼睛钮无障碍文案与展开状态保留', problems);
      expectMatch(t, rel, /\.onClick\(\(\): void => \{ this\.toggleReveal\(\); \}\)/, '眼睛钮切换调用保留', problems);
      expectMatch(t, rel, /\}\.width\('100%'\)\.height\(32\)/, '共享控件外壳固定 32 高', problems);
      const callerRel = 'entry/src/main/ets/view/PiAiProviderSheet.ets';
      const callerAbs = join(root, callerRel);
      if (existsSync(callerAbs)) {
        const caller = readFileSync(callerAbs, 'utf8');
        expectCount(caller, callerRel, /DesktopProviderSecret\(\{/g, 2,
          'PiAiProviderSheet 两个密钥输入调用点保留', problems);
        expectAbsent(caller, callerRel, /fieldHeight/,
          'PiAiProviderSheet 对已移除 fieldHeight 的过时传参', problems);
        expectMatch(caller, callerRel,
          /DesktopProviderSecret\(\{ draft: this\.keyDraft,[\s\S]{0,700}?fieldKey: 'desktopPiAiProviderKey',[\s\S]{0,700}?onEdit:/,
          'PiAiProviderSheet 调用保留 draft/fieldKey/onEdit 绑定', problems);
        expectCount(caller, callerRel, /fieldKey: 'desktopPiAiProviderKey',\s+fieldFontSize: Fs\.SECONDARY,/g, 2,
          'PiAiProviderSheet 两处调用保留 14 号密钥输入', problems);
        expectMatch(caller, callerRel,
          /if \(this\.canTypeExistingKey\(\) && value !== this\.keyDraft\) \{ this\.onKeyChange\(value\); \}/,
          'PiAiProviderSheet 既有密钥草稿写回保留', problems);
        expectMatch(caller, callerRel,
          /onKey: \(event: KeyEvent\): boolean => \{[\s\S]{0,400}?this\.clearExistingKey\(\)\)/,
          'PiAiProviderSheet 既有密钥删除清除按键透传保留', problems);
        expectMatch(caller, callerRel,
          /accessibleLabel: \$r\('app\.string\.desktop_model_provider_editor_key'\), editable: this\.canTypeExistingKey\(\),/,
          'PiAiProviderSheet 既有密钥无障碍标签与可编辑态保留', problems);
        expectMatch(caller, callerRel,
          /editable: !this\.locked && !this\.busy, onEdit: \(value: string\): void => \{ this\.onKeyChange\(value\); \}/,
          'PiAiProviderSheet 新密钥写回与可编辑态保留', problems);
      }
    }
  }

  /* ── H. 提供方行头（DesktopModelProviderRowHead.ets）─────────────────────
   * WebUI ModelsSection.tsx:524-569 / ModelsSection.module.css:108-135 `.credentialDot*`、
   *   `.credentialMissing`（state-error-primary / state-success-primary）、:204-219 `.dangerButton`、
   *   :228-235 `.rowActions .dangerButton`（12 号字、state-error-primary）、:94-106 `.rowTag`。
   */
  {
    const t = texts.providerRowHead;
    const rel = FILES.providerRowHead;
    if (t.length > 0) {
      expectAbsent(t, rel, /sys\.color\.alert|workspace_status_error/,
        '行头旧错误/告警色（WebUI `.credentialDotMissing` / `.dangerButton` 用 state-error-primary）', problems);
      expectMatch(t, rel,
        /\.fill\(this\.credential === DesktopModelProviderBadge\.MISSING \?\s*\n\s+\$r\('app\.color\.desktop_state_error_primary'\) : \$r\('app\.color\.desktop_state_success_primary'\)\)/,
        '缺失凭证圆点 state-error-primary / 已配置 success-primary（`.credentialDotMissing` / `.credentialDotConfigured`）', problems);
      expectMatch(t, rel,
        /\.fontSize\(Fs\.CAPTION\)\s*\n\s+\/\/ WebUI `\.rowActions \.dangerButton`[\s\S]{0,200}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
        '移除按钮 state-error-primary 墨色（`.rowActions .dangerButton`）', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_model_provider_row_signed_in'\)\)\s*\n\s+\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)\.fontColor\(\$r\('app\.color\.desktop_state_success_primary'\)\)/,
        '登录态文案 13/20 success-primary 保留（`.accountStatus`）', problems);
      expectMatch(t, rel,
        /export function desktopModelProviderBadge\(accountSignedIn: boolean, credentialRef: string,\s*\n\s+credentialConfigured: boolean \| undefined\): DesktopModelProviderBadge \{\s*\n\s+if \(accountSignedIn\) \{ return DesktopModelProviderBadge\.SIGNED_IN; \}\s*\n\s+if \(credentialConfigured === true\) \{ return DesktopModelProviderBadge\.CONFIGURED; \}\s*\n\s+if \(credentialRef && credentialConfigured === false\) \{ return DesktopModelProviderBadge\.MISSING; \}/,
        '徽标派生语义保留（SIGNED_IN / CONFIGURED / MISSING / NONE）', problems);
      expectMatch(t, rel,
        /\.accessibilityRole\(AccessibilityRoleType\.IMAGE\)\s*\n\s+\.accessibilityText\(this\.credential === DesktopModelProviderBadge\.MISSING \?\s*\n\s+\$r\('app\.string\.desktop_model_provider_row_credential_missing'\) :\s*\n\s+\$r\('app\.string\.desktop_model_provider_row_credential_configured'\)\)/,
        '凭证圆点无障碍角色与文案保留', problems);
      expectMatch(t, rel,
        /\.accessibilitySelected\(this\.editing\)\.onClick\(this\.onEdit\)/,
        '编辑按钮选中态与回调保留', problems);
      expectMatch(t, rel,
        /\.accessibilityText\(\$r\('app\.string\.desktop_model_provider_row_remove_named', this\.providerName\(\)\)\)\s*\n\s+\.enabled\(this\.writable\)\.onClick\(\(\): void => \{ if \(this\.writable\) \{ this\.onRemove\(\); \} \}\)/,
        '移除按钮无障碍文案与 writable 门控保留', problems);
    }
  }

  /* ── E. DeepSeek 模型目录编辑（DesktopDeepSeekModelsEditor.ets）───────────
   * WebUI FoldSection（FoldSection.tsx:20-44；ModelsSection.module.css:537-602 `.fold`/`.foldHead`/
   *   `.foldToggle`/`.foldMeta`/`.textAction`/`.foldBody`）、DeepSeekModelsEditor.tsx:285-331
   *   （models 折叠可收展，`overridden` 才显示 folded meta + reset）、:652-660 `.modelEmpty`、
   *   :1040-1063 `.addModelButton`。
   */
  {
    const t = texts.deepSeekEditor;
    const rel = FILES.deepSeekEditor;
    if (t.length > 0) {
      expectCount(texts.deepSeekEditor, rel, /Column\(\{ space: Sp\.M \}\)/g, 2,
        '折叠区与 foldBody gap 12（`.fold` / `.foldBody`）', problems);
      expectMatch(t, rel,
        /\.padding\(\{ top: 12 \}\)[\s\S]{0,140}?\.borderWidth\(\{ top: DESKTOP_HAIRLINE_BORDER \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
        '折叠区上 padding 12 + 0.5 border-l2（`.fold`）', problems);
      expectMatch(t, rel, /\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)/,
        '折叠标题 13/20（`.foldToggle` / `.foldTitle`）', problems);
      expectMatch(t, rel,
        /desktop_deepseek_catalog_title'\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)[\s\S]{0,400}?Image\(this\.listOpen \? \$r\('app\.media\.dsh_queue_chevron_down_outline'\) :/,
        '折叠标题后紧跟展开/收起 chevron（`.foldToggle`）', problems);
      expectMatch(t, rel,
        /\.padding\(\{ left: 4, right: 2, top: 2, bottom: 2 \}\)\.margin\(\{ left: -4 \}\)\s*\n\s+\.borderRadius\(Radius\.S\)/,
        '折叠标题按钮 2/4 内距、margin-left -4、radius-sm（`.foldToggle`）', problems);
      expectMatch(t, rel,
        /this\.headHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/,
        '折叠标题 hover interactive-bg-hover（`.foldToggle:hover`）', problems);
      expectMatch(t, rel, /@State private listOpen: boolean = true;/, '模型折叠默认展开（useModelRows listOpen=true）', problems);
      expectMatch(t, rel, /\.visibility\(this\.listOpen \? Visibility\.Visible : Visibility\.None\)/,
        '模型列表随折叠显隐（`.foldBody[hidden]`）', problems);
      expectMatch(t, rel, /\.onClick\(\(\): void => \{ this\.listOpen = !this\.listOpen; \}\)/,
        '模型折叠头点击切换展开（FoldSection onToggle）', problems);
      expectMatch(t, rel, /if \(this\.overridden\) \{\s*\n\s+Text\(\$r\('app\.string\.desktop_model_catalog_customized'\)\)/,
        '仅 overridden 时显示 Customized meta（DeepSeekModelsEditor.tsx:289-298）', problems);
      expectAbsent(t, rel, /desktop_model_catalog_inherited/,
        '未覆盖时的 inherited meta（WebUI status undefined）', problems);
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
      expectCount(t, rel, /app\.color\.desktop_state_business_primary/g, 3,
        '三处输入框聚焦描边 state-business-primary（`.input:focus`）', problems);
      expectMatch(t, rel, /@State private focusedField: string = '';/, '输入框焦点态字段', problems);
      expectMatch(t, rel, /\.onFocus\(\(\): void => \{ this\.focusedField = this\.fieldKey\('Id', 'ProviderModel'\); \}\)/,
        'id 输入框焦点追踪', problems);
      expectMatch(t, rel, /\.onFocus\(\(\): void => \{ this\.focusedField = this\.fieldKey\('Name', 'ModelName'\); \}\)/,
        'name 输入框焦点追踪', problems);
      expectMatch(t, rel,
        /this\.focusedField === this\.fieldKey\('Capacity-' \+ field, 'ModelCapacity-' \+ field\) \?\s*\n\s+\$r\('app\.color\.desktop_state_business_primary'\)/,
        '容量输入框聚焦态（invalid 优先）', problems);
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
      expectMatch(t, rel,
        /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: this\.focusedWireKey === this\.keyFor\('wire', index\) \?\s*\n\s+\$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        'wire 输入框聚焦描边 state-business-primary（`.input:focus`）', problems);
      expectMatch(t, rel,
        /\.onFocus\(\(\): void => \{ this\.focusedWireKey = this\.keyFor\('wire', index\); \}\)/,
        'wire 输入框焦点追踪', problems);
      expectMatch(t, rel,
        /this\.helpHovered \|\| this\.helpFocused \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)/,
        '帮助钮 hover/focus 墨色 label-primary（`.helpButton:hover` / `:focus-visible`）', problems);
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
      mutate: (s) => s.replace(/(desktop_preset_section_intro[\s\S]{0,160}?\.fontColor\(\$r\('app\.color\.desktop_surface_label_)tertiary/, '$1secondary') },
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
      mutate: (s) => s.replace('.padding({ left: 6, right: 6, top: 5, bottom: 5 }).height(36)', '.padding({ left: 8, right: 8 }).height(36)') },
    { name: '预设帮助钮行高丢失', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('.fontSize(Fs.CAPTION).lineHeight(18)', '.fontSize(Fs.CAPTION)') },
    { name: '预设默认 Tag 药丸圆角回 8', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/(\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)\s*\n\s*\.borderRadius\(Radius\.)PILL(\)\s*\n\s*\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\))/, '$1S$2') },
    { name: '预设默认 Tag 字色回 label-primary', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/\.fontColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)\s*\n(\s+\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)\s*\n\s+\.borderRadius\(Radius\.PILL\)\s*\n\s+\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\))/, ".fontColor($r('sys.color.font_primary'))\n$1") },
    { name: '预设 outline Tag 描边回 workspace_border', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/, ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.workspace_border') })") },
    { name: '预设 outline Tag 字号回 12', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/(desktop_settings_presets_custom_badge'\)\)\)\s*\n\s+\.fontSize\(Fs\.)MICRO(\))/, '$1CAPTION$2') },
    { name: '预设帮助钮 hover 底丢失', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/this\.helpHoverKey === this\.guideActionId\(row\.id, usage\) \?\s*\n\s+\$r\('app\.color\.desktop_surface_hover'\)/, "false ?\n        $r('app.color.desktop_surface_hover')") },
    { name: '预设帮助钮残留 HoverEffect.Auto', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/(\.hoverEffect\(HoverEffect\.)None(\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*const key = this\.guideActionId)/, '$1Auto$2') },
    { name: '预设查看钮 hover 底丢失', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/this\.browseHoverId === p\.id \? \$r\('app\.color\.desktop_surface_hover'\)/, "false ? $r('app.color.desktop_surface_hover')") },
    { name: '预设查看钮 hover 墨色丢失', fileKey: 'settingsPresets',
      mutate: (s) => s.replace(/\.colorFilter\(this\.browseHoverId === p\.id \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_tertiary'\)\)/, ".colorFilter($r('sys.color.font_tertiary'))") },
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
    { name: 'DeepSeek 高级区折叠按钮回旧摘要尺寸', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('.padding({ left: 4, right: 2, top: 2, bottom: 2 }).margin({ left: -4 })', '.padding({ left: 4, right: 4, top: 2, bottom: 2 }).margin({ left: -4 })') },
    { name: 'DeepSeek 高级区折叠顺序/按钮 key 丢失', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace("'desktopDeepSeekProviderAdvanced'", "'legacyAdvanced'") },
    { name: 'DeepSeek 高级区折叠 hover 丢失', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('this.advancedHovered ?', 'false ?') },
    { name: 'DeepSeek 端点输入框焦点描边丢失', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replace('this.endpointFocused ?', 'false ?') },
    { name: 'DeepSeek 错误色回旧令牌', fileKey: 'deepSeekProvider',
      mutate: (s) => s.replaceAll('desktop_state_error_primary', 'workspace_status_error') },
    { name: '共享密钥输入高度回 fieldHeight', fileKey: 'providerSecret',
      mutate: (s) => s.replace('.height(32).fontSize(this.fieldFontSize)', '.height(this.fieldHeight).fontSize(this.fieldFontSize)') },
    { name: '共享密钥输入圆角回 8', fileKey: 'providerSecret',
      mutate: (s) => s.replace('.borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_surface_layer1\'))', '.borderRadius(Radius.S).backgroundColor($r(\'app.color.desktop_surface_layer1\'))') },
    { name: '共享密钥输入 focus 描边丢失', fileKey: 'providerSecret',
      mutate: (s) => s.replace('this.focused ?', 'false ?') },
    { name: '共享密钥输入 error 描边丢失', fileKey: 'providerSecret',
      mutate: (s) => s.replace('this.invalid ?', 'false ?') },
    { name: '共享密钥输入 onKey 透传丢失', fileKey: 'providerSecret',
      mutate: (s) => s.replace('.onKeyPreIme((event: KeyEvent): boolean => this.onKey(event))', '.onKeyPreIme((): boolean => false)') },
    { name: '共享密钥眼睛钮圆角回 7', fileKey: 'providerSecret',
      mutate: (s) => s.replace('.margin({ right: 1 }).borderRadius(Radius.M)', '.margin({ right: 1 }).borderRadius(7)') },
    { name: '共享密钥眼睛钮 focus-ring 丢失', fileKey: 'providerSecret',
      mutate: (s) => s.replace("color: $r('app.color.desktop_surface_focus_ring')", 'color: Color.Transparent') },
    { name: '共享密钥恢复 fieldHeight prop', fileKey: 'providerSecret',
      mutate: (s) => s.replace('@Prop fieldFontSize: number = 14;', '@Prop fieldHeight: number = 32;\n  @Prop fieldFontSize: number = 14;') },
    { name: 'PiAiProviderSheet 既有密钥调用残留 fieldHeight', fileKey: 'providerSheet',
      mutate: (s) => s.replace("fieldKey: 'desktopPiAiProviderKey', fieldFontSize: Fs.SECONDARY,", "fieldKey: 'desktopPiAiProviderKey', fieldHeight: 34, fieldFontSize: Fs.SECONDARY,") },
    { name: 'PiAiProviderSheet 新密钥调用残留 fieldHeight', fileKey: 'providerSheet',
      mutate: (s) => s.replace(/fieldKey: 'desktopPiAiProviderKey',\s+fieldFontSize: Fs\.SECONDARY,/, "fieldKey: 'desktopPiAiProviderKey',\n        fieldHeight: 34, fieldFontSize: Fs.SECONDARY,") },
    { name: 'PiAiProviderSheet 密钥写回绑定丢失', fileKey: 'providerSheet',
      mutate: (s) => s.replace('this.onKeyChange(value)', 'undefined') },
    { name: 'PiAiProviderSheet 既有密钥写回绑定丢失', fileKey: 'providerSheet',
      mutate: (s) => s.replace('if (this.canTypeExistingKey() && value !== this.keyDraft) { this.onKeyChange(value); }', 'if (this.canTypeExistingKey() && value !== this.keyDraft) { }') },
    { name: '行头缺失凭证点回旧告警色', fileKey: 'providerRowHead',
      mutate: (s) => s.replace("$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')", "$r('sys.color.alert') : $r('app.color.desktop_state_success_primary')") },
    { name: '行头移除按钮回旧告警色', fileKey: 'providerRowHead',
      mutate: (s) => s.replace(".fontSize(Fs.CAPTION)\n              // WebUI `.rowActions .dangerButton`（ModelsSection.module.css:204-219, 228-235）：\n              // 12 号字、state-error-primary 墨色。\n              .fontColor($r('app.color.desktop_state_error_primary'))", ".fontSize(Fs.CAPTION).fontColor($r('sys.color.alert'))") },
    { name: '行头凭证无障碍文案丢失', fileKey: 'providerRowHead',
      mutate: (s) => s.replace("$r('app.string.desktop_model_provider_row_credential_missing') :", "$r('app.string.desktop_model_provider_row_credential_configured') :") },
    { name: '行头移除按钮 writable 门控丢失', fileKey: 'providerRowHead',
      mutate: (s) => s.replace('.enabled(this.writable).onClick((): void => { if (this.writable) { this.onRemove(); } })', '.enabled(this.writable).onClick((): void => { this.onRemove(); })') },
    { name: '模型目录折叠不可收起', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('.visibility(this.listOpen ? Visibility.Visible : Visibility.None)', '.visibility(Visibility.Visible)') },
    { name: '模型目录折叠头点击丢失', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace('.onClick((): void => { this.listOpen = !this.listOpen; })', '.onClick((): void => {})') },
    { name: '模型目录未覆盖也显示 meta', fileKey: 'deepSeekEditor',
      mutate: (s) => s.replace("desktop_model_catalog_customized'", "desktop_model_catalog_inherited'") },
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
    { name: '模型输入聚焦描边回 l4', fileKey: 'modelRow',
      mutate: (s) => s.replaceAll('app.color.desktop_state_business_primary', 'app.color.desktop_hairline_l4') },
    { name: '推理 wire 聚焦描边回 l4', fileKey: 'modelReasoning',
      mutate: (s) => s.replaceAll('app.color.desktop_state_business_primary', 'app.color.desktop_hairline_l4') },
    { name: '推理帮助钮 hover/focus 墨色丢失', fileKey: 'modelReasoning',
      mutate: (s) => s.replace('this.helpHovered || this.helpFocused', 'false') },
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
    { name: '预设页按钮键盘焦点环丢失', fileKey: 'settingsPresets',
      mutate: (s) => s.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)') },
    { name: '预设页丢 desktopFocusBox 导入', fileKey: 'settingsPresets',
      mutate: (s) => s.replace("import { desktopFocusBox } from '../desktop/DesktopFocus';", '') },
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
