#!/usr/bin/env node
/**
 * R34-1 门禁：全仓剩余缺省胶囊普通 Button 清理（ButtonType.Normal）。
 *
 * 背景：ArkUI `Button(label, options)` 未显式写 `type` 时缺省 ButtonType.Capsule；
 * R33-1/R33-2 已清设置/弹层/插件面 62 处，本轮扫描全仓 entry / phone / tablet / platform 等
 * 全部 .ets（含重复 UI 文件），对剩余普通矩形/文本按钮补齐 `type: ButtonType.Normal`（选项对象或链式）；
 * 真正的图标钮 / 设计药丸 / 圆形帮助与关闭钮 / 星期药丸 / 0×0 隐藏快捷键载体保留原样并显式豁免。
 *
 * 契约：
 *   LIST      168 个含 Button(...) 的 .ets 文件全部进入受检清单且可读（漏项判红）。
 *   CAPSULE   所有非豁免 Button 必须显式 ButtonType.Normal（选项或链式），不得出现其它 ButtonType；
 *             既有 18 处显式 ButtonType.Circle 圆形图标钮列入白名单保留，非白名单 Circle 判红。
 *   EXEMPT    每条豁免按 文件+锚点(+条数) 精确命中未声明 type 的 Button；
 *             豁免被补 type / 锚点漂移 / 图标形态变成非图标都判红，另对图标/快捷键形态做复核。
 *   STATE     每个改动文件的代表 Button 链（含 type 及周边 buttonStyle/height/borderRadius/focusBox/
 *             enabled/onClick/key）原样保留；全仓 `.enabled(false)` 数量不得变化（不得新增禁死按钮）；
 *             并保留 R33-1 锚点兼容链式写法与星期药丸例外。
 *
 * 只读源码断言 + --self-test 逐条注入旧缺省胶囊（选项/链式）、受检遗漏、豁免误改、业务样式改动判红。
 * 不登记 gates.yml。
 * 用法：node tools/check-all-buttons-normal-r34.mjs [--self-test]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'oh_modules', 'build', '.git', '.hvigor']);

/** 本轮开始扫描时全部含 Button(...) 的 .ets 文件（168，权威覆盖面清单；漏扫/漏传入判红）。 */
export const EXPECTED_FILES = [
  "entry/src/main/ets/common/WebPickerPanel.ets",
  "entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets",
  "entry/src/main/ets/desktop/DesktopAccountOnboarding.ets",
  "entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets",
  "entry/src/main/ets/desktop/DesktopAccountPane.ets",
  "entry/src/main/ets/desktop/DesktopAccountSettings.ets",
  "entry/src/main/ets/desktop/DesktopActionCardPane.ets",
  "entry/src/main/ets/desktop/DesktopAgentPresetPicker.ets",
  "entry/src/main/ets/desktop/DesktopApprovalCard.ets",
  "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
  "entry/src/main/ets/desktop/DesktopAttachments.ets",
  "entry/src/main/ets/desktop/DesktopBrowserPane.ets",
  "entry/src/main/ets/desktop/DesktopChangesPane.ets",
  "entry/src/main/ets/desktop/DesktopChatScrollControls.ets",
  "entry/src/main/ets/desktop/DesktopChatUsage.ets",
  "entry/src/main/ets/desktop/DesktopCloudSyncRestore.ets",
  "entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets",
  "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
  "entry/src/main/ets/desktop/DesktopCompactionRow.ets",
  "entry/src/main/ets/desktop/DesktopConnectorAccountView.ets",
  "entry/src/main/ets/desktop/DesktopContextMessageRow.ets",
  "entry/src/main/ets/desktop/DesktopContextMeter.ets",
  "entry/src/main/ets/desktop/DesktopConversationPane.ets",
  "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
  "entry/src/main/ets/desktop/DesktopCordisControl.ets",
  "entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets",
  "entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets",
  "entry/src/main/ets/desktop/DesktopDeepSeekKeyDialog.ets",
  "entry/src/main/ets/desktop/DesktopDelimitedPreview.ets",
  "entry/src/main/ets/desktop/DesktopDialogButton.ets",
  "entry/src/main/ets/desktop/DesktopDirectoryOpenButton.ets",
  "entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets",
  "entry/src/main/ets/desktop/DesktopExternalDirectory.ets",
  "entry/src/main/ets/desktop/DesktopFeedbackDialog.ets",
  "entry/src/main/ets/desktop/DesktopFileCodePreview.ets",
  "entry/src/main/ets/desktop/DesktopFileSearchSettings.ets",
  "entry/src/main/ets/desktop/DesktopFilesPane.ets",
  "entry/src/main/ets/desktop/DesktopGoalBar.ets",
  "entry/src/main/ets/desktop/DesktopInteractionPane.ets",
  "entry/src/main/ets/desktop/DesktopJobsControl.ets",
  "entry/src/main/ets/desktop/DesktopLanguagePreference.ets",
  "entry/src/main/ets/desktop/DesktopMarkdownImage.ets",
  "entry/src/main/ets/desktop/DesktopMarkdownInlineImageTarget.ets",
  "entry/src/main/ets/desktop/DesktopMarketFactRow.ets",
  "entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets",
  "entry/src/main/ets/desktop/DesktopMarketVersionPicker.ets",
  "entry/src/main/ets/desktop/DesktopModelPicker.ets",
  "entry/src/main/ets/desktop/DesktopNativePluginSurface.ets",
  "entry/src/main/ets/desktop/DesktopPdfPreview.ets",
  "entry/src/main/ets/desktop/DesktopPermissionDefault.ets",
  "entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets",
  "entry/src/main/ets/desktop/DesktopPiAiReorderHandle.ets",
  "entry/src/main/ets/desktop/DesktopPlanModeChip.ets",
  "entry/src/main/ets/desktop/DesktopPlanPreviewPane.ets",
  "entry/src/main/ets/desktop/DesktopPluginAddMenu.ets",
  "entry/src/main/ets/desktop/DesktopPluginBundleComponents.ets",
  "entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets",
  "entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets",
  "entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets",
  "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
  "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
  "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
  "entry/src/main/ets/desktop/DesktopPresetGuide.ets",
  "entry/src/main/ets/desktop/DesktopPresetViewer.ets",
  "entry/src/main/ets/desktop/DesktopProcessPane.ets",
  "entry/src/main/ets/desktop/DesktopQuestionHistoryView.ets",
  "entry/src/main/ets/desktop/DesktopQueueDock.ets",
  "entry/src/main/ets/desktop/DesktopQuotaNotice.ets",
  "entry/src/main/ets/desktop/DesktopReasoningBody.ets",
  "entry/src/main/ets/desktop/DesktopReasoningHeader.ets",
  "entry/src/main/ets/desktop/DesktopRecommendationPreference.ets",
  "entry/src/main/ets/desktop/DesktopRemoteConnection.ets",
  "entry/src/main/ets/desktop/DesktopRenameDialog.ets",
  "entry/src/main/ets/desktop/DesktopReplyActions.ets",
  "entry/src/main/ets/desktop/DesktopRetryPolicy.ets",
  "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
  "entry/src/main/ets/desktop/DesktopScheduleRecommendations.ets",
  "entry/src/main/ets/desktop/DesktopSessionArchive.ets",
  "entry/src/main/ets/desktop/DesktopSessionEnvironmentPanel.ets",
  "entry/src/main/ets/desktop/DesktopSessionLogDialog.ets",
  "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
  "entry/src/main/ets/desktop/DesktopSkillToolRow.ets",
  "entry/src/main/ets/desktop/DesktopSubagentsControl.ets",
  "entry/src/main/ets/desktop/DesktopTerminalChrome.ets",
  "entry/src/main/ets/desktop/DesktopTerminalCleanupOverlay.ets",
  "entry/src/main/ets/desktop/DesktopTerminalPane.ets",
  "entry/src/main/ets/desktop/DesktopThemeSettings.ets",
  "entry/src/main/ets/desktop/DesktopTimelineDock.ets",
  "entry/src/main/ets/desktop/DesktopTimelineHelp.ets",
  "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
  "entry/src/main/ets/desktop/DesktopTimelinePriorityControl.ets",
  "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
  "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
  "entry/src/main/ets/desktop/DesktopTodoDock.ets",
  "entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets",
  "entry/src/main/ets/desktop/DesktopTrajectoryPane.ets",
  "entry/src/main/ets/desktop/DesktopTranscriptDisclosureRow.ets",
  "entry/src/main/ets/desktop/DesktopTranscriptNotices.ets",
  "entry/src/main/ets/desktop/DesktopTranscriptPreferences.ets",
  "entry/src/main/ets/desktop/DesktopTurnOutline.ets",
  "entry/src/main/ets/desktop/DesktopTurnTriggerRow.ets",
  "entry/src/main/ets/desktop/DesktopUserMessageActions.ets",
  "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
  "entry/src/main/ets/desktop/DesktopVoiceSettings.ets",
  "entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets",
  "entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets",
  "entry/src/main/ets/desktop/DesktopWorkbookPreview.ets",
  "entry/src/main/ets/desktop/DesktopWorkflowPane.ets",
  "entry/src/main/ets/desktop/DesktopWorkspaceFolderDialog.ets",
  "entry/src/main/ets/desktop/DesktopWorkspacePicker.ets",
  "entry/src/main/ets/desktop/DesktopWorkspaceRemovalDialog.ets",
  "entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets",
  "entry/src/main/ets/pages/DesktopWorkspace.ets",
  "entry/src/main/ets/pages/IndexContent.ets",
  "entry/src/main/ets/pages/Poc1.ets",
  "entry/src/main/ets/pages/WebApp.ets",
  "entry/src/main/ets/view/AboutPanel.ets",
  "entry/src/main/ets/view/Composer.ets",
  "entry/src/main/ets/view/ConnectPane.ets",
  "entry/src/main/ets/view/CorePane.ets",
  "entry/src/main/ets/view/CredentialSheet.ets",
  "entry/src/main/ets/view/DesktopAddModelProvider.ets",
  "entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets",
  "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
  "entry/src/main/ets/view/DesktopModelProviderRemoval.ets",
  "entry/src/main/ets/view/DesktopModelProviderRowHead.ets",
  "entry/src/main/ets/view/DesktopPiAiAddProfile.ets",
  "entry/src/main/ets/view/DesktopProviderSecret.ets",
  "entry/src/main/ets/view/DiagnosticsPane.ets",
  "entry/src/main/ets/view/FolderPicker.ets",
  "entry/src/main/ets/view/MarkdownRenderer.ets",
  "entry/src/main/ets/view/NativePrimitives.ets",
  "entry/src/main/ets/view/PiAiModelReasoning.ets",
  "entry/src/main/ets/view/PiAiModelSettingsRow.ets",
  "entry/src/main/ets/view/PiAiProviderSheet.ets",
  "entry/src/main/ets/view/SettingRow.ets",
  "entry/src/main/ets/view/SettingsDevice.ets",
  "entry/src/main/ets/view/SettingsGeneral.ets",
  "entry/src/main/ets/view/SettingsModels.ets",
  "entry/src/main/ets/view/SettingsPane.ets",
  "entry/src/main/ets/view/SettingsPluginFields.ets",
  "entry/src/main/ets/view/SettingsPlugins.ets",
  "entry/src/main/ets/view/SettingsPresets.ets",
  "entry/src/main/ets/view/SettingStructSheet.ets",
  "entry/src/main/ets/view/SettingTextSheet.ets",
  "entry/src/main/ets/view/shell/MainHeaderShell.ets",
  "entry/src/main/ets/view/shell/RightbarShell.ets",
  "entry/src/main/ets/view/WorkspacePane.ets",
  "phone/src/main/ets/pages/WebApp.ets",
  "platform/src/main/ets/view/CloudSyncSettings.ets",
  "tablet/src/main/ets/pages/Poc1.ets",
  "tablet/src/main/ets/pages/WebApp.ets",
  "tablet/src/main/ets/view/AboutPanel.ets",
  "tablet/src/main/ets/view/Composer.ets",
  "tablet/src/main/ets/view/ConnectPane.ets",
  "tablet/src/main/ets/view/CorePane.ets",
  "tablet/src/main/ets/view/CredentialSheet.ets",
  "tablet/src/main/ets/view/DiagnosticsPane.ets",
  "tablet/src/main/ets/view/FolderPicker.ets",
  "tablet/src/main/ets/view/NativePrimitives.ets",
  "tablet/src/main/ets/view/PiAiProviderSheet.ets",
  "tablet/src/main/ets/view/SettingsModels.ets",
  "tablet/src/main/ets/view/SettingsPlugins.ets",
  "tablet/src/main/ets/view/SettingStructSheet.ets",
  "tablet/src/main/ets/view/SettingTextSheet.ets",
  "tablet/src/main/ets/view/shell/MainHeaderShell.ets",
  "tablet/src/main/ets/view/shell/RightbarShell.ets",
  "tablet/src/main/ets/view/WorkspacePane.ets"
];

/**
 * 设计豁免（70 处）：不补 ButtonType.Normal。
 * kind: icon | pill | circle | glyph | weekday | shortcut
 * count 默认 1；同文件内两处完全同形的图标钮合并为一条 count=2。
 */
export const EXEMPTIONS = [
  {
    "id": "entry-DesktopAccountNoticeCard-icon-1",
    "file": "entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets",
    "kind": "icon",
    "anchor": ".key('desktopAccountNoticeClose')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopAccountPane-icon-2",
    "file": "entry/src/main/ets/desktop/DesktopAccountPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopAccountDialogClose')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopActionCardPane-icon-3",
    "file": "entry/src/main/ets/desktop/DesktopActionCardPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopActionCardCreationInfo')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopApprovalCard-pill-4",
    "file": "entry/src/main/ets/desktop/DesktopApprovalCard.ets",
    "kind": "pill",
    "anchor": ".key('desktopCuaApprovalRisk')",
    "count": 1,
    "why": "WebUI Tag warning tone 药丸（Row borderRadius(Radius.PILL) + 注释 999 胶囊）"
  },
  {
    "id": "entry-DesktopArtifactsPane-icon-5",
    "file": "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_more_actions'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopAttachments-icon-6",
    "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
    "kind": "icon",
    "anchor": ".key('desktopImageZoomOut')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopAttachments-icon-7",
    "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
    "kind": "icon",
    "anchor": ".key('desktopImageZoomIn')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopBrowserPane-icon-8",
    "file": "entry/src/main/ets/desktop/DesktopBrowserPane.ets",
    "kind": "icon",
    "anchor": ".key(this.nodeKey)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopChangesPane-icon-9",
    "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopDiffSplit')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopChangesPane-icon-10",
    "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopDiffWrap')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopChangesPane-icon-11",
    "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "kind": "icon",
    "anchor": ".id('desktopReviewOpenFile')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopChangesPane-icon-12",
    "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopCloseChanges')",
    "count": 1,
    "why": "变更面板关闭图标钮（Button(){Image}，28×28）"
  },
  {
    "id": "entry-DesktopCommandPalette-icon-13",
    "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
    "kind": "icon",
    "anchor": ".key('desktopReferenceDrill-' + index)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopConversationPane-icon-14",
    "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
    "kind": "icon",
    "anchor": ".accessibilityText(this.conversationCopy.close)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-15",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFileSearchSettingsToggle')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-16",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFileSearchHidden')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-17",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFileSearchClear')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-18",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFileSearchEmptyHint')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-glyph-19",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "glyph",
    "anchor": ".accessibilityText($r('app.string.a11y_back_to_files'))",
    "count": 1,
    "why": "“‹”返回图标钮（32 宽纯字形图标，无文字标签）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-20",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFilePreviewWrap')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-21",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFilePreviewReload')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-22",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFilePreviewNavigatorToggle')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-23",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopFileSearchToggle')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopFilesPane-icon-24",
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.desktop_files_close_panel'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopMarketInstallConfirm-icon-25",
    "file": "entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets",
    "kind": "icon",
    "anchor": ".key('desktopMarketInstallConfirmClose')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopModelPicker-icon-26",
    "file": "entry/src/main/ets/desktop/DesktopModelPicker.ets",
    "kind": "icon",
    "anchor": ".key(this.pickerKey('clear'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopPluginSettings-icon-27",
    "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
    "kind": "icon",
    "anchor": ".key('pluginSettingHelp-' + field)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopPluginsPane-icon-28",
    "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
    "kind": "icon",
    "anchor": ".key(DESKTOP_PLUGIN_MORE_BACK_ID)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopProcessPane-icon-29",
    "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineReceiptTree-' + callId)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopSchedulePane-weekday-30",
    "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
    "kind": "weekday",
    "anchor": ".key('desktopScheduleWeekday-' + day)",
    "count": 1,
    "why": "WebUI WeekdayPill 星期药丸（R33-1 豁免保持）"
  },
  {
    "id": "entry-DesktopSchedulePane-icon-31",
    "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopScheduleTaskMenu-",
    "count": 1,
    "why": "任务行尾省略号图标钮（32×32 纯图标 Button(){Image}）"
  },
  {
    "id": "entry-DesktopSchedulePane-icon-32",
    "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopScheduleCatalogMore')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopShortcutDialog-icon-33",
    "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
    "kind": "icon",
    "anchor": ".key(`desktopShortcutEdit-${row.id}`)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopShortcutDialog-icon-34",
    "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
    "kind": "icon",
    "anchor": ".key('desktopShortcutClose')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopShortcutDialog-icon-35",
    "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
    "kind": "icon",
    "anchor": ".key('desktopShortcutClearSearch')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelinePane-icon-36",
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineFold-' + task.id)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelinePane-icon-37",
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineTreeMenu')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelinePane-icon-38",
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineDetailBack').id(TIMELINE_DETAIL_BACK_ID).width(30).height(30)",
    "count": 1,
    "why": "详情页返回图标钮（30×30 纯图标 Button(){Image}，与 32 高文字返回钮 key 同名靠 30 尺寸锚点区分）"
  },
  {
    "id": "entry-DesktopTimelinePane-icon-39",
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineOpenWeb')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelineRuler-icon-40",
    "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineRulerZoomOut')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelineRuler-icon-41",
    "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineRulerZoomIn')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopTimelineSettings-icon-42",
    "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
    "kind": "icon",
    "anchor": ".key('desktopTimelineRemovePeriod-' + index)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-43",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockClose-' + index + '-' + tab.id)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-44",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockTabMenu-' + index + '-' + tab.id)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-45",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockAdd-' + index)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-46",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key((this.rightDock.panes.length === 2 ? 'desktopDockMerge-' : 'desktopDockSplit-') + index)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-47",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockFullscreen')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-48",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockCollapse')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-49",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockFloatSeat-' + panel.tab.id)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-icon-50",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "icon",
    "anchor": ".key('desktopDockFloatClose-' + panel.tab.id)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopWorkspace-shortcut-51",
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "kind": "shortcut",
    "anchor": "Button().width(0).height(0)",
    "count": 1,
    "why": "0×0 隐藏键盘快捷键载体（不可见，形状无意义）"
  },
  {
    "id": "entry-IndexContent-shortcut-52",
    "file": "entry/src/main/ets/pages/IndexContent.ets",
    "kind": "shortcut",
    "anchor": "desktopShortcutValue(this.desktopShortcutReferenceKey)",
    "count": 1,
    "why": "0×0 隐藏键盘快捷键载体（参考键，不可见）"
  },
  {
    "id": "entry-IndexContent-shortcut-53",
    "file": "entry/src/main/ets/pages/IndexContent.ets",
    "kind": "shortcut",
    "anchor": "desktopShortcutValue(this.desktopShortcutSettingsKey)",
    "count": 1,
    "why": "0×0 隐藏键盘快捷键载体（设置键，不可见）"
  },
  {
    "id": "entry-Composer-icon-54",
    "file": "entry/src/main/ets/view/Composer.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_composer_attach'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-ConnectPane-icon-55",
    "file": "entry/src/main/ets/view/ConnectPane.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-DesktopDeepSeekProvider-circle-56",
    "file": "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
    "kind": "circle",
    "anchor": ".accessibilityText($r('app.string.desktop_deepseek_auth_help'))",
    "count": 1,
    "why": "“?”帮助圆钮 16×16 borderRadius(Radius.PILL)"
  },
  {
    "id": "entry-DiagnosticsPane-icon-57",
    "file": "entry/src/main/ets/view/DiagnosticsPane.ets",
    "kind": "icon",
    "anchor": ".id('desktopDiagnosticsBack')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-MainHeaderShell-icon-58",
    "file": "entry/src/main/ets/view/shell/MainHeaderShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_nav_open'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-MainHeaderShell-icon-59",
    "file": "entry/src/main/ets/view/shell/MainHeaderShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-RightbarShell-icon-60",
    "file": "entry/src/main/ets/view/shell/RightbarShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_close_panel', this.f.panelLabel))",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "tablet-Composer-icon-62",
    "file": "tablet/src/main/ets/view/Composer.ets",
    "kind": "icon",
    "anchor": ".accessibilityText('添加附件')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "tablet-ConnectPane-icon-63",
    "file": "tablet/src/main/ets/view/ConnectPane.ets",
    "kind": "icon",
    "anchor": "Button() { SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18)",
    "count": 1,
    "why": "返回图标钮（Button(){SymbolGlyph} TEXTUAL）"
  },
  {
    "id": "tablet-DiagnosticsPane-icon-64",
    "file": "tablet/src/main/ets/view/DiagnosticsPane.ets",
    "kind": "icon",
    "anchor": "Button() { SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18)",
    "count": 1,
    "why": "返回图标钮（Button(){SymbolGlyph} TEXTUAL）"
  },
  {
    "id": "tablet-MainHeaderShell-icon-65",
    "file": "tablet/src/main/ets/view/shell/MainHeaderShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText('打开导航（工作区与会话列表）')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "tablet-MainHeaderShell-icon-66",
    "file": "tablet/src/main/ets/view/shell/MainHeaderShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText('返回')",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "tablet-RightbarShell-icon-67",
    "file": "tablet/src/main/ets/view/shell/RightbarShell.ets",
    "kind": "icon",
    "anchor": ".accessibilityText(`关闭${this.f.panelLabel}面板`)",
    "count": 1,
    "why": "纯图标钮（Button 无文字标签 + Image/SymbolGlyph 块）"
  },
  {
    "id": "entry-WorkspacePane-icon-back2",
    "file": "entry/src/main/ets/view/WorkspacePane.ets",
    "kind": "icon",
    "anchor": ".accessibilityText($r('app.string.a11y_go_back'))",
    "count": 2,
    "why": "窄屏文件/预览两级返回图标钮 ×2（Button(){Image} TEXTUAL）"
  },
  {
    "id": "tablet-WorkspacePane-icon-back2",
    "file": "tablet/src/main/ets/view/WorkspacePane.ets",
    "kind": "icon",
    "anchor": ".buttonStyle(ButtonStyleMode.TEXTUAL) .onClick(() => { this.onBack(); })",
    "count": 2,
    "why": "窄屏文件/预览两级返回图标钮 ×2（Button(){SymbolGlyph} TEXTUAL）"
  }
];

const LINK_IDS = '.key(LINK_BUTTON_ID).id(LINK_BUTTON_ID)';
const LINK_LABEL_STYLE = '.labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })';
const LINK_FOCUS_A11Y = '.focusBox(desktopFocusBox()).focusOnTouch(false) .accessibilityText(this.labelOf(this.item)) .accessibilityDescription(this.linkValueLabel()) .accessibilitySelected(this.linkPickerOpen)';
const LINK_ENABLED = '.enabled(this.linkWritable()).focusable(true).tabIndex(0)';
const LINK_CLICK = '.onClick((): void => { this.toggleLinkPicker(false); })';
const LINK_KEY = '.onKeyPreIme((event: KeyEvent): boolean => this.linkButtonKey(event))';
const LINK_POPUP = '.bindPopup(this.linkPickerOpen, this.linkPopupOptions())';
const LINK_POPUP_NORMAL = LINK_POPUP + '.type(ButtonType.Normal)';
const LINK_HOVER_NONE = '.hoverEffect(HoverEffect.None)';
const LINK_ACTION_TAIL = `${LINK_CLICK} ${LINK_KEY} ${LINK_POPUP}`;

/** 改动文件代表链保留锁（含 R33-1 兼容锚点保留）。 */
export const STATE_LOCKS = [
  {
    "file": "entry/src/main/ets/desktop/DesktopAccountOnboarding.ets",
    "label": "R34-1 形状类型小改保留 #1",
    "snippet": "Button($r('app.string.desktop_account_onboarding_skip'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopAccountOnboardingSkip').height(40).borderRadius(Radius.S).fontSize(Fs.TITLE_S) .focusBox(desk"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets",
    "label": "R34-1 形状类型小改保留 #2",
    "snippet": "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopAccountOnboardingRetry').enabled(!this.view.busy).focusBox(desktopFocusBox()).focusOnTouch(f"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopAccountPane.ets",
    "label": "R34-1 形状类型小改保留 #3",
    "snippet": "Button($r('app.string.desktop_account_open_browser'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopAccountOpenBrowser').fontSize(Fs.SECONDARY).height(32).enabled(!this.busy) .focusOnTouch(false)."
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopAccountSettings.ets",
    "label": "R34-1 形状类型小改保留 #4",
    "snippet": "Button($r('app.string.desktop_account_settings_balance_unavailable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(key + 'Unavailable').fontSize(Fs.COMPACT).height(32).borderRadius(Radius.S).enabled(this"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopActionCardPane.ets",
    "label": "R34-1 形状类型小改保留 #5",
    "snippet": "Button(this.foldLabel(prefilled), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .height(28).fontSize(Fs.CAPTION).margin({ top: 8 }).focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => { if (pre"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopArtifactsPane.ets",
    "label": "R34-1 形状类型小改保留 #6",
    "snippet": "Button(this.expandedFiles ? $r('app.string.desktop_artifacts_collapse') : $r('app.string.desktop_artifacts_all_files', this.artifacts?.files.length ?? 0), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) // WebUI"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
    "label": "R34-1 形状类型小改保留 #7",
    "snippet": "Button(`${Math.round(this.zoom * 100)}%`, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).height(34) .key('desktopImageZoomReset').accessibilityText($r('app.string.desktop_image_zoom_reset')) .focusOnTouch(false"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopChangesPane.ets",
    "label": "R34-1 形状类型小改保留 #8",
    "snippet": "Button(this.diffCopy().retry, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .id('desktopReviewDiffRetry').focusBox(desktopFocusBox()).focusOnTouch(false) .onClick((): void => { this.retry(); }).hoverEffect(Hov"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCommandPalette.ets",
    "label": "R34-1 形状类型小改保留 #9",
    "snippet": "Button(crumb.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.MICRO).height(20) .padding({ left: 5, right: 5, top: 2, bottom: 2 }).borderRadius(Radius.S) .backgroundColor(this.crumbHovered === index && index < this.crumbs.length - 1 ? $r('app.color.desktop_surface_hover') : Color.Transparent) .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(index < this.crumbs.length - 1) .hoverEffect(HoverEffect.None)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopConversationPane.ets",
    "label": "R34-1 形状类型小改保留 #10",
    "snippet": "Button('', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopSessionPanelSectionGrip-' + id).id('desktopSessionPanelSectionGrip-' + id) .width(24).height(24).padding(0).borderRadius(Radius.XS).focusBo"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
    "label": "R34-1 形状类型小改保留 #11",
    "snippet": "Button($r('app.string.desktop_cordis_card_wrap'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .height(28).fontSize(Fs.MICRO).accessibilitySelected(this.wrap) .focusBox(desktopFocusBox()).focusOnTouch(false) "
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets",
    "label": "R34-1 形状类型小改保留 #12",
    "snippet": "Button($r('app.string.desktop_cot_translation_reset'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopCotTranslationReset-' + field).enabled(this.canEdit()) .focusBox(desktopFocusBox()).focusOnTouc"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopExternalDirectory.ets",
    "label": "R34-1 形状类型小改保留 #13",
    "snippet": "boolean => this.externalDirectoryTabKey(event)) .onClick((): void => { this.stop(); this.close(this.boundVisit); }) .type(ButtonType.Normal).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY) .hoverEffect(HoverEffect.None)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopFilesPane.ets",
    "label": "R34-1 形状类型小改保留 #14",
    "snippet": "Button($r('app.string.desktop_file_results_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopFileSearchRetry').height(28).focusBox(desktopFocusBox()).focusOnTouch(false) .onClick((): void => "
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopInteractionPane.ets",
    "label": "R34-1 形状类型小改保留 #15",
    "snippet": "Button($r('app.string.desktop_plan_review_preview'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPlanReviewPreview').focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => { const r"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopMarkdownImage.ets",
    "label": "R34-1 形状类型小改保留 #16",
    "snippet": "Button($r('app.string.desktop_markdown_image_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(this.nodeKey + '-close').onClick(this.onClose).hoverEffect(HoverEffect.Auto) .focusBox(desktopFocusBox()"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopModelPicker.ets",
    "label": "R34-1 形状类型小改保留 #17",
    "snippet": "Button($r('app.string.desktop_chat_model_reload'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .height(16).padding(0).enabled(!this.loading && !this.saving).focusOnTouch(false).focusBox(desktopFocusBox()) .onClick((): "
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPdfPreview.ets",
    "label": "R34-1 形状类型小改保留 #18",
    "snippet": "Button($r('app.string.desktop_pdf_open_system'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPdfOpenSystem').focusOnTouch(false).focusBox(desktopFocusBox()) .onClick((): void => this.onOpenSyste"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets",
    "label": "R34-1 形状类型小改保留 #19",
    "snippet": "Button(this.allVisibleSelected() ? $r('app.string.desktop_model_discover_deselect_all') : $r('app.string.desktop_model_discover_select_all'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopModelDis"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPlanPreviewPane.ets",
    "label": "R34-1 形状类型小改保留 #20",
    "snippet": "Button($r('app.string.desktop_plan_preview_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPlanPreviewRetry').id('desktopPlanPreviewRetry') .focusBox(desktopFocusBox()).focusOnTouch(false) "
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets",
    "label": "R34-1 形状类型小改保留 #21",
    "snippet": "Button($r('app.string.desktop_plugin_install_guide_fill'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPluginInstallGuideFill').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets",
    "label": "R34-1 形状类型小改保留 #22",
    "snippet": "Button($r('app.string.desktop_plugin_manager_slot_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) // R21-2：TEXTUAL 不再继承 Harmony 系统品牌蓝；失败卡是原生专有面，与同仓链接/动作统一取 // WebUI state-business-primary（design-platfor"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets",
    "label": "R34-1 形状类型小改保留 #23",
    "snippet": "Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 }) .border({ width: 0"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
    "label": "R34-1 形状类型小改保留 #24",
    "snippet": "Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key(key) .height(32).padding({ left: 14, right: 14, top: 5,"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginsPane.ets",
    "label": "R34-1 形状类型小改保留 #25",
    "snippet": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Stack() { Image($r('app.media.dsh_browser_globe_outline')).width(16).height(16).supportSvg2(true) .colorFilter(this.webActionHovered && !this.busy ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary')) .draggable(false).accessibilityLevel('no') }.width(PLUGIN_HEADER_ICON_BUTTON).height(PLUGIN_HEADER_ICON_BUTTON).alignContent(Alignment.Center) } .key(DESKTOP_PLUGIN_WEB_ACTION_ID).id(DESKTOP_PLUGIN_WEB_ACTION_ID) .width(PLUGIN_HEADER_ICON_BUTTON).height(PLUGIN_HEADER_ICON_BUTTON).padding(0).borderRadius(Radius.M) .backgroundColor(this.webActionHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent) .focusBox(desktopFocusBox()).focusOnTouch(false) .accessibilityText($r('app.string.desktop_settings_open_web_label')) .enabled(!this.busy) .onHover((isHover: boolean): void => { this.webActionHovered = isHover && !this.busy; this.webActionTip = isHover && !this.busy; }) .onFocus((): void => { this.webActionTip = true; }) .onBlur((): void => { this.webActionTip = false; }) .bindPopup(this.webActionTip && !this.busy, { builder: (): void => { this.WebActionTip() }, placement: Placement.Bottom, enableArrow: true, focusable: false, mask: false, autoCancel: true, radius: Radius.S, popupColor: $r('app.color.desktop_surface_layer2'), systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial, onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.webActionTip = false; } } }) .onClick((): void => { this.onWeb(this.webPluginLocation()); }).hoverEffect(HoverEffect.None)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopProcessPane.ets",
    "label": "R34-1 形状类型小改保留 #26",
    "snippet": "Button(file.moveTo === undefined ? file.path : file.path + ' → ' + file.moveTo, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key(key + '-Open').height(26).layoutWeight(1).fontSize(Fs.CAPTION).padding(0) .foc"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopReasoningBody.ets",
    "label": "R34-1 形状类型小改保留 #27",
    "snippet": "Button(this.original || this.view?.failed ? $r('app.string.desktop_reasoning_show_translation') : $r('app.string.desktop_reasoning_show_original'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopRe"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopRemoteConnection.ets",
    "label": "R34-1 形状类型小改保留 #28",
    "snippet": "Button(label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key(id) .fontSize(Fs.CAPTION).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S) .backgroundColor(this.hoveredOutlineId === id && enab"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopRetryPolicy.ets",
    "label": "R34-1 形状类型小改保留 #29",
    "snippet": "Button($r('app.string.desktop_model_retry_add_code'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopRetryPolicyCodeAdd').enabled(this.canEdit() && this.customCode.trim().length > 0) .focusBox(desk"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopSessionArchive.ets",
    "label": "R34-1 归档取消钮共享按钮保留（真实标签/禁用守卫/回调）",
    "snippet": "DesktopDialogButton({ label: $r('app.string.desktop_common_cancel'), variant: DesktopDialogButtonVariant.OUTLINE, isDisabled: this.busy, buttonKey: 'desktopArchiveCancel', activate: this.onClose })"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopSessionArchive.ets",
    "label": "R34-1 归档确认钮共享按钮保留（真实标签/危险文字/禁用守卫/回调）",
    "snippet": "DesktopDialogButton({ label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.OUTLINE, dangerText: true, isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm', activate: this.onConfirm })"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopShortcutDialog.ets",
    "label": "R34-1 形状类型小改保留 #31",
    "snippet": "Button(this.text('reset'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.CAPTION) .fontColor($r('app.color.desktop_surface_label_tertiary')) .enabled(!this.busy && !this.needsReview && this.readable && row.modified)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "label": "R34-1 形状类型小改保留 #32",
    "snippet": "Button($r('app.string.desktop_timeline_discussion_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopTimelineDiscussionCancel').height(30).enabled(!this.discussionDraft.busy) .focusOnTouch(fa"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelineRuler.ets",
    "label": "R34-1 形状类型小改保留 #33",
    "snippet": "Button(this.unread ? $r('app.string.desktop_timeline_now_new') : $r('app.string.desktop_timeline_now'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.CAPTION).height(30).key('desktopTimelineRulerRe"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelineSettings.ets",
    "label": "R34-1 形状类型小改保留 #34",
    "snippet": "Button($r('app.string.desktop_timeline_level', index + 1), { type: ButtonType.Normal, buttonStyle: this.level === row.id ? ButtonStyleMode.NORMAL : ButtonStyleMode.TEXTUAL }) .key('desktopTimelineSelectLevel-' + index).accessibili"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets",
    "label": "R34-1 形状类型小改保留 #35",
    "snippet": "Button(request.purpose === 'compaction' ? $r('app.string.desktop_trace_compaction') : $r('app.string.desktop_trace_assistant'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopTraceRequestAssistant'"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTrajectoryPane.ets",
    "label": "R34-1 形状类型小改保留 #36",
    "snippet": "Button($r('app.string.desktop_trace_turns'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopTraceToggleTurns').height(30).fontSize(Fs.CAPTION) .accessibilitySelected(this.turnsCollapsed()).focusBox"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
    "label": "R34-1 形状类型小改保留 #37",
    "snippet": "Button($r('app.string.desktop_voice_insert'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .height(30).padding({ left: 4, right: 4 }).borderRadius(7).fontSize(Fs.CAPTION) .focusBox(desktopFocusBox()).focusOnT"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceSettings.ets",
    "label": "R34-1 形状类型小改保留 #38",
    "snippet": "Button($r('app.string.desktop_voice_catalog_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopVoiceCatalogRetry').focusBox(desktopFocusBox()).focusOnTouch(false) .onClick((): void => { this.c"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets",
    "label": "R34-1 形状类型小改保留 #39",
    "snippet": "Button($r('app.string.desktop_voice_preview_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopVoicePreviewRetry').focusBox(desktopFocusBox()).focusOnTouch(false) .onClick((): void => { this.p"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets",
    "label": "R34-1 形状类型小改保留 #40",
    "snippet": "Button(this.phase() === 'unprepared' ? $r('app.string.desktop_voice_prepare') : $r('app.string.desktop_voice_prepare_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key('desktopVoicePrepare-' + (this.pr"
  },
  {
    "file": "entry/src/main/ets/pages/DesktopWorkspace.ets",
    "label": "R34-1 形状类型小改保留 #41",
    "snippet": "Button(this.menuLabels().archiveUndo, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopArchiveUndo') .height(30).padding({ left: 5, right: 5 }).enabled(!this.workspaceBusy) .focusBox(desktopFocusBox()"
  },
  {
    "file": "entry/src/main/ets/pages/Poc1.ets",
    "label": "R34-1 形状类型小改保留 #42",
    "snippet": "认证并跑通') .enabled(!this.busy) .onClick(() => { this.runAuth(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/pages/WebApp.ets",
    "label": "R34-1 形状类型小改保留 #43",
    "snippet": ".focusable(true) .onFocus(() => { this.workspaceBrowserFocusKey = 'workspaceBrowserUp'; }) .onClick(() => { this.workspaceBrowserUp(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/view/DesktopDeepSeekProvider.ets",
    "label": "R34-1 形状类型小改保留 #44",
    "snippet": "Button(this.keyClearPending ? $r('app.string.desktop_deepseek_key_keep') : $r('app.string.desktop_deepseek_key_clear'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopDeepSeekProviderKeyClear').ena"
  },
  {
    "file": "entry/src/main/ets/view/DesktopModelProviderRemoval.ets",
    "label": "R34-1 形状类型小改保留 #45",
    "snippet": "Button($r('app.string.desktop_model_provider_removal_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key('desktopModelProviderRemovalCancel').defaultFocus(true).height(36).borderRadius(Radius.M) .backg"
  },
  {
    "file": "entry/src/main/ets/view/DesktopPiAiAddProfile.ets",
    "label": "R34-1 形状类型小改保留 #46",
    "snippet": "{ buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPiAiProviderCancel').focusBox(desktopFocusBox()).focusOnTouch(false) .onClick(this.onCancel).type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/view/DiagnosticsPane.ets",
    "label": "R34-1 形状类型小改保留 #47",
    "snippet": ".string.diagnostics_rerun')) .buttonStyle(ButtonStyleMode.NORMAL) .fontSize(Fs.CAPTION) .enabled(!this.running) .onClick(() => { this.onRerun(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/view/SettingRow.ets",
    "label": "R34-1 形状类型小改保留 #48",
    "snippet": "Button(this.linkValueLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) " + LINK_IDS + " .height(36).padding({ left: 14, right: 38 }).borderRadius(Radius.M) .backgroundColor(this.selectorFill()).stateEffect(false) .onHover((hovered: boolean): void => { this.selectorHover(hovered); }) .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary')) " + LINK_LABEL_STYLE + " " + LINK_FOCUS_A11Y + " " + LINK_ENABLED + " " + LINK_ACTION_TAIL + LINK_HOVER_NONE
  },
  {
    "file": "phone/src/main/ets/pages/WebApp.ets",
    "label": "R34-1 形状类型小改保留 #49",
    "snippet": ".MIN_FONT_SIZE_FIRST }) .backgroundColor(index === this.workspaceBrowserRootIndex ? SemanticColor.BG : SemanticColor.BG_SECONDARY) .type(ButtonType.Normal)"
  },
  {
    "file": "platform/src/main/ets/view/CloudSyncSettings.ets",
    "label": "R34-1 形状类型小改保留 #50",
    "snippet": ".id('cloudSyncLogin') .focusable(true) .onFocus((): void => { this.onFocusLogin(); }) .enabled(!this.busy) .onClick((): void => { this.onLogin(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/pages/Poc1.ets",
    "label": "R34-1 形状类型小改保留 #51",
    "snippet": "认证并跑通') .enabled(!this.busy) .onClick(() => { this.runAuth(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/pages/WebApp.ets",
    "label": "R34-1 形状类型小改保留 #52",
    "snippet": ".focusable(true) .onFocus(() => { this.workspaceBrowserFocusKey = 'workspaceBrowserUp'; }) .onClick(() => { this.workspaceBrowserUp(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/ConnectPane.ets",
    "label": "R34-1 形状类型小改保留 #53",
    "snippet": ".busy ? '正在连接…' : '连接并授权') .width('100%') .enabled(!this.busy && this.address.trim().length > 0) .onClick(() => { this.onSubmit(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/CorePane.ets",
    "label": "R34-1 形状类型小改保留 #54",
    "snippet": ".backgroundColor($r('sys.color.background_secondary')) .fontColor($r('sys.color.font_secondary')) .onClick(() => { this.onResetPluginRows(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/CredentialSheet.ets",
    "label": "R34-1 形状类型小改保留 #55",
    "snippet": ".color.background_secondary')) .fontColor($r('sys.color.font_primary')) .enabled(!this.busy) .onClick(() => { this.onClose(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/DiagnosticsPane.ets",
    "label": "R34-1 形状类型小改保留 #56",
    "snippet": ".running ? '诊断中…' : '重新诊断') .buttonStyle(ButtonStyleMode.NORMAL) .fontSize(Fs.CAPTION) .enabled(!this.running) .onClick(() => { this.onRerun(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/FolderPicker.ets",
    "label": "R34-1 形状类型小改保留 #57",
    "snippet": ".layoutWeight(1) .backgroundColor($r('sys.color.background_primary')) .fontColor($r('sys.color.font_primary')) .onClick(() => { this.goUp(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/PiAiProviderSheet.ets",
    "label": "R34-1 形状类型小改保留 #58",
    "snippet": ".layoutWeight(1) .backgroundColor($r('sys.color.background_secondary')) .fontColor($r('sys.color.font_primary')) .onClick(() => { this.onClose(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/SettingStructSheet.ets",
    "label": "R34-1 形状类型小改保留 #59",
    "snippet": ".backgroundColor($r('sys.color.background_secondary')) .fontColor($r('sys.color.font_primary')) .onClick(() => { this.onRestore(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/SettingTextSheet.ets",
    "label": "R34-1 形状类型小改保留 #60",
    "snippet": ".layoutWeight(1) .backgroundColor($r('sys.color.background_secondary')) .fontColor($r('sys.color.font_primary')) .onClick(() => { this.onClose(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/SettingsModels.ets",
    "label": "R34-1 形状类型小改保留 #61",
    "snippet": ".width('100%') .backgroundColor($r('sys.color.background_secondary')) .fontColor($r('sys.color.brand')) .onClick(() => { this.onAddProvider(); }) .type(ButtonType.Normal)"
  },
  {
    "file": "tablet/src/main/ets/view/SettingsPlugins.ets",
    "label": "R34-1 形状类型小改保留 #62",
    "snippet": ".installPhase === 'busy' ? '安装中…' : '安装') .enabled(this.installPhase !== 'busy') .onClick(() => this.startInstall()) .type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets",
    "label": "CUA 权限重试钮 options 变体保留",
    "snippet": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) { Text($r('app.string.desktop_cua_perm_retry')).fontSize(Fs.COMPACT) }.height(28).backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelinePriorityControl.ets",
    "label": "时间线优先级钮 options 变体保留",
    "snippet": "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Row({ space: 4 }) { Image($r('app.media.dsh_queue_queue_outline')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopSchedulePane.ets",
    "label": "R33-1 星期药丸保持缺省（不补 type）",
    "snippet": "Button(WEEKDAYS[day - 1], { buttonStyle: this.weekday.includes(day) ? ButtonStyleMode.NORMAL : ButtonStyleMode.TEXTUAL }).key('desktopScheduleWeekday-' + day)"
  },
  {
    "file": "entry/src/main/ets/view/SettingsPane.ets",
    "label": "R33-1 设置兼容模式两钮保持 Normal",
    "snippet": "Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets",
    "label": "R33-1 云同步登出钮保持 Normal + 32 高",
    "snippet": ".key('desktopCloudSignOut').fontSize(Fs.COMPACT).height(32).focusOnTouch(false).focusBox(desktopFocusBox())"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "label": "时间线树标题菜单钮链式 Normal 保留（锚点兼容）",
    "snippet": "Button(tree.title, { buttonStyle: ButtonStyleMode.TEXTUAL }).width('100%').key('desktopTimelineTree') .focusOnTouch(false).focusBox(desktopFocusBox()) .bindMenu(this.treeOptions(), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopPluginSettings.ets",
    "label": "插件设置 provider 选择钮链式 Normal 保留（锚点兼容）",
    "snippet": ".bindPopup(this.providerPickerOpen && this.providerPicker?.field === field, this.providerPickerOptions()).hoverEffect(HoverEffect.None).type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/view/SettingRow.ets",
    "label": "链接打开方式行按钮链式 Normal 保留（锚点兼容）",
    "snippet": "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL }) " + LINK_IDS + " .fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal) .fontColor(this.linkWritable() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary')) " + LINK_LABEL_STYLE + " .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M) .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') }) .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined) .systemMaterial(this.rowMaterial).opacity(1) " + LINK_ENABLED + " " + LINK_FOCUS_A11Y + " " + LINK_ACTION_TAIL + ".type(ButtonType.Normal)" + LINK_HOVER_NONE
  },
  {
    "file": "entry/src/main/ets/view/DesktopPiAiAddProfile.ets",
    "label": "PiAi 取消钮链式 Normal 保留（锚点兼容）",
    "snippet": "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }) .key('desktopPiAiProviderCancel').focusBox(desktopFocusBox()).focusOnTouch(false) .onClick(this.onCancel).type(ButtonType.Normal)"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopCordisCardView.ets",
    "label": "Cordis 来源页签 Client/Host 链式 Normal 保留（锚点兼容）",
    "snippet": "Button('Client', { buttonStyle: ButtonStyleMode.TEXTUAL }).height(28).fontSize(Fs.CAPTION) .key('desktopCordisSourceClient-' + this.card?.id).id('desktopCordisSourceClient-' + this.card?.id) .enabled(!!this.card?.clientCode).accessibilitySelected(this.clientSource) .backgroundColor(this.clientSource ? $r('app.color.workspace_selection') : Color.Transparent) .focusBox(desktopFocusBox()).focusOnTouch(false) .onKeyEvent((event: KeyEvent): boolean => this.sourceTabKey(true, event)) .onClick((): void => { this.clientSource = true; }).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal)"
  }
];

/** 全仓既有 `.enabled(false)` 计数（stripComments 后）；任何文件数量变化判红。 */
export const ENABLED_FALSE_BASELINE = {
  "entry/src/main/ets/desktop/DesktopAccountPane.ets": 1,
  "entry/src/main/ets/desktop/DesktopDirectoryOpenButton.ets": 1,
  "entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets": 1,
  "entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets": 1,
  "entry/src/main/ets/desktop/DesktopTerminalChrome.ets": 3
};

/** 既有显式 ButtonType.Circle 的圆形图标钮白名单（26 处，含关于页的返回与关闭，非缺省胶囊，保留设计）。 */
export const CIRCLE_ALLOWLIST = [
  {
    "file": "phone/src/main/ets/view/AboutPanel.ets",
    "anchor": "SymbolGlyph($r('sys.symbol.chevron_left'))",
    "why": "关于面板 36×36 圆形图标按钮",
    "id": "phone-about-chevron_left"
  },
  {
    "file": "phone/src/main/ets/view/AboutPanel.ets",
    "anchor": "SymbolGlyph($r('sys.symbol.xmark'))",
    "why": "关于面板 36×36 圆形图标按钮",
    "id": "phone-about-xmark"
  },
  {
    "file": "tablet/src/main/ets/view/AboutPanel.ets",
    "anchor": "SymbolGlyph($r('sys.symbol.chevron_left'))",
    "why": "关于面板 36×36 圆形图标按钮",
    "id": "tablet-about-chevron_left"
  },
  {
    "file": "tablet/src/main/ets/view/AboutPanel.ets",
    "anchor": "SymbolGlyph($r('sys.symbol.xmark'))",
    "why": "关于面板 36×36 圆形图标按钮",
    "id": "tablet-about-xmark"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopAttachments.ets",
    "anchor": ".key('desktopImageViewerClose')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopAttachments-circle-1"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopChatScrollControls.ets",
    "anchor": ".key('desktopChatReturnToTail')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopChatScrollControls-circle-2"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopConnectorAccountView.ets",
    "anchor": ".key('desktopConnectorDialogClose')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopConnectorAccountView-circle-3"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopDeepSeekKeyDialog.ets",
    "anchor": ".key('desktopDeepSeekKeyHelp')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=['?']）",
    "id": "entry-DesktopDeepSeekKeyDialog-circle-4"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopGoalBar.ets",
    "anchor": ".key(id)",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopGoalBar-circle-5"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopQueueDock.ets",
    "anchor": ".key(key)",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopQueueDock-circle-6"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopSessionArchive.ets",
    "anchor": ".accessibilityText($r('app.string.a11y_close_session_archive'))",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopSessionArchive-circle-7"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelineDock.ets",
    "anchor": ".key('desktopTimelineDockToggle')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopTimelineDock-circle-8"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelineDock.ets",
    "anchor": ".key('desktopTimelineDockRemove')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopTimelineDock-circle-9"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelineHelp.ets",
    "anchor": ".key(this.buttonKey)",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopTimelineHelp-circle-10"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopTimelinePane.ets",
    "anchor": ".key(previous ? 'desktopTimelineTreePrevious' : 'desktopTimelineTreeNext')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopTimelinePane-circle-11"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
    "anchor": ".key(key)",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopVoiceInput-circle-12"
  },
  {
    "file": "entry/src/main/ets/desktop/DesktopVoiceInput.ets",
    "anchor": ".key('desktopVoiceStart')",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=[{ type: ButtonType.Circle, but]）",
    "id": "entry-DesktopVoiceInput-circle-13"
  },
  {
    "file": "entry/src/main/ets/view/PiAiModelReasoning.ets",
    "anchor": ".key('desktopPiAiReasoningHelpButton-' + this.rowIndex)",
    "why": "既有显式 ButtonType.Circle 圆形图标钮（args=['?']）",
    "id": "entry-PiAiModelReasoning-circle-14"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": ".accessibilityText('添加内容或指令')",
    "why": "手机壳首页 40×40 圆形添加内容/指令图标钮（plus，展开时旋转 45°），非缺省胶囊",
    "id": "phone-MobileShell-circle-home-composer"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": ".accessibilityText(this.sessionSearchOpen ? '关闭搜索' : '搜索会话')",
    "why": "手机壳会话列表 44×44 圆形搜索/关闭搜索图标钮（magnifyingglass/xmark），非缺省胶囊",
    "id": "phone-MobileShell-circle-session-search"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": "this.quickSend()",
    "why": "手机壳 44×44 圆形快捷发送图标钮（arrow_up），品牌底，非缺省胶囊",
    "id": "phone-MobileShell-circle-quick-send"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": "this.newSession()",
    "why": "手机壳会话列表 44×44 圆形新建图标钮（plus_circle），品牌底，非缺省胶囊",
    "id": "phone-MobileShell-circle-list-new-session"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": "this.closeDetail()",
    "why": "手机壳会话详情 38×38 圆形返回图标钮（chevron_left），非缺省胶囊",
    "id": "phone-MobileShell-circle-detail-back"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": "this.archiveCurrentSession()",
    "why": "手机壳会话详情 36×36 圆形归档图标钮（archivebox），非缺省胶囊",
    "id": "phone-MobileShell-circle-archive"
  },
  {
    "file": "phone/src/main/ets/mobile/MobileShell.ets",
    "anchor": "this.sendDraft()",
    "why": "手机壳输入区 44×44 圆形发送图标钮（arrow_up），品牌底，非缺省胶囊",
    "id": "phone-MobileShell-circle-send-draft"
  },
  {
    "file": "phone/src/main/ets/pages/WebApp.ets",
    "anchor": ".onClick(() => { this.styleSheetOpen = false; })",
    "why": "手机壳界面风格面板 36×36 圆形关闭图标钮（xmark），非缺省胶囊",
    "id": "phone-WebApp-circle-style-close"
  }
];

/** 去掉行注释与块注释（保留字符串字面量）。 */
export function stripComments(text) {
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
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

export function normalizeWs(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/** 括号配对扫描 Button(...) 调用（跳过注释/字符串与 xxxButton( 前缀），返回位置/选项/链类型/块。 */
export function scanButtons(src) {
  const calls = [];
  const n = src.length;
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
  const skipComment = (j) => {
    if (src[j] === '/' && src[j + 1] === '/') {
      j += 2;
      while (j < n && src[j] !== '\n') j += 1;
      return j;
    }
    if (src[j] === '/' && src[j + 1] === '*') {
      j += 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j += 1;
      return j + 2;
    }
    return -1;
  };
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;
  let i = 0;
  while (i < n) {
    if (src[i] === '\'' || src[i] === '"' || src[i] === '`') { i = skipString(i); continue; }
    const sc = skipComment(i);
    if (sc !== -1) { i = sc; continue; }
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
          const cc = skipComment(k);
          if (cc !== -1) { k = cc; continue; }
          if (src[k] === '\'' || src[k] === '"' || src[k] === '`') { k = skipString(k); continue; }
          if (src[k] === '(') depth += 1;
          else if (src[k] === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          k += 1;
        }
        const inner = src.slice(open + 1, k);
        const args = [];
        let d = 0;
        let start = 0;
        let p = 0;
        while (p < inner.length) {
          const ch = inner[p];
          if (ch === '\'' || ch === '"' || ch === '`') {
            const q = ch;
            p += 1;
            while (p < inner.length) {
              if (inner[p] === '\\') { p += 2; continue; }
              if (inner[p] === q) { p += 1; break; }
              p += 1;
            }
            continue;
          }
          if (ch === '/' && inner[p + 1] === '/') {
            while (p < inner.length && inner[p] !== '\n') p += 1;
            continue;
          }
          if (ch === '/' && inner[p + 1] === '*') {
            p += 2;
            while (p < inner.length && !(inner[p] === '*' && inner[p + 1] === '/')) p += 1;
            p += 2;
            continue;
          }
          if (ch === '(' || ch === '[' || ch === '{') d += 1;
          else if (ch === ')' || ch === ']' || ch === '}') d -= 1;
          else if (ch === ',' && d === 0) {
            args.push(inner.slice(start, p));
            start = p + 1;
          }
          p += 1;
        }
        args.push(inner.slice(start));
        if (args.length === 1 && args[0].trim() === '') args.length = 0;

        let after = k + 1;
        let q = after;
        while (q < n && /\s/.test(src[q])) q += 1;
        let block = '';
        if (src[q] === '{') {
          let bd = 0;
          let m = q;
          while (m < n) {
            const cc = skipComment(m);
            if (cc !== -1) { m = cc; continue; }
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
        while (cursor < n) {
          let c2 = cursor;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] !== '.') break;
          c2 += 1;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] === '(') {
            let pd = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '(') pd += 1;
              else if (src[m2] === ')') {
                pd -= 1;
                if (pd === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
          } else if (src[c2] === '{') {
            let bd2 = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '{') bd2 += 1;
              else if (src[m2] === '}') {
                bd2 -= 1;
                if (bd2 === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
            chainEnd = cursor;
            break;
          } else break;
          chainEnd = cursor;
        }
        const chain = src.slice(after, chainEnd);

        let options = null;
        if (args.length >= 2) options = args[1];
        else if (args.length === 1 && args[0].trim().startsWith('{')) options = args[0];
        const typeValues = [];
        if (options !== null) {
          let s = options.trim();
          if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
          const props = [];
          let dd = 0;
          let ps = 0;
          let r = 0;
          while (r < s.length) {
            const ch = s[r];
            if (ch === '\'' || ch === '"' || ch === '`') {
              const qq = ch;
              r += 1;
              while (r < s.length) {
                if (s[r] === '\\') { r += 2; continue; }
                if (s[r] === qq) { r += 1; break; }
                r += 1;
              }
              continue;
            }
            if (ch === '(' || ch === '[' || ch === '{') dd += 1;
            else if (ch === ')' || ch === ']' || ch === '}') dd -= 1;
            else if (ch === ',' && dd === 0) {
              props.push(s.slice(ps, r));
              ps = r + 1;
            }
            r += 1;
          }
          props.push(s.slice(ps));
          for (const prop of props) {
            const m3 = prop.trim().match(/^(?:type|'type'|"type")\s*:\s*([\s\S]+)$/);
            if (m3) typeValues.push(m3[1].trim());
          }
        }
        const attrRe = /\.type\(\s*(ButtonType\.[A-Za-z0-9_]+)\s*\)/g;
        let am = attrRe.exec(chain);
        while (am !== null) { typeValues.push(am[1]); am = attrRe.exec(chain); }
        calls.push({
          pos: i,
          line: lineOf(i),
          args,
          block,
          chain,
          chainEnd,
          hasType: typeValues.length > 0,
          typeValues,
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

function isIconOnly(call) {
  const a0 = (call.args[0] ?? '').trim();
  return (a0 === '' || a0.startsWith('{')) && /Image\(|SymbolGlyph\(/.test(call.block) && !/Text\(/.test(call.block);
}

function isShortcutHost(call) {
  return call.args.length === 0 && call.block.trim() === '' && call.text.includes('.width(0).height(0)');
}

/**
 * 核心判定。
 * @param {Record<string,string>} sources 相对路径 -> 源码
 * @param {string[]} checkedFiles 实际受检文件清单（CLI 为全仓 .ets 自动枚举）
 * @returns {{ fails: string[], stats: object }}
 */
export function evaluate(sources, checkedFiles) {
  const fails = [];
  const checked = new Set(checkedFiles);
  for (const file of EXPECTED_FILES) {
    if (!checked.has(file)) fails.push(`[LIST] 受检文件清单漏项：${file} 未进入扫描清单`);
    else if (typeof sources[file] !== 'string') fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
  }

  const hits = new Map(EXEMPTIONS.map((e) => [e.id, 0]));
  const circleHits = new Map(CIRCLE_ALLOWLIST.map((e) => [e.id, 0]));
  let scanned = 0;
  let totalButtons = 0;
  let normalButtons = 0;
  let circleButtons = 0;
  let untypedButtons = 0;
  for (const file of checkedFiles) {
    const src = sources[file];
    if (typeof src !== 'string') continue;
    const calls = scanButtons(src);
    if (calls.length === 0) continue;
    scanned += 1;
    for (const call of calls) {
      totalButtons += 1;
      const matched = EXEMPTIONS.filter((e) => e.file === file && call.text.includes(e.anchor));
      if (call.hasType) {
        const nonNormal = call.typeValues.filter((v) => v !== 'ButtonType.Normal');
        if (nonNormal.length === 0) {
          if (matched.length > 0) {
            fails.push(`[EXEMPT] ${file}:${call.line} 设计豁免项 ${matched[0].id} 被补 type（${matched[0].why}）`);
          } else {
            normalButtons += 1;
          }
        } else if (nonNormal.every((v) => v === 'ButtonType.Circle')) {
          const cm = CIRCLE_ALLOWLIST.filter((e) => e.file === file && call.text.includes(e.anchor));
          if (cm.length === 1) {
            circleHits.set(cm[0].id, (circleHits.get(cm[0].id) ?? 0) + 1);
            circleButtons += 1;
          } else {
            fails.push(`[CAPSULE] ${file}:${call.line} 显式 ButtonType.Circle 不在既有圆形图标钮白名单（普通按钮应为 ButtonType.Normal）`);
          }
        } else {
          fails.push(`[CAPSULE] ${file}:${call.line} 显式 type=${nonNormal.join(',')}，非豁免按钮应为 ButtonType.Normal`);
        }
        continue;
      }
      untypedButtons += 1;
      if (matched.length > 0) {
        const ex = matched[0];
        if (ex.kind === 'icon' && !isIconOnly(call)) {
          fails.push(`[EXEMPT] ${file}:${call.line} 图标豁免 ${ex.id} 形态变化：不再是纯图标 Button（Image/SymbolGlyph 且无 Text）`);
        }
        if (ex.kind === 'shortcut' && !isShortcutHost(call)) {
          fails.push(`[EXEMPT] ${file}:${call.line} 快捷键载体豁免 ${ex.id} 形态变化：不再是 Button() 0×0 空载体`);
        }
        for (const m of matched) hits.set(m.id, (hits.get(m.id) ?? 0) + 1);
        continue;
      }
      const preview = call.text.slice(0, 110);
      fails.push(`[CAPSULE] ${file}:${call.line} 缺省 Capsule（未显式 ButtonType.Normal）：${preview}`);
    }
  }

  for (const ex of EXEMPTIONS) {
    const n = hits.get(ex.id) ?? 0;
    if (n !== ex.count) {
      fails.push(`[EXEMPT] ${ex.file} 豁免 ${ex.id}（${ex.why}）应命中且仅命中 ${ex.count} 处未声明 type 的 Button，实际命中 ${n}`);
    }
  }

  for (const ex of CIRCLE_ALLOWLIST) {
    const n = circleHits.get(ex.id) ?? 0;
    if (n !== 1) {
      fails.push(`[CIRCLE] ${ex.file} 既有显式 Circle 白名单 ${ex.id}（${ex.why}）应命中且仅命中 1 处 typed Circle Button，实际命中 ${n}`);
    }
  }

  for (const lock of STATE_LOCKS) {
    const src = sources[lock.file];
    if (typeof src !== 'string') continue;
    if (!normalizeWs(src).includes(lock.snippet)) {
      fails.push(`[STATE] ${lock.file} 原有样式/业务链改动或丢失：${lock.label}（应保留：${lock.snippet.slice(0, 90)}）`);
    }
  }

  for (const file of checkedFiles) {
    const src = sources[file];
    if (typeof src !== 'string') continue;
    const count = (stripComments(src).match(/\.enabled\(false\)/g) ?? []).length;
    const want = ENABLED_FALSE_BASELINE[file] ?? 0;
    if (count !== want) {
      fails.push(`[STATE] ${file} .enabled(false) 数量变化：期望 ${want}，实际 ${count}（R34-1 约束：不得新增/删除禁死状态）`);
    }
  }

  return { fails, stats: { scannedFiles: scanned, totalButtons, normalButtons, circleButtons, untypedButtons, exemptions: hits.size } };
}

function walkEts(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    let st;
    try { st = statSync(abs); } catch { continue; }
    if (st.isDirectory()) walkEts(abs, out);
    else if (name.endsWith('.ets')) out.push(abs);
  }
  return out;
}

export function load() {
  const sources = {};
  const checkedFiles = [];
  for (const abs of walkEts(ROOT)) {
    const rel = relative(ROOT, abs).replace(/\\/g, '/');
    checkedFiles.push(rel);
    sources[rel] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return { sources, checkedFiles };
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 100)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function replaceOnceWs(text, needle, replacement) {
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
  const m = re.exec(text);
  if (!m) throw new Error(`self-test 锚点未命中：${needle.slice(0, 100)}`);
  return text.slice(0, m.index) + replacement + text.slice(m.index + m[0].length);
}

function withFile(sources, file, mutate) {
  return { ...sources, [file]: mutate(sources[file]) };
}

export function selfTest(base) {
  const arms = [
    {
      name: '旧缺省胶囊（选项对象）：账户引导「重试」去掉 type: ButtonType.Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets', (s) => replaceOnce(s,
          "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })",
          "Button($r('app.string.desktop_account_onboarding_retry'), { buttonStyle: ButtonStyleMode.TEXTUAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊（链式）：市场详情更新钮去掉 .type(ButtonType.Normal)',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets', (s) => replaceOnce(s,
          ".onClick((): void => { if (this.canUpdate) { this.onUpdate(target.version, target.spec); } }).type(ButtonType.Normal)",
          ".onClick((): void => { if (this.canUpdate) { this.onUpdate(target.version, target.spec); } })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '受检遗漏：从扫描清单删掉 DesktopPluginsPane.ets',
      expect: /\[LIST\]/,
      mutate: (d) => {
        const file = 'entry/src/main/ets/desktop/DesktopPluginsPane.ets';
        const sources = { ...d.sources };
        delete sources[file];
        return { sources, checkedFiles: d.checkedFiles.filter((f) => f !== file) };
      },
    },
    {
      name: '受检遗漏：源码映射缺少 platform CloudSyncSettings.ets',
      expect: /\[LIST\]/,
      mutate: (d) => {
        const sources = { ...d.sources };
        delete sources['platform/src/main/ets/view/CloudSyncSettings.ets'];
        return { sources, checkedFiles: d.checkedFiles };
      },
    },
    {
      name: '豁免误改：账户通知关闭图标钮被补 .type(ButtonType.Normal)',
      expect: /\[EXEMPT\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets', (s) => replaceOnce(s,
          ".key('desktopAccountNoticeClose')",
          ".key('desktopAccountNoticeClose').type(ButtonType.Normal)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '豁免误改：账户通知关闭图标钮 key 锚点漂移',
      expect: /\[EXEMPT\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets', (s) => replaceOnce(s,
          ".key('desktopAccountNoticeClose')",
          ".key('desktopAccountNoticeCloseX')")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '豁免误改：星期药丸被补 type: ButtonType.Normal',
      expect: /\[EXEMPT\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', (s) => replaceOnce(s,
          "Button(WEEKDAYS[day - 1], {",
          "Button(WEEKDAYS[day - 1], { type: ButtonType.Normal,")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '豁免误改：图标钮块从 Image 改成 Text（形态漂移）',
      expect: /\[EXEMPT\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets', (s) => replaceOnce(s,
          "Image($r('app.media.dsh_dock_close')).width(10).height(10).accessibilityLevel('no')",
          "Text('x').width(10).height(10)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '显式非 Normal：普通按钮写成 ButtonType.Capsule',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets', (s) => replaceOnce(s,
          "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })",
          "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '新增 Circle 非白名单：普通按钮改成 ButtonType.Circle',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets', (s) => replaceOnce(s,
          "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })",
          "Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: 'allowlist 锚点漂移：MobileShell 首页添加内容圆形钮可读名改动',
      expect: /\[CIRCLE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'phone/src/main/ets/mobile/MobileShell.ets', (s) => replaceOnce(s,
          ".accessibilityText('添加内容或指令')",
          ".accessibilityText('添加内容')")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: 'allowlist 锚点漂移：MobileShell 会话搜索圆形钮可读名改动',
      expect: /\[CIRCLE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'phone/src/main/ets/mobile/MobileShell.ets', (s) => replaceOnce(s,
          "this.sessionSearchOpen ? '关闭搜索' : '搜索会话'",
          "this.sessionSearchOpen ? '关闭' : '搜索'")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: 'allowlist 锚点漂移：WebApp 界面风格关闭圆形钮 onClick 改动',
      expect: /\[CIRCLE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'phone/src/main/ets/pages/WebApp.ets', (s) => replaceOnce(s,
          ".onClick(() => { this.styleSheetOpen = false; })",
          ".onClick(() => { this.styleSheetOpen = true; })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: 'allowlist 圆形钮退化：WebApp 风格关闭钮改成 ButtonType.Capsule',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'phone/src/main/ets/pages/WebApp.ets', (s) => replaceOnce(s,
          "Button({ type: ButtonType.Circle })",
          "Button({ type: ButtonType.Capsule })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '业务样式改动：引导「跳过」高度 40 被改成 36',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets', (s) => replaceOnce(s,
          ".key('desktopAccountOnboardingSkip').height(40)",
          ".key('desktopAccountOnboardingSkip').height(36)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '业务样式改动：设置链接选择器恢复自动按压叠色',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnce(s,
          '.backgroundColor(this.selectorFill()).stateEffect(false)',
          '.backgroundColor(this.selectorFill()).stateEffect(true)')),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '业务样式改动：设置行链接按钮 buttonStyle 被改',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnce(s,
          "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL })",
          "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.NORMAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '状态逻辑改动：新增 .enabled(false)',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/pages/WebApp.ets', (s) => s + '\n.enabled(false)\n'),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '归档共享按钮回退：取消钮退回缺省内联 Button',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopSessionArchive.ets', (s) => replaceOnce(s,
          "DesktopDialogButton({\n          label: $r('app.string.desktop_common_cancel'), variant: DesktopDialogButtonVariant.OUTLINE,\n          isDisabled: this.busy, buttonKey: 'desktopArchiveCancel', activate: this.onClose\n        })",
          "Button($r('app.string.desktop_common_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopArchiveCancel').enabled(!this.busy).onClick(this.onClose)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '归档共享按钮改动：确认钮禁用守卫被去掉',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/desktop/DesktopSessionArchive.ets', (s) => replaceOnce(s,
          "dangerText: true, isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm', activate: this.onConfirm",
          "dangerText: true, isDisabled: false, buttonKey: 'desktopArchiveConfirm', activate: this.onConfirm")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接选择框退化：PreferenceRow 链接选择框去掉 type: ButtonType.Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          "Button(this.linkValueLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
          "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.NORMAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接选择框交互丢失：PreferenceRow 链接选择框去掉 onKeyPreIme 键盘处理',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          `${LINK_CLICK} ${LINK_KEY} ${LINK_POPUP}${LINK_HOVER_NONE}`,
          `${LINK_CLICK} ${LINK_POPUP}${LINK_HOVER_NONE}`)),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接选择框交互丢失：PreferenceRow 链接选择框禁用条件被改成恒 true',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          '.enabled(this.linkWritable()).focusable(true).tabIndex(0)',
          '.enabled(true).focusable(true).tabIndex(0)')),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接按钮新样式回退：非偏好行链接按钮字号 COMPACT 退回 SECONDARY',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL }) " + LINK_IDS + " .fontSize(Fs.COMPACT)",
          "Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL }) " + LINK_IDS + " .fontSize(Fs.SECONDARY)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接按钮交互丢失：非偏好行链接按钮去掉 onKeyPreIme 键盘处理',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          `${LINK_CLICK} ${LINK_KEY} ${LINK_POPUP_NORMAL}${LINK_HOVER_NONE}`,
          `${LINK_CLICK} ${LINK_POPUP_NORMAL}${LINK_HOVER_NONE}`)),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '链接按钮新样式改动：非偏好行链接按钮 hoverEffect 改回 Auto',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, 'entry/src/main/ets/view/SettingRow.ets', (s) => replaceOnceWs(s,
          `${LINK_POPUP_NORMAL}${LINK_HOVER_NONE}`,
          `${LINK_POPUP_NORMAL}.hoverEffect(HoverEffect.Auto)`)),
        checkedFiles: d.checkedFiles,
      }),
    },
  ];

  const baseline = evaluate(base.sources, base.checkedFiles);
  if (baseline.fails.length > 0) {
    console.error('✗ 基线未通过，self-test 中止：');
    for (const f of baseline.fails.slice(0, 20)) console.error('  ' + f);
    return false;
  }
  selfTest.armCount = arms.length;
  let ok = true;
  for (const arm of arms) {
    const { sources, checkedFiles } = arm.mutate(base);
    const { fails } = evaluate(sources, checkedFiles);
    const hit = fails.some((f) => arm.expect.test(f));
    if (!hit) {
      ok = false;
      console.error(`✗ self-test 失败（应判红未判红）：${arm.name}；实际 fails=${JSON.stringify(fails.slice(0, 3))}`);
    } else {
      console.log(`✓ self-test 判红：${arm.name}`);
    }
  }
  return ok;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const base = load();
  if (process.argv.includes('--self-test')) {
    const ok = selfTest(base);
    if (ok) console.log(`✓ check-all-buttons-normal-r34 --self-test 通过（${EXEMPTIONS.length} 条豁免 / ${STATE_LOCKS.length} 条状态锁 / ${selfTest.armCount} 条注入用例）`);
    process.exitCode = ok ? 0 : 1;
  } else {
    const { fails, stats } = evaluate(base.sources, base.checkedFiles);
    if (fails.length > 0) {
      console.error(`✗ check-all-buttons-normal-r34 判红 ${fails.length} 条：`);
      for (const f of fails.slice(0, 80)) console.error('  ' + f);
      process.exitCode = 1;
    } else {
      console.log(`✓ check-all-buttons-normal-r34 通过：${stats.scannedFiles} 个含 Button 文件 / ${stats.totalButtons} 个 Button（Normal ${stats.normalButtons} + 既有 Circle ${stats.circleButtons} + 设计豁免 ${EXEMPTIONS.reduce((a, e) => a + e.count, 0)} = ${stats.normalButtons + stats.circleButtons + EXEMPTIONS.reduce((a, e) => a + e.count, 0)}），${EXEMPTIONS.length} 条豁免（${EXEMPTIONS.reduce((a, e) => a + e.count, 0)} 处）逐条命中，${CIRCLE_ALLOWLIST.length} 处显式 Circle 白名单命中，${STATE_LOCKS.length} 条状态锁保留，.enabled(false) 基线 ${Object.keys(ENABLED_FALSE_BASELINE).length} 文件无变化。`);
    }
  }
}
