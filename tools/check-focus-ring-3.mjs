#!/usr/bin/env node
/**
 * 门禁：键盘焦点环第三批接入（2026-12-17 第 6 轮任务 3）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-theme/src/styles/focus.css:2-13`：2px 环、`state-business-primary`；
 *    `:15-21` 指针模态不画环 → 原生共享 `desktopFocusBox()` + `focusOnTouch(false)`；
 *  - 设置主题/字号/字体：`AppearanceRow.module.css`、`FontSizeRow.module.css:105`
 *    （`.stepper:focus-within .arrows`）、`FontFamilyRow.module.css`（TextInput 保持文本输入焦点）；
 *  - 权限：`dsh-client-ui-permission-presets/src/client/PermissionRow.module.css`、
 *    `dsh-client-ui-primitives/src/client/RiskConfirmation.module.css:28-54`（checkbox + 72/136 按钮）；
 *  - 预设/引导/查看器：`AgentPresetSection.module.css:146-147,198-199,293,325-326`
 *    （`.cardMain/.helpButton/.iconButton:focus-visible`）、
 *    `SegmentedTabs.module.css:61-62`、`PresetGuideDialog.module.css:43-50,71`、
 *    `Modal.module.css:102-121`；
 *  - Quota / Schedule / Onboarding / Picker：
 *    `TaskManagerPage.module.css:520,784-785,859-860,907`、`TaskDetail.tsx:336-357`、
 *    `DesktopOnboarding.module.css:207,245,319-320`、`Menu.module.css:232-235`（行 focus 即焦点指示）、
 *    `AgentPresetSeat.module.css:18-50`、`HeroShell.module.css:152-177`。
 *
 * 钉什么：
 *  A. 10 个目标文件均从共享 `DesktopFocus` 导入 `desktopFocusBox`（禁止本地复制几何/取色）；
 *  B. 每个 `.focusBox(desktopFocusBox())` 都有配套 `.focusOnTouch(false)`（数量一致，不接受漏配）；
 *  C. 主题/字号/字体：外观三卡、步进加减、展开箭头接环；TextInput 不加 focusBox 但保留
 *     `$$this.draft` 双向绑定与 onFocus/onBlur/onSubmit；步进 disabled 仍按 stepEnabled；
 *  D. 权限页：默认选择器、风险确认关闭/勾选/取消/确认接环；保留 defaultFocus(true)、enabled 守卫、
 *     Escape 关闭、dialogMaterial()；
 *  E. 预设/引导/查看器：帮助/查看/复制/删除/确认/取消、SegmentedTabs 页签与关闭钮接环；
 *     保留 accessibilitySelected、左右键切换、隐藏页 focusable 切换、Escape、HoverEffect.None；
 *  F. Quota / Schedule / Onboarding / WorkspacePicker / AgentPresetPicker：所有按钮/菜单项/列表行接环；
 *     保留 TextInput/TextArea/Search 文本焦点、dialogMaterial、enabled 守卫、accessibilitySelected、
 *     hover/展开态、bindMenu/bindPopup、systemMaterial。
 *
 * 用法：
 *   node tools/check-focus-ring-3.mjs              # 主跑
 *   node tools/check-focus-ring-3.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  theme: 'entry/src/main/ets/desktop/DesktopThemeSettings.ets',
  permission: 'entry/src/main/ets/desktop/DesktopPermissionDefault.ets',
  guide: 'entry/src/main/ets/desktop/DesktopPresetGuide.ets',
  viewer: 'entry/src/main/ets/desktop/DesktopPresetViewer.ets',
  presets: 'entry/src/main/ets/view/SettingsPresets.ets',
  quota: 'entry/src/main/ets/desktop/DesktopQuotaNotice.ets',
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
  onboarding: 'entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets',
  picker: 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets',
  agentPicker: 'entry/src/main/ets/desktop/DesktopAgentPresetPicker.ets'
};

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

function requireBoth(problems, label, seg, box = 'desktopFocusBox') {
  if (!seg) { problems.push(`${label}（锚点缺失或为空）`); return; }
  if (!new RegExp(`\\.focusBox\\(${box}\\(\\)\\)`).test(seg)) {
    problems.push(`${label} 未接共享 focusBox(${box}())`);
  }
  if (!/\.focusOnTouch\(false\)/.test(seg)) {
    problems.push(`${label} 缺少 focusOnTouch(false)`);
  }
}

function count(text, regex) {
  return (text.match(regex) || []).length;
}

export function judge(src) {
  const problems = [];

  // A. 每个目标文件都从共享 helper 导入（view 侧为 ../desktop）。
  const imports = [
    ['theme', './DesktopFocus', 'DesktopThemeSettings'],
    ['permission', './DesktopFocus', 'DesktopPermissionDefault'],
    ['guide', './DesktopFocus', 'DesktopPresetGuide'],
    ['viewer', './DesktopFocus', 'DesktopPresetViewer'],
    ['presets', '../desktop/DesktopFocus', 'SettingsPresets'],
    ['quota', './DesktopFocus', 'DesktopQuotaNotice'],
    ['schedule', './DesktopFocus', 'DesktopSchedulePane'],
    ['onboarding', './DesktopFocus', 'DesktopAccountOnboardingLayer'],
    ['picker', './DesktopFocus', 'DesktopWorkspacePicker'],
    ['agentPicker', './DesktopFocus', 'DesktopAgentPresetPicker']
  ];
  for (const [key, from, name] of imports) {
    const wanted = key === 'theme' ? 'outlineFocusBox' : 'desktopFocusBox';
    const re = new RegExp(`import \\{ ${wanted} \\} from '${from.replace(/\./g, '\\.')}';`);
    if (!re.test(src[key] || '')) {
      problems.push(`A: ${name} 未导入共享 ${wanted}`);
    }
  }

  // B. 每个 focusBox 必须配套 focusOnTouch(false)，且不得本地复制几何/取色。
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    if (!text) { problems.push(`B: 缺少 ${rel}`); continue; }
    const box = count(text, /\.focusBox\((?:desktopFocusBox|outlineFocusBox)\(\)\)/g);
    const touch = count(text, /\.focusOnTouch\(false\)/g);
    if (box === 0) {
      problems.push(`B: ${rel} 没有任何 focusBox(desktopFocusBox())`);
    }
    if (touch < box) {
      problems.push(`B: ${rel} 有 focusBox 缺少配套 focusOnTouch(false)（${box} vs ${touch}）`);
    }
    if (/\.focusBox\(\s*\{/.test(text) || /FocusBoxStyle/.test(text.replace(/\.focusBox\(desktopFocusBox\(\)\)/g, ''))) {
      problems.push(`B: ${rel} 本地复制 focusBox 几何（应从共享 DesktopFocus 取）`);
    }
  }

  // C. 主题 / 字号 / 字体设置。
  const theme = src.theme || '';
  const appearance = slice(theme, 'private AppearanceOption(value: string, icon: Resource) {', ['\n  @Builder\n  private FontStep']);
  requireBoth(problems, 'C: 主题外观卡', appearance, 'outlineFocusBox');
  if (!/\.enabled\(this\.canWrite\('preference'\) && this\.item\('preference'\)\?\.options\.includes\(value\) === true\)/.test(appearance)) {
    problems.push('C: 主题外观卡 disabled 守卫回退');
  }
  if (!/\.accessibilitySelected\(this\.appearanceValue\(\) === value\)/.test(appearance) ||
    !/\.onClick\(\(\): void => \{ this\.write\('preference', value\); \}\)/.test(appearance)) {
    problems.push('C: 主题外观卡选中语义或写回回退');
  }
  const fontStep = slice(theme, 'private FontStep(spec: DesktopFontSizeSpec, delta: number) {', ['\n  @Builder\n  private SizeRow']);
  requireBoth(problems, 'C: 字号步进箭头', fontStep, 'outlineFocusBox');
  if (!/\.enabled\(this\.stepEnabled\(spec, delta\)\)/.test(fontStep) ||
    !/\.onClick\(\(\): void => \{ this\.step\(spec, delta\); \}\)/.test(fontStep)) {
    problems.push('C: 字号步进箭头步进逻辑/禁用守卫回退');
  }
  if (!/\.onFocus\(\(\): void => \{ this\.stepperFocused = spec\.field; \}\)/.test(fontStep)) {
    problems.push('C: 字号步进器 focus-within 显现箭头（onFocus）回退');
  }
  const expander = slice(theme, ".key('desktopThemeMoreFonts')", ['.onHover(']);
  requireBoth(problems, 'C: 字体展开箭头', expander, 'outlineFocusBox');
  if (!/\.accessibilitySelected\(this\.expanded\)/.test(expander) ||
    !/\.onClick\(\(\): void => \{ this\.expanded = !this\.expanded; \}\)/.test(expander)) {
    problems.push('C: 字体展开箭头展开态/点击回退');
  }
  const familyInput = slice(theme, 'TextInput({ text: $$this.draft, placeholder: this.placeholder })', ['.onSubmit(']);
  if (!familyInput) {
    problems.push('C: 字体 TextInput 双向绑定丢失（TextInput({ text: $$this.draft, ... })）');
  } else {
    if (/\.focusBox\(/.test(familyInput)) {
      problems.push('C: 字体 TextInput 不应加 focusBox（保持文本输入焦点/光标）');
    }
    if (!/\.onFocus\(\(\): void => \{ this\.onFontInputFocus\(\); \}\)/.test(familyInput) ||
      !/\.onBlur\(\(\): void => \{ this\.onFontInputBlur\(\); \}\)/.test(familyInput)) {
      problems.push('C: 字体 TextInput onFocus/onBlur 输入会话回退');
    }
  }

  // D. 权限页与全权限确认弹窗。
  const permission = src.permission || '';
  const selector = slice(permission, "}.key('desktopDefaultPermission').height(36)", ['.bindMenu(']);
  requireBoth(problems, 'D: 默认权限选择器', selector);
  if (!/\.enabled\(this\.canChooseDefault\(\)\)/.test(selector)) {
    problems.push('D: 默认权限选择器禁用守卫回退');
  }
  const risk = slice(permission, 'private Confirmation() {', ['\n  build() {']);
  const riskClose = slice(risk, "}.key('desktopDefaultPermissionRiskClose')", ['\n        }.width(\'100%\')']);
  requireBoth(problems, 'D: 全权限确认关闭钮', riskClose);
  const riskAck = slice(risk, 'Checkbox({ name:', ['Text($r(\'app.string.desktop_default_permission_confirm_ack\')).fontSize']);
  requireBoth(problems, 'D: 全权限确认勾选框', riskAck);
  const riskCancel = slice(risk, "Button($r('app.string.desktop_default_permission_cancel')", ['Button($r(\'app.string.desktop_default_permission_confirm_enable\')']);
  requireBoth(problems, 'D: 全权限确认取消钮', riskCancel);
  if (!/\.defaultFocus\(true\)/.test(riskCancel)) {
    problems.push('D: 全权限确认取消钮 defaultFocus(true) 回退');
  }
  const riskConfirm = slice(risk, "Button($r('app.string.desktop_default_permission_confirm_enable')", ['.width(\'100%\').justifyContent(FlexAlign.End)']);
  requireBoth(problems, 'D: 全权限确认启用钮', riskConfirm);
  if (!/\.enabled\(this\.acknowledged && this\.writable && !this\.saving\)/.test(riskConfirm) ||
    !/this\.confirmFullAccess\(\)/.test(riskConfirm)) {
    problems.push('D: 全权限确认启用钮确认守卫回退');
  }
  if (!/event\.keyCode !== KeyCode\.KEYCODE_ESCAPE/.test(risk) ||
    !/const material = dialogMaterial\(\);/.test(permission) ||
    !/systemMaterial: material/.test(permission)) {
    problems.push('D: 全权限确认弹窗 Escape 或 dialogMaterial() 回退');
  }

  // E. 预设 / 引导 / 查看器。
  const guide = src.guide || '';
  const tab = slice(guide, 'private GuideTab(usage: boolean) {', ['\n  @Builder\n  private Example']);
  requireBoth(problems, 'E: 引导 SegmentedTabs 页签', tab);
  if (!/\.accessibilitySelected\(this\.showingUsage === usage\)/.test(tab) ||
    !/this\.getUIContext\(\)\.getFocusController\(\)\.requestFocus\(this\.tabKey\(!usage\)\)/.test(tab) ||
    !/\.hoverEffect\(HoverEffect\.None\)/.test(tab)) {
    problems.push('E: 引导页签选中语义/左右键焦点移交/hover 策略回退');
  }
  const guideClose = slice(guide, ".key('desktopPresetGuideClose')", ['\n        }.width(\'100%\')']);
  requireBoth(problems, 'E: 引导关闭钮', guideClose);
  if (!/\.accessibilityText\(\$r\('app\.string\.a11y_close_preset_guide'\)\)\.onClick\(this\.onClose\)/.test(guide) ||
    !/\.focusable\(!this\.showingUsage\)/.test(guide) || !/\.focusable\(this\.showingUsage\)/.test(guide)) {
    problems.push('E: 引导关闭回调或隐藏页 focusable 切换回退');
  }

  const viewer = src.viewer || '';
  const viewerHeader = slice(viewer, ".key('desktopPresetViewerHeaderClose')", ['\n      Scroll() {']);
  requireBoth(problems, 'E: 查看器头部关闭钮', viewerHeader);
  const viewerFooter = slice(viewer, "Button($r('app.string.desktop_preset_view_close')", ['.width(\'100%\').justifyContent(FlexAlign.End)']);
  requireBoth(problems, 'E: 查看器底部关闭钮', viewerFooter);
  if (!/\.defaultFocus\(true\)/.test(viewerFooter) || !/event\.keyCode !== KeyCode\.KEYCODE_ESCAPE/.test(viewer)) {
    problems.push('E: 查看器默认焦点或 Escape 关闭回退');
  }

  const presets = src.presets || '';
  const presetButtons = count(presets, /(?<![A-Za-z])Button\(/g);
  const presetBoxes = count(presets, /\.focusBox\(desktopFocusBox\(\)\)/g);
  if (presetButtons !== 8) {
    problems.push(`E: SettingsPresets Button 数量变化（期望 8，实际 ${presetButtons}）`);
  }
  if (presetBoxes < presetButtons) {
    problems.push(`E: SettingsPresets 有按钮未接 focusBox（Button ${presetButtons} / focusBox ${presetBoxes}）`);
  }
  const presetAnchors = [
    [".key(this.guideActionId(row.id, usage))", '帮助/查看引导钮'],
    [".key('desktopPresetCreateInCreator')", '新建自定义预设卡'],
    [".key('desktopPresetMakeDefault-' + p.id)", '设为默认卡片'],
    [".key('desktopPresetView-' + p.id)", '查看组合图标钮']
  ];
  for (const [anchor, label] of presetAnchors) {
    const at = presets.indexOf(anchor);
    const seg = at < 0 ? '' : presets.slice(at, at + 1800);
    requireBoth(problems, `E: SettingsPresets ${label}`, seg);
  }
  const copyAt = presets.indexOf("$r('app.string.desktop_settings_presets_copy'))");
  if (copyAt < 0) {
    problems.push('E: SettingsPresets 找不到复制钮');
  } else {
    requireBoth(problems, 'E: SettingsPresets 复制钮', presets.slice(copyAt, copyAt + 500));
  }
  for (const [needle, label] of [
    ['this.onCopy(p.id, p.name);', '复制写回'],
    ['this.onDelete(p.id);', '删除写回'],
    ['this.readPreset(p.id);', '查看读取'],
    ['this.makeDefault(p);', '设为默认写回'],
    ['this.helpFocusKey = this.guideActionId(row.id, usage);', '帮助钮键盘焦点态'],
    ['const material = dialogMaterial();', 'dialogMaterial() 调用'],
    ['.hoverEffect(HoverEffect.None)', 'HoverEffect.None']
  ]) {
    if (!presets.includes(needle)) { problems.push(`E: SettingsPresets ${label} 回退`); }
  }
  if (/HoverEffect\.Auto/.test(presets)) {
    problems.push('E: SettingsPresets 回退 HoverEffect.Auto');
  }

  // F. Quota 对话框。
  const quota = src.quota || '';
  const quotaClose = slice(quota, ".key('desktopAccountQuotaClose')", ['.onClick(this.onDismiss)']);
  requireBoth(problems, 'F: 额度弹窗关闭钮', quotaClose);
  const quotaCancel = slice(quota, "Button($r('app.string.desktop_account_quota_cancel')", ['Button($r(\'app.string.desktop_account_quota_top_up\')']);
  requireBoth(problems, 'F: 额度弹窗取消钮', quotaCancel);
  const quotaTopUp = slice(quota, "Button($r('app.string.desktop_account_quota_top_up')", ['.width(\'100%\').justifyContent(FlexAlign.End)']);
  requireBoth(problems, 'F: 额度弹窗充值钮', quotaTopUp);
  if (!/\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/.test(quota) ||
    !/\.hitTestBehavior\(HitTestMode\.None\)/.test(quota) ||
    !/announceForAccessibility/.test(quota)) {
    problems.push('F: 额度弹窗/Toast 无障碍语义回退');
  }

  // G. Schedule 面板。
  const schedule = src.schedule || '';
  const schedButtons = count(schedule, /(?<![A-Za-z])Button\(/g);
  const schedBoxes = count(schedule, /\.focusBox\(desktopFocusBox\(\)\)/g);
  if (schedButtons < 25) {
    problems.push(`G: SchedulePane Button 数量异常（${schedButtons}）`);
  }
  if (schedBoxes < schedButtons) {
    problems.push(`G: SchedulePane 有按钮未接 focusBox（Button ${schedButtons} / focusBox ${schedBoxes}）`);
  }
  const schedAnchors = [
    [".key('desktopScheduleDeleteClose')", '删除确认关闭钮'],
    [".key('desktopScheduleDetailToggle')", '详情播放/暂停'],
    [".key('desktopScheduleDetailMore')", '详情更多菜单'],
    [".key('desktopScheduleCloseDetail')", '详情关闭钮'],
    [".key('desktopSchedule' + field + (up ? '-increase' : '-decrease'))", '规则步进箭头'],
    [".key('desktopScheduleRulePicker')", '规则档位选择器'],
    [".key('desktopScheduleWeekday-' + day)", '星期药丸'],
    [".key('desktopScheduleZonePicker')", '时区选择器'],
    [".key('desktopScheduleZone-' + zone)", '时区选项'],
    [".key('desktopScheduleTargetPicker')", '目标选择器'],
    [".key('desktopScheduleSessionPicker')", '会话选择器'],
    [".key('desktopScheduleWorkspacePicker')", '工作区选择器'],
    [".key('desktopSchedulePresetPicker')", '预设选择器'],
    [".id('desktopScheduleLimitRetry')", '准入间隔重试'],
    [".key('desktopScheduleEmptyCreate')", '空态新建钮'],
    [".key('desktopScheduleFilter-' + item)", '筛选页签'],
    [".key('desktopScheduleCatalogMore')", '目录更多'],
    [".key('desktopScheduleCatalogRetry')", '目录重试'],
    [".key('desktopScheduleSearchRetry')", '搜索重试'],
    [".key('desktopScheduleNew')", '新建按钮']
  ];
  for (const [anchor, label] of schedAnchors) {
    const at = schedule.indexOf(anchor);
    const seg = at < 0 ? '' : schedule.slice(Math.max(0, at - 500), at + 900);
    requireBoth(problems, `G: SchedulePane ${label}`, seg);
  }
  for (const [start, ends, label] of [
    [".key('desktopScheduleSave')", ['\n      if (this.conflict) {'], '保存钮'],
    [".key('desktopScheduleRebase')", ["Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32)"], '变基钮'],
    ["Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32)", ['\n    }.width(\'100%\').justifyContent'], '编辑取消钮'],
    [".key('desktopScheduleTask-' + (getString(row, 'id') ?? ''))", [".key('desktopScheduleTaskMenu-"], '任务行'],
    [".key('desktopScheduleTaskMenu-' + (getString(row, 'id') ?? ''))", ['\n    // E2 D-L3：行本身透明'], '任务行更多菜单']
  ]) {
    requireBoth(problems, `G: SchedulePane ${label}`, slice(schedule, start, ends));
  }
  const detailTab = slice(schedule, 'private DetailTab(tabKey: string, label: Resource, selected: boolean, onChoose: () => void) {', ['\n  @Builder\n  private Detail()']);
  requireBoth(problems, 'G: SchedulePane 详情页签', detailTab);
  if (!/\.accessibilitySelected\(selected\)/.test(detailTab) || !/\.onClick\(onChoose\)/.test(detailTab)) {
    problems.push('G: SchedulePane 详情页签选中语义/点击回退');
  }
  const schedMenuItem = slice(schedule, 'struct ScheduleMenuChoiceRow {', ['/** 规则档（预设层）']);
  requireBoth(problems, 'G: SchedulePane 选择菜单行', schedMenuItem);
  if (!/MenuItem\(this\.Content\)\.id\(this\.rowId\)\.padding\(0\)\.enabled\(this\.rowEnabled\)/.test(schedMenuItem)) {
    problems.push('G: SchedulePane 选择菜单行 disabled 守卫回退');
  }
  if (!/TextInput\(\{ text: this\.title/.test(schedule) || !/TextArea\(\{ text: this\.prompt/.test(schedule) ||
    !/Search\(\{ value: this\.search/.test(schedule)) {
    problems.push('G: SchedulePane 文本输入控件（TextInput/TextArea/Search）被改动');
  }
  if (/\.systemMaterial\(this\.createMaterial\)/.test(schedule) === false) {
    problems.push('G: SchedulePane 创建钮 systemMaterial 沉浸光感回退');
  }

  // H. Onboarding 引导层。
  const onboarding = src.onboarding || '';
  const obConfirm = slice(onboarding, 'private Confirmation(kind: OnboardingConfirmation) {', ['\n  @Builder\n  private FullOnboarding']);
  const obClose = slice(obConfirm, ".key('desktopAccountOnboardingConfirmClose')", ['\n      }.width(\'100%\').padding({ left: 24, right: 24, top: 22, bottom: 12 })']);
  requireBoth(problems, 'H: 引导确认关闭钮', obClose);
  const obSecondary = slice(obConfirm, ".key('desktopAccountOnboardingConfirmSecondary')", ["Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n          Text(kind === 'skip' ? $r('app.string.desktop_account_onboarding_confirm_enter')"]);
  requireBoth(problems, 'H: 引导确认次按钮', obSecondary);
  const obPrimary = slice(obConfirm, ".key('desktopAccountOnboardingConfirmPrimary')", ['.width(\'100%\').justifyContent(FlexAlign.End).padding({ left: 24, right: 24 })']);
  requireBoth(problems, 'H: 引导确认主按钮', obPrimary);
  if (!/\.enabled\(kind === 'skip' \|\| this\.view\.topUpUrl\.length > 0\)/.test(obPrimary)) {
    problems.push('H: 引导确认主按钮 disabled 守卫回退');
  }
  const obRetry = slice(onboarding, ".key('desktopAccountOnboardingRetry')", ['.onClick(']);
  requireBoth(problems, 'H: 引导加载失败重试钮', obRetry);
  if (!/const material = dialogMaterial\(\);/.test(onboarding) || !/\.onKeyPreIme\(/.test(onboarding)) {
    problems.push('H: 引导层 dialogMaterial()/onKeyPreIme 回退');
  }

  // I. WorkspacePicker。
  const picker = src.picker || '';
  const pickerRow = slice(picker, 'private WorkspaceRow(entry: DesktopWorkspacePickerEntry, menu: number) {', ['\n  @Builder\n  private Popup']);
  requireBoth(problems, 'I: 工作区弹层行', pickerRow);
  if (!/\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)\.enabled\(!this\.snapshot\.disabled\)/.test(pickerRow)) {
    problems.push('I: 工作区弹层行 disabled 守卫回退');
  }
  const pickerAdd = slice(picker, ".key('desktopWorkspacePickerAdd')", ['.onHover(']);
  requireBoth(problems, 'I: 工作区添加行', pickerAdd);
  if (!/\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.activateAddFromKey\(event, menu\)\)/.test(pickerAdd)) {
    problems.push('I: 工作区添加行键盘激活回退');
  }
  const pickerTrigger = slice(picker, "}.key('desktopWorkspaceLandingPicker')", ['.bindPopup(']);
  requireBoth(problems, 'I: 工作区触发器', pickerTrigger);
  if (!/\.enabled\(this\.canOpen\(\)\)/.test(pickerTrigger) || !/\.accessibilitySelected\(this\.opened\)/.test(pickerTrigger) ||
    !/this\.requestOpen\(true\)/.test(pickerTrigger)) {
    problems.push('I: 工作区触发器展开态/键盘激活回退');
  }
  if (!/TextInput\(\{ text: this\.query/.test(picker) || !/\.focusable\(true\)\.fontSize\(Fs\.COMPACT\)/.test(picker)) {
    problems.push('I: 工作区搜索框文本焦点或加载行 focusable 语义回退');
  }

  // J. AgentPresetPicker。
  const agent = src.agentPicker || '';
  const agentTrigger = slice(agent, "}.key('desktopAgentPresetPicker')", ['.bindMenu(']);
  requireBoth(problems, 'J: 预设触发器', agentTrigger);
  if (!/\.enabled\(!this\.pickerDisabled\(\)\)/.test(agentTrigger) ||
    !/\.accessibilitySelected\(this\.open\)/.test(agentTrigger) ||
    !/\.hoverEffect\(HoverEffect\.None\)/.test(agentTrigger)) {
    problems.push('J: 预设触发器 disabled/展开态/hover 策略回退');
  }
  const agentMenu = slice(agent, "MenuItem({ content: desktopAgentPresetName(choice.id, choice.name), labelInfo: displayDescription(choice) })", ['.onChange(']);
  requireBoth(problems, 'J: 预设菜单行', agentMenu);
  if (/HoverEffect\.Auto/.test(agent)) {
    problems.push('J: 预设触发器不得回退 HoverEffect.Auto');
  }
  if (!/\.bindMenu\(this\.open, this\.PresetMenu, this\.menuOptions\(\)\)/.test(agent) ||
    !/host\.call\('agentPresets\/select'/.test(agent)) {
    problems.push('J: 预设菜单绑定或 agentPresets/select 写回回退');
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    // 统一为 LF：部分 .ets 为 CRLF，变异锚点与切片都用 `\n` 书写。
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutate(sources, key, from, to) {
  if (!sources[key] || !sources[key].includes(from)) {
    throw new Error(`变异锚点未命中（${key}）：${from}`);
  }
  return { ...sources, [key]: sources[key].replace(from, to) };
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(`❌ ${p}`);
  process.exit(1);
}
console.log('PASS focus-ring-3：主题/权限/预设引导查看器/Quota/Schedule/Onboarding/Picker 均接共享 2px 内缩焦点环。');

if (process.argv.includes('--self-test')) {
  const arms = [
    ['主题去掉 import', () => mutate(texts, 'theme',
      "import { outlineFocusBox } from './DesktopFocus';", ''), /DesktopThemeSettings 未导入/],
    ['主题 import 回退为 desktopFocusBox', () => mutate(texts, 'theme',
      "import { outlineFocusBox } from './DesktopFocus';", "import { desktopFocusBox, outlineFocusBox } from './DesktopFocus';"), /DesktopThemeSettings 未导入共享 outlineFocusBox/],
    ['外观卡去掉 focusBox', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.write('preference', value); })",
      ".focusOnTouch(false)\n    .onClick((): void => { this.write('preference', value); })"), /主题外观卡.*focusBox/],
    ['外观卡退回内缩 desktopFocusBox', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.write('preference', value); })",
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.write('preference', value); })"), /主题外观卡.*outlineFocusBox/],
    ['外观卡去掉 focusOnTouch(false)', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.write('preference', value); })",
      ".focusBox(outlineFocusBox())\n    .onClick((): void => { this.write('preference', value); })"), /配套 focusOnTouch|外观卡.*focusOnTouch/],
    ['外观卡丢掉 disabled 守卫', () => mutate(texts, 'theme',
      ".enabled(this.canWrite('preference') && this.item('preference')?.options.includes(value) === true)",
      ".enabled(true)"), /disabled 守卫/],
    ['步进箭头去掉 focusBox', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.step(spec, delta); })",
      ".focusOnTouch(false)\n    .onClick((): void => { this.step(spec, delta); })"), /字号步进箭头.*focusBox/],
    ['步进箭头退回内缩环', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.step(spec, delta); })",
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n    .onClick((): void => { this.step(spec, delta); })"), /字号步进箭头.*outlineFocusBox/],
    ['步进箭头丢掉 onFocus', () => mutate(texts, 'theme',
      ".onFocus((): void => { this.stepperFocused = spec.field; })", ''), /focus-within|onFocus/],
    ['展开箭头去掉 focusBox', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n            .onClick((): void => { this.expanded = !this.expanded; })",
      ".focusOnTouch(false)\n            .onClick((): void => { this.expanded = !this.expanded; })"), /字体展开箭头.*focusBox/],
    ['展开箭头退回内缩环', () => mutate(texts, 'theme',
      ".focusBox(outlineFocusBox()).focusOnTouch(false)\n            .onClick((): void => { this.expanded = !this.expanded; })",
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onClick((): void => { this.expanded = !this.expanded; })"), /字体展开箭头.*outlineFocusBox/],
    ['字体输入框被强加 focusBox', () => mutate(texts, 'theme',
      ".fontSize(Fs.SECONDARY).enabled(!this.locked).accessibilityText(this.label)",
      ".fontSize(Fs.SECONDARY).enabled(!this.locked).focusBox(desktopFocusBox()).accessibilityText(this.label)"),
      /TextInput 不应加 focusBox|配套 focusOnTouch/],
    ['权限选择器去掉 focusBox', () => mutate(texts, 'permission',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { if (this.canChooseDefault()) { this.menuOpen = !this.menuOpen; } })",
      ".focusOnTouch(false)\n        .onClick((): void => { if (this.canChooseDefault()) { this.menuOpen = !this.menuOpen; } })"),
      /默认权限选择器.*focusBox/],
    ['权限勾选框去掉 focusBox', () => mutate(texts, 'permission',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onChange((checked: boolean): void => { this.acknowledged = checked; })",
      ".focusOnTouch(false)\n            .onChange((checked: boolean): void => { this.acknowledged = checked; })"),
      /勾选框.*focusBox/],
    ['权限取消钮去掉 defaultFocus', () => mutate(texts, 'permission',
      ".key('desktopDefaultPermissionRiskCancel').defaultFocus(true).height(36).borderRadius(Radius.M)",
      ".key('desktopDefaultPermissionRiskCancel').height(36).borderRadius(Radius.M)"), /defaultFocus\(true\)/],
    ['权限确认钮丢掉 focusBox', () => mutate(texts, 'permission',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onHover((hovered: boolean): void => { this.confirmHovered = hovered; })",
      ".focusOnTouch(false)\n          .onHover((hovered: boolean): void => { this.confirmHovered = hovered; })"),
      /启用钮.*focusBox|配套 focusOnTouch/],
    ['权限关闭钮去掉 focusBox', () => mutate(texts, 'permission',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .hoverEffect(HoverEffect.None)",
      ".hoverEffect(HoverEffect.None)"), /关闭钮.*focusBox|配套 focusOnTouch/],
    ['引导页签去掉 focusBox', () => mutate(texts, 'guide',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n      .onHover(", ".focusOnTouch(false)\n      .onHover("), /页签.*focusBox/],
    ['引导页签去掉 hoverEffect(None)', () => mutate(texts, 'guide',
      ".hoverEffect(HoverEffect.None)\n      // WebUI `SegmentedTabs", "// WebUI `SegmentedTabs"), /hover 策略回退/],
    ['引导关闭钮去掉 focusBox', () => mutate(texts, 'guide',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        }.width('100%')", "}.width('100%')"), /关闭钮.*focusBox|配套 focusOnTouch/],
    ['查看器头部关闭钮去掉 focusBox', () => mutate(texts, 'viewer',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n      }.width('100%')", "}.width('100%')"), /头部关闭钮.*focusBox|配套 focusOnTouch/],
    ['查看器底部关闭钮去掉 focusBox', () => mutate(texts, 'viewer',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n      }.width('100%').justifyContent(FlexAlign.End)",
      "}.width('100%').justifyContent(FlexAlign.End)"), /底部关闭钮.*focusBox|配套 focusOnTouch/],
    ['预设去掉 import', () => mutate(texts, 'presets',
      "import { desktopFocusBox } from '../desktop/DesktopFocus';", ''), /SettingsPresets 未导入/],
    ['预设帮助钮去掉 focusBox', () => mutate(texts, 'presets',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)", "", ), /未接共享 focusBox|有按钮未接/],
    ['预设复制钮丢失写回', () => mutate(texts, 'presets',
      "this.onCopy(p.id, p.name);", ''), /复制写回/],
    ['预设出现 HoverEffect.Auto', () => mutate(texts, 'presets',
      ".hoverEffect(HoverEffect.None)", ".hoverEffect(HoverEffect.Auto)"), /HoverEffect\.Auto/],
    ['额度关闭钮去掉 focusBox', () => mutate(texts, 'quota',
      ".focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText($r('app.string.a11y_close_quota_notice'))",
      ".focusOnTouch(false).accessibilityText($r('app.string.a11y_close_quota_notice'))"), /关闭钮.*focusBox/],
    ['额度充值钮去掉 focusBox', () => mutate(texts, 'quota',
      ".focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onTopUp)",
      ".focusOnTouch(false).onClick(this.onTopUp)"), /充值钮.*focusBox/],
    ['日程保存钮去掉 focusBox', () => mutate(texts, 'schedule',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.save(); })",
      ".focusOnTouch(false)\n        .onClick((): void => { this.save(); })"), /保存钮.*focusBox/],
    ['日程任务行去掉 focusBox', () => mutate(texts, 'schedule',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.chooseEditor(row); })",
      ".focusOnTouch(false)\n        .onClick((): void => { this.chooseEditor(row); })"), /任务行.*focusBox/],
    ['日程菜单行去掉 focusBox', () => mutate(texts, 'schedule',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n      .onChange((_selected: boolean)",
      ".focusOnTouch(false)\n      .onChange((_selected: boolean)"), /选择菜单行.*focusBox/],
    ['日程新建钮丢失 systemMaterial', () => mutate(texts, 'schedule',
      ".systemMaterial(this.createMaterial)", ''), /systemMaterial/],
    ['引导确认主按钮去掉 focusBox', () => mutate(texts, 'onboarding',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => {\n            this.closeConfirmation();\n            if (kind === 'skip')",
      ".focusOnTouch(false)\n          .onClick((): void => {\n            this.closeConfirmation();\n            if (kind === 'skip')"), /主按钮.*focusBox/],
    ['引导重试钮去掉 focusBox', () => mutate(texts, 'onboarding',
      ".enabled(!this.view.busy).focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".enabled(!this.view.busy).focusOnTouch(false)"), /重试钮.*focusBox/],
    ['工作区弹层行去掉 focusBox', () => mutate(texts, 'picker',
      ".padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)",
      ".padding({ left: 8, right: 8 }).focusOnTouch(false).enabled(!this.snapshot.disabled)"), /弹层行.*focusBox/],
    ['工作区添加行去掉 focusBox', () => mutate(texts, 'picker',
      ".height(ROW_HEIGHT).width('100%').padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox())",
      ".height(ROW_HEIGHT).width('100%').padding({ left: 8, right: 8 }).focusOnTouch(false)"), /添加行.*focusBox/],
    ['工作区触发器去掉 focusBox', () => mutate(texts, 'picker',
      ".padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())",
      ".padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false)"), /触发器.*focusBox/],
    ['预设触发器去掉 focusBox', () => mutate(texts, 'agentPicker',
      ".padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())",
      ".padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false)"), /触发器.*focusBox/],
    ['预设菜单行去掉 focusBox', () => mutate(texts, 'agentPicker',
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onChange((): void => { this.select(choice); })",
      ".focusOnTouch(false)\n          .onChange((): void => { this.select(choice); })"), /预设菜单行.*focusBox/],
    ['预设触发器回退 HoverEffect.Auto', () => mutate(texts, 'agentPicker',
      ".hoverEffect(HoverEffect.None)", ".hoverEffect(HoverEffect.Auto)"), /HoverEffect\.Auto/]
  ];

  let bad = 0;
  for (const [name, run, expect] of arms) {
    let mutated;
    try {
      mutated = run();
    } catch (error) {
      console.error(`❌ 自检：变异锚点未命中（${name}）：${error instanceof Error ? error.message : String(error)}`);
      bad++;
      continue;
    }
    const found = judge(mutated);
    const red = found.length > 0 && found.some((p) => expect.test(p));
    console.log(`  ${red ? '✅' : '❌'} ${name} → ${red ? `判红（${found.length} 项）` : '未判红（门禁没牙）'}`);
    if (!red) bad++;
  }
  if (bad > 0) process.exit(3);
  console.log(`自检通过：${arms.length} 个变异体全部判红。`);
}