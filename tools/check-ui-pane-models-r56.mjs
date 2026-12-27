#!/usr/bin/env node
/**
 * R56-3 门禁（R54-3 §2 R2-14 / R2-08）：PluginsPane 旧面板表面三处 + SettingsModels 补充卡统一。
 *
 * 受检源码（仅这 2 个 .ets 允许修改；其余只读核对）：
 *   entry/src/main/ets/desktop/DesktopPluginsPane.ets
 *   entry/src/main/ets/view/SettingsModels.ets
 *   entry/src/main/ets/view/SettingsPane.ets（只读：R55-6 compat 镜像下 models 页仍走原生 SettingsModels）
 * 受检资源（只读令牌存在性 / 值）：
 *   entry/src/main/resources/{base,dark}/element/color.json（desktop_hairline_l4 / desktop_skeleton_fill）
 *   entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json（desktop_surface_layer2）
 *
 * 标签：
 *   [R2-14-FALLBACK] 版本回退提示气泡：去旧 workspace_panel 实底；popupColor=desktop_surface_layer2 回退 +
 *                    systemMaterial=desktopMenuOptions(Placement.Bottom).systemMaterial + 0.5 hairline_l4 描边；
 *                    几何/字级/key 保持（WebUI versions.tsx `<Tag title>` / PluginManagerPage.module.css）。
 *   [R2-14-SKELETON] 已安装骨架卡：去旧 workspace_panel 卡片底；占位条/图标全部走 desktop_skeleton_fill
 *                    （WebUI PluginManagerPage.module.css `.card` 无底色，`.skeletonFill{background:bg-skeleton}`）。
 *   [R2-14-INFO]     页面信息 popup：气泡底走 popupColor=desktop_surface_layer2 回退 + 菜单材质 +
 *                    0.5 hairline_l4 描边；点击切换/关闭复位/焦点/a11y 保持。
 *   [R2-14-KEEP]     R41-2 market slot 保活 / R51 Pill·搜索·工具条 / 零第三方 0 WebView / focus·hover·a11y 不回退。
 *   [R2-08-CARDS]    SettingsModels 四组补充卡（空凭据提示 / 凭据行 / 适配器引用行 / 补充分组）：
 *                    pad16 / Radius.XL(r20) / desktop_surface_layer2 / 0.5 desktop_hairline_l4；
 *                    去旧 Radius.M(r12) / desktop_settings_panel / 无边框；其余 4 处 desktop_settings_panel 不动。
 *   [R2-08-REG]      四组卡功能/文案/回调/焦点/a11y/模型目录入口不回退。
 *   [R55-6-COMPAT]   R55-6 compat 镜像默认开启路径下 settings.models 仍由原生 SettingsModels 承载（无镜像接管）。
 *   [TOKEN]          所需令牌在亮/暗资源中均存在且值正确。
 *
 * 用法：
 *   node tools/check-ui-pane-models-r56.mjs
 *   node tools/check-ui-pane-models-r56.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 * R91 同步检查模型状态、候选筛选和操作按钮。
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  head: 'entry/src/main/ets/view/DesktopModelProviderRowHead.ets',
  models: 'entry/src/main/ets/view/SettingsModels.ets',
  settingsPane: 'entry/src/main/ets/view/SettingsPane.ets',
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

/** 去注释与字符串字面量的粗粒度视图（用于“不得残留旧令牌”的文件级断言不误伤注释）。 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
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

const FALLBACK_START = 'private VersionFallbackHint() {';
const FALLBACK_END = '\n  private versionSummaryChecking(): boolean {';
const FALLBACK_BIND_START = '.bindPopup(this.versionFallbackHintOpen, {';
const FALLBACK_BIND_END = '})';
const SKEL_START = 'if (this.catalogBusy && !this.catalogLoaded) {';
const SKEL_END = '} else if (this.catalogUnavailable) {';
const INFO_START = ".key('desktopPluginPageInfo')";
const INFO_END = '}).hoverEffect(HoverEffect.None)';
const EMPTY_START = 'if (this.credentials.length === 0) {';
const EMPTY_END = '} else {';
const CRED_START = 'ForEach(this.orphanCredentials(), (c: CredentialItem) => {';
const CRED_END = '}, (c: CredentialItem) => credentialRowKey(c))';
const ADAPTER_START = 'ForEach(this.providerKeyRefs(), (ref: string) => {';
const ADAPTER_END = '}, (ref: string) => ref)';
const GROUP_START = 'ForEach(this.providerGroups().filter(';
const GROUP_END = '}, (g: ModelProviderGroup) => g.provider)';

function hasNamedSurfaceTokensImport(code, names) {
  const pattern = /\bimport\s*\{([^}]*)\}\s*from\s*['"]\.\/DesktopSurfaceTokens['"]/g;
  let match = pattern.exec(code);
  while (match !== null) {
    const members = match[1].split(',').map((part) => part.trim());
    if (names.every((name) => members.includes(name))) return true;
    match = pattern.exec(code);
  }
  return false;
}

/** 定位同时导入指定令牌的 ./DesktopSurfaceTokens named import（容忍成员增删/换行），返回其源码区间。 */
function findSurfaceTokensImport(code, names) {
  const pattern = /\bimport\s*\{([^}]*)\}\s*from\s*['"]\.\/DesktopSurfaceTokens['"]/g;
  const hits = [];
  let match = pattern.exec(code);
  while (match !== null) {
    const members = match[1].split(',').map((part) => part.trim()).filter(Boolean);
    if (names.every((name) => members.includes(name))) hits.push({ index: match.index, text: match[0], members });
    match = pattern.exec(code);
  }
  if (hits.length === 0) throw new Error('self-test 锚点未命中（SurfaceTokens import）');
  if (hits.length > 1) throw new Error('self-test 锚点不唯一（SurfaceTokens import）');
  return hits[0];
}

function mutateSurfaceTokensImport(code, names, label, transform) {
  const hit = findSurfaceTokensImport(code, names);
  const next = transform(hit);
  if (next === hit.text) throw new Error(`self-test 变异未生效（${label}）`);
  return code.slice(0, hit.index) + next + code.slice(hit.index + hit.text.length);
}

const FALLBACK_TOKEN_IMPORT = ['DESKTOP_HAIRLINE_BORDER', 'DESKTOP_TYPE_BADGE_LINE'];

function tokenValue(jsonText, name) {
  try {
    const parsed = JSON.parse(jsonText);
    const rows = Array.isArray(parsed?.color) ? parsed.color : [];
    const row = rows.find((item) => item && item.name === name);
    return row ? String(row.value) : '';
  } catch (_) {
    return '';
  }
}

export function judge(data) {
  const pane = String(data?.pane ?? '');
  const head = String(data?.head ?? '');
  const models = String(data?.models ?? '');
  const settingsPane = String(data?.settingsPane ?? '');
  const fails = [];
  const need = (tag, ok, msg) => { if (!ok) fails.push(`[${tag}] ${msg}`); };

  const paneCode = stripComments(pane);
  const modelsCode = stripComments(models);

  // ── R2-14：版本回退提示气泡 ──────────────────────────────────────────────
  const fallback = sliceBetween(pane, FALLBACK_START, [FALLBACK_END]);
  const fallbackBind = sliceBetween(pane, FALLBACK_BIND_START, [FALLBACK_BIND_END]);
  need('R2-14-FALLBACK', fallback.length > 0, '找不到 VersionFallbackHint 构建器');
  need('R2-14-FALLBACK', fallback.length > 0 &&
    fallback.includes("Text(this.versionFallbackHint()).key('desktopPluginVersionFallbackHint')") &&
    fallback.includes('.fontSize(Fs.CAPTION).lineHeight(18).fontColor($r(\'sys.color.font_primary\'))') &&
    fallback.includes(".constraintSize({ maxWidth: 260 }).padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)"),
    '版本回退提示字级/几何/maxWidth/key 回退');
  need('R2-14-FALLBACK', fallback.length > 0 && !stripComments(fallback).includes('workspace_panel') &&
    fallback.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })"),
    '版本回退提示气泡必须去旧 workspace_panel 并补 0.5 desktop_hairline_l4 描边');
  need('R2-14-FALLBACK', fallbackBind.length > 0 &&
    fallbackBind.includes('enableArrow: true') &&
    fallbackBind.includes('radius: Radius.M') &&
    fallbackBind.includes("popupColor: $r('app.color.desktop_surface_layer2')") &&
    fallbackBind.includes('systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial') &&
    fallbackBind.includes('autoCancel: false, focusable: false, mask: false'),
    '版本回退提示 popup 必须走 layer2 回退底 + 既有菜单材质 + 原悬浮触发选项');
  need('R2-14-FALLBACK', hasNamedSurfaceTokensImport(paneCode, ['DESKTOP_HAIRLINE_BORDER', 'DESKTOP_TYPE_BADGE_LINE']),
    'DesktopSurfaceTokens 同一 named import 缺少 DESKTOP_HAIRLINE_BORDER / DESKTOP_TYPE_BADGE_LINE');

  // ── R2-14：已安装骨架卡 ─────────────────────────────────────────────────
  const skeleton = sliceBetween(pane, SKEL_START, [SKEL_END]);
  need('R2-14-SKELETON', skeleton.length > 0, '找不到 CatalogState 骨架分支');
  need('R2-14-SKELETON', skeleton.length > 0 && !skeleton.includes('workspace_panel') &&
    !/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)/.test(skeleton) &&
    skeleton.includes("}.width('100%').padding({ top: 10, bottom: 10, left: 10, right: 10 }).borderRadius(Radius.M)"),
    '骨架卡不得再铺 workspace_panel / layer2 实底（WebUI `.card` 无底色）');
  need('R2-14-SKELETON', skeleton.length > 0 &&
    (skeleton.match(/desktop_skeleton_fill/g) ?? []).length >= 4 &&
    skeleton.includes("ForEach([0, 1, 2, 3], (index: number): void => {") &&
    skeleton.includes("}, (index: number): string => 'installedSkeleton-' + index)"),
    '骨架占位（标题条 + 4 张卡的图标/标题/描述）必须全部走 desktop_skeleton_fill');
  need('R2-14-SKELETON', skeleton.includes(".key('desktopPluginCatalogLoading')") &&
    skeleton.includes(".accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_authority_loading'))"),
    '骨架加载 key / 读屏 loading 文案回退');
  need('R2-14-SKELETON', !paneCode.includes(".backgroundColor($r('app.color.workspace_panel'))"),
    'DesktopPluginsPane 不得残留 .backgroundColor(workspace_panel) 旧面板底');

  // ── R2-14：页面信息 popup ────────────────────────────────────────────────
  const info = sliceBetween(pane, INFO_START, [INFO_END]);
  need('R2-14-INFO', info.length > 0, '找不到页面信息 info 钮 / popup 区域');
  need('R2-14-INFO', info.includes(".width(20).height(20).padding(0).borderRadius(Radius.S)") &&
    info.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    info.includes(".accessibilityText($r('app.string.desktop_plugin_info_label'))") &&
    info.includes('.onClick((): void => { this.pageInfoOpen = !this.pageInfoOpen; })'),
    '页面信息 info 钮度量 / 焦点 / a11y / 点击切换回退');
  need('R2-14-INFO', info.includes("Text($r('app.string.desktop_plugin_info_description')).fontSize(Fs.CAPTION).lineHeight(18)") &&
    info.includes(".fontColor($r('sys.color.font_primary')).padding({ left: 10, right: 10, top: 8, bottom: 8 })") &&
    info.includes('.constraintSize({ maxWidth: 300 })'),
    '页面信息气泡字级 / 内距 / maxWidth 回退');
  need('R2-14-INFO', !stripComments(info).includes('workspace_panel') &&
    info.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })"),
    '页面信息气泡必须去旧 workspace_panel 并补 0.5 desktop_hairline_l4 描边');
  need('R2-14-INFO', info.includes('placement: Placement.Bottom, enableArrow: true, focusable: false, mask: false') &&
    info.includes('autoCancel: true, radius: Radius.M') &&
    info.includes("popupColor: $r('app.color.desktop_surface_layer2')") &&
    info.includes('systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial') &&
    info.includes('if (!event.isVisible) { this.pageInfoOpen = false; }'),
    '页面信息 popup 必须走 layer2 回退底 + 既有菜单材质 + 关闭复位');

  // ── R2-14：保活 / R51 / 零第三方 0 WebView / focus·hover·a11y ─────────────
  need('R2-14-KEEP', pane.includes('private marketSlotKeepAlive(): boolean {') &&
    pane.includes('if (this.marketSlotKeepAlive()) {') &&
    pane.includes('private MarketSlotHost() {') &&
    pane.includes('slotVisible: this.marketDiscoverActive()') &&
    pane.includes('if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }'),
    'R41-2 market slot 保活 / 零第三方原生 Discover 分支回退');
  need('R2-14-KEEP', pane.includes('private marketCategoryFill(id: string): ResourceColor {') &&
    pane.includes("return $r('app.color.desktop_surface_layer2');") &&
    pane.includes(".backgroundColor($r('app.color.desktop_surface_layer1')).borderRadius(Radius.M)") &&
    pane.includes('private MarketSourceHint() {') &&
    pane.includes('private marketSourcePickerOptions(): CustomPopupOptions {') &&
    pane.includes('bindPopup(this.marketSourceHintVisible && !this.marketSourcePickerOpen, {') &&
    pane.includes('.bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)'),
    'R51 Pill / 搜索框 layer1 / 来源选择工具条回退');
  need('R2-14-KEEP', pane.includes('private StockDiscover() {') &&
    pane.includes('if (this.hasThirdPartyBundles()) {') &&
    !/\bWeb\s*\(/.test(paneCode),
    '零第三方 0 WebView（仅 hasThirdPartyBundles 才挂槽位）回退');
  need('R2-14-KEEP', pane.includes('.onHover((hovered: boolean): void => { this.versionFallbackHintOpen = hovered; })') &&
    pane.includes('.onHover((hovered: boolean): void => { this.marketSourceHovered = hovered; this.syncMarketSourceHint(); })') &&
    pane.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    pane.includes('.hoverEffect(HoverEffect.Auto)'),
    'hover / focus / a11y 锚点回退');
  const sourceToolbar = sliceBetween(pane, 'private MarketSourceButton() {', ['private marketToolbarFocusOrder()']);
  const controlsToolbar = sliceBetween(pane, 'private MarketControls() {', ['private MarketCategory(']);
  need('R2-14-KEEP', sourceToolbar.length > 0 &&
    !sourceToolbar.includes('hoverEffect(HoverEffect.Auto)') &&
    sourceToolbar.includes('.hoverEffect(HoverEffect.None).borderRadius(Radius.S)') &&
    sourceToolbar.includes("this.primaryHover === 'ghost:' + MARKET_SOURCE_BUTTON_ID && !this.busy && this.sources.length > 0 ?") &&
    sourceToolbar.includes("$r('app.color.desktop_surface_hover') : Color.Transparent") &&
    sourceToolbar.includes("this.setPrimaryHover('ghost:' + MARKET_SOURCE_BUTTON_ID, hovered && !this.busy && this.sources.length > 0);"),
    'Source 工具条必须 None+r8 + 受控 ghost wash（onHover setPrimaryHover + desktop_surface_hover）');
  need('R2-14-KEEP', controlsToolbar.length > 0 &&
    !controlsToolbar.includes('hoverEffect(HoverEffect.Auto)') &&
    (controlsToolbar.match(/\.hoverEffect\(HoverEffect\.None\)\.borderRadius\(Radius\.S\)/g) ?? []).length >= 3 &&
    controlsToolbar.includes("this.primaryHover === 'ghost:' + MARKET_LABELS_ID && !this.busy ?") &&
    controlsToolbar.includes("this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);") &&
    controlsToolbar.includes("this.primaryHover === 'ghost:' + MARKET_SORT_ID && !this.busy ?") &&
    controlsToolbar.includes("this.setPrimaryHover('ghost:' + MARKET_SORT_ID, hovered && !this.busy);") &&
    controlsToolbar.includes("this.primaryHover === 'ghost:' + MARKET_REFRESH_ID && !this.busy && !this.marketLoading ?") &&
    controlsToolbar.includes("this.setPrimaryHover('ghost:' + MARKET_REFRESH_ID, hovered && !this.busy && !this.marketLoading);") &&
    controlsToolbar.includes("$r('app.color.desktop_surface_hover') : Color.Transparent"),
    'Labels / Sort / Refresh 工具条必须 None+r8 + 受控 ghost wash');

  // ── R2-08：SettingsModels 四组补充卡 ─────────────────────────────────────
  const emptyCard = sliceBetween(models, EMPTY_START, [EMPTY_END]);
  const credRow = sliceBetween(models, CRED_START, [CRED_END]);
  const adapterRow = sliceBetween(models, ADAPTER_START, [ADAPTER_END]);
  const groupCard = sliceBetween(models, GROUP_START, [GROUP_END]);
  const cardChecks = [
    ['空凭据提示', emptyCard, "desktop_settings_models_credentials_empty"],
    ['凭据行', credRow, 'onAuthorizeCredential(c.ref)'],
    ['适配器引用行', adapterRow, 'desktop_settings_models_key_configure'],
    ['补充分组卡', groupCard, 'desktop_settings_models_reasoning_hint'],
  ];
  for (const [label, region, anchor] of cardChecks) {
    need('R2-08-CARDS', region.length > 0 && region.includes(anchor),
      `${label} 区域未命中（anchor=${anchor}）`);
    need('R2-08-CARDS', region.length > 0 &&
      region.includes('.padding(Sp.M)') &&
      region.includes('.borderRadius(Radius.XL)') &&
      region.includes(".backgroundColor($r('app.color.desktop_surface_layer2'))") &&
      region.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })"),
      `${label} 必须为 pad16 / Radius.XL(r20) / layer2 / 0.5 desktop_hairline_l4`);
    need('R2-08-CARDS', region.length > 0 &&
      !region.includes('desktop_settings_panel') &&
      !region.includes('.borderRadius(Radius.M)'),
      `${label} 不得残留旧 Radius.M(r12) / desktop_settings_panel`);
  }
  need('R2-08-CARDS', (modelsCode.match(/app\.color\.desktop_settings_panel/g) ?? []).length === 4,
    '四组补充卡之外的 4 处 desktop_settings_panel 应保持未动');
  need('R2-08-REG', emptyCard.includes("Text($r('app.string.desktop_settings_models_credentials_empty'))") &&
    emptyCard.includes('.fontSize(Fs.CAPTION)') &&
    emptyCard.includes(".fontColor($r('sys.color.font_tertiary'))") &&
    emptyCard.includes(".width('100%')"),
    '空凭据提示文案/字色/宽度回退');
  need('R2-08-REG', credRow.includes("Row({ space: Sp.M }) {") &&
    (credRow.match(/this\.onAuthorizeCredential\(c\.ref\);/g) ?? []).length >= 2 &&
    credRow.includes('.accessibilityRole(AccessibilityRoleType.BUTTON)') &&
    credRow.includes('.focusBox(desktopFocusBox())'),
    '凭据行结构 / 授权回调 / a11y / 焦点回退');
  need('R2-08-REG', adapterRow.includes("Row({ space: Sp.M }) {") &&
    adapterRow.includes('this.onAuthorizeCredential(ref);') &&
    adapterRow.includes('this.activationKey(event)') &&
    adapterRow.includes(".accessibilityText($r('app.string.desktop_settings_models_key_configure'))") &&
    adapterRow.includes('.focusBox(desktopFocusBox())'),
    '适配器引用行结构 / 授权回调 / 键盘激活 / a11y / 焦点回退');
  need('R2-08-REG', groupCard.includes(".padding(Sp.M)") &&
    groupCard.includes('this.onSelectModel(m.provider, m.modelId, this.effortFor(m));') &&
    groupCard.includes('this.onAuthorizeCredential(this.providerKeyRefOf(g.provider));') &&
    groupCard.includes('this.expandedProvider = this.expandedProvider === g.provider ? \'\' : g.provider;') &&
    groupCard.includes("Text($r('app.string.desktop_settings_models_reasoning_hint'))") &&
    groupCard.includes(".focusBox(desktopFocusBox())"),
    '补充分组卡模型目录/选模型回调/展开折叠/焦点回退');
  need('R2-08-REG', models.includes("import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_TABLE_LINE } from '../desktop/DesktopSurfaceTokens';"),
    'SettingsModels 缺少 DESKTOP_HAIRLINE_BORDER 导入');
  need('R526-MODELS', /import\s*\{[^}]*\bDESKTOP_TYPE_BADGE_LINE\b[^}]*\}\s*from\s*'\.\.\/desktop\/DesktopSurfaceTokens'/.test(models),
    'SettingsModels 缺少 DESKTOP_TYPE_BADGE_LINE 令牌导入（R532 只读/保存提示 12/18 行高）');

  // ── R526：模型页顶层提示与 `.secondaryButton`（W:ModelsSection.module.css:29-41,157-202）──
  const feedback = sliceBetween(models, 'private ProviderFeedback() {', ['/** Models a provider contributes to the picker, in catalog order. */']);
  const retryButton = sliceBetween(feedback, "Button($r('app.string.desktop_deepseek_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })", ["}.width('100%')"]);
  const inlineEditor = sliceBetween(models, "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })", ["}.key('desktopModelProviderInlineEditor-' + provider)"]);
  const secondaryTraits = [
    '.height(36).fontSize(Fs.SECONDARY)',
    ".fontWeight(FontWeight.Normal).fontColor($r('app.color.desktop_surface_label_primary'))",
    '.padding({ left: 14, right: 14 })',
    ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })",
    '.hoverEffect(HoverEffect.None)',
    'desktop_surface_hover_solid',
    '.onHover(',
  ];
  const validSecondary = (region, state) => {
    if (region.length === 0) return false;
    if (!secondaryTraits.every((trait) => region.includes(trait))) return false;
    if (region.includes('sys.color.font_primary') || region.includes('sys.color.font_secondary')) return false;
    const borderAt = region.indexOf('.border({ width: DESKTOP_HAIRLINE_BORDER');
    const radiusAt = region.indexOf('.borderRadius(');
    if (borderAt < 0 || radiusAt < 0 || borderAt > radiusAt) return false;
    if ((region.match(/\.borderRadius\(/g) ?? []).length !== 1 || !region.includes('.borderRadius(Radius.M)')) return false;
    return region.includes(`.onDisAppear((): void => { this.${state} = false; })`);
  };
  need('R526-MODELS', feedback.includes("Text($r('app.string.desktop_model_provider_read_only')).key('desktopModelProviderReadOnly')\n        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_warn_label')).width('100%')"),
    '只读提示必须为 12/18 state-warn-label（WebUI .notice）');
  need('R526-MODELS', feedback.includes("Text($r('app.string.desktop_model_provider_saved', this.savedProviderName)).key('desktopModelProviderSetupSaved')\n        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_success_primary')).width('100%')"),
    '保存提示必须为 12/18 state-success-primary（WebUI .savedNotice）');
  need('R526-MODELS', validSecondary(retryButton, 'retryHovered'),
    '提供方读取重试钮必须具备 .secondaryButton：h36/14-22、pad 0 14、0.5 border-l3、label-primary、hover hover-solid；border 在唯一 borderRadius(Radius.M) 之前，卸载时 onDisAppear 清 hover');
  need('R526-MODELS', validSecondary(inlineEditor, 'cancelEditHovered'),
    '内联编辑取消钮必须具备 .secondaryButton 静态样式与 hover 底；border 在唯一 borderRadius(Radius.M) 之前，卸载时 onDisAppear 清 hover');

  // ── R55-6：compat 镜像下 settings.models 仍原生承载 ───────────────────────
  const modelsBranch = sliceBetween(settingsPane, "} else if (this.section === 'settings.models') {", ['} else if (this.section ===']);
  need('R55-6-COMPAT', modelsBranch.length > 0 && modelsBranch.includes('SettingsModels({'),
    'SettingsPane settings.models 分支未直接挂载原生 SettingsModels');
  need('R55-6-COMPAT', !/CompatMirrorSurface|CompatNodeView|CompatUiProtocol|\bWeb\s*\(/.test(modelsCode),
    'SettingsModels 不得被 compat 镜像 / WebView 接管');
  need('R55-6-COMPAT', settingsPane.includes('private pluginSectionActive(): boolean {\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }') &&
    settingsPane.includes('if (this.pluginSectionActive()) { return this.pluginSectionIdOf(this.section); }') &&
    settingsPane.includes('return this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive();') &&
    settingsPane.includes('if (!desktopCompatShadowArmed(signals)) { return \'\'; }') &&
    settingsPane.includes('return desktopCompatSurfaceIdFor(this.pluginOriginalPresetSection());'),
    'compat 镜像臂只对 plugin-section:* / 插件接口 WebUI 生效（models 页不触发）的接线回退');

  // ── R532：服务商卡 / 模型列表 / 行内右侧按钮 / 空列表布局（W:ModelsSection.module.css:304-308,772-792,53-70）──
  const catalogRow = sliceBetween(models, 'ForEach(this.providerModels(provider), (m: ModelOption) => {', ['}, (m: ModelOption) => `${m.provider}/${m.modelId}`)']);
  need('R532-MODELS', catalogRow.length > 0 &&
    catalogRow.includes(".fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))"),
    '模型行主名必须为 14/22 label-primary（WebUI .modelSummaryId）');
  need('R532-MODELS', catalogRow.length > 0 &&
    /\.onDisAppear\(\(\): void => \{\n\s*if \(this\.hoveredCatalogRow === provider \+ '\/' \+ m\.modelId\) \{ this\.hoveredCatalogRow = ''; \}\n\s*\}\)/.test(catalogRow),
    '模型行卸载必须清掉对应 hover wash，避免再展开时残留高亮');
  need('R532-MODELS', models.includes('.margin({ top: this.providerRows.size > 0 ? Sp.M : Sp.XL })'),
    '空列表时 AddFlow 上边距必须为 Sp.XL（WebUI 空 .rows 仍占一个 section gap：标题到添加入口共 48）');
  need('R532-MODELS', head.includes('if (this.editing && this.rowKey !== this.providerName()) {') &&
    head.includes("Text(this.rowKey).key('desktopModelProviderRoute-' + this.rowKey)") &&
    head.includes('.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r(\'app.color.desktop_surface_label_tertiary\'))'),
    '展开编辑的提供方卡必须显示 .editorRoute（12/18 label-tertiary），名称与 provider 不同时附在名称后');

  // ── R650：提供方行身份 wrap/gap、状态组与模型页标题区（W:ModelsSection.module.css:72-145,1310）──
  const badgeAt = head.indexOf('} else if (this.credential !== DesktopModelProviderBadge.NONE) {');
  const badge = badgeAt < 0 ? '' : head.slice(badgeAt, badgeAt + 2200);
  need('R650-PROVIDER', /Flex\(\{ wrap: FlexWrap\.Wrap, alignItems: ItemAlign\.Center,\s*\n\s+space: \{ main: LengthMetrics\.vp\(6\), cross: LengthMetrics\.vp\(2\) \} \}\)/.test(head) &&
    head.includes("import { LengthMetrics } from '@kit.ArkUI';"),
    '提供方行身份必须 Flex wrap + gap 6/2（WebUI .rowIdentity）');
  need('R650-PROVIDER', badge.includes('Row({ space: 6 }) {') && badge.includes('}.flexShrink(0)') &&
    badge.includes('Text($r(\'app.string.desktop_model_provider_row_credential_missing\'))'),
    '未配置凭证的圆点与缺失文案必须同一 flex:none 组（WebUI .credentialMissing）');
  need('R650-PROVIDER', /Text\(settingsSectionLabelRes\('settings\.models'\)\)\.width\('100%'\)\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(24\)\s*\n\s+\.fontWeight\(FontWeight\.Medium\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/.test(models) &&
    /Text\(\$r\('app\.string\.desktop_model_provider_intro'\)\)\.width\('100%'\)\.fontSize\(Fs\.SECONDARY\)\s*\n\s+\.lineHeight\(22\)\s*\n\s+\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(models),
    '模型页标题区必须 label-primary 16/24/500 + label-tertiary 14/22（WebUI .sectionHeader/.title/.intro）');

  // ── 令牌存在性 / 值 ───────────────────────────────────────────────────────
  const tokens = [
    ['亮色 color.json', data?.baseColor, 'desktop_hairline_l4', '#29000000'],
    ['暗色 color.json', data?.darkColor, 'desktop_hairline_l4', '#33FFFFFF'],
    ['亮色 color.json', data?.baseColor, 'desktop_skeleton_fill', '#0A0A0A0A'],
    ['暗色 color.json', data?.darkColor, 'desktop_skeleton_fill', '#14FFFFFF'],
    ['亮色 desktop_surface_tokens.json', data?.baseSurface, 'desktop_surface_layer2', '#FFFFFF'],
    ['暗色 desktop_surface_tokens.json', data?.darkSurface, 'desktop_surface_layer2', '#2C2C2E'],
  ];
  for (const [label, text, name, expected] of tokens) {
    need('TOKEN', tokenValue(String(text ?? ''), name) === expected,
      `${label} 缺少 ${name} 或值不为 ${expected}`);
  }

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'R2-14 回退提示气泡回到 workspace_panel 实底',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, FALLBACK_START, FALLBACK_END,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
        ".backgroundColor($r('app.color.workspace_panel'))", 'fallback bg') }),
    },
    {
      name: 'R2-14 回退提示同导入丢失 DESKTOP_HAIRLINE_BORDER',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: mutateSurfaceTokensImport(d.pane, FALLBACK_TOKEN_IMPORT, 'fallback import hairline', (hit) =>
        `import { ${hit.members.filter((name) => name !== 'DESKTOP_HAIRLINE_BORDER').join(', ')} } from './DesktopSurfaceTokens';`) }),
    },
    {
      name: 'R2-14 回退提示 token 导入来自其它模块',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: mutateSurfaceTokensImport(d.pane, FALLBACK_TOKEN_IMPORT, 'fallback import module', (hit) =>
        hit.text.replace("'./DesktopSurfaceTokens'", "'./DesktopSurfaceTokensOther'")) }),
    },
    {
      name: 'R2-14 回退提示 token 导入被注释',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: mutateSurfaceTokensImport(d.pane, FALLBACK_TOKEN_IMPORT, 'fallback import comment', (hit) =>
        '// ' + hit.text) }),
    },
    {
      name: 'R2-14 回退提示 popup 丢失 popupColor layer2',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, FALLBACK_BIND_START, FALLBACK_BIND_END,
        "popupColor: $r('app.color.desktop_surface_layer2'),",
        "popupColor: $r('app.color.workspace_panel'),", 'fallback popupColor') }),
    },
    {
      name: 'R2-14 回退提示 popup 丢失 systemMaterial',
      expect: /\[R2-14-FALLBACK\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, FALLBACK_BIND_START, FALLBACK_BIND_END,
        'systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial', '', 'fallback material') }),
    },
    {
      name: 'R2-14 骨架卡又铺回 workspace_panel 底',
      expect: /\[R2-14-SKELETON\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, SKEL_START, SKEL_END,
        "}.width('100%').padding({ top: 10, bottom: 10, left: 10, right: 10 }).borderRadius(Radius.M)",
        "}.width('100%').padding({ top: 10, bottom: 10, left: 10, right: 10 }).borderRadius(Radius.M)\n            .backgroundColor($r('app.color.workspace_panel'))", 'skeleton bg') }),
    },
    {
      name: 'R2-14 骨架占位令牌改回 composer_selector_fill',
      expect: /\[R2-14-SKELETON\]/,
      mutate: (d) => {
        const region = sliceBetween(d.pane, SKEL_START, [SKEL_END]);
        if (!region.includes('desktop_skeleton_fill')) throw new Error('skeleton fill 锚点未命中');
        return { pane: d.pane.replace(region, region.split('desktop_skeleton_fill').join('composer_selector_fill')) };
      },
    },
    {
      name: 'R2-14 页面信息气泡回到 workspace_panel 实底',
      expect: /\[R2-14-INFO\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, INFO_START, INFO_END,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
        ".backgroundColor($r('app.color.workspace_panel'))", 'info bg') }),
    },
    {
      name: 'R2-14 页面信息 popup 丢失 systemMaterial',
      expect: /\[R2-14-INFO\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, INFO_START, INFO_END,
        'systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,', '', 'info material') }),
    },
    {
      name: 'R2-14 页面信息 popup 丢失 hairline 描边',
      expect: /\[R2-14-INFO\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, INFO_START, INFO_END,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })", '', 'info stroke') }),
    },
    {
      name: 'R2-14 页面信息关闭复位被删',
      expect: /\[R2-14-INFO\]/,
      mutate: (d) => ({ pane: replaceInRegion(d.pane, INFO_START, INFO_END,
        'if (!event.isVisible) { this.pageInfoOpen = false; }', '', 'info reset') }),
    },
    {
      name: 'R2-14 R41-2 market slot 保活可见性被改',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, 'slotVisible: this.marketDiscoverActive()', 'slotVisible: false', 'slot visible') }),
    },
    {
      name: 'R2-14 零第三方分支被绕过（market slot 判断被改）',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }',
        'if (false) { this.StockDiscover() }', 'stock discover guard') }),
    },
    {
      name: 'R2-14 R51 搜索框底回旧 workspace_panel',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        ".backgroundColor($r('app.color.desktop_surface_layer1')).borderRadius(Radius.M)",
        ".backgroundColor($r('app.color.workspace_panel')).borderRadius(Radius.M)", 'search fill') }),
    },
    {
      name: 'R2-14 Source 工具条重开系统 hover（Auto）',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions()).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
        '.bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions()).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)', 'source auto hover') }),
    },
    {
      name: 'R2-14 Labels 工具条重开系统 hover（Auto）',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
        '.bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)', 'labels auto hover') }),
    },
    {
      name: 'R2-14 Sort 工具条重开系统 hover（Auto）',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
        '.bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)', 'sort auto hover') }),
    },
    {
      name: 'R2-14 Refresh 工具条重开系统 hover（Auto）',
      expect: /\[R2-14-KEEP\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
        '.onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)', 'refresh auto hover') }),
    },
    {
      name: 'R2-08 空凭据提示卡圆角回 Radius.M',
      expect: /\[R2-08-CARDS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, EMPTY_START, EMPTY_END,
        '.borderRadius(Radius.XL)', '.borderRadius(Radius.M)', 'empty radius') }),
    },
    {
      name: 'R2-08 空凭据提示卡底色回 desktop_settings_panel',
      expect: /\[R2-08-CARDS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, EMPTY_START, EMPTY_END,
        ".backgroundColor($r('app.color.desktop_surface_layer2'))",
        ".backgroundColor($r('app.color.desktop_settings_panel'))", 'empty bg') }),
    },
    {
      name: 'R2-08 凭据行丢失 hairline_l4 描边',
      expect: /\[R2-08-CARDS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, CRED_START, CRED_END,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })", '', 'cred stroke') }),
    },
    {
      name: 'R526 SettingsModels 丢失 DESKTOP_TYPE_BADGE_LINE 令牌导入',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        "import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_TABLE_LINE } from '../desktop/DesktopSurfaceTokens';",
        "import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_TABLE_LINE } from '../desktop/DesktopSurfaceTokens';", 'models badge import') }),
    },
    {
      name: 'R526 只读提示回退为 font_secondary',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        "Text($r('app.string.desktop_model_provider_read_only')).key('desktopModelProviderReadOnly')\n        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_warn_label')).width('100%')",
        "Text($r('app.string.desktop_model_provider_read_only')).key('desktopModelProviderReadOnly')\n        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%')", 'readonly color') }),
    },
    {
      name: 'R532 模型行主名丢失 label-primary/22',
      expect: /\[R532-MODELS\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        ".fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))",
        '.fontSize(Fs.SECONDARY)', 'model row label typography') }),
    },
    {
      name: 'R532 模型行卸载不清 hover wash',
      expect: /\[R532-MODELS\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        ".onDisAppear((): void => {\n            if (this.hoveredCatalogRow === provider + '/' + m.modelId) { this.hoveredCatalogRow = ''; }\n          })",
        '', 'model row hover reset') }),
    },
    {
      name: 'R532 空列表上边距回退为 0',
      expect: /\[R532-MODELS\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        '.margin({ top: this.providerRows.size > 0 ? Sp.M : Sp.XL })',
        '.margin({ top: this.providerRows.size > 0 ? Sp.M : 0 })', 'empty gaps') }),
    },
    {
      name: 'R532 展开编辑卡丢失 editorRoute',
      expect: /\[R532-MODELS\]/,
      mutate: (d) => ({ head: replaceOnce(d.head,
        'if (this.editing && this.rowKey !== this.providerName()) {',
        'if (false) {', 'editor route') }),
    },
    {
      name: 'R526 重试钮丢失 hover-solid 底',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, 'private ProviderFeedback() {', '/** Models a provider contributes to the picker, in catalog order. */',
        '.backgroundColor(this.retryHovered ? $r(\'app.color.desktop_surface_hover_solid\') : Color.Transparent)',
        '.backgroundColor(Color.Transparent)', 'retry hover') }),
    },
    {
      name: 'R526 内联取消钮丢失 0.5 border-l3',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models,
        "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })",
        "}.key('desktopModelProviderInlineEditor-' + provider)",
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })", '', 'cancel stroke') }),
    },
    {
      name: 'R526 重试钮 border 又挪到 borderRadius 之后',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, 'private ProviderFeedback() {', '/** Models a provider contributes to the picker, in catalog order. */',
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })\n          .borderRadius(Radius.M)",
        ".borderRadius(Radius.M)\n          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })", 'retry border order') }),
    },
    {
      name: 'R526 内联取消钮重复写 borderRadius',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models,
        "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })",
        "}.key('desktopModelProviderInlineEditor-' + provider)",
        '.borderRadius(Radius.M)', '.borderRadius(Radius.M).borderRadius(Radius.M)', 'cancel duplicate radius') }),
    },
    {
      name: 'R526 重试钮缺少 onDisAppear 清理 hover',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, 'private ProviderFeedback() {', '/** Models a provider contributes to the picker, in catalog order. */',
        '.onDisAppear((): void => { this.retryHovered = false; })', '', 'retry disappear') }),
    },
    {
      name: 'R526 内联取消钮清理错绑 retryHovered',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models,
        "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })",
        "}.key('desktopModelProviderInlineEditor-' + provider)",
        '.onDisAppear((): void => { this.cancelEditHovered = false; })',
        '.onDisAppear((): void => { this.retryHovered = false; })', 'cancel disappear state') }),
    },
    {
      name: 'R526 重试钮字色退回 sys.color.font_primary',
      expect: /\[R526-MODELS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, 'private ProviderFeedback() {', '/** Models a provider contributes to the picker, in catalog order. */',
        ".fontColor($r('app.color.desktop_surface_label_primary'))",
        ".fontColor($r('sys.color.font_primary'))", 'retry label token') }),
    },
    {
      name: 'R2-08 适配器引用行内距改回非 Sp.M',
      expect: /\[R2-08-CARDS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, ADAPTER_START, ADAPTER_END,
        '.padding(Sp.M)', '.padding(Sp.S)', 'adapter pad') }),
    },
    {
      name: 'R2-08 补充分组卡底色回 desktop_settings_panel',
      expect: /\[R2-08-CARDS\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, GROUP_START, GROUP_END,
        ".backgroundColor($r('app.color.desktop_surface_layer2'))",
        ".backgroundColor($r('app.color.desktop_settings_panel'))", 'group bg') }),
    },
    {
      name: 'R2-08 凭据行授权回调被架空',
      expect: /\[R2-08-REG\]/,
      mutate: (d) => ({ models: replaceInRegion(d.models, CRED_START, CRED_END,
        'if (!c.writable || c.interactive || !this.activationKey(event)) { return false; }\n                      this.onAuthorizeCredential(c.ref);',
        'if (!c.writable || c.interactive || !this.activationKey(event)) { return false; }', 'cred callback') }),
    },
    {
      name: 'R55-6 settings.models 分支不再挂原生 SettingsModels',
      expect: /\[R55-6-COMPAT\]/,
      mutate: (d) => ({ settingsPane: replaceOnce(d.settingsPane,
        '// 模型域归 SettingsModels（P4-3b 拆出的域组件）\n            SettingsModels({',
        '// 模型域归 SettingsModels（P4-3b 拆出的域组件）\n            CompatMirrorSurface({', 'models branch') }),
    },
    {
      name: 'TOKEN 暗色 desktop_surface_layer2 值被改',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ darkSurface: replaceOnce(d.darkSurface,
        '{ "name": "desktop_surface_layer2", "value": "#2C2C2E" }',
        '{ "name": "desktop_surface_layer2", "value": "#000000" }', 'dark layer2') }),
    },
    {
      name: 'TOKEN 亮色 desktop_hairline_l4 值漂移',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ baseColor: replaceOnce(d.baseColor,
        '"name": "desktop_hairline_l4",\n      "value": "#29000000"',
        '"name": "desktop_hairline_l4",\n      "value": "#1A191C20"', 'base l4') }),
    },
    {
      name: 'R650 标题区引言回退为系统三级色',
      expect: /\[R650-PROVIDER\]/,
      mutate: (d) => ({ models: replaceOnce(d.models,
        '.lineHeight(22)' + String.fromCharCode(10) + "                .fontColor($r('app.color.desktop_surface_label_tertiary'))",
        '.lineHeight(22)' + String.fromCharCode(10) + "                .fontColor($r('sys.color.font_tertiary'))", 'models intro color') }),
    },
    {
      name: 'R650 行身份回退为不换行 Row',
      expect: /\[R650-PROVIDER\]/,
      mutate: (d) => ({ head: replaceOnce(d.head,
        'Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,' + String.fromCharCode(10) + '        space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(2) } })',
        'Row({ space: 6 })', 'row identity flex') }),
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

function checkButtons(source) {
  assert.ok(source.includes("Text($r('app.string.desktop_model_provider_row_credential_missing'))") &&
    source.includes('.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)'), 'missing key visible label');
  for (const [name, enabled, hover, token] of [
    ['Edit', 'editReady', 'editHovered', 'desktop_surface_hover_solid'],
    ['Remove', 'writable', 'removeHovered', 'desktop_surface_hover_danger']
  ]) {
    const button = source.split(".key('desktopModelProvider" + name + "-' + this.rowKey)")[1].split('\n          }')[0];
    for (const expected of ['.height(28)', '.borderRadius(Radius.S)', '.padding({ left: 10, right: 10 })',
      '.fontSize(Fs.CAPTION)', '.hoverEffect(HoverEffect.None)', '.stateEffect(false)',
      '.enabled(this.' + enabled + ')', '.focusBox(outlineFocusBox()).focusOnTouch(false)',
      '.onDisAppear((): void => { this.' + hover + ' = false; })']) {
      assert.ok(button.includes(expected), name + ' missing ' + expected);
    }
    const color = button.match(/\.backgroundColor\((.+)\)/)[1];
    const opacity = button.match(/\.opacity\((.+)\)/)[1];
    const handler = button.match(/\.onHover\((.+)\)/)[1];
    const State = runInNewContext(stripTypeScriptTypes('(class State { update(value: boolean) { (' +
      handler + ')(value); } paint() {return [' + color + ', ' + opacity + '];} })'),
    { Color: { Transparent: 'clear' }, $r: key => key });
    const state = new State();
    state[enabled] = true;
    state.update(true);
    assert.equal(state[hover], true);
    assert.deepEqual([...state.paint()], ['app.color.' + token, 1], name + ' hover');
    state[enabled] = false;
    assert.deepEqual([...state.paint()], ['clear', 0.4], name + ' disabled under pointer');
    state.update(false);
    state[enabled] = true;
    assert.deepEqual([...state.paint()], ['clear', 1], name + ' after exit');
  }
}

function checkSearch(source) {
  const search = source.split('TextInput({ text: this.candidateQuery')[1].split('.onChange(')[0];
  for (const expected of ['.height(32).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)',
    '.padding({ left: 10, right: 10 }).borderRadius(Radius.M)', 'desktop_surface_layer1',
    'desktop_surface_label_primary', 'desktop_surface_label_tertiary', 'width: DESKTOP_HAIRLINE_BORDER',
    "this.candidateFocused ?\n          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4')",
    '.onFocus((): void => { this.candidateFocused = true; })',
    '.onBlur((): void => { this.candidateFocused = false; })', '.accessibilityText(']) {
    assert.ok(search.includes(expected), 'candidate search missing ' + expected);
  }
}

function checkProviders(source) {
  assert.ok(source.includes('editable: provider !== DEEPSEEK_ACCOUNT_ROUTE && this.editingProvider !== provider,'));
  assert.ok(source.includes('editReady: this.providerActionsReady()'));
  assert.ok(source.includes('(this.nativeRow(provider)?.revision ?? -1) >= 0 && this.providerActionsReady()'));
  const methods = ['providerActionsReady', 'providerGroups', 'providerCandidates', 'filteredCandidates'].map(name => {
    const start = source.indexOf('private ' + name + '(');
    assert.notEqual(start, -1, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  });
  const catalog = ['', 'a-local', 'b', 'c-2', 'account', 'deepseek', 'a', 'B2'];
  const Providers = runInNewContext(stripTypeScriptTypes('(class Providers { ' + methods.join('\n') + ' })'), {
    SessionHub: { shared: () => ({ snapshot: () => ({ providerCatalog: catalog }) }) },
    DEEPSEEK_ACCOUNT_ROUTE: 'account', DEEPSEEK_API_ROUTE: 'deepseek', DEEPSEEK_SETTINGS_NS: 'llm-deepseek'
  });
  const pane = new Providers();
  pane.busyProviders = new Set();
  pane.addProviderBusy = false;
  assert.equal(pane.providerActionsReady(), true);
  pane.busyProviders.add('saving');
  assert.equal(pane.providerActionsReady(), false);
  pane.busyProviders.clear();
  pane.removalTarget = {};
  assert.equal(pane.providerActionsReady(), false);
  pane.removalTarget = undefined;
  pane.addProviderBusy = true;
  assert.equal(pane.providerActionsReady(), false);
  pane.allGroups = [];
  pane.models = ['c', 'a-remote', 'c'].map((provider, id) => ({ provider, id, providerName: 'title' + id }));
  const groups = pane.providerGroups();
  assert.deepEqual(Array.from(groups, entry => entry.provider), ['c', 'a-remote']);
  assert.deepEqual(Array.from(groups[0].models, entry => entry.id), [0, 2]);
  assert.equal(groups[0].providerName, 'title0');
  assert.deepEqual([...pane.providerCandidates()], ['b', 'deepseek', 'B2']);
  pane.allGroups = [{ title: 'llm-deepseek' }];
  assert.deepEqual([...pane.providerCandidates()], ['b', 'B2']);
  pane.candidateQuery = ' b ';
  assert.deepEqual([...pane.filteredCandidates()], ['b', 'B2']);
}

function checkModelStates({ head, models }, selfTest) {
  checkButtons(head);
  checkSearch(models);
  checkProviders(models);
  if (selfTest) {
    assert.throws(() => checkButtons(head.replace("Text($r('app.string.desktop_model_provider_row_credential_missing'))",
      "Text('')")), /visible label/);
    assert.throws(() => checkButtons(head.replace('desktop_surface_hover_solid', 'desktop_surface_hover')), /Edit hover/);
    assert.throws(() => checkButtons(head.replace('this.writable && this.removeHovered', 'this.removeHovered')), /Remove disabled/);
    assert.throws(() => checkButtons(head.replace('.focusBox(outlineFocusBox())', '.focusBox(desktopFocusBox())')), /Edit missing \.focusBox\(outlineFocusBox\(\)\)/);
    assert.throws(() => checkButtons(head.replace('.onDisAppear((): void => { this.editHovered = false; })', '')), /Edit missing \.onDisAppear/);
    assert.throws(() => checkSearch(models.replace('.height(32).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)',
      '.height(36).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)')), /candidate search/);
    assert.throws(() => checkSearch(models.replace('this.candidateFocused = false;', 'this.candidateFocused = true;')), /candidate search/);
    assert.throws(() => checkProviders(models.replace('&& !this.addProviderBusy', '')), /true !== false/);
    assert.throws(() => checkProviders(models.replace("configured.add(model.provider.split('-')[0]);",
      "configured.add(model.provider);")), /deep-equal/);
  }
  console.log('PASS model provider actions, search focus, grouping and filtering');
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
  checkModelStates(data, process.argv.includes('--self-test'));
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R56-3 PluginsPane 旧面板表面三处 / SettingsModels 补充卡统一：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R56-3 R2-14 PluginsPane 三处表面 + R2-08 SettingsModels 四组补充卡 + 保活/兼容/令牌');
}