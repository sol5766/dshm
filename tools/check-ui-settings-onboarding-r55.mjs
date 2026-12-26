#!/usr/bin/env node
/**
 * R55-5 门禁（R54-3B-07 / R54-3B-15）：设置 · 文件搜索规则分隔线 + 账号首次引导说明色对齐 WebUI。
 *
 * 受检源码（仅这 2 个 .ets）：
 *   entry/src/main/ets/desktop/DesktopFileSearchSettings.ets
 *   entry/src/main/ets/desktop/DesktopAccountOnboarding.ets
 * 受检资源（只读存在性）：
 *   entry/src/main/resources/{base,dark}/element/color.json（desktop_hairline_l3 / desktop_state_business_primary）
 *   entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json（desktop_surface_label_tertiary）
 *
 * 标签：
 *   [B-07-SEP]  规则行（Rule）顶部 0.5 分隔线与新增输入行非聚焦分隔线均为 desktop_hairline_l3
 *               （FilesBody.module.css:435-444 `.rule{border-top:0.5px solid border-l3}`、`.addRule` 复用）；
 *               输入行聚焦 `inputFocused` 时保持 desktop_state_business_primary（:458-459
 *               `.addRule:focus-within{border-top-color:state-business-primary}`）；两处无 l2 残留。
 *   [B-07-REG]  行结构 / 复选框与标签切换 / 新增输入与提交规则 / 无效提示 / 删除行为 / 恢复默认 / gitignore / 焦点与 a11y 不回退。
 *   [B-15-DESC] Heading 欢迎/步骤说明 `sys.color.font_secondary` → `desktop_surface_label_tertiary`
 *               （DesktopOnboarding.module.css:59 `.heroDescription{color:label-tertiary}`、:137 `.subtitle` 同）；
 *               标题 28/(48|39)/300 与说明 16/(28|22)/300 保持。
 *   [B-15-CARD] 卡片标题 20/28/primary 与说明 15/21/tertiary 保持（本轮只动 Heading 说明色）。
 *   [B-15-REG]  布局 / 文案 / 按钮 / key / 步骤回调 / 焦点 / a11y 不回退。
 *   [TOKEN]     l3 / business_primary / label-tertiary 令牌在亮/暗资源中均存在。
 *
 * 用法：
 *   node tools/check-ui-settings-onboarding-r55.mjs
 *   node tools/check-ui-settings-onboarding-r55.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 * 不登记 gates.yml（本轮任务约定）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/desktop/DesktopFileSearchSettings.ets',
  onboarding: 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceInRegion(text, start, end, needle, replacement, label) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`self-test 区域未命中（${label}）：${start.slice(0, 80)}`);
  const region = text.slice(a, b);
  const at = region.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (region.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, a) + region.slice(0, at) + replacement + region.slice(at + needle.length) + text.slice(b);
}

const RULE_START = 'private Rule(rule: DesktopFileSearchRule) {';
const RULE_END = '\n  build() {';
const ADD_START = "Row({ space: 6 }) {\n        Image($r('app.media.dsh_reference_menu_plus'))";
const ADD_END = 'if (this.invalid.length > 0) {';
const SUBMIT_START = 'private submit(): void {';
const SUBMIT_END = '\n  private errorLabel(): Resource {';
const HEADING_START = 'private Heading(title: Resource, description: Resource, centered: boolean) {';
const HEADING_END = '\n  @Builder\n  private Action(';
const CHOICE_START = 'private Choice(card: OnboardingChoice, radio: boolean, width: string) {';
const CHOICE_END = '\n  @Builder\n  private Choices(';

function hasName(text, name) {
  return new RegExp(`"name"\\s*:\\s*"${name}"`).test(text);
}

export function judge(data) {
  const settings = String(data?.settings ?? '');
  const onboarding = String(data?.onboarding ?? '');
  const fails = [];
  const need = (tag, ok, msg) => { if (!ok) fails.push(`[${tag}] ${msg}`); };

  // ── B-07：文件搜索规则分隔线 ─────────────────────────────────────────────
  const rule = sliceBetween(settings, RULE_START, [RULE_END]);
  const addRow = sliceBetween(settings, ADD_START, [ADD_END]);
  const submit = sliceBetween(settings, SUBMIT_START, [SUBMIT_END]);
  need('B-07-SEP', rule.length > 0, '找不到 Rule 构建器');
  need('B-07-SEP', rule.includes('.borderWidth({ top: 0.5 }).borderColor($r(\'app.color.desktop_hairline_l3\'))'),
    '规则行顶部 0.5 分隔线必须为 desktop_hairline_l3（WebUI `.rule` border-l3）');
  need('B-07-SEP', addRow.length > 0 && addRow.includes('.borderWidth({ top: 0.5 })') &&
    addRow.includes('.borderColor(this.inputFocused ? $r(\'app.color.desktop_state_business_primary\') : $r(\'app.color.desktop_hairline_l3\'))'),
    '新增输入行非聚焦分隔线必须为 desktop_hairline_l3，聚焦态保持 desktop_state_business_primary');
  need('B-07-SEP', !settings.includes('desktop_hairline_l2'),
    '文件搜索设置不得残留旧 desktop_hairline_l2 分隔线');
  need('B-07-SEP', settings.includes('@State private inputFocused: boolean = false;') &&
    addRow.includes('.onFocus((): void => { this.inputFocused = true; this.focusWithin(); })') &&
    addRow.includes('.onBlur((): void => { this.inputFocused = false; this.checkFocusExit(); })'),
    '输入行聚焦态切换 inputFocused（onFocus/onBlur）回退');

  // ── B-07：行结构 / 输入 / 新增 / 删除 / 焦点 / a11y 回归 ─────────────────
  need('B-07-REG', rule.includes('Row({ space: 6 }) {') &&
    rule.includes(".key('desktopFileSearchRule-' + rule.path).constraintSize({ minHeight: 32 }).width('100%').padding({ left: 2 })"),
    '规则行结构（Row space 6 / minHeight 32 / 左内距 2 / 稳定行 key）回退');
  need('B-07-REG', rule.includes("this.CheckBox('desktopFileSearchRuleToggle-' + rule.path, rule.enabled,") &&
    rule.includes('this.onChange(setDesktopFileSearchRuleEnabled(this.rules, rule.path, enabled));') &&
    rule.includes('this.onChange(setDesktopFileSearchRuleEnabled(this.rules, rule.path, !rule.enabled));'),
    '规则复选框 / 标签点击切换启用状态逻辑回退');
  need('B-07-REG', rule.includes('focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    rule.includes('.accessibilityText(rule.path)') &&
    rule.includes('this.Tool(\'desktopFileSearchRuleRemove-\' + rule.path, $r(\'app.media.dsh_dock_trash\'),') &&
    rule.includes('this.focusInput();') &&
    rule.includes('this.onChange(removeDesktopFileSearchRule(this.rules, rule.path));'),
    '规则标签聚焦/无障碍或删除行为（焦点归还 + removeDesktopFileSearchRule）回退');
  need('B-07-REG', addRow.includes("TextInput({ text: this.draft, placeholder: $r('app.string.desktop_file_search_settings_add') })") &&
    addRow.includes('.key(this.inputKey)') &&
    addRow.includes('Image($r(\'app.media.dsh_reference_menu_plus\')).width(16).height(16)') &&
    addRow.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))') &&
    addRow.includes('.onChange((text: string): void => { this.draft = text; this.invalid = \'\'; })') &&
    addRow.includes('.onSubmit((_key: EnterKeyType, event: SubmitEvent): void => {') &&
    addRow.includes('event.keepEditableState();') &&
    addRow.includes('this.submit();'),
    '新增规则输入行（plus 图标 / TextInput key / onChange 清错 / Enter 提交 keepEditableState）回退');
  need('B-07-REG', settings.includes("import {\n  DesktopFileSearchRule, addDesktopFileSearchRule, defaultDesktopFileSearchRules,\n  isDefaultDesktopFileSearchRules, removeDesktopFileSearchRule, setDesktopFileSearchRuleEnabled\n} from './DesktopFileSearchModel';"),
    'DesktopFileSearchModel 导入（新增/默认/删除/启用规则）回退');
  need('B-07-REG', submit.includes('const result = addDesktopFileSearchRule(this.rules, this.draft);') &&
    submit.includes("if (result.kind === 'invalid') {") &&
    submit.includes("this.invalid = result.reason ?? 'empty';") &&
    submit.includes('return;') &&
    submit.includes('this.onChange(result.rules);') &&
    submit.includes("this.draft = '';") &&
    submit.includes("this.invalid = '';"),
    '新增规则提交逻辑（校验 invalid / 失败保留草稿 / 成功清空并回传）回退');
  need('B-07-REG', settings.includes("if (this.invalid.length > 0) {") &&
    settings.includes("Text(this.errorLabel()).key('desktopFileSearchInvalid')") &&
    settings.includes('.onKeyEvent((event: KeyEvent): boolean => this.dismissFromKeyboard(event))'),
    '无效规则错误提示 key / Escape 关闭入口回退');
  need('B-07-REG', settings.includes("this.Tool('desktopFileSearchRestore', $r('app.media.dsh_browser_refresh_outline'),") &&
    settings.includes('this.onChange(defaultDesktopFileSearchRules());') &&
    settings.includes("this.Tool('desktopFileSearchClose', $r('app.media.dsh_dock_close'),") &&
    settings.includes("this.CheckBox('desktopFileSearchGitignore', this.respectGitignore,") &&
    settings.includes(".onClick((): void => { this.onRespectGitignore(!this.respectGitignore); })"),
    '恢复默认 / 关闭 / respectGitignore 行行为回退');
  need('B-07-REG', settings.includes(".key('desktopFileSearchSettings')") &&
    settings.includes(".key('desktopFileSearchRuleList')") &&
    settings.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    settings.includes(".accessibilityText($r('app.string.desktop_file_search_settings_title'))"),
    '文件搜索设置面板 key / 列表 key / DIALOG 角色与标题 a11y 回退');

  // ── B-15：账号引导说明色 ─────────────────────────────────────────────────
  const heading = sliceBetween(onboarding, HEADING_START, [HEADING_END]);
  const choice = sliceBetween(onboarding, CHOICE_START, [CHOICE_END]);
  need('B-15-DESC', heading.length > 0, '找不到 Heading 构建器');
  need('B-15-DESC', heading.includes(".fontColor($r('app.color.desktop_surface_label_tertiary'))"),
    'Heading 欢迎/步骤说明必须使用 desktop_surface_label_tertiary（WebUI `.heroDescription`/`.subtitle` label-tertiary）');
  need('B-15-DESC', !heading.includes('sys.color.font_secondary'),
    'Heading 不得残留旧 sys.color.font_secondary');
  need('B-15-DESC', heading.includes("Text(title).key('desktopAccountOnboardingTitle').width('100%').fontSize(28).lineHeight(centered ? 39 : 48)") &&
    heading.includes('.fontWeight(300).textAlign(centered ? TextAlign.Center : TextAlign.Start)') &&
    heading.includes(".fontColor($r('sys.color.font_primary'))") &&
    heading.includes("Text(description).width('100%').fontSize(Fs.TITLE_S).lineHeight(centered ? 22 : 28)") &&
    heading.includes('.fontWeight(300).textAlign(centered ? TextAlign.Center : TextAlign.Start)'),
    'Heading 标题 28/(48|39)/300/primary 或说明 16/(28|22)/300 排版回退');

  // ── B-15：卡片标题/说明保持 20/28 + 15/21/tertiary ───────────────────────
  need('B-15-CARD', choice.length > 0, '找不到 Choice 卡片构建器');
  need('B-15-CARD', choice.includes("Text(card.title).width('100%').fontSize(Fs.TITLE_L).lineHeight(28)") &&
    choice.includes(".fontColor($r('sys.color.font_primary'))") &&
    choice.includes("Text(card.description).width('100%').fontSize(Fs.SUBHEAD).lineHeight(21)") &&
    choice.includes(".fontColor($r('sys.color.font_tertiary'))"),
    '卡片标题 20/28/primary 或说明 15/21/tertiary 被改动');

  // ── B-15：布局 / 文案 / 按钮 / 回调 / 焦点 / a11y 回归 ────────────────────
  need('B-15-REG', onboarding.includes(".key('desktopAccountOnboarding').width('100%').height('100%')") &&
    onboarding.includes(".backgroundColor($r('app.color.workspace_canvas'))"),
    '引导页根 key / 画布底色回退');
  need('B-15-REG', onboarding.includes('this.Heading($r(\'app.string.desktop_account_onboarding_welcome_title\'),') &&
    onboarding.includes('$r(\'app.string.desktop_account_onboarding_intro\'), false)') &&
    onboarding.includes('this.Heading($r(\'app.string.desktop_account_onboarding_credit_title\'),') &&
    onboarding.includes('$r(\'app.string.desktop_account_onboarding_credit_description\'), false)') &&
    onboarding.includes('this.Heading($r(\'app.string.desktop_account_onboarding_process_title\'),') &&
    onboarding.includes('$r(\'app.string.desktop_account_onboarding_purpose_title\'),'),
    '欢迎/额度/用途/流程四步 Heading 文案接线回退');
  need('B-15-REG', onboarding.includes('private Action(label: Resource, key: string, primary: boolean, enabled: boolean, onAction: () => void) {') &&
    onboarding.includes('.key(key).width(\'100%\').height(44).padding({ left: 24, right: 24 }).borderRadius(Radius.M)') &&
    onboarding.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    onboarding.includes('.enabled(this.actionActive(enabled)).onClick(onAction).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)'),
    'Action 按钮度量/焦点/key/禁用与点击接线回退');
  need('B-15-REG', onboarding.includes('this.Action($r(\'app.string.desktop_account_onboarding_start\'), CONTINUE_KEY, true, true, this.onContinue)') &&
    onboarding.includes(".key('desktopAccountOnboardingBack')") &&
    onboarding.includes(".key('desktopAccountOnboardingSkip')") &&
    onboarding.includes('.onClick(this.onBack)') &&
    onboarding.includes('.onClick(this.onSkip)'),
    '引导页主/次按钮与返回/跳过回调回退');
  need('B-15-REG', onboarding.includes("'desktopAccountOnboardingProcessCompact'") &&
    onboarding.includes("'desktopAccountOnboardingPurposeOffice'") &&
    onboarding.includes('this.togglePurpose(card.id);') &&
    onboarding.includes('this.chooseProcess(card.id);') &&
    onboarding.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
    '用途/流程卡片选项 key 与选择逻辑/焦点环回退');
  need('B-15-REG', onboarding.includes("errorChanged(): void {") &&
    onboarding.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
    onboarding.includes(".key('desktopAccountOnboardingRetry')") &&
    onboarding.includes("this.Action($r('app.string.desktop_account_onboarding_later'), 'desktopAccountOnboardingLater', false, true, this.onLater)"),
    '保存失败播报 / 重试 / 稍后回调回退');
  need('B-15-REG', onboarding.includes("Text(this.amountLabel).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))") &&
    onboarding.includes("this.hoveredFooter === 'back' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')") &&
    onboarding.includes("this.hoveredFooter === 'skip' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')"),
    '非 Heading 的既有 secondary 文字（额度标签 / footer 返回与跳过）被误改');

  // ── 令牌存在性 ───────────────────────────────────────────────────────────
  for (const [label, key] of [['亮色 color.json', 'baseColor'], ['暗色 color.json', 'darkColor']]) {
    const text = String(data?.[key] ?? '');
    need('TOKEN', hasName(text, 'desktop_hairline_l3'), `${label} 缺少 desktop_hairline_l3`);
    need('TOKEN', hasName(text, 'desktop_state_business_primary'), `${label} 缺少 desktop_state_business_primary`);
  }
  for (const [label, key] of [['亮色 desktop_surface_tokens.json', 'baseSurface'], ['暗色 desktop_surface_tokens.json', 'darkSurface']]) {
    need('TOKEN', hasName(String(data?.[key] ?? ''), 'desktop_surface_label_tertiary'),
      `${label} 缺少 desktop_surface_label_tertiary`);
  }

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'B-07 规则行分隔线回退 desktop_hairline_l2',
      expect: /\[B-07-SEP\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, RULE_START, RULE_END,
        ".borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l3'))",
        ".borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l2'))", 'rule separator') }),
    },
    {
      name: 'B-07 新增输入行非聚焦分隔线回退 desktop_hairline_l2',
      expect: /\[B-07-SEP\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, ADD_START, ADD_END,
        "$r('app.color.desktop_hairline_l3')", "$r('app.color.desktop_hairline_l2')", 'add separator') }),
    },
    {
      name: 'B-07 输入行聚焦态丢失 business_primary',
      expect: /\[B-07-SEP\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, ADD_START, ADD_END,
        "this.inputFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l3')",
        "this.inputFocused ? $r('app.color.desktop_hairline_l3') : $r('app.color.desktop_hairline_l3')", 'add focus color') }),
    },
    {
      name: 'B-07 规则行结构（minHeight 32 / 行 key）被删',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, RULE_START, RULE_END,
        ".key('desktopFileSearchRule-' + rule.path).constraintSize({ minHeight: 32 }).width('100%').padding({ left: 2 })",
        ".key('desktopFileSearchRule-' + rule.path).width('100%')", 'rule structure') }),
    },
    {
      name: 'B-07 删除规则行为被架空',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, RULE_START, RULE_END,
        "this.onChange(removeDesktopFileSearchRule(this.rules, rule.path));",
        "this.onChange(this.rules);", 'remove rule') }),
    },
    {
      name: 'B-07 复选框切换启用逻辑被架空',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, RULE_START, RULE_END,
        "(enabled: boolean): void => { this.onChange(setDesktopFileSearchRuleEnabled(this.rules, rule.path, enabled)); }",
        "(enabled: boolean): void => {}", 'toggle rule') }),
    },
    {
      name: 'B-07 新增规则提交不再校验/清空草稿',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, SUBMIT_START, SUBMIT_END,
        "const result = addDesktopFileSearchRule(this.rules, this.draft);",
        "const result = { kind: 'ok' as const, rules: this.rules };", 'submit') }),
    },
    {
      name: 'B-07 输入行 Enter 提交被去掉',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, ADD_START, ADD_END,
        'this.submit();', '// submit removed', 'add submit') }),
    },
    {
      name: 'B-07 新增行加号回退 14px',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, ADD_START, ADD_END,
        '.width(16).height(16)', '.width(14).height(14)', 'plus size') }),
    },
    {
      name: 'B-07 新增行加号回退 secondary 着色',
      expect: /\[B-07-REG\]/,
      mutate: (d) => ({ settings: replaceInRegion(d.settings, ADD_START, ADD_END,
        "$r('app.color.desktop_surface_label_tertiary')", "$r('app.color.desktop_surface_label_secondary')", 'plus ink') }),
    },
    {
      name: 'B-15 Heading 说明色回退 sys.color.font_secondary',
      expect: /\[B-15-DESC\]/,
      mutate: (d) => ({ onboarding: replaceInRegion(d.onboarding, HEADING_START, HEADING_END,
        "$r('app.color.desktop_surface_label_tertiary')", "$r('sys.color.font_secondary')", 'heading desc') }),
    },
    {
      name: 'B-15 Heading 说明行高被改',
      expect: /\[B-15-DESC\]/,
      mutate: (d) => ({ onboarding: replaceInRegion(d.onboarding, HEADING_START, HEADING_END,
        "Text(description).width('100%').fontSize(Fs.TITLE_S).lineHeight(centered ? 22 : 28)",
        "Text(description).width('100%').fontSize(Fs.TITLE_S).lineHeight(centered ? 24 : 30)", 'heading desc metrics') }),
    },
    {
      name: 'B-15 卡片说明 15/21/tertiary 被改',
      expect: /\[B-15-CARD\]/,
      mutate: (d) => ({ onboarding: replaceInRegion(d.onboarding, CHOICE_START, CHOICE_END,
        "Text(card.description).width('100%').fontSize(Fs.SUBHEAD).lineHeight(21)\n          .fontColor($r('sys.color.font_tertiary'))",
        "Text(card.description).width('100%').fontSize(Fs.SUBHEAD).lineHeight(22)\n          .fontColor($r('sys.color.font_secondary'))", 'card desc') }),
    },
    {
      name: 'B-15 返回按钮 key 被改',
      expect: /\[B-15-REG\]/,
      mutate: (d) => ({ onboarding: replaceOnce(d.onboarding,
        ".key('desktopAccountOnboardingBack')", ".key('desktopAccountOnboardingBackX')", 'back key') }),
    },
    {
      name: 'B-15 稍后按钮回调被删除',
      expect: /\[B-15-REG\]/,
      mutate: (d) => ({ onboarding: replaceOnce(d.onboarding,
        "this.Action($r('app.string.desktop_account_onboarding_later'), 'desktopAccountOnboardingLater', false, true, this.onLater)",
        "this.Action($r('app.string.desktop_account_onboarding_later'), 'desktopAccountOnboardingLater', false, true, this.onBack)", 'later callback') }),
    },
    {
      name: 'TOKEN 暗色资源缺少 desktop_hairline_l3',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ darkColor: replaceOnce(d.darkColor, '"desktop_hairline_l3"', '"desktop_hairline_l3x"', 'dark l3') }),
    },
    {
      name: 'TOKEN 亮色资源缺少 desktop_surface_label_tertiary',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ baseSurface: replaceOnce(d.baseSurface, '"desktop_surface_label_tertiary"', '"desktop_surface_label_tertiaryx"', 'base tertiary') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R55-5 文件搜索分隔线 / 账号引导说明色：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R55-5 文件搜索分隔线 l3+聚焦 business_primary / 账号引导说明 tertiary + 旧回归');
}
