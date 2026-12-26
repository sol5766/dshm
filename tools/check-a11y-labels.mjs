#!/usr/bin/env node
/**
 * 门禁：设置 / Provider / Cloud / 语音无障碍标签与动态播报（2026-12-17 第 7 轮 任务 2）。
 *
 * 事实依据（第 6 轮焦点/无障碍 remaining 审计 6/11/12/13/14/15）：
 *   - SettingsPlugins.ets：安装/兼容输入无可访问名，风险确认 Toggle 无标签，installMsg/compatMsg 无播报；
 *   - SettingsUsage.ets：刷新是裸 Text.onClick；SettingsPane.ets：紧凑 tabChip 是裸 Text+onClick；
 *   - DesktopTimelineSettings.ets：输入框缺可访问名、两处「重置提示词」读屏同名、错误/保存态无播报；
 *   - Provider/Cloud 表单：key 错误、目录错误、恢复结果、推荐偏好保存失败缺播报/关联；
 *   - 语音设置：Selector 缺字段名，准备步骤展开钮缺展开态，麦克风/准备错误缺播报。
 *
 * WebUI 真源：
 *   - dsh-client-ui-settings-general/src/client/SettingsRoot.tsx（导航/页签为 `<button>`）
 *   - dsh-timeline/src/client/Settings.tsx:219-230（role=status）、:353-363（aria-invalid）、
 *     :369-373（role=alert）、:514-533/:551-559（textarea aria-label）、:541-547（重置动作区分 taskPrompt）
 *   - dsh-experimental-client-ui-voice-input/src/client/PreparationCard.tsx:102-105（展开/收起）、
 *     :111-118（步骤）、:123（select aria-label）、:141/:197（role=alert）
 *   - dsh-experimental-client-ui-voice-input/src/client/MicrophonePicker.tsx:125-138（label + role=alert）
 *
 * 范围边界：只到静态源码口径，不等于真机读屏验收；不涉及 `ImmersiveMaterialKit` / `dialogMaterial()`。
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 * 用法：
 *   node tools/check-a11y-labels.mjs
 *   node tools/check-a11y-labels.mjs --root <仓库根目录>
 *   node tools/check-a11y-labels.mjs --self-test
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
  plugins: 'entry/src/main/ets/view/SettingsPlugins.ets',
  controls: 'platform/src/main/ets/ui/ImmersiveControls.ets',
  usage: 'entry/src/main/ets/view/SettingsUsage.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  deepSeek: 'entry/src/main/ets/view/DesktopDeepSeekProvider.ets',
  secret: 'entry/src/main/ets/view/DesktopProviderSecret.ets',
  models: 'entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets',
  recommendation: 'entry/src/main/ets/desktop/DesktopRecommendationPreference.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelineSettings.ets',
  voice: 'entry/src/main/ets/desktop/DesktopVoiceSettings.ets',
  voicePrep: 'entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets',
  voiceMic: 'entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets',
  cloud: 'entry/src/main/ets/desktop/DesktopCloudSyncRestore.ets',
  baseStrings: 'entry/src/main/resources/base/element/string.json',
  enStrings: 'entry/src/main/resources/en_US/element/string.json',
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

/** 取 `startMarker` 到 `endMarker` 之间的源码；任一缺失返回空串。 */
function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

/** 判断源码中某 @Watch('name') 是否挂到目标状态字段上。 */
function watched(text, watcher, fieldPattern) {
  const re = new RegExp(`@Watch\\('${watcher}'\\)[^\\n]*${fieldPattern.source}`);
  return re.test(text);
}

function judge(root) {
  const { texts, problems } = loadSources(root);

  /* ── 1. SettingsPlugins.ets ─────────────────────────────────────────── */
  {
    const t = texts.plugins;
    const rel = FILES.plugins;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/,
        '共享 focusBox 导入', problems);
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(t, rel,
        /TextInput\(\{ text: this\.installSpecInput[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.desktop_settings_plugins_install_title'\)\)/,
        '安装输入可访问名（复用安装标题 key）', problems);
      expectMatch(t, rel,
        /TextInput\(\{ text: this\.compatPkgInput[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.desktop_settings_compat_title'\)\)/,
        '兼容豁免输入可访问名（复用豁免标题 key）', problems);
      expectMatch(t, rel, /import \{ ImmersiveSwitch \} from 'platform';/,
        '风险确认共享开关导入', problems);
      expectMatch(t, rel,
        /ImmersiveSwitch\(\{\s*isOn: this\.compatAcceptRisk,\s*accessibilityLabel: this\.resText\(\$r\('app\.string\.desktop_settings_compat_risk_confirm'\)\),\s*focusBoxStyle: desktopFocusBox\(\),\s*onChange: \(isOn: boolean\): void => \{\s*this\.compatAcceptRisk = isOn;\s*\}\s*\}\)/,
        '风险确认使用共享 ImmersiveSwitch（复用风险确认 key 解析可访问名 / 焦点环 / 回调）', problems);
      expectCount(t, rel, /\.focusBox\(desktopFocusBox\(\)\)/g, 3,
        '安装/授予/撤销按钮共享 focusBox', problems);
      expectMatch(t, rel, /private announceMessage\(message: string\): void \{[\s\S]{0,520}?announceForAccessibilityNotInterrupt/,
        '结果文案使用 announceForAccessibilityNotInterrupt 动态播报', problems);
      if (!watched(t, 'installMessageChanged', /installMsg/)) {
        problems.push(`✗ ${rel}：installMsg 未挂 @Watch('installMessageChanged')`);
      }
      if (!watched(t, 'compatMessageChanged', /compatMsg/)) {
        problems.push(`✗ ${rel}：compatMsg 未挂 @Watch('compatMessageChanged')`);
      }
      expectMatch(t, rel,
        /private installMessageChanged\(\): void \{[\s\S]{0,320}?this\.installMsg === this\.lastInstallAnnounced[\s\S]{0,160}?this\.announceMessage\(this\.installMsg\)/,
        'installMsg 单次去重播报', problems);
      expectMatch(t, rel,
        /private compatMessageChanged\(\): void \{[\s\S]{0,320}?this\.compatMsg === this\.lastCompatAnnounced[\s\S]{0,160}?this\.announceMessage\(this\.compatMsg\)/,
        'compatMsg 单次去重播报', problems);
    }
  }

  /* ── 1b. 共享沉浸光感开关：渲染节点的可访问名 / 开合态 / 焦点 / 键盘 ── */
  {
    const t = texts.controls;
    const rel = FILES.controls;
    if (t.length > 0) {
      expectMatch(t, rel, /@Prop accessibilityLabel: string = '';/, '共享开关可访问名使用已解析 string', problems);
      const enhanced = sliceBetween(t, 'if (this.accessibleFocus()) {', '} else {');
      if (enhanced.length === 0) {
        problems.push(`✗ ${rel}：缺带可访问名开关的渲染分支`);
      } else {
        expectMatch(enhanced, rel, /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/,
          '渲染开关走共享 toggleMaterial（开厚/关薄）', problems);
        expectMatch(enhanced, rel, /\.opacity\(this\.isEnabled \? 1 : 0\.45\)\s*\n\s*\.enabled\(this\.isEnabled\)/,
          '渲染开关禁用态绑定 isEnabled', problems);
        expectMatch(enhanced, rel, /\.accessibilityRole\(AccessibilityRoleType\.SWITCH\)/,
          '渲染开关 SWITCH 角色', problems);
        expectMatch(enhanced, rel, /\.accessibilityText\(this\.accessibilityLabel\)/,
          '渲染开关把可访问名落到实际节点', problems);
        expectMatch(enhanced, rel, /\.accessibilityChecked\(this\.checked\)/,
          '渲染开关暴露开/关状态', problems);
        expectMatch(enhanced, rel, /\.focusable\(this\.isEnabled\)\s*\n\s*\.tabIndex\(this\.isEnabled \? 0 : -1\)\s*\n\s*\.focusBox\(this\.focusBoxStyle !== undefined \? this\.focusBoxStyle : defaultSwitchFocusBox\(\)\)\s*\n\s*\.focusOnTouch\(false\)/,
          '渲染开关键盘焦点链（focusable / tabIndex / 焦点环）', problems);
        expectMatch(enhanced, rel, /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.handleSwitchKey\(event\)\)/,
          '渲染开关接入键盘激活', problems);
        expectMatch(enhanced, rel,
          /\.onClick\(\(event: ClickEvent\): void => \{\s*\n\s*if \(event\.source === SourceType\.KEY\) \{ return; \}\s*\n\s*this\.toggle\(\);\s*\n\s*\}\)/,
          '渲染开关点击不重复触发键盘激活', problems);
      }
      const keyBlock = sliceBetween(t, 'private handleSwitchKey(event: KeyEvent): boolean {', 'private accentSolid()');
      if (keyBlock.length === 0) {
        problems.push(`✗ ${rel}：缺键盘激活处理`);
      } else {
        expectMatch(keyBlock, rel, /if \(!this\.isEnabled \|\| event\.type !== KeyType\.Down\) \{ return false; \}/,
          '键盘仅 Down 且禁用不触发', problems);
        expectMatch(keyBlock, rel, /KeyCode\.KEYCODE_SPACE[\s\S]{0,80}?KeyCode\.KEYCODE_ENTER[\s\S]{0,80}?KeyCode\.KEYCODE_NUMPAD_ENTER/,
          'Space / Enter / 小键盘 Enter 激活', problems);
        expectMatch(keyBlock, rel, /event\.stopPropagation\(\);\s*\n\s*this\.toggle\(\);\s*\n\s*return true;/,
          '键盘激活消费事件且返回已处理', problems);
        const calls = (keyBlock.match(/this\.toggle\(\);/g) ?? []).length;
        if (calls !== 1) {
          problems.push(`✗ ${rel}：键盘激活应只切换一次（实际 this.toggle() ${calls} 次）`);
        }
      }
      const toggleBlock = sliceBetween(t, 'private toggle(): void {', 'private handleSwitchKey(');
      expectMatch(toggleBlock, rel, /if \(!this\.isEnabled\) \{ return; \}\s*\n\s*this\.checked = !this\.checked;\s*\n\s*this\.onChange\(this\.checked\);/,
        '统一激活入口（禁用守卫 + onChange 回调）', problems);
      const legacy = sliceBetween(t, '} else {', '\n  }\n}\n\n/** 沉浸光感勾选框');
      expectMatch(legacy, rel, /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/,
        '默认开关呼叫方仍走共享材质', problems);
      expectMatch(legacy, rel, /\.onClick\(\(\) => \{\s*\n\s*this\.toggle\(\);\s*\n\s*\}\)/,
        '默认开关呼叫方点击仍走统一入口', problems);
    }
  }

  /* ── 2. SettingsUsage.ets 刷新键盘激活 ──────────────────────────────── */
  {
    const t = texts.usage;
    const rel = FILES.usage;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/,
        '共享 focusBox 导入', problems);
      expectMatch(t, rel,
        /Text\(\$r\('app\.string\.desktop_usage_refresh'\)\)[\s\S]{0,640}?\.onClick\(\(\): void => this\.load\(\)\)[\s\S]{0,520}?\.focusable\(true\)[\s\S]{0,160}?\.focusBox\(desktopFocusBox\(\)\)/,
        '刷新可聚焦 + focusBox', problems);
      expectMatch(t, rel, /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)/,
        '刷新按钮角色', problems);
      expectMatch(t, rel,
        /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)[\s\S]{0,520}?\.onKeyEvent\(\(event: KeyEvent\): boolean => \{[\s\S]{0,220}?KeyCode\.KEYCODE_ENTER \|\| event\.keyCode === KeyCode\.KEYCODE_SPACE[\s\S]{0,120}?this\.load\(\);/,
        '刷新 Enter/Space 键盘激活', problems);
    }
  }

  /* ── 3. SettingsPane.ets 紧凑页签 ───────────────────────────────────── */
  {
    const t = texts.pane;
    const rel = FILES.pane;
    if (t.length > 0) {
      const at = t.indexOf('tabChip(key: string, label: ResourceStr)');
      const end = at >= 0 ? t.indexOf('\n  }', at) : -1;
      const chip = at >= 0 && end > at ? t.slice(at, end) : '';
      if (chip.length === 0) {
        problems.push(`✗ ${rel}：找不到 tabChip 构建函数（锚点漂移？）`);
      } else {
        expectMatch(chip, rel,
          /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(label\)/,
          'tabChip 改用 Button（按钮角色与原生键盘激活）', problems);
        expectMatch(chip, rel, /\.focusBox\(desktopFocusBox\(\)\)/, 'tabChip 共享 focusBox', problems);
        expectMatch(chip, rel, /\.focusOnTouch\(false\)/, 'tabChip focusOnTouch(false)', problems);
        expectMatch(chip, rel, /\.accessibilitySelected\(this\.section === key\)/, 'tabChip 选中态', problems);
        expectMatch(chip, rel, /this\.onSelectSection\(key\);/, 'tabChip 原回调保留', problems);
      }
    }
  }

  /* ── 4. DesktopTimelineSettings.ets ─────────────────────────────────── */
  {
    const t = texts.timeline;
    const rel = FILES.timeline;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(t, rel,
        /TextInput\(\{ text: String\(this\.value\('reminderIterations'\)\) \}\)[\s\S]{0,260}?\.accessibilityText\(\$r\('app\.string\.desktop_timeline_reminder'\)\)/,
        '提醒输入框可访问名', problems);
      expectMatch(t, rel,
        /TextArea\(\{ text: this\.selectedPrompt\(\)[\s\S]{0,520}?\.accessibilityText\(this\.level < 0 \? \$r\('app\.string\.desktop_timeline_global_prompt'\) :\s*\n?\s*\$r\('app\.string\.desktop_timeline_level_prompt'\)\)/,
        '摘要提示词输入可访问名（区分全局/层级）', problems);
      expectMatch(t, rel,
        /TextArea\(\{ text: String\(this\.value\('taskPrompt'\)\) \}\)[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.desktop_timeline_task_prompt'\)\)/,
        '任务提示词输入可访问名', problems);
      expectMatch(t, rel,
        /\.key\('desktopTimelineResetSummaryPrompt'\)[\s\S]{0,360}?\.accessibilityDescription\(this\.level < 0 \? \$r\('app\.string\.desktop_timeline_global_prompt'\) :\s*\n?\s*\$r\('app\.string\.desktop_timeline_level_prompt'\)\)/,
        '摘要提示词重置钮读屏可区分（全局/层级）', problems);
      expectMatch(t, rel,
        /\.key\('desktopTimelineResetTaskPrompt'\)[\s\S]{0,300}?\.accessibilityDescription\(\$r\('app\.string\.desktop_timeline_task_prompt'\)\)/,
        '任务提示词重置钮读屏可区分', problems);
      if (!watched(t, 'feedbackChanged', /conflict/)) {
        problems.push(`✗ ${rel}：conflict 未挂 @Watch('feedbackChanged')`);
      }
      if (!watched(t, 'feedbackChanged', /saved/)) {
        problems.push(`✗ ${rel}：saved 未挂 @Watch('feedbackChanged')`);
      }
      if (!watched(t, 'feedbackChanged', /error/)) {
        problems.push(`✗ ${rel}：error 未挂 @Watch('feedbackChanged')`);
      }
      expectMatch(t, rel,
        /private feedbackChanged\(\): void \{[\s\S]{0,520}?if \(key === this\.lastFeedback\) \{ return; \}[\s\S]{0,120}?this\.announce\(message\)/,
        '错误/冲突/保存态单次去重播报', problems);
      expectMatch(t, rel, /announceForAccessibilityNotInterrupt/, '使用官方 announce 事件', problems);
    }
  }

  /* ── 5. DesktopDeepSeekProvider.ets / DesktopProviderSecret.ets ─────── */
  {
    const t = texts.deepSeek;
    const rel = FILES.deepSeek;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      if (!watched(t, 'noticeChanged', /notice/)) {
        problems.push(`✗ ${rel}：notice 未挂 @Watch('noticeChanged')`);
      }
      if (!watched(t, 'keyDraftChanged', /keyDraft/)) {
        problems.push(`✗ ${rel}：keyDraft 未挂 @Watch('keyDraftChanged')`);
      }
      expectMatch(t, rel,
        /private keyDraftChanged\(\): void \{[\s\S]{0,360}?deepSeekApiKeyProblem\(this\.keyDraft\)[\s\S]{0,260}?this\.announce\(this\.keyProblem\(\)\)/,
        'key 校验错误单次播报', problems);
      expectMatch(t, rel,
        /private noticeChanged\(\): void \{[\s\S]{0,380}?if \(key === this\.lastNotice\) \{ return; \}[\s\S]{0,120}?this\.announce\(this\.notice\)/,
        '状态/错误文案单次播报', problems);
      expectMatch(t, rel,
        /DesktopProviderSecret\(\{[\s\S]{0,320}?errorText: this\.keyProblem\(\),[\s\S]{0,220}?invalid: this\.keyProblem\(\) !== ''/,
        '密钥错误文本传给共享输入', problems);
      expectMatch(t, rel, /\.key\('desktopDeepSeekProviderKeyError'\)/, '密钥错误文本稳定 key', problems);
      expectMatch(t, rel,
        /private keyStatusChanged\(\): void \{[\s\S]{0,640}?this\.announce\(status\)/,
        '凭据移除/替换状态单次播报', problems);
    }
    const s = texts.secret;
    const srel = FILES.secret;
    if (s.length > 0) {
      expectMatch(s, srel, /@Prop errorText: ResourceStr = '';/, 'errorText 关联 prop', problems);
      expectMatch(s, srel,
        /\.accessibilityText\(this\.getUIContext\(\)\.getHostContext\(\)\?\.resourceManager\.getStringSync\(this\.accessibleLabel\.id\) \?\? ''\)[\s\S]{0,120}?\.accessibilityDescription\(this\.errorAssociation\(\)\)/,
        '输入错误挂 accessibilityDescription', problems);
      expectMatch(s, srel,
        /private errorAssociation\(\): string \{[\s\S]{0,140}?if \(!this\.invalid\) \{ return ''; \}[\s\S]{0,220}?return this\.getUIContext\(\)\.getHostContext\(\)\?\.resourceManager\.getStringSync\(this\.errorText\.id\)/,
        'errorAssociation 仅 invalid 时返回错误文本', problems);
    }
  }

  /* ── 6. DesktopDeepSeekModelsEditor.ets ─────────────────────────────── */
  {
    const t = texts.models;
    const rel = FILES.models;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      if (!watched(t, 'catalogChanged', /rows/)) {
        problems.push(`✗ ${rel}：rows 未挂 @Watch('catalogChanged')`);
      }
      if (!watched(t, 'catalogChanged', /overridden/)) {
        problems.push(`✗ ${rel}：overridden 未挂 @Watch('catalogChanged')`);
      }
      expectMatch(t, rel,
        /private catalogChanged\(\): void \{[\s\S]{0,420}?desktopDeepSeekCatalogProblem\(this\.rows\)[\s\S]{0,360}?if \(key === this\.lastCatalogProblem\) \{ return; \}[\s\S]{0,120}?this\.announce\(problem\)/,
        '目录错误单次播报', problems);
      expectMatch(t, rel, /\.key\('desktopDeepSeekModelsError'\)/, '目录错误文本稳定 key 保留', problems);
    }
  }

  /* ── 7. DesktopRecommendationPreference.ets ─────────────────────────── */
  {
    const t = texts.recommendation;
    const rel = FILES.recommendation;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      if (!watched(t, 'saveErrorChanged', /saveError/)) {
        problems.push(`✗ ${rel}：saveError 未挂 @Watch('saveErrorChanged')`);
      }
      expectMatch(t, rel,
        /private saveErrorChanged\(\): void \{[\s\S]{0,720}?this\.saveErrorAnnounced = true;[\s\S]{0,560}?textResourceAnnouncedForAccessibility = \$r\('app\.string\.desktop_recommendations_failed'\)/,
        '保存失败单次播报', problems);
      expectMatch(t, rel,
        /\.key\('desktopRecommendationsToggle'\)\.accessibilityText\(\$r\('app\.string\.desktop_recommendations_title'\)\)[\s\S]{0,160}?\.accessibilityDescription\(this\.toggleErrorDescription\(\)\)/,
        '开关关联保存失败说明', problems);
      expectMatch(t, rel,
        /private toggleErrorDescription\(\): string \{[\s\S]{0,120}?if \(!this\.saveError\) \{ return ''; \}[\s\S]{0,260}?desktop_recommendations_failed/,
        'toggleErrorDescription 仅 saveError 时返回错误文本', problems);
    }
  }

  /* ── 8. 语音设置三件 ────────────────────────────────────────────────── */
  {
    const t = texts.voice;
    const rel = FILES.voice;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(t, rel,
        // R51 F17：Voice Selector 改 WebUI `.preferences select` 几何（h34 / pad 0 10 / r6 / 0.5 hairline 描边 / 去 systemMaterial），字段名链不断。
        // R56 R2-11：`.preferences` 列宽 minmax(120px,280px) + ≤480 单列（narrow 时 width 100% / maxWidth 100%），字段名仍紧随焦点环。
        /}\.key\(key\)\.height\(34\)\.padding\(\{ left: 10, right: 10 \}\)\.borderRadius\(6\)(?:\s*\/\/ token-exempt:[^\n]*)?[\s\S]{0,420}?\.constraintSize\(narrow \? \{ minWidth: 0, maxWidth: '100%' \} : \{ minWidth: 120, maxWidth: 280 \}\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.accessibilityDescription\(label\)/,
        'Selector 字段名（accessibilityDescription）', problems);
      if (!watched(t, 'connectionProblemChanged', /connectionProblem/)) {
        problems.push(`✗ ${rel}：connectionProblem 未挂 @Watch('connectionProblemChanged')`);
      }
      if (!watched(t, 'configurationProblemChanged', /configurationProblem/)) {
        problems.push(`✗ ${rel}：configurationProblem 未挂 @Watch('configurationProblemChanged')`);
      }
      expectMatch(t, rel,
        /private configurationProblemChanged\(\): void \{[\s\S]{0,420}?this\.announceProblem\(this\.configurationProblem\)/,
        '配置保存错误单次播报', problems);
    }
    const p = texts.voicePrep;
    const prel = FILES.voicePrep;
    if (p.length > 0) {
      expectMatch(p, prel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(p, prel,
        /\.key\('desktopVoicePreparationSource-' \+ \(this\.provider\?\.id \?\? ''\)\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.accessibilityDescription\(\$r\('app\.string\.desktop_voice_download_source'\)\)/,
        'SourcePicker 字段名', problems);
      expectMatch(p, prel,
        /\.accessibilityText\(\$r\('app\.string\.desktop_voice_preparation_steps'\)\)[\s\S]{0,320}?\.accessibilityDescription\(this\.showSteps \? \$r\('app\.string\.desktop_voice_preparation_steps_collapse'\) :\s*\n?\s*\$r\('app\.string\.desktop_voice_preparation_steps_expand'\)\)[\s\S]{0,160}?\.accessibilitySelected\(this\.showSteps\)/,
        '准备步骤展开钮随状态切换描述 + 展开态', problems);
      if (!watched(p, 'problemChanged', /problem/)) {
        problems.push(`✗ ${prel}：problem 未挂 @Watch('problemChanged')`);
      }
      expectMatch(p, prel,
        /private problemChanged\(\): void \{[\s\S]{0,1200}?accessibility\.sendAccessibilityEvent/,
        '准备失败错误单次播报', problems);
    }
    const m = texts.voiceMic;
    const mrel = FILES.voiceMic;
    if (m.length > 0) {
      expectMatch(m, mrel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(m, mrel,
        /\.key\('desktopVoiceMicrophone'\)\.enabled\(!this\.saving && this\.context !== undefined\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.accessibilityDescription\(\$r\('app\.string\.desktop_voice_input_device'\)\)/,
        '麦克风 Selector 字段名', problems);
      if (!watched(m, 'problemChanged', /problem/)) {
        problems.push(`✗ ${mrel}：problem 未挂 @Watch('problemChanged')`);
      }
      expectMatch(m, mrel,
        /private problemChanged\(\): void \{[\s\S]{0,520}?this\.lastProblem = key;[\s\S]{0,120}?this\.announce\(this\.problem\)/,
        '麦克风错误单次播报', problems);
      expectMatch(m, mrel,
        /private matchedChanged\(\): void \{[\s\S]{0,420}?this\.announce\(\$r\('app\.string\.desktop_voice_device_lost'\)\)/,
        '选中设备不可用单次播报', problems);
    }
  }

  /* ── 9. DesktopCloudSyncRestore.ets ─────────────────────────────────── */
  {
    const t = texts.cloud;
    const rel = FILES.cloud;
    if (t.length > 0) {
      expectMatch(t, rel, /import \{ accessibility \} from '@kit\.AccessibilityKit';/,
        '动态播报所需的 AccessibilityKit 导入', problems);
      expectMatch(t, rel,
        /private setNotice\(text: ResourceStr, error: boolean = false\): void \{[\s\S]{0,520}?const key = \(error \? 'e:' : 'i:'\) \+ this\.noticeKey\(text\)[\s\S]{0,200}?if \(key === this\.lastNoticeKey\) \{ return; \}[\s\S]{0,120}?this\.announceNotice\(text\)/,
        '恢复结果单次去重播报', problems);
      expectMatch(t, rel, /announceForAccessibilityNotInterrupt/, '使用官方 announce 事件', problems);
      expectCount(t, rel, /\.onKeyEvent\(/g, 2,
        '关闭/Escape 键盘接线保持 2 处（不重复接线）', problems);
    }
  }

  /* ── 10. 资源一致性（新增 key base / en_US 同名、占位符一致、英文无中文）── */
  {
    let base = null;
    let en = null;
    try { base = JSON.parse(texts.baseStrings).string; } catch (_) { problems.push('✗ base string.json 解析失败'); }
    try { en = JSON.parse(texts.enStrings).string; } catch (_) { problems.push('✗ en_US string.json 解析失败'); }
    if (Array.isArray(base) && Array.isArray(en)) {
      const baseMap = new Map(base.map((entry) => [entry.name, entry.value]));
      const enMap = new Map(en.map((entry) => [entry.name, entry.value]));
      for (const key of [
        'desktop_voice_preparation_steps_expand',
        'desktop_voice_preparation_steps_collapse',
      ]) {
        const bv = baseMap.get(key);
        const ev = enMap.get(key);
        if (typeof bv !== 'string' || bv.length === 0) problems.push(`✗ base 缺资源 ${key}`);
        if (typeof ev !== 'string' || ev.length === 0) problems.push(`✗ en_US 缺资源 ${key}`);
        if (typeof ev === 'string' && /[\u3400-\u9fff]/.test(ev)) {
          problems.push(`✗ en_US ${key} 残留中文：${ev}`);
        }
        if (typeof bv === 'string' && typeof ev === 'string') {
          const placeholders = (v) => (v.match(/%(\d+\$)?[sd]/g) ?? []).sort().join(',');
          if (placeholders(bv) !== placeholders(ev)) {
            problems.push(`✗ ${key} base/en_US 占位符不一致：${bv} / ${ev}`);
          }
        }
      }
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
      name: 'SettingsPlugins 安装输入丢可访问名',
      fileKey: 'plugins',
      mutate: (s) => s.replace(".accessibilityText($r('app.string.desktop_settings_plugins_install_title'))\n", ''),
    },
    {
      name: '共享开关可访问名回退 ResourceStr 联合类型',
      fileKey: 'controls',
      mutate: (s) => s.replace("@Prop accessibilityLabel: string = '';", "@Prop accessibilityLabel: ResourceStr = '';"),
    },
    {
      name: 'SettingsPlugins 风险确认开关丢可访问名',
      fileKey: 'plugins',
      mutate: (s) => s.replace("accessibilityLabel: this.resText($r('app.string.desktop_settings_compat_risk_confirm')),\n", ''),
    },
    {
      name: '共享开关未把可访问名落到渲染节点',
      fileKey: 'controls',
      mutate: (s) => s.replace('.accessibilityText(this.accessibilityLabel)\n', ''),
    },
    {
      name: '共享开关开/关状态失真',
      fileKey: 'controls',
      mutate: (s) => s.replace('.accessibilityChecked(this.checked)', '.accessibilityChecked(!this.checked)'),
    },
    {
      name: '共享开关焦点环丢失',
      fileKey: 'controls',
      mutate: (s) => s.replace('.focusBox(this.focusBoxStyle !== undefined ? this.focusBoxStyle : defaultSwitchFocusBox())\n      .focusOnTouch(false)', '.focusOnTouch(false)'),
    },
    {
      name: '共享开关键盘激活重复切换',
      fileKey: 'controls',
      mutate: (s) => s.replace('event.stopPropagation();\n    this.toggle();\n    return true;', 'event.stopPropagation();\n    this.toggle();\n    this.toggle();\n    return true;'),
    },
    {
      name: '共享开关点击未屏蔽键盘源（重复激活）',
      fileKey: 'controls',
      mutate: (s) => s.replace('if (event.source === SourceType.KEY) { return; }\n        this.toggle();', 'this.toggle();'),
    },
    {
      name: '共享开关禁用态失效',
      fileKey: 'controls',
      mutate: (s) => s.replace('.opacity(this.isEnabled ? 1 : 0.45)\n      .enabled(this.isEnabled)', '.opacity(this.isEnabled ? 1 : 0.45)\n      .enabled(true)'),
    },
    {
      name: 'SettingsPlugins installMsg 丢 @Watch 播报',
      fileKey: 'plugins',
      mutate: (s) => s.replace("@State @Watch('installMessageChanged') installMsg", '@State installMsg'),
    },
    {
      name: 'SettingsPlugins 去重丢失（重复播报）',
      fileKey: 'plugins',
      mutate: (s) => s.replace('if (this.installMsg === this.lastInstallAnnounced) { return; }\n    this.lastInstallAnnounced = this.installMsg;\n    this.announceMessage(this.installMsg);',
        'this.announceMessage(this.installMsg);'),
    },
    {
      name: 'SettingsUsage 刷新退回裸 Text.onClick',
      fileKey: 'usage',
      mutate: (s) => s.replace(/\.focusable\(true\)[\s\S]{0,520}?\.onKeyEvent\([\s\S]{0,360}?\}\)/, ''),
    },
    {
      name: 'SettingsPane 紧凑页签退回裸 Text',
      fileKey: 'pane',
      mutate: (s) => s.replace("Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n      Text(label)\n        .fontSize(Fs.SECONDARY)\n        .fontColor(this.section === key ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))\n    }",
        "Text(label)\n      .fontSize(Fs.SECONDARY)\n      .fontColor(this.section === key ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))"),
    },
    {
      name: 'SettingsPane 页签丢选中态',
      fileKey: 'pane',
      mutate: (s) => s.replace('.accessibilitySelected(this.section === key)\n      .onHover', '.onHover'),
    },
    {
      name: 'Timeline 提醒输入丢可访问名',
      fileKey: 'timeline',
      mutate: (s) => s.replace(/\.accessibilityText\(\$r\('app\.string\.desktop_timeline_reminder'\)\)\r?\n/, ''),
    },
    {
      name: 'Timeline 两处重置提示词读屏同名',
      fileKey: 'timeline',
      mutate: (s) => s.replace(/\.accessibilityDescription\(\$r\('app\.string\.desktop_timeline_task_prompt'\)\)\r?\n/, ''),
    },
    {
      name: 'Timeline 保存/错误态丢播报',
      fileKey: 'timeline',
      mutate: (s) => s.replace("@State @Watch('feedbackChanged') private saved", '@State private saved'),
    },
    {
      name: 'DeepSeek key 错误丢播报',
      fileKey: 'deepSeek',
      mutate: (s) => s.replace("@State @Watch('keyDraftChanged') private keyDraft", '@State private keyDraft'),
    },
    {
      name: 'DeepSeek 密钥错误未关联输入',
      fileKey: 'secret',
      mutate: (s) => s.replace(/\.accessibilityDescription\(this\.errorAssociation\(\)\)\r?\n/, ''),
    },
    {
      name: 'ModelsEditor 目录错误丢播报',
      fileKey: 'models',
      mutate: (s) => s.replace("@State @Watch('catalogChanged') private rows", '@State private rows'),
    },
    {
      name: 'RecommendationPreference 保存失败丢播报',
      fileKey: 'recommendation',
      mutate: (s) => s.replace("@Prop @Watch('saveErrorChanged') saveError", '@Prop saveError'),
    },
    {
      name: 'RecommendationPreference 开关未关联错误',
      fileKey: 'recommendation',
      mutate: (s) => s.replace(/\.accessibilityDescription\(this\.toggleErrorDescription\(\)\)\r?\n/, ''),
    },
    {
      name: 'VoiceSettings Selector 丢字段名',
      fileKey: 'voice',
      mutate: (s) => s.replace(/\.accessibilityDescription\(label\)\r?\n/, ''),
    },
    {
      name: 'VoicePreparation 展开钮丢展开态描述',
      fileKey: 'voicePrep',
      mutate: (s) => s.replace(/\.accessibilityDescription\(this\.showSteps \? \$r\('app\.string\.desktop_voice_preparation_steps_collapse'\) :\s*\r?\n\s*\$r\('app\.string\.desktop_voice_preparation_steps_expand'\)\)\r?\n\s*/, ''),
    },
    {
      name: 'VoiceMicrophone 丢字段名',
      fileKey: 'voiceMic',
      mutate: (s) => s.replace(/\.accessibilityDescription\(\$r\('app\.string\.desktop_voice_input_device'\)\)\r?\n/, ''),
    },
    {
      name: 'CloudSyncRestore 恢复结果丢播报',
      fileKey: 'cloud',
      mutate: (s) => s.replace('this.announceNotice(text);', ''),
    },
    {
      name: 'en_US 新增 key 残留中文',
      fileKey: 'enStrings',
      mutate: (s) => s.replace('"value": "Show preparation steps"', '"value": "展开准备步骤"'),
    },
    {
      name: 'en_US 缺新增 key',
      fileKey: 'enStrings',
      mutate: (s) => s.replace(/\s*\{\s*\n\s*"name": "desktop_voice_preparation_steps_collapse",\s*\n\s*"value": "Hide preparation steps"\s*\n\s*\},/, ''),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-a11y-labels-'));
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
  console.log('# 设置 / Provider / Cloud / 语音无障碍标签与动态播报门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：可访问名、角色、选中/展开态、错误关联与单次播报均就位。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 WebUI file:line 原义补齐；本门禁只到静态口径，不等于真机读屏验收。');
    process.exitCode = 1;
  }
}