#!/usr/bin/env node
/**
 * 门禁：插件管理页 / 维护弹层深水区对齐（2026-12-17 第 6 轮，任务 19）。
 *
 * 钉住第 6 轮审计剩余重点与 R6-11 未改项，防止回退：
 *   1. 维护弹层：4 步进度列表（checking/removing/installing/restoring）、结果文案/详情、安装来源行、done 主钮；
 *   2. 详情版本区：版本标题 + 重新检查、检查时间/安装源/备选源 meta、版本行 outline 更新钮与已安装不重复更新；
 *   3. 市场卡片：版本·作者·日期 meta、统一入口动作、卡片原因/元数据行、无兼容版本禁用安装 + 提示；
 *   4. 市场详情/来源：分类/标签事实行、插件索引取 listing.title（退回 source）、来源弹层顺序与 DIALOG 语义；
 *   5. 页头 info/刷新计数/安装任务钮、Provider 失败行 error + outline 重试；
 *   6. 新字符串键 base / en_US 同名同存、占位符一致、英文无中文；旧键保留。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · dsh-client-ui-plugin-manager/src/client/versions.tsx:270-351,413-430
 *   · dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:529-531,1479-1486
 *   · dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:64-66,385-430
 *
 * 每条断言都带 `--self-test` 变异体，证明回退会判红。
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginsPane.ets'),
  maintenance: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets'),
  detail: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
  settings: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginSettings.ets'),
  base: join(ROOT, 'entry/src/main/resources/base/element/string.json'),
  en: join(ROOT, 'entry/src/main/resources/en_US/element/string.json')
};

const REQUIRED_KEYS = [
  'desktop_plugin_versions_title', 'desktop_plugin_versions_recheck', 'desktop_plugin_versions_latest',
  'desktop_plugin_versions_checked_at', 'desktop_plugin_versions_checked_at_label',
  'desktop_plugin_versions_registry', 'desktop_plugin_versions_fallback_tag',
  'desktop_plugin_versions_none_installable_detail', 'desktop_plugin_versions_prerelease_tag',
  'desktop_plugin_versions_deprecated_tag', 'desktop_plugin_versions_update_label',
  'desktop_plugin_versions_update',
  'desktop_plugin_maintenance_update_source', 'desktop_plugin_maintenance_update_description',
  'desktop_plugin_maintenance_step_checking', 'desktop_plugin_maintenance_step_removing',
  'desktop_plugin_maintenance_step_installing', 'desktop_plugin_maintenance_step_restoring',
  'desktop_plugin_maintenance_update_done', 'desktop_plugin_maintenance_update_done_detail',
  'desktop_plugin_maintenance_update_restart', 'desktop_plugin_maintenance_update_refused',
  'desktop_plugin_maintenance_update_remove_failed', 'desktop_plugin_maintenance_update_restored',
  'desktop_plugin_maintenance_update_restored_detail', 'desktop_plugin_maintenance_update_kept',
  'desktop_plugin_maintenance_update_kept_detail', 'desktop_plugin_maintenance_update_broken',
  'desktop_plugin_maintenance_update_broken_detail', 'desktop_plugin_maintenance_update_lost',
  'desktop_plugin_maintenance_update_lost_detail', 'desktop_plugin_maintenance_update_output',
  'desktop_plugin_maintenance_update_finish',
  'desktop_plugin_market_entry_meta', 'desktop_plugin_market_entry_meta_author',
  'desktop_plugin_market_fact_category', 'desktop_plugin_market_fact_labels',
  'desktop_plugin_info_label', 'desktop_plugin_info_description', 'desktop_plugin_refresh_count'
];

/** 旧键不得因本轮改名/删除（保留既有键名与已有译文）。 */
const KEPT_KEYS = {
  desktop_plugin_market_fact_market: true,
  desktop_plugin_install_task: true
};

function hasAll(source, needles) {
  return needles.every((needle) => source.includes(needle));
}

function block(source, start, end) {
  const i = source.indexOf(start);
  if (i < 0) { return ''; }
  const j = end ? source.indexOf(end, i) : -1;
  return j > i ? source.slice(i, j) : source.slice(i);
}

function stringsOf(source) {
  const list = JSON.parse(source).string.filter((row) => !row.name.startsWith('sys_') && !row.name.startsWith('app_'));
  return list;
}

function mapOf(source) {
  return new Map(stringsOf(source).map((row) => [row.name, String(row.value)]));
}

function placeholders(value) {
  return [...value.matchAll(/%\d+\$s/g)].map((m) => m[0]).sort().join(',');
}

const CJK = /[\u4e00-\u9fff]/;

/** R316：页头「已安装」工具栏可见性（WebUI PluginManagerPage.tsx:1705,1840 + module.css:1803 toolbar[hidden]{display:none}）。 */
const TOOLBAR_GATE = 'if (this.installedToolbarShown()) {';
const TOOLBAR_GATE_END = '\n        }\n        this.WebCompatibilityAction()';
const TOOLBAR_MENU_GATE = 'if (!this.hasContributedPageTabs()) {';
const TOOLBAR_HELPER = 'private installedToolbarShown(): boolean {\n    return this.tab !== \'market\' && this.tab !== \'contributed\';\n  }';
const TOOLBAR_NOTE_GUARD = 'this.installedToolbarShown() && this.onBundleList()';

function toolbarVisibilityProblems(pane) {
  const problems = [];
  const header = block(pane, 'private PageHeader() {', 'private detailBarTitle(): string {');
  const note = block(pane, 'private VersionScanNote() {', '@Builder\n  private PageHeader() {');
  if (!header || !note) { return ['missing-header']; }
  if (!pane.includes(TOOLBAR_HELPER)) { problems.push('helper'); }
  if (!header.includes(TOOLBAR_GATE)) { problems.push('gate'); }
  const gate = header.indexOf(TOOLBAR_GATE);
  const end = header.indexOf(TOOLBAR_GATE_END);
  if (gate < 0 || end < 0 || end <= gate) {
    problems.push('gate-range');
  } else {
    for (const needle of [".key('desktopPluginRefresh')", ".key('desktopPluginRefreshProgress')",
      '.key(INSTALL_TRIGGER_ID)', 'DesktopPluginAddMenu({']) {
      const at = header.indexOf(needle, gate);
      if (at < 0 || at > end) { problems.push('control:' + needle); }
    }
  }
  const web = header.indexOf('this.WebCompatibilityAction()');
  const menu = header.indexOf(TOOLBAR_MENU_GATE);
  if (end < 0 || web <= end || menu <= web) { problems.push('web-or-menu'); }
  if (!note.includes(TOOLBAR_NOTE_GUARD)) { problems.push('version-note'); }
  return problems;
}

const CHECKS = [
  {
    id: 'strings-required',
    message: '新增插件深水区文案键在 base 与 en_US 同名同存、占位符顺序一致、英文无中文；旧键保留',
    file: 'base',
    verify: (s) => {
      const base = mapOf(s.base);
      const en = mapOf(s.en);
      for (const key of Object.keys(KEPT_KEYS)) {
        if (!base.has(key) || !en.has(key)) { return false; }
      }
      for (const key of REQUIRED_KEYS) {
        if (!base.has(key) || !en.has(key)) { return false; }
        if (!base.get(key).trim() || !en.get(key).trim()) { return false; }
        if (placeholders(base.get(key)) !== placeholders(en.get(key))) { return false; }
        if (CJK.test(en.get(key))) { return false; }
      }
      return true;
    },
    from: '"name": "desktop_plugin_versions_title",\n      "value": "版本"',
    to: '"name": "desktop_plugin_versions_title",\n      "value": "版本 %1$s"'
  },
  {
    id: 'maintenance-steps-outcomes',
    message: '维护弹层：4 步进度列表文案/图标、结果 tone 与详情、重新检查/恢复/失败分支文案均使用新键',
    file: 'maintenance',
    verify: (s) => hasAll(s.maintenance, [
      'desktop_plugin_maintenance_step_checking',
      'desktop_plugin_maintenance_step_removing',
      'desktop_plugin_maintenance_step_installing',
      'desktop_plugin_maintenance_step_restoring',
      'desktopPluginMaintenanceOutcome',
      'desktop_plugin_maintenance_update_done',
      'desktop_plugin_maintenance_update_done_detail',
      'desktop_plugin_maintenance_update_restart',
      'desktop_plugin_maintenance_update_restored',
      'desktop_plugin_maintenance_update_broken',
      'desktop_plugin_maintenance_update_lost',
      "'success'", "'warn'", "'error'"
    ]),
    from: 'desktopPluginMaintenanceOutcome',
    to: 'desktopPluginMaintenanceOldOutcome'
  },
  {
    id: 'maintenance-source-and-footer',
    message: '维护弹层：确认阶段安装来源行（sourceName）、正文不重复标题、done 主钮/取消 outline/输出开关、DIALOG + Escape',
    file: 'maintenance',
    verify: (s) => hasAll(s.maintenance, [
      '@Prop sourceName: string = \'\'',
      'desktop_plugin_maintenance_update_source',
      'desktopPluginMaintenanceUpdateSource',
      'desktop_plugin_maintenance_update_description',
      'desktop_plugin_maintenance_update_output',
      'desktop_plugin_maintenance_update_finish',
      "phase === 'confirm' ? $r('app.string.desktop_plugin_maintenance_cancel')",
      'ButtonStyleMode.NORMAL',
      '$r(\'app.color.desktop_state_error_primary\')',
      '$r(\'app.color.desktop_surface_label_primary_foreground\')',
      'AccessibilityRoleType.DIALOG',
      'desktopDialogEscapeClose',
      'Row({ space: 10 })'
    ]) && !s.maintenance.includes("Text(this.model.title)"),
    from: 'Text($r(\'app.string.desktop_plugin_maintenance_update_source\'))',
    to: 'Text($r(\'app.string.desktop_plugin_catalog_source\'))'
  },
  {
    id: 'detail-version-head-summary',
    message: '详情版本区：版本标题 + 重新检查、药丸标签、摘要已最新/无可安装详情、检查时间',
    file: 'pane',
    verify: (s) => hasAll(s.pane, [
      'private VersionSectionHead(',
      'desktop_plugin_versions_title',
      'desktop_plugin_versions_recheck',
      'private VersionPill(',
      'desktop_plugin_versions_latest',
      'desktop_plugin_versions_none_installable_detail',
      'desktop_plugin_versions_checked_at_label',
      'desktop_plugin_versions_fallback_tag',
      'desktop_plugin_versions_checked_at'
    ]),
    from: 'private VersionSectionHead(',
    to: 'private VersionSectionHeadOld('
  },
  {
    id: 'detail-version-rows',
    message: '详情版本行：预发布/已弃用药丸、更新按钮 outline 小号与 aria、已安装不显示更新、安装源/检查时间 meta',
    file: 'pane',
    verify: (s) => hasAll(s.pane, [
      'desktop_plugin_versions_prerelease_tag',
      'desktop_plugin_versions_deprecated_tag',
      'desktop_plugin_versions_update_label',
      'desktop_plugin_versions_update',
      'desktop_plugin_versions_registry',
      'desktop_plugin_versions_checked_at_label',
      'desktop_plugin_versions_fallback_tag',
      'private VersionRows('
    ]),
    from: 'desktop_plugin_versions_prerelease_tag',
    to: 'desktop_plugin_versions_prerelease_old'
  },
  {
    id: 'market-card-meta-and-action',
    message: '市场卡片：版本·作者·日期 meta、统一入口动作、卡片诊断/原因行、无兼容版本禁用安装',
    file: 'pane',
    verify: (s) => hasAll(s.pane, [
      'private marketEntryMeta(',
      'desktop_plugin_market_entry_meta_author',
      'desktop_plugin_market_entry_meta',
      'DesktopMarketInstalledAction',
      'desktopPluginCardMetadataError-',
      'desktopPluginCardReason-',
      '} else if (this.marketEntryOffersInstall(entry)) {'
    ]),
    from: 'desktopPluginCardMetadataError-',
    to: 'desktopPluginCardMetadataErrorOld-'
  },
  {
    id: 'market-detail-facts',
    message: '市场详情事实区：分类/标签药丸行、插件索引取 listing.title（缺失退回 source）、发布时间',
    file: 'detail',
    verify: (s) => hasAll(s.detail, [
      'desktop_plugin_market_fact_category',
      'desktop_plugin_market_fact_labels',
      'desktopMarketDetailFactLabels',
      'desktop_plugin_market_fact_published',
      'desktop_plugin_market_fact_market',
      "factValue: this.listingTitle || this.source, factKey: 'desktopMarketDetailFactPluginIndex'",
      'desktop_plugin_market_detail_directory'
    ]),
    from: "factValue: this.listingTitle || this.source, factKey: 'desktopMarketDetailFactPluginIndex'",
    to: "factValue: this.source, factKey: 'desktopMarketDetailFactPluginIndex'"
  },
  {
    id: 'market-detail-version-actions',
    message: '市场详情版本行：动作定位使用 sm 高 28、aria 带版本、禁用态仅 busy；不兼容版本提供提示',
    file: 'detail',
    verify: (s) => hasAll(s.detail, [
      'private MarketVersionButton(label: Resource, key: string, aria: Resource, onTap: () => void)',
      '.height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)',
      'desktop_plugin_market_entry_install_version_title',
      'desktop_plugin_discover_update_title',
      '.enabled(!this.busy)',
      'BlockedHint',
      'hintOpen',
      'desktop_plugin_market_no_compatible'
    ]),
    from: '.enabled(!this.busy)',
    to: '.enabled(true)'
  },
  {
    id: 'market-sources-dialog',
    message: '索引源弹层：Modal 标题/关闭钮/描述、列表→编辑器→信任提示顺序、DIALOG 语义与 Escape；工具栏入口在菜单内',
    file: 'pane',
    verify: (s) => {
      const dlg = block(s.pane, 'private MarketSourcesDialog(', 'private MarketSourcePopup(');
      return dlg.length > 0 && hasAll(dlg, [
        'AccessibilityRoleType.DIALOG',
        'desktop_plugin_discover_sources_title',
        'desktop_plugin_discover_sources_description',
        'desktop_plugin_discover_sources_label'
      ]) && hasAll(s.pane, [
        '.focusBox(desktopFocusBox()).focusOnTouch(false)',
        'MARKET_MANAGE_ID'
      ]);
    },
    from: 'AccessibilityRoleType.DIALOG',
    to: 'AccessibilityRoleType.NONE'
  },
  {
    id: 'page-header-controls',
    message: '页头：插件说明 info 弹层、刷新 outline 小号 + 计数、安装任务主按钮',
    file: 'pane',
    verify: (s) => hasAll(s.pane, [
      'desktopPluginPageInfo',
      'desktop_plugin_info_label',
      'desktop_plugin_info_description',
      'pageInfoOpen',
      'desktop_plugin_refresh_count',
      'desktop_plugin_install_task',
      'dsh_reference_menu_plus',
      'desktop_surface_label_primary_foreground'
    ]),
    from: 'desktopPluginPageInfo',
    to: 'desktopPluginOldPageInfo'
  },
  {
    id: 'header-toolbar-installed-only',
    message: 'R316 页头工具栏：只在已安装上下文（bundles/entries/settings）渲染，market/contributed 不渲染且不占位',
    file: 'pane',
    verify: (s) => toolbarVisibilityProblems(s.pane).length === 0,
    from: "return this.tab !== 'market' && this.tab !== 'contributed';",
    to: 'return true;'
  },
  {
    id: 'version-note-installed-only',
    message: 'R316 版本检查提示（宽版工具栏内 / 窄版说明下方共用 VersionScanNote）同受已安装工具栏门控',
    file: 'pane',
    verify: (s) => toolbarVisibilityProblems(s.pane).length === 0,
    from: TOOLBAR_NOTE_GUARD,
    to: 'this.onBundleList()'
  },
  {
    id: 'toolbar-keeps-web-action-and-menu',
    message: 'R316 工具栏门控不吞 WebCompatibilityAction 与二级菜单：门控块在两者之前闭合',
    file: 'pane',
    verify: (s) => toolbarVisibilityProblems(s.pane).length === 0,
    from: TOOLBAR_GATE_END,
    to: '\n        this.WebCompatibilityAction()\n        }'
  },
  {
    id: 'settings-provider-failure',
    message: '插件设置：Provider 失败行 error 主色 + outline 小号重试（enabled !saving）',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      'desktop_state_error_primary',
      'desktop_web_provider_read_failed',
      'desktop_web_provider_retry',
      'ButtonStyleMode.NORMAL',
      ".key('pluginSettingProviderRetry-' + field).height(28)"
    ]),
    from: ".key('pluginSettingProviderRetry-' + field).height(28)",
    to: ".key('pluginSettingProviderRetry-' + field).height(32)"
  },
  {
    id: 'settings-empty-loading-typography',
    message: '插件设置：空态/模型目录加载·部分失败 12/18(Fs.CAPTION*Lh.BODY) label-tertiary，目录失败 12/18 error，无文档空态 13/20(DESKTOP_TYPE_SMALL_LINE) label-tertiary',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      ".key('pluginSettingCatalogLoading')\n        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      ".key('pluginSettingCatalogPartial')\n        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      ".key('pluginSettingCatalogFailed')\n          .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))",
      ".key('pluginSettingsNoDocuments')\n          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')"
    ]),
    from: ".key('pluginSettingsNoDocuments')\n          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)",
    to: ".key('pluginSettingsNoDocuments')\n          .fontSize(Fs.COMPACT).height(DESKTOP_TYPE_SMALL_LINE)"
  },
  {
    id: 'settings-help-icon-states',
    message: '插件设置：帮助钮图标常态 label-tertiary、hover/展开 label-secondary，自管 hover 不叠系统高亮',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      ".colorFilter(this.helpHoverField === field || this.subagentHelp === field ?\n          $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))",
      "if (hovered) { this.helpHoverField = field; }",
      "if (namespace === SUBAGENT_SETTINGS && this.subagentHelp === field) {\n        this.LimitExplanation(field)\n      }",
      '}).hoverEffect(HoverEffect.None)'
    ]),
    from: "$r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))",
    to: "$r('app.color.desktop_surface_label_tertiary') : $r('app.color.desktop_surface_label_tertiary'))"
  },
  {
    id: 'settings-unavailable-typography',
    message: '插件设置：两张不可用占位卡文案同 WebUI .unavailable 12/18(Fs.CAPTION*Lh.BODY) label-tertiary',
    file: 'settings',
    verify: (s) => [".key('pluginSettingUnavailable-worktree')", ".key('pluginSettingUnavailable-' + this.localized(title))"]
      .every((k) => { const i = s.settings.indexOf(k); return i >= 0 && s.settings.slice(i, i + 360).includes(".fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')"); }),
    from: ".key('pluginSettingUnavailable-' + this.localized(title))",
    to: ".key('pluginSettingUnavailableX-' + this.localized(title))"
  },
  {
    id: 'settings-focus-borders',
    message: '插件设置：Provider/Billing/默认模型下拉与凭据输入 focus-visible 边框 state-business-primary，blur 还原；凭据禁用文字 tertiary',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      ".border({ width: DESKTOP_HAIRLINE_BORDER, color: this.providerFocusField === field && this.canChooseWebProvider() ?\n          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })",
      "if (this.providerFocusField === field) { this.providerFocusField = ''; }",
      ".borderColor(this.billingFocusField === capability && this.canEdit() &&",
      "if (this.billingFocusField === capability) { this.billingFocusField = ''; }",
      ".border({ width: DESKTOP_HAIRLINE_BORDER, color: this.defaultModelFocused && this.canEdit() ?\n            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })",
      ".onFocus((): void => { if (this.canEdit()) { this.defaultModelFocused = true; } })",
      ".border({ width: DESKTOP_HAIRLINE_BORDER,\n                color: this.legacyKeyFocused && !this.saving && this.keyWritable ?",
      ".fontColor(!this.saving && this.keyWritable ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))",
      ".onBlur((): void => { this.legacyKeyFocused = false; })"
    ]),
    from: "this.defaultModelFocused && this.canEdit() ?",
    to: "false && this.canEdit() ?"
  },
  {
    id: 'settings-subagent-model-list',
    message: '插件设置：子代理模型复选列表同 WebUI .models（0.5 l4+radius-lg+padding10）/组间 l3/行 padding6+radius-md，providerName 左右 6，11 号 tertiary 与复选 16 圆角方框；行内纵向居中走 Alignment.Start（非 TopStart）',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      "Text($r('app.string.desktop_plugin_settings_available_models'))\n              .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)",
      ".fontSize(Fs.MICRO).fontWeight(FontWeight.Medium)\n                  .fontColor($r('app.color.desktop_surface_label_tertiary')).padding({ left: 6, right: 6 })",
      ".fontSize(Fs.MICRO).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      ".width(16).height(16).padding(0).margin(0).shape(CheckBoxShape.ROUNDED_SQUARE)\n                      .selectedColor($r('app.color.desktop_action_fill'))\n                      .unselectedColor($r('app.color.desktop_hairline_l4'))",
      ".opacity(this.canEdit() ? 1 : 0.5)",
      ".padding({ left: 6, right: 6, top: 6, bottom: 6 })\n                    .borderRadius(Radius.M)",
      ".margin({ top: index > 0 ? 4 : 0 }).padding({ top: index > 0 ? 10 : 0 })\n                .border({ width: { top: index > 0 ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l3') })",
      ".padding(10).borderRadius(Radius.L)\n            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
      "Stack({ alignContent: Alignment.Start })"
    ]) && !s.settings.includes("Stack({ alignContent: Alignment.TopStart })"),
    from: ".shape(CheckBoxShape.ROUNDED_SQUARE)",
    to: ".shape(CheckBoxShape.CIRCLE)"
  },
  {
    id: 'settings-subagent-model-disabled-guard',
    message: '插件设置：子代理模型整行点击层受 selectSubagent !canEdit() 守卫，禁用时仅复选框 0.5/enabled(false)，文字色保持 WebUI 原样',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      "if (!this.canEdit() || this.subagentSelected(candidate.key) === selected) { return; }",
      ".onClick((): void => { this.selectSubagent(candidate, !this.subagentSelected(candidate.key)); })",
      ".opacity(this.canEdit() ? 1 : 0.5)",
      ".accessibilityText(candidate.providerName + ' ' + candidate.name).enabled(this.canEdit())"
    ]),
    from: "if (!this.canEdit() || this.subagentSelected(candidate.key) === selected) { return; }",
    to: "if (this.subagentSelected(candidate.key) === selected) { return; }"
  },
  {
    id: 'settings-boolean-controls',
    message: '插件设置：布尔开关 36×20/label-primary 选中/0.5 禁用/焦点环/hover None，提示与错误文案 12/18 tertiary/error，目录重试纯文本 brand，默认模型箭头随禁用，凭据 placeholder tertiary',
    file: 'settings',
    verify: (s) => hasAll(s.settings, [
      ".width(36).height(20).borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)\n          .selectedColor($r('app.color.desktop_action_fill'))",
      ".switchStyle(desktopGeneralSwitchStyle(this.subagentAuthorization().enabled))\n          .opacity(this.canEdit() ? 1 : 0.5)\n          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)\n          .hoverEffect(HoverEffect.None)",
      ".switchStyle(desktopGeneralSwitchStyle(this.retainOnArchive()))\n          .opacity(this.canEdit() ? 1 : 0.5)\n          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)\n          .hoverEffect(HoverEffect.None)",
      "Text(this.subagentAuthorization().enabled ? $r('app.string.desktop_plugin_settings_subagent_model_hint') :\n        $r('app.string.desktop_plugin_settings_subagent_model_off'))\n        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      "Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))",
      ".height(18).padding(0).borderRadius(Radius.XS).fontSize(Fs.CAPTION)\n          .fontColor($r('app.color.desktop_action_fill')).backgroundColor(Color.Transparent).stateEffect(false)",
      ".onClick((): void => { this.loadCatalog(); }).hoverEffect(HoverEffect.None)",
      ".colorFilter(this.canEdit() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary')).draggable(false).accessibilityLevel('no')",
      ".placeholderColor($r('sys.color.font_tertiary'))",
      ".fontColor($r('app.color.desktop_surface_label_primary')).backgroundColor(Color.Transparent)"
    ]),
    from: ".switchStyle(desktopGeneralSwitchStyle(this.subagentAuthorization().enabled))",
    to: ".switchStyle(desktopGeneralSwitchStyle(false))"
  },
  {
    id: 'settings-limit-help-inline',
    message: '插件设置：子代理限制说明内联完整连续展示（maxDepth 三段 + maxActive 一段，12/19.2 secondary），不拆本地化字符串、不重建固定表',
    file: 'settings',
    verify: (s) => {
      const explain = block(s.settings, 'private LimitExplanation(field: string) {', '  @Builder\n  private LimitHelp(');
      const helpButton = block(s.settings, 'private LimitHelp(field: string, label: ResourceStr) {', '  private resetFieldKey(');
      return explain.length > 0 && helpButton.length > 0 &&
        explain.includes("Text($r('app.string.desktop_plugin_settings_limit_max_depth')).fontSize(Fs.CAPTION)") &&
        explain.includes("Text($r('app.string.desktop_plugin_settings_limit_max_depth_values')).fontSize(Fs.CAPTION)") &&
        explain.includes("Text($r('app.string.desktop_plugin_settings_limit_tool_override')).fontSize(Fs.CAPTION)") &&
        explain.includes("Text($r('app.string.desktop_plugin_settings_limit_max_active')).fontSize(Fs.CAPTION)") &&
        (explain.match(/\.lineHeight\(SETTINGS_HELP_LINE\)/g) || []).length === 4 &&
        (explain.match(/\.fontColor\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/g) || []).length === 4 &&
        explain.includes(".padding({ top: 10 })") &&
        !explain.includes('ForEach(') && !explain.includes('.split(') && !explain.includes('limitDepth') &&
        !helpButton.includes('bindPopup') && helpButton.includes("}).hoverEffect(HoverEffect.None)") &&
        s.settings.includes("if (namespace === SUBAGENT_SETTINGS && this.subagentHelp === field) {\n        this.LimitExplanation(field)\n      }");
    },
    from: "Text($r('app.string.desktop_plugin_settings_limit_max_depth_values')).fontSize(Fs.CAPTION)",
    to: "Text($r('app.string.desktop_plugin_settings_limit_max_depth')).fontSize(Fs.CAPTION)"
  },
  {
    id: 'settings-disabled-and-selector-metrics',
    message: '插件设置：重置钮 12/18 仅启用态 hover、禁用不降透明不改字色；自动搜索提示 12/18 tertiary；子代理默认模型行 16/6 + 12 呼吸、选择器 padding12/60% 上限',
    file: 'settings',
    verify: (s) => {
      const reset = block(s.settings, "Button($r('app.string.desktop_shell_settings_reset'), { buttonStyle: ButtonStyleMode.TEXTUAL })", "      }.width('100%')\n      TextInput(");
      const autoHint = block(s.settings, "if (capability === 'search' && this.automaticWebSearch()) {", "} else if (this.providerDescription(capability, field) !== '') {");
      return reset.length > 0 && autoHint.length > 0 &&
        reset.includes(".fontSize(Fs.CAPTION).enabled(this.canEdit())") &&
        reset.includes(".fontColor(this.canEdit() && this.resetHoverField === this.resetFieldKey(namespace, field) ?\n              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))\n            .opacity(1)") &&
        reset.includes("if (hovered && this.canEdit()) { this.resetHoverField = key; }") &&
        reset.includes(".type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)") &&
        !reset.includes('.opacity(0.4)') &&
        autoHint.includes(".fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_tertiary')).width('100%')") &&
        s.settings.includes("Row({ space: 16 }) {\n        Column({ space: 6 }) {\n          Text($r('app.string.desktop_plugin_settings_subagent_default_model')).fontSize(Fs.COMPACT)\n            .lineHeight(Fs.COMPACT * Lh.BODY)") &&
        s.settings.includes("}.alignItems(HorizontalAlign.Start).layoutWeight(1).padding({ top: 12, bottom: 12 })") &&
        s.settings.includes("Row({ space: 8 }) {\n            Text(this.defaultModelLabel()).fontSize(Fs.COMPACT).lineHeight(Fs.COMPACT * Lh.BODY).maxLines(1)") &&
        s.settings.includes(".height(34).padding({ left: 12, right: 12 })") &&
        s.settings.includes(".constraintSize({ maxWidth: '60%' }).borderRadius(Radius.M)") &&
        !s.settings.includes("maxWidth: 260");
    },
    from: ".type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)",
    to: ".type(ButtonType.Normal).borderRadius(Radius.M).height(28)"
  },
  {
    id: 'discover-card-title-overflow',
    message: '市场卡片标题保留 Button(label, options) 与无障碍名，14/20 500 label-primary + 单行省略 + maxWidth 100%，标题行 gap 8（DiscoverSection.module.css .titleRow/.cardOpen）',
    file: 'pane',
    verify: (s) => {
      const body = block(s.pane, "Button(desktopLocalizedText(entry, 'title', this.marketLocale()) || getString(entry, 'name') || '',\n                  { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })", 'ForEach(this.marketEntryLabels(entry)');
      return body.length > 0 &&
        body.includes(".fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)") &&
        body.includes(".fontColor($r('app.color.desktop_surface_label_primary'))") &&
        body.includes(".labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })") &&
        body.includes(".height(DESKTOP_TYPE_SMALL_LINE).padding(0)") &&
        body.includes(".constraintSize({ maxWidth: '100%' })") &&
        body.includes(".accessibilityText($r('app.string.desktop_plugin_discover_open_entry',") &&
        !body.includes('Button({') &&
        !body.includes('.margin({ right: 6 })') &&
        s.pane.includes("Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,\n                space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {") &&
        !s.pane.includes(".padding({ left: 7, right: 7 }).margin({ right: 4 })");
    },
    from: ".labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })",
    to: ".labelStyle({ overflow: TextOverflow.Clip, maxLines: 1 })"
  },
  {
    id: 'discover-card-meta-wrap',
    message: '市场卡片 meta（版本·作者·日期）：12/18 label-tertiary（DESKTOP_TYPE_BADGE_LINE），满宽 + 按词换行，不单行省略（DiscoverSection.module.css .meta overflow-wrap:anywhere）',
    file: 'pane',
    verify: (s) => {
      const body = block(s.pane, "Text(this.marketEntryMeta(entry))", 'layoutWeight(1)');
      return body.length > 0 &&
        body.includes(".fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)") &&
        body.includes(".fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')") &&
        body.includes('.wordBreak(WordBreak.BREAK_WORD)') &&
        !body.includes('maxLines(1)') && !body.includes('textOverflow');
    },
    from: ".fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)\n                .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')",
    to: ".fontSize(Fs.CAPTION).lineHeight(18)\n                .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')"
  },
  {
    id: 'discover-card-description-omit-empty',
    message: '市场卡片描述为空时整行不渲染，保留 13/18 label-tertiary 单行省略（DiscoverSection.tsx:170 entry.description === undefined ? null）',
    file: 'pane',
    verify: (s) => {
      const body = block(s.pane, "if (desktopLocalizedText(entry, 'description', this.marketLocale()) !== '') {", 'Text(this.marketEntryMeta(entry))');
      return body.length > 0 &&
        body.includes("Text(desktopLocalizedText(entry, 'description', this.marketLocale())).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE)") &&
        body.includes(".fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)") &&
        body.includes(".textOverflow({ overflow: TextOverflow.Ellipsis })");
    },
    from: "if (desktopLocalizedText(entry, 'description', this.marketLocale()) !== '') {\n                Text(desktopLocalizedText(entry, 'description', this.marketLocale()))",
    to: "Text(desktopLocalizedText(entry, 'description', this.marketLocale()))"
  }
];

function readAll() {
  const sources = {};
  for (const [key, file] of Object.entries(FILES)) {
    sources[key] = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  }
  return sources;
}

function failuresFor(sources) {
  const failures = [];
  for (const check of CHECKS) {
    let ok = false;
    try { ok = check.verify(sources) === true; } catch (_) { ok = false; }
    if (!ok) { failures.push(`[${check.id}] ${check.message}`); }
  }
  return failures;
}

for (const [label, file] of Object.entries(FILES)) {
  if (!existsSync(file)) {
    console.error(`缺少前置文件：${label} -> ${file}`);
    process.exit(3);
  }
}

const baseline = readAll();
const problems = failuresFor(baseline);

if (process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    console.error('基线本身不绿，先修源码再跑对照臂：');
    for (const message of problems) { console.error('  ✗ ' + message); }
    process.exit(1);
  }
  let failures = 0;
  for (const check of CHECKS) {
    const mutant = { ...baseline };
    const source = mutant[check.file];
    const changed = source.replace(check.from, check.to);
    if (changed === source) {
      failures += 1;
      console.log(`  ✗ 对照臂变异锚点不存在：${check.id}（${check.file} / ${check.from.split('\n')[0]}）`);
      continue;
    }
    mutant[check.file] = changed;
    const hit = failuresFor(mutant).some((message) => message.startsWith(`[${check.id}]`));
    if (!hit) {
      failures += 1;
      console.log(`  ✗ 对照臂没判红：${check.id}`);
    }
  }
  if (failures > 0) {
    console.log(`# 对照臂 ${CHECKS.length - failures}/${CHECKS.length} 通过`);
    process.exit(1);
  }
  console.log(`插件管理页/维护弹层深水区门禁 self-test 通过（${CHECKS.length} 条断言，${CHECKS.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const message of problems) { console.error('  ✗ ' + message); }
  console.error(`插件管理页/维护弹层深水区门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log(`插件管理页/维护弹层深水区门禁通过：${CHECKS.length} 条断言（维护弹层/详情版本/市场卡片/事实区/来源弹层/页头/设置/字符串）。`);