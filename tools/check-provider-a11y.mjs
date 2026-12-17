#!/usr/bin/env node
/**
 * 门禁：设置→模型页可点击行/文本动作与 PiAiProviderSheet 协议选择的无障碍/键盘（2026-12-17 第 6 轮任务 16）。
 *
 * 真源：
 *   - 随包 WebUI `dsh-client-ui-settings-models/src/client/ModelRow.tsx:156-175`
 *     （pointer shortcut 必须配真实 button 承载键盘与辅助技术，aria-expanded）；
 *   - `dsh-client-ui-settings-models/src/client/ProviderEditor.tsx:646-665`
 *     （API 协议是原生 `<select><option>`，天然键盘/读屏可选）；
 *   - ArkUI 约定：可聚焦行/文本必须显式 focusable + tabIndex + focusBox(desktopFocusBox())
 *     + focusOnTouch(false)，Enter/小键盘 Enter/Space 走 onKeyEvent，onClick 过滤
 *     SourceType.KEY 避免重复激活；禁用项 focusable(false)/tabIndex(-1) 且键盘不触发。
 *
 * 受检文件：
 *   entry/src/main/ets/view/SettingsModels.ets
 *   entry/src/main/ets/view/PiAiProviderSheet.ets
 *
 * --self-test 注入退化：逐项删焦点/键盘/角色/选中态/禁用门控/过滤/焦点环、恢复旧
 * focusOnTouch(true)、协议行 Button 化、删模态材质/菜单/视觉底色，每一针都必须判红。
 *
 * 退出码：0 通过；1 断言失败；2 源缺失。
 * 用法：node tools/check-provider-a11y.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const MODELS = join(ROOT, 'entry/src/main/ets/view/SettingsModels.ets');
const SHEET = join(ROOT, 'entry/src/main/ets/view/PiAiProviderSheet.ets');

let failures = 0;
let quiet = false;

function check(name, ok, detail = '') {
  if (ok) {
    if (!quiet) { console.log('  ok   ' + name); }
    return;
  }
  failures += 1;
  if (!quiet) { console.error('  FAIL ' + name + (detail.length > 0 ? ' — ' + detail : '')); }
}

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) { return ''; }
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) { return text.slice(start); }
  return text.slice(start, end);
}

function judgeModels(source) {
  check('SettingsModels: 导入共享 desktopFocusBox',
    source.includes("import { desktopFocusBox } from '../desktop/DesktopFocus';"));
  check('SettingsModels: 导入 KeyCode',
    source.includes("import { KeyCode } from '@kit.InputKit';"));
  check('SettingsModels: 键盘激活 helper 仅响应 KeyType.Down + Enter/小键盘 Enter/Space',
    /private activationKey\(event: KeyEvent\): boolean \{[\s\S]*?event\.type !== KeyType\.Down[\s\S]*?KeyCode\.KEYCODE_ENTER[\s\S]*?KeyCode\.KEYCODE_NUMPAD_ENTER[\s\S]*?KeyCode\.KEYCODE_SPACE/.test(source));
  check('SettingsModels: 键盘激活 helper 在 Down 之前先拒绝非 Down 事件',
    /private activationKey\(event: KeyEvent\): boolean \{\s*\n\s*if \(event\.type !== KeyType\.Down\) \{ return false; \}/.test(source));

  // 1. 提供方卡内模型目录行（ProviderModels）
  const catalog = sliceBetween(source, 'private ProviderModels(provider: string) {', '\n  @Builder');
  const catalogRow = sliceBetween(catalog,
    'ForEach(this.providerModels(provider), (m: ModelOption) => {', '}, (m: ModelOption) =>');
  check('目录行: 非 Button Row', catalogRow.includes('Row() {') && !catalogRow.includes('Button('));
  check('目录行: accessibilityRole(BUTTON)', catalogRow.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)'));
  check('目录行: accessibilitySelected 当前模型',
    catalogRow.includes('.accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)'));
  check('目录行: focusable(true)', catalogRow.includes('.focusable(true)'));
  check('目录行: tabIndex(0)', catalogRow.includes('.tabIndex(0)'));
  check('目录行: focusBox(desktopFocusBox())', catalogRow.includes('.focusBox(desktopFocusBox())'));
  check('目录行: focusOnTouch(false) 且无 focusOnTouch(true)',
    catalogRow.includes('.focusOnTouch(false)') && !catalogRow.includes('.focusOnTouch(true)'));
  check('目录行: onKeyEvent 经 activationKey 触发 onSelectModel',
    catalogRow.includes('.onKeyEvent((event: KeyEvent): boolean => {') &&
    /if \(!this\.activationKey\(event\)\) \{ return false; \}\s*this\.onSelectModel\(m\.provider, m\.modelId, this\.effortFor\(m\)\);\s*return true;/.test(catalogRow));
  check('目录行: onClick 过滤 SourceType.KEY 并保留选择回调',
    catalogRow.includes('if (event.source !== SourceType.KEY) {') &&
    catalogRow.includes('this.onSelectModel(m.provider, m.modelId, this.effortFor(m));'));
  check('目录行: 视觉度量保留（padding 6/6/6/12 + 圆角 + 发丝）',
    catalogRow.includes('.padding({ left: 12, right: 6, top: 6, bottom: 6 })') &&
    catalogRow.includes('.borderRadius(Radius.L)') &&
    catalogRow.includes('.borderWidth(DESKTOP_HAIRLINE_BORDER)'));

  // 2. provider 模型目录展开/收起行
  const toggle = sliceBetween(source, ".key('desktopModelProviderCatalogToggle-' + provider)", 'this.ProviderModels(provider)');
  check('展开行: accessibilityRole(BUTTON)', toggle.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)'));
  check('展开行: accessibilityText 随展开态切换',
    toggle.includes('this.expandedProvider === provider ?') &&
    toggle.includes("$r('app.string.desktop_model_provider_models_hide')") &&
    toggle.includes("$r('app.string.desktop_model_provider_models_show')"));
  check('展开行: accessibilitySelected 展开态',
    toggle.includes('.accessibilitySelected(this.expandedProvider === provider)'));
  check('展开行: focusable(true)', toggle.includes('.focusable(true)'));
  check('展开行: tabIndex(0)', toggle.includes('.tabIndex(0)'));
  check('展开行: focusBox + focusOnTouch(false)',
    toggle.includes('.focusBox(desktopFocusBox())') && toggle.includes('.focusOnTouch(false)'));
  check('展开行: onKeyEvent 切换展开并消费按键',
    /\.onKeyEvent\(\(event: KeyEvent\): boolean => \{\s*if \(!this\.activationKey\(event\)\) \{ return false; \}\s*this\.expandedProvider = this\.expandedProvider === provider \? '' : provider;\s*return true;/.test(toggle));
  check('展开行: onClick 过滤 SourceType.KEY 并保留切换',
    toggle.includes('if (event.source !== SourceType.KEY) {') &&
    toggle.includes("this.expandedProvider = this.expandedProvider === provider ? '' : provider;"));

  // 3. 孤立凭据动作
  const orphan = sliceBetween(source, 'Text(credentialActionLabel(c))', '.width(\'100%\')');
  check('凭据动作: accessibilityRole(BUTTON)', orphan.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)'));
  check('凭据动作: accessibilityText 用动作文案',
    orphan.includes('.accessibilityText(credentialActionLabel(c))'));
  check('凭据动作: 不可写/interactive 时不可聚焦',
    orphan.includes('.focusable(c.writable && !c.interactive)') &&
    orphan.includes('.tabIndex(c.writable && !c.interactive ? 0 : -1)'));
  check('凭据动作: focusBox + focusOnTouch(false)',
    orphan.includes('.focusBox(desktopFocusBox())') && orphan.includes('.focusOnTouch(false)'));
  check('凭据动作: onKeyEvent 守卫可写并触发授权',
    /this\.activationKey\(event\)[\s\S]*?this\.onAuthorizeCredential\(c\.ref\);[\s\S]*?return true;/.test(orphan));
  check('凭据动作: onClick 过滤 SourceType.KEY 并保留写回守卫',
    orphan.includes('event.source !== SourceType.KEY && c.writable && !c.interactive'));

  // 4. 适配器默认引用「配置」
  const keyConfigure = sliceBetween(source, "Text($r('app.string.desktop_settings_models_key_configure'))", '}, (ref: string) => ref)');
  check('适配器密钥动作: role + text + 键盘 + 焦点环',
    keyConfigure.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    keyConfigure.includes(".accessibilityText($r('app.string.desktop_settings_models_key_configure'))") &&
    keyConfigure.includes('.focusable(true)') && keyConfigure.includes('.tabIndex(0)') &&
    keyConfigure.includes('.focusBox(desktopFocusBox())') && keyConfigure.includes('.focusOnTouch(false)'));
  check('适配器密钥动作: onKeyEvent 触发 onAuthorizeCredential(ref)',
    /\.onKeyEvent\([\s\S]*?this\.activationKey\(event\)[\s\S]*?this\.onAuthorizeCredential\(ref\);\s*return true;/.test(keyConfigure));
  check('适配器密钥动作: onClick 过滤 SourceType.KEY',
    keyConfigure.includes('if (event.source !== SourceType.KEY) {') &&
    keyConfigure.includes('this.onAuthorizeCredential(ref);'));

  // 5. pi-ai provider「编辑」
  const piaiEdit = sliceBetween(source, "Text($r('app.string.desktop_settings_models_piai_edit'))", '}, (p: PiAiProviderView) =>');
  check('pi-ai 编辑: role + text + focusable/tabIndex + focusBox',
    piaiEdit.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    piaiEdit.includes(".accessibilityText($r('app.string.desktop_settings_models_piai_edit'))") &&
    piaiEdit.includes('.focusable(true)') && piaiEdit.includes('.tabIndex(0)') &&
    piaiEdit.includes('.focusBox(desktopFocusBox())') && piaiEdit.includes('.focusOnTouch(false)'));
  check('pi-ai 编辑: onKeyEvent 触发 onEditProvider(p.route)',
    /\.onKeyEvent\([\s\S]*?this\.activationKey\(event\)[\s\S]*?this\.onEditProvider\(p\.route\);\s*return true;/.test(piaiEdit));
  check('pi-ai 编辑: onClick 过滤 SourceType.KEY',
    piaiEdit.includes('if (event.source !== SourceType.KEY) {') &&
    piaiEdit.includes('this.onEditProvider(p.route);'));

  // 6. pi-ai「配置密钥」
  const piaiKey = sliceBetween(source, "Text($r('app.string.desktop_settings_models_piai_configure_key'))", '.width(\'100%\')');
  check('pi-ai 配置密钥: role + text + focusable/tabIndex + focusBox',
    piaiKey.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    piaiKey.includes(".accessibilityText($r('app.string.desktop_settings_models_piai_configure_key'))") &&
    piaiKey.includes('.focusable(true)') && piaiKey.includes('.tabIndex(0)') &&
    piaiKey.includes('.focusBox(desktopFocusBox())') && piaiKey.includes('.focusOnTouch(false)'));
  check('pi-ai 配置密钥: onKeyEvent 触发 onAuthorizeCredential(piAiKeyRef(p))',
    /\.onKeyEvent\([\s\S]*?this\.activationKey\(event\)[\s\S]*?this\.onAuthorizeCredential\(this\.piAiKeyRef\(p\)\);\s*return true;/.test(piaiKey));
  check('pi-ai 配置密钥: onClick 过滤 SourceType.KEY 并保留回调',
    piaiKey.includes('if (event.source !== SourceType.KEY) {') &&
    piaiKey.includes('this.onAuthorizeCredential(this.piAiKeyRef(p));'));

  // 7. 候选提供方「配置」（无设置分区时不可聚焦、不可激活）
  const candidate = sliceBetween(source,
    "Text(this.providerSettingGroup(id) === undefined ? $r('app.string.desktop_settings_models_candidates_no_section') :", '}, (id: string) => id)');
  check('候选配置: role + 双态 accessibilityText',
    candidate.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    /\.accessibilityText\(this\.providerSettingGroup\(id\) === undefined \?\s*\$r\('app\.string\.desktop_settings_models_candidates_no_section'\) :\s*\$r\('app\.string\.desktop_settings_models_candidates_configure'\)\)/.test(candidate));
  check('候选配置: 无分区时 focusable(false)/tabIndex(-1)',
    candidate.includes('.focusable(this.providerSettingGroup(id) !== undefined)') &&
    candidate.includes('.tabIndex(this.providerSettingGroup(id) !== undefined ? 0 : -1)'));
  check('候选配置: focusBox + focusOnTouch(false)',
    candidate.includes('.focusBox(desktopFocusBox())') && candidate.includes('.focusOnTouch(false)'));
  check('候选配置: onKeyEvent 无分区直接返回 false，有分区展开',
    /\.onKeyEvent\([\s\S]*?this\.activationKey\(event\)[\s\S]*?const target: SettingGroup \| undefined = this\.providerSettingGroup\(id\);[\s\S]*?if \(target === undefined\) \{ return false; \}[\s\S]*?this\.expandedProvider = target\.title;[\s\S]*?return true;/.test(candidate));
  check('候选配置: onClick 过滤 SourceType.KEY 并保留无分区守卫',
    candidate.includes('if (event.source === SourceType.KEY) {') &&
    candidate.includes('const g: SettingGroup | undefined = this.providerSettingGroup(id);') &&
    candidate.includes('this.expandedProvider = g.title;'));

  // 8. 提供方「配置密钥」
  const providerKey = sliceBetween(source, "Text($r('app.string.desktop_settings_models_provider_configure_key'))", '.width(\'100%\')');
  check('提供方配置密钥: role + text + focusable/tabIndex + focusBox',
    providerKey.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    providerKey.includes(".accessibilityText($r('app.string.desktop_settings_models_provider_configure_key'))") &&
    providerKey.includes('.focusable(true)') && providerKey.includes('.tabIndex(0)') &&
    providerKey.includes('.focusBox(desktopFocusBox())') && providerKey.includes('.focusOnTouch(false)'));
  check('提供方配置密钥: onKeyEvent 触发 providerKeyRefOf(g.provider)',
    /\.onKeyEvent\([\s\S]*?this\.activationKey\(event\)[\s\S]*?this\.onAuthorizeCredential\(this\.providerKeyRefOf\(g\.provider\)\);\s*return true;/.test(providerKey));
  check('提供方配置密钥: onClick 过滤 SourceType.KEY 并保留回调',
    providerKey.includes('if (event.source !== SourceType.KEY) {') &&
    providerKey.includes('this.onAuthorizeCredential(this.providerKeyRefOf(g.provider));'));

  // 9.「自定义设置」展开行
  const custom = sliceBetween(source, ".key('desktopModelProviderSettings-' + g.provider)", 'if (this.expandedProvider === g.provider) {');
  check('自定义设置行: role + 标题 accessibilityText',
    custom.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    custom.includes(".accessibilityText($r('app.string.desktop_settings_models_provider_custom_settings'))"));
  check('自定义设置行: accessibilityDescription 随展开态给收起/展开',
    custom.includes('accessibilityDescription') &&
    custom.includes("$r('app.string.desktop_settings_models_provider_collapse')") &&
    custom.includes("$r('app.string.desktop_settings_models_provider_expand')"));
  check('自定义设置行: accessibilitySelected 展开态',
    custom.includes('.accessibilitySelected(this.expandedProvider === g.provider)'));
  check('自定义设置行: focusable(true) + tabIndex(0) + focusBox + focusOnTouch(false)',
    custom.includes('.focusable(true)') && custom.includes('.tabIndex(0)') &&
    custom.includes('.focusBox(desktopFocusBox())') && custom.includes('.focusOnTouch(false)'));
  check('自定义设置行: onKeyEvent 切换展开并消费按键',
    /\.onKeyEvent\(\(event: KeyEvent\): boolean => \{\s*if \(!this\.activationKey\(event\)\) \{ return false; \}\s*this\.expandedProvider = this\.expandedProvider === g\.provider \? '' : g\.provider;\s*return true;/.test(custom));
  check('自定义设置行: onClick 过滤 SourceType.KEY 并保留切换',
    custom.includes('if (event.source !== SourceType.KEY) {') &&
    custom.includes("this.expandedProvider = this.expandedProvider === g.provider ? '' : g.provider;"));

  // 10. 传统（非 nativeProviderAdd）分组模型目录行
  const legacy = sliceBetween(source,
    ".padding(Sp.S)\n            .borderRadius(Radius.S)\n            .backgroundColor($r('app.color.desktop_settings_badge_fill'))",
    '}, (m: ModelOption) => `${m.provider}/${m.modelId}`)');
  check('分组模型行: role + 行标签 + selected',
    legacy.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    legacy.includes(".accessibilityText($r('app.string.desktop_model_provider_models_row',") &&
    legacy.includes('.accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)'));
  check('分组模型行: focusable(true) + tabIndex(0) + focusBox + focusOnTouch(false)',
    legacy.includes('.focusable(true)') && legacy.includes('.tabIndex(0)') &&
    legacy.includes('.focusBox(desktopFocusBox())') && legacy.includes('.focusOnTouch(false)'));
  check('分组模型行: onKeyEvent 触发 onSelectModel 并消费按键',
    /\.onKeyEvent\(\(event: KeyEvent\): boolean => \{\s*if \(!this\.activationKey\(event\)\) \{ return false; \}\s*this\.onSelectModel\(m\.provider, m\.modelId, this\.effortFor\(m\)\);\s*return true;/.test(legacy));
  check('分组模型行: onClick 过滤 SourceType.KEY 并保留选择',
    legacy.includes('if (event.source !== SourceType.KEY) {') &&
    legacy.includes('this.onSelectModel(m.provider, m.modelId, this.effortFor(m));'));
  check('分组模型行: 既有底色/内距/圆角保留',
    legacy.includes('.padding(Sp.S)') && legacy.includes('.borderRadius(Radius.S)') &&
    legacy.includes("$r('app.color.desktop_settings_badge_fill')"));
}

function judgeSheet(source) {
  check('PiAiProviderSheet: 导入共享 desktopFocusBox',
    source.includes("import { desktopFocusBox } from '../desktop/DesktopFocus';"));
  check('PiAiProviderSheet: 协议激活 helper 仅在可编辑时响应 KeyType.Down',
    /private protocolActivationKey\(event: KeyEvent\): boolean \{\s*\n\s*if \(!this\.canChangeModelFields\(\) \|\| event\.type !== KeyType\.Down\) \{ return false; \}/.test(source));
  check('PiAiProviderSheet: 协议激活 helper 支持 Enter/小键盘 Enter/Space',
    /private protocolActivationKey\(event: KeyEvent\): boolean \{[\s\S]*?KeyCode\.KEYCODE_ENTER[\s\S]*?KeyCode\.KEYCODE_NUMPAD_ENTER[\s\S]*?KeyCode\.KEYCODE_SPACE/.test(source));

  const block = sliceBetween(source, 'ForEach(this.protocols, (api: string) => {', '}, (api: string) => api)');
  check('协议列表: 存在 ForEach 列表', block.length > 0);
  check('协议行: 是 Row 不是 Button', block.includes('Row({ space: Sp.S })') && !block.includes('Button('));
  check('协议行: 保留 key 便于校验', block.includes(".key('desktopPiAiProviderProtocol-' + api)"));
  check('协议行: accessibilityRole(RADIO)（<select> 单选语义）',
    block.includes('.accessibilityRole(AccessibilityRoleType.RADIO)'));
  check('协议行: accessibilityText 含协议名与 id',
    block.includes('.accessibilityText(protocolLabel(api) + \' \' + api)'));
  check('协议行: accessibilitySelected 当前协议',
    block.includes('.accessibilitySelected(this.draft.api === api)'));
  check('协议行: 可编辑时才可聚焦，禁用时 tabIndex(-1)',
    block.includes('.focusable(this.canChangeModelFields())') &&
    block.includes('.tabIndex(this.canChangeModelFields() ? 0 : -1)'));
  check('协议行: focusBox(desktopFocusBox()) + focusOnTouch(false)',
    block.includes('.focusBox(desktopFocusBox())') && block.includes('.focusOnTouch(false)'));
  check('协议行: onKeyEvent 经 protocolActivationKey 触发 onApiChange(api) 并消费按键',
    block.includes('.onKeyEvent((event: KeyEvent): boolean => {') &&
    /if \(!this\.protocolActivationKey\(event\)\) \{ return false; \}\s*this\.onApiChange\(api\);\s*return true;/.test(block));
  check('协议行: onClick 过滤 SourceType.KEY 并受可编辑门控',
    block.includes('if (event.source !== SourceType.KEY && this.canChangeModelFields()) {') &&
    block.includes('this.onApiChange(api);'));
  check('协议行: 既有选中/未选中图标保留',
    block.includes("$r('app.media.dsh_remote_feedback_check')") &&
    block.includes("$r('app.media.dsh_account_loading_outline')"));
  check('协议行: 既有底色/内距/圆角保留',
    block.includes('.padding(Sp.S)') && block.includes('.borderRadius(Radius.S)') &&
    // R16 dark D15-06：协议行底色改为 bg-layer-1 令牌（原系统 background_primary）。
    block.includes('.backgroundColor($r(\'app.color.desktop_surface_layer1\'))'));
  check('协议行: 文本层级与字号保留',
    block.includes('Text(protocolLabel(api))') && block.includes('Text(api)'));

  // 既有协议触发钮（inline 编辑 / inline 新建）保留模态/菜单并补焦点环
  check('协议触发钮: systemMaterial + 两处 bindMenu 保留',
    source.includes('.systemMaterial(controlMaterial())') &&
    (source.match(/bindMenu\(desktopSettingsChoiceMenu\(this\.protocolMenu\(\)\), desktopMenuOptions\(Placement\.BottomLeft\)\)/g) ?? []).length >= 2);
  check('协议触发钮(inline 编辑): focusBox + focusOnTouch(false)',
    source.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .systemMaterial(controlMaterial())'));
  check('协议触发钮(inline 新建): focusBox + focusOnTouch(false)',
    source.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .bindMenu(desktopSettingsChoiceMenu(this.protocolMenu()), desktopMenuOptions(Placement.BottomLeft))'));
  check('高级设置钮: focusBox + focusOnTouch(false)',
    source.includes(".key('desktopPiAiProviderAdvanced').height(28).padding({ left: 4, right: 6 })\n        .accessibilitySelected(this.advanced).focusBox(desktopFocusBox()).focusOnTouch(false)"));
  check('内联加模型钮: addModelButton 规格 + focusBox + focusOnTouch(false)',
    source.includes(".key('desktopPiAiProviderModelAdd').height(32).padding({ left: 10, right: 10 }).borderRadius(Radius.M)") &&
    /\.key\('desktopPiAiProviderModelAdd'\)[\s\S]{0,520}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(source));
  check('PiAiProviderSheet: 既有模态材质/滚动/写回未被移除',
    source.includes('Scroll(this.formScroller)') &&
    source.includes('onApiChange: (value: string) => void = () => {') &&
    source.includes('this.onApiChange(api);'));
  check('PiAiProviderSheet: 未擅用 SDK 不存在的 accessibilityExpanded',
    !/accessibilityExpanded\(/.test(source));
}

function replaceOnce(source, find, replacement) {
  const index = source.indexOf(find);
  if (index < 0) { return null; }
  return source.slice(0, index) + replacement + source.slice(index + find.length);
}

function selfTest(models, sheet) {
  const mutants = [
    ['目录行删 focusable', 'models', '.focusable(true)\n          .tabIndex(0)', '.tabIndex(0)'],
    ['目录行删 tabIndex', 'models', '.focusable(true)\n          .tabIndex(0)', '.focusable(true)'],
    ['目录行删 focusBox', 'models', '.focusBox(desktopFocusBox())\n          .focusOnTouch(false)', '.focusOnTouch(false)'],
    ['目录行 focusOnTouch 回 true', 'models', '.focusOnTouch(false)\n          .onKeyEvent((event: KeyEvent): boolean => {\n            if (!this.activationKey(event)) { return false; }', '.focusOnTouch(true)\n          .onKeyEvent((event: KeyEvent): boolean => {\n            if (!this.activationKey(event)) { return false; }'],
    ['目录行删 onKeyEvent', 'models',
      '.onKeyEvent((event: KeyEvent): boolean => {\n            if (!this.activationKey(event)) { return false; }\n            this.onSelectModel(m.provider, m.modelId, this.effortFor(m));\n            return true;\n          })\n          ', ''],
    ['目录行删 SourceType.KEY 过滤', 'models', 'if (event.source !== SourceType.KEY) {', 'if (true) {'],
    ['目录行删 role', 'models',
      '.accessibilityRole(AccessibilityRoleType.BUTTON)\n          .accessibilityText($r(\'app.string.desktop_model_provider_models_row\',',
      '.accessibilityText($r(\'app.string.desktop_model_provider_models_row\','],
    ['目录行删 selected', 'models',
      '.accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)\n          .focusable(true)',
      '.focusable(true)'],
    ['展开行删 selected', 'models',
      '.accessibilitySelected(this.expandedProvider === provider)\n      .focusable(true)', '.focusable(true)'],
    ['展开行删键盘切换', 'models',
      "this.expandedProvider = this.expandedProvider === provider ? '' : provider;\n        return true;", 'return true;'],
    ['凭据动作禁用仍可聚焦', 'models', '.focusable(c.writable && !c.interactive)', '.focusable(true)'],
    ['候选配置禁用仍可聚焦', 'models', '.focusable(this.providerSettingGroup(id) !== undefined)', '.focusable(true)'],
    ['候选配置无分区也可激活', 'models',
      'if (target === undefined) { return false; }', "if (target === undefined) { this.expandedProvider = ''; return true; }"],
    ['激活 helper 缺 Space', 'models', 'event.keyCode === KeyCode.KEYCODE_SPACE;', 'false;'],
    ['激活 helper 缺 KeyType.Down', 'models',
      'if (event.type !== KeyType.Down) { return false; }', ''],
    ['删 KeyCode 导入', 'models', "import { KeyCode } from '@kit.InputKit';\n", ''],
    ['删 DesktopFocus 导入', 'models', "import { desktopFocusBox } from '../desktop/DesktopFocus';\n", ''],
    ['自定义设置行删描述', 'models',
      '.accessibilityDescription(this.expandedProvider === g.provider ?\n          $r(\'app.string.desktop_settings_models_provider_collapse\') :\n          $r(\'app.string.desktop_settings_models_provider_expand\'))\n        ', ''],
    ['pi-ai 配置密钥删键盘', 'models',
      "this.onAuthorizeCredential(this.piAiKeyRef(p));\n              return true;", 'return true;'],
    ['提供方配置密钥删 role', 'models',
      ".accessibilityRole(AccessibilityRoleType.BUTTON)\n            .accessibilityText($r('app.string.desktop_settings_models_provider_configure_key'))",
      ".accessibilityText($r('app.string.desktop_settings_models_provider_configure_key'))"],
    ['分组模型行删 selected', 'models',
      '.accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)\n            .focusable(true)',
      '.focusable(true)'],
    ['协议行删 role', 'sheet', '.accessibilityRole(AccessibilityRoleType.RADIO)', ''],
    ['协议行删 accessibilityText', 'sheet', ".accessibilityText(protocolLabel(api) + ' ' + api)", ''],
    ['协议行删 selected', 'sheet', '.accessibilitySelected(this.draft.api === api)', ''],
    ['协议行删 focusable', 'sheet',
      '.focusable(this.canChangeModelFields())\n          .tabIndex(this.canChangeModelFields() ? 0 : -1)',
      '.tabIndex(this.canChangeModelFields() ? 0 : -1)'],
    ['协议行删 tabIndex', 'sheet',
      '.focusable(this.canChangeModelFields())\n          .tabIndex(this.canChangeModelFields() ? 0 : -1)',
      '.focusable(this.canChangeModelFields())'],
    ['协议行删 focusBox', 'sheet',
      '.focusBox(desktopFocusBox())\n          .focusOnTouch(false)\n          .onKeyEvent((event: KeyEvent): boolean => {',
      '.focusOnTouch(false)\n          .onKeyEvent((event: KeyEvent): boolean => {'],
    ['协议行 focusOnTouch 回 true', 'sheet',
      '.focusBox(desktopFocusBox())\n          .focusOnTouch(false)\n          .onKeyEvent((event: KeyEvent): boolean => {',
      '.focusBox(desktopFocusBox())\n          .focusOnTouch(true)\n          .onKeyEvent((event: KeyEvent): boolean => {'],
    ['协议行删 onKeyEvent 激活', 'sheet',
      'if (!this.protocolActivationKey(event)) { return false; }\n            this.onApiChange(api);\n            return true;',
      'this.onApiChange(api);\n            return true;'],
    ['协议行禁用仍可聚焦', 'sheet', '.focusable(this.canChangeModelFields())', '.focusable(true)'],
    ['协议行删 onClick 过滤', 'sheet',
      'if (event.source !== SourceType.KEY && this.canChangeModelFields()) {',
      'if (this.canChangeModelFields()) {'],
    ['协议 helper 缺可编辑门控', 'sheet',
      'if (!this.canChangeModelFields() || event.type !== KeyType.Down) { return false; }',
      'if (event.type !== KeyType.Down) { return false; }'],
    ['协议 helper 缺 Space', 'sheet', 'event.keyCode === KeyCode.KEYCODE_SPACE;', 'false;'],
    ['协议触发钮丢 focusBox', 'sheet',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .systemMaterial(controlMaterial())',
      '.systemMaterial(controlMaterial())'],
    ['协议触发钮丢菜单', 'sheet',
      'bindMenu(desktopSettingsChoiceMenu(this.protocolMenu()), desktopMenuOptions(Placement.BottomLeft))', ''],
    ['协议行丢底色', 'sheet', ".backgroundColor($r('app.color.desktop_surface_layer1'))\n          .accessibilityRole", '.accessibilityRole']
  ];
  for (const [label, file, find, replacement] of mutants) {
    const base = file === 'models' ? models : sheet;
    const mutated = replaceOnce(base, find, replacement);
    if (mutated === null) {
      failures += 1;
      console.error('  FAIL 突变-' + label + ': 注入点不存在');
      continue;
    }
    const before = failures;
    quiet = true;
    try {
      if (file === 'models') {
        judgeModels(mutated);
        judgeSheet(sheet);
      } else {
        judgeModels(models);
        judgeSheet(mutated);
      }
    } catch (error) {
      failures += 1;
      console.error('  突变-' + label + ' 抛出异常：' +
        String(error && error.message ? error.message : error));
    }
    quiet = false;
    const detected = failures > before;
    failures = before;
    if (detected) {
      console.log('  ok   突变-' + label + ': 已被拦下');
    } else {
      failures += 1;
      console.error('  FAIL 突变-' + label + ': 没有被拦下');
    }
  }
}

function main() {
  let models;
  let sheet;
  try {
    models = readFileSync(MODELS, 'utf8').replace(/\r\n/g, '\n');
    sheet = readFileSync(SHEET, 'utf8').replace(/\r\n/g, '\n');
  } catch (error) {
    console.error('FAIL: cannot read source — ' + String(error && error.message ? error.message : error));
    process.exit(2);
  }
  console.log('# SettingsModels 可点击行/文本动作');
  judgeModels(models);
  console.log('# PiAiProviderSheet 协议选择');
  judgeSheet(sheet);
  if (process.argv.includes('--self-test')) {
    console.log('# 自检（变异体必须判红）');
    selfTest(models, sheet);
  }
  console.log(failures === 0 ? '\n✅ provider a11y arms pass' : '\n❌ ' + failures + ' arm(s) failed');
  process.exit(failures === 0 ? 0 : 1);
}

main();