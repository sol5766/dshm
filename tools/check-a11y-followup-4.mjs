#!/usr/bin/env node
/**
 * 第 12 轮任务 9：R12-2 无障碍复核发现落地门禁（排除任务 7/6 文件）。
 *
 * 覆盖：
 *  A. DesktopPdfPreview：密码态播报可触发（phase+attempt 去重，每次重提允许再播），旧读屏名/描述保留；
 *  B. SettingRow：CHOICE 只读/不可写/无选项禁用；STRUCT/TEXT 只读禁用 + 字段名/当前值语义；
 *  C. SettingsModels：重载/取消/重试折叠/添加 4 处焦点环；折叠钮展开态 + 状态描述；
 *  D. SettingsPane：兼容模式 2 钮焦点环；插件字段分段 focusBox/selected/id/tablist 角色/方向键漫游；
 *  E. SettingsDevice：配置远程 Host / 撤销信任由裸 Text 改 Button（角色/焦点环/键盘可达）；
 *  F. DesktopFilesPane：FILL 导航器覆盖时隐藏的 PreviewBody 禁用/移出焦点/无障碍树；
 *  G. DesktopPermissionDefault / DesktopAccountOnboardingLayer：确认框 ALERT_DIALOG + 标题，旧 Escape/播报保留；
 *  H. CredentialSheet / SettingTextSheet / SettingStructSheet：输入字段名+错误关联、回执单次播报、按钮焦点环；
 *  I. DesktopCloudSyncRestore：3 钮焦点环，旧 DIALOG/播报/Escape 保留；
 *  J. DesktopCordisCardView：检查（运行圆钮/定义胶囊）/页签/换行/复制/打开面板 7 钮焦点环（R22-5 后含定义卡折叠行钮共 8 钮） + 页签方向键；选中态保留；
 *  K. DesktopExternalDirectory：DIALOG 角色/标题、关闭钮默认焦点+焦点环，背景阻断保留；
 *  L. DesktopDeepSeekKeyDialog：输入错误描述关联（aria-invalid/describedby 等价物），旧播报/角色保留；
 *  M. DesktopPiAiAddProfile：取消钮焦点环；
 *  N. 文案资源：desktop_a11y_section_expanded/collapsed base/en_US 同名、非空、英文无中文；
 *  O. 卫生：使用 desktopFocusBox 的文件均已导入；不引入不存在的 accessibilityExpanded；未改 ImmersiveMaterialKit/dialogMaterial。
 *
 * 用法：node tools/check-a11y-followup-4.mjs [--self-test]
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const V = 'entry/src/main/ets/view/';
const FILES = {
  pdf: D + 'DesktopPdfPreview.ets',
  settingRow: V + 'SettingRow.ets',
  models: V + 'SettingsModels.ets',
  pane: V + 'SettingsPane.ets',
  device: V + 'SettingsDevice.ets',
  files: D + 'DesktopFilesPane.ets',
  permission: D + 'DesktopPermissionDefault.ets',
  onboardingLayer: D + 'DesktopAccountOnboardingLayer.ets',
  credential: V + 'CredentialSheet.ets',
  textSheet: V + 'SettingTextSheet.ets',
  structSheet: V + 'SettingStructSheet.ets',
  cloudRestore: D + 'DesktopCloudSyncRestore.ets',
  cordis: D + 'DesktopCordisCardView.ets',
  externalDir: D + 'DesktopExternalDirectory.ets',
  keyDialog: D + 'DesktopDeepSeekKeyDialog.ets',
  piaiAdd: V + 'DesktopPiAiAddProfile.ets'
};
const STRING_FILES = ['entry/src/main/resources/base/element/string.json',
  'entry/src/main/resources/en_US/element/string.json'];

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function parseStrings(text) {
  const map = new Map();
  const data = JSON.parse(text);
  for (const entry of (data.string || [])) {
    if (entry && typeof entry.name === 'string') map.set(entry.name, entry.value || '');
  }
  return map;
}

function loadStrings() {
  return {
    baseText: readFileSync(join(ROOT, STRING_FILES[0]), 'utf8').replace(/\r\n/g, '\n'),
    enText: readFileSync(join(ROOT, STRING_FILES[1]), 'utf8').replace(/\r\n/g, '\n')
  };
}

function count(text, sub) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(sub, at)) >= 0) { n++; at += sub.length; }
  return n;
}

function slice(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = endAnchor === undefined ? text.length : text.indexOf(endAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

function judge(src, strings) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };
  const focus = 'focusBox(desktopFocusBox())';
  let base = new Map();
  let en = new Map();
  try {
    base = parseStrings(strings.baseText);
    en = parseStrings(strings.enText);
  } catch (error) {
    bad('N', 'string.json 无法解析：' + error.message);
  }

  // ---- A. DesktopPdfPreview ----
  {
    const t = src.pdf;
    need('A', /@State @Watch\('passwordChanged'\) private wrongPassword: boolean = false;/.test(t),
      'PdfPreview 旧 wrongPassword watch 被删除');
    need('A', /@State @Watch\('passwordChanged'\) private passwordFeedback: number = 0;/.test(t),
      'PdfPreview 缺 passwordFeedback 播报触发器');
    need('A', /private passwordAttempt: number = 0;/.test(t), 'PdfPreview 缺 passwordAttempt 计数');
    need('A', /private lastPasswordAnnouncement: number = 0;/.test(t), 'PdfPreview 缺去重记录');
    need('A', /private passwordChanged\(\): void \{\n\s*if \(this\.phase !== 'password'\) \{ return; \}\n\s*const attempt = this\.passwordAttempt;\n\s*if \(attempt === 0 \|\| attempt === this\.lastPasswordAnnouncement\) \{ return; \}\n\s*this\.lastPasswordAnnouncement = attempt;/.test(t),
      'passwordChanged 未按 phase + attempt 单次播报');
    need('A', /this\.passwordAttempt \+= 1;\n\s*this\.wrongPassword = password\.length > 0;\n\s*this\.phase = 'password';\n\s*this\.passwordFeedback = this\.passwordAttempt;/.test(t),
      'load() 密码态未在 phase 设定后触发 passwordFeedback');
    need('A', /sendAccessibilityEvent/.test(t), 'PdfPreview 播报送达缺失');
    need('A', /\.accessibilityText\(\$r\('app\.string\.desktop_pdf_password_placeholder'\)\)/.test(t),
      'PdfPreview 密码输入读屏名回退');
    need('A', /\.accessibilityDescription\(this\.wrongPassword \? \$r\('app\.string\.desktop_pdf_password_incorrect'\)/.test(t),
      'PdfPreview 密码错误描述回退');
  }

  // ---- B. SettingRow ----
  {
    const t = src.settingRow;
    need('B', count(t, focus) >= 9, 'SettingRow 焦点环不足 9 处');
    need('B', count(t, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })') >= 4,
      'SettingRow 重置/CHOICE/STRUCT/TEXT 未全部为 Button');
    const choice = slice(t, "} else if (this.item.kind === SettingKind.CHOICE)", "} else if (this.item.kind === SettingKind.STRUCT)");
    need('B', /\.enabled\(this\.item\.hostWritable && !this\.item\.readOnly && this\.item\.choices\.length > 0\)\n\s*\/\/ 键盘可达/.test(choice),
      'CHOICE 只读/不可写未禁用（仍可聚焦弹无效菜单）');
    need('B', /\.bindMenu\(desktopSettingsChoiceMenu/.test(choice), 'CHOICE 弹出菜单行为丢失');
    need('B', /\.opacity\(1\)\n\s*\.accessibilityText\(this\.labelOf\(this\.item\)\)\n\s*\.accessibilityDescription\(this\.valueLabelOf\(this\.item\)\)/.test(choice),
      'CHOICE 读屏顺序未对齐字段名→当前值（R13 a11y #14）');
    need('B', /\.enabled\(this\.item\.hostWritable && !this\.item\.readOnly && this\.item\.choices\.length > 0\)[\s\S]{0,600}?\.opacity\(1\)/.test(choice),
      'CHOICE 禁用态未显式还原不透明度（R13 R-03）');
    const structText = slice(t, "} else if (this.item.kind === SettingKind.STRUCT)", "private accessibilityLabel()");
    need('B', count(structText, '.enabled(!this.item.readOnly)') === 2, 'STRUCT/TEXT 只读未禁用');
    need('B', count(structText, '.accessibilityText(this.labelOf(this.item))') === 2, 'STRUCT/TEXT 缺字段名读屏名');
    need('B', /\.accessibilityDescription\(this\.structValueText\(this\.item\)\)/.test(structText), 'STRUCT 缺当前值描述');
    need('B', /\.accessibilityDescription\(this\.item\.textValue\.length > 0 \? this\.item\.textValue :\n\s*this\.resText\(\$r\('app\.string\.settings_not_set'\)\)\)/.test(structText),
      'TEXT 缺当前值描述');
    need('B', /this\.onEditStruct\(this\.item\);/.test(structText) && /this\.onEditText\(this\.item\);/.test(structText),
      'STRUCT/TEXT 编辑回调丢失');
    need('B', count(structText, '.opacity(1)') === 2, 'STRUCT/TEXT 禁用态未显式还原不透明度（R13 R-03）');
    need('B', /\.accessibilitySelected\(this\.linkPickerOpen\)/.test(t), 'SettingRow 链接打开方式展开态回退');
  }

  // ---- C. SettingsModels ----
  {
    const t = src.models;
    need('C', count(t, focus) >= 14, 'SettingsModels 焦点环不足 14 处');
    need('C', /Button\(\$r\('app\.string\.desktop_deepseek_reload'\), \{ buttonStyle: ButtonStyleMode\.TEXTUAL \}\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '模型重载按钮缺焦点环');
    need('C', /Button\(\$r\('app\.string\.desktop_deepseek_cancel'\), \{ buttonStyle: ButtonStyleMode\.TEXTUAL \}\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '内联编辑器取消按钮缺焦点环');
    need('C', /\.key\('desktopPiAiRetryPolicy-' \+ p\.route\)\n\s*\.accessibilitySelected\(this\.expandedPiAiRetry === p\.route\)\n\s*\.accessibilityStateDescription\(this\.expandedPiAiRetry === p\.route \?\n\s*\$r\('app\.string\.desktop_a11y_section_expanded'\) : \$r\('app\.string\.desktop_a11y_section_collapsed'\)\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '重试策略折叠钮缺展开态/状态描述/焦点环');
    need('C', /Button\(\$r\('app\.string\.desktop_settings_models_piai_add'\)\)[\s\S]{0,260}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.onClick\(\(\): void => \{ this\.onAddProvider\(\); \}\)/.test(t),
      '添加 PiAI 提供方按钮缺焦点环');
    need('C', /this\.expandedPiAiRetry = this\.expandedPiAiRetry === p\.route \? '' : p\.route;/.test(t),
      '重试策略折叠切换行为丢失');
  }

  // ---- D. SettingsPane ----
  {
    const t = src.pane;
    need('D', /import \{ KeyCode \} from '@kit\.InputKit';/.test(t), 'SettingsPane 缺 KeyCode 导入');
    need('D', /import \{[^}]*\bdesktopFocusBox\b[^}]*\} from '\.\.\/desktop\/DesktopFocus';/.test(t), 'SettingsPane 缺 desktopFocusBox 导入');
    need('D', /import \{[^}]*\boutlineFocusBox\b[^}]*\} from '\.\.\/desktop\/DesktopFocus';/.test(t), 'SettingsPane 缺 outlineFocusBox 导入');
    const nav = slice(t, 'private desktopNavCell(id: string, index: number)', '@Builder\n  tabBar()');
    need('D', nav.length > 0 && count(nav, '.focusBox(outlineFocusBox())') === 1 && !/\.focusBox\(desktopFocusBox\(\)\)/.test(nav),
      'desktopNavCell 焦点环须为 WebUI 外沿 outlineFocusBox()');
    need('D', /\.focusBox\(outlineFocusBox\(\)\)\n\s*\.focusOnTouch\(false\)/.test(nav), 'desktopNavCell 外沿焦点环缺 focusOnTouch(false)');
    const compat = slice(t, 'private compatibilitySection()', '@Builder\n  private desktopNavigation()');
    need('D', count(compat, '.focusBox(desktopFocusBox()).focusOnTouch(false)') === 2, '兼容模式两动作钮焦点环不足 2');
    need('D', /settings_compatibility_open'\)[\s\S]{0,520}?this\.onOpenWebCompatibility\?\.\(false\)/.test(compat),
      '兼容模式打开动作丢失');
    need('D', /settings_compatibility_default'\)[\s\S]{0,900}?this\.onOpenWebCompatibility\?\.\(true\)/.test(compat),
      '兼容模式设默认动作丢失');
    const seg = slice(t, "Row({ space: 2 }) {\n          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n            // WebUI SegmentedControl.module.css:48-50 `.tab`：13/20/500。\n            Text($r('app.string.desktop_plugin_fields_native'))", "if (!this.nativePluginFieldsAvailable())");
    need('D', count(seg, '.focusBox(desktopFocusBox()).focusOnTouch(false)') === 2, '插件字段分段两钮焦点环不足 2');
    need('D', count(seg, '.accessibilitySelected(') === 2, '插件字段分段缺选中态');
    need('D', /\.accessibilityRole\(AccessibilityRoleType\.TAB_BAR\)/.test(seg), '分段容器缺 tablist 组角色');
    need('D', /\.id\('desktopPluginViewNative'\)/.test(seg) && /\.id\('desktopPluginViewWeb'\)/.test(seg),
      '分段钮缺 requestFocus id');
    need('D', /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.pluginViewTabKey\(true, event\)\)/.test(seg) &&
      /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.pluginViewTabKey\(false, event\)\)/.test(seg),
      '分段钮缺方向键接线');
    const walk = slice(t, 'private pluginViewTabKey(', '// ───────────── 通用 · 插件设置扩展');
    need('D', /KEYCODE_DPAD_LEFT/.test(walk) && /KEYCODE_DPAD_RIGHT/.test(walk) &&
      /KEYCODE_DPAD_UP/.test(walk) && /KEYCODE_DPAD_DOWN/.test(walk) &&
      /code === KeyCode\.KEYCODE_MOVE_HOME \|\| code === KeyCode\.KEYCODE_MOVE_END;/.test(walk), '分段方向键/Home/End 漫游不完整');
    need('D', /this\.pluginInterfaceNative = targetNative;/.test(walk) && /getFocusController\(\)\.requestFocus\(/.test(walk),
      '分段漫游未切换选中/跟随焦点');
    need('D', /this\.pluginInterfaceNative = true;/.test(seg) && /this\.pluginInterfaceNative = false;/.test(seg),
      '分段点击切换行为丢失');
  }

  // ---- E. SettingsDevice ----
  {
    const t = src.device;
    need('E', /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/.test(t), 'SettingsDevice 缺 desktopFocusBox 导入');
    need('E', !/Text\(\$r\('app\.string\.desktop_settings_device_remote_host'\)\)\n\s*\.fontSize\(Fs\.CAPTION\)\n\s*\.fontColor\(\$r\('sys\.color\.brand'\)\)\n\s*\.onClick/.test(t),
      '配置远程 Host 仍是裸 Text.onClick');
    need('E', !/Text\(\$r\('app\.string\.desktop_settings_device_forget_host'\)\)\n\s*\.fontSize\(Fs\.CAPTION\)\n\s*\.fontColor\(\$r\('sys\.color\.alert'\)\)\n\s*\.onClick/.test(t),
      '撤销信任仍是裸 Text.onClick');
    need('E', /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\n\s*Text\(\$r\('app\.string\.desktop_settings_device_remote_host'\)\)\n\s*\.fontSize\(Fs\.CAPTION\)\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)\n\s*\}\n\s*\.padding\(0\)\n\s*\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_settings_device_remote_host'\)\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.onClick\(\(\) => \{\n\s*this\.onPairHost\(\);/.test(t),
      '配置远程 Host 未改为可聚焦 Button（R13D-11 语义色）');
    need('E', /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\n\s*Text\(\$r\('app\.string\.desktop_settings_device_forget_host'\)\)\n\s*\.fontSize\(Fs\.CAPTION\)\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)\n\s*\}\n\s*\.padding\(0\)\n\s*\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_settings_device_forget_host'\)\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.onClick\(\(\) => \{\n\s*this\.onRevokeHost\(h\.id\);/.test(t),
      '撤销信任未改为可聚焦 Button（R13D-11 语义色）');
    need('E', count(t, focus) === 2, 'SettingsDevice 焦点环数量异常');
  }

  // ---- F. DesktopFilesPane ----
  {
    const t = src.files;
    need('F', /private previewCoveredByNavigator\(\): boolean \{\n\s*return this\.navigatorView\.open && this\.navigatorMode\(\) === DesktopFileNavigatorMode\.FILL;\n\s*\}/.test(t),
      'FilesPane 缺预览覆盖判定');
    const body = slice(t, 'private PreviewWithNavigator()', 'if (this.navigatorView.open) {');
    need('F', /\.visibility\(this\.previewCoveredByNavigator\(\) \? Visibility\.Hidden : Visibility\.Visible\)/.test(body),
      'PreviewBody 显隐条件回退');
    need('F', /\.enabled\(!this\.previewCoveredByNavigator\(\)\)/.test(body) &&
      /\.tabStop\(false\)/.test(body) && !/\.focusable\(false\)/.test(body) &&
      !/\.focusable\(true\)/.test(body) && !/\.focusable\(!this\.previewCoveredByNavigator\(\)\)/.test(body),
      'PreviewBody 覆盖时未禁用/移出焦点（R177：用 tabStop(false)，禁用 focusable(false) 阻断子输入与 focusable(true) 无名停靠）');
    need('F', /\.accessibilityLevel\(this\.previewCoveredByNavigator\(\) \? 'no-hide-descendants' : 'auto'\)/.test(body),
      'PreviewBody 覆盖时仍在无障碍树');
    need('F', /this\.PreviewBody\(\)/.test(body), 'PreviewBody 渲染丢失');
  }

  // ---- G. PermissionDefault / OnboardingLayer ----
  {
    const p = src.permission;
    need('G', /\.key\('desktopDefaultPermissionRisk'\)\.width\('100%'\)\.padding\(\{ bottom: 24 \}\)\n\s*\/\/ Modal\.tsx:67-69[\s\S]{0,180}?\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_default_permission_confirm_title'\)\)\n\s*\.focusable\(true\)\.onKeyEvent/.test(p),
      '权限风险确认框缺 ALERT_DIALOG 角色/标题或 Escape 回退');
    need('G', /desktopDefaultPermissionRiskCancel/.test(p) && /desktopDefaultPermissionRiskConfirm/.test(p) &&
      /desktopDefaultPermissionRiskClose/.test(p), '权限确认框既有按钮丢失');
    const l = src.onboardingLayer;
    need('G', /\.key\('desktopAccountOnboardingConfirm'\)\.width\('100%'\)\.alignItems\(HorizontalAlign\.Start\)\n\s*\/\/ Modal\.tsx:67-69[\s\S]{0,300}?\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)\n\s*\.accessibilityText\(kind === 'skip' \? \$r\('app\.string\.desktop_account_onboarding_skip_title'\) :\n\s*\$r\('app\.string\.desktop_account_onboarding_no_credit_title'\)\)\n\s*\.focusable\(true\)\.onKeyEvent/.test(l),
      '引导确认层缺 ALERT_DIALOG 角色/标题或 Escape 回退');
    need('G', /@Prop @Watch\('announceView'\) view: DesktopOnboardingView/.test(l) &&
      /private announce\(message: Resource\): void[\s\S]{0,500}?sendAccessibilityEvent/.test(l), '引导层既有状态播报回退');
  }

  // ---- H. 三个设置编辑浮层 ----
  const sheetChecks = [
    ['credential', 'CredentialSheet', 3],
    ['textSheet', 'SettingTextSheet', 2],
    ['structSheet', 'SettingStructSheet', 4]
  ];
  for (const [key, name, rings] of sheetChecks) {
    const t = src[key];
    need('H', /import \{ accessibility \} from '@kit\.AccessibilityKit';/.test(t), `${name} 缺 AccessibilityKit`);
    need('H', /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/.test(t), `${name} 缺 desktopFocusBox 导入`);
    need('H', /@Prop @Watch\('noteChanged'\) note: string = '';/.test(t) &&
      /@Prop @Watch\('noteChanged'\) noteOwned: boolean = false;/.test(t), `${name} 回执未挂 @Watch`);
    need('H', /private noteChanged\(\): void \{[\s\S]{0,700}?textAnnouncedForAccessibility = this\.note;[\s\S]{0,160}?sendAccessibilityEvent/.test(t),
      `${name} 回执单次播报送达缺失`);
    need('H', /this\.note === this\.lastAnnouncedNote/.test(t) && /this\.lastAnnouncedNote = ''/.test(t),
      `${name} 回执播报未去重/复位`);
    need('H', /private noteDescription\(\): string \{\n\s*return this\.noteOwned \? this\.note : '';\n\s*\}/.test(t),
      `${name} 缺回执/错误描述`);
    need('H', count(t, focus) === rings, `${name} 按钮焦点环数量应 ${rings}，实际 ${count(t, focus)}`);
    need('H', count(t, '.focusOnTouch(false)') >= rings, `${name} focusOnTouch(false) 缺失`);
    need('H', /\.onChange\(\(v: string\) => \{\n\s*this\.onDraftChange\(v\);/.test(t), `${name} 输入回调丢失`);
  }
  need('H', /TextInput\(\{ placeholder: \$r\('app\.string\.settings_credential_placeholder'\), text: this\.draft \}\)[\s\S]{0,700}?\.accessibilityText\(\$r\('app\.string\.settings_credential_placeholder'\)\)\n\s*\.accessibilityDescription\(this\.noteDescription\(\)\)/.test(src.credential),
    'CredentialSheet 输入缺字段名/错误描述关联');
  need('H', /this\.onSubmit\(\);/.test(src.credential) && /this\.onClear\(\);/.test(src.credential) && /this\.onClose\(\);/.test(src.credential),
    'CredentialSheet 写入/清除/关闭行为丢失');
  need('H', /TextInput\(\{ placeholder: this\.hints\(\)\.placeholder, text: this\.draft \}\)[\s\S]{0,400}?\.accessibilityText\(this\.label\)\n\s*\.accessibilityDescription\(this\.noteDescription\(\)\)/.test(src.textSheet),
    'SettingTextSheet 输入缺字段名/错误描述关联');
  need('H', /this\.onSubmit\(\);/.test(src.textSheet) && /this\.onClose\(\);/.test(src.textSheet),
    'SettingTextSheet 写入/关闭行为丢失');
  need('H', /TextArea\(\{ placeholder: 'JSON', text: this\.draft \}\)[\s\S]{0,400}?\.accessibilityText\(this\.label\)\n\s*\.accessibilityDescription\(this\.noteDescription\(\)\)/.test(src.structSheet),
    'SettingStructSheet 文本域缺字段名/错误描述关联');
  need('H', /this\.onRestore\(\);/.test(src.structSheet) && /this\.onSubmit\(\);/.test(src.structSheet) &&
    /this\.onUnset\(\);/.test(src.structSheet) && /this\.onClose\(\);/.test(src.structSheet),
    'SettingStructSheet 恢复/写入/恢复默认/关闭行为丢失');
  need('H', /if \(this\.item\.userSet\) \{/.test(src.structSheet), 'SettingStructSheet 恢复默认入口条件丢失');

  // ---- I. DesktopCloudSyncRestore ----
  {
    const t = src.cloudRestore;
    need('I', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(t), 'CloudSyncRestore 缺 desktopFocusBox 导入');
    need('I', count(t, focus) === 3 && count(t, '.focusOnTouch(false)') === 3, 'CloudSyncRestore 3 钮焦点环不足');
    need('I', /desktopCloudRestoreClose'\)\.height\(34\)\.onClick\(this\.onClose\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '关闭钮缺焦点环');
    need('I', /desktopCloudRestoreCheck'\)\.height\(34\)\.enabled\(!this\.busy\)\.onClick\(\(\): void => \{ this\.check\(\); \}\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '检查恢复结果钮缺焦点环');
    need('I', /desktopCloudRestoreInstall[\s\S]{0,220}?focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '恢复/安装钮缺焦点环');
    need('I', /\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/.test(t) &&
      /\.accessibilityText\(\$r\('app\.string\.desktop_cloud_restore'\)\)/.test(t), 'CloudSyncRestore 旧角色/标题回退');
    need('I', count(t, '.onKeyEvent(') === 2, 'CloudSyncRestore 旧 Escape 接线回退');
    need('I', /announceForAccessibilityNotInterrupt/.test(t), 'CloudSyncRestore 旧播报回退');
  }

  // ---- J. DesktopCordisCardView ----
  {
    const t = src.cordis;
    need('J', /import \{ KeyCode \} from '@kit\.InputKit';/.test(t), 'CordisCardView 缺 KeyCode 导入');
    need('J', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(t), 'CordisCardView 缺 desktopFocusBox 导入');
    need('J', count(t, focus) === 8 && count(t, '.focusOnTouch(false)') === 8, 'CordisCardView 8 钮焦点环不足');
    need('J', /desktopCordisInspect-' \+ this\.card\?\.id\)[\s\S]{0,260}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '检查钮缺焦点环');
    need('J', /desktopCordisSourceClient-' \+ this\.card\?\.id\)\.id\('desktopCordisSourceClient-' \+ this\.card\?\.id\)/.test(t) &&
      /desktopCordisSourceHost-' \+ this\.card\?\.id\)\.id\('desktopCordisSourceHost-' \+ this\.card\?\.id\)/.test(t),
      '页签缺 requestFocus id');
    need('J', /\.accessibilitySelected\(this\.clientSource\)/.test(t) &&
      /\.accessibilitySelected\(!this\.clientSource\)/.test(t) && /\.accessibilitySelected\(this\.wrap\)/.test(t),
      'Cordis 旧 selected 语义回退');
    need('J', /\.accessibilityRole\(AccessibilityRoleType\.TAB_BAR\)/.test(t), '页签行缺 tablist 组角色');
    need('J', /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.sourceTabKey\(true, event\)\)/.test(t) &&
      /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.sourceTabKey\(false, event\)\)/.test(t),
      '页签缺方向键接线');
    need('J', /private sourceTabKey\(clientTab: boolean, event: KeyEvent\): boolean \{[\s\S]{0,700}?KEYCODE_DPAD_LEFT[\s\S]{0,900}?getFocusController\(\)\.requestFocus\(/.test(t),
      '页签方向键漫游实现缺失');
    need('J', /const home = code === KeyCode\.KEYCODE_MOVE_HOME;/.test(t) &&
      /const end = code === KeyCode\.KEYCODE_MOVE_END;/.test(t) &&
      /const next = code === KeyCode\.KEYCODE_DPAD_RIGHT \|\| code === KeyCode\.KEYCODE_DPAD_DOWN;/.test(t) &&
      /const previous = code === KeyCode\.KEYCODE_DPAD_LEFT \|\| code === KeyCode\.KEYCODE_DPAD_UP;/.test(t) &&
      /if \(!home && !end && !next && !previous\) \{ return false; \}/.test(t),
      '页签方向键/Home/End 漫游守卫缺失');
    need('J', /copyText\(this\.source\(\)\)/.test(t) && /this\.openWeb\(\)/.test(t), 'Cordis 复制/打开面板行为丢失');
  }

  // ---- K. DesktopExternalDirectory ----
  {
    const t = src.externalDir;
    need('K', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(t), 'ExternalDirectory 缺 desktopFocusBox 导入');
    need('K', /Button\(\$r\('app\.string\.desktop_common_close'\)\)\.key\('desktopExternalDirectoryClose'\)\n\s*\.defaultFocus\(true\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(t),
      '外链目录关闭钮缺默认焦点/焦点环');
    need('K', /\.hitTestBehavior\(HitTestMode\.Default\)\n\s*\/\/ Modal\.tsx:67-69[\s\S]{0,160}?\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_experiment_add_workspace'\)\)/.test(t),
      '外链目录浮层缺 DIALOG 角色/可读名');
    need('K', /this\.stop\(\); this\.close\(this\.visit\);/.test(t), '外链目录关闭行为丢失');
    need('K', /\.accessibilityLevel\(this\.ready \? 'auto' : 'no-hide-descendants'\)/.test(t), '外链目录 Web 就绪前隐藏语义回退');
  }

  // ---- L. DesktopDeepSeekKeyDialog ----
  {
    const t = src.keyDialog;
    need('L', /private feedbackDescription\(\): string \{[\s\S]{0,400}?getStringSync\(message\.id\)/.test(t),
      'DeepSeek Key 缺错误描述解析');
    need('L', /\.accessibilityText\(\$r\('app\.string\.desktop_deepseek_key_label'\)\)\n\s*\.accessibilityDescription\(this\.feedbackDescription\(\)\)/.test(t),
      'DeepSeek Key 输入未关联错误描述');
    need('L', /syncFeedbackAnnouncement\(\): void[\s\S]{0,900}?sendAccessibilityEvent/.test(t) &&
      /announceForAccessibilityNotInterrupt/.test(t), 'DeepSeek Key 旧单次播报回退');
    need('L', /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)/.test(t) &&
      /desktopDialogEscapeClose/.test(t), 'DeepSeek Key 旧对话框角色/Escape 回退');
  }

  // ---- M. DesktopPiAiAddProfile ----
  {
    const t = src.piaiAdd;
    need('M', /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/.test(t), 'PiAiAddProfile 缺 desktopFocusBox 导入');
    need('M', /Button\(\$r\('app\.string\.desktop_deepseek_cancel'\), \{ buttonStyle: ButtonStyleMode\.TEXTUAL \}\)\n\s*\.key\('desktopPiAiProviderCancel'\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.onClick\(this\.onCancel\)/.test(t),
      'PiAiAddProfile 取消钮缺焦点环');
  }

  // ---- N. 文案资源 ----
  for (const key of ['desktop_a11y_section_expanded', 'desktop_a11y_section_collapsed']) {
    const bv = base.get(key);
    const ev = en.get(key);
    need('N', typeof bv === 'string' && bv.length > 0, `base 缺资源 ${key}`);
    need('N', typeof ev === 'string' && ev.length > 0, `en_US 缺资源 ${key}`);
    if (typeof ev === 'string') {
      need('N', !/[\u3400-\u9fff]/.test(ev), `en_US ${key} 含中文`);
    }
  }
  need('N', base.get('desktop_plan_open_named') === '打开计划 %1$s' &&
    en.get('desktop_plan_open_named') === 'Open plan %1$s', '既有文案 desktop_plan_open_named 被改');

  // ---- O. 卫生 ----
  for (const [key, text] of Object.entries(src)) {
    if (text.includes('focusBox(desktopFocusBox())')) {
      need('O', /import \{[^}]*desktopFocusBox[^}]*\} from '[^']*DesktopFocus';/.test(text), `${key} 使用 desktopFocusBox 但未导入`);
    }
    if (text.includes('focusBox(outlineFocusBox())')) {
      need('O', /import \{[^}]*outlineFocusBox[^}]*\} from '[^']*DesktopFocus';/.test(text), `${key} 使用 outlineFocusBox 但未导入`);
    }
    need('O', !/\.accessibilityExpanded\(/.test(text), `${key} 引入了不存在的 accessibilityExpanded`);
  }
  for (const key of ['permission', 'onboardingLayer']) {
    need('O', /import \{ dialogMaterial \} from 'platform';/.test(src[key]), `${key} 误删 dialogMaterial() 导入`);
  }
  return problems;
}

function runMain() {
  const sources = load();
  const strings = loadStrings();
  const problems = judge(sources, strings);
  if (problems.length > 0) {
    console.log(`❌ check-a11y-followup-4 判红 ${problems.length} 条：`);
    for (const p of problems) console.log('  ✗ ' + p);
    return 1;
  }
  console.log('✓ check-a11y-followup-4 通过：R12-2 无障碍复核项（PDF/SettingRow/模型/设置面板/设备/文件/弹窗/浮层/恢复/Cordis/外链/Key/文案/卫生）锚点齐全');
  return 0;
}

function runSelfTest() {
  const sources = load();
  const strings = loadStrings();
  const baseline = judge(sources, strings);
  if (baseline.length > 0) {
    console.log(`✗ 自检前置失败：基线本应通过，实际 ${baseline.length} 条`);
    for (const p of baseline.slice(0, 10)) console.log('  ✗ ' + p);
    return 1;
  }
  const mutations = [
    ['PDF 播报触发器退回无反馈', (s) => ({ ...s, pdf: s.pdf.replace('this.passwordFeedback = this.passwordAttempt;', '') }), /\[A\]/],
    ['PDF wrongPassword 旧 watch 删除', (s) => ({ ...s, pdf: s.pdf.replace("@State @Watch('passwordChanged') private wrongPassword: boolean = false;", '@State private wrongPassword: boolean = false;') }), /\[A\]/],
    ['PDF 密码错误描述丢失', (s) => ({ ...s, pdf: s.pdf.replace(/\.accessibilityDescription\(this\.wrongPassword \?/, '.accessibilityDescription((') }), /\[A\]/],
    ['SettingRow CHOICE 只读仍可聚焦', (s) => ({ ...s, settingRow: s.settingRow.replace(".enabled(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0)\n          // 键盘可达", '// 键盘可达') }), /\[B\]/],
    ['SettingRow STRUCT 只读仍可聚焦', (s) => ({ ...s, settingRow: s.settingRow.replace(".enabled(!this.item.readOnly)\n        .accessibilityText(this.labelOf(this.item))\n        .accessibilityDescription(this.structValueText(this.item))", ".accessibilityText(this.labelOf(this.item))\n        .accessibilityDescription(this.structValueText(this.item))") }), /\[B\]/],
    ['SettingRow CHOICE 读屏顺序退回值先于名', (s) => ({ ...s, settingRow: s.settingRow.replace("          .accessibilityText(this.labelOf(this.item))\n          .accessibilityDescription(this.valueLabelOf(this.item))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n        }\n      } else if (this.item.kind === SettingKind.STRUCT)", "          .accessibilityText(this.valueLabelOf(this.item))\n          .accessibilityDescription(this.labelOf(this.item))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n        }\n      } else if (this.item.kind === SettingKind.STRUCT)") }), /\[B\]/],
    ['SettingRow CHOICE 禁用态丢不透明度还原', (s) => ({ ...s, settingRow: s.settingRow.replace("          .opacity(1)\n          .accessibilityText(this.labelOf(this.item))\n          .accessibilityDescription(this.valueLabelOf(this.item))", "          .accessibilityText(this.labelOf(this.item))\n          .accessibilityDescription(this.valueLabelOf(this.item))") }), /\[B\]/],
    ['SettingRow STRUCT 缺值描述', (s) => ({ ...s, settingRow: s.settingRow.replace('        .accessibilityDescription(this.structValueText(this.item))\n', '') }), /\[B\]/],
    ['SettingRow TEXT 缺字段名', (s) => ({ ...s, settingRow: s.settingRow.replace("        .accessibilityText(this.labelOf(this.item))\n        .accessibilityDescription(this.item.textValue.length > 0 ? this.item.textValue :", "        .accessibilityDescription(this.item.textValue.length > 0 ? this.item.textValue :") }), /\[B\]/],
    ['模型重载钮丢焦点环', (s) => ({ ...s, models: s.models.replace("Button($r('app.string.desktop_deepseek_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n", "Button($r('app.string.desktop_deepseek_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n") }), /\[C\]/],
    ['模型移除折叠状态描述', (s) => ({ ...s, models: s.models.replace(".accessibilityStateDescription(this.expandedPiAiRetry === p.route ?\n              $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))\n", '') }), /\[C\]/],
    ['模型添加钮丢焦点环', (s) => ({ ...s, models: s.models.replace("        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.onAddProvider(); })", "        .onClick((): void => { this.onAddProvider(); })") }), /\[C\]/],
    ['兼容模式按钮丢焦点环', (s) => ({ ...s, pane: s.pane.replace("        .enabled(this.onOpenWebCompatibility !== undefined)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.onOpenWebCompatibility?.(false); })", "        .enabled(this.onOpenWebCompatibility !== undefined)\n        .onClick((): void => { this.onOpenWebCompatibility?.(false); })") }), /\[D\]/],
    ['分段控件丢选中态', (s) => ({ ...s, pane: s.pane.replace('            .accessibilitySelected(this.useNativePluginFields())\n', '') }), /\[D\]/],
    ['分段控件丢 tablist 角色', (s) => ({ ...s, pane: s.pane.replace('          .accessibilityRole(AccessibilityRoleType.TAB_BAR)\n', '') }), /\[D\]/],
    ['分段控件丢方向键接线', (s) => ({ ...s, pane: s.pane.replace('            .onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(true, event))\n', '') }), /\[D\]/],
    ['分段控件丢 Home/End', (s) => ({ ...s, pane: s.pane.replace('      code === KeyCode.KEYCODE_MOVE_HOME || code === KeyCode.KEYCODE_MOVE_END;\n', '') }), /\[D\]/],
    ['设备远程 Host 退回裸 Text', (s) => ({ ...s, device: s.device.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\n\s*Text\(\$r\('app\.string\.desktop_settings_device_remote_host'\)\)\n\s*\.fontSize\(Fs\.CAPTION\)\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)\n\s*\}\n\s*\.padding\(0\)\n\s*\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_settings_device_remote_host'\)\)\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*/, "Text($r('app.string.desktop_settings_device_remote_host'))\n              .fontSize(Fs.CAPTION)\n              .fontColor($r('app.color.desktop_state_business_primary'))\n              ") }), /\[E\]/],
    ['设备撤销信任丢焦点环', (s) => ({ ...s, device: s.device.replace("                    .accessibilityText($r('app.string.desktop_settings_device_forget_host'))\n                    .focusBox(desktopFocusBox()).focusOnTouch(false)\n", "                    .accessibilityText($r('app.string.desktop_settings_device_forget_host'))\n") }), /\[E\]/],
    ['文件预览覆盖仍进焦点/无障碍树', (s) => ({ ...s, files: s.files.replace(/          \.enabled\(!this\.previewCoveredByNavigator\(\)\)\n(?:.*\n)*?          \.tabStop\(false\)\n          \.accessibilityLevel\(this\.previewCoveredByNavigator\(\) \? 'no-hide-descendants' : 'auto'\)\n/, '') }), /\[F\]/],
    ['文件预览可见态退回 focusable(false) 阻断子输入', (s) => ({ ...s, files: s.files.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .focusable(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()') }), /\[F\]/],
    ['文件预览可见态退回容器 focusable(true)', (s) => ({ ...s, files: s.files.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .focusable(true)\n          .accessibilityLevel(this.previewCoveredByNavigator()') }), /\[F\]/],
    ['文件预览丢 tabStop(false)', (s) => ({ ...s, files: s.files.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .accessibilityLevel(this.previewCoveredByNavigator()') }), /\[F\]/],
    ['权限确认框丢 DIALOG 角色', (s) => ({ ...s, permission: s.permission.replace("      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n      .accessibilityText($r('app.string.desktop_default_permission_confirm_title'))\n", '') }), /\[G\]/],
    ['引导确认层丢 DIALOG 角色', (s) => ({ ...s, onboardingLayer: s.onboardingLayer.replace("      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n      .accessibilityText(kind === 'skip' ? $r('app.string.desktop_account_onboarding_skip_title') :\n        $r('app.string.desktop_account_onboarding_no_credit_title'))\n", '') }), /\[G\]/],
    ['引导层旧播报回退', (s) => ({ ...s, onboardingLayer: s.onboardingLayer.replace("@Prop @Watch('announceView') view: DesktopOnboardingView", '@Prop view: DesktopOnboardingView') }), /\[G\]/],
    ['凭据浮层回执不播报', (s) => ({ ...s, credential: s.credential.replace("@Prop @Watch('noteChanged') note: string = '';", "@Prop note: string = '';") }), /\[H\]/],
    ['凭据浮层输入无错误描述', (s) => ({ ...s, credential: s.credential.replace("          .accessibilityText($r('app.string.settings_credential_placeholder'))\n          .accessibilityDescription(this.noteDescription())\n", "          .accessibilityText($r('app.string.settings_credential_placeholder'))\n") }), /\[H\]/],
    ['凭据浮层丢焦点环', (s) => ({ ...s, credential: s.credential.replace('            .enabled(!this.busy)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onClick(() => {\n              this.onClose();', '            .enabled(!this.busy)\n            .onClick(() => {\n              this.onClose();') }), /\[H\]/],
    ['文本浮层输入缺字段名', (s) => ({ ...s, textSheet: s.textSheet.replace('            .accessibilityText(this.label)\n', '') }), /\[H\]/],
    ['结构浮层丢焦点环', (s) => ({ ...s, structSheet: s.structSheet.replace("            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onClick(() => {\n              this.onRestore();", "            .onClick(() => {\n              this.onRestore();") }), /\[H\]/],
    ['云同步恢复丢焦点环', (s) => ({ ...s, cloudRestore: s.cloudRestore.replace("          .key('desktopCloudRestoreClose').height(34).onClick(this.onClose)\n          .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.Auto)", "          .key('desktopCloudRestoreClose').height(34).onClick(this.onClose).hoverEffect(HoverEffect.Auto)") }), /\[I\]/],
    ['云同步恢复丢 DIALOG 角色', (s) => ({ ...s, cloudRestore: s.cloudRestore.replace('      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n', '') }), /\[I\]/],
    ['Cordis 页签丢焦点环', (s) => ({ ...s, cordis: s.cordis.replace("        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onKeyEvent((event: KeyEvent): boolean => this.sourceTabKey(true, event))\n", "        .onKeyEvent((event: KeyEvent): boolean => this.sourceTabKey(true, event))\n") }), /\[J\]/],
    ['Cordis 复制钮丢焦点环', (s) => ({ ...s, cordis: s.cordis.replace("        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { copyText(this.source()); })", "        .onClick((): void => { copyText(this.source()); })") }), /\[J\]/],
    ['Cordis 定义折叠钮丢焦点环', (s) => ({ ...s, cordis: s.cordis.replace("      .padding({ left: 6, right: 6 }).accessibilitySelected(this.expanded)\n      .focusBox(desktopFocusBox()).focusOnTouch(false)\n", "      .padding({ left: 6, right: 6 }).accessibilitySelected(this.expanded)\n") }), /\[J\]/],
    ['Cordis 页签丢方向键', (s) => ({ ...s, cordis: s.cordis.replace("    if (!home && !end && !next && !previous) { return false; }\n", '') }), /\[J\]/],
    ['Cordis 页签丢 id', (s) => ({ ...s, cordis: s.cordis.replace(".key('desktopCordisSourceHost-' + this.card?.id).id('desktopCordisSourceHost-' + this.card?.id)", ".key('desktopCordisSourceHost-' + this.card?.id)") }), /\[J\]/],
    ['外链目录丢 DIALOG 角色', (s) => ({ ...s, externalDir: s.externalDir.replace('      .accessibilityRole(AccessibilityRoleType.DIALOG)\n', '') }), /\[K\]/],
    ['外链目录关闭钮丢初始焦点', (s) => ({ ...s, externalDir: s.externalDir.replace('          .defaultFocus(true).focusBox(desktopFocusBox()).focusOnTouch(false)\n', '') }), /\[K\]/],
    ['DeepSeek Key 输入无错误描述', (s) => ({ ...s, keyDialog: s.keyDialog.replace("          .accessibilityText($r('app.string.desktop_deepseek_key_label'))\n          .accessibilityDescription(this.feedbackDescription())\n", "          .accessibilityText($r('app.string.desktop_deepseek_key_label'))\n") }), /\[L\]/],
    ['PiAi 取消钮丢焦点环', (s) => ({ ...s, piaiAdd: s.piaiAdd.replace(".key('desktopPiAiProviderCancel').focusBox(desktopFocusBox()).focusOnTouch(false)", ".key('desktopPiAiProviderCancel')") }), /\[M\]/],
    ['英文新文案含中文', (s, t) => ({ sources: s, strings: { ...t, enText: t.enText.replace('"name": "desktop_a11y_section_expanded",\n      "value": "Expanded"', '"name": "desktop_a11y_section_expanded",\n      "value": "已展开"') } }), /\[N\]/],
    ['缺少新文案键', (s, t) => ({ sources: s, strings: { ...t, baseText: t.baseText.replace('"name": "desktop_a11y_section_collapsed"', '"name": "desktop_a11y_section_missing"') } }), /\[N\]/],
    ['卫生：缺少 desktopFocusBox 导入', (s) => ({ ...s, piaiAdd: s.piaiAdd.replace("import { desktopFocusBox } from '../desktop/DesktopFocus';\n", '') }), /\[O\]/],
    ['卫生：缺少 outlineFocusBox 导入', (s) => ({ ...s, pane: s.pane.replace("import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';", "import { desktopFocusBox } from '../desktop/DesktopFocus';") }), /\[O\]/],
    ['SettingsPane desktopNavCell 退回内缩焦点环', (s) => ({ ...s, pane: s.pane.replace('      .focusBox(outlineFocusBox())\n      .focusOnTouch(false)', '      .focusBox(desktopFocusBox())\n      .focusOnTouch(false)') }), /\[D\]/],
    ['SettingsPane desktopNavCell 丢外沿 focusOnTouch(false)', (s) => ({ ...s, pane: s.pane.replace('      .focusBox(outlineFocusBox())\n      .focusOnTouch(false)', '      .focusBox(outlineFocusBox())') }), /\[D\]/],
    ['卫生：引入伪 API', (s) => ({ ...s, cordis: s.cordis.replace('.accessibilitySelected(this.wrap)', '.accessibilityExpanded(this.wrap)') }), /\[O\]/]
  ];
  let failed = 0;
  for (const [name, mutate, expected] of mutations) {
    let mutatedSources;
    let mutatedStrings = strings;
    try {
      const out = mutate({ ...sources }, { ...strings });
      if (out && out.sources) { mutatedSources = out.sources; mutatedStrings = out.strings; }
      else { mutatedSources = out; }
    } catch (error) {
      console.log(`  FAIL 自检异常 ${name}: ${error.message}`);
      failed++;
      continue;
    }
    const same = Object.keys(sources).every((key) => mutatedSources[key] === sources[key]) &&
      mutatedStrings.baseText === strings.baseText && mutatedStrings.enText === strings.enText;
    if (same) {
      console.log(`  FAIL 自检变异未命中：${name}`);
      failed++;
      continue;
    }
    const problems = judge(mutatedSources, mutatedStrings);
    if (problems.length === 0 || !problems.some((problem) => expected.test(problem))) {
      console.log(`  FAIL 自检未判红：${name}`);
      failed++;
    } else {
      console.log(`  PASS 自检判红：${name}`);
    }
  }
  if (failed > 0) {
    console.log(`✗ 自检失败：${failed} / ${mutations.length}`);
    return 1;
  }
  console.log(`✓ 自检通过：${mutations.length} / ${mutations.length} 项变异均判红`);
  return 0;
}

process.exit(process.argv.includes('--self-test') ? runSelfTest() : runMain());