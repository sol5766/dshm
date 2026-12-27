// R14 任务 5 门禁：交互/账户/引导/反馈/预设/浏览器/命令面板 R13 findings 回钉 + V-14 token。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const R = 'entry/src/main/resources/';
const FILES = {
  interaction: D + 'DesktopInteractionPane.ets',
  permission: D + 'DesktopPermissionDefault.ets',
  palette: D + 'DesktopCommandPalette.ets',
  account: D + 'DesktopAccountPane.ets',
  feedback: D + 'DesktopFeedbackDialog.ets',
  browser: D + 'DesktopBrowserPane.ets',
  onboarding: D + 'DesktopAccountOnboarding.ets',
  notice: D + 'DesktopAccountNoticeCard.ets',
  guide: D + 'DesktopPresetGuide.ets',
  viewer: D + 'DesktopPresetViewer.ets',
  shortcuts: D + 'DesktopShortcutDialog.ets',
  baseColor: R + 'base/element/color.json',
  darkColor: R + 'dark/element/color.json',
  baseSurface: R + 'base/element/desktop_surface_tokens.json',
  darkSurface: R + 'dark/element/desktop_surface_tokens.json',
  baseR14: R + 'base/element/desktop_account_r14.json',
  enR14: R + 'en_US/element/desktop_account_r14.json'
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function entry(text, name) {
  const re = new RegExp('"name"\\s*:\\s*"' + name + '"[\\s\\S]{0,80}?"value"\\s*:\\s*"([^"]*)"');
  const m = text.match(re);
  return m ? m[1] : undefined;
}
function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ ' + msg); };

  // A. InteractionPane（V-03）：PlanReview/Question 5 钮 outline/primary md。
  {
    const s = t.interaction;
    for (const [key, label] of [
      ['desktopPlanReviewDiscuss', 'PlanReview 讨论钮'], ['desktopPlanReviewApprove', 'PlanReview 批准钮'],
      ['desktopQuestionHold', '等待钮'], ['desktopQuestionSkip', '跳过钮'], ['desktopQuestionContinue', '继续/提交钮']
    ]) {
      need(s.includes(".key('" + key + "').height(36)") && s.includes('padding({ left: 14, right: 14, top: 0, bottom: 0 })'),
        'InteractionPane ' + label + ' 未取 md（h36/pad 0 14）');
    }
    need(!/key\('desktop(PlanReviewDiscuss|QuestionHold|QuestionSkip)'\)[\s\S]{0,120}?TEXTUAL/.test(s),
      'InteractionPane outline 钮仍残留 TEXTUAL');
    need(s.includes('desktop_hairline_l3') && s.includes('.opacity(this.questionLocked() ? 0.4 : 1)'),
      'InteractionPane outline/primary 缺 border-l3 或禁用 0.4');
    need(s.includes('.enabled(this.questionContinueEnabled()).opacity(this.questionContinueEnabled() ? 1 : 0.4)'),
      'InteractionPane 继续/提交钮缺可用性守卫/禁用 0.4');
    need(s.includes('private questionContinueEnabled(): boolean'), 'InteractionPane 缺 questionContinueEnabled helper');
  }

  // B. PermissionDefault（V-06）：cancel outline md / confirm primary md，保留 minWidth 72/136。
  {
    const s = t.permission;
    need(!s.includes('ButtonStyleMode.EMPHASIZED'), 'PermissionDefault 仍残留 EMPHASIZED');
    need(s.includes("Button($r('app.string.desktop_default_permission_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })")
      && s.includes("Button($r('app.string.desktop_default_permission_confirm_enable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })"),
      'PermissionDefault 按钮未改 NORMAL');
    need(s.includes('.constraintSize({ minWidth: 72 })') && s.includes('.constraintSize({ minWidth: 136 })'),
      'PermissionDefault 丢失 minWidth 72/136');
    need(s.includes('.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })'),
      'PermissionDefault 取消钮 outline border 缺少 radius（后置 border 会清掉 borderRadius）');
    need(s.includes('this.cancelHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent')
      && s.includes('$r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\')')
      && s.includes('.enabled(this.acknowledged && this.writable && !this.saving)')
      && !s.includes('.opacity(this.acknowledged && this.writable && !this.saving ? 1 : 0.4)'),
      'PermissionDefault 缺 hover/primary 配色/enabled 守卫，或禁用态叠 .opacity(0.4) 双重变暗');
  }

  // C. CommandPalette（V-06）：风险确认两钮同规格。
  {
    const s = t.palette;
    need(s.includes(".key('desktopPermissionRiskCancel').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })")
      && s.includes('.borderRadius(Radius.M).constraintSize({ minWidth: 72 })'),
      'CommandPalette 风险取消钮未取 outline md');
    need(s.includes(".key('desktopPermissionRiskConfirm').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })")
      && s.includes('.borderRadius(Radius.M).constraintSize({ minWidth: 136 })'),
      'CommandPalette 风险确认钮未取 primary md');
    need(s.includes('this.riskCancelHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent')
      && s.includes('$r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\')')
      && s.includes('.enabled(this.agreed).opacity(this.agreed ? 1 : 0.4)'),
      'CommandPalette 风险确认缺 hover/禁用 0.4');
    need(!/desktop_permission_risk_cancel'[\s\S]{0,120}?TEXTUAL/.test(s), 'CommandPalette 风险取消钮仍残留 TEXTUAL');
  }

  // D. AccountPane（V-10）：Outlined/SignOut 重试/确认/SignIn 主按钮。
  {
    const s = t.account;
    need(s.includes(".constraintSize({ minWidth: 72 })") && s.includes('desktop_hairline_l2')
      && s.includes('this.outlinedHovered === id && enabled() ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent')
      && s.includes('.opacity(enabled() ? 1 : 0.4)'),
      'AccountPane Outlined 未取 outline md（minW 72/l2/hover/禁用 0.4）');
    need(s.includes('private signOutEnabled(): boolean') && s.includes('private signInEnabled(): boolean'),
      'AccountPane 缺 signOutEnabled/signInEnabled helper');
    need((s.match(/padding\(\{ left: 16, right: 16, top: 0, bottom: 0 \}\)/g) || []).length >= 3
      && (s.match(/\.fontWeight\(FontWeight\.Medium\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/g) || []).length >= 3,
      'AccountPane 主按钮缺 pad 0 16 / 500 字重');
    need(s.includes('.enabled(this.signInEnabled())') || s.includes('.opacity(this.signInEnabled() ? 1 : 0.4)'),
      'AccountPane 主登录钮缺禁用 0.4');
    need(s.includes('$r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\')'),
      'AccountPane 主按钮缺 hover primary-hover');
  }

  // E. FeedbackDialog（V-11）。
  {
    const s = t.feedback;
    need(!s.includes('hoverEffect(HoverEffect.Auto)'), 'FeedbackDialog 仍残留 HoverEffect.Auto');
    need(s.includes("$r('app.color.desktop_approval_primary_hover') :\n            $r('app.color.desktop_action_fill')")
      && s.includes('.opacity(this.sending ? 0.4 : 1)')
      && s.includes(".fontColor($r('app.color.desktop_surface_label_primary_foreground'))"),
      'FeedbackDialog 提交钮未取 primary（action_fill/hover/foreground/禁用 0.4）');
  }

  // F. BrowserPane（V-12）：restore sm primary。
  {
    const s = t.browser;
    need(s.includes("Button($r('app.string.desktop_browser_restore'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })")
      && s.includes('.fontSize(Fs.CAPTION)') && s.includes('.height(28).borderRadius(Radius.S).padding({ left: 10, right: 10, top: 0, bottom: 0 })')
      && s.includes('this.restoreHovered ? $r(\'app.color.desktop_approval_primary_hover\')') && s.includes('hoverEffect(HoverEffect.None)'),
      'BrowserPane 恢复钮未取 sm primary（h28/r8/12/pad 0 10/hover）');
  }

  // G. Onboarding（V-14）：新 token + secondary 叠加 hover + 14/22。
  {
    const s = t.onboarding;
    need(entry(t.baseColor, 'onboarding_secondary_fill') === '#FFFFFF', 'base color.json 缺 onboarding_secondary_fill=#FFFFFF');
    need(entry(t.darkColor, 'onboarding_secondary_fill') === '#48494C', 'dark color.json 缺 onboarding_secondary_fill=#48494C');
    need(entry(t.baseSurface, 'onboarding_secondary_fill') === undefined && entry(t.darkSurface, 'onboarding_secondary_fill') === undefined,
      'onboarding_secondary_fill 不得重复登记在 desktop_surface_tokens.json');
    need(s.includes("$r('app.color.onboarding_secondary_fill'))") && !/Action[\s\S]{0,1200}?workspace_panel/.test(s.slice(s.indexOf('private Action('), s.indexOf('private Artwork()'))),
      'Onboarding Action secondary 底未取 onboarding_secondary_fill');
    need(s.includes(".backgroundColor(!primary && this.hoveredAction === key && this.actionActive(enabled) ?\n          $r('app.color.desktop_surface_hover') : Color.Transparent)"),
      'Onboarding secondary hover 叠加层缺失');
    need(s.includes('.fontSize(Fs.SECONDARY).lineHeight(22)'), 'Onboarding 按钮字未取 14/22');
  }

  // H. AccountNoticeCard（V-18/V-21）。
  {
    const s = t.notice;
    need(s.includes('space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) }') && s.includes(".width('100%').margin({ top: 12 })"),
      'AccountNoticeCard 动作行 gap 8 / margin-top 12 未对齐');
    need(s.includes(".key('desktopAccountNoticeAction-' + index).fontSize(Fs.SECONDARY)"), 'AccountNoticeCard action 字号未保持 14');
    need(s.includes(".fontSize(Fs.SECONDARY).lineHeight(20)\n            .fontWeight(500)"), 'AccountNoticeCard 标题 14/20/500 回退');
  }

  // I. PresetGuide / PresetViewer（a11y #9）。
  {
    const g = t.guide;
    need(g.includes('.accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.presetName)'),
      'PresetGuide 缺 DIALOG 角色/可读标题');
    need(g.includes('.defaultFocus(this.initialUsage === usage)'), 'PresetGuide 页签初始焦点回退');
    const v = t.viewer;
    need(v.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)')
      && v.includes(".accessibilityText($r('app.string.desktop_preset_view_title', this.presetName))"),
      'PresetViewer 缺 DIALOG 角色/可读标题');
    need(v.includes('.defaultFocus(true)'), 'PresetViewer 底部关闭钮初始焦点回退');
  }

  // J. ShortcutDialog（LOC-18 本文件部分）：录制提示资源化，en 无中文。
  {
    const s = t.shortcuts;
    need(!/['"][^'"]*[\u4e00-\u9fff][^'"]*['"]/.test(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')),
      'DesktopShortcutDialog 仍有硬编码中文文案');
    need(s.includes("$r('app.string.desktop_account_r14_shortcut_max_two_keys')")
      && s.includes("$r('app.string.desktop_account_r14_shortcut_meta_key_issue')"),
      'DesktopShortcutDialog 未使用 R14 资源键');
    for (const key of ['desktop_account_r14_shortcut_meta_key_issue', 'desktop_account_r14_shortcut_max_two_keys']) {
      need(!!entry(t.baseR14, key), 'base desktop_account_r14.json 缺 ' + key);
      const en = entry(t.enR14, key);
      need(!!en && !/[\u4e00-\u9fff]/.test(en), 'en_US desktop_account_r14.json 缺/漂移 ' + key);
    }
  }
  return problems;
}

const original = load();
for (const [k, rel] of Object.entries(FILES)) {
  if (!original[k]) {
    console.error('✗ 缺少受检文件/资源：' + rel);
    process.exit(2);
  }
}
const problems = judge(original);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R14 任务 5：交互/账户/引导/反馈/预设/浏览器/命令面板视觉与无障碍回钉');

if (process.argv.includes('--self-test')) {
  const rep = (key, from, to) => (t) => ({ ...t, [key]: t[key].replace(from, to) });
  const mutations = [
    ['Interaction 跳过钮回 h28', rep('interaction', ".key('desktopQuestionSkip').height(36)", ".key('desktopQuestionSkip').height(28)"), /InteractionPane 跳过钮/],
    ['PermissionDefault 回 EMPHASIZED', rep('permission', "Button($r('app.string.desktop_default_permission_confirm_enable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", "Button($r('app.string.desktop_default_permission_confirm_enable'), { buttonStyle: ButtonStyleMode.EMPHASIZED })"), /PermissionDefault/],
    ['PermissionDefault 丢 minWidth 136', rep('permission', ".constraintSize({ minWidth: 136 })", ''), /minWidth 72\/136/],
    ['PermissionDefault 取消钮后置 border 清圆角', rep('permission', ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })", ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })"), /取消钮 outline border/],
    ['PermissionDefault 禁用态叠 .opacity(0.4) 双重变暗', rep('permission', '.enabled(this.acknowledged && this.writable && !this.saving)', '.enabled(this.acknowledged && this.writable && !this.saving).opacity(this.acknowledged && this.writable && !this.saving ? 1 : 0.4)'), /PermissionDefault/],
    ['CommandPalette 风险确认丢 hover', rep('palette', "$r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))", "$r('app.color.desktop_surface_hover') : $r('app.color.desktop_action_fill'))"), /CommandPalette/],
    ['AccountPane Outlined 丢 hover', rep('account', "this.outlinedHovered === id && enabled() ? $r('app.color.desktop_surface_hover') : Color.Transparent", "Color.Transparent"), /Outlined/],
    ['Feedback 提交钮回系统高亮', rep('feedback', 'this.submitHovered = hovered; }).hoverEffect(HoverEffect.None)', 'this.submitHovered = hovered; }).hoverEffect(HoverEffect.Auto)'), /FeedbackDialog/],
    ['Browser 恢复钮回 h32', rep('browser', '.height(28).borderRadius(Radius.S).padding({ left: 10, right: 10, top: 0, bottom: 0 })', '.height(32).borderRadius(Radius.S).padding({ left: 10, right: 10, top: 0, bottom: 0 })'), /BrowserPane/],
    ['V-14 暗档 token 漂移', rep('darkColor', '"value": "#48494C"', '"value": "#2C2C2E"'), /onboarding_secondary_fill/],
    ['Onboarding secondary 丢叠加 hover', rep('onboarding', "$r('app.color.desktop_surface_hover') : Color.Transparent)", "Color.Transparent)"), /secondary hover/],
    ['Notice 动作行回 cross 6', rep('notice', 'cross: LengthMetrics.vp(8)', 'cross: LengthMetrics.vp(6)'), /gap 8/],
    ['PresetGuide 丢 DIALOG', rep('guide', ".accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.presetName)", ''), /PresetGuide/],
    ['PresetViewer 丢标题', rep('viewer', ".accessibilityText($r('app.string.desktop_preset_view_title', this.presetName))", ''), /PresetViewer/],
    ['ShortcutDialog 回硬编码中文', rep('shortcuts', "this.report($r('app.string.desktop_account_r14_shortcut_max_two_keys'), true);", "this.report('请松开', true);"), /硬编码|R14 资源键/],
    ['R14 en 含中文', rep('enR14', 'System keys cannot be used as ArkUI shortcuts.', '系统键'), /en_US/]
  ];
  let missed = 0;
  for (const [name, mutate, expect] of mutations) {
    const mutated = mutate({ ...original });
    if (mutated.interaction === original.interaction && mutated.permission === original.permission &&
      mutated.palette === original.palette && mutated.account === original.account &&
      mutated.feedback === original.feedback && mutated.browser === original.browser &&
      mutated.darkColor === original.darkColor && mutated.onboarding === original.onboarding &&
      mutated.notice === original.notice && mutated.guide === original.guide &&
      mutated.viewer === original.viewer && mutated.shortcuts === original.shortcuts &&
      mutated.enR14 === original.enR14) {
      console.error('✗ 自检：变异锚点未命中（' + name + '）');
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error('✗ 自检：变异体未判红（' + name + '）');
      missed += 1;
    }
  }
  if (missed) process.exit(1);
  console.log('PASS check-account-r14 --self-test（' + mutations.length + ' 个变异体全部判红）');
}