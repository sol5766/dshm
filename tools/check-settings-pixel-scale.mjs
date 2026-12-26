#!/usr/bin/env node
/**
 * 门禁：设置页与内置插件配置字段卡的几何 / 色阶对齐随包 WebUI CSS 真值。
 *
 * 【为什么需要】`check-native-surface-tokens.mjs` 钉的是**令牌取值**（色档、圆角常数）；
 *   本门禁补它没覆盖的一行：设置导航格 / 分区卡 / 插件字段卡在**声明式代码里**落成的
 *   具体几何（高、gap、内边距、字号、行高、描边档、底色角色）是否仍等于 CSS 原值。
 *   两条线分开：令牌被换值由前者判红，页面几何被改由本门禁判红。
 *
 * 【钉什么】每条断言的注释都写 CSS `file:line` + 原值：
 *   A. 设置导航格（`SettingsPane.ets`）：高 40 / r12 / 格内 gap 8 / 14-22 / 列 gap 4 /
 *      选中底 nav_selected / hover wash / 轨道宽 212 / 紧凑 minWidth 108 / options 内边距；
 *   B. 插件配置字段卡（`DesktopPluginSettings.ets`）：卡面 XL 圆角 + l4 描边 + layer2 底、
 *      字段 gap 6 + 上下 12 呼吸 + l2 分隔线、输入框 34 高 / md 圆角 / 12 内边距 / l4 / layer3、
 *      标签 13-500、说明 12-18-tertiary、footer gap 8 + 上padding 16、帮助钮 24×24 / sm 圆角、
 *      选择器 34 高 / md 圆角 / l4 / layer3。
 *
 * 【范围边界】本门禁只到**静态口径 + 源码断言**，不等于真机像素验收；真机读数由主入口统一取。
 *   沉浸光感（`ImmersiveMaterialKit` 的 API≥26 路径、`dialogMaterial()` 语义）不在本门禁范围。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-settings-pixel-scale.mjs
 *   node tools/check-settings-pixel-scale.mjs --root <仓库根目录>
 *   node tools/check-settings-pixel-scale.mjs --self-test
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

/** 受检文件相对根目录的路径。 */
const FILES = {
  settingsPane: 'entry/src/main/ets/view/SettingsPane.ets',
  pluginSettings: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
  settingsGeneral: 'entry/src/main/ets/view/SettingsGeneral.ets',
  settingsTheme: 'entry/src/main/ets/desktop/DesktopThemeSettings.ets',
  settingsLanguage: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  settingsTranscript: 'entry/src/main/ets/desktop/DesktopTranscriptPreferences.ets',
  settingsModels: 'entry/src/main/ets/view/SettingsModels.ets',
  settingsPresets: 'entry/src/main/ets/view/SettingsPresets.ets',
};

/** 读取受检文件；缺文件记一条问题并给空串，后续判定不会抛栈。 */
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

/** 断言：正则必须在文本里命中；未命中记一条问题。 */
function expectMatch(text, rel, re, label, problems) {
  if (!re.test(text)) {
    problems.push(`✗ ${rel}：缺 ${label}`);
  }
}

/** 断言：正则命中次数 ≥ 下限；不足记一条问题。 */
function expectCount(text, rel, re, min, label, problems) {
  const count = text.match(re)?.length ?? 0;
  if (count < min) {
    problems.push(`✗ ${rel}：${label} 仅 ${count} 处，至少 ${min} 处`);
  }
}

/** 断言：正则**不得**命中；命中记一条问题（用于「应消除」的重复计算等）。 */
function expectAbsent(text, rel, re, label, problems) {
  if (re.test(text)) {
    problems.push(`✗ ${rel}：不应出现 ${label}`);
  }
}

/**
 * A. 设置导航格与轨道。
 *
 * WebUI `dsh-client-ui-settings-general/src/client/SettingsRoot.module.css`：
 *   :113 `.panel{grid-template-columns:212px …}`；
 *   :166 `.navList{gap:4px}`；
 *   :176 `.navCell{gap:8px}`；:177 `height:40px`；:181 `--dsw-radius-md`；
 *   :185-186 `font-size:14px;line-height:22px`；
 *   :194 `:hover{--dsw-alias-interactive-bg-hover}`；
 *   :199 `.navCell.active{--dsw-specific-sidebar-nav-item-active}`；
 *   :263 `.options{padding:0 24px 24px}`；:330 紧凑 `min-width:108px`；:331 紧凑 `padding:0 14px`。
 *   圆角 md=12 见 `dsh-client-ui-theme/src/styles/base.css:19`。
 */
function checkNavRail(texts, problems) {
  const text = texts.settingsPane;
  const rel = FILES.settingsPane;
  if (text.length === 0) return;

  expectMatch(text, rel, /\.width\(212\)/, '轨道宽 212px（`.panel` 第一列）', problems);
  expectMatch(text, rel, /List\(\{ space: 4/, '导航列 gap 4（`.navList{gap:4px}`）', problems);
  expectMatch(text, rel, /Row\(\{ space: 8 \}\)/, '导航格内 gap 8（`.navCell{gap:8px}`）', problems);
  expectMatch(text, rel, /\.width\(this\.settingsCompact \? LayoutPolicy\.wrapContent : '100%'\)\.height\(40\)/,
    '导航格高 40px（`.navCell{height:40px}`）', problems);
  expectMatch(text, rel, /\.borderRadius\(12\)/, '导航格圆角 md=12（`--dsw-radius-md`）', problems);
  expectMatch(text, rel, /fontSize\(14\)\.lineHeight\(22\)/, '导航格字号 14 / 行高 22', problems);
  expectMatch(text, rel, /app\.color\.desktop_settings_nav_selected/,
    '选中底 `nav_selected`（`.navCell.active`）', problems);
  expectCount(text, rel, /app\.color\.desktop_surface_hover/g, 2,
    'hover 薄纱 `desktop_surface_hover`（导航格 + 紧凑页签）', problems);
  expectMatch(text, rel, /minWidth: this\.settingsCompact \? 108 : 0/,
    '紧凑档 minWidth 108（`.navCell` 窄窗 floor）', problems);
  // `.options`：默认左右 24、紧凑左右 16、底边 24；上内边距 0。
  expectMatch(text, rel, /left: this\.settingsCompact \? 16 : 24, right: this\.settingsCompact \? 16 : 24, bottom: 24/,
    'options 内边距 0/24/24（紧凑 0/16/24）', problems);
}

/**
 * B. 内置插件配置字段卡。
 *
 * WebUI `dsh-client-ui-primitives/src/client/settings-form/fields.module.css`：
 *   :6 `.field{gap:6px}`；:7 `padding:12px 0`；:10-12 `.field + .field{border-top:0.5px border-l2}`；
 *   :21-25 `.label` 13px/500/1.5；:116-120 `.input` 34 高 / 0 12 内边距 / 0.5 l4 / md / layer3；
 *   :150-152 `.hint` 12px/1.5/tertiary；:46-50 `.helpButton` 24×24 / sm 圆角。
 * WebUI `dsh-client-ui-primitives/src/client/settings-form/SettingsForm.module.css`：
 *   :19-20 `.footer{gap:8px;padding-top:16px}`。
 * WebUI `dsh-client-ui-settings-general/src/client/GeneralSection.module.css`：
 *   :29-31 `.card` stroke l4 / radius-xl(20) / fill layer2。
 * WebUI `dsh-client-ui-settings-web-search/src/client/WebSearchCard.module.css`：
 *   :41-45 `.selector` 34 高 / md 圆角 / 0.5 l4 / layer3。
 */
function checkPluginFieldCards(texts, problems) {
  const text = texts.pluginSettings;
  const rel = FILES.pluginSettings;
  if (text.length === 0) return;

  // B1. 分区卡：XL 圆角 + l4 描边 + layer2 底（三张原生卡同档 WebUI `.card`）。
  expectCount(text, rel, /\.padding\(16\)\.borderRadius\(DESKTOP_RADIUS_XL\)/g, 3,
    '卡片 `.padding(16).borderRadius(DESKTOP_RADIUS_XL)`（`.card` radius-xl=20）', problems);
  expectCount(text, rel, /app\.color\.desktop_hairline_l4/g, 3,
    '卡片 0.5px `desktop_hairline_l4` 描边（`.card` settings-card-stroke）', problems);
  expectCount(text, rel, /app\.color\.desktop_surface_layer2/g, 3,
    '卡片 `desktop_surface_layer2` 底色（`.card` settings-card-fill）', problems);

  // B2. 字段节奏：gap 6、上下 12 呼吸。
  expectMatch(text, rel, /Column\(\{ space: 6 \}\)/, '字段列 gap 6（`.field{gap:6px}`）', problems);
  expectCount(text, rel, /\.padding\(\{ top: 12, bottom: 12 \}\)/g, 3,
    '字段上下 12 呼吸（`.field{padding:12px 0}`）', problems);

  // B3. 字段分隔线：0.5px border-l2，只给非首字段打开。
  expectMatch(text, rel,
    /\.border\(\{ width: \{ top: topDivider \? 0\.5 : 0 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/,
    '字段分隔线 0.5px `desktop_hairline_l2`（`.field + .field`）', problems);

  // B4. 输入框：34 高 / md 圆角 / 12 内边距 / l4 描边 / layer3 底（字段输入 + 遗留 API Key 两处直连；
  // 选择器与子智能体默认模型选择器在 hover 时改 surface_hover，其余 layer3）。
  expectCount(text, rel, /\.width\('100%'\)\.height\(34\)\.fontSize\(Fs\.COMPACT\)\.borderRadius\(Radius\.M\)/g, 2,
    '输入框 34 高 / md 圆角（`.input`）', problems);
  expectCount(text, rel, /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/g, 3,
    '输入/选择器 l4 发丝描边', problems);
  expectCount(text, rel, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)/g, 2,
    '输入框 layer3 底色', problems);
  expectCount(text, rel, /\$r\('app\.color\.desktop_surface_hover'\) : \$r\('app\.color\.desktop_surface_layer3'\)\)/g, 2,
    '选择器 layer3 底色（hover 时 surface_hover）', problems);

  // B5. 标签：13 号（Fs.COMPACT）/ 500。
  expectMatch(text, rel, /Text\(label\)\.fontSize\(Fs\.COMPACT\)\.fontWeight\(FontWeight\.Medium\)/,
    '字段标签 13/500（`.label`）', problems);

  // B6. 说明：12 号 / 18 行高 / tertiary 墨色。
  expectMatch(text, rel, /fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[\s\S]{0,80}\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/,
    '说明 12/18/tertiary（`.hint`）', problems);

  // B7. 表单 footer：gap 8 + 上 padding 16（三处：共享 Save / Subagent / Worktree）。
  expectMatch(text, rel, /Row\(\{ space: 8 \}\)/, 'footer 行 gap 8（`.footer{gap:8px}`）', problems);
  expectCount(text, rel, /\.padding\(\{ top: Sp\.L \}\)/g, 3,
    'footer 上 padding 16（`.footer{padding-top:16px}`，Sp.L=16）', problems);

  // B8. 帮助钮：24×24 / sm 圆角。
  expectMatch(text, rel, /\.width\(24\)\.height\(24\)\.padding\(0\)\.borderRadius\(Radius\.S\)/,
    '帮助钮 24×24 / sm=8（`.helpButton`）', problems);
  // B8b. 带解释字段：标签组内标签与帮助钮 gap 4（`.labelGroup{gap:4px}`）。
  expectMatch(text, rel, /Row\(\{ space: 4 \}\) \{\n\s+Text\(label\)/,
    '标签与帮助钮 gap 4（`.labelGroup`）', problems);
}

/**
 * C. 设置·通用分区卡片壳 + 行单次计算。
 *
 * WebUI `dsh-client-ui-settings-general/src/client/GeneralSection.module.css`：
 *   :17-23 `.section{gap:28px;padding:8px 0}`（section 间距）；
 *   :26-31 `.card{padding:0 16px;border:0.5px settings-card-stroke;radius-xl;settings-card-fill}`；
 *   :33-38 `.group{gap:10px}`（标题 + 卡片）；
 *   :52 末行 `border-bottom:none`（末行无分隔）；
 *   :47-49 非末行 `border-bottom:0.5px border-l2`。
 * WebUI `dsh-client-ui-theme/src/styles/base.css:32-33`：
 *   settings-card-fill=bg-layer-2、settings-card-stroke=border-l4。
 * 原生映射（既有令牌，无新增）：settings-card-fill→desktop_surface_layer2、
 *   settings-card-stroke→desktop_hairline_l4、行分隔 border-l2→desktop_hairline_l2、radius-xl→Radius.XL(20)。
 */
function checkGeneralCardShell(texts, problems) {
  const text = texts.settingsGeneral;
  const rel = FILES.settingsGeneral;
  if (text.length === 0) return;

  // C1. 卡片壳：左右内距 16 / 0.5 描边 / l4 描边色 / Radius.XL(20) / layer2 底。
  //   常规、会话偏好、交互、数据管理均使用同一套卡片度量。扩展组可另有卡片。
  expectCount(text, rel, /\.padding\(\{ left: 16, right: 16 \}\)/g, 4,
    '卡片左右内距 16（`.card{padding:0 16px}`）', problems);
  expectCount(text, rel, /\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/g, 4,
    '卡片 0.5px 描边宽（`.card` border 0.5px = DESKTOP_HAIRLINE_BORDER）', problems);
  expectCount(text, rel, /app\.color\.desktop_hairline_l4/g, 4,
    '卡片描边 `desktop_hairline_l4`（settings-card-stroke=border-l4）', problems);
  expectCount(text, rel, /\.borderRadius\(Radius\.XL\)/g, 4,
    '卡片圆角 `Radius.XL`(20)（`.card` radius-xl）', problems);
  expectCount(text, rel, /app\.color\.desktop_surface_layer2/g, 4,
    '卡片底色 `desktop_surface_layer2`（settings-card-fill=bg-layer-2）', problems);

  // C2. 组间距：WebUI `.section{gap:28px}` ⇒ 每张卡上下各 14。
  expectCount(text, rel, /\.margin\(\{ top: 14, bottom: 14 \}\)/g, 4,
    '卡片组间距 28（`.section{gap:28px}` = 上下各 14）', problems);

  // C2b. 只检查显示组本身，推荐行并入后，卡外框不再位于工作步骤组件的 900 字符窗口内。
  const display = text.match(/private displayBlock\(\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
  expectMatch(display, rel,
    /DesktopTranscriptPreferences\(\{ items: group\.items,[\s\S]*?\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)\s*\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)[\s\S]{0,400}?\.margin\(\{ top: 14, bottom: 14 \}\)/,
    '显示分组卡保持 `.card` l4 描边 + 组距 28', problems);

  // C3. 性能：分组键不得在 build 期序列化整组（此前普通组 `JSON.stringify(group)`）。
  expectAbsent(text, rel, /return JSON\.stringify\(/,
    '分组键 JSON.stringify(group)（每次 build 序列化整组）', problems);

  // C4. 性能：分组行单次计算——循环读 `group.items`、末行判定读 `group.items.length`；
  //   不得逐行重算 `currentGroupItems(group)`（R3）。
  expectMatch(text, rel, /ForEach\(group\.items, \(item: SettingItem, index: number\)/,
    '分组 ForEach 直接遍历 group.items（单次计算，R3）', problems);
  expectMatch(text, rel, /divider: index < group\.items\.length - 1/,
    '末行判定 `index < group.items.length - 1`（复用同一份 items）', problems);
  expectAbsent(text, rel, /this\.currentGroupItems\(group\)\.length/,
    '逐行重算 currentGroupItems(group).length（R3 应复用 group.items）', problems);
  expectMatch(text, rel, /!this\.usesTranscriptRows\(group\)/,
    '分组 ForEach 预过滤 transcript 组（single-otherGroups）', problems);

  // C5. 工作步骤组（transcript）走同一份策展视图：直接读 `group.items`，不再按组重算。
  expectMatch(text, rel,
    /this\.otherGroups\(\)\.filter\(\(group: SettingGroup\): boolean => this\.usesTranscriptRows\(group\)\)/,
    'transcript 组遍历 otherGroups() 过滤结果（与主循环同一份策展视图）', problems);
  expectMatch(text, rel, /DesktopTranscriptPreferences\(\{ items: group\.items/,
    'transcript 卡直接读 group.items（不再 currentGroupItems 重算）', problems);
}

/**
 * E. 模型页提供方卡片 / 模型目录行。
 *
 * WebUI `dsh-client-ui-settings-models/src/client/ModelsSection.module.css`：
 *   :53-58 `.rowCard{padding:12px 14px;border:0.5px settings-card-stroke;border-radius:radius-xl;
 *     background:settings-card-fill}`；
 *   :678-687 `.modelEntry{border:0.5px border-l4;border-radius:radius-lg(16);padding:6px 6px 6px 12px}`。
 * 原生映射（既有令牌）：settings-card-fill→`desktop_surface_layer2`、
 *   settings-card-stroke/border-l4→`desktop_hairline_l4`（此前用 `workspace_border`/`desktop_settings_panel`，浅色差一档）。
 */
function checkModelsCards(texts, problems) {
  const text = texts.settingsModels;
  const rel = FILES.settingsModels;
  if (text.length === 0) return;

  expectMatch(text, rel,
    /\.padding\(\{ left: 14, right: 14, top: 12, bottom: 12 \}\)\.borderRadius\(Radius\.XL\)[\s\S]{0,400}app\.color\.desktop_surface_layer2/,
    '提供方卡片 12/14 内距 + radius-xl + settings-card-fill=layer2（`.rowCard`）', problems);
  expectMatch(text, rel, /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
    '提供方卡片 0.5 宽 l4 描边（`.rowCard` settings-card-stroke）', problems);
  expectMatch(text, rel, /\.padding\(\{ left: 12, right: 6, top: 6, bottom: 6 \}\)/,
    '模型目录行 `6px 6px 6px 12px`（`.modelEntry`）', problems);
  expectCount(text, rel, /app\.color\.desktop_hairline_l4/g, 2,
    '模型目录行/提供方卡片 l4 描边（`.modelEntry` 与 `.rowCard` 各一）', problems);
}

/**
 * F. 预设页卡片底色 / 描边。
 *
 * WebUI `dsh-client-ui-agent-preset/src/client/AgentPresetSection.module.css`：
 *   :59-63 `.card{border:0.5px settings-card-stroke;background:settings-card-fill;radius-xl}`；
 *   :65-69 hover `interactive-bg-hover`；:71-77 `.cardActive{bg-module-platform;border-selected}`；
 *   :80-88 `.cardBroken{border-color:state-error-primary}`。
 * 原生映射（既有令牌）：settings-card-fill→`desktop_surface_layer2`、
 *   interactive-bg-hover→`desktop_surface_hover`、bg-module-platform→`composer_selector_fill`、
 *   border-selected→`#ADB2B8`（无同名资源，token-exempt）、state-error-primary→
 *   `desktop_state_error_primary`（亮 #EC1313 / 暗 #F25A5A）、stroke→`desktop_hairline_l4`。
 */
function checkPresetCards(texts, problems) {
  const text = texts.settingsPresets;
  const rel = FILES.settingsPresets;
  if (text.length === 0) return;

  expectMatch(text, rel, /app\.color\.desktop_surface_layer2/,
    '预设卡静止底 `desktop_surface_layer2`（settings-card-fill=bg-layer-2）', problems);
  expectMatch(text, rel, /app\.color\.desktop_surface_hover/,
    '预设卡悬停底 `desktop_surface_hover`（interactive-bg-hover）', problems);
  expectMatch(text, rel, /app\.color\.composer_selector_fill/,
    '当前预设卡底 `composer_selector_fill`（bg-module-platform）', problems);
  expectMatch(text, rel,
    /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: p\.broken !== undefined \? \$r\('app\.color\.desktop_state_error_primary'\) :\n {6}p\.isDefault \? '#ADB2B8' : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
    '预设卡 0.5 描边（l4 / border-selected / desktop_state_error_primary 三态）', problems);
  // 第 5 轮任务 18：WebUI Tag 药丸（Tag.module.css:4-29）—— 默认 solid、内置/自定义 outline。
  expectMatch(text, rel,
    /desktop_settings_presets_default_badge'\)\)[\s\S]{0,320}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('app\.color\.desktop_surface_layer3'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '默认预设 Tag solid 药丸（11/17/500、1/8、r999、label-primary 底、bg-layer-3 字）', problems);
  expectMatch(text, rel,
    /desktop_preset_group_built_in'\)[\s\S]{0,600}?\.fontSize\(Fs\.MICRO\)[\s\S]{0,80}?\.lineHeight\(17\)[\s\S]{0,120}?\.fontWeight\(FontWeight\.Medium\)[\s\S]{0,120}?\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)[\s\S]{0,120}?\.padding\(\{ left: 8, right: 8, top: 1, bottom: 1 \}\)[\s\S]{0,120}?\.borderRadius\(Radius\.PILL\)[\s\S]{0,120}?\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
    '内置/自定义预设 Tag outline 药丸（0.5 border-l4 + label-tertiary）', problems);
}

/**
 * D. 工作步骤三行（`DesktopTranscriptPreferences`）行度量。
 *
 * WebUI `dsh-client-ui-chat/src/client/settings/PreferenceRow.module.css`：
 *   :3-9 `.row{gap:8px;padding:16px 0;border-bottom:0.5px border-l2}`；
 *   :28-33 `.title` 14/22/400 primary；:35-40 `.desc` 12/18/400 tertiary；
 *   :42-50 `.selector{height:36px;padding:0 14px;border-radius:radius-md(12);background:bg-module-platform}`。
 * `dsh-client-ui-settings-general/src/client/GeneralSection.module.css:54-57`：
 *   末行 `border-bottom:none`（卡片里最后一行不画分隔）。
 * 原生映射：radius-md→Radius.M(12)、bg-module-platform→`composer_selector_fill`（#F5F6F7/#353638
 *   = WebUI neutral-bluish-60/800，见 `design-platform.css:68/72`）、border-l2→`desktop_hairline_l2`。
 */
function checkTranscriptRows(texts, problems) {
  const text = texts.settingsTranscript;
  const rel = FILES.settingsTranscript;
  if (text.length === 0) return;

  // D1. 行：gap 8 / 16 上下内距 / 0.5 l2 分隔，且最后一行由 divider 关掉。
  expectMatch(text, rel, /Row\(\{ space: 8 \}\)/, '行内 gap 8（`.row{gap:8px}`）', problems);
  expectMatch(text, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)/, '行上下内距 16（`.row{padding:16px 0}`）', problems);
  expectMatch(text, rel, /\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)/,
    '行底分隔受 divider 控制（末行无分隔，`GeneralSection.module.css:54-57`）', problems);
  expectMatch(text, rel, /app\.color\.desktop_hairline_l2/,
    '行分隔色 `desktop_hairline_l2`（border-l2）', problems);
  expectMatch(text, rel, /divider: this\.hasLaterControl\(control\)/,
    '末行判定 `hasLaterControl(control)`（后面还有可见行才画线）', problems);

  // D2. 文字：标题 14/22、说明 12/18、tertiary。
  expectMatch(text, rel, /fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    '标题 14/22（`.title`）', problems);
  expectMatch(text, rel, /fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
    '说明 12/18（`.desc`）', problems);

  // D3. 选择器：36 高 / 右内距 40（gap 12 + 14 箭头 + 右内距 14） / radius-md(12) / bg-module-platform。
  expectMatch(text, rel, /\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/,
    '选择器 36 高 / 14·40 内距 / radius-md=12（`.selector`）', problems);
  expectMatch(text, rel,
    /Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)\.width\(14\)\.height\(14\)\s*\n\s*\.margin\(\{ right: 14 \}\)\.supportSvg2\(true\)\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/,
    '选择器箭头 14 / 右内距 14 / label-primary（WebUI 同路径 chevron）', problems);
  expectMatch(text, rel, /app\.color\.composer_selector_fill/,
    '选择器底色 `composer_selector_fill`（bg-module-platform 同值令牌）', problems);
}

// LanguageRow.tsx uses the 14px chevron from icons/artwork.ts. AppearanceRow.module.css
// queries its own inline size, including when the settings surface is narrower than the window.
function checkGeneralControls(texts, problems) {
  const language = texts.settingsLanguage;
  expectMatch(language, FILES.settingsLanguage,
    /\.id\(LANGUAGE_BUTTON_ID\)\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)[\s\S]*?dsh_queue_chevron_down_outline'\)\)\.width\(14\)\.height\(14\)[\s\S]{0,140}?\.margin\(\{ right: 14 \}\)/,
    '语言选择器的 12 间距、14 箭头和 14 右内距', problems);
  const theme = texts.settingsTheme;
  const appearance = theme.match(/Text\(this\.copy\(\)\.appearanceTitle\)[\s\S]*?\.key\('desktopThemeAppearance'\)/)?.[0] ?? '';
  expectMatch(appearance, FILES.settingsTheme,
    /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(DESKTOP_TYPE_TABLE_LINE\)/, '外观标题 14/22', problems);
  expectMatch(appearance, FILES.settingsTheme,
    /GridRow\(\{\s*columns: \{ xs: 1, sm: 3 \},\s*breakpoints: \{ value: \['360vp'\], reference: BreakpointsReference\.ComponentSize \},\s*gutter: \{ x: 8, y: 8 \}/,
    '外观按容器宽度在 360vp 切换一列和三列，水平和垂直间距均为 8', problems);
  const choices = [...appearance.matchAll(/GridCol\(\{ span: 1 \}\) \{\s*this\.AppearanceOption\('(\w+)'/g)];
  if (choices.map(m => m[1]).join(',') !== 'light,dark,system') {
    problems.push('✗ ' + FILES.settingsTheme + '：外观三种模式必须各占一个单元格');
  }
  expectMatch(theme, FILES.settingsTheme, /\.key\('desktopThemeAppearance-' \+ value\)\.width\('100%'\)/,
    '外观按钮占满单元格', problems);
  expectMatch(theme, FILES.settingsTheme,
    /Image\(this\.expanded \?[\s\S]{0,160}?\.width\(12\)\.height\(12\)[\s\S]{0,350}?\.width\(24\)\.height\(24\)[^\n]*\.key\('desktopThemeMoreFonts'\)/,
    '字号展开按钮保留 24 命中区和 12 图标', problems);
}

/** 跑全部判据，返回问题字符串数组；空数组即通过。 */
function judge(root) {
  const { texts, problems } = loadSources(root);
  checkNavRail(texts, problems);
  checkPluginFieldCards(texts, problems);
  checkGeneralCardShell(texts, problems);
  checkGeneralControls(texts, problems);
  checkTranscriptRows(texts, problems);
  checkModelsCards(texts, problems);
  checkPresetCards(texts, problems);
  return problems;
}

/* ── 命令行入口 ─────────────────────────────────────────────────── */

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

/** 自检：把受检文件复制到临时目录，逐个变异后必须判红，用完自清。 */
function selfTest(sourceRoot) {
  const mutants = [
    {
      name: '① 导航格高度回 44（WebUI `.navCell` 是 40）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace(
        ".width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%').height(40)",
        ".width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%').height(44)"),
    },
    {
      name: '② 导航格字号回 13（WebUI `.navCell` 是 14/22）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace(/fontSize\(14\)\.lineHeight\(22\)/, 'fontSize(13).lineHeight(22)'),
    },
    {
      name: '③ 卡片圆角回 12（WebUI `.card` 是 radius-xl=20）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(/\.padding\(16\)\.borderRadius\(DESKTOP_RADIUS_XL\)/g,
        '.padding(16).borderRadius(12)'),
    },
    {
      name: '④ 字段分隔线回 l4（WebUI `.field + .field` 是 border-l2）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(/app\.color\.desktop_hairline_l2/g, 'app.color.desktop_hairline_l4'),
    },
    {
      name: '⑤ 输入框高度回 32（WebUI `.input` 是 34）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(/\.width\('100%'\)\.height\(34\)\.fontSize\(Fs\.COMPACT\)/,
        ".width('100%').height(32).fontSize(Fs.COMPACT)"),
    },
    {
      name: '⑥ footer 上 padding 回 12（WebUI `.footer` 是 padding-top 16）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(/\.padding\(\{ top: Sp\.L \}\)/g, '.padding({ top: Sp.M })'),
    },
    {
      name: '⑦ 说明墨色回 secondary（WebUI `.hint` 是 tertiary）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(/\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/g,
        ".fontColor($r('sys.color.font_secondary'))"),
    },
    {
      name: '⑧ 通用卡描边回 comp_divider（WebUI `.card` 是 border-l4=desktop_hairline_l4）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/app\.color\.desktop_hairline_l4/g, 'sys.color.comp_divider'),
    },
    {
      name: '⑨ 通用卡圆角回 Radius.M(12)（WebUI `.card` 是 radius-xl=20）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/\.borderRadius\(Radius\.XL\)/g, '.borderRadius(Radius.M)'),
    },
    {
      name: '⑩ 通用卡左右内距回 12（WebUI `.card` 是 padding:0 16px）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/\.padding\(\{ left: 16, right: 16 \}\)/g,
        '.padding({ left: 12, right: 12 })'),
    },
    {
      name: '⑪ 通用卡底色回 panel（WebUI `.card` fill 是 layer2）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/app\.color\.desktop_surface_layer2/g, 'app.color.desktop_settings_panel'),
    },
    {
      name: '⑫ 分组行回逐行重算 currentGroupItems(group)（R3 应复用 group.items）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/divider: index < group\.items\.length - 1/,
        'divider: index < this.currentGroupItems(group).length - 1'),
    },
    {
      name: '⑬ 显示分组卡组间距归零（WebUI `.section{gap:28px}` ⇒ 上下各 14）',
      fileKey: 'settingsGeneral',
      mutate: (text) => {
        const at = text.indexOf('private displayBlock()');
        const end = text.indexOf('private interactionBlock()', at + 1);
        if (at < 0 || end < 0) return text;
        const block = text.slice(at, end).replace('.margin({ top: 14, bottom: 14 })', '.margin({ top: 0, bottom: 0 })');
        return text.slice(0, at) + block + text.slice(end);
      },
    },
    {
      name: '⑭ 显示分组卡描边回 comp_divider（WebUI `.card` 是 border-l4）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/private displayBlock\(\) \{[\s\S]*?\n  \}/,
        block => block.replace('app.color.desktop_hairline_l4', 'sys.color.comp_divider')),
    },
    {
      name: '⑮ 分组建模键回 JSON.stringify(group)（每次 build 序列化整组）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /private generalGroupKey\(group: SettingGroup\): string \{\n {4}return group\.title;/,
        'private generalGroupKey(group: SettingGroup): string {\n    return JSON.stringify(group);'),
    },
    {
      name: '⑯ 工作步骤卡回 currentGroupItems(group)（应直接读 group.items）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /DesktopTranscriptPreferences\(\{ items: group\.items,/,
        'DesktopTranscriptPreferences({ items: this.currentGroupItems(group),'),
    },
    {
      name: '⑰ 工作步骤末行不消除分隔（WebUI `.card` 末行无 border-bottom）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/divider: this\.hasLaterControl\(control\)/, 'divider: true'),
    },
    {
      name: '⑱ 工作步骤行分隔色回 comp_divider（WebUI 是 border-l2）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/app\.color\.desktop_hairline_l2/g, 'sys.color.comp_divider'),
    },
    {
      name: '⑲ 工作步骤选择器圆角回 Radius.S(8)（WebUI `.selector` 是 radius-md=12）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/\.borderRadius\(Radius\.M\)/, '.borderRadius(Radius.S)'),
    },
    {
      name: '⑳ 工作步骤选择器底色回透明（WebUI `.selector` 是 bg-module-platform）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace("$r('app.color.composer_selector_fill')", 'Color.Transparent'),
    },
    {
      name: '㉑ 工作步骤标题回默认行高（WebUI `.title` 是 14/22）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/, '.fontSize(Fs.SECONDARY)'),
    },
    {
      name: '㉒ 工作步骤说明回默认行高（WebUI `.desc` 是 12/18）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replaceAll(/\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/g, '.fontSize(Fs.CAPTION)'),
    },
    {
      name: '㉓ 工作步骤行内 gap 回 12（WebUI `.row{gap:8px}`）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/Row\(\{ space: 8 \}\)/, 'Row({ space: 12 })'),
    },
    {
      name: '㉔ 工作步骤行底固定画线（WebUI 末行无分隔）',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace(/\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)/,
        '.borderWidth({ bottom: 0.5 })'),
    },
    {
      name: '㉔a 工作步骤箭头回退为 12',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace("dsh_queue_chevron_down_outline')).width(14).height(14)",
        "dsh_queue_chevron_down_outline')).width(12).height(12)"),
    },
    {
      name: '㉔b 工作步骤箭头回退为 tertiary',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace("supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_primary'))",
        "supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary'))"),
    },
    {
      name: '㉔c 工作步骤选择器右内距回 38',
      fileKey: 'settingsTranscript',
      mutate: (text) => text.replace('left: 14, right: 40', 'left: 14, right: 38'),
    },
    {
      name: '㉕ 提供方卡片底色回 settings_panel（WebUI `.rowCard` 是 settings-card-fill=layer2）',
      fileKey: 'settingsModels',
      mutate: (text) => text.replace(/app\.color\.desktop_surface_layer2/g, 'app.color.desktop_settings_panel'),
    },
    {
      name: '㉖ 提供方卡片描边回 0.5 裸值 + workspace_border（WebUI 是 settings-card-stroke=border-l4）',
      fileKey: 'settingsModels',
      // R56 R2-08：SettingsModels 补充卡（空凭据/凭据行/适配器引用/补充分组）同步 layer2+l4 后共 5 处同形卡片描边，
      // 变异必须覆盖全部卡片描边（原先仅替换首处会被其余卡片掩盖而漏判）。
      mutate: (text) => text.replaceAll(
        /\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/g,
        ".border({ width: 0.5, color: $r('app.color.workspace_border') })"),
    },
    {
      name: '㉗ 模型目录行左内距回 6（WebUI `.modelEntry` 是 6/6/6/12）',
      fileKey: 'settingsModels',
      mutate: (text) => text.replace(/\.padding\(\{ left: 12, right: 6, top: 6, bottom: 6 \}\)/,
        '.padding(6)'),
    },
    {
      name: '㉘ 预设卡静止底回另一种灰（WebUI 是 settings-card-fill=layer2）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(/app\.color\.desktop_surface_layer2/g, 'sys.color.background_secondary'),
    },
    {
      name: '㉙ 预设卡悬停底回不透明选中灰（WebUI 是 interactive-bg-hover）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(/app\.color\.desktop_surface_hover/g, 'app.color.workspace_selection'),
    },
    {
      name: '㉚ 当前预设卡描边回品牌色（WebUI `.cardActive` 是 border-selected #ADB2B8）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(/'#ADB2B8'/, "$r('sys.color.brand')"),
    },
    {
      name: '㉛ 预设卡损坏描边回 workspace_status_error（WebUI `.cardBroken` 是 state-error-primary）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(
        /p\.broken !== undefined \? \$r\('app\.color\.desktop_state_error_primary'\)/,
        "p.broken !== undefined ? $r('app.color.workspace_status_error')"),
    },
    {
      name: '㉜ 预设默认 Tag 药丸底回字色（WebUI solid 是 label-primary 底）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(/(\.borderRadius\(Radius\.PILL\)\s*\n\s*\.backgroundColor\(\$r\('sys\.color\.)font_primary('\)\))/, '$1font_tertiary$2'),
    },
    {
      name: '㉝ 预设 outline Tag 描边回 1px（WebUI 是 0.5 hairline）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replace(/\.border\(\{ width: DESKTOP_HAIRLINE_BORDER, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
        ".border({ width: 1, color: $r('app.color.desktop_hairline_l4') })"),
    },
    {
      name: '㉞ 预设 Tag 行高回 16（WebUI Tag 是 11/17）',
      fileKey: 'settingsPresets',
      mutate: (text) => text.replaceAll(/(\.fontSize\(Fs\.MICRO\)\s*\n\s*\.lineHeight\()17(\))/g, '$116$2'),
    },
    ...[
      ['语言箭头回退为 12', 'settingsLanguage', "dsh_queue_chevron_down_outline')).width(14).height(14)", "dsh_queue_chevron_down_outline')).width(12).height(12)"],
      ['语言选择器漏留 2vp', 'settingsLanguage', 'left: 14, right: 40', 'left: 14, right: 38'],
      ['外观标题失去行高', 'settingsTheme', 'appearanceTitle).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)', 'appearanceTitle).fontSize(Fs.SECONDARY)'],
      ['外观断点误用窗口宽度', 'settingsTheme', 'BreakpointsReference.ComponentSize', 'BreakpointsReference.WindowSize'],
      ['窄屏仍挤在一行', 'settingsTheme', 'xs: 1, sm: 3', 'xs: 3, sm: 3'],
      ['外观纵向间距丢失', 'settingsTheme', 'gutter: { x: 8, y: 8 }', 'gutter: { x: 8, y: 0 }'],
      ['外观第三格重复', 'settingsTheme', "this.AppearanceOption('system'", "this.AppearanceOption('dark'"],
      ['展开图标回退为 16', 'settingsTheme', "dsh_queue_chevron_down_outline')).width(12).height(12)", "dsh_queue_chevron_down_outline')).width(16).height(16)"]
    ].map(([name, fileKey, from, to]) => ({ name, fileKey, mutate: text => text.replace(from, to) })),
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-settings-pixel-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetRel = FILES[mutant.fileKey];
      const targetAbs = join(dir, targetRel);
      const original = readFileSync(targetAbs, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        // 锚点没命中：不能算"判红"，更不能靠文件缺失侥幸通过。
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const problems = judge(dir);
      const red = problems.length > 0;
      if (red) {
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
  console.log('# 设置页 / 插件字段卡像素刻度门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：导航格、分区卡、字段卡的几何与色阶与 WebUI CSS 真值同档。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 CSS file:line 原值改回；本门禁只到静态口径，不等于真机像素验收。');
    process.exitCode = 1;
  }
}
