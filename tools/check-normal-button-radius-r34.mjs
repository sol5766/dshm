#!/usr/bin/env node
/**
 * R34-3 门禁：R33/R34 新增 ButtonType.Normal 必须显式 borderRadius（防 Normal 默认 0 直角回归）。
 *
 * 背景：ArkUI ButtonType.Normal 缺省圆角为 0；R33-1/R33-2/R34-1 把大量普通按钮改成 Normal 后，
 * 若没有显式 borderRadius，原 Capsule 药丸会直接变成直角矩形。本门禁锁定：
 *   LIST       R33-1/2 + R34-1 的 80 个受检 .ets 文件全部存在且可读。
 *   RADIUS     受检文件内每个 ButtonType.Normal（预存 17 处豁免除外）必须有且仅有一处显式
 *              borderRadius（选项对象 `borderRadius:` 或链式 `.borderRadius(...)` 均识别）；
 *              选项与链式、或链式多次 borderRadius 互相覆盖判红。
 *   EXEMPT     设计豁免 69 条（71 处：图标/药丸/圆形/字形/星期/0×0 快捷键）必须仍不声明 type，
 *              且圆角签名（如 Radius.PILL / Radius.S / 无）不得变化；预存 17 处早于 R33/R34
 *              已是 Normal 且无半径的按钮按文件+锚点豁免，不得被误改或新增半径。
 *   LOCK       R33/R34 新增 Normal 原本已有显式半径的 45 处 + R35-2 补半径的 10 处（原 R34-3
 *              预存豁免转原半径锁，另 8 处 R33-2 单独锁定）不得被覆盖、改写或删除。
 *   R33-2      DesktopNativePluginSurface 的 8 个 R33-2 按钮保持 Normal + 既有半径/高度/焦点链。
 *
 * 只读源码断言 + --self-test 注入旧缺省回归判红。不登记 gates.yml。
 * 用法：node tools/check-normal-button-radius-r34.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = {
  "r33Files": [
    "entry/src/main/ets/desktop/DesktopCloudSyncRestore.ets",
    "entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets",
    "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
    "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
    "entry/src/main/ets/view/AboutPanel.ets",
    "entry/src/main/ets/view/ConnectPane.ets",
    "entry/src/main/ets/view/CorePane.ets",
    "entry/src/main/ets/view/CredentialSheet.ets",
    "entry/src/main/ets/view/FolderPicker.ets",
    "entry/src/main/ets/view/PiAiProviderSheet.ets",
    "entry/src/main/ets/view/SettingStructSheet.ets",
    "entry/src/main/ets/view/SettingTextSheet.ets",
    "entry/src/main/ets/view/SettingsModels.ets",
    "entry/src/main/ets/view/SettingsPane.ets",
    "entry/src/main/ets/view/SettingsPluginFields.ets",
    "entry/src/main/ets/view/SettingsPlugins.ets"
  ],
  "r34Files": [
    "entry/src/main/ets/desktop/DesktopAccountOnboarding.ets",
    "entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets",
    "entry/src/main/ets/desktop/DesktopAccountPane.ets",
    "entry/src/main/ets/desktop/DesktopAccountSettings.ets",
    "entry/src/main/ets/desktop/DesktopActionCardPane.ets",
    "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
    "entry/src/main/ets/desktop/DesktopAttachments.ets",
    "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
    "entry/src/main/ets/desktop/DesktopConversationPane.ets",
    "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
    "entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets",
    "entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets",
    "entry/src/main/ets/desktop/DesktopExternalDirectory.ets",
    "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "entry/src/main/ets/desktop/DesktopInteractionPane.ets",
    "entry/src/main/ets/desktop/DesktopMarkdownImage.ets",
    "entry/src/main/ets/desktop/DesktopModelPicker.ets",
    "entry/src/main/ets/desktop/DesktopPdfPreview.ets",
    "entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets",
    "entry/src/main/ets/desktop/DesktopPlanPreviewPane.ets",
    "entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets",
    "entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets",
    "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
    "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
    "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
    "entry/src/main/ets/desktop/DesktopProcessPane.ets",
    "entry/src/main/ets/desktop/DesktopReasoningBody.ets",
    "entry/src/main/ets/desktop/DesktopRemoteConnection.ets",
    "entry/src/main/ets/desktop/DesktopRetryPolicy.ets",
    "entry/src/main/ets/desktop/DesktopSessionArchive.ets",
    "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
    "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "entry/src/main/ets/desktop/DesktopTimelinePriorityControl.ets",
    "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
    "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
    "entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets",
    "entry/src/main/ets/desktop/DesktopTrajectoryPane.ets",
    "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
    "entry/src/main/ets/desktop/DesktopVoiceSettings.ets",
    "entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets",
    "entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets",
    "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "entry/src/main/ets/pages/Poc1.ets",
    "entry/src/main/ets/pages/WebApp.ets",
    "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
    "entry/src/main/ets/view/DesktopModelProviderRemoval.ets",
    "entry/src/main/ets/view/DesktopPiAiAddProfile.ets",
    "entry/src/main/ets/view/DiagnosticsPane.ets",
    "entry/src/main/ets/view/SettingRow.ets",
    "phone/src/main/ets/pages/WebApp.ets",
    "platform/src/main/ets/view/CloudSyncSettings.ets",
    "tablet/src/main/ets/pages/Poc1.ets",
    "tablet/src/main/ets/pages/WebApp.ets",
    "tablet/src/main/ets/view/ConnectPane.ets",
    "tablet/src/main/ets/view/CorePane.ets",
    "tablet/src/main/ets/view/CredentialSheet.ets",
    "tablet/src/main/ets/view/DiagnosticsPane.ets",
    "tablet/src/main/ets/view/FolderPicker.ets",
    "tablet/src/main/ets/view/PiAiProviderSheet.ets",
    "tablet/src/main/ets/view/SettingStructSheet.ets",
    "tablet/src/main/ets/view/SettingTextSheet.ets",
    "tablet/src/main/ets/view/SettingsModels.ets",
    "tablet/src/main/ets/view/SettingsPlugins.ets"
  ],
  "preexisting": [
    {
      "id": "DesktopSchedulePane:1818",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 1818,
      "anchor": ".key('desktopScheduleDetailToggle')",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopSchedulePane:1827",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 1827,
      "anchor": ".key('desktopScheduleDetailMore')",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopSchedulePane:1835",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 1835,
      "anchor": ".key('desktopScheduleCloseDetail')",
      "count": 1,
      "radius": []
    },
        {
      "id": "DesktopConversationPane:5567",
      "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
      "line": 5567,
      "anchor": ".key(key)",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopConversationPane:5769",
      "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
      "line": 5769,
      "anchor": ".key('desktopConversationViewsMore')",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopCordisCardView:256",
      "file": "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
      "line": 256,
      "anchor": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Image($r('app.media.dsh_sess",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopCordisCardView:292",
      "file": "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
      "line": 292,
      "anchor": ".key('desktopCordisDefinitionToggle-' + this.card?.id)",
      "count": 1,
      "radius": []
    },
        {
      "id": "DesktopPluginSettings:1242",
      "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
      "line": 1242,
      "anchor": ".key('pluginSettingWebSearchGuide')",
      "count": 1,
      "radius": []
    },
        {
      "id": "DesktopTimelineRuler:556",
      "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
      "line": 556,
      "anchor": ".key('desktopTimelineRulerLevel-' + level)",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopTrajectoryInspector:298",
      "file": "entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets",
      "line": 298,
      "anchor": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Image($r('app.media.dsh_sess",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopTrajectoryInspector:507",
      "file": "entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets",
      "line": 507,
      "anchor": ".key('desktopTraceInspectorClose')",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopWorkspace:12530",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 12530,
      "anchor": ".key('desktopSidebarNewSessionGlyph')",
      "count": 1,
      "radius": []
    },
        {
      "id": "DesktopWorkspace:12900",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 12900,
      "anchor": ".key('desktopWorkspaceToggle-' + group.id)",
      "count": 1,
      "radius": []
    },
        {
      "id": "DesktopWorkspace:15625",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 15625,
      "anchor": ".key(key)",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopWorkspace:15669",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 15669,
      "anchor": ".key('desktopDockGuideMore-' + index)",
      "count": 1,
      "radius": []
    },
    {
      "id": "DesktopWorkspace:15907",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 15907,
      "anchor": ".key('desktopWorkspaceLandingPrompt')",
      "count": 1,
      "radius": []
    },
    {
      "id": "SettingRow:669",
      "file": "entry/src/main/ets/view/SettingRow.ets",
      "line": 669,
      "anchor": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Text($r('app",
      "count": 1,
      "radius": []
    }
  ],
  "radiusLocks": [
    {
      "file": "entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets",
      "line": 390,
      "anchor": ".key('desktopCloudSignIn')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.loginBusy ? $r('app.string.desktop_cloud_signing_in') : $r('app.string.desktop"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 2319,
      "anchor": ".key('desktopScheduleTask-' + (getString(row, 'id')",
      "radius": [
        "chain:Radius.L"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 1"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 2393,
      "anchor": ".key('desktopScheduleFilter-' + item)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button(this.statusLabel(item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEX"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopAccountPane.ets",
      "line": 607,
      "anchor": ".key('desktopAccountCopyLoginLink')",
      "radius": [
        "chain:2"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Text(this.copy"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopAccountPane.ets",
      "line": 628,
      "anchor": "Button($r('app.string.desktop_account_co",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button($r('app.string.desktop_account_continue_in_browser'), { type: ButtonType.Normal, bu"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopAccountSettings.ets",
      "line": 274,
      "anchor": ".key(key + 'Unavailable')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_account_settings_balance_unavailable'), { type: ButtonType.N"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopAccountSettings.ets",
      "line": 309,
      "anchor": ".key('desktopAccountSettingsUsage')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button($r('app.string.desktop_account_settings_usage'), { type: ButtonType.Normal, buttonS"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
      "line": 513,
      "anchor": ".key('desktopDeliveredFileDirectory-' + file.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 1"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
      "line": 564,
      "anchor": "Button({ type: ButtonTyp",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 4"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
      "line": 101,
      "anchor": ".key('desktopPaletteChoice-' + index)",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 6"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
      "line": 185,
      "anchor": "Button(crumb.label, { ty",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button(crumb.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fon"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
      "line": 260,
      "anchor": ".key('desktopSlashOption-' + row.id)",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 6"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
      "line": 163,
      "anchor": ".key(this.updateKey)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) { Text($r('app.string.desktop_plugin_main"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
      "line": 172,
      "anchor": ".key(this.installedKey)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Text(this.labe"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
      "line": 181,
      "anchor": "Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 }) .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(this.ins",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonS"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
      "line": 191,
      "anchor": "Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 }) .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(false) .",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonS"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
      "line": 485,
      "anchor": ".key(key)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL }) .key(key).height(28).padding({ lef"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
      "line": 1208,
      "anchor": ".key(this.providerButtonId(field)",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 8 }) { Text(this.providerN"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
      "line": 1294,
      "anchor": ".key('pluginSetting-' + capability + 'Billing')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button(this.billingLabel(this.field(WEB_API_SETTINGS, capability + 'Billing')), { type: Bu"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 747,
      "anchor": ".key(DESKTOP_PLUGIN_WEB_ACTION_ID)",
      "radius": [
        "chain:Radius.L"
      ],
      "text": "Button($r('app.string.desktop_settings_open_web_label'), { type: ButtonType.Normal, button"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 3875,
      "anchor": ".key('desktopPluginStockConfig-' + row.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_plugin_detail_stock_config'), { type: ButtonType.Normal, but"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 3904,
      "anchor": ".key('desktopPluginRemove-' + row.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL, role: ButtonRole.ER"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 5942,
      "anchor": ".key('desktopPluginDiscoverCategory-' + id)",
      "radius": [
        "chain:Radius.PILL"
      ],
      "text": "Button(title, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('des"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "line": 857,
      "anchor": ".key('desktopProcessStep-' + callId)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 6"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "line": 896,
      "anchor": ".key('desktopTimelineReceiptTask-' + callId + '-' + task.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 8"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "line": 986,
      "anchor": ".key('desktopProcessQuestionPanel-' + id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 4"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "line": 1057,
      "anchor": ".key('desktopProcessStep-' + row.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { DesktopProcess"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "line": 1142,
      "anchor": ".key('desktopProcessGroup-' + (this.group?.id ?? '')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { this.GroupHead"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopRemoteConnection.ets",
      "line": 104,
      "anchor": ".key(id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button(label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key(id) .f"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "line": 1569,
      "anchor": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Stac",
      "radius": [
        "chain:0"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Stack({ alignC"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "line": 1842,
      "anchor": ".key('desktopTimelineDiscussionHistoryToggle')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 7"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "line": 2281,
      "anchor": ".key('desktopTimelineTaskHistoryToggle')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 7"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "line": 2444,
      "anchor": ".key('desktopTimelineChildReportsToggle')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 4"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
      "line": 361,
      "anchor": ".key('desktopTimelineDiscard')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button($r('app.string.desktop_timeline_discard'), { type: ButtonType.Normal, buttonStyle: "
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
      "line": 420,
      "anchor": ".key('desktopTimelineLanguage')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.languageLabel(String(this.value('language'))), { type: ButtonType.Normal, butt"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
      "line": 432,
      "anchor": ".key('desktopTimelineDecimals')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(String(this.value('progressDecimals')), { type: ButtonType.Normal, buttonStyle: But"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
      "line": 281,
      "anchor": ".key('desktopVoiceInsert')",
      "radius": [
        "chain:7"
      ],
      "text": "Button($r('app.string.desktop_voice_insert'), { type: ButtonType.Normal, buttonStyle: Butt"
    },
    {
      "file": "entry/src/main/ets/pages/WebApp.ets",
      "line": 10044,
      "anchor": "Button() { Row({ space: ",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button() { Row({ space: Sp.S }) { Image($r('app.media.dsh_file_folder')) .width(16).height"
    },
    {
      "file": "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
      "line": 554,
      "anchor": ".key('desktopDeepSeekProviderEdit')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_deepseek_edit'), { type: ButtonType.Normal, buttonStyle: But"
    },
    {
      "file": "entry/src/main/ets/view/DesktopModelProviderRemoval.ets",
      "line": 283,
      "anchor": ".key('desktopModelProviderRemovalConfirm')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.busy ? $r('app.string.desktop_model_provider_removal_deleting', target.label) "
    },
    {
      "file": "entry/src/main/ets/view/SettingRow.ets",
      "line": 529,
      "anchor": "Button(this.linkValueLabel(), { type: Bu",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.linkValueLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORM"
    },
    {
      "file": "entry/src/main/ets/view/SettingRow.ets",
      "line": 553,
      "anchor": "Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key('desktopPerformanceUsage').i",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMo"
    },
    {
      "file": "entry/src/main/ets/view/SettingRow.ets",
      "line": 697,
      "anchor": "Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key('desktopPerformanceUsage') .",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMo"
    },
    {
      "file": "phone/src/main/ets/pages/WebApp.ets",
      "line": 8464,
      "anchor": "Button() { Row({ space: ",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button() { Row({ space: Sp.S }) { Image($r('app.media.dsh_file_folder')) .width(16).height"
    },
    {
      "file": "tablet/src/main/ets/pages/WebApp.ets",
      "line": 9385,
      "anchor": "Button() { Row({ space: ",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button() { Row({ space: Sp.S }) { SymbolGlyph($r('sys.symbol.folder')) .fontSize(16) .font"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 2112,
      "anchor": ".key('desktopScheduleSessionPicker')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：会话选择器（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 2122,
      "anchor": ".key('desktopScheduleWorkspacePicker')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：工作区选择器（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "line": 2131,
      "anchor": ".key('desktopSchedulePresetPicker')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：预设选择器（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/view/PiAiProviderSheet.ets",
      "line": 331,
      "anchor": ".key('desktopPiAiProviderAdvanced')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "R35-2 补半径：高级设置展开钮（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
      "line": 4972,
      "anchor": ".key('desktopTeamCommand-' + row.id)",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：团队命令行（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopModelPicker.ets",
      "line": 341,
      "anchor": ".key(this.pickerKey('back')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：模型面板返回钮（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 3884,
      "anchor": ".key('desktopPluginCatalogUpdate-' + row.id)",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：插件目录更新钮（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "line": 4028,
      "anchor": ".key('desktopPluginVersionFailureDetails')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：版本失败详情展开钮（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 12625,
      "anchor": ".key('desktopSidebarMoreSchedule')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "R35-2 补半径：侧栏更多-日程（原 R34-3 预存豁免转原半径锁）"
    },
    {
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "line": 15509,
      "anchor": ".key('desktopDockTab-' + index + '-' + tab.id)",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "R35-2 补半径：底部停靠页签 chip（原 R34-3 预存豁免转原半径锁）"
    }
  ],
  "r33_2": [
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7691,
      "anchor": ".key('desktopNativePluginAssistantEmptyClose')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, butt",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7738,
      "anchor": ".key('desktopNativePluginShellRetry')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, bu",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7745,
      "anchor": ".key('desktopNativePluginShellClose')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, butt",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7778,
      "anchor": ".key(this.heroOptionsMode()",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, butt",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7845,
      "anchor": ".key('desktopNativePluginSurfaceRetry')",
      "radius": [
        "chain:Radius.M"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, bu",
      "height": "36"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7893,
      "anchor": ".key('desktopNativePluginSurfaceReload')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_surface_reload'), { type: ButtonType.Normal, b",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7900,
      "anchor": ".key('desktopNativePluginDockTabMenu')",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_dock_tab_menu'), { type: ButtonType.Normal, bu",
      "height": "32"
    },
    {
      "file": "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
      "line": 7907,
      "anchor": ".key(this.backButtonId()",
      "radius": [
        "chain:Radius.S"
      ],
      "text": "Button($r('app.string.desktop_native_plugin_main_close'), { type: ButtonType.Normal, butto",
      "height": "32"
    }
  ],
  "designExemptions": [
    {
      "id": "entry-DesktopAccountNoticeCard-icon-1",
      "file": "entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets",
      "anchor": ".key('desktopAccountNoticeClose')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:DESKTOP_RADIUS_XS"
      ]
    },
    {
      "id": "entry-DesktopAccountPane-icon-2",
      "file": "entry/src/main/ets/desktop/DesktopAccountPane.ets",
      "anchor": ".key('desktopAccountDialogClose')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopActionCardPane-icon-3",
      "file": "entry/src/main/ets/desktop/DesktopActionCardPane.ets",
      "anchor": ".key('desktopActionCardCreationInfo')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopApprovalCard-pill-4",
      "file": "entry/src/main/ets/desktop/DesktopApprovalCard.ets",
      "anchor": ".key('desktopCuaApprovalRisk')",
      "count": 1,
      "kind": "pill",
      "radius": []
    },
    {
      "id": "entry-DesktopArtifactsPane-icon-5",
      "file": "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_more_actions'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopAttachments-icon-6",
      "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
      "anchor": ".key('desktopImageZoomOut')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopAttachments-icon-7",
      "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
      "anchor": ".key('desktopImageZoomIn')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopBrowserPane-icon-8",
      "file": "entry/src/main/ets/desktop/DesktopBrowserPane.ets",
      "anchor": ".key(this.nodeKey)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopChangesPane-icon-9",
      "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
      "anchor": ".key('desktopDiffSplit')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopChangesPane-icon-10",
      "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
      "anchor": ".key('desktopDiffWrap')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopChangesPane-icon-11",
      "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
      "anchor": ".id('desktopReviewOpenFile')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopChangesPane-icon-12",
      "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
      "anchor": ".key('desktopCloseChanges')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopCommandPalette-icon-13",
      "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
      "anchor": ".key('desktopReferenceDrill-' + index)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:DESKTOP_RADIUS_XS"
      ]
    },
    {
      "id": "entry-DesktopConversationPane-icon-14",
      "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
      "anchor": ".accessibilityText(this.conversationCopy.close)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-15",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFileSearchSettingsToggle')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-16",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFileSearchHidden')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-17",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFileSearchClear')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-18",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFileSearchEmptyHint')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-glyph-19",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_back_to_files'))",
      "count": 1,
      "kind": "glyph",
      "radius": []
    },
    {
      "id": "entry-DesktopFilesPane-icon-20",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFilePreviewWrap')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-21",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFilePreviewReload')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-22",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFilePreviewNavigatorToggle')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-23",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".key('desktopFileSearchToggle')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopFilesPane-icon-24",
      "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
      "anchor": ".accessibilityText($r('app.string.desktop_files_close_panel'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopMarketInstallConfirm-icon-25",
      "file": "entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets",
      "anchor": ".key('desktopMarketInstallConfirmClose')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopModelPicker-icon-26",
      "file": "entry/src/main/ets/desktop/DesktopModelPicker.ets",
      "anchor": ".key(this.pickerKey('clear'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopPluginSettings-icon-27",
      "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
      "anchor": ".key('pluginSettingHelp-' + field)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopPluginsPane-icon-28",
      "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
      "anchor": ".key(DESKTOP_PLUGIN_MORE_BACK_ID)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopProcessPane-icon-29",
      "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
      "anchor": ".key('desktopTimelineReceiptTree-' + callId)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopSchedulePane-weekday-30",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "anchor": ".key('desktopScheduleWeekday-' + day)",
      "count": 1,
      "kind": "weekday",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopSchedulePane-icon-31",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "anchor": ".key('desktopScheduleTaskMenu-",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopSchedulePane-icon-32",
      "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
      "anchor": ".key('desktopScheduleCatalogMore')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopShortcutDialog-icon-33",
      "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
      "anchor": ".key(`desktopShortcutEdit-${row.id}`)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.S"
      ]
    },
    {
      "id": "entry-DesktopShortcutDialog-icon-34",
      "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
      "anchor": ".key('desktopShortcutClose')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:DESKTOP_RADIUS_PANEL"
      ]
    },
    {
      "id": "entry-DesktopShortcutDialog-icon-35",
      "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
      "anchor": ".key('desktopShortcutClearSearch')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.M"
      ]
    },
    {
      "id": "entry-DesktopTimelinePane-icon-36",
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "anchor": ".key('desktopTimelineFold-' + task.id)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopTimelinePane-icon-37",
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "anchor": ".key('desktopTimelineTreeMenu')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopTimelinePane-icon-38",
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "anchor": ".key('desktopTimelineDetailBack').id(TIMELINE_DETAIL_BACK_ID).width(30).height(30)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:Radius.M"
      ]
    },
    {
      "id": "entry-DesktopTimelinePane-icon-39",
      "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
      "anchor": ".key('desktopTimelineOpenWeb')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopTimelineRuler-icon-40",
      "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
      "anchor": ".key('desktopTimelineRulerZoomOut')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopTimelineRuler-icon-41",
      "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
      "anchor": ".key('desktopTimelineRulerZoomIn')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopTimelineSettings-icon-42",
      "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
      "anchor": ".key('desktopTimelineRemovePeriod-' + index)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopWorkspace-icon-43",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockClose-' + index + '-' + tab.id)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:8"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-44",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockTabMenu-' + index + '-' + tab.id)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:6"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-45",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockAdd-' + index)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:8"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-46",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key((this.rightDock.panes.length === 2 ? 'desktopDockMerge-' : 'desktopDockSplit-') + index)",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:8"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-47",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockFullscreen')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:8"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-48",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockCollapse')",
      "count": 1,
      "kind": "icon",
      "radius": [
        "chain:8"
      ]
    },
    {
      "id": "entry-DesktopWorkspace-icon-49",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockFloatSeat-' + panel.tab.id)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopWorkspace-icon-50",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": ".key('desktopDockFloatClose-' + panel.tab.id)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopWorkspace-shortcut-51",
      "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
      "anchor": "Button().width(0).height(0)",
      "count": 1,
      "kind": "shortcut",
      "radius": []
    },
    {
      "id": "entry-IndexContent-shortcut-52",
      "file": "entry/src/main/ets/pages/IndexContent.ets",
      "anchor": "desktopShortcutValue(this.desktopShortcutReferenceKey)",
      "count": 1,
      "kind": "shortcut",
      "radius": []
    },
    {
      "id": "entry-IndexContent-shortcut-53",
      "file": "entry/src/main/ets/pages/IndexContent.ets",
      "anchor": "desktopShortcutValue(this.desktopShortcutSettingsKey)",
      "count": 1,
      "kind": "shortcut",
      "radius": []
    },
    {
      "id": "entry-Composer-icon-54",
      "file": "entry/src/main/ets/view/Composer.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_composer_attach'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-ConnectPane-icon-55",
      "file": "entry/src/main/ets/view/ConnectPane.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-DesktopDeepSeekProvider-circle-56",
      "file": "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
      "anchor": ".accessibilityText($r('app.string.desktop_deepseek_auth_help'))",
      "count": 1,
      "kind": "circle",
      "radius": [
        "chain:Radius.PILL"
      ]
    },
    {
      "id": "entry-DiagnosticsPane-icon-57",
      "file": "entry/src/main/ets/view/DiagnosticsPane.ets",
      "anchor": ".id('desktopDiagnosticsBack')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-MainHeaderShell-icon-58",
      "file": "entry/src/main/ets/view/shell/MainHeaderShell.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_nav_open'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-MainHeaderShell-icon-59",
      "file": "entry/src/main/ets/view/shell/MainHeaderShell.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-RightbarShell-icon-60",
      "file": "entry/src/main/ets/view/shell/RightbarShell.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_close_panel', this.f.panelLabel))",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-AboutPanel-circle-61",
      "file": "tablet/src/main/ets/view/AboutPanel.ets",
      "anchor": "Button('×')",
      "count": 1,
      "kind": "circle",
      "radius": [
        "chain:15"
      ]
    },
    {
      "id": "tablet-Composer-icon-62",
      "file": "tablet/src/main/ets/view/Composer.ets",
      "anchor": ".accessibilityText('添加附件')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-ConnectPane-icon-63",
      "file": "tablet/src/main/ets/view/ConnectPane.ets",
      "anchor": "Button() { SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-DiagnosticsPane-icon-64",
      "file": "tablet/src/main/ets/view/DiagnosticsPane.ets",
      "anchor": "Button() { SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-MainHeaderShell-icon-65",
      "file": "tablet/src/main/ets/view/shell/MainHeaderShell.ets",
      "anchor": ".accessibilityText('打开导航（工作区与会话列表）')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-MainHeaderShell-icon-66",
      "file": "tablet/src/main/ets/view/shell/MainHeaderShell.ets",
      "anchor": ".accessibilityText('返回')",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-RightbarShell-icon-67",
      "file": "tablet/src/main/ets/view/shell/RightbarShell.ets",
      "anchor": ".accessibilityText(`关闭${this.f.panelLabel}面板`)",
      "count": 1,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "entry-WorkspacePane-icon-back2",
      "file": "entry/src/main/ets/view/WorkspacePane.ets",
      "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
      "count": 2,
      "kind": "icon",
      "radius": []
    },
    {
      "id": "tablet-WorkspacePane-icon-back2",
      "file": "tablet/src/main/ets/view/WorkspacePane.ets",
      "anchor": ".buttonStyle(ButtonStyleMode.TEXTUAL) .onClick(() => { this.onBack(); })",
      "count": 2,
      "kind": "icon",
      "radius": []
    }
  ]
};

export const R33_FILES = DATA.r33Files;
export const R34_FILES = DATA.r34Files;
export const TASK_FILES = [...R33_FILES, ...R34_FILES];
export const DESIGN_EXEMPTIONS = DATA.designExemptions;
export const PREEXISTING_NORMAL_EXEMPTIONS = DATA.preexisting;
export const EXISTING_RADIUS_LOCKS = DATA.radiusLocks;
export const R33_2_LOCKS = DATA.r33_2;
export const DESIGN_FILES = [...new Set(DESIGN_EXEMPTIONS.map((e) => e.file))];

const SCAN_CACHE = new Map();

/** 保留长度与换行地移除注释，避免链式方法间夹注释导致扫描漏掉 borderRadius。 */
export function neutralizeComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += c;
      i += 1;
      while (i < n) {
        if (text[i] === '\\') { out += text[i] + (text[i + 1] ?? ''); i += 2; continue; }
        out += text[i];
        if (text[i] === q) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        out += text[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function normalizeWs(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function splitTopLevel(text, sep = ',') {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      i += 1;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === q) break;
        i += 1;
      }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

function getTopMethod(call, name) {
  const ms = call.methods.filter((m) => m.name === name);
  return ms.length > 0 ? ms[ms.length - 1].args : null;
}

/** 括号配对扫描 Button(...) 调用（跳过注释/字符串与 xxxButton( 前缀）。 */
export function scanButtons(src) {
  const calls = [];
  const n = src.length;
  const lineStarts = [0];
  for (let i = 0; i < n; i += 1) if (src[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (pos) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const skipString = (j) => {
    const q = src[j];
    j += 1;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === q) return j + 1;
      j += 1;
    }
    return j;
  };
  let i = 0;
  while (i < n) {
    if (src[i] === '\'' || src[i] === '"' || src[i] === '`') { i = skipString(i); continue; }
    if (src.startsWith('Button', i)
      && !/[A-Za-z0-9_$]/.test(src[i - 1] ?? '')
      && !/[A-Za-z0-9_$]/.test(src[i + 6] ?? '')) {
      let j = i + 6;
      while (j < n && /\s/.test(src[j])) j += 1;
      if (src[j] === '(') {
        const open = j;
        let depth = 0;
        let k = j;
        while (k < n) {
          if (src[k] === '\'' || src[k] === '"' || src[k] === '`') { k = skipString(k); continue; }
          if (src[k] === '(') depth += 1;
          else if (src[k] === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          k += 1;
        }
        const inner = src.slice(open + 1, k);
        const args = splitTopLevel(inner).map((s) => s.trim());
        if (args.length === 1 && args[0] === '') args.length = 0;

        let after = k + 1;
        let q = after;
        while (q < n && /\s/.test(src[q])) q += 1;
        let block = '';
        if (src[q] === '{') {
          let bd = 0;
          let m = q;
          while (m < n) {
            if (src[m] === '\'' || src[m] === '"' || src[m] === '`') { m = skipString(m); continue; }
            if (src[m] === '{') bd += 1;
            else if (src[m] === '}') {
              bd -= 1;
              if (bd === 0) break;
            }
            m += 1;
          }
          block = src.slice(q + 1, m);
          after = m + 1;
        }

        let chainEnd = after;
        let cursor = after;
        const methods = [];
        while (cursor < n) {
          let c2 = cursor;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] !== '.') break;
          c2 += 1;
          const nameStart = c2;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          const methodName = src.slice(nameStart, c2);
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] === '(') {
            let pd = 0;
            let m2 = c2;
            while (m2 < n) {
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '(') pd += 1;
              else if (src[m2] === ')') {
                pd -= 1;
                if (pd === 0) break;
              }
              m2 += 1;
            }
            methods.push({ name: methodName, args: src.slice(c2 + 1, m2).trim() });
            cursor = m2 + 1;
          } else if (src[c2] === '{') {
            let bd2 = 0;
            let m2 = c2;
            while (m2 < n) {
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '{') bd2 += 1;
              else if (src[m2] === '}') {
                bd2 -= 1;
                if (bd2 === 0) break;
              }
              m2 += 1;
            }
            methods.push({ name: methodName, args: '' });
            cursor = m2 + 1;
            chainEnd = cursor;
            break;
          } else break;
          chainEnd = cursor;
        }
        const chain = src.slice(after, chainEnd);

        let options = null;
        if (args.length >= 2) options = args[1];
        else if (args.length === 1 && args[0].startsWith('{')) options = args[0];
        const typeValues = [];
        const radiusValues = [];
        if (options !== null) {
          let s = options.trim();
          if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
          for (const prop of splitTopLevel(s)) {
            const p = prop.trim();
            const tm = p.match(/^(?:type|'type'|"type")\s*:\s*([\s\S]+)$/);
            if (tm) typeValues.push(tm[1].trim());
            const rm = p.match(/^(?:borderRadius|'borderRadius'|"borderRadius")\s*:\s*([\s\S]+)$/);
            if (rm) radiusValues.push('opt:' + rm[1].trim());
          }
        }
        for (const m of methods) {
          if (m.name === 'type' && /^ButtonType\.[A-Za-z0-9_]+$/.test(m.args)) typeValues.push(m.args);
          if (m.name === 'borderRadius') radiusValues.push('chain:' + m.args);
        }
        calls.push({
          pos: i,
          line: lineOf(i),
          args,
          block,
          chain,
          chainEnd,
          methods,
          typeValues,
          radiusValues,
          text: normalizeWs(src.slice(i, chainEnd)),
        });
        i = k + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
}

function scanFile(src) {
  const key = src;
  if (SCAN_CACHE.has(key)) return SCAN_CACHE.get(key);
  const calls = scanButtons(neutralizeComments(src.replace(/\r\n/g, '\n')));
  SCAN_CACHE.set(key, calls);
  return calls;
}

function sigKey(vals) {
  return [...vals].sort().join(' | ');
}

/**
 * 核心判定。
 * @param {Record<string,string>} sources 相对路径 -> 源码
 * @returns {{ fails: string[], stats: object }}
 */
export function evaluate(sources) {
  const fails = [];
  const taskCalls = new Map();
  for (const file of TASK_FILES) {
    if (typeof sources[file] !== 'string') {
      fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
      continue;
    }
    taskCalls.set(file, scanFile(sources[file]));
  }

  const preHits = new Map(PREEXISTING_NORMAL_EXEMPTIONS.map((e) => [`${e.file}|${e.anchor}`, 0]));
  let totalButtons = 0;
  let totalNormal = 0;
  let normalWithRadius = 0;
  let untyped = 0;
  let preexistingHits = 0;

  for (const [file, calls] of taskCalls) {
    for (const call of calls) {
      totalButtons += 1;
      const matchedPre = PREEXISTING_NORMAL_EXEMPTIONS.filter((e) => e.file === file && call.text.includes(e.anchor));
      if (call.typeValues.includes('ButtonType.Normal')) {
        totalNormal += 1;
        if (matchedPre.length > 0) {
          if (call.radiusValues.length !== 0) {
            fails.push(`[EXEMPT] ${file}:${call.line} 预存 Normal 豁免被新增/改动圆角（${sigKey(call.radiusValues)}）：${call.text.slice(0, 100)}`);
          } else {
            preexistingHits += 1;
            for (const m of matchedPre) preHits.set(`${m.file}|${m.anchor}`, (preHits.get(`${m.file}|${m.anchor}`) ?? 0) + 1);
          }
          continue;
        }
        if (call.typeValues.some((v) => v !== 'ButtonType.Normal')) {
          fails.push(`[TYPE] ${file}:${call.line} 显式 type 非单一 ButtonType.Normal：${call.typeValues.join(',')}`);
        }
        if (call.radiusValues.length === 0) {
          fails.push(`[RADIUS] ${file}:${call.line} ButtonType.Normal 缺显式 borderRadius（Normal 默认 0 直角）：${call.text.slice(0, 120)}`);
        } else if (call.radiusValues.length > 1) {
          fails.push(`[OVERRIDE] ${file}:${call.line} 多个 borderRadius 互相覆盖（${sigKey(call.radiusValues)}）：${call.text.slice(0, 120)}`);
        } else {
          normalWithRadius += 1;
        }
      } else if (call.typeValues.length === 0) {
        untyped += 1;
      }
    }
  }

  for (const ex of PREEXISTING_NORMAL_EXEMPTIONS) {
    const n = preHits.get(`${ex.file}|${ex.anchor}`) ?? 0;
    if (n !== ex.count) {
      fails.push(`[EXEMPT] 预存 Normal 无半径豁免 ${ex.id} 锚点命中 ${n}，期望 ${ex.count}（${ex.file}：${ex.anchor.slice(0, 70)}）`);
    }
  }

  let designCalls = 0;
  for (const ex of DESIGN_EXEMPTIONS) {
    if (typeof sources[ex.file] !== 'string') {
      fails.push(`[LIST] 设计豁免文件缺失：${ex.file}`);
      continue;
    }
    const calls = scanFile(sources[ex.file]);
    const matched = calls.filter((c) => c.text.includes(ex.anchor));
    const typed = matched.filter((c) => c.typeValues.length > 0);
    const bare = matched.filter((c) => c.typeValues.length === 0);
    designCalls += bare.length;
    if (typed.length > 0) {
      fails.push(`[EXEMPT] ${ex.file} 设计豁免 ${ex.id} 被补 type（${typed.map((c) => c.typeValues.join(',')).join(';')}）：不得给胶囊/图标/Pill 加 Normal`);
    }
    if (bare.length !== ex.count) {
      fails.push(`[EXEMPT] ${ex.file} 设计豁免 ${ex.id} 未声明 type 命中 ${bare.length}，期望 ${ex.count}（${ex.why ?? ex.kind}）`);
    }
    const want = sigKey(ex.radius);
    for (const c of bare) {
      const got = sigKey(c.radiusValues);
      if (got !== want) {
        fails.push(`[EXEMPT] ${ex.file}:${c.line} 设计豁免 ${ex.id} 圆角被改动：期望 ${want || '无'}，实际 ${got || '无'}`);
      }
    }
  }

  let lockedRadius = 0;
  for (const lock of EXISTING_RADIUS_LOCKS) {
    const calls = taskCalls.get(lock.file);
    if (!calls) continue;
    const matched = calls.filter((c) => c.text.includes(lock.anchor));
    if (matched.length !== 1) {
      fails.push(`[LOCK] ${lock.file} 原半径锁锚点命中 ${matched.length}，期望 1：${lock.anchor.slice(0, 80)}`);
      continue;
    }
    const call = matched[0];
    if (!call.typeValues.includes('ButtonType.Normal')) {
      fails.push(`[LOCK] ${lock.file}:${call.line} 既有 Normal 类型回退：${call.typeValues.join(',') || '无'}`);
    }
    const got = sigKey(call.radiusValues);
    const want = sigKey(lock.radius);
    if (got !== want) {
      fails.push(`[LOCK] ${lock.file}:${call.line} 既有显式圆角被覆盖或改写：期望 ${want}，实际 ${got || '无'}`);
    } else if (call.radiusValues.length === 1) {
      lockedRadius += 1;
    }
  }

  let r33_2Ok = 0;
  for (const lock of R33_2_LOCKS) {
    const calls = taskCalls.get(lock.file);
    if (!calls) continue;
    const matched = calls.filter((c) => c.text.includes(lock.anchor));
    if (matched.length !== 1) {
      fails.push(`[R33-2] ${lock.file} R33-2 按钮锚点命中 ${matched.length}，期望 1：${lock.anchor}`);
      continue;
    }
    const call = matched[0];
    const got = sigKey(call.radiusValues);
    const want = sigKey(lock.radius);
    const h = getTopMethod(call, 'height');
    const height = h ?? '';
    const hasFocusBox = call.methods.some((m) => m.name === 'focusBox' && m.args.includes('desktopFocusBox()'));
    const hasFocusOnTouch = call.methods.some((m) => m.name === 'focusOnTouch' && m.args === 'false');
    if (!call.typeValues.includes('ButtonType.Normal')) {
      fails.push(`[R33-2] ${lock.file}:${call.line} R33-2 按钮不是 ButtonType.Normal：${call.typeValues.join(',') || '无'}`);
    }
    if (got !== want) {
      fails.push(`[R33-2] ${lock.file}:${call.line} R33-2 既有半径回退：期望 ${want}，实际 ${got || '无'}`);
    }
    if (height !== lock.height) {
      fails.push(`[R33-2] ${lock.file}:${call.line} R33-2 高度回退：期望 ${lock.height}，实际 ${height || '无'}`);
    }
    if (!hasFocusBox || !hasFocusOnTouch) {
      fails.push(`[R33-2] ${lock.file}:${call.line} R33-2 焦点链回退（缺 focusBox/focusOnTouch）`);
    }
    if (call.typeValues.includes('ButtonType.Normal') && got === want && height === lock.height) r33_2Ok += 1;
  }

  return {
    fails,
    stats: {
      taskFiles: taskCalls.size,
      totalButtons,
      totalNormal,
      normalWithRadius,
      untyped,
      preexistingHits,
      designCalls,
      lockedRadius,
      r33_2Ok,
    },
  };
}

export function load() {
  const sources = {};
  const files = [...new Set([...TASK_FILES, ...DESIGN_FILES])];
  for (const rel of files) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    sources[rel] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return { sources };
}

function replaceOnce(text, needle, replacement, label) {
  const first = text.indexOf(needle);
  if (first < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 100)}`);
  if (text.indexOf(needle, first + 1) >= 0) throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 100)}`);
  return text.slice(0, first) + replacement + text.slice(first + needle.length);
}

/** 逐条注入回归（必须判红）。 */
export function selfTest(base) {
  const baseRes = evaluate(base.sources);
  if (baseRes.fails.length !== 0) {
    throw new Error(`基线不通过，无法自检：\n${baseRes.fails.slice(0, 8).join('\n')}`);
  }
  const CLOUD = 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets';
  const ONBOARD = 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets';
  const SCHEDULE = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';
  const DEEPSEEK = 'entry/src/main/ets/view/DesktopDeepSeekProvider.ets';
  const SURFACE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
  const arms = [
    {
      name: 'R33 新增 Normal 移除半径（旧直角回归）',
      code: '[RADIUS]',
      mutate: (s) => {
        s[CLOUD] = replaceOnce(s[CLOUD],
          '.onClick((): void => { this.openRestore(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)',
          '.onClick((): void => { this.openRestore(); }).hoverEffect(HoverEffect.Auto)', 'R33 去半径');
      },
    },
    {
      name: 'R34 新增 Normal 移除半径（旧直角回归）',
      code: '[RADIUS]',
      mutate: (s) => {
        s[ONBOARD] = replaceOnce(s[ONBOARD],
          '.onClick(this.onRetry).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)',
          '.onClick(this.onRetry).hoverEffect(HoverEffect.Auto)', 'R34 去半径');
      },
    },
    {
      name: '设计豁免被补 ButtonType.Normal（星期药丸）',
      code: '[EXEMPT]',
      mutate: (s) => {
        s[SCHEDULE] = replaceOnce(s[SCHEDULE],
          "Button(WEEKDAYS[day - 1], {\n                  buttonStyle:",
          "Button(WEEKDAYS[day - 1], {\n                  type: ButtonType.Normal,\n                  buttonStyle:", '星期药丸加 Normal');
      },
    },
    {
      name: '设计豁免被改矩形圆角（? 圆钮 PILL→M）',
      code: '[EXEMPT]',
      mutate: (s) => {
        s[DEEPSEEK] = replaceOnce(s[DEEPSEEK],
          '.borderRadius(Radius.PILL)\n          .border({ width: DESKTOP_HAIRLINE_BORDER',
          '.borderRadius(Radius.M)\n          .border({ width: DESKTOP_HAIRLINE_BORDER', '? 圆钮改 M');
      },
    },
    {
      name: '既有显式半径被覆盖（登录 Huawei M→S）',
      code: '[LOCK]',
      mutate: (s) => {
        s[CLOUD] = replaceOnce(s[CLOUD],
          '.borderRadius(Radius.M).opacity(this.loginBusy ? 0.4 : 1)',
          '.borderRadius(Radius.S).opacity(this.loginBusy ? 0.4 : 1)', '登录钮改半径');
      },
    },
    {
      name: '既有显式半径被追加二次覆盖',
      code: '[OVERRIDE]',
      mutate: (s) => {
        s[CLOUD] = replaceOnce(s[CLOUD],
          '.borderRadius(Radius.M).opacity(this.loginBusy ? 0.4 : 1)',
          '.borderRadius(Radius.M).borderRadius(Radius.S).opacity(this.loginBusy ? 0.4 : 1)', '登录钮二次覆盖');
      },
    },
    {
      name: 'R33-2 插件面重试钮半径回退（去半径）',
      code: '[R33-2]',
      mutate: (s) => {
        s[SURFACE] = replaceOnce(s[SURFACE],
          '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)',
          '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 })', 'R33-2 重试钮去半径');
      },
    },
    {
      name: 'R33-2 插件面重试钮半径回退（M→S）',
      code: '[R33-2]',
      mutate: (s) => {
        s[SURFACE] = replaceOnce(s[SURFACE],
          '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)',
          '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.S)', 'R33-2 重试钮改半径');
      },
    },
    {
      name: 'R33-2 插件面重试钮回退缺省胶囊（去 Normal）',
      code: '[R33-2]',
      mutate: (s) => {
        s[SURFACE] = replaceOnce(s[SURFACE],
          "Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n              .key('desktopNativePluginSurfaceRetry')",
          "Button($r('app.string.desktop_native_plugin_surface_retry'), { buttonStyle: ButtonStyleMode.NORMAL })\n              .key('desktopNativePluginSurfaceRetry')", 'R33-2 重试钮去 Normal');
      },
    },
  ];
  let caught = 0;
  for (const arm of arms) {
    const copy = { ...base.sources };
    arm.mutate(copy);
    const res = evaluate(copy);
    const hit = res.fails.some((f) => f.includes(arm.code));
    if (hit) caught += 1;
    else console.error(`未判红：${arm.name}（期望 ${arm.code}，实际 ${res.fails.slice(0, 3).join(' / ') || '无失败'}）`);
  }
  return { caught, total: arms.length };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const base = load();
  if (process.argv.includes('--self-test')) {
    const r = selfTest(base);
    if (r.caught === r.total) {
      console.log(`PASS R34-3 --self-test：${r.caught}/${r.total} 条变异臂判红`);
      process.exit(0);
    }
    console.error(`FAIL R34-3 --self-test：仅 ${r.caught}/${r.total} 条变异臂判红`);
    process.exit(1);
  }
  const res = evaluate(base.sources);
  if (res.fails.length > 0) {
    for (const f of res.fails) console.error('  ' + f);
    console.error(`FAIL R34-3 Normal 按钮显式半径门禁：${res.fails.length} 条失败`);
    process.exit(1);
  }
  const s = res.stats;
  console.log(`PASS R34-3 Normal 按钮显式半径门禁：${s.taskFiles} 受检文件 / ${s.totalNormal} 个 Normal（${s.normalWithRadius} 有显式半径 + ${s.preexistingHits} 预存豁免）/ 设计豁免 ${s.designCalls} 处未改 / 原半径锁 ${s.lockedRadius} 条 / R33-2 ${s.r33_2Ok} 钮保持`);
}