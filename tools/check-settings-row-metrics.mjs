#!/usr/bin/env node
/**
 * 门禁：设置通用行度量与 PreferenceRow 装饰收口。
 *
 * 【为什么需要】随包 WebUI 的「通用」页只有两族行（审计见
 * `dist/acceptance/20261216-r5-settings-rows-audit/report.md`）：
 *   · PreferenceRow 族：`dsh-client-ui-chat/src/client/settings/PreferenceRow.module.css:3-66`
 *     `.row{gap:8px;padding:16px 0;border-bottom:0.5px border-l2}`、`.rowText{gap:4px;padding-right:48px}`、
 *     `.title` 14/22/400 primary、`.desc` 12/18/400 tertiary、`.selector` 36 高 / `0 14` / radius-md / bg-module-platform；
 *     使用方：`ui-chat.*`、`ui-conversation.busyEnter`（`EnterBehaviorRow.module.css:3-66`）、`locale.preference`。
 *   · 扁平动作行族：`dsh-client-ui-settings-session-log/src/client/UploadRow.module.css:1-20`
 *     `.row{gap:24px;padding:16px 0}`、标题 14/20、说明 12/18 secondary；
 *     快捷键行 `dsh-client-ui-shortcuts/src/client/Reference.module.css:1-50`
 *     `gap:8px; min-height:60px; padding:16px 0; .settingText{padding-right:48px}`、按钮 36 / minW90 / maxW280 / 14-22。
 *   · fields 样式（`settings-form/fields.module.css`）只用于插件字段卡与原生字段兜底行，
 *     通用页的 PreferenceRow 行**不得**带 fields 专属装饰（本地/已覆盖徽标、重启提示、只读原因、重置文字链）。
 *
 * 【钉什么】
 *   A. `SettingRow.GeneralSetting`：preferenceRow 行不渲染 fields 专属装饰（全部以 `!this.preferenceRow` 守卫），
 *      fields 行仍保留这些装饰（徽标 / 重启提示 / 只读原因 / 重置）。
 *   B. `SettingRow.BusySendSetting`（`ui-conversation.busyEnter`）：行 gap 8 / 内距 16 / 文本列右 48 /
 *      说明 12/18 / 选择器文字 14/22 / 选择器 36·0 14·radius-md / 条件底线 l2。
 *   C. `SettingRow.GeneralSetting` 两档度量：PreferenceRow 档 gap 8 / 列 gap 4 / 标题 14-22 / 说明 12-18 / 内距 16；
 *      fields 档 gap Sp.M / 列 gap 6 / 标签 13-19.5-500 / 说明 12-19 / 内距 12，且 Toggle/CHOICE/STRUCT/TEXT
 *      与 LinkOpening/PerformanceUsage 选择器/fields 34 高描边盒保留。
 *   D. `SettingsGeneral.UploadPreference`：gap 24 / 内距 16 / 标题 14/20 / 说明 12/18 secondary。
 *   E. `SettingsGeneral` 不回退：codingToolsRow 24/16/14-20/12-18、VersionReadouts 14/22、显示/交互/性能偏好行路由。
 *   F. `DesktopShortcutSettingsRow`：gap 8 / 文本列右 48 / minHeight 60 / 内距 16 / 标题 14/22 / 说明 12/18 tertiary /
 *      按钮 36·minW90·maxW280·0 14·radius-md / 按钮文字 14/22 / 条件底线 l2。
 *   G. `DesktopLanguagePreference`：标题 14/22、文本列右 48；选择器 36/0 14·radius-md/14-22 与既有重置/只读扩展保留（不删设置交互）。
 *   H. `DesktopTranscriptPreferences` 已对齐行不回退：gap 8 / 内距 16 / 标题 14/22 / 说明 12/18 / 选择器 36。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 * 用法：
 *   node tools/check-settings-row-metrics.mjs
 *   node tools/check-settings-row-metrics.mjs --root <仓库根目录>
 *   node tools/check-settings-row-metrics.mjs --self-test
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
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  row: 'entry/src/main/ets/view/SettingRow.ets',
  general: 'entry/src/main/ets/view/SettingsGeneral.ets',
  shortcut: 'entry/src/main/ets/desktop/DesktopShortcutDialog.ets',
  language: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  transcript: 'entry/src/main/ets/desktop/DesktopTranscriptPreferences.ets',
  controls: 'platform/src/main/ets/ui/ImmersiveControls.ets',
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
    texts[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return { texts, problems };
}

function expectMatch(text, rel, re, label, problems) {
  if (!re.test(text)) {
    problems.push(`✗ ${rel}：缺 ${label}`);
  }
}

function expectAbsent(text, rel, re, label, problems) {
  if (re.test(text)) {
    problems.push(`✗ ${rel}：不应出现 ${label}`);
  }
}

function expectExact(text, rel, re, expected, label, problems) {
  const count = text.match(re)?.length ?? 0;
  if (count !== expected) {
    problems.push(`✗ ${rel}：${label} 出现 ${count} 处，应为 ${expected} 处`);
  }
}

/** 取 `startMarker` 到 `endMarker` 之间的源码；任一缺失返回空串。 */
function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = endMarker === null ? -1 : text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

/** A. `SettingRow` preferenceRow 装饰隔离。 */
function checkPreferenceRowDecorations(texts, problems) {
  const rel = FILES.row;
  const text = texts.row;
  if (text.length === 0) return;
  const block = sliceBetween(text, 'private GeneralSetting()', 'private accessibilityLabel()');
  if (block.length === 0) {
    problems.push(`✗ ${rel}：缺 GeneralSetting 区域`);
    return;
  }
  expectMatch(block, rel, /if \(!this\.preferenceRow && this\.item\.origin === SettingOrigin\.LOCAL\) \{/,
    '本地来源徽标以 !this.preferenceRow 守卫（W:PreferenceRow.tsx:41-58 无徽标）', problems);
  expectMatch(block, rel, /if \(!this\.preferenceRow && this\.item\.userSet\) \{/,
    '「已覆盖」徽标以 !this.preferenceRow 守卫', problems);
  expectMatch(block, rel, /if \(!this\.preferenceRow && !this\.item\.appliesLive\) \{/,
    '重启 Host 提示以 !this.preferenceRow 守卫', problems);
  expectMatch(block, rel, /if \(!this\.preferenceRow && this\.item\.readOnly\) \{/,
    '只读原因以 !this.preferenceRow 守卫', problems);
  expectMatch(block, rel, /if \(!this\.preferenceRow && this\.item\.userSet && this\.item\.hostWritable && !this\.item\.readOnly\) \{/,
    '重置文字链以 !this.preferenceRow 守卫（PreferenceRow 无重置入口）', problems);
  // 反例：去掉守卫的任何变体都不允许。
  expectAbsent(block, rel, /(?<!!this\.preferenceRow && )if \(this\.item\.origin === SettingOrigin\.LOCAL\) \{/,
    '未守卫的本地来源徽标（fields 装饰漏进 PreferenceRow）', problems);
  expectAbsent(block, rel, /(?<!!this\.preferenceRow && )if \(this\.item\.userSet\) \{/,
    '未守卫的「已覆盖」徽标', problems);
  expectAbsent(block, rel, /(?<!!this\.preferenceRow && )if \(!this\.item\.appliesLive\) \{/,
    '未守卫的重启 Host 提示', problems);
  expectAbsent(block, rel, /(?<!!this\.preferenceRow && )if \(this\.item\.readOnly\) \{/,
    '未守卫的只读原因', problems);
  expectAbsent(block, rel, /(?<!!this\.preferenceRow && )if \(this\.item\.userSet && this\.item\.hostWritable && !this\.item\.readOnly\) \{/,
    '未守卫的重置文字链', problems);

  // fields 行行为保留：装饰节点本体仍在（不能靠删除 fields 能力通过）。
  expectMatch(block, rel, /Text\(\$r\('app\.string\.settings_machine_local'\)\)/,
    'fields 行本地来源徽标保留', problems);
  expectMatch(block, rel, /Text\(\$r\('app\.string\.badge_overridden'\)\)/,
    'fields 行「已覆盖」徽标保留', problems);
  expectMatch(block, rel, /Text\(\$r\('app\.string\.settings_restart_host_hint'\)\)/,
    'fields 行重启 Host 提示保留', problems);
  expectMatch(block, rel, /Text\(this\.readOnlyReasonText\(\)\)/,
    'fields 行只读原因保留', problems);
  expectMatch(block, rel, /Text\(\$r\('app\.string\.action_reset'\)\)/,
    'fields 行重置文字链保留', problems);
}

/** B. `BusySendSetting`（ui-conversation.busyEnter）PreferenceRow 度量。 */
function replayPreferenceSelectors(source) {
  const body = sliceBetween(source, 'private watchSelectorWidth()', 'private resText(');
  const listen = sliceBetween(source, 'private readonly rowMaterial', 'private active:');
  let materialCalls = 0;
  assert.equal((source.match(/\bcontrolMaterial\(\)/g) ?? []).length, 1);
  const life = sliceBetween(source, 'aboutToAppear()', 'private onLinkItemChanged()');
  const actions = sliceBetween(source, 'private inlineChoices()', 'private linkWritable()');
  const Row = runInNewContext(stripTypeScriptTypes('(class Row { ' + listen + life + actions + body + ' })'), {
    controlMaterial: () => ++materialCalls, $r: key => key, LINK_OPENING_KEY: 'ui-chat.linkOpening', splitSettingKey: () => undefined
  });
  const row = new Row();
  const events = [];
  let listener;
  row.getUIContext = () => ({ getMediaQuery: () => ({ matchMediaSync: query => {
    assert.equal(query, '(max-width: 767vp)');
    return {
      matches: false,
      on: (event, cb) => { listener = cb; },
      off: (event, cb) => { assert.equal(listener, cb); listener = undefined; }
    };
  } }) });
  row.preferenceRow = true;
  row.item = { key: 'ui-chat.performanceUsage', hostWritable: true, readOnly: false, textValue: 'a',
    choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] };
  row.onPickChoice = (...args) => events.push(args);
  row.aboutToAppear();
  assert.equal(row.selectorGutter(), 48);
  listener({ matches: true });
  assert.equal(row.selectorGutter(), 16);
  listener({ matches: false });
  assert.equal(row.selectorGutter(), 48);
  const options = row.inlineChoices();
  assert.equal(options[0].selected, true);
  options[1].action();
  assert.equal(row.selectorFill(), 'app.color.composer_selector_fill');
  row.selectorHover(true);
  assert.equal(row.selectorFill(), 'app.color.desktop_surface_hover');
  row.item.readOnly = true;
  options[1].action();
  assert.equal(row.selectorFill(), 'app.color.composer_selector_fill');
  row.item.readOnly = false;
  row.item.hostWritable = false;
  options[1].action();
  row.item.hostWritable = true;
  row.selectorHover(false);
  assert.equal(row.selectorFill(), 'app.color.composer_selector_fill');
  row.item.choices.pop();
  options[1].action();
  row.item.key = 'ui-conversation.busyEnter';
  assert.equal(row.selectorWritable(), false);
  row.item.choices.push({ value: 'queue' });
  assert.equal(row.selectorWritable(), true);
  options[0].action();
  row.aboutToDisappear();
  assert.equal(listener, undefined);
  assert.equal(materialCalls, 1);
  assert.deepEqual(events, [['ui-chat.performanceUsage', 'a', 'b']]);
}

function checkBusySendRow(texts, problems) {
  const rel = FILES.row;
  const text = texts.row;
  if (text.length === 0) return;
  const block = sliceBetween(text, 'private BusySendSetting()', 'private LinkOpeningButton()');
  if (block.length === 0) {
    problems.push(`✗ ${rel}：缺 BusySendSetting 区域`);
    return;
  }
  expectMatch(block, rel, /Row\(\{ space: 8 \}\) \{/,
    'busyEnter 行 gap 8（W:EnterBehaviorRow.module.css:3-9 `.row{gap:8px}`）', problems);
  expectMatch(block, rel, /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    'busyEnter 标题 14/22（W:EnterBehaviorRow.module.css:28-33 `.title`）', problems);
  expectMatch(block, rel, /Text\(\$r\('app\.string\.desktop_busy_send_description'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
    'busyEnter 说明 12/18（W:EnterBehaviorRow.module.css:35-40 `.desc`）', problems);
  expectMatch(block, rel, /Column\(\{ space: 4 \}\)[\s\S]{0,600}?\}\.layoutWeight\(1\)\.padding\(\{ right: this\.selectorGutter\(\) \}\)/,
    'busyEnter 文本列 gap 4 + 响应式沟槽（W:EnterBehaviorRow.module.css:11-18 `.rowText`）', problems);
  expectMatch(block, rel, /Text\(this\.busySendLabel\(this\.busySendValue\(\)\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    'busyEnter 选择器文字 14/22（W:EnterBehaviorRow.module.css:42-56 `.selector`）', problems);
  expectMatch(block, rel, /\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)\.borderRadius\(Radius\.M\)/,
    'busyEnter 选择器 36 高 / 左右 14 / radius-md（`.selector`）', problems);
  expectMatch(block, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)[\s\S]{0,140}?\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
    'busyEnter 行内距 16/16 + 条件底线 l2（W:EnterBehaviorRow.module.css:3-9 `.row`）', problems);
  expectMatch(block, rel, /\.key\('desktopBusySendPreference'\)/,
    'busyEnter 行键保留', problems);
  expectMatch(block, rel, /\.key\('desktopBusySendBehavior'\)/,
    'busyEnter 选择器键保留', problems);
}

/** C. `GeneralSetting` 两档度量 + fields/选择器能力保留。 */
function checkGeneralSettingMetrics(texts, problems) {
  const rel = FILES.row;
  const text = texts.row;
  if (text.length === 0) return;
  const block = sliceBetween(text, 'private GeneralSetting()', 'private accessibilityLabel()');
  if (block.length === 0) return;

  expectMatch(block, rel, /Row\(\{ space: this\.preferenceRow \? 8 : Sp\.M \}\) \{/,
    '行 gap：PreferenceRow 8 / fields Sp.M（W:PreferenceRow.module.css:5 `.row{gap:8px}`）', problems);
  expectMatch(block, rel, /Column\(\{ space: this\.preferenceRow \? 4 : 6 \}\) \{/,
    '文本列 gap：PreferenceRow 4 / fields 6', problems);
  expectMatch(block, rel, /\.fontSize\(this\.preferenceRow \? Fs\.SECONDARY : Fs\.COMPACT\)/,
    '标题字号：PreferenceRow 14 / fields 13', problems);
  expectMatch(block, rel, /\.lineHeight\(this\.preferenceRow \? 22 : 19\.5\)/,
    '标题行高：PreferenceRow 22 / fields 19.5', problems);
  expectMatch(block, rel, /\.fontWeight\(this\.preferenceRow \? FontWeight\.Normal : FontWeight\.Medium\)/,
    '标题字重：PreferenceRow 400 / fields 500', problems);
  expectMatch(block, rel, /\.fontSize\(Fs\.CAPTION\)\.lineHeight\(this\.preferenceRow \? 18 : 19\)/,
    '说明行高：PreferenceRow 18 / fields 19', problems);
  expectMatch(block, rel, /\.padding\(\{ right: this\.preferenceRow \? this\.selectorGutter\(\) : 0 \}\)/,
    'PreferenceRow 文本列响应式沟槽（W:PreferenceRow.module.css:11-18 `.rowText`）', problems);
  expectMatch(block, rel, /\.padding\(\{ top: this\.preferenceRow \? 16 : 12, bottom: this\.preferenceRow \? 16 : 12 \}\)/,
    '行上下内距：PreferenceRow 16 / fields 12', problems);
  expectMatch(block, rel, /\.border\(\{ width: \{ bottom: this\.divider \? 0\.5 : 0 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/,
    '行底分隔按 divider + l2（W:PreferenceRow.module.css:6-9）', problems);

  // fields 兜底行控件能力保留（不得因收口装饰而删掉）。
  expectMatch(block, rel, /ImmersiveSwitch\(\{\s*isOn: this\.item\.boolValue,\s*isEnabled: !this\.item\.readOnly,\s*accessibilityLabel: this\.labelOf\(this\.item\),\s*focusBoxStyle: desktopFocusBox\(\),\s*onChange: \(on: boolean\): void => \{[\s\S]{0,180}?if \(on === this\.item\.boolValue\) \{ return; \}[\s\S]{0,90}?this\.onToggleSetting\(this\.item\.key, on\);/,
    'fields TOGGLE 使用共享 ImmersiveSwitch（isOn / isEnabled / 可访问名 / 焦点环 / 同值跳过回调）', problems);
  expectMatch(text, rel, /import \{ controlMaterial, ImmersiveSwitch \} from 'platform';/,
    'fields TOGGLE 共享开关导入', problems);
  // 共享开关本体：开厚/关薄系统材质、禁用态与唯一激活入口（默认分支保持旧呼叫方兼容）。
  const controlsRel = FILES.controls;
  const switchEnhanced = sliceBetween(texts.controls, 'if (this.accessibleFocus()) {', '} else {');
  expectMatch(switchEnhanced, controlsRel, /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/,
    '共享开关统一走 toggleMaterial（开厚/关薄）', problems);
  expectMatch(switchEnhanced, controlsRel, /\.opacity\(this\.isEnabled \? 1 : 0\.45\)\s*\n\s*\.enabled\(this\.isEnabled\)/,
    '共享开关禁用态绑定 isEnabled（透明度 + enabled）', problems);
  const switchToggle = sliceBetween(texts.controls, 'private toggle(): void {', 'private handleSwitchKey(');
  expectMatch(switchToggle, controlsRel, /if \(!this\.isEnabled\) \{ return; \}\s*\n\s*this\.checked = !this\.checked;\s*\n\s*this\.onChange\(this\.checked\);/,
    '共享开关统一激活入口（禁用守卫 + onChange 回调）', problems);
  expectMatch(block, rel, /\.constraintSize\(\{ minWidth: 96, maxWidth: 240, minHeight: 34 \}\)[\s\S]{0,280}?\.padding\(\{ left: 12, right: 12 \}\)[\s\S]{0,200}?\.borderRadius\(Radius\.M\)/,
    'fields CHOICE 34 高 / 0 12 / radius-md 盒保留（W:fields.module.css:115-125）', problems);
  expectMatch(block, rel, /\.constraintSize\(\{ maxWidth: 216, minHeight: 34 \}\)[\s\S]{0,240}?\.padding\(\{ left: 12, right: 12 \}\)/,
    'fields STRUCT/TEXT 34 高可点盒保留', problems);
  expectMatch(block, rel, /\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)/,
    'fields 值文字 13/20 保留', problems);
  expectMatch(block, rel, /if \(this\.preferenceRow\) \{ this\.LinkOpeningSelector\(\) \} else \{ this\.LinkOpeningButton\(\) \}/,
    '链接打开方式 PreferenceRow/fields 分流保留', problems);
  expectMatch(block, rel, /if \(this\.preferenceRow\) \{\s*\n\s*this\.PerformanceUsageSelector\(\)/,
    '性能与用量 PreferenceRow 选择器分流保留', problems);
  // 选择器同度量保留。
  const selectors = sliceBetween(text, 'private LinkOpeningSelector()', 'build() {');
  expectMatch(selectors, rel, /\.height\(36\)\.padding\(\{ left: 14, right: 38 \}\)\.borderRadius\(Radius\.M\)/,
    '链接/性能选择器 36 / 左右 14·38 / radius-md', problems);
  expectExact(selectors, rel, /\.backgroundColor\(this\.selectorFill\(\)\)\.stateEffect\(false\)/g, 2,
    '两个 PreferenceRow 选择器均使用专用底色且禁用系统叠色', problems);
  const busy = sliceBetween(text, 'private BusySendSetting()', 'private LinkOpeningButton()');
  expectMatch(busy, rel, /\.systemMaterial\(this\.rowMaterial\)\s*\.backgroundColor\(this\.selectorFill\(\)\)/,
    'busyEnter 保留材质与无材质底色', problems);
  expectExact(busy + selectors, rel, /\.hoverEffect\(HoverEffect\.None\)/g, 3, '三项选择器禁用自动 hover', problems);
  expectExact(busy + selectors, rel, /this\.selectorHover\(hovered\)/g, 3, '三项选择器须驱动 hover', problems);
  expectExact(busy + selectors, rel, /desktopMenuOptions\(Placement\.BottomRight\)/g, 2, '两处菜单末端对齐', problems);
  try { replayPreferenceSelectors(text); } catch (error) { problems.push('选择器状态回放失败 ' + error.message); }
  expectMatch(text, rel, /private build\(\) \{|build\(\) \{\s*\n\s*if \(this\.desktopBusySend && this\.item\.key === 'ui-conversation\.busyEnter' && this\.item\.kind === SettingKind\.CHOICE\) \{/,
    'busyEnter 走 BusySendSetting 的路由保留', problems);
}

/** D. `SettingsGeneral` 上传行与不回退项。 */
function checkSettingsGeneral(texts, problems) {
  const rel = FILES.general;
  const text = texts.general;
  if (text.length === 0) return;

  const upload = sliceBetween(text, 'private UploadPreference()', 'private async saveRecommendations(');
  if (upload.length === 0) {
    problems.push(`✗ ${rel}：缺 UploadPreference 区域`);
  } else {
    expectMatch(upload, rel, /Row\(\{ space: 24 \}\) \{/,
      '上传行 gap 24（W:UploadRow.module.css:1-8 `.row{gap:24px}`）', problems);
    expectMatch(upload, rel, /Text\(\$r\('app\.string\.desktop_session_log_upload_title'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(20\)/,
      '上传行标题 14/20（W:UploadRow.module.css:10-13）', problems);
    expectMatch(upload, rel, /Text\(\$r\('app\.string\.desktop_session_log_upload_description'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[\s\S]{0,80}?\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/,
      '上传行说明 12/18 secondary（W:UploadRow.module.css:15-20）', problems);
    expectMatch(upload, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)/,
      '上传行内距 16/16（W:UploadRow.module.css:5-7）', problems);
    expectMatch(upload, rel, /Toggle\(\{ type: ToggleType\.Switch, isOn: getBoolean\(this\.uploadDocument\?\.value, 'enabled'\) === true \}\)\.systemMaterial\(controlMaterial\(\)\)/,
      '上传行开关与材质保留', problems);
  }

  const coding = sliceBetween(text, 'private codingToolsRow()', 'diagnosticsEntry()');
  if (coding.length === 0) {
    problems.push(`✗ ${rel}：缺 codingToolsRow 区域`);
  } else {
    expectMatch(coding, rel, /Row\(\{ space: Sp\.XL \}\) \{/,
      'Show coding view 行 gap 24（W:DeveloperToolsRow.module.css:5）', problems);
    expectMatch(coding, rel, /fontSize\(Fs\.SECONDARY\)\.lineHeight\(20\)/,
      'Show coding view 标题 14/20（W:DeveloperToolsRow.module.css:11）', problems);
    expectMatch(coding, rel, /fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
      'Show coding view 说明 12/18（W:DeveloperToolsRow.module.css:17）', problems);
    expectMatch(coding, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)/,
      'Show coding view 内距 16/16', problems);
    expectMatch(coding, rel, /\.border\(\{ width: \{ bottom: this\.displayRowAfterCodingTools\(\) \? 0\.5 : 0 \},/,
      'Show coding view 条件底线保留', problems);
  }

  const version = sliceBetween(text, 'private VersionReadouts()', 'private displayGroupVisible()');
  if (version.length === 0) {
    problems.push(`✗ ${rel}：缺 VersionReadouts 区域`);
  } else {
    expectMatch(version, rel, /\.key\('desktopGeneralAppVersion'\)/,
      'app 版本行键保留', problems);
    expectMatch(version, rel, /\.key\('desktopGeneralCoreVersion'\)/,
      'core 版本行键保留（fork 增补）', problems);
    expectExact(version, rel, /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/g, 2,
      '版本行 14/22（W:CurrentVersionRow.module.css:1-7）', problems);
    expectMatch(version, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)/,
      '版本行内距 16/16', problems);
  }

  // PreferenceRow 路由保留（链接 / 性能偏好行）。
  expectMatch(text, rel, /preferenceRow: item\.key === 'ui-chat\.linkOpening' \|\| item\.key === 'ui-chat\.performanceUsage',/,
    '通用循环 preferenceRow 判定保留（仅 linkOpening / performanceUsage）', problems);
  expectMatch(text, rel, /DesktopTranscriptPreferences\(\{ items: group\.items, rowGutter: this\.rowGutter, onPickChoice: this\.onPickChoice \}\)/,
    '工作步骤三行 PreferenceRow 保留', problems);
}

/** F. `DesktopShortcutSettingsRow` 行度量。 */
function checkShortcutRow(texts, problems) {
  const rel = FILES.shortcut;
  const text = texts.shortcut;
  if (text.length === 0) return;
  const row = sliceBetween(text, 'export struct DesktopShortcutSettingsRow', null);
  if (row.length === 0) {
    problems.push(`✗ ${rel}：缺 DesktopShortcutSettingsRow 组件`);
    return;
  }
  expectMatch(row, rel, /Row\(\{ space: 8 \}\) \{/,
    '快捷键行 gap 8（W:Reference.module.css:1-6 `.setting{gap:8px}`）', problems);
  expectMatch(row, rel, /Column\(\{ space: 4 \}\)[\s\S]{0,520}?\}\.layoutWeight\(1\)\.padding\(\{ right: 48 \}\)\.alignItems\(HorizontalAlign\.Start\)/,
    '快捷键文本列 gap 4 + 右 48 沟槽（W:Reference.module.css:13-20 `.settingText`）', problems);
  expectMatch(row, rel, /Text\(desktopShortcutText\(this\.locale, 'settings'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    '快捷键标题 14/22（W:Reference.module.css:21-25 `.settingTitle`）', problems);
  expectMatch(row, rel, /Text\(desktopShortcutText\(this\.locale, 'description'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)[\s\S]{0,80}?\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
    '快捷键说明 12/18 tertiary（W:Reference.module.css:26-31）', problems);
  expectMatch(row, rel, /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\) \{\s*\n\s*Text\(desktopShortcutText\(this\.locale, 'view'\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    '快捷键按钮文字 14/22（W:Reference.module.css:32-50 `.button`）', problems);
  expectMatch(row, rel, /\.key\('desktopSettingsEditShortcuts'\)\.height\(36\)\.constraintSize\(\{ minWidth: 90, maxWidth: 280 \}\)\.padding\(\{ left: 14, right: 14 \}\)/,
    '快捷键按钮 36 / minW90 / maxW280 / 0 14（W:Reference.module.css:32-50）', problems);
  expectMatch(row, rel,
    /\.borderRadius\(Radius\.M\)\s*\.backgroundColor\(this\.hovered \? \$r\('app\.color\.desktop_surface_hover'\) : \$r\('app\.color\.composer_selector_fill'\)\)/,
    '快捷键按钮使用 radius-md、模块背景和原版悬停色', problems);
  expectMatch(row, rel, /\.hoverEffect\(HoverEffect\.None\)\s*\.onHover\(\(hovered: boolean\): void => \{ this\.hovered = hovered; \}\)/,
    '快捷键按钮悬停底色应由组件控制', problems);
  expectMatch(row, rel, /\.accessibilityText\(desktopShortcutText\(this\.locale, 'view'\)\)/,
    '快捷键按钮无障碍文本保留', problems);
  expectMatch(row, rel, /\.onClick\(this\.onOpen\)/,
    '快捷键按钮打开回调保留', problems);
  expectMatch(row, rel, /\.width\('100%'\)\.constraintSize\(\{ minHeight: 60 \}\)\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.border\(\{ width: \{ bottom: this\.divider \? 0\.5 : 0 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/,
    '快捷键行 minH60 / 内距 16 / 条件底线 l2（W:Reference.module.css:7-12）', problems);
}

/** G. `DesktopLanguagePreference` 行度量（选择器与重置/只读扩展不回退）。 */
function checkLanguageRow(texts, problems) {
  const rel = FILES.language;
  const text = texts.language;
  if (text.length === 0) return;
  const row = text.indexOf('private LanguageMenu(') >= 0
    ? text.slice(text.indexOf('private LanguageMenu(')) : text;
  expectMatch(row, rel, /Row\(\{ space: 8 \}\) \{/,
    '语言行 gap 8（W:LanguageRow.module.css:4-10）', problems);
  expectMatch(row, rel,
    /Text\(this\.title\(\)\)\.key\('desktopLanguagePreferenceTitle'\)\.fontSize\(Fs\.SECONDARY\)\s*\n?\s*\.lineHeight\(22\)/,
    '语言行标题 14/22（W:LanguageRow.module.css:29-34 `.title`）', problems);
  expectMatch(row, rel, /\.layoutWeight\(1\)\.padding\(\{ right: this\.rowGutter \}\)/,
    '语言行文本列响应式 沟槽（W:LanguageRow.module.css:12-19 `.rowText`）', problems);
  expectMatch(row, rel, /\.key\(LANGUAGE_BUTTON_ID\)\.id\(LANGUAGE_BUTTON_ID\)\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/,
    '语言选择器 36 / 左 14 / 右 12+14+14 / radius-md（W:LanguageRow.module.css:37-57）', problems);
  expectMatch(row, rel, /Text\(this\.valueLabel\(\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    '语言选择器文字 14/22（同 `.selector`）', problems);
  expectMatch(row, rel, /\.width\('100%'\)\.padding\(\{ top: 16, bottom: 16 \}\)\s*\n\s*\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
    '语言行内距 16/16 + 0.5 底线 l2 保留（W:LanguageRow.module.css:4-10，R55-1 B-05）', problems);
  // fork 扩展（门禁 check-language-presets-a11y / check-language-reset-display 锁定）：不得删设置交互。
  expectMatch(row, rel, /Text\(\$r\('app\.string\.desktop_transcript_readonly'\)\)/,
    '语言行只读说明（fork 扩展，不回退删除）', problems);
  expectMatch(row, rel, /Text\(\$r\('app\.string\.action_reset'\)\)/,
    '语言行重置动作（fork 扩展，check-language-presets-a11y 锁定）', problems);
  expectMatch(row, rel, /\.onResetSetting\(this\.item\.key\);/,
    '语言重置回写保留', problems);
  expectMatch(row, rel, /\.onClick\(\(\): void => \{ this\.togglePicker\(false\); \}\)/,
    '语言选择器点击打开保留', problems);
}

function replayTranscriptSelectors(source) {
  const methods = sliceBetween(source, 'private writable()', 'private pickerMatchesItem(');
  const handler = source.match(/\.onHover\((.+)\)/)[1];
  const Row = runInNewContext(stripTypeScriptTypes('(class Row { ' + methods +
    ' hover(inside: boolean) { (' + handler + ')(inside); } })'), { $r: name => name });
  const row = new Row();
  row.control = { choices: [{ value: 'standard' }] };
  row.item = { hostWritable: true, readOnly: false, choices: [{ value: 'standard' }] };
  const idle = 'app.color.composer_selector_fill';
  assert.equal(row.selectorFill(), idle);
  row.hover(true);
  assert.equal(row.selectorFill(), 'app.color.desktop_surface_hover');
  row.item.hostWritable = false;
  assert.equal(row.selectorFill(), idle);
  row.item.hostWritable = true;
  row.item.readOnly = true;
  assert.equal(row.selectorFill(), idle);
  row.item.readOnly = false;
  row.item.choices[0].value = 'unsupported';
  assert.equal(row.selectorFill(), idle);
  row.hover(false);
  row.item.choices[0].value = 'standard';
  assert.equal(row.selectorFill(), idle);

  assert.ok(source.includes('rowGutter: this.rowGutter'));
}

/** H. 已对齐的 `DesktopTranscriptPreferences` 行不回退。 */
function checkTranscriptRowsUnchanged(texts, problems) {
  const rel = FILES.transcript;
  const text = texts.transcript;
  if (text.length === 0) return;
  try { replayTranscriptSelectors(text); } catch (error) { problems.push('工作步骤选择器回放失败 ' + error.message); }
  expectMatch(text, rel, /\.padding\(\{ right: this\.rowGutter \}\)/, '工作步骤窄屏沟槽', problems);
  expectMatch(text, rel, /\.backgroundColor\(this\.selectorFill\(\)\)\.stateEffect\(false\)/, '工作步骤交互色', problems);
  expectMatch(text, rel, /\.bindPopup\(this\.pickerOpen, this\.popupOptions\(\)\)\.hoverEffect\(HoverEffect\.None\)/,
    '工作步骤禁用系统灰色悬停', problems);
  expectMatch(text, rel, /Row\(\{ space: 8 \}\) \{/,
    '工作步骤行 gap 8（W:PreferenceRow.module.css:3-9）', problems);
  expectMatch(text, rel, /\.padding\(\{ top: 16, bottom: 16 \}\)/,
    '工作步骤行内距 16/16', problems);
  expectMatch(text, rel, /\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
    '工作步骤标题 14/22', problems);
  expectMatch(text, rel, /\.fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/,
    '工作步骤说明 12/18', problems);
  expectMatch(text, rel, /\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/,
    '工作步骤选择器 36 / 14·40 / radius-md', problems);
  expectMatch(text, rel, /\.borderWidth\(\{ bottom: this\.divider \? 0\.5 : 0 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l2'\)\)/,
    '工作步骤行条件底线 l2', problems);
}

function judge(root) {
  const { texts, problems } = loadSources(root);
  checkPreferenceRowDecorations(texts, problems);
  checkBusySendRow(texts, problems);
  checkGeneralSettingMetrics(texts, problems);
  checkSettingsGeneral(texts, problems);
  checkShortcutRow(texts, problems);
  checkLanguageRow(texts, problems);
  checkTranscriptRowsUnchanged(texts, problems);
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

function replaceOnce(text, from, to) {
  const at = text.indexOf(from);
  if (at < 0) return text;
  return text.slice(0, at) + to + text.slice(at + from.length);
}

function selfTest(sourceRoot) {
  const baseline = judge(sourceRoot);
  if (baseline.length) throw Error(baseline.join('\n'));
  const mutants = [
    { name: '悬停重复创建材质', fileKey: 'row',
      mutate: text => replaceOnce(text, '.systemMaterial(this.rowMaterial)', '.systemMaterial(controlMaterial())') },
    { name: '浅色选择框悬停底色被覆盖', fileKey: 'row',
      mutate: text => replaceOnce(text, "return $r('app.color.desktop_surface_hover');", "return $r('app.color.composer_selector_fill');") },
    { name: '窄屏文本列保留大沟槽', fileKey: 'row',
      mutate: text => replaceOnce(text, 'this.narrowSelector ? 16 : 48', 'this.narrowSelector ? 48 : 48') },
    { name: '已禁用菜单仍可回写', fileKey: 'row',
      mutate: text => replaceOnce(text, 'this.choiceWritable(choice.value)', 'true') },
    { name: '离场未解绑宽度监听', fileKey: 'row',
      mutate: text => replaceOnce(text, "this.selectorMedia?.off('change', this.onSelectorWidth);", '') },
    {
      name: '① 本地来源徽标丢掉 !preferenceRow 守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        'if (!this.preferenceRow && this.item.origin === SettingOrigin.LOCAL)',
        'if (this.item.origin === SettingOrigin.LOCAL)'),
    },
    {
      name: '② 「已覆盖」徽标丢掉 !preferenceRow 守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        'if (!this.preferenceRow && this.item.userSet)',
        'if (this.item.userSet)'),
    },
    {
      name: '③ 重启提示丢掉 !preferenceRow 守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        'if (!this.preferenceRow && !this.item.appliesLive)',
        'if (!this.item.appliesLive)'),
    },
    {
      name: '④ 只读原因丢掉 !preferenceRow 守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        'if (!this.preferenceRow && this.item.readOnly)',
        'if (this.item.readOnly)'),
    },
    {
      name: '⑤ 重置文字链丢掉 !preferenceRow 守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        'if (!this.preferenceRow && this.item.userSet && this.item.hostWritable && !this.item.readOnly)',
        'if (this.item.userSet && this.item.hostWritable && !this.item.readOnly)'),
    },
    {
      name: '⑥ 删掉 fields 行的本地来源徽标本体',
      fileKey: 'row',
      mutate: (text) => text.replace(/Text\(\$r\('app\.string\.settings_machine_local'\)\)/, "Text('')"),
    },
    {
      name: '⑦ busyEnter 选择器文字丢掉 22 行高',
      fileKey: 'row',
      mutate: (text) => text.replace(/Text\(this\.busySendLabel\(this\.busySendValue\(\)\)\)\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/,
        'Text(this.busySendLabel(this.busySendValue())).fontSize(Fs.SECONDARY)'),
    },
    {
      name: '⑧ busyEnter 行内距回 12',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        ".key('desktopBusySendPreference').width('100%').padding({ top: 16, bottom: 16 })",
        ".key('desktopBusySendPreference').width('100%').padding({ top: 12, bottom: 12 })"),
    },
    {
      name: '⑨ busyEnter 说明丢掉 18 行高',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        "Text($r('app.string.desktop_busy_send_description')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: PreferenceRow `.desc` 12/18（W:PreferenceRow.module.css:35-40）",
        "Text($r('app.string.desktop_busy_send_description')).fontSize(Fs.CAPTION)"),
    },
    {
      name: '⑩ GeneralSetting PreferenceRow 内距回 12',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        '.padding({ top: this.preferenceRow ? 16 : 12, bottom: this.preferenceRow ? 16 : 12 })',
        '.padding({ top: this.preferenceRow ? 12 : 12, bottom: this.preferenceRow ? 12 : 12 })'),
    },
    {
      name: '⑪ GeneralSetting PreferenceRow 文本列丢 48 沟槽',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text,
        '.padding({ right: this.preferenceRow ? this.selectorGutter() : 0 })',
        '.padding({ right: this.preferenceRow ? 0 : 0 })'),
    },
    {
      name: '⑫ fields CHOICE 盒高度回 32',
      fileKey: 'row',
      mutate: (text) => text.replace(/\.constraintSize\(\{ minWidth: 96, maxWidth: 240, minHeight: 34 \}\)/,
        '.constraintSize({ minWidth: 96, maxWidth: 240, minHeight: 32 })'),
    },
    {
      name: '⑬ 上传行 gap 回 12',
      fileKey: 'general',
      mutate: (text) => replaceOnce(text,
        "Row({ space: 24 }) {\n      Column({ space: 4 }) {\n        Text($r('app.string.desktop_session_log_upload_title'))",
        "Row({ space: 12 }) {\n      Column({ space: 4 }) {\n        Text($r('app.string.desktop_session_log_upload_title'))"),
    },
    {
      name: '⑭ 快捷键行 gap 回 12',
      fileKey: 'shortcut',
      mutate: (text) => replaceOnce(text,
        'Row({ space: 8 }) {\n      Column({ space: 4 }) {\n        // E2 D-M2：标题 14/22',
        'Row({ space: 12 }) {\n      Column({ space: 4 }) {\n        // E2 D-M2：标题 14/22'),
    },
    {
      name: '⑮ 快捷键文本列丢 48 沟槽',
      fileKey: 'shortcut',
      mutate: (text) => replaceOnce(text,
        '}.layoutWeight(1).padding({ right: 48 }).alignItems(HorizontalAlign.Start)',
        '}.layoutWeight(1).alignItems(HorizontalAlign.Start)'),
    },
    {
      name: '⑯ 快捷键按钮丢 maxWidth 280',
      fileKey: 'shortcut',
      mutate: (text) => replaceOnce(text,
        ".constraintSize({ minWidth: 90, maxWidth: 280 })",
        ".constraintSize({ minWidth: 90 })"),
    },
    {
      name: '快捷键入口恢复常驻底色',
      fileKey: 'shortcut',
      mutate: (text) => replaceOnce(text,
        "this.hovered ? $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill')",
        "$r('app.color.composer_selector_fill')"),
    },
    {
      name: '⑰ 快捷键按钮文字丢 22 行高',
      fileKey: 'shortcut',
      mutate: (text) => replaceOnce(text,
        "Text(desktopShortcutText(this.locale, 'view')).fontSize(Fs.SECONDARY).lineHeight(22)",
        "Text(desktopShortcutText(this.locale, 'view')).fontSize(Fs.SECONDARY)"),
    },
    {
      name: '⑱ 语言行标题丢 22 行高',
      fileKey: 'language',
      mutate: (text) => text.replace(
        /(key\('desktopLanguagePreferenceTitle'\)\.fontSize\(Fs\.SECONDARY\)\r?\n\s+)\.lineHeight\(22\)/,
        '$1'),
    },
    {
      name: '⑲ 语言行文本列丢响应式 沟槽',
      fileKey: 'language',
      mutate: (text) => replaceOnce(text,
        '}.layoutWeight(1).padding({ right: this.rowGutter })',
        '}.layoutWeight(1)'),
    },
    {
      name: '⑳ 语言行删掉重置动作（删设置交互）',
      fileKey: 'language',
      mutate: (text) => text.replace(/Text\(\$r\('app\.string\.action_reset'\)\)/g, "Text('')"),
    },
    {
      name: '工作步骤默认灰色高亮', fileKey: 'transcript',
      mutate: text => text.replace('HoverEffect.None', 'HoverEffect.Auto')
    },
    {
      name: '工作步骤只读时仍高亮', fileKey: 'transcript',
      mutate: text => text.replace('this.hovered && this.writable()', 'this.hovered')
    },
    {
      name: '工作步骤窄屏沟槽过宽', fileKey: 'transcript',
      mutate: text => text.replace('right: this.rowGutter', 'right: 48')
    },
    {
      name: '工作步骤选择器右内距回 38', fileKey: 'transcript',
      mutate: text => replaceOnce(text, 'padding({ left: 14, right: 40 })', 'padding({ left: 14, right: 38 })')
    },
    {
      name: '㉑ 工作步骤行标题丢 22 行高',
      fileKey: 'transcript',
      mutate: (text) => replaceOnce(text,
        'Text(this.control.title).fontSize(Fs.SECONDARY).lineHeight(22)',
        'Text(this.control.title).fontSize(Fs.SECONDARY)'),
    },
    {
      name: '㉒ 语言行底线回 system comp_divider（W:LanguageRow.module.css border-l2）',
      fileKey: 'language',
      mutate: (text) => replaceOnce(text,
        "app.color.desktop_hairline_l2",
        'sys.color.comp_divider'),
    },
    {
      name: '㉓ fields TOGGLE 丢掉禁用态绑定',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text, 'isEnabled: !this.item.readOnly,', 'isEnabled: true,'),
    },
    {
      name: '㉔ fields TOGGLE 丢可访问名',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text, 'accessibilityLabel: this.labelOf(this.item),', "accessibilityLabel: '',"),
    },
    {
      name: '㉕ fields TOGGLE 丢同值回显守卫',
      fileKey: 'row',
      mutate: (text) => replaceOnce(text, 'if (on === this.item.boolValue) { return; }', 'if (false) { return; }'),
    },
    {
      name: '㉖ 共享开关材质态失真（固定关档）',
      fileKey: 'controls',
      mutate: (text) => replaceOnce(text, 'toggleMaterial(this.checked, this.isDark())', 'toggleMaterial(false, this.isDark())'),
    },
    {
      name: '㉗ 共享开关禁用态失效',
      fileKey: 'controls',
      mutate: (text) => replaceOnce(text, '.enabled(this.isEnabled)', '.enabled(true)'),
    },
    {
      name: '㉘ 共享开关回调绕过禁用守卫',
      fileKey: 'controls',
      mutate: (text) => replaceOnce(text, 'if (!this.isEnabled) { return; }', ''),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-settings-row-metrics-'));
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
  console.log('# 设置通用行度量与 PreferenceRow 装饰收口门禁');
  console.log(`根目录：${root}\n`);
  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：PreferenceRow 装饰已隔离、通用行度量与 WebUI CSS 真值同档、fields 行能力保留。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 CSS file:line 原值改回；本门禁只到静态口径，不等于真机像素验收。');
    process.exitCode = 1;
  }
}
