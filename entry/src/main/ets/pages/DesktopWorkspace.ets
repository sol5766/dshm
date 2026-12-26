import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { AbilityConstant, common } from '@kit.AbilityKit';
import { ComponentContent, FrameCallback, LengthMetrics, curves, window } from '@kit.ArkUI';
import { emitter, pasteboard } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import { i18n, resourceManager } from '@kit.LocalizationKit';
import { image } from '@kit.ImageKit';
import { desktopAttachmentUri, desktopDroppedFiles, packDesktopClipboardPicture } from '../desktop/DesktopAttachmentIntake';
import type { DesktopDroppedFiles } from '../desktop/DesktopAttachmentIntake';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopFlatSessionsSource } from '../desktop/DesktopFlatSessionsSource';
import type { DesktopFlatSessionRow } from '../desktop/DesktopFlatSessionsSource';
import { KnockShareReceiver } from '../system/KnockShareReceiver';
import type { KnockFile } from '../system/KnockShareReceiver';
import { desktopDockTabRevealDelta } from '../desktop/DesktopDockTabScroll';
import { getArray, getBoolean, getNumber, getRecord, getString, isRecord, parseJson, parseTarget, randomUuid, RpcCancellation } from 'connection';
import type { RpcResult } from 'connection';
import { FILE_UPLOAD_ENDPOINT, SESSION_CANCEL_ENDPOINT, SESSION_FORK_ENDPOINT, SESSION_PAGE_ENDPOINT, SESSION_PROMPT_ENDPOINT,
  SESSION_RENAME_ENDPOINT, SESSION_STATUS_MARK_ENDPOINT,
  WORKSPACE_ARCHIVE_SESSION_ENDPOINT, WORKSPACE_DELETE_ENDPOINT, WORKSPACE_PIN_SESSION_ENDPOINT,
  WORKSPACE_RENAME_ENDPOINT, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT, WORKSPACE_UNPIN_SESSION_ENDPOINT,
  SURFACE_MANIFEST_ENDPOINT } from 'dshcompat';
import type { DesktopInteraction, DesktopQuestionAnswer } from '../desktop/DesktopInteractions';
import { observeDesktopApprovalKeyRelease } from '../desktop/DesktopApprovalKeyFence';
import { localDesktopQuestionDrafts } from '../desktop/DesktopQuestionDrafts';
import type { DesktopQuestionProgress } from '../desktop/DesktopQuestionDrafts';
import lazy { DesktopTerminalPane } from '../desktop/DesktopTerminalPane';
import { DesktopTerminalCleanupOverlay } from '../desktop/DesktopTerminalCleanupOverlay';
import type { DesktopTerminalCloseFailure } from '../desktop/DesktopTerminalClosures';
import { DesktopTerminalGuide, DesktopTerminalTitle } from '../desktop/DesktopTerminalChrome';
import type { DesktopTerminalRow } from '../desktop/DesktopTerminalClient';
import type { DesktopTerminalLaunchRequest } from '../desktop/DesktopTerminalShells';
import { DesktopTerminalShellPreference } from '../desktop/DesktopTerminalShells';
import { DesktopAgentTerminalInventory } from '../desktop/DesktopTerminalRosters';
import type { DesktopTerminalRosterSink } from '../desktop/DesktopTerminalRosters';
import lazy { DesktopBrowserPane } from '../desktop/DesktopBrowserPane';
import { desktopBrowserAddress } from '../desktop/DesktopBrowserAddress';
import lazy { DesktopFilesPane } from '../desktop/DesktopFilesPane';
import { DesktopFileNavigatorBook, DesktopFileNavigatorLink, desktopFileNavigatorKey } from '../desktop/DesktopFileNavigator';
import { desktopFileTypeIcon } from '../desktop/DesktopFileType';
import { desktopArtifactLine } from '../desktop/DesktopFileNavigatorModel';
import type { DesktopArtifactLineTarget } from '../desktop/DesktopFileNavigatorModel';
import { DesktopFileSearchPreferenceBook } from '../desktop/DesktopFileSearchPreference';
import type { DesktopDocumentViewState } from '../desktop/DesktopDocumentZoomModel';
import lazy { DesktopChangesPane } from '../desktop/DesktopChangesPane';
import { DesktopChangeLocation, DesktopChangeTarget } from '../desktop/DesktopArtifacts';
import { DesktopOriginalSkin, DesktopSkinBackground } from '../desktop/DesktopOriginalSkin';
import { DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, desktopWorkspaceSkinOrigin } from '../desktop/DesktopWorkspaceSkinScript';
import { clearDesktopSkinAssets, desktopSkinAssetsMatch, invalidateDesktopSkinIndex, readDesktopSkinAssets,
  sameDesktopSkinAssets, saveDesktopSkinAssets } from '../desktop/DesktopSkinVisualCache';
import type { DesktopSkinAssets } from '../desktop/DesktopSkinVisualCache';
import type { DesktopOriginalSkinArtwork } from '../desktop/DesktopOriginalSkin';
import { DesktopPlanPreviewPane } from '../desktop/DesktopPlanPreviewPane';
import { desktopSubmittedPlanTitle } from '../desktop/DesktopPlan';
import type { DesktopPlanDocument } from '../desktop/DesktopPlan';
import { DesktopCompactionPreviewPane } from '../desktop/DesktopCompactionPreviewPane';
import { readDesktopCompactionSummary } from '../desktop/DesktopCompactionModel';
import { DesktopLogExports, DesktopLogStage, exportDesktopLog } from '../desktop/DesktopLogExport';
import type { DesktopLogEntry, DesktopLogSaveQueue, DesktopLogSaveResult, DesktopLogView } from '../desktop/DesktopLogExport';
import { DesktopSessionLogDialog } from '../desktop/DesktopSessionLogDialog';
import { DesktopGoalAction, DesktopGoalRef } from '../desktop/DesktopGoal';
import { DesktopFeedback, DesktopFeedbackTarget, DesktopRating, DesktopRatingFailure } from '../desktop/DesktopFeedback';
import { DesktopFeedbackDialog } from '../desktop/DesktopFeedbackDialog';
import { DESKTOP_FEEDBACK_FADE_MS, DESKTOP_FEEDBACK_FAILURE_HOLD_MS, DESKTOP_FEEDBACK_HOLD_MS,
  DesktopSessionFeedbackToast } from '../desktop/DesktopSessionFeedbackToast';
import type { DesktopSessionFeedbackNotice } from '../desktop/DesktopSessionFeedbackToast';
import { DesktopHostActions, desktopHostItems, desktopHostProblem } from '../desktop/DesktopHostActions';
import type { DesktopNativePluginMenuItem } from '../desktop/DesktopNativePluginSurface';
import type { DesktopNativePluginSection } from '../desktop/DesktopNativePluginSurface';
import { bundledPanelClientEnabled, desktopBundledPanelRows, verifiesBundledPanelClient } from '../desktop/DesktopBundledPanels';
import type { DesktopNativeSidebarPanelSlot } from '../desktop/DesktopNativePluginSurface';
import type { DesktopSettingsSharedProbeSink, DesktopSurfaceProbeReport,
  DesktopNativeDomainRegistrySlot } from '../desktop/DesktopNativePluginSurface';
import { registerDesktopSettingsSharedProbeSink,
  unregisterDesktopSettingsSharedProbeSink } from '../desktop/DesktopNativePluginSurface';
import { desktopSidebarPanelFactorySlot, desktopSidebarPanelId,
  desktopSidebarSlotIds } from '../desktop/DesktopNativePluginSurface';
import { DesktopSidebarSlotMount } from '../desktop/DesktopSidebarSlotMount';

import { DesktopWorkspaceSearchResults } from '../desktop/DesktopWorkspaceSearch';
import { desktopSidebarSessionLabel, desktopSidebarTopLevel, desktopWorkspaceSearchQuery } from '../desktop/DesktopWorkspaceSearchModel';
import { desktopSessionMenuExplicit, desktopSessionMenuLocale } from '../desktop/DesktopSessionMenu';
import { desktopWorkspaceActionName, desktopWorkspaceMenuLabels } from '../desktop/DesktopWorkspaceMenuLabels';
import type { DesktopWorkspaceMenuLabels } from '../desktop/DesktopWorkspaceMenuLabels';
import { desktopSubagentCatalog, desktopSubagentFromSummary } from '../desktop/DesktopSubagents';
import type { DesktopSubagentEntry } from '../desktop/DesktopSubagents';
import { DesktopAccountPane, readDesktopAccountSignOutImpact } from '../desktop/DesktopAccountPane';
import type { DesktopAccountSignOutImpact } from '../desktop/DesktopAccountPane';
import { DesktopDeepSeekKeyDialog } from '../desktop/DesktopDeepSeekKeyDialog';
import { readDesktopDeepSeekKeyTarget } from '../desktop/DesktopDeepSeekKeySetup';
import type { DesktopDeepSeekKeyTarget } from '../desktop/DesktopDeepSeekKeySetup';
import { DesktopAccountOnboardingLayer } from '../desktop/DesktopAccountOnboardingLayer';
import { emptyDesktopOnboardingView } from '../desktop/DesktopAccountOnboardingState';
import type { DesktopOnboardingView } from '../desktop/DesktopAccountOnboardingState';
import { emptyDesktopCodingToolsSnapshot } from '../desktop/DesktopCodingTools';
import type { DesktopCodingToolsSnapshot } from '../desktop/DesktopCodingTools';
import type { DesktopPresetDefaultSync } from '../desktop/DesktopPresetDefaults';
import { DesktopAccountNoticeCard } from '../desktop/DesktopAccountNoticeCard';
import type { DesktopAccountNotice } from '../desktop/DesktopAccountNotices';
import { desktopAccountPlatformLink, emptyDesktopAccountSettingsIdentity } from '../desktop/DesktopAccountSettingsModel';
import type { DesktopAccountSettingsIdentity } from '../desktop/DesktopAccountSettingsModel';
import type { DesktopAccountDetailsAccess, DesktopAccountDetailsSnapshot } from '../desktop/DesktopAccountDetails';
import { DesktopChatImport } from '../desktop/DesktopChatImport';
import { DesktopChatImportSession, readChatImportLimits } from '../desktop/DesktopChatImportSession';
import type { DesktopChatImportBinding } from '../desktop/DesktopChatImportSession';
import { desktopChatImportError } from '../desktop/DesktopChatImportCopy';
import type { DesktopGeneralHostAccess } from '../desktop/DesktopGeneralHostPreferences';
import { readDesktopModelProviderReadiness } from '../desktop/DesktopModelProviderReadiness';
import type { DesktopModelProviderAccess } from '../desktop/DesktopModelProviderReadiness';
import { desktopAccountContactUrl } from '../desktop/DesktopAccountContact';
import { DesktopAccountQuotaDialog, DesktopQuotaToast, DESKTOP_QUOTA_TOAST_HOLD_MS, DESKTOP_QUOTA_TOAST_FADE_MS }
  from '../desktop/DesktopQuotaNotice';
import type { DesktopQuotaNotice } from '../desktop/DesktopQuotaNoticeModel';
import { controlMaterial, copyText, dialogMaterial, folderSelectionAvailable, mimeTypeForName, openExternalUrl, openFileLocation, openSystemPreview, PickOutcome,
  FormFactor, HostStore, pickDocumentUris, pickFolder, readDeviceFacts, readDocumentBytes, uriFromPath, motionDuration,
  StartupPhase, startupMarks } from 'platform';
import { desktopMenuOptions, desktopPluginEntryItems, DESKTOP_PANEL_RADIUS } from '../desktop/DesktopMenuOptions';
import { DesktopMenuRow, DesktopMenuSeparator } from '../desktop/DesktopMenuList';
import { placeDesktopSubmenu } from '../desktop/DesktopSubmenuLayout';
import type { DesktopSubmenuRect } from '../desktop/DesktopSubmenuLayout';
import type { DesktopMenuEntry } from '../desktop/DesktopMenuList';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_HAIRLINE_BORDER, DESKTOP_MENU_BLUR, DESKTOP_RADIUS_LG, DESKTOP_RADIUS_PANEL, DESKTOP_TYPE_TABLE_LINE }
  from '../desktop/DesktopSurfaceTokens';
import lazy { DesktopPluginsPane } from '../desktop/DesktopPluginsPane';
import lazy { DesktopSchedulePane } from '../desktop/DesktopSchedulePane';
import type { DesktopScheduleTargetSessionChoice, DesktopScheduleTargetWorkspaceChoice }
  from '../desktop/DesktopSchedulePane';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { followSessionAddress, followSubagentAddress, Fs, projectSessionPage, Radius, sessionListStoredTitle, SessionHub, Speaker } from 'appstate';
import type { ModelSelection, QueueActionBody, SessionListItem } from 'appstate';
import { INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS, INPUT_RIGHT_PAYLOAD_MAX_CHARS, INPUT_RIGHT_PAYLOAD_MAX_REFERENCES } from 'dshcompat';
import type { InputRightSubmitAttachment, InputRightSubmitReference, InputRightSubmitPayload } from 'dshcompat';
import { DesktopComposerSkinLace, DesktopConversationPane } from '../desktop/DesktopConversationPane';
import type { DesktopUserSlotProjection } from '../desktop/DesktopConversationPane';
import { desktopUserSlotBubbleNodeId, desktopUserSlotImagesNodeId } from '../desktop/DesktopUserMessageActions';
import { desktopScheduleSessionTaskCounts, desktopScheduleTaskCountsEqual, DesktopScheduleCatalog }
  from '../desktop/DesktopScheduleCatalog';
import type { DesktopScheduleCatalogSnapshot } from '../desktop/DesktopScheduleCatalog';
import { DesktopDirectTranscriptExpansion, desktopDirectTranscript, desktopDirectTranscriptDetailsMatch }
  from '../desktop/DesktopDirectTranscript';
import type { DesktopDirectTranscript } from '../desktop/DesktopDirectTranscript';
import { DesktopTimelinePane } from '../desktop/DesktopTimelinePane';
import { emptyDesktopTimelineBrowse } from '../desktop/DesktopTimelineModel';
import type { DesktopTimelineBrowseState, DesktopTimelineLocation } from '../desktop/DesktopTimelineModel';
import { DesktopTimelineSharedView, DesktopTimelineViewport } from '../desktop/DesktopTimelineViewport';
import { DEFAULT_DESKTOP_TIMELINE_PREFERENCES } from '../desktop/DesktopTimelinePreferences';
import type { DesktopTimelinePreferences } from '../desktop/DesktopTimelinePreferences';
import { DesktopDockChatPane } from '../desktop/DesktopDockChatPane';
import { DesktopReplyMedia } from '../desktop/DesktopReplyMedia';
import type { DesktopDockChatActions } from '../desktop/DesktopDockChatPane';
import { EMPTY_DESKTOP_DRAFT, sameDesktopDraft, serializeDesktopDraftPrompt } from '../desktop/DesktopDraftReferences';
import { DesktopComposerDraftStore } from '../desktop/DesktopComposerDraftStore';
import type { DesktopComposerDraft, DesktopDraftReference } from '../desktop/DesktopDraftReferences';
import { DesktopShortcutDialog } from '../desktop/DesktopShortcutDialog';
import { DesktopShortcut, desktopShortcutEqual, desktopShortcutFromEvent, desktopShortcutIsChord, desktopShortcutIsDockCommand,
  desktopShortcutLabels, desktopShortcutModifiers, desktopShortcutOverlaps, desktopShortcutRows, desktopShortcutValue,
  readDesktopShortcuts } from '../desktop/DesktopShortcuts';
import type { DesktopShortcutKey, DesktopShortcutRow } from '../desktop/DesktopShortcuts';
import { DesktopShortcutChordTracker } from '../desktop/DesktopShortcutChordTracker';
import { desktopFontSizeStep } from '../desktop/DesktopFontShortcutKey';
import { desktopOpenInAppError, desktopOpenInAppFirst, desktopOpenInAppMenuLabel, desktopOpenInAppOptions } from '../desktop/DesktopOpenInApp';
import type { DesktopDirectoryOpenTarget, DesktopOpenInAppMenu, DesktopOpenInAppOption } from '../desktop/DesktopOpenInApp';
import { readDesktopOpenInAppChoice, saveDesktopOpenInAppChoice } from '../desktop/DesktopOpenInAppPreference';
import { desktopDockCloseFloat, desktopDockCloseTab, desktopDockFloat, desktopDockFloatPosition, desktopDockFloatRect,
  desktopDockFocusFloat, desktopDockMerge, desktopDockMoveTab, desktopDockOpen, desktopDockOpenPage, desktopDockSeatFloat, desktopDockSelect,
  desktopDockPresentation, desktopDockReplaceGuide, desktopDockResize, desktopDockSplit, desktopDockSplitFraction, desktopDockTab,
  desktopDockBindTerminal, desktopDockBrowserAddress, desktopDockChatTab, desktopDockNavigatePreview, desktopDockOpenPreviewIn,
  desktopDockResolvePlanTitle, desktopDockResourceId, desktopDockUpdateChangeLocation,
  desktopDockTerminalIds,
  desktopDockTerminalTab, desktopDockProjectTerminals,
  DesktopDockKind, emptyDesktopDock } from '../desktop/DesktopRightDock';
import type { DesktopDockChatTarget, DesktopDockFloat, DesktopDockLayout, DesktopDockPane, DesktopDockRect, DesktopDockTab } from '../desktop/DesktopRightDock';
import { desktopFocusBox } from '../desktop/DesktopFocus';
import { readDesktopDock, readDesktopDockTerminals, saveDesktopDock } from '../desktop/DesktopRightDockPreference';
import { DesktopOriginalFilePreview } from '../desktop/DesktopOriginalFilePreview';
import { DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU, DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL,
  DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU, DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK,
  DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY, DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE,
  DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE, DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS,
  DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE,
  DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS,
  DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW,
  DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE,
  DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST,
  DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER,
  DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT,
  DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS, DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS,
  DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS,
  DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS,
  DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG,
  DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW,
  DesktopNativePluginSurface, desktopNativePluginTarget, desktopLocalDirectoryHost,
  desktopNativePluginAssistantTargetJson } from '../desktop/DesktopNativePluginSurface';
import { DesktopBrowserHistory } from '../desktop/DesktopBrowserHistory';
import { copyDesktopReferenceImage, DesktopReferenceAction, openDesktopReferenceFile, saveDesktopReferenceFile } from '../desktop/DesktopReferenceActions';
import { DesktopReferenceSource } from '../desktop/DesktopReferenceActions';
import type { DesktopFileReferenceOffer } from '../desktop/DesktopReferenceActions';
import { desktopReferenceText } from '../desktop/DesktopReferences';
import { DesktopAttachmentViewer, desktopDraftGif } from '../desktop/DesktopAttachments';
import type { DesktopDraftAttachment, DesktopMediaAttachment } from '../desktop/DesktopAttachments';
import type { DesktopUnreadSession } from '../desktop/DesktopSessionReading';
import { DesktopArchiveDialog, DesktopArchiveFilter, desktopArchiveActivity } from '../desktop/DesktopSessionArchive';
import { DesktopWorkspaceRemovalDialog } from '../desktop/DesktopWorkspaceRemovalDialog';
import { DesktopRenameDialog } from '../desktop/DesktopRenameDialog';
import { DesktopWorkspaceFolderDialog } from '../desktop/DesktopWorkspaceFolderDialog';
import { desktopDialogEscapeClose } from '../desktop/DesktopDialogKeyboard';
import { DesktopSecurityCenter } from '../desktop/DesktopSecurityCenter';
import { DesktopExternalDirectory } from '../desktop/DesktopExternalDirectory';
import { DesktopRemoteWorkspacePicker } from '../desktop/DesktopRemoteWorkspacePicker';
import { externalDirectoryOrigin } from '../desktop/DesktopExternalDirectoryScript';
import { DesktopSessionRowAccess } from '../desktop/DesktopSessionRowAccess';
import { DesktopSidebarMarquee } from '../desktop/DesktopSidebarMarquee';
import { SidebarRowHold } from '../desktop/DesktopSidebarHold';
import { observeDesktopHoverPointer, releaseDesktopHoverPointer } from '../desktop/DesktopHoverPointer';
import { desktopSidebarRowReveal, desktopWorkspaceRowActionsVisible } from '../desktop/DesktopSidebarRowReveal';
import type { DesktopSidebarRowReveal } from '../desktop/DesktopSidebarRowReveal';
import type { DesktopArchiveNotice, DesktopArchiveRequest } from '../desktop/DesktopSessionArchive';
import { desktopConversationLiveSnapshot, desktopConversationStructureChanged,
  sameDesktopConversationLiveSnapshot } from '../desktop/DesktopConversation';
import type { DesktopConversation, DesktopConversationLiveSnapshot, DesktopConversationSnapshot,
  DesktopTranscriptItem } from '../desktop/DesktopConversation';
import { DesktopAccountSessionNotice, DesktopWorkspaceData } from '../desktop/DesktopWorkspaceData';
import { DesktopWorkspacePicker } from '../desktop/DesktopWorkspacePicker';
import type {
  DesktopWorkspacePickerRequest, DesktopWorkspacePickerRow, DesktopWorkspacePickerSnapshot
} from '../desktop/DesktopWorkspacePickerModel';
import { desktopCompatibilitySettingsSection, desktopTerminalShellHint, readDesktopNativeDestination } from '../desktop/DesktopWorkspaceHandoff';
import type { DesktopCordisWebLocation, DesktopHandoffSubagent, DesktopNativeDestination, DesktopPluginLocation,
  DesktopScheduleLocation, DesktopWebDestination } from '../desktop/DesktopWorkspaceHandoff';
// 桌面强制 MAIN 启动：从窗口级 LocalStorage 消费 EntryAbility 写入的、校验过的启动目标。
import { decodeDesktopLaunchRequest } from '../desktop/DesktopLaunchRoute';
import type { DesktopLaunchRequest } from '../desktop/DesktopLaunchRoute';
import { DesktopCordisControl } from '../desktop/DesktopCordisControl';
import type { DesktopCordisRestoreRequest } from '../desktop/DesktopCordisControl';
import type { DesktopCordisRuntime } from '../desktop/DesktopCordisRuntime';
import type { DesktopSessionCreation, DesktopWorkspaceRow, DesktopWorkspaceSnapshot } from '../desktop/DesktopWorkspaceData';
import { desktopWorkspaceAppearance, desktopWorkspaceEnabled, saveDesktopWorkspaceAppearance, setDesktopWorkspaceEnabled,
  desktopWorkspaceLocalPublicationKey, desktopWorkspaceSelectionHost, DESKTOP_WORKSPACE_LOCAL_PUBLICATION,
  readDesktopSavedChildSelection, readDesktopWorkspaceSelection, saveDesktopWorkspaceSelection,
  forgetDesktopLocalWorkspaceResume, readDesktopLocalWorkspaceResume, saveDesktopLocalWorkspaceResume,
  readDesktopConversationWidth, WEB_WORKSPACE_PAGE } from '../desktop/DesktopWorkspacePreference';
import { desktopConversationIdealWidth, desktopConversationWidthPreference } from '../desktop/DesktopConversationWidth';
import type { DesktopSavedChildSelection } from '../desktop/DesktopWorkspacePreference';
import { DesktopDirectWorkspaceLease, DesktopDirectWorkspaceEpoch,
  DesktopDirectWorkspaceData, DesktopDirectWorkspaceGroup, DesktopDirectWorkspaceMessage, DesktopDirectWorkspacePublication, DesktopDirectWorkspaceSession,
  desktopDirectHasSession, getDesktopDirectWorkspaceLease } from '../desktop/DesktopDirectWorkspaceSeed';
import { readDesktopLastPage, saveDesktopLastPage } from '../desktop/DesktopLastPage';
import { readDesktopPluginSections, saveDesktopPluginSections, encodeDesktopPluginSections }
  from '../desktop/DesktopPluginSections';
import { parseDesktopSurfaceManifest, SURFACE_MANIFEST_RETRY_DELAY_MS, SURFACE_MANIFEST_TIMEOUT_MS,
  SURFACE_REFRESH_TIMEOUT_MS, surfaceManifestRevPrefix } from '../desktop/DesktopSurfaceManifest';
import type { DesktopSurfaceManifest, DesktopSurfaceManifestEntry } from '../desktop/DesktopSurfaceManifest';
import { clearDesktopSurfaceCache, encodeSurfaceDomainRows, filterSurfaceDomainRows,
  filterSurfaceSections, filterSurfaceShellModes, filterSurfaceSidebarPanels, filterSurfaceSidebarSlots,
  readDesktopSurfaceCache, saveDesktopSurfaceCache, surfaceCacheRecordMatches, SURFACE_ROUND_SETTLE_MS }
  from '../desktop/DesktopSurfaceCache';
import type { DesktopSurfaceCacheRecord } from '../desktop/DesktopSurfaceCache';
import { DESKTOP_RESUME_GROUP_LIMIT, DESKTOP_RESUME_MESSAGE_CHARS, DESKTOP_RESUME_MESSAGE_LIMIT,
  DESKTOP_RESUME_SESSION_LIMIT, DESKTOP_RESUME_TITLE_CHARS, desktopWorkspaceResumeSession,
  desktopWorkspaceResumeText } from '../desktop/DesktopWorkspaceResumeModel';
import type { DesktopWorkspaceResumeGroup, DesktopWorkspaceResumeMessage, DesktopWorkspaceResumeSession,
  DesktopWorkspaceResumeSnapshot } from '../desktop/DesktopWorkspaceResumeModel';
import { desktopWorkbenchSeed, desktopWorkbenchSeedConversation, desktopWorkbenchSeedGroup, desktopWorkbenchSeedGroupTitle,
  desktopWorkbenchSeedHasSession, desktopWorkbenchSeedSessionRow, desktopWorkbenchSeedTitle }
  from '../desktop/DesktopWorkbenchSeed';
import type { DesktopWorkbenchSeed } from '../desktop/DesktopWorkbenchSeed';
import { DESKTOP_DRAFT_SEND_RESTORED, DESKTOP_DRAFT_SEND_UNCONFIRMED, DESKTOP_DRAFT_SEND_WAITING,
  DesktopDraftSendBlock, DesktopDraftSendCoordinator, DesktopDraftSendDecision, DesktopDraftSendPhase }
  from '../desktop/DesktopDraftSendCoordinator';
import type { DesktopDraftSendCapability, DesktopDraftSendTarget, DesktopDraftSendView }
  from '../desktop/DesktopDraftSendCoordinator';
import { DEFAULT_DESKTOP_TYPOGRAPHY, desktopSecondaryFontSize, sameDesktopTypography } from '../desktop/DesktopTheme';
import type { DesktopTheme, DesktopTypography } from '../desktop/DesktopTheme';
import { applyDesktopColorMode, publishDesktopAppearance, subscribeDesktopAppearance }
  from '../desktop/DesktopAppearance';
import lazy { buildDesktopSettingsSurface, desktopSettingsSize } from '../desktop/DesktopSettingsSurface';
import type { DesktopSettingsSize, DesktopSettingsSurfaceParams } from '../desktop/DesktopSettingsSurface';
import { DesktopSettingsSurfacePool, attachSettingsSurfacePoolMemoryGuard, detachSettingsSurfacePoolMemoryGuard,
  encodeSettingsSurfacePoolCommandSignal, encodeSettingsSurfacePoolParkedSignal, publishSettingsSurfacePoolCommand,
  publishSettingsSurfacePoolParked, encodeSettingsOverlayDormantSignal, publishSettingsOverlayDormant,
  PLUGIN_COMPATIBLE_CONFIRMED_KEY, resolveSettingsSurfacePoolKeepAliveMs, SETTINGS_SURFACE_POOL_KEEPALIVE_MS,
  SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS,
  SETTINGS_SURFACE_POOL_TIMEOUT_KEY, settingsSurfacePoolOwnerToken, shouldKeepDesktopSettingsSurfacePool,
  DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED, DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED,
  SETTINGS_OVERLAY_PREWARM_DELAY_MS, SETTINGS_OVERLAY_MOTION_MS, SETTINGS_OVERLAY_CLOSE_SETTLE_MS }
  from '../desktop/DesktopSettingsSurfacePool';
import { DesktopSettingsOverlay, DesktopSettingsOverlayBridge } from '../desktop/DesktopSettingsOverlay';
import lazy { DESKTOP_REMOTE_CONNECTION } from '../desktop/DesktopRemoteConnectionModel';
import { bindDesktopRemoteFeedback, DesktopRemoteFeedback } from '../desktop/DesktopRemoteFeedback';
import type { DesktopRemoteFeedbackAccess, DesktopRemoteFeedbackNotice, DesktopRemoteFeedbackLane, DesktopRemoteFeedbackOutcome }
  from '../desktop/DesktopRemoteFeedback';
import { announceDesktopRemoteFeedback, DesktopRemoteFeedbackToast } from '../desktop/DesktopRemoteFeedbackToast';
import lazy { disposeOverlayContent } from '../common/DesktopWebPicker';
import { DesktopSessionGrouping, DesktopSessionOrdering, desktopReorderSessions, desktopSessionAccount,
  desktopSessionOrder, desktopSessionOrdersEqual, desktopSessionRows, desktopSidebarSections,
  desktopWorkspaceMove, desktopWorkspaceParents } from '../desktop/DesktopSessionOrder';
import type { DesktopSessionInsertion, DesktopSidebarSection, DesktopWorkspaceGroup } from '../desktop/DesktopSessionOrder';
import { readDesktopSidebarView, readDesktopSidebarWidth, saveDesktopSidebarView,
  saveDesktopSidebarWidth } from '../desktop/DesktopSidebarPreference';
import { desktopRunningSidebarChildren, desktopSidebarAge, DesktopSidebarAgeUnit, DesktopSidebarPending,
  desktopSidebarRequired, desktopSidebarRevealDepth, desktopSidebarPrefixLength, SIDEBAR_SESSION_PAGE } from '../desktop/DesktopSidebarStatus';

const DOMAIN: number = 0xD000;
const TAG: string = 'DshDesktopWorkspace';
// 外部目录模态的打开入口（侧栏头部加号）；模态关闭后焦点回到这个按钮。
const EXTERNAL_DIRECTORY_TRIGGER_ID: string = 'desktopWorkspaceAddWorkspace';
/**
 * 窗口标题事件（页面 → EntryAbility 的 eventHub 通道）。
 *
 * 与 `entryability/EntryAbility.ets` 的 `EVENT_DESKTOP_WINDOW_TITLE` 逐字一致：页面拿不到
 * `windowStage`，只能把「当前会话名 / 面板是否打开」交给能力层，由它调 `setWindowTitle`
 * 落成 WebUI 的标题口径（`会话名 — 产品名`，面板打开时只显示产品名）。
 */
const EVENT_DESKTOP_WINDOW_TITLE: string = 'dshDesktopWindowTitle';
const DOCK_HANDLE_WIDTH: number = 7;
// WebUI 收起后的图标轨道是 56px：24px 图标列 + 两侧 16px 内边距（ui-layout 的 columns.ts SIDEBAR_COLLAPSED）。
const SIDEBAR_COLLAPSED_WIDTH: number = 56;
// WebUI SidebarRoot.module.css 的 rail-in 关键帧：收起落布局后图标轨道从轨道右缘 49px 处滑入并淡入。
const SIDEBAR_RAIL_ENTER_LIFT: number = 49;
// WebUI AppFrame.module.css:16-17 的 grid 轨道过渡 300ms；淡出 150ms、轨道入场 150ms 与其同拍。
const SIDEBAR_TRACK_TRANSITION_MS: number = 300;
const SIDEBAR_FADE_OUT_MS: number = 150;
const SIDEBAR_RAIL_IN_MS: number = 150;
const SIDEBAR_WIDE_IN_MS: number = 200;
// 原生壳图标悬停提示延迟：上游 Tooltip delayMs=500（HeaderLeadingControls / SidebarRoot 各锚点一致）。
const CHROME_TOOLTIP_DELAY_MS: number = 500;
// 落布局点后让出一帧，收起态内容先以 49px 位移画出来，再把位移归位到 0。
const SIDEBAR_RAIL_FRAME_MS: number = 16;
// 侧栏可拖宽的范围取自 ui-layout 的 columns.ts：SIDEBAR_MIN 264 / SIDEBAR_MAX 420。
const SIDEBAR_MIN_WIDTH: number = 264;
const SIDEBAR_MAX_WIDTH: number = 420;
const SIDEBAR_HANDLE_WIDTH: number = 7;
// 侧栏行内投影的宽容期：指针在「行 ↔ 投影卡」之间移动时会先丢一侧的悬停，
// 320ms 足够跨过中间那一行的高度，又短到不会让卡无故赖着不走。
const ROW_PROJECTION_HOLD_MS: number = 320;
// 行内投影卡的几何约束：与桌面原生插件面的行投影上限同口径，卡不越出工作台。
const ROW_PROJECTION_MAX_HEIGHT: number = 420;
const ROW_PROJECTION_PROBE_HEIGHT: number = 48;
const ROW_PROJECTION_MAX_WIDTH: number = 320;
const ROW_PROJECTION_MIN_WIDTH: number = 200;
const ROW_PROJECTION_RIGHT_GAP: number = 16;
const ROW_PROJECTION_EDGE_GAP: number = 8;
const ROW_PROJECTION_SIDEBAR_GAP: number = 6;
// 窗口窄于 1024px 时侧栏自动收起（ui-layout 的 columns.ts SIDEBAR_AUTO_COLLAPSE）。
const SIDEBAR_AUTO_COLLAPSE_WIDTH: number = 1024;
// 右侧坞最窄 300px、最多占窗口 70%：ui-layout 的 columns.ts 里 RIGHTBAR_MIN / RIGHTBAR_MAX_RATIO。
const DOCK_MIN_WIDTH: number = 300;
const DOCK_MAX_WIDTH_RATIO: number = 0.7;
const DOCK_SPLIT_MIN_WIDTH: number = 540;
const DOCK_TAB_TITLE_HEIGHT: number = 28;
/**
 * WebUI dockkit `.tab` 的 `max-width: 170px` 是内容盒，左右 padding 各 10（`.tab { padding: 0 10px }`），
 * 这里约束的是整颗 chip 的外宽，所以取 170 + 20 = 190。
 */
const DOCK_TAB_TITLE_MAX_WIDTH: number = 190;
/** WebUI `.tab` 的 `min-width: 80px` 同样是内容盒，加左右 padding 各 10 后整颗 chip 外宽下限 100。 */
const DOCK_TAB_MIN_WIDTH: number = 100;
/** dockkit `.tabTitle` 的 `gap: 5px`：图标与标题文字的间距。 */
const DOCK_TAB_TITLE_GAP: number = 5;
/** dockkit `.stripTabs` 的 `--dsh-dockkit-strip-fade: 24px`：两侧渐隐带宽。 */
const DOCK_TAB_STRIP_FADE: number = 24;
/**
 * dockkit `.tabTitle` 的 `mask-image: linear-gradient(to right, black calc(100% - 16px), transparent)`：
 * 标题盒末端 16px 渐隐。ArkUI 没有渐变遮罩，用与 chip 底色一致的 16px 渐变覆盖层等价实现。
 */
const DOCK_TAB_TITLE_FADE: number = 16;
/** WebUI chip 的水平内边距左右各 10（ConversationRoot.module.css:254-261）。 */
const DOCK_TAB_CHIP_PADDING: number = 20;
/** 改前 chip 是 7/2（合计 9），用于折算加宽后的宽度扣减。 */
const DOCK_TAB_CHIP_PADDING_LEGACY: number = 9;
const DOCK_TAB_CLOSE_WIDTH: number = 20;
const DOCK_TAB_MORE_WIDTH: number = 22;
const DOCK_TAB_ACTION_GAP: number = 2;
const DOCK_TAB_START_BORDER: number = 2;
const DOCK_TAB_DRAG_DISTANCE: number = 8;

const DIRECT_WORKSPACE_BODY_HANDOFF_MS: number = 1000;

/* 碰一碰原生投递：与 Web 壳共用本窗接收器，owner 隔离避免旧页误摘新回调。 */
/** 每个桌面页实例独立 owner， successive instance 不会摘掉/复用上一个实例的钩子。 */
const KNOCK_OWNER_PREFIX: string = 'desktop:';
const KNOCK_MIME_FALLBACK: string = 'application/octet-stream';
/** 建窗 bootstrap 与页面挂载的竞态：只补查一次，不做轮询。 */
const KNOCK_LOOKUP_DELAY_MS: number = 250;
/**
 * R27-1：设置首开共享设置面（C）兜底窗口（毫秒）。
 * 打开设置后的这段宽限期内，目录自举面 A 不挂载，把整页启动机会留给常驻设置原版面 C；
 * 宽限期内 C 没有登记在场（旧页面 / 加载失败 / 预热撤销），宽限期到点恢复 A 传统兜底，
 * 保证设置插件目录不会长时间为空。
 */
const SETTINGS_SHARED_PROBE_FALLBACK_MS: number = 2000;
/** R27-1：共享设置面在场后消失的快速接管窗口（毫秒）：C 撤下后尽快恢复 A 兜底，避免目录长时间断档。 */
const SETTINGS_SHARED_PROBE_FAILOVER_MS: number = 400;
/** R27-1：共享设置面在场但迟迟不回报目录的收口窗口（毫秒）：到点仍无回报（加载失败 / 卡死）恢复 A 兜底。 */
const SETTINGS_SHARED_PROBE_REPORT_MS: number = 8000;

/** R31-1（R30-2 #3）：清单刷新轮超时 / 不完整后的同 rev 补轮延迟（毫秒）：不把超时当成已验证永久抑制 P。 */
const SURFACE_ROUND_RETRY_DELAY_MS: number = 1500;
/** R31-1（R30-2 #3）：同一 rev 的有限补轮次数（耗尽后降级收口，避免隐藏探针常驻轮询；rev 变化 / 插件事件 / 回前台仍会重新开轮）。 */
const SURFACE_ROUND_RETRY_MAX: number = 2;

/** KnockFile.base64 → ArrayBuffer（沿用 DesktopAttachmentTransfer 的 ArkTS 解码写法）。 */
async function decodeKnockBytes(base64: string): Promise<ArrayBuffer> {
  const bytes: Uint8Array = await new util.Base64Helper().decode(base64);
  const array: ArrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(array).set(bytes);
  return array;
}

interface DesktopLandingPresentation {
  title: string;
}

interface DesktopLandingPreview {
  workspaceId: string;
  title: string;
  origin: string;
  scope: string;
  selection: number;
}

interface DesktopDirectWorkspaceBodyHandoff {
  readonly data: DesktopDirectWorkspaceData;
  readonly lease: DesktopDirectWorkspaceLease;
  readonly owner: DesktopWorkspaceData;
  readonly initialSelectionVersion: number;
  painted: boolean;
}

class DesktopDirectPositionFrame extends FrameCallback {
  private readonly task: () => void;

  constructor(task: () => void) {
    super();
    this.task = task;
  }

  onFrame(_frameTimeInNano: number): void { this.task(); }
}

class DesktopDirectConversationPosition {
  readonly scroller: Scroller = new Scroller();
  readonly initialOffset?: number;
  viewportHeight: number = 0;
  contentHeight: number = 0;
  started: boolean = false;

  constructor(initialOffset?: number) { this.initialOffset = initialOffset; }
}

interface DesktopDockTabTarget {
  session: string;
  pane: number;
  tab: string;
}

interface DesktopDockPrimaryPress extends DesktopDockTabTarget {
  x: number;
  y: number;
}

interface DesktopDockTabContext extends DesktopDockTabTarget {
  serial: number;
  offset: Position;
}

interface DesktopSidebarMenuItem extends DesktopMenuEntry {
  openInApp?: DesktopOpenInAppMenu;
}

interface DesktopSidebarPluginMenuCard {
  branch: string;
  inline: boolean;
  rect: DesktopSubmenuRect;
}

interface DesktopSidebarRowContext {
  id: string;
  workspace: boolean;
  serial: number;
  offset: Position;
  /** The exact control that opened the menu, and the only control Esc may focus again. */
  anchor: string;
  owner: DesktopWorkspaceData | undefined;
}

/** 会话行 reveal 的基底（与 hover / 焦点 / 菜单这些逐行态无关，可跨行复用）。 */
interface DesktopWorkspaceRevealBase {
  hoverCapable: boolean;
  pinned: boolean;
  archived: boolean;
  blank: boolean;
  trailingStatus: boolean;
  pinActionAllowed: boolean;
  archiveActionAllowed: boolean;
  restoreActionAllowed: boolean;
}

interface DesktopSidebarRowClose {
  workspace: boolean;
  id: string;
  anchor: string;
  host: string;
  revision: number;
  serial: number;
  owner: DesktopWorkspaceData | undefined;
}

/** 侧栏行内投影卡在顶层 Stack 里的落点与宽度（都是工作台本地坐标，vp）。 */
/** 用户消息子槽浮层的落点（vp，相对工作台根 Stack）：真实气泡矩形，不是居中卡。 */
interface DesktopUserSlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DesktopSidebarRowProjectionRect {
  x: number;
  y: number;
  width: number;
  /** 当前会话实测高度（0 = 尚未测到／已清空，宿主只保留探测条）。 */
  height: number;
}

interface DesktopSessionFeedbackScope {
  data: DesktopWorkspaceData;
  ownerSession: string;
  session: string;
  seat: string;
  epoch: number;
  seatVersion: number;
}

interface DesktopAccountSessionToast {
  notice: DesktopAccountSessionNotice;
  token: number;
  fading: boolean;
}

interface DesktopAccountSessionToastTimers {
  fade: number;
  dismiss: number;
}

interface DesktopQuotaBrowserVisit {
  notice: number;
  release: () => void;
  departed: boolean;
  returned: boolean;
  launched: boolean;
}

interface DesktopNewSessionNavigation {
  id: string;
  workspace: string;
  sourceSession: string;
  sourceWorkspace: string;
  sourcePanel: string;
  sourceVersion: number;
  prompt: string;
}

interface DesktopSessionDrag {
  owner: string;
  groupId: string;
  session: SessionListItem;
  pinned: boolean;
}


interface DesktopWorkspaceDropBand {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface DesktopWorkspaceDropCue {
  band: DesktopWorkspaceDropBand;
  after: boolean;
}

interface DesktopTerminalRenameTarget {
  version: number;
  sessionId: string;
  tabId: string;
  terminalId: string;
  title: string;
}

interface DesktopDockDrop {
  pane: number;
  before: string;
  side: string;
}

interface DesktopHeroWorkspaceScope {
  owner: DesktopWorkspaceData;
  session: string;
  selection: number;
  snapshot: DesktopWorkspacePickerSnapshot;
  groups: DesktopWorkspaceGroup[];
  locale: string;
}

const EMPTY_HERO_WORKSPACE: DesktopWorkspacePickerSnapshot = {
  owner: '', rows: [], selectedId: '', ready: false, loading: false, disabled: true, directoryAvailable: false
};

interface DesktopWorkspaceFolderScope {
  heroSession?: string;
  owner: DesktopWorkspaceData;
  selection: number;
  panel: string;
  picker: boolean;
  /**
   * The directory-permission generation this operation started under. A revoke
   * (even one followed by a re-grant) bumps it, so a result that comes back from
   * the system picker later can never be committed under the new grant.
   */
  permission: number;
}

interface DesktopWorkspaceOpenNavigation {
  scope: DesktopWorkspaceFolderScope;
  id: string;
}

interface DesktopWorkspaceResumeGroupsCache {
  groups: DesktopWorkspaceGroup[];
  workspace: string;
  session: string;
  archived: Set<string>;
  locale: string;
  value: DesktopWorkspaceResumeGroup[];
}

interface DesktopWorkspaceResumeSnapshotCache {
  origin: string;
  scope: string;
  workspace: string;
  session: string;
  savedSession: string;
  groups: DesktopWorkspaceResumeGroup[];
  chat: DesktopConversationSnapshot | undefined;
  transcript: Object | undefined;
  archived: Set<string>;
  locale: string;
  valid: boolean;
  value: DesktopWorkspaceResumeSnapshot | undefined;
}

/** R14 P-10：把 resume 路径正则提升为模块常量，避免每 180ms 重建快照时重复 `new RegExp`。 */
const DESKTOP_RESUME_TRAILING_SLASH = /[/\\]+$/;
const DESKTOP_RESUME_PATH_SEPARATOR = /[/\\]/;

/**
 * Resolves the sidebar menu locale once, the same way the WebUI does. An explicit
 * registered preference never touches the system list; `system` and unknown tags
 * scan the preferred languages plus the fallback system language.
 */
function desktopWorkspaceMenuLanguage(preference: string): string {
  const systemLanguages: string[] = desktopSessionMenuExplicit(preference) ? [] :
    i18n.System.getPreferredLanguageList().concat([i18n.System.getSystemLanguage()]);
  return desktopSessionMenuLocale(preference, systemLanguages);
}

/**
 * R26-3：主区窄 live 通道。Workspace 每次流式 live 只把 live 切片推到已挂载的主区 Host，
 * 不再写页面级 @State chatLive（从而不重跑整个 Workspace build 与 Pane 参数/闭包）。
 */
class DesktopMainLiveChannel {
  private sink?: (live: DesktopConversationLiveSnapshot | undefined) => void;

  attach(sink: (live: DesktopConversationLiveSnapshot | undefined) => void): void {
    this.sink = sink;
  }

  detach(sink: (live: DesktopConversationLiveSnapshot | undefined) => void): void {
    if (this.sink === sink) { this.sink = undefined; }
  }

  push(live: DesktopConversationLiveSnapshot | undefined): void {
    const sink = this.sink;
    if (sink !== undefined) { sink(live); }
  }
}

/** 当前 live 切片是否处于流式（决定 workbenchSeedOwns 的 streaming 分支是否可能翻转）。 */
function desktopMainLiveStreaming(live: DesktopConversationLiveSnapshot | undefined, sessionId: string): boolean {
  if (live === undefined || live.sessionId !== sessionId) { return false; }
  const blocks = live.liveAttempt?.blocks;
  return live.partial.length > 0 || (blocks !== undefined && blocks.length > 0);
}

interface DesktopMainPaneBridge {
  snapshot: () => DesktopConversationSnapshot | undefined;
  title: () => ResourceStr;
  sessionTitleActions: () => MenuElement[];
  sessionOpenInApp: () => DesktopOpenInAppMenu | undefined;
  sessionSummaries: () => SessionListItem[];
  interactions: () => DesktopInteraction[];
  draft: () => DesktopComposerDraft;
  attachments: () => DesktopDraftAttachment[];
  referenceOffer: () => DesktopFileReferenceOffer | undefined;
  typography: () => DesktopTypography;
  userSlotProjection: () => DesktopUserSlotProjection | undefined;
  host: () => DesktopHostActions | undefined;
  cordis: () => DesktopCordisRuntime | undefined;
  replyMedia: () => DesktopReplyMedia;
  scheduleCatalog: () => DesktopScheduleCatalog | undefined;
}

/**
 * R26-3：主区交互回调集合。由 Workspace 在实例生命周期内只创建一次，
 * 每个回调在执行时读取 Workspace 当前状态（与 R23-5 Dock handlers 同口径），
 * 避免每次 Workspace 结构 build 或 live 拍重新分配 80+ 个内联箭头闭包。
 */
interface DesktopMainPaneHandlers {
  onPickWorkspaceDirectory: () => Promise<string>;
  onSessionPanelBackChanged: (dismiss: (() => void) | undefined) => void;
  onScheduleTask: (taskId: string) => void;
  onHeroWorkspacePick: (id: string) => void;
  onHeroWorkspaceAdd: () => void;
  onHeroOptions: (sessionId: string) => void;
  onAssistantActions: (sessionId: string, messageId: string, turn: number, endSeq: number) => void;
  onOriginalAssistantRender: (sessionId: string, messageId: string, turn: number, endSeq: number) => void;
  onOriginalUserSlot: (sessionId: string, mode: string, messageId: string, turn: number, seq: number) => void;
  onTranscriptScroll: () => void;
  onOriginalActionCard: (sessionId: string, messageId: string, turn: number, endSeq: number, cardId: string) => void;
  onTimelineReceipt: (owner: string, tree: string, task: string) => void;
  onTranscriptAnchor: (first: number, count: number) => void;
  onTranscriptRestored: () => void;
  onSubagent: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void;
  onSubagentAside: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void;
  onSubagentParent: (child: DesktopSubagentEntry) => void;
  onDecision: (id: string, allow: boolean) => void;
  onAnswer: (id: string, answers: DesktopQuestionAnswer[]) => void;
  onQuestionProgress: (id: string, progress: DesktopQuestionProgress, engage: boolean) => void;
  onQuestionHold: (id: string) => void;
  onQuestionFocus: (id: string, focused: boolean) => void;
  onQuestionClose: (id: string) => void;
  onQuestionResume: (id: string) => void;
  onPlanDecision: (id: string, approve: boolean) => void;
  onExitPlanMode: (id: string) => Promise<string>;
  onTeamMode: (id: string, enabled: boolean) => Promise<string>;
  onGoalAction: (action: DesktopGoalAction, ref: DesktopGoalRef, objective: string) => Promise<string>;
  onPlanPreview: (plan: DesktopPlanDocument) => void;
  onPlanReviewMounted: (id: string, plan: DesktopPlanDocument) => void;
  onOpenCompaction: (sequence: number, isCurrent: () => boolean) => Promise<ResourceStr | undefined>;
  onBrowsePlugins: () => void;
  onCreatePlugin: () => void;
  onPlanResume: (id: string) => void;
  onArtifactFile: (path: string, name: string) => void;
  onReferenceFileAction: (action: DesktopReferenceAction, path: string, name: string) => void;
  onArtifactAction: (path: string, name: string, reveal: boolean) => void;
  onChanges: (target: DesktopChangeTarget) => void;
  onOpenPluginCommandMenu: (session: string, leading: boolean,
    apply: (kind: string, text: string, keepOpen: boolean) => boolean,
    restoreFocus: () => void, action: string) => void;
  onAddAttachment: () => void;
  onDropAttachments: (files: DesktopDroppedFiles) => void;
  onPasteAttachments: () => void;
  onOpenImage: (row: DesktopMediaAttachment) => void;
  onLink: (href: string) => void;
  onRemoveAttachment: (receiptId: string) => void;
  onSendCancel: () => void;
  composerActionAllowed: (session: string, endpoint: string) => boolean;
  onDraft: (session: string, value: DesktopComposerDraft) => void;
  onSend: (alternateDelivery: boolean) => void;
  onInputRightSubmit: (text: string, payloadJson?: string) => boolean;
  onQueueAction: (session: string, id: string, action: QueueActionBody) => Promise<string>;
  onSteerQueue: () => void;
  onLoadModels: (refresh: boolean) => void;
  onModelsSettings: () => void;
  onPluginDetails: (name: string, title: string, description: string) => void;
  onLoadCommands: () => void;
  onLoadSkills: () => void;
  onCommand: (name: string) => Promise<string>;
  onSelectModel: (selection: ModelSelection) => Promise<string>;
  onSlashPermission: (preset: string) => Promise<string>;
  onStop: () => void;
  onContinue: (sequence: number) => void;
  onEarlier: () => void;
  onWeb: () => void;
  onCordisWeb: (location: DesktopCordisWebLocation) => void;
  onFork: (id: string, atSeq: number) => void;
  onSessionFeedback: (sessionId: string) => Promise<string>;
  onWarmFeedback: (sessionId: string) => void;
  onReplyRating: (sessionId: string, messageId: string, rating: DesktopRating) => Promise<DesktopRatingFailure>;
  onCopyTranscript: () => void;
  onExportLog: (sessionId: string) => void;
  onTimelineDockToggle: (owner: string, tree: string) => void;
  onTimelineDockRemove: (owner: string, tree: string) => Promise<boolean>;
  onTimeline: () => void;
  onRightDock: () => void;
  onFiles: () => void;
  onTerminal: () => void;
  onPermission: (preset: string) => void;
}

/** 仅用于 Host 未收到 handlers 时的兜底（正常路径始终由 Workspace 注入实例级单例）。 */
const DESKTOP_MAIN_PANE_NOOP_HANDLERS: DesktopMainPaneHandlers = {
  onPickWorkspaceDirectory: (): Promise<string> => Promise.resolve(''),
  onSessionPanelBackChanged: (_dismiss: (() => void) | undefined): void => {},
  onScheduleTask: (_taskId: string): void => {},
  onHeroWorkspacePick: (_id: string): void => {},
  onHeroWorkspaceAdd: (): void => {},
  onHeroOptions: (_sessionId: string): void => {},
  onAssistantActions: (_sessionId: string, _messageId: string, _turn: number, _endSeq: number): void => {},
  onOriginalAssistantRender: (_sessionId: string, _messageId: string, _turn: number, _endSeq: number): void => {},
  onOriginalUserSlot: (_sessionId: string, _mode: string, _messageId: string, _turn: number, _seq: number): void => {},
  onTranscriptScroll: (): void => {},
  onOriginalActionCard: (_sessionId: string, _messageId: string, _turn: number, _endSeq: number,
    _cardId: string): void => {},
  onTimelineReceipt: (_owner: string, _tree: string, _task: string): void => {},
  onTranscriptAnchor: (_first: number, _count: number): void => {},
  onTranscriptRestored: (): void => {},
  onSubagent: (_entry: DesktopSubagentEntry, _parents: DesktopSubagentEntry[]): void => {},
  onSubagentAside: (_entry: DesktopSubagentEntry, _parents: DesktopSubagentEntry[]): void => {},
  onSubagentParent: (_child: DesktopSubagentEntry): void => {},
  onDecision: (_id: string, _allow: boolean): void => {},
  onAnswer: (_id: string, _answers: DesktopQuestionAnswer[]): void => {},
  onQuestionProgress: (_id: string, _progress: DesktopQuestionProgress, _engage: boolean): void => {},
  onQuestionHold: (_id: string): void => {},
  onQuestionFocus: (_id: string, _focused: boolean): void => {},
  onQuestionClose: (_id: string): void => {},
  onQuestionResume: (_id: string): void => {},
  onPlanDecision: (_id: string, _approve: boolean): void => {},
  onExitPlanMode: (_id: string): Promise<string> => Promise.resolve(''),
  onTeamMode: (_id: string, _enabled: boolean): Promise<string> => Promise.resolve(''),
  onGoalAction: (_action: DesktopGoalAction, _ref: DesktopGoalRef, _objective: string): Promise<string> => Promise.resolve(''),
  onPlanPreview: (_plan: DesktopPlanDocument): void => {},
  onPlanReviewMounted: (_id: string, _plan: DesktopPlanDocument): void => {},
  onOpenCompaction: (_sequence: number, _isCurrent: () => boolean): Promise<ResourceStr | undefined> => Promise.resolve(undefined),
  onBrowsePlugins: (): void => {},
  onCreatePlugin: (): void => {},
  onPlanResume: (_id: string): void => {},
  onArtifactFile: (_path: string, _name: string): void => {},
  onReferenceFileAction: (_action: DesktopReferenceAction, _path: string, _name: string): void => {},
  onArtifactAction: (_path: string, _name: string, _reveal: boolean): void => {},
  onChanges: (_target: DesktopChangeTarget): void => {},
  onOpenPluginCommandMenu: (_session: string, _leading: boolean,
    _apply: (kind: string, text: string, keepOpen: boolean) => boolean,
    _restoreFocus: () => void, _action: string): void => {},
  onAddAttachment: (): void => {},
  onDropAttachments: (_files: DesktopDroppedFiles): void => {},
  onPasteAttachments: (): void => {},
  onOpenImage: (_row: DesktopMediaAttachment): void => {},
  onLink: (_href: string): void => {},
  onRemoveAttachment: (_receiptId: string): void => {},
  onSendCancel: (): void => {},
  composerActionAllowed: (_session: string, _endpoint: string): boolean => false,
  onDraft: (_session: string, _value: DesktopComposerDraft): void => {},
  onSend: (_alternateDelivery: boolean): void => {},
  onInputRightSubmit: (_text: string, _payloadJson?: string): boolean => false,
  onQueueAction: (_session: string, _id: string, _action: QueueActionBody): Promise<string> => Promise.resolve(''),
  onSteerQueue: (): void => {},
  onLoadModels: (_refresh: boolean): void => {},
  onModelsSettings: (): void => {},
  onPluginDetails: (_name: string, _title: string, _description: string): void => {},
  onLoadCommands: (): void => {},
  onLoadSkills: (): void => {},
  onCommand: (_name: string): Promise<string> => Promise.resolve(''),
  onSelectModel: (_selection: ModelSelection): Promise<string> => Promise.resolve(''),
  onSlashPermission: (_preset: string): Promise<string> => Promise.resolve(''),
  onStop: (): void => {},
  onContinue: (_sequence: number): void => {},
  onEarlier: (): void => {},
  onWeb: (): void => {},
  onCordisWeb: (_location: DesktopCordisWebLocation): void => {},
  onFork: (_id: string, _atSeq: number): void => {},
  onSessionFeedback: (_sessionId: string): Promise<string> => Promise.resolve(''),
  onWarmFeedback: (_sessionId: string): void => {},
  onReplyRating: (_sessionId: string, _messageId: string, _rating: DesktopRating): Promise<DesktopRatingFailure> =>
    Promise.resolve(DesktopRatingFailure.NONE),
  onCopyTranscript: (): void => {},
  onExportLog: (_sessionId: string): void => {},
  onTimelineDockToggle: (_owner: string, _tree: string): void => {},
  onTimelineDockRemove: (_owner: string, _tree: string): Promise<boolean> => Promise.resolve(false),
  onTimeline: (): void => {},
  onRightDock: (): void => {},
  onFiles: (): void => {},
  onTerminal: (): void => {},
  onPermission: (_preset: string): void => {}
};

/**
 * R26-3：主区会话 Host。只有它持有窄 live @State；Workspace 结构 props 变化时经 @Prop 触发更新，
 * 流式 16ms live 只改 Host 的 liveState 并把同一个 live 切片转交 Pane，不重建 Workspace 的静态派生/菜单/闭包。
 * build() 内不创建内联箭头闭包、不调用 Workspace 派生函数；对象/数组 prop 经 bridge 返回原始引用。
 */
@Component
struct DesktopMainConversationHost {
  bridge?: DesktopMainPaneBridge;
  liveChannel?: DesktopMainLiveChannel;
  handlers: DesktopMainPaneHandlers = DESKTOP_MAIN_PANE_NOOP_HANDLERS;
  private readonly menuOptions: MenuOptions = desktopMenuOptions(Placement.TopLeft);
  @Prop snapshot: DesktopConversationSnapshot | undefined = undefined;
  @Prop @Watch('onLiveMirrorChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;
  @State private liveState: DesktopConversationLiveSnapshot | undefined = undefined;
  @Prop title: ResourceStr = '';
  @Prop sessionTitleActions: MenuElement[] = [];
  @Prop sessionOpenInApp?: DesktopOpenInAppMenu = undefined;
  @Prop heroWorkspace: DesktopWorkspacePickerSnapshot = EMPTY_HERO_WORKSPACE;
  @Prop heroWorkspaceTitle: ResourceStr = '';
  @Prop heroWindowWidth: number = 0;
  @Prop heroOptionsAvailable: boolean = false;
  @Prop assistantActionsAvailable: boolean = false;
  @Prop chatBodySlotCount: number = 0;
  @Prop userSlotProjection?: DesktopUserSlotProjection = undefined;
  @Prop transcriptRestoreRatio: number = -1;
  @Prop sessionSummaries: SessionListItem[] = [];
  @Prop interactions: DesktopInteraction[] = [];
  @Prop draft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  @Prop draftSessionId: string = '';
  @Prop attachments: DesktopDraftAttachment[] = [];
  @Prop appearance: string = 'system';
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @Prop locale: string = 'system';
  @Prop referenceOffer?: DesktopFileReferenceOffer = undefined;
  @Prop composerSkinLace: string = '';
  @Prop developerTools: boolean = true;
  @Prop pluginEpoch: number = 0;
  @Prop pluginCompatible: boolean = false;
  @Prop pageVisible: boolean = true;
  @Prop settledLinkFocusOwner: string = '';
  @Prop sessionDirectory: string = '';
  @Prop workspaceDirectory: string = '';
  @Prop localSessionHost: boolean = false;
  @Prop pluginLaunchUrl: string = '';
  @Prop busy: boolean = false;
  @Prop stopping: boolean = false;
  @Prop commandError: string = '';
  @Prop copyingTranscript: boolean = false;
  @Prop exportingLog: boolean = false;
  @Prop choosingFeedback: boolean = false;
  @Prop forking: boolean = false;
  @Prop replyForkAllowed: boolean = false;
  @Prop composerPromptAllowed: boolean = false;
  @Prop composerCancelAllowed: boolean = false;
  @Prop composerUploadAllowed: boolean = false;
  @Prop composerIntentAllowed: boolean = false;
  @Prop sendNotice: string = '';
  @Prop sendNoticeKey: string = '';
  @Prop sendProblem: string = '';
  @Prop hostStartupSendNotice: string = '';
  @Prop sendCancelVisible: boolean = false;
  @Prop filesOpen: boolean = false;
  @Prop rightDockOpen: boolean = false;
  @Prop timelineOpen: boolean = false;
  @Prop timelineRoot: string = '';
  @Prop timelineDecimals: number = 2;
  @Prop timelineSegmented: boolean = true;
  @Prop terminalOpen: boolean = false;

  aboutToAppear(): void {
    this.liveChannel?.attach(this.receiveLive);
  }

  aboutToDisappear(): void {
    this.liveChannel?.detach(this.receiveLive);
  }

  /** 页级结构镜像变化（切会话 / 重置 / 首次就绪）时同步 Host 窄 live，避免保留上一会话切片。 */
  private onLiveMirrorChanged(): void {
    const mirror = this.live;
    if (!sameDesktopConversationLiveSnapshot(this.liveState, mirror)) { this.liveState = mirror; }
  }

  /** 窄通道入口：会话不匹配直接丢弃；等值 live 短路，不写 @State、不触发 build。 */
  private readonly receiveLive = (live: DesktopConversationLiveSnapshot | undefined): void => {
    const snapshot = this.snapshot;
    if (live !== undefined && snapshot !== undefined && live.sessionId !== snapshot.sessionId) { return; }
    const current = this.liveState !== undefined ? this.liveState : this.live;
    if (!sameDesktopConversationLiveSnapshot(current, live)) { this.liveState = live; }
  };

  private paneLive(): DesktopConversationLiveSnapshot | undefined {
    const mirror = this.live;
    return this.liveState !== undefined ? this.liveState : mirror;
  }

  private paneSnapshot(): DesktopConversationSnapshot | undefined {
    const local = this.snapshot;
    return this.bridge?.snapshot() ?? local;
  }

  private paneTitle(): ResourceStr {
    const local = this.title;
    return this.bridge?.title() ?? local;
  }

  private paneSessionTitleActions(): MenuElement[] {
    const local = this.sessionTitleActions;
    return this.bridge?.sessionTitleActions() ?? local;
  }

  private paneSessionOpenInApp(): DesktopOpenInAppMenu | undefined {
    const local = this.sessionOpenInApp;
    return this.bridge?.sessionOpenInApp() ?? local;
  }

  private paneSessionSummaries(): SessionListItem[] {
    const local = this.sessionSummaries;
    return this.bridge?.sessionSummaries() ?? local;
  }

  private paneInteractions(): DesktopInteraction[] {
    const local = this.interactions;
    return this.bridge?.interactions() ?? local;
  }

  private paneDraft(): DesktopComposerDraft {
    const local = this.draft;
    return this.bridge?.draft() ?? local;
  }

  private paneAttachments(): DesktopDraftAttachment[] {
    const local = this.attachments;
    return this.bridge?.attachments() ?? local;
  }

  private paneReferenceOffer(): DesktopFileReferenceOffer | undefined {
    const local = this.referenceOffer;
    return this.bridge?.referenceOffer() ?? local;
  }

  private paneTypography(): DesktopTypography {
    const local = this.typography;
    return this.bridge?.typography() ?? local;
  }

  private paneUserSlotProjection(): DesktopUserSlotProjection | undefined {
    const local = this.userSlotProjection;
    return this.bridge?.userSlotProjection() ?? local;
  }

  private paneHost(): DesktopHostActions | undefined {
    return this.bridge?.host();
  }

  private paneCordis(): DesktopCordisRuntime | undefined {
    return this.bridge?.cordis();
  }

  private paneReplyMedia(): DesktopReplyMedia | undefined {
    return this.bridge?.replyMedia();
  }

  private paneScheduleCatalog(): DesktopScheduleCatalog | undefined {
    return this.bridge?.scheduleCatalog();
  }

  build() {
    DesktopConversationPane({
      onPickWorkspaceDirectory: this.handlers.onPickWorkspaceDirectory,
      composerSkinLace: this.composerSkinLace,
      settledLinkFocusOwner: this.settledLinkFocusOwner,
      onSessionPanelBackChanged: this.handlers.onSessionPanelBackChanged,
      developerTools: this.developerTools,
      pluginEpoch: this.pluginEpoch,
      pluginCompatible: this.pluginCompatible,
      pageVisible: this.pageVisible,
      host: this.paneHost(), replyMedia: this.paneReplyMedia(),
      cordis: this.paneCordis(),
      scheduleCatalog: this.paneScheduleCatalog(),
      onScheduleTask: this.handlers.onScheduleTask,
      snapshot: this.paneSnapshot(),
      live: this.paneLive(),
      sessionTitleActions: this.paneSessionTitleActions(),
      sessionOpenInApp: this.paneSessionOpenInApp(),
      heroWorkspace: this.heroWorkspace, heroWorkspaceTitle: this.heroWorkspaceTitle, heroWindowWidth: this.heroWindowWidth,
      onHeroWorkspacePick: this.handlers.onHeroWorkspacePick, onHeroWorkspaceAdd: this.handlers.onHeroWorkspaceAdd,
      heroOptionsAvailable: this.heroOptionsAvailable,
      onHeroOptions: this.handlers.onHeroOptions,
      assistantActionsAvailable: this.assistantActionsAvailable,
      chatBodySlotCount: this.chatBodySlotCount,
      onAssistantActions: this.handlers.onAssistantActions,
      onOriginalAssistantRender: this.handlers.onOriginalAssistantRender,
      userSlotProjection: this.paneUserSlotProjection(),
      onOriginalUserSlot: this.handlers.onOriginalUserSlot,
      onTranscriptScroll: this.handlers.onTranscriptScroll,
      onOriginalActionCard: this.handlers.onOriginalActionCard,
      onTimelineReceipt: this.handlers.onTimelineReceipt,
      onTranscriptAnchor: this.handlers.onTranscriptAnchor,
      transcriptRestoreRatio: this.transcriptRestoreRatio,
      onTranscriptRestored: this.handlers.onTranscriptRestored,
      sessionSummaries: this.paneSessionSummaries(),
      onSubagent: this.handlers.onSubagent,
      onSubagentAside: this.handlers.onSubagentAside,
      onSubagentParent: this.handlers.onSubagentParent,
      interactions: this.paneInteractions(),
      onDecision: this.handlers.onDecision,
      onAnswer: this.handlers.onAnswer,
      onQuestionProgress: this.handlers.onQuestionProgress,
      onQuestionHold: this.handlers.onQuestionHold,
      onQuestionFocus: this.handlers.onQuestionFocus,
      onQuestionClose: this.handlers.onQuestionClose,
      onQuestionResume: this.handlers.onQuestionResume,
      onPlanDecision: this.handlers.onPlanDecision,
      onExitPlanMode: this.handlers.onExitPlanMode,
      onTeamMode: this.handlers.onTeamMode,
      onGoalAction: this.handlers.onGoalAction,
      onPlanPreview: this.handlers.onPlanPreview,
      onPlanReviewMounted: this.handlers.onPlanReviewMounted,
      onOpenCompaction: this.handlers.onOpenCompaction,
      onBrowsePlugins: this.handlers.onBrowsePlugins,
      onCreatePlugin: this.handlers.onCreatePlugin,
      onPlanResume: this.handlers.onPlanResume,
      onArtifactFile: this.handlers.onArtifactFile,
      onReferenceFileAction: this.handlers.onReferenceFileAction,
      onArtifactAction: this.handlers.onArtifactAction,
      onChanges: this.handlers.onChanges,
      title: this.paneTitle(),
      sessionDirectory: this.sessionDirectory,
      workspaceDirectory: this.workspaceDirectory,
      localSessionHost: this.localSessionHost,
      pluginLaunchUrl: this.pluginLaunchUrl,
      onOpenPluginCommandMenu: this.handlers.onOpenPluginCommandMenu,
      draft: this.paneDraft(), draftSessionId: this.draftSessionId,
      appearance: this.appearance, typography: this.paneTypography(), locale: this.locale,
      referenceOffer: this.paneReferenceOffer(),
      attachments: this.paneAttachments(),
      onAddAttachment: this.handlers.onAddAttachment,
      onDropAttachments: this.handlers.onDropAttachments,
      onPasteAttachments: this.handlers.onPasteAttachments,
      onOpenImage: this.handlers.onOpenImage,
      onLink: this.handlers.onLink,
      onRemoveAttachment: this.handlers.onRemoveAttachment,
      busy: this.busy,
      commandError: this.commandError,
      menuOptions: this.menuOptions,
      onDraft: this.handlers.onDraft,
      composerPromptAllowed: this.composerPromptAllowed,
      composerCancelAllowed: this.composerCancelAllowed,
      composerUploadAllowed: this.composerUploadAllowed,
      composerIntentAllowed: this.composerIntentAllowed,
      sendNotice: this.sendNotice,
      sendNoticeKey: this.sendNoticeKey,
      sendProblem: this.sendProblem,
      hostStartupSendNotice: this.hostStartupSendNotice,
      sendCancelVisible: this.sendCancelVisible,
      onSendCancel: this.handlers.onSendCancel,
      composerActionAllowed: this.handlers.composerActionAllowed,
      onSend: this.handlers.onSend,
      onInputRightSubmit: this.handlers.onInputRightSubmit,
      onQueueAction: this.handlers.onQueueAction,
      onSteerQueue: this.handlers.onSteerQueue,
      onLoadModels: this.handlers.onLoadModels,
      onModelsSettings: this.handlers.onModelsSettings,
      onPluginDetails: this.handlers.onPluginDetails,
      onLoadCommands: this.handlers.onLoadCommands,
      onLoadSkills: this.handlers.onLoadSkills,
      onCommand: this.handlers.onCommand,
      onSelectModel: this.handlers.onSelectModel,
      onSlashPermission: this.handlers.onSlashPermission,
      onStop: this.handlers.onStop,
      stopping: this.stopping,
      onContinue: this.handlers.onContinue,
      onEarlier: this.handlers.onEarlier,
      onWeb: this.handlers.onWeb,
      onCordisWeb: this.handlers.onCordisWeb,
      copyingTranscript: this.copyingTranscript,
      exportingLog: this.exportingLog,
      choosingFeedback: this.choosingFeedback,
      forking: this.forking,
      replyForkAllowed: this.replyForkAllowed,
      onFork: this.handlers.onFork,
      onSessionFeedback: this.handlers.onSessionFeedback,
      onWarmFeedback: this.handlers.onWarmFeedback,
      onReplyRating: this.handlers.onReplyRating,
      onCopyTranscript: this.handlers.onCopyTranscript,
      onExportLog: this.handlers.onExportLog,
      filesOpen: this.filesOpen,
      rightDockOpen: this.rightDockOpen,
      timelineOpen: this.timelineOpen,
      timelineRoot: this.timelineRoot,
      timelineDecimals: this.timelineDecimals, timelineSegmented: this.timelineSegmented,
      onTimelineDockToggle: this.handlers.onTimelineDockToggle,
      onTimelineDockRemove: this.handlers.onTimelineDockRemove,
      onTimeline: this.handlers.onTimeline,
      onRightDock: this.handlers.onRightDock,
      onFiles: this.handlers.onFiles,
      terminalOpen: this.terminalOpen,
      onTerminal: this.handlers.onTerminal,
      onPermission: this.handlers.onPermission
    })
  }
}

@Entry({ useSharedStorage: true })
@Component
struct DesktopWorkspace {
  @StorageProp('dshHostLaunchUrl') @Watch('onHostChanged') private hostUrl: string = '';
  @StorageProp('dshSystemDirectoryHostOrigin') @Watch('refreshDirectoryAccess')
  private directoryHostOrigin: string = '';
  @LocalStorageProp('dshExternalDirectoryOrigin') @Watch('closeExternalDirectory')
  private externalDirectoryHost: string = '';
  @State private externalDirectoryOwner: boolean = false;
  @State private externalDirectoryVisit: number = 0;
  private externalDirectorySerial: number = 0;
  @State private securityHealthy: boolean = false;
  @State private securityVisit: number = 0;
  private securityProbe?: RpcCancellation;
  private securitySerial: number = 0;
  private securityFocusTimer: number = -1;
  private securityRetry: number = -1;
  private readonly chatImportObservers: Set<() => void> = new Set<() => void>();
  private chatImportInstalled: boolean = false;
  private chatImport?: DesktopChatImportSession;
  private chatImportRequest?: RpcCancellation;
  private chatImportSerial: number = 0;
  private chatImportId: number = -1;
  private chatImportFocusTimer: number = -1;
  private externalDirectoryReturnFocus: string = '';
  private externalDirectoryFocusTimer: number = -1;
  private landingDirectoryScope?: DesktopWorkspaceFolderScope;
  private heroWorkspaceScope?: DesktopHeroWorkspaceScope;
  private heroWorkspaceSerial: number = 0;
  /**
   * 第三方原版设置分区目录（`id\u0001label` 的行格式）。
   *
   * 【为什么走 AppStorage】清单只有设置里的插件面（`mode=settings`）读得到，而导航在
   * `SettingsPane` 里画；用 AppStorage 一处写、两处读，避免把目录穿四层 props。
   * 本页负责按宿主 origin 持久化，冷启时先读回来让导航直接有条目。
   */
  @StorageProp('dshPluginSettingsSections') @Watch('onPluginSectionsMirrored') private pluginSectionsJson: string = '';
  /**
   * 冷启目录自举是否收尾。
   *
   * 目录只有插件面读得到；新装 / 换宿主时本地还没有目录，就在角落里挂一个 1×1 的
   * 原版设置面读一份，避免"第一次打开设置看不到第三方分区、得先进插件接口"。
   * 收尾不是"报到一次"：插件客户端的 settings.section 陆续注册，慢插件晚到，
   * 第一次报到的是半份目录（真机实测 3 个只拿到 2 个）。
   */
  @State private pluginCatalogBootstrapDone: boolean = false;
  /**
   * 冷启自举的放行闸。
   *
   * 目录面是第二个 Web 页面，和首帧抢线程会拖慢启动（实测首屏 +0.5 秒）；
   * 所以 ready 之后先让首帧与首段对话落定，再把自举面放出来。设置壳开着时不受此闸限制。
   */
  @State private pluginCatalogBootstrapArmed: boolean = false;
  private pluginBootstrapArmedOnce: boolean = false;
  /** 自举面收尾计时器：每报到一次就往后推，静默满 4 秒才算读完。 */
  private pluginBootstrapSettleTimer: number = -1;
  /**
   * R27-1：设置共享设置面（C）是否已在场并回报预检（目录 / 侧栏槽 / Forge / 域注册表）。
   * 在场期间不挂载目录自举面 A；C 撤下 / 缺席时由兜底窗口恢复 A，目录不会长时间为空。
   */
  @State private settingsSharedProbePresent: boolean = false;
  /** R27-1：共享设置面缺席兜底已放行（A 恢复挂载）。 */
  @State private settingsSharedProbeFallback: boolean = false;
  /** R27-1：共享设置面是否已回报过目录（关设置时据此收尾 A，避免关闭后又冷启整页）。 */
  private settingsSharedProbeReported: boolean = false;
  /** R27-1：共享设置面缺席兜底 / 掉落接管定时器（-1 = 空闲）。 */
  private settingsSharedProbeFallbackTimer: number = -1;
  /** R27-1：登记给 DesktopNativePluginSurface 模块桥的只读接收器（页面销毁时注销）。 */
  private settingsSharedProbeSink: DesktopSettingsSharedProbeSink | undefined = undefined;
  /**
   * R25-7 零第三方硬门禁：是否存在可能向原版 WebUI 槽位贡献内容的客户端插件。
   *
   * 口径来自宿主真实清单 `pluginManager/listBundles`：已启用的非 stock 随包 bundle
   * （第三方已安装 / 官方可选或连接器；排除随主 WebUI 内置的 stock 核心 bundle）。
   * 未知 / 清单读取失败时保守放行（true）；已知零贡献时恒 false —— 所有原版整页宿主
   * 与轮询都不挂载。插件安装 / 启停后由 onPluginManagerChanged 重查并当场恢复。
   */
  @State private compatibleClientPlugins: boolean = false;
  /**
   * R39-2：真实清单确认存在第三方兼容插件（manifest 权威读数或 legacy `listBundles` 成功读数）。
   * legacy RPC 失败 / 超时保守 fail-open 只把 compatibleClientPlugins 置真以保留功能 UI 可达；
   * 隐藏 C / overlay 预热必须以本信号为硬门禁，避免真实零第三方设备在 RPC 失败时误预热整份 C。
   */
  private compatibleClientPluginsConfirmed: boolean = false;
  /** R39-2：单次 acceptCompatibleClientPlugins 调用的真实清单确认口径（默认 true；仅 legacy 失败 fail-open 前置 false）。 */
  private compatibleAcceptConfirmed: boolean = true;
  /** R40-1：同一宿主真实清单 RPC 在途去重（link-ready / onReady / 回前台多触发复用同一请求，不重复翻代次）。 */
  private compatibleManifestRequestPending: boolean = false;
  private compatibleManifestRequestData?: DesktopWorkspaceData = undefined;
  private compatibleManifestRequestHost: string = '';
  /** R40-1：预热时序日志相对页面 aboutToAppear 的毫秒数（bounded 数值；不打印 URL / 凭据 / 用户数据）。 */
  private prewarmTimingOrigin: number = 0;
  /** 清单查询代数：换宿主 / 新查询作废旧读数，避免慢响应把旧结论写回来。 */
  private compatibleClientPluginsGeneration: number = 0;
  /**
   * R29-1（M2）：表面清单 rev+release 缓存状态机。
   * · surfaceCacheValidated=true ⇒ 本宿主已按清单 rev+release 校验过（命中缓存 / 完成一轮刷新 / 零第三方）：
   *   稳态下隐藏整页探针（A 自举目录面、P 整壳探针与 inspector）一律不挂 → 隐藏整页 0；
   * · surfaceManifestKnown=false ⇒ 宿主无清单 RPC（旧宿主 / 超时 / 坏载荷）：完整保留 R25-7 / R27-1 旧路径，不写缓存。
   */
  @State private surfaceCacheValidated: boolean = false;
  private surfaceManifestKnown: boolean = false;
  private surfaceManifestHasThirdParty: boolean = false;
  /** 清单 clientEntries 含官方实验 inspector → P 保留预检（不因缓存命中摘掉检查器）。 */
  private surfaceManifestHasInspector: boolean = false;
  private surfaceManifestRev: string = '';
  private surfaceReleaseKey: string = '';
  /** 内存中的本次缓存记录（诊断 / 覆盖重写）。 */
  private surfaceCacheRecord: DesktopSurfaceCacheRecord | undefined = undefined;
  /** 刷新轮：roundId>0 表示一轮刷新进行中（未命中后恰好一轮）。 */
  private surfaceRoundSerial: number = 0;
  private surfaceRoundId: number = 0;
  private surfaceRoundSettings: DesktopSurfaceProbeReport | undefined = undefined;
  private surfaceRoundShell: DesktopSurfaceProbeReport | undefined = undefined;
  private surfaceRoundSettleTimer: number = -1;
  private surfaceRoundDeadlineTimer: number = -1;
  /** R31-1（R30-2 #3）：超时 / 不完整轮的补轮定时器与已用次数（-1 = 空闲）。 */
  private surfaceRoundRetryTimer: number = -1;
  private surfaceRoundRetryCount: number = 0;
  /**
   * R235-P3：P 整壳探针报到完成 + 静默窗结束后整棵卸载（不 enabled(false)、不遮罩假装）。
   * 新一轮 / 换宿主 / 插件启停升级 / 回前台重新武装；inspector 清单在途期间保持挂载。
   */
  @State private shellProbeSettled: boolean = false;
  private shellProbeSettleTimer: number = -1;
  /** 清单不可用后的一次性延迟重试（每条 refresh 链最多 1 次）。 */
  private surfaceManifestRetryTimer: number = -1;
  private surfaceManifestRetryUsed: boolean = false;
  /** 域注册表镜像（与 AppStorage 双键同值；covered=false = 未知 / 失效）。 */
  private surfaceDomainMirror: string = '';
  private surfaceDomainMirrorCovered: boolean = false;
  @StorageProp('dshHostBootError') @Watch('onDirectWorkspaceHostError') private hostError: string = '';
  @LocalStorageLink('dshDesktopWorkspaceActive') private active: boolean = false;
  @LocalStorageLink('dshDesktopWorkspaceId') private workspaceId: string = '';
  @LocalStorageLink('dshDesktopSessionId') @Watch('onPluginShellSessionChanged') private sessionId: string = '';
  // 会话子窗（通知/多窗口打开）的启动目标：由 EntryAbility 写入本窗 LocalStorage，选中后清空。
  @LocalStorageProp('dshStartupMainWindow') private startupMainWindow: boolean = true;
  @LocalStorageLink('dshDesktopSelectionHost') private selectionHost: string = '';
  @LocalStorageProp('dshDesktopStartupLocalOrigin') @Watch('onStartupLocalOriginChanged')
  private startupLocalOrigin: string = '';
  @LocalStorageProp('dshDesktopStartupLocalScope') @Watch('onStartupLocalScopeChanged')
  private startupLocalScope: string = '';
  @LocalStorageProp('dshDesktopDirectWorkspaceLease') @Watch('onDirectWorkspaceLeaseChanged')
  private directWorkspaceTicket: number = 0;
  private directWorkspaceEpoch: DesktopDirectWorkspaceEpoch = new DesktopDirectWorkspaceEpoch();
  private directWorkspaceRead?: DesktopDirectWorkspaceData;
  private directWorkspaceSelection: string = '';
  private directWorkspaceReadLease?: DesktopDirectWorkspaceLease;
  private directWorkspaceTakeover?: DesktopDirectWorkspaceBodyHandoff;
  private directWorkspaceHandoffTimer: number = -1;
  @State private directWorkspacePreview?: DesktopWorkspaceResumeSnapshot = undefined;
  @State private directWorkspaceTranscript?: DesktopDirectTranscript = undefined;
  private directWorkspaceExpansion?: DesktopDirectTranscriptExpansion;
  private directConversationPosition?: DesktopDirectConversationPosition;
  private directHandoffPosition?: DesktopDirectConversationPosition;
  @State private directConversationVisible: boolean = false;
  @State private directHandoffVisible: boolean = false;
  private directWorkspacePainted: boolean = false;
  private directConversationPainted: boolean = false;
  @State private localWorkspaceResume?: DesktopWorkspaceResumeSnapshot = undefined;
  private localResumeBootstrap?: DesktopWorkspaceResumeSnapshot;
  @State private landingPreview?: DesktopLandingPreview = undefined;
  @State private landingPublication: boolean = false;
  @State private localWorkspaceResumePage: string = 'session';
  @State private localResumeRequestedSession: string = '';
  /*
   * Seed lane: before the host publishes its own tree, the cold read is rendered
   * by the real sidebar rows and the real conversation pane. `seedSelection`
   * only overrides which seed row is open; the selection intent itself still
   * travels through localResumeRequestedSession so the live path consumes it.
   */
  @State private seedSelection: string = '';
  private seedRetained?: DesktopWorkspaceResumeSnapshot;
  private seedModel?: DesktopWorkbenchSeed;
  private seedModelSource?: DesktopWorkspaceResumeSnapshot;
  private seedConversation?: DesktopConversationSnapshot;
  private seedConversationSource?: DesktopWorkbenchSeed;
  private seedConversationTitle: string = '';
  private seedGroupsSource?: DesktopWorkbenchSeed;
  private seedGroupsCache?: DesktopWorkspaceGroup[];
  /*
   * Temporary draft buffer for a target the host has not confirmed yet. It is
   * replaced (not mutated) so the composer's `draft` prop re-evaluates, and it is
   * handed over to `DesktopComposerDraftStore` once the target session is listed.
   */
  @State private seedDrafts: Map<string, DesktopComposerDraft> = new Map<string, DesktopComposerDraft>();
  private localResumeRequestedOrigin: string = '';
  private localResumeRequestedScope: string = '';
  private localResumeRequestedVersion: number = 0;
  private localResumeVerifiedHostUrl: string = '';
  private localResumeAuthenticatedUrl: string = '';
  private localResumeSavedSession: string = '';
  private localResumeSavedWorkspace: string = '';
  private localResumeStored: boolean = false;
  private localResumeStoredChecked: boolean = false;
  private localResumeAccountRevoked: boolean = false;
  private localResumeSaveTimer: number = -1;
  private resumeGroupsCache?: DesktopWorkspaceResumeGroupsCache = undefined;
  private resumeSnapshotCache?: DesktopWorkspaceResumeSnapshotCache = undefined;
  private lastSavedResumeSnapshot?: DesktopWorkspaceResumeSnapshot = undefined;
  private localResumeStart: number = 0;
  private localResumePreviewWorkspaceLogged: boolean = false;
  private localResumePreviewConversationLogged: boolean = false;
  private localResumeLiveWorkspaceLogged: boolean = false;
  private localResumeLiveConversationLogged: boolean = false;
  private savedSessionId?: string;
  @LocalStorageLink('dshDesktopWebHandoff') private webHandoff: string = '';
  @LocalStorageLink('dshDesktopNativeHandoff') private nativeHandoff: string = '';
  // 桌面强制 MAIN 启动的窗口级交付槽位：EntryAbility 写，这里读后清空。
  // @Watch 不会在初始值上触发，冷启动另在 aboutToAppear 里显式消费一次。
  @LocalStorageLink('dshDesktopLaunchRequest') @Watch('onDesktopLaunchRequestChanged')
  private desktopLaunchRequest: string = '';
  /** 权威数据未就绪时的最新请求（latest pending wins）。 */
  private pendingDesktopLaunch: DesktopLaunchRequest | undefined = undefined;
  @LocalStorageLink('dshDesktopContinueRequest') @Watch('onDesktopContinueChanged')
  private desktopContinueRequest: string = '';
  @LocalStorageLink('dshDesktopContinueTitle') private desktopContinueTitle: string = '';
  private continueRequestSerial: number = -1;
  @LocalStorageLink('dshDesktopScheduleLauncherPinned') private scheduleLauncherPinned: boolean = true;
  private nativeSelectionVersion: number = 0;
  @State private cordisRestore?: DesktopCordisRestoreRequest = undefined;
  @State private scheduleRestore?: DesktopScheduleLocation = undefined;
  /** 会话 id → 名下 active 自动化任务条数（侧栏行标记 / 行描述共用）。 */
  @State private scheduleSessionTaskCounts: Map<string, number> = new Map<string, number>();
  private cordisRestoreId: number = 0;

  @State private visibleGroups: DesktopWorkspaceGroup[] = [];
  private readonly flatSessions: DesktopFlatSessionsSource = new DesktopFlatSessionsSource();
  private sidebarSessionLookupSource?: SessionListItem[];
  private sidebarSessionLookup = new Map<string, SessionListItem>();
  /** visibleGroups 数组引用对应的 id 索引；侧栏行构建时不再线性 find。 */
  private visibleWorkspaceSource?: DesktopWorkspaceGroup[];
  private visibleWorkspaceLookup = new Map<string, DesktopWorkspaceGroup>();
  /** SessionRow 单次构建内 sessionRowReveal 被调用 7 次：同输入复用上一次结果，避免重复分配/查表。 */
  private revealCacheValue?: DesktopSidebarRowReveal;
  private revealCacheId: string = '';
  private revealCacheArchived: boolean = false;
  private revealCacheBlank: boolean = false;
  private revealCacheHoverPointer: boolean = false;
  private revealCacheHovered: string = '';
  private revealCacheFocused: string = '';
  private revealCacheKeyboard: boolean = false;
  private revealCacheMenu: string = '';
  private revealCacheHoverCard: string = '';
  private revealCachePinned?: string[];
  private revealCachePending?: Map<string, DesktopSidebarPending>;
  private revealCacheAccess: number = -1;
  /* 行级 reveal 基底缓存：hover 变化时各行只重算 hover/焦点/菜单，不再逐行重查 pinned / 授权。 */
  private revealBaseCache?: Map<string, DesktopWorkspaceRevealBase> =
    new Map<string, DesktopWorkspaceRevealBase>();
  private revealBaseValid: boolean = false;
  private revealBasePinned?: string[] = undefined;
  private revealBasePending?: Map<string, DesktopSidebarPending> = undefined;
  private revealBaseAccess: number = -1;
  private revealBaseHoverPointer: boolean = false;
  /* 侧栏分区派生缓存：visibleGroups / 分组模式 / 展开集 / 搜索态任一变化才重建。 */
  private sidebarSectionsValid: boolean = false;
  private sidebarSectionsSource?: DesktopWorkspaceGroup[] = undefined;
  private sidebarSectionsGrouping: DesktopSessionGrouping = DesktopSessionGrouping.WORKSPACE;
  private sidebarSectionsExpanded?: string[] = undefined;
  private sidebarSectionsSearch: boolean = false;
  private sidebarSectionsCache: DesktopSidebarSection[] = [];
  @State private sidebarPanelMenuOpen: boolean = false;
  @State private scheduleLauncherHover: boolean = false;
  @State private scheduleLauncherFocus: boolean = false;
  @State private schedulePinFocus: boolean = false;
  @State private scheduleMouseInput: boolean = false;
  @State private expandedIds: string[] = [];
  @State private sidebarGrouping: DesktopSessionGrouping = DesktopSessionGrouping.WORKSPACE;
  @State private sidebarOrdering: DesktopSessionOrdering = DesktopSessionOrdering.UPDATED;
  private manualOrders: Map<string, string[]> = new Map<string, string[]>();
  private sidebarExpansionLoaded: boolean = false;
  @State @Watch('onSidebarCollapsedChanged') private sidebarCollapsed: boolean = false;
  @State private originalSkinArtwork: DesktopOriginalSkinArtwork = { swag: '', corner: '', composerLace: '' };
  /** 当前是否因为窗口太窄而被自动收起；窗口变宽时按用户上次的手动选择恢复。 */
  @State private sidebarAutoCollapsed: boolean = false;
  /** 用户拖出来的侧栏宽度；0 表示还没拖过，按窗口比例自适应。 */
  @State private sidebarUserWidth: number = 0;
  @State private sidebarGripHover: boolean = false;
  @State private sidebarResizing: boolean = false;
  private sidebarDragStart: number = 0;
  private sidebarManualCollapsed: boolean = false;
  /** 收起第一段：整列内容在冻结宽度上淡出（对应 WebUI .fading > * 的 150ms opacity 过渡）。 */
  @State private sidebarFading: boolean = false;
  /** 收起第二段：图标轨道相对轨道右缘的横向吸附位移，落布局点后从 49 归位到 0。 */
  @State private sidebarRailLift: number = 0;
  /** 收起开始 150ms 后落布局点的定时器。 */
  private sidebarFadeTimer: number = -1;
  /** 落布局点后再等一帧才启动轨道入场的定时器。 */
  private sidebarRailTimer: number = -1;
  private sidebarAnimating: boolean = false;
  /** 正在进行的收展动画要去向的目标收起态；用于重复触发时判断忽略还是先收敛。 */
  private sidebarAnimTarget: boolean = false;
  /**
   * 收展动画期间内容的布局宽度；0 表示跟随轨道（稳定态）。
   * 冻结在展开宽度时，宽度过渡只改变裁切区域、宽内容不再逐帧按新宽度重排——文字被挤成
   * 竖排与逐帧重新测量都出在这里（WebUI 同样冻结 lastWideWidth + overflow 裁切）。
   */
  @State private sidebarContentWidth: number = 0;
  /** 侧栏轨道宽度与拖拽手柄独立成状态：动画中它由 t=0 起的 300ms 过渡驱动，不与子节点切换绑定。 */
  @State private sidebarTrackWidth: number = 280;
  @State private sidebarHandleWidth: number = SIDEBAR_HANDLE_WIDTH;
  @State private sidebarWidth: number = 280;
  /**
   * 普通平板窄窗（<1024）官方抽屉是否展开。仅 `tabletNarrowDrawer()` 为真时受控；
   * 抽屉默认收起，由 leading 侧栏钮 / 把手打开，遮罩点击、BACK、ESC 或选定会话后关闭。
   */
  @State private sidebarDrawerOpen: boolean = false;
  /**
   * 侧栏页脚投影的实测高度（vp，0 = 槽位没有第三方内容）。由 `DesktopNativePluginSurface`
   * 的 `onFooterHeight` 回填：侧栏在账号行之上让出同高空间，投影层本身绝对定位在这一段里。
   */
  @State private sidebarFooterHeight: number = 0;
  /** assistant-render 正文槽注册计数（0 = 无注册）。由会话视图面的 `onChatBodySlots` 回填，切会话复位 0。 */
  @State private chatBodySlotCount: number = 0;
  @State private defaultDockWidth: number = 340;
  @State private rightDock: DesktopDockLayout = emptyDesktopDock();
  @State private dockDragWidth: number = 0;
  @State private dockDragFraction: number = 0;
  @State private dockGripHover: number = 0;
  @State private dockDropCue: string = '';
  @State private dockDragTitle: string = '';
  @State private dockDragX: number = 0;
  @State private dockDragY: number = 0;
  @State private floatPreview: DesktopDockRect | undefined = undefined;
  @State private floatGestureTab: string = '';
  private floatOrigin?: DesktopDockRect;
  private dockBounds?: Area;
  private workbenchBounds?: Area;
  private sessionContentBounds?: Area;
  @State private sessionDrag?: DesktopSessionDrag = undefined;
  @State private sessionDropPane: number = -1;
  @State private sessionInsertion?: DesktopSessionInsertion = undefined;
  private sidebarListBounds?: Area;
  @State private workspaceDragId: string = '';
  @State private workspaceDragTitle: string = '';
  @State private workspaceDropCue?: DesktopWorkspaceDropCue = undefined;
  private workspaceDropBands: DesktopWorkspaceDropBand[] = [];
  private readonly workspaceHeaderBounds: Map<string, Area> = new Map<string, Area>();
  private readonly sessionRowBounds: Map<string, Area> = new Map<string, Area>();
  private readonly sidebarSessionMenuAnchors = new Map<string, Area>();
  private sidebarSessionMenuOrigin?: Area;
  private dockDrag?: DesktopDockTabTarget;
  private dockMiddlePress?: DesktopDockTabTarget;
  private dockPrimaryPress?: DesktopDockPrimaryPress;
  private dockDrop?: DesktopDockDrop;
  private dockPanActive: boolean = false;
  private readonly dockTabBounds = new Map<string, Area>();
  private readonly dockTabScrollers: Scroller[] = [new Scroller(), new Scroller()];
  private readonly dockTabViewports = new Map<number, Area>();
  @State private firstDockTabViewportWidth: number = 0;
  private readonly dockTabRevealPending = new Set<number>();
  private dockTabRevealPosted: boolean = false;
  private browserTabCount: number = 0;
  private readonly dockPaneBounds = new Map<number, Area>();
  private dockSessionId: string = '';
  private dockResizeStart: number = 0;
  private dockResizeSession: string = '';
  private readonly docks = new Map<string, DesktopDockLayout>();
  private readonly dockPageRefreshes = new Map<string, () => boolean>();
  private readonly pressedDockShortcuts = new Set<number>();
  private readonly pressedOpenLocalKeys = new Set<string>();
  @State private workspaceOpenInAppBusy?: DesktopWorkspaceData = undefined;
  private readonly pressedFontSizeKeys = new Set<string>();
  // 双主键（前缀序列）在本窗口只有这一个 tracker：root、pane 容器、终端、浏览器都把它交给同一实例，
  // 由它按事件时间戳缓存配对；谁先看到事件都不会配出两套状态。
  private readonly shortcutChordTracker = new DesktopShortcutChordTracker();
  // 同一条双主键命令在一次按下周期里只执行一次（tracker 保证取键幂等，不保证消费幂等）。
  private deliveredChordEvent: string = '';
  private readonly shownPlanReviews: Set<string> = new Set<string>();
  @State private searchOpen: boolean = false;
  @State private query: string = '';
  private searchFocusRevision: number = 0;
  @State private selectedWorkspaceTitle: ResourceStr = '';
  @State @Watch('refreshSettingsSurface') private appearance: string = 'system';
  @StorageProp('dshAppliedPalette') @Watch('onAppliedPalette') private appliedPalette: string = '';
  /**
   * 切深浅色时的整窗快照遮罩。
   *
   * 系统自己切深浅色没有给三方应用留动画；工作台把切换前的一帧快照盖在最上层，
   * 颜色切完后在 260ms 内淡出，视觉上就是“旧界面化开成新主题”，与系统设置页
   * 的切换手感一致。`snapshotSync()` 取的是**上一帧**，所以必须在 `appearance`
   * 与 `setColorMode` 生效之前抓图（见 launchAppearance）。
   */
  @State private themeFadePixel?: image.PixelMap = undefined;
  @State private themeFadeOpacity: number = 0;
  private themeFadeEpoch: number = 0;
  private appearanceUnsubscribe?: () => void;
  @State private typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @State private shortcutsOpen: boolean = false;
  @State private shortcutBindings: DesktopShortcutRow[] = desktopShortcutRows([]);
  @State private terminalCreateRequest?: DesktopTerminalLaunchRequest = undefined;
  @State @Watch('publishWindowTitle') private selectedTitle: ResourceStr = '';
  @State private selectedSessionDirectory: string = '';
  @State private referenceOffer: DesktopFileReferenceOffer | undefined = undefined;
  @State @Watch('onPluginShellHostReadyChanged') private ready: boolean = false;
  @State private error: string = '';
  @State private switching: boolean = false;
  // Nonreactive guard for the native draft-switch prompt; no rendering change while it is up.
  private webSwitchConfirming: boolean = false;
  @State @Watch('publishWindowTitle') private settingsOpen: boolean = false;
  private settingsSurface?: ComponentContent<DesktopSettingsSurfaceParams>;
  /**
   * R28-1：设置面工作台级保活池。关闭设置后暂存同一份 ComponentContent（暖 ArkWeb），
   * 30–60s 内重开直接复挂（attach / loadUrl = 0）；超时 / 后台 / 换宿主 / 插件变更 / 零第三方 /
   * 内存压力立即释放。实际释放由 disposeOverlayContent 统一在框架 detach 后销毁。
   */
  private settingsSurfacePool: DesktopSettingsSurfacePool = new DesktopSettingsSurfacePool();
  /** R28-1：插件启停 / 升级代次（插件管理器回调递增；保活池按代次失效，不把旧插件目录带进新设置）。 */
  private settingsPoolPluginRevision: number = 0;
  /** R28-1：保活暖实例重开时的分区选择命令序列号（单调递增，SettingsPane 防重放）。 */
  private settingsPoolCommandSerial: number = 0;
  /** R28-1：内存压力监听回调 id（-1 = 未注册 / 不可用；页面销毁时注销）。 */
  private settingsPoolMemoryCallbackId: number = -1;
  /**
   * R37-1 / R38-1：页面树设置 overlay 状态机（R32-3 E1 + E2：可见态承载 + opacity(0) 空闲预热 / 停放）。
   *
   * `idle` →（真实第三方兼容清单 + 就绪 / 可见 + 空闲 1.2s）→ `prewarm`（opacity 0 保持挂载 / 布局，
   * 根层不可命中 / 不可聚焦 / 不读屏、非模态隔离；SettingsPane 内 R26-1 900ms 预热加载同一份 C）
   * → 首开复用同一 overlay / 同一 C → `open` → `closing` → 满足 R28 闸门则 `parked`（原位 opacity 0
   * 停放 45s，停表 / 停轮询信号保持 true）超时 / 释放条件卸载回 `idle`，否则直接卸载回 `idle`。
   * 关闭 / 释放 / 销毁时所有定时器按序号作废，晚到回调不复活 overlay。默认开关（VISIBLE_OVERLAY /
   * OVERLAY_PREWARM）为 true；任一置 false 或打开异常 / 状态不满足时安全回退既有 bindSheet（单 C）。
   */
  @State private settingsOverlayMounted: boolean = false;
  @State private settingsOverlayShown: boolean = false;
  @State private settingsOverlayClosing: boolean = false;
  @State private settingsOverlayParamsRevision: number = 0;
  @State private settingsOverlayCompact: boolean = false;
  @State private settingsOverlayWidth: number = 824;
  @State private settingsOverlayHeight: number = 800;
  private settingsOverlayState: 'idle' | 'prewarm' | 'open' | 'closing' | 'parked' = 'idle';
  private settingsOverlayBridge: DesktopSettingsOverlayBridge = new DesktopSettingsOverlayBridge();
  private settingsOverlayParams?: DesktopSettingsSurfaceParams = undefined;
  private settingsOverlayCloseTimer: number = -1;
  private settingsOverlayCloseSerial: number = 0;
  /** R38-1：opacity(0) 空闲预热定时器 / 序号（防晚到回调；开门 / 释放 / 销毁清掉）。 */
  private settingsOverlayPrewarmTimer: number = -1;
  private settingsOverlayPrewarmSerial: number = 0;
  /** R38-1：关闭后原位透明停放 45s 超时定时器 / 序号（等效 R28-1 暖池 TTL）。 */
  private settingsOverlayParkTimer: number = -1;
  private settingsOverlayParkSerial: number = 0;
  /** R38-1：预热 / 停放 C 的宿主 / owner / 插件代次快照（复用与停放闸门与 R28 暖池同口径）。 */
  private settingsOverlayHostUrl: string = '';
  private settingsOverlayOwnerEpoch: number = -1;
  private settingsOverlayPluginRevision: number = -1;
  /** R38-1：本轮打开期间被释放条件作废（关闭收口不得再停放，改为卸载）。 */
  private settingsOverlayPoisoned: boolean = false;
  private remoteFeedback?: DesktopRemoteFeedback;
  private remoteFeedbackAccess?: DesktopRemoteFeedbackAccess;
  @State private remoteFeedbackNotices: DesktopRemoteFeedbackNotice[] = [];
  @State private terminalCloseFailures: DesktopTerminalCloseFailure[] = [];
  private settingsSurfaceSize?: DesktopSettingsSize;
  private settingsSizing: boolean = false;
  private settingsSurfaceReady: boolean = false;
  private settingsOwnerEpoch: number = 0;
  private settingsClosing: boolean = false;
  private settingsSection: string = 'settings.general';
  private startupPage?: DesktopNativeDestination;
  private startupPageScope: string = '';
  private startupPageSelection: number = 0;
  /**
   * 冷启要回到的设置分区（空串表示不回到设置）。
   *
   * 启动接管流程会先开工作区，设置页的恢复因此要自己在 ready 之后再补一拍：
   * 只认本次启动读到的那一页，消费即清空，用户先点过别处（版本变了）就不抢。
   */
  private startupSettingsSection: string = '';
  /**
   * 本次启动是否带显式目标（深链 / 快捷方式 / 卡片 / Web 交接）。
   *
   * 有显式目标时设置页恢复要让路：那是用户明确要打开的页面，不能拿上次的设置页去抢。
   */
  private startupHadExplicitDestination: boolean = false;
  /**
   * 用户主动关设置壳的次数。
   *
   * 启动收尾（账号引导到达）会关掉设置壳，时刻还不固定；补开时要靠这个计数分清
   * 「是启动流程关的」还是「用户自己关的」，后者绝不补开。
   */
  private settingsUserCloseEpoch: number = 0;
  private earlyGeneralPage?: DesktopNativeDestination;
  private settingsClosingByUser: boolean = false;
  private settingsRestoreVersion: number = 0;
  private rememberedPlugin?: DesktopPluginLocation;
  private rememberedSchedule?: DesktopScheduleLocation;
  private settingsOpeningPlugins: boolean = false;
  private settingsWebSection: string = '';
  /**
   * 设置「兼容模式」分区点了哪个动作（`compat` / `default`）。
   * 与 `settingsWebSection` 同一个套路：bindSheet 关闭是异步的，先记意图，`settingsDismissed` 里再切页。
   */
  private settingsWebIntent: string = '';
  @State @Watch('onPanelChanged') private panel: string = 'session';
  /**
   * 主区承载 **cordis 插件自定义客户端页**时的定向键（pluginId）。
   *
   * 非空 ⇒ 主区那份 `main-panel` 只认这个插件客户端半包（`dyn/<pluginId>`）注册的面板；
   * 空串 ⇒ 保持原来的"插件面板目录第一条"行为。只在从 cordis 插件卡进入时写入，
   * 面板切换 / 关闭 / 换会话都由既有 `onPanelChanged` 与关闭回调清空。
   */
  @State private cordisPanelPlugin: string = '';
  @State private sidebarPanelTarget: string = '';
  @State private focusedPanelRow: string = '';
  /**
   * 原版插件**全局菜单**浮层的归属会话：非空即在工作台顶层挂载一份同源 ArkWeb 宿主，
   * 空串 = 未打开（组件整棵销毁，WebView 不常驻）。切会话 / 换宿主 / 面板切换都会清零。
   */
  @State private pluginShellSession: string = '';
  /** 全局插件浮层的宿主形态：默认原生菜单；点兜底控件后重挂成原版 React 菜单。 */
  @State private pluginShellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU;
  /**
   * 整壳槽位聚合探针回报的已注册模式（逗号分隔）；空串 = 此时九个槽都没有第三方注册。
   *
   * 九个槽位宿主都带完整 ArkWeb：未注册时一份都不挂，只有这一块 1×1 的探针在读台账。
   */
  @State private shellSlotModes: string = '';
  @State private shellBottomMeasured: number = 0;
  @State private inspectorRequested: boolean = false;
  @State private inspectorMeasured: boolean = false;
  @State private inspectorHeight: number = 0;
  private inspectorBlocked: boolean = false;
  private inspectorTimer: number = -1;
  private inspectorGeneration: number = 0;
  /**
   * 本次浮层锁定的原版菜单目标（`sessionHeader` / `session` / `workspace`）。
   * 点击侧栏行菜单或工作台头部那一刻生成，之后不随行标题 / 路径 / 当前会话漂移。
   */
  @State private pluginShellTarget: string = '';
  @State private pluginShellSerial: number = 0;
  @State private userBeforeDismissRequest: number = 0;
  @State private pluginShellTargetKind: string = '';
  /**
   * 用户消息四子槽（user-images / user-content / user-text / user-text-node）的宿主锚点：
   * 打开那一刻按消息节点 key 读取真实气泡矩形，之后只在滚动时重读；矩形缺失（气泡被
   * 虚拟化 / 滚出正文）即整棵浮层回收。其它模式恒为空，不参与定位。
   */
  @State private pluginShellUserAnchorId: string = '';
  @State private pluginShellUserRect?: DesktopUserSlotRect = undefined;
  @State private pluginShellUserProjection?: DesktopUserSlotProjection = undefined;
  @State private originalFileMenuOwner: string = '';
  @State private originalFileMenuSerial: number = -1;
  @State private originalFileMenuRows: DesktopNativePluginMenuItem[] = [];
  @State private originalFileMenuAction: string = '';
  @State private sidebarInlineMenuRows: DesktopNativePluginMenuItem[] = [];
  @State private sidebarInlineMenuBranch: string = '';
  @State private sidebarPluginMenuCards: DesktopSidebarPluginMenuCard[] = [];
  private sidebarPluginMenuRoot?: DesktopSubmenuRect;
  @State private sidebarInlineMenuSerial: number = -1;
  private sidebarInlineHoverTimer: number = -1;
  private sidebarInlineHoverId: string = '';
  @State private sidebarInlineLegacySerial: number = -1;
  @State private sidebarInlineSelectedSerial: number = -1;
  @State private sidebarInlineMenuAction: string = '';
  private pluginShellTargetId: string = '';
  private pluginShellTargetWorkspace: boolean = false;
  private pluginShellSourceOwner?: DesktopWorkspaceData;
  private pluginShellSourceHost: string = '';
  /** command-menu 浮层打开时锁定：输入区引导位，以及 pane 提供的原生草稿写回 / 键盘关闭回焦回调。 */
  @State private pluginCommandLeading: boolean = true;
  private pluginCommandDraftApply?: (kind: string, text: string, keepOpen: boolean) => boolean;
  private pluginCommandRestoreFocus?: () => void;
  /** R205 P1.1：贡献行发起时锁定候选行 id，由 command-menu 浮层既有 inlineMenuAction 一次性选择。 */
  @State private pluginCommandInlineAction: string = '';
  @State private pluginName: string = '';
  /** 非空时在主区插件面板之上叠一层"原版配置"（stock `plugins.bundle.config` 区块）。 */
  @State private pluginStockConfigBundle: string = '';
  @State private pluginLocation: DesktopPluginLocation = { kind: 'list', name: '', rowId: '' };
  private pluginTitle: string = '';
  private pluginDescription: string = '';
  @State private workspaceBusy: boolean = false;
  private workspaceFolderErrorScope?: DesktopWorkspaceFolderScope;
  private workspaceFolderErrorDialog: number = -1;
  private pendingWorkspaceOpen?: DesktopWorkspaceOpenNavigation;
  @State private forking: boolean = false;
  private pendingForkId: string = '';
  private pendingForkSource: string = '';
  private pendingNewSession?: DesktopNewSessionNavigation;
  @State private archivedIds: Set<string> = new Set<string>();
  @State private archiveFilter: DesktopArchiveFilter = DesktopArchiveFilter.HIDE;
  @State private archivedAccessRevision: number = 0;
  private readonly sessionRowAccess = new DesktopSessionRowAccess();
  @State private hoveredSessionRow: string = '';
  @State private focusedSessionRow: string = '';
  @State private menuSessionRow: string = '';
  /** 会话行按下态：与工作区行一致，底色铺满整行（含右侧置顶 / 归档 / 更多）。 */
  @State private pressedSessionRow: string = '';
  /**
   * 侧栏行内投影的锚点行：最近一次悬停 / 键盘聚焦的那一行（菜单开启的行不投影）。
   *
   * 卡贴在行下沿、会盖住下一行，所以指针从行挪到卡上时行悬停先丢——这里留一段
   * 宽容期（见 holdRowProjection / releaseRowProjectionSoon），卡自己的悬停回执也
   * 参与续期，否则卡会在能点到之前把自己收掉。
   */
  @State private rowProjectionAnchor: string = '';
  private rowProjectionHoldTimer: number = -1;
  /** 行内投影实测高度的归属会话与高度：只认当前目标行，换行／清空／错误即收回。 */
  @State private rowProjectionMeasuredSession: string = '';
  @State private rowProjectionMeasuredHeight: number = 0;
  @State private hoveredWorkspaceRow: string = '';
  @State private focusedWorkspaceRow: string = '';
  @State private menuWorkspaceRow: string = '';
  /** 工作区行按下态：底色铺在整行（含右侧更多 / 新建），按下时左右两段颜色一致。 */
  @State private pressedWorkspaceRow: string = '';
  /** Whole-window `@media (hover: hover)`, resolved by DesktopHoverPointer. */
  @State private hoverPointer: boolean = false;
  /** 顶栏/侧栏/坞条图标钮当前 hover 的控件 id（同一时刻只会有一个）。 */
  @State private hoveredChromeButton: string = '';
  /** 原生壳悬停提示：当前挂起或可见气泡的锚点 id（空串 = 无提示）。 */
  @State private chromeTipAnchor: string = '';
  @State private chromeTipVisible: boolean = false;
  @State private chromeTipLabel: ResourceStr = '';
  private chromeTipTimer: number = -1;
  private chromeTipShortcut: string = '';
  /** R243 会话行 HoverCard：800ms dwell 的挂起/可见会话 id（空串 = 无卡片）。 */
  @State private hoverCardSessionId: string = '';
  @State private hoverCardVisible: boolean = false;
  private hoverCardTimer: number = -1;
  @State private hoveredDockTabRow: string = '';
  @State private focusedDockTabButton: string = '';
  private dockTabFocusContinuation: number = 0;
  /** The last input was a real key, so focus counts as keyboard focus. */
  @State private keyboardModality: boolean = false;
  /** 侧栏行菜单的系统焦点框只在键盘导航时出现；指针打开的菜单一律不画。 */
  @State private sidebarMenuKeyboard: boolean = false;
  private sidebarFocusAtKeyDown?: string;
  private readonly onHoverPointer: (hover: boolean) => void = (hover: boolean): void => {
    this.hoverPointer = hover;
    if (!hover) {
      if (this.hoveredChromeButton) { this.hoveredChromeButton = ''; }
      if (this.hoveredDockTabRow) { this.hoveredDockTabRow = ''; }
      if (this.hoveredSessionRow) { this.hoveredSessionRow = ''; }
      if (this.hoveredWorkspaceRow) { this.hoveredWorkspaceRow = ''; }
      this.cancelChromeTip();
      this.releaseRowProjectionSoon();
    }
  };
  @State private sidebarRowContext?: DesktopSidebarRowContext = undefined;
  @State private sidebarApplicationBranch: number = -1;
  @State private sidebarApplicationBranchTop: number = 0;
  private sidebarRowContextSerial: number = 0;
  /** Serial of the popup holding keyboard-active focus with autoInactive disabled; -1 means none. */
  private sidebarRowActivationSerial: number = -1;
  private sidebarRowClose?: DesktopSidebarRowClose = undefined;
  private sidebarRowRestoreRevision: number = 0;
  @State private focusedWorkspaceMenu: string = '';
  private sidebarRowHold?: SidebarRowHold = undefined;
  private sidebarRowClick?: SidebarRowHold = undefined;
  private readonly sidebarContextKeys = new Set<number>();
  private sessionRowFocusRevision: number = 0;
  private workspaceRowFocusRevision: number = 0;
  private sessionRowAccessRequested: boolean = false;
  private archivedAccessGeneration: number = 0;
  private archivedAccessTimer: number = -1;
  private stopArchivedAccess?: () => void;
  private stopLinkWatch?: () => void;
  /** The host currently grants `directoryPicker/pick`; owner answers after its baseline. */
  @State private directoryAccessGranted: boolean = false;
  private directoryAccessGeneration: number = 0;
  @State private archiveRequest: DesktopArchiveRequest | undefined = undefined;
  @State private workspaceRemoval?: DesktopWorkspaceGroup = undefined;
  @State private workspaceRemovalPending: boolean = false;
  @State private workspaceRemovalProblem: ResourceStr = '';
  private workspaceRemovalDialog: number = -1;
  private workspaceRemovalVersion: number = 0;
  private workspaceRemovalCommitted: boolean = false;
  @State @Watch('onArchiveNoticeChanged') private archiveNotice: DesktopArchiveNotice | undefined = undefined;
  @State private archiveProblem: string = '';
  private archiveDialog: number = -1;
  private archiveDialogVersion: number = 0;
  private archiveNoticeTimer: number = -1;
  private announcedArchiveNotice: string = '';
  @State private pinned: string[] = [];
  @State private unreadSessions: Map<string, DesktopUnreadSession> = new Map<string, DesktopUnreadSession>();
  @State private runningSidebarChildren: Map<string, number> = new Map<string, number>();
  @State private sidebarPending: Map<string, DesktopSidebarPending> = new Map<string, DesktopSidebarPending>();
  /**
   * 侧栏槽位预检命中（15 个真实 `sidebar.*` 槽位中，当前确有第三方注册的那些）。
   * 只有这份清单里的槽位才挂投影 ArkWeb；未命中 / 清单为空时侧栏不创建任何 WebView。
   */
  @State private sidebarSlotHits: string[] = [];
  /**
   * 根 `sidebar` 槽的投影是否已真正就绪：只有它就绪才用根投影替代原生侧栏。
   * 未注册 / 加载中 / 失败恒为 false，原生侧栏照常承接，绝不因根命中而清空侧栏。
   */
  @State private sidebarRootSlotReady: boolean = false;
  /**
   * 面板行清单（同一份设置快照带回）：行本身由这份列表提供，逐行按 `panelId` 挂真实图标 /
   * 尾部投影；非空时不再叠加 `sidebar.panellist` 总投影，避免两块互相盖住。
   */
  private surfaceHostBound: boolean = false;
  @State private startupPanelCount: number = 0;
  @State private startupOwnerPending: boolean = false;
  private startupPanelTimer: number = -1;
  private startupPanelOrigin: string = '';
  @State private bundledPanelSlots: DesktopNativeSidebarPanelSlot[] = [];
  @State private sidebarPanelSlots: DesktopNativeSidebarPanelSlot[] = [];
  /** Forge 评审入口预检：真实注册 + `main` key 双闸门；false 时菜单入口不出现。 */
  @State private forgeReviewRegistered: boolean = false;
  @State private sidebarAttention: Set<string> = new Set<string>();
  @State private sidebarWatermarks: Map<string, number> = new Map<string, number>();
  private readonly sidebarOverflowBounds: Map<string, Area> = new Map<string, Area>();
  @State private readingReady: boolean = false;
  @State private renameOpen: boolean = false;
  @State private renamePending: boolean = false;
  @State private renameProblem: ResourceStr = '';
  private renameDialog: number = -1;
  private renameDialogVersion: number = 0;
  private renameId: string = '';
  private renameWorkspace: boolean = false;
  private renameInitial: string = '';
  private renameStoredTitle?: string;
  private sessionRenameOwner?: DesktopWorkspaceData;
  @State private chat: DesktopConversationSnapshot | undefined = undefined;
  /**
   * 流式窄通道：只携带每帧变化的 partial / liveAttempt / liveAssistantCommit / preparingTool。
   * 仅在字段真变化时写入，只驱动会话面板的窄 @Prop，不重写结构快照 `chat`。
   */
  @State private chatLive: DesktopConversationLiveSnapshot | undefined = undefined;
  /** R26-3：最新 live 切片（普通字段，仅用于 workbenchSeedOwns/种子所有权翻转判定，不触发页面 build）。 */
  private latestChatLive: DesktopConversationLiveSnapshot | undefined = undefined;
  /** R26-3：主区窄 live 通道与 Host 结构镜像缓存（只在 Workspace build 时刷新）。 */
  private readonly mainPaneLiveChannel = new DesktopMainLiveChannel();
  private mainPaneBridgeCache?: DesktopMainPaneBridge;
  private mainPaneHandlersCache?: DesktopMainPaneHandlers;
  private mainPaneSnapshotCache: DesktopConversationSnapshot | undefined = undefined;
  private mainPaneTitleCache: ResourceStr = '';
  private mainPaneTitleActionsCache: MenuElement[] = [];
  private mainPaneOpenInAppCache?: DesktopOpenInAppMenu = undefined;
  private mainPaneDraftCache: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  private mainPaneSkinLaceCache: string = '';
  private mainPaneDraftWriterCache?: (session: string, value: DesktopComposerDraft) => void;
  private mainPaneDraftWriterHost: string = '';
  private mainPaneDraftWriterEpoch: number = -1;
  private mainPaneDraftWriterLease: number = -1;
  private mainPaneDraftWriterData?: DesktopWorkspaceData = undefined;
  private mainPaneDraftWriterSeed?: DesktopWorkbenchSeed = undefined;
  @State private timelineLocation?: DesktopTimelineLocation = undefined;
  @State private timelineLocationTab: string = '';
  private pendingTimelineLocation?: DesktopTimelineLocation;
  private timelineLocationRevision: number = 0;
  @State private timelineRoot: string = '';
  @State private timelineBrowse: DesktopTimelineBrowseState = emptyDesktopTimelineBrowse();
  private readonly timelineBrowses = new Map<string, DesktopTimelineBrowseState>();
  private readonly timelineViewports = new Map<string, Map<string, DesktopTimelineViewport>>();
  private readonly timelineSharedViews = new Map<string, DesktopTimelineSharedView>();
  private timelineSharedView = new DesktopTimelineSharedView();
  @State private timelinePreferences: DesktopTimelinePreferences = DEFAULT_DESKTOP_TIMELINE_PREFERENCES;
  private timelinePreferencesReady: boolean = false;
  private timelineObservedTree?: boolean;
  private timelineAutoPending: boolean = false;
  @State private interactions: DesktopInteraction[] = [];
  @State private draft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  @State private chatError: string = '';
  @State private attachments: DesktopDraftAttachment[] = [];
  private readonly attachmentsBySession: Map<string, DesktopDraftAttachment[]> = new Map<string, DesktopDraftAttachment[]>();
  /*
   * 碰一碰原生投递：只把文件作为当前选中主输入框的**草稿附件**落地，绝不自动提交。
   * 回调按 owner 绑定，旧 Web 页 detach 不会摘掉本页回调；作用域变化后异步结果一律不落地。
   */
  private knockReceiver: KnockShareReceiver | undefined = undefined;
  private readonly knockOwner: string = KNOCK_OWNER_PREFIX + randomUuid();
  private knockLookupTimer: number = -1;
  private knockLookupRetried: boolean = false;
  private knockDraining: boolean = false;
  private knockArrivalPending: boolean = false;
  private knockReadyDestination: string = '';
  private imageDialog: number = -1;
  private imageDialogVersion: number = 0;
  private imageDialogOpening: boolean = false;
  @State private creating: boolean = false;
  @State private landingPreset: string = '';
  @State private landingWidthPreference?: number = undefined;
  @State private landingPickerRequest: DesktopWorkspacePickerRequest = { version: 0, focusSearch: false };
  @State private busySessions: string[] = [];
  @State private stoppingSessions: string[] = [];
  @State private copyingTranscript: boolean = false;
  @State private activeLogExports: string[] = [];
  @State private logView?: DesktopLogEntry = undefined;
  private readonly logExports = new DesktopLogExports((view: DesktopLogView): void => { this.updateLogExports(view); });
  private logDialog: number = -1;
  private logDialogVersion: number = 0;
  private logDialogOpening: boolean = false;
  @State private choosingFeedback: boolean = false;
  private feedbackDialog: number = -1;
  private feedbackDialogVersion: number = 0;
  private openingFeedback: boolean = false;
  @State private sessionFeedbackNotices: DesktopSessionFeedbackNotice[] = [];
  private sessionFeedbackEpoch: number = 0;
  private nextSessionFeedbackNotice: number = 0;
  private readonly sessionFeedbackTimers = new Map<string, number>();
  private readonly sessionFeedbackSeatVersions = new Map<string, number>();
  private composerDraftStore?: DesktopComposerDraftStore;
  private composerDraftHost: string = '';
  /** Draft callbacks keep the account generation that created them. */
  @State private draftFenceEpoch: number = 0;
  private composerWriterLeaseEpoch: number = 0;
  private composerWriterSessionCleared: boolean = false;
  private coldDraftPromotionLease: number = -1;
  private coldDraftPromotionHost: string = '';
  private coldDraftPromotionSelectionHost: string = '';
  private coldDraftPromotionData?: DesktopWorkspaceData;
  private coldDraftPromotionPending: boolean = false;
  private coldDraftPromotionPendingLease: number = -1;
  private coldDraftPromotionPendingHost: string = '';
  private coldDraftPromotionPendingSelectionHost: string = '';
  @State private skinPluginManagerEpoch: number = 0;
  @State private skinHostConnected: boolean = false;
  @State private previewSkin?: DesktopSkinAssets = undefined;
  @State private skinMode: string = '';
  private skinPreviewAttempted: boolean = false;
  private skinBinding: string = '';
  private previewSkinPlugins: string = '';
  private skinVisualRevision: number = 0;
  private verifiedSkinManagerEpoch: number = -1;
  private resumeSkinPublication?: (plugins: string) => void;
  private skinStorageListener?: (data: emitter.GenericEventData<string>) => void;
  @State private skinAccountEpoch: number = 0;
  /*
   * Early-send lane (PLAN §3–§4). The draft itself stays in the draft store (host
   * scoped + session id) or, before the host lists that session, in `seedDrafts`.
   * This block only tracks the one explicit "send now" intent the user registered
   * while the target was not yet sendable, plus the visibility of its feedback.
   */
  private readonly draftSend: DesktopDraftSendCoordinator = new DesktopDraftSendCoordinator();
  @State private draftSendNotice: string = '';
  /** 有资源文案的提示用 key 交给会话面板渲染：getStringSync 不跟随应用语言，$r 才跟随。 */
  @State private draftSendNoticeKey: string = '';
  /** 宿主拒绝发送时给出的具体原因，作为「发送结果未确认」下面那行；空则不显示。 */
  @State private draftSendProblem: string = '';
  @State private hostStartupSendNotice: string = '';
  private draftSendStartedBeforeHost: boolean = false;
  @State private draftSendCancelVisible: boolean = false;
  private draftSendScope: string = '';
  private draftSendScopeSession: string = '';
  private draftSendScopeOrigin: string = '';
  private draftSendStorageScope: string = '';
  private seedDraftOrigin: string = '';
  private draftSendAuthenticated: boolean = false;
  private draftSendSessionSendable: boolean = false;
  private draftSendUserEdits: number = 0;
  private draftSendRestoreNoted: boolean = false;

  @State @Watch('onPluginShellRowsChanged') private groups: DesktopWorkspaceGroup[] = [];
  // Position in the authoritative groups array. Never retain a second copy of the session objects.
  private readonly workspacePositions: Map<string, number> = new Map<string, number>();
  private sessionWindowSeed: string = '';
  private sessionWindowOpened: boolean = false;
  @State private workspaceApplicationIds: string[] = [];
  @State private workspaceOpenInAppChoice: string = '';
  private workspaceApplicationOwner?: DesktopWorkspaceData;
  private workspaceApplicationIconOwner?: DesktopWorkspaceData;
  @State private workspaceApplicationIcons: Map<string, string> = new Map<string, string>();
  @State @Watch('onPluginShellRowsChanged') private sessionSummaries: SessionListItem[] = [];
  private selectedSubagent?: DesktopSubagentEntry;
  private readonly subagentAddresses: Map<string, DesktopSubagentEntry> = new Map();
  private data?: DesktopWorkspaceData;
  private fileSearchBook?: DesktopFileSearchPreferenceBook;
  private readonly fileNavigators = new DesktopFileNavigatorBook();
  private readonly documentViews = new Map<string, DesktopDocumentViewState>();
  private readonly closingDockTerminals = new Set<string>();
  private readonly pendingTerminalRenames = new Set<string>();
  private terminalRenameVersion: number = 0;
  @State private terminalRename?: DesktopTerminalRenameTarget = undefined;
  private dockTabContextSerial: number = 0;
  @State private dockTabContext?: DesktopDockTabContext = undefined;
  private readonly agentTerminals = new DesktopAgentTerminalInventory();
  private agentTerminalSession: string = '';
  private stopAgentTerminals?: () => void;
  private sessionPanelBack?: () => void;
  private readonly replyMedia = new DesktopReplyMedia();
  private readonly tabletWorkbench: boolean = readDeviceFacts().form === FormFactor.TABLET;
  @State private workbenchWidth: number = 440;
  @State private workbenchHeight: number = 640;
  private accountOpening: boolean = false;
  private accountClosePending: boolean = false;
  private accountSignOutRequest: number = 0;
  private accountLauncherIdentityRevision: number = -1;
  @State private accountSignOutChecking: boolean = false;
  private accountKeyHandoff?: DesktopWorkspaceData;
  @State private accountDialog: number = -1;
  @State private accountDismissRequest: number = 0;
  @State private accountLauncherSignedIn: boolean = false;
  @State private accountLauncherName: string = '';
  @State private accountLauncherAvatar: string = '';
  @State private accountLauncherAvatarReady: boolean = false;
  @State private accountLauncherAvatarStale: boolean = false;
  private accountLauncherAvatarEpoch: number = 0;
  private accountLauncherUid: string = '';
  private accountLauncherProfileRevision: number = -1;
  @State private accountNotices: DesktopAccountNotice[] = [];
  @State private accountSessionToasts: DesktopAccountSessionToast[] = [];
  private readonly accountSessionToastTimers = new Map<DesktopAccountSessionNotice, DesktopAccountSessionToastTimers>();
  private accountSessionToastToken: number = 0;
  @State private accountOnboarding: DesktopOnboardingView = emptyDesktopOnboardingView();
  @State @Watch('refreshSettingsSurface') private codingTools: DesktopCodingToolsSnapshot = emptyDesktopCodingToolsSnapshot();
  @State private sessionMenuLanguage: string = desktopWorkspaceMenuLanguage('system');
  private onboardingBrowser?: DesktopWorkspaceData;
  private onboardingBrowserLeft: boolean = false;
  private onboardingBrowserTimer: number = -1;
  @State private accountNoticesWindowShown: boolean = true;
  private quotaNotice?: DesktopQuotaNotice;
  private quotaAccount = emptyDesktopAccountSettingsIdentity();
  private stopQuotaAccount?: () => void;
  private quotaDialogId: number = -1;
  private quotaDialogToken: number = -1;
  @State private quotaToastToken: number = -1;
  @State private quotaToastFading: boolean = false;
  private quotaFadeTimer: number = -1;
  private quotaToastTimer: number = -1;
  private quotaBrowserTimer: number = -1;
  private quotaBrowserVisit?: DesktopQuotaBrowserVisit;
  private pageActive: boolean = false;
  @State private pageVisible: boolean = false;
  private readingWindow?: window.Window;
  private readingFocused: boolean = false;
  // A zoom can rebuild the focused report while the modifier remains pressed in this window.
  private readonly timelineZoomKeys = new Set<number>();
  @State private timelineWheelModifier: boolean = false;
  private readonly readingWindowEvent = (event: window.WindowEventType): void => {
    if (event === window.WindowEventType.WINDOW_HIDDEN) {
      this.accountNoticesWindowShown = false;
    } else if (event === window.WindowEventType.WINDOW_SHOWN || event === window.WindowEventType.WINDOW_ACTIVE) {
      this.accountNoticesWindowShown = true;
    }
    if (event === window.WindowEventType.WINDOW_HIDDEN || event === window.WindowEventType.WINDOW_INACTIVE) {
      this.closeExternalDirectory();
      this.pressedDockShortcuts.clear();
      this.pressedFontSizeKeys.clear();
      this.resetShortcutChord();
      this.sidebarContextKeys.clear();
      this.sidebarRowHold = undefined;
      this.sidebarRowClick = undefined;
      this.closeSidebarRowContext();
      this.resetTimelineWheelModifier();
      this.noteQuotaBrowserFocus(false);
      this.noteOnboardingBrowserFocus(false);
    } else if (event === window.WindowEventType.WINDOW_ACTIVE) {
      this.noteQuotaBrowserFocus(true);
      this.noteOnboardingBrowserFocus(true);
      this.showQuotaSurface();
    }
    this.readingFocused = event === window.WindowEventType.WINDOW_ACTIVE ||
      (event === window.WindowEventType.WINDOW_SHOWN && this.readingWindow?.isFocused() === true);
    this.syncReading();
  };
  private measured: boolean = false;
  /** 侧栏本轮是否曾上屏可见；ready 翻真后据此补发可见帧打点（首帧早于数据就绪时回调不会重触发）。 */
  private sidebarSeenVisible: boolean = false;
  aboutToAppear(): void {
    this.active = true;
    // 本窗是会话子窗：先把目标 id 挪到启动种子，选中前不要让它冒充「当前已选会话」。
    if (!this.startupMainWindow && this.sessionId.length > 0) {
      this.composerWriterLeaseEpoch++;
      this.clearColdDraftPromotion();
      this.sessionWindowSeed = this.sessionId;
      this.sessionId = '';
      this.composerWriterSessionCleared = true;
    }
    this.pageActive = true;
    this.pageVisible = true;
    this.prewarmTimingOrigin = Date.now();
    this.localResumeStart = Date.now();
    this.localResumePreviewWorkspaceLogged = false;
    this.localResumePreviewConversationLogged = false;
    this.localResumeLiveWorkspaceLogged = false;
    this.localResumeLiveConversationLogged = false;
    // @Watch 不对初始值触发。先读取本窗启动目标，再判断是否恢复旧会话。
    this.onDesktopLaunchRequestChanged();
    this.onDesktopContinueChanged();
    this.attachReadingWindow();
    observeDesktopHoverPointer(this.onHoverPointer);
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) {
      this.appearance = desktopWorkspaceAppearance(context);
      // 启动即对齐：EntryAbility 已按同一份外观应用过 setColorMode（见其 prefs 段），
      // 这里再落一次是幂等的，兜住“窗口晚于 ability 初始化”的会话子窗。
      applyDesktopColorMode(context as common.UIAbilityContext, this.appearance);
      this.appearanceUnsubscribe = subscribeDesktopAppearance(
        (value: string, _snapshot?: image.PixelMap): void => {
          this.launchAppearance(value);
        });
      const view = readDesktopSidebarView(context);
      this.sidebarGrouping = view.grouping;
      this.sidebarOrdering = view.ordering;
      this.archiveFilter = view.archiveFilter;
      this.manualOrders = view.orders;
      this.sidebarExpansionLoaded = view.expanded !== undefined;
      this.expandedIds = view.expanded ?? [];
      // 拖过的宽度优先于按窗口比例算出来的默认宽度，重启后仍然生效。
      const savedWidth = readDesktopSidebarWidth(context);
      if (savedWidth > 0) {
        this.sidebarUserWidth = this.clampSidebarWidth(savedWidth);
        this.sidebarWidth = this.sidebarUserWidth;
      }
      this.sidebarTrackWidth = this.sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth;
      this.sidebarHandleWidth = this.sidebarCollapsed ? 0 : SIDEBAR_HANDLE_WIDTH;
    }
    if (context !== undefined && this.startupLocalOrigin && !this.hostUrl && !this.nativeHandoff &&
      this.pendingDesktopLaunch === undefined) {
      this.startupPageScope = this.startupLocalScope;
      this.startupPage = readDesktopLastPage(context, this.startupLocalOrigin, this.startupPageScope);
      this.startupPageSelection = this.nativeSelectionVersion;
      const page = this.startupPage;
      if (page !== undefined) {
        this.startupSettingsSection = page.settings ?? '';
        this.localWorkspaceResumePage = page.settings ? 'settings' : page.schedule ? 'schedule' : 'plugins';
        if (page.settings === 'settings.general') {
          this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
            if (this.startupPage === page && this.earlyGeneralOwnerCurrent(page) &&
              !this.switching && !this.settingsOpen && !this.ready && this.panel === 'session') {
              this.earlyGeneralPage = page;
              this.openSettings();
            }
          }));
        }
      }
    }
    this.refreshSkinMode();
    this.skinStorageListener = (data: emitter.GenericEventData<string>): void => {
      this.skinStorageChanged(data.data ?? '');
    };
    emitter.on<string>(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, this.skinStorageListener);
    this.restoreLocalWorkspacePreview(this.localWorkspaceResumePage);
    // 自举兜底：插件面 25 秒还没收尾就放弃，别把一个 1×1 的页面永远挂着。
    setTimeout((): void => { this.pluginCatalogBootstrapDone = true; }, 25000);
    this.onHostChanged();
    this.beginDirectWorkspaceRead();
    this.startKnockReceiver();
    // R27-1：登记共享设置面模块桥接收器：设置常驻原版面（C）回传的目录 / 槽位 / Forge 直接走这里的既有接收方法。
    this.registerSettingsSharedProbeSink();
    // R28-1：挂系统内存压力监听：低 / 严重档立即释放设置保活池暖实例。
    this.attachSettingsSurfacePoolMemoryGuard();
  }

  /**
   * 桌面强制 MAIN 启动交付的入口。
   *
   * 热路径由 @Watch 触发；冷路径由 aboutToAppear 显式调用（@Watch 不对初始值触发）。
   * 先清空槽位再处理：消费即清空，避免同一值重复触发造成重放；处理期间新写入的
   * 同一目标自然成为下一条「最新请求」。
   */
  private onDesktopLaunchRequestChanged(): void {
    const request: DesktopLaunchRequest | undefined = decodeDesktopLaunchRequest(this.desktopLaunchRequest);
    if (request === undefined) {
      return;
    }
    // 先清空槽位再分发：每个 Want 的信封只在这里消费一次；serial 由 EntryAbility
    // 按 Want 生成，所以相同 action/target 的后续 Want 仍会触发新的 @Watch。
    this.desktopLaunchRequest = '';
    this.continueRequestSerial = -1;
    if (!this.ready) {
      // 权威数据未就绪：最新请求覆盖旧请求（latest pending wins）。
      this.pendingDesktopLaunch = request;
      return;
    }
    this.cancelLocalResumeIntent();
    this.dispatchDesktopLaunch(request);
  }

  /** 接续按窗口交付。冷启动沿用首个权威快照，热启动先刷新已落盘的会话。 */
  private onDesktopContinueChanged(): void {
    const request = decodeDesktopLaunchRequest(this.desktopContinueRequest);
    if (request === undefined) { return; }
    this.desktopContinueRequest = '';
    if (!this.startupMainWindow || request.action !== 'open-session' || !request.sessionId) { return; }
    this.continueRequestSerial = request.serial;
    if (!this.ready) {
      this.pendingDesktopLaunch = request;
      return;
    }
    const owner = this.data;
    const host: string = this.hostUrl;
    const selected: string = this.sessionId;
    if (owner === undefined || !HostStore.isLocalOrigin(desktopWorkspaceSelectionHost(host))) { return; }
    this.cancelLocalResumeIntent();
    owner.refreshSessions().then((): void => {
      if (!this.pageActive || !this.ready || this.data !== owner || this.hostUrl !== host ||
        this.sessionId !== selected || this.continueRequestSerial !== request.serial) { return; }
      this.dispatchDesktopLaunch(request);
    });
  }

  /** 权威数据就绪后消费挂起的启动目标。 */
  private dispatchPendingDesktopLaunch(): void {
    const request: DesktopLaunchRequest | undefined = this.pendingDesktopLaunch;
    if (request === undefined) {
      return;
    }
    this.pendingDesktopLaunch = undefined;
    if (request.serial === this.continueRequestSerial &&
      !HostStore.isLocalOrigin(desktopWorkspaceSelectionHost(this.hostUrl))) { return; }
    this.dispatchDesktopLaunch(request, true);
  }

  private dispatchDesktopLaunch(request: DesktopLaunchRequest, fromStartup: boolean = false): void {
    if (request.action === 'new-session') {
      this.startupHadExplicitDestination = true;
      this.newSession();
      return;
    }
    if (request.action === 'open-diagnostics') {
      this.startupHadExplicitDestination = true;
      this.openDiagnosticsSurface(fromStartup);
      return;
    }
    if (request.action !== 'open-session' && request.action !== 'open-pending') {
      return;
    }
    this.startupHadExplicitDestination = true;
    if (request.sessionId.length === 0) {
      // 有动作但没有目标：权威数据已就绪仍无会话，沿用既有用户反馈。
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_frame_session_unavailable') });
      return;
    }
    // open-pending：审批/提问卡就在所属会话里，原生没有独立待决列表，落到会话本身。
    // openSessionById 在会话不可用时已给出「会话暂不可用」提示。
    this.openSessionById(request.sessionId);
  }

  /**
   * 诊断类通知/深链接进入原生设置页的诊断面板。
   *
   * 【为什么借道 AppStorage 而不是直接开设置】设置页是懒加载的 ComponentContent，
   * 诊断面板挂在索引壳（IndexContent）内部：把路由交给它自己的 applyLaunchRoute 消费，
   * 就能复用「page=diagnostics → StackPage.DIAGNOSTICS」这一条既有路径，不必在原生工作台
   * 里再写一份诊断导航。发布后再开设置，保证壳挂载时能看到这条路由（设置已开着时由
   * IndexContent 的 @Watch 消费）。
   */
  private openDiagnosticsSurface(fromStartup: boolean): void {
    const userCloseEpoch: number = this.settingsUserCloseEpoch;
    this.publishDiagnosticsRoute();
    /*
     * 冷启时启动接管还没收尾：工作区首帧之后的那几百毫秒里账号引导会把刚打开的设置壳关掉
     * （showAccountOnboarding），诊断页开在 ready 同拍就必然被吃掉。这里和「冷启回到上次
     * 设置页」用同一口径：等启动那几拍落定再开，开完再看一眼，不是用户关的就补开一次。
     */
    if (!fromStartup) {
      this.openSettings();
      return;
    }
    setTimeout((): void => {
      if (!this.pageActive || this.settingsOpen) { return; }
      this.openSettingsDiagnostics(userCloseEpoch);
    }, 1200);
  }

  private openSettingsDiagnostics(userCloseEpoch: number): void {
    this.publishDiagnosticsRoute();
    this.openSettings();
    setTimeout((): void => {
      if (!this.pageActive || this.settingsOpen || this.userClosedSettingsSince(userCloseEpoch)) { return; }
      this.publishDiagnosticsRoute();
      this.openSettings();
    }, 1600);
  }

  /** 索引壳只消费一次路由（消费即清空）：每次开壳前都重发，补开才不会落到别的分区。 */
  private publishDiagnosticsRoute(): void {
    AppStorage.setOrCreate<string>('dshLaunchRouteJson', '{"page":"diagnostics"}');
  }

  private attachReadingWindow(): void {
    if (this.readingWindow !== undefined) { return; }
    const name = this.getUIContext().getWindowName();
    if (name !== undefined) {
      try {
        const owner = window.findWindow(name);
        owner.on('windowEvent', this.readingWindowEvent);
        this.readingWindow = owner;
        this.readingFocused = owner.isFocused();
        this.accountNoticesWindowShown = owner.isWindowShowing();
      } catch (_) {}
    }
  }

  aboutToDisappear(): void {
    this.clearStartupPanelSpace();
    // R27-1：页面销毁前注销共享设置面桥接收器并取消首开兜底定时器。
    this.releaseSettingsSharedProbeSink();
    this.releaseShellInspector(false);
    // R29-1：页面销毁清掉刷新轮 / 清单重试定时器（不留回调改已销毁页面状态）。
    this.cancelSurfaceRound();
    this.cancelSurfaceManifestRetry();
    // R28-1：页面销毁即释放设置保活池暖实例并摘掉内存压力监听（不留僵尸 WebView / 定时器 / 回调）。
    this.releaseSettingsSurfacePool('destroy');
    this.detachSettingsSurfacePoolMemoryGuard();
    // R37-1：页面销毁撤销可见态 overlay 收口定时器 / 停表信号（不触碰暖池）。
    this.teardownVisibleSettingsOverlay();
    this.cancelSidebarAnimation();
    this.cancelRowProjectionHold();
    this.cancelChromeTip();
    this.cancelSessionHoverCard();
    if (this.pluginBootstrapSettleTimer !== -1) {
      clearTimeout(this.pluginBootstrapSettleTimer);
      this.pluginBootstrapSettleTimer = -1;
    }
    if (this.shellProbeSettleTimer !== -1) {
      clearTimeout(this.shellProbeSettleTimer);
      this.shellProbeSettleTimer = -1;
    }
    if (this.externalDirectoryFocusTimer >= 0) {
      clearTimeout(this.externalDirectoryFocusTimer);
      this.externalDirectoryFocusTimer = -1;
    }
    // 外观订阅与切色快照都属于本页面生命周期，销毁前必须收回，避免页面走掉后回调仍改状态。
    if (this.appearanceUnsubscribe !== undefined) {
      this.appearanceUnsubscribe();
      this.appearanceUnsubscribe = undefined;
    }
    this.themeFadeEpoch++;
    this.releaseThemeFade();
    this.detachKnockReceiver();
    this.draftSend.cancel();
    this.clearDirectWorkspaceRead();
    this.flushLocalWorkspaceResume();
    this.cancelLocalResumeIntent();
    this.localWorkspaceResume = undefined;
    this.localResumeBootstrap = undefined;
    this.composerDraftStore?.flush();
    this.replyMedia.release();
    releaseDesktopHoverPointer(this.onHoverPointer);
    this.dockPageRefreshes.clear();
    this.pressedDockShortcuts.clear();
    this.pressedFontSizeKeys.clear();
    this.resetShortcutChord();
    this.active = false;
    this.pageActive = false;
    this.dropSkinPublication();
    if (this.skinStorageListener !== undefined) {
      emitter.off<string>(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, this.skinStorageListener);
      this.skinStorageListener = undefined;
    }
    this.previewSkin = undefined;
    this.pageVisible = false;
    this.dropSidebarRowActivation();
    try { this.readingWindow?.off('windowEvent', this.readingWindowEvent); } catch (_) {}
    this.readingWindow = undefined;
    this.closeAccount();
    this.resetAccountSessionToasts();
    this.resetRemoteFeedbackToast();
    this.resetAccountOnboarding();
    this.resetQuota();
    this.closeSettings();
    this.logExports.reset();
    this.closeLogDialog();
    this.closeFeedback();
    this.resetSessionFeedbackNotices();
    this.closeImagePreview();
    this.closeRename();
    this.closeWorkspaceRemoval();
    this.closeWorkspaceFolderError();
    this.clearArchivedAccess();
    this.closeArchiveConfirmation();
    this.dismissArchiveNotice();
    this.terminalRename = undefined;
    this.dockTabContext = undefined;
    this.clearAgentTerminalWatch();
    this.cordisRestore = undefined;
    this.scheduleRestore = undefined;
    this.pendingWorkspaceOpen = undefined;
    this.stopLinkWatch?.();
    this.stopLinkWatch = undefined;
    this.scheduleSessionTaskCounts = new Map<string, number>();
    this.data?.stop();
    this.heroWorkspaceScope = undefined;
    this.data = undefined;
    this.workspaceApplicationOwner = undefined;
    this.workspaceOpenInAppChoice = '';
    this.workspaceApplicationIconOwner = undefined;
    this.workspaceApplicationIcons = new Map<string, string>();
    this.workspaceOpenInAppBusy = undefined;
    this.workspaceApplicationIds = [];
    this.terminalCloseFailures = [];
  }

  onPageShow(): void {
    this.pageVisible = true;
    // R25-7：后台期间可能启停过插件；回前台补查一次零第三方门禁（隐藏期间回调会被跳过）。
    this.refreshCompatibleClientPlugins();
    this.noteQuotaBrowserFocus(true);
    this.noteOnboardingBrowserFocus(true);
    this.showQuotaSurface();
    this.reloadShortcutBindings();
    this.attachReadingWindow();
    this.syncReading();
    this.syncArchivedAccess();
    this.startKnockReceiver();
    this.syncDraftSend();
    // 回到前台补一次标题：页面在后台期间的会话切换 / 面板开关不会漏到系统标题
    this.publishWindowTitle();
    // R38-1：回前台重新排 opacity(0) 空闲预热（后台已按释放条件卸载，不保留隐藏树）。
    this.scheduleSettingsOverlayPrewarm();
  }

  onPageHide(): void {
    this.releaseShellInspector(false);
    // R29-1：页面进入后台停掉刷新轮定时器（回前台 onPageShow → refresh 按清单 rev 决定是否补一轮）。
    this.cancelSurfaceRound();
    this.cancelSurfaceManifestRetry();
    // R28-1：页面进入后台即释放设置保活池暖实例（后台不保活；回前台重开走正常首开 / R26-1 预热）。
    this.releaseSettingsSurfacePool('background');
    // R38-1：页面进入后台即卸载透明预热 / 停放 overlay（后台不保活；open/closing 只作废停放资格）。
    this.releaseSettingsOverlay('background');
    if (this.sidebarRowContext !== undefined && this.sidebarInlineMenuSerial === this.sidebarRowContext.serial) {
      this.closeSidebarRowContext();
    }
    this.closePluginShellOverlay();
    this.cancelWaitingDraftSend();
    // 碰一碰：页面隐藏不是 detach，文件留在接收器队列；回到前台再补发，不空转。
    this.knockReadyDestination = '';
    this.clearDirectWorkspaceRead();
    this.data?.conversation.discardPreparedFollow();
    this.composerDraftStore?.flush();
    this.pageVisible = false;
    this.dropSkinPublication();
    this.previewSkin = undefined;
    this.cancelSidebarRowRestore();
    this.dropSidebarRowActivation();
    this.pressedFontSizeKeys.clear();
    this.resetShortcutChord();
    this.resetSessionFeedbackNotices();
    this.clearArchivedAccess();
    this.resetTimelineWheelModifier();
    this.noteQuotaBrowserFocus(false);
    this.noteOnboardingBrowserFocus(false);
    this.shortcutsOpen = false;
    this.clearSessionDrag();
    this.clearWorkspaceDrag();
    this.syncReading();
  }

  private resetTimelineWheelModifier(): void {
    this.timelineZoomKeys.clear();
    this.timelineWheelModifier = false;
  }

  private updateTimelineWheelModifier(event: KeyEvent): void {
    if (event.keyCode !== KeyCode.KEYCODE_CTRL_LEFT && event.keyCode !== KeyCode.KEYCODE_CTRL_RIGHT &&
      event.keyCode !== KeyCode.KEYCODE_META_LEFT && event.keyCode !== KeyCode.KEYCODE_META_RIGHT) { return; }
    if (event.type === KeyType.Down) { this.timelineZoomKeys.add(event.keyCode); }
    else { this.timelineZoomKeys.delete(event.keyCode); }
    this.timelineWheelModifier = this.timelineZoomKeys.size > 0;
  }

  private syncReading(): void {
    const chat = this.chat?.sessionId === this.sessionId ? this.chat : undefined;
    const visible = this.pageActive && this.pageVisible && !this.settingsOpen && !this.accountOnboarding.visible &&
      this.quotaDialogToken < 0 &&
      this.panel === 'session' &&
      this.readingFocused;
    this.data?.reading.show(this.sessionId, chat?.historyLoaded === true, chat?.receivedTurn ?? 0, visible);
  }
  private onPanelChanged(): void {
    if (this.panel !== 'session') {
      this.cancelLandingDirectory();
      this.dropSkinPublication();
      this.previewSkin = undefined;
      this.closePluginShellOverlay();
      this.clearDirectWorkspaceBodyHandoff();
    }
    // cordis 定向只属于"从插件卡打开的那一次"：离开主区面板即作废，
    // 下次进插件面板仍回到原来的目录第一条。
    if (this.panel !== 'plugin-panels') {
      this.cordisPanelPlugin = '';
      this.sidebarPanelTarget = '';
    }
    if (this.panel !== 'plugins') { this.rememberedPlugin = undefined; }
    if (this.panel !== 'schedule') { this.rememberedSchedule = undefined; }
    this.rememberLocalPage();
    if (this.workspaceFolderErrorScope !== undefined && this.workspaceFolderErrorScope.panel !== this.panel) {
      this.closeWorkspaceFolderError();
    }
    if (this.pendingWorkspaceOpen !== undefined && !this.workspaceFolderScopeCurrent(this.pendingWorkspaceOpen.scope)) {
      this.abandonWorkspaceOpen(this.pendingWorkspaceOpen);
    }
    if (this.panel !== 'session') {
      this.resetSessionFeedbackNotices();
      this.terminalRename = undefined;
      this.dockTabContext = undefined;
    }
    this.syncReading();
    this.syncAgentTerminalWatch();
    // 面板开合是标题的判据之一（面板打开 ⇒ 只显示产品名），见 publishWindowTitle。
    this.publishWindowTitle();
  }

  /**
   * 把「当前会话名 / 面板是否打开」交给能力层去设系统窗口标题。
   *
   * WebUI 口径（`dsh-client-ui-layout/src/client/DocumentTitle.tsx:18-26`）：有主视图会话时
   * `会话名 — 产品名`；面板打开（`activePanelId !== null`）或没有会话时只显示产品名。
   * 产品名在能力层取（`app.string.app_name`），页面只负责送判据 —— 会话标题是 `ResourceStr`，
   * 这里就地取成字符串。
   *
   * 【为什么走 eventHub】页面拿不到 `windowStage`；eventHub 是既有的跨层通道
   * （同 `dshDesktopWorkbenchPainted`），且只发给本窗口那个 Ability 实例。
   */
  private publishWindowTitle(): void {
    if (this.settingsOpen && this.inspectorRequested) { this.releaseShellInspector(false); }
    try {
      this.desktopContinueTitle = this.sessionId.length > 0 ? this.windowTitleText(this.selectedTitle) : '';
      // 两个参数：会话名（string）+ 面板态（'1'/'0'，布尔不进 `Object`）；判据与 build 里的浮层条件同源
      this.getUIContext().getHostContext()?.eventHub.emit(EVENT_DESKTOP_WINDOW_TITLE,
        this.windowTitleText(this.selectedTitle),
        this.panel !== 'session' || this.settingsOpen ? '1' : '0');
    } catch (err) {
      // 标题只是观感：发不出去不影响工作台，也绝不进渲染主链
      hilog.warn(DOMAIN, TAG, 'window title broadcast failed (no behavior beyond the title is affected)');
    }
  }

  /** `ResourceStr` → 纯文本（系统标题只收 string）；取不到按空串（能力层会退回产品名）。 */
  private windowTitleText(value: ResourceStr): string {
    if (typeof value === 'string') { return value; }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
    } catch (err) {
      return '';
    }
  }

  private clearAgentTerminalWatch(): void {
    this.agentTerminalSession = '';
    this.stopAgentTerminals?.();
    this.stopAgentTerminals = undefined;
  }

  private syncAgentTerminalWatch(): void {
    const data = this.data;
    const session = this.pageActive && this.panel === 'session' && this.dockSessionId === this.sessionId ? this.sessionId : '';
    if (session === this.agentTerminalSession) { return; }
    this.clearAgentTerminalWatch();
    if (!session || data === undefined) { return; }
    this.agentTerminalSession = session;
    this.stopAgentTerminals = data.terminalRosters.watch(session, {
      items: (items: Object[]): void => {
        if (this.data !== data || this.agentTerminalSession !== session || this.sessionId !== session) { return; }
        const visible = items.filter((item: Object): boolean =>
          !data.terminalClosures.hides(session, getString(item, 'id') ?? ''));
        const changes = this.agentTerminals.apply(session, visible, desktopDockTerminalIds(this.rightDock));
        let layout = desktopDockProjectTerminals(this.rightDock, changes.metadata, changes.ended);
        for (const opened of changes.opened) {
          layout = desktopDockOpen(layout, desktopDockTerminalTab(opened.id, opened.title || '终端',
            opened.agentControlled, opened.sandboxMode), false);
        }
        this.setDock(layout);
      },
      problem: (_message: string): void => {}
    });
  }

  private dismissSessionEnvironment(): boolean {
    const dismiss = this.sessionPanelBack;
    if (dismiss === undefined) { return false; }
    dismiss();
    return true;
  }

  onBackPress(): boolean {
    if (this.tabletNarrowDrawer() && this.sidebarDrawerOpen) { this.closeSidebarDrawer(); return true; }
    if (this.securityVisit) { this.closeSecurityCenter(this.securityVisit); return true; }
    if (this.externalDirectoryVisit > 0) { this.closeExternalDirectory(); return true; }
    const sidebarMenu = this.sidebarRowContext;
    if (sidebarMenu !== undefined) {
      if (this.sidebarApplicationBranch === sidebarMenu.serial) { this.closeSidebarApplicationBranch(sidebarMenu, true); }
      else { this.closeSidebarRowContext(); }
      return true;
    }
    if (this.accountDialog >= 0) { this.accountDismissRequest++; return true; }
    if (this.chatImportRequest) { this.closeChatImport(this.chatImportRequest); return true; }
    if (this.terminalRename !== undefined) { this.terminalRename = undefined; return true; }
    if (this.quotaDialogToken >= 0) { this.data?.dismissQuota(this.quotaDialogToken); return true; }
    if (this.settingsOpen) { this.closeSettings(true); return true; }
    if (this.requestUserBeforeDismiss()) { return true; }
    if (this.dismissSessionEnvironment()) { return true; }
    if (this.panel === 'session' && this.rightDock.focusedFloat) {
      const id = this.rightDock.focusedFloat;
      if (this.floatingPanel(id)?.tab.kind === DesktopDockKind.TERMINAL) { this.collapseFloatingTerminal(id); }
      else { this.closeDockTab(-1, id); }
      return true;
    }
    if (this.rightDock.expanded && this.sessionId && this.panel === 'session') {
      if (this.rightDock.fullscreen) { this.toggleDockFullscreen(); }
      else { this.toggleRightDock(); }
      return true;
    }
    if (this.panel !== 'session') {
      this.panel = 'session';
      return true;
    }
    return false;
  }

  /**
   * 目录归属键：优先当前已认证宿主，没有宿主（本机直连 / 冷启早期）时退回本机 origin。
   *
   * 不能用空串当键：本机直连模式的 `hostUrl` 就是空的，那样保存会被静默跳过，
   * 表现为"这次打开有、重启就没了"。
   */
  private pluginSectionsHostKey(): string {
    const host: string = desktopWorkspaceSelectionHost(this.hostUrl);
    if (host.length > 0) { return host; }
    if (this.selectionHost.length > 0) { return this.selectionHost; }
    return this.startupLocalOrigin;
  }

  /**
   * 冷启 / 换宿主时把上次记住的第三方设置分区目录放回 AppStorage。
   *
   * 只在当前还没有目录时填：插件面刚报上来的那一份更新，不能被旧的持久化值盖掉。
   */
  private restorePluginSettingsSections(): void {
    const key: string = this.pluginSectionsHostKey();
    if (key.length === 0 || this.pluginSectionsJson.length > 0) { return; }
    const context: common.Context | undefined = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const stored: string = readDesktopPluginSections(context, key);
    if (stored.length > 0) { AppStorage.setOrCreate<string>('dshPluginSettingsSections', stored); }
  }

  /** 插件面报来新目录（或清空）：按归属键持久化，下次打开设置直接有条目。 */
  private onPluginSectionsMirrored(): void {
    const context: common.Context | undefined = this.getUIContext().getHostContext();
    const key: string = this.pluginSectionsHostKey();
    if (context === undefined || key.length === 0) { return; }
    saveDesktopPluginSections(context, key, this.pluginSectionsJson);
  }

  /**
   * 自举面报到目录：写最新一份，并把收尾计时器往后推。
   *
   * 后到的报到更全：拿它覆盖前一份，而不是只认第一次。
   */
  private acceptBootstrapPluginSections(rows: DesktopNativePluginSection[], authoritative: boolean = false): void {
    const value: string = encodeDesktopPluginSections(rows);
    if ((value.length > 0 || (authoritative && rows.length === 0)) &&
      AppStorage.get<string>('dshPluginSettingsSections') !== value) {
      AppStorage.setOrCreate<string>('dshPluginSettingsSections', value);
    }
    this.armPluginBootstrapSettle();
  }

  /** R27-1：登记共享设置面（C）模块桥接收器（重复调用先注销旧接收器）。 */
  private registerSettingsSharedProbeSink(): void {
    this.releaseSettingsSharedProbeSink();
    const sink: DesktopSettingsSharedProbeSink = {
      hostUrl: (): string => this.hostUrl,
      onSections: (rows: DesktopNativePluginSection[]): void => { this.acceptSettingsSharedProbeSections(rows); },
      onSidebarSlots: (ids: string[]): void => { this.acceptSettingsSharedProbeSidebarSlots(ids); },
      onSidebarPanelSlots: (panels: DesktopNativeSidebarPanelSlot[]): void => {
        this.acceptSettingsSharedProbeSidebarPanelSlots(panels);
      },
      onForgeReview: (registered: boolean): void => { this.acceptSettingsSharedProbeForgeReview(registered); },
      onPresence: (hostUrl: string, active: boolean): void => {
        this.acceptSettingsSharedProbePresence(hostUrl, active);
      },
      onProbeSnapshot: (report: DesktopSurfaceProbeReport): void => {
        this.acceptSettingsSharedProbeSnapshot(report);
      }
    };
    this.settingsSharedProbeSink = sink;
    registerDesktopSettingsSharedProbeSink(sink);
  }

  /** R27-1：注销共享设置面桥接收器并收起首开窗口（页面销毁 / 重建时清理）。 */
  private releaseSettingsSharedProbeSink(): void {
    const sink: DesktopSettingsSharedProbeSink | undefined = this.settingsSharedProbeSink;
    if (sink !== undefined) { unregisterDesktopSettingsSharedProbeSink(sink); }
    this.settingsSharedProbeSink = undefined;
    this.endSettingsSharedProbeWindow();
  }

  /** R27-1：共享设置面（C）回报的目录与自举面同一口径接收；登记共享面已回报，关设置时不再冷启 A。 */
  private noteSettingsSharedProbeReported(): void {
    this.settingsSharedProbeReported = true;
    this.clearSettingsSharedProbeFallbackTimer();
  }

  /** R27-1：共享设置面（C）回报的目录与自举面同一口径接收。 */
  private acceptSettingsSharedProbeSections(rows: DesktopNativePluginSection[]): void {
    this.noteSettingsSharedProbeReported();
    this.acceptBootstrapPluginSections(rows);
  }

  /** R27-1：共享设置面（C）回报侧栏槽位（与 A 同一口径接收）。 */
  private acceptSettingsSharedProbeSidebarSlots(ids: string[]): void {
    this.noteSettingsSharedProbeReported();
    this.acceptSidebarSlots(ids);
  }

  /** R27-1：共享设置面（C）回报面板行清单（与 A 同一口径接收）。 */
  private acceptSettingsSharedProbeSidebarPanelSlots(panels: DesktopNativeSidebarPanelSlot[]): void {
    this.noteSettingsSharedProbeReported();
    this.acceptSidebarPanelSlots(panels);
  }

  /** R27-1：接收共享设置面回报的 Forge 评审入口预检（离线时收起入口）。 */
  private acceptSettingsSharedProbeForgeReview(registered: boolean): void {
    this.noteSettingsSharedProbeReported();
    this.forgeReviewRegistered = registered;
    if (!registered && this.panel === 'forge-review') { this.panel = 'session'; }
  }

  /** R29-1：共享设置面（C）的权威快照（刷新轮在设置已开时由在场 C 供数；同时刷新域镜像）。 */
  private acceptSettingsSharedProbeSnapshot(report: DesktopSurfaceProbeReport): void {
    this.noteSettingsSharedProbeReported();
    this.acceptSurfaceProbeSnapshot(report);
  }

  /**
   * R27-1：接收共享设置面（C）的在场状态。
   * · active ⇒ 首开宽限期内的 C 在场，暂停 A 并取消兜底计时；
   * · inactive ⇒ C 撤下（关闭预热 / 面板隐藏 / 加载失败）；设置仍开且非关闭收尾时，短窗口后放行 A 兜底。
   */
  private acceptSettingsSharedProbePresence(hostUrl: string, active: boolean): void {
    if (hostUrl.length === 0 || hostUrl !== this.hostUrl) { return; }
    // R31-1（R30-2 #7）：A 已被兜底放行后再收到晚到的 presence(true) 时只更新在场，
    // 不撤回已挂载的 A（避免 A 在加载中被销毁 / 反复重建）；兜底状态保留到本次设置会话结束。
    const catalogFallbackReleased: boolean = this.settingsSharedProbeFallback;
    if (active) {
      this.settingsSharedProbePresent = true;
      this.settingsSharedProbeFallback = false;
      if (catalogFallbackReleased) {
        this.settingsSharedProbeFallback = true;
        return;
      }
      this.clearSettingsSharedProbeFallbackTimer();
      // C 已挂载但迟迟不回报目录（加载失败 / 卡死）：收口窗口到点恢复 A 兜底（已回报则不需）。
      if (!this.settingsSharedProbeReported) {
        this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_REPORT_MS);
      }
      return;
    }
    this.settingsSharedProbePresent = false;
    if (!this.settingsOpen || !this.compatibleClientPlugins || this.settingsClosing) { return; }
    if (this.settingsSharedProbeFallback) { return; }
    this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_FAILOVER_MS);
  }

  /** R27-1：排共享设置面缺席 / 掉落 / 未回报的 A 兜底放行计时器。 */
  private armSettingsSharedProbeFallback(delay: number): void {
    this.clearSettingsSharedProbeFallbackTimer();
    this.settingsSharedProbeFallbackTimer = setTimeout((): void => {
      this.settingsSharedProbeFallbackTimer = -1;
      if (!this.settingsOpen || this.settingsClosing || !this.compatibleClientPlugins) { return; }
      if (delay === SETTINGS_SHARED_PROBE_REPORT_MS) {
        if (this.settingsSharedProbePresent && !this.settingsSharedProbeReported) {
          this.settingsSharedProbeFallback = true;
        }
        return;
      }
      if (this.settingsSharedProbePresent) { return; }
      this.settingsSharedProbeFallback = true;
    }, delay);
  }

  /** R27-1：清掉共享设置面缺席兜底 / 掉落接管定时器。 */
  private clearSettingsSharedProbeFallbackTimer(): void {
    if (this.settingsSharedProbeFallbackTimer !== -1) {
      clearTimeout(this.settingsSharedProbeFallbackTimer);
      this.settingsSharedProbeFallbackTimer = -1;
    }
  }

  /** R27-1：打开设置时重置共享设置面窗口；存在第三方时宽限期后若 C 仍未在场则放行 A 兜底。 */
  private beginSettingsSharedProbeWindow(): void {
    this.clearSettingsSharedProbeFallbackTimer();
    this.settingsSharedProbePresent = false;
    this.settingsSharedProbeFallback = false;
    this.settingsSharedProbeReported = false;
    if (!this.compatibleClientPlugins) { return; }
    this.armSettingsSharedProbeFallback(SETTINGS_SHARED_PROBE_FALLBACK_MS);
  }

  /** R27-1：设置打开期间目录是否已由共享设置面（C）覆盖（覆盖时 A 不挂载）。 */
  private settingsSharedCatalogCovered(): boolean {
    if (!this.settingsOpen || !this.compatibleClientPlugins) { return false; }
    if (!this.ready || this.hostUrl.length === 0) { return false; }
    if (this.settingsSharedProbeFallback) { return false; }
    return this.settingsSharedProbePresent || !this.settingsSharedProbeFallback;
  }

  /** R27-1：关闭设置 / 页面销毁时收起共享设置面窗口与定时器。 */
  private endSettingsSharedProbeWindow(): void {
    this.clearSettingsSharedProbeFallbackTimer();
    this.settingsSharedProbePresent = false;
    this.settingsSharedProbeFallback = false;
  }

  /**
   * 接收侧栏槽位预检：只保留白名单里的真实槽位，并按固定清单顺序去重。
   * 清单没变就不动 @State；变了也只挂命中槽位，未命中槽位不创建任何 ArkWeb。
   */
  private acceptSidebarSlots(ids: string[]): void {
    const allowed: string[] = desktopSidebarSlotIds();
    const next: string[] = [];
    for (let i = 0; i < allowed.length; i++) {
      const id: string = allowed[i];
      if (ids.some((row: string): boolean => row === id)) { next.push(id); }
    }
    if (next.length === this.sidebarSlotHits.length &&
      next.every((id: string, index: number): boolean => this.sidebarSlotHits[index] === id)) {
      this.armPluginBootstrapSettle();
      return;
    }
    this.sidebarSlotHits = next;
    this.armPluginBootstrapSettle();
  }

  /**
   * 接收面板行清单（与侧栏槽位命中同一份设置快照）：只保留面板 id 合法的行、按 panelId 去重。
   * 内容不变不动 @State；行由这份列表提供，宿主不再自行拼装面板行。
   */
  private acceptSidebarPanelSlots(panels: DesktopNativeSidebarPanelSlot[]): void {
    if (this.startupPanelCount > 0) { this.startupPanelCount = 0; }
    const next: DesktopNativeSidebarPanelSlot[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < panels.length && next.length < 32; i++) {
      const panelId: string = desktopSidebarPanelId(panels[i].panelId);
      if (!panelId || panelId !== panels[i].panelId || seen.has(panelId) || !panels[i].label.trim()) { continue; }
      if (!panels[i].icon && !panels[i].trailing && panelId !== 'dshm-device-control' && panelId !== 'dshm-floating-ball') {
        continue;
      }
      seen.add(panelId);
      next.push({ panelId: panelId, icon: panels[i].icon, trailing: panels[i].trailing, label: panels[i].label });
    }
    if (this.samePanelRows(next, this.sidebarPanelSlots)) {
      this.armPluginBootstrapSettle();
      return;
    }
    if (this.focusedPanelRow && !seen.has(this.focusedPanelRow)) { this.focusedPanelRow = ''; }
    if (this.hoveredChromeButton.startsWith('panel:') && !seen.has(this.hoveredChromeButton.substring(6))) {
      this.hoveredChromeButton = '';
    }
    this.sidebarPanelSlots = next;
    this.armPluginBootstrapSettle();
  }

  private sidebarRows(): DesktopNativeSidebarPanelSlot[] {
    if (this.compatibleClientPlugins) { return this.sidebarPanelSlots; }
    return this.bundledPanelSlots.length > 0 && this.authenticatedLocalOwner() ? this.bundledPanelSlots : [];
  }

  private clearBundledPanelRows(): void {
    if (this.bundledPanelSlots.length === 0) { return; }
    if (this.bundledPanelSlots.some((row: DesktopNativeSidebarPanelSlot): boolean =>
      this.sidebarPanelActive(row.panelId))) {
      this.panel = 'session';
      this.sidebarPanelTarget = '';
    }
    for (const panel of this.bundledPanelSlots) {
      if (this.focusedPanelRow === panel.panelId) { this.focusedPanelRow = ''; }
      if (this.hoveredChromeButton === 'panel:' + panel.panelId) { this.hoveredChromeButton = ''; }
    }
    this.bundledPanelSlots = [];
  }

  private invalidatePanelManifest(): void {
    this.registerChatImport();
    this.compatibleClientPluginsGeneration++;
    this.compatibleManifestRequestPending = false;
    this.compatibleManifestRequestData = undefined;
    this.compatibleManifestRequestHost = '';
    this.clearBundledPanelRows();
  }

  private readBundledPanelRows(manifest: DesktopSurfaceManifest, generation: number, host: string): void {
    const owner = this.data;
    if (owner === undefined || !desktopLocalDirectoryHost(host) || !owner.matchesDirectoryConnection(host) ||
      !bundledPanelClientEnabled(manifest)) {
      this.clearBundledPanelRows();
      return;
    }
    verifiesBundledPanelClient(this.surfaceCacheContext()).then((verified: boolean): void => {
      if (generation !== this.compatibleClientPluginsGeneration || this.hostUrl !== host || owner !== this.data ||
        !this.surfaceManifestKnown || this.surfaceManifestRev !== manifest.rev || this.compatibleClientPlugins) { return; }
      const localOwner: boolean = this.pageActive && desktopLocalDirectoryHost(host) &&
        owner.matchesDirectoryConnection(host);
      const rows = desktopBundledPanelRows(manifest, localOwner, verified,
        (resource: Resource): string => this.windowTitleText(resource));
      if (rows.length === 0) { this.clearBundledPanelRows(); return; }
      if (this.bundledPanelSlots.length === rows.length && rows.every((row: DesktopNativeSidebarPanelSlot,
        index: number): boolean => row.panelId === this.bundledPanelSlots[index].panelId &&
        row.label === this.bundledPanelSlots[index].label)) { return; }
      this.bundledPanelSlots = rows;
    });
  }

  private openPanelDirectory(): void {
    this.cordisPanelPlugin = '';
    this.sidebarPanelTarget = '';
    this.panel = 'plugin-panels';
  }

  // Capture the data owner, so a queued click from a previous connection cannot navigate the new one.
  private sidebarPanelAction(id: string, owner?: DesktopWorkspaceData): () => void {
    return (): void => {
      if (!this.pageActive || !this.pageVisible || this.switching || this.sidebarRootSlotReady ||
        owner === undefined || owner !== this.data || !this.hostUrl || !id || desktopSidebarPanelId(id) !== id ||
        !this.sidebarRows().some((row: DesktopNativeSidebarPanelSlot): boolean => row.panelId === id)) { return; }
      if (id === 'plugins') { this.openPlugins(); return; }
      if (id === 'schedules') { this.panel = 'schedule'; return; }
      this.cordisPanelPlugin = '';
      this.sidebarPanelTarget = id;
      this.panel = 'plugin-panels';
    };
  }

  private panelSelected(id: string): void {
    if (this.panel !== 'plugin-panels' || this.cordisPanelPlugin || !id || desktopSidebarPanelId(id) !== id) { return; }
    if (this.sidebarPanelTarget !== id) { this.sidebarPanelTarget = id; }
    this.closeSidebarDrawer();
  }

  private sidebarPanelActive(id: string): boolean {
    return this.panel === 'plugin-panels' && !this.cordisPanelPlugin && this.sidebarPanelTarget === id;
  }

  /** 该槽位当前是否确有第三方注册（只有命中才允许挂投影层）。 */
  private sidebarSlotHit(slotId: string): boolean {
    return this.sidebarSlotHits.some((row: string): boolean => row === slotId);
  }

  /**
   * 面板行工厂槽的命中预检：工厂定义来源是第三方时，预检清单里会出现该工厂槽名。
   * 每个面板行**共用**这一份预检结论，真正的"是不是本行"由页面按注入的面板 id 判
   * （台账标签 + 唯一面板按钮 + 包装内第三方），所以这里只要求面板 id 合法。
   */
  private sidebarPanelSlotHit(slotId: string, panelId: string): boolean {
    return this.hostUrl.length > 0 && desktopSidebarPanelFactorySlot(slotId) &&
      desktopSidebarPanelId(panelId).length > 0 && this.sidebarSlotHit(slotId);
  }

  /**
   * 插件启停后重新预检侧栏槽位：复用同一块常驻设置自举面（不新开 WebView）。
   * 已卸载就重新挂载；仍在挂载时它自己的轮询会读出新清单。
   */
  private rearmSidebarSlotProbe(): void {
    if (!this.pageActive) { return; }
    this.pluginCatalogBootstrapDone = false;
    this.pluginCatalogBootstrapArmed = true;
    this.resetShellProbeSettle();
  }

  /** 静默 4 秒没收尾就卸掉自举面；25 秒硬上限在 aboutToAppear 里兜底。 */
  private armPluginBootstrapSettle(): void {
    if (this.pluginBootstrapSettleTimer !== -1) { clearTimeout(this.pluginBootstrapSettleTimer); }
    this.pluginBootstrapSettleTimer = setTimeout((): void => {
      this.pluginBootstrapSettleTimer = -1;
      this.pluginCatalogBootstrapDone = true;
    }, 4000);
  }

  /**
   * R235-P3：P 探针每收到一份槽位报到就把静默窗往后推；窗内无新报到且 inspector 不在途，
   * 到点整棵卸载 P 面。inspector 清单 / 预检在途时不允许收口，保留检查器探针。
   */
  private armShellProbeSettle(): void {
    if (this.shellProbeSettleTimer !== -1) { clearTimeout(this.shellProbeSettleTimer); }
    this.shellProbeSettleTimer = setTimeout((): void => {
      this.shellProbeSettleTimer = -1;
      if (this.surfaceManifestHasInspector || this.inspectorRequested) { return; }
      this.shellProbeSettled = true;
    }, SURFACE_ROUND_SETTLE_MS);
  }

  /** R235-P3：新一轮 / 换宿主 / 插件变更 / 重新武装时复位 P 探针收口态（清定时器并允许重建）。 */
  private resetShellProbeSettle(): void {
    if (this.shellProbeSettleTimer !== -1) { clearTimeout(this.shellProbeSettleTimer); }
    this.shellProbeSettleTimer = -1;
    this.shellProbeSettled = false;
  }

  /** 放行冷启自举面：等首帧与首段对话落定 800ms，别和它们抢渲染线程。 */
  private armPluginCatalogBootstrap(): void {
    if (this.pluginBootstrapArmedOnce) { return; }
    this.pluginBootstrapArmedOnce = true;
    setTimeout((): void => { this.pluginCatalogBootstrapArmed = true; }, 800);
  }

  /**
   * 要不要挂目录面：冷启读一份，以及设置壳开着的时候常驻。
   *
   * 设置壳开着要常驻：插件启停会让宿主重新注册 `settings.section`，目录面重载后回报，
   * 原生导航当场跟着变（不用关掉设置再开）。壳关掉后自举已收尾，面自然卸掉。
   */
  private pluginCatalogBootstrapNeeded(): boolean {
    // R25-7：已知没有任何可贡献的原版客户端插件时，自举目录面（整页 ArkWeb）与轮询一律不启动。
    if (!this.compatibleClientPlugins) { return false; }
    if (!this.ready || this.hostUrl.length === 0) { return false; }
    return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);
  }

  /** R25-7：随主 WebUI 内置、永不单独贡献外部 client 模块的 stock 核心 bundle。 */
  private stockWebBundle(name: string): boolean {
    return name === '@deepseek-ai/dsh-base' || name === '@deepseek-ai/dsh-web-app' ||
      name === '@deepseek-ai/dsh-desktop-host' || name === '@deepseek-ai/dsh-headless' ||
      name === '@deepseek-ai/dsh-sdk-app' || name === '@deepseek-ai/dsh-sdk-preset' ||
      name === '@deepseek-ai/dsh-acp-app' || name === '@deepseek-ai/dsh-sdk-minimal' ||
      name === '@deepseek-ai/dsh-experimental-tool-worktree' || name === '@deepseek-ai/dsh-client-ui-exec-host';
  }

  /** R25-7：从真实 bundle 清单判定是否存在已启用、可能贡献原版槽位的客户端插件。 */
  private compatibleClientPluginsFrom(result: RpcResult): boolean {
    for (const row of desktopHostItems(result)) {
      const name: string = getString(row, 'name') ?? '';
      if (name.length === 0 || this.stockWebBundle(name)) { continue; }
      if (getBoolean(row, 'enabled') !== true) { continue; }
      if ((getString(row, 'availability') ?? '') === 'missing') { continue; }
      return true;
    }
    return false;
  }

  /**
   * R25-7 / R39-2：接受一次清单读数（功能 UI 放行口径 next：失败保守 true 保功能 UI 可达）。
   * 是否真实清单确认取 `compatibleAcceptConfirmed`（默认 true = manifest 权威 / legacy 成功读数；
   * legacy RPC 失败 / 异常 fail-open 调用前置 false）：仅 next && confirmed 才允许预热 / 保留隐藏 C。
   */
  private acceptCompatibleClientPlugins(next: boolean): void {
    if (!next && this.startupPanelCount > 0) { this.clearStartupPanelSpace(); }
    // R27-1：零第三方硬门禁镜像到 AppStorage，供设置面板同步停止 / 恢复共享设置面预热与预检。
    AppStorage.setOrCreate<boolean>('dshPluginCompatible', next);
    const confirmedPrevious: boolean = this.compatibleClientPluginsConfirmed;
    const confirmed: boolean = this.compatibleAcceptConfirmed && next;
    AppStorage.setOrCreate<boolean>(PLUGIN_COMPATIBLE_CONFIRMED_KEY, confirmed);
    this.compatibleClientPluginsConfirmed = confirmed;
    if (confirmedPrevious !== confirmed) {
      this.prewarmTimingLog('manifest.confirmed', 'confirmed=' + (confirmed ? 1 : 0) + ' compat=' + (next ? 1 : 0));
    }
    if (next === this.compatibleClientPlugins) {
      // R38-1：清单仍为真实第三方（如插件变更后重查同值）时重排一次空闲预热（幂等）。
      if (next) { this.scheduleSettingsOverlayPrewarm(); }
      // R39-2：未确认（legacy fail-open）不保留 / 不预热隐藏 overlay 树；真实零第三方由下方释放。
      if (next && !confirmed) { this.releaseSettingsOverlay('not-eligible'); }
      return;
    }
    if (next) {
      if (this.settingsOpen) { this.beginSettingsSharedProbeWindow(); }
    }
    if (!next) { this.endSettingsSharedProbeWindow(); }
    if (!next) { this.releaseSettingsSurfacePool('zero-thirdparty'); }
    // R38-1：零第三方不预热 / 不保留透明停放树（R25-7 零第三方 0 预热）。
    if (!next) { this.releaseSettingsOverlay('zero-thirdparty'); }
    // R39-2：fail-open 未确认真实第三方同样不得保留隐藏预热 / 停放 overlay。
    if (next && !confirmed) { this.releaseSettingsOverlay('not-eligible'); }
    this.compatibleClientPlugins = next;
    // R38-1：真实第三方兼容清单为真 -> 空闲 1.2s 后 opacity(0) 预挂同一 R37 overlay。
    if (next) { this.scheduleSettingsOverlayPrewarm(); }
    if (next) { return; }
    this.shellSlotModes = '';
    this.shellBottomMeasured = 0;
    if (this.sidebarSlotHits.length > 0) { this.sidebarSlotHits = []; }
    if (this.sidebarPanelSlots.length > 0) { this.sidebarPanelSlots = []; }
    this.releaseShellInspector(false);
    // R29-1：零第三方（启发式或清单权威）清缓存与域镜像、停刷新轮。
    this.cancelSurfaceRound();
    this.cancelSurfaceManifestRetry();
    this.surfaceCacheRecord = undefined;
    clearDesktopSurfaceCache(this.surfaceCacheContext());
    this.clearSurfaceDomainMirror();
    if (!this.surfaceManifestKnown) { this.surfaceCacheValidated = true; }
  }

  /** R25-7：换宿主时作废旧读数；新宿主在 onPluginManagerChanged（onReady）时重查。 */
  private resetCompatibleClientPlugins(): void {
    this.invalidatePanelManifest();
    if (this.sidebarPanelSlots.length > 0) { this.sidebarPanelSlots = []; }
    AppStorage.setOrCreate<boolean>('dshPluginCompatible', false);
    AppStorage.setOrCreate<boolean>(PLUGIN_COMPATIBLE_CONFIRMED_KEY, false);
    this.compatibleClientPluginsConfirmed = false;
    this.compatibleAcceptConfirmed = true;
    if (this.compatibleClientPlugins) { this.compatibleClientPlugins = false; }
    this.endSettingsSharedProbeWindow();
    // R28-1：零第三方 / 换宿主复位时旧读数作废，暖实例一并释放（零第三方不保活）。
    this.releaseSettingsSurfacePool('zero-thirdparty');
    // R38-1：零第三方 / 换宿主复位时透明预热 / 停放 overlay 一并释放（零第三方 0 预热）。
    this.releaseSettingsOverlay('zero-thirdparty');
    // R29-1：换宿主 / 稳态复位：清单缓存、域镜像、刷新轮与重试一律作废（旧宿主结论绝不粘到新宿主）。
    this.resetSurfaceCacheState();
  }

  /**
   * R25-7 / R29-1：按需查一次真实清单（单次宿主 RPC，不新增任何整页 WebView）。
   *
   * R29-1 起优先读 `dshmSurface/manifest`（rev+release 命中缓存 ⇒ 一次刷新都不做、隐藏整页 0）；
   * 清单 RPC 失败 / 超时（2s）/ 双层 ok 不全 / 字段缺失 / schema 不符 / 旧宿主无该端点 ⇒ 走内联
   * `legacy`（原 R25-7 `pluginManager/listBundles` 启发式，失败保守放行 true），并保留 R27-1 探针，
   * 绝不把失败载荷里的 `hasThirdPartyClient:false` 当真零第三方，也不写缓存。
   */
  private refreshCompatibleClientPlugins(): void {
    const data = this.data;
    const host = this.hostUrl;
    if (data === undefined || host.length === 0) { return; }
    // R40-1：链路未就绪时不提前发 RPC（避免启动早期失败耗尽重试 / fail-open 延后确认）；link-ready 回调补查。
    if (!data.linkAvailable()) {
      this.prewarmTimingLog('manifest.defer', 'link=0');
      return;
    }
    // R40-1：同一宿主已有在途真实清单请求时复用在途结果（不重复发包 / 不翻代数作废前一次）。
    if (this.compatibleManifestRequestPending && this.compatibleManifestRequestData === data &&
      this.compatibleManifestRequestHost === host) {
      this.prewarmTimingLog('manifest.reuse', 'inflight=1');
      return;
    }
    // No previous local panel snapshot can authorize a click while a new owner manifest is pending.
    if (this.bundledPanelSlots.length > 0) { this.clearBundledPanelRows(); }
    this.compatibleManifestRequestPending = true;
    this.compatibleManifestRequestData = data;
    this.compatibleManifestRequestHost = host;
    const generation: number = ++this.compatibleClientPluginsGeneration;
    this.prewarmTimingLog('manifest.start', 'gen=' + generation);
    const settleManifest = (): void => {
      if (this.compatibleManifestRequestData === data && this.compatibleManifestRequestHost === host) {
        this.compatibleManifestRequestPending = false;
        this.compatibleManifestRequestData = undefined;
        this.compatibleManifestRequestHost = '';
      }
    };
    let settled: boolean = false;
    const legacy = (): void => {
      this.prewarmTimingLog('manifest.legacy', 'gen=' + generation);
      data.actions.call('pluginManager/listBundles').then((result: RpcResult): void => {
        if (generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host) { return; }
        settleManifest();
        this.prewarmTimingLog('manifest.legacyResult', 'ok=' + (result.ok ? 1 : 0));
        // R39-2：legacy 成功读数（result.ok）= 真实清单确认；失败保守 fail-open 仅放行功能 UI、不预热隐藏 C。
        this.compatibleAcceptConfirmed = result.ok;
        this.acceptCompatibleClientPlugins(result.ok ? this.compatibleClientPluginsFrom(result) : true);
        this.compatibleAcceptConfirmed = true;
        this.acceptLegacySurfaceFallback();
      }).catch((): void => {
        if (generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host) { return; }
        settleManifest();
        this.prewarmTimingLog('manifest.legacyResult', 'ok=0');
        this.compatibleAcceptConfirmed = false;
        this.acceptCompatibleClientPlugins(true);
        this.compatibleAcceptConfirmed = true;
        this.acceptLegacySurfaceFallback();
      });
    };
    // 单次清单 RPC 软超时：旧宿主 404 悬挂 / 卡死时不干等，直接落回旧启发式。
    const timeout = setTimeout((): void => {
      if (settled || generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host) {
        return;
      }
      settled = true;
      this.prewarmTimingLog('manifest.timeout', 'gen=' + generation);
      legacy();
    }, SURFACE_MANIFEST_TIMEOUT_MS);
    data.actions.call(SURFACE_MANIFEST_ENDPOINT).then((manifestResult: RpcResult): void => {
      if (settled || generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      const manifest: DesktopSurfaceManifest | undefined = parseDesktopSurfaceManifest(manifestResult);
      if (manifest === undefined) { legacy(); return; }
      settleManifest();
      this.acceptSurfaceManifest(manifest, generation, host);
    }).catch((): void => {
      if (settled || generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      this.prewarmTimingLog('manifest.fail', 'error=1');
      legacy();
    });
  }

  // ─────────────── R29-1（M2）：清单命中 / 刷新轮 / 缓存失效状态机 ───────────────

  /** 缓存 / 域镜像归属键：与插件分区目录同一宿主口径（本机直连用 startupLocalOrigin 兜底）。 */
  private surfaceCacheHostKey(): string {
    return this.pluginSectionsHostKey();
  }

  private surfaceCacheContext(): common.Context | undefined {
    return this.getUIContext().getHostContext();
  }

  /** 稳态抑制：清单已知且已按 rev+release 校验 / 零第三方 / 本轮已收口 ⇒ 隐藏整页探针不挂。 */
  private surfaceProbeSuppressed(): boolean {
    return this.surfaceManifestKnown && this.surfaceCacheValidated;
  }

  /** A（冷启 / 设置自举目录面）抑制：设置打开时仍按 R27-1 由 C 覆盖 / 兜底窗口决定，不抑制。 */
  private surfaceBootstrapSuppressed(): boolean {
    if (this.settingsOpen) { return false; }
    return this.surfaceProbeSuppressed();
  }

  /** P（整壳槽探针 / 实验 inspector）抑制：清单 clientEntries 含官方 inspector 时保留预检。 */
  private surfaceShellProbeSuppressed(): boolean {
    // R235-P3：报到完成 + 静默窗结束即整棵卸载（与 R29-1 稳态抑制并列收口；可被新一轮重建）。
    if (this.shellProbeSettled) { return true; }
    if (!this.surfaceProbeSuppressed()) { return false; }
    return !this.surfaceManifestHasInspector;
  }

  /** 域注册表镜像写入（编码后 ≤8192 的单行串；covered=true 表示权威可信）。 */
  private mirrorSurfaceDomainRows(rows: DesktopNativeDomainRegistrySlot[]): void {
    const encoded: string = encodeSurfaceDomainRows(rows);
    if (this.surfaceDomainMirror !== encoded) { this.surfaceDomainMirror = encoded; }
    if (!this.surfaceDomainMirrorCovered) { this.surfaceDomainMirrorCovered = true; }
    if (AppStorage.get<string>('dshSurfaceDomainMirror') !== encoded) {
      AppStorage.setOrCreate<string>('dshSurfaceDomainMirror', encoded);
    }
    if (AppStorage.get<boolean>('dshSurfaceDomainMirrorCovered') !== true) {
      AppStorage.setOrCreate<boolean>('dshSurfaceDomainMirrorCovered', true);
    }
  }

  /** 域注册表镜像失效（零第三方 / 换宿主 / rev 变化 / 清缓存）。 */
  private clearSurfaceDomainMirror(): void {
    if (this.surfaceDomainMirror.length === 0 && !this.surfaceDomainMirrorCovered) { return; }
    this.surfaceDomainMirror = '';
    this.surfaceDomainMirrorCovered = false;
    AppStorage.setOrCreate<string>('dshSurfaceDomainMirror', '');
    AppStorage.setOrCreate<boolean>('dshSurfaceDomainMirrorCovered', false);
  }

  private cancelSurfaceRoundTimers(): void {
    if (this.shellProbeSettleTimer !== -1) {
      clearTimeout(this.shellProbeSettleTimer);
      this.shellProbeSettleTimer = -1;
    }
    if (this.surfaceRoundSettleTimer !== -1) {
      clearTimeout(this.surfaceRoundSettleTimer);
      this.surfaceRoundSettleTimer = -1;
    }
    if (this.surfaceRoundDeadlineTimer !== -1) {
      clearTimeout(this.surfaceRoundDeadlineTimer);
      this.surfaceRoundDeadlineTimer = -1;
    }
  }

  private cancelSurfaceRound(): void {
    this.cancelSurfaceRoundTimers();
    this.cancelSurfaceRoundRetry();
    this.surfaceRoundId = 0;
    this.surfaceRoundSettings = undefined;
    this.surfaceRoundShell = undefined;
  }

  private cancelSurfaceRoundRetry(): void {
    if (this.surfaceRoundRetryTimer !== -1) {
      clearTimeout(this.surfaceRoundRetryTimer);
      this.surfaceRoundRetryTimer = -1;
    }
  }

  private cancelSurfaceManifestRetry(): void {
    if (this.surfaceManifestRetryTimer !== -1) {
      clearTimeout(this.surfaceManifestRetryTimer);
      this.surfaceManifestRetryTimer = -1;
    }
  }

  private clearStartupPanelSpace(): void {
    clearTimeout(this.startupPanelTimer);
    this.startupPanelTimer = -1;
    this.startupPanelOrigin = '';
    this.startupOwnerPending = false;
    if (this.startupPanelCount > 0) { this.startupPanelCount = 0; }
  }

  /** 首挂可能先收到空地址，再收到本机启动链接。只借用上次的行数，所有动作仍须经过实时清单。 */
  private initialSurfaceBinding(): boolean {
    const first = !this.surfaceHostBound;
    const url = this.hostUrl;
    if (url) { this.surfaceHostBound = true; }
    if (!first || !this.startupMainWindow || !this.pageActive) {
      this.clearStartupPanelSpace();
      // 子窗首次打开不应清空主窗的共享缓存。
      return first && !this.startupMainWindow;
    }
    const host = url ? desktopWorkspaceSelectionHost(url) : this.validatedLocalResumeOrigin();
    if (!host && !url) { return true; }
    if (!host || (url.length > 0 && !desktopLocalDirectoryHost(url)) ||
      (this.startupPanelOrigin.length > 0 && this.startupPanelOrigin !== host)) {
      this.clearStartupPanelSpace();
      return false;
    }
    if (this.startupPanelOrigin === host) { return true; }
    this.startupPanelOrigin = host;
    const cached = readDesktopSurfaceCache(this.surfaceCacheContext(), host);
    if (cached === undefined || cached.sidebarSlots.includes('sidebar') || cached.sidebarPanelSlots.length === 0 ||
      cached.sidebarPanelSlots.length > 4) { return true; }
    this.startupPanelCount = cached.sidebarPanelSlots.length;
    this.startupOwnerPending = !this.securityHealthy;
    this.startupPanelTimer = setTimeout((): void => { this.clearStartupPanelSpace(); }, 4000);
    return true;
  }

  /** 清空运行时状态。只有首次绑定能保留待校验的落盘记录，换宿主或重连仍强制作废。 */
  private resetSurfaceCacheState(): void {
    this.cancelSurfaceRound();
    this.resetShellProbeSettle();
    this.cancelSurfaceManifestRetry();
    this.surfaceManifestRetryUsed = false;
    this.surfaceManifestKnown = false;
    this.surfaceManifestHasThirdParty = false;
    this.surfaceManifestHasInspector = false;
    this.surfaceManifestRev = '';
    this.surfaceReleaseKey = '';
    this.surfaceCacheRecord = undefined;
    this.surfaceRoundRetryCount = 0;
    this.surfaceCacheValidated = false;
    if (!this.initialSurfaceBinding()) { clearDesktopSurfaceCache(this.surfaceCacheContext()); }
    this.clearSurfaceDomainMirror();
  }

  /** 插件启停 / 升级 / 安装（非首连 onReady）：rev 未必变，主动作废缓存并允许下一拍重探一轮。 */
  private invalidateSurfaceCacheForPluginChange(): void {
    this.clearStartupPanelSpace();
    this.invalidatePanelManifest();
    this.resetSecurityCenter();
    this.checkSecurityCenter();
    this.cancelSurfaceRound();
    this.resetShellProbeSettle();
    this.cancelSurfaceManifestRetry();
    this.surfaceManifestRetryUsed = false;
    this.surfaceRoundRetryCount = 0;
    this.surfaceCacheRecord = undefined;
    this.surfaceCacheValidated = false;
    clearDesktopSurfaceCache(this.surfaceCacheContext());
    this.clearSurfaceDomainMirror();
  }

  /** 诊断日志：只输出状态名、rev 前 8 位与计数（绝不打印载荷 / url / 凭据）。 */
  private logSurfaceState(state: string): void {
    hilog.info(0x0D5A, 'DshSurfaceCache', 'state=%{public}s rev=%{public}s manifest=%{public}d validated=%{public}d',
      state, surfaceManifestRevPrefix(this.surfaceManifestRev), this.surfaceManifestKnown ? 1 : 0,
      this.surfaceCacheValidated ? 1 : 0);
  }

  /**
   * R29-1：清单 RPC 不可用（超时 / 异常 / 双层 ok 不全 / 字段缺失 / schema 不符 / 旧宿主）：
   * 完全落回 R25-7 旧启发式 + R27-1 探针；清缓存与域镜像、不写缓存；1500ms 后最多重试一次。
   */
  private acceptLegacySurfaceFallback(): void {
    this.clearStartupPanelSpace();
    this.registerChatImport();
    this.clearBundledPanelRows();
    this.surfaceManifestKnown = false;
    this.surfaceManifestHasThirdParty = false;
    this.surfaceManifestHasInspector = false;
    this.surfaceManifestRev = '';
    this.surfaceReleaseKey = '';
    this.cancelSurfaceRound();
    this.surfaceRoundRetryCount = 0;
    this.surfaceCacheRecord = undefined;
    clearDesktopSurfaceCache(this.surfaceCacheContext());
    this.clearSurfaceDomainMirror();
    this.surfaceCacheValidated = false;
    if (!this.surfaceManifestRetryUsed) {
      this.surfaceManifestRetryUsed = true;
      this.cancelSurfaceManifestRetry();
      this.surfaceManifestRetryTimer = setTimeout((): void => {
        this.surfaceManifestRetryTimer = -1;
        if (this.data === undefined || this.hostUrl.length === 0 || this.surfaceManifestKnown) { return; }
        this.refreshCompatibleClientPlugins();
      }, SURFACE_MANIFEST_RETRY_DELAY_MS);
    }
    this.logSurfaceState('fallback-legacy');
  }

  /**
   * R29-1：清单成功解析（result.ok && payload.ok 已由 parseDesktopSurfaceManifest 验证）。
   * · 权威零第三方 ⇒ 清缓存 / 清镜像 / 停探针（R25-7 硬门禁）；
   * · 有第三方 ⇒ 读当前宿主缓存，rev+release 一致且记录齐备（含域行）⇒ 命中：应用状态、不挂 A/P；
   *   否则作废旧缓存并开一轮刷新（A + P 各一次，收口后写缓存并关闭探针闸门）。
   */
  private acceptSurfaceManifest(manifest: DesktopSurfaceManifest, generation: number, host: string): void {
    if (generation !== this.compatibleClientPluginsGeneration || this.hostUrl !== host) { return; }
    this.prewarmTimingLog('manifest.ok', 'gen=' + generation + ' thirdparty=' + (manifest.hasThirdPartyClient ? 1 : 0));
    this.surfaceManifestKnown = true;
    this.surfaceManifestRetryUsed = false;
    this.cancelSurfaceManifestRetry();
    // R31-1：清单刷新是新的重试预算（之前的超时补轮次数不跨清单刷新累计）。
    this.cancelSurfaceRoundRetry();
    this.surfaceRoundRetryCount = 0;
    this.surfaceManifestHasThirdParty = manifest.hasThirdPartyClient;
    this.surfaceManifestHasInspector = manifest.hasInspectorEntry;
    const changed: boolean = this.surfaceManifestRev !== manifest.rev || this.surfaceReleaseKey !== manifest.releaseKey;
    if (changed) { this.clearSurfaceDomainMirror(); }
    this.surfaceManifestRev = manifest.rev;
    this.surfaceReleaseKey = manifest.releaseKey;
    this.registerChatImport(manifest);
    if (!manifest.hasThirdPartyClient) {
      this.acceptCompatibleClientPlugins(false);
      this.cancelSurfaceRound();
      this.surfaceCacheRecord = undefined;
      clearDesktopSurfaceCache(this.surfaceCacheContext());
      this.clearSurfaceDomainMirror();
      this.surfaceCacheValidated = true;
      this.readBundledPanelRows(manifest, generation, host);
      this.logSurfaceState('manifest-zero');
      return;
    }
    this.clearBundledPanelRows();
    this.acceptCompatibleClientPlugins(true);
    const hostKey: string = this.surfaceCacheHostKey();
    const cached: DesktopSurfaceCacheRecord | undefined = readDesktopSurfaceCache(this.surfaceCacheContext(), hostKey);
    if (cached !== undefined && cached.domainRows !== null &&
      surfaceCacheRecordMatches(cached, hostKey, manifest.rev, manifest.releaseKey)) {
      this.surfaceCacheRecord = cached;
      this.applySurfaceCacheRecord(cached);
      this.cancelSurfaceRound();
      this.surfaceCacheValidated = true;
      this.logSurfaceState('cache-hit');
      return;
    }
    if (cached !== undefined || hostKey.length === 0) { clearDesktopSurfaceCache(this.surfaceCacheContext()); }
    this.surfaceCacheRecord = undefined;
    this.startSurfaceRound();
  }

  /** 开一轮刷新（每次未命中 / 失效只此一轮）：A 与 P 各探一次，12s 硬超时收口。 */
  private startSurfaceRound(): void {
    this.cancelSurfaceRound();
    this.resetShellProbeSettle();
    this.cancelSurfaceManifestRetry();
    const round: number = ++this.surfaceRoundSerial;
    this.surfaceRoundId = round;
    this.surfaceRoundSettings = undefined;
    this.surfaceRoundShell = undefined;
    this.surfaceCacheValidated = false;
    // 开放一次自举目录面 A（仍受 R25-7 零第三方 / R27-1 共享设置面覆盖闸门约束）。
    this.pluginCatalogBootstrapDone = false;
    if (this.pluginBootstrapArmedOnce) { this.pluginCatalogBootstrapArmed = true; }
    this.surfaceRoundDeadlineTimer = setTimeout((): void => {
      if (round !== this.surfaceRoundId) { return; }
      this.surfaceRoundDeadlineTimer = -1;
      this.finalizeSurfaceRound(true);
    }, SURFACE_REFRESH_TIMEOUT_MS);
    this.logSurfaceState('round-start');
  }

  private samePanelRows(rows: DesktopNativeSidebarPanelSlot[], previous: DesktopNativeSidebarPanelSlot[]): boolean {
    return rows.length === previous.length && rows.every((row: DesktopNativeSidebarPanelSlot, index: number): boolean =>
      row.panelId === previous[index].panelId && row.icon === previous[index].icon &&
      row.trailing === previous[index].trailing && row.label === previous[index].label);
  }

  /** 有序比较设置分区目录：id/label/before 逐行一致；before 缺省与空串等价。 */
  private sameSurfaceSections(left: DesktopNativePluginSection[], right: DesktopNativePluginSection[]): boolean {
    if (left.length !== right.length) { return false; }
    for (let i = 0; i < left.length; i++) {
      const a: DesktopNativePluginSection = left[i];
      const b: DesktopNativePluginSection = right[i];
      if (a.id !== b.id || a.label !== b.label || (a.before ?? '') !== (b.before ?? '')) { return false; }
    }
    return true;
  }

  /** Only a complete, current settings document can contradict a previously validated record.
   * Leave the hidden probes parked. The next manifest check will rebuild both halves together.
   */
  private refreshLatePanelRows(report: DesktopSurfaceProbeReport): void {
    const cached = this.surfaceCacheRecord;
    if (!this.pageActive || !this.surfaceCacheValidated || !this.surfaceManifestKnown || !this.surfaceManifestHasThirdParty ||
      !this.compatibleClientPlugins || !report.fullSettings || report.domainRegistry === null || cached === undefined ||
      !surfaceCacheRecordMatches(cached, this.surfaceCacheHostKey(), this.surfaceManifestRev, this.surfaceReleaseKey)) { return; }
    const slots = report.sidebarSlots;
    if (this.samePanelRows(report.sidebarPanelSlots, cached.sidebarPanelSlots) &&
      slots.length === cached.sidebarSlots.length && slots.every((id: string): boolean => cached.sidebarSlots.includes(id)) &&
      this.sameSurfaceSections(cached.sections, report.sections)) {
      return;
    }
    this.surfaceCacheRecord = undefined;
    clearDesktopSurfaceCache(this.surfaceCacheContext());
    // A newly mounted surface may omit its first empty, deduplicated registration callback.
    this.acceptBootstrapPluginSections(report.sections, true);
    this.acceptSidebarSlots(slots);
    this.acceptSidebarPanelSlots(report.sidebarPanelSlots);
  }

  /** Duplicate polling samples must not postpone settling. Registration changes restart only the quiet timer. */
  private resetSurfaceSettle(previous: DesktopSurfaceProbeReport | undefined, report: DesktopSurfaceProbeReport): void {
    if (this.surfaceRoundSettleTimer === -1 || previous === undefined) { return; }
    if (previous.forgeReview === report.forgeReview &&
      (previous.domainRegistry === null) === (report.domainRegistry === null) &&
      this.sameSurfaceSections(previous.sections, report.sections) &&
      previous.sidebarSlots.length === report.sidebarSlots.length &&
      previous.sidebarSlots.every((slot: string, index: number): boolean => slot === report.sidebarSlots[index]) &&
      this.samePanelRows(report.sidebarPanelSlots, previous.sidebarPanelSlots)) { return; }
    clearTimeout(this.surfaceRoundSettleTimer);
    this.surfaceRoundSettleTimer = -1;
  }

  /**
   * STR7 权威快照接收（A / P 的 onProbeSnapshot 与 C 的 bridge 都汇到这里）。
   * · 设置模式：域注册表镜像随手刷新；刷新轮内记为 settings 份。
   * · 整壳槽模式：刷新轮内记为 shell 份。
   */
  private acceptSurfaceProbeSnapshot(report: DesktopSurfaceProbeReport): void {
    if (report.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) {
      if (report.domainRegistry !== null) { this.mirrorSurfaceDomainRows(report.domainRegistry); }
      if (this.surfaceRoundId > 0) {
        this.resetSurfaceSettle(this.surfaceRoundSettings, report);
        this.surfaceRoundSettings = report;
        this.noteSurfaceRoundProgress();
      } else {
        this.refreshLatePanelRows(report);
      }
      return;
    }
    if (report.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS && this.surfaceRoundId > 0) {
      this.resetSurfaceSettle(this.surfaceRoundShell, report);
      this.surfaceRoundShell = report;
      this.noteSurfaceRoundProgress();
    }
  }

  /** 两份快照齐备（且域注册表就绪）后，静默 settle 窗口再收口，给慢插件补一拍的机会。 */
  private noteSurfaceRoundProgress(): void {
    const round: number = this.surfaceRoundId;
    if (round <= 0 || this.surfaceRoundSettleTimer !== -1) { return; }
    const settings: DesktopSurfaceProbeReport | undefined = this.surfaceRoundSettings;
    const shell: DesktopSurfaceProbeReport | undefined = this.surfaceRoundShell;
    if (settings === undefined || shell === undefined || settings.domainRegistry === null) { return; }
    const timer: number = setTimeout((): void => {
      if (round !== this.surfaceRoundId || timer !== this.surfaceRoundSettleTimer) { return; }
      this.surfaceRoundSettleTimer = -1;
      this.finalizeSurfaceRound(false);
    }, SURFACE_ROUND_SETTLE_MS);
    this.surfaceRoundSettleTimer = timer;
  }

  private surfaceShellModesOf(rows: DesktopNativePluginSection[]): string[] {
    const modes: string[] = [];
    for (let i = 0; i < rows.length; i++) { modes.push(rows[i].id); }
    return filterSurfaceShellModes(modes);
  }

  /**
   * 刷新轮收口：应用已收到的权威快照；齐备才写缓存（记录含域行），超时 / 不完整无写。
   * 无论是否写缓存都关闭探针闸门（surfaceCacheValidated=true）⇒ 一次刷新后回到隐藏整页 0。
   */
  private finalizeSurfaceRound(timedOut: boolean): void {
    const round: number = this.surfaceRoundId;
    if (round === 0) { return; }
    const settings: DesktopSurfaceProbeReport | undefined = this.surfaceRoundSettings;
    const shell: DesktopSurfaceProbeReport | undefined = this.surfaceRoundShell;
    const complete: boolean = !timedOut && settings !== undefined && shell !== undefined &&
      settings.domainRegistry !== null;
    this.cancelSurfaceRoundTimers();
    this.surfaceRoundId = 0;
    this.surfaceRoundSettings = undefined;
    this.surfaceRoundShell = undefined;
    if (settings !== undefined) { this.applySurfaceSettingsReport(settings); }
    if (shell !== undefined) { this.applySurfaceShellReport(shell); }
    if (complete && settings !== undefined && shell !== undefined && settings.domainRegistry !== null) {
      const domainRows: DesktopNativeDomainRegistrySlot[] = filterSurfaceDomainRows(settings.domainRegistry);
      const record: DesktopSurfaceCacheRecord = {
        host: this.surfaceCacheHostKey(),
        rev: this.surfaceManifestRev,
        release: this.surfaceReleaseKey,
        savedAt: Date.now(),
        sections: filterSurfaceSections(settings.sections),
        sidebarSlots: filterSurfaceSidebarSlots(settings.sidebarSlots),
        sidebarPanelSlots: filterSurfaceSidebarPanels(settings.sidebarPanelSlots),
        forgeReview: settings.forgeReview === true,
        shellSlotModes: this.surfaceShellModesOf(shell.sections),
        domainRows: domainRows
      };
      this.surfaceCacheRecord = record;
      const persistedDomain: boolean = saveDesktopSurfaceCache(this.surfaceCacheContext(), record);
      if (persistedDomain) { this.mirrorSurfaceDomainRows(domainRows); }
      this.surfaceCacheValidated = true;
      this.surfaceRoundRetryCount = 0;
      this.logSurfaceState('round-complete');
      return;
    }
    this.surfaceCacheValidated = true;
    this.logSurfaceState(timedOut ? 'round-timeout' : 'round-partial');
    // R31-1（R30-2 #3）：超时 / 不完整 ≠ 已验证：立刻撤销上面的收口锚点赋值并安排同 rev 有限补轮；
    // 设置打开期间 P 被 !settingsOpen 门控，等关闭设置的 resumeSurfaceRefreshIfNeeded 重新开轮。
    this.surfaceCacheValidated = false;
    this.scheduleSurfaceRoundRetry();
  }

  /**
   * R31-1（R30-2 #3）：刷新轮超时 / 不完整后的同 rev 补轮。
   * · 设置打开 / 关闭动画期间：P 不挂载，不消耗补轮预算，关闭后的 resumeSurfaceRefreshIfNeeded 按 rev 重开；
   * · 设置关闭：按 SURFACE_ROUND_RETRY_MAX 有限补轮；耗尽才降级置 validated=true 避免隐藏探针常驻轮询
   *   （后续清单 rev 变化 / 插件事件 / 回前台刷新仍会重新开轮）。
   */
  private scheduleSurfaceRoundRetry(): void {
    if (!this.surfaceManifestKnown || !this.surfaceManifestHasThirdParty) { return; }
    if (this.settingsOpen || this.settingsClosing) { return; }
    if (this.surfaceRoundRetryCount >= SURFACE_ROUND_RETRY_MAX) {
      this.surfaceCacheValidated = true;
      this.logSurfaceState('round-degraded');
      return;
    }
    this.surfaceRoundRetryCount++;
    this.cancelSurfaceRoundRetry();
    this.surfaceRoundRetryTimer = setTimeout((): void => {
      this.surfaceRoundRetryTimer = -1;
      if (this.surfaceRoundId > 0 || this.surfaceCacheValidated) { return; }
      if (this.settingsOpen || this.settingsClosing) { return; }
      if (!this.pageActive || !this.pageVisible) { return; }
      if (!this.surfaceManifestKnown || !this.surfaceManifestHasThirdParty) { return; }
      this.startSurfaceRound();
    }, SURFACE_ROUND_RETRY_DELAY_MS);
  }

  /** 把设置模式权威快照写回原生状态（与既有去重回调同口径，幂等）。 */
  private applySurfaceSettingsReport(report: DesktopSurfaceProbeReport): void {
    this.acceptBootstrapPluginSections(report.sections);
    this.acceptSidebarSlots(report.sidebarSlots);
    this.acceptSidebarPanelSlots(report.sidebarPanelSlots);
    this.forgeReviewRegistered = report.forgeReview;
    if (!report.forgeReview && this.panel === 'forge-review') { this.panel = 'session'; }
    if (report.domainRegistry !== null) { this.mirrorSurfaceDomainRows(report.domainRegistry); }
  }

  /** 把整壳槽模式权威快照写回原生状态（只放行九个白名单模式）。 */
  private applySurfaceShellReport(report: DesktopSurfaceProbeReport): void {
    this.acceptShellSlotModes(report.sections);
  }

  /** 缓存命中：把 rev+release 校验过的记录直接写回原生状态与域镜像（不挂任何隐藏整页）。 */
  private applySurfaceCacheRecord(record: DesktopSurfaceCacheRecord): void {
    this.acceptBootstrapPluginSections(record.sections, true);
    this.acceptSidebarSlots(record.sidebarSlots);
    this.acceptSidebarPanelSlots(record.sidebarPanelSlots);
    this.forgeReviewRegistered = record.forgeReview;
    if (!record.forgeReview && this.panel === 'forge-review') { this.panel = 'session'; }
    const shellRows: DesktopNativePluginSection[] = [];
    for (let i = 0; i < record.shellSlotModes.length; i++) {
      const mode: string = record.shellSlotModes[i];
      shellRows.push({ id: mode, label: mode });
    }
    this.acceptShellSlotModes(shellRows);
    if (record.domainRows !== null) { this.mirrorSurfaceDomainRows(record.domainRows); }
  }

  /** 设置关闭后：本轮未完成且清单已知有第三方时补开一轮（P 只在设置关闭时挂载）。 */
  private resumeSurfaceRefreshIfNeeded(): void {
    if (this.surfaceRoundId > 0 || this.surfaceCacheValidated) { return; }
    if (!this.surfaceManifestKnown || !this.surfaceManifestHasThirdParty) { return; }
    this.cancelSurfaceRoundRetry();
    this.startSurfaceRound();
  }

  private onHostChanged(): void {
    this.withdrawExternalDirectory();
    this.releaseShellInspector(false);
    // R28-1：换宿主 / 宿主失联：旧宿主的暖实例立即释放（宿主失配绝不把旧会话 / 旧目录串到新设置）。
    this.releaseSettingsSurfacePool('host-change');
    // R38-1：换宿主 / 宿主失联：旧宿主的透明预热 / 停放 overlay 一并释放（宿主失配不跨宿主复用）。
    this.releaseSettingsOverlay('host-change');
    this.resetCompatibleClientPlugins();
    this.shellSlotModes = '';
    this.shellBottomMeasured = 0;
    // 换宿主 / 宿主失联：浮层宿主必须立刻销毁，不能把旧宿主的菜单留在新宿主上。
    this.closePluginShellOverlay();
    if (!this.pageActive) {
      return;
    }
    this.reconcileEarlyGeneralOwner();
    this.dropSidebarRowActivation();
    this.logExports.reset();
    this.pressedFontSizeKeys.clear();
    this.resetShortcutChord();
    this.settingsWebSection = '';
    this.settingsWebIntent = '';
    const host = desktopWorkspaceSelectionHost(this.hostUrl);
    this.restorePluginSettingsSections();
    const coldHostBinding: boolean = this.composerDraftHost.length === 0 && host.length > 0;
    this.clearDirectWorkspaceBodyHandoff();
    const directLease = getDesktopDirectWorkspaceLease(this.directWorkspaceTicket);
    if (directLease !== undefined && host && host !== directLease.origin) {
      this.clearDirectWorkspaceRead();
    }
    this.checkSkinBinding();
    this.dropSkinPublication();
    this.landingPreview = undefined;
    this.beginLandingPublication(host);
    this.localResumeAuthenticatedUrl = '';
    this.skinHostConnected = false;
    this.localResumeStoredChecked = false;
    this.localResumeAccountRevoked = false;
    if (host && host !== this.localResumeRequestedOrigin) { this.cancelLocalResumeIntent(); }
    if (host) { this.localWorkspaceResume = undefined; }
    if (host && this.localResumeBootstrap?.origin !== host) { this.localResumeBootstrap = undefined; }
    if (this.composerDraftHost !== host) {
      const previousHost = this.composerDraftHost;
      if (!previousHost && host) {
        this.clearColdDraftPromotion();
        this.coldDraftPromotionPending = true;
        this.coldDraftPromotionPendingLease = this.composerWriterLeaseEpoch;
        this.coldDraftPromotionPendingHost = host;
        this.coldDraftPromotionPendingSelectionHost = host;
      } else {
        this.composerWriterLeaseEpoch++;
        this.clearColdDraftPromotion();
      }
      this.composerDraftStore?.flush();
      this.composerDraftHost = host;
      /*
       * 宿主就绪后再补读一次草稿（2026-12-06 真机修）。
       *
       * 页面刚重建时宿主地址还没定，readDraft() 里的 composerDraftHost 判空会让
       * selectSession 拿到空草稿并把它画到输入框；从 WebUI 切回原生正是这条路径
       * （updateGroups 里先选会话、后才有 host），现象是输入框空着而草稿库其实有字。
       * 这里只在「当前草稿为空、库里非空」时补读，用户已经打进去的字一律不覆盖。
       */
      if (host && this.sessionId) {
        const kept = this.readDraft(this.sessionId);
        const current = this.draft;
        if (current.text.length === 0 && current.references.length === 0 &&
          (kept.text.length > 0 || kept.references.length > 0)) {
          this.draft = kept;
        }
      }
      if (previousHost) {
        // Seeds are the buffer used only before a host owns the session. Leaving
        // a real host discards them so nothing typed under that host is ever
        // replayed into the next host's store; the cold -> live promotion
        // (previousHost === '') keeps them for `carrySeedDrafts()`.
        this.seedDrafts = new Map<string, DesktopComposerDraft>();
        // The latched storage scope is host-derived; a real host change must
        // re-derive it instead of reusing the previous host's scope token.
        this.draftSendScope = '';
        this.draftSendScopeSession = '';
        this.draftSendScopeOrigin = '';
        this.draftSendStorageScope = '';
      }
    }
    this.dockTabContext = undefined;
    this.sidebarRowHold = undefined;
    this.sidebarRowClick = undefined;
    if (host && host !== this.selectionHost) {
      if (this.selectionHost) {
        if (!coldHostBinding) {
          this.composerWriterLeaseEpoch++;
          this.clearColdDraftPromotion();
        }
        this.advanceNativeSelection();
        this.sessionId = '';
        this.composerWriterSessionCleared = true;
        this.workspaceId = '';
      }
      this.selectionHost = host;
      if (coldHostBinding) {
        this.coldDraftPromotionPendingSelectionHost = this.selectionHost;
      }
      this.savedSessionId = undefined;
    }
    this.closeAccount();
    this.resetAccountSessionToasts();
    this.resetRemoteFeedbackToast();
    this.resetAccountOnboarding();
    this.closeFeedback();
    this.resetSessionFeedbackNotices();
    this.closeImagePreview();
    if (this.renameOpen) { this.closeRename(); }
    this.closeWorkspaceRemoval();
    this.closeWorkspaceFolderError();
    this.closeArchiveConfirmation();
    if (this.searchOpen || this.query) { this.closeSearch(); }
    this.clearArchivedAccess();
    this.dismissArchiveNotice();
    this.resetQuota();
    this.clearAgentTerminalWatch();
    this.agentTerminals.clear();
    this.cordisRestore = undefined;
    this.scheduleRestore = undefined;
    const previousOwner = this.data;
    if (previousOwner !== undefined) { this.onboardingPreviewBinding = ''; }
    this.stopLinkWatch?.();
    this.stopLinkWatch = undefined;
    this.scheduleSessionTaskCounts = new Map<string, number>();
    previousOwner?.stop();
    this.heroWorkspaceScope = undefined;
    this.data = undefined;
    this.workspaceApplicationOwner = undefined;
    this.workspaceOpenInAppChoice = '';
    this.workspaceApplicationIconOwner = undefined;
    this.workspaceApplicationIcons = new Map<string, string>();
    this.workspaceOpenInAppBusy = undefined;
    this.workspaceApplicationIds = [];
    this.sessionMenuLanguage = desktopWorkspaceMenuLanguage('system');
    this.terminalCloseFailures = [];
    this.selectedSubagent = undefined;
    this.accountLauncherSignedIn = false;
    this.accountLauncherName = '';
    this.accountLauncherAvatar = '';
    this.accountLauncherAvatarReady = false;
    this.accountLauncherAvatarStale = false;
    this.accountLauncherAvatarEpoch++;
    this.accountLauncherUid = '';
    this.accountLauncherProfileRevision = -1;
    this.subagentAddresses.clear();
    this.attachmentsBySession.clear();
    this.attachments = [];
    this.workspacePositions.clear();
    this.groups = [];
    this.codingTools = emptyDesktopCodingToolsSnapshot();
    this.visibleGroups = [];
    this.flatSessions.clear();
    this.selectedWorkspaceTitle = '';
    this.selectedTitle = '';
    this.ready = false;
    this.error = '';
    this.chat = undefined;
    this.chatLive = undefined;
    this.latestChatLive = undefined;
    this.timelineBrowses.clear();
    this.timelineViewports.clear();
    this.timelineSharedViews.clear();
    this.timelineSharedView = new DesktopTimelineSharedView();
    this.timelineBrowse = emptyDesktopTimelineBrowse();
    this.resetTimelineLocation();
    this.timelinePreferencesReady = false;
    this.timelinePreferences = DEFAULT_DESKTOP_TIMELINE_PREFERENCES;
    this.interactions = [];
    this.unreadSessions = new Map<string, DesktopUnreadSession>();
    this.runningSidebarChildren = new Map<string, number>();
    this.sidebarPending = new Map<string, DesktopSidebarPending>();
    this.sidebarAttention = new Set<string>();
    this.sidebarWatermarks = new Map<string, number>();
    this.readingReady = false;
    this.archivedIds = new Set<string>();
    this.shownPlanReviews.clear();
    this.docks.clear();
    this.dockPageRefreshes.clear();
    this.pressedDockShortcuts.clear();
    this.documentViews.clear();
    this.fileNavigators.clear();
    this.closingDockTerminals.clear();
    this.pendingTerminalRenames.clear();
    this.terminalRename = undefined;
    this.dockSessionId = '';
    this.rightDock = emptyDesktopDock();
    this.clearDockGesture();
    this.clearWorkspaceDrag();
    this.terminalCreateRequest = undefined;
    this.chatError = '';
    this.creating = false;
    this.pendingNewSession = undefined;
    this.pendingWorkspaceOpen = undefined;
    this.workspaceBusy = false;
    this.busySessions = [];
    this.stoppingSessions = [];
    // A host switch drops the pending intent (the draft stays in the store) and
    // re-points the scope; nothing is carried across host owners.
    this.syncDraftSend();
    if (this.hostUrl.length === 0) {
      if (previousOwner !== undefined) { this.settingsOwnerChanged(); }
      return;
    }
    this.data = new DesktopWorkspaceData((snapshot: DesktopWorkspaceSnapshot): void => {
      this.error = snapshot.error;
      if (this.error) { this.landingPublication = false; this.dropSkinPublication(); this.previewSkin = undefined; }
      if (snapshot.error.length > 0) { this.clearDirectWorkspaceRead(); }
      if (snapshot.error.length > 0 && this.pendingWorkspaceOpen !== undefined) {
        this.abandonWorkspaceOpen(this.pendingWorkspaceOpen);
      }
      if (!snapshot.ready) { return; }
      const paintedSeed = this.ready ? undefined : this.workbenchSeedSnapshot();
      this.reconcileDirectWorkspaceRead(snapshot);
      if (!this.ready) {
        const matchingSession = paintedSeed !== undefined && (!paintedSeed.sessionId ||
          (snapshot.sessions.some((row: SessionListItem): boolean => row.id === paintedSeed.sessionId && !row.blank) &&
            !snapshot.archivedIds.includes(paintedSeed.sessionId)));
        this.seedRetained = matchingSession ? paintedSeed : undefined;
      }
      const priorPins = new Set<string>(this.pinned);
      const newPins = this.ready ? snapshot.pinned.filter((id: string): boolean => !priorPins.has(id)) : [];
      if (!this.sameArchivedIds(snapshot.archivedIds)) {
        this.archivedIds = new Set<string>(snapshot.archivedIds);
      }
      this.pinned = snapshot.pinned;
      this.reconcileStoredLocalResume(snapshot);
      const running = desktopRunningSidebarChildren(snapshot.sessions, snapshot.unlistedRunning);
      if (!desktopScheduleTaskCountsEqual(running, this.runningSidebarChildren)) {
        this.runningSidebarChildren = running;
      }
      this.collectSidebarAttention();
      const explicitDestination = this.nativeHandoff.length > 0 || this.pendingWorkspaceOpen !== undefined ||
        this.pendingDesktopLaunch !== undefined;
      this.updateGroups(snapshot.workspaces, snapshot.sessions, newPins);
      this.settleWorkspaceRemoval();
      if (!this.ready && this.data !== undefined) { this.restoreTerminalHolds(this.data, host, snapshot); }
      this.ready = true;
      if (this.settingsOpen) { this.syncChatImport(); }
      if (!this.securityProbe) { this.checkSecurityCenter(); }
      this.prewarmTimingLog('workspaceReady', 'confirmed=' + (this.compatibleClientPluginsConfirmed ? 1 : 0) +
        ' compat=' + (this.compatibleClientPlugins ? 1 : 0));
      // 权威数据已就绪：消费挂起的 MAIN 启动目标（冷路径，热路径走 @Watch 即时分发）。
      this.dispatchPendingDesktopLaunch();
      this.openSessionWindowSeed();

      // The host now lists sessions: whatever the user typed before takeover
      // becomes the stored draft for that session, then the intent may submit.
      this.carrySeedDrafts();
      this.localWorkspaceResume = undefined;
      this.localResumeBootstrap = undefined;
      if (explicitDestination) { this.cancelLocalResumeIntent(); }
      else { this.openLiveLocalResumeIntent(); }
      this.requestWorkspaceApplications();
      this.resumeWorkspaceOpen();
      this.openStartupSettingsPage();
      this.armPluginCatalogBootstrap();
      this.scheduleLocalWorkspaceResume();
      this.localResumeLiveFrame(false);
      this.syncDraftSend();
    }, (snapshot: DesktopConversationSnapshot): void => {
      const previousChat = this.chat;
      const sameSession = previousChat?.sessionId === snapshot.sessionId;
      const live = desktopConversationLiveSnapshot(snapshot);
      const previousLive = this.latestChatLive;
      this.latestChatLive = live;
      // 结构字段（transcript / turns / policy / queue / subagents 等）全未变：仅流式字段在动。
      // R26-3：live-only 拍只把窄切片推到主区 Host，不写页面级 @State（不重建 Workspace/Pane 静态参数与闭包），
      // 也不重跑菜单/快照等静态派生与每拍 syncDraftSend。
      if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) {
        const seedOwnershipChanged = this.mainPaneSeedOwnershipChanged(previousLive, live);
        this.mainPaneLiveChannel.push(live);
        if (seedOwnershipChanged) {
          // 仅有种子所有权被 live 翻转的这一拍回到结构路径（写 chatLive 触发一次 Workspace 结构刷新并同步草稿发送协调）。
          if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }
          this.syncDraftSend();
        return;
        }
        return;
      }
      if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }
      const previous = sameSession ? previousChat?.timelineCommandOpen ?? 0 : 0;
      this.chat = snapshot;
      this.verifyDirectWorkspaceBody(snapshot);
      const seed = this.seedRetained;
      if (seed !== undefined && seed.sessionId === snapshot.sessionId && snapshot.historyLoaded && !snapshot.loading) {
        this.seedRetained = undefined;
      }
      if (snapshot.sessionId === this.sessionId && snapshot.timelineCommandOpen > previous) {
        this.requestTimeline(snapshot.sessionId, '', '', true);
      } else {
        this.openPendingTimeline();
      }
      this.observeTimelineTree(snapshot);
      if (snapshot.subagent !== undefined) { this.subagentAddresses.set(snapshot.subagent.id, snapshot.subagent); }
      this.syncReading();
      this.scheduleLocalWorkspaceResume();
      this.localResumeLiveFrame(true);
      // The host body for the target may be the moment send readiness appears.
      this.syncDraftSend();
    }, (items: DesktopInteraction[]): void => {
      this.interactions = items;
    }, (items: DesktopUnreadSession[], ready: boolean): void => {
      const unread = new Map<string, DesktopUnreadSession>();
      items.forEach((item: DesktopUnreadSession): void => { unread.set(item.id, item); });
      this.unreadSessions = unread;
      this.readingReady = ready;
      this.collectSidebarAttention();
      this.raiseSidebarWatermarks();
    }, (run: () => void): void => {
      this.getUIContext().postFrameCallback(new StartupFrameCallback(run));
    }, (pending: Map<string, DesktopSidebarPending>): void => {
      this.sidebarPending = pending;
      this.collectSidebarAttention();
      this.raiseSidebarWatermarks();
    }, (notices: DesktopAccountNotice[]): void => {
      if (this.pageActive) { this.accountNotices = notices; }
    }, (theme: DesktopTheme): void => {
      this.applyHostTheme(theme);
    }, (link: string): Promise<boolean> => {
      return this.pageActive ? openExternalUrl(link) : Promise.resolve(false);
    }, (message: ResourceStr): void => {
      if (this.pageActive) { this.getUIContext().getPromptAction().showToast({ message: message }); }
    }, (notice?: DesktopQuotaNotice): void => {
      if (this.pageActive) { this.presentQuota(notice); }
    }, (value: DesktopTimelinePreferences): void => {
      if (!this.pageActive) { return; }
      this.timelinePreferences = value;
      this.timelinePreferencesReady = true;
      this.openFirstTimelineTree();
    }, (view: DesktopOnboardingView): void => { this.showAccountOnboarding(view); },
    (state: DesktopCodingToolsSnapshot): void => { if (this.pageActive) { this.codingTools = state; } },
    (language: string): void => {
      if (this.pageActive) { this.sessionMenuLanguage = desktopWorkspaceMenuLanguage(language); }
    },
     (owner: DesktopWorkspaceData, notice: DesktopAccountSessionNotice): void => {
       this.showAccountSessionToast(owner, notice);
     },
    localDesktopQuestionDrafts(this.getUIContext().getHostContext()?.filesDir));
    if (this.coldDraftPromotionPending && this.pageActive &&
      this.coldDraftPromotionPendingLease === this.composerWriterLeaseEpoch &&
      this.coldDraftPromotionPendingHost === this.composerDraftHost &&
      this.coldDraftPromotionPendingSelectionHost === this.selectionHost) {
      this.coldDraftPromotionLease = this.coldDraftPromotionPendingLease;
      this.coldDraftPromotionHost = this.coldDraftPromotionPendingHost;
      this.coldDraftPromotionSelectionHost = this.coldDraftPromotionPendingSelectionHost;
      this.coldDraftPromotionData = this.data;
      this.coldDraftPromotionPending = false;
      this.coldDraftPromotionPendingLease = -1;
      this.coldDraftPromotionPendingHost = '';
      this.coldDraftPromotionPendingSelectionHost = '';
    }
    const data = this.data;
    data.onPluginManagerChanged = (): void => {
      if (this.pageActive && this.data === data) {
        // 首次回调来自已认证连接的 onReady（保留缓存命中机会）；之后才是真正的插件启停 / 升级 / 安装。
        const firstReady: boolean = !this.skinHostConnected;
        // 首次回调来自已认证连接的 onReady。只预热不可命中的皮肤层，交互继续等待列表就绪。
        if (this.skinHostConnected && (!this.pageVisible || this.panel !== 'session')) {
          this.invalidateSkinCache();
        }
        this.skinHostConnected = true;
        this.beginSkinManagerCheck();
        // R28-1：插件启停 / 升级 / 安装：推进插件代次并立即释放设置保活池暖实例（旧目录 / 旧插件会话不跨代复用）。
        this.settingsPoolPluginRevision++;
        this.releaseSettingsSurfacePool('plugin-change');
        // R38-1：插件启停 / 升级 / 安装：透明预热 / 停放 overlay 立即释放（旧插件代次不跨代复用；打开中只作废停放）。
        this.releaseSettingsOverlay('plugin-change');
        // R29-1：插件启停 / 升级 / 安装：表面清单 rev 未必变化，主动作废缓存并允许下一拍重探一轮。
        if (!firstReady) { this.invalidateSurfaceCacheForPluginChange(); }
        // 插件启停会改变侧栏槽位的第三方注册；复用常驻自举面重读一次命中清单。
        this.rearmSidebarSlotProbe();
        // R25-7：清单变化（安装 / 启停 / 卸载）重查零第三方硬门禁，装完插件立即恢复原版表面。
        this.refreshCompatibleClientPlugins();
        hilog.info(0x0D5A, 'DshPluginEpoch', 'manager changed epoch=%{public}d', this.skinPluginManagerEpoch);
      }
    };
    // 与排程面板共用同一份目录；投影成「会话 id → 条数」，等值时不重建 Map。
    /* 目录实例与 data 同寿命：data.stop() 会释放它，这里不必另存退订句柄。 */
    const scheduleCatalog: DesktopScheduleCatalog = data.scheduleCatalog;
    scheduleCatalog.watch((snapshot: DesktopScheduleCatalogSnapshot): void => {
      if (this.data !== data) { return; }
      const counts = desktopScheduleSessionTaskCounts(snapshot.tasks);
      if (desktopScheduleTaskCountsEqual(counts, this.scheduleSessionTaskCounts)) { return; }
      this.scheduleSessionTaskCounts = counts;
    });
    this.stopLinkWatch = data.watchLink((ready: boolean): void => {
      // A lost link keeps the last answers; the stream's own end decides what a
      // non-owner may still do, exactly as before the subscription was moved.
      if (this.data !== data) { return; }
      if (ready) {
        this.syncArchivedAccess();
        // R40-1：链路刚就绪且尚未确认真实清单时立即补查（避免启动早期请求失败耗尽重试 / 延后确认）。
        if (!this.surfaceManifestKnown && !this.compatibleClientPluginsConfirmed) {
          this.prewarmTimingLog('linkReady', 'manifest=0');
          this.refreshCompatibleClientPlugins();
        }
      } else {
        this.invalidatePanelManifest();
        if (!this.compatibleClientPlugins) { this.surfaceManifestKnown = false; }
        this.withdrawExternalDirectory();
        if (this.inspectorRequested) { this.releaseShellInspector(true); }
        // A submit that was in flight is now unconfirmed, never retried by itself.
        this.draftSend.linkLost();
        if (!data.hasAuthenticatedResumeSession()) { this.clearDirectWorkspaceBodyHandoff(); }
      }
      this.syncDraftSend();
    });
    data.terminalClosures.bind(this.getUIContext().getHostContext(), host, (failures: DesktopTerminalCloseFailure[]): void => {
      if (this.pageActive && this.data === data) { this.terminalCloseFailures = failures; }
    });
    data.accountNotices.details.observe((snapshot: DesktopAccountDetailsSnapshot): void => {
      this.updateAccountLauncher(data, snapshot);
    });
    const launchUrl = this.hostUrl;
    data.start(launchUrl, (): void => {
      if (!this.pageActive || this.data !== data || this.hostUrl !== launchUrl) { return; }
      this.localResumeAuthenticatedUrl = launchUrl;
      this.syncChatImport();
      this.checkSecurityCenter();
      this.resumeLocalPreviewAfterAuthentication();
      this.landingPublication = false;
    });
    this.settingsOwnerChanged();
  }

  private async restoreTerminalHolds(data: DesktopWorkspaceData, host: string,
    snapshot: DesktopWorkspaceSnapshot): Promise<void> {
    if (!this.pageActive || this.data !== data || !host) { return; }
    // Legacy layouts were keyed by session alone. Restore them only if this host advertised the session.
    const known = new Set<string>(snapshot.archivedIds);
    snapshot.sessions.forEach((session: SessionListItem): void => { known.add(session.id); });
    snapshot.workspaces.forEach((workspace: DesktopWorkspaceRow): void => {
      workspace.sessionIds.forEach((id: string): void => { known.add(id); });
    });
    const terminals = await readDesktopDockTerminals(this.getUIContext().getHostContext(), host, known);
    if (!this.pageActive || this.data !== data) { return; }
    data.terminalClosures.recover(terminals.closes, terminals.closeTitles);
    terminals.holds.forEach((ids: string[], sessionId: string): void => {
      if (!this.docks.has(sessionId)) { data.terminalRetentions.setTabs(sessionId, ids); }
    });
  }

  onWillApplyTheme(_theme: Theme): void {
    if (!this.pageActive || this.appearance !== 'system') { return; }
    Promise.resolve().then((): void => {
      if (this.pageActive) { this.refreshSkinMode(); }
    });
  }

  private onAppliedPalette(): void {
    if (this.pageActive && this.appearance === 'system') {
      this.refreshSkinMode();
      this.refreshSettingsSurface();
    }
  }

  private refreshSkinMode(): void {
    let mode: string = this.appearance;
    if (mode === 'system') {
      mode = '';
      try {
        const color = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode;
        if (color === resourceManager.ColorMode.DARK) { mode = 'dark'; }
        if (color === resourceManager.ColorMode.LIGHT) { mode = 'light'; }
      } catch (_) {}
    }
    if (mode !== this.skinMode) {
      if (this.skinMode) { this.invalidateSkinCache(); }
      this.skinMode = mode;
    }
  }

  private skinScope(): string {
    const origin = this.validatedLocalResumeOrigin();
    if (!this.startupMainWindow || !origin || !this.startupLocalScope ||
      (this.hostUrl && desktopWorkspaceSelectionHost(this.hostUrl) !== origin)) { return ''; }
    return desktopWorkspaceLocalPublicationKey(origin, this.startupLocalScope);
  }

  private checkSkinBinding(): void {
    if (!this.skinBinding || this.skinScope() === this.skinBinding) { return; }
    // EntryAbility 发布同一工作台时会先清空 origin / scope，再同步重发，期间只认它签发的同源标记。
    const publication = this.getUIContext().getSharedLocalStorage()?.get<string>(DESKTOP_WORKSPACE_LOCAL_PUBLICATION);
    if (publication === this.skinBinding) { return; }
    this.invalidateSkinCache();
    this.skinBinding = '';
    this.skinAccountEpoch++;
  }

  // 原生通知先于子组件 @Watch。复核期间冻结尚未提交的同图比较和写入，保留已解码结果。
  private beginSkinManagerCheck(): void {
    this.skinPluginManagerEpoch += 1;
    if (this.resumeSkinPublication === undefined) { return; }
    this.skinVisualRevision++;
    const context = this.getUIContext().getHostContext();
    if (context !== undefined && this.skinScope()) { invalidateDesktopSkinIndex(context); }
  }

  private dropSkinPublication(): void {
    this.skinVisualRevision++;
    this.resumeSkinPublication = undefined;
  }

  // 同源存储通知没有键名；撤销下次启动的索引，让已核验的本窗图继续显示到采样定论。
  private skinStorageChanged(origin: string): void {
    if (!origin || origin !== desktopWorkspaceSkinOrigin(this.startupLocalOrigin)) { return; }
    const context = this.getUIContext().getHostContext();
    const scope = this.skinScope();
    if (!scope || (this.skinBinding && this.skinBinding !== scope) || this.localResumeAccountRevoked) {
      this.invalidateSkinCache();
      return;
    }
    this.dropSkinPublication();
    if (context !== undefined) { invalidateDesktopSkinIndex(context); }
  }

  private invalidateSkinCache(): void {
    this.dropSkinPublication();
    this.previewSkinPlugins = '';
    this.previewSkin = undefined;
    const context = this.getUIContext().getHostContext();
    if (this.startupMainWindow && context !== undefined && (this.skinBinding || this.skinScope())) {
      clearDesktopSkinAssets(context);
    }
  }

  private readPreviewSkin(seed: DesktopWorkspaceResumeSnapshot | undefined): void {
    if (this.skinPreviewAttempted || !this.pageActive || !this.pageVisible || this.ready || !this.skinMode ||
      this.skinHostConnected || this.settingsOpen || this.pendingDesktopLaunch !== undefined ||
      this.localWorkspaceResumePage !== 'session' || seed === undefined || !this.canKeepWorkbenchSeed(seed) ||
      seed.origin !== this.startupLocalOrigin || seed.scope !== this.startupLocalScope) { return; }
    const scope = this.skinScope();
    const context = this.getUIContext().getHostContext();
    if (!scope || context === undefined) { return; }
    this.skinPreviewAttempted = true;
    this.skinBinding = scope;
    this.previewSkinPlugins = '';
    this.previewSkin = readDesktopSkinAssets(context, scope, this.skinMode);
  }

  private acceptSkinVisual(host: DesktopHostActions, mode: string, epoch: number, plugins: string,
    assets: DesktopSkinAssets | undefined, managerEpoch: number): void {
    if (managerEpoch !== this.skinPluginManagerEpoch &&
      (assets === undefined || this.verifiedSkinManagerEpoch === this.skinPluginManagerEpoch)) { return; }
    if (!this.pageActive || !this.pageVisible || this.data?.actions !== host || epoch !== this.skinAccountEpoch ||
      this.skinMode !== mode || this.panel !== 'session') { return; }
    const context = this.getUIContext().getHostContext();
    const scope = this.skinScope();
    if (!scope || !mode || context === undefined || this.localResumeAccountRevoked || this.hostError || this.error ||
      this.localResumeAuthenticatedUrl !== this.hostUrl || !this.currentLocalResumeOrigin() ||
      !this.data.hasAuthenticatedResumeSession() || !plugins) {
      this.invalidateSkinCache();
      return;
    }
    if (this.skinBinding && this.skinBinding !== scope) { this.invalidateSkinCache(); return; }
    this.skinBinding = scope;
    const preview = this.previewSkin;
    if (assets === undefined) {
      if (preview !== undefined) {
        const matches = this.previewSkinPlugins ? this.previewSkinPlugins === plugins :
          desktopSkinAssetsMatch(context, scope, mode, plugins);
        if (!matches) {
          // 本轮身份已确认，旧图不适用；后续同代实采仍应正常写入新版本。
          this.verifiedSkinManagerEpoch = managerEpoch;
          this.invalidateSkinCache();
          return;
        }
        this.previewSkinPlugins = plugins;
      }
      if (this.verifiedSkinManagerEpoch !== managerEpoch) {
        this.verifiedSkinManagerEpoch = managerEpoch;
        const resume = this.resumeSkinPublication;
        this.resumeSkinPublication = undefined;
        resume?.(plugins);
      }
      return;
    }
    const revision = ++this.skinVisualRevision;
    this.resumeSkinPublication = (confirmed: string): void => {
      if (confirmed === plugins && scope === this.skinScope()) {
        this.acceptSkinVisual(host, mode, epoch, plugins, assets, this.skinPluginManagerEpoch);
      }
    };
    if (this.verifiedSkinManagerEpoch !== this.skinPluginManagerEpoch) { return; }
    const finish = (): void => {
      if (revision === this.skinVisualRevision) { this.resumeSkinPublication = undefined; }
    };
    if (preview === undefined) {
      saveDesktopSkinAssets(context, scope, mode, plugins, assets).then(finish, finish);
      return;
    }
    if (this.previewSkinPlugins !== plugins) { this.invalidateSkinCache(); return; }
    // 实图已解码。全套素材逐一相同则继续使用原文件，避免侧栏和输入花边重复解码闪烁。
    sameDesktopSkinAssets(context, preview, assets).then((same: boolean): void => {
      if (revision !== this.skinVisualRevision || this.previewSkin !== preview ||
        !this.pageActive || !this.pageVisible || this.panel !== 'session' || this.data?.actions !== host ||
        epoch !== this.skinAccountEpoch || this.skinMode !== mode || this.skinScope() !== scope ||
        this.localResumeAccountRevoked || this.hostError || this.error || this.localResumeAuthenticatedUrl !== this.hostUrl ||
        !this.currentLocalResumeOrigin() || !this.data.hasAuthenticatedResumeSession()) { finish(); return; }
      if (!same) {
        this.previewSkin = undefined;
        this.previewSkinPlugins = '';
      }
      saveDesktopSkinAssets(context, scope, mode, plugins, assets, same ? preview : undefined).then(finish, finish);
    }).catch((): void => {
      if (revision === this.skinVisualRevision && this.previewSkin === preview) { this.invalidateSkinCache(); }
    });
  }

  private skinArtwork(): DesktopOriginalSkinArtwork {
    const preview = this.previewSkin;
    if (preview === undefined) { return this.originalSkinArtwork; }
    return { swag: preview.swag, corner: preview.corner, composerLace: preview.composerLace };
  }

  private validatedLocalResumeOrigin(): string {
    const target = parseTarget(this.startupLocalOrigin);
    return target?.address.isLoopback === true && target.address.baseUrl.toLowerCase() === this.startupLocalOrigin ?
      this.startupLocalOrigin : '';
  }

  private currentLocalResumeOrigin(): string {
    const origin = this.validatedLocalResumeOrigin();
    return origin && this.startupLocalScope && this.hostUrl && this.hostUrl === this.localResumeVerifiedHostUrl &&
      desktopWorkspaceSelectionHost(this.hostUrl) === origin ? origin : '';
  }

  private setLocalWorkspaceResumePage(panel: string): void {
    this.localWorkspaceResumePage = panel;
    if (panel !== 'session') {
      this.localWorkspaceResume = undefined;
      this.localResumeBootstrap = undefined;
      this.cancelLocalResumeIntent();
    }
  }

  private restoreLocalWorkspacePreview(lastPanel: string = 'session'): void {
    this.setLocalWorkspaceResumePage(lastPanel);
    const origin = this.validatedLocalResumeOrigin();
    const context = this.getUIContext().getHostContext();
    if (!origin || !this.startupLocalScope || context === undefined || this.hostUrl || lastPanel !== 'session' ||
      this.hostError || this.nativeHandoff) { return; }
    const snapshot = readDesktopLocalWorkspaceResume(context, origin, this.startupLocalScope);
    this.localResumeBootstrap = snapshot;
    this.localWorkspaceResume = snapshot;
    if (this.canShowLocalWorkspaceResume()) { this.readPreviewSkin(snapshot); }
    this.rememberLocalResumeIdentity(snapshot);
  }

  private onStartupLocalOriginChanged(): void {
    if (!this.pageActive) { return; }
    this.checkLandingPublication();
    this.checkSkinBinding();
    this.data?.conversation.discardPreparedFollow();
    const origin = this.validatedLocalResumeOrigin();
    // A current local origin is issued after that window's intended Host launch URL.
    this.localResumeVerifiedHostUrl =
      origin && this.hostUrl && desktopWorkspaceSelectionHost(this.hostUrl) === origin ? this.hostUrl : '';
    if (this.directWorkspaceTakeover !== undefined && origin !== this.directWorkspaceTakeover.data.origin) {
      this.clearDirectWorkspaceBodyHandoff();
    }
    this.reconcileEarlyGeneralOwner();
    if (this.earlyGeneralPage !== undefined && this.hostUrl && this.earlyGeneralOwnerCurrent(this.earlyGeneralPage)) {
      this.settingsOwnerChanged();
    }
    if (!origin || this.hostUrl) {
      this.localWorkspaceResume = undefined;
      if (this.localResumeAccountRevoked) {
        this.discardStoredLocalResume();
      }
      this.resumeLocalPreviewAfterAuthentication();
      this.scheduleLocalWorkspaceResume();
      return;
    }
    this.restoreLocalWorkspacePreview(this.localWorkspaceResumePage);
  }

  private onStartupLocalScopeChanged(): void {
    if (!this.pageActive) { return; }
    this.checkLandingPublication();
    this.checkSkinBinding();
    if (this.directWorkspaceTakeover !== undefined && this.startupLocalScope !== this.directWorkspaceTakeover.data.scope) {
      this.clearDirectWorkspaceBodyHandoff();
    }
    this.data?.conversation.discardPreparedFollow();
    this.reconcileEarlyGeneralOwner();
    this.localResumeStoredChecked = false;
    if (this.startupLocalScope && this.localResumeBootstrap !== undefined &&
      this.localResumeBootstrap.scope !== this.startupLocalScope) {
      this.localResumeBootstrap = undefined;
      this.localWorkspaceResume = undefined;
      this.cancelLocalResumeIntent();
    }
    if (this.hostUrl) { this.resumeLocalPreviewAfterAuthentication(); }
    else { this.restoreLocalWorkspacePreview(this.localWorkspaceResumePage); }
    if (this.startupLocalScope && this.draftSend.phase() === DesktopDraftSendPhase.Waiting) {
      this.syncDraftSend();
    }
  }

  private resumeLocalPreviewAfterAuthentication(): void {
    const snapshot = this.localResumeBootstrap;
    if (snapshot !== undefined && this.canShowLocalWorkspaceResumeSnapshot(snapshot)) {
      this.localWorkspaceResume = snapshot;
    }
  }

  private cancelLocalResumeIntent(): void {
    this.localResumeRequestedSession = '';
    this.localResumeRequestedOrigin = '';
    this.localResumeRequestedScope = '';
    this.localResumeRequestedVersion = 0;
  }

  private requestLocalResumeSession(origin: string, scope: string, id: string): void {
    const current = this.localWorkspaceResume;
    if (current === undefined || !this.canShowLocalWorkspaceResumeSnapshot(current) ||
      current.origin !== origin || current.scope !== scope ||
      desktopWorkspaceResumeSession(current, id) === undefined) { return; }
    this.localResumeRequestedSession = id;
    this.localResumeRequestedOrigin = current.origin;
    this.localResumeRequestedScope = current.scope;
    this.localResumeRequestedVersion = this.nativeSelectionVersion;
  }

  private openLiveLocalResumeIntent(): void {
    const requested = this.localResumeRequestedSession;
    if (!requested) { return; }
    const origin = this.currentLocalResumeOrigin();
    const current = this.pageActive && this.ready && this.data?.linkAvailable() === true &&
      this.localResumeRequestedOrigin === origin && this.localResumeRequestedVersion === this.nativeSelectionVersion &&
      this.localResumeRequestedScope === this.startupLocalScope &&
      this.panel === 'session' && !this.settingsOpen && !this.creating && !this.workspaceBusy;
    this.cancelLocalResumeIntent();
    if (!current || this.archivedIds.has(requested)) { return; }
    const row = this.sessionSummaries.find((session: SessionListItem): boolean => session.id === requested);
    if (row !== undefined && !row.blank && desktopSubagentFromSummary(row) === undefined) {
      this.openSessionById(requested, false);
    }
  }

  private onDirectWorkspaceLeaseChanged(): void {
    const painted = this.seedRetained;
    this.clearDirectWorkspaceRead(painted !== undefined && this.isPublishingSameWorkbench(painted));
    this.beginDirectWorkspaceRead();
  }

  private clearDirectWorkspaceRead(preserveWorkbench: boolean = false): void {
    this.directWorkspaceEpoch.cancel();
    this.directWorkspaceRead = undefined;
    this.directWorkspaceReadLease = undefined;
    this.clearDirectWorkspaceBodyHandoff();
    this.clearDirectWorkspacePreview(preserveWorkbench);
  }

  private clearDirectWorkspacePreview(preserveWorkbench: boolean = false): void {
    this.directWorkspacePreview = undefined;
    if (!preserveWorkbench) {
      this.seedRetained = undefined;
      this.seedModel = undefined;
      this.seedModelSource = undefined;
      this.seedConversation = undefined;
      this.seedConversationSource = undefined;
      this.seedGroupsCache = undefined;
      this.seedGroupsSource = undefined;
      this.seedSelection = '';
      this.seedWorkspacePainted = false;
      this.seedConversationPainted = false;
    }
    this.directWorkspaceSelection = '';
    this.directWorkspaceTranscript = undefined;
    this.directWorkspaceExpansion = undefined;
    this.directConversationPosition = undefined;
    this.directHandoffPosition = undefined;
    this.directConversationVisible = false;
    this.directHandoffVisible = false;
  }

  private clearDirectWorkspaceBodyHandoff(): void {
    if (this.directWorkspaceTakeover === undefined) { return; }
    clearTimeout(this.directWorkspaceHandoffTimer);
    this.directWorkspaceHandoffTimer = -1;
    this.directWorkspaceTakeover = undefined;
    this.clearDirectWorkspacePreview(true);
  }

  private onDirectWorkspaceHostError(): void {
    if (this.hostError) {
      this.landingPublication = false;
      this.dropSkinPublication();
      this.previewSkin = undefined;
      this.clearDirectWorkspaceBodyHandoff();
    }
  }

  private directWorkspaceScopeCurrent(lease: DesktopDirectWorkspaceLease): boolean {
    if (getDesktopDirectWorkspaceLease(this.directWorkspaceTicket) !== lease || !lease.current() ||
      !this.pageActive || !this.pageVisible ||
      this.hostError || this.error || this.localResumeAccountRevoked || this.settingsOpen || this.nativeHandoff ||
      this.pendingWorkspaceOpen !== undefined || this.localWorkspaceResumePage !== 'session' || this.panel !== 'session' ||
      (this.startupLocalOrigin.length > 0 && this.startupLocalOrigin !== lease.origin) ||
      (this.startupLocalScope.length > 0 && this.startupLocalScope !== lease.scope)) { return false; }
    return this.hostUrl.length === 0 || desktopWorkspaceSelectionHost(this.hostUrl) === lease.origin;
  }

  private beginDirectWorkspaceRead(): void {
    const lease = getDesktopDirectWorkspaceLease(this.directWorkspaceTicket);
    // The matching local Host can publish its URL before the live workspace list is ready.
    if (lease === undefined || this.ready || !this.directWorkspaceScopeCurrent(lease) ||
      lease.origin !== this.validatedLocalResumeOrigin() || lease.scope !== this.startupLocalScope ||
      this.localResumeRequestedSession) { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const token = this.directWorkspaceEpoch.begin(lease);
    if (token < 0) { return; }
    const version = this.nativeSelectionVersion;
    const selected = readDesktopWorkspaceSelection(context, lease.origin);
    const current = (): boolean => this.directWorkspaceEpoch.current(lease, token) && !this.ready &&
      this.nativeSelectionVersion === version && this.directWorkspaceScopeCurrent(lease) &&
      this.localResumeRequestedSession.length === 0;
    let workspacePublished: boolean = false;
    let historyPublished: boolean = false;
    const publish = async (publication: DesktopDirectWorkspacePublication | undefined): Promise<void> => {
      if (publication === undefined || historyPublished || !current() ||
        readDesktopWorkspaceSelection(context, lease.origin) !== selected) { return; }
      const value: DesktopDirectWorkspaceData = publication.value;
      const groups: DesktopWorkspaceResumeGroup[] = value.groups.map((group: DesktopDirectWorkspaceGroup):
        DesktopWorkspaceResumeGroup => {
        const sessions: DesktopWorkspaceResumeSession[] = group.sessions.map((session: DesktopDirectWorkspaceSession):
          DesktopWorkspaceResumeSession => { return { id: session.id, title: session.title }; });
        const title: string = group.id ? group.title : this.accessibilityLabel($r('app.string.desktop_experiment_ungrouped'));
        return { id: group.id, title: title, sessions: sessions };
      });
      const transcript = desktopDirectTranscript(value.sessionId, value.transcriptRecords);
      const messages: DesktopWorkspaceResumeMessage[] = value.transcriptRecords !== undefined && transcript === undefined ?
        [] : value.messages.map((row: DesktopDirectWorkspaceMessage): DesktopWorkspaceResumeMessage => {
          return { id: row.id, user: row.user, text: row.text };
        });
      const hasHistory = value.sessionId.length > 0;
      if (hasHistory && messages.length === 0) { return; }
      const preview: DesktopWorkspaceResumeSnapshot = {
        version: 2, origin: value.origin, scope: value.scope, workspaceId: value.workspaceId, sessionId: value.sessionId,
        groups: groups, messages: messages,
      };
      if (!await publication.commit((): boolean => {
        if (historyPublished || !current() || readDesktopWorkspaceSelection(context, lease.origin) !== selected) {
          return false;
        }
        historyPublished = hasHistory;
        this.directWorkspaceReadLease = lease;
        this.directWorkspaceRead = value;
        this.directWorkspaceSelection = selected;
        this.directWorkspaceExpansion = transcript === undefined ? undefined : new DesktopDirectTranscriptExpansion();
        this.directWorkspaceTranscript = transcript;
        this.directConversationPosition = hasHistory ? new DesktopDirectConversationPosition() : undefined;
        this.directConversationVisible = false;
        this.directWorkspacePreview = preview;
        this.readPreviewSkin(preview);
        return true;
      })) { return; }
      if (!workspacePublished) {
        workspacePublished = true;
        this.directWorkspaceEvidence('workspace-model');
      }
      if (hasHistory) { this.directWorkspaceEvidence('conversation-model'); }
    };
    const reading = lease.read(selected, current);
    reading.workspace.then(publish).catch((): void => {});
    reading.history.then(publish).catch((): void => {});
  }

  private canShowDirectWorkspaceRead(): boolean {
    const lease = getDesktopDirectWorkspaceLease(this.directWorkspaceTicket);
    return !this.ready && this.directWorkspaceRead !== undefined && lease !== undefined &&
      lease === this.directWorkspaceReadLease && this.directWorkspaceScopeCurrent(lease);
  }

  private requestDirectWorkspaceSession(id: string): void {
    const value = this.directWorkspaceRead;
    if (value === undefined || !this.canShowDirectWorkspaceRead() || !desktopDirectHasSession(value, id)) { return; }
    // The normal live path consumes this UI intent after an authenticated list arrives.
    this.localResumeRequestedSession = id;
    this.localResumeRequestedOrigin = value.origin;
    this.localResumeRequestedScope = value.scope;
    this.localResumeRequestedVersion = this.nativeSelectionVersion;
  }

  private directWorkspaceEvidence(stage: string): void {
    try {
      hilog.warn(0xD5D2, 'DSHM_DIRECT_READ', 'source=authoritative-persistence stage=%{public}s elapsedMs=%{public}d',
        stage, Date.now() - this.localResumeStart);
    } catch (_) {}
  }

  private directWorkspaceBodyOwnerCurrent(lease: DesktopDirectWorkspaceLease, owner: DesktopWorkspaceData,
    observed: DesktopDirectWorkspaceData): boolean {
    return this.data === owner && this.directWorkspaceScopeCurrent(lease) && lease.origin === observed.origin &&
      lease.scope === observed.scope && this.startupLocalScope === observed.scope &&
      this.currentLocalResumeOrigin() === observed.origin && this.localResumeAuthenticatedUrl === this.hostUrl &&
      owner.hasAuthenticatedResumeSession() && this.selectedSubagent === undefined &&
      (!this.localResumeRequestedSession || this.localResumeRequestedSession === observed.sessionId);
  }

  private directWorkspaceBodySelectionCurrent(handoff: DesktopDirectWorkspaceBodyHandoff): boolean {
    const observed = handoff.data;
    if (this.sessionId) { return this.sessionId === observed.sessionId && this.workspaceId === observed.workspaceId; }
    // The authenticated list can paint before the saved selection is restored on the next frame.
    return this.nativeSelectionVersion === handoff.initialSelectionVersion &&
      (!this.workspaceId || this.workspaceId === observed.workspaceId) &&
      (this.savedSessionId === undefined || this.savedSessionId === observed.sessionId);
  }

  private directWorkspaceBodyInList(snapshot: DesktopWorkspaceSnapshot, observed: DesktopDirectWorkspaceData): boolean {
    const members = snapshot.workspaces.filter((row: DesktopWorkspaceRow): boolean =>
      row.sessionIds.includes(observed.sessionId));
    const matchesWorkspace: boolean = observed.workspaceId ? members.length === 1 && members[0].id === observed.workspaceId :
      members.length === 0;
    return matchesWorkspace && snapshot.sessions.some((row: SessionListItem): boolean => row.id === observed.sessionId &&
        !row.blank && desktopSubagentFromSummary(row) === undefined) &&
      !snapshot.archivedIds.includes(observed.sessionId);
  }

  private canShowDirectWorkspaceBodyHandoff(): boolean {
    const handoff = this.directWorkspaceTakeover;
    const chat = this.chat;
    return this.ready && this.directWorkspacePreview !== undefined && handoff !== undefined &&
      this.directWorkspaceBodyOwnerCurrent(handoff.lease, handoff.owner, handoff.data) &&
      this.directWorkspaceBodySelectionCurrent(handoff) && !this.dockFullscreen() &&
      (chat === undefined || (!chat.error && !chat.historyError && chat.subagent === undefined &&
        (!chat.sessionId || (chat.sessionId === handoff.data.sessionId && (!chat.historyLoaded || chat.loading)))));
  }

  private directPreviewPosition(handoff: boolean): DesktopDirectConversationPosition | undefined {
    return handoff ? this.directHandoffPosition : this.directConversationPosition;
  }

  private directPreviewPositionCurrent(position: DesktopDirectConversationPosition, handoff: boolean): boolean {
    const preview = this.directWorkspacePreview;
    return this.directPreviewPosition(handoff) === position && preview !== undefined && preview.messages.length > 0 &&
      (!this.localResumeRequestedSession || this.localResumeRequestedSession === preview.sessionId) &&
      (handoff ? this.canShowDirectWorkspaceBodyHandoff() : this.canShowDirectWorkspaceRead());
  }

  private postDirectPreviewFrame(position: DesktopDirectConversationPosition, handoff: boolean, callback: FrameCallback): void {
    // Request the next frame from the task queue, outside the active frame callback.
    setTimeout((): void => {
      if (this.directPreviewPositionCurrent(position, handoff)) {
        this.getUIContext().postFrameCallback(callback);
      }
    }, 0);
  }

  private directPreviewPositionReached(position: DesktopDirectConversationPosition, offset: number): boolean {
    const anchor = position.initialOffset;
    return Number.isFinite(offset) && (anchor === undefined ? position.scroller.isAtEnd() :
      Math.abs(offset - anchor) <= 1 || (offset < anchor && position.scroller.isAtEnd()));
  }

  private directPreviewRevealed(handoff: boolean): boolean {
    return handoff ? this.directHandoffVisible : this.directConversationVisible;
  }

  private confirmDirectPreviewPosition(position: DesktopDirectConversationPosition, handoff: boolean,
    remainingFrames: number, canMove: boolean): void {
    this.postDirectPreviewFrame(position, handoff, new DesktopDirectPositionFrame((): void => {
      if (this.directPreviewRevealed(handoff) || !this.directPreviewPositionCurrent(position, handoff)) { return; }
      const offset = position.scroller.offset()?.yOffset;
      if (offset !== undefined && this.directPreviewPositionReached(position, offset)) {
        this.revealDirectPreview(position, handoff, true);
        return;
      }
      if (canMove && offset !== undefined && Number.isFinite(offset)) {
        // The native range is authoritative. Without a reader anchor, clamp at the actual end.
        try {
          position.scroller.scrollTo({ xOffset: 0, yOffset: position.initialOffset ?? position.contentHeight,
            animation: false, canOverScroll: false });
        } catch (_) {}
        this.confirmDirectPreviewPosition(position, handoff, 2, false);
      } else if (remainingFrames > 0) {
        this.confirmDirectPreviewPosition(position, handoff, remainingFrames - 1, canMove);
      } else {
        this.revealDirectPreview(position, handoff, false);
      }
    }));
  }

  private revealDirectPreview(position: DesktopDirectConversationPosition, handoff: boolean, reached: boolean): void {
    if (this.directPreviewRevealed(handoff)) { return; }
    if (handoff) { this.directHandoffVisible = true; }
    else { this.directConversationVisible = true; }
    if (!reached) { return; }
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.directPreviewPositionCurrent(position, handoff)) { return; }
      const offset = position.scroller.offset()?.yOffset;
      if (offset === undefined || !this.directPreviewPositionReached(position, offset)) { return; }
      if (handoff) {
        const takeover = this.directWorkspaceTakeover;
        if (takeover !== undefined && !takeover.painted) {
          takeover.painted = true;
          this.directWorkspaceEvidence('host-handoff-body-frame');
        }
      } else if (!this.directConversationPainted) {
        this.directConversationPainted = true;
        this.directWorkspaceEvidence('conversation-frame');
      }
    }));
  }

  private directPreviewReaderOffset(): number | undefined {
    const position = this.directConversationPosition;
    if (position === undefined || !this.directConversationVisible) { return undefined; }
    const offset = position.scroller.offset()?.yOffset;
    return offset !== undefined && Number.isFinite(offset) && !position.scroller.isAtEnd() ?
      Math.max(0, offset) : undefined;
  }

  private reconcileDirectWorkspaceRead(snapshot: DesktopWorkspaceSnapshot): void {
    this.directWorkspaceEpoch.enterLive();
    const observed = this.directWorkspaceRead;
    const lease = this.directWorkspaceReadLease;
    this.directWorkspaceRead = undefined;
    this.directWorkspaceReadLease = undefined;
    if (observed === undefined) {
      const handoff = this.directWorkspaceTakeover;
      if (handoff !== undefined && (!this.directWorkspaceBodyOwnerCurrent(handoff.lease, handoff.owner, handoff.data) ||
        !this.directWorkspaceBodySelectionCurrent(handoff) || !this.directWorkspaceBodyInList(snapshot, handoff.data))) {
        this.clearDirectWorkspaceBodyHandoff();
      }
      return;
    }
    const owner = this.data;
    if (lease === undefined || owner === undefined || !this.directWorkspaceBodyOwnerCurrent(lease, owner, observed)) {
      this.clearDirectWorkspacePreview();
      return;
    }
    const workspacesMatch = observed.groups.every((group: DesktopDirectWorkspaceGroup): boolean => {
      if (!group.id) { return this.directWorkspaceBodyInList(snapshot, observed); }
      const remote = snapshot.workspaces.find((row: DesktopWorkspaceRow): boolean => row.id === group.id);
      return remote !== undefined && group.sessions.every((row: DesktopDirectWorkspaceSession): boolean =>
        remote.sessionIds.includes(row.id) &&
        snapshot.sessions.some((session: SessionListItem): boolean => session.id === row.id) &&
        !snapshot.archivedIds.includes(row.id));
    });
    this.directWorkspaceEvidence(workspacesMatch ? 'host-workspace-ids-match' : 'host-workspace-ids-changed');
    const handoff: DesktopDirectWorkspaceBodyHandoff = {
      data: observed, lease: lease, owner: owner, initialSelectionVersion: this.nativeSelectionVersion, painted: false,
    };
    if (!observed.sessionId || !this.directWorkspacePreview?.messages.length ||
      !this.directWorkspaceBodyInList(snapshot, observed) ||
      !this.directWorkspaceBodySelectionCurrent(handoff)) {
      this.clearDirectWorkspacePreview();
      return;
    }
    this.directHandoffPosition = new DesktopDirectConversationPosition(this.directPreviewReaderOffset());
    this.directHandoffVisible = false;
    this.directWorkspaceTakeover = handoff;
    this.directWorkspaceHandoffTimer = setTimeout((): void => {
      if (this.directWorkspaceTakeover === handoff) { this.clearDirectWorkspaceBodyHandoff(); }
    }, DIRECT_WORKSPACE_BODY_HANDOFF_MS);
    if (this.chat !== undefined) { this.verifyDirectWorkspaceBody(this.chat); }
  }

  private verifyDirectWorkspaceBody(snapshot: DesktopConversationSnapshot): void {
    const handoff = this.directWorkspaceTakeover;
    if (handoff === undefined) { return; }
    const observed = handoff.data;
    if (!this.directWorkspaceBodyOwnerCurrent(handoff.lease, handoff.owner, observed) ||
      !this.directWorkspaceBodySelectionCurrent(handoff) || snapshot.error || snapshot.historyError ||
      snapshot.subagent !== undefined || (snapshot.sessionId && snapshot.sessionId !== observed.sessionId)) {
      this.clearDirectWorkspaceBodyHandoff();
      return;
    }
    if (!snapshot.historyLoaded || snapshot.loading || snapshot.sessionId !== this.sessionId || !snapshot.sessionId) { return; }
    const directTranscript = this.directWorkspaceTranscript;
    this.clearDirectWorkspaceBodyHandoff();
    let index: number = 0;
    for (const item of snapshot.transcript) {
      const message = item.message;
      if (message === undefined || item.interrupted || index >= observed.messages.length) { continue; }
      const expected = observed.messages[index];
      if (message.id === expected.id && message.speaker === (expected.user ? Speaker.USER : Speaker.ASSISTANT) &&
        message.body === expected.text) { index++; }
    }
    const detailsMatch = directTranscript === undefined ||
      desktopDirectTranscriptDetailsMatch(directTranscript, snapshot.transcript);
    this.directWorkspaceEvidence(index === observed.messages.length && detailsMatch ?
      'host-session-body-match' : 'host-session-body-changed');
  }

  private keepCachedDirectWorkspaceConversation(workspace: DesktopWorkspaceResumeSnapshot,
    cached: DesktopWorkspaceResumeSnapshot): boolean {
    return !workspace.sessionId && workspace.messages.length === 0 && cached.messages.length > 0 &&
      cached.scope === workspace.scope && cached.origin === workspace.origin && cached.sessionId.length > 0 &&
      cached.sessionId === this.directWorkspaceSelection &&
      (!this.localResumeRequestedSession || this.localResumeRequestedSession === cached.sessionId) &&
      (cached === this.seedRetained ? this.canKeepWorkbenchSeed(cached) : this.canShowLocalWorkspaceResumeSnapshot(cached));
  }

  /**
   * The cold read the unified tree is allowed to show right now.
   *
   * Before the host owns the lists this is the current direct read (or the cached
   * conversation kept while a newer publication carries no history). Once the
   * host list arrives, the snapshot retained at that moment keeps the pane's body
   * on screen until the host publishes the same session's history.
   */
  private workbenchSeedSnapshot(): DesktopWorkspaceResumeSnapshot | undefined {
    if (!this.ready) {
      const painted = this.seedRetained;
      if (painted !== undefined && this.isPublishingSameWorkbench(painted) && this.canKeepWorkbenchSeed(painted)) {
        return painted;
      }
      const direct = this.directWorkspacePreview;
      const cached = this.localWorkspaceResume;
      if (direct !== undefined && this.canShowDirectWorkspaceRead()) {
        // A workspace-only read must not erase the already painted conversation
        // if the bound local Host is still restoring that exact session.
        const previous = cached ?? painted;
        this.seedRetained = previous !== undefined && this.keepCachedDirectWorkspaceConversation(direct, previous) ?
          previous : direct;
      } else if (cached !== undefined && this.canShowLocalWorkspaceResume()) {
        this.seedRetained = cached;
      }
    }
    const retained = this.seedRetained;
    return retained !== undefined && this.canKeepWorkbenchSeed(retained) ? retained : undefined;
  }

  private isPublishingSameWorkbench(seed: DesktopWorkspaceResumeSnapshot): boolean {
    if (!seed.origin || !seed.scope) { return false; }
    const publication = this.getUIContext().getSharedLocalStorage()?.get<string>(DESKTOP_WORKSPACE_LOCAL_PUBLICATION);
    return publication === desktopWorkspaceLocalPublicationKey(seed.origin, seed.scope);
  }

  /** Keep the painted snapshot during the trusted local Host publication gap. */
  private canKeepWorkbenchSeed(seed: DesktopWorkspaceResumeSnapshot): boolean {
    if (this.hostError || this.error || this.localResumeAccountRevoked || this.nativeHandoff ||
      this.switching || this.panel !== 'session' || this.pendingWorkspaceOpen !== undefined) { return false; }
    const host = this.hostUrl ? desktopWorkspaceSelectionHost(this.hostUrl) : '';
    if ((this.hostUrl && host !== seed.origin) ||
      (this.startupLocalOrigin && this.startupLocalOrigin !== seed.origin) ||
      (this.startupLocalScope && this.startupLocalScope !== seed.scope)) { return false; }
    if (seed.sessionId && this.archivedIds.has(seed.sessionId)) { return false; }
    if ((this.startupLocalOrigin === seed.origin && this.startupLocalScope === seed.scope) ||
      this.isPublishingSameWorkbench(seed)) { return true; }
    const lease = getDesktopDirectWorkspaceLease(this.directWorkspaceTicket);
    return lease !== undefined && lease.current() && lease.origin === seed.origin && lease.scope === seed.scope;
  }

  private workbenchSeedModel(): DesktopWorkbenchSeed | undefined {
    const snapshot = this.workbenchSeedSnapshot();
    if (snapshot === undefined) {
      this.seedModel = undefined;
      this.seedModelSource = undefined;
      return undefined;
    }
    if (this.seedModel === undefined || this.seedModelSource !== snapshot) {
      this.seedModel = desktopWorkbenchSeed(snapshot);
      this.seedModelSource = snapshot;
    }
    return this.seedModel;
  }

  /** Session the unified pane shows: live bodies win, then the seed selection. */
  private workbenchSessionId(): string {
    const seed = this.workbenchSeedModel();
    const target = seed !== undefined ?
      (this.seedSelection.length > 0 && desktopWorkbenchSeedHasSession(seed, this.seedSelection) ?
        this.seedSelection : seed.sessionId) : '';
    const chat = this.chat;
    if (this.ready) {
      // A live body names its own session; a live selection without a body yet
      // shows its loading frame rather than falling back to the older seed.
      if (chat !== undefined && chat.sessionId.length > 0) { return chat.sessionId; }
      if (this.sessionId.length > 0) { return this.sessionId; }
      return target;
    }
    return target || this.sessionId;
  }

  private workbenchSeedConversationFor(sessionId: string): DesktopConversationSnapshot | undefined {
    const seed = this.workbenchSeedModel();
    if (seed === undefined || sessionId.length === 0) {
      this.seedConversation = undefined;
      this.seedConversationSource = undefined;
      this.seedConversationTitle = '';
      return undefined;
    }
    const title = desktopWorkbenchSeedGroupTitle(seed, sessionId);
    if (this.seedConversation === undefined || this.seedConversationSource !== seed ||
      this.seedConversation.sessionId !== sessionId || this.seedConversationTitle !== title) {
      this.seedConversation = desktopWorkbenchSeedConversation(seed, sessionId, title);
      this.seedConversationSource = seed;
      this.seedConversationTitle = title;
    }
    return this.seedConversation;
  }

  /**
   * One snapshot for one pane instance. The seed stays until the host delivers
   * the same session's history, so the transcript does not collapse to an empty
   * loading frame and rebuild from the top during takeover.
   */
  private workbenchSnapshot(): DesktopConversationSnapshot | undefined {
    const target = this.workbenchSessionId();
    const chat = this.chat;
    const seed = this.workbenchSeedConversationFor(target);
    if (chat !== undefined && chat.sessionId === target) {
      return seed !== undefined && this.workbenchSeedOwns(target) ? seed : chat;
    }
    return seed ?? chat;
  }

  /** True only while the seed, not the host body, owns this session's presentation. */
  private workbenchSeedOwns(sessionId: string): boolean {
    const seed = this.workbenchSeedModel();
    if (seed === undefined || !sessionId || !desktopWorkbenchSeedHasSession(seed, sessionId)) { return false; }
    const chat = this.chat;
    // R26-3：结构快照不再每帧刷新，流式字段优先读最新 live（latestChatLive 普通字段），
    // 保留 chatLive 作为结构镜像回退，不把 16ms live 写回 @State。
    const mirror = this.chatLive?.sessionId === sessionId ? this.chatLive : undefined;
    const live = this.latestChatLive?.sessionId === sessionId ? this.latestChatLive : mirror;
    // 会话尚未切到目标快照时沿用快照自身字段。
    const streaming = live !== undefined ?
      (live.partial.length > 0 || (live.liveAttempt?.blocks.length ?? 0) > 0) :
      (chat !== undefined && chat.sessionId === sessionId &&
        (chat.partial.length > 0 || (chat.liveAttempt?.blocks.length ?? 0) > 0));
    return !(this.ready && chat !== undefined && chat.sessionId === sessionId &&
      ((chat.historyLoaded && !chat.loading) || streaming ||
        chat.error.length > 0 || chat.historyError.length > 0 || chat.subagent !== undefined));
  }

  private workbenchTitle(): ResourceStr {
    const target = this.workbenchSessionId();
    const seed = this.workbenchSeedModel();
    if (seed !== undefined && this.workbenchSeedOwns(target)) {
      return desktopWorkbenchSeedTitle(seed, target) || $r('app.string.desktop_experiment_unnamed');
    }
    return this.selectedTitle;
  }

  /** Seed rows carry no host actions; menus and quick actions wait for the host. */
  private seedRow(sessionId: string): boolean {
    if (this.ready) { return false; }
    return this.workbenchSeedModel()?.sessionIds.has(sessionId) === true;
  }

  private seedRowSelected(sessionId: string): boolean {
    return sessionId.length > 0 && this.workbenchSessionId() === sessionId;
  }

  /** Select a seed row now and leave the same intent the live path consumes later. */
  private selectSeedSession(sessionId: string): void {
    const seed = this.workbenchSeedModel();
    if (seed === undefined || !desktopWorkbenchSeedHasSession(seed, sessionId)) { return; }
    this.seedSelection = sessionId;
    const direct = this.directWorkspacePreview;
    if (direct !== undefined && this.canShowDirectWorkspaceRead()) {
      this.requestDirectWorkspaceSession(sessionId);
      this.syncDraftSend();
      return;
    }
    const local = this.localWorkspaceResume;
    if (local !== undefined && this.canShowLocalWorkspaceResumeSnapshot(local)) {
      this.requestLocalResumeSession(local.origin, local.scope, sessionId);
    }
    this.syncDraftSend();
  }

  /**
   * Shared input: the pane's single composer reads and writes drafts through
   * these two entries. Before the host publishes its lists the draft is kept in
   * memory for that session so keystrokes are not dropped; once a draft host is
   * known the same value is persisted under host scope + session id.
   */
  private workbenchDraft(session: string): DesktopComposerDraft {
    if (this.data !== undefined && this.sessionId === session) { return this.draft; }
    const kept = this.seedDrafts.get(session);
    if (kept !== undefined && this.seedDraftOrigin &&
      (!this.composerDraftHost || this.seedDraftOrigin === this.composerDraftHost)) { return kept; }
    return this.readDraft(session);
  }

  private clearColdDraftPromotion(): void {
    this.coldDraftPromotionLease = -1;
    this.coldDraftPromotionHost = '';
    this.coldDraftPromotionSelectionHost = '';
    this.coldDraftPromotionData = undefined;
    this.coldDraftPromotionPending = false;
    this.coldDraftPromotionPendingLease = -1;
    this.coldDraftPromotionPendingHost = '';
    this.coldDraftPromotionPendingSelectionHost = '';
  }

  private draftWriterLeaseAllowed(session: string, writerHost: string, writerEpoch: number,
    writerLease: number, writerData: DesktopWorkspaceData | undefined, coldOwner: string): boolean {
    if (!this.pageActive || !session || writerEpoch !== this.draftFenceEpoch ||
      writerLease !== this.composerWriterLeaseEpoch) { return false; }
    const activeSession: boolean = this.sessionId.length > 0 ? session === this.sessionId :
      (!this.composerWriterSessionCleared && coldOwner.length > 0 && session === this.workbenchSessionId());
    if (!activeSession) { return false; }
    const currentHost: string = this.composerDraftHost;
    if (writerHost === currentHost) {
      if (currentHost.length === 0) { return coldOwner.length > 0; }
      return writerData !== undefined && writerData === this.data;
    }
    return writerHost.length === 0 && currentHost.length > 0 &&
      (writerData === undefined || writerData === this.data) &&
      this.data !== undefined &&
      this.coldDraftPromotionLease === writerLease &&
      this.coldDraftPromotionHost === currentHost && this.coldDraftPromotionSelectionHost === this.selectionHost &&
      this.coldDraftPromotionData === this.data;
  }

  /**
   * The pane's write entry. It is captured per build, so a late callback may still
   * hold a closure created under an older host. Such a stale closure must not seed
   * or persist: `seedDrafts` is host-agnostic and `carrySeedDrafts()` would replay
   * another host's session text into the live store, and a store write under a
   * swapped host would publish a draft into a different account's scope. Only the
   * cold -> live promotion of the session being composed (that is the draft the
   * user already sees) may keep typing through the transition.
   */
  private workbenchDraftWriter(): (session: string, value: DesktopComposerDraft) => void {
    let boundHost: string = this.composerDraftHost;
    let boundData: DesktopWorkspaceData | undefined = this.data;
    const coldOriginWriter: boolean = boundHost.length === 0;
    const epoch: number = this.draftFenceEpoch;
    const writerLease: number = this.composerWriterLeaseEpoch;
    const seed = boundHost.length > 0 ? undefined : this.workbenchSeedModel();
    return (session: string, value: DesktopComposerDraft): void => {
      const coldOwner = seed !== undefined && seed.scope === this.startupLocalScope &&
        desktopWorkbenchSeedHasSession(seed, session) ? seed.origin : '';
      if (!this.draftWriterLeaseAllowed(session, boundHost, epoch, writerLease, boundData, coldOwner)) {
        return;
      }
      const currentHost = this.composerDraftHost;
      if (coldOriginWriter && boundHost.length === 0 && currentHost.length > 0) {
        boundHost = currentHost;
        boundData = this.data;
      }
      if (!currentHost && !coldOwner) {
        return;
      }
      this.draftSendUserEdits = this.draftSendUserEdits + 1;
      if (this.data !== undefined && this.sessionId === session) { this.draft = value; }
      if (currentHost && this.composerDraftHost === currentHost) {
        this.draftStore().write(currentHost, session, value);
      } else {
        // No host owns this draft yet: keep it only in the pre-takeover buffer so
        // `carrySeedDrafts()` publishes it once when the host lists the session.
        const next = this.seedDraftOrigin === coldOwner ?
          new Map<string, DesktopComposerDraft>(this.seedDrafts) : new Map<string, DesktopComposerDraft>();
        next.set(session, value);
        this.seedDraftOrigin = coldOwner;
        this.seedDrafts = next;
        this.draftStore().write(coldOwner, session, value);
      }
      // Typing while a waiting intent is armed means the user changed what they
      // wanted to send: drop the intent, keep the (new) draft. A plain re-render
      // of the same text does not cancel.
      const sent = this.draftSend.sentDraft();
      if (sent !== undefined && this.draftSend.phase() === DesktopDraftSendPhase.Waiting &&
        !sameDesktopDraft(sent, value)) {
        this.draftSend.cancel();
        this.refreshDraftSendView();
      }
    };
  }

  /**
   * The host now lists a session the user typed into before takeover. The typed
   * buffer is newer than anything the store restored, so it becomes the stored
   * draft before the live selection reads it back.
   */
  private carrySeedDrafts(): void {
    const seeds = this.seedDrafts;
    if (seeds.size === 0 || !this.composerDraftHost) { return; }
    if (this.seedDraftOrigin === this.composerDraftHost) {
      seeds.forEach((value: DesktopComposerDraft, session: string): void => {
        if (!session) { return; }
        this.draftStore().write(this.composerDraftHost, session, value);
      });
    }
    // The buffer has been published under the host scope; keeping it would let
    // `workbenchDraft()` hand out that older text over newer live typing, and
    // would let a later snapshot rewrite stale seeds into the store again.
    this.seedDrafts = new Map<string, DesktopComposerDraft>();
  }

  /**
   * Whether the user can see and operate this composer right now. Identical to
   * the pane's `settledLinkFocusOwner` condition, so "the page says it may send"
   * and "the page shows the editor" cannot drift apart.
   */
  private draftSendPageVisible(): boolean {
    return this.pageActive && this.pageVisible && this.panel === 'session' && !this.settingsOpen &&
      !this.accountOnboarding.visible && this.quotaDialogToken < 0;
  }

  /**
   * Storage scope the draft belongs to, latched per session: a locally read
   * snapshot names its own origin + scope, a live host names its own. Latching
   * keeps the identity stable when that same session is promoted from the cold
   * snapshot to the host body - the intent survives the takeover - while any real
   * scope change cancels it.
   */
  private draftSendScopeKey(session: string): string {
    if (!session) { return ''; }
    const cached = this.draftSendScopeSession === session && this.draftSendScope.length > 0;
    const scopeChanged = this.draftSendStorageScope.length > 0 && this.startupLocalScope.length > 0 &&
      this.draftSendStorageScope !== this.startupLocalScope;
    const mayResolveColdOwner = !this.composerDraftHost && !this.draftSendScopeOrigin &&
      this.draftSend.phase() === DesktopDraftSendPhase.Idle;
    if (cached && !scopeChanged && !mayResolveColdOwner) { return this.draftSendScope; }
    const seed = this.workbenchSeedModel();
    if (cached && !scopeChanged && (seed === undefined || seed.scope !== this.startupLocalScope ||
      !desktopWorkbenchSeedHasSession(seed, session))) { return this.draftSendScope; }
    let scope = 'live:' + this.composerDraftHost + '/' + this.selectionHost;
    this.draftSendScopeOrigin = '';
    this.draftSendStorageScope = '';
    if (seed !== undefined && seed.scope === this.startupLocalScope &&
      desktopWorkbenchSeedHasSession(seed, session)) {
      scope = 'local:' + seed.origin + '/' + seed.scope;
      this.draftSendScopeOrigin = seed.origin;
      this.draftSendStorageScope = seed.scope;
    }
    this.draftSendScopeSession = session;
    this.draftSendScope = scope;
    return scope;
  }

  private draftSendTarget(): DesktopDraftSendTarget {
    const host = this.composerDraftHost;
    let session = this.workbenchSessionId();
    // The local launch URL is published between clearing and reissuing its storage
    // scope. Keep the exact cold target across that gap when the real origin agrees.
    if (!session && this.draftSend.phase() === DesktopDraftSendPhase.Waiting && host &&
      this.draftSendScopeOrigin === host && this.draftSendStorageScope &&
      (!this.startupLocalScope || this.draftSendStorageScope === this.startupLocalScope) &&
      this.draftSendPageVisible()) {
      session = this.draftSendScopeSession;
    }
    const token = session ? this.draftSendScopeKey(session) + '|' + session : '';
    return {
      host: host || this.draftSendScopeOrigin,
      token: token,
      session: session
    };
  }

  /**
   * Page state and host capability stay separate. `sessionSendable` is the same
   * guard the pane uses (`mainComposerActionGuard`): the page itself selected that
   * session, the live conversation has it open, the composer is on the session
   * panel, and the host grant stream allows the prompt endpoint.
   */
  private draftSendCapability(): DesktopDraftSendCapability {
    const data = this.data;
    const target = this.workbenchSessionId();
    const pendingColdTarget = this.draftSend.phase() !== DesktopDraftSendPhase.Idle &&
      this.draftSendScopeSession === target && this.draftSendScopeOrigin.length > 0;
    const scopeConfirmed = !pendingColdTarget || (this.draftSendScopeOrigin === this.composerDraftHost &&
      this.draftSendStorageScope === this.startupLocalScope);
    return {
      pageVisible: this.draftSendPageVisible(),
      linkUp: data !== undefined && data.linkAvailable(),
      authenticated: data !== undefined && data.hasAuthenticatedResumeSession(),
      sessionSendable: target.length > 0 && scopeConfirmed &&
        this.mainComposerActionGuard(data, target)(target, SESSION_PROMPT_ENDPOINT),
      grantsReady: this.archivedAccessRevision > 0
    };
  }

  /**
   * 这些提示有对应资源文案。返回 key 而不是翻译后的字符串：`getStringSync` 只认系统语言，
   * 而会话面板里的 `$r` 认应用内语言偏好，所以在面板里解析才跟着切换语言。
   */
  private draftSendNoticeKeyFor(view: DesktopDraftSendView): string {
    if (view.notice) {
      // "The host does not allow prompts on this session" is a final answer, not
      // a connection wait; say so instead of leaving the generic waiting copy.
      if (view.phase === DesktopDraftSendPhase.Waiting &&
        view.decisionHint === DesktopDraftSendBlock.SessionForbidden) {
        return 'forbidden';
      }
      if (view.notice === DESKTOP_DRAFT_SEND_RESTORED) { return 'restored'; }
      if (view.notice === DESKTOP_DRAFT_SEND_WAITING) { return 'waiting'; }
      if (view.notice === DESKTOP_DRAFT_SEND_UNCONFIRMED) { return 'unconfirmed'; }
      return '';
    }
    return view.phase === DesktopDraftSendPhase.Submitting ? 'sending' : '';
  }

  private refreshDraftSendView(): void {
    const view = this.draftSend.view();
    const showInReply = this.draftSendStartedBeforeHost &&
      (view.phase === DesktopDraftSendPhase.Waiting || view.phase === DesktopDraftSendPhase.Submitting) &&
      view.decisionHint !== DesktopDraftSendBlock.SessionForbidden && !this.hostError && !this.error;
    const replyNotice = showInReply ? this.accessibilityLabel(!this.hostUrl ?
      $r('app.string.desktop_workbench_host_starting') : $r('app.string.desktop_workbench_host_waiting_for_reply')) : '';
    if (this.hostStartupSendNotice !== replyNotice) { this.hostStartupSendNotice = replyNotice; }
    const key = showInReply ? '' : this.draftSendNoticeKeyFor(view);
    if (this.draftSendNoticeKey !== key) { this.draftSendNoticeKey = key; }
    const notice = showInReply || key.length > 0 ? '' : view.notice;
    if (this.draftSendNotice !== notice) { this.draftSendNotice = notice; }
    if (view.phase === DesktopDraftSendPhase.Idle || view.phase === DesktopDraftSendPhase.Unconfirmed) {
      this.draftSendStartedBeforeHost = false;
    }
    const cancel = view.canCancel;
    if (this.draftSendCancelVisible !== cancel) { this.draftSendCancelVisible = cancel; }
  }

  /**
   * Re-point the coordinator and publish the current capability. Must be called
   * from every event that can change target truth (host, selection, link, grants,
   * authentication, page visibility, host body arrival) - never on a timer.
   */
  private syncDraftSend(): void {
    const target = this.draftSendTarget();
    const capability = this.draftSendCapability();
    const decision = this.draftSend.updateTarget(target, capability);
    // Authorization is a transition, not a state: losing it under a waiting
    // intent cancels the intent (the draft stays) instead of leaving a lie.
    const lostAuthentication = this.draftSendAuthenticated && !capability.authenticated;
    const lostPermission = this.draftSendSessionSendable && !capability.sessionSendable &&
      capability.pageVisible;
    this.draftSendAuthenticated = capability.authenticated;
    this.draftSendSessionSendable = capability.sessionSendable;
    const view = this.draftSend.view();
    if (view.phase === DesktopDraftSendPhase.Waiting && (lostAuthentication || lostPermission)) {
      this.draftSend.cancel();
      this.refreshDraftSendView();
      return;
    }
    this.refreshDraftSendView();
    if (decision === DesktopDraftSendDecision.Submit) {
      this.submitFrozenDraft(false);
    }
    // 碰一碰：按 FILE_UPLOAD_ENDPOINT 的真实权限判断，而不是 prompt/sessionSendable；
    // 只在能力跃变时补发，失败文件等下一次真实事件，不热循环。
    const receiver = this.knockReceiver;
    const knockData = this.data;
    const knockDestination: string = receiver !== undefined && knockData !== undefined &&
      this.knockComposerValid(receiver) ? this.knockDestination(this.sessionId) : '';
    if (knockDestination !== this.knockReadyDestination) {
      this.knockReadyDestination = knockDestination;
      if (receiver !== undefined && knockDestination) { this.deliverKnockFiles(receiver); }
    }
    this.noteDraftSendRestored();
  }

  /** A draft that came back from the store and was not typed in this run. */
  private noteDraftSendRestored(): void {
    if (this.draftSendRestoreNoted || this.draftSendUserEdits > 0 ||
      this.draftSend.phase() !== DesktopDraftSendPhase.Idle) { return; }
    const target = this.workbenchSessionId();
    if (!target) { return; }
    const kept = this.workbenchDraft(target);
    if (kept.text.length === 0 && kept.references.length === 0) { return; }
    this.draftSendRestoreNoted = true;
    const notice = this.draftSend.markRestoredDraft();
    if (notice) { this.draftSendNoticeKey = 'restored'; this.draftSendNotice = ''; }
  }

  private cancelDraftSend(): void {
    if (this.draftSend.cancel() === DesktopDraftSendDecision.Busy) {
      this.draftSendNoticeKey = 'sendingNoCancel';
      this.draftSendNotice = '';
      this.draftSendCancelVisible = false;
      return;
    }
    this.refreshDraftSendView();
  }

  /**
   * Leaving the visible page: a not-yet-sent intent is dropped (nothing reached
   * the host), while an unconfirmed one is kept so the user still sees the retry
   * notice when they come back. Neither path sends anything by itself.
   */
  private cancelWaitingDraftSend(): void {
    if (this.draftSend.phase() === DesktopDraftSendPhase.Waiting) { this.draftSend.cancel(); }
    this.refreshDraftSendView();
  }

  private draftSendAttachments(session: string): DesktopDraftAttachment[] {
    if (!session) { return []; }
    if (this.sessionId === session) { return this.attachments; }
    return this.attachmentsBySession.get(session) ?? [];
  }

  private draftSendReceiptIds(session: string): string[] {
    const ids: string[] = [];
    for (const file of this.draftSendAttachments(session)) {
      if (file.receiptId) { ids.push(file.receiptId); }
    }
    return ids;
  }

  /**
   * The composer may arm an intent whenever the page can show it; whether it may
   * actually submit is decided later, from host truth only.
   */
  private draftSendIntentAvailable(): boolean {
    return this.workbenchSessionId().length > 0 && this.draftSendPageVisible();
  }

  /**
   * Clear exactly the version that the host accepted. The editor may already
   * hold newer text, and the seed buffer may be the only copy of that version
   * before takeover, so both are checked and cleared together.
   */
  private clearSubmittedDraft(session: string, submitted: DesktopComposerDraft): void {
    if (!session) { return; }
    if (!sameDesktopDraft(this.workbenchDraft(session), submitted)) { return; }
    if (this.seedDrafts.has(session)) {
      const next = new Map<string, DesktopComposerDraft>(this.seedDrafts);
      next.delete(session);
      this.seedDrafts = next;
    }
    if (this.data !== undefined && this.sessionId === session) { this.draft = EMPTY_DESKTOP_DRAFT; }
    if (this.composerDraftHost) { this.draftStore().write(this.composerDraftHost, session, EMPTY_DESKTOP_DRAFT); }
  }

  /**
   * The only place that calls `DesktopConversation.send` for a composer submit.
   * Everything it sends comes from the frozen intent, not from the live editor,
   * so a receipt can only clear the version it was given for.
   */
  private submitFrozenDraft(alternateDelivery: boolean): void {
    const target = this.workbenchSessionId();
    const conversation = this.data?.conversation;
    const frozen = this.draftSend.sentDraft();
    if (conversation === undefined || frozen === undefined || target.length === 0) {
      // Nothing can be dispatched. `abort()` drops the intent from any phase, so
      // this path can no longer leave the coordinator parked in Submitting, where
      // `cancel()` would keep answering Busy.
      this.draftSend.abort();
      this.refreshDraftSendView();
      return;
    }
    if (this.busySessions.includes(target)) {
      // The page already runs an action for this session; `chatAction` would
      // refuse without calling the closure. Back off before any RPC instead, so
      // the refusal is explicit and the draft stays intact for a later press.
      this.draftSend.abort();
      this.draftSendNoticeKey = 'busy';
      this.draftSendNotice = '';
      this.draftSendCancelVisible = false;
      return;
    }
    const live = this.draftSendAttachments(target);
    const files: DesktopDraftAttachment[] = [];
    const ids = this.draftSend.sentAttachmentIds();
    let missing = false;
    for (const receipt of ids) {
      const row = live.find((file: DesktopDraftAttachment): boolean => file.receiptId === receipt);
      if (row === undefined) { missing = true; } else { files.push(row); }
    }
    if (missing) {
      // Attachments changed while the intent waited; do not send a stale receipt
      // set and do not claim an unconfirmed host result either.
      this.draftSend.abort();
      this.draftSendNoticeKey = 'attachments';
      this.draftSendNotice = '';
      this.draftSendCancelVisible = false;
      return;
    }
    const prompt = serializeDesktopDraftPrompt(frozen);
    const sending = this.draftSend.view();
    const isCurrent = (): boolean => {
      const now = this.draftSend.view();
      return this.pageActive && conversation === this.data?.conversation &&
        now.intentId === sending.intentId && now.submits === sending.submits;
    };
    // `chatAction` would clear its `sentDraft` copy on its own; the version-checked
    // clear below already covers the editor, the seed buffer and the store, so no
    // `sentDraft` is handed over and the text is cleared exactly once.
    this.draftSendProblem = '';
    this.chatAction(async (id: string): Promise<string> => {
      let settled = false;
      try {
        let result: string = '';
        try {
          result = await conversation.send(id, prompt, files,
            (sessionId: string): Promise<string> => this.exportLog(sessionId),
            (sessionId: string): Promise<string> => this.openSessionFeedback(sessionId), alternateDelivery);
        } catch (_) {
          // The request may or may not have reached the host. Keep the payload as
          // Unconfirmed: an explicit retry reuses the same request id (signature
          // keyed), which is the only safe recovery for an unknown outcome.
          if (isCurrent()) {
            this.draftSend.settle(false);
            this.refreshDraftSendView();
          }
          settled = true;
          return this.localized($r('app.string.desktop_workspace_r14_chat_failed'));
        }
        if (!isCurrent()) {
          settled = true;
          return '';
        }
        // These two refusals happen before any host call: they are not an
        // unconfirmed receipt and must not leave a fake pending intent behind.
        if (this.chatRefused(result)) {
          this.draftSend.abort();
          settled = true;
        } else {
          const accepted = result.length === 0;
          this.draftSend.settle(accepted);
          settled = true;
          // 通用兜底「宿主未确认发送」不重复；宿主给了具体原因就一并显示，用户才知道为什么要重发。
          this.draftSendProblem = accepted || this.sendUnconfirmed(result) ? '' : result;
          if (accepted) {
            this.clearSubmittedDraft(target, frozen);
            this.setAttachments(id, []);
          }
        }
        this.refreshDraftSendView();
        return result;
      } finally {
        if (!settled && isCurrent()) {
          // A thrown or skipped settlement must still leave the intent: the draft
          // is untouched, and only an explicit press can send again.
          this.draftSend.abort();
          this.refreshDraftSendView();
        }
      }
    }, undefined, target);
  }

  private workbenchSessionTitleActions(): MenuElement[] {
    const target = this.workbenchSessionId();
    if (target.length === 0 || this.workbenchSeedOwns(target)) { return []; }
    const actions: DesktopMenuEntry[] = this.sessionTitleActions(target);
    // 只在**主区当前真实会话 + 宿主就绪**时补一项「原版插件操作」：它打开的是工作台级浮层，
    // 归属会话在点击那一刻锁定（`pluginShellSession`），不随后续切换漂移。
    if (actions.length > 0 && this.pluginShellAvailable(target)) {
      actions.push({ value: $r('app.string.desktop_native_plugin_shell_menu'), separatorBefore: true,
        icon: $r('app.media.dsh_plugin_pinwheel_outline'),
        action: (): void => { this.openPluginShellOverlay(target); } });
      // 当前会话的原版会话视图：切换主区面板到 `conversation-views`，点击后再校验一次可用性，
      // 会话 / 宿主在这期间变化就放弃，不把旧会话的归属带进新会话。
      actions.push({ value: $r('app.string.desktop_native_plugin_conversation_views_title'),
        icon: $r('app.media.dsh_sidebar_panel_outline'),
        action: (): void => {
          if (!this.pluginShellAvailable(target)) { return; }
          this.panel = 'conversation-views';
        } });
      // 原版 Forge 评审页：与「会话视图」同一条入口纪律（点击时再校验一次宿主与会话），
      // 面板本身仍由 `forge-review` 形态做真实注册与 main key 双闸门。
      // 入口另由常驻设置自举面的预检把门：未注册 / 无 main key 时连菜单项都不出现。
      if (this.forgeReviewRegistered) {
        actions.push({ value: $r('app.string.desktop_forge_review_title'),
          icon: $r('app.media.dsh_plugin_pinwheel_outline'),
          action: (): void => {
            if (!this.pluginShellAvailable(target)) { return; }
            this.panel = 'forge-review';
          } });
      }
    }
    return actions;
  }

  /**
   * 助手气泡的「原版动作」入口可用性：与全局菜单同口径（真实会话 + 宿主在线），
   * 种子页与已归档会话不暴露入口；会话切换后旧气泡随快照一起失效。
   */
  private workbenchAssistantActionsAvailable(): boolean {
    const target = this.workbenchSessionId();
    return target.length > 0 && !this.workbenchSeedOwns(target) && this.pluginShellAvailable(target);
  }

  private workbenchHeroOptionsAvailable(): boolean {
    const session: string = this.sessionId;
    return this.pluginShellAvailable(session) && !this.workbenchSeedOwns(session) &&
      this.sessionSummaries.some((row: SessionListItem): boolean => row.id === session && row.blank);
  }

  private openHeroOptions(session: string): void {
    if (session !== this.sessionId || !this.workbenchHeroOptionsAvailable()) {
      return;
    }
    this.openPluginShellTarget('{}', 'hero-options', session, false, '', DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS);
  }

  /**
   * 气泡的「原版助手动作」：点击时只复核一次会话仍是当前真实会话且快照不在加载中，
   * 回复的 turn / endSeq 由面板在回调前用同一条 replyTail 确认（不做每轮渲染扫描）。
   *
   * `renderReply` 为真时打开的是同一份助手消息插件面的**整段渲染**：目标仍只有
   * `{ messageId, turn, seq }`（不要求 cardId），会话 / 宿主的校验与关闭路径完全共用，
   * 只是页面画整条回复而非操作区，避免影响旧的 assistant-actions / action-card 接口。
   */
  private openAssistantActions(session: string, messageId: string, turn: number, endSeq: number,
    cardId?: string, renderReply: boolean = false): void {
    if (session.length === 0 || messageId.length === 0 || turn < 0 || endSeq < 0 ||
      !this.pluginShellAvailable(session)) { return; }
    const snapshot = this.workbenchSnapshot();
    if (snapshot === undefined || snapshot.sessionId !== session || snapshot.loading) { return; }
    if (renderReply) {
      const renderTarget: string = desktopNativePluginAssistantTargetJson(messageId, turn, endSeq);
      if (renderTarget.length === 0) { return; }
      this.openPluginShellTarget(renderTarget, 'assistant-render', session, false, messageId,
        DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER);
      return;
    }
    const target: string = desktopNativePluginAssistantTargetJson(messageId, turn, endSeq, cardId);
    if (target.length === 0) { return; }
    if (cardId !== undefined) {
      this.openPluginShellTarget(target, 'action-card', session, false, cardId,
        DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD);
      return;
    }
    this.openPluginShellTarget(target, 'assistant-actions', session, false, messageId,
      DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS);
  }

  /**
   * 页面代理的「原版整段渲染」回调：与操作面同一份插件壳、同一份精确目标，页面画整条回复。
   * 每次触发都重新校验会话仍是当前真实会话、目标字段合法且快照不在加载中；不写草稿、
   * 不改原生选中项，关闭后由浮层通用路径回到下面的原生会话。
   */
  onOriginalAssistantRender(session: string, messageId: string, turn: number, endSeq: number): void {
    if (session !== this.sessionId) { return; }
    this.openAssistantActions(session, messageId, turn, endSeq, undefined, true);
  }

  /** Web 目标用事件 data.id，ArkUI 布局用消息行 id。只允许同会话的唯一正式用户行完成映射。 */
  private userSlotAnchorId(snapshot: DesktopConversationSnapshot, messageId: string, turn: number, seq: number): string {
    if (snapshot.coldPaint || snapshot.sessionId.length === 0 || snapshot.sessionId !== this.sessionId ||
      messageId.length === 0 || turn < 0 || seq < 0) { return ''; }
    let anchor: string = '';
    for (const row of snapshot.transcript) {
      if (row.sequence !== seq || row.turn !== turn || row.originalUserMessageId !== messageId ||
        row.humanPrompt !== true || row.inheritedHistory === true || row.message?.speaker !== Speaker.USER) { continue; }
      if (anchor.length > 0 || row.message.id.length === 0) { return ''; }
      anchor = row.message.id;
    }
    return anchor;
  }

  /**
   * 用户节点子槽（images / content / text / text-node）的原生挂载：与 `user-before`
   * 共用同一份精确目标与浮层外壳，只把模式换成该子槽自己的 mode。会话、权威消息 id、
   * turn / seq 与"当前没有其它浮层"四条门都先复核；模式只认四个精确值。
   */
  private openOriginalUserSlot(session: string, mode: string, messageId: string, turn: number,
    seq: number): void {
    if (session.length === 0 || messageId.length === 0 || turn < 0 || seq < 0 ||
      this.pluginShellTarget.length !== 0 || !this.pluginShellAvailable(session)) { return; }
    const snapshot = this.workbenchSnapshot();
    if (snapshot === undefined || snapshot.sessionId !== session || snapshot.loading ||
      snapshot.subagent !== undefined) { return; }
    const target: string = desktopNativePluginAssistantTargetJson(messageId, turn, seq);
    if (target.length === 0) { return; }
    // 四模式只按真实气泡矩形定位：读不到节点矩形（气泡已回收 / 尚未布局）就不开浮层，
    // 绝不退回整窗居中卡，也不为看不见的消息常驻一份 ArkWeb。
    const anchorId: string = this.userSlotAnchorId(snapshot, messageId, turn, seq);
    if (anchorId.length === 0) { return; }
    const rect: DesktopUserSlotRect | undefined = this.readUserSlotRect(anchorId, mode);
    if (rect === undefined) { return; }
    this.openPluginShellTarget(target, mode, session, false, messageId, mode);
    this.pluginShellUserAnchorId = anchorId;
    this.pluginShellUserRect = rect;
  }

  /** 页面代理的用户节点子槽回调：只接受当前真实会话与四个精确模式。 */
  onOriginalUserSlot(session: string, mode: string, messageId: string, turn: number,
    seq: number): void {
    if (session !== this.sessionId) { return; }
    if (mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES &&
      mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT &&
      mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT &&
      mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) { return; }
    this.openOriginalUserSlot(session, mode, messageId, turn, seq);
  }

  /**
   * 原生文件面板的「原版文件动作」回调：与原版用户消息前段共用同一份插件壳，
   * 只在没有既有浮层、会话仍是当前真实会话且路径非空时打开 file-actions 浮层。
   */
  private openOriginalFileActions(owner: string, serial: number, session: string, path: string, root: string,
    isDir: boolean): void {
    if (path.length === 0 || this.pluginShellTarget.length !== 0 ||
      !this.pluginShellAvailable(session)) { return; }
    const data = this.data;
    const origin = this.hostUrl;
    if (data === undefined) { return; }
    this.originalFileMenuOwner = owner;
    this.originalFileMenuSerial = serial;
    this.originalFileMenuRows = [];
    this.originalFileMenuAction = '';
    const target: string = '{"path":' + JSON.stringify(path) + ',"root":' + JSON.stringify(root) +
      ',"isDir":' + JSON.stringify(isDir) + '}';
    data.actions.call('pluginManager/listPlugins').then((result: RpcResult): void => {
      if (this.originalFileMenuOwner !== owner || this.originalFileMenuSerial !== serial) { return; }
      if (this.data !== data || this.hostUrl !== origin || this.pluginShellTarget.length !== 0 ||
        !this.pluginShellAvailable(session) || !result.ok || !desktopHostItems(result).some((row: Object): boolean =>
          getString(row, 'moduleName') === 'dsh-better-sidebar' && getBoolean(row, 'enabled') === true)) {
        this.clearOriginalFileMenu();
        return;
      }
      this.openPluginShellTarget(target, 'file-actions', session, false, path, DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS);
    }).catch((): void => {
      if (this.originalFileMenuOwner === owner && this.originalFileMenuSerial === serial) { this.clearOriginalFileMenu(); }
    });
  }

  private finishOriginalFileMenu(owner: string, serial: number, actionId: string): void {
    if (this.originalFileMenuOwner !== owner || this.originalFileMenuSerial !== serial) { return; }
    if (this.pluginShellTargetKind !== 'file-actions') { this.clearOriginalFileMenu(); return; }
    if (actionId.length === 0) { this.closePluginShellOverlay(); return; }
    if (this.originalFileMenuAction.length === 0) { this.originalFileMenuAction = actionId; }
  }

  private clearOriginalFileMenu(): void {
    if (this.originalFileMenuOwner.length === 0) { return; }
    this.originalFileMenuOwner = '';
    this.originalFileMenuSerial = -1;
    this.originalFileMenuRows = [];
    this.originalFileMenuAction = '';
  }

  /**
   * 全局菜单入口的可用性：当前主区会话必须**就是这个真实会话**（不是种子页 / 已归档），
   * 且宿主在线（`ready` + 可加载的启动地址）。与 `pluginLaunchUrl` 的口径一致。
   */
  private pluginShellAvailable(id: string): boolean {
    return id.length > 0 && id === this.sessionId && id === this.workbenchSessionId() &&
      this.panel === 'session' && !this.settingsOpen && this.pageVisible && this.ready &&
      !this.archivedIds.has(id) && desktopNativePluginTarget(this.hostUrl).length > 0;
  }

  /** 侧栏行菜单可打开原版菜单：不要求该会话 / 工作区是当前选中项。 */
  private pluginShellLaunchable(): boolean {
    return this.panel === 'session' && !this.settingsOpen && this.pageVisible && this.ready &&
      desktopNativePluginTarget(this.hostUrl).length > 0;
  }

  /** 行仍真实存在（排除空行、已归档、分组头 / 幽灵子代理）。 */
  private pluginShellRowLive(workspace: boolean, id: string): boolean {
    if (id.length === 0) {
      return false;
    }
    if (workspace) {
      return this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === id && row.path.length > 0);
    }
    const session = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);
    return session !== undefined && !session.blank && !this.archivedIds.has(id) &&
      desktopSubagentFromSummary(session) === undefined;
  }

  /** 四个用户消息子槽模式：只有它们按真实气泡矩形定位，其它浮层保持整窗。 */
  private userSlotOverlayKind(kind: string): boolean {
    return kind === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      kind === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      kind === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      kind === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE;
  }

  private pluginShellOverlayWidth(kind: string): Length {
    const rect: DesktopUserSlotRect | undefined =
      this.userSlotOverlayKind(kind) ? this.pluginShellUserRect : undefined;
    return rect !== undefined ? rect.width : '100%';
  }

  private pluginShellOverlayHeight(kind: string): Length {
    const rect: DesktopUserSlotRect | undefined =
      this.userSlotOverlayKind(kind) ? this.pluginShellUserRect : undefined;
    return rect !== undefined ? rect.height : '100%';
  }

  private pluginShellOverlayPosition(kind: string): Position {
    const rect: DesktopUserSlotRect | undefined =
      this.userSlotOverlayKind(kind) ? this.pluginShellUserRect : undefined;
    return { x: rect !== undefined ? rect.x : 0, y: rect !== undefined ? rect.y : 0 };
  }

  /**
   * 与 ConversationPane 共用同一套节点 key：图片族读图片网格，文本族读气泡；
   * content 对应同一条消息的整个内容栈，排除下方操作条。
   */
  private userSlotNodeIds(messageId: string, mode: string): string[] {
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) {
      return [desktopUserSlotImagesNodeId(messageId)];
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) {
      return ['desktopUserSlotContent-' + messageId];
    }
    return [desktopUserSlotBubbleNodeId(messageId)];
  }

  private sameUserSlotRect(left: DesktopUserSlotRect | undefined,
    right: DesktopUserSlotRect | undefined): boolean {
    if (left === undefined || right === undefined) { return left === right; }
    return left.x === right.x && left.y === right.y &&
      left.width === right.width && left.height === right.height;
  }

  /**
   * 读用户气泡在**工作台根 Stack**里的矩形（vp）。`getRectangleById` 给窗口像素，
   * 先减去工作台原点再 px2vp；与正文视口求交，完全滚出即返回 undefined 交给上层回收。
   */
  private readUserSlotRect(messageId: string, mode: string): DesktopUserSlotRect | undefined {
    if (messageId.length === 0 || !this.userSlotOverlayKind(mode)) { return undefined; }
    const origin: Area | undefined = this.workbenchBounds;
    if (origin === undefined) { return undefined; }
    const ui = this.getUIContext();
    const candidateIds: string[] = this.userSlotNodeIds(messageId, mode);
    // Area.globalPosition 是 vp，ComponentInfo.windowOffset 是 px：先把原点换算成 px 再相减。
    const originX: number = ui.vp2px(Number(origin.globalPosition.x));
    const originY: number = ui.vp2px(Number(origin.globalPosition.y));
    for (let i: number = 0; i < candidateIds.length; i++) {
      try {
        const bounds = ui.getComponentUtils().getRectangleById(candidateIds[i]);
        if (!(bounds.size.width > 0) || !(bounds.size.height > 0)) { continue; }
        let top: number = ui.px2vp(bounds.windowOffset.y - originY);
        let left: number = ui.px2vp(bounds.windowOffset.x - originX);
        let height: number = ui.px2vp(bounds.size.height);
        let width: number = ui.px2vp(bounds.size.width);
        // Web 只占用布局已实际让出的空间。插件较小时贴右居中，绝不越过相邻行。
        const slot = this.pluginShellUserProjection;
        if (slot !== undefined && slot.mode === mode && slot.anchorId === messageId && slot.session === this.sessionId) {
          const fitWidth: number = Math.min(width, slot.width);
          const fitHeight: number = Math.min(height, slot.height);
          left += width - fitWidth;
          top += (height - fitHeight) / 2;
          width = fitWidth;
          height = fitHeight;
        }
        const view: Area | undefined = this.sessionContentBounds;
        if (view !== undefined) {
          const viewTop: number = Number(view.globalPosition.y) - Number(origin.globalPosition.y);
          const viewBottom: number = viewTop + Number(view.height);
          if (top + height <= viewTop || top >= viewBottom) { continue; }
          // 部分露出时裁到正文视口内：卡片只覆盖看得见的那部分气泡。
          const clippedTop: number = Math.max(top, viewTop);
          const clippedBottom: number = Math.min(top + height, viewBottom);
          top = clippedTop;
          height = clippedBottom - clippedTop;
          if (!(height > 0)) { continue; }
        }
        if (!(width > 0) || !(height > 0)) { continue; }
        return { x: left, y: top, width: width, height: height };
      } catch (_) {
        continue;
      }
    }
    return undefined;
  }

  private acceptUserSlotSize(serial: number, session: string, mode: string, messageId: string,
    width: number, height: number): void {
    if (!this.userSlotOverlayKind(mode) || this.pluginShellSerial !== serial || !this.pluginShellTarget ||
      this.pluginShellTargetKind !== mode || this.pluginShellMode !== mode || this.pluginShellUserAnchorId.length === 0 ||
      session.length === 0 || session !== this.sessionId || session !== this.pluginShellSession ||
      messageId.length === 0 || messageId !== this.pluginShellTargetId) { return; }
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      this.pluginShellUserProjection = undefined;
      return;
    }
    const projection: DesktopUserSlotProjection = {
      session: session, mode: mode, anchorId: this.pluginShellUserAnchorId,
      width: Math.min(900, Math.ceil(width)), height: Math.min(720, Math.ceil(height))
    };
    const previous = this.pluginShellUserProjection;
    if (previous?.width === projection.width && previous.height === projection.height &&
      previous.anchorId === projection.anchorId && previous.mode === mode && previous.session === session) { return; }
    this.pluginShellUserProjection = projection;
    this.refreshUserSlotAnchor();
  }

  /** 气泡以外的按下事件只关闭本次投影，不拦截原生目标。 */
  private dismissOutsideUserSlot(windowX: number, windowY: number): void {
    const rect = this.pluginShellUserRect;
    const origin = this.workbenchBounds;
    if (rect === undefined || origin === undefined || !this.userSlotOverlayKind(this.pluginShellTargetKind)) { return; }
    const x = windowX - Number(origin.globalPosition.x);
    const y = windowY - Number(origin.globalPosition.y);
    if (x < rect.x || x >= rect.x + rect.width || y < rect.y || y >= rect.y + rect.height) {
      this.closePluginShellOverlay();
    }
  }

  /** 滚动 / 布局变化后重读锚点：节点没了或滚出视口就关闭整棵浮层（ArkWeb 随之销毁）。 */
  private refreshUserSlotAnchor(): void {
    if (!this.userSlotOverlayKind(this.pluginShellTargetKind) ||
      this.pluginShellTarget.length === 0 || this.pluginShellUserAnchorId.length === 0) { return; }
    const rect: DesktopUserSlotRect | undefined =
      this.readUserSlotRect(this.pluginShellUserAnchorId, this.pluginShellMode);
    if (rect === undefined) {
      this.closePluginShellOverlay();
      return;
    }
    if (!this.sameUserSlotRect(this.pluginShellUserRect, rect)) { this.pluginShellUserRect = rect; }
  }

  /** 仅路由到当前原版用户前置链。是否关闭由本次 Web 文档的焦点与子层决定。 */
  private requestUserBeforeDismiss(): boolean {
    if (this.pluginShellTargetKind !== 'user-before' || !this.pluginShellVisible() ||
      !this.pageActive || !this.pageVisible || this.settingsOpen || this.accountOnboarding.visible) { return false; }
    this.userBeforeDismissRequest++;
    return true;
  }

  /** 只有目标、来源与行都仍是点击时那一份，浮层才继续存在。 */
  private pluginShellVisible(): boolean {
    if (this.pluginShellTarget.length === 0 || this.pluginShellSourceOwner !== this.data ||
      this.pluginShellSourceHost !== this.hostUrl || !this.pluginShellLaunchable()) {
      return false;
    }
    if (this.pluginShellTargetKind === 'header' || this.pluginShellTargetKind === 'commands') {
      return this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'assistant-actions') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'assistant-render') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'user-before') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    // 用户节点子槽：与 user-before 同一份精确会话闸门，kind 就是各自的 mode。
    if (this.userSlotOverlayKind(this.pluginShellTargetKind)) {
      // 没有真实气泡矩形（未定位 / 已滚出 / 节点被回收）就不挂载：绝不退回整窗居中卡。
      return this.pluginShellMode === this.pluginShellTargetKind &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId &&
        this.pluginShellUserAnchorId.length > 0 && this.pluginShellUserRect !== undefined;
    }
    if (this.pluginShellTargetKind === 'file-actions') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'action-card') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'hero-options') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS &&
        this.pluginShellSession === this.sessionId && this.workbenchHeroOptionsAvailable();
    }
    if (this.pluginShellTargetKind === 'sidebar-more') {
      return this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'right-guide-more') {
      return this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE &&
        this.pluginShellSession.length > 0 && this.pluginShellSession === this.sessionId;
    }
    if (this.pluginShellTargetKind === 'session' || this.pluginShellTargetKind === 'workspace' ||
      this.pluginShellTargetKind === 'sidebar-session-details') {
      return this.pluginShellRowLive(this.pluginShellTargetWorkspace, this.pluginShellTargetId);
    }
    return false;
  }

  /** 侧栏行被移除 / 归档后，浮层不留着等它回来。 */
  private onPluginShellRowsChanged(): void {
    if (this.pluginShellTarget.length === 0) {
      return;
    }
    if (this.pluginShellSourceOwner !== this.data || this.pluginShellSourceHost !== this.hostUrl) {
      this.closePluginShellOverlay();
      return;
    }
    if ((this.pluginShellTargetKind === 'session' || this.pluginShellTargetKind === 'workspace' ||
      this.pluginShellTargetKind === 'sidebar-session-details') &&
      !this.pluginShellRowLive(this.pluginShellTargetWorkspace, this.pluginShellTargetId)) {
      if (this.sidebarRowContext?.serial === this.sidebarInlineMenuSerial) { this.closeSidebarRowContext(); }
      this.closePluginShellOverlay();
    }
  }

  private pluginShellHeaderTarget(id: string): string {
    return '{"kind":"sessionHeader","value":{"sessionId":' + JSON.stringify(id) + '}}';
  }

  /** 点击那一刻从真实行取标题与已登记路径，生成目标后不再读取行状态。 */
  private sidebarRowPluginTarget(workspace: boolean, id: string): string {
    if (workspace) {
      const group = this.groups.find((row: DesktopWorkspaceGroup): boolean => row.id === id);
      if (group === undefined || group.id.length === 0 || group.path.length === 0) {
        return '';
      }
      return '{"kind":"workspace","value":{"workspaceId":' + JSON.stringify(group.id) +
        ',"path":' + JSON.stringify(group.path) + ',"displayTitle":' +
        JSON.stringify(this.accessibilityLabel(group.title)) + '}}';
    }
    const session = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);
    if (session === undefined || session.blank || this.archivedIds.has(id) ||
      desktopSubagentFromSummary(session) !== undefined) {
      return '';
    }
    return '{"kind":"session","value":{"sessionId":' + JSON.stringify(session.id) +
      ',"displayTitle":' + JSON.stringify(this.accessibilityLabel(this.sessionLabel(session))) + '}}';
  }

  private openPluginShellTarget(target: string, kind: string, session: string,
    workspace: boolean, id: string, mode: string = DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU): void {
    if (target.length === 0) {
      return;
    }
    if (mode !== DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) { this.pluginCommandInlineAction = ''; }
    // 每次换浮层先从"无锚点"起步：用户子槽模式由 openOriginalUserSlot 随后补上真实矩形。
    this.pluginShellUserAnchorId = '';
    this.pluginShellUserRect = undefined;
    this.pluginShellUserProjection = undefined;
    this.pluginShellSourceOwner = this.data;
    this.pluginShellSourceHost = this.hostUrl;
    this.pluginShellTargetKind = kind;
    this.pluginShellTargetId = id;
    this.pluginShellTargetWorkspace = workspace;
    this.pluginShellSession = session;
    this.pluginShellMode = mode;
    this.pluginShellTarget = target;
    this.pluginShellSerial++;
  }

  private openPluginShellOverlay(id: string): void {
    if (!this.pluginShellAvailable(id)) { return; }
    const target: string = this.pluginShellHeaderTarget(id);
    if (target.length === 0) { return; }
    this.openPluginShellTarget(target, 'header', id, false, '');
  }

  /**
   * 斜杠面板里的「原版插件命令」：点击那一刻锁定真实会话、输入区引导位与 pane 的原生写回回调，
   * 只挂一份按需宿主；已有浮层时不抢占，会话 / 宿主 / 面板变化沿用既有销毁路径。
   * 浮层只负责把原版草稿交回 `pluginCommandDraftApply`，同一份草稿的时效判定由 pane 侧回调负责。
   */
  private openPluginCommandMenu(session: string, leading: boolean,
    apply: (kind: string, text: string, keepOpen: boolean) => boolean,
    restoreFocus: () => void, action: string = ''): void {
    if (!this.pluginShellAvailable(session) || this.pluginShellTarget.length !== 0) { return; }
    const target: string = this.pluginShellHeaderTarget(session);
    if (target.length === 0) { return; }
    this.pluginCommandLeading = leading;
    this.pluginCommandDraftApply = apply;
    this.pluginCommandRestoreFocus = restoreFocus;
    this.pluginCommandInlineAction = action.trim();
    this.openPluginShellTarget(target, 'commands', session, false, '',
      DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU);
  }

  /** 侧栏 More 里的原版入口：不要求选中项，只要求当前会话可挂原版宿主。 */
  private openOriginalSidebarMore(): void {
    if (this.data === undefined || !this.pluginShellLaunchable()) {
      return;
    }
    this.sidebarPanelMenuOpen = false;
    this.openPluginShellTarget('{}', 'sidebar-more', this.sessionId, false, '',
      DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE);
  }

  /**
   * 原版侧栏 More 里选中的动作：会话 / 宿主 / 模式 / kind 必须仍是打开浮层时那一份，
   * 字段格式再复核一遍；先销毁宿主再走既有原生入口，避免两份界面同帧抢焦点。
   */
  private consumeOriginalSidebarAction(action: string, prompt: string, session: string): void {
    const sidebarMore: boolean = this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE &&
      this.pluginShellTargetKind === 'sidebar-more';
    const rightGuideMore: boolean = this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE &&
      this.pluginShellTargetKind === 'right-guide-more';
    if ((!sidebarMore && !rightGuideMore) || this.pluginShellSession !== session ||
      session !== this.sessionId || (rightGuideMore && session.length === 0) ||
      !this.pluginShellVisible() || !this.ready || !this.pageActive) {
      return;
    }
    const text: string = prompt.trim();
    if (action === 'browse-plugins') {
      if (prompt.length !== 0) { return; }
      this.closePluginShellOverlay();
      this.openPlugins();
      return;
    }
    if (action === 'create-plugin') {
      if (text.length === 0 || prompt.length > 4096) { return; }
      this.closePluginShellOverlay();
      this.newSession(undefined, prompt, 'cordis');
    }
  }

  private sidebarInlineMenuRowsFor(serial: number, branch: string = this.sidebarInlineMenuBranch): DesktopNativePluginMenuItem[] {
    if (this.sidebarInlineMenuSerial !== serial || this.sidebarInlineLegacySerial === serial ||
      this.sidebarRowContext?.serial !== serial) { return []; }
    return this.sidebarInlineMenuRows.filter((item: DesktopNativePluginMenuItem): boolean =>
      item.parentId === branch);
  }

  private sidebarInlineMenuIcon(key: string): Resource | undefined {
    switch (key) {
      case 'workspace.copy':
      case 'session-log-download.copy': return $r('app.media.dsh_session_copy');
      case 'session-log-download.download': return $r('app.media.dsh_session_download');
      case 'session-log-download.feedback': return $r('app.media.dsh_feedback_paper_plane_outline');
      default: return undefined;
    }
  }

  private sidebarPluginSideOpen(): boolean {
    return this.sidebarPluginMenuCards.some((card: DesktopSidebarPluginMenuCard): boolean => !card.inline);
  }

  private sidebarPluginCardId(branch: string): string {
    return branch.length === 0 ? 'desktopSidebarPluginRootMenu' : 'desktopSidebarPluginCard-' + branch;
  }

  private sidebarPluginMenuRect(id: string): DesktopSubmenuRect | undefined {
    try {
      const ui = this.getUIContext();
      const box = ui.getComponentUtils().getRectangleById(id);
      if (box.size.width <= 0 || box.size.height <= 0) { return undefined; }
      return { x: ui.px2vp(box.windowOffset.x) - Number(this.workbenchBounds?.globalPosition.x ?? 0),
        y: ui.px2vp(box.windowOffset.y) - Number(this.workbenchBounds?.globalPosition.y ?? 0),
        width: ui.px2vp(box.size.width), height: ui.px2vp(box.size.height) };
    } catch (_) { return undefined; }
  }

  private sidebarPluginMenuFrame(): DesktopSubmenuRect {
    const root: DesktopSubmenuRect = this.sidebarPluginMenuRoot ?? { x: 0, y: 0, width: 240, height: 1 };
    let left: number = root.x;
    let top: number = root.y;
    let right: number = root.x + root.width;
    let bottom: number = root.y + root.height;
    for (const card of this.sidebarPluginMenuCards) {
      left = Math.min(left, card.rect.x);
      top = Math.min(top, card.rect.y);
      right = Math.max(right, card.rect.x + card.rect.width);
      bottom = Math.max(bottom, card.rect.y + card.rect.height);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  private showSidebarPluginChildren(serial: number, item: DesktopNativePluginMenuItem, focusChild: boolean): void {
    const parentIndex = this.sidebarPluginMenuCards.findIndex((card: DesktopSidebarPluginMenuCard): boolean =>
      card.branch === item.parentId);
    if (item.parentId.length > 0 && parentIndex < 0 && item.parentId !== this.sidebarInlineMenuBranch) { return; }
    const alreadyOpen = this.sidebarPluginMenuCards[parentIndex + 1]?.branch === item.id;
    if (alreadyOpen && !focusChild) { return; }
    const rootProbe = this.sidebarPluginMenuRect(this.sidebarPluginCardId(''));
    if (this.sidebarPluginMenuCards.length === 0 || rootProbe !== undefined && !this.sidebarPluginSideOpen() &&
      this.sidebarInlineMenuBranch.length === 0) { this.sidebarPluginMenuRoot = rootProbe; }
    const parent = this.sidebarPluginMenuRect(this.sidebarPluginCardId(item.parentId)) ??
      this.sidebarPluginMenuCards[parentIndex]?.rect ?? this.sidebarPluginMenuRoot;
    const trigger = this.sidebarPluginMenuRect('desktopSidebarInlineMenu-' + serial + '-' + item.id);
    const children = this.sidebarInlineMenuRowsFor(serial, item.id);
    const ui = this.getUIContext();
    let width: number = 163;
    let rowHeight: number = 8;
    for (const row of children) {
      const label = this.sidebarPluginMenuLabel(row);
      try {
        width = Math.max(width, 56 + ui.px2vp(ui.getMeasureUtils().measureText({ textContent: label,
          fontSize: Fs.COMPACT })));
      } catch (_) {}
      rowHeight += 34 + (row.separatorBefore ? 7 : 0);
    }
    width = Math.min(width, 360, Math.max(1, this.workbenchWidth - 24));
    const height: number = Math.min(rowHeight, Math.max(1, this.workbenchHeight - 24));
    const offset: number = parent !== undefined && trigger !== undefined ? Math.max(0, trigger.y - parent.y) : 0;
    const placement = parent === undefined ? undefined :
      placeDesktopSubmenu(parent, this.workbenchWidth, this.workbenchHeight, width, height, offset);
    const ancestors = this.sidebarPluginMenuCards.slice(0, parentIndex + 1);
    // A grandchild cannot cover an earlier card when the available side flips.
    const overlapsAncestor = placement !== undefined && !placement.inline && [this.sidebarPluginMenuRoot,
      ...ancestors.slice(0, -1).map((card: DesktopSidebarPluginMenuCard): DesktopSubmenuRect => card.rect)]
      .some((rect: DesktopSubmenuRect | undefined): boolean =>
        rect !== undefined && rect !== parent && placement.x < rect.x + rect.width && placement.x + width > rect.x &&
        placement.y < rect.y + rect.height && placement.y + height > rect.y);
    const inline = placement === undefined || placement.inline || overlapsAncestor;
    const rect: DesktopSubmenuRect = inline ? { x: parent?.x ?? 0, y: parent?.y ?? 0,
      width: parent?.width ?? width, height: Math.min(height + 41, Math.max(1, this.workbenchHeight - 24)) } :
      { x: placement?.x ?? 0, y: placement?.y ?? 0, width: width, height: height };
    this.sidebarPluginMenuCards = [...ancestors, { branch: item.id, inline: inline, rect: rect }];
    this.sidebarInlineMenuBranch = item.id;
    if (focusChild || inline) { this.focusSidebarInlineBranch(serial, item.id); }
  }

  private sidebarPluginMenuLabel(row: DesktopNativePluginMenuItem): string {
    return row.label + (row.detail.length > 0 ? ' · ' + row.detail : '') +
      (row.shortcutLabel.length > 0 ? '    ' + row.shortcutLabel : '');
  }

  private chooseSidebarInlineMenuItem(serial: number, item: DesktopNativePluginMenuItem, focusChild: boolean = true): void {
    const context = this.sidebarRowContext;
    if (context === undefined || context.serial !== serial || context.owner !== this.data ||
      this.sidebarInlineMenuSerial !== serial || this.sidebarInlineLegacySerial === serial ||
      !this.sidebarRowAvailable(context.workspace, context.id) || item.disabled) { return; }
    this.cancelSidebarInlineHover();
    if (item.hasChildren) {
      this.showSidebarPluginChildren(serial, item, focusChild);
      return;
    }
    // Keep the inline host alive while the selected plugin action presents its Toast/Modal.
    this.sidebarInlineSelectedSerial = serial;
    this.sidebarInlineMenuAction = item.id;
    this.closeSidebarRowContext();
  }

  private cancelSidebarInlineHover(): void {
    if (this.sidebarInlineHoverTimer >= 0) { clearTimeout(this.sidebarInlineHoverTimer); }
    this.sidebarInlineHoverTimer = -1;
    this.sidebarInlineHoverId = '';
  }

  private sidebarInlineMenuHover(serial: number, item: DesktopNativePluginMenuItem, hovered: boolean): void {
    if (!hovered) {
      if (this.sidebarInlineHoverId === item.id) { this.cancelSidebarInlineHover(); }
      return;
    }
    if (!item.hasChildren || item.disabled || this.sidebarMenuKeyboard || this.keyboardModality ||
      this.sidebarInlineHoverId === item.id) { return; }
    this.cancelSidebarInlineHover();
    const branch: string = this.sidebarInlineMenuBranch;
    this.sidebarInlineHoverId = item.id;
    this.sidebarInlineHoverTimer = setTimeout((): void => {
      this.cancelSidebarInlineHover();
      if (this.sidebarMenuKeyboard || this.keyboardModality || this.sidebarInlineMenuBranch !== branch) { return; }
      const live = this.sidebarInlineMenuRowsFor(serial, item.parentId).find((row: DesktopNativePluginMenuItem): boolean =>
        row.id === item.id && row.hasChildren && !row.disabled);
      if (live !== undefined) { this.chooseSidebarInlineMenuItem(serial, live, false); }
    }, 160);
  }

  private backSidebarInlineMenu(serial: number): void {
    const branch: string = this.sidebarInlineMenuBranch;
    if (branch.length === 0 || this.sidebarRowContext?.serial !== serial ||
      this.sidebarInlineMenuSerial !== serial) { return; }
    this.cancelSidebarInlineHover();
    const parent = this.sidebarInlineMenuRows.find((item: DesktopNativePluginMenuItem): boolean => item.id === branch);
    this.sidebarPluginMenuCards = this.sidebarPluginMenuCards.slice(0, -1);
    this.sidebarInlineMenuBranch = parent?.parentId ?? '';
    this.focusSidebarInlineBranch(serial, this.sidebarInlineMenuBranch, branch);
  }

  private focusSidebarInlineBranch(serial: number, branch: string, preferredId: string = ''): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.sidebarRowContext?.serial !== serial || this.sidebarInlineMenuSerial !== serial ||
        this.sidebarInlineMenuBranch !== branch) { return; }
      const rows = this.sidebarInlineMenuRowsFor(serial);
      const preferred = rows.find((item: DesktopNativePluginMenuItem): boolean =>
        item.id === preferredId && !item.disabled);
      const target = preferred ?? rows.find((item: DesktopNativePluginMenuItem): boolean => !item.disabled);
      if (target !== undefined) {
        this.requestSidebarRowFocus('desktopSidebarInlineMenu-' + serial + '-' + target.id);
      }
    }));
  }

  private sidebarInlineMenuKey(event: KeyEvent, serial: number, item: DesktopNativePluginMenuItem): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      this.sidebarRowContext?.serial !== serial || this.sidebarInlineMenuSerial !== serial) { return false; }
    if ((event.keyCode === KeyCode.KEYCODE_ESCAPE || event.keyCode === KeyCode.KEYCODE_DPAD_LEFT) &&
      this.sidebarInlineMenuBranch.length > 0) {
      this.sidebarMenuKeyboard = true;
      this.backSidebarInlineMenu(serial);
      event.stopPropagation();
      return true;
    }
    if ((event.keyCode === KeyCode.KEYCODE_DPAD_RIGHT || event.keyCode === KeyCode.KEYCODE_ENTER) &&
      item.hasChildren && !item.disabled) {
      this.sidebarMenuKeyboard = true;
      this.chooseSidebarInlineMenuItem(serial, item);
      event.stopPropagation();
      return true;
    }
    return false;
  }

  /** 侧栏会话 / 工作区行菜单里的「原版插件操作」；不改变原生选中项。 */
  private sidebarRowPluginItem(workspace: boolean, id: string): DesktopSidebarMenuItem | undefined {
    const context = this.sidebarRowContext;
    if (context === undefined || this.sidebarInlineLegacySerial !== context.serial ||
      !this.pluginShellLaunchable() || !this.pluginShellRowLive(workspace, id)) {
      return undefined;
    }
    const item: DesktopSidebarMenuItem = {
      value: $r('app.string.desktop_native_plugin_shell_menu'),
      icon: $r('app.media.dsh_plugin_pinwheel_outline'),
      separatorBefore: true,
      action: (): void => {
        this.openSidebarRowLegacyMenu(workspace, id, context.serial, context.owner);
      }
    };
    return item;
  }

  /** 原生菜单的兜底控件：同一目标、同一宿主地址重挂成 `shell-overlay`（原版 React 菜单）。 */
  private showOriginalPluginMenu(): void {
    if (this.pluginShellTarget.length === 0) { return; }
    this.pluginShellMode = DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY;
  }

  private showOriginalSidebarRowPluginMenu(serial: number, owner: DesktopWorkspaceData | undefined,
    host: string, shellSerial: number): void {
    const context = this.sidebarRowContext;
    if (context === undefined || context.serial !== serial || context.owner !== owner || this.data !== owner ||
      this.hostUrl !== host || this.pluginShellSerial !== shellSerial || this.sidebarInlineMenuSerial !== serial ||
      (this.pluginShellTargetKind !== 'session' && this.pluginShellTargetKind !== 'workspace') ||
      this.pluginShellTargetId !== context.id || this.pluginShellTargetWorkspace !== context.workspace) { return; }
    this.sidebarInlineLegacySerial = serial;
    this.sidebarInlineMenuRows = [];
  }

  private openSidebarRowLegacyMenu(workspace: boolean, id: string, serial: number,
    owner: DesktopWorkspaceData | undefined): void {
    const context = this.sidebarRowContext;
    if (context === undefined || context.serial !== serial || context.id !== id || context.workspace !== workspace ||
      context.owner !== owner || this.data !== owner || this.sidebarInlineLegacySerial !== serial ||
      this.pluginShellSerial <= 0 || this.pluginShellTargetId !== id ||
      this.pluginShellTargetWorkspace !== workspace || !this.pluginShellVisible()) { return; }
    this.sidebarInlineSelectedSerial = serial;
    this.closeSidebarRowContext();
    this.sidebarInlineLegacySerial = -1;
    this.pluginShellMode = DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY;
  }

  private closePluginShellOverlayOwned(shellSerial: number, target: string, kind: string,
    owner: DesktopWorkspaceData | undefined, host: string): void {
    if (this.pluginShellSerial !== shellSerial || this.pluginShellTarget !== target ||
      this.pluginShellTargetKind !== kind || this.pluginShellSourceOwner !== owner ||
      this.pluginShellSourceHost !== host) { return; }
    if (kind === 'user-before' && !this.pluginShellVisible()) { return; }
    const selectedSerial: number = this.sidebarInlineSelectedSerial;
    const selectedSidebarLeaf: boolean = owner !== undefined && owner === this.data &&
      (kind === 'session' || kind === 'workspace') &&
      this.sidebarInlineMenuSerial >= 0 && selectedSerial === this.sidebarInlineMenuSerial &&
      this.sidebarInlineMenuAction.length > 0 && this.pluginShellTargetKind === kind &&
      this.pluginShellTargetWorkspace === (kind === 'workspace') && this.pluginShellTargetId.length > 0;
    this.closePluginShellOverlay();
    if (selectedSidebarLeaf) {
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (owner === undefined || this.data !== owner || this.hostUrl !== host ||
          this.pluginShellSerial !== shellSerial || this.pluginShellTarget.length !== 0) { return; }
        owner.refreshSessions();
      }));
    }
  }

  /** 仅当前仍是同一次浮层打开的宿主回调才放行，旧 ArkWeb 的迟到回调不得投到新浮层。 */
  private pluginShellCallbackCurrent(serial: number, target: string, kind: string,
    owner: DesktopWorkspaceData | undefined, host: string): boolean {
    return this.pluginShellSerial === serial && this.pluginShellTarget === target &&
      this.pluginShellTargetKind === kind && this.pluginShellSourceOwner === owner &&
      this.pluginShellSourceHost === host && owner !== undefined && owner === this.data &&
      host.length > 0 && host === this.hostUrl && this.pluginShellVisible();
  }

  /**
   * command-menu 浮层里的原版 `/file`：会话 / 宿主在打开浮层时已锁定，这里再按当前真实状态
   * 复核一次；先销毁临时 Web 宿主，下一帧再走既有原生附件管线（用户仍可自行选择 / 取消）。
   */
  private pickOriginalAttachmentFromCommandMenu(session: string): void {
    if (session.length === 0 || this.pluginShellMode !== DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ||
      this.pluginShellTargetKind !== 'commands' || this.pluginShellSession !== session ||
      session !== this.sessionId || !this.pluginShellVisible()) {
      return;
    }
    const owner = this.pluginShellSourceOwner;
    if (owner === undefined || owner !== this.data || !this.ready || !this.pageVisible ||
      this.panel !== 'session' || this.settingsOpen) {
      return;
    }
    const serial: number = this.pluginShellSerial;
    const selection: number = this.nativeSelectionVersion;
    const host: string = this.pluginShellSourceHost;
    this.closePluginShellOverlay();
    // 浮层宿主销毁与系统选择器不能同帧抢焦点；时钟与归属在关闭前锁定，执行前再校验。
    setTimeout((): void => {
      if (this.pluginShellSerial !== serial || this.nativeSelectionVersion !== selection ||
        this.pluginShellTarget.length !== 0 || this.hostUrl !== host ||
        !this.pageActive || !this.pageVisible || this.data !== owner || this.sessionId !== session ||
        this.panel !== 'session' || this.settingsOpen || !this.ready || this.archivedIds.has(session) ||
        this.subagentAddresses.has(session)) {
        return;
      }
      this.attachDocument();
    }, 0);
  }

  /**
   * command-menu 浮层里的原版草稿写回：打开浮层时已锁定会话、来源宿主与 pane 的原生回调，
   * 这里按当前真实状态复核一次（模式 / kind / 会话 / 来源 / 浮层必须仍是那一份）；
   * 先销毁临时 Web 宿主，下一帧再调用原生回调。同一份草稿的判定由 pane 侧回调负责。
   */
  private consumeOriginalCommandDraft(session: string, kind: string, text: string,
    keepOpen: boolean): void {
    if (session.length === 0 || this.pluginShellMode !== DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ||
      this.pluginShellTargetKind !== 'commands' || this.pluginShellSession !== session ||
      session !== this.sessionId || !this.pluginShellVisible()) {
      return;
    }
    const owner = this.pluginShellSourceOwner;
    const host: string = this.pluginShellSourceHost;
    const apply = this.pluginCommandDraftApply;
    if (owner === undefined || owner !== this.data || host.length === 0 || host !== this.hostUrl ||
      apply === undefined || !this.ready || !this.pageVisible ||
      this.panel !== 'session' || this.settingsOpen) {
      return;
    }
    const serial: number = this.pluginShellSerial;
    const selection: number = this.nativeSelectionVersion;
    this.closePluginShellOverlay();
    // 浮层宿主销毁与原生输入替换不能同帧抢焦点；归属与时钟在关闭前锁定，执行前再校验。
    setTimeout((): void => {
      if (this.pluginShellSerial !== serial || this.nativeSelectionVersion !== selection ||
        this.pluginShellTarget.length !== 0 || !this.pageActive || !this.pageVisible ||
        this.data !== owner || this.hostUrl !== host || this.sessionId !== session ||
        this.panel !== 'session' || this.settingsOpen || !this.ready ||
        this.archivedIds.has(session) || this.subagentAddresses.has(session)) {
        return;
      }
      apply(kind, text, keepOpen);
    }, 0);
  }

  /**
   * command-menu 浮层里的键盘关闭（Esc / Shift+Tab）：仅当仍是同一次命令浮层且页面 / 会话 / 宿主未切换时，
   * 先按既有路径关闭宿主，下一帧再回焦到打开它的 pane composer；旧关闭请求或新浮层一律忽略。
   */
  private dismissOriginalCommandMenuByKeyboard(shellSerial: number, shellTarget: string, shellKind: string,
    shellOwner: DesktopWorkspaceData | undefined, shellHost: string): boolean {
    if (shellKind !== 'commands' || this.pluginShellMode !== DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ||
      this.pluginShellTargetKind !== 'commands' ||
      !this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) {
      return false;
    }
    const restore = this.pluginCommandRestoreFocus;
    const owner = this.pluginShellSourceOwner;
    const host: string = this.pluginShellSourceHost;
    const session: string = this.pluginShellSession;
    const serial: number = this.pluginShellSerial;
    const selection: number = this.nativeSelectionVersion;
    this.closePluginShellOverlayOwned(shellSerial, shellTarget, shellKind, shellOwner, shellHost);
    // 宿主销毁与回焦不能同帧抢焦点；归属与时钟在关闭前锁定，下一帧执行前再校验。
    if (restore !== undefined && this.pageActive) {
      const restoreFocus: () => void = restore;
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (this.pluginShellSerial !== serial || this.nativeSelectionVersion !== selection ||
          this.pluginShellTarget.length !== 0 || !this.pageActive || !this.pageVisible ||
          this.data !== owner || this.hostUrl !== host || this.sessionId !== session ||
          !this.pluginShellAvailable(session) || this.archivedIds.has(session) || this.subagentAddresses.has(session)) {
          return;
        }
        restoreFocus();
      }));
    }
    return true;
  }

  private closePluginShellOverlay(): void {
    this.clearOriginalFileMenu();
    this.pluginShellUserAnchorId = '';
    this.pluginShellUserRect = undefined;
    this.pluginShellUserProjection = undefined;
    if (this.pluginShellTarget.length === 0) { return; }
    if (this.pluginShellTargetKind === 'session' || this.pluginShellTargetKind === 'workspace') {
      this.sidebarInlineMenuRows = [];
      this.sidebarInlineMenuBranch = '';
      this.sidebarInlineMenuAction = '';
      this.sidebarInlineMenuSerial = -1;
      this.sidebarInlineSelectedSerial = -1;
    }
    this.pluginShellTarget = '';
    this.pluginShellTargetKind = '';
    this.pluginShellTargetId = '';
    this.pluginShellTargetWorkspace = false;
    this.pluginShellSourceOwner = undefined;
    this.pluginShellSourceHost = '';
    this.pluginShellSession = '';
    this.pluginShellMode = DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU;
    this.pluginCommandLeading = true;
    this.pluginCommandDraftApply = undefined;
    this.pluginCommandRestoreFocus = undefined;
    this.pluginCommandInlineAction = '';
    // R40-1：插件壳浮层关闭后补排空闲预热（资格含 !pluginShellVisible；不满足自动拒绝）。
    this.prewarmTimingLog('prewarm.opportunity', 'reason=plugin-shell-closed');
    this.scheduleSettingsOverlayPrewarm();
  }

  /** 会话切换 = 浮层宿主整棵销毁（页面里的"全局菜单"属于旧会话，不能接着画在新会话上）。 */
  private onPluginShellSessionChanged(): void {
    this.cancelLandingDirectory();
    if (this.sidebarRowContext?.serial === this.sidebarInlineMenuSerial) { this.closeSidebarRowContext(); }
    this.closePluginShellOverlay();
    if (this.panel === 'conversation-views') { this.panel = 'session'; }
    // 正文槽注册清单随会话走：切换即收回计数，避免上一会话的注册项把新会话入口点亮。
    this.chatBodySlotCount = 0;
    // 坞条内部按钮的焦点 / hover 属于旧会话页签，切换后不许在新会话页签上沿用。
    this.focusedDockTabButton = '';
    this.dockTabFocusContinuation++;
    this.hoveredDockTabRow = '';
    const hoveredDockButton: string = this.hoveredChromeButton;
    if (hoveredDockButton.startsWith('dockTab-') || hoveredDockButton.startsWith('dockClose-') ||
      hoveredDockButton.startsWith('dockMore-')) {
      this.hoveredChromeButton = '';
    }
    // 行内投影的高度与锚点同样属于旧会话：切会话立刻收回，不让旧高度落在新行上。
    this.suspendRowProjection();
  }

  /** 宿主失联（ready 掉线）同样销毁：浮层没有宿主就没有可画的内容。 */
  private onPluginShellHostReadyChanged(): void {
    if (!this.ready) {
      this.releaseShellInspector(false);
      // R38-1：宿主失联（ready 掉线）同样释放透明预热 / 停放 overlay（有宿主才预热）。
      this.releaseSettingsOverlay('host-change');
      if (this.sidebarRowContext?.serial === this.sidebarInlineMenuSerial) { this.closeSidebarRowContext(); }
      this.closePluginShellOverlay();
      // 宿主掉线后会话视图没有可加载的页面，同样退回原生会话面板。
      if (this.panel === 'conversation-views') { this.panel = 'session'; }
      // 预检属于上一份宿主：掉线即收起 Forge 入口，等新宿主自举面重新回报。
      this.forgeReviewRegistered = false;
      if (this.panel === 'forge-review') { this.panel = 'session'; }
      this.chatBodySlotCount = 0;
      this.suspendRowProjection();
    } else {
      // R38-1：宿主就绪（ready 翻真）后按门禁排队 opacity(0) 空闲预热（零第三方 / 未可见不排）。
      this.prewarmTimingLog('hostReady', 'confirmed=' + (this.compatibleClientPluginsConfirmed ? 1 : 0));
      this.scheduleSettingsOverlayPrewarm();
      // S3F 补发：首帧早于数据就绪时可见区回调不会在 ready 后重触发；这里按本轮缓存的
      // 侧栏可见状态重评一次，工作区可见帧打点不再被时序漏掉（startupMarks 按 id 幂等）。
      this.markSidebarVisible(this.sidebarSeenVisible);
    }
  }

  private workbenchSessionOpenInApp(): DesktopOpenInAppMenu | undefined {
    const target = this.workbenchSessionId();
    return target.length > 0 && !this.workbenchSeedOwns(target) ? this.sessionOpenInAppMenu(target) : undefined;
  }

  private workbenchSessionDirectory(): string {
    const target = this.workbenchSessionId();
    return target.length > 0 && !this.workbenchSeedOwns(target) ? this.selectedSessionDirectory : '';
  }

  private seedSidebarGroups(seed: DesktopWorkbenchSeed): DesktopWorkspaceGroup[] {
    if (this.seedGroupsCache === undefined || this.seedGroupsSource !== seed) {
      const built: DesktopWorkspaceGroup[] = [];
      for (const group of seed.groups) {
        const rows: SessionListItem[] = group.sessions.map((session: DesktopWorkspaceResumeSession): SessionListItem =>
          desktopWorkbenchSeedSessionRow(session));
        built.push({ id: group.id, path: '', title: group.title, sessions: rows });
      }
      this.seedGroupsCache = built;
      this.seedGroupsSource = seed;
    }
    return this.seedGroupsCache;
  }

  private seedSidebarSections(): DesktopSidebarSection[] {
    const seed = this.workbenchSeedModel();
    return seed === undefined ? [] :
      desktopSidebarSections(this.seedSidebarGroups(seed), this.sidebarGrouping, this.seedExpandedWorkspaces(seed), false);
  }

  private seedExpandedWorkspaces(seed: DesktopWorkbenchSeed): string[] {
    if (this.sidebarExpansionLoaded) { return this.expandedIds; }
    const selected = desktopWorkbenchSeedGroup(seed, this.seedSelection || seed.sessionId);
    const id = this.workspaceId || selected?.id || seed.groups[0]?.id || '';
    return id ? [id] : [];
  }

  private toggleSeedWorkspace(id: string): void {
    const seed = this.workbenchSeedModel();
    if (!id || seed === undefined) { return; }
    this.expandedIds = this.seedExpandedWorkspaces(seed);
    this.sidebarExpansionLoaded = true;
    this.toggleWorkspace(id);
  }

  private seedWorkspacePainted: boolean = false;
  private seedConversationPainted: boolean = false;

  /**
   * First-frame witnesses of the seed lane. They reuse the direct-read stage
   * names so the existing startup evidence checks keep one vocabulary.
   */
  private noteSeedWorkspaceFrame(): void {
    if (this.seedWorkspacePainted || this.workbenchSeedModel() === undefined) { return; }
    this.seedWorkspacePainted = true;
    this.noteOnboardingPreview();
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.workbenchSeedModel() !== undefined) { this.directWorkspaceEvidence('workspace-frame'); }
    }));
  }

  private noteSeedConversationFrame(): void {
    if (this.seedConversationPainted || !this.workbenchSeedShowing()) { return; }
    this.seedConversationPainted = true;
    this.noteOnboardingPreview();
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.workbenchSeedShowing()) { this.directWorkspaceEvidence('conversation-frame'); }
    }));
  }

  /** True while the pane body is still the cold read rather than the host body. */
  private workbenchSeedShowing(): boolean {
    const target = this.workbenchSessionId();
    return target.length > 0 && this.workbenchSeedOwns(target);
  }

  private canShowLocalWorkspaceResume(): boolean {
    const snapshot = this.localWorkspaceResume;
    return snapshot !== undefined && this.canShowLocalWorkspaceResumeSnapshot(snapshot);
  }

  private canShowLocalWorkspaceResumeSnapshot(snapshot: DesktopWorkspaceResumeSnapshot): boolean {
    if (this.ready || this.hostError || this.error || this.localResumeAccountRevoked ||
      this.localWorkspaceResumePage !== 'session' ||
      this.panel !== 'session' || this.settingsOpen || this.nativeHandoff || !this.startupLocalScope ||
      snapshot.scope !== this.startupLocalScope || snapshot.origin !== this.startupLocalOrigin) { return false; }
    return !this.hostUrl || (this.currentLocalResumeOrigin() === snapshot.origin &&
      this.localResumeAuthenticatedUrl === this.hostUrl && this.data?.hasAuthenticatedResumeSession() === true);
  }

  private workspaceResumeGroups(): DesktopWorkspaceResumeGroup[] {
    const locale = this.sessionMenuLanguage;
    const cached = this.resumeGroupsCache;
    if (cached !== undefined && cached.groups === this.groups && cached.workspace === this.workspaceId &&
      cached.session === this.sessionId && cached.archived === this.archivedIds && cached.locale === locale) {
      return cached.value;
    }
    const selected = this.groups.find((group: DesktopWorkspaceGroup): boolean => group.id === this.workspaceId);
    const groups: DesktopWorkspaceResumeGroup[] = [];
    const known = new Set<string>();
    const groupOrder: DesktopWorkspaceGroup[] = selected === undefined ? this.groups :
      [selected, ...this.groups.filter((group: DesktopWorkspaceGroup): boolean => group.id !== selected.id)];
    for (const group of groupOrder) {
      if (groups.length >= DESKTOP_RESUME_GROUP_LIMIT) { break; }
      const sessions: DesktopWorkspaceResumeSession[] = [];
      const active = group.sessions.find((session: SessionListItem): boolean => session.id === this.sessionId);
      const candidates: SessionListItem[] = active === undefined ? group.sessions :
        [active, ...group.sessions.filter((session: SessionListItem): boolean => session.id !== active.id)];
      for (const session of candidates) {
        if (known.size >= DESKTOP_RESUME_SESSION_LIMIT) { break; }
        if (session.blank || this.archivedIds.has(session.id) || known.has(session.id) ||
          desktopSubagentFromSummary(session) !== undefined) { continue; }
        const title = desktopWorkspaceResumeText(session.title ||
          this.accessibilityLabel($r('app.string.desktop_experiment_unnamed')), DESKTOP_RESUME_TITLE_CHARS);
        if (!title) { continue; }
        known.add(session.id);
        sessions.push({ id: session.id, title: title });
      }
      if (sessions.length === 0 && !group.id) { continue; }
      const shortPath = group.path.replace(DESKTOP_RESUME_TRAILING_SLASH, '')
        .split(DESKTOP_RESUME_PATH_SEPARATOR).pop() ?? '';
      const name = desktopWorkspaceResumeText(group.storedTitle || shortPath ||
        this.accessibilityLabel($r('app.string.desktop_experiment_ungrouped')), DESKTOP_RESUME_TITLE_CHARS);
      if (name) { groups.push({ id: group.id, title: name, sessions: sessions }); }
    }
    this.resumeGroupsCache = { groups: this.groups, workspace: this.workspaceId, session: this.sessionId,
      archived: this.archivedIds, locale: locale, value: groups };
    return groups;
  }

  private localWorkspaceResumeSnapshot(): DesktopWorkspaceResumeSnapshot | undefined {
    const origin = this.currentLocalResumeOrigin();
    const snapshot = this.chat;
    if (!origin || !this.pageActive || !this.ready || this.data?.linkAvailable() !== true ||
      (this.localResumeAccountRevoked) ||
      this.panel !== 'session' || this.settingsOpen) { return undefined; }
    const groups = this.workspaceResumeGroups();
    if (groups.length === 0) { return undefined; }
    const cached = this.resumeSnapshotCache;
    if (cached !== undefined && cached.valid && cached.origin === origin && cached.scope === this.startupLocalScope &&
      cached.workspace === this.workspaceId && cached.session === this.sessionId &&
      cached.savedSession === this.localResumeSavedSession && cached.groups === groups &&
      cached.chat === snapshot && cached.transcript === snapshot?.transcript &&
      cached.archived === this.archivedIds && cached.locale === this.sessionMenuLanguage) {
      return cached.value;
    }
    const selectedGroup = groups.find((group: DesktopWorkspaceResumeGroup): boolean => group.id === this.workspaceId);
    const selected = selectedGroup?.sessions.find((item: DesktopWorkspaceResumeSession): boolean => item.id === this.sessionId);
    const sessionId = selected?.id ?? '';
    const messages: DesktopWorkspaceResumeMessage[] = [];
    if (sessionId && snapshot !== undefined && snapshot.sessionId === sessionId && snapshot.historyLoaded &&
      !snapshot.loading && !snapshot.running && !snapshot.historyError && snapshot.subagent === undefined) {
      for (let index = snapshot.transcript.length - 1; index >= 0 && messages.length < DESKTOP_RESUME_MESSAGE_LIMIT; index--) {
        const item = snapshot.transcript[index];
        const message = item.message;
        if (message === undefined || item.interrupted ||
          (message.speaker !== Speaker.USER && message.speaker !== Speaker.ASSISTANT)) { continue; }
        const text = desktopWorkspaceResumeText(message.body, DESKTOP_RESUME_MESSAGE_CHARS);
        if (text) { messages.push({ id: item.id, user: message.speaker === Speaker.USER, text: text }); }
      }
    } else if (this.localResumeSavedSession && (!this.sessionId || this.localResumeSavedSession === sessionId)) {
      // Do not overwrite a completed same-session preview while its live history is still opening.
      this.resumeSnapshotCache = { origin: origin, scope: this.startupLocalScope, workspace: this.workspaceId,
        session: this.sessionId, savedSession: this.localResumeSavedSession, groups: groups, chat: snapshot,
        transcript: snapshot?.transcript, archived: this.archivedIds, locale: this.sessionMenuLanguage,
        valid: true, value: undefined };
      return undefined;
    }
    const value: DesktopWorkspaceResumeSnapshot = { version: 2, origin: origin, scope: this.startupLocalScope,
      workspaceId: this.workspaceId, sessionId: sessionId, groups: groups, messages: messages.reverse() };
    this.resumeSnapshotCache = { origin: origin, scope: this.startupLocalScope, workspace: this.workspaceId,
      session: this.sessionId, savedSession: this.localResumeSavedSession, groups: groups, chat: snapshot,
      transcript: snapshot?.transcript, archived: this.archivedIds, locale: this.sessionMenuLanguage,
      valid: true, value: value };
    return value;
  }

  private scheduleLocalWorkspaceResume(): void {
    if (!this.currentLocalResumeOrigin() || !this.ready || this.chat?.running === true ||
      (this.localResumeAccountRevoked) ||
      this.settingsOpen || this.panel !== 'session') { return; }
    clearTimeout(this.localResumeSaveTimer);
    this.localResumeSaveTimer = setTimeout((): void => { this.flushLocalWorkspaceResume(); }, 180);
  }

  private flushLocalWorkspaceResume(): void {
    if (this.localResumeSaveTimer === -1) { return; }
    clearTimeout(this.localResumeSaveTimer);
    this.localResumeSaveTimer = -1;
    const context = this.getUIContext().getHostContext();
    const snapshot = this.localWorkspaceResumeSnapshot();
    if (context === undefined || snapshot === undefined) { return; }
    if (snapshot !== this.lastSavedResumeSnapshot) {
      saveDesktopLocalWorkspaceResume(context, snapshot);
      this.lastSavedResumeSnapshot = snapshot;
    }
    this.rememberLocalResumeIdentity(snapshot);
    this.localResumeStoredChecked = true;
  }

  private rememberLocalResumeIdentity(snapshot?: DesktopWorkspaceResumeSnapshot): void {
    this.localResumeStored = snapshot !== undefined;
    this.localResumeSavedSession = snapshot?.sessionId ?? '';
    this.localResumeSavedWorkspace = snapshot?.workspaceId ?? '';
  }

  private reconcileStoredLocalResume(snapshot: DesktopWorkspaceSnapshot): void {
    const origin = this.currentLocalResumeOrigin();
    const owner = this.data;
    const context = this.getUIContext().getHostContext();
    if (!origin || context === undefined || !snapshot.ready || snapshot.error || owner === undefined ||
      !owner.linkAvailable() || !owner.hasAuthenticatedResumeSession()) { return; }
    if (!this.localResumeStoredChecked) {
      this.localResumeStoredChecked = true;
      this.rememberLocalResumeIdentity(readDesktopLocalWorkspaceResume(context, origin, this.startupLocalScope));
    }
    if (!this.localResumeStored) { return; }
    const selected = this.localResumeSavedSession;
    const workspace = this.localResumeSavedWorkspace;
    if ((snapshot.workspaces.length === 0 && snapshot.sessions.length === 0) ||
      (workspace && !snapshot.workspaces.some((row: DesktopWorkspaceRow): boolean => row.id === workspace)) ||
      (selected && (this.archivedIds.has(selected) ||
        !snapshot.sessions.some((row: SessionListItem): boolean => row.id === selected && !row.blank &&
          desktopSubagentFromSummary(row) === undefined)))) {
      this.discardStoredLocalResume();
    }
  }

  private discardStoredLocalResume(): void {
    clearTimeout(this.localResumeSaveTimer);
    this.localResumeSaveTimer = -1;
    this.localWorkspaceResume = undefined;
    this.localResumeBootstrap = undefined;
    const origin = this.currentLocalResumeOrigin();
    const context = this.getUIContext().getHostContext();
    if (origin && context !== undefined) { forgetDesktopLocalWorkspaceResume(context, origin, this.startupLocalScope); }
    this.rememberLocalResumeIdentity();
  }

  private revokeLocalResumeForAccount(owner: DesktopWorkspaceData): void {
    if (!this.pageActive || owner !== this.data || this.localResumeAccountRevoked) { return; }
    this.localResumeAccountRevoked = true;
    this.resetSecurityCenter();
    this.releaseShellInspector(true);
    this.shellSlotModes = '';
    this.shellBottomMeasured = 0;
    this.landingPreview = undefined;
    this.landingPublication = false;
    this.onboardingPreviewBinding = '';
    this.invalidateSkinCache();
    this.clearDirectWorkspaceRead();
    owner.conversation.discardPreparedFollow();
    this.cancelLocalResumeIntent();
    this.discardStoredLocalResume();
  }

  private forgetResumeIfSelectionChanged(selection: string): void {
    if (selection && (!this.localResumeSavedSession || this.localResumeSavedSession === selection)) { return; }
    if (!selection) { this.cancelLocalResumeIntent(); }
    this.discardStoredLocalResume();
  }

  private localResumeLiveFrame(conversation: boolean): void {
    if ((conversation ? this.localResumeLiveConversationLogged : this.localResumeLiveWorkspaceLogged) ||
      !this.currentLocalResumeOrigin() || !this.ready || !this.pageVisible) { return; }
    const snapshot = this.chat;
    if (conversation && (this.panel !== 'session' || snapshot === undefined || !snapshot.historyLoaded ||
      snapshot.sessionId !== this.sessionId ||
      !snapshot.transcript.some((item: DesktopTranscriptItem): boolean => !!item.message?.body))) { return; }
    if (!conversation && !this.groups.length) { return; }
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.pageActive || !this.pageVisible || !this.currentLocalResumeOrigin() || !this.ready) { return; }
      if (conversation) {
        if (this.localResumeLiveConversationLogged || this.panel !== 'session' || this.chat?.sessionId !== snapshot?.sessionId) { return; }
        this.localResumeLiveConversationLogged = true;
      } else {
        if (this.localResumeLiveWorkspaceLogged || !this.groups.length) { return; }
        this.localResumeLiveWorkspaceLogged = true;
      }
      hilog.warn(0xD5D2, 'DSHM_LOCAL_RESUME', '%{public}s elapsedMs=%{public}d',
        conversation ? 'live-conversation-frame' : 'live-workspace-frame', Date.now() - this.localResumeStart);
    }));
  }

  private applyHostTheme(theme: DesktopTheme): void {
    if (!this.pageActive) { return; }
    if (!sameDesktopTypography(this.typography, theme.typography)) { this.typography = theme.typography; }
    // 先发布：Markdown 公式 / 推理头订阅 AppStorage；设置页也走同一通道乐观更新。
    publishDesktopAppearance(theme.appearance);
    // 页面可能尚未订阅（极端启动顺序），再走一次值相同的幂等落点。
    this.launchAppearance(theme.appearance);
  }

  /**
   * 外观变化的唯一落点：状态、应用级颜色模式、持久化、过渡动画一起走。
   *
   * 调用方有两个：
   *   1. Host `ui-theme` 回包（applyHostTheme → publish）；
   *   2. 设置页点“浅色 / 深色 / 跟随系统”的乐观发布（DesktopThemeSettings.write）。
   * 同值时直接返回，所以第 2 条先到时第 1 条不会重复切一次。
   */
  private launchAppearance(appearance: string): void {
    if (appearance !== 'light' && appearance !== 'dark' && appearance !== 'system') { return; }
    if (appearance === this.appearance) { return; }
    // 【顺序不可换】快照必须在 appearance / setColorMode 生效前取：snapshotSync 取上一帧。
    const shot: image.PixelMap | undefined = this.captureThemeSnapshot();
    if (shot !== undefined) {
      this.themeFadePixel = shot;
      this.themeFadeOpacity = 1;
    }
    this.appearance = appearance;
    this.refreshSkinMode();
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) {
      // 应用级颜色模式与工作台外观同源：否则 $r('app.color.*')、系统弹窗/菜单
      // 还停在系统色，浅色工作台里会冒出深色面板与深色弹窗。
      applyDesktopColorMode(context as common.UIAbilityContext, appearance);
      saveDesktopWorkspaceAppearance(context, appearance).catch((): void => {});
    }
    this.startThemeFade();
  }

  /** 取切色前的整窗一帧；失败（能力不支持 / 隐私态 / 无窗口）就不做动画。 */
  private captureThemeSnapshot(): image.PixelMap | undefined {
    if (this.themeFadePixel !== undefined) { return undefined; }
    if (!this.pageActive || !this.pageVisible) { return undefined; }
    // 设置面板（bindSheet）在窗口最上层，盖住本页；此时整页快照既看不见，
    // 也会把面板一起拍进去。面板自己的过渡由 DesktopSettingsSurface 里的
    // 覆盖层负责（它拿到的是面板自己的截图）。
    if (this.settingsOpen) { return undefined; }
    const owner: window.Window | undefined = this.readingWindow;
    if (owner === undefined) { return undefined; }
    try {
      return owner.snapshotSync();
    } catch (_) {
      return undefined;
    }
  }

  /** 快照覆盖层淡出；重复切色时沿用现有快照，避免把遮罩自己拍进去。 */
  private startThemeFade(): void {
    if (this.themeFadePixel === undefined) { return; }
    this.themeFadeEpoch++;
    const epoch: number = this.themeFadeEpoch;
    /*
     * 不能包 setTimeout：设置面板（bindSheet）打开时，底下页面的定时器会被挂起，
     * 遮罩会一直停在“旧主题”上，直到面板关闭才继续 —— 真机表现就是“切完还是浅色”。
     * animateTo 以调用时的当前值（刚设的 1）为起点、闭包里的 0 为终点，
     * 同一拍调用也能正常补间。
     */
    this.getUIContext().animateTo({
      // 系统「减弱动效」时长度为 0：状态照样更新，只是不再有可见过渡（与外壳其它过渡同源）。
      duration: motionDuration(260, this.getUIContext().getHostContext()),
      curve: Curve.FastOutSlowIn,
      onFinish: (): void => {
        if (epoch !== this.themeFadeEpoch) { return; }
        this.releaseThemeFade();
      }
    }, (): void => {
      this.themeFadeOpacity = 0;
    });
  }

  private releaseThemeFade(): void {
    const pixel: image.PixelMap | undefined = this.themeFadePixel;
    this.themeFadePixel = undefined;
    this.themeFadeOpacity = 0;
    if (pixel !== undefined) {
      pixel.release().catch((): void => {});
    }
  }

  private workspaceColorMode(): ThemeColorMode {
    return this.appearance === 'dark' ? ThemeColorMode.DARK :
      this.appearance === 'light' ? ThemeColorMode.LIGHT : ThemeColorMode.SYSTEM;
  }

  private updateGroups(workspaces: DesktopWorkspaceRow[], sessions: SessionListItem[], newPins: string[]): void {
    this.sessionSummaries = sessions;
    const hadNativeHandoff = this.nativeHandoff.length > 0;
    const returned = readDesktopNativeDestination(this.nativeHandoff);
    this.nativeHandoff = '';
    const savedPage = !this.ready && !returned && this.pendingDesktopLaunch === undefined &&
      this.startupPage?.host === this.currentLocalResumeOrigin() &&
      this.startupLocalScope === this.startupPageScope &&
      this.startupLocalOrigin === this.selectionHost && this.startupPageSelection === this.nativeSelectionVersion &&
      this.panel === 'session' ? this.startupPage : undefined;
    this.startupPage = undefined;
    const destination = returned?.host === this.hostUrl ? returned : savedPage;
    // Web 交接带回来的目标也是显式目标：设置页恢复不抢它。
    if (returned !== undefined) { this.startupHadExplicitDestination = true; }
    if (destination?.terminalShell !== undefined) {
      const preference = new DesktopTerminalShellPreference(this.getUIContext().getHostContext(), this.browserOrigin());
      preference.remember(destination.terminalShell);
    }
    const selection = destination?.preserveSession === true ? undefined : destination;
    const schedule = destination?.schedule;
    const plugin = schedule === undefined ? destination?.plugin : undefined;
    const byMember = new Map<string, DesktopWorkspaceGroup>();
    this.workspacePositions.clear();
    this.groups = workspaces.map((row: DesktopWorkspaceRow, index: number): DesktopWorkspaceGroup => {
      if (row.id && !this.workspacePositions.has(row.id)) { this.workspacePositions.set(row.id, index); }
      const group: DesktopWorkspaceGroup = {
        id: row.id, path: row.path, title: row.title || row.path, storedTitle: row.title, sessions: []
      };
      row.sessionIds.forEach((id: string): void => { if (!byMember.has(id)) { byMember.set(id, group); } });
      return group;
    });
    const ungrouped: DesktopWorkspaceGroup = {
      id: '', path: '', title: $r('app.string.desktop_experiment_ungrouped'), sessions: []
    };
    for (const session of sessions) {
      const group = byMember.get(session.id) ?? ungrouped;
      group.sessions.push(session);
      if (selection === undefined && session.id === this.sessionId && this.selectedSubagent === undefined &&
        !this.archivedIds.has(session.id)) {
        this.selectSession(group, session);
      }
    }
    if (ungrouped.sessions.length > 0) {
      this.groups.push(ungrouped);
    }
    if (selection !== undefined) {
      if (returned?.draft !== undefined && selection.sessionId) {
        /*
         * WebUI 输入框里的文字：先落进该会话的草稿库，再由 selectSession 读回输入框。
         *
         * 【草稿库的键必须和原生一致（2026-12-06 真机修）】WebUI 给的是裸 uuid，
         * 原生的会话 id 带 session- 前缀（见 resolveSessionId 的注释），而草稿库
         * 按会话 id 精确取键。直接拿 selection.sessionId 去写会写进 "裸 uuid" 那一格，
         * 原生按 "session-…" 去读就永远读不到 —— 现象是从 WebUI 切回原生后
         * 输入框是空的（提示还停在「已恢复上次草稿」的旧状态）。
         */
        const draftSession = this.resolveSessionId(selection.sessionId);
        const webDraft: DesktopComposerDraft = { text: returned.draft, references: [] };
        this.draftStore().write(returned.host, draftSession, webDraft);
      }
      if (returned?.scrollRatio !== undefined) { this.webScrollRestoreRatio = returned.scrollRatio; }
      this.restoreWebSelection(selection);
    } else if (this.archivedIds.has(this.sessionId) || (this.selectedSubagent === undefined &&
      !sessions.some((session: SessionListItem): boolean => session.id === this.sessionId))) {
      const seedSession = this.draftSendScopeSession;
      // The first Host list can precede restoration of the live selection.
      // An exact verified cold session in that list is still the same target.
      const waitingForSelection = !this.ready && !this.sessionId && !hadNativeHandoff &&
        this.pendingDesktopLaunch === undefined &&
        destination === undefined && this.draftSend.phase() === DesktopDraftSendPhase.Waiting &&
        this.composerDraftHost.length > 0 && this.draftSendScopeOrigin === this.composerDraftHost &&
        this.draftSendStorageScope === this.startupLocalScope && !this.archivedIds.has(seedSession) &&
        sessions.some((session: SessionListItem): boolean => session.id === seedSession && !session.blank);
      const seed = this.workbenchSeedSnapshot();
      const restoringPaintedSession = !this.ready && !this.sessionId && !hadNativeHandoff &&
        this.pendingDesktopLaunch === undefined &&
        destination === undefined && seed !== undefined && seed.sessionId.length > 0;
      if (!waitingForSelection && !restoringPaintedSession) { this.clearSession(this.sessionId.length > 0); }
      this.selectedWorkspaceTitle =
        this.groups.find((group: DesktopWorkspaceGroup): boolean => group.id === this.workspaceId)?.title ?? '';
    }
    if (!this.ready && selection === undefined && !this.sessionId) {
      const ordinaryStartup = !hadNativeHandoff && destination === undefined && !this.localResumeRequestedSession &&
        this.pendingWorkspaceOpen === undefined && this.pendingNewSession === undefined && !this.pendingForkId &&
        this.pendingDesktopLaunch === undefined;
      this.restoreSavedSessionAfterFrame(plugin, destination?.settings, schedule !== undefined, ordinaryStartup);
    } else if (destination?.settings) {
      this.openSettingsAfterFrame(destination.settings);
    }
    if (!this.ready && !this.sidebarExpansionLoaded) {
      const seed = this.workbenchSeedModel();
      const first = this.groups.find((group: DesktopWorkspaceGroup): boolean => group.id === this.workspaceId) ??
        this.groups[0];
      this.expandedIds = seed === undefined ? (first === undefined ? [] : [first.id]) : this.seedExpandedWorkspaces(seed);
    }
    if (this.sidebarOrdering === DesktopSessionOrdering.MANUAL) { this.reconcileSessionOrders(newPins); }
    this.filterGroups();
    if (this.pendingForkId && (this.sessionId !== this.pendingForkSource || this.panel !== 'session' ||
      this.openSessionById(this.pendingForkId, false))) {
      this.pendingForkId = '';
      this.pendingForkSource = '';
    }
    this.openPendingNewSession();
    if (plugin !== undefined) { this.openPlugins('', '', '', plugin); }
    if (schedule !== undefined) {
      this.scheduleRestore = schedule;
      this.panel = 'schedule';
    }
    if (destination?.cordis !== undefined) {
      this.cordisRestore = { id: ++this.cordisRestoreId, location: destination.cordis };
    }
  }

  private rememberSession(selection: string): void {
    this.forgetResumeIfSelectionChanged(selection);
    if (!this.selectionHost || this.savedSessionId === selection) { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const host = this.selectionHost;
    this.savedSessionId = selection;
    saveDesktopWorkspaceSelection(context, host, selection).then((saved: boolean): void => {
      if (!saved && this.selectionHost === host && this.savedSessionId === selection) { this.savedSessionId = undefined; }
    });
  }

  private rememberChildSession(group: DesktopWorkspaceGroup, child: DesktopSubagentEntry): void {
    const children: DesktopSubagentEntry[] = [];
    const seen = new Set<string>();
    let entry: DesktopSubagentEntry | undefined = child;
    while (entry !== undefined && entry.mode !== 'external' && !seen.has(entry.id) && !seen.has(entry.parentId)) {
      children.push(entry);
      seen.add(entry.id);
      entry = this.subagentAddresses.get(entry.parentId);
    }
    if (children.length === 0) { return; }
    const selection: DesktopSavedChildSelection = { workspaceId: group.id, children: children };
    this.rememberSession(JSON.stringify(selection));
  }

  // EntryAbility 只在同一本机主窗的同步发布期间签发此标记。只延续显示，
  // 不把种子装回工作区模型，也不放宽会话恢复或任何 Host 操作的认证条件。
  private beginLandingPublication(host: string): void {
    const seed = this.localResumeBootstrap;
    this.landingPublication = this.startupMainWindow && !this.ready && this.data === undefined &&
      !this.localResumeAccountRevoked && seed !== undefined && !seed.sessionId && !!seed.workspaceId &&
      host.length > 0 && host === seed.origin && this.isPublishingSameWorkbench(seed);
  }

  private checkLandingPublication(): void {
    if (!this.landingPublication) { return; }
    const seed = this.localResumeBootstrap;
    if (seed === undefined || (this.startupLocalOrigin && this.startupLocalOrigin !== seed.origin) ||
      (this.startupLocalScope && this.startupLocalScope !== seed.scope) ||
      ((!this.startupLocalOrigin || !this.startupLocalScope) && !this.isPublishingSameWorkbench(seed))) {
      this.landingPublication = false;
    }
  }

  // 空会话不会写入种子列表。仅从已核验的本机预览取一个展示标题，不能据此选择工作区或会话。
  private previewLandingWorkspaceTitle(): string {
    if (!this.startupMainWindow || this.startupHadExplicitDestination || this.nativeHandoff ||
      this.pendingDesktopLaunch !== undefined || this.pendingWorkspaceOpen !== undefined ||
      this.pendingNewSession !== undefined || this.pendingForkId || this.localResumeRequestedSession ||
      this.localWorkspaceResumePage !== 'session' || this.panel !== 'session' || this.sessionId ||
      this.selectedTitle || this.settingsOpen || this.switching || this.creating || this.workspaceBusy ||
      this.error || this.hostError || this.chatError || this.localResumeAccountRevoked) { return ''; }
    if (this.ready) {
      const preview = this.landingPreview;
      if (preview === undefined || preview.selection !== this.nativeSelectionVersion ||
        preview.origin !== this.currentLocalResumeOrigin() || preview.scope !== this.startupLocalScope ||
        this.hostUrl !== this.localResumeAuthenticatedUrl || !this.data?.hasAuthenticatedResumeSession() ||
        !this.groups.some((group: DesktopWorkspaceGroup): boolean => group.id === preview.workspaceId)) { return ''; }
      return preview.title;
    }
    const seed = this.localWorkspaceResume ?? this.localResumeBootstrap;
    if (seed === undefined || seed.sessionId || !seed.workspaceId || !seed.scope || !seed.origin ||
      (this.workspaceId && this.workspaceId !== seed.workspaceId) || !this.canKeepWorkbenchSeed(seed)) { return ''; }
    if (!this.canShowLocalWorkspaceResumeSnapshot(seed) && !this.isPublishingSameWorkbench(seed) &&
      !(this.landingPublication && !this.localResumeAuthenticatedUrl &&
        seed.scope === this.startupLocalScope && seed.origin === this.currentLocalResumeOrigin())) { return ''; }
    let match: DesktopWorkspaceResumeGroup | undefined = undefined;
    for (const group of seed.groups) {
      if (group.id !== seed.workspaceId) { continue; }
      if (match !== undefined) { return ''; }
      match = group;
    }
    return match?.title.trim() ?? '';
  }

  private restoreSavedSessionAfterFrame(plugin?: DesktopPluginLocation, settings?: string, schedule: boolean = false,
    ordinaryStartup: boolean = false): void {
    const owner = this.data;
    const host = this.selectionHost;
    const version = this.nativeSelectionVersion;
    const settingsVersion = this.settingsRestoreVersion;
    if (owner === undefined) { return; }
    if (!host) {
      if (settings) { this.openSettingsAfterFrame(settings); }
      return;
    }
    const showSessionPanel = plugin === undefined && !schedule;
    const stillSelected = (): boolean => this.pageActive && this.ready && this.data === owner &&
      this.selectionHost === host && !this.sessionId && this.nativeSelectionVersion === version &&
      (plugin === undefined ? this.panel === (schedule ? 'schedule' : 'session') : this.isRestoringWebPlugin(plugin)) &&
      !this.switching && !this.creating && !this.workspaceBusy &&
      !this.searchOpen && (!this.settingsOpen || this.earlyGeneralPage !== undefined) && this.accountDialog < 0;
    const finish = (): void => {
      if (settings && settingsVersion === this.settingsRestoreVersion) { this.openSettings(settings); }
    };
    const launchUrl = this.hostUrl;
    const scope = this.startupLocalScope;
    const expected = this.localResumeSavedSession;
    // 保持首帧到原恢复回调之间的几何；一旦 Host 否认该工作区、目标改变或恢复结束立即撤回。
    const title = ordinaryStartup && !expected && this.localResumeStoredChecked &&
      this.localResumeSavedWorkspace === this.localResumeBootstrap?.workspaceId &&
      host === this.currentLocalResumeOrigin() && owner.hasAuthenticatedResumeSession() ?
      this.previewLandingWorkspaceTitle() : '';
    if (title) {
      this.landingPreview = { workspaceId: this.localResumeSavedWorkspace, title: title,
        origin: host, scope: scope, selection: version };
    }
    let awaitingBlank: boolean = false;
    const releasePreview = (): void => {
      if (title && this.data === owner && this.landingPreview?.selection === version) {
        this.landingPreview = undefined;
      }
    };
    let prepared: (() => void) | undefined;
    let waitingForFrame = true;
    const mayUsePreparation = (): boolean => stillSelected() && this.pageVisible && !this.settingsOpen &&
      !this.hostError && !this.error && !this.nativeHandoff && !this.localResumeRequestedSession &&
      this.pendingWorkspaceOpen === undefined && this.pendingNewSession === undefined && !this.pendingForkId &&
      !this.localResumeAccountRevoked && this.startupLocalScope === scope && this.hostUrl === launchUrl &&
      this.localResumeAuthenticatedUrl === launchUrl && this.currentLocalResumeOrigin() === host &&
      owner.linkAvailable() && owner.hasAuthenticatedResumeSession() && this.localResumeStoredChecked &&
      this.localResumeSavedSession === expected;
    const restore = (): void => {
      if (!stillSelected()) { return; }
      const context = this.getUIContext().getHostContext();
      if (context === undefined) { finish(); return; }
      const saved = readDesktopWorkspaceSelection(context, host);
      this.savedSessionId = saved;
      if (this.directWorkspaceTakeover !== undefined && this.directWorkspaceTakeover.data.sessionId !== saved) {
        this.clearDirectWorkspaceBodyHandoff();
      }
      if (!saved) { finish(); return; }
      const child = readDesktopSavedChildSelection(saved);
      if (child !== undefined) {
        if (!this.restoreSavedChild(child)) { this.rememberSession(''); }
        finish();
        return;
      }
      const row = this.sessionSummaries.find((session: SessionListItem): boolean => session.id === saved);
      if (row === undefined || this.archivedIds.has(saved)) { this.rememberSession(''); finish(); return; }
      const blankWorkspace = row.blank ? owner.savedBlankWorkspace(row.id, row.cwd) : '';
      if (blankWorkspace) {
        awaitingBlank = title.length > 0 && blankWorkspace === this.landingPreview?.workspaceId;
        owner.restoreBlankSession(blankWorkspace, saved, stillSelected).then((result: DesktopSessionCreation): void => {
          if (!stillSelected()) { return; }
          if (result.id) { this.openSessionById(result.id, false, showSessionPanel); }
          else if (result.problem) { this.getUIContext().getPromptAction().showToast({ message: result.problem }); }
          finish();
        }).catch((): void => { if (stillSelected()) { finish(); } }).finally(releasePreview);
      } else {
        const reusable = prepared !== undefined && saved === expected && !row.blank &&
          desktopSubagentFromSummary(row) === undefined && mayUsePreparation() ? prepared : undefined;
        if (!this.openSessionById(saved, false, showSessionPanel, reusable)) { this.rememberSession(''); }
        finish();
      }
    };
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      waitingForFrame = false;
      try { restore(); } finally {
        if (!awaitingBlank) { releasePreview(); }
        prepared?.();
      }
    }));
    if (!ordinaryStartup || !expected || !scope) { return; }
    Promise.resolve().then((): void => {
      if (!waitingForFrame || !mayUsePreparation()) { return; }
      const row = this.sessionSummaries.find((session: SessionListItem): boolean => session.id === expected);
      if (row === undefined || row.blank || this.archivedIds.has(expected) ||
        desktopSubagentFromSummary(row) !== undefined) { return; }
      const context = this.getUIContext().getHostContext();
      if (context !== undefined && readDesktopWorkspaceSelection(context, host) === expected) {
        prepared = owner.conversation.prepareOpeningFollow(expected);
      }
    });
  }

  private openSettingsAfterFrame(section: string): void {
    const owner = this.data;
    const version = this.nativeSelectionVersion;
    const settingsVersion = this.settingsRestoreVersion;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.pageActive && this.ready && owner !== undefined && this.data === owner &&
        version === this.nativeSelectionVersion && settingsVersion === this.settingsRestoreVersion &&
        !this.searchOpen && this.accountDialog < 0) {
        this.openSettings(section);
      }
    }));
  }

  /**
   * 冷启回到上次的设置页（含第三方 `plugin-section:<id>`）。
   *
   * 启动接管流程会先开工作区，设置页要自己补开一次；只在本次启动读到的那一页、
   * 且用户还没有别的选中目标时开。打开后由 `rememberLocalPage` 继续记住这个分区。
   */
  private openStartupSettingsPage(): void {
    const section: string = this.startupSettingsSection;
    if (section.length === 0) { return; }
    this.startupSettingsSection = '';
    // 本次启动带显式目标（深链 / 快捷方式 / 卡片）：设置页恢复必须让路，不能抢用户的目标。
    if (this.startupHadExplicitDestination) { return; }
    /*
     * 不能和 ready 同一拍开：启动这几拍里会先自动选中会话，选中过程会把刚打开的设置关掉。
     * 等它落定再补开；这期间用户自己点过别处（切换 / 新建 / 已开设置）就不抢。
     */
    const userCloseEpoch: number = this.settingsUserCloseEpoch;
    setTimeout((): void => {
      if (!this.pageActive || this.settingsOpen || this.switching || this.creating ||
        this.panel !== 'session' || this.nativeHandoff.length > 0) { return; }
      this.openSettingsAfterFrame(section);
      this.reopenStartupSettingsIfStolen(section, userCloseEpoch);
    }, 1200);
  }

  /**
   * 启动收尾会关掉刚开的设置壳（账号引导到达时 `showAccountOnboarding` 收面板），
   * 而它到达的时刻不固定：新装后第一次启动实测落在 ready 之后 0.5～1.5 秒，
   * 1200ms 那次补开可能正好被它吃掉。开完再看一眼：不是用户自己关的就补开一次。
   */
  private reopenStartupSettingsIfStolen(section: string, userCloseEpoch: number): void {
    setTimeout((): void => {
      if (!this.pageActive || this.settingsOpen || this.userClosedSettingsSince(userCloseEpoch)) { return; }
      this.openSettingsAfterFrame(section);
    }, 1600);
  }

  private userClosedSettingsSince(epoch: number): boolean {
    return this.settingsUserCloseEpoch !== epoch;
  }

  private restoreSavedChild(saved: DesktopSavedChildSelection): boolean {
    const child = saved.children[0];
    const root = saved.children[saved.children.length - 1].parentId;
    if (this.archivedIds.has(root) || saved.children.some((row: DesktopSubagentEntry): boolean =>
      this.archivedIds.has(row.id))) { return false; }
    const group = this.groups.find((candidate: DesktopWorkspaceGroup): boolean =>
      candidate.sessions.some((row: SessionListItem): boolean => row.id === root)) ??
      this.groups.find((candidate: DesktopWorkspaceGroup): boolean => candidate.id === saved.workspaceId);
    if (group === undefined) { return false; }
    for (const entry of saved.children) { this.subagentAddresses.set(entry.id, entry); }
    const rootSession = group.sessions.find((row: SessionListItem): boolean => row.id === root);
    const summary = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === child.id);
    const session: SessionListItem = summary ?? { id: child.id, title: child.label || child.name,
      cwd: rootSession?.cwd ?? group.path, createdAt: child.createdAt, updatedAt: 0, running: false, blank: false, raw: '',
      parentSessionId: root, origin: 'subagent' };
    this.selectSession(group, session, child);
    this.revealWorkspace(group.id);
    this.revealSidebarSession(group.id, root);
    return true;
  }

  private restoreWebSelection(destination: DesktopNativeDestination): void {
    if (!destination.parentId && destination.sessionId && this.openSessionById(destination.sessionId, false)) { return; }
    this.clearSession(!destination.parentId);
    this.selectedWorkspaceTitle =
      this.groups.find((group: DesktopWorkspaceGroup): boolean => group.id === this.workspaceId)?.title ?? '';
    if (destination.parentId) {
      this.restoreWebSubagent(destination);
    } else if (destination.sessionId) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_experiment_open_failed') });
    }
  }

  private isRestoringWebPlugin(location?: DesktopPluginLocation): boolean {
    return this.panel === 'plugins' && location !== undefined && this.pluginLocation.kind === location.kind &&
      this.pluginLocation.name === location.name && this.pluginLocation.rowId === location.rowId &&
      this.pluginLocation.query === location.query;
  }

  private async restoreWebSubagent(destination: DesktopNativeDestination): Promise<void> {
    const owner = this.data;
    const parentId = destination.parentId;
    const childId = destination.sessionId;
    const selection = this.nativeSelectionVersion;
    const context = this.getUIContext().getHostContext();
    const remembered = context === undefined || !this.selectionHost ? undefined :
      readDesktopSavedChildSelection(readDesktopWorkspaceSelection(context, this.selectionHost));
    const ancestors = this.webSubagentAncestors(destination, remembered);
    const root = ancestors.length > 0 ? ancestors[ancestors.length - 1].parentId : parentId;
    const archived = (): boolean => this.archivedIds.has(root) || this.archivedIds.has(childId) ||
      ancestors.some((entry: DesktopSubagentEntry): boolean => this.archivedIds.has(entry.id));
    const accepts = (entry?: DesktopSubagentEntry): boolean => entry !== undefined &&
      entry.parentId === parentId && entry.id === childId && entry.mode !== 'external' &&
      (destination.mode === 'unknown' || entry.mode === destination.mode);
    const findGroup = (): DesktopWorkspaceGroup | undefined => this.groups.find((candidate: DesktopWorkspaceGroup): boolean =>
      candidate.sessions.some((session: SessionListItem): boolean => session.id === root));
    const summary = this.sessionSummaries.find((item: SessionListItem): boolean => item.id === childId);
    const listed = summary === undefined ? undefined : desktopSubagentFromSummary(summary);
    let entry = accepts(listed) ? listed : remembered?.children.find((item: DesktopSubagentEntry): boolean => accepts(item));
    if (owner !== undefined && findGroup() !== undefined && !archived() && !accepts(entry)) {
      const result = await owner.actions.call('session/projections', { 'sessionId': parentId });
      if (!this.pageActive || this.data !== owner || this.hostUrl !== destination.host ||
        selection !== this.nativeSelectionVersion || (this.panel !== 'session' &&
          !this.isRestoringWebPlugin(destination.plugin))) { return; }
      const children = result.ok ? desktopSubagentCatalog(parentId, getRecord(result.value, 'values')) : undefined;
      entry = children?.find((child: DesktopSubagentEntry): boolean => accepts(child));
      if (entry === undefined && children === undefined && ancestors.length > 0) {
        // A one-shot parent can be unlisted. The addressed follow validates the selected child on the Host.
        entry = { id: childId, parentId: parentId, mode: destination.mode,
          name: childId, label: summary?.title ?? '', createdAt: summary?.createdAt ?? 0 };
      }
    }
    const group = findGroup();
    if (group === undefined || archived() || entry === undefined || !accepts(entry) ||
      !this.restoreSavedChild({ workspaceId: group.id, children: [entry, ...ancestors] })) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_experiment_open_failed') });
      return;
    }
  }

  private webSubagentAncestors(destination: DesktopNativeDestination,
    remembered?: DesktopSavedChildSelection): DesktopSubagentEntry[] {
    const ancestors: DesktopSubagentEntry[] = [];
    const visited = new Set<string>([destination.sessionId]);
    let id = destination.parentId;
    while (id && !visited.has(id)) {
      visited.add(id);
      const summary = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);
      const listed = summary === undefined ? undefined : desktopSubagentFromSummary(summary);
      const saved = remembered?.children.find((entry: DesktopSubagentEntry): boolean => entry.id === id);
      const address = destination.ancestors?.find((entry: DesktopHandoffSubagent): boolean => entry.childSessionId === id);
      const known = saved ?? listed;
      const entry: DesktopSubagentEntry | undefined = address === undefined ? known :
        { id: id, parentId: address.parentSessionId, mode: address.mode, name: known?.name ?? id,
          label: known?.label || summary?.title || '', createdAt: known?.createdAt ?? summary?.createdAt ?? 0 };
      if (entry === undefined || entry.mode === 'external' || visited.has(entry.parentId)) { break; }
      ancestors.push(entry);
      id = entry.parentId;
    }
    return ancestors;
  }

  private showRename(id: string, workspace: boolean, title: string): void {
    if (!this.pageActive || !this.pageVisible || this.data === undefined || this.renameOpen || this.workspaceBusy) { return; }
    if (!workspace && !this.sessionRowActionAllowed(id, SESSION_RENAME_ENDPOINT)) { return; }
    const group = workspace ? this.groups.find((row: DesktopWorkspaceGroup): boolean => row.id === id) : undefined;
    if (workspace && group === undefined) { return; }
    this.renameId = id;
    this.renameWorkspace = workspace;
    this.renameStoredTitle = workspace ? group?.storedTitle ?? '' : undefined;
    this.sessionRenameOwner = workspace ? undefined : this.data;
    this.renameInitial = title;
    this.renameOpen = true;
    this.openRename();
  }

  private async openRename(): Promise<void> {
    const version = ++this.renameDialogVersion;
    const owner = this.data;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.RenameDialog(version); },
        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),
        cornerRadius: 28, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => {
          if (version !== this.renameDialogVersion || !this.renamePending) { action.dismiss(); }
        },
        onDidDisappear: (): void => {
          if (version === this.renameDialogVersion) {
            this.renameDialog = -1;
            this.closeRename();
          }
        } });
      if (this.pageActive && this.data === owner && version === this.renameDialogVersion) { this.renameDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.renameDialogVersion) { this.closeRename(); }
    }
  }

  private closeRename(): void {
    const id = this.renameDialog;
    this.renameDialogVersion++;
    this.renameDialog = -1;
    this.renameOpen = false;
    this.sessionRenameOwner = undefined;
    this.renamePending = false;
    this.renameProblem = '';
    this.renameStoredTitle = undefined;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private workspaceRenameTitles(): string[] {
    return this.groups.filter((row: DesktopWorkspaceGroup): boolean => row.id !== this.renameId)
      .map((row: DesktopWorkspaceGroup): string => row.storedTitle ?? '');
  }

  private async submitRename(title: string, version: number): Promise<void> {
    const owner = this.data;
    const id = this.renameId;
    const workspace = this.renameWorkspace;
    if (owner === undefined || !this.pageActive || !this.pageVisible || !this.renameOpen ||
      version !== this.renameDialogVersion || this.renamePending || this.workspaceBusy || !title) { return; }
    if (workspace && (title === this.renameStoredTitle || this.workspaceRenameTitles().includes(title))) { return; }
    if (!workspace && !this.sessionActionCurrent(this.sessionRenameOwner, id, SESSION_RENAME_ENDPOINT)) { return; }
    this.renamePending = true;
    this.renameProblem = '';
    let problem: ResourceStr = '';
    try {
      problem = await owner.manage(workspace ? WORKSPACE_RENAME_ENDPOINT : SESSION_RENAME_ENDPOINT,
        workspace ? { 'workspaceId': id, 'title': title } : { 'sessionId': id, 'title': title });
    } catch (_) {
      problem = workspace ? $r('app.string.desktop_workspace_rename_error') : $r('app.string.desktop_session_rename_error');
    }
    if (this.data !== owner || version !== this.renameDialogVersion || !this.pageActive) { return; }
    if (!problem) {
      this.closeRename();
    } else {
      this.renamePending = false;
      this.renameProblem = problem;
    }
  }

  private async manage(endpoint: string, payload: Record<string, Object>): Promise<boolean> {
    const data = this.data;
    if (data === undefined || this.workspaceBusy) {
      return false;
    }
    this.workspaceBusy = true;
    const problem = await data.manage(endpoint, payload);
    if (this.data !== data) {
      return false;
    }
    this.workspaceBusy = false;
    if (problem.length > 0) {
      this.getUIContext().getPromptAction().showToast({ message: problem });
      return false;
    }
    return true;
  }

  private menuLabels(): DesktopWorkspaceMenuLabels {
    return desktopWorkspaceMenuLabels(this.sessionMenuLanguage);
  }

  private requestWorkspaceApplications(): void {
    const owner = this.data;
    if (owner === undefined || owner === this.workspaceApplicationOwner || !owner.linkAvailable()) { return; }
    this.workspaceApplicationOwner = owner;
    this.workspaceOpenInAppChoice = readDesktopOpenInAppChoice(this.getUIContext().getHostContext(), this.browserOrigin());
    this.workspaceApplicationIds = [];
    owner.actions.workspaceApplications().then((apps: string[]): void => {
      if (this.data === owner && this.workspaceApplicationOwner === owner) { this.workspaceApplicationIds = apps; }
    });
  }

  private requestWorkspaceApplicationIcons(owner: DesktopWorkspaceData): void {
    if (this.data !== owner || this.workspaceApplicationOwner !== owner || this.workspaceApplicationIconOwner === owner) {
      return;
    }
    const apps = desktopOpenInAppOptions(this.workspaceApplicationIds, this.sessionMenuLanguage);
    if (apps.length === 0) { return; }
    this.workspaceApplicationIconOwner = owner;
    apps.forEach((app: DesktopOpenInAppOption): void => {
      owner.actions.workspaceApplicationIcon(app.id).then((icon: string | undefined): void => {
        if (this.data !== owner || this.workspaceApplicationIconOwner !== owner || icon === undefined) { return; }
        const icons = new Map<string, string>(this.workspaceApplicationIcons);
        icons.set(app.id, icon);
        this.workspaceApplicationIcons = icons;
      }).catch((): void => {});
    });
  }

  private sessionOpenInAppMenu(id: string): DesktopOpenInAppMenu | undefined {
    const owner = this.data;
    const path = this.sessionOpenInAppPath(id);
    if (owner === undefined || owner !== this.workspaceApplicationOwner || !path) { return undefined; }
    const options = desktopOpenInAppOptions(this.workspaceApplicationIds, this.sessionMenuLanguage);
    if (options.length === 0) { return undefined; }
    options.forEach((option: DesktopOpenInAppOption): void => { option.icon = this.workspaceApplicationIcons.get(option.id); });
    return {
      label: desktopOpenInAppMenuLabel(this.sessionMenuLanguage), options: options,
      enabled: this.workspaceOpenInAppBusy !== owner,
      prepare: (): void => this.requestWorkspaceApplicationIcons(owner),
      choose: (app: string): void => {
        const currentPath = this.sessionOpenInAppPath(id);
        if (this.data !== owner || !this.pageActive || !this.pageVisible || !owner.linkAvailable() ||
          this.workspaceOpenInAppBusy === owner || !currentPath ||
          !options.some((option: DesktopOpenInAppOption): boolean => option.id === app)) { return; }
        this.workspaceOpenInAppBusy = owner;
        const origin = parseTarget(this.hostUrl)?.address.baseUrl ?? '';
        this.submitSessionApplication(owner, app, currentPath, origin).finally((): void => {
          if (this.workspaceOpenInAppBusy === owner) { this.workspaceOpenInAppBusy = undefined; }
        });
      }
    };
  }

  private workspaceFilesOpenTarget(index: number, tab: DesktopDockTab, choice: string): DesktopDirectoryOpenTarget | undefined {
    const owner = this.data;
    if (tab.kind !== DesktopDockKind.FILES || owner === undefined || owner !== this.workspaceApplicationOwner ||
      !owner.linkAvailable() || !this.pageActive || !this.pageVisible || !this.dockTabShown(index, tab.id)) {
      return undefined;
    }
    const path = this.fileSearchRoot(tab);
    if (!path) { return undefined; }
    const apps = desktopOpenInAppOptions(this.workspaceApplicationIds, this.sessionMenuLanguage);
    if (apps.length === 0) { return undefined; }
    apps.forEach((app: DesktopOpenInAppOption): void => { app.icon = this.workspaceApplicationIcons.get(app.id); });
    const origin = this.browserOrigin();
    const preferred = desktopOpenInAppFirst(this.workspaceApplicationIds, choice);
    const row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean =>
      item.id === DesktopShortcut.OPEN_LOCAL && !item.occupiedBy);
    const shortcut = row === undefined ? '' : desktopShortcutLabels(row.binding).join(' + ');
    const session = tab.sourceSessionId ?? this.sessionId;
    const tabId = tab.id;
    const targetPath = path;
    return {
      origin: origin, path: targetPath, apps: apps, preferredId: preferred, locale: this.sessionMenuLanguage, shortcut: shortcut,
      disabled: this.workspaceOpenInAppBusy === owner,
      onOpen: (id: string, remember: boolean): void => {
        if (this.data !== owner || !this.pageActive || !this.pageVisible || !owner.linkAvailable() ||
          this.workspaceOpenInAppBusy === owner) { return; }
        const current = this.dockStoredTab(index, tabId);
        if (current === undefined || current.kind !== DesktopDockKind.FILES ||
          (current.sourceSessionId ?? this.sessionId) !== session || !this.dockTabShown(index, tabId)) { return; }
        const currentPath = this.sessionOpenInAppPath(session);
        if (!currentPath || currentPath !== targetPath ||
          !apps.some((app: DesktopOpenInAppOption): boolean => app.id === id)) { return; }
        this.workspaceOpenInAppBusy = owner;
        this.submitSessionApplication(owner, id, currentPath, remember ? origin : '').finally((): void => {
          if (this.workspaceOpenInAppBusy === owner) { this.workspaceOpenInAppBusy = undefined; }
        });
      },
      onPrepare: (): void => this.requestWorkspaceApplicationIcons(owner)
    };
  }

  private async submitSessionApplication(owner: DesktopWorkspaceData, app: string, path: string,
    choiceOrigin: string = ''): Promise<void> {
    const accepted = await owner.actions.openDirectoryInApp(app, path);
    if (this.data !== owner) { return; }
    if (accepted && choiceOrigin) {
      this.workspaceOpenInAppChoice = app;
      await saveDesktopOpenInAppChoice(this.getUIContext().getHostContext(), choiceOrigin, app);
    } else if (!accepted && this.pageActive && this.pageVisible) {
      this.getUIContext().getPromptAction().showToast({ message: desktopOpenInAppError(this.sessionMenuLanguage) });
    }
  }

  private workspaceRevealManager(apps: string[]): string {
    return apps.find((id: string): boolean => id === 'finder' || id === 'explorer' || id === 'filemanager') ?? '';
  }

  private workspaceRevealContext(owner: DesktopWorkspaceData, path: string): common.UIAbilityContext | undefined {
    if (!owner.actions.isLoopbackHost() || !path.startsWith('/')) { return undefined; }
    return this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
  }

  private async openWorkspaceLocation(owner: DesktopWorkspaceData, workspaceId: string, path: string): Promise<void> {
    if (owner !== this.data || this.workspaceOpenInAppBusy === owner) { return; }
    this.workspaceOpenInAppBusy = owner;
    try {
      const apps = await owner.actions.workspaceApplications();
      if (!this.workspaceRevealCurrent(owner, workspaceId, path)) { return; }
      const manager = this.workspaceRevealManager(apps);
      let accepted = false;
      if (manager) {
        accepted = await owner.actions.openWorkspaceInApp(manager, path);
      } else {
        const context = this.workspaceRevealContext(owner, path);
        accepted = context !== undefined && openFileLocation(context, path) === 'ok';
      }
      if (!accepted && this.workspaceRevealCurrent(owner, workspaceId, path)) {
        this.getUIContext().getPromptAction().showToast({ message: this.menuLabels().revealFailed });
      }
    } finally {
      if (this.workspaceOpenInAppBusy === owner) { this.workspaceOpenInAppBusy = undefined; }
    }
  }

  private workspaceRevealCurrent(owner: DesktopWorkspaceData, workspaceId: string, path: string): boolean {
    return owner === this.data && this.pageActive && this.pageVisible &&
      this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === workspaceId && row.path === path);
  }

  private workspaceActions(group: DesktopWorkspaceGroup): DesktopMenuEntry[] {
    const owner = this.data;
    const actions: DesktopMenuEntry[] = [];
    const labels = desktopWorkspaceMenuLabels(this.sessionMenuLanguage);
    const append = (endpoint: string, value: string, icon: Resource,
      run: (latest: DesktopWorkspaceGroup) => void, danger: boolean = false): void => {
      if (!this.workspaceRowActionAllowed(group.id, endpoint)) { return; }
      actions.push({ value: value, icon: icon, danger: danger, action: (): void => {
        if (owner === undefined || owner !== this.data || !this.pageActive || !this.pageVisible ||
          !this.workspaceRowActionAllowed(group.id, endpoint)) { return; }
        const latest = this.groups.find((row: DesktopWorkspaceGroup): boolean => row.id === group.id);
        if (latest !== undefined) { run(latest); }
      } });
    };
    append(WORKSPACE_RENAME_ENDPOINT, labels.rename, $r('app.media.dsh_dock_edit'),
      (latest: DesktopWorkspaceGroup): void => { this.showRename(latest.id, true, this.accessibilityLabel(latest.title)); });
    const apps = this.workspaceApplicationOwner === owner ? this.workspaceApplicationIds : [];
    const manager = this.workspaceRevealManager(apps);
    actions.push({
      value: apps.includes('finder') ? labels.revealInFinder : labels.reveal,
      icon: $r('app.media.dsh_reference_menu_folder_open'),
      enabled: owner !== undefined && !!group.path && (!!manager || this.workspaceRevealContext(owner, group.path) !== undefined),
      action: (): void => {
        if (owner !== undefined) { this.openWorkspaceLocation(owner, group.id, group.path); }
      }
    });
    // WebUI Menu.module.css:348-360 `.danger`：删除项文字与图标都用 state-error-primary。
    append(WORKSPACE_DELETE_ENDPOINT, labels.deleteWorkspace, $r('app.media.dsh_dock_trash'),
      (latest: DesktopWorkspaceGroup): void => { this.openWorkspaceRemoval(latest); }, true);
    return actions;
  }

  @Builder
  private WorkspaceRemovalContent(title: string, version: number) {
    DesktopWorkspaceRemovalDialog({ title: title, locale: this.sessionMenuLanguage,
      pending: this.workspaceRemovalPending,
      problem: this.workspaceRemovalProblem,
      onCancel: (): void => {
        if (version === this.workspaceRemovalVersion && !this.workspaceRemovalPending) { this.closeWorkspaceRemoval(); }
      },
      onConfirm: (): void => {
        if (version === this.workspaceRemovalVersion) { this.confirmWorkspaceRemoval(); }
      } })
  }

  private async openWorkspaceRemoval(group: DesktopWorkspaceGroup): Promise<void> {
    const owner = this.data;
    if (!this.pageActive || !this.pageVisible || owner === undefined || !group.id ||
      this.workspaceBusy || this.workspaceRemoval !== undefined ||
      !this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === group.id)) { return; }
    this.workspaceRemoval = group;
    const version = ++this.workspaceRemovalVersion;
    const title = this.accessibilityLabel(group.title);
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const dialog = await prompt.openCustomDialog({ builder: (): void => { this.WorkspaceRemovalContent(title, version); },
        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),
        isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => {
          if (version !== this.workspaceRemovalVersion || !this.workspaceRemovalPending) { action.dismiss(); }
        },
        onDidDisappear: (): void => {
          if (version === this.workspaceRemovalVersion) {
            this.workspaceRemovalDialog = -1;
            this.closeWorkspaceRemoval();
          }
        } });
      if (this.pageActive && this.data === owner && version === this.workspaceRemovalVersion) {
        this.workspaceRemovalDialog = dialog;
      } else { prompt.closeCustomDialog(dialog); }
    } catch (_) {
      if (version === this.workspaceRemovalVersion) { this.closeWorkspaceRemoval(); }
    }
  }

  private closeWorkspaceRemoval(): void {
    const dialog = this.workspaceRemovalDialog;
    if (dialog < 0 && this.workspaceRemoval === undefined) { return; }
    this.workspaceRemovalVersion++;
    this.workspaceRemovalDialog = -1;
    this.workspaceRemoval = undefined;
    this.workspaceRemovalPending = false;
    this.workspaceRemovalCommitted = false;
    this.workspaceRemovalProblem = '';
    if (dialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialog); }
  }

  private async confirmWorkspaceRemoval(): Promise<void> {
    const owner = this.data;
    const target = this.workspaceRemoval;
    if (!this.pageActive || !this.pageVisible || owner === undefined || target === undefined ||
      this.workspaceRemovalPending || this.workspaceBusy) { return; }
    this.workspaceRemovalPending = true;
    this.workspaceRemovalProblem = '';
    const version = this.workspaceRemovalVersion;
    let problem: ResourceStr = '';
    try {
      problem = await owner.manage(WORKSPACE_DELETE_ENDPOINT, { 'workspaceId': target.id });
    } catch (_) { problem = $r('app.string.desktop_workspace_removal_error'); }
    if (this.data !== owner || version !== this.workspaceRemovalVersion || !this.pageActive) { return; }
    if (problem) {
      this.workspaceRemovalPending = false;
      this.workspaceRemovalProblem = problem;
      return;
    }
    this.workspaceRemovalCommitted = true;
    this.settleWorkspaceRemoval();
  }

  private settleWorkspaceRemoval(): void {
    const target = this.workspaceRemoval;
    if (!this.workspaceRemovalCommitted || target === undefined ||
      this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === target.id)) { return; }
    const version = this.workspaceRemovalVersion;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (version === this.workspaceRemovalVersion &&
        !this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === target.id)) {
        this.closeWorkspaceRemoval();
      }
    }));
  }

  private sessionActions(session: SessionListItem, header: boolean = false): DesktopMenuEntry[] {
    const actions: DesktopMenuEntry[] = [];
    const owner = this.data;
    const labels = desktopWorkspaceMenuLabels(this.sessionMenuLanguage);
    const archived = this.archivedIds.has(session.id);
    const append = (endpoint: string, item: DesktopMenuEntry): void => {
      if (!this.sessionRowActionAllowed(session.id, endpoint)) { return; }
      const invoke = item.action;
      item.action = (): void => {
        if (this.sessionActionCurrent(owner, session.id, endpoint) && this.archivedIds.has(session.id) === archived) {
          invoke?.();
        }
      };
      actions.push(item);
    };
    const pinned = this.pinned.includes(session.id);
    const unread = this.unreadSession(session.id) !== undefined;
    if (!archived) {
      if (!header) {
        actions.push({ value: labels.openAside, icon: $r('app.media.sidebar_toggle'),
          enabled: !!this.sessionId && session.id !== this.sessionId,
          action: (): void => { this.showDockChat({ id: session.id, subagent: desktopSubagentFromSummary(session) }, session.title); } });
      }
      append(this.sessionRowPinEndpoint(session.id), { value: pinned ? labels.unpin : labels.pin,
        icon: pinned ? $r('app.media.dsh_session_pin_fill') : $r('app.media.dsh_session_pin_outline'), action: (): void => {
          this.activateSessionRowAction(session, pinned ? WORKSPACE_UNPIN_SESSION_ENDPOINT : WORKSPACE_PIN_SESSION_ENDPOINT);
        } });
    }
    append(SESSION_RENAME_ENDPOINT, { value: labels.rename, icon: $r('app.media.dsh_dock_edit'),
      action: (): void => { this.showRename(session.id, false, sessionListStoredTitle(session)); } });
    if (!archived) {
      append(SESSION_STATUS_MARK_ENDPOINT, { value: unread ? labels.markRead : labels.markUnread,
        enabled: this.readingReady,
        icon: unread ? $r('app.media.dsh_session_mail_read_outline') : $r('app.media.dsh_session_mail_unread_outline'),
        action: (): void => { this.markReading(session.id, !unread); } });
    }
    append(SESSION_FORK_ENDPOINT, { value: labels.fork, icon: $r('app.media.dsh_session_branch_outline'),
      action: (): void => { this.forkFrom(session.id); } });
    // WebUI context-menus.tsx:73/81 `separatorBefore`：copy id 与归档各自起一组。
    actions.push({ value: labels.copyId, icon: $r('app.media.dsh_session_copy'), separatorBefore: true,
      action: (): void => { this.copySessionId(session.id); } });
    if (archived) {
      append(WORKSPACE_UNARCHIVE_SESSION_ENDPOINT, { value: labels.unarchive, separatorBefore: true,
        icon: $r('app.media.dsh_session_unarchive_outline'),
        action: (): void => { this.restoreSession(session.id); } });
    } else {
      append(WORKSPACE_ARCHIVE_SESSION_ENDPOINT, { value: labels.archive, separatorBefore: true,
        icon: $r('app.media.dsh_session_archive_outline'),
        action: (): void => { this.archiveSession(session.id, this.accessibilityLabel(this.sessionLabel(session))); } });
    }
    return actions;
  }

  private sessionTitleActions(id: string): DesktopMenuEntry[] {
    const session = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id && !row.blank);
    return session === undefined ? [] : this.sessionActions(session, true);
  }

  private async archiveSession(id: string, title: string, stop: boolean = false): Promise<void> {
    const data = this.data;
    if (data === undefined || !this.sessionRowActionAllowed(id, WORKSPACE_ARCHIVE_SESSION_ENDPOINT) ||
      this.workspaceBusy || (stop ? this.archiveRequest?.id !== id :
      this.archiveRequest !== undefined)) { return; }
    this.workspaceBusy = true;
    this.archiveProblem = '';
    const body: Record<string, Object> = { 'sessionId': id };
    if (stop) { body['stopActivity'] = true; }
    const result = await data.actions.call(WORKSPACE_ARCHIVE_SESSION_ENDPOINT, body);
    if (this.data !== data || !this.pageActive) { return; }
    this.workspaceBusy = false;
    if (result.ok) {
      this.closeArchiveConfirmation();
      this.showArchiveNotice(id, stop);
    } else if (!stop && result.error?.code === 'workspace/session-active') {
      this.archiveRequest = { id: id, title: title, activity: desktopArchiveActivity(result.error.details, id) };
      this.openArchiveConfirmation();
    } else {
      const problem = result.error?.message || this.menuLabels().archiveFailed;
      if (stop) { this.archiveProblem = problem; }
      else { this.getUIContext().getPromptAction().showToast({ message: problem }); }
    }
  }

  @Builder
  private ArchiveConfirmationContent(request: DesktopArchiveRequest) {
    DesktopArchiveDialog({ title: request.title, activity: request.activity, busy: this.workspaceBusy,
      problem: this.archiveProblem, onClose: (): void => { this.closeArchiveConfirmation(); },
      onConfirm: (): void => { this.archiveSession(request.id, request.title, true); } })
  }

  private async openArchiveConfirmation(): Promise<void> {
    const request = this.archiveRequest;
    if (request === undefined) { return; }
    const version = ++this.archiveDialogVersion;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.ArchiveConfirmationContent(request); },
        alignment: DialogAlignment.Center,
        width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),
        cornerRadius: 28,
        autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => { if (!this.workspaceBusy) { action.dismiss(); } },
        onDidDisappear: (): void => {
          if (version === this.archiveDialogVersion) {
            this.archiveDialog = -1;
            this.archiveRequest = undefined;
            this.archiveDialogVersion++;
          }
        }
      });
      if (this.pageActive && version === this.archiveDialogVersion) { this.archiveDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.archiveDialogVersion) {
        this.archiveRequest = undefined;
        prompt.showToast({ message: this.menuLabels().archiveConfirmFailed });
      }
    }
  }

  private closeArchiveConfirmation(): void {
    const dialog = this.archiveDialog;
    this.archiveDialog = -1;
    this.archiveDialogVersion++;
    this.archiveRequest = undefined;
    this.archiveProblem = '';
    if (dialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialog); }
  }

  private async restoreSession(id: string): Promise<void> {
    if (this.sessionRowActionAllowed(id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT) &&
      await this.manage(WORKSPACE_UNARCHIVE_SESSION_ENDPOINT, { 'sessionId': id })) {
      if (this.archiveNotice?.id === id) { this.dismissArchiveNotice(); }
    }
  }

  private setArchiveFilter(filter: DesktopArchiveFilter, sessionId: string = ''): void {
    this.setSidebarCollapsedNow(false);
    this.archiveFilter = filter;
    const group = sessionId ? this.groups.find((item: DesktopWorkspaceGroup): boolean =>
      item.sessions.some((row: SessionListItem): boolean => row.id === sessionId)) : undefined;
    if (group !== undefined) { this.revealWorkspace(group.id); }
    this.filterGroups();
    this.syncArchivedAccess();
    this.saveSidebarView();
  }

  private sessionActionCurrent(data: DesktopWorkspaceData | undefined, id: string, endpoint: string): boolean {
    return data !== undefined && data === this.data && this.pageActive && this.pageVisible &&
      this.sessionRowActionAllowed(id, endpoint);
  }

  private mainComposerActionGuard(data: DesktopWorkspaceData | undefined, session: string):
    (id: string, endpoint: string) => boolean {
    const epoch = this.draftFenceEpoch;
    return (id: string, endpoint: string): boolean => epoch === this.draftFenceEpoch && id === session &&
      this.sessionId === id && this.chat?.sessionId === id && this.panel === 'session' &&
      this.sessionActionCurrent(data, id, endpoint);
  }

  private clearArchivedAccess(): void {
    this.withdrawExternalDirectory();
    this.archivedAccessGeneration++;
    const stop = this.stopArchivedAccess;
    this.stopArchivedAccess = undefined;
    stop?.();
    if (this.archivedAccessTimer >= 0) { clearTimeout(this.archivedAccessTimer); this.archivedAccessTimer = -1; }
    this.sessionRowAccessRequested = false;
    this.sessionRowFocusRevision++;
    this.workspaceRowFocusRevision++;
    this.sidebarContextKeys.clear();
    this.sidebarRowHold = undefined;
    this.sidebarRowClick = undefined;
    this.closeSidebarRowContext();
    if (this.hoveredSessionRow) { this.hoveredSessionRow = ''; }
    if (this.focusedSessionRow) { this.focusedSessionRow = ''; }
    if (this.menuSessionRow) { this.menuSessionRow = ''; }
    if (this.hoveredWorkspaceRow) { this.hoveredWorkspaceRow = ''; }
    if (this.focusedWorkspaceRow) { this.focusedWorkspaceRow = ''; }
    if (this.menuWorkspaceRow) { this.menuWorkspaceRow = ''; }
    if (this.sessionRowAccess.reset()) { this.archivedAccessRevision++; }
    // Pausing (hide, host switch, teardown) is not a revoke: it must not retire an
    // operation that is sitting in the system chooser right now. A host switch
    // still invalidates it through the scope owner.
    this.directoryAccessGranted = false;
  }

  private syncArchivedAccess(): void {
    const data = this.data;
    if (!this.pageActive || !this.pageVisible || data === undefined) {
      this.clearArchivedAccess();
      return;
    }
    // The access stream follows the mux, not the workspace list: the directory
    // grant must already be readable while the first baseline is still loading.
    // Nothing is opened before the mux exists, so a connecting host is not polled.
    if (!data.linkAvailable()) { return; }
    if (this.stopArchivedAccess !== undefined || this.archivedAccessTimer >= 0) { return; }
    const generation = ++this.archivedAccessGeneration;
    const current = (): boolean => generation === this.archivedAccessGeneration && this.data === data &&
      this.pageActive && this.pageVisible;
    const ended = (): void => {
      if (!current()) { return; }
      this.archivedAccessGeneration++;
      this.stopArchivedAccess = undefined;
      this.withdrawExternalDirectory();
      if (this.sessionRowAccess.unavailable()) { this.archivedAccessRevision++; }
      this.refreshDirectoryAccess();
      // Grant baseline changed: the send gate must be re-derived, not assumed.
      this.syncDraftSend();
      // A break while the mux itself is gone is retried by the link watch, not by
      // a timer, so a host that stays offline is never polled every 2 s.
      if (!data.linkAvailable()) { return; }
      this.archivedAccessTimer = setTimeout((): void => {
        this.archivedAccessTimer = -1;
        this.syncArchivedAccess();
      }, 2000);
    };
    const stop = data.actions.watchRemoteAccess({
      onItem: (frame: Object): void => {
        if (!current()) { return; }
        // Only this generation's owner baseline. Per-action grants never confer this identity.
        this.withdrawExternalDirectory();
        this.externalDirectoryOwner = data.linkAvailable() && getString(frame, 'type') === 'baseline' &&
          getBoolean(frame, 'owner') === true && Object.keys(frame).length === 2;
        if (this.externalDirectoryOwner) { this.checkSecurityCenter(); this.syncChatImport(); }
        if (this.sessionRowAccess.observe(frame)) {
          this.archivedAccessRevision++;
          this.refreshDirectoryAccess();
          this.syncDraftSend();
        }
      },
      onError: ended, onEnd: ended
    });
    if (!current()) { stop?.(); return; }
    this.stopArchivedAccess = stop;
    if (stop === undefined) { ended(); }
  }

  /** The local authority, current owner-only baseline and authenticated mux must agree. */
  private authenticatedLocalOwner(): boolean {
    return this.pageActive && this.pageVisible && this.ready && !this.hostError && this.externalDirectoryOwner &&
      this.shellStorageProfile() === 'local' && this.data?.matchesDirectoryConnection(this.hostUrl) === true;
  }

  private resetSecurityCenter(): void {
    clearTimeout(this.securityRetry);
    this.securityProbe?.cancel();
    this.securityProbe = undefined;
    this.securityHealthy = false;
    this.securityVisit = 0;
    clearTimeout(this.securityFocusTimer);
  }

  private checkSecurityCenter(allowRetry: boolean = true): void {
    const data = this.data;
    if (!this.authenticatedLocalOwner() || data === undefined) { return; }
    if (this.securityProbe !== undefined) { return; }
    const probe = new RpcCancellation();
    this.securityProbe = probe;
    const launch = this.hostUrl;
    data.securityCenterAvailable(launch, probe).then((ok: boolean): void => {
      if (this.securityProbe !== probe || probe.cancelled || data !== this.data || launch !== this.hostUrl) { return; }
      this.securityHealthy = ok && this.authenticatedLocalOwner();
      if (this.startupOwnerPending && (ok || !allowRetry)) { this.startupOwnerPending = false; }
      if (!ok && allowRetry && this.authenticatedLocalOwner()) {
        // The owner's baseline can precede the route. Retry once, never while hidden.
        this.securityRetry = setTimeout((): void => {
          if (this.securityProbe !== probe || probe.cancelled || data !== this.data || launch !== this.hostUrl) { return; }
          this.securityProbe = undefined;
          this.checkSecurityCenter(false);
        }, 1500);
      }
    });
  }

  private securityCenterCurrent(visit: number): boolean {
    return visit > 0 && visit === this.securityVisit && this.securityHealthy && this.authenticatedLocalOwner() &&
      !this.accountOnboarding.visible && !this.settingsOpen && !this.externalDirectoryVisit && !this.switching;
  }

  private openSecurityCenter(): void {
    if (this.securityVisit || !this.securityHealthy || !this.authenticatedLocalOwner() || !this.workspaceShortcutsAvailable() ||
      !this.readingFocused || this.sidebarRootSlotReady || this.pluginShellVisible() || this.switching ||
      this.accountOnboarding.visible || this.sidebarRowContext !== undefined) { return; }
    clearTimeout(this.securityFocusTimer);
    this.securityVisit = ++this.securitySerial;
  }

  private closeSecurityCenter(visit: number): void {
    if (!visit || visit !== this.securityVisit) { return; }
    this.securityVisit = 0;
    this.securityFocusTimer = setTimeout((): void => {
      if (this.securitySerial !== visit || this.securityVisit || !this.securityHealthy || !this.authenticatedLocalOwner() ||
        !this.readingFocused || this.settingsOpen || this.externalDirectoryVisit || this.accountOnboarding.visible) { return; }
      try { this.getUIContext().getFocusController().requestFocus('desktopSecurityCenterLauncher'); } catch (_) {}
    }, 60);
    this.scheduleSettingsOverlayPrewarm();
  }

  @Builder
  private SidebarSecurityCenter() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        Row() {
          Image($r('app.media.dsh_security_center')).width(17).height(17).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')
        }.width(18).height(18).justifyContent(FlexAlign.Center)
        if (!this.sidebarCollapsed) {
          Text($r('app.string.desktop_sidebar_security_center')).fontSize(Fs.COMPACT).fontWeight(600)
            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }
    }.id('desktopSecurityCenterLauncher').height(36).width('100%').borderRadius(Radius.S)
      .margin({ top: this.sidebarCollapsed ? 4 : 2 }).padding({ left: this.sidebarCollapsed ? 0 : 12, right: this.sidebarCollapsed ? 0 : 12 })
      .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start)
      .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
      .accessibilityText($r('app.string.desktop_sidebar_security_center')).enabled(!this.switching)
      .backgroundColor(this.hoveredChromeButton === 'securityCenter' ? $r('app.color.desktop_security_center_hover') : Color.Transparent)
      .onHover((hovered: boolean): void => { this.chromeHover('securityCenter', hovered); })
      .onDisAppear((): void => { this.chromeHover('securityCenter', false); })
      .onClick((): void => { this.openSecurityCenter(); })
  }

  private externalDirectoryOpen(): boolean {
    return this.externalDirectoryVisit > 0 && this.externalDirectoryCurrent(this.externalDirectoryVisit);
  }

  // The sidebar and workspace.add share one entry. The landing picker keeps its own adoption callback.
  private requestWorkspaceAdd(): void {
    if (this.externalDirectoryVisit > 0 || this.workspaceBusy || this.pendingWorkspaceOpen !== undefined ||
      this.workspaceFolderErrorScope !== undefined || !this.readingFocused || this.settingsOpen) { return; }
    if (this.externalDirectoryAvailable()) {
      if (this.searchOpen || this.accountOnboarding.visible || this.accountDialog >= 0 ||
        this.inspectorRequested || this.shortcutsOpen || this.renameOpen || this.pluginShellTarget) { return; }
      this.openExternalDirectory();
    } else if (this.directoryAccessAllowed()) { this.addWorkspace(); }
  }

  private openExternalDirectory(): void {
    if (!this.externalDirectoryAvailable() || !this.readingFocused) { return; }
    this.externalDirectoryReturnFocus = EXTERNAL_DIRECTORY_TRIGGER_ID;
    this.externalDirectoryVisit = ++this.externalDirectorySerial;
  }

  private closeExternalDirectory(): void {
    if (this.externalDirectoryVisit > 0) {
      this.externalDirectoryVisit = 0;
      this.restoreExternalDirectoryFocus();
      // R40-1：更高模态（外部目录）关闭后补排空闲预热，避免 timer 被资格拒绝后漏排。
      this.prewarmTimingLog('prewarm.opportunity', 'reason=external-dir-closed');
      this.scheduleSettingsOverlayPrewarm();
    }
  }

  /** 外部目录模态关闭后把焦点还给打开它的按钮（模态打开期间底层已 enabled(false)/no-hide-descendants）。 */
  private restoreExternalDirectoryFocus(): void {
    this.landingDirectoryScope = undefined;
    const target: string = this.externalDirectoryReturnFocus;
    this.externalDirectoryReturnFocus = '';
    if (!target) { return; }
    if (this.externalDirectoryFocusTimer >= 0) { clearTimeout(this.externalDirectoryFocusTimer); }
    this.externalDirectoryFocusTimer = setTimeout((): void => {
      this.externalDirectoryFocusTimer = -1;
      if (!this.pageActive || !this.pageVisible || !this.readingFocused || this.externalDirectoryVisit > 0 ||
        this.settingsOpen || this.accountOnboarding.visible || this.accountDialog >= 0 || this.shortcutsOpen ||
        this.renameOpen || this.searchOpen || this.pluginShellVisible()) { return; }
      try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
    }, 60);
  }

  private withdrawExternalDirectory(): void {
    this.resetSecurityCenter();
    this.externalDirectoryOwner = false;
    this.syncChatImport();
    this.closeExternalDirectory();
  }

  private externalDirectoryAvailable(): boolean {
    return this.startupMainWindow && this.pageActive && this.pageVisible && this.ready && !this.hostError &&
      this.externalDirectoryOwner && this.externalDirectoryHost.length > 0 && !this.directoryHostOrigin &&
      this.hostUrl.startsWith(this.externalDirectoryHost + '/?token=') &&
      this.hostUrl === AppStorage.get<string>('dshHostLaunchUrl') &&
      this.data?.matchesDirectoryConnection(this.hostUrl) === true;
  }

  private externalDirectoryCurrent(visit: number): boolean {
    return visit > 0 && visit === this.externalDirectoryVisit && this.readingFocused &&
      !this.settingsOpen && !this.accountOnboarding.visible && this.accountDialog < 0 &&
      !this.inspectorRequested && !this.searchOpen && !this.shortcutsOpen && !this.renameOpen &&
      !this.pluginShellTarget && this.externalDirectoryAvailable();
  }

  private directoryAccessAllowed(): boolean {
    return this.directoryHostOrigin.length > 0 && desktopLocalDirectoryHost(this.hostUrl) &&
      this.archivedAccessRevision > 0 && this.sessionRowAccess.allowsDirectoryPicker();
  }

  /** Revocation invalidates pending local picks, including across a subsequent re-grant. */
  private refreshDirectoryAccess(): void {
    if (this.securityProbe && !this.authenticatedLocalOwner()) { this.resetSecurityCenter(); }
    else if (!this.securityProbe && this.externalDirectoryOwner) { this.checkSecurityCenter(); }
    const granted = this.directoryAccessAllowed();
    const revoked = this.directoryAccessGranted && !granted;
    this.directoryAccessGranted = granted;
    if (revoked) { this.directoryAccessGeneration++; }
    if (this.settingsOpen) { this.syncChatImport(); }
  }

  private requestSessionRowAccess(): void {
    if (this.sessionRowAccessRequested) { return; }
    this.sessionRowAccessRequested = true;
    this.syncArchivedAccess();
  }

  private sessionRowActionAllowed(id: string, endpoint: string): boolean {
    return this.archivedAccessRevision > 0 && this.sessionRowAccess.allows(id, endpoint);
  }

  private workspaceRowActionAllowed(id: string, endpoint: string): boolean {
    return this.archivedAccessRevision > 0 && this.sessionRowAccess.allowsWorkspace(id, endpoint);
  }

  /**
   * Row-visibility decision shared by the session, archived and workspace row
   * ends; the pure part lives in DesktopSidebarRowReveal so the CSS contract is
   * readable in one place.
   */
  private sessionRowReveal(session: SessionListItem, archived: boolean): DesktopSidebarRowReveal {
    const pinned = this.pinned;
    const pending = this.sidebarPending;
    const cached: DesktopSidebarRowReveal | undefined = this.revealCacheValue;
    if (cached !== undefined && this.revealCacheId === session.id && this.revealCacheArchived === archived &&
        this.revealCacheBlank === session.blank && this.revealCacheHoverPointer === this.hoverPointer &&
        this.revealCacheHovered === this.hoveredSessionRow && this.revealCacheFocused === this.focusedSessionRow &&
        this.revealCacheKeyboard === this.keyboardModality && this.revealCacheMenu === this.menuSessionRow &&
        this.revealCacheHoverCard === this.hoverCardSessionId &&
        this.revealCachePinned === pinned && this.revealCachePending === pending &&
        this.revealCacheAccess === this.archivedAccessRevision) {
      return cached;
    }
    const baseCache: Map<string, DesktopWorkspaceRevealBase> | undefined = this.revealBaseCache;
    if (baseCache !== undefined) {
      if (!this.revealBaseValid || this.revealBasePinned !== pinned || this.revealBasePending !== pending ||
        this.revealBaseAccess !== this.archivedAccessRevision || this.revealBaseHoverPointer !== this.hoverPointer) {
        baseCache.clear();
        this.revealBaseValid = true;
        this.revealBasePinned = pinned;
        this.revealBasePending = pending;
        this.revealBaseAccess = this.archivedAccessRevision;
        this.revealBaseHoverPointer = this.hoverPointer;
      }
    }
    const baseKey: string = session.id + (archived ? '\u0001a' : '\u0001l');
    let base: DesktopWorkspaceRevealBase | undefined = baseCache !== undefined ? baseCache.get(baseKey) : undefined;
    if (base === undefined || base.blank !== session.blank) {
      base = {
        hoverCapable: this.hoverPointer,
        pinned: pinned.includes(session.id),
        archived: archived,
        blank: session.blank,
        trailingStatus: !archived && pending.has(session.id),
        pinActionAllowed: this.sessionRowActionAllowed(session.id, this.sessionRowPinEndpoint(session.id)),
        archiveActionAllowed: this.sessionRowActionAllowed(session.id, WORKSPACE_ARCHIVE_SESSION_ENDPOINT),
        restoreActionAllowed: this.sessionRowActionAllowed(session.id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT)
      };
      if (baseCache !== undefined) { baseCache.set(baseKey, base); }
    }
    const resolved: DesktopWorkspaceRevealBase = base;
    const reveal = desktopSidebarRowReveal({
      hoverCapable: resolved.hoverCapable,
      hovered: this.hoveredSessionRow === session.id,
      keyboardFocused: this.keyboardModality && this.focusedSessionRow === session.id,
      menuOpen: this.menuSessionRow === session.id,
      pinned: resolved.pinned,
      archived: resolved.archived,
      blank: resolved.blank,
      trailingStatus: resolved.trailingStatus,
      pinActionAllowed: resolved.pinActionAllowed,
      archiveActionAllowed: resolved.archiveActionAllowed,
      restoreActionAllowed: resolved.restoreActionAllowed
    });
    this.revealCacheValue = reveal;
    this.revealCacheId = session.id;
    this.revealCacheArchived = archived;
    this.revealCacheBlank = session.blank;
    this.revealCacheHoverPointer = this.hoverPointer;
    this.revealCacheHovered = this.hoveredSessionRow;
    this.revealCacheFocused = this.focusedSessionRow;
    this.revealCacheKeyboard = this.keyboardModality;
    this.revealCacheMenu = this.menuSessionRow;
    this.revealCacheHoverCard = this.hoverCardSessionId;
    this.revealCachePinned = pinned;
    this.revealCachePending = pending;
    this.revealCacheAccess = this.archivedAccessRevision;
    return reveal;
  }

  /**
   * 逐会话行动作槽（`sidebar.workspaces.session.row.action`）是否允许在本行挂投影层。
   *
   * 【四道闸门】① 真实注册：预检命中才允许挂，未注册时调用点整块不实例化（布局零变化）；
   * ② 归档行 / 占位行禁用（原版这两类行没有动作条语义）；③ 宿主页地址非空；
   * ④ 只有本行**正被悬停 / 键盘聚焦 / 菜单展开**时才挂——避免每个会话行常驻一块 ArkWeb，
   * 指针移开即卸载，ArkWeb 与 ArkWeb 里的锚点随行状态一起回收。
   *
   * 【为什么不用 reveal.showActions】无 hover 设备下它恒为真，会让每个会话行都常驻一块
   * ArkWeb；这里坚持逐行状态判断，触屏仍走原生「更多」菜单。
   */
  private sessionRowActionSlotReady(session: SessionListItem, archived: boolean): boolean {
    if (archived || session.blank || session.id.length === 0) { return false; }
    if (this.hostUrl.length === 0) { return false; }
    if (!this.sidebarSlotHit('sidebar.workspaces.session.row.action')) { return false; }
    const hovered: boolean = this.hoveredSessionRow === session.id;
    const keyboardFocused: boolean = this.keyboardModality && this.focusedSessionRow === session.id;
    return hovered || keyboardFocused || this.menuSessionRow === session.id;
  }

  /**
   * 行首 leading 常驻槽是否允许在本行挂投影层（对齐原版 Rows.tsx :646-649）：
   * archived / blank 不渲染；行自带状态点（待批 / 运行 / 未读 / 日程）时让位，
   * 不挂 leading。条件与 `SidebarSessionDot` 同一组判定，保证二者互占同一标记格。
   */
  private sessionRowLeadingSlotReady(session: SessionListItem, archived: boolean): boolean {
    if (archived || session.blank || session.id.length === 0) { return false; }
    if (this.hostUrl.length === 0) { return false; }
    if (!this.sidebarSlotHit('sidebar.session.row.leading')) { return false; }
    if (this.sidebarPending.has(session.id)) { return false; }
    const live: SessionListItem = this.sidebarLiveSession(session);
    if (live.running || this.runningSidebarChildren.has(session.id)) { return false; }
    if (this.unreadSession(session.id) !== undefined) { return false; }
    if (this.scheduleSessionTaskCount(session.id) > 0) { return false; }
    return true;
  }

  /**
   * 行尾 trailing 常驻槽是否允许在本行挂投影层（对齐原版 Rows.tsx :661-671）：
   * 仅 blank 不渲染；archived 行仍按原版保留 trailing 位，位置在相对时间之后、置顶之前。
   */
  private sessionRowTrailingSlotReady(session: SessionListItem): boolean {
    if (session.blank || session.id.length === 0) { return false; }
    if (this.hostUrl.length === 0) { return false; }
    return this.sidebarSlotHit('sidebar.session.row.trailing');
  }

  /** Selection/hover fill; no-hover rows stay unhighlighted although their actions are permanent. */
  private sessionRowHighlighted(id: string): boolean {
    const pressed: boolean = this.pressedSessionRow.length > 0 && this.pressedSessionRow === id;
    return this.hoveredSessionRow === id || pressed || this.menuSessionRow === id || this.sidebarRowContextMatches(false, id) ||
      (this.keyboardModality && this.focusedSessionRow === id);
  }

  /**
   * WebUI `Rows.tsx` 的 `ProjectRow`：`active = containsCurrentDescendant ||
   * (expanded && containsCurrent)`，只给「当前会话所在工作区」的文件夹图标上品牌色
   * （`Rows.module.css:151-153` 的 `.folderActive`）。
   */
  private workspaceContainsCurrent(id: string): boolean {
    if (!id) { return false; }
    const groups = this.groups;
    const index = this.workspacePositions.get(id);
    if (index === undefined || groups[index]?.id !== id || groups[index].sessions.length === 0) { return false; }
    const selected = this.sessionId;
    // workbenchSessionId() can publish a retained seed. Preserve the original short circuit.
    let displayed: string | undefined = undefined;
    for (const session of groups[index].sessions) {
      if (session.id === selected) { return true; }
      if (!session.id) { continue; }
      if (displayed === undefined) { displayed = this.workbenchSessionId(); }
      if (session.id === displayed) { return true; }
    }
    return false;
  }

  private sameArchivedIds(ids: string[]): boolean {
    const current = this.archivedIds;
    if (ids.length !== current.size) { return false; }
    let index: number = 0;
    let equal: boolean = true;
    current.forEach((id: string): void => {
      if (ids[index++] !== id) { equal = false; }
    });
    return equal;
  }

  /** WebUI 标题跑马灯只在行悬停或该行菜单展开时跑（`useHoverMarquee(..., { hold: menuOpen })`）。 */
  private sessionTitleMarquee(id: string): boolean {
    return this.hoveredSessionRow === id || this.menuSessionRow === id ||
      this.sidebarRowContextMatches(false, id);
  }

  /** 行内图标靶的悬停色：WebUI `.iconButton:hover` 只把图标从 tertiary 改成 primary。 */
  private rowIconHovered(id: string): boolean {
    return this.hoveredChromeButton === id;
  }

  private workspaceRowActionsVisible(group: DesktopWorkspaceGroup): boolean {
    return desktopWorkspaceRowActionsVisible({
      hoverCapable: this.hoverPointer,
      hovered: this.hoveredWorkspaceRow === group.id,
      keyboardFocused: this.keyboardModality && this.focusedWorkspaceRow === group.id,
      menuOpen: this.menuWorkspaceRow === group.id || this.sidebarRowContextMatches(true, group.id),
      expanded: this.isExpanded(group.id),
      hasActions: !!group.id
    });
  }

  /** WebUI `.projectRow:hover / .menuOpen` 共用的整行 interactive-bg-hover wash（原生含键盘焦点/按下）。 */
  private workspaceRowFilled(id: string): boolean {
    const pressed: boolean = this.pressedWorkspaceRow.length > 0 && this.pressedWorkspaceRow === id;
    return this.hoveredWorkspaceRow === id || pressed || this.focusedWorkspaceRow === id ||
      this.menuWorkspaceRow === id || this.sidebarRowContextMatches(true, id);
  }

  /**
   * WebUI `@media (hover:hover)`：`.projectRow:hover .chevron{display:inline-flex}` 且
   * `.projectRow:hover .folder{display:none}`——同一个 16×16 图标槽在悬停时由文件夹换成展开箭头。
   * 触屏没有 hover（`hoverPointer` 为假），保持文件夹。
   */
  private workspaceRowShowsChevron(group: DesktopWorkspaceGroup): boolean {
    return this.hoverPointer && this.hoveredWorkspaceRow === group.id;
  }

  /**
   * 工作区行的展开 / 折叠：图标按钮与标题按钮共用同一口径。
   * 未就绪时只切种子态（`toggleSeedWorkspace`），不再让点击落空。
   */
  private toggleWorkspaceEntry(id: string): void {
    if (!this.ready) { this.toggleSeedWorkspace(id); return; }
    this.toggleWorkspace(id);
  }

  private workspaceRowHover(id: string, hovered: boolean): void {
    if (!id) { return; }
    if (hovered) {
      if (this.hoveredWorkspaceRow !== id) { this.hoveredWorkspaceRow = id; }
      this.requestSessionRowAccess();
      this.requestWorkspaceApplications();
    } else if (this.hoveredWorkspaceRow === id) {
      this.hoveredWorkspaceRow = '';
      if (this.pressedWorkspaceRow === id) { this.pressedWorkspaceRow = ''; }
    }
  }

  /**
   * 整行按下态：按下即铺满整行底色（含右侧更多 / 新建），松开或离开行时清掉。
   * 各按钮自己关掉 stateEffect，避免只有标题那一段变深。
   */
  private workspaceRowPress(id: string, down: boolean): void {
    if (!id) { return; }
    if (down) { this.pressedWorkspaceRow = id; return; }
    if (this.pressedWorkspaceRow === id) { this.pressedWorkspaceRow = ''; }
  }

  /** Keyboard focus in the row body or one of its own buttons keeps the strip revealed. */
  private workspaceRowFocus(id: string, focused: boolean): void {
    if (!id) { return; }
    if (!focused && this.focusedWorkspaceRow !== id) { return; }
    const revision = ++this.workspaceRowFocusRevision;
    if (focused) {
      if (this.sidebarFocusAtKeyDown !== undefined && this.sidebarFocusAtKeyDown !== id) {
        this.sidebarFocusAtKeyDown = undefined;
        this.keyboardModality = true;
      }
      this.focusedWorkspaceRow = id;
      this.requestSessionRowAccess();
      return;
    }
    // Let focus move from the row body to its menu or new-session button before
    // the strip is withdrawn; the revision drops a stale frame callback.
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (revision === this.workspaceRowFocusRevision) { this.focusedWorkspaceRow = ''; }
    }));
  }

  private noteKeyboardModality(event: KeyEvent): void {
    if (event.type !== KeyType.Down) { return; }
    this.dockTabFocusContinuation++;
    this.sidebarFocusAtKeyDown = this.focusedSessionRow;
    const key = event.keyCode;
    if (key === KeyCode.KEYCODE_TAB || key === KeyCode.KEYCODE_MOVE_HOME || key === KeyCode.KEYCODE_MOVE_END ||
      key === KeyCode.KEYCODE_PAGE_UP || key === KeyCode.KEYCODE_PAGE_DOWN ||
      key === KeyCode.KEYCODE_DPAD_UP || key === KeyCode.KEYCODE_DPAD_DOWN ||
      key === KeyCode.KEYCODE_DPAD_LEFT || key === KeyCode.KEYCODE_DPAD_RIGHT) {
      this.keyboardModality = true;
      this.cancelSidebarRowRestore();
    }
  }

  private notePointerModality(): void {
    this.dockTabFocusContinuation++;
    // Keep physical focus so a later navigation key can reveal the same focused row.
    this.sidebarFocusAtKeyDown = undefined;
    this.keyboardModality = false;
    // A real press supersedes any pending Back restore, even on the same anchor.
    this.cancelSidebarRowRestore();
  }

  private sessionRowHover(id: string, hovered: boolean): void {
    if (hovered) {
      if (this.hoveredSessionRow !== id) { this.hoveredSessionRow = id; }
      this.holdRowProjection(id);
      this.requestSessionRowAccess();
    } else if (this.hoveredSessionRow === id) {
      this.hoveredSessionRow = '';
      this.releaseSessionHoverCard(id);
      if (this.pressedSessionRow === id) { this.pressedSessionRow = ''; }
      this.releaseRowProjectionSoon();
    }
  }

  /** 会话行按下态：按下即铺满整行，松开或离开行时清掉（与工作区行同一口径）。 */
  private sessionRowPress(id: string, down: boolean): void {
    if (!id) { return; }
    if (down) { this.pressedSessionRow = id; return; }
    if (this.pressedSessionRow === id) { this.pressedSessionRow = ''; }
  }

  private sessionRowFocus(id: string, focused: boolean): void {
    if (!focused && this.focusedSessionRow !== id) { return; }
    const revision = ++this.sessionRowFocusRevision;
    if (focused) {
      if (this.sidebarFocusAtKeyDown !== undefined && this.sidebarFocusAtKeyDown !== id) {
        this.sidebarFocusAtKeyDown = undefined;
        this.keyboardModality = true;
      }
      this.focusedSessionRow = id;
      this.holdRowProjection(id);
      this.requestSessionRowAccess();
      return;
    }
    // Let focus move between the title, menu and quick buttons before removing the controls.
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (revision === this.sessionRowFocusRevision) {
        this.focusedSessionRow = '';
        this.releaseRowProjectionSoon();
      }
    }));
  }

  private sidebarRowMenuId(workspace: boolean, id: string): string {
    return (workspace ? 'desktopWorkspaceMenu-' : 'desktopSessionMenu-') + id;
  }

  private sidebarRowMenuShown(workspace: boolean, id: string, anchor: string): boolean {
    const context = this.sidebarRowContext;
    return context !== undefined && context.workspace === workspace && context.id === id && context.anchor === anchor;
  }

  private sidebarRowMenuItemId(index: number): string {
    const context = this.sidebarRowContext;
    return 'desktopSidebarMenuItem-' + (context === undefined ? 0 : context.serial) + '-' + index;
  }

  /** requestFocus returns void and throws when rejected, so report success to the caller. */
  private requestSidebarRowFocus(key: string): boolean {
    if (!key) { return false; }
    try {
      this.getUIContext().getFocusController().requestFocus(key);
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * A pointer-opened popup focuses its first enabled item but leaves focus inactive, so the
   * framework consumes the first ArrowDown. Hold keyboard-active focus with autoInactive off
   * for this serial only; a late callback for a superseded serial cannot activate a newer popup.
   */
  private activateSidebarRowKeyboard(context: DesktopSidebarRowContext): void {
    if (this.sidebarRowContext?.serial !== context.serial) { return; }
    this.sidebarRowActivationSerial = context.serial;
    try {
      this.getUIContext().getFocusController().activate(true, false);
    } catch (_) {
      this.sidebarRowActivationSerial = -1;
    }
  }

  /** Restore normal autoInactive for exactly the popup still holding the lease. */
  private releaseSidebarRowActivation(serial: number, active: boolean): void {
    if (serial < 0 || this.sidebarRowActivationSerial !== serial) { return; }
    this.sidebarRowActivationSerial = -1;
    try {
      this.getUIContext().getFocusController().activate(active, true);
    } catch (_) {}
  }

  /** Hide/host teardown frees the lease inactive without waiting for a popup state callback. */
  private dropSidebarRowActivation(): void {
    const serial = this.sidebarRowActivationSerial;
    if (serial >= 0) { this.releaseSidebarRowActivation(serial, false); }
  }

  @Builder
  private SidebarSessionContextMenu() {
    Row({ space: 4 }) {
      this.SidebarRootMenuCard(false, this.sidebarRowContext?.id ?? '', this.sidebarRowContext?.serial ?? -1, false)
      if (this.sidebarRowContext !== undefined && this.sidebarApplicationBranch === this.sidebarRowContext.serial) {
        Column() {
          this.SidebarOpenInAppMenu(this.sidebarRowContext.id, this.sidebarRowContext.serial)
        }
        .backgroundColor($r('app.color.desktop_surface_menu_fill'))
        .backdropBlur(DESKTOP_MENU_BLUR)
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })
        .borderRadius(DESKTOP_RADIUS_LG)
        .systemMaterial(desktopMenuOptions(Placement.BottomLeft).systemMaterial)
        .margin({ top: this.sidebarApplicationBranchTop })
      }
    }.alignItems(VerticalAlign.Top)
  }

  @Builder
  private SidebarPluginMenuRows(serial: number, branch: string) {
    ForEach(this.sidebarInlineMenuRowsFor(serial, branch), (item: DesktopNativePluginMenuItem): void => {
      DesktopMenuRow({
        label: this.sidebarPluginMenuLabel(item),
        icon: this.sidebarInlineMenuIcon(item.iconKey),
        endIcon: item.hasChildren ? $r('app.media.dsh_browser_chevron_right_outline') :
          (item.checked ? $r('app.media.dsh_dock_check') : undefined),
        rowEnabled: !item.disabled,
        danger: item.danger,
        separatorBefore: item.separatorBefore,
        focusRing: this.sidebarMenuKeyboard || this.keyboardModality,
        rowId: 'desktopSidebarInlineMenu-' + serial + '-' + item.id,
        onChoose: (): void => { this.chooseSidebarInlineMenuItem(serial, item); },
        onHoverRow: (hovered: boolean): void => this.sidebarInlineMenuHover(serial, item, hovered),
        onKeyRow: (event: KeyEvent): boolean => this.sidebarInlineMenuKey(event, serial, item)
      })
    }, (item: DesktopNativePluginMenuItem): string => item.id + ':' + item.parentId + ':' +
      item.label + ':' + item.shortcutLabel + ':' + item.commandId + ':' + item.detail + ':' +
      item.hasChildren + ':' + item.disabled + ':' + item.checked + ':' + item.danger + ':' +
      item.separatorBefore + ':' + item.iconKey)
  }

  @Builder
  private SidebarPluginSideCards(workspace: boolean, id: string, serial: number, frame: DesktopSubmenuRect) {
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.sidebarPluginMenuRoot !== undefined && this.sidebarPluginMenuCards[0]?.inline !== true) {
        Column() {
          this.SidebarRootMenuCard(workspace, id, serial, true)
        }
        .position({ x: this.sidebarPluginMenuRoot.x - frame.x, y: this.sidebarPluginMenuRoot.y - frame.y })
      }
      ForEach(this.sidebarPluginMenuCards, (card: DesktopSidebarPluginMenuCard, index: number): void => {
        if (this.sidebarPluginMenuCards[index + 1]?.inline !== true) {
          Column() {
            Menu() {
              if (card.inline) {
                DesktopMenuRow({
                  label: this.sidebarInlineMenuRows.find((item: DesktopNativePluginMenuItem): boolean =>
                    item.id === card.branch)?.label ?? $r('app.string.desktop_workspace_r14_menu_back'),
                  icon: $r('app.media.dsh_browser_chevron_left_outline'),
                  rowId: 'desktopSidebarInlineMenuBack-' + serial,
                  focusRing: this.sidebarMenuKeyboard || this.keyboardModality,
                  onChoose: (): void => { this.backSidebarInlineMenu(serial); }
                })
                DesktopMenuSeparator()
              }
              this.SidebarPluginMenuRows(serial, card.branch)
            }
            .width('100%').backgroundColor(Color.Transparent)
          }
          .id(this.sidebarPluginCardId(card.branch))
          .width(card.rect.width).constraintSize({ maxHeight: card.rect.height })
          .backgroundColor($r('app.color.desktop_surface_menu_fill'))
          .backdropBlur(DESKTOP_MENU_BLUR)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })
          .borderRadius(DESKTOP_RADIUS_LG)
          .systemMaterial(desktopMenuOptions(Placement.BottomLeft).systemMaterial)
          .shadow({ radius: 20, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
            color: $r('app.color.desktop_surface_shadow_prominent') })
          .position({ x: card.rect.x - frame.x, y: card.rect.y - frame.y })
        }
      }, (card: DesktopSidebarPluginMenuCard): string => card.branch + ':' + card.inline)
    }
    .width(frame.width).height(frame.height)
  }

  @Builder
  private SidebarRootMenuCard(workspace: boolean, id: string, serial: number, rootOnly: boolean) {
    Column() {
      this.SidebarRowMenuBody(workspace, id, serial, rootOnly)
    }
    .width(Math.min(240, Math.max(1, this.workbenchWidth - 24)))
    .backgroundColor($r('app.color.desktop_surface_menu_fill'))
    .backdropBlur(DESKTOP_MENU_BLUR)
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })
    .borderRadius(DESKTOP_RADIUS_LG)
    .systemMaterial(desktopMenuOptions(Placement.BottomLeft).systemMaterial)
    .shadow({ radius: 20, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
      color: $r('app.color.desktop_surface_shadow_prominent') })
  }

  @Builder
  private SidebarRowMenuBody(workspace: boolean, id: string, serial: number, rootOnly: boolean) {
    Menu() {
      if (!rootOnly && this.sidebarInlineMenuSerial === serial && this.sidebarInlineMenuBranch.length > 0) {
        DesktopMenuRow({
          label: this.sidebarInlineMenuRows.find((item: DesktopNativePluginMenuItem): boolean =>
            item.id === this.sidebarInlineMenuBranch)?.label ?? $r('app.string.desktop_workspace_r14_menu_back'),
          icon: $r('app.media.dsh_browser_chevron_left_outline'),
          rowId: 'desktopSidebarInlineMenuBack-' + serial,
          focusRing: this.sidebarMenuKeyboard || this.keyboardModality,
          onChoose: (): void => { this.backSidebarInlineMenu(serial); },
          onKeyRow: (event: KeyEvent): boolean => this.sidebarInlineMenuKey(event, serial,
            { id: '', parentId: '', label: '', shortcutLabel: '', commandId: '', detail: '', disabled: true,
              checked: false, danger: false, separatorBefore: false, hasChildren: false, iconKey: '' })
        })
        DesktopMenuSeparator()
        this.SidebarPluginMenuRows(serial, this.sidebarInlineMenuBranch)
      } else {
      ForEach(this.sidebarRowContextItems(workspace, id), (item: DesktopSidebarMenuItem, index: number): void => {
        // WebUI primitives Menu 行（Menu.module.css:205-220、:284-298、:348-360、:377-381）：
        // 34/6-8/13-20、图标 14、danger、separatorBefore 都由 DesktopMenuRow 统一。
        DesktopMenuRow({
          label: item.value,
          icon: item.openInApp !== undefined ? $r('app.media.dsh_reference_menu_right_up') : item.icon,
          dangerIcon: item.dangerIcon,
          endIcon: !workspace && item.openInApp !== undefined ? $r('app.media.dsh_browser_chevron_right_outline') : undefined,
          rowEnabled: item.enabled !== false,
          danger: item.danger === true,
          separatorBefore: item.separatorBefore === true,
          focusRing: this.sidebarMenuKeyboard || this.keyboardModality,
          rowId: !workspace && item.openInApp !== undefined ? 'desktopSidebarSessionOpenInApp' : this.sidebarRowMenuItemId(index),
          onChoose: (): void => {
            if (!workspace && item.openInApp !== undefined) { this.openSidebarApplicationBranch(id, serial, false); }
            else { item.action(); }
          },
          onHoverRow: (entered: boolean): void => {
            if (!workspace && item.openInApp !== undefined) {
              if (entered) { this.openSidebarApplicationBranch(id, serial, false); }
              return;
            }
            const context = this.sidebarRowContext;
            if (entered && !workspace && context?.serial === serial) { this.closeSidebarApplicationBranch(context, false); }
          },
          onKeyRow: (event: KeyEvent): boolean =>
            this.sidebarRowMenuBoundaryKey(event, workspace, id, serial, index, item.value),
          onAreaRow: (area: Area): void => {
            if (!workspace && item.openInApp !== undefined && this.sidebarRowContext?.serial === serial) {
              const top = Number(area.position.y);
              if (Number.isFinite(top)) { this.sidebarApplicationBranchTop = Math.max(0, top); }
            }
          }
        })
      }, (item: DesktopSidebarMenuItem, index: number): string => this.sidebarRowMenuItemId(index))
      this.SidebarPluginMenuRows(serial, '')
      }
    }
    .width(Math.min(240, Math.max(1, this.workbenchWidth - 24)))
    .id(this.sidebarPluginCardId(rootOnly ? '' : this.sidebarInlineMenuBranch))
    .backgroundColor(Color.Transparent)
    .borderRadius(DESKTOP_RADIUS_LG)
  }

  @Builder
  private SidebarOpenInAppMenu(id: string, serial: number) {
    Menu() {
      ForEach(this.sessionOpenInAppMenu(id)?.options ?? [], (option: DesktopOpenInAppOption, index: number): void => {
        MenuItem({ content: option.label, startIcon: option.icon ?? $r('app.media.dsh_reference_menu_right_up') })
          .id('desktopSidebarSessionOpenInApp-' + option.id)
          .onKeyPreIme((event: KeyEvent): boolean => this.sidebarApplicationBranchKey(event, id, serial, index))
          .onChange((): void => {
            const context = this.sidebarRowContext;
            const application = this.sessionOpenInAppMenu(id);
            if (context === undefined || context.serial !== serial || context.id !== id || context.owner !== this.data ||
              context.workspace || !this.sidebarRowAvailable(false, id) || application?.enabled !== true) { return; }
            this.closeSidebarRowContext();
            application.choose(option.id);
          })
      }, (option: DesktopOpenInAppOption): string => option.id + (option.icon ? ":resolved" : ""))
    }
    .width(Math.min(240, Math.max(1, this.workbenchWidth - 24)))
    // 同 SidebarRowMenuBody：菜单体透明 + 16 圆角，材质/阴影由 popup 给（2026-12-07 回归修复）。
    .backgroundColor(Color.Transparent)
    .borderRadius(DESKTOP_RADIUS_LG)
  }

  private openSidebarApplicationBranch(id: string, serial: number, keyboard: boolean): boolean {
    const context = this.sidebarRowContext;
    const menu = this.sessionOpenInAppMenu(id);
    if (context === undefined || context.serial !== serial || context.id !== id || context.owner !== this.data ||
      context.workspace || !this.sidebarRowAvailable(false, id) || menu?.enabled !== true || !menu.options.length) {
      return false;
    }
    this.sidebarApplicationBranch = serial;
    if (keyboard) { this.focusSidebarApplication(context, menu.options[0].id, 0); }
    return true;
  }

  private focusSidebarApplication(context: DesktopSidebarRowContext, id: string, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.sidebarRowContext?.serial !== context.serial || this.sidebarApplicationBranch !== context.serial) { return; }
      if (!this.requestSidebarRowFocus('desktopSidebarSessionOpenInApp-' + id) && attempt < 2) {
        this.focusSidebarApplication(context, id, attempt + 1);
      }
    }));
  }

  private closeSidebarApplicationBranch(context: DesktopSidebarRowContext, focusParent: boolean): void {
    if (this.sidebarApplicationBranch !== context.serial) { return; }
    this.sidebarApplicationBranch = -1;
    if (focusParent) {
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (this.sidebarRowContext?.serial === context.serial) { this.requestSidebarRowFocus('desktopSidebarSessionOpenInApp'); }
      }));
    }
  }

  private sidebarApplicationBranchKey(event: KeyEvent, id: string, serial: number, index: number): boolean {
    const context = this.sidebarRowContext;
    if (event.type !== KeyType.Down || event.metaKey === 1 || context === undefined ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      context.serial !== serial || context.id !== id || context.owner !== this.data ||
      this.sidebarApplicationBranch !== serial) { return false; }
    const key = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE || key === KeyCode.KEYCODE_DPAD_LEFT) {
      this.closeSidebarApplicationBranch(context, true);
    } else {
      const apps = this.sessionOpenInAppMenu(id)?.options ?? [];
      const size = apps.length;
      if (!size) { return false; }
      let target = index;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { target = (index + 1) % size; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { target = (index + size - 1) % size; }
      else if (key === KeyCode.KEYCODE_MOVE_HOME) { target = 0; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { target = size - 1; }
      else { return false; }
      if (!this.requestSidebarRowFocus('desktopSidebarSessionOpenInApp-' + apps[target].id)) { return false; }
    }
    event.stopPropagation();
    return true;
  }

  private sidebarRowMenuBoundaryKey(event: KeyEvent, workspace: boolean, id: string,
    serial: number, index: number, value: ResourceStr): boolean {
    // 菜单里只要按了键就按键盘导航对待：系统焦点框从这里开始显示。
    if (event.type === KeyType.Down) { this.sidebarMenuKeyboard = true; }
    const context = this.sidebarRowContext;
    if (event.type !== KeyType.Down || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      context === undefined || context.serial !== serial ||
      context.workspace !== workspace || context.id !== id || context.owner !== this.data ||
      !this.sidebarRowAvailable(workspace, id)) { return false; }
    const key = event.keyCode;
    if (!workspace && (key === KeyCode.KEYCODE_DPAD_RIGHT || key === KeyCode.KEYCODE_ENTER ||
      key === KeyCode.KEYCODE_SPACE) &&
      this.sidebarRowContextItems(workspace, id)[index]?.openInApp !== undefined) {
      if (!this.openSidebarApplicationBranch(id, serial, true)) { return false; }
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_ESCAPE && !context.workspace) {
      if (this.sidebarApplicationBranch === serial) {
        this.closeSidebarApplicationBranch(context, true);
        event.stopPropagation();
        return true;
      }
      this.markSidebarRowRestore(context);
      this.finishSidebarRowDismiss(context);
      event.stopPropagation();
      return true;
    }
    if (key !== KeyCode.KEYCODE_DPAD_UP && key !== KeyCode.KEYCODE_DPAD_DOWN &&
      key !== KeyCode.KEYCODE_MOVE_HOME && key !== KeyCode.KEYCODE_MOVE_END) { return false; }
    const items = this.sidebarRowContextItems(workspace, id);
    const focused = items[index];
    if (focused === undefined || focused.enabled === false || focused.value !== value) { return false; }

    const first = items.findIndex((item: MenuElement): boolean => item.enabled !== false);
    let last = items.length - 1;
    while (items[last].enabled === false) { last--; }
    const inlineRows = this.sidebarInlineMenuRowsFor(serial, this.sidebarPluginSideOpen() ? '' : this.sidebarInlineMenuBranch);
    const enabledInlineRows = inlineRows.filter((item: DesktopNativePluginMenuItem): boolean => !item.disabled);
    const firstInline = enabledInlineRows.length > 0 ? enabledInlineRows[0] : undefined;
    const lastInline = enabledInlineRows.length > 0 ? enabledInlineRows[enabledInlineRows.length - 1] : undefined;

    // Inline plugin rows follow native actions in the same Menu; keep the existing native boundary
    // guard from wrapping past them so Down/End and reverse wrap can reach every appended row.
    if (key === KeyCode.KEYCODE_DPAD_DOWN && index === last && firstInline !== undefined) {
      if (!this.requestSidebarRowFocus('desktopSidebarInlineMenu-' + serial + '-' + firstInline.id)) { return false; }
      event.stopPropagation();
      return true;
    }
    if ((key === KeyCode.KEYCODE_MOVE_END || (key === KeyCode.KEYCODE_DPAD_UP && index === first)) &&
      lastInline !== undefined) {
      if (!this.requestSidebarRowFocus('desktopSidebarInlineMenu-' + serial + '-' + lastInline.id)) { return false; }
      event.stopPropagation();
      return true;
    }

    let target = index;
    if (key === KeyCode.KEYCODE_MOVE_HOME || (key === KeyCode.KEYCODE_DPAD_DOWN && index === last)) {
      target = first;
    } else if (key === KeyCode.KEYCODE_MOVE_END || (key === KeyCode.KEYCODE_DPAD_UP && index === first)) {
      target = last;
    } else {
      // ArkUI already moves between items away from the boundaries.
      return false;
    }
    const focusId = items[target].openInApp === undefined ? this.sidebarRowMenuItemId(target) : 'desktopSidebarSessionOpenInApp';
    if (target !== index && !this.requestSidebarRowFocus(focusId)) { return false; }
    event.stopPropagation();
    return true;
  }

  private sidebarApplicationsPopup(): CustomPopupOptions {
    const context = this.sidebarRowContext;
    return this.sidebarRowMenuPopup(false, context?.id ?? '', context?.anchor ?? '', Placement.BottomLeft);
  }

  private sidebarSessionMenuOffset(id: string, anchor: string, local: Position): Position | undefined {
    const target = this.sidebarSessionMenuAnchors.get(anchor) ?? this.sessionRowBounds.get(id);
    const origin = this.sidebarSessionMenuOrigin;
    if (target === undefined || origin === undefined) { return undefined; }
    const left = Number(target.globalPosition.x) - Number(origin.globalPosition.x);
    const bottom = Number(target.globalPosition.y) - Number(origin.globalPosition.y) + Number(target.height);
    const menuWidth = Math.min(240, Math.max(1, this.workbenchWidth - 24));
    const isMore = anchor === this.sidebarRowMenuId(false, id);
    const x = isMore ? left + Number(target.width) - menuWidth : left + Number(local.x);
    const y = bottom + Number(local.y) - 1;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { return undefined; }
    const mayReceiveInlineRows: boolean = this.pluginShellTarget.length === 0 && this.pluginShellLaunchable() &&
      this.sidebarRowPluginTarget(false, id).length > 0;
    const nativeRows: DesktopMenuEntry[] = this.sidebarRowRawItems(false, id);
    // The 1×1 sidebar anchor cannot ask ArkUI to flip a popup near the window edge.
    // Reserve three typical third-party rows before the hidden host returns its first snapshot.
    const reservedRows: number = nativeRows.length + 2 + (mayReceiveInlineRows ? 3 : 0);
    const reservedHeight: number = 16 + reservedRows * 48 + nativeRows.filter((item: DesktopMenuEntry): boolean =>
      item.separatorBefore === true).length * 6;
    return this.clampSidebarSessionMenuOffset({ x: x, y: y }, reservedHeight);
  }

  private clampSidebarSessionMenuOffset(offset: Position, menuHeight: number): Position {
    const origin = this.sidebarSessionMenuOrigin;
    const originX: number = origin === undefined ? 0 : Number(origin.globalPosition.x);
    const originY: number = origin === undefined ? 0 : Number(origin.globalPosition.y);
    const menuWidth: number = Math.min(240, Math.max(1, this.workbenchWidth - 24));
    const maxX: number = Math.max(8, this.workbenchWidth - originX - menuWidth - 8);
    const maxY: number = Math.max(8, this.workbenchHeight - originY - menuHeight - 8);
    const requestedX: number = Number(offset.x);
    const requestedY: number = Number(offset.y);
    return { x: Math.max(8, Math.min(maxX, requestedX)), y: Math.max(8, Math.min(maxY, requestedY)) };
  }

  private sidebarSessionMenuEstimatedHeight(id: string, serial: number): number {
    const context = this.sidebarRowContext;
    const branch: string = context?.serial === serial && this.sidebarInlineMenuSerial === serial ?
      this.sidebarInlineMenuBranch : '';
    const pluginRows: DesktopNativePluginMenuItem[] = this.sidebarInlineMenuRowsFor(serial);
    let rowCount: number = 0;
    let separatorCount: number = 0;
    if (branch.length > 0) {
      rowCount = 1 + pluginRows.length; // Back row plus the current nested page.
      separatorCount = 1;
    } else {
      const baseItems: DesktopMenuEntry[] = this.sidebarRowRawItems(false, id);
      const hasLiveSessionDetails: boolean = this.pluginShellLaunchable() && this.pluginShellRowLive(false, id);
      const hasOpenInApp: boolean = this.sessionOpenInAppMenu(id) !== undefined;
      const hasLegacyAction: boolean = this.sidebarInlineLegacySerial === serial;
      rowCount = baseItems.length + pluginRows.length + (hasLiveSessionDetails ? 1 : 0) +
        (hasOpenInApp ? 1 : 0) + (hasLegacyAction ? 1 : 0);
      separatorCount = baseItems.filter((item: DesktopMenuEntry): boolean => item.separatorBefore === true).length +
        pluginRows.filter((item: DesktopNativePluginMenuItem): boolean => item.separatorBefore).length;
      if (pluginRows.length === 0 && this.sidebarInlineMenuSerial === serial &&
        this.pluginShellTargetKind === (context?.workspace ? 'workspace' : 'session')) {
        rowCount += 3; // Headroom while the hidden host is still loading its first directory.
      }
      if (hasLegacyAction) { separatorCount++; }
    }
    return 16 + rowCount * 48 + separatorCount * 6;
  }

  @Builder
  private SidebarRowMenuPopupContent(workspace: boolean, id: string, serial: number) {
    if (this.sidebarPluginSideOpen()) {
      this.SidebarPluginSideCards(workspace, id, serial, this.sidebarPluginMenuFrame())
    } else if (workspace) {
      this.SidebarRootMenuCard(workspace, id, serial, false)
    } else {
      this.SidebarSessionContextMenu()
    }
  }

  private sidebarRowMenuPopup(workspace: boolean, id: string, anchor: string,
    placement: Placement): CustomPopupOptions {
    const open = this.sidebarRowContext;
    const serial = open === undefined ? -1 : open.serial;
    const options: CustomPopupOptions = {
      builder: (): void => { this.SidebarRowMenuPopupContent(workspace, id, serial); },
      placement: placement,
      targetSpace: 4,
      enableArrow: false,
      mask: false,
      autoCancel: true,
      focusable: true,
      offset: { x: 0, y: 0 },
      // The popup is a hit-test envelope; each visible card owns its own immersive surface.
      popupColor: Color.Transparent,
      backgroundBlurStyle: BlurStyle.NONE,
      shadow: { radius: 1, color: Color.Transparent },
      onWillDismiss: (action: DismissPopupAction): void => {
        const current = this.sidebarRowContext;
        if (current !== undefined && current.serial === serial && current.workspace === workspace &&
          current.id === id && current.anchor === anchor) {
          this.sidebarRowMenuWillDismiss(current, action);
        } else { action.dismiss(); }
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        const current = this.sidebarRowContext;
        if (current !== undefined && current.serial === serial && current.workspace === workspace &&
          current.id === id && current.anchor === anchor) {
          this.sidebarRowMenuState(current, event);
        }
      }
    };
    if (open !== undefined && open.serial === serial && open.anchor === anchor) {
      options.offset = workspace ? open.offset : this.clampSidebarSessionMenuOffset(open.offset,
        this.sidebarSessionMenuEstimatedHeight(id, serial));
      const root = this.sidebarPluginMenuRoot;
      if (this.sidebarPluginSideOpen() && root !== undefined) {
        const frame = this.sidebarPluginMenuFrame();
        const offset: Position = options.offset ?? { x: 0, y: 0 };
        const align: number = placement === Placement.BottomRight ? frame.width - root.width : 0;
        options.offset = { x: Number(offset.x) + frame.x - root.x + align, y: Number(offset.y) + frame.y - root.y };
      }
    }
    return options;
  }

  private toggleSidebarRowMenu(workspace: boolean, id: string): void {
    // Seed rows have no host actions; their menu would be empty.
    if (!this.ready) { return; }
    const anchor = this.sidebarRowMenuId(workspace, id);
    if (this.sidebarRowMenuShown(workspace, id, anchor)) {
      this.closeSidebarRowContext();
      if (!workspace) { this.releaseRowProjectionSoon(); }
      return;
    }
    this.showSidebarRowContext(workspace, id, { x: 0, y: 0 }, false, anchor);
  }

  private chooseSidebarRowMenuItem(context: DesktopSidebarRowContext, rendered: MenuElement): void {
    if (this.sidebarRowContext?.serial !== context.serial || this.data !== context.owner ||
      !this.sidebarRowAvailable(context.workspace, context.id)) { return; }
    const fresh = this.sidebarRowRawItems(context.workspace, context.id).find((item: MenuElement): boolean =>
      item.value === rendered.value && item.enabled !== false);
    if (fresh === undefined) { return; }
    // A choice is a terminal dismiss: supersede the restore lease, then run only the live callback once.
    this.closeSidebarRowContext();
    fresh.action();
  }

  /** The popup does not focus an item on its own; ask for the first enabled one, retrying only failures. */
  private focusSidebarRowMenuItem(context: DesktopSidebarRowContext, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.sidebarRowContext?.serial !== context.serial) { return; }
      const items = this.sidebarRowContextItems(context.workspace, context.id);
      let index = -1;
      for (let i = 0; i < items.length; i++) {
        if (items[i].enabled !== false) { index = i; break; }
      }
      if (index < 0) { return; }
      const focusId = items[index].openInApp === undefined ? this.sidebarRowMenuItemId(index) : 'desktopSidebarSessionOpenInApp';
      if (this.requestSidebarRowFocus(focusId)) {
        this.activateSidebarRowKeyboard(context);
      } else if (attempt < 2) {
        this.focusSidebarRowMenuItem(context, attempt + 1);
      }
    }));
  }

  private sidebarRowMenuWillDismiss(context: DesktopSidebarRowContext, action: DismissPopupAction): void {
    if (action.reason === DismissReason.PRESS_BACK) {
      if (this.sidebarInlineMenuBranch.length > 0) { this.backSidebarInlineMenu(context.serial); return; }
      if (this.sidebarApplicationBranch === context.serial) { this.closeSidebarApplicationBranch(context, true); return; }
      this.markSidebarRowRestore(context);
    }
    action.dismiss();
  }

  /** Only a Back/Esc return asks for focus again; pointer dismissal and item choices never do. */
  private markSidebarRowRestore(context: DesktopSidebarRowContext): void {
    if (this.sidebarRowContext?.serial !== context.serial) { return; }
    const pending = this.sidebarRowClose;
    if (pending !== undefined && pending.serial === context.serial &&
      pending.revision === this.sidebarRowRestoreRevision) { return; }
    this.sidebarRowRestoreRevision++;
    this.sidebarRowClose = { workspace: context.workspace, id: context.id, anchor: context.anchor,
      host: this.hostUrl, revision: this.sidebarRowRestoreRevision,
      serial: context.serial, owner: context.owner };
  }

  /** A new pointer, navigation or row-close supersedes the lease; its reveal is freed on detach. */
  private cancelSidebarRowRestore(): void {
    const close = this.sidebarRowClose;
    this.sidebarRowClose = undefined;
    this.sidebarRowRestoreRevision++;
    if (close !== undefined && !this.sidebarRowContextMatches(close.workspace, close.id)) {
      this.releaseSidebarRowReveal(close.workspace, close.id);
    }
  }

  private sidebarRowMenuState(context: DesktopSidebarRowContext, event: PopupStateChangeParam): void {
    if (event.isVisible) {
      if (this.sidebarRowContext?.serial === context.serial) { this.focusSidebarRowMenuItem(context, 0); }
      return;
    }
    this.finishSidebarRowDismiss(context);
  }

  /** Popup detach and the root Esc branch share this finish; the owned close survives until settle. */
  private finishSidebarRowDismiss(context: DesktopSidebarRowContext): void {
    if (this.sidebarRowContext?.serial !== context.serial) { return; }
    const close = this.sidebarRowClose;
    if (this.sidebarInlineMenuSerial === context.serial && this.sidebarInlineSelectedSerial !== context.serial) {
      this.closePluginShellOverlay();
      this.sidebarInlineMenuRows = [];
      this.sidebarInlineMenuBranch = '';
      this.sidebarInlineMenuSerial = -1;
      this.sidebarInlineLegacySerial = -1;
      this.sidebarInlineMenuAction = '';
    }
    this.detachSidebarRowContext();
    if (close !== undefined && close.revision === this.sidebarRowRestoreRevision &&
      close.serial === context.serial && close.owner === this.data &&
      close.workspace === context.workspace && close.id === context.id) {
      // Esc restore keeps the anchor keyboard-active, now with normal autoInactive.
      this.releaseSidebarRowActivation(context.serial, true);
      this.restoreSidebarRowFocus(close, 0);
    } else {
      // Outside/pointer dismissal leaves focus inactive.
      this.releaseSidebarRowActivation(context.serial, false);
      if (close !== undefined && close.serial === context.serial) { this.cancelSidebarRowRestore(); }
      else { this.releaseSidebarRowReveal(context.workspace, context.id); }
    }
  }

  private detachSidebarRowContext(): void {
    this.cancelSidebarInlineHover();
    this.sidebarPluginMenuCards = [];
    this.sidebarPluginMenuRoot = undefined;
    this.sidebarRowContextSerial++;
    this.sidebarRowContext = undefined;
    this.sidebarApplicationBranch = -1;
    this.sidebarApplicationBranchTop = 0;
  }

  private releaseSidebarRowReveal(workspace: boolean, id: string): void {
    if (workspace) {
      if (this.menuWorkspaceRow === id) { this.menuWorkspaceRow = ''; }
    } else if (this.menuSessionRow === id) {
      this.menuSessionRow = '';
    }
  }

  /** Bounded frame retries: the popup teardown may still own focus for the first frames. */
  private restoreSidebarRowFocus(close: DesktopSidebarRowClose, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      // Only the lease this page still owns may act; a late one cannot free a newer same-row reveal.
      if (this.sidebarRowClose !== close) { return; }
      if (close.revision !== this.sidebarRowRestoreRevision || !this.pageActive || !this.pageVisible ||
        this.hostUrl !== close.host || this.data !== close.owner ||
        !this.sidebarRowAvailable(close.workspace, close.id)) {
        this.cancelSidebarRowRestore();
        return;
      }
      this.keyboardModality = true;
      if (!this.requestSidebarRowFocus(close.anchor) && attempt < 2) {
        this.restoreSidebarRowFocus(close, attempt + 1);
        return;
      }
      // Keep the trigger revealed until the focus callback has run, then let the row rest again.
      this.settleSidebarRowReveal(close, 2, attempt + 1);
    }));
  }

  /**
   * The row must stay revealed while focus travels back, otherwise a triggering control that
   * only shows on focus/hover would vanish under the focus request. Wait (bounded) for the row
   * to report focus, then release the reveal so the row can rest again.
   */
  private settleSidebarRowReveal(close: DesktopSidebarRowClose, wait: number, frames: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.sidebarRowClose !== close) { return; }
      if (close.revision !== this.sidebarRowRestoreRevision || close.owner !== this.data ||
        close.host !== this.hostUrl || !this.pageActive || !this.pageVisible) {
        this.cancelSidebarRowRestore();
        return;
      }
      const landed = close.workspace ? this.focusedWorkspaceMenu === close.id : this.focusedSessionRow === close.id;
      if (!landed && wait > 0 && frames > 0) {
        this.settleSidebarRowReveal(close, wait - 1, frames - 1);
        return;
      }
      this.cancelSidebarRowRestore();
    }));
  }

  private sidebarRowContextMatches(workspace: boolean, id: string): boolean {
    return this.sidebarRowContext?.workspace === workspace && this.sidebarRowContext?.id === id;
  }

  private closeSidebarRowContext(): void {
    const context = this.sidebarRowContext;
    this.cancelSidebarRowRestore();
    this.detachSidebarRowContext();
    if (context !== undefined) {
      if (this.sidebarInlineMenuSerial === context.serial && this.sidebarInlineSelectedSerial !== context.serial) {
        this.closePluginShellOverlay();
        this.sidebarInlineMenuRows = [];
        this.sidebarInlineMenuBranch = '';
        this.sidebarInlineMenuSerial = -1;
        this.sidebarInlineLegacySerial = -1;
      }
      // Programmatic/item close keeps the current keyboard mode, or drops it when hidden.
      this.releaseSidebarRowActivation(context.serial,
        this.pageActive && this.pageVisible && this.keyboardModality);
      this.releaseSidebarRowReveal(context.workspace, context.id);
      if (!context.workspace) { this.releaseRowProjectionSoon(); }
    }
  }

  private sidebarRowAvailable(workspace: boolean, id: string): boolean {
    if (!id || !this.ready || this.data === undefined || !this.workspaceShortcutsAvailable() ||
      this.query.trim() || this.sidebarCollapsed || this.accountOnboarding.visible) { return false; }
    return workspace ? this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === id && !!row.path) :
      this.sessionSummaries.some((row: SessionListItem): boolean => row.id === id && !row.blank);
  }

  private showSidebarRowContext(workspace: boolean, id: string, offset: Position, focus: boolean,
    anchor?: string): boolean {
    if (!this.sidebarRowAvailable(workspace, id)) { return false; }
    if (!workspace) { this.cancelSessionHoverCard(); }
    this.requestSessionRowAccess();
    this.requestWorkspaceApplications();
    if (!workspace && this.data !== undefined) { this.requestWorkspaceApplicationIcons(this.data); }
    const target = anchor === undefined ? this.sidebarRowBodyId(workspace, id) : anchor;
    const menuOffset = workspace ? offset : this.sidebarSessionMenuOffset(id, target, offset);
    if (menuOffset === undefined) { return false; }
    const open = this.sidebarRowContext;
    if (open !== undefined && open.workspace === workspace && open.id === id && open.anchor === target) {
      return true;
    }
    if (this.sidebarRowContext !== undefined) { this.closeSidebarRowContext(); }
    // Opening any popup supersedes a pending Back restore, including on the same anchor.
    this.cancelSidebarRowRestore();
    // 行菜单展开期间禁止给本行投影；收回本行锚点与实测高度，别让菜单和卡叠在一起。
    if (!workspace) { this.suppressRowProjectionForMenu(id); }
    this.sidebarMenuKeyboard = this.keyboardModality;
    if (focus) { this.requestSidebarRowFocus(this.sidebarRowBodyId(workspace, id)); }
    this.sidebarRowContext = { workspace: workspace, id: id,
      serial: ++this.sidebarRowContextSerial, offset: menuOffset, anchor: target, owner: this.data };
    if (this.pluginShellTarget.length === 0 && this.pluginShellLaunchable()) {
      const pluginTarget: string = this.sidebarRowPluginTarget(workspace, id);
      if (pluginTarget.length > 0) {
        this.sidebarInlineMenuSerial = this.sidebarRowContext.serial;
        this.sidebarInlineMenuRows = [];
        this.sidebarInlineMenuBranch = '';
        this.sidebarInlineLegacySerial = -1;
        this.sidebarInlineSelectedSerial = -1;
        this.sidebarInlineMenuAction = '';
        this.openPluginShellTarget(pluginTarget, workspace ? 'workspace' : 'session', workspace ? '' : id,
          workspace, id, DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU);
      }
    }
    if (workspace) { this.menuWorkspaceRow = id; } else { this.menuSessionRow = id; }
    return true;
  }

  private sidebarRowBodyId(workspace: boolean, id: string): string {
    return (workspace ? 'desktopSidebarWorkspaceBody-' : 'desktopSidebarSessionBody-') + id;
  }

  private sidebarRowMouse(event: MouseEvent, workspace: boolean, id: string): void {
    if (event.button !== MouseButton.Right || !this.sidebarRowAvailable(workspace, id)) { return; }
    if (event.action === MouseAction.Press) {
      this.notePointerModality();
      event.stopPropagation();
    }
    if (event.action === MouseAction.Release && this.showSidebarRowContext(workspace, id,
      { x: event.x, y: event.y - (workspace ? 34 : 32) }, true)) { event.stopPropagation(); }
  }

  /**
   * A still finger or pen press keeps the row quiet and opens its menu once, on
   * release. Multi-touch, pointer drift, cancellation, a vanishing row and a
   * host switch all drop the press before it can open anything.
   */
  private sidebarRowTouch(event: TouchEvent, workspace: boolean, id: string): void {
    if (event.source !== SourceType.TouchScreen && event.sourceTool !== SourceTool.Pen) { return; }
    if (event.type === TouchType.Down) {
      this.sidebarRowClick = undefined;
      if (!id || event.touches.length > 1) {
        this.sidebarRowHold = undefined;
        return;
      }
      const down = this.sidebarRowPoint(event);
      if (down === undefined) { this.sidebarRowHold = undefined; return; }
      this.sidebarRowHold = new SidebarRowHold(workspace, id, this.hostUrl, event.timestamp, down.x, down.y, down.id);
      return;
    }
    const hold = this.sidebarRowHold;
    if (hold === undefined || hold.workspace !== workspace || hold.id !== id) { return; }
    if (event.type === TouchType.Move) {
      const moved = this.sidebarRowPoint(event);
      if (event.touches.length > 1 || moved === undefined || moved.id !== hold.pointerId) {
        this.sidebarRowHold = undefined;
      } else {
        hold.move(moved.x, moved.y);
      }
      return;
    }
    this.sidebarRowHold = undefined;
    if (event.type !== TouchType.Up || hold.host !== this.hostUrl) { return; }
    const up = this.sidebarRowPoint(event);
    if (up === undefined || up.id !== hold.pointerId || !hold.release(event.timestamp, up.x, up.y)) { return; }
    if (this.showSidebarRowContext(workspace, id, { x: up.x, y: up.y - (workspace ? 34 : 32) }, false)) {
      this.sidebarRowClick = hold;
    }
  }

  private sidebarRowPoint(event: TouchEvent): TouchObject | undefined {
    if (event.changedTouches.length > 0) { return event.changedTouches[0]; }
    return event.touches.length > 0 ? event.touches[0] : undefined;
  }

  private sidebarRowClickBlocked(workspace: boolean, id: string, event: BaseEvent): boolean {
    if (event.source !== SourceType.TouchScreen && event.sourceTool !== SourceTool.Pen) { return false; }
    const click = this.sidebarRowClick;
    return click !== undefined && click.workspace === workspace && click.id === id && click.blocksClick(event.timestamp);
  }

  private dropSidebarRowHold(workspace: boolean, id: string): void {
    if (this.sidebarRowHold?.workspace === workspace && this.sidebarRowHold?.id === id) { this.sidebarRowHold = undefined; }
    if (this.sidebarRowClick?.workspace === workspace && this.sidebarRowClick?.id === id) { this.sidebarRowClick = undefined; }
  }

  private sidebarRowContextKey(event: KeyEvent, workspace: boolean, id: string): boolean {
    this.noteKeyboardModality(event);
    if (event.type === KeyType.Up) { this.sidebarContextKeys.delete(event.keyCode); return false; }
    if (event.type !== KeyType.Down || event.metaKey === 1 || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Ctrl']) === true || !(event.keyCode === KeyCode.KEYCODE_MENU ||
        (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true))) { return false; }
    if (!this.sidebarContextKeys.has(event.keyCode)) {
      if (!this.showSidebarRowContext(workspace, id, { x: 0, y: 0 }, false)) { return false; }
      this.sidebarContextKeys.add(event.keyCode);
    }
    event.stopPropagation();
    return true;
  }

  private sidebarRowRawItems(workspace: boolean, id: string): DesktopMenuEntry[] {
    const group = workspace ? this.groups.find((row: DesktopWorkspaceGroup): boolean => row.id === id) : undefined;
    const session = workspace ? undefined : this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);
    return group !== undefined ? this.workspaceActions(group) : session !== undefined ? this.sessionActions(session) : [];
  }

  private sidebarRowContextItems(workspace: boolean, id: string): DesktopSidebarMenuItem[] {
    const context = this.sidebarRowContext;
    if (context === undefined || !this.sidebarRowContextMatches(workspace, id) || this.data === undefined) { return []; }
    // Each rendered wrapper keeps its render context and raw item; the live checks happen in choose.
    const items = this.sidebarRowRawItems(workspace, id).map((item: DesktopMenuEntry): DesktopSidebarMenuItem => ({
      value: item.value, icon: item.icon, symbolIcon: item.symbolIcon, enabled: item.enabled,
      danger: item.danger, dangerIcon: item.dangerIcon, separatorBefore: item.separatorBefore,
      action: (): void => this.chooseSidebarRowMenuItem(context, item)
    }));
    const pluginItem = this.sidebarRowPluginItem(workspace, id);
    if (pluginItem !== undefined) {
      items.push(pluginItem);
    }
    if (!workspace && this.pluginShellLaunchable() && this.pluginShellRowLive(false, id)) {
      items.push({ value: $r('app.string.desktop_native_plugin_sidebar_session_details_title'), action: (): void => {
        if (this.sidebarRowContext?.serial !== context.serial || this.data !== context.owner ||
          !this.pluginShellLaunchable() || !this.pluginShellRowLive(false, id)) { return; }
        this.closeSidebarRowContext();
        this.openPluginShellTarget('{}', 'sidebar-session-details', id, false, id,
          DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS);
      } });
    }
    const applications = workspace ? undefined : this.sessionOpenInAppMenu(id);
    if (applications !== undefined) {
      items.push({ value: applications.label, enabled: applications.enabled, action: (): void => {},
        openInApp: applications });
    }
    return items;
  }

  private sessionRowPinEndpoint(id: string): string {
    return this.pinned.includes(id) ? WORKSPACE_UNPIN_SESSION_ENDPOINT : WORKSPACE_PIN_SESSION_ENDPOINT;
  }

  private activateSessionRowAction(session: SessionListItem, endpoint: string): void {
    if (!this.pageActive || !this.pageVisible || this.workspaceBusy || this.archivedIds.has(session.id) ||
      !this.sessionRowActionAllowed(session.id, endpoint)) { return; }
    if (endpoint === WORKSPACE_ARCHIVE_SESSION_ENDPOINT) {
      this.archiveSession(session.id, this.accessibilityLabel(this.sessionLabel(session)));
    } else if (endpoint === this.sessionRowPinEndpoint(session.id)) {
      this.manage(endpoint, { 'sessionId': session.id });
    }
  }

  private saveSidebarView(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    this.sidebarExpansionLoaded = true;
    saveDesktopSidebarView(context, { grouping: this.sidebarGrouping, ordering: this.sidebarOrdering,
      archiveFilter: this.archiveFilter, expanded: this.expandedIds, orders: this.manualOrders });
  }

  private setSidebarGrouping(grouping: DesktopSessionGrouping): void {
    if (grouping === this.sidebarGrouping) { return; }
    this.clearSessionDrag();
    this.clearWorkspaceDrag();
    this.sidebarGrouping = grouping;
    this.sidebarWatermarks = new Map<string, number>();
    this.filterGroups();
    this.saveSidebarView();
  }

  private setSidebarOrdering(ordering: DesktopSessionOrdering): void {
    if (ordering === this.sidebarOrdering) { return; }
    this.manualOrders = ordering === DesktopSessionOrdering.MANUAL ? this.snapshotSessionOrders() : new Map<string, string[]>();
    this.sidebarOrdering = ordering;
    this.filterGroups();
    this.saveSidebarView();
  }

  private showArchiveNotice(id: string, stopped: boolean): void {
    this.archiveNotice = { id: id, stopped: stopped };
    this.pauseArchiveNotice(false);
  }

  private archiveNoticeText(notice: DesktopArchiveNotice): string {
    return (notice.stopped ? this.menuLabels().archiveNoticeStopped : this.menuLabels().archiveNoticeArchived) +
      (this.sessionRowActionAllowed(notice.id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT) ?
      this.menuLabels().archiveNoticeCanRestore : '');
  }

  /** 归档提示出现时单次播报（status）；同一文案不重播，消失后复位。 */
  private onArchiveNoticeChanged(): void {
    const notice = this.archiveNotice;
    if (notice === undefined) {
      this.announcedArchiveNotice = '';
      return;
    }
    const message = this.archiveNoticeText(notice);
    if (message === this.announcedArchiveNotice) { return; }
    this.announcedArchiveNotice = message;
    this.announceWorkspaceStatus(message, false);
  }

  private announceWorkspaceStatus(message: string, urgent: boolean): void {
    if (message.length === 0) { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(urgent ? 'announceForAccessibility' :
        'announceForAccessibilityNotInterrupt', context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private pauseArchiveNotice(paused: boolean): void {
    if (this.archiveNoticeTimer !== -1) {
      clearTimeout(this.archiveNoticeTimer);
      this.archiveNoticeTimer = -1;
    }
    if (!paused && this.archiveNotice !== undefined) {
      this.archiveNoticeTimer = setTimeout((): void => { this.dismissArchiveNotice(); }, 6000);
    }
  }

  private dismissArchiveNotice(): void {
    this.pauseArchiveNotice(true);
    this.archiveNotice = undefined;
  }

  @Builder
  private ArchiveNoticeContent(notice: DesktopArchiveNotice) {
    Row({ space: 5 }) {
      Text(this.archiveNoticeText(notice))
        .key('desktopArchiveNoticeText').fontSize(13).fontColor($r('sys.color.font_primary'))
      if (this.sessionRowActionAllowed(notice.id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT)) {
        Button(this.menuLabels().archiveUndo, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopArchiveUndo')
          .height(30).padding({ left: 5, right: 5 }).enabled(!this.workspaceBusy)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onFocus((): void => this.pauseArchiveNotice(true)).onBlur((): void => this.pauseArchiveNotice(false))
          .onClick((): void => { this.restoreSession(notice.id); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
      if (this.archiveFilter === DesktopArchiveFilter.HIDE) {
        if (this.sessionRowActionAllowed(notice.id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT)) {
          Text(this.menuLabels().archiveNoticeOr).fontSize(13).fontColor($r('sys.color.font_primary'))
        }
        Button(this.menuLabels().archiveNoticeFilter, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopArchiveNoticeFilter')
          .height(30).padding({ left: 5, right: 5 })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onFocus((): void => this.pauseArchiveNotice(true)).onBlur((): void => this.pauseArchiveNotice(false))
          .onClick((): void => {
            this.setArchiveFilter(DesktopArchiveFilter.ALL, notice.id);
            this.dismissArchiveNotice();
          }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
    }.padding({ left: 14, right: 10, top: 4, bottom: 4 }).constraintSize({ maxWidth: '95%' })
      .borderRadius(DESKTOP_RADIUS_LG).margin({ bottom: 28 })
      .backgroundColor(controlMaterial() === undefined ? $r('app.color.workspace_panel') : undefined)
      .systemMaterial(controlMaterial()).shadow({ radius: 14, color: '#26000000', offsetY: 4 })
      .onHover((hovered: boolean): void => this.pauseArchiveNotice(hovered)).hoverEffect(HoverEffect.None)
  }

  private unreadSession(sessionId: string): DesktopUnreadSession | undefined {
    return this.unreadSessions.get(sessionId);
  }

  private async markReading(sessionId: string, unread?: boolean): Promise<void> {
    const data = this.data;
    if (data === undefined || !this.sessionRowActionAllowed(sessionId, SESSION_STATUS_MARK_ENDPOINT)) { return; }
    const problem = await data.reading.mark(sessionId, unread);
    if (problem && this.data === data && this.pageActive) {
      this.getUIContext().getPromptAction().showToast({ message: problem });
    }
  }

  private async copySessionId(sessionId: string): Promise<void> {
    const copied = await copyText(sessionId);
    if (this.pageActive) {
      this.getUIContext().getPromptAction().showToast({
        message: copied ? $r('app.string.desktop_frame_session_id_copied') : $r('app.string.desktop_frame_session_id_copy_failed')
      });
    }
  }

  private focusSearch(): void {
    this.setSidebarCollapsedNow(false);
    this.searchOpen = true;
    this.focusSidebarSearchControl('desktopWorkspaceSearch', true);
  }

  private focusSidebarSearchControl(id: string, expanded: boolean): void {
    const owner = this.data;
    const revision = ++this.searchFocusRevision;
    const attempt = (retry: boolean): void => {
      if (!this.pageActive || !this.pageVisible || this.data !== owner || this.searchFocusRevision !== revision ||
        this.searchOpen !== expanded) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        if (retry) { setTimeout((): void => { attempt(false); }, 35); }
      }
    };
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => { attempt(true); }));
  }

  private closeSearch(restoreFocus: boolean = false): void {
    if (!restoreFocus && !this.searchOpen && !this.query) { return; }
    this.searchFocusRevision++;
    this.query = '';
    this.searchOpen = false;
    if (restoreFocus) { this.focusSidebarSearchControl('desktopWorkspaceSearchToggle', false); }
  }

  private openSearchResult(id: string): void {
    if (this.openSessionById(id)) { this.closeSearch(); }
  }

  private reloadShortcutBindings(): void {
    const prefs = readDesktopShortcuts(this.getUIContext().getHostContext());
    this.shortcutBindings = desktopShortcutRows(prefs.overrides);
    this.resetShortcutChord();
  }

  private resetShortcutChord(): void {
    this.shortcutChordTracker.reset();
    this.pressedOpenLocalKeys.clear();
    this.deliveredChordEvent = '';
  }

  private chordSecondCode(key: DesktopShortcutKey): number {
    const second: number | undefined = key.secondCode;
    return second === undefined ? 0 : second;
  }

  private chordMatchesBinding(binding: DesktopShortcutKey, chord: DesktopShortcutKey): boolean {
    return desktopShortcutIsChord(binding) && desktopShortcutEqual(binding, chord);
  }

  private chordRowMatches(row: DesktopShortcutRow, chord: DesktopShortcutKey): boolean {
    return !row.occupiedBy && this.chordMatchesBinding(row.binding, chord);
  }

  /**
   * 双主键的第一个键。只有确有双主键以它开头时才允许被吞掉——否则单键命令与终端输入都会被误伤。
   * `forTerminal`：终端里只吞"确实能在终端执行"的那几条命令的前缀，其余组合原样交给 PTY。
   */
  private chordPrefixRow(chord: DesktopShortcutKey, forTerminal: boolean = false): DesktopShortcutRow | undefined {
    if (this.chordSecondCode(chord) !== 0) { return undefined; }
    return this.shortcutBindings.find((row: DesktopShortcutRow): boolean => {
      if (row.occupiedBy || !desktopShortcutIsChord(row.binding) || !desktopShortcutOverlaps(row.binding, chord)) {
        return false;
      }
      return !forTerminal || desktopShortcutIsDockCommand(row.id) || row.id === DesktopShortcut.REFERENCE ||
        row.id === DesktopShortcut.SETTINGS || row.id === DesktopShortcut.RIGHT_SIDEBAR;
    });
  }

  private chordFired(event: KeyEvent): boolean {
    return this.deliveredChordEvent === `${event.timestamp}:${event.deviceId}:${event.keyCode}`;
  }

  private markChordFired(event: KeyEvent): void {
    this.deliveredChordEvent = `${event.timestamp}:${event.deviceId}:${event.keyCode}`;
  }

  private clearChordFired(): void {
    this.deliveredChordEvent = '';
  }

  private workspaceShortcutsAvailable(): boolean {
    return this.pageActive && this.pageVisible && !this.securityVisit && this.externalDirectoryVisit === 0 && !this.settingsOpen && !this.shortcutsOpen && !this.renameOpen &&
      !this.accountOpening && this.accountDialog < 0 && !this.openingFeedback && this.feedbackDialog < 0 &&
      this.logDialog < 0 && this.archiveRequest === undefined && this.workspaceRemoval === undefined &&
      this.workspaceFolderErrorScope === undefined &&
      this.imageDialog < 0 && !this.imageDialogOpening &&
      this.terminalRename === undefined;
  }

  private applyDesktopFontSizeKey(event: KeyEvent, ready: boolean): boolean {
    const key = `${event.deviceId}:${event.keyCode}`;
    if (event.type === KeyType.Up) {
      this.pressedFontSizeKeys.delete(key);
      return false;
    }
    if (event.type !== KeyType.Down) { return false; }
    const step = desktopFontSizeStep(event);
    if (step === 0) { return false; }
    if (this.pressedFontSizeKeys.has(key)) {
      // 物理按住产生的重复 down 不再放大，但仍要拦在 dock 快捷键之前。
      event.stopPropagation();
      return true;
    }
    const data = this.data;
    if (data === undefined || !ready) { return false; }
    this.pressedFontSizeKeys.add(key);
    data.queueFontSizeStep(step);
    event.stopPropagation();
    return true;
  }

  private desktopFontSizeShortcut(event: KeyEvent): boolean {
    return this.applyDesktopFontSizeKey(event, this.workspaceShortcutsAvailable());
  }

  private settingsFontSizeShortcut(event: KeyEvent): boolean {
    return this.applyDesktopFontSizeKey(event, this.pageActive && this.pageVisible && this.settingsOpen);
  }

  private workspaceOpenLocalPath(): string {
    return this.panel === 'session' ? this.sessionOpenInAppPath(this.sessionId) : '';
  }

  private sessionOpenInAppPath(id: string): string {
    if (!id) { return ''; }
    const session = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === id);
    const main = this.chat?.sessionId === id ? this.chat?.workingDirectory : undefined;
    const listed = getRecord(getRecord(session?.raw, 'projections'), 'values');
    return main ?? this.data?.dockWorkingDirectory(id) ?? getString(listed, 'workingDirectory') ??
      getString(getRecord(session?.raw, 'projectionValues'), 'workingDirectory') ?? session?.cwd ??
      (id === this.sessionId ? this.selectedSessionDirectory : '');
  }

  private workspaceOpenLocalAvailable(): boolean {
    return this.workspaceShortcutsAvailable() && this.sidebarRowContext === undefined && !this.accountOnboarding.visible;
  }

  private async openCurrentSessionInApp(): Promise<void> {
    const owner = this.data;
    const path = this.workspaceOpenLocalPath();
    if (owner === undefined || !path || !owner.linkAvailable() || !this.workspaceOpenLocalAvailable() ||
      this.workspaceOpenInAppBusy === owner) { return; }
    const selection = this.nativeSelectionVersion;
    this.workspaceOpenInAppBusy = owner;
    try {
      const apps = await owner.actions.workspaceApplications();
      if (this.data !== owner || selection !== this.nativeSelectionVersion || path !== this.workspaceOpenLocalPath() ||
        !this.workspaceOpenLocalAvailable()) { return; }
      const origin = parseTarget(this.hostUrl)?.address.baseUrl ?? '';
      const preferred = readDesktopOpenInAppChoice(this.getUIContext().getHostContext(), origin);
      const app = desktopOpenInAppFirst(apps, preferred);
      if (app) { await this.submitSessionApplication(owner, app, path); }
    } finally {
      if (this.workspaceOpenInAppBusy === owner) { this.workspaceOpenInAppBusy = undefined; }
    }
  }

  private workspaceOpenLocalKey(event: KeyEvent): boolean {
    const held = String(event.deviceId) + ':' + String(event.keyCode);
    if (event.type === KeyType.Up) { this.pressedOpenLocalKeys.delete(held); return false; }
    if (event.type !== KeyType.Down || event.metaKey === 1 || !this.workspaceOpenLocalAvailable()) { return false; }
    const row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean => item.id === DesktopShortcut.OPEN_LOCAL);
    if (row === undefined || row.occupiedBy || desktopShortcutIsChord(row.binding) ||
      !desktopShortcutEqual(row.binding, desktopShortcutFromEvent(event)) || !this.workspaceOpenLocalPath()) { return false; }
    if (!this.pressedOpenLocalKeys.has(held)) {
      this.pressedOpenLocalKeys.add(held);
      this.openCurrentSessionInApp();
    }
    event.stopPropagation();
    return true;
  }

  /**
   * WebUI 的侧栏收展是两段式（SidebarRoot.module.css 的 .fading / .wide / .railIn）：
   * 收起 0-150ms 内容在冻结宽度上淡出，150ms 落布局点，150-300ms 轨道从右缘 49px
   * 滑入并淡入；展开约 200ms 宽内容淡入，收起态轨道随布局切换直接退出。缓动沿用
   * ui-theme 的 cubic-bezier(0.4, 0, 0.2, 1)。拖动与窗口缩放不加动画，只有按钮 /
   * 快捷键这条手动路径走两段式。
   */
  private toggleSidebar(): void {
    const next: boolean = !this.sidebarCollapsed;
    if (this.sidebarAnimating) {
      // 动效期间重复触发：同向忽略，反向先收敛到当前目标再反向播放，避免两段定时器互相覆盖。
      if (this.sidebarAnimTarget === next) { return; }
      this.settleSidebarAnimation();
    }
    this.sidebarManualCollapsed = next;
    this.sidebarAutoCollapsed = false;
    if (next) { this.collapseSidebarAnimated(); } else { this.expandSidebarAnimated(); }
  }

  /** Hover paint eases over 100ms so the row highlight does not jump on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  /**
   * 顶栏/侧栏/坞条按钮的 hover 切换：WebUI 都只在媒体 `hover: hover` 下给底色
   * （HeaderLeadingControls.module.css:27-31、SidebarRoot.module.css:367-371/769-773、
   * SidebarRight.module.css:174-178），所以先用 hoverPointer 过滤触屏。
   */
  private chromeHover(id: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    if (!hovered && this.hoveredChromeButton !== id) { return; }
    // 图标改为 SVG Image 后，hover 动画会让整颗按钮逐帧重建并反复解码 SVG，
    // 在控件间移动时表现为闪。底色仍按 WebUI 8% 白取值，但状态直接切换。
    const next: string = hovered ? id : '';
    if (this.hoveredChromeButton !== next) { this.hoveredChromeButton = next; }
  }

  /**
   * hover 底色统一取 WebUI 的 `--dsw-alias-interactive-bg-hover`（半透明 wash：
   * 亮 rgba(38,49,72,0.06) / 暗 rgba(255,255,255,0.08)）。此前用的是不透明的
   * `workspace_selection`（亮 #ECEEF0 / 暗 #2D2D2E），深色下比原版发灰、且压在
   * 卡片上会把底下的内容盖掉——两档观感都对不上（缺口见
   * dist/acceptance/20261214-align-gap-audit 的 CONF-05）。
   */
  private chromeHoverFill(id: string): ResourceColor {
    return this.hoveredChromeButton === id ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  /**
   * 解析快捷键在当前绑定下的展示文本；被占用 / 无主键时返回空串（与 dockGuideShortcut 同口径）。
   */
  private chromeTipShortcutText(command: DesktopShortcut): string {
    const row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean =>
      item.id === command && !item.occupiedBy);
    if (row === undefined || row.binding.code === 0) { return ''; }
    return desktopShortcutLabels(row.binding).join(' + ');
  }

  /**
   * 挂起原生壳悬停提示：对齐上游 Tooltip 语义——
   *   · 500ms 延迟（Tooltip.tsx delayMs=500；HeaderLeadingControls / SidebarRoot 各锚点一致）；
   *   · 触屏不触发（hoverPointer 是整窗 `(any-hover: hover)`，false 时直接忽略）；
   *   · 离开 / 卸载清定时器与气泡；气泡内容在挂起时锁定，避免悬停中途漂移。
   */
  private armChromeTip(anchor: string, label: ResourceStr, on: boolean, command?: DesktopShortcut): void {
    if (!on) { this.releaseChromeTip(anchor); return; }
    if (!this.hoverPointer) { return; }
    if (this.chromeTipAnchor !== anchor) { this.cancelChromeTip(); }
    this.chromeTipAnchor = anchor;
    this.chromeTipLabel = label;
    this.chromeTipShortcut = command === undefined ? '' : this.chromeTipShortcutText(command);
    if (this.chromeTipVisible || this.chromeTipTimer !== -1) { return; }
    const pendingAnchor: string = anchor;
    this.chromeTipTimer = setTimeout((): void => {
      this.chromeTipTimer = -1;
      if (this.chromeTipAnchor === pendingAnchor) { this.chromeTipVisible = true; }
    }, CHROME_TOOLTIP_DELAY_MS);
  }

  private releaseChromeTip(anchor: string): void {
    if (this.chromeTipAnchor !== anchor) { return; }
    this.cancelChromeTip();
  }

  private cancelChromeTip(): void {
    if (this.chromeTipTimer !== -1) { clearTimeout(this.chromeTipTimer); this.chromeTipTimer = -1; }
    this.chromeTipVisible = false;
    this.chromeTipAnchor = '';
  }

  /** 收起/展开切换即撤掉未收起的提示：对齐上游 `disabled={wide}` 中途变 true 时撤泡语义。 */
  private onSidebarCollapsedChanged(): void {
    this.cancelChromeTip();
    this.cancelSessionHoverCard();
  }

  /**
   * R243 会话行 HoverCard 最小切片（对齐上游 Rows.tsx / HoverCard.tsx）：
   *   · 800ms dwell（openDelayMs=800）；仅鼠标 hover（`hoverPointer`），触屏不触发；
   *   · blank / 菜单打开 / 拖拽中 / 侧栏收起 / 离开 / 卸载均清定时器与卡片；
   *   · 单锚点（同一时刻仅一行可见），移入另一行先取消旧挂起再重新计时。
   */
  private armSessionHoverCard(session: SessionListItem, on: boolean): void {
    if (!on) { this.releaseSessionHoverCard(session.id); return; }
    if (!this.hoverPointer || this.sidebarCollapsed || session.blank || session.id.length === 0) { return; }
    if (this.menuSessionRow === session.id || this.sessionDrag !== undefined) { return; }
    if (this.hoverCardSessionId !== session.id) { this.cancelSessionHoverCard(); }
    this.hoverCardSessionId = session.id;
    if (this.hoverCardVisible || this.hoverCardTimer !== -1) { return; }
    const pendingId: string = session.id;
    this.hoverCardTimer = setTimeout((): void => {
      this.hoverCardTimer = -1;
      if (this.hoverCardSessionId === pendingId && this.hoverPointer && !this.sidebarCollapsed &&
        this.menuSessionRow !== pendingId && this.sessionDrag === undefined) {
        this.hoverCardVisible = true;
      }
    }, 800);
  }

  private releaseSessionHoverCard(id: string): void {
    if (this.hoverCardSessionId !== id) { return; }
    this.cancelSessionHoverCard();
  }

  private cancelSessionHoverCard(): void {
    if (this.hoverCardTimer !== -1) { clearTimeout(this.hoverCardTimer); this.hoverCardTimer = -1; }
    this.hoverCardVisible = false;
    this.hoverCardSessionId = '';
  }

  /**
   * WebUI `.newSession:hover` 用 button-floating-hover（深色 rgb(53,54,56)），比静止的
   * button-elevated-fill 更暗；收起态轨道按钮则用 interactive-bg-hover。
   */
  private newSessionFill(): ResourceColor {
    const hovered: boolean = this.hoveredChromeButton === 'newSession';
    if (this.sidebarCollapsed) {
      // 收起态轨道按钮的 hover 就是 interactive-bg-hover 本身（没有 button-elevated 底可降档）。
      return hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent;
    }
    return hovered ? $r('app.color.desktop_sidebar_new_session_hover') :
      $r('app.color.desktop_sidebar_new_session_fill');
  }

  private sidebarAnimate(duration: number, apply: () => void, finish: () => void): void {
    const params: AnimateParam = {
      duration: duration,
      curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1),
      onFinish: finish
    };
    try {
      this.getUIContext().animateTo(params, apply);
    } catch (_) {
      apply();
      finish();
    }
  }

  /** 内容布局宽度：动画期间冻结成固定值，稳定态跟随轨道（'100%'）。 */
  private sidebarContentLayoutWidth(): Length {
    return this.sidebarContentWidth > 0 ? this.sidebarContentWidth : '100%';
  }

  /** 收展动效结束：解除冻结宽度（数值与冻结时一致，不会跳）。 */
  private finishSidebarAnimation(): void {
    this.sidebarAnimating = false;
    if (this.sidebarContentWidth !== 0) { this.sidebarContentWidth = 0; }
  }

  private collapseSidebarAnimated(): void {
    this.suspendRowProjection();
    this.sidebarAnimating = true;
    this.sidebarAnimTarget = true;
    // 冻结在展开宽度：整列内容按展开态排版，轨道收窄只裁切不重排，
    // 「新会话」等单行文案不会随轨道变窄被挤成竖排。
    const collapseWidth = Math.max(this.sidebarWidth, this.sidebarTrackWidth);
    if (this.sidebarContentWidth !== collapseWidth) { this.sidebarContentWidth = collapseWidth; }
    // WebUI AppFrame 的 grid 轨道从 t=0 起过渡 300ms；内容同时在冻结宽度上淡出 150ms。
    // 之前先淡出再缩宽，动画被拆成两段停顿；现在宽度 / 手柄与淡出并行，落布局点只剩轨道入场。
    this.sidebarAnimate(SIDEBAR_FADE_OUT_MS, (): void => { this.sidebarFading = true; }, (): void => {});
    this.sidebarAnimate(SIDEBAR_TRACK_TRANSITION_MS, (): void => {
      this.sidebarTrackWidth = SIDEBAR_COLLAPSED_WIDTH;
      this.sidebarHandleWidth = 0;
    }, (): void => {});
    this.sidebarFadeTimer = setTimeout((): void => {
      this.sidebarFadeTimer = -1;
      // 150ms 落布局点：内容此刻不可见，切到轨道子节点、按 56vp 重新排版，并预置到右缘 49vp。
      this.sidebarRailLift = SIDEBAR_RAIL_ENTER_LIFT;
      this.sidebarCollapsed = true;
      if (this.sidebarContentWidth !== SIDEBAR_COLLAPSED_WIDTH) { this.sidebarContentWidth = SIDEBAR_COLLAPSED_WIDTH; }
      // 让出一帧，等收起态以 49vp 位移真正画出来，再在剩余 150ms 内归位到 0 并淡入。
      this.sidebarRailTimer = setTimeout((): void => {
        this.sidebarRailTimer = -1;
        this.sidebarAnimate(SIDEBAR_RAIL_IN_MS, (): void => {
          this.sidebarRailLift = 0;
          this.sidebarFading = false;
        }, (): void => { this.finishSidebarAnimation(); });
      }, SIDEBAR_RAIL_FRAME_MS);
    }, SIDEBAR_FADE_OUT_MS);
  }

  private expandSidebarAnimated(): void {
    this.sidebarAnimating = true;
    this.sidebarAnimTarget = false;
    // 展开：宽内容在 t=0 就按展开宽度挂载，由轨道变宽逐步揭示并从 0 淡入（对应 WebUI
    // .wide 的 wide-in）。不再等一帧才切子节点，宽度起步不再停顿，也不会先看到挤扁的宽内容。
    this.sidebarFading = true;
    this.sidebarCollapsed = false;
    this.sidebarRailLift = 0;
    if (this.sidebarContentWidth !== this.sidebarWidth) { this.sidebarContentWidth = this.sidebarWidth; }
    this.sidebarAnimate(SIDEBAR_TRACK_TRANSITION_MS, (): void => {
      this.sidebarTrackWidth = this.sidebarWidth;
      this.sidebarHandleWidth = SIDEBAR_HANDLE_WIDTH;
    }, (): void => { this.finishSidebarAnimation(); });
    this.sidebarRailTimer = setTimeout((): void => {
      this.sidebarRailTimer = -1;
      this.sidebarAnimate(SIDEBAR_WIDE_IN_MS, (): void => { this.sidebarFading = false; }, (): void => {});
    }, SIDEBAR_RAIL_FRAME_MS);
  }

  /** 中断收展动效：清掉定时器并回到可见的稳定态，但不改 collapsed 本身。 */
  private cancelSidebarAnimation(): void {
    if (this.sidebarFadeTimer !== -1) {
      clearTimeout(this.sidebarFadeTimer);
      this.sidebarFadeTimer = -1;
    }
    if (this.sidebarRailTimer !== -1) {
      clearTimeout(this.sidebarRailTimer);
      this.sidebarRailTimer = -1;
    }
    this.sidebarAnimating = false;
    this.sidebarFading = false;
    this.sidebarRailLift = 0;
    if (this.sidebarContentWidth !== 0) { this.sidebarContentWidth = 0; }
  }

  /** 直接切换收起态（窗口缩放 / 搜索 / 归档等非按钮路径）：轨道与手柄同步落位，不走动画。 */
  private setSidebarCollapsedNow(collapsed: boolean): void {
    this.cancelSidebarAnimation();
    if (collapsed) { this.suspendRowProjection(); }
    if (this.sidebarCollapsed !== collapsed) { this.sidebarCollapsed = collapsed; }
    const trackWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth;
    if (this.sidebarTrackWidth !== trackWidth) { this.sidebarTrackWidth = trackWidth; }
    const handleWidth = collapsed ? 0 : SIDEBAR_HANDLE_WIDTH;
    if (this.sidebarHandleWidth !== handleWidth) { this.sidebarHandleWidth = handleWidth; }
  }

  /** 反向重复触发时，先把在途动效直接收敛到它的目标态，再从稳定态反向播放。 */
  private settleSidebarAnimation(): void {
    this.setSidebarCollapsedNow(this.sidebarAnimTarget);
  }

  private workspaceShortcut(key: DesktopShortcut): boolean {
    if (!this.workspaceShortcutsAvailable()) { return false; }
    if (key === DesktopShortcut.REFERENCE) { this.shortcutsOpen = true; return true; }
    if (key === DesktopShortcut.NEW_SESSION) { this.newSession(); return true; }
    if (key === DesktopShortcut.LEFT_SIDEBAR) { this.toggleSidebar(); return true; }
    if (key === DesktopShortcut.SEARCH) { this.focusSearch(); return true; }
    if (key === DesktopShortcut.ADD_WORKSPACE) { this.requestWorkspaceAdd(); return true; }
    if (key === DesktopShortcut.SETTINGS) { this.openSettings(); return true; }
    if (key === DesktopShortcut.OPEN_LOCAL && this.workspaceOpenLocalAvailable() && this.workspaceOpenLocalPath()) {
      this.openCurrentSessionInApp();
      return true;
    }
    if (this.panel !== 'session' || !this.sessionId) { return false; }
    if (key === DesktopShortcut.RIGHT_SIDEBAR) { this.toggleRightDock(); return true; }
    const session = this.groups.find((group: DesktopWorkspaceGroup): boolean =>
      group.id === this.workspaceId)?.sessions.find((row: SessionListItem): boolean => row.id === this.sessionId);
    if (session === undefined || this.archivedIds.has(session.id)) { return false; }
    if (key === DesktopShortcut.ARCHIVE) {
      if (!this.sessionRowActionAllowed(session.id, WORKSPACE_ARCHIVE_SESSION_ENDPOINT)) { return false; }
      this.archiveSession(session.id, this.accessibilityLabel(this.sessionLabel(session)));
      return true;
    }
    if (session.blank) { return false; }
    const detailOpen = this.rightDock.expanded || this.rightDock.floats.length > 0;
    if (key === DesktopShortcut.FORK && this.sessionRowActionAllowed(session.id, SESSION_FORK_ENDPOINT)) {
      this.forkFrom(session.id);
    } else if (key === DesktopShortcut.RENAME && !detailOpen && this.sessionRowActionAllowed(session.id, SESSION_RENAME_ENDPOINT)) {
      this.showRename(session.id, false, sessionListStoredTitle(session));
    } else if (key === DesktopShortcut.TOGGLE_READ && !detailOpen && this.readingReady &&
      this.sessionRowActionAllowed(session.id, SESSION_STATUS_MARK_ENDPOINT)) {
      this.markReading(session.id);
    } else {
      return false;
    }
    return true;
  }

  private dockPageRefreshBinding(tabId: string): (refresh: () => boolean) => (() => void) {
    const owner = this.sessionId;
    const data = this.data;
    return (refresh: () => boolean): (() => void) => {
      if (!owner || owner !== this.sessionId || data === undefined || this.data !== data || !this.pageActive) {
        return (): void => {};
      }
      const key = JSON.stringify([owner, tabId]);
      this.dockPageRefreshes.set(key, refresh);
      return (): void => {
        if (this.dockPageRefreshes.get(key) === refresh) { this.dockPageRefreshes.delete(key); }
      };
    };
  }

  private refreshDockPage(pane: number, tab: DesktopDockTab | undefined): boolean {
    if (tab === undefined) { return false; }
    if (tab.kind === DesktopDockKind.PREVIEW && !this.dockTabShown(pane, tab.id)) { return false; }
    if (tab.kind === DesktopDockKind.BROWSER || tab.kind === DesktopDockKind.PREVIEW) {
      return this.dockPageRefreshes.get(JSON.stringify([this.sessionId, tab.id]))?.() === true;
    }
    const host = this.data?.actions;
    if (tab.kind !== DesktopDockKind.FILES || host === undefined) { return false; }
    const link = this.fileNavigatorBinding(pane, tab);
    const navigator = this.fileNavigators.get(link.owner, link.paneId, link.sessionId, host, this.fileSearchPreferences());
    navigator.setWorkspaceRoot(link.root);
    navigator.refresh();
    return true;
  }

  private dockOccurrenceShortcut(event: KeyEvent, pane?: number, explicitTab: string = '',
    fromPaneContainer: boolean = false, fromTerminal: boolean = false): boolean {
    const chord = this.shortcutChordTracker.keyFor(event);
    if (event.type === KeyType.Up) {
      this.pressedDockShortcuts.delete(event.keyCode);
      this.clearChordFired();
      return false;
    }
    if (event.type !== KeyType.Down || event.metaKey === 1 || !this.workspaceShortcutsAvailable() ||
      this.accountOnboarding.visible || this.sessionPanelBack !== undefined || this.dockTabContext !== undefined ||
      this.panel !== 'session' || !this.sessionId || this.sessionId !== this.dockSessionId) { return false; }
    const key = desktopShortcutFromEvent(event);
    const chordRow = this.shortcutBindings.find((row: DesktopShortcutRow): boolean =>
      (row.id === DesktopShortcut.NEW_TERMINAL || row.id === DesktopShortcut.FILES ||
        row.id === DesktopShortcut.NEW_BROWSER || row.id === DesktopShortcut.SPLIT_DOCK ||
        (pane !== undefined && desktopShortcutIsDockCommand(row.id))) &&
      this.chordRowMatches(row, chord));
    const shortcut = chordRow !== undefined ? chordRow : this.shortcutBindings.find((row: DesktopShortcutRow): boolean =>
      (row.id === DesktopShortcut.NEW_TERMINAL || row.id === DesktopShortcut.FILES ||
        row.id === DesktopShortcut.NEW_BROWSER || row.id === DesktopShortcut.SPLIT_DOCK ||
        (pane !== undefined && desktopShortcutIsDockCommand(row.id))) &&
      !row.occupiedBy && !desktopShortcutIsChord(row.binding) && desktopShortcutEqual(row.binding, key));
    if (shortcut === undefined) {
      // 双主键的第一个键：吞掉，别让它变成单键命令或终端字节；不相关的组合一律放过。
      if (this.chordPrefixRow(chord, fromTerminal) !== undefined) {
        event.stopPropagation();
        return true;
      }
      return false;
    }
    const chordBinding = desktopShortcutIsChord(shortcut.binding);
    const pressed = chordBinding ? this.chordFired(event) : this.pressedDockShortcuts.has(key.code);
    const newTerminal = shortcut.id === DesktopShortcut.NEW_TERMINAL;
    const newBrowser = shortcut.id === DesktopShortcut.NEW_BROWSER;
    const openPage = newTerminal || newBrowser || shortcut.id === DesktopShortcut.FILES;
    const closePage = shortcut.id === DesktopShortcut.CLOSE_DOCK_TAB;
    const dock = pane === undefined ? undefined : this.rightDock.panes[pane];
    const tabId = explicitTab || dock?.active || '';
    const target = pane !== undefined && tabId ? this.dockStoredTab(pane, tabId) : undefined;
    const stale = pane !== undefined && ((pane >= 0 && (dock === undefined || !this.rightDock.expanded)) ||
      ((tabId || pane < 0) && target === undefined));
    if (shortcut.id === DesktopShortcut.SPLIT_DOCK) {
      // A disabled split still owns the chord. Only its first key-down may change the dock.
      if (!pressed) {
        if (chordBinding) { this.markChordFired(event); } else { this.pressedDockShortcuts.add(key.code); }
        if (!stale && pane !== undefined && pane >= 0 && target !== undefined &&
          (!fromPaneContainer || target.kind !== DesktopDockKind.TERMINAL)) { this.splitDock(); }
      }
      event.stopPropagation();
      return true;
    }
    // A key left unhandled by the terminal input during IME must not be handled by the enclosing pane.
    if (stale || (openPage && fromPaneContainer && target?.kind === DesktopDockKind.TERMINAL)) {
      if (openPage) { event.stopPropagation(); }
      return openPage;
    }
    if (closePage && target === undefined) { return false; }
    if (shortcut.id === DesktopShortcut.DOCK_FULLSCREEN && (pane === undefined || pane < 0)) { return false; }
    if (!pressed) {
      if (newTerminal) {
        if (pane !== undefined && target?.kind === DesktopDockKind.GUIDE) {
          this.launchDockTerminal(pane, '', target.id);
        } else {
          // A floating terminal keeps its occurrence; a new one goes to the last active dock pane.
          this.launchDockTerminal(pane !== undefined && pane >= 0 ? pane : this.rightDock.focus);
        }
      } else if (newBrowser) {
        this.openBrowserShortcut(pane, target);
      } else if (shortcut.id === DesktopShortcut.FILES) {
        this.dockFilesShortcut(pane, target);
      } else if (shortcut.id === DesktopShortcut.REFRESH_DOCK_PAGE && pane !== undefined) {
        if (!this.refreshDockPage(pane, target)) { return false; }
      } else if (closePage && pane !== undefined && target !== undefined) {
        if (this.dockTabMayClose(pane, target)) { this.closeDockTab(pane, target.id); }
        else { this.toggleRightDock(); }
      } else if (this.dockAutoFullscreen()) {
        this.toggleRightDock();
      } else if (pane !== undefined) {
        this.toggleDockFullscreen(pane);
      }
      if (chordBinding) { this.markChordFired(event); } else { this.pressedDockShortcuts.add(key.code); }
    }
    event.stopPropagation();
    return true;
  }

  private workspaceEnterShortcut(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ENTER || event.metaKey === 1) { return false; }
    const key = desktopShortcutFromEvent(event);
    if (!key.ctrl && !key.alt) { return false; }
    const row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean =>
      item.id !== DesktopShortcut.NEW_TERMINAL && item.id !== DesktopShortcut.FILES &&
      item.id !== DesktopShortcut.OPEN_LOCAL && !desktopShortcutIsDockCommand(item.id) &&
      !item.occupiedBy && !desktopShortcutIsChord(item.binding) && desktopShortcutEqual(item.binding, key));
    return row !== undefined && this.workspaceShortcut(row.id);
  }

  private terminalShortcut(event: KeyEvent): boolean {
    const chord = this.shortcutChordTracker.keyFor(event);
    if (event.type !== KeyType.Down) { return false; }
    let row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean => this.chordRowMatches(item, chord));
    if (row === undefined) {
      // 终端只吞能在终端里执行的双主键前缀，其余组合照常交给 PTY（不误发、也不拦截）。
      if (this.chordPrefixRow(chord, true) !== undefined) {
        event.stopPropagation();
        return true;
      }
      const key = desktopShortcutFromEvent(event);
      if (!key.ctrl && !key.alt) { return false; }
      row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean => !item.occupiedBy &&
        !desktopShortcutIsChord(item.binding) && desktopShortcutEqual(item.binding, key));
    }
    if (row === undefined) { return false; }
    if (![DesktopShortcut.REFERENCE, DesktopShortcut.SETTINGS,
      DesktopShortcut.RIGHT_SIDEBAR].includes(row.id)) { return false; }
    if (desktopShortcutIsChord(row.binding)) {
      if (this.chordFired(event)) {
        event.stopPropagation();
        return true;
      }
      this.markChordFired(event);
    }
    return this.workspaceShortcut(row.id);
  }

  /**
   * 工作台根回调里的通用双主键：走现有 `workspaceShortcut`，dock 系列命令留给 `dockOccurrenceShortcut`。
   * 单键完全不走这里——声明式 `.keyboardShortcut` 与 Enter/字号路径保持原样。
   */
  private workspaceChordShortcut(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 || !this.workspaceShortcutsAvailable()) { return false; }
    const chord = this.shortcutChordTracker.keyFor(event);
    if (this.chordSecondCode(chord) === 0) {
      if (this.chordPrefixRow(chord) === undefined) { return false; }
      event.stopPropagation();
      return true;
    }
    const row = this.shortcutBindings.find((item: DesktopShortcutRow): boolean =>
      this.chordRowMatches(item, chord) && item.id !== DesktopShortcut.NEW_TERMINAL &&
      item.id !== DesktopShortcut.FILES && !desktopShortcutIsDockCommand(item.id));
    if (row === undefined) { return false; }
    event.stopPropagation();
    if (this.chordFired(event)) { return true; }
    this.markChordFired(event);
    return this.workspaceShortcut(row.id);
  }

  private eligibleSidebarSessions(sessions: SessionListItem[]): SessionListItem[] {
    return sessions.filter((row: SessionListItem): boolean => desktopSidebarTopLevel(row) &&
      (!row.blank || row.id === this.sessionId));
  }

  private orderedSidebarSessions(sessions: SessionListItem[], account: string, archived: Set<string>,
    sectioned: boolean = false): SessionListItem[] {
    const saved = this.sidebarOrdering === DesktopSessionOrdering.MANUAL ? this.manualOrders.get(account) ?? [] : undefined;
    return sectioned ? desktopSessionRows(sessions, saved, this.pinned, archived, this.sessionId) :
      desktopSessionOrder(sessions, saved, this.pinned, archived, this.sessionId);
  }

  private snapshotSessionOrders(): Map<string, string[]> {
    const orders = new Map<string, string[]>();
    const archived = this.archivedIds;
    for (const group of this.groups) {
      const account = desktopSessionAccount(DesktopSessionGrouping.WORKSPACE, group.id);
      const members = this.eligibleSidebarSessions(group.sessions);
      orders.set(account, this.orderedSidebarSessions(members, account, archived).map((row: SessionListItem): string => row.id));
    }
    const flat = desktopSessionAccount(DesktopSessionGrouping.FLAT, '');
    const visible = this.eligibleSidebarSessions(this.sessionSummaries);
    orders.set(flat, this.orderedSidebarSessions(visible, flat, archived).map((row: SessionListItem): string => row.id));
    return orders;
  }

  private reconcileSessionOrders(newPins: string[]): void {
    const orders = this.snapshotSessionOrders();
    if (newPins.length > 0) {
      const pinned = new Set<string>(newPins);
      orders.forEach((rows: string[], account: string): void => {
        const members = new Set<string>(rows);
        const leading = newPins.filter((id: string): boolean => members.has(id));
        orders.set(account, leading.concat(rows.filter((id: string): boolean => !pinned.has(id))));
      });
    }
    if (!desktopSessionOrdersEqual(this.manualOrders, orders)) {
      this.manualOrders = orders;
      this.saveSidebarView();
    }
  }

  private filterGroups(): void {
    const archived = this.archivedIds;
    const matches: DesktopWorkspaceGroup[] = [];
    const flat = this.sidebarGrouping === DesktopSessionGrouping.FLAT;
    const single: DesktopWorkspaceGroup = { id: '', path: '', title: $r('app.string.desktop_sidebar_sessions'),
      sessions: this.sessionSummaries };
    const groups = flat ? [single] : this.groups;
    for (const group of groups) {
      const account = desktopSessionAccount(this.sidebarGrouping, group.id);
      const visible = this.eligibleSidebarSessions(group.sessions).filter((row: SessionListItem): boolean => {
        const isArchived = archived.has(row.id);
        return (this.archiveFilter === DesktopArchiveFilter.ALL ||
          isArchived === (this.archiveFilter === DesktopArchiveFilter.ONLY));
      });
      if (visible.length > 0 || (this.archiveFilter !== DesktopArchiveFilter.ONLY && group.id)) {
        const sessions = this.orderedSidebarSessions(visible, account, archived, true);
        matches.push({ id: group.id, path: group.path, title: group.title, sessions: sessions });
      }
    }
    this.visibleGroups = matches;
    if (flat) {
      this.flatSessions.replace(matches[0]?.sessions ?? [], new Set<string>(this.pinned), archived);
    } else {
      this.flatSessions.clear();
      this.raiseSidebarWatermarks();
    }
  }

  private collectSidebarAttention(): void {
    const attention = new Set<string>();
    this.sidebarPending.forEach((_, id: string): void => { attention.add(id); });
    this.runningSidebarChildren.forEach((_, id: string): void => { attention.add(id); });
    this.unreadSessions.forEach((_, id: string): void => { attention.add(id); });
    if (attention.size !== this.sidebarAttention.size || Array.from(attention).some((id: string): boolean =>
      !this.sidebarAttention.has(id))) { this.sidebarAttention = attention; }
  }

  private sidebarHasOverflow(): boolean {
    return this.sidebarGrouping !== DesktopSessionGrouping.FLAT && !this.query.trim();
  }

  private sidebarRequired(group: DesktopWorkspaceGroup): number {
    return desktopSidebarRequired(group.sessions, this.panel === 'session' ? this.sessionId : '', this.sidebarAttention);
  }

  private raiseSidebarWatermarks(): void {
    if (!this.sidebarHasOverflow()) { return; }
    let raised: Map<string, number> | undefined;
    for (const section of this.sidebarSections()) {
      if (section.header) { continue; }
      const group = section.group;
      const needed = this.sidebarRequired(group);
      if (needed <= (this.sidebarWatermarks.get(group.id) ?? SIDEBAR_SESSION_PAGE)) { continue; }
      raised = raised ?? new Map<string, number>(this.sidebarWatermarks);
      raised.set(group.id, needed);
    }
    if (raised !== undefined) { this.sidebarWatermarks = raised; }
  }

  private sidebarLimit(group: DesktopWorkspaceGroup): number {
    return Math.max(this.sidebarRequired(group), this.sidebarWatermarks.get(group.id) ?? SIDEBAR_SESSION_PAGE);
  }

  private sidebarVisibleEnd(group: DesktopWorkspaceGroup): number {
    const sessions = group.sessions;
    if (!this.sidebarHasOverflow()) { return sessions.length; }
    return desktopSidebarPrefixLength(sessions, this.sidebarLimit(group));
  }

  private visibleSidebarSessions(group: DesktopWorkspaceGroup): SessionListItem[] {
    const sessions = group.sessions;
    const end = this.sidebarVisibleEnd(group);
    return end < sessions.length ? sessions.slice(0, end) : sessions;
  }

  private sidebarHiddenCount(group: DesktopWorkspaceGroup): number {
    return group.sessions.length - this.sidebarVisibleEnd(group);
  }

  private sidebarOverflowLabel(group: DesktopWorkspaceGroup): Resource {
    const hidden = this.sidebarHiddenCount(group);
    return hidden > 0 ? $r('app.string.desktop_sidebar_show_more', hidden) :
      $r('app.string.desktop_sidebar_show_less');
  }

  private showSidebarOverflow(group: DesktopWorkspaceGroup): boolean {
    return this.sidebarHasOverflow() &&
      desktopSidebarPrefixLength(group.sessions, this.sidebarRequired(group)) < group.sessions.length;
  }

  private toggleSidebarOverflow(group: DesktopWorkspaceGroup): void {
    const marks = new Map<string, number>(this.sidebarWatermarks);
    const hidden = this.sidebarHiddenCount(group);
    if (hidden === 0) { marks.delete(group.id); }
    else { marks.set(group.id, this.sidebarLimit(group) + SIDEBAR_SESSION_PAGE); }
    this.sidebarWatermarks = marks;
  }

  private revealSidebarSession(groupId: string, sessionId: string): void {
    if (!this.sidebarHasOverflow()) { return; }
    const group = this.visibleGroups.find((row: DesktopWorkspaceGroup): boolean => row.id === groupId);
    if (group === undefined) { return; }
    const needed = desktopSidebarRevealDepth(group.sessions, sessionId);
    if (needed > this.sidebarLimit(group)) {
      const marks = new Map<string, number>(this.sidebarWatermarks);
      marks.set(groupId, needed);
      this.sidebarWatermarks = marks;
    }
    this.raiseSidebarWatermarks();
  }

  private forgetSidebarWatermarks(id: string): void {
    const marks = new Map<string, number>(this.sidebarWatermarks);
    const parents = this.sidebarGrouping === DesktopSessionGrouping.TREE ? desktopWorkspaceParents(this.groups) : undefined;
    for (const key of this.sidebarWatermarks.keys()) {
      for (let owner: string | undefined = key; owner !== undefined; owner = parents?.get(owner)) {
        if (owner === id) {
          marks.delete(key);
          break;
        }
      }
    }
    if (marks.size !== this.sidebarWatermarks.size) { this.sidebarWatermarks = marks; }
  }

  private sidebarSections(): DesktopSidebarSection[] {
    const searching: boolean = this.query.trim().length > 0;
    if (this.sidebarSectionsValid && this.sidebarSectionsSource === this.visibleGroups &&
      this.sidebarSectionsGrouping === this.sidebarGrouping && this.sidebarSectionsExpanded === this.expandedIds &&
      this.sidebarSectionsSearch === searching) {
      return this.sidebarSectionsCache;
    }
    const sections: DesktopSidebarSection[] =
      desktopSidebarSections(this.visibleGroups, this.sidebarGrouping, this.expandedIds, searching);
    this.sidebarSectionsValid = true;
    this.sidebarSectionsSource = this.visibleGroups;
    this.sidebarSectionsGrouping = this.sidebarGrouping;
    this.sidebarSectionsExpanded = this.expandedIds;
    this.sidebarSectionsSearch = searching;
    this.sidebarSectionsCache = sections;
    return sections;
  }

  private revealWorkspace(id: string): void {
    const parents = this.sidebarGrouping === DesktopSessionGrouping.TREE ? desktopWorkspaceParents(this.groups) : undefined;
    const expanded = new Set<string>(this.expandedIds);
    for (let current: string | undefined = id; current !== undefined; current = parents?.get(current)) {
      expanded.add(current);
    }
    if (expanded.size !== this.expandedIds.length) { this.expandedIds = Array.from(expanded); }
  }

  private isExpanded(id: string): boolean {
    return this.query.trim().length > 0 || this.expandedIds.includes(id);
  }

  private workspaceExpanded(id: string): boolean {
    const seed = this.ready ? undefined : this.workbenchSeedModel();
    return seed === undefined ? this.isExpanded(id) : this.seedExpandedWorkspaces(seed).includes(id);
  }

  private toggleWorkspace(id: string): void {
    if (this.expandedIds.includes(id)) {
      this.expandedIds = this.expandedIds.filter((item: string): boolean => item !== id);
      this.forgetSidebarWatermarks(id);
    } else {
      this.expandedIds = [...this.expandedIds, id];
      this.raiseSidebarWatermarks();
    }
    this.saveSidebarView();
  }

  private sessionLabel(session: SessionListItem): ResourceStr {
    return session.title || $r('app.string.desktop_experiment_unnamed');
  }

  private selectSession(group: DesktopWorkspaceGroup, session: SessionListItem,
    subagent: DesktopSubagentEntry | undefined = desktopSubagentFromSummary(session), preparedOwner?: () => void): void {
    const handoff = this.directWorkspaceTakeover;
    if (handoff !== undefined && (handoff.data.sessionId !== session.id || handoff.data.workspaceId !== group.id ||
      subagent !== undefined)) { this.clearDirectWorkspaceBodyHandoff(); }
    this.landingPreset = '';
    if (this.dockSessionId !== session.id) {
      this.dockSessionId = session.id;
      this.dockTabContext = undefined;
      this.clearDockGesture();
      this.rightDock = this.docks.get(session.id) ??
        readDesktopDock(this.getUIContext().getHostContext(), this.selectionHost, session.id);
      this.docks.set(session.id, this.rightDock);
      this.data?.terminalRetentions.setTabs(session.id, desktopDockTerminalIds(this.rightDock));
    }
    const changing = this.sessionId !== session.id;
    if (changing) {
      if (this.seedRetained?.sessionId !== session.id) { this.seedRetained = undefined; }
      this.pressedDockShortcuts.clear();
      this.closeSidebarRowContext();
      this.advanceNativeSelection();
      this.terminalRename = undefined;
      this.terminalCreateRequest = undefined;
      this.referenceOffer = undefined;
      this.closeFeedback();
      this.resetSessionFeedbackNotices();
      this.closeImagePreview();
      this.draft = this.readDraft(session.id);
      this.transcriptAnchorFirst = -1;
      this.transcriptAnchorCount = 0;
      this.attachments = this.attachmentsBySession.get(session.id) ?? [];
      this.chatError = '';
    }
    if (changing) {
      this.resetTimelineLocation();
      this.timelineBrowse = this.timelineBrowses.get(session.id) ?? emptyDesktopTimelineBrowse();
      this.timelineSharedView = this.timelineSharedViews.get(session.id) ?? new DesktopTimelineSharedView();
      this.timelineSharedViews.set(session.id, this.timelineSharedView);
    }
    this.sessionId = session.id;
    this.composerWriterSessionCleared = false;
    this.selectedSubagent = subagent;
    if (subagent === undefined) { this.rememberSession(session.id); }
    else { this.rememberChildSession(group, subagent); }
    this.workspaceId = group.id;
    this.selectedTitle = this.sessionLabel(session);
    this.selectedSessionDirectory = session.cwd;
    this.selectedWorkspaceTitle = group.title;
    this.data?.conversation.open(session.id, subagent, preparedOwner);
    this.syncAgentTerminalWatch();
    if (changing && this.ready) { this.filterGroups(); }
    // Selection is the target: a pending intent on another session is dropped.
    this.syncDraftSend();
    this.closeSidebarDrawer();
  }

  private openSubagent(entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[], aside: boolean = false): void {
    if (entry.mode === 'external') { return; }
    for (const parent of parents) { this.subagentAddresses.set(parent.id, parent); }
    this.subagentAddresses.set(entry.id, entry);
    const title = entry.label || entry.name;
    if (aside) { this.showDockChat({ id: entry.id, subagent: entry }, title); }
    else { this.openRelatedSession(entry.id, title, entry); }
  }

  private showDockChat(target: DesktopDockChatTarget, title: string, destination?: number): void {
    if (!this.sessionId || !target.id || target.id === this.sessionId) { return; }
    const tab = desktopDockChatTab(target, title);
    const exists = this.rightDock.panes.some((pane: DesktopDockPane): boolean =>
      pane.tabs.some((item: DesktopDockTab): boolean => item.id === tab.id)) ||
      this.rightDock.floats.some((panel: DesktopDockFloat): boolean => panel.tab.id === tab.id);
    const layout = destination === undefined && !exists && this.rightDock.panes[0].tabs.length > 0 && this.canSplitDock() &&
      this.dockAvailableWidth() >= DOCK_SPLIT_MIN_WIDTH ?
      desktopDockSplit(this.rightDock) : this.rightDock;
    this.setDock(desktopDockOpen(layout, tab, true, destination));
  }

  private openSubagentParent(child: DesktopSubagentEntry): void {
    const parent = this.subagentAddresses.get(child.parentId);
    this.openRelatedSession(child.parentId, parent?.label || parent?.name || child.parentId, parent);
  }

  private openRelatedSession(id: string, title: string, subagent?: DesktopSubagentEntry): void {
    const current = this.groups.find((group: DesktopWorkspaceGroup): boolean => group.id === this.workspaceId);
    const group = this.groups.find((candidate: DesktopWorkspaceGroup): boolean =>
      candidate.sessions.some((session: SessionListItem): boolean => session.id === id)) ?? current;
    if (group === undefined) { return; }
    const session = this.sessionSummaries.find((item: SessionListItem): boolean => item.id === id);
    const target: SessionListItem = session ?? { id: id, title: title, cwd: this.selectedSessionDirectory,
      createdAt: subagent?.createdAt ?? 0, updatedAt: 0, running: false, blank: false, raw: '',
      parentSessionId: subagent?.parentId ?? '', origin: subagent ? 'subagent' : '' };
    this.selectSession(group, target, subagent ?? desktopSubagentFromSummary(target));
    if (subagent?.label) { this.selectedTitle = subagent.label; }
    this.panel = 'session';
  }

  private draftStore(): DesktopComposerDraftStore {
    if (this.composerDraftStore === undefined) {
      this.composerDraftStore = new DesktopComposerDraftStore(this.getUIContext().getHostContext());
    }
    return this.composerDraftStore;
  }

  /**
   * After a confirmed boundary on this Host, stop exposing every draft
   * surface that could still hold pre-boundary text. Nothing on disk is deleted
   * or overwritten: the store's durable generation makes the old keys unreachable.
   * Callbacks captured before the bump are rejected by their latched epoch, so a
   * late onChange/send/settle cannot replay an old draft into the new generation.
   */
  private revokeDraftsForGeneration(host: string): void {
    if (!host) { return; }
    // Bump first: resets below can synchronously fire an editor callback, and it
    // must already be latched to the new generation before that callback runs.
    this.draftFenceEpoch++;
    this.composerWriterLeaseEpoch++;
    this.clearColdDraftPromotion();
    this.draft = EMPTY_DESKTOP_DRAFT;
    this.seedDrafts = new Map<string, DesktopComposerDraft>();
    this.seedDraftOrigin = '';
    this.attachments = [];
    this.attachmentsBySession.clear();
    this.chatError = '';
    this.draftSend.abort();
    this.draftSendNotice = '';
    this.draftSendNoticeKey = '';
    this.hostStartupSendNotice = '';
    this.draftSendCancelVisible = false;
    this.draftSendStartedBeforeHost = false;
    this.draftSendUserEdits = 0;
    this.draftSendRestoreNoted = false;
    this.draftSendScope = '';
    this.draftSendScopeSession = '';
    this.draftSendScopeOrigin = '';
    this.draftSendStorageScope = '';
    this.composerDraftStore?.flush();
  }

  /**
   * Feed only authoritative, identity-gated account state into the fence.
   * A carrier-ended or stopped watch publishes an apparent signed-out without a
   * definitive state; `confirmedIdentity()` is undefined for those and they are
   * ignored here. A missing/disconnected profile stays unknown (no switch).
   */
  private noteDraftAccountBoundary(owner: DesktopWorkspaceData, snapshot: DesktopAccountDetailsSnapshot): void {
    const host = this.composerDraftHost;
    if (!host || !this.pageActive || this.data !== owner) { return; }
    const authoritative = owner.accountNotices.confirmedIdentity();
    if (authoritative === undefined || authoritative.signedIn !== snapshot.identity.signedIn ||
      authoritative.revision !== snapshot.identity.revision) { return; }
    const profileId = snapshot.identity.signedIn ? snapshot.profileId : '';
    if (!this.draftStore().noteAccount(host, profileId, snapshot.identity.signedIn)) { return; }
    // 同一 Host 内确认换号不会 disconnect，Host 世代不会自己变；把这次的
    // 权威身份边界交给设置写队列，旧账号的排队写/草稿必须 fail closed。
    SessionHub.shared().noteSettingAccountBoundary();
    this.revokeDraftsForGeneration(host);
    // A confirmed profile-to-profile switch (like a sign-out) must not keep a
    // prepared local resume from the previous account alive.
    this.revokeLocalResumeForAccount(owner);
  }

  /** Confirmed sign-out reported directly by the native account dialog. */
  private noteDraftAccountSignedOut(owner: DesktopWorkspaceData): void {
    const host = this.composerDraftHost;
    if (!this.pageActive || this.data !== owner) { return; }
    this.skinAccountEpoch++;
    this.invalidateSkinCache();
    if (host && this.draftStore().noteAccount(host, '', false)) {
      SessionHub.shared().noteSettingAccountBoundary();
      this.revokeDraftsForGeneration(host);
    }
    this.revokeLocalResumeForAccount(owner);
  }

  private readDraft(session: string): DesktopComposerDraft {
    return session && this.composerDraftHost ?
      this.draftStore().read(this.composerDraftHost, session) : EMPTY_DESKTOP_DRAFT;
  }

  private storeDraft(session: string, value: DesktopComposerDraft): void {
    if (!session || !this.composerDraftHost) { return; }
    this.draftStore().write(this.composerDraftHost, session, value);
    if (this.sessionId === session) { this.draft = value; }
  }

  private clearSession(forgetSaved: boolean = false): void {
    this.composerWriterSessionCleared = true;
    // Closing the session drops the painted transcript and the pending send.
    this.seedRetained = undefined;
    this.draftSend.cancel();
    this.refreshDraftSendView();
    if (this.sessionId || forgetSaved) {
      this.advanceNativeSelection();
      this.clearDirectWorkspaceBodyHandoff();
    }
    if (forgetSaved) { this.rememberSession(''); }
    this.terminalRename = undefined;
    this.closeFeedback();
    this.resetSessionFeedbackNotices();
    this.closeImagePreview();
    this.resetTimelineLocation();
    this.sessionId = '';
    this.selectedSubagent = undefined;
    this.terminalCreateRequest = undefined;
    this.dockTabContext = undefined;
    this.dockSessionId = '';
    this.clearDockGesture();
    this.rightDock = emptyDesktopDock();
    this.referenceOffer = undefined;
    this.selectedTitle = '';
    this.draft = EMPTY_DESKTOP_DRAFT;
    this.attachments = [];
    this.chatError = '';
    this.data?.conversation.open('');
    this.syncAgentTerminalWatch();
    this.syncDraftSend();
  }

  /**
   * Shared enable gate for these two sidebar "new session" buttons only.
   * newSession() keeps its own head guard for data / ready / creating and
   * returns silently until the host lists exist; switching() has no counterpart
   * in newSession(), so it is gated here at the buttons.
   * Order matters: ready is the @State, so it is read first. A cold build
   * (data still undefined) then subscribes to it; reading data first used to
   * short-circuit and leave this button stale once the host lists arrived.
   */
  private canStartNewSession(): boolean {
    return this.ready && this.data !== undefined && !this.creating && !this.switching;
  }

  /** Screen-reader state for these two sidebar buttons while the core connects. */
  private newSessionEntryState(): ResourceStr | undefined {
    return this.ready && this.data !== undefined ? undefined : $r('app.string.connecting_local_core');
  }

  private async newSession(targetWorkspaceId?: string, prompt: string = '', preset: string = ''): Promise<void> {
    const data = this.data;
    if (data === undefined || !this.ready || this.creating) {
      return;
    }
    this.clearDirectWorkspaceBodyHandoff();
    const current = this.sessionId ? this.groups.find((group: DesktopWorkspaceGroup): boolean =>
      !!group.id && group.id === this.workspaceId) : undefined;
    const preferred = targetWorkspaceId ?? current?.id ??
      (this.sessionId && this.selectedSessionDirectory ? this.groups.find((group: DesktopWorkspaceGroup): boolean =>
        !!group.id && group.path === this.selectedSessionDirectory)?.id : undefined) ?? data.creatorWorkspace(this.sessionId);
    const workspace = this.groups.find((group: DesktopWorkspaceGroup): boolean => !!group.id && group.id === preferred);
    if (workspace === undefined) {
      if (prompt) {
        this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_plugin_entry_workspace_required') });
      } else if (targetWorkspaceId === undefined) { this.addWorkspace(); }
      return;
    }
    this.creating = true;
    this.pendingNewSession = undefined;
    this.chatError = '';
    const previousWorkspace = this.workspaceId;
    const previousSession = this.sessionId;
    const previousPanel = this.panel;
    const version = this.advanceNativeSelection();
    const wantedPreset = preset || (previousSession || prompt ? '' : this.landingPreset);
    const created = await data.createSession(workspace.id, wantedPreset)
      .catch((): DesktopSessionCreation => ({ id: '', problem: '' }));
    if (!this.pageActive || this.data !== data) {
      return;
    }
    this.creating = false;
    if (this.nativeSelectionVersion !== version || this.workspaceId !== previousWorkspace ||
      this.sessionId !== previousSession || this.panel !== previousPanel) { return; }
    const id = created.id;
    if (!id || (prompt && this.busySessions.includes(id))) {
      this.getUIContext().getPromptAction().showToast({
        message: created.problem || $r('app.string.desktop_chat_create_failed')
      });
      return;
    }
    this.pendingNewSession = { id: id, workspace: workspace.id, sourceSession: previousSession,
      sourceWorkspace: previousWorkspace, sourcePanel: previousPanel, sourceVersion: version, prompt: prompt };
    this.openPendingNewSession();
  }

  private openPendingNewSession(): void {
    const pending = this.pendingNewSession;
    if (pending === undefined) { return; }
    if (this.workspaceId !== pending.sourceWorkspace || this.sessionId !== pending.sourceSession ||
      this.panel !== pending.sourcePanel || this.nativeSelectionVersion !== pending.sourceVersion ||
      this.archivedIds.has(pending.id)) { this.pendingNewSession = undefined; return; }
    const group = this.groups.find((item: DesktopWorkspaceGroup): boolean => item.id === pending.workspace);
    const session = group?.sessions.find((item: SessionListItem): boolean => item.id === pending.id);
    if (group === undefined || session === undefined) { return; }
    this.pendingNewSession = undefined;
    if (pending.prompt) {
      const draft = this.readDraft(pending.id);
      this.storeDraft(pending.id, { text: draft.text ? draft.text + '\n' + pending.prompt : pending.prompt,
        references: draft.references });
    }
    this.pickWorkspace(group);
    this.selectSession(group, session);
    this.panel = 'session';
  }

  private createPluginDraft(prompt: Resource): void {
    this.newSession(undefined, this.accessibilityLabel(prompt), 'cordis');
  }

  private startPresetCreator(): void {
    if (!this.ready || this.creating || this.data === undefined) { return; }
    if (this.groups.some((group: DesktopWorkspaceGroup): boolean => !!group.id)) {
      this.newSession(undefined, '', 'cordis');
      return;
    }
    this.clearSession(true);
    this.workspaceId = '';
    this.selectedWorkspaceTitle = '';
    this.panel = 'session';
    this.landingPreset = 'cordis';
  }

  private async chatAction(run: (id: string) => Promise<string>, sentDraft?: DesktopComposerDraft,
    id: string = this.sessionId): Promise<string> {
    const data = this.data;
    const epoch = this.draftFenceEpoch;
    if (id.length === 0 || data === undefined || this.busySessions.includes(id)) {
      return this.localized($r('app.string.desktop_dock_chat_unavailable'));
    }
    this.busySessions = [...this.busySessions, id];
    if (this.sessionId === id) { this.chatError = ''; }
    let error: string;
    try { error = await run(id); } catch (_) { error = this.localized($r('app.string.desktop_workspace_r14_chat_failed')); }
    if (!this.pageActive || this.data !== data) { return error; }
    this.busySessions = this.busySessions.filter((other: string): boolean => other !== id);
    if (epoch !== this.draftFenceEpoch) { return ''; }
    const currentDraft = this.readDraft(id);
    if (error.length === 0 && sentDraft !== undefined && currentDraft.text && sameDesktopDraft(currentDraft, sentDraft)) {
      this.storeDraft(id, EMPTY_DESKTOP_DRAFT);
    }
    if (this.sessionId === id) {
      this.chatError = error;
    }
    return error;
  }

  /* ───────── 碰一碰原生投递（只入草稿，绝不自动提交） ───────── */

  /**
   * 接管本窗已由 EntryAbility 在 PC 档 bootstrap 的接收器，不自行 acquire/start，
   * 因此非 PC 档/未 bootstrap 时不会新建注册（PC 设备边界不变）。
   * 建窗与页面挂载的竞态只补查一次，不轮询。
   */
  private startKnockReceiver(): void {
    if (!this.active || !this.pageActive) { return; }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext();
    if (ctx === undefined) { return; }
    const winId: number = this.getUIContext().getWindowId() ?? -1;
    const receiver: KnockShareReceiver | undefined = KnockShareReceiver.existing(winId);
    if (receiver !== undefined && this.knockLookupTimer >= 0) {
      clearTimeout(this.knockLookupTimer);
      this.knockLookupTimer = -1;
    }
    if (receiver === undefined) {
      if (!this.knockLookupRetried) {
        this.knockLookupRetried = true;
        this.knockLookupTimer = setTimeout((): void => {
          this.knockLookupTimer = -1;
          if (this.active && this.pageActive && this.pageVisible && this.knockReceiver === undefined) {
            this.startKnockReceiver();
          }
        }, KNOCK_LOOKUP_DELAY_MS);
      }
      return;
    }
    this.knockReceiver = receiver;
    // 复位 Web 壳可能留下的诊断闭包，避免持有已销毁页面；owner 是实例级唯一值，
    // 旧页面退出时只摘自己的钩子，同一会话重挂后可以继续处理原批次。
    receiver.resetWriteDiag();
    receiver.setOnFiles((): void => {
      this.deliverKnockFiles(receiver);
    }, this.knockOwner);
    this.deliverKnockFiles(receiver);
  }

  /** 页面销毁：只摘本页钩子；认领批次留在接收器，按 token 等本目的地重挂。 */
  private detachKnockReceiver(): void {
    if (this.knockLookupTimer >= 0) { clearTimeout(this.knockLookupTimer); this.knockLookupTimer = -1; }
    this.knockReadyDestination = '';
    this.knockArrivalPending = false;
    const receiver: KnockShareReceiver | undefined = this.knockReceiver;
    this.knockReceiver = undefined;
    if (receiver !== undefined) { receiver.detachPage(this.knockOwner); }
  }

  /**
   * 有效主输入框判定：复用与发消息同一条 mainComposerActionGuard，仅换 FILE_UPLOAD_ENDPOINT。
   * 子会话（addressed child）不在原生附件管线内，单独拒绝并提示。
   */
  private knockComposerValid(receiver: KnockShareReceiver): boolean {
    const data: DesktopWorkspaceData | undefined = this.data;
    const id: string = this.sessionId;
    if (this.knockReceiver !== receiver || !this.active || !this.pageActive || !this.pageVisible) { return false; }
    if (data === undefined || id.length === 0 || this.workbenchSessionId() !== id) { return false; }
    return this.mainComposerActionGuard(data, id)(id, FILE_UPLOAD_ENDPOINT);
  }

  /** 碰一碰的用户可见错误要按当前语言渲染：`chatError` 是 string（宿主回填的错误也是 string），
   *  所以资源在这里就地取字符串。与 WebUI 的 `t('tapShare.unsupported')` 同类，遵循 DesktopAccountPane.ets:322 的既有写法。 */
  private localized(key: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(key.id) ?? '';
  }

  private localizedArg(key: Resource, argument: string): string {
    return this.localized(key).split('%1$s').join(argument);
  }

  /** 聊天拒绝哨兵兼容原始中文与按当前语言渲染后的文案（R14 LOC-15）。
   *  R15 LOC15-01：返回端 DesktopConversation 用 desktop_chat_r14_*，比较端必须同键（英文译文与 workspace 组不同）。 */
  private chatRefused(result: string): boolean {
    return result === '当前会话已切换' || result === '当前会话暂不可操作' ||
      result === this.localized($r('app.string.desktop_chat_r14_session_switched')) ||
      result === this.localized($r('app.string.desktop_chat_r14_action_unavailable')) ||
      result === this.localized($r('app.string.desktop_workspace_r14_session_switched')) ||
      result === this.localized($r('app.string.desktop_dock_chat_unavailable'));
  }

  private sendUnconfirmed(result: string): boolean {
    return result === '宿主未确认发送' ||
      result === this.localized($r('app.string.desktop_chat_r14_send_unconfirmed')) ||
      result === this.localized($r('app.string.desktop_workspace_r14_send_unconfirmed'));
  }

  private knockDestination(id: string): string {
    const generation = this.draftStore().generation(this.composerDraftHost);
    return JSON.stringify([this.hostUrl, this.selectionHost, this.workspaceId, id, generation]);
  }

  /** 事件驱动排水：文件到达 / 页面显示 / 选中会话与权限更新（syncDraftSend）。 */
  private deliverKnockFiles(receiver: KnockShareReceiver): void {
    if (this.knockReceiver !== receiver) { return; }
    if (this.knockDraining) {
      // 排水期间的第二次到达/切换/显示只记一次；结束时再跑一趟，不并发、不热循环
      this.knockArrivalPending = true;
      return;
    }
    const data: DesktopWorkspaceData | undefined = this.data;
    if (data === undefined) { return; }
    const id: string = this.sessionId;
    if (id.length > 0 && this.subagentAddresses.has(id)) {
      if (receiver.hasPending()) { this.chatError = this.localized($r('app.string.desktop_knock_unsupported')); }
      return;
    }
    if (!this.knockComposerValid(receiver)) {
      // 未选中有效主输入框：认领批次留在接收器按 token 等原目的地，pending 也不动
      return;
    }
    const token: string = this.knockDestination(id);
    const files: Array<KnockFile> = receiver.claimPending(token, this.knockOwner);
    if (files.length === 0) { return; }
    this.knockDraining = true;
    void this.stageKnockFiles(receiver, data, id, token, files);
  }

  /** 批次已绑定到 data/id：只在原目的地暂存；失败只提示，不回退无作用域 FIFO。 */
  private async stageKnockFiles(receiver: KnockShareReceiver, data: DesktopWorkspaceData, id: string,
    token: string, files: Array<KnockFile>): Promise<void> {
    const stillCurrent = (): boolean => {
      const live: DesktopWorkspaceData | undefined = this.data;
      return live !== undefined && live === data && this.sessionId === id &&
        this.knockReceiver === receiver && this.knockComposerValid(receiver) &&
        this.knockDestination(id) === token &&
        !this.subagentAddresses.has(id);
    };
    try {
      for (let i = 0; i < files.length; i++) {
        const file: KnockFile = files[i];
        if (!stillCurrent()) { break; }
        let bytes: ArrayBuffer;
        try {
          bytes = await decodeKnockBytes(file.base64);
        } catch (_) {
          if (!stillCurrent()) { break; }
          receiver.ackClaimed(this.knockOwner, file);
          this.chatError = this.localized($r('app.string.desktop_knock_read_failed'));
          receiver.diag('decode fail');
          continue;
        }
        if (!stillCurrent()) { break; }
        const allowed = this.mainComposerActionGuard(data, id);
        const mime: string = file.mime.length > 0 ? file.mime : KNOCK_MIME_FALLBACK;
        let acked: boolean = false;
        const problem: string = await this.stageAttachment(data, id, file.name, bytes, mime,
          data.conversation, (): boolean => allowed(id, FILE_UPLOAD_ENDPOINT), (): void => {
            acked = receiver.ackClaimed(this.knockOwner, file);
          });
        if (!acked && problem.length === 0) { break; } // 作用域已变，未落草稿：留认领等原目标
        if (problem.length > 0) {
          if (!stillCurrent()) { break; }
          receiver.ackClaimed(this.knockOwner, file);
          this.chatError = this.localized($r('app.string.desktop_knock_upload_failed'));
          receiver.diag('stage fail');
          continue; // 只提示，不因失败再触发排水
        }
        receiver.diag(`staged size=${file.size}`);
      }
    } finally {
      this.knockDraining = false;
      receiver.finishClaim(this.knockOwner);
      if (this.knockArrivalPending) {
        this.knockArrivalPending = false;
        if (this.knockReceiver === receiver) { this.deliverKnockFiles(receiver); }
      }
    }
  }

  private attachDocument(): void {
    const data = this.data;
    if (data !== undefined) {
      const allowed = this.mainComposerActionGuard(data, this.sessionId);
      this.chatAction((id: string): Promise<string> => this.pickConversationDocuments(
        data, id, data.conversation, (): boolean => allowed(id, FILE_UPLOAD_ENDPOINT)));
    }
  }

  private async pickConversationDocuments(data: DesktopWorkspaceData, id: string, conversation: DesktopConversation,
    current: () => boolean): Promise<string> {
    if (!current() || this.subagentAddresses.has(id)) { return ''; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return this.localized($r('app.string.desktop_workspace_r14_file_picker_unavailable')); }
    try {
      const picked = await pickDocumentUris(context, 500);
      if (!current()) { return ''; }
      if (picked.outcome === PickOutcome.CANCELLED) { return ''; }
      if (picked.outcome !== PickOutcome.PICKED) { return picked.reason; }
      return await this.stageDocuments(data, id, picked.uris, conversation, current);
    } catch (_) {
      return this.localized($r('app.string.desktop_workspace_r14_read_selected_file_failed'));
    }
  }

  private async stageDocuments(data: DesktopWorkspaceData, id: string, uris: string[],
    conversation: DesktopConversation, current: () => boolean): Promise<string> {
    const problems: string[] = [];
    for (const uri of uris) {
      if (!current()) { return ''; }
      const problem = await this.stageDocument(data, id, uri, conversation, current);
      if (problem) { problems.push(problem); }
    }
    return problems.join('\n');
  }

  private attachDroppedFiles(files: DesktopDroppedFiles): void {
    const data = this.data;
    if (data === undefined) { return; }
    const allowed = this.mainComposerActionGuard(data, this.sessionId);
    this.chatAction((id: string): Promise<string> => this.stageDroppedDocuments(
      data, id, files, data.conversation, (): boolean => allowed(id, FILE_UPLOAD_ENDPOINT)));
  }

  private composerImageUri(uri: string): boolean {
    const query = uri.indexOf('?');
    const path = query < 0 ? uri : uri.substring(0, query);
    let name = path.substring(path.lastIndexOf('/') + 1);
    try { name = decodeURIComponent(name); } catch (_) {}
    return new RegExp('\\.(?:png|jpe?g|webp|gif)$', 'i').test(name);
  }

  private composerChildBatchError(id: string, files: DesktopDroppedFiles): string {
    const child = this.subagentAddresses.get(id);
    if (child === undefined) { return ''; }
    if (child.mode !== 'continuable') { return this.localized($r('app.string.desktop_workspace_r14_child_readonly')); }
    return files.hasFolder || files.uris.some((uri: string): boolean => !this.composerImageUri(uri)) ?
      this.localized($r('app.string.desktop_workspace_r14_child_image_only')) : '';
  }

  private async stageDroppedDocuments(data: DesktopWorkspaceData, id: string, files: DesktopDroppedFiles,
    conversation: DesktopConversation, current: () => boolean): Promise<string> {
    if (!current()) { return ''; }
    const batchError = this.composerChildBatchError(id, files);
    if (batchError) { return batchError; }
    const problems = await this.stageDocuments(data, id, files.uris, conversation, current);
    if (!current()) { return ''; }
    if (!files.hasFolder) { return problems; }
    const folderProblem = this.localized($r('app.string.desktop_workspace_r14_folder_file_hint'));
    return problems ? problems + '\n' + folderProblem : folderProblem;
  }

  private attachClipboard(): void {
    const data = this.data;
    if (data === undefined) { return; }
    const allowed = this.mainComposerActionGuard(data, this.sessionId);
    this.chatAction((id: string): Promise<string> => this.stageClipboard(
      data, id, data.conversation, (): boolean => allowed(id, FILE_UPLOAD_ENDPOINT)));
  }

  private async stageClipboard(data: DesktopWorkspaceData, id: string, conversation: DesktopConversation,
    current: () => boolean): Promise<string> {
    if (!current()) { return ''; }
    const pictures: image.PixelMap[] = [];
    try {
      const board = pasteboard.getSystemPasteboard();
      const clipboard = await board.getData();
      if (!current()) { return ''; }
      const problems: string[] = [];
      const uris = new Set<string>();
      let hasFolder = false;
      for (let index = 0; index < clipboard.getRecordCount(); index++) {
        const record = clipboard.getRecord(index);
        if (record.mimeType === pasteboard.MIMETYPE_TEXT_URI) {
          const uri = desktopAttachmentUri(record.uri);
          if (uri) { uris.add(uri); }
        } else if (record.mimeType === pasteboard.MIMETYPE_PIXELMAP && record.pixelMap !== undefined) {
          pictures.push(record.pixelMap);
        }
      }
      if (uris.size === 0 && pictures.length === 0) {
        const unified = await board.getUnifiedData();
        if (!current()) { return ''; }
        const files = desktopDroppedFiles(unified);
        for (const uri of files.uris) { uris.add(uri); }
        hasFolder = files.hasFolder;
      }
      const files: DesktopDroppedFiles = { uris: Array.from(uris), hasFolder: hasFolder };
      const batchError = this.composerChildBatchError(id, files);
      if (batchError) { return batchError; }
      if (hasFolder) { problems.push(this.localized($r('app.string.desktop_workspace_r14_folder_file_hint'))); }
      for (let index = 0; index < pictures.length; index++) {
        if (!current()) { return ''; }
        const baseName = this.localized($r('app.string.desktop_workspace_r14_clipboard_image_name'));
        const name = index === 0 ? baseName + '.png' : baseName + '-' + (index + 1) + '.png';
        try {
          const bytes = await packDesktopClipboardPicture(pictures[index]);
          const problem = await this.stageAttachment(data, id, name, bytes, 'image/png', conversation, current);
          if (problem) { problems.push(problem); }
        } catch (_) {
          problems.push(this.localizedArg($r('app.string.desktop_workspace_r14_clipboard_image_read_failed'), name));
        }
      }
      const problemsFromFiles = await this.stageDocuments(data, id, files.uris, conversation, current);
      if (!current()) { return ''; }
      if (problemsFromFiles) { problems.push(problemsFromFiles); }
      if (uris.size === 0 && pictures.length === 0 && problems.length === 0) {
        return this.localized($r('app.string.desktop_workspace_r14_clipboard_empty'));
      }
      return problems.join('\n');
    } catch (_) {
      return this.localized($r('app.string.desktop_workspace_r14_clipboard_read_failed'));
    } finally {
      for (const picture of pictures) { await picture.release().catch((): void => {}); }
    }
  }

  private async stageDocument(data: DesktopWorkspaceData, id: string, uri: string, conversation: DesktopConversation,
    current: () => boolean): Promise<string> {
    if (!current()) { return ''; }
    const file = await readDocumentBytes(uri, conversation.imageLimit(id));
    if (!current()) { return ''; }
    if (file.outcome !== PickOutcome.PICKED || file.data === undefined) {
      return file.reason || this.localized($r('app.string.desktop_workspace_r14_attachment_read_failed'));
    }
    return this.stageAttachment(data, id, file.name, file.data, file.mediaType, conversation, current);
  }

  private async stageAttachment(data: DesktopWorkspaceData, id: string, label: string, bytes: ArrayBuffer,
    mediaType: string, conversation: DesktopConversation, current: () => boolean,
    onComplete?: () => void): Promise<string> {
    if (!current()) { return ''; }
    try {
      const uploaded = await conversation.upload(id, label, bytes, mediaType, this.subagentAddresses.get(id));
      if (!current()) { return ''; }
      if (typeof uploaded === 'string') { return `${label}：${uploaded}`; }
      if (mediaType === 'image/gif' && uploaded.picture !== undefined && !uploaded.picture.draftImageSource && this.data === data) {
        const animation = await desktopDraftGif(bytes).catch((): string => '');
        if (animation) { uploaded.picture.draftImageSource = animation; }
      }
      if (current()) {
        // 成功落草稿的瞬间即 ack，不依赖 await 之后的作用域判定
        this.setAttachments(id, [...(this.attachmentsBySession.get(id) ?? []), uploaded]);
        onComplete?.();
      }
      return '';
    } catch (_) {
      return this.localizedArg($r('app.string.desktop_workspace_r14_attachment_upload_failed'), label);
    }
  }

  private setAttachments(id: string, items: DesktopDraftAttachment[]): void {
    if (items.length === 0) {
      this.attachmentsBySession.delete(id);
    } else {
      this.attachmentsBySession.set(id, items);
    }
    if (id === this.sessionId) {
      this.attachments = items;
    }
  }

  @Builder
  private ImagePreviewContent(sessionId: string, row: DesktopMediaAttachment, height: number) {
    DesktopAttachmentViewer({ sessionId: sessionId, attachment: row, host: this.data?.actions, viewportHeight: height,
      onClose: (): void => { this.closeImagePreview(); } })
  }

  private async openImagePreview(row: DesktopMediaAttachment, sessionId: string = this.sessionId): Promise<void> {
    const owner = this.sessionId;
    if (!sessionId || (row.reference === undefined && !row.draftImageSource) || this.imageDialog >= 0 || this.imageDialogOpening) {
      return;
    }
    const version = ++this.imageDialogVersion;
    const height = Math.max(120, Math.min(490, this.workbenchHeight - 135));
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    this.imageDialogOpening = true;
    try {
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.ImagePreviewContent(sessionId, row, height); },
        width: Math.max(220, Math.min(760, this.workbenchWidth - 48)),
        alignment: DialogAlignment.Center, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (version === this.imageDialogVersion) {
            this.imageDialog = -1;
            this.imageDialogOpening = false;
            this.imageDialogVersion++;
          }
        }
      });
      if (this.pageActive && this.sessionId === owner && version === this.imageDialogVersion) { this.imageDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.imageDialogVersion) { prompt.showToast({ message: $r('app.string.desktop_toast_image_preview_failed') }); }
    } finally {
      if (version === this.imageDialogVersion) { this.imageDialogOpening = false; }
    }
  }

  private closeImagePreview(): void {
    const dialog = this.imageDialog;
    this.imageDialog = -1;
    this.imageDialogOpening = false;
    this.imageDialogVersion++;
    if (dialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialog); }
  }

  /**
   * One explicit user press. It either submits now (all four gates hold) or
   * registers the single waiting intent; repeated presses of the same payload
   * never start a second request. The draft itself is never consumed here.
   */
  private sendMessage(alternateDelivery: boolean): void {
    const target = this.workbenchSessionId();
    const draft = this.workbenchDraft(target);
    const next = this.draftSendTarget();
    const bound = this.draftSend.updateTarget(next, this.draftSendCapability());
    if (bound === DesktopDraftSendDecision.Submit) {
      this.refreshDraftSendView();
      this.submitFrozenDraft(false);
      return;
    }
    const decision = this.draftSend.trigger(draft, this.draftSendReceiptIds(target));
    if (bound === DesktopDraftSendDecision.Cancel) { this.draftSendStartedBeforeHost = false; }
    if (decision === DesktopDraftSendDecision.Hold && (!this.hostUrl || !this.ready)) {
      this.draftSendStartedBeforeHost = true;
    }
    this.refreshDraftSendView();
    if (decision === DesktopDraftSendDecision.Submit || decision === DesktopDraftSendDecision.Retry) {
      this.submitFrozenDraft(alternateDelivery);
    }
  }

  /**
   * `conversation.input.right` 的插件动作发送（右侧插件控件交给宿主的那段文本）。
   *
   * 为什么这样写：
   * - 插件动作是**另一路**发送入口，绝不能借用或覆盖用户还没发出的草稿，也不能改写
   *   "已登记但还没发出"的那次用户意图，所以只在协调器完全 Idle 时开工；有 pending
   *   意图就当场拒绝（连 abort 都不做，用户意图原样保留）。
   * - 可选第三参 `payloadJson` 按既有 `InputRightSubmitPayload` 外形校验，与本会话暂存
   *   附件/引用合并后并入本次冻结意图；畸形/超限载荷当场拒发。
   * - 一次动作只发一次：先绑好目标与能力，blockReason 非 None 时**不登记等待意图**
   *   （插件动作没有"稍后自动重试"的语义），直接返回 false 让页面知道没发出去。
   * - 真正派发仍然只有一处：`submitFrozenDraft(false)` 走既有冻结发送链，审批流程不变。
   */
  private sendComposerPayload(text: string, payloadJson?: string): boolean {
    const target = this.workbenchSessionId();
    if (target.length === 0) { return false; }
    if (this.draftSend.phase() !== DesktopDraftSendPhase.Idle) { return false; }
    const payload = this.decodeRightSubmitPayload(payloadJson);
    if (payload === undefined) { return false; }
    const staged = this.draftSendAttachments(target);
    const mergedFiles = this.mergeRightSubmitFiles(staged, payload.attachments);
    const stagedDraft = this.workbenchDraft(target);
    const mergedReferences = this.mergeRightSubmitReferences(stagedDraft.references, payload.references);
    const draft: DesktopComposerDraft = { text: text, references: mergedReferences, recalledSequence: 0 };
    if (!this.rightSubmitWellFormed(draft, mergedFiles)) { return false; }
    this.draftSend.updateTarget(this.draftSendTarget(), this.draftSendCapability());
    if (this.draftSend.blockReason() !== DesktopDraftSendBlock.None) {
      this.refreshDraftSendView();
      return false;
    }
    // 载荷并入的回执先落入本会话暂存，冻结链才能按回执解析到本次已发附件；受理后由既有
    // 成功清场一并移除；非 Submit 臂恢复原暂存，不把合成回执留在用户草稿里。
    this.setAttachments(target, mergedFiles);
    const receiptIds: string[] = [];
    for (const file of mergedFiles) { receiptIds.push(file.receiptId); }
    const decision = this.draftSend.trigger(draft, receiptIds);
    this.refreshDraftSendView();
    if (decision !== DesktopDraftSendDecision.Submit) {
      this.draftSend.abort();
      this.setAttachments(target, staged);
      this.refreshDraftSendView();
      return false;
    }
    this.submitFrozenDraft(false);
    return true;
  }

  /** 整包载荷解码：空载荷成立；任一外形不符返回 undefined，由调用方判拒。 */
  private decodeRightSubmitPayload(payloadJson?: string): InputRightSubmitPayload | undefined {
    if (payloadJson === undefined || payloadJson.trim().length === 0) {
      return { attachments: [], references: [] };
    }
    if (payloadJson.length > INPUT_RIGHT_PAYLOAD_MAX_CHARS) { return undefined; }
    const root: Object | undefined = parseJson(payloadJson);
    if (root === undefined) { return undefined; }
    const rawAttachments: Object[] = getArray(root, 'attachments') ?? [];
    if (rawAttachments.length > INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS) { return undefined; }
    const attachments: InputRightSubmitAttachment[] = [];
    for (let i = 0; i < rawAttachments.length; i++) {
      const item: Object | undefined = rawAttachments[i];
      if (!isRecord(item)) { return undefined; }
      const receiptId: string | undefined = getString(item, 'receiptId');
      const name: string | undefined = getString(item, 'name');
      const bytes: number | undefined = getNumber(item, 'bytes');
      const mediaType: string | undefined = getString(item, 'mediaType');
      if (receiptId === undefined || receiptId.trim().length === 0 || receiptId.length > 4096 ||
        name === undefined || name.trim().length === 0 || name.length > 4096 ||
        bytes === undefined || !Number.isFinite(bytes) || bytes < 0 ||
        mediaType === undefined || mediaType.trim().length === 0 || mediaType.length > 256) {
        return undefined;
      }
      attachments.push({ receiptId: receiptId, name: name, bytes: bytes, mediaType: mediaType });
    }
    const rawReferences: Object[] = getArray(root, 'references') ?? [];
    if (rawReferences.length > INPUT_RIGHT_PAYLOAD_MAX_REFERENCES) { return undefined; }
    const references: InputRightSubmitReference[] = [];
    for (let i = 0; i < rawReferences.length; i++) {
      const item: Object | undefined = rawReferences[i];
      if (!isRecord(item)) { return undefined; }
      const start: number | undefined = getNumber(item, 'start');
      const end: number | undefined = getNumber(item, 'end');
      const kind: string | undefined = getString(item, 'kind');
      const label: string | undefined = getString(item, 'label');
      if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end) ||
        !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start ||
        kind === undefined || kind.trim().length === 0 ||
        label === undefined || label.trim().length === 0 || label.length > 4096) {
        return undefined;
      }
      references.push({ start: start, end: end, kind: kind, label: label });
    }
    return { attachments: attachments, references: references };
  }

  /** 合并暂存附件与载荷附件：按回执去重，暂存件在前。 */
  private mergeRightSubmitFiles(staged: DesktopDraftAttachment[],
    extra: InputRightSubmitAttachment[]): DesktopDraftAttachment[] {
    const out: DesktopDraftAttachment[] = staged.map((file: DesktopDraftAttachment): DesktopDraftAttachment => ({
      receiptId: file.receiptId, name: file.name, bytes: file.bytes, mediaType: file.mediaType
    }));
    const seen: Set<string> = new Set(staged.map((file: DesktopDraftAttachment): string => file.receiptId));
    for (const item of extra) {
      if (seen.has(item.receiptId)) { continue; }
      seen.add(item.receiptId);
      out.push({ receiptId: item.receiptId, name: item.name, bytes: item.bytes, mediaType: item.mediaType });
    }
    return out;
  }

  /** 合并暂存引用与载荷引用；载荷引用只做有限偏移校验，不回写暂存草稿偏移；同元组去重。 */
  private mergeRightSubmitReferences(staged: DesktopDraftReference[],
    extra: InputRightSubmitReference[]): DesktopDraftReference[] {
    const out: DesktopDraftReference[] = staged.map((reference: DesktopDraftReference): DesktopDraftReference => ({
      start: reference.start, end: reference.end, kind: reference.kind, label: reference.label
    }));
    const seen: Set<string> = new Set(staged.map((reference: DesktopDraftReference): string =>
      `${reference.start}:${reference.end}:${reference.kind}:${reference.label}`));
    for (const item of extra) {
      if (item.start < 0 || item.end < item.start) { continue; }
      const key: string = `${item.start}:${item.end}:${item.kind}:${item.label}`;
      if (seen.has(key)) { continue; }
      seen.add(key);
      out.push({ start: item.start, end: item.end, kind: item.kind, label: item.label });
    }
    return out;
  }

  /** 提交外形校验：回执/名称非空；引用偏移落在草稿文本内。 */
  private rightSubmitWellFormed(draft: DesktopComposerDraft, files: DesktopDraftAttachment[]): boolean {
    for (const file of files) {
      if (file.receiptId === undefined || file.name === undefined ||
        file.receiptId.length === 0 || file.name.length === 0) { return false; }
    }
    for (const reference of draft.references) {
      const start = Number.isFinite(reference.start) ? reference.start : -1;
      const end = Number.isFinite(reference.end) ? reference.end : -1;
      if (start < 0 || end < start || end > draft.text.length) { return false; }
    }
    return true;
  }

  private openSessionFeedback(sessionId: string, feedback: DesktopFeedback | undefined = this.data?.conversation.feedback,
    seat: string = ''): Promise<string> {
    return this.openFeedback({ sessionId: sessionId, messageId: '', version: '' }, feedback, seat);
  }

  private async chooseReplyRating(sessionId: string, messageId: string, rating: DesktopRating,
    feedback: DesktopFeedback | undefined = this.data?.conversation.feedback, seat: string = ''): Promise<DesktopRatingFailure> {
    const scope = this.sessionFeedbackScope(sessionId, seat);
    if (feedback === undefined || !sessionId || !messageId || this.choosingFeedback ||
      scope === undefined || this.feedbackDialog >= 0 || this.openingFeedback) { return DesktopRatingFailure.NONE; }
    this.choosingFeedback = true;
    try {
      const loadProblem = await feedback.ensure(sessionId);
      if (!this.sessionFeedbackCurrent(scope)) { return DesktopRatingFailure.NONE; }
      const previous = feedback.current(messageId);
      const target: DesktopFeedbackTarget = { sessionId: sessionId, messageId: messageId,
        rating: rating, version: previous?.version ?? '' };
      if (!loadProblem && previous?.rating === rating) {
        const failure = await feedback.retract(target);
        return this.sessionFeedbackCurrent(scope) ? failure : DesktopRatingFailure.NONE;
      }
      const problem = await this.openFeedback(target, feedback, seat);
      if (problem && this.sessionFeedbackCurrent(scope)) {
        this.showSessionFeedbackNotice(seat, problem);
      }
      return DesktopRatingFailure.NONE;
    } finally {
      this.choosingFeedback = false;
    }
  }

  @Builder
  private FeedbackContent(target: DesktopFeedbackTarget, scope: DesktopSessionFeedbackScope, version: number,
    feedback: DesktopFeedback) {
    DesktopFeedbackDialog({
      onClose: (): void => { if (version === this.feedbackDialogVersion) { this.closeFeedback(); } },
      onSubmit: (category: string, note: string): Promise<void> =>
        this.submitFeedback(target, scope, version, feedback, category, note)
    })
  }

  private async openFeedback(target: DesktopFeedbackTarget, feedback?: DesktopFeedback, seat: string = ''): Promise<string> {
    const scope = this.sessionFeedbackScope(target.sessionId, seat);
    if (scope === undefined || feedback === undefined) {
      return this.localized($r('app.string.desktop_dock_chat_feedback_unavailable'));
    }
    if (this.feedbackDialog >= 0 || this.openingFeedback) { return ''; }
    this.openingFeedback = true;
    const version = ++this.feedbackDialogVersion;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.FeedbackContent(target, scope, version, feedback); },
        alignment: DialogAlignment.Center, width: Math.max(230, Math.min(488, this.workbenchWidth - 48)),
        autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (version === this.feedbackDialogVersion) {
            this.dismissSessionFeedbackFailure(version);
            this.feedbackDialog = -1;
            this.feedbackDialogVersion++;
          }
        } });
      if (this.sessionFeedbackCurrent(scope) && version === this.feedbackDialogVersion) {
        this.feedbackDialog = id;
      } else {
        prompt.closeCustomDialog(id);
      }
      return '';
    } catch (_) {
      return this.localized($r('app.string.desktop_workspace_r14_open_feedback_failed'));
    } finally {
      this.openingFeedback = false;
    }
  }

  private closeFeedback(): void {
    const id = this.feedbackDialog;
    this.dismissSessionFeedbackFailure(this.feedbackDialogVersion);
    this.feedbackDialog = -1;
    this.feedbackDialogVersion++;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private async submitFeedback(target: DesktopFeedbackTarget, scope: DesktopSessionFeedbackScope, version: number,
    feedback: DesktopFeedback, category: string, note: string): Promise<void> {
    if (!this.sessionFeedbackCurrent(scope) || version !== this.feedbackDialogVersion) { return; }
    this.dismissSessionFeedbackFailure(version);
    const problem = await feedback.record(target, category, note);
    if (!this.sessionFeedbackCurrent(scope)) { return; }
    const sameDraft = version === this.feedbackDialogVersion;
    if (!problem) {
      if (sameDraft) { this.closeFeedback(); }
      this.showSessionFeedbackNotice(scope.seat);
    } else if (sameDraft) {
      this.showSessionFeedbackNotice(scope.seat, problem, version);
    }
  }

  private sessionFeedbackScope(session: string, seat: string): DesktopSessionFeedbackScope | undefined {
    const data = this.data;
    if (data === undefined || !session || !this.sessionId) { return undefined; }
    const scope: DesktopSessionFeedbackScope = {
      data: data, ownerSession: this.sessionId, session: session, seat: seat, epoch: this.sessionFeedbackEpoch,
      seatVersion: this.sessionFeedbackSeatVersions.get(seat) ?? 0
    };
    if (!this.sessionFeedbackCurrent(scope)) { return undefined; }
    this.sessionFeedbackSeatVersions.set(seat, scope.seatVersion);
    return scope;
  }

  private sessionFeedbackCurrent(scope: DesktopSessionFeedbackScope): boolean {
    if (!this.pageActive || !this.pageVisible || this.panel !== 'session' || this.data !== scope.data ||
      this.sessionId !== scope.ownerSession || this.sessionFeedbackEpoch !== scope.epoch ||
      (this.sessionFeedbackSeatVersions.get(scope.seat) ?? 0) !== scope.seatVersion) { return false; }
    if (!scope.seat) { return scope.session === this.sessionId && !this.dockFullscreen(); }
    return this.rightDock.floats.some((floating: DesktopDockFloat): boolean =>
      floating.tab.id === scope.seat && floating.tab.chat?.id === scope.session) ||
      (this.rightDock.expanded && this.rightDock.panes.some((pane: DesktopDockPane): boolean =>
        pane.active === scope.seat && pane.tabs.some((tab: DesktopDockTab): boolean =>
          tab.id === scope.seat && tab.chat?.id === scope.session)));
  }

  private resetSessionFeedbackNotices(): void {
    this.sessionFeedbackEpoch++;
    this.sessionFeedbackSeatVersions.clear();
    this.sessionFeedbackTimers.forEach((timer: number): void => { clearTimeout(timer); });
    this.sessionFeedbackTimers.clear();
    if (this.sessionFeedbackNotices.length > 0) { this.sessionFeedbackNotices = []; }
  }

  private clearSessionFeedbackNotice(seat: string, token: number): void {
    if (!this.sessionFeedbackNotices.some((row: DesktopSessionFeedbackNotice): boolean => row.token === token)) { return; }
    const timer = this.sessionFeedbackTimers.get(seat);
    if (timer !== undefined) { clearTimeout(timer); }
    this.sessionFeedbackTimers.delete(seat);
    this.sessionFeedbackNotices = this.sessionFeedbackNotices.filter((row: DesktopSessionFeedbackNotice): boolean =>
      row.token !== token);
  }

  private dismissSessionFeedbackFailure(version: number): void {
    this.sessionFeedbackNotices.forEach((row: DesktopSessionFeedbackNotice): void => {
      if (row.problem && row.draftVersion === version) { this.clearSessionFeedbackNotice(row.seat, row.token); }
    });
  }

  private dismissHiddenSessionFeedback(): void {
    this.sessionFeedbackSeatVersions.forEach((version: number, seat: string): void => {
      const visible = !seat ? !this.dockFullscreen() :
        this.rightDock.floats.some((floating: DesktopDockFloat): boolean => floating.tab.id === seat) ||
          (this.rightDock.expanded && this.rightDock.panes.some((pane: DesktopDockPane): boolean => pane.active === seat));
      if (!visible) {
        this.sessionFeedbackSeatVersions.set(seat, version + 1);
        const notice = this.sessionFeedbackNotices.find((row: DesktopSessionFeedbackNotice): boolean => row.seat === seat);
        if (notice !== undefined) { this.clearSessionFeedbackNotice(seat, notice.token); }
      }
    });
  }

  private showSessionFeedbackNotice(seat: string, problem: ResourceStr = '', draftVersion: number = -1): void {
    const previous = this.sessionFeedbackNotices.find((row: DesktopSessionFeedbackNotice): boolean => row.seat === seat);
    if (previous !== undefined) { this.clearSessionFeedbackNotice(seat, previous.token); }
    const token = ++this.nextSessionFeedbackNotice;
    const row: DesktopSessionFeedbackNotice = {
      seat: seat, token: token, draftVersion: draftVersion, problem: problem, fading: false
    };
    this.sessionFeedbackNotices = this.sessionFeedbackNotices.concat(row);
    this.sessionFeedbackTimers.set(seat, setTimeout((): void => {
      if (!this.sessionFeedbackNotices.some((notice: DesktopSessionFeedbackNotice): boolean => notice.token === token)) { return; }
      this.sessionFeedbackNotices = this.sessionFeedbackNotices.map((notice: DesktopSessionFeedbackNotice):
      DesktopSessionFeedbackNotice => notice.token === token ? {
        seat: seat, token: token, draftVersion: draftVersion, problem: problem, fading: true
      } : notice);
      this.sessionFeedbackTimers.set(seat, setTimeout((): void => {
        this.clearSessionFeedbackNotice(seat, token);
      }, DESKTOP_FEEDBACK_FADE_MS));
    }, problem ? DESKTOP_FEEDBACK_FAILURE_HOLD_MS : DESKTOP_FEEDBACK_HOLD_MS));
  }

  @Builder
  private SessionFeedbackOverlay(seat: string) {
    Column() {
      ForEach(this.sessionFeedbackNotices.filter((row: DesktopSessionFeedbackNotice): boolean => row.seat === seat),
        (row: DesktopSessionFeedbackNotice) => {
          DesktopSessionFeedbackToast({ problem: row.problem, fading: row.fading,
            message: row.problem || this.accessibilityLabel($r('app.string.desktop_session_feedback_recorded')) })
        }, (row: DesktopSessionFeedbackNotice): string => String(row.token))
    }.padding({ top: 14, left: 10, right: 10 }).hitTestBehavior(HitTestMode.None)
  }

  private async copyTranscript(sessionId: string = this.sessionId): Promise<void> {
    const conversation = this.data?.conversation;
    if (conversation === undefined || !sessionId || this.copyingTranscript) { return; }
    this.copyingTranscript = true;
    const prompt = this.getUIContext().getPromptAction();
    try {
      const reply = await conversation.readMarkdown(sessionId);
      if (!this.pageActive || this.data?.conversation !== conversation) { return; }
      if (!reply.ok || typeof reply.value !== 'string' || !reply.value.trim()) {
        prompt.showToast({ message: $r('app.string.desktop_toast_session_copy_failed') });
        return;
      }
      const copied = await copyText(reply.value);
      if (this.pageActive) {
        prompt.showToast({ message: copied ? this.localized($r('app.string.desktop_workspace_r14_copied_markdown')) :
          this.localized($r('app.string.desktop_workspace_r14_clipboard_write_failed')) });
      }
    } finally {
      this.copyingTranscript = false;
    }
  }

  private async exportLog(id: string): Promise<string> {
    const conversation = this.data?.conversation;
    const context = this.getUIContext().getHostContext();
    if (!this.pageActive || !id || conversation === undefined || context === undefined) {
      return this.localized($r('app.string.desktop_workspace_r14_export_unavailable'));
    }
    this.logExports.start(id, (save: DesktopLogSaveQueue): Promise<DesktopLogSaveResult> =>
      exportDesktopLog(context, id, (onData: (chunk: ArrayBuffer) => void): Promise<string> =>
        conversation.downloadLog(id, onData), save));
    return '';
  }

  private async exportHeaderLog(id: string): Promise<void> {
    const owner = this.data;
    if (id.length === 0 || id !== this.sessionId || owner === undefined ||
      !this.pageActive || this.activeLogExports.includes(id)) { return; }
    let issue: string;
    try { issue = await this.exportLog(id); } catch (_) {
      issue = this.localized($r('app.string.desktop_workspace_r14_export_unavailable'));
    }
    if (issue && this.pageActive && this.data === owner && this.sessionId === id) { this.chatError = issue; }
  }

  private updateLogExports(view: DesktopLogView): void {
    this.activeLogExports = view.active;
    this.logView = view.current;
    if (this.pageActive && view.current !== undefined) { this.openLogDialog(); }
    else { this.closeLogDialog(); }
  }

  @Builder
  private LogDialogContent() {
    DesktopSessionLogDialog({ sessionId: this.logView?.sessionId ?? '', stage: this.logView?.stage ?? DesktopLogStage.PREPARING,
      problem: this.logView?.problem ?? '', onClose: (sessionId: string): void => { this.logExports.dismiss(sessionId); } })
  }

  private async openLogDialog(): Promise<void> {
    if (this.logDialog >= 0 || this.logDialogOpening || this.logView === undefined) { return; }
    const version = ++this.logDialogVersion;
    this.logDialogOpening = true;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.LogDialogContent(); },
        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(448, this.workbenchWidth - 48)),
        autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (version !== this.logDialogVersion) { return; }
          this.logDialog = -1;
          this.logDialogOpening = false;
          this.logDialogVersion++;
          this.logExports.dismiss(this.logView?.sessionId ?? '');
        } });
      if (this.pageActive && version === this.logDialogVersion) { this.logDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.pageActive && version === this.logDialogVersion) {
        prompt.showToast({ message: $r('app.string.desktop_log_preparing_title') });
      }
    } finally {
      if (version === this.logDialogVersion) { this.logDialogOpening = false; }
    }
  }

  private closeLogDialog(): void {
    const id = this.logDialog;
    this.logDialog = -1;
    this.logDialogOpening = false;
    this.logDialogVersion++;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private setDock(layout: DesktopDockLayout): void {
    if (!this.sessionId || layout === this.rightDock) { return; }
    const previous = this.rightDock;
    this.dockMiddlePress = undefined;
    this.dockPrimaryPress = undefined;
    const edit = this.terminalRename;
    if (edit !== undefined && this.findTerminalRenameTab(layout, edit) === undefined) { this.terminalRename = undefined; }
    const menu = this.dockTabContext;
    if (menu !== undefined && (!layout.expanded || !layout.panes[menu.pane]?.tabs.some(
      (tab: DesktopDockTab): boolean => tab.id === menu.tab))) {
      this.dockTabContext = undefined;
    }
    if (layout.panes !== this.rightDock.panes || layout.floats !== this.rightDock.floats) {
      this.retainFileNavigators(layout);
      this.retainTimelineViewports(layout);
    }
    this.rightDock = layout;
    if (this.sessionFeedbackSeatVersions.size > 0) { this.dismissHiddenSessionFeedback(); }
    if (layout.expanded) {
      layout.panes.forEach((pane: DesktopDockPane, index: number): void => {
        const oldPane = previous.panes[index];
        if (!previous.expanded || oldPane?.id !== pane.id || oldPane.active !== pane.active ||
          oldPane.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === pane.active) !==
            pane.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === pane.active)) {
          this.requestDockTabReveal(index);
        }
      });
    } else {
      this.dockTabRevealPending.clear();
    }
    this.docks.set(this.sessionId, layout);
    this.data?.terminalRetentions.setTabs(this.sessionId, desktopDockTerminalIds(layout));
    saveDesktopDock(this.getUIContext().getHostContext(), this.selectionHost, this.sessionId, layout);
  }

  private observeDockTabArea(index: number, id: string, area: Area): void {
    const previous = this.dockTabBounds.get(id);
    this.dockTabBounds.set(id, area);
    if (this.rightDock.panes[index]?.active === id &&
      (this.dockTabRevealPending.has(index) || previous?.width !== area.width)) {
      this.requestDockTabReveal(index);
    }
  }

  private observeDockTabViewport(index: number, previous: Area, area: Area): void {
    this.dockTabViewports.set(index, area);
    if (index === 0) {
      const width = Math.floor(Number(area.width));
      if (Number.isFinite(width) && width !== this.firstDockTabViewportWidth) {
        this.firstDockTabViewportWidth = width;
      }
    }
    if (previous.width !== area.width || this.dockTabRevealPending.has(index)) {
      this.requestDockTabReveal(index);
    }
  }

  private requestDockTabReveal(index: number): void {
    this.dockTabRevealPending.add(index);
    if (this.dockTabRevealPosted) { return; }
    this.dockTabRevealPosted = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      this.dockTabRevealPosted = false;
      if (!this.pageActive || !this.rightDock.expanded || this.panel !== 'session') {
        this.dockTabRevealPending.clear();
        return;
      }
      this.dockTabRevealPending.forEach((paneIndex: number): void => {
        const active = this.rightDock.panes[paneIndex]?.active;
        if (!active) { this.dockTabRevealPending.delete(paneIndex); return; }
        const tab = this.dockTabBounds.get(active);
        const viewport = this.dockTabViewports.get(paneIndex);
        if (tab === undefined || viewport === undefined || Number(viewport.width) <= 0) { return; }
        this.dockTabRevealPending.delete(paneIndex);
        const delta = desktopDockTabRevealDelta(Number(viewport.globalPosition.x), Number(viewport.width),
          Number(tab.globalPosition.x), Number(tab.width));
        if (Math.abs(delta) > 0.5) { this.dockTabScrollers[paneIndex]?.scrollBy(delta, 0); }
      });
    }));
  }

  private dockShows(kind: DesktopDockKind): boolean {
    return this.rightDock.floats.some((panel: DesktopDockFloat): boolean => panel.tab.kind === kind) ||
      (this.rightDock.expanded && this.rightDock.panes.some((pane: DesktopDockPane): boolean =>
        pane.tabs.some((tab: DesktopDockTab): boolean => tab.id === pane.active && tab.kind === kind)));
  }

  private focusDockPane(index: number): void {
    if (index < 0 || index >= this.rightDock.panes.length ||
      (this.rightDock.focus === index && !this.rightDock.focusedFloat)) { return; }
    this.resetShortcutChord();
    this.setDock(desktopDockPresentation(this.rightDock, index, this.rightDock.expanded, this.rightDock.fullscreen, ''));
  }

  private toggleRightDock(): void {
    // WebUI 的右侧坞用 transform 过渡：var(--ds-transition-duration-slow) 0.3s 配
    // var(--ds-ease-in-out) cubic-bezier(0.4, 0, 0.2, 1)（SidebarRight.module.css）。
    const apply = (): void => {
      const next = desktopDockPresentation(this.rightDock, this.rightDock.focus, !this.rightDock.expanded, false);
      this.setDock(next.expanded && next.panes[next.focus]?.tabs.length === 0 ?
        this.dockWithGuide(next, next.focus) : next);
    };
    try {
      this.getUIContext().animateTo({ duration: motionDuration(300, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, apply);
    } catch (_) {
      apply();
    }
  }

  private toggleDockFullscreen(pane: number = this.rightDock.focus): void {
    this.setDock(desktopDockPresentation(this.rightDock, pane, true, !this.rightDock.fullscreen));
  }

  private splitDock(): void {
    if (!this.canSplitDock()) { return; }
    const split = desktopDockSplit(this.rightDock);
    this.setDock(this.dockWithGuide(split, split.focus));
  }

  private canSplitDock(): boolean {
    return this.rightDock.panes.length === 1 && this.workbenchWidth >= DOCK_SPLIT_MIN_WIDTH;
  }

  private dockAvailableWidth(): number {
    const sidebar = this.sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth + SIDEBAR_HANDLE_WIDTH;
    return this.workbenchWidth - sidebar - DOCK_HANDLE_WIDTH;
  }

  /** 坞自身的最小宽度：一个窗格 300、两窗格 540（拆分后每格不薄于 270）。 */
  private dockMinimumWidth(): number {
    return this.rightDock.panes.length === 1 ? DOCK_MIN_WIDTH : DOCK_SPLIT_MIN_WIDTH;
  }

  /** 坞最宽取「可用轨道」和「窗口 70%」的较小值，对齐 columns.ts 的 RIGHTBAR_MAX_RATIO。 */
  private dockMaxWidth(): number {
    const minimum = this.dockMinimumWidth();
    return Math.max(minimum, Math.min(this.dockAvailableWidth(), this.workbenchWidth * DOCK_MAX_WIDTH_RATIO));
  }

  /** 右侧坞是否该出现在会话区右侧。panes 可能为空（布局刚重建），此时不能直接取 panes[0]。 */
  private dockBranchVisible(): boolean {
    const panes = this.rightDock.panes;
    const tabs = panes.length > 0 ? panes[0].tabs.length : 0;
    return this.data !== undefined && (this.rightDock.expanded || tabs > 0 || panes.length > 1);
  }

  private dockWidth(): number {
    return this.clampDockWidth(this.dockDragWidth || this.rightDock.width || this.defaultDockWidth);
  }

  private clampDockWidth(width: number): number {
    return Math.min(Math.max(this.dockMinimumWidth(), width), this.dockMaxWidth());
  }

  private dockPaneWeight(index: number): number {
    const fraction = this.dockDragFraction || this.rightDock.fraction;
    return this.rightDock.panes.length === 1 ? 1 : Math.round(1000 * (index === 0 ? fraction : 1 - fraction));
  }

  private dockFullscreen(): boolean {
    return this.rightDock.expanded && (this.rightDock.fullscreen || this.dockAutoFullscreen());
  }

  private dockFullscreenLabel(active: boolean): Resource {
    return active ? $r('app.string.desktop_a11y_dock_exit_fullscreen') :
      $r('app.string.desktop_a11y_dock_enter_fullscreen');
  }

  private dockAutoFullscreen(): boolean {
    // WebUI 在可用宽度不足 RIGHTBAR_MIN 时干脆不给右侧栏留轨道；原生没有「不占轨道」这一档，
    // 改成整坞全屏，至少内容还能用。
    return this.dockAvailableWidth() < this.dockMinimumWidth();
  }

  private clampSidebarWidth(width: number): number {
    return Math.min(Math.max(SIDEBAR_MIN_WIDTH, width), SIDEBAR_MAX_WIDTH);
  }

  private startSidebarResize(): void {
    this.sidebarResizing = true;
    this.suspendRowProjection();
    this.sidebarDragStart = this.sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth;
  }

  private updateSidebarResize(offset: number): void {
    const width = this.clampSidebarWidth(this.sidebarDragStart + offset);
    if (this.sidebarUserWidth === width && this.sidebarWidth === width && this.sidebarTrackWidth === width) { return; }
    if (this.sidebarUserWidth !== width) { this.sidebarUserWidth = width; }
    if (this.sidebarWidth !== width) { this.sidebarWidth = width; }
    // 拖动不加动画：轨道宽度直接跟随，避免动画状态残留导致下一次点击从旧宽度起跳。
    if (this.sidebarTrackWidth !== width) { this.sidebarTrackWidth = width; }
  }

  private finishSidebarResize(commit: boolean): void {
    if (this.sidebarResizing) { this.sidebarResizing = false; }
    const width = this.sidebarUserWidth > 0 ? this.clampSidebarWidth(this.sidebarUserWidth) : this.sidebarDragStart;
    const next = commit ? width : this.sidebarDragStart;
    if (this.sidebarWidth !== next) { this.sidebarWidth = next; }
    if (this.sidebarTrackWidth !== next) { this.sidebarTrackWidth = next; }
    if (commit) {
      const context = this.getUIContext().getHostContext();
      if (context !== undefined) { saveDesktopSidebarWidth(context, width); }
    } else if (this.sidebarUserWidth !== next) {
      this.sidebarUserWidth = next;
    }
  }

  private startDockResize(split: boolean): void {
    this.suspendRowProjection();
    this.dockResizeSession = this.sessionId;
    this.dockResizeStart = split ? this.rightDock.fraction : this.dockWidth();
  }

  private updateDockResize(split: boolean, offset: number): void {
    if (!this.dockResizeSession || this.dockResizeSession !== this.sessionId) { return; }
    if (split) {
      const width = Number(this.dockBounds?.width ?? 0) - DOCK_HANDLE_WIDTH;
      if (width > 0) {
        const next = desktopDockSplitFraction(this.dockResizeStart + offset / width);
        if (next !== this.dockDragFraction) { this.dockDragFraction = next; }
      }
    } else {
      const next = this.clampDockWidth(this.dockResizeStart - offset);
      if (next !== this.dockDragWidth) { this.dockDragWidth = next; }
    }
  }

  private finishDockResize(commit: boolean): void {
    const width = this.dockDragWidth;
    const fraction = this.dockDragFraction;
    const session = this.dockResizeSession;
    this.dockResizeSession = '';
    if (this.dockDragWidth !== 0) { this.dockDragWidth = 0; }
    if (this.dockDragFraction !== 0) { this.dockDragFraction = 0; }
    if (commit && session && session === this.sessionId && (width || fraction)) {
      this.setDock(desktopDockResize(this.rightDock, width || this.rightDock.width, fraction || this.rightDock.fraction));
    }
  }

  private clearDockGesture(): void {
    this.dockMiddlePress = undefined;
    this.dockPrimaryPress = undefined;
    this.clearSessionDrag();
    this.endDockDrag(false);
    this.dockTabBounds.clear();
    this.dockTabViewports.clear();
    this.dockTabRevealPending.clear();
    this.dockGripHover = 0;
    this.finishDockResize(false);
    this.finishFloatResize(false);
  }

  private dockTabMayClose(index: number, tab: DesktopDockTab): boolean {
    return tab.kind !== DesktopDockKind.GUIDE || index < 0 || this.rightDock.panes.length > 1 ||
      (this.rightDock.panes[index]?.tabs.length ?? 0) > 1;
  }

  /**
   * dockkit `TabPanel.tsx:285-288` 的 `quiet`：`!closable && pane.tabs.length === 1`，
   * 原生对应“单窗格唯一且不可关闭的 GUIDE 页签”。`dockkit.module.css:535-547` `.tab.tabQuiet`
   * 规定它不铺激活底 / 悬停底，字色恒为 label-primary，标题仍保留基础 16px 渐隐。
   */
  private dockTabQuiet(index: number, tabId: string): boolean {
    const pane = this.rightDock.panes[index];
    if (pane === undefined || pane.tabs.length !== 1) { return false; }
    const tab = pane.tabs[0];
    return tab.id === tabId && !this.dockTabMayClose(index, tab);
  }

  private closeDockTab(index: number, id: string): void {
    const tab = this.dockStoredTab(index, id);
    if (tab === undefined || !this.dockTabMayClose(index, tab)) { return; }
    const terminalId = tab.terminalId;
    if (terminalId) { this.closeDockTerminal(this.sessionId, id, terminalId); }
    else { this.removeDockTab(index, id); }
  }

  private findTerminalRenameTab(layout: DesktopDockLayout, target: DesktopTerminalRenameTarget): DesktopDockTab | undefined {
    const matches = (tab: DesktopDockTab): boolean => tab.id === target.tabId && tab.terminalId === target.terminalId;
    return layout.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs).find(matches) ??
      layout.floats.find((panel: DesktopDockFloat): boolean => matches(panel.tab))?.tab;
  }

  private startTerminalRename(index: number, id: string): void {
    const tab = this.dockStoredTab(index, id);
    if (!this.pageActive || this.panel !== 'session' || !this.sessionId || !tab?.terminalId ||
      this.terminalRename !== undefined || this.data === undefined) { return; }
    const key = JSON.stringify([this.sessionId, tab.terminalId]);
    if (this.pendingTerminalRenames.has(key)) { return; }
    if (index < 0) { this.focusFloat(id); }
    else { this.setDock(desktopDockSelect(this.rightDock, index, id)); }
    this.terminalRename = { version: ++this.terminalRenameVersion, sessionId: this.sessionId, tabId: id,
      terminalId: tab.terminalId, title: tab.title };
  }

  private async finishTerminalRename(version: number, value: string, save: boolean): Promise<void> {
    const target = this.terminalRename;
    if (target?.version !== version) { return; }
    this.terminalRename = undefined;
    const title = value.trim();
    const host = this.data?.actions;
    const layout = this.docks.get(target.sessionId);
    const tab = layout === undefined ? undefined : this.findTerminalRenameTab(layout, target);
    if (!save || !title || title.length > 120 || title === target.title || title === tab?.title || tab === undefined ||
      !this.pageActive || host === undefined) { return; }
    const key = JSON.stringify([target.sessionId, target.terminalId]);
    this.pendingTerminalRenames.add(key);
    const result = await host.call('terminal/rename', { 'agentId': target.sessionId, 'id': target.terminalId, 'title': title });
    if (!this.pageActive || this.data?.actions !== host) { return; }
    this.pendingTerminalRenames.delete(key);
    if (!result.ok) {
      this.getUIContext().getPromptAction().showToast({ message: desktopHostProblem(result) });
      return;
    }
    const latest = this.docks.get(target.sessionId);
    // A later host title wins if it arrived while the request was in flight.
    if (latest === undefined || this.findTerminalRenameTab(latest, target)?.title !== tab.title) { return; }
    const next = desktopDockBindTerminal(latest, target.tabId, target.terminalId, title);
    if (target.sessionId === this.sessionId) { this.setDock(next); }
    else {
      this.docks.set(target.sessionId, next);
      saveDesktopDock(this.getUIContext().getHostContext(), this.selectionHost, target.sessionId, next);
    }
  }

  private async closeDockTerminal(sessionId: string, tabId: string, terminalId: string): Promise<void> {
    const data = this.data;
    const initial = this.docks.get(sessionId);
    const key = JSON.stringify([sessionId, terminalId]);
    if (data === undefined || initial === undefined || this.closingDockTerminals.has(key) ||
      !desktopDockTerminalIds(initial).includes(terminalId)) { return; }
    this.closingDockTerminals.add(key);
    const tab = initial.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs)
      .concat(initial.floats.map((panel: DesktopDockFloat): DesktopDockTab => panel.tab))
      .find((entry: DesktopDockTab): boolean => entry.id === tabId && entry.terminalId === terminalId);
    const staged = await data.terminalClosures.stage(sessionId, terminalId, initial, tab?.title ?? '');
    if (!this.pageActive || this.data !== data) { return; }
    this.closingDockTerminals.delete(key);
    if (!staged) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_terminal_close_save_failed') });
      return;
    }
    const layout = this.docks.get(sessionId);
    const index = layout?.panes.findIndex((pane: DesktopDockPane): boolean => pane.tabs.some(
      (tab: DesktopDockTab): boolean => tab.id === tabId && tab.terminalId === terminalId)) ?? -1;
    if (layout !== undefined && (index >= 0 || layout.floats.some((panel: DesktopDockFloat): boolean =>
      panel.tab.id === tabId && panel.tab.terminalId === terminalId))) {
      if (sessionId === this.sessionId) { this.removeDockTab(index, tabId); }
      else {
        const next = index < 0 ? desktopDockCloseFloat(layout, tabId) : desktopDockCloseTab(layout, index, tabId);
        this.docks.set(sessionId, next);
        data.terminalRetentions.setTabs(sessionId, desktopDockTerminalIds(next));
        saveDesktopDock(this.getUIContext().getHostContext(), this.selectionHost, sessionId, next);
      }
    }
    data.terminalClosures.cleanup(sessionId, terminalId);
  }

  private removeDockTab(index: number, id: string): void {
    const layout = this.rightDock;
    const pane = index >= 0 ? layout.panes[index] : undefined;
    const closing = pane?.tabs.find((tab: DesktopDockTab): boolean => tab.id === id);
    const closedFocus = this.focusedDockTabButton;
    const continueFocus = pane !== undefined && closing !== undefined && this.dockTabFocused(index, id);
    const owner = this.data;
    const host = owner?.actions;
    const session = this.sessionId;
    this.documentViews.delete(this.documentViewKey(id));
    if (this.terminalCreateRequest?.tabId === id) { this.terminalCreateRequest = undefined; }
    this.dockTabBounds.delete(id);
    const next = index < 0 ? desktopDockCloseFloat(layout, id) : desktopDockCloseTab(layout, index, id);
    this.setDock(next);
    const committed = this.rightDock;
    if (continueFocus && pane !== undefined && next !== layout) {
      this.scheduleDockTabFocusContinuation(committed, pane.id, id, closedFocus, owner, host, session);
    }
  }

  private hideDockTool(kind: DesktopDockKind): void {
    const panel = this.rightDock.floats.find((item: DesktopDockFloat): boolean => item.tab.kind === kind);
    if (panel !== undefined && kind === DesktopDockKind.TERMINAL) { this.collapseFloatingTerminal(panel.tab.id); }
    else if (panel !== undefined) { this.closeDockTab(-1, panel.tab.id); }
    else { this.toggleRightDock(); }
  }

  private collapseFloatingTerminal(id: string): void {
    const layout = desktopDockSeatFloat(this.rightDock, id);
    this.setDock(desktopDockPresentation(layout, layout.focus, false, false));
  }

  private autoOpenPlanReview(owner: string, document: DesktopPlanDocument): void {
    if (!this.pageActive || this.panel !== 'session' || !owner || !this.sessionId ||
      this.sessionId !== this.dockSessionId) { return; }
    const resource = document.callId || document.reviewKey;
    if (!resource) { return; }
    const kind = document.callId ? 'plan' : 'plan-review';
    const key = desktopDockResourceId(kind, resource, owner);
    if (this.shownPlanReviews.has(key)) { return; }
    this.shownPlanReviews.add(key);
    const id = desktopDockResourceId(kind, resource, owner === this.sessionId ? undefined : owner);
    const active = (this.rightDock.expanded &&
      this.rightDock.panes.some((pane: DesktopDockPane): boolean => pane.active === id)) ||
      this.floatingPanel(id) !== undefined;
    if (!active) { this.showPlan(document, owner); }
  }

  private showPlan(document: DesktopPlanDocument, sessionId: string = this.sessionId): void {
    const resource = document.callId || document.reviewKey;
    if (!sessionId || !resource) { return; }
    const source = sessionId === this.sessionId ? undefined : sessionId;
    const kind = document.callId ? 'plan' : 'plan-review';
    const title = document.callId ? desktopSubmittedPlanTitle(document.markdown) : document.title || undefined;
    const tab: DesktopDockTab = { id: desktopDockResourceId(kind, resource, source), kind: DesktopDockKind.PLAN,
      title: title ?? this.accessibilityLabel($r('app.string.desktop_plan_preview_title')),
      plan: document, sourceSessionId: source, planTitleResolved: title !== undefined };
    this.setDock(desktopDockOpen(this.rightDock, tab, document.sequence !== undefined));
  }

  private planSourceChild(sessionId: string): DesktopSubagentEntry | undefined {
    const known = this.subagentAddresses.get(sessionId);
    if (known !== undefined) { return known; }
    if (sessionId === this.sessionId) { return this.selectedSubagent; }
    const tabs = this.rightDock.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs)
      .concat(this.rightDock.floats.map((panel: DesktopDockFloat): DesktopDockTab => panel.tab));
    const saved = tabs.find((tab: DesktopDockTab): boolean => tab.chat?.id === sessionId)?.chat?.subagent;
    if (saved !== undefined) { return saved; }
    const summary = this.sessionSummaries.find((item: SessionListItem): boolean => item.id === sessionId);
    return summary === undefined ? undefined : desktopSubagentFromSummary(summary);
  }

  private async openCompaction(target: DesktopDockChatTarget, sequence: number,
    isCurrent: () => boolean): Promise<ResourceStr | undefined> {
    const owner = this.sessionId;
    const host = this.data?.actions;
    if (!target.id || !owner || host === undefined || !isCurrent()) { return undefined; }
    const child = target.subagent;
    const address = child === undefined ? followSessionAddress(target.id) :
      followSubagentAddress(child.parentId, child.id, child.mode);
    const result = await host.call(SESSION_PAGE_ENDPOINT, { 'address': address, 'throughSeq': sequence, 'maxMessages': 1 });
    if (!this.pageActive || this.sessionId !== owner || this.data?.actions !== host || !isCurrent()) { return undefined; }
    if (!result.ok) { return $r('app.string.desktop_compaction_read_failed'); }
    const markdown = readDesktopCompactionSummary(projectSessionPage(result.value).records, sequence);
    if (markdown === undefined) { return $r('app.string.desktop_compaction_not_found'); }
    const id = desktopDockResourceId('compaction', JSON.stringify([target.id, child?.parentId, child?.mode, sequence]));
    const title = this.accessibilityLabel($r('app.string.desktop_compaction_preview_title'));
    const tab: DesktopDockTab = { id: id, kind: DesktopDockKind.COMPACTION, title: title, compactionMarkdown: markdown };
    this.setDock(desktopDockOpen(this.rightDock, tab));
    return undefined;
  }

  private showWorkspaceFiles(toggle: boolean = false): void {
    if (toggle && this.dockShows(DesktopDockKind.FILES)) { this.hideDockTool(DesktopDockKind.FILES); return; }
    this.openDockFiles(this.rightDock.focus);
  }

  private openDockFiles(index: number, guideId: string = ''): DesktopDockTab | undefined {
    if (!this.pageActive || this.panel !== 'session' || !this.sessionId ||
      (guideId && !this.dockTabShown(index, guideId))) { return undefined; }
    const active = index < 0 ? undefined : desktopDockTab(this.rightDock, index);
    const guide = guideId || (active?.kind === DesktopDockKind.GUIDE ? active.id : '');
    const next = desktopDockOpenPage(this.rightDock, index, DesktopDockKind.FILES, '工作区文件', randomUuid(), guide);
    if (next === this.rightDock) { return undefined; }
    this.setDock(next);
    return index < 0 ? this.floatingPanel(next.focusedFloat)?.tab : desktopDockTab(next, index);
  }

  /**
   * 右侧坞里的「原始插件面板」：插件自带页面跑在同源沙箱里，当前会话保持可见。
   *
   * 页签 id 固定为 kind（每个坞格只此一个）；会话 id 不落进页签，渲染时一律取当前会话，
   * 免得会话切换后拿旧 id 去开 WebUI 里的会话（那会 no-op 成空白）。
   */
  private openDockPlugin(index: number, guideId: string = ''): void {
    if (!this.pageActive || this.panel !== 'session' || !this.sessionId ||
      (guideId && !this.dockTabShown(index, guideId))) { return; }
    const existing = this.rightDock.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs)
      .find((tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.PLUGIN) ??
      this.rightDock.floats.find((panel: DesktopDockFloat): boolean => panel.tab.kind === DesktopDockKind.PLUGIN)?.tab;
    const tab: DesktopDockTab = { id: existing?.id ?? DesktopDockKind.PLUGIN, kind: DesktopDockKind.PLUGIN,
      title: '' };
    const next = guideId && existing === undefined ?
      desktopDockReplaceGuide(this.rightDock, index, guideId, tab) : desktopDockOpen(this.rightDock, tab, true, index);
    if (next !== this.rightDock) { this.setDock(next); }
  }

  /** 右侧指南「更多」的原版入口：只在当前真实活跃会话、且该指南页仍是当前页时可点。 */
  private openDockGuideOriginalMore(index: number, guideId: string): void {
    if (!this.pluginShellAvailable(this.sessionId) ||
      (guideId.length > 0 && !this.dockTabShown(index, guideId))) {
      return;
    }
    this.openPluginShellTarget('{}', 'right-guide-more', this.sessionId, false, '',
      DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE);
  }

  private dockGuideMoreItems(index: number, guideId: string): MenuElement[] {
    const items: MenuElement[] = desktopPluginEntryItems((): void => { this.openPlugins(); },
      (): void => { this.createPluginDraft($r('app.string.desktop_plugin_prompt_rightbar')); });
    if (!this.pluginShellAvailable(this.sessionId) ||
      (guideId.length > 0 && !this.dockTabShown(index, guideId))) {
      return items;
    }
    items.push({ value: $r('app.string.desktop_native_plugin_sidebar_more'),
      icon: $r('app.media.dsh_plugin_pinwheel_outline'),
      action: (): void => { this.openDockGuideOriginalMore(index, guideId); } });
    return items;
  }

  private dockFilesShortcut(index: number | undefined, target?: DesktopDockTab): void {
    if (index === -1 && target?.kind === DesktopDockKind.FILES) {
      this.focusFloat(target.id);
      this.focusDockFileSearch(index, target);
      return;
    }
    if (index === -1 && target?.kind === DesktopDockKind.GUIDE) {
      const files = this.openDockFiles(index, target.id);
      if (files !== undefined) { this.focusDockFileSearch(index, files); }
      return;
    }
    const pane = index !== undefined && index >= 0 ? index : this.rightDock.focus;
    const active = index !== undefined && index >= 0 ? target : desktopDockTab(this.rightDock, pane);
    const host = this.data?.actions;
    if (active?.kind === DesktopDockKind.PREVIEW && host !== undefined && this.fileSearchRoot(active)) {
      this.setDock(desktopDockOpen(this.rightDock, active, false, pane));
      const link = this.fileNavigatorBinding(pane, active);
      const navigator = this.fileNavigators.get(link.owner, link.paneId, link.sessionId, host, this.fileSearchPreferences());
      navigator.setWorkspaceRoot(link.root);
      navigator.setOpen(true);
      this.focusDockFileSearch(pane, active);
      return;
    }
    const files = this.openDockFiles(pane, active?.kind === DesktopDockKind.GUIDE ? active.id : '');
    if (files !== undefined) { this.focusDockFileSearch(pane, files); }
  }

  private focusDockFileSearch(index: number, tab: DesktopDockTab): void {
    const session = this.sessionId;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.pageActive || this.panel !== 'session' || this.sessionId !== session ||
        !this.dockTabShown(index, tab.id)) { return; }
      try { this.getUIContext().getFocusController().requestFocus('desktopFileSearchInput' + tab.id); } catch (_) {}
    }));
  }

  private showTerminal(create: boolean = false, toggle: boolean = false): void {
    if (toggle && this.dockShows(DesktopDockKind.TERMINAL)) { this.hideDockTool(DesktopDockKind.TERMINAL); return; }
    const active = desktopDockTab(this.rightDock);
    const tab: DesktopDockTab = (active?.kind === DesktopDockKind.TERMINAL ? active :
      this.rightDock.floats.find((panel: DesktopDockFloat): boolean => panel.tab.kind === DesktopDockKind.TERMINAL)?.tab ??
      this.rightDock.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs).find(
        (item: DesktopDockTab): boolean => item.kind === DesktopDockKind.TERMINAL)) ??
      { id: DesktopDockKind.TERMINAL, kind: DesktopDockKind.TERMINAL,
        title: this.accessibilityLabel($r('app.string.desktop_shell_settings_title')) };
    this.setDock(desktopDockOpen(this.rightDock, tab, false));
    if (create) { this.terminalCreateRequest = { sessionId: this.sessionId, tabId: tab.id, shellPath: '' }; }
  }

  private openDockTerminal(index: number, tabId: string, row: DesktopTerminalRow): boolean {
    const current = this.dockStoredTab(index, tabId);
    if (!current?.terminalId || current.terminalId === row.id ||
      this.data?.terminalClosures.hides(this.sessionId, row.id) === true) { return false; }
    const prior = this.rightDock.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs).find(
      (tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.TERMINAL && tab.terminalId === row.id) ??
      this.rightDock.floats.find((panel: DesktopDockFloat): boolean => panel.tab.kind === DesktopDockKind.TERMINAL &&
        panel.tab.terminalId === row.id)?.tab;
    this.setDock(desktopDockOpen(this.rightDock, prior ?? desktopDockTerminalTab(row.id, row.title), false));
    return true;
  }

  private replaceDockTerminal(sessionId: string, tabId: string, oldId: string, row: DesktopTerminalRow): boolean {
    if (!this.pageActive || sessionId !== this.sessionId || !oldId || !row.id || oldId === row.id ||
      this.closingDockTerminals.has(JSON.stringify([sessionId, oldId]))) { return false; }
    const next = desktopDockBindTerminal(this.rightDock, tabId, row.id, row.title, oldId);
    if (next === this.rightDock) { return false; }
    this.setDock(next);
    return true;
  }

  private showArtifact(path: string, name: string, sessionId: string = this.sessionId, line?: number): void {
    const source = sessionId === this.sessionId ? undefined : sessionId;
    // `path:12` 形式的引用（聊天里的文件行引用、诊断定位）把行号带到预览里。
    const target: DesktopArtifactLineTarget = line !== undefined && line > 0 ?
      { path: path, line: Math.floor(line) } : desktopArtifactLine(path);
    const suffix = ':' + target.line.toString();
    const title = target.line > 0 && name.endsWith(suffix) ? name.slice(0, name.length - suffix.length) : name;
    const next = desktopDockNavigatePreview(this.rightDock, target.path, title, source, undefined, target.line);
    if (next !== this.rightDock) { this.setDock(next); }
  }

  private replaceArtifact(index: number, tab: DesktopDockTab, path: string, name: string): void {
    if (!this.pageActive || !this.dockTabShown(index, tab.id) ||
      this.dockStoredTab(index, tab.id)?.kind !== DesktopDockKind.PREVIEW) { return; }
    const next = desktopDockNavigatePreview(this.rightDock, path, name, tab.sourceSessionId, tab.id);
    if (next === this.rightDock) { return; }
    const replaced = index < 0 ? next.floats.find((panel: DesktopDockFloat): boolean => panel.tab.id === tab.id)?.tab :
      next.panes[index]?.tabs.find((candidate: DesktopDockTab): boolean => candidate.id === tab.id);
    if (replaced?.file?.path === path) { this.documentViews.delete(this.documentViewKey(tab.id)); }
    this.setDock(next);
  }

  private openArtifactIn(index: number, tab: DesktopDockTab, path: string, name: string, floating: boolean): void {
    if (!this.pageActive || !this.dockTabShown(index, tab.id) || this.dockStoredTab(index, tab.id) === undefined) {
      return;
    }
    const next = desktopDockOpenPreviewIn(this.rightDock, path, name, tab.sourceSessionId,
      floating, this.defaultFloatRect(), this.fileSearchRoot(tab));
    if (next !== this.rightDock) { this.setDock(next); }
  }

  private fileMenuCanReference(session: string): boolean {
    return session === this.sessionId && this.chat?.sessionId === session && this.chat.loading === false &&
      !this.busySessions.includes(session);
  }

  private showChanges(target: DesktopChangeTarget, sessionId: string = this.sessionId): void {
    if (target.sessionId !== sessionId) { return; }
    const source = sessionId === this.sessionId ? undefined : sessionId;
    const id = desktopDockResourceId('changes', String(target.sequence), source);
    const owner = this.rightDock.panes.findIndex((pane: DesktopDockPane): boolean =>
      pane.tabs.some((tab: DesktopDockTab): boolean => tab.id === id));
    const prior = this.dockStoredTab(owner, id)?.changeLocation;
    const tab: DesktopDockTab = { id: id, kind: DesktopDockKind.CHANGES, sourceSessionId: source,
      title: '改动审阅', changes: target, changeLocation: !target.summary.applied && target.sequence >= 0 ?
        { sequence: target.sequence, index: target.index, split: target.split ?? prior?.split,
          wrap: target.wrap ?? prior?.wrap } : undefined };
    this.setDock(desktopDockOpen(this.rightDock, tab));
  }

  private async referenceFileAction(action: DesktopReferenceAction, path: string, name: string,
    sessionId: string = this.sessionId): Promise<void> {
    const owner = this.sessionId;
    const host = this.data?.actions;
    if (!sessionId || host === undefined) { return; }
    const result = await host.call('workspaceFiles/stat', { 'workspaceFileScopeId': sessionId, 'path': path });
    if (!this.pageActive || this.sessionId !== owner || this.data?.actions !== host) { return; }
    const absolute = getString(result.value, 'absolutePath') ?? '';
    if (action === DesktopReferenceAction.SIDEBAR || action === DesktopReferenceAction.FLOAT) {
      if (result.ok && absolute && !absolute.includes('\0')) {
        const sourceSession = sessionId === owner ? undefined : sessionId;
        const next = desktopDockOpenPreviewIn(this.rightDock, absolute, name, sourceSession,
          action === DesktopReferenceAction.FLOAT, this.defaultFloatRect());
        if (next !== this.rightDock) { this.setDock(next); }
      }
      return;
    }
    const ability = this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
    const toast = this.getUIContext().getPromptAction();
    if (!result.ok || !absolute.startsWith('/')) {
      toast.showToast({ message: $r('app.string.desktop_toast_file_unavailable') });
      return;
    }
    const source: DesktopReferenceSource = { host: host, sessionId: sessionId, path: path, absolutePath: absolute };
    try {
      switch (action) {
        case DesktopReferenceAction.ADD_TO_CHAT:
          if (desktopReferenceText(absolute, false, true) && !this.busySessions.includes(sessionId) &&
            this.chat?.sessionId === sessionId && this.chat?.loading === false) {
            this.referenceOffer = { sessionId: sessionId, path: absolute };
          } else {
            toast.showToast({ message: $r('app.string.desktop_toast_file_add_failed') });
          }
          break;
        case DesktopReferenceAction.COPY_PATH:
          toast.showToast({ message: await copyText(absolute) ?
            $r('app.string.desktop_file_context_copied') :
              $r('app.string.desktop_file_context_copy_failed') });
          break;
        case DesktopReferenceAction.COPY_IMAGE:
          await copyDesktopReferenceImage(source);
          toast.showToast({ message: $r('app.string.desktop_file_context_copied') });
          break;
        case DesktopReferenceAction.DOWNLOAD:
          if (ability === undefined) { throw new Error('Missing context'); }
          if (await saveDesktopReferenceFile(ability, source, name)) {
            toast.showToast({ message: $r('app.string.desktop_toast_downloaded') });
          }
          break;
        case DesktopReferenceAction.OPEN:
          if (ability === undefined || !await openDesktopReferenceFile(ability, absolute, name)) {
            toast.showToast({ message: $r('app.string.desktop_toast_open_failed') });
          }
          break;
        case DesktopReferenceAction.REVEAL:
          if (ability === undefined || openFileLocation(ability, absolute) !== 'ok') {
            toast.showToast({ message: $r('app.string.desktop_toast_reveal_failed') });
          }
          break;
      }
    } catch (_) {
      toast.showToast({ message: action === DesktopReferenceAction.DOWNLOAD ?
        this.localized($r('app.string.desktop_workspace_r14_save_file_failed')) :
        this.localized($r('app.string.desktop_workspace_r14_copy_image_failed')) });
    }
  }

  private async openArtifactAction(path: string, name: string, reveal: boolean,
    sessionId: string = this.sessionId): Promise<void> {
    const owner = this.sessionId;
    const result = await this.data?.actions.call('workspaceFiles/stat', { 'workspaceFileScopeId': sessionId, 'path': path });
    const ability = this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
    if (!this.pageActive || this.sessionId !== owner) {
      return;
    }
    const absolute = getString(result?.value, 'absolutePath') ?? '';
    const ok = result?.ok === true && absolute.startsWith('/') && ability !== undefined && (reveal ?
      openFileLocation(ability, absolute) === 'ok' :
      await openSystemPreview(ability, uriFromPath(absolute), name, mimeTypeForName(name)));
    if (!ok) {
      this.getUIContext().getPromptAction().showToast({ message: reveal ?
        $r('app.string.desktop_toast_reveal_failed') : $r('app.string.desktop_toast_preview_open_failed') });
    }
  }

  private async stopMessage(): Promise<void> {
    const data = this.data;
    const session = this.sessionId;
    if (data === undefined || !session) { return; }
    const problem = await this.stopForSession(session, data.conversation);
    if (problem && this.pageActive && this.data === data && this.sessionId === session) { this.chatError = problem; }
  }

  private async stopForSession(session: string, conversation: DesktopConversation): Promise<string> {
    const owner = this.data;
    if (!this.sessionActionCurrent(owner, session, SESSION_CANCEL_ENDPOINT) ||
      this.stoppingSessions.includes(session)) { return ''; }
    this.stoppingSessions = [...this.stoppingSessions, session];
    try {
      return await conversation.cancel(session);
    } catch (_) {
      return this.localized($r('app.string.desktop_workspace_r14_stop_unconfirmed'));
    } finally {
      if (this.data === owner && this.pageActive) {
        this.stoppingSessions = this.stoppingSessions.filter((id: string): boolean => id !== session);
      }
    }
  }

  private workspacePickerLoading(): boolean {
    return this.hostUrl.length > 0 && !this.ready && this.error.length === 0;
  }

  private workspacePickerRows(): DesktopWorkspacePickerRow[] {
    return this.groups.filter((group: DesktopWorkspaceGroup): boolean => !!group.id)
      .map((group: DesktopWorkspaceGroup): DesktopWorkspacePickerRow => ({
        id: group.id, title: this.accessibilityLabel(group.title), path: group.path
      }));
  }

  private heroWorkspaceSessionReady(session: string): boolean {
    const chat = this.chat;
    return !!session && session === this.sessionId && this.ready && !this.switching && !this.hostError && !this.error &&
      chat !== undefined && chat.sessionId === session && !chat.coldPaint && !chat.loading && !chat.running &&
      !chat.runningHolding && !chat.promptSending && chat.transcript.length === 0 && !chat.hasEarlier &&
      this.selectedSubagent === undefined && !this.archivedIds.has(session) && !this.busySessions.includes(session) &&
      this.sessionSummaries.some((item: SessionListItem): boolean => item.id === session && item.blank) &&
      !this.workbenchSeedOwns(session);
  }

  // The menu owns an opaque selection generation, never the launch URL. Live transcript ticks
  // stay in DesktopMainConversationHost and never enumerate the workspace list.
  private mainPaneHeroWorkspace(): DesktopWorkspacePickerSnapshot {
    const owner = this.data;
    const session = this.sessionId;
    if (owner === undefined || !this.heroWorkspaceSessionReady(session)) {
      this.heroWorkspaceScope = undefined;
      return EMPTY_HERO_WORKSPACE;
    }
    const previous = this.heroWorkspaceScope;
    const same = previous !== undefined && previous.owner === owner && previous.session === session &&
      previous.selection === this.nativeSelectionVersion && previous.snapshot.selectedId === this.workspaceId;
    const directoryAvailable = this.directoryAccessGranted || this.externalDirectoryAvailable();
    const disabled = this.creating || this.workspaceBusy || this.settingsOpen || this.accountOnboarding.visible;
    const groups = this.groups;
    const locale = this.sessionMenuLanguage;
    const reuseRows = same && previous !== undefined && previous.groups === groups && previous.locale === locale;
    if (reuseRows && previous !== undefined && previous.snapshot.disabled === disabled &&
      previous.snapshot.directoryAvailable === directoryAvailable) { return previous.snapshot; }
    const snapshot: DesktopWorkspacePickerSnapshot = {
      owner: same && previous !== undefined ? previous.snapshot.owner : 'hero:' + (++this.heroWorkspaceSerial),
      rows: reuseRows && previous !== undefined ? previous.snapshot.rows : this.workspacePickerRows(),
      selectedId: this.workspaceId, ready: true, loading: false, disabled: disabled, directoryAvailable: directoryAvailable
    };
    this.heroWorkspaceScope = { owner: owner, session: session, selection: this.nativeSelectionVersion,
      snapshot: snapshot, groups: groups, locale: locale };
    return snapshot;
  }

  private currentHeroWorkspace(): DesktopHeroWorkspaceScope | undefined {
    const scope = this.heroWorkspaceScope;
    if (scope === undefined || scope.snapshot.disabled || scope.owner !== this.data ||
      scope.selection !== this.nativeSelectionVersion || scope.snapshot.selectedId !== this.workspaceId ||
      !this.draftSendPageVisible() || !this.readingFocused || this.creating || this.workspaceBusy ||
      this.externalDirectoryVisit > 0 || this.pluginShellTarget || !this.heroWorkspaceSessionReady(scope.session) ||
      this.draftSend.phase() !== DesktopDraftSendPhase.Idle || !scope.owner.linkAvailable()) { return undefined; }
    const live = this.latestChatLive;
    if (live?.sessionId === scope.session && (live.partial || live.preparingTool || live.liveAttempt !== undefined)) {
      return undefined;
    }
    return scope;
  }

  private pickHeroWorkspace(id: string): void {
    const scope = this.currentHeroWorkspace();
    if (!id || scope === undefined || scope.snapshot.selectedId === id) { return; }
    const row = scope.snapshot.rows.find((item: DesktopWorkspacePickerRow): boolean => item.id === id);
    if (row === undefined || !this.groups.some((group: DesktopWorkspaceGroup): boolean =>
      group.id === id && group.path === row.path)) { return; }
    // Keep both sessions' draft and attachment stores intact. Reuse the existing blank-session selection path.
    this.newSession(id);
  }

  private addHeroWorkspace(): void {
    const scope = this.currentHeroWorkspace();
    if (scope === undefined || !scope.snapshot.directoryAvailable) { return; }
    this.addLandingWorkspace(scope.session);
  }

  private workspacePickerSnapshot(): DesktopWorkspacePickerSnapshot {
    return {
      owner: this.hostUrl,
      rows: this.workspacePickerRows(),
      selectedId: this.workspaceId,
      ready: this.ready,
      loading: this.workspacePickerLoading(),
      disabled: this.creating || this.workspaceBusy,
      // Availability alone decides the Add affordance: a granted host may add
      // while the first workspace baseline is still loading.
      directoryAvailable: this.directoryAccessGranted || this.externalDirectoryAvailable()
    };
  }

  private pickWorkspace(group: DesktopWorkspaceGroup): void {
    if (group.id !== this.workspaceId) {
      this.clearSession(true);
    }
    this.workspaceId = group.id;
    this.selectedWorkspaceTitle = group.title;
    this.setSidebarCollapsedNow(false);
    this.closeSearch();
    this.filterGroups();
    this.revealWorkspace(group.id);
  }

  /**
   * The single system folder picker entry. Every caller — sidebar plus, the
   * `workspace.add` shortcut, the landing picker's Add and the no-workspace
   * fallback of `newSession` — stops here, so the host's directory grant is
   * checked once. All callers except the landing picker's explicit add keep the
   * settled-list gate; a successful create while loading is parked until the
   * authoritative workspace rows arrive.
   */
  private async addWorkspace(fromPicker: boolean = false, returnPath?: (path: string) => void,
    heroSession: string = ''): Promise<void> {
    if (returnPath && (!this.pageVisible || this.settingsOpen)) { return; }
    const data = this.data;
    const ui = this.getUIContext();
    const context = ui.getHostContext();
    const early = !this.ready && fromPicker && this.workspacePickerLoading();
    if (!this.pageActive || data === undefined || context === undefined || !this.directoryAccessAllowed() ||
      (!this.ready && !early) || this.workspaceBusy || this.pendingWorkspaceOpen !== undefined ||
      this.workspaceFolderErrorScope !== undefined) {
      return;
    }
    const scope: DesktopWorkspaceFolderScope = {
      owner: data, selection: this.nativeSelectionVersion, panel: this.panel, picker: fromPicker,
      permission: this.directoryAccessGeneration, heroSession: heroSession
    };
    this.workspaceBusy = true;
    try {
      const picked = await pickFolder(context);
      if (picked.outcome === PickOutcome.CANCELLED || !this.workspaceFolderScopeCurrent(scope) ||
        this.directoryAccessGeneration !== scope.permission || !this.directoryAccessAllowed() ||
        (!this.ready && !this.workspacePickerLoading())) {
        return;
      }
      if (picked.outcome !== PickOutcome.PICKED || picked.path.length === 0) {
        if (returnPath) { throw new Error('WORKSPACE_PICK_FAILED'); }
        this.showWorkspaceFolderError(scope, picked.reason || $r('app.string.desktop_experiment_action_failed'));
        return;
      }
      if (returnPath) {
        if (this.pageVisible && !this.settingsOpen) { returnPath(picked.path); }
        return;
      }
      const created = await data.createWorkspace(picked.path);
      if (!this.workspaceFolderScopeCurrent(scope)) {
        return;
      }
      const id = created.id;
      if (!id) {
        this.showWorkspaceFolderError(scope, created.problem || $r('app.string.desktop_experiment_action_failed'));
        return;
      }
      if (picked.reason.length > 0) {
        ui.getPromptAction().showToast({ message: picked.reason });
      }
      if (!this.ready) {
        if (!this.workspacePickerLoading()) { return; }
        this.pendingWorkspaceOpen = { scope: scope, id: id };
        return;
      }
      this.revealWorkspace(id);
      await this.newSession(id);
    } catch (_) {
      if (returnPath) { throw new Error('WORKSPACE_PICK_FAILED'); }
      this.showWorkspaceFolderError(scope, $r('app.string.desktop_experiment_action_failed'));
    } finally {
      if (this.data === data && this.pendingWorkspaceOpen === undefined) {
        this.workspaceBusy = false;
      }
    }
  }

  /**
   * Consume a parked create receipt after the authoritative workspace snapshot
   * exists. A stale first frame can still omit the new row, so the receipt waits
   * for the later upsert instead of being treated as an empty confirmation.
   */
  private resumeWorkspaceOpen(): void {
    const pending = this.pendingWorkspaceOpen;
    if (pending === undefined) { return; }
    if (!this.workspaceFolderScopeCurrent(pending.scope) || this.error.length > 0) {
      this.abandonWorkspaceOpen(pending);
      return;
    }
    if (!this.groups.some((group: DesktopWorkspaceGroup): boolean => group.id === pending.id)) { return; }
    this.pendingWorkspaceOpen = undefined;
    this.workspaceBusy = false;
    this.revealWorkspace(pending.id);
    this.newSession(pending.id);
  }

  private abandonWorkspaceOpen(pending: DesktopWorkspaceOpenNavigation): void {
    if (this.pendingWorkspaceOpen !== pending) { return; }
    this.pendingWorkspaceOpen = undefined;
    if (this.data === pending.scope.owner) { this.workspaceBusy = false; }
  }

  private async pickPluginWorkspaceDirectory(): Promise<string> {
    let selected: string = '';
    await this.addWorkspace(false, (path: string): void => { selected = path; });
    return selected;
  }

  private workspaceFolderScopeCurrent(scope: DesktopWorkspaceFolderScope): boolean {
    return this.pageActive && this.data === scope.owner && this.nativeSelectionVersion === scope.selection &&
      this.panel === scope.panel && (!scope.heroSession || this.heroWorkspaceSessionReady(scope.heroSession));
  }

  @Builder
  private WorkspaceFolderErrorContent(scope: DesktopWorkspaceFolderScope, message: ResourceStr) {
    DesktopWorkspaceFolderDialog({ message: message,
      retryEnabled: this.directoryAccessGranted && this.workspaceFolderScopeCurrent(scope),
      onClose: (): void => { if (this.workspaceFolderErrorScope === scope) { this.closeWorkspaceFolderError(); } },
      onRetry: (): void => {
        if (this.workspaceFolderErrorScope !== scope || !this.workspaceFolderScopeCurrent(scope) ||
          !this.directoryAccessAllowed()) { return; }
        this.closeWorkspaceFolderError();
        this.addWorkspace(scope.picker, undefined, scope.heroSession ?? '');
      } })
  }

  private async showWorkspaceFolderError(scope: DesktopWorkspaceFolderScope, message: ResourceStr): Promise<void> {
    if (!this.workspaceFolderScopeCurrent(scope) || this.workspaceFolderErrorScope !== undefined) { return; }
    this.workspaceFolderErrorScope = scope;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const dialog = await prompt.openCustomDialog({
        builder: (): void => { this.WorkspaceFolderErrorContent(scope, message); },
        alignment: DialogAlignment.Center,
        width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),
        // WebUI WorkspacePicker.tsx:244-255 错误态走 primitives Modal → Modal.module.css `.dialog`
        // width: min(380px, 100%)、border-radius: var(--dsw-radius-panel) = 28（与其它模态统一）。
        isModal: true, autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (this.workspaceFolderErrorScope === scope) {
            this.workspaceFolderErrorScope = undefined;
            this.workspaceFolderErrorDialog = -1;
          }
        }
      });
      if (this.workspaceFolderErrorScope === scope && this.workspaceFolderScopeCurrent(scope)) {
        this.workspaceFolderErrorDialog = dialog;
      } else { prompt.closeCustomDialog(dialog); }
    } catch (_) {
      if (this.workspaceFolderErrorScope === scope) { this.closeWorkspaceFolderError(); }
    }
  }

  private closeWorkspaceFolderError(): void {
    const dialog = this.workspaceFolderErrorDialog;
    this.workspaceFolderErrorScope = undefined;
    this.workspaceFolderErrorDialog = -1;
    if (dialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialog); }
  }

  /** 会话头 chip / 会话行入口：直接打开排程面板里该任务的详情（复用既有 requestedLocation 跳转）。 */
  private openScheduleTask(taskId: string): void {
    if (taskId.length === 0) { return; }
    this.rememberedSchedule = undefined;
    this.scheduleRestore = { taskId: taskId };
    this.panel = 'schedule';
  }

  private openPlugins(name: string = '', title: string = '', description: string = '', location?: DesktopPluginLocation): void {
    this.pluginTitle = title;
    this.pluginDescription = description;
    this.pluginName = name;
    this.pluginLocation = location ?? { kind: name ? 'package' : 'list', name: name, rowId: '' };
    this.panel = 'plugins';
  }

  private rememberLocalPage(): void {
    const origin = this.currentLocalResumeOrigin();
    const context = this.getUIContext().getHostContext();
    if (!this.pageActive || !this.ready || !origin || this.selectionHost !== origin ||
      desktopWorkspaceSelectionHost(this.hostUrl) !== origin || context === undefined) { return; }
    const page: DesktopNativeDestination = { host: origin, sessionId: '', parentId: '', mode: '', preserveSession: true };
    if (this.settingsOpen) {
      page.settings = this.settingsSection === 'account' ? 'settings.general' : this.settingsSection;
    }
    if (this.panel === 'plugins') { page.plugin = this.rememberedPlugin ?? this.pluginLocation; }
    if (this.panel === 'schedule') { page.schedule = this.rememberedSchedule ?? this.scheduleRestore ?? {}; }
    saveDesktopLastPage(context, page, this.startupLocalScope);
  }

  private earlyGeneralOwnerCurrent(page: DesktopNativeDestination): boolean {
    return this.pageActive && !this.nativeHandoff && !!this.startupPageScope &&
      this.startupLocalScope === this.startupPageScope && this.validatedLocalResumeOrigin() === page.host &&
      (!this.hostUrl || this.currentLocalResumeOrigin() === page.host);
  }

  private reconcileEarlyGeneralOwner(): void {
    const page = this.earlyGeneralPage;
    if (page === undefined || this.earlyGeneralOwnerCurrent(page)) { return; }
    // Local Runtime publication replaces the source and URL in a single turn.
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.pageActive || this.earlyGeneralPage !== page || this.earlyGeneralOwnerCurrent(page)) { return; }
      if (this.startupPage === page) { this.startupPage = undefined; }
      this.closeSettings();
    }));
  }

  private forgetEarlyGeneralPage(page: DesktopNativeDestination): void {
    if (!this.earlyGeneralOwnerCurrent(page)) { return; }
    if (this.ready) { this.rememberLocalPage(); return; }
    if (this.startupPage !== page || this.panel !== 'session' ||
      this.startupPageSelection !== this.nativeSelectionVersion) { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    page.settings = undefined;
    if (!page.plugin && !page.schedule) { this.startupPage = undefined; }
    saveDesktopLastPage(context, page, this.startupPageScope);
  }

  private canOfferChatImport(owner?: DesktopWorkspaceData): boolean {
    if (!owner || owner !== this.data || this.settingsSection !== 'settings.general' || !this.chatImportInstalled || !this.surfaceManifestKnown ||
      !this.pageActive || !this.pageVisible || !this.settingsOpen || this.settingsClosing || !this.ready ||
      this.switching || this.hostError || this.accountOnboarding.visible || !this.externalDirectoryOwner ||
      !owner.matchesDirectoryConnection(this.hostUrl)) { return false; }
    return this.authenticatedLocalOwner() || (this.externalDirectoryAvailable() &&
      externalDirectoryOrigin(this.externalDirectoryHost) === this.externalDirectoryHost);
  }

  private observeChatImport(owner: DesktopWorkspaceData | undefined, listener: (visible: boolean) => void): () => void {
    const refresh = (): void => listener(this.canOfferChatImport(owner));
    this.chatImportObservers.add(refresh);
    refresh();
    return (): void => { this.chatImportObservers.delete(refresh); };
  }

  private syncChatImport(): void {
    const current = this.chatImport;
    if (this.chatImportRequest && (!this.canOfferChatImport(this.data) || (current && !current.current()))) {
      this.closeChatImport(this.chatImportRequest);
    }
    for (const refresh of Array.from(this.chatImportObservers)) { refresh(); }
    current?.refreshRows();
  }

  private registerChatImport(manifest?: DesktopSurfaceManifest): void {
    const entries = manifest?.entriesKnown ?
      manifest.clientEntries.filter((item: DesktopSurfaceManifestEntry): boolean =>
        item.id === '@deepseek-ai/dsh-deepseek-chat-import') : [];
    this.chatImportInstalled = entries.length === 1 && entries[0].thirdParty === false;
    this.syncChatImport();
  }

  private closeChatImport(request: RpcCancellation, dismissed: boolean = false): void {
    if (this.chatImportRequest !== request) { return; }
    const owner = this.chatImport?.binding.data ?? this.data;
    this.chatImportRequest = undefined;
    request.cancel();
    this.chatImport?.dispose();
    this.chatImport = undefined;
    const id = this.chatImportId;
    this.chatImportId = -1;
    if (id >= 0 && !dismissed) {
      try { this.getUIContext().getPromptAction().closeCustomDialog(id); } catch (_) {}
    }
    clearTimeout(this.chatImportFocusTimer);
    this.chatImportFocusTimer = setTimeout((): void => {
      if (this.chatImportRequest || !this.readingFocused || !this.canOfferChatImport(owner)) { return; }
      try { this.getUIContext().getFocusController().requestFocus('desktopSessionImport'); } catch (_) {}
    }, 60);
  }

  // Creation belongs to the import dialog. Never reuse a landing-page action that creates a session.
  private chatImportDirectory(): string {
    if (this.workspaceBusy || this.pendingWorkspaceOpen || this.workspaceFolderErrorScope) { return ''; }
    if (this.directoryAccessGranted && this.directoryAccessAllowed() && folderSelectionAvailable()) { return 'native:' + this.directoryAccessGeneration; }
    if (this.externalDirectoryAvailable() && externalDirectoryOrigin(this.externalDirectoryHost) === this.externalDirectoryHost) {
      return 'remote:' + this.archivedAccessGeneration;
    }
    return '';
  }

  @Builder
  private ChatImportDialog(visit: DesktopChatImportSession) {
    DesktopChatImport({ session: visit, viewportHeight: this.workbenchHeight, locale: this.sessionMenuLanguage })
  }

  private async openChatImport(owner?: DesktopWorkspaceData): Promise<void> {
    if (!owner || !this.canOfferChatImport(owner) || this.chatImportRequest || !this.readingFocused) { return; }
    const request = new RpcCancellation();
    this.chatImportRequest = request;
    const launch = this.hostUrl;
    if (!owner.bindChatImport(launch, request, (): void => { this.closeChatImport(request); })) {
      this.closeChatImport(request);
      return;
    }
    const selection = this.nativeSelectionVersion;
    const current = (): boolean => !request.cancelled && this.chatImportRequest === request &&
      this.hostUrl === launch && this.nativeSelectionVersion === selection && this.canOfferChatImport(owner);
    const prompt = this.getUIContext().getPromptAction();
    try {
      const limits = await readChatImportLimits(owner, request);
      if (!current() || !limits || !this.readingFocused) {
        if (current() && !limits) { prompt.showToast({ message: desktopChatImportError('preflight', 0) }); }
        this.closeChatImport(request);
        return;
      }
      const group = this.groups.find((item: DesktopWorkspaceGroup): boolean =>
        item.sessions.some((session: SessionListItem): boolean => session.id === this.sessionId));
      const activeWorkspace: string = group?.id ?? '';
      const binding: DesktopChatImportBinding = {
        data: owner, launch: launch, visit: ++this.chatImportSerial, current: current,
        rows: (): DesktopWorkspacePickerRow[] => this.workspacePickerRows(),
        selected: (): string => activeWorkspace,
        directory: (): string => current() ? this.chatImportDirectory() : '',
        signIn: (): void => { if (current()) { this.openAccount(false); } },
        close: (): void => { this.closeChatImport(request); }
      };
      const visit = new DesktopChatImportSession(binding, limits);
      this.chatImport = visit;
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.ChatImportDialog(visit); },
        alignment: DialogAlignment.Center, width: Math.max(1, Math.min(420, this.workbenchWidth - 48)),
        autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.desktop_surface_layer2') : undefined,
        onWillDismiss: (action: DismissDialogAction): void => {
          this.closeChatImport(request, true);
          action.dismiss();
        },
        onDidDisappear: (): void => { this.closeChatImport(request, true); }
      });
      if (current()) { this.chatImportId = id; }
      else { this.closeChatImport(request, true); prompt.closeCustomDialog(id); }
    } catch (_) {
      if (current()) { prompt.showToast({ message: desktopChatImportError('preflight', 0) }); }
      this.closeChatImport(request);
    }
  }

  private settingsSurfaceParams(): DesktopSettingsSurfaceParams {
    const details = this.data?.accountNotices.details;
    const actions = this.data?.actions;
    if (actions !== undefined && this.remoteFeedback === undefined) {
      const feedback = new DesktopRemoteFeedback();
      this.remoteFeedback = feedback;
      this.remoteFeedbackAccess = bindDesktopRemoteFeedback(feedback);
      feedback.observeNotices((notices: DesktopRemoteFeedbackNotice[]): void => { this.remoteFeedbackNotices = notices; });
      feedback.observe((_lane: DesktopRemoteFeedbackLane, outcome?: DesktopRemoteFeedbackOutcome): void => {
        if (this.pageActive && outcome !== undefined) { announceDesktopRemoteFeedback(this.getUIContext(), outcome); }
      });
    }
    // Keep the account subscription bound to the workbench owner across the settings sheet's state snapshots.
    const accountDetails: DesktopAccountDetailsAccess | undefined = details === undefined ? undefined : {
      observe: (listener: (snapshot: DesktopAccountDetailsSnapshot) => void): () => void => details.observe(listener),
      refreshAfterCurrent: (): void => { details.refreshAfterCurrent(); }
    };
    const importOwner = this.data;
    const generalHost: DesktopGeneralHostAccess | undefined = actions === undefined ? undefined : {
      observeImport: (listener: (visible: boolean) => void): (() => void) => this.observeChatImport(importOwner, listener),
      openImport: (): void => { this.openChatImport(importOwner); },
      call: (endpoint: string, body?: Record<string, Object | null>): Promise<RpcResult> => actions.call(endpoint, body),
      watchGeneralHostPreferences: (listener: (togglesOnly: boolean) => void): (() => void) =>
        actions.watchGeneralHostPreferences(listener)
    };
    const modelProviders: DesktopModelProviderAccess | undefined = actions === undefined ? undefined : {
      read: () => readDesktopModelProviderReadiness(actions),
      observe: (listener: () => void): (() => void) => actions.watchModelProviders(listener)
    };
    const section = actions === undefined && this.settingsSection === DESKTOP_REMOTE_CONNECTION ?
      'settings.general' : this.settingsSection;
    // A retained WithTheme can keep its previous overrides when reset to SYSTEM.
    // Resolve the current palette after configuration changes, without recreating plugin surfaces.
    const appearance: string = this.appearance === 'system' ? (this.appliedPalette || this.skinMode) : this.appearance;
    const mode: ThemeColorMode = appearance === 'dark' ? ThemeColorMode.DARK :
      appearance === 'light' ? ThemeColorMode.LIGHT : ThemeColorMode.SYSTEM;
    return { compact: this.settingsSurfaceSize?.compact ?? false, mode: mode,
      ownerEpoch: this.settingsOwnerEpoch,
      section: section, launchUrl: this.hostUrl, accountNotices: this.data?.accountNotices, accountDetails: accountDetails,
      host: actions, remoteFeedback: this.remoteFeedbackAccess, generalHost: generalHost, modelProviders: modelProviders,
      codingTools: this.codingTools, changeCodingTools: (enabled: boolean): void => { this.data?.codingTools.setEnabled(enabled); },
      close: (): void => { this.closeSettings(true); },
      startCreator: (): void => { this.startPresetCreator(); },
      capturePresetDefaultSync: (): DesktopPresetDefaultSync | undefined => this.capturePresetDefaultSync(),
      fontSizeKey: (event: KeyEvent): boolean => this.settingsFontSizeShortcut(event),
      selectSection: (section: string): void => { this.settingsSection = section; this.syncChatImport(); this.rememberLocalPage(); },
      openWebSection: (section: string): void => { this.openSettingsWebSection(section); },
      openWebCompatibility: (asDefault: boolean): void => { this.openWebFromSettings(asDefault); },
      openPlugins: (): void => { this.settingsOpeningPlugins = true; } };
  }

  private resetRemoteFeedbackToast(): void {
    this.remoteFeedback?.dispose();
    this.remoteFeedback = undefined;
    this.remoteFeedbackAccess = undefined;
  }

  private capturePresetDefaultSync(): DesktopPresetDefaultSync | undefined {
    const owner = this.data;
    const session = this.sessionId;
    if (owner === undefined || !session || this.selectedSubagent !== undefined ||
      !this.sessionSummaries.some((row: SessionListItem): boolean => row.id === session && row.blank)) {
      return undefined;
    }
    const version = this.nativeSelectionVersion;
    return async (id: string): Promise<string> => {
      if (!this.pageActive || this.data !== owner || this.nativeSelectionVersion !== version || this.sessionId !== session ||
        this.selectedSubagent !== undefined || this.busySessions.includes(session) ||
        (this.chat?.sessionId === session && this.chat.running) ||
        !this.sessionSummaries.some((row: SessionListItem): boolean => row.id === session && row.blank)) { return ''; }
      const result = await owner.selectBlankSessionPreset(session, id);
      return result.ok && result.value === id ? '' : result.error?.message ||
        this.accessibilityLabel($r('app.string.desktop_preset_default_sync_failed'));
    };
  }

  private refreshSettingsSurface(): void {
    if (!this.settingsClosing && (this.earlyGeneralPage === undefined || this.earlyGeneralOwnerCurrent(this.earlyGeneralPage))) {
      this.settingsSurface?.update(this.settingsSurfaceParams());
      // R37-1：页面树可见态 overlay 挂载期间同步参数（分区 / 主题 / compact / owner 代次）。
      this.refreshVisibleSettingsOverlayParams();
    }
  }

  private settingsOwnerChanged(): void {
    // R28-1：owner 代次变化（账号 / 宿主绑定换 owner）时暖实例失效，先释放再递增（不复用旧 owner 整页）。
    if (this.settingsSurfacePool.isParked()) { this.releaseSettingsSurfacePool('owner-change'); }
    // R38-1：owner 代次变化时透明预热 / 停放 overlay 同样失效释放（不复用旧 owner 的预热 C）。
    if (this.settingsOverlayState === 'parked' || this.settingsOverlayState === 'prewarm') {
      this.releaseSettingsOverlay('owner-change');
    }
    this.settingsOwnerEpoch++;
    if (this.settingsSurfaceReady) { this.refreshSettingsSurface(); }
  }

  /** R28-1：当前窗口在保活池信号里的归属 token（与 SettingsPane 同一口径：窗口名，缺省 default）。 */
  private settingsPoolOwner(): string {
    return settingsSurfacePoolOwnerToken(this.getUIContext().getWindowName());
  }

  /** R28-1：保活窗口（毫秒）：默认 45s；可由 AppStorage 数值键覆盖并夹在 5–120s 内。 */
  private settingsPoolKeepAliveMs(): number {
    const configured: number | undefined = AppStorage.get<number>(SETTINGS_SURFACE_POOL_TIMEOUT_KEY);
    return resolveSettingsSurfacePoolKeepAliveMs(configured !== undefined ? configured : SETTINGS_SURFACE_POOL_KEEPALIVE_MS);
  }

  /** R28-1：挂系统内存压力监听；低 / 严重档立即释放暖实例（释放后不留回调）。 */
  private attachSettingsSurfacePoolMemoryGuard(): void {
    if (this.settingsPoolMemoryCallbackId >= 0) { return; }
    const context = this.getUIContext().getHostContext();
    this.settingsPoolMemoryCallbackId = attachSettingsSurfacePoolMemoryGuard(
      context as common.UIAbilityContext | undefined,
      (level: AbilityConstant.MemoryLevel): void => {
        if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW ||
          level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL) {
          this.releaseSettingsSurfacePool('memory-pressure');
          // R38-1：内存压力立即释放透明预热 / 停放 overlay（不留隐藏树占内存）。
          this.releaseSettingsOverlay('memory-pressure');
        }
      });
  }

  /** R28-1：页面销毁时注销内存压力监听。 */
  private detachSettingsSurfacePoolMemoryGuard(): void {
    if (this.settingsPoolMemoryCallbackId < 0) { return; }
    const context = this.getUIContext().getHostContext();
    detachSettingsSurfacePoolMemoryGuard(context as common.UIAbilityContext | undefined,
      this.settingsPoolMemoryCallbackId);
    this.settingsPoolMemoryCallbackId = -1;
  }

  /** R28-1：保活窗口到点（池内定时器触发，池状态已回 idle）：清信号并销毁暖实例。 */
  private onSettingsSurfacePoolExpired(content: ComponentContent<DesktopSettingsSurfaceParams>): void {
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    publishSettingsSurfacePoolCommand('');
    disposeOverlayContent(content);
  }

  /** R28-1：释放设置保活池（超时走 onSettingsSurfacePoolExpired；其余释放路径经这里销毁暖实例）。 */
  private releaseSettingsSurfacePool(reason: 'timeout' | 'background' | 'host-change' | 'owner-change' |
    'plugin-change' | 'zero-thirdparty' | 'memory-pressure' | 'reopen-failed' | 'destroy' | 'replaced' |
    'not-eligible' | 'web-intent'): void {
    const content: ComponentContent<DesktopSettingsSurfaceParams> | undefined =
      this.settingsSurfacePool.release(reason);
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    if (content !== undefined) {
      publishSettingsSurfacePoolCommand('');
      disposeOverlayContent(content);
    }
  }

  /** R28-1：开始新建整页（清掉任何残留暖实例、登记新宿主 / owner / 插件代次、清停放信号）。 */
  private beginFreshSettingsSurface(ownerEpoch: number): void {
    this.releaseSettingsSurfacePool('replaced');
    this.settingsSurfacePool.beginOpen(this.hostUrl, ownerEpoch, this.settingsPoolPluginRevision);
    publishSettingsSurfacePoolCommand('');
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
  }

  /**
   * R28-1：取停放中的暖实例（同宿主 / 同 owner / 同插件代次 / 有第三方兼容插件 / 前台）。
   * 命中：清停放信号、经共享命令驱动目标分区、恢复 R27-1 共享面在场与已回报标记（不触发 A/B 兜底冷启）。
   */
  private takePooledSettingsSurface(ownerEpoch: number): ComponentContent<DesktopSettingsSurfaceParams> | undefined {
    if (!this.settingsSurfacePool.canReuse(this.hostUrl, ownerEpoch, this.settingsPoolPluginRevision,
      this.compatibleClientPlugins, this.pageActive, this.pageVisible)) { return undefined; }
    const content: ComponentContent<DesktopSettingsSurfaceParams> | undefined =
      this.settingsSurfacePool.takeForReuse();
    if (content === undefined) { return undefined; }
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    this.issueSettingsPoolSelection();
    this.acceptSettingsSharedProbePresence(this.hostUrl, true);
    return content;
  }

  /**
   * R29-3 P2：仅在暖实例真正复挂成功（openBindSheet 完成）后才恢复「C 已回报」标记；
   * 复挂失败由 catch 重新 beginSettingsSharedProbeWindow()，由新整页 C 实际上报后再标记。
   */
  private confirmPooledSettingsSurfacePresented(): void {
    this.noteSettingsSharedProbeReported();
  }

  /** R28-1：复用暖实例重开时下发目标分区（与 settingsSurfaceParams().section 同一口径）。 */
  private issueSettingsPoolSelection(): void {
    const actions = this.data?.actions;
    const section: string = actions === undefined && this.settingsSection === DESKTOP_REMOTE_CONNECTION ?
      'settings.general' : this.settingsSection;
    this.settingsPoolCommandSerial++;
    publishSettingsSurfacePoolCommand(encodeSettingsSurfacePoolCommandSignal(this.settingsPoolOwner(),
      this.settingsPoolCommandSerial, section));
  }

  /** R28-1：bindSheet 选项（新建与复用暖实例共用同一套尺寸 / 材质 / 消失回调）。 */
  private settingsSheetOptions(content: ComponentContent<DesktopSettingsSurfaceParams>,
    size: DesktopSettingsSize): SheetOptions {
    const material = dialogMaterial();
    return {
      preferType: SheetType.CENTER, width: size.width, height: size.height,
      dragBar: false, showClose: false, radius: LengthMetrics.vp(size.compact ? 0 : 28), systemMaterial: material,
      maskColor: $r('app.color.desktop_settings_mask'),
      backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,
      onDisappear: (): void => { if (this.settingsSurface === content) { this.settingsDismissed(); } }
    };
  }

  private resizeSettingsSurface(): void {
    // R37-1：页面树可见态 overlay 打开时按工作台尺寸同步面板尺寸 / compact（不触碰 bindSheet C）。
    this.resizeVisibleSettingsOverlay();
    // R38-1：工作台拿到有效尺寸后补排一次空闲预热（幂等；ready / 第三方兼容 / 可见 / 尺寸均满足才挂）。
    this.scheduleSettingsOverlayPrewarm();
    const content = this.settingsSurface;
    if (content === undefined || !this.settingsSurfaceReady || this.settingsClosing || this.settingsSizing) { return; }
    const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
    const previous = this.settingsSurfaceSize;
    if (size.width === previous?.width && size.height === previous?.height) { return; }
    this.settingsSizing = true;
    const style: SheetOptions = { width: size.width, height: size.height,
      radius: LengthMetrics.vp(size.compact ? 0 : 28) };
    this.getUIContext().updateBindSheet(content, style, true).then((): void => {
      if (content !== this.settingsSurface) { return; }
      this.settingsSizing = false;
      if (this.settingsClosing) { return; }
      this.settingsSurfaceSize = size;
      if (previous?.compact !== size.compact) { this.refreshSettingsSurface(); }
      this.resizeSettingsSurface();
    }).catch((): void => {
      if (content === this.settingsSurface) { this.settingsSizing = false; }
    });
  }

  /** R37-1：页面树可见态设置 overlay 是否处于「打开 / 关闭动画」模态期（驱动底层隔离链；预热 / 停放不算模态）。 */
  private settingsVisibleOverlayModalOpen(): boolean {
    return this.settingsOverlayMounted && (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing');
  }

  /** R37-1：清掉 overlay 关闭收口定时器（卸载 / 重开 / 销毁时防止晚到回调）。 */
  private clearSettingsOverlayCloseTimer(): void {
    if (this.settingsOverlayCloseTimer !== -1) {
      clearTimeout(this.settingsOverlayCloseTimer);
      this.settingsOverlayCloseTimer = -1;
    }
  }

  /** R38-1：清掉 opacity(0) 空闲预热定时器（打开 / 释放 / 销毁时防止晚到回调复活第二棵 overlay）。 */
  private clearSettingsOverlayPrewarmTimer(): void {
    this.settingsOverlayPrewarmSerial++;
    if (this.settingsOverlayPrewarmTimer !== -1) {
      clearTimeout(this.settingsOverlayPrewarmTimer);
      this.settingsOverlayPrewarmTimer = -1;
    }
  }

  /** R38-1：清掉关闭后原位透明停放的 45s 超时定时器（重开 / 释放 / 销毁时防止晚到卸载）。 */
  private clearSettingsOverlayParkTimer(): void {
    this.settingsOverlayParkSerial++;
    if (this.settingsOverlayParkTimer !== -1) {
      clearTimeout(this.settingsOverlayParkTimer);
      this.settingsOverlayParkTimer = -1;
    }
  }

  /** R40-1：bounded 预热时序日志（tag DshSettingsPrewarm；只输出固定事件名 / 状态 / 计数 / 延迟，不打印 URL / 凭据 / 用户数据）。 */
  private prewarmTimingLog(event: string, detail: string = ''): void {
    const elapsedMs: number = this.prewarmTimingOrigin > 0 ? Math.max(0, Date.now() - this.prewarmTimingOrigin) : 0;
    hilog.info(0x0D5A, 'DshSettingsPrewarm', 'R40-1 t=%{public}d event=%{public}s %{public}s', elapsedMs, event, detail);
  }

  /** R39-2：发布 overlay 透明预热 / 停放休眠信号（SettingsPane 据此停域槽轮询并给面板子树祖先焦点 / 命中隔离）。 */
  private publishSettingsOverlayDormantState(dormant: boolean): void {
    publishSettingsOverlayDormant(encodeSettingsOverlayDormantSignal(this.settingsPoolOwner(), dormant));
  }

  /**
   * R38-1：opacity(0) 空闲预热条件。
   * 真实第三方兼容清单（R25-7 零第三方 0 预热）+ 工作台就绪 / 可见 / 前台 + 无切换 / 无设置开合 +
   * overlay idle + 无 bindSheet 表面 + 暖池 idle + 有效面板尺寸；任一不满足都不排队 / 不挂载。
   */
  private settingsOverlayPrewarmEligible(): boolean {
    if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED || !DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED) { return false; }
    if (!this.compatibleClientPlugins) { return false; }
    // R39-2：预热隐藏 C 必须真实清单确认第三方（legacy fail-open 仅放行功能 UI，不预热）。
    if (!this.compatibleClientPluginsConfirmed) { return false; }
    if (!this.pageActive || !this.pageVisible || !this.ready || this.switching) { return false; }
    // R39-2：更高模态（账号引导 / 外部目录 / 插件壳浮层）在场时不预挂，避免透明树越过更高模态层级。
    if (this.securityVisit > 0) { return false; }
    if (this.accountOnboarding.visible || this.externalDirectoryOpen() || this.pluginShellVisible()) { return false; }
    if (this.settingsOpen || this.settingsClosing || this.settingsOverlayState !== 'idle') { return false; }
    if (this.settingsSurface !== undefined) { return false; }
    if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }
    const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
    return size.width > 0 && size.height > 0;
  }

  /** R38-1 / R40-1：已确认真实第三方的快速预热排队（幂等，串行号防晚到）；confirmed 后短延时，不再叠加 1.2s idle。 */
  private scheduleSettingsOverlayPrewarm(): void {
    if (!this.settingsOverlayPrewarmEligible()) { return; }
    if (this.settingsOverlayPrewarmTimer !== -1) { return; }
    this.settingsOverlayPrewarmSerial++;
    const serial: number = this.settingsOverlayPrewarmSerial;
    const delayMs: number = this.compatibleClientPluginsConfirmed ?
      SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;
    this.prewarmTimingLog('prewarm.arm', 'delay=' + delayMs + ' serial=' + serial);
    this.settingsOverlayPrewarmTimer = setTimeout((): void => {
      this.settingsOverlayPrewarmTimer = -1;
      if (serial !== this.settingsOverlayPrewarmSerial) { return; }
      this.prewarmTimingLog('prewarm.fire', 'serial=' + serial);
      this.mountSettingsOverlayPrewarm();
    }, delayMs);
  }

  /**
   * R38-1：把 R37 同一 overlay 以 opacity(0) 预挂到工作台（保持挂载 / 布局，让 SettingsPane 内
   * R26-1 900ms 预热启动加载同一份 C）。不设 Visibility.None / Hidden / enabled(false)，也不置
   * settingsOpen（底层工作台照常可操作 / 非模态隔离）；可见性 / 命中 / 焦点 / 读屏由 overlay
   * 内部 overlayVisible() 动态关闭。挂载异常只清 overlay 自身状态，不碰暖池 / 既有 C。
   */
  private mountSettingsOverlayPrewarm(): void {
    if (!this.settingsOverlayPrewarmEligible()) { return; }
    try {
      const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
      this.settingsSurfaceSize = size;
      const params = this.settingsSurfaceParams();
      this.settingsOverlayParams = params;
      this.settingsOverlayBridge.update(params);
      this.settingsOverlayCompact = size.compact;
      this.settingsOverlayWidth = size.width;
      this.settingsOverlayHeight = size.height;
      this.settingsOverlayClosing = false;
      this.settingsOverlayShown = false;
      this.settingsOverlayPoisoned = false;
      this.settingsOverlayHostUrl = this.hostUrl;
      this.settingsOverlayOwnerEpoch = this.settingsOwnerEpoch;
      this.settingsOverlayPluginRevision = this.settingsPoolPluginRevision;
      this.settingsOverlayParamsRevision++;
      this.settingsOverlayState = 'prewarm';
      // R39-2：先发透明休眠信号再挂载，SettingsPane 首帧即停域槽轮询并隔离命中 / Tab 焦点。
      this.publishSettingsOverlayDormantState(true);
      this.settingsOverlayMounted = true;
      this.prewarmTimingLog('prewarm.mount', 'compact=' + (size.compact ? 1 : 0) + ' state=prewarm');
    } catch (_) {
      this.resetSettingsOverlayPrewarmAfterFailure();
    }
  }

  /** R38-1：预热挂载异常 -> 复位 overlay 自身登记（不碰暖池 / 不开设置）；后续打开走 bindSheet 回退且无双 C。 */
  private resetSettingsOverlayPrewarmAfterFailure(): void {
    this.clearSettingsOverlayCloseTimer();
    this.clearSettingsOverlayPrewarmTimer();
    this.clearSettingsOverlayParkTimer();
    this.settingsOverlayCloseSerial++;
    this.settingsOverlayState = 'idle';
    this.settingsOverlayMounted = false;
    this.settingsOverlayShown = false;
    this.settingsOverlayClosing = false;
    this.settingsOverlayPoisoned = false;
    this.settingsOverlayParams = undefined;
    this.settingsOverlayBridge.reset();
    this.settingsOverlayHostUrl = '';
    this.settingsOverlayOwnerEpoch = -1;
    this.settingsOverlayPluginRevision = -1;
    this.publishSettingsOverlayDormantState(false);
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    publishSettingsSurfacePoolCommand('');
  }

  /**
   * R38-1：释放透明预热 / 停放 overlay（与 R28-1 暖池释放闸门同口径）。
   * · prewarm / parked ⇒ 立即卸载整棵 overlay（clear 所有定时器 + 清停表信号 → SettingsPane onDisappear
   *   撤在场 / 停轮询 / 释放 C；无僵尸定时器）；
   * · open / closing ⇒ 不打断当前可见会话，只作废本轮停放资格（关闭收口改为卸载，不碰暖池 / 不双 C）。
   */
  private releaseSettingsOverlay(_reason: 'timeout' | 'background' | 'host-change' | 'owner-change' |
    'plugin-change' | 'zero-thirdparty' | 'memory-pressure' | 'reopen-failed' | 'destroy' | 'replaced' |
    'not-eligible' | 'web-intent'): void {
    this.prewarmTimingLog('overlay.release', 'reason=' + _reason + ' state=' + this.settingsOverlayState);
    this.clearSettingsOverlayPrewarmTimer();
    if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') {
      this.settingsOverlayPoisoned = true;
      return;
    }
    if (this.settingsOverlayState !== 'prewarm' && this.settingsOverlayState !== 'parked') { return; }
    this.clearSettingsOverlayParkTimer();
    this.clearSettingsOverlayCloseTimer();
    this.settingsOverlayCloseSerial++;
    this.settingsOverlayState = 'idle';
    this.settingsOverlayMounted = false;
    this.settingsOverlayShown = false;
    this.settingsOverlayClosing = false;
    this.settingsOverlayPoisoned = false;
    this.settingsOverlayParams = undefined;
    this.settingsOverlayBridge.reset();
    this.settingsOverlayHostUrl = '';
    this.settingsOverlayOwnerEpoch = -1;
    this.settingsOverlayPluginRevision = -1;
    this.publishSettingsOverlayDormantState(false);
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    publishSettingsSurfacePoolCommand('');
  }

  /**
   * R37-1 / R38-1：尝试走页面树 overlay 打开设置（R32-3 E1 + E2）。
   *
   * 返回 true 表示 overlay 已可见并完成打开状态登记；返回 false 表示由调用方继续既有 bindSheet
   * 路径（常量关闭 / 状态不满足 / 暖池非空闲 / 打开异常）。命中预挂（prewarm）或停放（parked）的
   * 同一 overlay / 同一 C 时只切 shown / 命中 / a11y / 焦点并刷新参数，不新建整页、不重复挂载 C；
   * 早点击（预热定时器未到 / 已卸载）则直接挂载可见 overlay（同样只有一棵 / 一份 C）。本方法绝不
   * 触碰暖池状态机与 bindSheet 已有 C：暖池非 idle 时直接回退 bindSheet 复用暖池；异常时只复位
   * overlay 自身状态（卸载已挂 overlay，避免后续 bindSheet 回退产生双 C）。
   */
  private tryOpenVisibleSettingsOverlay(): boolean {
    if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED) { return false; }
    if (!this.pageActive || this.switching || this.settingsOpen || this.settingsClosing) { return false; }
    if (this.settingsSurface !== undefined) { return false; }
    if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') { return false; }
    // R28-1：暖池有停放暖实例（或正在开合）时回退 bindSheet 复挂同一份 C，不在 overlay 下另起冷实例。
    if (this.settingsSurfacePool.stateName() !== 'idle') { return false; }
    try {
      const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
      if (!(size.width > 0) || !(size.height > 0)) { return false; }
      // R38-1：复用已预挂（prewarm）/ 停放（parked）的同一 overlay / 同一 C；宿主 / owner / 插件代次
      // 任一变化即释放旧预热树，按冷首开（或回退）处理，不跨代复用旧 C。
      let reuseState: 'idle' | 'prewarm' | 'parked' = 'idle';
      if (this.settingsOverlayState === 'prewarm' || this.settingsOverlayState === 'parked') {
        if (this.settingsOverlayMounted && this.settingsOverlayHostUrl === this.hostUrl &&
          this.settingsOverlayOwnerEpoch === this.settingsOwnerEpoch &&
          this.settingsOverlayPluginRevision === this.settingsPoolPluginRevision) {
          reuseState = this.settingsOverlayState === 'prewarm' ? 'prewarm' : 'parked';
        } else {
          this.releaseSettingsOverlay('not-eligible');
          // R41-1 / R39-1 #8：快照失配的旧透明树必须真正卸载后再挂新树；不在同一 tick 再置
          // settingsOverlayMounted=true（ArkUI 观察不到 false→true，会复用旧子树 / 旧 C）。
          // 返回 false 交由 openSettings 的 bindSheet 回退（先幂等 release('replaced')）全新打开。
          return false;
        }
      }
      const prewarmReported: boolean = this.settingsSharedProbeReported;
      this.clearSettingsOverlayPrewarmTimer();
      this.clearSettingsOverlayParkTimer();
      this.settingsSurfaceSize = size;
      const params = this.settingsSurfaceParams();
      this.settingsOverlayParams = params;
      this.settingsOverlayBridge.update(params);
      this.settingsOverlayCompact = size.compact;
      this.settingsOverlayWidth = size.width;
      this.settingsOverlayHeight = size.height;
      this.settingsOverlayClosing = false;
      this.settingsOverlayPoisoned = false;
      this.settingsOverlayShown = true;
      this.settingsOverlayParamsRevision++;
      this.settingsOverlayState = 'open';
      this.settingsOverlayMounted = true;
      // R39-2：进入可见态立即解除透明休眠（恢复 SettingsPane 命中 / Tab 焦点并恢复域槽轮询）。
      this.publishSettingsOverlayDormantState(false);
      this.settingsOverlayHostUrl = this.hostUrl;
      this.settingsOverlayOwnerEpoch = this.settingsOwnerEpoch;
      this.settingsOverlayPluginRevision = this.settingsPoolPluginRevision;
      this.settingsSurfaceReady = true;
      this.settingsClosing = false;
      this.settingsClosingByUser = false;
      this.settingsOpen = true;
      this.syncChatImport();
      // R27-1：与 bindSheet 路径同一套首开窗口 / 本地页 / 快捷键状态 / 账号通知预取。
      this.beginSettingsSharedProbeWindow();
      this.rememberLocalPage();
      this.resetShortcutChord();
      this.syncReading();
      if (reuseState !== 'idle') {
        // R38-1：复用同一 C —— 清停放停表信号（恢复 R28 停表语义）并下发目标分区；已回报过的暖 C
        // 直接恢复在场 / 已回报（等效 R28 confirmPooledSettingsSurfacePresented），不触发 A 缺席兜底。
        publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
        this.issueSettingsPoolSelection();
        if (reuseState === 'parked' || prewarmReported) {
          this.acceptSettingsSharedProbePresence(this.hostUrl, true);
          this.noteSettingsSharedProbeReported();
        }
      }
      this.data?.accountNotices.refreshForSettings();
      this.prewarmTimingLog('overlay.open', 'reuse=' + reuseState);
      return true;
    } catch (_) {
      // 打开异常：只撤销 overlay 自身登记，不改暖池 / 不 dispose 任何 ComponentContent，交由 bindSheet 回退。
      this.resetVisibleSettingsOverlayAfterOpenFailure();
      return false;
    }
  }

  /** R37-1 / R38-1：overlay 打开异常后的状态回滚（暖池 / 既有 C 一律不碰；已挂 overlay 整棵卸载不再停放）。 */
  private resetVisibleSettingsOverlayAfterOpenFailure(): void {
    this.clearSettingsOverlayCloseTimer();
    this.clearSettingsOverlayPrewarmTimer();
    this.clearSettingsOverlayParkTimer();
    this.settingsOverlayCloseSerial++;
    this.settingsOverlayState = 'idle';
    this.settingsOverlayMounted = false;
    this.settingsOverlayShown = false;
    this.settingsOverlayClosing = false;
    this.settingsOverlayPoisoned = false;
    this.settingsOverlayParams = undefined;
    this.settingsOverlayBridge.reset();
    this.settingsOverlayHostUrl = '';
    this.settingsOverlayOwnerEpoch = -1;
    this.settingsOverlayPluginRevision = -1;
    this.publishSettingsOverlayDormantState(false);
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    publishSettingsSurfacePoolCommand('');
    this.settingsSurfaceSize = undefined;
    this.settingsSurfaceReady = false;
    this.settingsClosing = false;
    this.settingsClosingByUser = false;
    if (this.settingsOpen) {
      this.settingsOpen = false;
      this.syncChatImport();
      this.endSettingsSharedProbeWindow();
      this.settingsSharedProbeReported = false;
    }
  }

  /** R37-1：overlay 挂载期间（可见 / 预热 / 停放）同步参数到桥并触发重渲染（不新建 C）。 */
  private refreshVisibleSettingsOverlayParams(): void {
    if (!this.settingsOverlayMounted ||
      (this.settingsOverlayState !== 'open' && this.settingsOverlayState !== 'prewarm' &&
        this.settingsOverlayState !== 'parked')) { return; }
    const params = this.settingsSurfaceParams();
    this.settingsOverlayParams = params;
    this.settingsOverlayBridge.update(params);
    this.settingsOverlayParamsRevision++;
  }

  /** R37-1：工作台尺寸变化时同步 overlay 面板尺寸 / compact（可见 / 预热 / 停放同口径，不触碰 bindSheet C）。 */
  private resizeVisibleSettingsOverlay(): void {
    if (!this.settingsOverlayMounted || this.settingsClosing ||
      (this.settingsOverlayState !== 'open' && this.settingsOverlayState !== 'prewarm' &&
        this.settingsOverlayState !== 'parked')) { return; }
    const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
    if (!(size.width > 0) || !(size.height > 0)) { return; }
    const previous = this.settingsSurfaceSize;
    if (this.settingsOverlayWidth === size.width && this.settingsOverlayHeight === size.height) { return; }
    this.settingsOverlayWidth = size.width;
    this.settingsOverlayHeight = size.height;
    this.settingsOverlayCompact = size.compact;
    this.settingsSurfaceSize = size;
    if (previous?.compact !== size.compact) { this.refreshSettingsSurface(); }
  }

  /**
   * R37-1 / R38-1：关闭可见态 overlay：关闭动画期间保持可见（shown=false + closing=true），并发停放停表信号
   * （SettingsPane / C 在关闭动画期间立刻停止轮询与补拍）；动画 + 收口余量后由收口决定原位透明停放 45s
   * 或卸载整棵 overlay。不 park / 不 dispose / 不 clear 暖池（暖池保持 idle 不被破坏）。
   */
  private closeVisibleSettingsOverlay(byUser: boolean): void {
    if (this.settingsOverlayState !== 'open' || this.settingsClosing) { return; }
    this.prewarmTimingLog('overlay.close', 'byUser=' + (byUser ? 1 : 0));
    this.clearSettingsOverlayPrewarmTimer();
    this.clearSettingsOverlayParkTimer();
    this.settingsClosing = true;
    this.syncChatImport();
    this.settingsClosingByUser = byUser;
    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。
    this.endSettingsSharedProbeWindow();
    // R28-1 同口径：关闭即发停放停表信号，SettingsPane / C 在关闭动画期间立刻停止轮询与补拍；
    // 收口决定停放时信号保持 true（原位透明停放），卸载时清回 false（不留下隐藏暖树）。
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));
    if (byUser) { this.settingsUserCloseEpoch += 1; }
    this.settingsRestoreVersion++;
    this.settingsOverlayState = 'closing';
    this.settingsOverlayShown = false;
    this.settingsOverlayClosing = true;
    this.clearSettingsOverlayCloseTimer();
    this.settingsOverlayCloseSerial++;
    const serial: number = this.settingsOverlayCloseSerial;
    const duration: number = motionDuration(SETTINGS_OVERLAY_MOTION_MS, this.getUIContext().getHostContext()) +
      SETTINGS_OVERLAY_CLOSE_SETTLE_MS;
    this.settingsOverlayCloseTimer = setTimeout((): void => {
      this.settingsOverlayCloseTimer = -1;
      if (serial !== this.settingsOverlayCloseSerial || this.settingsOverlayState !== 'closing') { return; }
      this.finishVisibleSettingsOverlayDismiss();
    }, duration);
  }

  /**
   * R37-1 / R38-1：关闭动画收口。
   * 满足 R28-1 停放全部闸门（真实第三方兼容 / 前台可见 / 同宿主 / 同 owner / 同插件代次 / C 已回报过 /
   * 非跳 Web 设置 / 本轮未被释放作废）⇒ 同一 overlay 同一 C 原位 opacity(0) 透明停放 45s（停表信号
   * 保持 true；整棵子树退出 Tab / 读屏 / 命中；超时由 scheduleSettingsOverlayParkExpiry 释放卸载）；
   * 否则整棵卸载并清回停表信号（不留隐藏树 / 不保留预热树）再走既有 settingsDismissed 收尾。
   */
  private finishVisibleSettingsOverlayDismiss(): void {
    if (this.settingsOverlayState !== 'closing') { return; }
    this.clearSettingsOverlayCloseTimer();
    this.clearSettingsOverlayParkTimer();
    this.settingsOverlayCloseSerial++;
    const sharedProbeReported: boolean = this.settingsSharedProbeReported;
    const keepAlive: boolean = !this.settingsOverlayPoisoned && shouldKeepDesktopSettingsSurfacePool({
      // R39-2：透明停放同样以真实清单确认第三方为前提；fail-open 关闭后整棵卸载（不保留隐藏 C）。
      compatibleClientPlugins: this.compatibleClientPlugins && this.compatibleClientPluginsConfirmed,
      pageActive: this.pageActive,
      pageVisible: this.pageVisible,
      hostUrl: this.hostUrl,
      pooledHostUrl: this.settingsOverlayHostUrl,
      ownerEpoch: this.settingsOwnerEpoch,
      pooledOwnerEpoch: this.settingsOverlayOwnerEpoch,
      pluginRevision: this.settingsPoolPluginRevision,
      pooledPluginRevision: this.settingsOverlayPluginRevision,
      sharedProbeReported: sharedProbeReported,
      sharedProbeFallback: this.settingsSharedProbeFallback,
      leavingToWeb: this.settingsWebSection.length > 0 || this.settingsWebIntent.length > 0,
      poolReadyToPark: true
    });
    this.settingsOverlayPoisoned = false;
    this.settingsDismissed();
    if (keepAlive) {
      // R38-1：同一 overlay / 同一 C 原位透明停放（保持挂载 / 布局；opacity 0 + 不命中 / 不聚焦 / 不读屏；
      // 停表信号保持 true，C 停表 / 停轮询直到 45s 内重开复用或超时卸载）。
      this.settingsOverlayState = 'parked';
      this.settingsOverlayShown = false;
      this.settingsOverlayClosing = false;
      // R39-2：关闭动画 → 原位透明停放：发透明休眠信号（SettingsPane 停域槽轮询 + 祖先焦点 / 命中隔离）。
      this.publishSettingsOverlayDormantState(true);
      this.scheduleSettingsOverlayParkExpiry();
      this.prewarmTimingLog('overlay.park', 'ttlMs=' + this.settingsPoolKeepAliveMs());
      return;
    }
    // 不满足停放闸门：整棵卸载（不留隐藏根 / 不保留预热树），清回停表信号并作废命令。
    this.clearSettingsOverlayPrewarmTimer();
    this.settingsOverlayState = 'idle';
    this.settingsOverlayMounted = false;
    this.settingsOverlayShown = false;
    this.settingsOverlayClosing = false;
    this.settingsOverlayParams = undefined;
    this.settingsOverlayBridge.reset();
    this.settingsOverlayHostUrl = '';
    this.settingsOverlayOwnerEpoch = -1;
    this.settingsOverlayPluginRevision = -1;
    this.publishSettingsOverlayDormantState(false);
    publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
    publishSettingsSurfacePoolCommand('');
    this.prewarmTimingLog('overlay.unmount', 'reason=park-gate');
  }

  /** R38-1 / R39-2：原位透明停放 45s 超时释放卸载；卸载后若仍满足空闲预热条件可重新预热（不保留僵尸树）。 */
  private scheduleSettingsOverlayParkExpiry(): void {
    this.clearSettingsOverlayParkTimer();
    const serial: number = this.settingsOverlayParkSerial;
    this.settingsOverlayParkTimer = setTimeout((): void => {
      this.settingsOverlayParkTimer = -1;
      if (serial !== this.settingsOverlayParkSerial || this.settingsOverlayState !== 'parked') { return; }
      this.releaseSettingsOverlay('timeout');
      // R39-2：超时卸载后回到 idle，可再次进入 1.2s 空闲预热（后台 / 零第三方 / 缺失确认时资格自动拒绝）。
      this.scheduleSettingsOverlayPrewarm();
    }, this.settingsPoolKeepAliveMs());
  }

  /** R37-1 / R38-1：页面销毁时撤销 overlay 登记 / 所有定时器 / 停表信号（不触碰暖池；暖池释放仍由 aboutToDisappear 原链负责）。 */
  private teardownVisibleSettingsOverlay(): void {
    this.clearSettingsOverlayCloseTimer();
    this.clearSettingsOverlayPrewarmTimer();
    this.clearSettingsOverlayParkTimer();
    this.settingsOverlayCloseSerial++;
    if (this.settingsOverlayState !== 'idle') {
      this.prewarmTimingLog('overlay.teardown', 'state=' + this.settingsOverlayState);
      this.settingsOverlayState = 'idle';
      this.settingsOverlayMounted = false;
      this.settingsOverlayShown = false;
      this.settingsOverlayClosing = false;
      this.settingsOverlayPoisoned = false;
      this.settingsOverlayParams = undefined;
      this.settingsOverlayBridge.reset();
      this.settingsOverlayHostUrl = '';
      this.settingsOverlayOwnerEpoch = -1;
      this.settingsOverlayPluginRevision = -1;
      this.publishSettingsOverlayDormantState(false);
      publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
      publishSettingsSurfacePoolCommand('');
    }
  }

  private async openSettings(section: string = ''): Promise<void> {
    if (!this.pageActive || this.switching || this.settingsOpen) { return; }
    this.clearDirectWorkspaceBodyHandoff();
    // 无显式分区（侧栏/菜单/快捷键入口）一律落在第一项「账号与余额」；显式入口（模型、插件、通知卡等）仍直达目标分区。
    this.settingsSection = section.length > 0 ? section : 'account';
    // R37-1 / R38-1：页面树 overlay 承载（默认开启；R38-1 起空闲 opacity(0) 预热 + 关闭后透明停放）。
    // 命中时由 overlay 路径完成打开状态登记（含复用已预热 / 停放的同一 overlay 同一 C）；
    // 未启用 / 状态不满足 / 异常时返回 false 继续下方 bindSheet 路径（不产生双 C）。
    if (this.tryOpenVisibleSettingsOverlay()) { return; }
    // R39-2：bindSheet 回退前先释放残留的透明预热 / 停放 overlay，避免双设置树 / 双 C。
    this.releaseSettingsOverlay('replaced');
    this.settingsOpen = true;
    // R27-1：重开设置重新走共享设置面首开窗口（关闭销毁后重开重置，不沿用上一轮在场 / 兜底状态）。
    this.beginSettingsSharedProbeWindow();
    this.rememberLocalPage();
    this.resetShortcutChord();
    this.syncReading();
    this.syncChatImport();
    // 每次打开设置都预取第一项（账号与余额）：与弹窗动画并行，不排在 openBindSheet 之后，
    // 也不会因为打开失败或中途关闭而丢掉这次加载。
    this.data?.accountNotices.refreshForSettings();
    const ui = this.getUIContext();
    try {
      const size = desktopSettingsSize(this.workbenchWidth, this.workbenchHeight);
      this.settingsSurfaceSize = size;
      const ownerEpoch = this.settingsOwnerEpoch;
      // R28-1：保活池命中同一宿主 / owner / 插件代次的暖实例 ⇒ 直接复挂同一份 ComponentContent
      // （不新建整页、不重建 IndexContent / 常驻原版面 C：attach / loadUrl = 0）。
      let content: ComponentContent<DesktopSettingsSurfaceParams> | undefined =
        this.takePooledSettingsSurface(ownerEpoch);
      if (content !== undefined) {
        this.settingsSurface = content;
        try {
          content.update(this.settingsSurfaceParams());
          await ui.openBindSheet(content, this.settingsSheetOptions(content, size));
          // R29-3 P2：暖实例真正复挂呈现后才恢复「C 已回报」标记。
          this.confirmPooledSettingsSurfacePresented();
        } catch (_) {
          // 暖实例复挂失败：释放暖池并回退到新建整页（不让一次复用失败变成设置打不开）。
          this.settingsSurfacePool.markFailed();
          this.settingsSurface = undefined;
          disposeOverlayContent(content);
          content = undefined;
          // R29-3 P2：复用预先恢复的在场标记一并撤销，并重新打开共享探针首开窗口
          // （清 present / fallback / reported 并按第三方重新 arm 2s 缺席兜底），
          // 新建整页的 C 未及时上报时目录自举面 A 仍能接管。
          this.beginSettingsSharedProbeWindow();
        }
      }
      if (content === undefined) {
        this.beginFreshSettingsSurface(ownerEpoch);
        const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),
          this.settingsSurfaceParams());
        content = fresh;
        this.settingsSurface = content;
        await ui.openBindSheet(content, this.settingsSheetOptions(content, size));
      }
      if (this.settingsSurface !== content) { return; }
      this.settingsSurfaceReady = true;
      this.settingsSurfacePool.markOpen();
      if (this.settingsClosing || !this.pageActive) { this.dismissSettingsSurface(content); }
      else {
        if (ownerEpoch !== this.settingsOwnerEpoch) { this.refreshSettingsSurface(); }
        this.resizeSettingsSurface();
      }
    } catch (_) {
      if (this.settingsSurface !== undefined) {
        this.settingsSurfacePool.markFailed();
        this.settingsDismissed();
        if (this.pageActive) { ui.getPromptAction().showToast({ message: $r('app.string.desktop_settings_failed') }); }
      }
    }
  }

  private closeSettings(byUser: boolean = false): void {
    // R37-1 / R38-1：页面树 overlay 处于可见 / 关闭动画时走独立关闭动画与停放 / 卸载收口（不触碰 R28-1 暖池）；
    // 透明预热 / 停放态并非「设置已打开」，不进入关闭流程。
    if (this.settingsOverlayState === 'open' || this.settingsOverlayState === 'closing') {
      this.closeVisibleSettingsOverlay(byUser);
      return;
    }
    const content = this.settingsSurface;
    if (content === undefined || this.settingsClosing) { return; }
    this.settingsClosing = true;
    this.syncChatImport();
    this.settingsClosingByUser = byUser;
    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。
    this.endSettingsSharedProbeWindow();
    // R28-1：关闭即把本轮实例标为保活候选并先发停放信号：C 立刻停表 / 撤销在场（暖实例暂存工作台）；
    // 消失回调里再按全部闸门决定 park（保活）还是立即 dispose。
    if (this.settingsSurfacePool.markParking()) {
      publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));
    }
    if (byUser) { this.settingsUserCloseEpoch += 1; }
    this.settingsRestoreVersion++;
    if (this.settingsSurfaceReady) { this.dismissSettingsSurface(content); }
  }

  private openSettingsWebSection(section: string): void {
    if (!this.pageActive || this.switching || this.settingsClosing ||
      (this.settingsSurface === undefined && this.settingsOverlayState !== 'open')) { return; }
    const webSection = desktopCompatibilitySettingsSection(section);
    if (!webSection) { return; }
    this.settingsWebSection = webSection;
    this.closeSettings();
  }

  /**
   * 设置「兼容模式」分区的动作（2026-12-07 从侧栏底部账号菜单迁入）。
   *
   * 【为什么先记意图再关面板】bindSheet 的关闭是异步的（`onDisappear` 才走到 `settingsDismissed`），
   * 在这里直接 `openWeb()` 会和面板收起的动画抢同一帧，而且此时 `settingsOpen` 还是真。
   * 与 `openSettingsWebSection` 同一套做法：记下意图 → 关面板 → 收尾时再切页。
   */
  private openWebFromSettings(asDefault: boolean): void {
    if (!this.pageActive || this.switching || this.settingsClosing ||
      (this.settingsSurface === undefined && this.settingsOverlayState !== 'open')) { return; }
    this.settingsWebIntent = asDefault ? 'default' : 'compat';
    this.closeSettings();
  }

  private dismissSettingsSurface(content: ComponentContent<DesktopSettingsSurfaceParams>): void {
    this.getUIContext().closeBindSheet(content).catch((): void => {
      if (this.settingsSurface === content) {
        this.settingsClosing = false;
        this.settingsClosingByUser = false;
        this.settingsWebSection = '';
        this.settingsWebIntent = '';
        // R28-1：关闭失败 ⇒ 面板仍在显示：撤销停放候选并清停放信号，C 恢复轮询 / 在场。
        if (this.settingsSurfacePool.stateName() === 'parking') {
          this.settingsSurfacePool.cancelParking();
          publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
        }
        // R31-1（R30-2 #8）：closeSettings 已提前 endSettingsSharedProbeWindow；拒绝后面板仍处打开态，
        // 重开共享探针窗口（清 present/fallback/reported 并按第三方 arm 2s 缺席兜底），C 恢复在场后照常覆盖。
        if (this.settingsOpen && !this.settingsClosing) {
          this.beginSettingsSharedProbeWindow();
        }
      }
    });
  }

  private settingsDismissed(): void {
    const content = this.settingsSurface;
    const earlyPage = this.earlyGeneralPage;
    const closedByUser = this.settingsClosingByUser;
    // R27-1：共享设置面已回报目录 ⇒ 关设置时直接标记自举收尾，避免关闭后再冷启目录自举整页 A；
    // 未回报过（C 缺席 / 失败）则保持旧兜底路径（A 仍可收尾补读）。
    const sharedProbeReported: boolean = this.settingsSharedProbeReported;
    this.settingsSurface = undefined;
    this.settingsSurfaceSize = undefined;
    this.settingsSurfaceReady = false;
    this.settingsSizing = false;
    this.settingsClosing = false;
    this.settingsClosingByUser = false;
    // R28-1：关闭设置后不立即销毁，满足全部闸门（真实清单有第三方兼容插件 / 前台 / 同宿主 / 同 owner /
    // 同插件代次 / C 已回报过目录 / 非跳去 Web 设置 / 池未被释放）时交给工作台保活池隐藏停放；
    // 任一不满足（含零第三方、被释放作废）照旧立即 dispose（旧行为不回退）。
    const keepAlive: boolean = content !== undefined && shouldKeepDesktopSettingsSurfacePool({
      compatibleClientPlugins: this.compatibleClientPlugins,
      pageActive: this.pageActive,
      pageVisible: this.pageVisible,
      hostUrl: this.hostUrl,
      pooledHostUrl: this.settingsSurfacePool.hostUrlValue(),
      ownerEpoch: this.settingsOwnerEpoch,
      pooledOwnerEpoch: this.settingsSurfacePool.ownerEpochValue(),
      pluginRevision: this.settingsPoolPluginRevision,
      pooledPluginRevision: this.settingsSurfacePool.pluginRevisionValue(),
      sharedProbeReported: sharedProbeReported,
      sharedProbeFallback: this.settingsSharedProbeFallback,
      leavingToWeb: this.settingsWebSection.length > 0 || this.settingsWebIntent.length > 0,
      poolReadyToPark: this.settingsSurfacePool.stateName() === 'parking'
    });
    let parked: boolean = false;
    if (keepAlive && content !== undefined) {
      parked = this.settingsSurfacePool.park(content, this.hostUrl, this.settingsOwnerEpoch,
        this.settingsPoolPluginRevision, this.settingsPoolKeepAliveMs(),
        (expired: ComponentContent<DesktopSettingsSurfaceParams>): void => {
          this.onSettingsSurfacePoolExpired(expired);
        });
    }
    if (!parked && content !== undefined) {
      this.settingsSurfacePool.clear();
      publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));
      publishSettingsSurfacePoolCommand('');
      disposeOverlayContent(content);
    }
    this.settingsOpen = false;
    this.syncChatImport();
    this.endSettingsSharedProbeWindow();
    this.settingsSharedProbeReported = false;
    if (sharedProbeReported) { this.pluginCatalogBootstrapDone = true; }
    // R29-1：设置关闭后 P（整壳探针）恢复可挂；若本轮缓存仍未完成且清单已知有第三方，补开一轮刷新。
    this.resumeSurfaceRefreshIfNeeded();
    this.earlyGeneralPage = undefined;
    if (earlyPage !== undefined) {
      if (closedByUser) { this.forgetEarlyGeneralPage(earlyPage); }
    } else {
      if (closedByUser && this.startupPage && this.pageActive) { this.startupPage.settings = undefined; }
      this.rememberLocalPage();
    }
    this.resetShortcutChord();
    const showPlugins = this.settingsOpeningPlugins;
    const webSection = this.settingsWebSection;
    const webIntent = this.settingsWebIntent;
    this.settingsOpeningPlugins = false;
    this.settingsWebSection = '';
    this.settingsWebIntent = '';
    if (this.pageActive) {
      if (!webSection && !webIntent && showPlugins) { this.openPlugins(); }
      this.reloadShortcutBindings();
      this.syncReading();
      if (webSection) {
        this.openWeb(false, 'settings', this.sessionId, undefined, undefined, undefined, webSection);
      } else if (webIntent) {
        // `default` = 把 WebUI 设为默认（leaveExperiment），`compat` = 只这次以 WebUI 打开当前工作台。
        this.openWeb(webIntent === 'default');
      }
    }
  }

  private async forkFrom(source: string, atSeq?: number,
    conversation: DesktopConversation | undefined = this.data?.conversation): Promise<void> {
    const data = this.data;
    const owner = this.sessionId;
    if (data === undefined || this.forking ||
      (atSeq !== undefined && (!this.sessionRowActionAllowed(source, SESSION_FORK_ENDPOINT) ||
        !conversation?.canForkAt(atSeq) || (conversation === data.conversation && source !== owner)))) {
      return;
    }
    this.forking = true;
    try {
      const result = await data.forkSession(source, atSeq);
      if (!this.pageActive || this.data !== data) { return; }
      if (result.problem) {
        this.getUIContext().getPromptAction().showToast({ message: result.problem });
      } else if (atSeq !== undefined && result.id && conversation !== data.conversation && owner === this.sessionId) {
        this.showDockChat({ id: result.id }, '分叉会话');
      } else if (atSeq !== undefined && result.id && this.sessionId === source && this.panel === 'session' &&
        !this.openSessionById(result.id, false)) {
        this.pendingForkId = result.id;
        this.pendingForkSource = source;
      }
    } finally {
      this.forking = false;
    }
  }

  /** 会话子窗的启动目标：会话列表就绪后选中一次；找不到时按「会话暂不可用」提示，保持空态。 */
  private openSessionWindowSeed(): void {
    if (this.sessionWindowOpened || this.sessionWindowSeed.length === 0) {
      return;
    }
    this.sessionWindowOpened = true;
    this.openSessionById(this.sessionWindowSeed);
  }

  /**
   * 启动路由 / 通知里带的是 Host 的裸会话 id（uuid），原生工作台的行 id 带 session- 前缀。
   * 两个方向各试一次，避免「路由能进原生、却提示会话暂不可用」。
   */
  private resolveSessionId(id: string): string {
    if (id.length === 0) { return id; }
    for (const group of this.groups) {
      if (group.sessions.some((session: SessionListItem): boolean => session.id === id)) { return id; }
    }
    const prefixed: string = id.startsWith('session-') ? id : 'session-' + id;
    for (const group of this.groups) {
      if (group.sessions.some((session: SessionListItem): boolean => session.id === prefixed)) { return prefixed; }
    }
    if (id.startsWith('session-')) {
      const bare: string = id.substring('session-'.length);
      for (const group of this.groups) {
        if (group.sessions.some((session: SessionListItem): boolean => session.id === bare)) { return bare; }
      }
    }
    return id;
  }

  private openSessionById(id: string, notifyMissing: boolean = true, showSessionPanel: boolean = true,
    preparedOwner?: () => void): boolean {
    const resolved: string = this.resolveSessionId(id);
    if (this.archivedIds.has(resolved)) {
      if (notifyMissing) {
        this.getUIContext().getPromptAction().showToast({ message: this.menuLabels().archivedUnavailable });
      }
      return false;
    }
    for (const group of this.groups) {
      const row = group.sessions.find((session: SessionListItem): boolean => session.id === resolved);
      if (row !== undefined) {
        this.selectSession(group, row, undefined, preparedOwner);
        if (showSessionPanel) { this.panel = 'session'; }
        this.revealWorkspace(group.id);
        this.revealSidebarSession(group.id, resolved);
        return true;
      }
    }
    if (notifyMissing) { this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_frame_session_unavailable') }); }
    return false;
  }

  @Builder
  private AccountDialog(owner: DesktopWorkspaceData, callbackOrigin: string, signOutMode: boolean,
    signOutImpact: DesktopAccountSignOutImpact | '') {
    DesktopAccountPane({
      host: owner.actions,
      signOutMode: signOutMode,
      initialSignOutImpact: signOutImpact,
      callbackOrigin: callbackOrigin,
      appearance: this.appearance,
      localePreference: owner.accountLanguagePreference(),
      dismissRequest: this.accountDismissRequest,
      onState: (state: Object): void => {
        if (this.data !== owner) { return; }
        if (signOutMode && getString(state, 'status') === 'signed-out') { this.noteDraftAccountSignedOut(owner); }
        owner.completeAccountLogin(state);
      },
      onClose: (): void => { this.closeAccount(); },
      onAddKey: (): void => {
        if (this.pageActive && this.data === owner && this.accountKeyHandoff === undefined) {
          this.accountKeyHandoff = owner;
          this.closeAccount(true);
        }
      }
    })
  }

  private async openAccount(signOutMode: boolean, signOutImpact: DesktopAccountSignOutImpact | '' = ''): Promise<void> {
    const owner = this.data;
    if (owner === undefined || this.accountOpening || this.accountDialog >= 0 || this.accountOnboarding.visible) {
      return;
    }
    this.accountOpening = true;
    this.accountClosePending = false;
    const callbackOrigin = parseTarget(this.hostUrl)?.address.baseUrl ?? '';
    owner.startAccountUpdates();
    const prompt = this.getUIContext().getPromptAction();
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.AccountDialog(owner, callbackOrigin, signOutMode, signOutImpact); },
        alignment: DialogAlignment.Center,
        width: Math.max(220, Math.min(440, this.workbenchWidth - 48)),
        autoCancel: true,
        cornerRadius: DESKTOP_RADIUS_PANEL,
        systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action: DismissDialogAction): void => {
          if (this.pageActive && this.data === owner &&
            (action.reason === DismissReason.PRESS_BACK || action.reason === DismissReason.TOUCH_OUTSIDE)) {
            this.accountDismissRequest++;
          }
        },
        onDidDisappear: (): void => { this.accountLoginDisappeared(); }
      });
      if (this.pageActive && !this.accountClosePending && this.data === owner) {
        this.accountDialog = id;
      } else {
        prompt.closeCustomDialog(id);
      }
    } catch (_) {
      if (this.pageActive) {
        prompt.showToast({ message: $r('app.string.desktop_frame_account_dialog_open_failed') });
      }
    } finally {
      this.accountOpening = false;
    }
  }

  private accountLoginDisappeared(): void {
    this.accountDialog = -1;
    const owner = this.accountKeyHandoff;
    this.accountKeyHandoff = undefined;
    if (owner !== undefined && this.pageActive && this.data === owner) { this.openAccountKey(owner); }
  }

  @Builder
  private AccountKeyDialog(owner: DesktopWorkspaceData, target: DesktopDeepSeekKeyTarget) {
    DesktopDeepSeekKeyDialog({ host: owner.actions, initialTarget: target, compact: this.workbenchWidth <= 560,
      availableHeight: Math.max(160, this.workbenchHeight - 48), onLater: (): void => { this.closeAccount(); } })
  }

  private async openAccountKey(owner: DesktopWorkspaceData): Promise<void> {
    this.accountOpening = true;
    this.accountClosePending = false;
    const prompt = this.getUIContext().getPromptAction();
    try {
      const target = await readDesktopDeepSeekKeyTarget(owner.actions);
      if (target === undefined || !this.pageActive || this.accountClosePending || this.data !== owner) { return; }
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.AccountKeyDialog(owner, target); },
        alignment: DialogAlignment.Center, width: Math.max(220, Math.min(600, this.workbenchWidth - 48)),
        autoCancel: false, isModal: true, systemMaterial: material,
        maskColor: $r('app.color.desktop_settings_mask'),
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (_action: DismissDialogAction): void => {},
        onDidDisappear: (): void => { this.accountDialog = -1; }
      });
      if (this.pageActive && !this.accountClosePending && this.data === owner) { this.accountDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.pageActive && !this.accountClosePending && this.data === owner) {
        prompt.showToast({ message: $r('app.string.desktop_deepseek_setup_open_failed') });
      }
    } finally {
      this.accountOpening = false;
    }
  }

  private updateAccountLauncher(owner: DesktopWorkspaceData, snapshot: DesktopAccountDetailsSnapshot): void {
    if (!snapshot.identity.ready || !this.pageActive || this.data !== owner) { return; }
    // Only an authoritative snapshot from an accepted account/watch item
    // can confirm a boundary; ended()/stop() synthesis is deliberately ignored.
    if ((this.accountLauncherIdentityRevision >= 0 && this.accountLauncherSignedIn !== snapshot.identity.signedIn) ||
      (this.accountLauncherUid.length > 0 && this.accountLauncherUid !== snapshot.profileId)) {
      this.invalidateSkinCache();
      this.skinAccountEpoch++;
    }
    this.noteDraftAccountBoundary(owner, snapshot);
    if (this.accountLauncherSignedIn && !snapshot.identity.signedIn) { this.revokeLocalResumeForAccount(owner); }
    if (this.accountLauncherIdentityRevision !== snapshot.identity.revision ||
      this.accountLauncherSignedIn !== snapshot.identity.signedIn) {
      this.accountLauncherIdentityRevision = snapshot.identity.revision;
      this.invalidateAccountSignOut();
    }
    this.accountLauncherSignedIn = snapshot.identity.signedIn;
    if (this.accountLauncherProfileRevision === snapshot.profileRevision) { return; }
    this.accountLauncherProfileRevision = snapshot.profileRevision;
    this.accountLauncherName = snapshot.profileLoaded ? snapshot.profile?.name || snapshot.profile?.contact ||
      this.accessibilityLabel($r('app.string.desktop_account_settings_signed_in')) : '';
    const avatar = snapshot.profile?.avatarUrl ?? '';
    if (avatar !== this.accountLauncherAvatar || this.accountLauncherAvatarStale) {
      // 与 WebUI AccountAvatarLoader 一致：换 URL 或上次加载失败时重试，先回到图标兜底，加载成功再显示图片。
      this.accountLauncherAvatarEpoch++;
      this.accountLauncherAvatarReady = false;
      this.accountLauncherAvatarStale = false;
    }
    this.accountLauncherAvatar = avatar;
    this.accountLauncherUid = snapshot.profileId;
  }

  private invalidateAccountSignOut(): void {
    this.accountSignOutRequest++;
    this.accountSignOutChecking = false;
  }

  private async requestAccountSignOut(): Promise<void> {
    const owner = this.data;
    if (!this.pageActive || !this.ready || owner === undefined || !this.accountLauncherSignedIn ||
      this.accountSignOutChecking || this.accountOpening || this.accountDialog >= 0 || this.accountOnboarding.visible) { return; }
    const request = ++this.accountSignOutRequest;
    const identity = this.accountLauncherIdentityRevision;
    this.accountSignOutChecking = true;
    const impact = await readDesktopAccountSignOutImpact(owner.actions);
    if (request !== this.accountSignOutRequest) { return; }
    this.accountSignOutChecking = false;
    if (!this.pageActive || this.data !== owner || !this.accountLauncherSignedIn ||
      identity !== this.accountLauncherIdentityRevision) { return; }
    await this.openAccount(true, impact);
  }

  private async openAccountFeedback(): Promise<void> {
    const owner = this.data;
    if (!this.pageActive || !this.ready || owner === undefined) { return; }
    const uid = this.accountLauncherUid;
    const facts = readDeviceFacts();
    const reply = await owner.actions.accountContactDocument();
    if (!this.pageActive || this.data !== owner) { return; }
    const href = reply.ok ? desktopAccountContactUrl(reply.value, uid, facts.osFullName,
      facts.screenWidthVp * facts.density, facts.screenHeightVp * facts.density) : '';
    const opened = href ? await openExternalUrl(href) : false;
    if (!opened && this.pageActive && this.data === owner) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_account_settings_open_failed') });
    }
  }

  private closeAccount(preserveKeyHandoff: boolean = false): void {
    this.invalidateAccountSignOut();
    if (!preserveKeyHandoff) { this.accountKeyHandoff = undefined; }
    this.accountClosePending = true;
    if (this.accountDialog >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.accountDialog);
    }
  }

  // 种子会在 Host 接管列表和历史后释放，只记住本窗已绘制的本机来源，不保留会话正文。
  @State private onboardingPreviewBinding: string = '';

  private noteOnboardingPreview(): void {
    const seed = this.seedRetained;
    if (this.ready || !this.startupMainWindow || seed === undefined || !this.canKeepWorkbenchSeed(seed) ||
      !seed.scope || seed.scope !== this.startupLocalScope || !seed.origin ||
      seed.origin !== this.validatedLocalResumeOrigin() || this.accountOnboarding.visible) { return; }
    this.onboardingPreviewBinding = desktopWorkspaceLocalPublicationKey(seed.origin, seed.scope);
  }

  private retainOnboardingPreview(): boolean {
    const view = this.accountOnboarding;
    if (!view.visible || !view.loading || view.busy || view.error || !this.onboardingPreviewBinding ||
      !this.startupMainWindow || !this.pageVisible || this.startupHadExplicitDestination ||
      this.pendingDesktopLaunch !== undefined || this.pendingWorkspaceOpen !== undefined || this.nativeHandoff ||
      this.panel !== 'session' || this.settingsOpen || this.switching || this.error || this.hostError ||
      this.localResumeAccountRevoked || this.hostUrl !== this.localResumeAuthenticatedUrl ||
      this.data?.hasAuthenticatedResumeSession() !== true) { return false; }
    const origin = this.currentLocalResumeOrigin();
    return origin.length > 0 && this.onboardingPreviewBinding ===
      desktopWorkspaceLocalPublicationKey(origin, this.startupLocalScope);
  }

  private showAccountOnboarding(view: DesktopOnboardingView): void {
    if (!this.pageActive) { return; }
    /*
     * 账号引导是主窗的账号级流程：会话子窗只负责自己的会话，不渲染这层，也不让它占位
     * （`accountOnboarding.visible` 会把会话正文隐藏、并在翻转时关掉设置壳）。
     * 真机实测：子窗起来 8 秒时整窗只有这层加载态，约一分钟后才落回会话。
     */
    if (!this.startupMainWindow) { return; }
    const previous = this.accountOnboarding.visible;
    if (view.visible && !previous) {
      this.closeAccount();
      this.closeSettings();
      this.closeQuotaSurface();
      this.shortcutsOpen = false;
    }
    if (!view.visible || !view.loading || view.error || view.busy) { this.onboardingPreviewBinding = ''; }
    if (view.visible && this.securityVisit) { this.closeSecurityCenter(this.securityVisit); }
    this.accountOnboarding = view;
    if (previous && !view.visible) {
      // R40-1：更高模态（账号引导）关闭后补排空闲预热，避免 timer 被资格拒绝后漏排。
      this.prewarmTimingLog('prewarm.opportunity', 'reason=onboarding-closed');
      this.scheduleSettingsOverlayPrewarm();
    }
    if (!view.visible) {
      this.clearOnboardingBrowser();
      this.showQuotaSurface();
    }
    if (previous !== view.visible) { this.syncReading(); }
  }

  private resetAccountOnboarding(): void {
    this.accountOnboarding = emptyDesktopOnboardingView();
    this.clearOnboardingBrowser();
  }

  private clearOnboardingBrowser(): void {
    clearTimeout(this.onboardingBrowserTimer);
    this.onboardingBrowserTimer = -1;
    this.onboardingBrowser = undefined;
    this.onboardingBrowserLeft = false;
  }

  private async openOnboardingTopUp(href: string): Promise<void> {
    const owner = this.data;
    if (!href || owner === undefined || this.onboardingBrowser !== undefined || !this.accountOnboarding.visible) { return; }
    this.onboardingBrowser = owner;
    this.onboardingBrowserLeft = false;
    const opened = await openExternalUrl(href);
    if (this.onboardingBrowser !== owner) { return; }
    if (!opened) {
      this.clearOnboardingBrowser();
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_account_settings_open_failed') });
    } else if (!this.onboardingBrowserLeft) {
      this.onboardingBrowserTimer = setTimeout((): void => {
        if (this.onboardingBrowser === owner && !this.onboardingBrowserLeft) {
          this.clearOnboardingBrowser();
          owner.onboarding.refreshBalance();
        }
      }, 1500);
    }
  }

  private noteOnboardingBrowserFocus(focused: boolean): void {
    if (this.onboardingBrowser === undefined) { return; }
    if (!focused) { this.onboardingBrowserLeft = true; }
    else if (this.onboardingBrowserLeft) {
      const owner = this.onboardingBrowser;
      this.clearOnboardingBrowser();
      if (owner === this.data) { owner.onboarding.refreshBalance(); }
    }
  }

  private showAccountSessionToast(owner: DesktopWorkspaceData, notice: DesktopAccountSessionNotice): void {
    if (!this.pageActive || owner !== this.data) { return; }
    if (notice === DesktopAccountSessionNotice.SESSION_EXPIRED) {
      this.revokeLocalResumeForAccount(owner);
      if (this.accountSessionToastTimers.has(notice)) { return; }
    }
    const previous = this.accountSessionToastTimers.get(notice);
    if (previous !== undefined) {
      clearTimeout(previous.fade);
      clearTimeout(previous.dismiss);
    }
    const token = ++this.accountSessionToastToken;
    const toast: DesktopAccountSessionToast = { notice: notice, token: token, fading: false };
    this.accountSessionToasts = this.accountSessionToasts.filter((item: DesktopAccountSessionToast): boolean =>
      item.notice !== notice).concat(toast);
    const fade = setTimeout((): void => {
      if (this.data !== owner) { return; }
      this.accountSessionToasts = this.accountSessionToasts.map((item: DesktopAccountSessionToast): DesktopAccountSessionToast =>
        item.token === token ? { notice: item.notice, token: item.token, fading: true } : item);
    }, DESKTOP_QUOTA_TOAST_HOLD_MS);
    const dismiss = setTimeout((): void => {
      if (this.data !== owner || !this.accountSessionToasts.some((item: DesktopAccountSessionToast): boolean =>
        item.token === token)) { return; }
      this.accountSessionToastTimers.delete(notice);
      this.accountSessionToasts = this.accountSessionToasts.filter((item: DesktopAccountSessionToast): boolean =>
        item.token !== token);
    }, DESKTOP_QUOTA_TOAST_HOLD_MS + DESKTOP_QUOTA_TOAST_FADE_MS);
    this.accountSessionToastTimers.set(notice, { fade: fade, dismiss: dismiss });
  }

  private resetAccountSessionToasts(): void {
    this.accountSessionToastTimers.forEach((timers: DesktopAccountSessionToastTimers): void => {
      clearTimeout(timers.fade);
      clearTimeout(timers.dismiss);
    });
    this.accountSessionToastTimers.clear();
    this.accountSessionToasts = [];
  }

  private accountSessionToastFading(token: number): boolean {
    return this.accountSessionToasts.find((item: DesktopAccountSessionToast): boolean => item.token === token)
      ?.fading ?? false;
  }

  private resetQuota(): void {
    this.quotaNotice = undefined;
    this.stopQuotaAccount?.();
    this.stopQuotaAccount = undefined;
    this.quotaAccount = emptyDesktopAccountSettingsIdentity();
    this.releaseQuotaBrowser();
    this.closeQuotaSurface();
  }

  private presentQuota(notice?: DesktopQuotaNotice): void {
    this.closeQuotaSurface();
    this.quotaNotice = notice;
    if (notice === undefined) {
      this.releaseQuotaBrowser();
      return;
    }
    const data = this.data;
    if (notice.code === 'ACCOUNT_QUOTA' && data !== undefined && this.stopQuotaAccount === undefined) {
      this.stopQuotaAccount = data.accountNotices.observeAccount((identity: DesktopAccountSettingsIdentity): void => {
        if (this.data !== data) { return; }
        const signedOut = this.quotaAccount.signedIn && !identity.signedIn;
        this.quotaAccount = identity;
        if (signedOut && this.quotaNotice?.code === 'ACCOUNT_QUOTA') {
          data.dismissQuota(this.quotaNotice.token);
        } else {
          this.showQuotaSurface();
        }
      });
      data.accountNotices.connect();
    }
    this.showQuotaSurface();
  }

  private showQuotaSurface(): void {
    const notice = this.quotaNotice;
    if (notice === undefined || !this.pageActive || !this.pageVisible || !this.accountNoticesWindowShown ||
        this.accountOnboarding.visible ||
        this.quotaBrowserVisit !== undefined || this.quotaDialogToken >= 0 || this.quotaToastToken >= 0) { return; }
    if (notice.code === 'ACCOUNT_QUOTA') {
      if (!this.quotaAccount.ready) { return; }
      if (this.quotaAccount.signedIn && desktopAccountPlatformLink(this.quotaAccount.topUpUrl)) {
        this.openQuotaDialog(notice.token);
        return;
      }
    }
    this.showQuotaToast(notice.token);
  }

  private showQuotaToast(token: number): void {
    this.quotaToastToken = token;
    this.quotaToastFading = false;
    this.quotaFadeTimer = setTimeout((): void => {
      if (this.quotaToastToken === token) { this.quotaToastFading = true; }
    }, DESKTOP_QUOTA_TOAST_HOLD_MS);
    this.quotaToastTimer = setTimeout((): void => { this.data?.dismissQuota(token); },
      DESKTOP_QUOTA_TOAST_HOLD_MS + DESKTOP_QUOTA_TOAST_FADE_MS);
  }

  private closeQuotaSurface(): void {
    clearTimeout(this.quotaFadeTimer);
    clearTimeout(this.quotaToastTimer);
    this.quotaToastToken = -1;
    this.quotaToastFading = false;
    const id = this.quotaDialogId;
    const wasModal = this.quotaDialogToken >= 0;
    this.quotaDialogId = -1;
    this.quotaDialogToken = -1;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
    if (wasModal) { this.syncReading(); }
  }

  @Builder
  private QuotaDialog(owner: DesktopWorkspaceData, token: number) {
    WithTheme({ colorMode: this.workspaceColorMode() }) {
      DesktopAccountQuotaDialog({ onDismiss: (): void => { if (this.data === owner) { owner.dismissQuota(token); } },
        onTopUp: (): void => { if (this.data === owner) { this.openQuotaTopUp(token); } } })
    }
  }

  private async openQuotaDialog(token: number): Promise<void> {
    const owner = this.data;
    if (owner === undefined) { return; }
    this.quotaDialogToken = token;
    this.syncReading();
    const prompt = this.getUIContext().getPromptAction();
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.QuotaDialog(owner, token); }, alignment: DialogAlignment.Center,
        width: Math.max(220, Math.min(380, this.workbenchWidth - 48)), cornerRadius: DESKTOP_RADIUS_PANEL,
        autoCancel: true, isModal: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (this.data === owner && this.quotaDialogToken === token) {
            this.quotaDialogId = -1;
            owner.dismissQuota(token);
          }
        }
      });
      if (this.pageActive && this.data === owner && this.quotaDialogToken === token) { this.quotaDialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.data === owner && this.quotaDialogToken === token) {
        this.quotaDialogToken = -1;
        this.syncReading();
        this.showQuotaToast(token);
      }
    }
  }

  private async openQuotaTopUp(token: number): Promise<void> {
    const data = this.data;
    const href = desktopAccountPlatformLink(this.quotaAccount.topUpUrl);
    if (data === undefined || this.quotaNotice?.token !== token || this.quotaBrowserVisit !== undefined || !href) { return; }
    const visit: DesktopQuotaBrowserVisit = {
      notice: token, release: data.holdQuota(token), departed: false, returned: false, launched: false
    };
    this.quotaBrowserVisit = visit;
    this.closeQuotaSurface();
    const opened = await openExternalUrl(href);
    if (this.quotaBrowserVisit !== visit || this.data !== data) { return; }
    if (!opened) {
      this.releaseQuotaBrowser();
      this.showQuotaSurface();
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_account_settings_open_failed') });
      return;
    }
    visit.launched = true;
    if (visit.returned) { data.dismissQuota(token); }
    else if (!visit.departed) {
      // Some system handlers open the link without taking focus from the workbench.
      this.quotaBrowserTimer = setTimeout((): void => {
        if (this.quotaBrowserVisit === visit && !visit.departed) { data.dismissQuota(token); }
      }, 1500);
    }
  }

  private noteQuotaBrowserFocus(focused: boolean): void {
    const visit = this.quotaBrowserVisit;
    if (visit === undefined) { return; }
    if (!focused) { visit.departed = true; }
    else if (visit.departed) {
      visit.returned = true;
      if (visit.launched) { this.data?.dismissQuota(visit.notice); }
    }
  }

  private releaseQuotaBrowser(): void {
    clearTimeout(this.quotaBrowserTimer);
    const visit = this.quotaBrowserVisit;
    this.quotaBrowserVisit = undefined;
    visit?.release();
  }

  private sidebarActions(footer: boolean): Array<MenuElement> {
    if (footer) {
      const signedIn = this.accountLauncherSignedIn;
      return [
        { value: $r('app.string.desktop_workspace_settings'), icon: $r('app.media.dsh_account_menu_settings'),
          action: (): void => { this.openSettings(); } },
        { value: $r('app.string.desktop_account_feedback'), icon: $r('app.media.dsh_account_menu_feedback'),
          enabled: this.ready, action: (): void => { this.openAccountFeedback(); } },
        { value: signedIn ? $r('app.string.desktop_account_sign_out') : $r('app.string.desktop_account_sign_in'),
          icon: signedIn ? $r('app.media.dsh_account_menu_sign_out') : $r('app.media.dsh_account_menu_sign_in'),
          enabled: this.ready && (!signedIn || !this.accountSignOutChecking), action: (): void => {
            if (signedIn) { this.requestAccountSignOut(); }
            else { this.openAccount(false); }
          } },
        /* 2026-12-07：版本信息 / 开源组件声明 / WebUI 兼容模式**迁进设置**（「关于 / 开源声明 / 兼容模式」
           三个原生分区）。账号菜单只留账号与设置本身——同一入口不再有第二处，
           也避免"关于"继续以浮层盖在工作台上（AboutPanel 现在以 embedded 形态挂在设置里）。 */
      ];
    }
    return [
      { value: $r('app.string.desktop_workspace_settings'), action: (): void => { this.openSettings(); } },
      { value: this.menuLabels().archivedSessionsFilter, action: (): void => { this.setArchiveFilter(DesktopArchiveFilter.ONLY); } },
      ...desktopPluginEntryItems(this.ready ? (): void => { this.openPlugins(); } : undefined,
        (): void => { this.createPluginDraft($r('app.string.desktop_plugin_prompt_sidebar')); })
    ];
  }

  private sidebarSectionKey(section: DesktopSidebarSection): string {
    return section.group.id.length + ':' + section.group.id + ':' + section.depth + ':' + (section.header ? 'h' : 's');
  }

  private visibleWorkspace(id: string): DesktopWorkspaceGroup | undefined {
    const groups = this.visibleGroups;
    if (this.visibleWorkspaceSource !== groups) {
      const lookup = new Map<string, DesktopWorkspaceGroup>();
      for (const group of groups) {
        if (!lookup.has(group.id)) { lookup.set(group.id, group); }
      }
      this.visibleWorkspaceLookup = lookup;
      this.visibleWorkspaceSource = groups;
    }
    return this.visibleWorkspaceLookup.get(id);
  }

  // A retained ListItem reads from the current owner, including after the seed
  // list hands off to the live list. The stable key never freezes either object.
  private sidebarSectionGroup(section: DesktopSidebarSection): DesktopWorkspaceGroup {
    if (this.ready) {
      return this.visibleWorkspace(section.group.id) ?? section.group;
    }
    const seed = this.workbenchSeedModel();
    return seed === undefined ? section.group :
      this.seedSidebarGroups(seed).find((group: DesktopWorkspaceGroup): boolean => group.id === section.group.id) ??
      section.group;
  }

  private sidebarSectionSessions(section: DesktopSidebarSection): SessionListItem[] {
    const group = this.sidebarSectionGroup(section);
    return this.ready ? this.visibleSidebarSessions(group) : group.sessions;
  }

  private sidebarLiveSession(original: SessionListItem): SessionListItem {
    if (!this.ready) { return original; }
    const sessions = this.sessionSummaries;
    if (this.sidebarSessionLookupSource !== sessions) {
      const lookup = new Map<string, SessionListItem>();
      for (const session of sessions) { lookup.set(session.id, session); }
      this.sidebarSessionLookup = lookup;
      this.sidebarSessionLookupSource = sessions;
    }
    return this.sidebarSessionLookup.get(original.id) ?? original;
  }

  private sidebarLiveWorkspace(original: DesktopWorkspaceGroup): DesktopWorkspaceGroup {
    return this.ready ? (this.visibleWorkspace(original.id) ?? original) : original;
  }

  private markSidebarVisible(ready: boolean): void {
    if (ready) { this.sidebarSeenVisible = true; }
    if (ready && !this.measured && (this.ready || this.workbenchSeedModel() !== undefined)) {
      this.measured = true;
      hilog.warn(DOMAIN, TAG, 'DSHM-TRACE ArkUI 工作区和会话列表可见');
      // S3F：原生工作台首帧已上屏（晚于 EntryAbility 的 loadContent 回调 S3），
      // 写入启动标记 JSONL，供真机首帧延迟采集（startupMarks 内部按 id 幂等）。
      startupMarks.mark('S3F', StartupPhase.FIRST_FRAME, 'first_painted_frame', 'workspace-visible');
    }
  }

  /** 会话面板上报的当前滚动锚点：首个可见条目序号与条目总数。 */
  private transcriptAnchorFirst: number = -1;
  private transcriptAnchorCount: number = 0;
  /** 从 WebUI 带回的滚动比例；喂给会话面板后由它消费并回调清成 -1。 */
  @State private webScrollRestoreRatio: number = -1;

  /**
   * cordis 插件卡上的「打开」入口。
   *
   * **客户端半包待激活**（无 `requestId`）：这个插件的自定义客户端页就是它 `dyn/<pluginId>`
   * 半包注册的原版面板，主区那份 `main-panel` 能按 pluginId 定向承载，不必整窗跌回 WebUI。
   * **需要人工审批**（带 `requestId`）：审批语义只在原版页面里完整，仍走 WebUI。
   */
  private openCordisPage(session: string, location: DesktopCordisWebLocation): void {
    if (location.requestId.length === 0 && location.pluginId.length > 0) {
      this.sidebarPanelTarget = '';
      this.cordisPanelPlugin = location.pluginId;
      this.panel = 'plugin-panels';
      return;
    }
    this.openWeb(false, 'cordis', session, undefined, undefined, location);
  }

  private async openWeb(leaveExperiment: boolean, action: string = '', session: string = this.sessionId,
    plugin?: DesktopPluginLocation, child?: DesktopSubagentEntry, cordis?: DesktopCordisWebLocation,
    settings?: string, schedule?: DesktopScheduleLocation): Promise<void> {
    if (!this.pageActive || this.switching || this.webSwitchConfirming) { return; }
    const ui = this.getUIContext();
    const owner = this.data;
    const host = this.hostUrl;
    const selection = this.nativeSelectionVersion;
    const visibleSession = this.workbenchSessionId();
    const visibleDraft = this.workbenchDraft(visibleSession);
    const waitingSend = this.draftSend.phase() === DesktopDraftSendPhase.Waiting;
    // 文字草稿会随交接一起带进 WebUI；只有引用、附件、待发送这类无法跨端还原的内容才需要确认。
    const carriesDraft = !leaveExperiment && session.length > 0 && session === visibleSession &&
      visibleDraft.text.length > 0 && visibleDraft.text.length <= 200000;
    // 界面位置按「首个可见条目的相对位置」折算成 0–1 的比例：两端列表的消息粒度不同
    // （原生按 transcript 块、WebUI 按 DOM 行），只能按比例对齐到相近的一段。
    const carriesAnchor = !leaveExperiment && session.length > 0 && session === visibleSession &&
      this.transcriptAnchorCount > 1 && this.transcriptAnchorFirst >= 0;
    if (visibleDraft.references.length > 0 ||
      this.draftSendAttachments(visibleSession).length > 0 || waitingSend ||
      (visibleDraft.text.length > 0 && !carriesDraft)) {
      this.webSwitchConfirming = true;
      try {
        let message = this.accessibilityLabel($r('app.string.desktop_web_switch_draft_message'));
        if (waitingSend) {
          message += '\n' + this.accessibilityLabel($r('app.string.desktop_web_switch_draft_pending'));
        }
        const result = await ui.getPromptAction().showDialog({
          title: $r('app.string.desktop_web_switch_draft_title'),
          message: message,
          buttons: [
            { text: $r('app.string.desktop_web_switch_draft_cancel'), color: $r('sys.color.font_primary'), primary: true },
            { text: $r('app.string.desktop_web_switch_draft_proceed'), color: $r('app.color.desktop_state_business_primary') }
          ]
        });
        if (result.index !== 1) { return; }
      } catch (_) {
        return;
      } finally {
        this.webSwitchConfirming = false;
      }
      if (!this.pageActive || !this.pageVisible || this.data !== owner || this.hostUrl !== host ||
        this.nativeSelectionVersion !== selection || this.workbenchSessionId() !== visibleSession) { return; }
    }
    const sessionId = leaveExperiment ? '' : session;
    const workspaceId = !sessionId ? '' : session === this.sessionId ? this.workspaceId :
      this.groups.find((group: DesktopWorkspaceGroup): boolean =>
        group.sessions.some((row: SessionListItem): boolean => row.id === session))?.id ?? '';
    const context = ui.getHostContext();
    const shell = new DesktopTerminalShellPreference(context, this.browserOrigin());
    const terminalShell = desktopTerminalShellHint(shell.read());
    const target: DesktopWebDestination = {
      host: host, sessionId: sessionId, workspaceId: workspaceId, action: action,
      bundle: plugin?.kind === 'package' ? plugin.name : '', plugin: plugin, cordis: cordis, settings: settings,
      schedule: schedule, terminalShell: terminalShell
    };
    if (carriesDraft) { target.draft = visibleDraft.text; }
    if (carriesAnchor) {
      target.scrollRatio = Math.min(1, Math.max(0, this.transcriptAnchorFirst / (this.transcriptAnchorCount - 1)));
    }
    const subagent = child ?? this.subagentAddresses.get(sessionId) ??
      (sessionId === this.sessionId ? this.selectedSubagent : undefined);
    if (subagent !== undefined && subagent.id === sessionId && subagent.mode !== 'external') {
      target.subagent = { parentSessionId: subagent.parentId, childSessionId: subagent.id, mode: subagent.mode };
    }
    this.clearDirectWorkspaceBodyHandoff();
    this.switching = true;
    let restoreNativeDefault = false;
    try {
      if (leaveExperiment) {
        if (context === undefined) {
          throw new Error('工作台设置不可用');
        }
        restoreNativeDefault = desktopWorkspaceEnabled(context);
        await setDesktopWorkspaceEnabled(context, false);
        if (!this.pageActive || this.data !== owner || this.hostUrl !== host ||
          this.nativeSelectionVersion !== selection) { throw new Error('工作台已变更'); }
      }
      this.webHandoff = leaveExperiment && terminalShell === undefined ? '' : JSON.stringify(target);
      hilog.warn(DOMAIN, TAG, 'DSHM-TRACE 从 ArkUI 打开 WebUI');
      await ui.getRouter().replaceUrl({ url: WEB_WORKSPACE_PAGE });
    } catch (_) {
      if (restoreNativeDefault && context !== undefined) {
        await setDesktopWorkspaceEnabled(context, true).catch((): void => {});
      }
      this.webHandoff = '';
      this.switching = false;
      // R40-1：切页失败回到工作台后补排空闲预热（switching 门禁已解除）。
      this.prewarmTimingLog('prewarm.opportunity', 'reason=switch-cancelled');
      this.scheduleSettingsOverlayPrewarm();
      ui.getPromptAction().showToast({ message: $r('app.string.desktop_experiment_switch_failed') });
    }
  }

  private accessibilityLabel(label: ResourceStr): string {
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  @Builder
  private IconButton(icon: Resource, label: ResourceStr, action: () => void) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(icon).width(16).height(16).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary'))
    }
    // WebUI HeaderLeadingControls.module.css:27-31 `.iconButton:hover{background:var(--dsw-alias-interactive-bg-hover)}`。
    .width(28).height(28).borderRadius(8).backgroundColor(this.chromeHoverFill('iconButton'))
    // WebUI 的 hover 只有 8% 白；ArkUI Button 默认再叠一层 20% 白，必须关掉内建 hover 效果。
    .hoverEffect(HoverEffect.None)
    .focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.accessibilityLabel(label))
    .id(EXTERNAL_DIRECTORY_TRIGGER_ID).onClick(action)
    .onHover((hovered: boolean): void => { this.chromeHover('iconButton', hovered); })
  }

  @Builder
  private SidebarShortcut(icon: Resource, label: ResourceStr, action: () => void, hoverKey: string) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // 收起态轨道与插件 / 更多 / 日程共用 18vp 图标；展开态沿用 SidebarIconLabel 的 WebUI 文本节奏。
      this.SidebarIconLabel(icon, label)
    }
    // 设置入口在 WebUI 是 42 高的行（SettingsRoot.module.css:30-52），其余快捷行仍 32。
    .height(this.sidebarCollapsed ? 36 : 32)
    .borderRadius(12)
    // WebUI SidebarRoot.module.css:749-767 `.panelRow`：border-inline 3px 透明 + background-clip:padding-box。
    // ArkUI 没有 background-clip，用 margin 3 让底色真正内缩 3vp，并用 padding 9 把文字左缘保持在 8+3+9=20。
    .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
    .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
    .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 9 })
    .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start)
    .backgroundColor(this.chromeHoverFill(hoverKey))
    .hoverEffect(HoverEffect.None)
    .focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.accessibilityLabel(label)).enabled(!this.switching).onClick(action)
    .onHover((hovered: boolean): void => { this.chromeHover(hoverKey, hovered); })
  }

  @Builder
  private SidebarIconLabel(icon: Resource, label: ResourceStr) {
    Row({ space: 6 }) {
      Image(icon).width(this.sidebarCollapsed ? 18 : 16).height(this.sidebarCollapsed ? 18 : 16)
        .supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')
      if (!this.sidebarCollapsed) {
        Text(label).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontFamily(this.typography.textFamily)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
  }

  /**
   * 原生壳悬停提示气泡：对齐上游 Tooltip.module.css——label 主字色 + 快捷键副字色、
   * 间距 8、内距 3/7；气泡不接收命中、不进读屏树。
   */
  @Builder
  private ChromeTip() {
    Row({ space: 8 }) {
      Text(this.chromeTipLabel).fontSize(Fs.CAPTION).lineHeight(20)
        .fontColor($r('sys.color.font_primary')).maxLines(1)
      if (this.chromeTipShortcut.length > 0) {
        Text(this.chromeTipShortcut).fontSize(Fs.CAPTION).lineHeight(20)
          .fontColor($r('sys.color.font_secondary')).maxLines(1)
      }
    }.padding({ left: 7, right: 7, top: 3, bottom: 3 })
    .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private SidebarNewSession() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // WebUI SidebarRoot.module.css:544 `.newSessionContent{gap:6px}` → 图标与文字间距 6vp。
      Row({ space: 6 }) {
        Image(this.sidebarCollapsed ? $r('app.media.dsh_sidebar_launcher_chat_regular') :
          $r('app.media.dsh_sidebar_launcher_chat_medium'))
          .key('desktopSidebarNewSessionGlyph').width(this.sidebarCollapsed ? 18 : 14)
          .height(this.sidebarCollapsed ? 18 : 14).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')
        if (!this.sidebarCollapsed) {
          // WebUI `.newSessionLabel{white-space:nowrap;max-width:200px;overflow:hidden}`：
          // 单行 + 200 上限，窄侧栏 / 拖动中最坏也只是省略，不会折行。
          Text($r('app.string.desktop_sidebar_new_session_label')).fontSize(14).lineHeight(22)
            .fontWeight(FontWeight.Medium).fontFamily(this.typography.textFamily).fontColor($r('app.color.desktop_surface_label_primary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: 200 })
        }
      }
    }.key('desktopSidebarNewSession')
      // WebUI `.newSessionRow{margin:0 4px 6px}`：展开态横向内缩 4vp；收起态是 36×36 轨道按钮。
      .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 8vp)')
      .height(this.sidebarCollapsed ? 36 : 38)
      .margin({ left: this.sidebarCollapsed ? 0 : 4, right: this.sidebarCollapsed ? 0 : 4 })
      // WebUI `.collapsed .newSession{padding:0}`：收起态必须把 12vp 内边距撤掉，
      // 否则 18vp 图标在 36vp 控制盒里被内边距顶偏，和插件 / 设置 / 更多不在一条中心线上。
      .padding(this.sidebarCollapsed ? 0 : { left: 12, right: 12, top: 8, bottom: 8 })
      // WebUI `.newSession{justify-content:center;align-items:center}` + `.newSessionContent{justify-content:center}`：
      // 展开态图标与文字作为一组整体居中，不是左对齐。
      .align(Alignment.Center)
      .border({ width: this.sidebarCollapsed ? 0 : 0.5, radius: 12,
        color: $r('app.color.desktop_sidebar_new_session_border') })
      .backgroundColor(this.newSessionFill())
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => {
        this.chromeHover('newSession', hovered);
        // 上游 SidebarRoot newSession 提示在展开态（wide）禁用、不可用时不挂；收起态轨道按钮才出泡。
        if (this.sidebarCollapsed && this.canStartNewSession()) {
          this.armChromeTip('newSession', $r('app.string.action_new_session'), hovered, DesktopShortcut.NEW_SESSION);
        } else {
          this.releaseChromeTip('newSession');
        }
      })
      .accessibilityText($r('app.string.action_new_session')).enabled(this.canStartNewSession()).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .accessibilityStateDescription(this.newSessionEntryState())
      .onClick((): void => { this.newSession(); })
      .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'newSession', {
        builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
        focusable: false, mask: false, autoCancel: false,
        systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
        onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('newSession'); } }
      })
  }

  private unpinScheduleLauncher(): void {
    try { this.getUIContext().getFocusController().requestFocus('desktopSidebarPanelMenu'); } catch (_) {}
    this.scheduleLauncherPinned = false;
    this.scheduleLauncherHover = false;
    this.scheduleLauncherFocus = false;
    this.schedulePinFocus = false;
    if (this.hoveredChromeButton === 'navSchedulePin') { this.hoveredChromeButton = ''; }
  }

  @Builder
  private SidebarScheduleLauncher() {
    Stack({ alignContent: Alignment.End }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        this.SidebarIconLabel($r('app.media.dsh_clock_outline'), $r('app.string.desktop_experiment_schedule'))
      }.key('desktopSidebarScheduleLauncher').height(this.sidebarCollapsed ? 36 : 32)
        .borderRadius(12)
        // WebUI SidebarRoot.module.css `.panelEntryWide .panelRow`：3vp paint inset + padding 9，右侧留 38 给钉住钮。
        .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
        .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
        .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 38 })
        .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start)
        .backgroundColor(this.panel === 'schedule' || this.scheduleLauncherHover || this.scheduleLauncherFocus ||
          this.schedulePinFocus || this.hoveredChromeButton === 'navSchedule' ||
          this.hoveredChromeButton === 'navSchedulePin' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .hoverEffect(HoverEffect.None)
        .accessibilityText($r('app.string.desktop_experiment_schedule')).accessibilitySelected(this.panel === 'schedule')
        .focusOnTouch(false).focusBox(desktopFocusBox()).onFocus((): void => { this.scheduleLauncherFocus = true; })
        .onBlur((): void => { this.scheduleLauncherFocus = false; })
        .onHover((hovered: boolean): void => {
          this.chromeHover('navSchedule', hovered);
          // 上游 PanelRow 提示在展开态（wide）禁用；收起态轨道按钮才出泡。
          if (this.sidebarCollapsed) {
            this.armChromeTip('navSchedule', $r('app.string.desktop_experiment_schedule'), hovered);
          } else {
            this.releaseChromeTip('navSchedule');
          }
        })
        .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'navSchedule', {
          builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
          focusable: false, mask: false, autoCancel: false,
          systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
          onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('navSchedule'); } }
        })
        .onClick((): void => { this.panel = 'schedule'; })
      if (!this.sidebarCollapsed) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_pin_fill')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter(this.hoveredChromeButton === 'navSchedulePin' ? $r('app.color.desktop_surface_label_primary') :
              $r('app.color.desktop_surface_label_caption'))
        }.key('desktopSidebarScheduleUnpin').width(28).height(28).padding(0).borderRadius(8)
          .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)
          .opacity(!this.scheduleMouseInput || this.scheduleLauncherHover || this.scheduleLauncherFocus ||
            this.schedulePinFocus || this.hoveredChromeButton === 'navSchedule' ||
            this.hoveredChromeButton === 'navSchedulePin' ? 1 : 0)
          .accessibilityText($r('app.string.desktop_sidebar_schedule_unpin',
            this.accessibilityLabel($r('app.string.desktop_experiment_schedule'))))
          .focusOnTouch(false).focusBox(desktopFocusBox()).onFocus((): void => { this.schedulePinFocus = true; })
          .onBlur((): void => { this.schedulePinFocus = false; })
          .onHover((hovered: boolean): void => { this.chromeHover('navSchedulePin', hovered); })
          .onClick((): void => { this.unpinScheduleLauncher(); })
      }
    }.width('100%')
      .onHover((hovered: boolean): void => {
        if (hovered) { this.scheduleMouseInput = true; }
        this.hoverTransition((): void => { this.scheduleLauncherHover = hovered; });
      })
      .onTouch((event: TouchEvent): void => {
        if (event.type === TouchType.Down && event.source === SourceType.TouchScreen) { this.scheduleMouseInput = false; }
      }).hoverEffect(HoverEffect.None)
  }

  private sidebarMoreOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomLeft);
    options.onDisappear = (): void => { this.sidebarPanelMenuOpen = false; };
    return options;
  }

  @Builder
  private ScheduleMoreRow() {
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          Image($r('app.media.dsh_clock_outline')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
          Text($r('app.string.desktop_experiment_schedule')).fontSize(14).fontColor($r('sys.color.font_primary'))
          if (this.panel === 'schedule') {
            Image($r('app.media.dsh_dock_check')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
          }
        }
      }.key('desktopSidebarMoreSchedule').height(32).layoutWeight(1)
        .padding({ left: 8, right: 8 }).align(Alignment.Start)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_experiment_schedule'))
        .onClick((): void => { this.sidebarPanelMenuOpen = false; this.panel = 'schedule'; }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_session_pin_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.key('desktopSidebarMoreSchedulePin').width(28).height(28).padding(0).borderRadius(8)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_sidebar_schedule_pin',
          this.accessibilityLabel($r('app.string.desktop_experiment_schedule'))))
        .onClick((): void => { this.sidebarPanelMenuOpen = false; this.scheduleLauncherPinned = true; }).hoverEffect(HoverEffect.Auto)
    }.width('100%').constraintSize({ minWidth: 180 }).padding({ right: 4 })
  }

  @Builder
  private SidebarPanelMenuBody() {
    Menu() {
      if (!this.scheduleLauncherPinned) { MenuItem(this.ScheduleMoreRow) }
      // Registered panels launch directly in the rail. The catalog remains available with Settings.
      MenuItem({ content: $r('app.string.desktop_experiment_plugin_panels'), startIcon: $r('app.media.dsh_sidebar_panel_outline') })
        .key('desktopSidebarPluginPanelsLauncher').selectIcon(true).selected(this.sidebarPanelActive(''))
        .enabled(!this.switching).accessibilityText($r('app.string.desktop_experiment_plugin_panels'))
        .onChange((): void => {
          this.sidebarPanelMenuOpen = false;
          if (!this.switching) { this.openPanelDirectory(); }
        })
      MenuItemGroup() {
        ForEach(this.sidebarActions(false), (item: MenuElement): void => {
          MenuItem({ content: item.value, startIcon: item.icon }).enabled(item.enabled !== false)
            .onChange((): void => { this.sidebarPanelMenuOpen = false; item.action(); })
        }, (item: MenuElement): string => this.accessibilityLabel(item.value))
      }
      if (this.data !== undefined && this.pluginShellLaunchable()) {
        MenuItem({ content: $r('app.string.desktop_native_plugin_sidebar_more') })
          .onChange((): void => { this.openOriginalSidebarMore(); })
      }
    }.width(Math.min(288, Math.max(1, this.workbenchWidth - 24)))
  }

  @Builder
  private SidebarPanelMenu() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.SidebarIconLabel($r('app.media.dsh_sidebar_launcher_more'), $r('app.string.desktop_experiment_more'))
    }.key('desktopSidebarPanelMenu').height(this.sidebarCollapsed ? 36 : 32)
      .borderRadius(12)
      // WebUI SidebarRoot.module.css:749-767 `.panelRow` 的 3vp 绘制内缩 + padding 9；
      // 展开态（aria-expanded）与 hover 用同一个 interactive-bg-hover 底色（:769-773、:786-788）。
      .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
      .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
      .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 9 })
      .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start).focusOnTouch(false).focusBox(desktopFocusBox())
      .backgroundColor(this.sidebarPanelMenuOpen || this.sidebarPanelActive('') ? $r('app.color.desktop_surface_hover') : this.chromeHoverFill('navMore'))
      .hoverEffect(HoverEffect.None)
      .accessibilityText($r('app.string.desktop_experiment_more')).accessibilitySelected(this.sidebarPanelMenuOpen || this.sidebarPanelActive(''))
      .onHover((hovered: boolean): void => {
        this.chromeHover('navMore', hovered);
        // 上游 PanelMoreMenu 提示在展开态（wide）禁用；菜单打开时不挂泡。
        if (this.sidebarCollapsed && !this.sidebarPanelMenuOpen) {
          this.armChromeTip('navMore', $r('app.string.desktop_experiment_more'), hovered);
        } else {
          this.releaseChromeTip('navMore');
        }
      })
      .onClick((): void => { this.sidebarPanelMenuOpen = !this.sidebarPanelMenuOpen; })
      .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'navMore' && !this.sidebarPanelMenuOpen, {
        builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
        focusable: false, mask: false, autoCancel: false,
        systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
        onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('navMore'); } }
      })
      .bindMenu(this.sidebarPanelMenuOpen, this.SidebarPanelMenuBody, this.sidebarMoreOptions())
  }

  @Builder
  private SidebarAccountMenu() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        if (this.accountLauncherSignedIn) {
          this.AccountLauncherAvatar()
        } else {
          Image($r('app.media.dsh_account_menu_dots')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }
        if (!this.sidebarCollapsed) {
          Text(this.accountLauncherSignedIn ? this.accountLauncherName : $r('app.string.desktop_experiment_more'))
            .fontSize(14).fontColor($r('sys.color.font_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }
    }
    .height(this.sidebarCollapsed ? 36 : this.accountLauncherSignedIn ? 44 : 32)
    .borderRadius(12).backgroundColor(this.chromeHoverFill('navAccount'))
    // WebUI SidebarRoot.module.css:749-767 `.panelRow` 的 3vp 绘制内缩 + padding 9。
    .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
    .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
    .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 9 })
    .hoverEffect(HoverEffect.None)
    .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start)
    .focusOnTouch(false).focusBox(desktopFocusBox())
    .onHover((hovered: boolean): void => { this.chromeHover('navAccount', hovered); })
    .key('desktopSidebarFooterMenu')
    .accessibilityText($r('app.string.desktop_experiment_footer_menu'))
    .bindMenu(this.sidebarActions(true), desktopMenuOptions(Placement.TopLeft))
  }

  @Builder
  private AccountLauncherAvatar() {
    // 状态必须在 Builder 体内读取：@Builder 的按值入参不会随状态变化刷新，
    // 之前 `AccountLauncherAvatar(this.accountLauncherAvatar)` 在资料就绪前渲染了一次，
    // 之后 URL 变化时 `if (href.length > 0)` 分支不再重算，于是永远停在人形图标。
    Stack() {
      // WebUI AccountAvatar.tsx：只有图片 ready 才显示，否则用 person 图标兜底。
      Image($r('app.media.dsh_settings_account')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
      if (this.accountLauncherAvatar.length > 0 && !this.accountLauncherAvatarStale) {
        Image(this.accountLauncherAvatar).key('desktopSidebarAccountAvatar-' + this.accountLauncherAvatarEpoch.toString())
          .width(24).height(24).objectFit(ImageFit.Cover).draggable(false).accessibilityLevel('no')
          .opacity(this.accountLauncherAvatarReady ? 1 : 0)
          .onComplete((): void => { this.accountLauncherAvatarReady = true; })
          .onError((): void => {
            this.accountLauncherAvatarReady = false;
            this.accountLauncherAvatarStale = true;
          })
      }
    }.width(24).height(24).borderRadius(12).clip(true).backgroundColor($r('app.color.workspace_selection'))
  }

  @Builder
  private MenuDots(tone: ResourceColor) {
    Row({ space: 2.5 }) {
      Circle().width(2.5).height(2.5).fill(tone)
      Circle().width(2.5).height(2.5).fill(tone)
      Circle().width(2.5).height(2.5).fill(tone)
    }
    .width(16).justifyContent(FlexAlign.Center)
  }

  private shellLeadingWidth(): number {
    // 平板使用独立插件位，仅留两侧边距。桌面标题菜单和窗口按键的保留区不变。
    const available: number = this.workbenchWidth - (this.tabletWorkbench ? 24 : 184);
    return Math.max(0, Math.min(320, available));
  }

  /**
   * 普通平板窄窗：tablet 形态且宽度 <1024，侧栏走官方抽屉浮层。
   * >=1024 的常驻侧栏与 PC / 2in1 / Edge 档常驻侧栏不受此分支影响（AGENTS.md 三端归属）。
   */
  private tabletNarrowDrawer(): boolean {
    return this.tabletWorkbench && this.workbenchWidth > 0 &&
      this.workbenchWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH;
  }

  /** 打开普通平板窄窗侧栏抽屉；非抽屉档位直接忽略。 */
  private openSidebarDrawer(): void {
    if (!this.tabletNarrowDrawer()) { return; }
    if (!this.sidebarDrawerOpen) { this.sidebarDrawerOpen = true; }
  }

  /** 收起普通平板窄窗侧栏抽屉。 */
  private closeSidebarDrawer(): void {
    if (this.sidebarDrawerOpen) { this.sidebarDrawerOpen = false; }
  }

  /**
   * 切换普通平板窄窗侧栏抽屉：收起时展开、展开时收起；非抽屉档位直接忽略。
   * opener 点击走 toggle（收起态委托 openSidebarDrawer，展开态委托 closeSidebarDrawer）；
   * BACK / ESC / 遮罩点击 / 选定会话收口等既有路径继续直接走 closeSidebarDrawer，语义不变。
   */
  private toggleSidebarDrawer(): void {
    if (!this.tabletNarrowDrawer()) { return; }
    if (this.sidebarDrawerOpen) {
      this.closeSidebarDrawer();
    } else {
      this.openSidebarDrawer();
    }
  }

  /**
   * 窄平板抽屉档 leading 行可见性。opener 与第三方 `shell.leading` 槽位注册解耦：
   * stock 包内 leading 槽位无内置 winner、探针未注册时，抽屉入口仍需可见；
   * 仅保留 `shellBarsVisible()` 这一工作台整体可用性门控。
   */
  private tabletDrawerLeadingVisible(): boolean {
    return this.tabletNarrowDrawer() && this.shellBarsVisible();
  }

  private shellLeadingVisible(): boolean {
    return this.workbenchWidth < 768 && this.workbenchWidth > 184 && this.shellBarsVisible() &&
      this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING);
  }

  private dockWindowMenuVisible(index: number): boolean {
    return this.tabletWorkbench && index === 0 && this.panel === 'session' && this.dockFullscreen();
  }

  @Builder
  private TopBar() {
    Row() {
      this.WindowMenuButton()
      if (this.shellLeadingVisible()) { this.ShellLeading() }
      Blank()
    }
    .width('100%').height(38).padding({ left: 10, right: 132 })
    .backgroundColor($r('app.color.workspace_sidebar'))
  }

  @Builder
  private WindowMenuButton() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.MenuDots($r('sys.color.font_primary'))
    }
    // WebUI HeaderLeadingControls.module.css:12-21 `.iconButton{width:28px;height:28px;border-radius:var(--dsw-radius-sm)}`
    // radius-sm=8px → 高度 28、圆角 8（原 28×24 / r4）。
    // WebUI AppFrame.module.css:27-32 整窗外壳（含顶条）是 sidebar-fill 底色（:40-47 顶条同色）。
    .width(28).height(28).borderRadius(8).backgroundColor(this.chromeHoverFill('titleMenu'))
    .hoverEffect(HoverEffect.None).focusOnTouch(false).focusBox(desktopFocusBox())
    .accessibilityText($r('app.string.desktop_experiment_title'))
    .onHover((hovered: boolean): void => { this.chromeHover('titleMenu', hovered); })
    .bindMenu(this.sidebarActions(true), desktopMenuOptions(Placement.BottomLeft))
  }

  @Builder
  private ShellLeading() {
    ForEach([this.shellStorageProfile()], (profile: string) => {
      DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING,
        compact: true, shareOriginalWebStorage: profile === 'local', shellBarPaused: this.pluginShellVisible() })
        .width(this.shellLeadingWidth()).height(38).margin({ left: this.tabletWorkbench ? 12 : 8 })
        .clip(true).hitTestBehavior(HitTestMode.Transparent)
    }, (profile: string): string => profile)
  }

  private workspaceDragParents(): Map<string, string> {
    return this.sidebarGrouping === DesktopSessionGrouping.TREE ? desktopWorkspaceParents(this.groups) : new Map<string, string>();
  }

  private workspaceTargets(sourceId: string): DesktopWorkspaceDropBand[] {
    const parents = this.workspaceDragParents();
    const owner = parents.get(sourceId);
    const bands = new Map<string, DesktopWorkspaceDropBand>();
    const sections = this.sidebarSections();
    for (const section of sections) {
      const id = section.group.id;
      if (!id || id === sourceId || !section.header || parents.get(id) !== owner) { continue; }
      const area = this.workspaceHeaderBounds.get(id);
      if (area === undefined || Number(area.height) <= 0) { continue; }
      const x = Number(area.globalPosition.x);
      const y = Number(area.globalPosition.y);
      bands.set(id, { id: id, left: x + Math.min(7, section.depth) * 12, right: x + Number(area.width),
        top: y, bottom: y + Number(area.height) });
    }
    for (const section of sections) {
      let band: DesktopWorkspaceDropBand | undefined;
      for (let id: string | undefined = section.group.id; id !== undefined; id = parents.get(id)) {
        band = bands.get(id);
        if (band !== undefined) { break; }
      }
      if (band === undefined) { continue; }
      const groupBand = band;
      if (section.header) {
        this.extendWorkspaceBand(groupBand, this.workspaceHeaderBounds.get(section.group.id));
      } else {
        this.visibleSidebarSessions(section.group).forEach((session: SessionListItem): void => {
          this.extendWorkspaceBand(groupBand, this.sessionRowBounds.get(session.id));
        });
        this.extendWorkspaceBand(groupBand, this.sidebarOverflowBounds.get(section.group.id));
      }
    }
    return Array.from(bands.values());
  }

  private extendWorkspaceBand(band: DesktopWorkspaceDropBand, area?: Area): void {
    if (area === undefined || Number(area.height) <= 0) { return; }
    band.bottom = Math.max(band.bottom, Number(area.globalPosition.y) + Number(area.height));
  }

  private canDragWorkspace(id: string): boolean {
    return this.ready && !this.workspaceBusy && !!id && this.sidebarGrouping !== DesktopSessionGrouping.FLAT &&
      !this.query.trim();
  }

  private beginWorkspaceDrag(event: GestureEvent, group: DesktopWorkspaceGroup): void {
    if (!this.canDragWorkspace(group.id)) { return; }
    this.suspendRowProjection();
    this.workspaceDropBands = this.workspaceTargets(group.id);
    this.workspaceDragTitle = this.accessibilityLabel(group.title);
    this.workspaceDragId = group.id;
    this.updateWorkspaceDrag(event);
  }

  private positionSidebarDrag(x: number, y: number): void {
    const nextX = Math.max(0, Math.min(this.workbenchWidth - 160, x + 12));
    const nextY = Math.max(0, Math.min(this.workbenchHeight - 28, y + 9));
    if (this.dockDragX !== nextX) { this.dockDragX = nextX; }
    if (this.dockDragY !== nextY) { this.dockDragY = nextY; }
  }

  private updateWorkspaceDrag(event: GestureEvent): void {
    if (!this.workspaceDragId) { return; }
    const pointer = event.fingerInfos?.[0] ?? event.fingerList[0];
    if (pointer === undefined) { return; }
    const x = pointer.globalX;
    const y = pointer.globalY;
    this.positionSidebarDrag(x - Number(this.workbenchBounds?.globalPosition.x ?? 0),
      y - Number(this.workbenchBounds?.globalPosition.y ?? 0));
    const band = this.dockAreaContains(this.sidebarListBounds, x, y) ? this.workspaceDropBands.find(
      (item: DesktopWorkspaceDropBand): boolean => x >= item.left && x < item.right && y >= item.top && y < item.bottom) : undefined;
    const after = band !== undefined && y >= (band.top + band.bottom) / 2;
    if (this.workspaceDropCue?.band.id !== band?.id || this.workspaceDropCue?.after !== after) {
      this.workspaceDropCue = band === undefined ? undefined : { band: band, after: after };
    }
  }

  private clearWorkspaceDrag(): void {
    this.workspaceDragId = '';
    this.workspaceDragTitle = '';
    this.workspaceDropCue = undefined;
    this.workspaceDropBands = [];
  }

  private dropWorkspace(event: GestureEvent): void {
    this.updateWorkspaceDrag(event);
    const source = this.workspaceDragId;
    const cue = this.workspaceDropCue;
    this.clearWorkspaceDrag();
    if (cue === undefined || !this.canDragWorkspace(source)) { return; }
    const move = desktopWorkspaceMove(this.groups, this.workspaceDragParents(), source, cue.band.id, cue.after);
    if (move === undefined) { return; }
    const payload: Record<string, Object> = { 'workspaceId': source };
    if (move.beforeId !== undefined) { payload['beforeWorkspaceId'] = move.beforeId; }
    this.manage('workspace/insertBefore', payload);
  }

  private workspaceMarkerY(cue: DesktopWorkspaceDropCue): number {
    const origin = Number(this.workbenchBounds?.globalPosition.y ?? 0);
    const top = Number(this.sidebarListBounds?.globalPosition.y ?? origin);
    const bottom = top + Number(this.sidebarListBounds?.height ?? 0);
    const edge = cue.after ? cue.band.bottom : cue.band.top;
    return Math.min(bottom - 2, Math.max(top, edge - 1)) - origin;
  }

  @Builder
  private WorkspaceDropMarker(cue: DesktopWorkspaceDropCue) {
    Divider().width(Math.max(0, cue.band.right - cue.band.left)).strokeWidth(2)
      .color($r('app.color.desktop_state_business_primary'))
      .position({ x: cue.band.left - Number(this.workbenchBounds?.globalPosition.x ?? 0),
        y: this.workspaceMarkerY(cue) })
      .zIndex(this.rightDock.floats.length + 1).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }

  @Builder
  private WorkspaceRow(group: DesktopWorkspaceGroup, depth: number) {
    Row() {
      // 图标槽 = 展开 / 折叠按钮：无论有没有 hover（触屏没有）都点得动，
      // 鼠标悬停时文件夹换成箭头。WebUI Rows.module.css:156-161 的两态互斥结构见下面三个分支。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        if (this.workspaceRowShowsChevron(group)) {
          // `.arrow{transition:transform 150ms}` + `.arrowOpen{rotate(90deg)}`：展开态朝下。
          Image($r('app.media.dsh_sidebar_workspace_arrow')).width(16).height(16).supportSvg2(true)
            .colorFilter($r('app.color.desktop_workspace_glyph')).draggable(false).accessibilityLevel('no')
            .rotate({ angle: this.workspaceExpanded(group.id) ? 90 : 0 })
            .animation({ duration: 150, curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) })
        } else if (this.workspaceContainsCurrent(group.id)) {
          // `.folderActive`（Rows.module.css:151-153）：当前会话所在工作区的文件夹图标走
          // `--dsw-alias-state-business-primary`（desktop_state_business_primary），其余保持描线灰。
          Image(this.workspaceExpanded(group.id) ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_sidebar_workspace'))
            .width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter($r('app.color.desktop_state_business_primary'))
        } else {
          Image(this.workspaceExpanded(group.id) ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_sidebar_workspace'))
            .width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter($r('app.color.desktop_workspace_glyph'))
        }
      }
      .key('desktopWorkspaceToggle-' + group.id)
      // 图标槽 9 内缩 + 16 宽，标题按钮另有 6 间距。
      .width(16).height(32).padding(0).margin({ left: 9 })
      .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None).stateEffect(false)
      .focusable(false).focusOnTouch(false).accessibilityLevel('no')
      .onClick((): void => { this.toggleWorkspaceEntry(group.id); })
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text(this.sidebarLiveWorkspace(group).title).fontSize(14).lineHeight(20).fontFamily(this.typography.textFamily).fontColor($r('app.color.desktop_surface_label_primary'))
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      // WebUI Rows.module.css:2-11 的 3vp paint inset 由父行承担；这里只负责标题按钮本体，
      // 内边距 6 接住图标槽的 6vp 间距（9+16+6=31，与 WebUI `.projectRow` 的 label-gap 一致，
      // 也和会话行「状态点 16 + 间距 6」后的文字左缘对齐）。
      .layoutWeight(1).height(32).padding({ left: 6, right: 8 }).borderRadius(12)
      .align(Alignment.Start)
      .key(this.sidebarRowBodyId(true, group.id)).id(this.sidebarRowBodyId(true, group.id))
      .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None).stateEffect(false).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .accessibilityText(this.accessibilityLabel(this.sidebarLiveWorkspace(group).title))
      .accessibilityStateDescription(this.workspaceExpanded(group.id) ?
        $r('app.string.desktop_a11y_workspace_row_expanded') : $r('app.string.desktop_a11y_workspace_row_collapsed'))
      .onHover((hovered: boolean): void => { if (hovered && group.id) { this.requestSessionRowAccess(); } })
      .onFocus((): void => { this.workspaceRowFocus(group.id, true); })
      .onBlur((): void => { this.workspaceRowFocus(group.id, false); })
      .onMouse((event: MouseEvent): void => { this.sidebarRowMouse(event, true, group.id); })
      .onTouch((event: TouchEvent): void => { this.sidebarRowTouch(event, true, group.id); })
      .onKeyPreIme((event: KeyEvent): boolean => this.sidebarRowContextKey(event, true, group.id))
      .bindPopup(this.sidebarRowMenuShown(true, group.id, this.sidebarRowBodyId(true, group.id)),
        this.sidebarRowMenuPopup(true, group.id, this.sidebarRowBodyId(true, group.id), Placement.BottomLeft))
      .priorityGesture(GestureGroup(GestureMode.Exclusive,
        PanGesture({ direction: PanDirection.All, distance: 8 }).allowedTypes([SourceTool.MOUSE, SourceTool.TOUCHPAD])
          .onActionStart((event: GestureEvent): void => { this.beginWorkspaceDrag(event, group); })
          .onActionUpdate((event: GestureEvent): void => { this.updateWorkspaceDrag(event); })
          .onActionEnd((event: GestureEvent): void => { this.dropWorkspace(event); })
          .onActionCancel((): void => { this.clearWorkspaceDrag(); }),
        GestureGroup(GestureMode.Sequence,
          LongPressGesture({ duration: 320 }).allowedTypes([SourceTool.Finger, SourceTool.Pen]),
          PanGesture({ direction: PanDirection.All, distance: 8 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
            .onActionStart((event: GestureEvent): void => { this.beginWorkspaceDrag(event, group); })
            .onActionUpdate((event: GestureEvent): void => { this.updateWorkspaceDrag(event); })
            .onActionEnd((event: GestureEvent): void => { this.dropWorkspace(event); })
            .onActionCancel((): void => { this.clearWorkspaceDrag(); }))))
      .onClick((event: ClickEvent): void => {
        if (this.sidebarRowClickBlocked(true, group.id, event)) { return; }
        this.toggleWorkspaceEntry(group.id);
      })
      if (group.id) {
        // 行尾动作槽：Rows.module.css:253-260 `.rowActions`（gap 12）+ `.iconButton`（24×24、
        // margin -4、r-xs=4、icon14）。负 margin 保持 16 的布局占位，同时把 24×24 点击面外扩。
        Row({ space: 12 }) {
          this.RowMenu(group, desktopWorkspaceActionName(this.menuLabels().workspaceActions,
            this.accessibilityLabel(this.sidebarLiveWorkspace(group).title)))
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            if (this.rowIconHovered('desktopWorkspaceNewSession-' + group.id)) {
              Image($r('app.media.dsh_sidebar_workspace_new_chat')).width(14).height(14).supportSvg2(true)
                .draggable(false).accessibilityLevel('no').colorFilter($r('sys.color.font_primary'))
            } else {
              Image($r('app.media.dsh_sidebar_workspace_new_chat')).width(14).height(14).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
            }
          }.key('desktopWorkspaceNewSession-' + group.id).width(24).height(24).padding(0).borderRadius(4)
            .margin({ left: -4, right: -4, top: -4, bottom: -4 })
            .hoverEffect(HoverEffect.None).stateEffect(false)
            // 行底色只由行容器的 onHover 钉住；本钮只管自己的图标变色（chrome 槽），不写行槽。
            .onHover((hovered: boolean): void => {
              this.chromeHover('desktopWorkspaceNewSession-' + group.id, hovered);
            })
            .visibility(this.workspaceRowActionsVisible(group) ? Visibility.Visible : Visibility.None)
            .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(this.canStartNewSession())
            .accessibilityStateDescription(this.newSessionEntryState())
            .accessibilityText(desktopWorkspaceActionName(this.menuLabels().createInWorkspace,
              this.accessibilityLabel(this.sidebarLiveWorkspace(group).title)))
            .onClick((): void => { this.newSession(group.id); })
            .onFocus((): void => { this.workspaceRowFocus(group.id, true); })
            .onBlur((): void => { this.workspaceRowFocus(group.id, false); })
        }
      }
    }
    // WebUI `.projectRow:hover / .menuOpen` 整行铺 interactive-bg-hover（desktop_surface_hover），且 border-inline 3px 内缩。
    // 底色放在父行而不是各按钮上，避免悬停时行被拆成三段。键盘焦点/按下沿用同一 wash，选中实底只留给会话行。
    .width('calc(100% - 6vp)').margin({ left: 3, right: 3 })
    // Rows.module.css:10 `.projectRow` padding 0 8px；右侧 8 接住动作槽负 margin 外扩的 4vp，
    // 使末枚 24×24 动作钮的命中面右缘与 WebUI 一致（行边缘内 4vp）。
    .padding({ left: Math.min(7, depth) * 12, right: 8 }).borderRadius(12)
    .backgroundColor(this.workspaceRowFilled(group.id) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
    .hoverEffect(HoverEffect.None)
    .onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })
    // 按下铺满整行：左（展开 / 折叠）与右（更多 / 新建）同一块底色。
    .onTouch((event: TouchEvent): void => {
      this.workspaceRowPress(group.id, event.type === TouchType.Down);
    })
    .onMouse((event: MouseEvent): void => {
      if (event.action === MouseAction.Press) { this.workspaceRowPress(group.id, true); }
      else if (event.action === MouseAction.Release) { this.workspaceRowPress(group.id, false); }
    })
    .onAreaChange((_, area: Area): void => { this.workspaceHeaderBounds.set(group.id, area); })
    .onDisAppear((): void => {
      this.workspaceHeaderBounds.delete(group.id);
      this.dropSidebarRowHold(true, group.id);
      if (this.hoveredWorkspaceRow === group.id) { this.hoveredWorkspaceRow = ''; }
      if (this.pressedWorkspaceRow === group.id) { this.pressedWorkspaceRow = ''; }
      if (this.focusedWorkspaceRow === group.id) { this.focusedWorkspaceRow = ''; }
      if (this.menuWorkspaceRow === group.id) { this.menuWorkspaceRow = ''; }
      if (this.sidebarRowContextMatches(true, group.id)) { this.closeSidebarRowContext(); }
    })
  }

  private canDragSession(session: SessionListItem, archived: boolean): boolean {
    return this.ready && !session.blank && !archived;
  }

  private beginSessionDrag(event: GestureEvent, groupId: string, session: SessionListItem, archived: boolean): void {
    if (!this.canDragSession(session, archived)) { return; }
    this.cancelSessionHoverCard();
    this.suspendRowProjection();
    this.sessionDrag = { owner: this.sessionId, groupId: groupId, session: session, pinned: this.pinned.includes(session.id) };
    this.updateSessionDrag(event);
  }

  private updateSessionDrag(event: GestureEvent): void {
    const drag = this.sessionDrag;
    if (drag === undefined || drag.owner !== this.sessionId) { return; }
    const pointer = event.fingerInfos?.[0] ?? event.fingerList[0];
    if (pointer === undefined) { return; }
    const x = pointer.globalX - Number(this.workbenchBounds?.globalPosition.x ?? 0);
    const y = pointer.globalY - Number(this.workbenchBounds?.globalPosition.y ?? 0);
    this.positionSidebarDrag(x, y);
    const nextPane = this.sessionRightDrop(drag, pointer.globalX, pointer.globalY, x, y);
    if (this.sessionDropPane !== nextPane) { this.sessionDropPane = nextPane; }
    const insert = this.sidebarSessionDrop(drag, pointer.globalX, pointer.globalY);
    if (insert?.id !== this.sessionInsertion?.id || insert?.after !== this.sessionInsertion?.after) {
      this.sessionInsertion = insert;
    }
  }

  private canDropSessionRight(drag: DesktopSessionDrag): boolean {
    return this.panel === 'session' && !!drag.owner && drag.owner !== drag.session.id;
  }

  private sessionRightDrop(drag: DesktopSessionDrag, globalX: number, globalY: number, x: number, y: number): number {
    if (!this.canDropSessionRight(drag)) { return -1; }
    if (this.rightDock.expanded) {
      return this.rightDock.panes.findIndex((_pane: DesktopDockPane, index: number): boolean =>
        this.dockAreaContains(this.dockPaneBounds.get(index), globalX, globalY));
    }
    const rect = this.sessionDropRect(this.sessionContentBounds, true);
    return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height ? this.rightDock.focus : -1;
  }

  private sidebarSessionDrop(drag: DesktopSessionDrag, x: number, y: number): DesktopSessionInsertion | undefined {
    if (this.query.trim() || this.archivedIds.has(drag.session.id) || this.pinned.includes(drag.session.id) !== drag.pinned ||
      !this.dockAreaContains(this.sidebarListBounds, x, y)) { return undefined; }
    const group = this.visibleGroups.find((item: DesktopWorkspaceGroup): boolean => item.id === drag.groupId);
    if (group === undefined) { return undefined; }
    const rows = this.visibleSidebarSessions(group);
    if (!rows.some((row: SessionListItem): boolean => row.id === drag.session.id && !row.blank)) { return undefined; }
    for (const target of rows) {
      const bounds = this.sessionRowBounds.get(target.id);
      const targetPinned = this.pinned.includes(target.id) && !this.archivedIds.has(target.id);
      if (target.id === drag.session.id || targetPinned !== drag.pinned || bounds === undefined ||
        !this.dockAreaContains(bounds, x, y)) { continue; }
      return { id: target.id, after: target.blank || y >= Number(bounds.globalPosition.y) + Number(bounds.height) / 2 };
    }
    return undefined;
  }

  private clearSessionDrag(): void {
    this.sessionDrag = undefined;
    this.sessionDropPane = -1;
    this.sessionInsertion = undefined;
  }

  private dropSession(event: GestureEvent): void {
    this.updateSessionDrag(event);
    const drag = this.sessionDrag;
    const pane = this.sessionDropPane;
    const insert = this.sessionInsertion;
    this.clearSessionDrag();
    if (drag === undefined || drag.owner !== this.sessionId || this.archivedIds.has(drag.session.id)) { return; }
    const session = this.sessionSummaries.find((row: SessionListItem): boolean => row.id === drag.session.id);
    if (session === undefined || session.blank) { return; }
    if (pane >= 0 && this.canDropSessionRight(drag)) {
      this.showDockChat({ id: session.id, subagent: desktopSubagentFromSummary(session) }, session.title, pane);
    } else if (insert !== undefined) {
      this.reorderSidebarSession(drag, insert);
    }
  }

  private reorderSidebarSession(drag: DesktopSessionDrag, insert: DesktopSessionInsertion): void {
    const group = this.visibleGroups.find((item: DesktopWorkspaceGroup): boolean => item.id === drag.groupId);
    const flat = this.sidebarGrouping === DesktopSessionGrouping.FLAT;
    const members = flat ? this.sessionSummaries : this.groups.find((item: DesktopWorkspaceGroup): boolean =>
      item.id === drag.groupId)?.sessions;
    if (group === undefined || members === undefined) { return; }
    const archived = this.archivedIds;
    const pinned = new Set<string>(this.pinned);
    if (archived.has(drag.session.id) || pinned.has(drag.session.id) !== drag.pinned) { return; }
    const account = desktopSessionAccount(this.sidebarGrouping, drag.groupId);
    const order = this.orderedSidebarSessions(this.eligibleSidebarSessions(members), account, archived);
    const next = desktopReorderSessions(order, this.visibleSidebarSessions(group), drag.session.id, insert, pinned, archived);
    if (next === undefined) { return; }
    if (this.sidebarOrdering !== DesktopSessionOrdering.MANUAL) { this.manualOrders = this.snapshotSessionOrders(); }
    this.manualOrders.set(account, next);
    this.sidebarOrdering = DesktopSessionOrdering.MANUAL;
    this.filterGroups();
    this.saveSidebarView();
  }

  private sessionDropRect(bounds: Area | undefined, collapsed: boolean): DesktopDockRect {
    const width = Number(bounds?.width ?? 0);
    const openWidth = this.dockAutoFullscreen() ? width : Math.min(width, this.dockWidth());
    const inset = collapsed ? width - openWidth : 0;
    return {
      x: Number(bounds?.globalPosition.x ?? 0) - Number(this.workbenchBounds?.globalPosition.x ?? 0) + inset,
      y: Number(bounds?.globalPosition.y ?? 0) - Number(this.workbenchBounds?.globalPosition.y ?? 0),
      width: width - inset, height: Number(bounds?.height ?? 0)
    };
  }

  @Builder
  private SessionDropZone(index: number, rect: DesktopDockRect, quiet: boolean) {
    if (rect.width > 0 && rect.height > 0) {
      Stack() {
        if (!quiet || this.sessionDropPane === index) {
          Column({ space: 8 }) {
            Image($r('app.media.dsh_sidebar_panel_outline')).width(20).height(20).rotate({ angle: 180 })
              .supportSvg2(true).draggable(false)
            Text($r('app.string.desktop_session_drop')).fontSize(13).fontWeight(FontWeight.Medium)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_secondary'))
          }.width('100%').height('100%').padding(12).justifyContent(FlexAlign.Center)
            .borderRadius(12).border({ width: 1.5, style: BorderStyle.Dashed,
              color: this.sessionDropPane === index ? $r('app.color.desktop_state_business_primary') :
                $r('app.color.workspace_border') })
            .backgroundColor(controlMaterial() === undefined ? $r('app.color.workspace_panel') : Color.Transparent)
            .systemMaterial(controlMaterial())
        }
      }.key('desktopSessionDrop-' + index).width(rect.width).height(rect.height).padding(8)
        .position({ x: rect.x, y: rect.y }).zIndex(this.rightDock.floats.length + 1)
        .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
    }
  }

  private sidebarSessionTime(session: SessionListItem): ResourceStr {
    const age = desktopSidebarAge(session.updatedAt || session.createdAt || Date.now(), Date.now());
    switch (age.unit) {
      case DesktopSidebarAgeUnit.MINUTES: return $r('app.string.desktop_sidebar_time_minutes', age.count);
      case DesktopSidebarAgeUnit.HOURS: return $r('app.string.desktop_sidebar_time_hours', age.count);
      case DesktopSidebarAgeUnit.DAYS: return $r('app.string.desktop_sidebar_time_days', age.count);
      case DesktopSidebarAgeUnit.MONTHS: return $r('app.string.desktop_sidebar_time_months', age.count);
      case DesktopSidebarAgeUnit.YEARS: return $r('app.string.desktop_sidebar_time_years', age.count);
      default: return $r('app.string.desktop_sidebar_time_now');
    }
  }

  private sidebarSessionLabel(session: SessionListItem, archived: boolean): ResourceStr {
    // Seed rows carry no host timestamps, so they show no age rather than "now".
    if (this.seedRow(session.id)) { return ''; }
    if (!archived) {
      switch (this.sidebarPending.get(session.id)) {
        case DesktopSidebarPending.APPROVAL: return $r('app.string.desktop_sidebar_pending_approval');
        case DesktopSidebarPending.QUESTION: return $r('app.string.desktop_sidebar_pending_question');
        case DesktopSidebarPending.PLAN_REVIEW: return $r('app.string.desktop_sidebar_pending_plan');
      }
    }
    return this.sidebarSessionTime(this.sidebarLiveSession(session));
  }

  private scheduleSessionTaskCount(sessionId: string): number {
    return this.scheduleSessionTaskCounts.get(sessionId) ?? 0;
  }

  private sidebarSessionDescription(session: SessionListItem, archived: boolean): string {
    if (archived) { return this.accessibilityLabel($r('app.string.desktop_sidebar_session_archived')); }
    if (session.blank) { return ''; }
    const parts: string[] = [];
    if (this.sidebarPending.has(session.id)) {
      parts.push(this.accessibilityLabel(this.sidebarSessionLabel(session, false)));
    }
    if (session.running) { parts.push(this.accessibilityLabel($r('app.string.desktop_sidebar_session_running'))); }
    const children = this.runningSidebarChildren.get(session.id) ?? 0;
    if (children > 0) {
      const title = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
        $r('app.string.desktop_sidebar_children_running').id, children);
      if (title !== undefined) { parts.push(title); }
    }
    const unread = this.unreadSession(session.id);
    if (unread !== undefined) {
      parts.push(this.accessibilityLabel(unread.failed ? $r('app.string.desktop_sidebar_session_failed') :
        $r('app.string.desktop_sidebar_session_unread')));
    }
    const tasks = this.scheduleSessionTaskCount(session.id);
    if (tasks > 0) {
      const title = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
        $r('app.string.desktop_schedule_session_tasks').id, tasks);
      if (title !== undefined) { parts.push(title); }
    }
    return parts.join(' · ');
  }

  @Builder
  private SidebarSessionDot(session: SessionListItem, archived: boolean) {
    Stack() {
      if (this.sessionRowLeadingSlotReady(session, archived)) {
        // 行首 leading 常驻槽：挂进原版 `.slot` 同一标记格（16×20）；无状态点时让位给插件贡献。
        // key 带 sessionId，行卸载 / 会话切换随条件一起消失，ArkWeb 控制器与监听由挂载件回收。
        Column() {
          this.SidebarRowSlotProjection(session.id, 'sidebar.session.row.leading', 16)
        }
        .key('desktopSessionRowLeadingSlot-' + session.id)
        .id('desktopSessionRowLeadingSlot-' + session.id)
        .width(16).height(20).clip(true)
      } else if (!archived && !session.blank) {
        if (this.sidebarPending.has(session.id)) {
          Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).key('desktopSessionPending-' + session.id)
        } else if (this.sidebarLiveSession(session).running || this.runningSidebarChildren.has(session.id)) {
          LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)
        } else if (this.unreadSession(session.id) !== undefined) {
          Circle().width(7).height(7).fill(this.unreadSession(session.id)?.failed === true ?
            $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)
        } else if (this.scheduleSessionTaskCount(session.id) > 0) {
          // 行首 14 宽格里的 14×20 时钟（WebUI `SessionScheduleMark` 同位置）；条数只经行描述到达辅助技术。
          Image($r('app.media.dsh_clock_outline')).width(14).height(20).supportSvg2(true)
            .accessibilityLevel('no').key('desktopSessionSchedule-' + session.id)
        }
      }
    // WebUI `.slot` 是 16 宽：会话行文字要落在「9 内边距 + 16 槽 + 6 间距 = 31」，
    // 和工作区行标题左缘对齐（原来 14 宽会左偏约 4vp）。
    }.width(16).height(20).accessibilityLevel('no')
  }

  @Builder
  private SessionRowQuickAction(session: SessionListItem, endpoint: string, key: string, icon: Resource, label: Resource) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      if (this.rowIconHovered(key + session.id)) {
        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          .colorFilter($r('app.color.desktop_surface_label_primary'))
      } else {
        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          .colorFilter($r('app.color.desktop_surface_label_tertiary'))
      }
    // 行尾紧凑图标靶：Rows.module.css:438-458 `.iconButton`（24×24、r-xs=4、icon14、hover 只改色）。
    }.key(key + session.id).width(24).height(24).padding(0).borderRadius(4)
      .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None).stateEffect(false)
      .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.workspaceBusy)
      .accessibilityText(label)
      // 行底色只由行容器的 onHover 钉住；本钮只管自己的图标变色（chrome 槽），不写行槽。
      .onHover((hovered: boolean): void => {
        this.chromeHover(key + session.id, hovered);
      })
      .onFocus((): void => { this.sessionRowFocus(session.id, true); })
      .onBlur((): void => { this.sessionRowFocus(session.id, false); })
      .onClick((): void => { this.activateSessionRowAction(session, endpoint); })
  }

  /**
   * R243 会话行 HoverCard 最小切片：标题 + cwd + 相对时间三行，
   * 宽 244vp、内距 12/16、圆角 16，底色交给 THICK systemMaterial（保留沉浸光感）。
   */
  @Builder
  private SessionHoverCard(session: SessionListItem) {
    Column({ space: 8 }) {
      Text(desktopSidebarSessionLabel(session)).fontSize(14).lineHeight(20)
        .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(3)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .fontFamily(this.typography.textFamily)
      if (session.cwd.length > 0) {
        Text(session.cwd).fontSize(12).lineHeight(16)
          .fontColor($r('app.color.desktop_surface_label_secondary')).maxLines(3)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (!session.blank) {
        Text(this.sidebarSessionTime(session)).fontSize(12).lineHeight(16)
          .fontColor($r('app.color.desktop_surface_label_secondary')).maxLines(1)
      }
    }
    .width(244).alignItems(HorizontalAlign.Start)
    .padding({ left: 16, right: 16, top: 12, bottom: 12 })
    .backgroundColor(Color.Transparent).borderRadius(DESKTOP_PANEL_RADIUS)
    .accessibilityLevel('no')
  }

  @Builder
  private SessionRow(groupId: string, depth: number, session: SessionListItem, archived: boolean) {
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          this.SidebarSessionDot(session, archived)
          DesktopSidebarMarquee({
            text: desktopSidebarSessionLabel(this.sidebarLiveSession(session)),
            active: this.sessionTitleMarquee(session.id),
            tone: archived ? $r('app.color.desktop_surface_label_caption') : $r('app.color.desktop_surface_label_primary'),
            textFamily: this.typography.textFamily,
            onTitleDoubleTap: (event: GestureEvent): void => {
              if (!session.blank && !this.seedRow(session.id) && !this.sidebarRowClickBlocked(false, session.id, event)) {
                this.showRename(session.id, false, sessionListStoredTitle(this.sidebarLiveSession(session)));
              }
            }
          }).layoutWeight(1)
          if (this.sessionRowReveal(session, archived).showResting) {
            Text(this.sidebarSessionLabel(session, archived)).key('desktopSessionTrailing-' + session.id)
              // WebUI Rows.module.css:219-224 `.time{font-size:10px;line-height:16px}`（原 11px 无行高）。
              .fontSize(10).lineHeight(16).fontColor(!archived && this.sidebarPending.has(session.id) ?
                $r('sys.color.font_secondary') : $r('sys.color.font_tertiary')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: 76 }).accessibilityLevel('no')
          }
          if (this.sessionRowTrailingSlotReady(session)) {
            // 行尾 trailing 常驻槽：原版 `.rowResting` 内相对时间之后、置顶之前；blank 不渲染。
            // key 带 sessionId，行卸载 / 会话切换随条件一起消失，ArkWeb 控制器与监听由挂载件回收。
            Column() {
              this.SidebarRowSlotProjection(session.id, 'sidebar.session.row.trailing', 20)
            }
            .key('desktopSessionRowTrailingSlot-' + session.id)
            .id('desktopSessionRowTrailingSlot-' + session.id)
            .width(20).height(32).clip(true)
          }
          if (this.sessionRowReveal(session, archived).showRestingPin) {
            Image($r('app.media.dsh_session_pin_fill')).width(14).height(14).supportSvg2(true)
              .draggable(false).colorFilter($r('app.color.desktop_surface_label_caption')).accessibilityText($r('app.string.desktop_dock_pinned'))
          }
        }
        .width('100%')
      }
      // WebUI Rows.module.css:2-11 的 3vp paint inset 由父行承担；内边距 9 保持文字左缘 8+3+9=20。
      .layoutWeight(1).height(32).padding({ left: 9, right: 8 }).borderRadius(12)
      .key(this.sidebarRowBodyId(false, session.id)).id(this.sidebarRowBodyId(false, session.id))
      .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None).stateEffect(false).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .accessibilityText(this.accessibilityLabel(desktopSidebarSessionLabel(this.sidebarLiveSession(session))))
      .accessibilityDescription(this.sidebarSessionDescription(session, archived))
      .accessibilitySelected(this.sessionId === session.id || this.seedRowSelected(session.id))
      .onFocus((): void => { if (!session.blank) { this.sessionRowFocus(session.id, true); } })
      .onBlur((): void => { this.sessionRowFocus(session.id, false); })
      .onMouse((event: MouseEvent): void => { this.sidebarRowMouse(event, false, session.id); })
      .onTouch((event: TouchEvent): void => { this.sidebarRowTouch(event, false, session.id); })
      .onKeyPreIme((event: KeyEvent): boolean => this.sidebarRowContextKey(event, false, session.id))
      .onAreaChange((_previous: Area, area: Area): void => {
        this.sidebarSessionMenuAnchors.set(this.sidebarRowBodyId(false, session.id), area);
      })
      .priorityGesture(GestureGroup(GestureMode.Exclusive,
        PanGesture({ direction: PanDirection.All, distance: 8 }).allowedTypes([SourceTool.MOUSE, SourceTool.TOUCHPAD])
          .onActionStart((event: GestureEvent): void => { this.beginSessionDrag(event, groupId, session, archived); })
          .onActionUpdate((event: GestureEvent): void => { this.updateSessionDrag(event); })
          .onActionEnd((event: GestureEvent): void => { this.dropSession(event); })
          .onActionCancel((): void => { this.clearSessionDrag(); }),
        GestureGroup(GestureMode.Sequence,
          LongPressGesture({ duration: 320 }).allowedTypes([SourceTool.Finger, SourceTool.Pen]),
          PanGesture({ direction: PanDirection.All, distance: 8 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
            .onActionStart((event: GestureEvent): void => { this.beginSessionDrag(event, groupId, session, archived); })
            .onActionUpdate((event: GestureEvent): void => { this.updateSessionDrag(event); })
            .onActionEnd((event: GestureEvent): void => { this.dropSession(event); })
            .onActionCancel((): void => { this.clearSessionDrag(); }))))
      .onClick((event: ClickEvent): void => {
        if (this.sidebarRowClickBlocked(false, session.id, event)) { return; }
        if (this.seedRow(session.id)) {
          this.selectSeedSession(session.id);
          return;
        }
        this.openSessionById(session.id);
      })
      // 逐会话行动作槽：绑定**本行真实 sessionId**（页面只在该行 `[data-row-key="session:<id>"]`
      // 里取锚点）；只在注册命中且本行可交互时实例化，未注册整块不存在，原生更多菜单保持原样。
      if (this.sessionRowActionSlotReady(session, archived)) {
        Column() {
          this.SidebarRowSlotProjection(session.id, 'sidebar.workspaces.session.row.action', 56)
        }
        .key('desktopSessionRowActionSlot-' + session.id)
        .id('desktopSessionRowActionSlot-' + session.id)
        // 会话切换 / 行卸载时随上面条件一起消失：key 带 sessionId，切行必换实例。
        // 钉住 32vp 行高并裁切：插件内容再高也不挤歪会话行几何。
        .width(56).height(32).clip(true)
      }
      if (this.sessionRowReveal(session, archived).showQuickRestore) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          if (this.rowIconHovered('desktopRestoreSession-' + session.id)) {
            Image($r('app.media.dsh_session_unarchive_outline')).width(14).height(14).supportSvg2(true)
              .draggable(false).accessibilityLevel('no').colorFilter($r('app.color.desktop_surface_label_primary'))
          } else {
            Image($r('app.media.dsh_session_unarchive_outline')).width(14).height(14).supportSvg2(true)
              .draggable(false).accessibilityLevel('no').colorFilter($r('app.color.desktop_surface_label_tertiary'))
          }
        // 恢复靶：Rows.module.css:438-458（24×24、r4、margin -4 补偿，保持 16 的布局占位）。
        }.key('desktopRestoreSession-' + session.id).width(24).height(24).padding(0).borderRadius(4)
          .margin({ left: -4, right: -4, top: -4, bottom: -4 })
          .hoverEffect(HoverEffect.None).stateEffect(false)
          .enabled(!this.workspaceBusy).focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.menuLabels().restoreAction)
          .onHover((hovered: boolean): void => {
            this.chromeHover('desktopRestoreSession-' + session.id, hovered);
          })
          .onFocus((): void => { this.sessionRowFocus(session.id, true); })
          .onBlur((): void => { this.sessionRowFocus(session.id, false); })
          .onClick((): void => { this.restoreSession(session.id); })
      }
      if (!session.blank) {
        if (!this.hoverPointer && this.sessionRowReveal(session, archived).showQuickPin) {
          this.SessionRowPinAction(session)
        }
        // Keep the menu binding mounted when the row switches between resting and revealed.
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.MenuDots(this.rowIconHovered('desktopSessionMenu-' + session.id) ?
            $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
        }
        .key('desktopSessionMenu-' + session.id).id(this.sidebarRowMenuId(false, session.id))
        // 菜单靶：Rows.module.css:438-458（24×24、r4、icon14、hover 只改色不铺底）。
        .width(24).height(24).padding(0).borderRadius(4)
        .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None).stateEffect(false)
        .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.workspaceBusy)
        .visibility(this.sessionRowReveal(session, archived).showMenu ? Visibility.Visible : Visibility.None)
        .accessibilityText(desktopWorkspaceActionName(this.menuLabels().sessionActions,
          this.accessibilityLabel(desktopSidebarSessionLabel(this.sidebarLiveSession(session)))))
        .onFocus((): void => { this.sessionRowFocus(session.id, true); })
        .onBlur((): void => { this.sessionRowFocus(session.id, false); })
        .onHover((hovered: boolean): void => {
          this.chromeHover('desktopSessionMenu-' + session.id, hovered);
        })
        .onClick((): void => { this.toggleSidebarRowMenu(false, session.id); })
        .onAreaChange((_previous: Area, area: Area): void => {
          if (Number(area.width) > 0) { this.sidebarSessionMenuAnchors.set(this.sidebarRowMenuId(false, session.id), area); }
        })
        if (this.sessionRowReveal(session, archived).showQuickArchive) {
          this.SessionRowQuickAction(session, WORKSPACE_ARCHIVE_SESSION_ENDPOINT, 'desktopSessionQuickArchive-',
            $r('app.media.dsh_session_archive_outline'), $r('app.string.desktop_session_row_archive'))
        }
        if (this.hoverPointer && this.sessionRowReveal(session, archived).showQuickPin) {
          this.SessionRowPinAction(session)
        }
      }
    }
    // WebUI `.sessionRow` 3vp paint inset + 12vp 圆角：底色挂在父行，内缩由 margin 实现。
    .width('calc(100% - 6vp)').margin({ left: 3, right: 3 })
    .borderRadius(12).padding({ left: Math.min(7, depth) * 12 })
    .border({ width: { top: this.sessionInsertion?.id === session.id && !this.sessionInsertion?.after ? 2 : 0,
      bottom: this.sessionInsertion?.id === session.id && this.sessionInsertion?.after ? 2 : 0 },
      color: $r('app.color.desktop_state_business_primary') })
    // Rows.module.css 的 .sessionRow.selected、:hover 与 .menuOpen 共用同一层底色。
    // 选中和悬停同时存在时只绘制一次，保留下层沉浸材质。
    .backgroundColor(this.sessionId === session.id || this.seedRowSelected(session.id) ||
      this.sessionRowHighlighted(session.id) ?
      $r('app.color.desktop_surface_hover') : Color.Transparent)
    .hoverEffect(HoverEffect.None)
    .onHover((hovered: boolean): void => {
      if (!session.blank) {
        this.sessionRowHover(session.id, hovered);
        this.armSessionHoverCard(session, hovered);
      }
    })
    // 按下铺满整行：左（标题）与右（置顶 / 归档 / 更多）同一块底色，和工作区行一致。
    .onTouch((event: TouchEvent): void => {
      this.sessionRowPress(session.id, event.type === TouchType.Down);
    })
    .onMouse((event: MouseEvent): void => {
      if (event.action === MouseAction.Press) { this.sessionRowPress(session.id, true); }
      else if (event.action === MouseAction.Release) { this.sessionRowPress(session.id, false); }
    })
    .onAreaChange((_, area: Area): void => { this.sessionRowBounds.set(session.id, area); })
    .onDisAppear((): void => {
      this.sessionRowBounds.delete(session.id);
      this.sidebarSessionMenuAnchors.delete(this.sidebarRowBodyId(false, session.id));
      this.sidebarSessionMenuAnchors.delete(this.sidebarRowMenuId(false, session.id));
      this.sessionRowHover(session.id, false);
      this.releaseSessionHoverCard(session.id);
      this.sessionRowFocus(session.id, false);
      this.dropSidebarRowHold(false, session.id);
      if (this.pressedSessionRow === session.id) { this.pressedSessionRow = ''; }
      if (this.sidebarRowContextMatches(false, session.id)) { this.closeSidebarRowContext(); }
      if (this.menuSessionRow === session.id) { this.menuSessionRow = ''; }
    })
    .bindPopup(this.hoverCardVisible && this.hoverCardSessionId === session.id && !session.blank &&
      !this.sidebarCollapsed && this.menuSessionRow !== session.id && this.sessionDrag === undefined, {
      builder: this.SessionHoverCard(session),
      placement: Placement.Right, targetSpace: 8, enableArrow: false,
      focusable: false, mask: false, autoCancel: false, radius: DESKTOP_PANEL_RADIUS,
      systemMaterial: desktopMenuOptions(Placement.Right, DESKTOP_PANEL_RADIUS).systemMaterial,
      onStateChange: (event: PopupStateChangeParam): void => {
        if (!event.isVisible) { this.releaseSessionHoverCard(session.id); }
      }
    })
  }

  @Builder
  private SessionRowPinAction(session: SessionListItem) {
    this.SessionRowQuickAction(session, this.sessionRowPinEndpoint(session.id), 'desktopSessionQuickPin-',
      this.pinned.includes(session.id) ? $r('app.media.dsh_session_pin_fill') : $r('app.media.dsh_session_pin_outline'),
      this.pinned.includes(session.id) ? $r('app.string.desktop_session_row_unpin') : $r('app.string.desktop_session_row_pin'))
  }

  @Builder
  private RowMenu(group: DesktopWorkspaceGroup, label: string) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.MenuDots(this.rowIconHovered(this.sidebarRowMenuId(true, group.id)) ?
        $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
    }
    .key(this.sidebarRowMenuId(true, group.id)).id(this.sidebarRowMenuId(true, group.id))
    // `.iconButton`（Rows.module.css:446-460）：24×24 / padding0 / r-xs=4 / margin -4 / icon14。
    .width(24).height(24).padding(0).borderRadius(4)
    .margin({ left: -4, right: -4, top: -4, bottom: -4 })
    .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)
    .stateEffect(false)
    .focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(label).enabled(!this.workspaceBusy)
    .visibility(this.workspaceRowActionsVisible(group) || this.focusedWorkspaceMenu === group.id ?
      Visibility.Visible : Visibility.None)
    // `.iconButton:hover` 只改图标颜色，不铺底；行底色由行容器钉住，本钮不写行槽。
    .onHover((hovered: boolean): void => {
      this.chromeHover(this.sidebarRowMenuId(true, group.id), hovered);
    })
    .onFocus((): void => { this.focusedWorkspaceMenu = group.id; this.workspaceRowFocus(group.id, true); })
    .onBlur((): void => {
      if (this.focusedWorkspaceMenu === group.id) { this.focusedWorkspaceMenu = ''; }
      this.workspaceRowFocus(group.id, false);
    })
    .onClick((): void => { this.toggleSidebarRowMenu(true, group.id); })
    .bindPopup(this.sidebarRowMenuShown(true, group.id, this.sidebarRowMenuId(true, group.id)),
      this.sidebarRowMenuPopup(true, group.id, this.sidebarRowMenuId(true, group.id), Placement.BottomRight))
  }

  @Builder
  private RenameDialog(version: number) {
    DesktopRenameDialog({
      workspace: this.renameWorkspace, locale: this.sessionMenuLanguage,
      titleKey: this.renameWorkspace ? 'desktopWorkspaceRenameTitle' : 'desktopSessionRenameTitle',
      initialTitle: this.renameInitial, storedTitle: this.renameStoredTitle,
      takenTitles: this.renameWorkspace ? this.workspaceRenameTitles() : [],
      pending: this.renamePending, problem: this.renameProblem,
      onChangeTitle: (): void => {
        if (version === this.renameDialogVersion) { this.renameProblem = ''; }
      },
      onCancel: (): void => {
        if (version === this.renameDialogVersion && !this.renamePending) { this.closeRename(); }
      },
      onConfirm: (title: string): void => { this.submitRename(title, version); }
    })
  }

  private sidebarViewMenuOptions(): MenuOptions {
    // WebUI WorkspaceBrowser.module.css:60-62 `.viewOptionsMenu{min-width:200px}` 的圆角沿用
    // primitives Menu 默认 --dsw-radius-lg=16；只覆盖该弹层，其余共用菜单仍走桌面默认 12。
    const options: MenuOptions = desktopMenuOptions(Placement.BottomRight);
    options.borderRadius = DESKTOP_RADIUS_LG;
    return options;
  }

  @Builder
  private SidebarViewMenu() {
    Menu() {
      MenuItemGroup({ header: $r('app.string.desktop_sidebar_group_by') }) {
        MenuItem({ content: $r('app.string.desktop_sidebar_group_workspace'), startIcon: $r('app.media.dsh_sidebar_workspace_menu') })
          .key('desktopSidebarGroupWorkspace').height(30).selectIcon(true).selected(this.sidebarGrouping === DesktopSessionGrouping.WORKSPACE)
          .onChange((): void => { this.setSidebarGrouping(DesktopSessionGrouping.WORKSPACE); })
        MenuItem({ content: $r('app.string.desktop_sidebar_group_tree'), startIcon: $r('app.media.dsh_sidebar_tree') })
          .key('desktopSidebarGroupTree').height(30).selectIcon(true).selected(this.sidebarGrouping === DesktopSessionGrouping.TREE)
          .onChange((): void => { this.setSidebarGrouping(DesktopSessionGrouping.TREE); })
        MenuItem({ content: $r('app.string.desktop_sidebar_group_flat'), startIcon: $r('app.media.dsh_sidebar_flat') })
          .key('desktopSidebarGroupFlat').height(30).selectIcon(true).selected(this.sidebarGrouping === DesktopSessionGrouping.FLAT)
          .onChange((): void => { this.setSidebarGrouping(DesktopSessionGrouping.FLAT); })
      }
      MenuItemGroup({ header: $r('app.string.desktop_sidebar_order_by') }) {
        MenuItem({ content: $r('app.string.desktop_sidebar_order_manual'), startIcon: $r('app.media.dsh_sidebar_manual') })
          .key('desktopSidebarOrderManual').height(30).selectIcon(true).selected(this.sidebarOrdering === DesktopSessionOrdering.MANUAL)
          .onChange((): void => { this.setSidebarOrdering(DesktopSessionOrdering.MANUAL); })
        MenuItem({ content: $r('app.string.desktop_sidebar_order_updated'), startIcon: $r('app.media.dsh_sidebar_updated') })
          .key('desktopSidebarOrderUpdated').height(30).selectIcon(true).selected(this.sidebarOrdering === DesktopSessionOrdering.UPDATED)
          .onChange((): void => { this.setSidebarOrdering(DesktopSessionOrdering.UPDATED); })
      }
      MenuItemGroup({ header: $r('app.string.desktop_sidebar_filter_by') }) {
        MenuItem({ content: $r('app.string.desktop_sidebar_filter_hidden'), startIcon: $r('app.media.dsh_session_archive_off_outline_menu') })
          .key('desktopSidebarArchiveHide').height(30).selectIcon(true).selected(this.archiveFilter === DesktopArchiveFilter.HIDE)
          .onChange((): void => { this.setArchiveFilter(DesktopArchiveFilter.HIDE); })
        MenuItem({ content: $r('app.string.desktop_sidebar_filter_all'), startIcon: $r('app.media.dsh_queue_queue_outline_menu') })
          .key('desktopSidebarArchiveAll').height(30).selectIcon(true).selected(this.archiveFilter === DesktopArchiveFilter.ALL)
          .onChange((): void => { this.setArchiveFilter(DesktopArchiveFilter.ALL); })
        MenuItem({ content: $r('app.string.desktop_sidebar_filter_only'), startIcon: $r('app.media.dsh_session_archive_check_outline_menu') })
          .key('desktopSidebarArchiveOnly').height(30).selectIcon(true).selected(this.archiveFilter === DesktopArchiveFilter.ONLY)
          .onChange((): void => { this.setArchiveFilter(DesktopArchiveFilter.ONLY); })
      }
    }
    // dense 菜单行高 30（WebUI Menu.module.css:25-26/240-250）；最小宽 200。
    .constraintSize({ minWidth: 200 })
  }

  @Builder
  private WorkspaceSearchButton() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.dsh_workspace_search_outline')).width(this.sidebarCollapsed ? 18 : 14)
        .height(this.sidebarCollapsed ? 18 : 14).supportSvg2(true).accessibilityLevel('no')
        // WebUI WorkspaceBrowser.module.css:78/208：`.sectionHeader`/`.searchExpanded` 图标随 label-tertiary。
        .colorFilter($r('app.color.desktop_surface_label_tertiary'))
    }.key('desktopWorkspaceSearchToggle').id('desktopWorkspaceSearchToggle')
      .width(this.sidebarCollapsed ? 36 : 28).height(this.sidebarCollapsed ? 36 : 28)
      .padding(0).borderRadius(this.sidebarCollapsed ? 12 : 8).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(this.ready)
      // WebUI WorkspaceBrowser.module.css:53-54 `:hover{interactive-bg-hover}`（8% 白）。
      .backgroundColor(this.chromeHoverFill(this.sidebarCollapsed ? 'railSearch' : 'workspaceSearch'))
      .hoverEffect(HoverEffect.None)
      .accessibilityText($r('app.string.desktop_experiment_search')).onClick((): void => { this.focusSearch(); })
      .onHover((hovered: boolean): void => {
        this.chromeHover(this.sidebarCollapsed ? 'railSearch' : 'workspaceSearch', hovered);
      })
  }

  @Builder
  private WorkspaceSearchField() {
    Row({ space: 5 }) {
      Image($r('app.media.dsh_workspace_search_outline')).width(11).height(11)
        .supportSvg2(true).accessibilityLevel('no')
        // WebUI WorkspaceBrowser.module.css:208/252/262-264：字段图标与占位 label-tertiary，输入字 label-primary。
        .colorFilter($r('app.color.desktop_surface_label_tertiary'))
      TextInput({ text: this.query, placeholder: $r('app.string.desktop_workspace_search_placeholder') })
        // WebUI WorkspaceBrowser.module.css:241-260 `.searchInput{font-size:13;line-height:18}`。
        .key('desktopWorkspaceSearch').id('desktopWorkspaceSearch').height(28).layoutWeight(1).fontSize(13).maxLength(500)
        .padding(0).backgroundColor(Color.Transparent)
        .fontColor($r('app.color.desktop_surface_label_primary')).placeholderColor($r('app.color.desktop_surface_label_tertiary'))
        .accessibilityText($r('app.string.desktop_workspace_search_placeholder'))
        .onChange((value: string): void => { this.query = desktopWorkspaceSearchQuery(value); })
        .onBlur((): void => { if (this.searchOpen && !this.query.trim()) { this.closeSearch(); } })
        .onKeyEvent((event: KeyEvent): boolean => {
          if (event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
            this.closeSearch(true);
            event.stopPropagation();
            return true;
          }
          return false;
        })
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_workspace_search_clear')).width(14).height(14)
          .supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
      // WebUI WorkspaceBrowser.module.css:266-279 `.clearButton{24×24}`。
      }.key('desktopWorkspaceSearchClear').width(24).height(24).padding(0).borderRadius(8).focusOnTouch(false)
        .focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_workspace_search_clear')).onClick((): void => { this.closeSearch(); })
        .backgroundColor(this.chromeHoverFill('clearSearch')).hoverEffect(HoverEffect.None)
        .onHover((over: boolean): void => { this.chromeHover('clearSearch', over); })
        .onDisAppear((): void => { this.chromeHover('clearSearch', false); })
    }
    // WebUI WorkspaceBrowser.module.css:200-209 `.searchExpanded{height:32; padding:0 4px 0 0;
    // border:0.5px solid border-l4; border-radius:var(--dsw-radius-md)}` + `:has(.searchExpanded){gap:0}`。
    // 32 高字段由 WorkspaceTree 的 36 高 `.sectionHeader` 包裹（:66-79 align-items:center）垂直居中。
    // 左侧 9 是 `.searchButton`(28×32) 内 11px 图标居中位；清除钮 24×24 已对齐 `.clearButton`。
    .width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private WorkspaceTree() {
    if (this.searchOpen) {
      // WebUI WorkspaceBrowser.module.css:66-79 `.sectionHeader` 恒 36 高（`--workspace-toolbar-height`）、
      // `align-items:center`，收起的搜索钮与展开的 32 高 `.searchExpanded` 都在同一 36 高 header 内居中
      // （关闭态 :12072 同为 h36 + margin-top 8）；不再直接渲染 32 高字段，避免列表上移 4vp。
      Row() {
        this.WorkspaceSearchField()
      }
      .width('100%').height(36).margin({ top: 8 }).padding({ left: 4, right: 4 })
      .alignItems(VerticalAlign.Center)
    } else {
      // WebUI WorkspaceBrowser.module.css:66-79 `.sectionHeader{gap:4px}`、:93-110 标题不另设色，
      // 由 :78 的 label-tertiary 承担；:140-145 `.headerActions{gap:4px}`。
      Row({ space: 4 }) {
        Text(this.sidebarGrouping === DesktopSessionGrouping.FLAT ? $r('app.string.desktop_sidebar_sessions') :
          $r('app.string.desktop_experiment_workspaces'))
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_tertiary')).layoutWeight(1)
        this.WorkspaceSearchButton()
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_sliders_two_outline')).width(16).height(16)
            .supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
        }.key('desktopWorkspaceArchiveFilter').width(28).height(28).padding(0).borderRadius(8)
          .backgroundColor(this.chromeHoverFill('workspaceFilter')).hoverEffect(HoverEffect.None)
          .focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText($r('app.string.desktop_dock_view_options')).enabled(this.ready)
          .onHover((hovered: boolean): void => { this.chromeHover('workspaceFilter', hovered); })
          .bindMenu(this.SidebarViewMenu, this.sidebarViewMenuOptions())
        if (this.directoryAccessGranted || this.externalDirectoryAvailable()) {
          Row() {
            this.IconButton($r('app.media.dsh_reference_menu_plus'), $r('app.string.desktop_experiment_add_workspace'),
              (): void => { this.requestWorkspaceAdd(); })
          }.width(28).height(28)
        }
      }
      // WebUI WorkspaceBrowser.module.css:88-91 非 rail 且未展开搜索：`.sectionHeader{margin-right:-4px; padding-right:1px}`。
      // 右侧外扩 4vp 并左对齐（`margin.right:-4` 抵消占位），保留左侧起点、36 高与 top 8，不缩窄整条标题文字区。
      .width('calc(100% + 4vp)').height(36).padding({ left: 11, right: 1 }).margin({ top: 8, right: -4 })
      .alignSelf(ItemAlign.Start)
    }
    if (this.ready && this.query.trim().length > 0) {
      DesktopWorkspaceSearchResults({ host: this.data?.actions, query: this.query, sessions: this.sessionSummaries,
        hoverPointer: this.hoverPointer, keyboardModality: this.keyboardModality,
        groups: this.groups, archiveFilter: this.archiveFilter, archivedIds: Array.from(this.archivedIds),
        selectedId: this.panel === 'session' ? this.sessionId : '',
        pendingStates: this.sidebarPending, runningChildren: this.runningSidebarChildren, unreadStates: this.unreadSessions,
        restoreEnabled: !this.workspaceBusy,
        restoreAllowedIds: Array.from(this.archivedIds).filter((id: string): boolean =>
          this.sessionRowActionAllowed(id, WORKSPACE_UNARCHIVE_SESSION_ENDPOINT)),
        onOpen: (id: string): void => { this.openSearchResult(id); },
        onRestore: (id: string): void => { this.restoreSession(id); } })
    } else {
      // WebUI 的会话行是 32 高、行间 margin-top 2（WorkspaceBrowser.module.css:396-400、Rows.module.css:112-116）。
      List({ space: 2 }) {
        if (this.ready && this.sidebarGrouping === DesktopSessionGrouping.FLAT) {
          LazyForEach(this.flatSessions, (row: DesktopFlatSessionRow): void => {
            ListItem() { this.SessionRow('', 0, row.session, row.archived) }
          }, (row: DesktopFlatSessionRow): string => row.key)
        } else {
          this.SidebarSectionRows()
        }
        if (this.ready && this.visibleGroups.length === 0) {
          ListItem() {
            Column({ space: 8 }) {
              Image($r('app.media.dsh_file_folder')).width(24).height(24).supportSvg2(true)
              if (!this.query && this.archiveFilter === DesktopArchiveFilter.ONLY) {
                Text(this.menuLabels().archivedSessionsEmpty).fontSize(14).fontColor($r('sys.color.font_secondary'))
                Button(this.menuLabels().viewOtherSessions, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                  .focusOnTouch(false).focusBox(desktopFocusBox())
                  .onClick((): void => { this.setArchiveFilter(DesktopArchiveFilter.HIDE); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
              } else {
                Text(this.query.length > 0 ? $r('app.string.desktop_experiment_search_empty') :
                  $r('app.string.desktop_experiment_empty')).fontSize(14).fontColor($r('sys.color.font_secondary'))
              }
            }
            .width('100%').padding({ top: 36, bottom: 24 })
          }
        }
      }
      .fadingEdge(true)
      // WorkspaceBrowser.module.css 的右侧负边距与滚动条槽合计让行尾多出 5vp。
      .width('calc(100% + 5vp)').margin({ right: -5 }).layoutWeight(1).scrollBar(BarState.Auto).maintainVisibleContentPosition(true)
      .enableScrollInteraction(this.sessionDrag === undefined && !this.workspaceDragId)
      .onAreaChange((_, area: Area): void => {
        this.sidebarListBounds = area;
        if (Number(area.width) > 0) { this.noteSeedWorkspaceFrame(); }
      })
      .onVisibleAreaChange([0], (visible: boolean): void => this.markSidebarVisible(visible))
      if (!this.ready && (this.error || this.hostError)) {
        Text(this.error || this.hostError).width('100%').padding({ left: 8, right: 8, top: 12 })
          .fontSize(13).fontColor($r('sys.color.font_secondary'))
        if (this.error && this.hostUrl) {
          this.SidebarShortcut($r('app.media.dsh_browser_refresh_outline'), $r('app.string.desktop_experiment_retry'),
            (): void => this.onHostChanged(), 'navRetry')
        }
      }
    }
  }

  /** The section body is shared: the host list and the seed list render through it. */
  @Builder
  private SidebarSectionRows() {
    // 分组表必须在 @Builder **内部**现读 this 的状态，不能当值参数传进来：
    // ArkUI 的 @Builder 值参数只在首次调用时被捕获，之后即使父组件重建、新数组里多出
    // 一行也不会刷新 —— 现象是新建工作区 / 新建会话后，侧栏一直停在旧列表上，重启才出现
    // （2026-12-08 真机定位：visibleGroups=6，侧栏仍只渲染 5 行）。
    ForEach(this.ready ? this.sidebarSections() : this.seedSidebarSections(),
      (section: DesktopSidebarSection): void => {
      if (section.header) {
        ListItem() { this.WorkspaceRow(this.sidebarSectionGroup(section), section.depth) }
          .onAppear((): void => { this.noteSeedWorkspaceFrame(); this.markSidebarVisible(true); })
      } else {
        ForEach(this.sidebarSectionSessions(section), (session: SessionListItem): void => {
          ListItem() {
            this.SessionRow(section.group.id, section.depth, session, this.archivedIds.has(session.id))
          }
        }, (session: SessionListItem): string => session.id)
        if (this.ready && this.showSidebarOverflow(this.sidebarSectionGroup(section))) {
          ListItem() {
            Button(this.sidebarOverflowLabel(this.sidebarSectionGroup(section)),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopSidebarOverflow-' + section.group.id).width('100%').height(30)
              .padding({ left: 24 + Math.min(7, section.depth) * 12, right: 8 }).align(Alignment.Start)
              .fontSize(12).fontColor($r('sys.color.font_secondary')).focusOnTouch(false).focusBox(desktopFocusBox())
              .onClick((): void => { this.toggleSidebarOverflow(this.sidebarSectionGroup(section)); })
              .onAreaChange((_, area: Area): void => { this.sidebarOverflowBounds.set(section.group.id, area); })
              .onDisAppear((): void => { this.sidebarOverflowBounds.delete(section.group.id); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
          }
        }
      }
    }, (section: DesktopSidebarSection): string => this.sidebarSectionKey(section))
  }

  @Builder
  private SidebarSkinCorner(x: number, y: number) {
    Column()
      .width(62).height(62)
      .backgroundImage(this.skinArtwork().corner)
      .backgroundImageSize({ width: 130, height: 130 })
      .backgroundImagePosition(Alignment.TopEnd)
      .clip(true).scale({ x: x, y: y })
      .hitTestBehavior(HitTestMode.None)
      .accessibilityLevel('no-hide-descendants')
  }

  @Builder
  private SidebarSkinCorners() {
    Column() {
      Row() {
        this.SidebarSkinCorner(-1, 1)
        Blank()
        this.SidebarSkinCorner(1, 1)
      }.width('100%')
      Blank()
      Row() {
        this.SidebarSkinCorner(-1, -1)
        Blank()
        this.SidebarSkinCorner(1, -1)
      }.width('100%')
    }.width('100%').height('100%').padding(1).opacity(0.56)
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }

  @Builder
  private SidebarSkinSwag() {
    Stack({ alignContent: Alignment.TopStart }) {
      Image(this.skinArtwork().swag)
        .width('105%').height('100%').objectFit(ImageFit.Fill).draggable(false)
        .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
    }.width('100%').height(Math.max(54, Math.min(this.sidebarTrackWidth * 0.2575, 94)))
      .clip(true).opacity(0.68).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }

  @Builder
  private Sidebar() {
    Stack({ alignContent: Alignment.BottomStart }) {
      if (!this.sidebarCollapsed && !this.sidebarFading && this.skinArtwork().corner.length > 0) {
        this.SidebarSkinCorners()
      }
      // 根 `sidebar` 槽投影：命中时才挂这一份，且只有**实测就绪**才把原生侧栏淡出、由根投影
      // 承接整列；加载中 / 失败一律回原生侧栏（不拦截任何原生内容，也不清空侧栏）。
      Stack({ alignContent: Alignment.TopStart }) {
        Column() { this.SidebarContent() }
          .width('100%').height('100%')
          .opacity(this.sidebarRootSlotReady ? 0 : 1)
          .hitTestBehavior(this.sidebarRootSlotReady ? HitTestMode.None : HitTestMode.Default)
          // R31-1（K24-02）：根槽接管后原生侧栏只剩透明隐藏：同步退出焦点 / Tab / 读屏树
          // （不用 enabled(false) 冻结任何真实 ArkWeb；根槽未就绪即恢复原生侧栏可交互）。
          .focusable(!this.sidebarRootSlotReady)
          .tabIndex(this.sidebarRootSlotReady ? -1 : 0)
          .accessibilityLevel(this.sidebarRootSlotReady ? 'no-hide-descendants' : 'auto')
        if (this.sidebarSlotHit('sidebar')) {
          DesktopSidebarSlotMount({
            launchUrl: this.hostUrl,
            slotId: 'sidebar',
            compact: this.sidebarCollapsed,
            onSlotReady: (ready: boolean): void => {
              if (this.sidebarRootSlotReady !== ready) { this.sidebarRootSlotReady = ready; }
            }
          })
        }
      }.width('100%').height('100%')
      Text('').width(1).height(1).position({ x: 0, y: 0 })
        .id('desktopSidebarNativeMenuAnchor').accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
        .onAreaChange((_previous: Area, area: Area): void => { this.sidebarSessionMenuOrigin = area; })
        .bindPopup(this.sidebarRowContext !== undefined && !this.sidebarRowContext.workspace, this.sidebarApplicationsPopup())
      if (!this.sidebarCollapsed && this.pageVisible && this.accountNoticesWindowShown &&
        this.accountDialog < 0 && this.accountNotices.length > 0) {
        Column() {
          ForEach(this.accountNotices.slice(0, 1), (notice: DesktopAccountNotice): void => {
            DesktopAccountNoticeCard({ notice: this.accountNotices[0]?.id === notice.id ? this.accountNotices[0] : notice,
              behind: this.accountNotices.length - 1,
              copyHeight: Math.max(80, this.workbenchHeight * 0.4),
              onDisplayed: (id: string): void => {
                if (this.pageVisible && this.accountNoticesWindowShown && this.accountDialog < 0) {
                  this.data?.accountNotices.reportDisplayed(id);
                }
              },
              onAccount: (id: string): void => {
                if (this.data?.accountNotices.openAccount(id)) { this.openSettings('account'); }
              },
              onDismiss: (id: string): void => { this.data?.accountNotices.dismiss(id); }
            })
          }, (notice: DesktopAccountNotice): string => notice.id)
        }.width(Math.min(280, this.sidebarWidth - 20)).margin({ left: 10, bottom: this.accountLauncherSignedIn ? 58 : 48 })
      }
    }.width(this.sidebarTrackWidth).height('100%')
      // 底色挂在轨道上：收起第二段内容已按 56vp 排版（比轨道窄），剩下这段仍要是侧栏色。
      .backgroundColor($r('app.color.workspace_sidebar'))
      // 收展动画期间内容是冻结宽度、比轨道宽：必须裁掉，否则会画到会话区上。
      .clip(true)
  }

  @Builder
  private SidebarResizeHandle() {
    Stack() {
      // WebUI AppFrame.module.css:65 `.sidebar{border-right:.5px solid border-l3}`（16% 白）。
      Divider().vertical(true).height('100%').color($r('app.color.desktop_chrome_divider'))
    }.key('desktopSidebarResize')
      .width(this.sidebarHandleWidth).height('100%')
      .enabled(this.sidebarHandleWidth > 0)
      .hitTestBehavior(this.sidebarHandleWidth > 0 ? HitTestMode.Default : HitTestMode.None)
      .backgroundColor(this.sidebarGripHover ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilityText($r('app.string.desktop_sidebar_resize'))
      .onHover((hover: boolean): void => {
        this.hoverTransition((): void => { this.sidebarGripHover = hover; });
      })
      .gesture(PanGesture({ direction: PanDirection.Horizontal, distance: 1 })
        .onActionStart((): void => { this.startSidebarResize(); })
        .onActionUpdate((event: GestureEvent): void => { this.updateSidebarResize(event.offsetX); })
        .onActionEnd((): void => { this.finishSidebarResize(true); })
        .onActionCancel((): void => { this.finishSidebarResize(false); })).hoverEffect(HoverEffect.None)
  }

  /**
   * 单个侧栏槽位的投影落点：只有预检命中时才创建 ArkWeb。
   *
   * `slotId` / `compact` / `flowSpacing` 都是**调用点的常量**（不是状态）；命中与否才是 @State，
   * 未命中时这里连组件都不实例化。所有侧栏位置共用这一支落点，不按位置各挂一个 WebView。
   *
   * 【flowSpacing 为什么显式传】落在 `Column({ space: 0 })` 里的调用点（与相邻稳定节点共用
   * 无行距容器）传 true：空槽位必须 0 高 0 间距、不占位，实测到内容后由
   * `DesktopSidebarSlotMount` 自己补出那 2vp，行距只在内容真正显露时出现；落在
   * `space: 2` 容器里的调用点传 false，避免叠加成双倍行距。调用方必须显式给 true / false，
   * 不允许依赖默认值，也不允许再复制一份落点。
   */
  @Builder
  private SidebarSlotProjection(slotId: string, compact: boolean, flowSpacing: boolean) {
    if (this.hostUrl.length > 0 && this.sidebarSlotHit(slotId)) {
      DesktopSidebarSlotMount({
        onPickWorkspaceDirectory: (): Promise<string> => this.pickPluginWorkspaceDirectory(),
        launchUrl: this.hostUrl, slotId: slotId, compact: compact, flowSpacing: flowSpacing
      }) {
        if (slotId === 'sidebar.session.action') {
          this.SidebarNewSession()
        } else if (slotId === 'sidebar.settings') {
          this.SidebarShortcut($r('app.media.dsh_settings_trigger'), $r('app.string.desktop_workspace_settings'),
            (): void => { this.openSettings(); }, 'navSettings')
        } else if (slotId === 'sidebar.workspaces') {
          Column({ space: 2 }) {
            this.WorkspaceTree()
          }.width('100%').height('100%')
        }
      }
    }
  }

  /**
   * 原生插件入口（行高 / 3vp 绘制内缩 / 文案节奏与 WebUI `.panelRow` 一致）。
   * 单独成 Builder 只为让它能和待探测的可选项同处一个无行距容器，属性与顺序逐字未变。
   */
  @Builder
  private SidebarPluginLauncher() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.SidebarIconLabel($r('app.media.dsh_plugin_pinwheel_outline'), $r('app.string.desktop_experiment_plugins'))
    }.key('desktopSidebarPluginLauncher').height(this.sidebarCollapsed ? 36 : 32)
      .borderRadius(12)
      // WebUI SidebarRoot.module.css:749-767 `.panelRow`：3vp paint inset + padding 9；
      // hover/选中都用 interactive-bg-hover 底色（:769-773）。
      .width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
      .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
      .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 9 })
      .align(this.sidebarCollapsed ? Alignment.Center : Alignment.Start)
      .backgroundColor(this.panel === 'plugins' ? $r('app.color.desktop_surface_hover') : this.chromeHoverFill('navPlugins'))
      .hoverEffect(HoverEffect.None)
      .accessibilityText($r('app.string.desktop_experiment_plugins')).accessibilitySelected(this.panel === 'plugins')
      .enabled(!this.switching).focusOnTouch(false).focusBox(desktopFocusBox()).onClick((): void => { this.openPlugins(); })
      .onHover((hovered: boolean): void => {
        this.chromeHover('navPlugins', hovered);
        // 上游 PanelRow 提示在展开态（wide）禁用；收起态轨道按钮才出泡。
        if (this.sidebarCollapsed) {
          this.armChromeTip('navPlugins', $r('app.string.desktop_experiment_plugins'), hovered);
        } else {
          this.releaseChromeTip('navPlugins');
        }
      })
      .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'navPlugins', {
        builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
        focusable: false, mask: false, autoCancel: false,
        systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
        onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('navPlugins'); } }
      })
  }


  /**
   * 逐会话行槽位的投影落点：必须带**本行那个真实 sessionId**。
   *
   * 【为什么单独一支】`sidebar.workspaces.session.row.action` 等 row 槽位在原版页面上
   * **每行一份**锚点，只按槽名扫描必然歧义；行身份由这里的 sessionId 提供，页面只在
   * `[data-row-key="session:<id>"]` 那一行里取锚点，取不到就报未就绪（不回退到别的行）。
   * `slotId` 由调用点显式传入（action / leading / trailing 共用这一支落点，不另起 WebView）；
   * `widthVp` 把这块 ArkWeb 收成一格，动作条按内容宽度画在这一格里，不吃掉整行宽度。
   */
  @Builder
  private SidebarRowSlotProjection(sessionId: string, slotId: string, widthVp: number) {
    if (sessionId.length > 0 && slotId.length > 0 && this.hostUrl.length > 0 &&
      this.sidebarSlotHit(slotId)) {
      DesktopSidebarSlotMount({
        launchUrl: this.hostUrl,
        slotId: slotId,
        slotSessionId: sessionId,
        compact: true,
        widthVp: widthVp
      })
    }
  }

  /**
   * 面板行：行本身由设置快照的 `sidebarPanelSlots` 提供（不做启发式拼装），每行只在对应命中
   * 时按 `panelId` 挂真实图标 / 尾部投影；点击仍走原生入口打开该面板（不交给页面）。
   */
  @Builder
  private SidebarPanelSlotRows() {
    Column({ space: this.sidebarCollapsed ? 12 : 2 }) {
      ForEach(this.sidebarRows(), (panel: DesktopNativeSidebarPanelSlot): void => {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            if (panel.icon && this.sidebarPanelSlotHit('sidebar.panel.icon', panel.panelId)) {
              DesktopSidebarSlotMount({ launchUrl: this.hostUrl, slotId: 'sidebar.panel.icon',
                slotPanelId: panel.panelId, compact: true, widthVp: this.sidebarCollapsed ? 18 : 16 })
            } else if (panel.panelId === 'dshm-device-control' || panel.panelId === 'dshm-floating-ball') {
              // Glyphs from the two built-in DSHM panel registrations. No icon WebView is needed.
              Text(panel.panelId === 'dshm-device-control' ? '◎' : '◉').fontSize(this.sidebarCollapsed ? 18 : 16)
                .width(this.sidebarCollapsed ? 18 : 16).textAlign(TextAlign.Center).accessibilityLevel('no')
                .fontColor($r('app.color.desktop_surface_label_primary'))
            }
            if (!this.sidebarCollapsed) {
              Text(panel.label).layoutWeight(1).maxLines(1).fontFamily(this.typography.textFamily)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).fontSize(Fs.SECONDARY)
                .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
            }
            if (panel.trailing && this.sidebarPanelSlotHit('sidebar.panel.trailing', panel.panelId)) {
              DesktopSidebarSlotMount({ launchUrl: this.hostUrl, slotId: 'sidebar.panel.trailing',
                slotPanelId: panel.panelId, compact: true, widthVp: 20 })
            }
          }.width('100%').alignItems(VerticalAlign.Center)
            .justifyContent(this.sidebarCollapsed ? FlexAlign.Center : FlexAlign.Start)
        }.width(this.sidebarCollapsed ? '100%' : 'calc(100% - 6vp)')
          .height(this.sidebarCollapsed ? 36 : 32)
          .margin({ left: this.sidebarCollapsed ? 0 : 3, right: this.sidebarCollapsed ? 0 : 3 })
          .padding({ left: this.sidebarCollapsed ? 0 : 9, right: this.sidebarCollapsed ? 0 : 9 })
          .borderRadius(Radius.M).clip(true).hoverEffect(HoverEffect.None)
          .backgroundColor(this.sidebarPanelActive(panel.panelId) || (this.keyboardModality && this.focusedPanelRow === panel.panelId) ?
            $r('app.color.desktop_surface_hover') : this.chromeHoverFill('panel:' + panel.panelId))
          .onHover((over: boolean): void => {
            this.chromeHover('panel:' + panel.panelId, over);
            // 上游 PanelRow 提示在展开态（wide）禁用；收起态轨道按钮才出泡。
            if (this.sidebarCollapsed) {
              this.armChromeTip('panel:' + panel.panelId, panel.label, over);
            } else {
              this.releaseChromeTip('panel:' + panel.panelId);
            }
          })
          .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.switching)
          .onFocus((): void => { this.focusedPanelRow = panel.panelId; })
          .onBlur((): void => { if (this.focusedPanelRow === panel.panelId) { this.focusedPanelRow = ''; } })
          .accessibilityText(panel.label).accessibilitySelected(this.sidebarPanelActive(panel.panelId))
          .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'panel:' + panel.panelId, {
            builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
            focusable: false, mask: false, autoCancel: false,
            systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
            onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('panel:' + panel.panelId); } }
          })
          .onClick(this.sidebarPanelAction(panel.panelId, this.data))
      }, (panel: DesktopNativeSidebarPanelSlot): string =>
        JSON.stringify([panel.panelId, panel.label, panel.icon ? '1' : '0', panel.trailing ? '1' : '0']))
    }.width('100%')
  }

  @Builder
  private SidebarContent() {
    // 外层只承载 56vp 轨道底色与内边距（收起态 10 + 内容 36 + 10），内层内容整体做
    // 淡出 / 淡入与轨道入场位移，所以 opacity 不会把侧栏底色一起淡掉，translate 也不会撑宽布局。
    Column() {
      Column({ space: this.sidebarCollapsed ? 12 : 2 }) {
        // SidebarRoot on HarmonyOS has no Windows title bar. WebBrand controls the wordmark.
        Column({ space: this.sidebarCollapsed ? 12 : 0 }) {
          Row({ space: 8 }) {
            if (!this.sidebarCollapsed) {
              // 原版 `sidebar.brand.mark` 有第三方注册时，优先露出原版锚点内容；否则保持原生图标。
              if (this.sidebarSlotHit('sidebar.brand.mark')) {
                Column() { this.SidebarSlotProjection('sidebar.brand.mark', true, false) }.width(24)
              } else {
                Image($r('app.media.logo_dark')).width(24).height(24).objectFit(ImageFit.Contain)
              }
              // 原版 `sidebar.brand.name` 有第三方注册时同理：内容与原版 DOM 原位一致。
              if (this.sidebarSlotHit('sidebar.brand.name')) {
                Column() { this.SidebarSlotProjection('sidebar.brand.name', true, false) }.layoutWeight(1)
              } else {
                Text($r('app.string.EntryAbility_label')).fontSize(Fs.SUBHEAD).fontWeight(650).lineHeight(Fs.SUBHEAD).letterSpacing(0.4)
                  .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
              }
            }
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image($r('app.media.sidebar_toggle')).width(this.sidebarCollapsed ? 18 : 16).height(this.sidebarCollapsed ? 18 : 16)
                .colorFilter(this.sidebarCollapsed ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
                .accessibilityLevel('no')
            }
            .width(this.sidebarCollapsed ? 36 : 28).height(this.sidebarCollapsed ? 36 : 28)
            .padding(0)
            .borderRadius(this.sidebarCollapsed ? 12 : 8)
            // WebUI 侧栏折叠钮的 hover 是 `interactive-bg-hover` 的薄纱（SidebarRoot.module.css:367-371），
            // 不是系统灰高亮；收起/展开两档同一套 wash。
            .backgroundColor(this.chromeHoverFill('sidebarToggle')).focusOnTouch(false).focusBox(desktopFocusBox())
            .onHover((hovered: boolean): void => {
              this.chromeHover('sidebarToggle', hovered);
              this.armChromeTip('sidebarToggle', this.sidebarCollapsed ? $r('app.string.desktop_experiment_expand_sidebar') :
                $r('app.string.desktop_experiment_collapse_sidebar'), hovered, DesktopShortcut.LEFT_SIDEBAR);
            })
            .accessibilityText(this.sidebarCollapsed ? $r('app.string.desktop_experiment_expand_sidebar') :
              $r('app.string.desktop_experiment_collapse_sidebar'))
            .onClick((): void => { this.toggleSidebar(); }).hoverEffect(HoverEffect.None)
            .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'sidebarToggle', {
              builder: this.ChromeTip(), placement: Placement.Right, targetSpace: 6, enableArrow: false,
              focusable: false, mask: false, autoCancel: false,
              systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
              onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('sidebarToggle'); } }
            })
          }
          .width('100%').height(this.sidebarCollapsed ? 36 : 60).padding({ left: this.sidebarCollapsed ? 0 : 8 })
          .justifyContent(this.sidebarCollapsed ? FlexAlign.Center : FlexAlign.Start)
          .alignItems(this.sidebarCollapsed ? VerticalAlign.Top : VerticalAlign.Center)
          // 原版 `sidebar.toggle.badge`：只有第三方注册时才露出，未注册不占位、不遮挡折叠钮。
          if (this.sidebarSlotHit('sidebar.toggle.badge')) {
            this.SidebarSlotProjection('sidebar.toggle.badge', true, false)
          }
          // newSessionRow 6vp + scrollRegion 4vp + scrollArea 8vp includes the parent’s 2vp gap.
          // 真实投影量出高度才接管新建会话行。
          if (this.sidebarSlotHit('sidebar.session.action')) {
            this.SidebarSlotProjection('sidebar.session.action', false, false)
          } else {
            this.SidebarNewSession()
          }
        }.width('100%').margin({ bottom: this.sidebarCollapsed ? 0 : 16 })
        // Panel actions are independent of the per-row icon and trailing projections.
        // Keep optional probes next to the launcher without contributing layout space until measured.
        Column({ space: 0 }) {
          if (!this.sidebarPanelSlots.some((panel: DesktopNativeSidebarPanelSlot): boolean => panel.icon || panel.trailing)) {
            if (this.sidebarSlotHit('sidebar.panellist')) {
              this.SidebarSlotProjection('sidebar.panellist', this.sidebarCollapsed, true)
            }
            if (this.sidebarSlotHit('sidebar.panellist.trailing')) {
              this.SidebarSlotProjection('sidebar.panellist.trailing', this.sidebarCollapsed, true)
            }
          }
          if (this.sidebarSlotHit('sidebar.panellist.actions')) {
            this.SidebarSlotProjection('sidebar.panellist.actions', this.sidebarCollapsed, true)
          }
          this.SidebarPluginLauncher()
        }.width('100%')
        if (this.sidebarRows().length > 0) { this.SidebarPanelSlotRows() }
        else if (this.startupPanelCount > 0 && !this.sidebarCollapsed) {
          // 32vp 行 + 2vp 行距。外层 Column 已贡献了其中一处间距。
          Column().height(this.startupPanelCount * 34 - 2).width('100%')
            .focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        }
        if (this.scheduleLauncherPinned) { this.SidebarScheduleLauncher() }
        if (this.sidebarSlotHit('sidebar.settings')) {
          // 原版 `sidebar.settings` 有第三方注册时，由原版锚点内容承接设置入口。
          this.SidebarSlotProjection('sidebar.settings', this.sidebarCollapsed, false)
        }
        this.SidebarPanelMenu()
        if (this.securityHealthy && this.authenticatedLocalOwner() && !this.sidebarRootSlotReady) {
          this.SidebarSecurityCenter()
        } else if (this.startupOwnerPending && !this.sidebarCollapsed && !this.sidebarRootSlotReady) {
          // 本机所有者校验独立于面板清单。只占 36vp 加 2vp 上边距，不能提前创建按钮。
          Column().height(38).width('100%').focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        }
        if (!this.sidebarCollapsed) {
          if (this.sidebarSlotHit('sidebar.workspaces')) {
            // 保持原生列表原有的剩余空间，避免探测期间下方入口移到侧栏顶部。
            Column() {
              this.SidebarSlotProjection('sidebar.workspaces', false, false)
            }.width('100%').layoutWeight(1).clip(true)
          } else {
            // 目录流是原版浏览区里的按需浮层：关闭时原版锚点自然为 0 高，不遮挡原生树。
            if (this.sidebarSlotHit('sidebar.workspaces.directoryFlow')) {
              this.SidebarSlotProjection('sidebar.workspaces.directoryFlow', false, false)
            }
            this.WorkspaceTree()
          }
        } else {
          this.WorkspaceSearchButton()
          Blank()
        }
        if (this.ready && this.data !== undefined) {
          DesktopCordisControl({
            runtime: this.data.cordis, sessionId: this.sessionId, collapsed: this.sidebarCollapsed,
            viewportWidth: this.workbenchWidth, viewportHeight: this.workbenchHeight,
            requestedRestore: this.cordisRestore,
            onRestoreConsumed: (id: number): void => {
              if (this.cordisRestore?.id === id) { this.cordisRestore = undefined; }
            },
            onWeb: (session: string, location: DesktopCordisWebLocation): void => {
              this.openCordisPage(session, location);
            }
          })
        }
        if (!this.sidebarCollapsed && !this.sidebarFading && this.skinArtwork().swag.length > 0) {
          this.SidebarSkinSwag()
        }
        // 页脚投影占位：给账号行之上让出实测高度，投影层本身绝对定位在这一段里。
        if (!this.sidebarCollapsed && this.sidebarFooterHeight > 0) {
          Blank().height(this.sidebarFooterHeight)
        }
        this.SidebarAccountMenu()
      }
      .width('100%')
      .height('100%')
      .opacity(this.sidebarFading ? 0 : 1)
      // 位移无条件挂上：展开态与稳定收起态都归 0，只有落布局点时在不可见状态下预置到 49，
      // 下一帧再动画回 0；这样 49px 入场不会在宽度过渡里被提前吃掉。
      .translate({ x: this.sidebarRailLift })
    }
    .width(this.sidebarContentLayoutWidth()).height('100%')
    .padding({ top: this.sidebarCollapsed ? 18 : 6, bottom: 6,
      left: this.sidebarCollapsed ? 10 : 8, right: this.sidebarCollapsed ? 10 : 8 })
    // WebUI AppFrame.module.css:49-51 Windows 标题栏档 `sidebarCol{border-right:none}`：桌面外壳不画侧栏右边线，
    // 展开态的 1px 分隔由 SidebarResizeHandle 的 Divider 承担。
  }

  /** R26-3：主区 Host 结构 prop 的原始引用桥（仅返回 Workspace build 时刷新的缓存/字段，live 拍不跑派生）。 */
  private mainPaneBridge(): DesktopMainPaneBridge {
    const cached = this.mainPaneBridgeCache;
    if (cached !== undefined) { return cached; }
    const bridge: DesktopMainPaneBridge = {
      snapshot: (): DesktopConversationSnapshot | undefined => this.mainPaneSnapshotCache,
      title: (): ResourceStr => this.mainPaneTitleCache,
      sessionTitleActions: (): MenuElement[] => this.mainPaneTitleActionsCache,
      sessionOpenInApp: (): DesktopOpenInAppMenu | undefined => this.mainPaneOpenInAppCache,
      sessionSummaries: (): SessionListItem[] => this.sessionSummaries,
      interactions: (): DesktopInteraction[] => this.interactions,
      draft: (): DesktopComposerDraft => this.mainPaneDraftCache,
      attachments: (): DesktopDraftAttachment[] => this.attachments,
      referenceOffer: (): DesktopFileReferenceOffer | undefined => this.referenceOffer,
      typography: (): DesktopTypography => this.typography,
      userSlotProjection: (): DesktopUserSlotProjection | undefined => this.pluginShellUserProjection,
      host: (): DesktopHostActions | undefined => this.data?.actions,
      cordis: (): DesktopCordisRuntime | undefined => this.data?.cordis,
      replyMedia: (): DesktopReplyMedia => this.replyMedia,
      scheduleCatalog: (): DesktopScheduleCatalog | undefined => this.data?.scheduleCatalog
    };
    this.mainPaneBridgeCache = bridge;
    return bridge;
  }

  /** R26-3：实例级单例 handlers（只在首次 build 创建一次；回调执行时读取当前 Workspace 状态）。 */
  private mainPaneHandlers(): DesktopMainPaneHandlers {
    const cached = this.mainPaneHandlersCache;
    if (cached !== undefined) { return cached; }
    const handlers: DesktopMainPaneHandlers = {
      onPickWorkspaceDirectory: (): Promise<string> => this.pickPluginWorkspaceDirectory(),
      onSessionPanelBackChanged: (dismiss: (() => void) | undefined): void => { this.sessionPanelBack = dismiss; },
      onScheduleTask: (taskId: string): void => { this.openScheduleTask(taskId); },
      onHeroWorkspacePick: (id: string): void => { this.pickHeroWorkspace(id); },
      onHeroWorkspaceAdd: (): void => { this.addHeroWorkspace(); },
      onHeroOptions: (sessionId: string): void => { this.openHeroOptions(sessionId); },
      onAssistantActions: (sessionId: string, messageId: string, turn: number,
        endSeq: number): void => {
        this.openAssistantActions(sessionId, messageId, turn, endSeq);
      },
      onOriginalAssistantRender: (sessionId: string, messageId: string, turn: number,
        endSeq: number): void => {
        this.onOriginalAssistantRender(sessionId, messageId, turn, endSeq);
      },
      onOriginalUserSlot: (sessionId: string, mode: string, messageId: string, turn: number,
        seq: number): void => {
        this.onOriginalUserSlot(sessionId, mode, messageId, turn, seq);
      },
      onTranscriptScroll: (): void => { this.refreshUserSlotAnchor(); },
      onOriginalActionCard: (sessionId: string, messageId: string, turn: number,
        endSeq: number, cardId: string): void => {
        this.openAssistantActions(sessionId, messageId, turn, endSeq, cardId);
      },
      onTimelineReceipt: (owner: string, tree: string, task: string): void => {
        this.requestTimeline(owner, tree, task);
      },
      onTranscriptAnchor: (first: number, count: number): void => {
        this.transcriptAnchorFirst = first;
        this.transcriptAnchorCount = count;
      },
      onTranscriptRestored: (): void => { this.webScrollRestoreRatio = -1; },
      onSubagent: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
        this.openSubagent(entry, parents);
      },
      onSubagentAside: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
        this.openSubagent(entry, parents, true);
      },
      onSubagentParent: (child: DesktopSubagentEntry): void => { this.openSubagentParent(child); },
      onDecision: (id: string, allow: boolean): void => { this.data?.interactions.approve(id, allow); },
      onAnswer: (id: string, answers: DesktopQuestionAnswer[]): void => {
        this.data?.interactions.answer(id, answers);
      },
      onQuestionProgress: (id: string, progress: DesktopQuestionProgress, engage: boolean): void => {
        this.data?.interactions.saveQuestion(id, progress, engage);
      },
      onQuestionHold: (id: string): void => { this.data?.interactions.holdQuestion(id); },
      onQuestionFocus: (id: string, focused: boolean): void => {
        this.data?.interactions.setQuestionFocus(id, focused);
      },
      onQuestionClose: (id: string): void => { this.data?.interactions.closeQuestion(id); },
      onQuestionResume: (id: string): void => { this.data?.interactions.reopenQuestion(id); },
      onPlanDecision: (id: string, approve: boolean): void => {
        const interactions = this.data?.interactions;
        if (interactions !== undefined) {
          if (approve) { interactions.approvePlanReview(id); }
          else { interactions.dismissPlanReview(id); }
        }
      },
      onExitPlanMode: (id: string): Promise<string> => this.pageActive && id === this.sessionId ?
        this.data?.conversation.exitPlanMode(id) ?? Promise.resolve('') : Promise.resolve(''),
      onTeamMode: (id: string, enabled: boolean): Promise<string> =>
        this.data?.conversation.setTeamMode(id, enabled) ??
          Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))),
      onGoalAction: (action: DesktopGoalAction, ref: DesktopGoalRef, objective: string): Promise<string> => {
        const conversation = this.data?.conversation;
        return conversation === undefined ? Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))) : this.chatAction(
          (id: string): Promise<string> => conversation.mutateGoal(id, action, ref, objective));
      },
      onPlanPreview: (plan: DesktopPlanDocument): void => { this.showPlan(plan); },
      onPlanReviewMounted: (id: string, plan: DesktopPlanDocument): void => {
        if (id === this.sessionId) { this.autoOpenPlanReview(id, plan); }
      },
      onOpenCompaction: (sequence: number, isCurrent: () => boolean): Promise<ResourceStr | undefined> =>
        this.openCompaction({ id: this.sessionId, subagent: this.chat?.subagent }, sequence, isCurrent),
      onBrowsePlugins: (): void => { this.openPlugins(); },
      onCreatePlugin: (): void => { this.createPluginDraft($r('app.string.desktop_plugin_prompt_conversation')); },
      onPlanResume: (id: string): void => { this.data?.interactions.reopenPlanReview(id); },
      onArtifactFile: (path: string, name: string): void => { this.showArtifact(path, name); },
      onReferenceFileAction: (action: DesktopReferenceAction, path: string, name: string): void => {
        this.referenceFileAction(action, path, name);
      },
      onArtifactAction: (path: string, name: string, reveal: boolean): void => { this.openArtifactAction(path, name, reveal); },
      onChanges: (target: DesktopChangeTarget): void => { this.showChanges(target); },
      onOpenPluginCommandMenu: (session: string, leading: boolean,
        apply: (kind: string, text: string, keepOpen: boolean) => boolean,
        restoreFocus: () => void, action: string): void => {
        this.openPluginCommandMenu(session, leading, apply, restoreFocus, action);
      },
      onAddAttachment: (): void => this.attachDocument(),
      onDropAttachments: (files: DesktopDroppedFiles): void => { this.attachDroppedFiles(files); },
      onPasteAttachments: (): void => { this.attachClipboard(); },
      onOpenImage: (row: DesktopMediaAttachment): void => { this.openImagePreview(row); },
      onLink: (href: string): void => this.openConversationLink(href),
      onRemoveAttachment: (receiptId: string): void => {
        this.setAttachments(this.sessionId, this.attachments.filter((file: DesktopDraftAttachment): boolean =>
          file.receiptId !== receiptId));
      },
      onSendCancel: (): void => this.cancelDraftSend(),
      composerActionAllowed: (session: string, endpoint: string): boolean =>
        this.mainPaneComposerActionAllowed(session, endpoint),
      onDraft: (session: string, value: DesktopComposerDraft): void => {
        this.mainPaneDraftWrite(session, value);
      },
      onSend: (alternateDelivery: boolean): void => this.sendMessage(alternateDelivery),
      onInputRightSubmit: (text: string, payloadJson?: string): boolean => this.sendComposerPayload(text, payloadJson),
      onQueueAction: (session: string, id: string, action: QueueActionBody): Promise<string> =>
        this.data?.conversation.updateQueue(session, id, action) ??
          Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))),
      onSteerQueue: (): void => {
        const conversation = this.data?.conversation;
        if (conversation !== undefined) { this.chatAction((id: string): Promise<string> => conversation.steerQueue(id)); }
      },
      onLoadModels: (refresh: boolean): void => { this.data?.conversation.loadModels(refresh); },
      onModelsSettings: (): void => { this.openSettings('settings.models'); },
      onPluginDetails: (name: string, title: string, description: string): void => {
        this.openPlugins(name, title, description);
      },
      onLoadCommands: (): void => { this.data?.conversation.loadCommands(this.sessionId); },
      onLoadSkills: (): void => { this.data?.conversation.loadSkills(this.sessionId); },
      onCommand: (name: string): Promise<string> => {
        const conversation = this.data?.conversation;
        return conversation === undefined ? Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))) : this.chatAction(
          (id: string): Promise<string> => conversation.runCommandChoice(id, name,
            (sessionId: string): Promise<string> => this.exportLog(sessionId)));
      },
      onSelectModel: (selection: ModelSelection): Promise<string> => {
        const conversation = this.data?.conversation;
        return conversation === undefined ? Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))) : this.chatAction(
          (id: string): Promise<string> => conversation.selectModel(id, selection));
      },
      onSlashPermission: (preset: string): Promise<string> => {
        const conversation = this.data?.conversation;
        return conversation === undefined ? Promise.resolve(this.localized($r('app.string.desktop_dock_chat_unavailable'))) : this.chatAction(
          (id: string): Promise<string> => conversation.selectPermission(id, preset));
      },
      onStop: (): void => { this.stopMessage(); },
      onContinue: (sequence: number): void => {
        const conversation = this.data?.conversation;
        if (conversation !== undefined && !this.draft.text.trim() && this.attachments.length === 0) {
          this.chatAction((id: string): Promise<string> => conversation.continueGeneration(id, sequence));
        }
      },
      onEarlier: (): void => this.data?.conversation.loadEarlier(),
      onWeb: (): void => { this.openWeb(false); },
      onCordisWeb: (location: DesktopCordisWebLocation): void => {
        this.openCordisPage(this.sessionId, location);
      },
      onFork: (id: string, atSeq: number): void => { this.forkFrom(id, atSeq); },
      onSessionFeedback: (sessionId: string): Promise<string> => this.openSessionFeedback(sessionId),
      onWarmFeedback: (sessionId: string): void => { this.data?.conversation.feedback.ensure(sessionId); },
      onReplyRating: (sessionId: string, messageId: string, rating: DesktopRating): Promise<DesktopRatingFailure> =>
        this.chooseReplyRating(sessionId, messageId, rating),
      onCopyTranscript: (): void => { this.copyTranscript(); },
      onExportLog: (sessionId: string): void => { this.exportHeaderLog(sessionId); },
      onTimelineDockToggle: (owner: string, tree: string): void => { this.toggleTimelineDock(owner, tree); },
      onTimelineDockRemove: (owner: string, tree: string): Promise<boolean> =>
        this.data?.conversation.removeTimelineDraft(owner, tree) ?? Promise.resolve(false),
      onTimeline: (): void => { this.showTimeline(true); },
      onRightDock: (): void => this.toggleRightDock(),
      onFiles: (): void => this.showWorkspaceFiles(true),
      onTerminal: (): void => this.showTerminal(false, true),
      onPermission: (preset: string): void => {
        const conversation = this.data?.conversation;
        if (conversation !== undefined) {
          this.chatAction((id: string): Promise<string> => conversation.selectPermission(id, preset));
        }
      }
    };
    this.mainPaneHandlersCache = handlers;
    return handlers;
  }

  /** R26-3：主区结构派生只在 Workspace build（结构变化）时计算并写入桥缓存；live 拍仅读缓存。 */
  private mainPaneSnapshot(): DesktopConversationSnapshot | undefined {
    const value = this.workbenchSnapshot();
    this.mainPaneSnapshotCache = value;
    return value;
  }

  private mainPaneTitle(): ResourceStr {
    const value: ResourceStr = this.workbenchTitle();
    this.mainPaneTitleCache = value;
    return value;
  }

  private mainPaneSessionTitleActions(): MenuElement[] {
    const value: MenuElement[] = this.workbenchSessionTitleActions();
    this.mainPaneTitleActionsCache = value;
    return value;
  }

  private mainPaneSessionOpenInApp(): DesktopOpenInAppMenu | undefined {
    const value = this.workbenchSessionOpenInApp();
    this.mainPaneOpenInAppCache = value;
    return value;
  }

  private mainPaneDraft(): DesktopComposerDraft {
    const value = this.workbenchDraft(this.workbenchSessionId());
    this.mainPaneDraftCache = value;
    return value;
  }

  private mainPaneComposerSkinLace(): string {
    const value: string = this.skinArtwork().composerLace;
    this.mainPaneSkinLaceCache = value;
    return value;
  }

  /** 仅当流式开始/结束可能翻转 workbenchSeedOwns 时返回 true（触发一次结构刷新，而非每拍）。 */
  private mainPaneSeedOwnershipChanged(previous: DesktopConversationLiveSnapshot | undefined,
    next: DesktopConversationLiveSnapshot): boolean {
    if (this.ready && this.seedRetained === undefined) { return false; }
    const seed = this.workbenchSeedModel();
    if (seed === undefined) { return false; }
    const target = this.workbenchSessionId();
    if (target.length === 0 || !desktopWorkbenchSeedHasSession(seed, target)) { return false; }
    const chat = this.chat;
    if (!this.ready || chat === undefined || chat.sessionId !== target) { return false; }
    if ((chat.historyLoaded && !chat.loading) || chat.error.length > 0 || chat.historyError.length > 0 ||
      chat.subagent !== undefined) { return false; }
    return desktopMainLiveStreaming(previous, target) !== desktopMainLiveStreaming(next, target);
  }

  /** 主区草稿写入：按 host/epoch/lease/data/seed 复用一个 writer 闭包，避免每次 live 拍分配。 */
  private mainPaneDraftWrite(session: string, value: DesktopComposerDraft): void {
    const host = this.composerDraftHost;
    const seed = host.length > 0 ? undefined : this.workbenchSeedModel();
    if (this.mainPaneDraftWriterCache === undefined || this.mainPaneDraftWriterHost !== host ||
      this.mainPaneDraftWriterEpoch !== this.draftFenceEpoch || this.mainPaneDraftWriterLease !== this.composerWriterLeaseEpoch ||
      this.mainPaneDraftWriterData !== this.data || this.mainPaneDraftWriterSeed !== seed) {
      this.mainPaneDraftWriterCache = this.workbenchDraftWriter();
      this.mainPaneDraftWriterHost = host;
      this.mainPaneDraftWriterEpoch = this.draftFenceEpoch;
      this.mainPaneDraftWriterLease = this.composerWriterLeaseEpoch;
      this.mainPaneDraftWriterData = this.data;
      this.mainPaneDraftWriterSeed = seed;
    }
    this.mainPaneDraftWriterCache(session, value);
  }

  /** 主区发送守卫：与旧调用同口径，按当前 data/session 生成（仅用户事件时调用，不在 live 拍）。 */
  private mainPaneComposerActionAllowed(session: string, endpoint: string): boolean {
    return this.mainComposerActionGuard(this.data, this.sessionId)(session, endpoint);
  }

  @Builder
  private SessionContent() {
    Row() {
      if (this.workbenchSessionId().length > 0) {
        Column() {
          DesktopMainConversationHost({
            handlers: this.mainPaneHandlers(),
            bridge: this.mainPaneBridge(),
            liveChannel: this.mainPaneLiveChannel,
            composerSkinLace: this.mainPaneComposerSkinLace(),
            settledLinkFocusOwner: this.pageActive && this.pageVisible && this.panel === 'session' &&
              !this.settingsOpen && !this.accountOnboarding.visible && this.quotaDialogToken < 0 ?
              this.workbenchSessionId() : '',
            developerTools: this.codingTools.enabled,
            pluginEpoch: this.skinPluginManagerEpoch,
            // R25-7：零第三方硬门禁 + 页面可见性（供整域探针停轮询与门控原版宿主挂载）。
            pluginCompatible: this.compatibleClientPlugins,
            pageVisible: this.pageActive && this.pageVisible,
            snapshot: this.mainPaneSnapshot(),
            live: this.chatLive,
            sessionTitleActions: this.mainPaneSessionTitleActions(),
            sessionOpenInApp: this.mainPaneSessionOpenInApp(),
            heroWorkspace: this.mainPaneHeroWorkspace(), heroWorkspaceTitle: this.selectedWorkspaceTitle,
            heroWindowWidth: this.workbenchWidth,
            heroOptionsAvailable: this.workbenchHeroOptionsAvailable(),
            assistantActionsAvailable: this.workbenchAssistantActionsAvailable(),
            chatBodySlotCount: this.chatBodySlotCount,
            userSlotProjection: this.pluginShellUserProjection,
            transcriptRestoreRatio: this.webScrollRestoreRatio,
            sessionSummaries: this.sessionSummaries,
            interactions: this.interactions,
            title: this.mainPaneTitle(),
            sessionDirectory: this.workbenchSessionDirectory(),
            workspaceDirectory: this.data?.workspacePath(this.workspaceId) ?? '',
            localSessionHost: parseTarget(this.hostUrl)?.address.isLoopback === true,
            // 会话头部「插件工具」只在宿主**在线**时给地址：未就绪 / 出错时传空串，入口不出现。
            pluginLaunchUrl: this.ready ? this.hostUrl : '',
            draft: this.mainPaneDraft(), draftSessionId: this.workbenchSessionId(),
            appearance: this.appearance, typography: this.typography, locale: this.sessionMenuLanguage,
            referenceOffer: this.referenceOffer,
            attachments: this.attachments,
            busy: this.busySessions.includes(this.sessionId) ||
              this.busySessions.includes(this.workbenchSessionId()),
            commandError: this.chatError,
            composerPromptAllowed: this.sessionRowActionAllowed(this.sessionId, SESSION_PROMPT_ENDPOINT),
            composerCancelAllowed: this.sessionRowActionAllowed(this.sessionId, SESSION_CANCEL_ENDPOINT),
            composerUploadAllowed: this.sessionRowActionAllowed(this.sessionId, FILE_UPLOAD_ENDPOINT),
            composerIntentAllowed: this.draftSendIntentAvailable(),
            sendNotice: this.draftSendNotice,
            sendNoticeKey: this.draftSendNoticeKey,
            sendProblem: this.draftSendProblem,
            hostStartupSendNotice: this.hostStartupSendNotice,
            sendCancelVisible: this.draftSendCancelVisible,
            stopping: this.stoppingSessions.includes(this.sessionId),
            copyingTranscript: this.copyingTranscript,
            exportingLog: this.activeLogExports.includes(this.sessionId),
            choosingFeedback: this.choosingFeedback,
            forking: this.forking,
            replyForkAllowed: this.sessionRowActionAllowed(this.sessionId, SESSION_FORK_ENDPOINT),
            filesOpen: this.dockShows(DesktopDockKind.FILES),
            rightDockOpen: this.rightDock.expanded,
            timelineOpen: this.timelineSidebarOpen(),
            timelineRoot: this.timelineSidebarOpen() ? this.timelineRoot : '',
            timelineDecimals: this.timelinePreferences.decimals, timelineSegmented: this.timelinePreferences.segmentedProgress,
            terminalOpen: this.dockShows(DesktopDockKind.TERMINAL)
          })
        .layoutWeight(1).visibility(this.dockFullscreen() ? Visibility.None : Visibility.Visible)
        // R15 a11y F2：全屏右坞时隐藏的会话主列退出 Tab/焦点与读屏树（同列 overlay 反馈浮层不受 enabled 影响）。
        .enabled(!this.dockFullscreen())
        .hitTestBehavior(this.dockFullscreen() ? HitTestMode.None : HitTestMode.Default)
        .accessibilityLevel(this.dockFullscreen() ? 'no-hide-descendants' : 'auto')
        .overlay(this.SessionFeedbackOverlay(''), { align: Alignment.Top })
        }
        .width('100%').layoutWeight(1).height('100%')
        .onAreaChange((_previous: Area, area: Area): void => {
          if (Number(area.width) > 0 && Number(area.height) > 0) { this.noteSeedConversationFrame(); }
        })
        // 折叠时整个右坞不再构建：以前只把整棵树挂成 Visibility.None，坞里的会话、终端、
        // 文件树、预览照样常驻并跟着会话快照重跑。折叠本身没有过渡（visibility 不是动画属性，
        // animateTo 只动可动画的宽高/位移），展开时按 this.rightDock 全量重建，恢复态不依赖旧节点。
        if (this.dockBranchVisible() && this.rightDock.expanded) {
          if (!this.dockFullscreen()) { this.DockResizeHandle(false) }
          Column() { this.RightDock() }
            .width(this.dockFullscreen() ? '100%' : this.dockWidth()).height('100%')
        }
      } else {
        this.SessionPane({ title: this.previewLandingWorkspaceTitle() })
      }
    }
    .height('100%').layoutWeight(1)
    .onAreaChange((_, area: Area): void => { this.sessionContentBounds = area; })
  }

  private hasTimeline(): boolean {
    return this.chat?.sessionId === this.sessionId && this.chat?.timeline !== undefined;
  }

  private timelineSidebarOpen(): boolean {
    const active = this.floatingPanel(this.rightDock.focusedFloat)?.tab ?? desktopDockTab(this.rightDock);
    return this.rightDock.expanded && active?.kind === DesktopDockKind.TIMELINE;
  }

  private resetTimelineLocation(): void {
    this.pendingTimelineLocation = undefined;
    this.timelineLocation = undefined;
    this.timelineLocationTab = '';
    this.timelineRoot = '';
    this.timelineObservedTree = undefined;
    this.timelineAutoPending = false;
  }

  private observeTimelineTree(snapshot: DesktopConversationSnapshot): void {
    if (snapshot.sessionId !== this.sessionId || this.timelineObservedTree === true) { return; }
    const trees = getArray(snapshot.timeline?.value, 'trees');
    if (trees === undefined) { return; }
    this.timelineAutoPending = this.timelineObservedTree === false && trees.length > 0;
    this.timelineObservedTree = trees.length > 0;
    this.openFirstTimelineTree();
  }

  private openFirstTimelineTree(): void {
    if (!this.timelineAutoPending || !this.timelinePreferencesReady || this.workbenchBounds === undefined) { return; }
    this.timelineAutoPending = false;
    const trees = this.chat?.sessionId === this.sessionId ? getArray(this.chat?.timeline?.value, 'trees') : undefined;
    if (this.timelinePreferences.autoOpenSidebar && this.workbenchWidth > 768 && this.panel === 'session' &&
        !this.timelineSidebarOpen() && (trees?.length ?? 0) > 0) {
      this.requestTimeline(this.sessionId, '', '', true);
    }
  }

  private toggleTimelineDock(owner: string, tree: string): void {
    if (owner !== this.sessionId || this.chat?.sessionId !== owner || this.chat?.timelineTree?.id !== tree) { return; }
    if (tree !== this.timelineRoot || !this.timelineSidebarOpen()) {
      this.requestTimeline(owner, tree, '');
    } else {
      this.toggleRightDock();
    }
  }

  private requestTimeline(owner: string, tree: string, task: string, resetReportDetails: boolean = false): void {
    if (!owner || owner !== this.sessionId) { return; }
    this.timelineLocationRevision++;
    this.pendingTimelineLocation = { session: owner, tree: tree, task: task, revision: this.timelineLocationRevision,
      resetReportDetails: resetReportDetails };
    this.openPendingTimeline();
  }

  private openPendingTimeline(): void {
    const location = this.pendingTimelineLocation;
    if (location === undefined || location.session !== this.sessionId || !this.hasTimeline()) { return; }
    const target = this.openDockTimeline(this.rightDock.focus);
    if (target === undefined) { return; }
    this.pendingTimelineLocation = undefined;
    this.timelineLocationTab = target.id;
    this.timelineLocation = location;
  }

  private showTimeline(toggle: boolean = false): void {
    if (!this.hasTimeline()) { return; }
    if (toggle && this.timelineSidebarOpen()) { this.toggleRightDock(); return; }
    this.openDockTimeline(this.rightDock.focus);
  }

  private dockWithGuide(layout: DesktopDockLayout, index: number): DesktopDockLayout {
    const pane = layout.panes[index];
    if (pane === undefined) { return layout; }
    const existing = pane.tabs.find((tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.GUIDE);
    if (existing !== undefined) { return desktopDockSelect(layout, index, existing.id); }
    const guide: DesktopDockTab = {
      id: desktopDockResourceId(DesktopDockKind.GUIDE, randomUuid()), kind: DesktopDockKind.GUIDE,
      title: this.accessibilityLabel($r('app.string.desktop_dock_guide_title'))
    };
    return desktopDockOpen(layout, guide, false, index);
  }

  private openDockTimeline(index: number, guideId: string = ''): DesktopDockTab | undefined {
    if (!this.hasTimeline() || !this.pageActive || (guideId && !this.dockTabShown(index, guideId))) { return undefined; }
    const next = desktopDockOpenPage(this.rightDock, index, DesktopDockKind.TIMELINE,
      this.accessibilityLabel($r('app.string.desktop_timeline_title')), randomUuid(), guideId);
    if (next === this.rightDock) { return undefined; }
    this.setDock(next);
    return index < 0 ? this.floatingPanel(next.focusedFloat)?.tab : desktopDockTab(next, index);
  }

  private timelineViewportFor(tabId: string): DesktopTimelineViewport {
    const views = this.timelineViewports.get(this.sessionId) ?? new Map<string, DesktopTimelineViewport>();
    const viewport = views.get(tabId);
    if (viewport !== undefined) { return viewport; }
    const created = new DesktopTimelineViewport();
    views.set(tabId, created);
    this.timelineViewports.set(this.sessionId, views);
    return created;
  }

  private retainTimelineViewports(layout: DesktopDockLayout): void {
    const views = this.timelineViewports.get(this.sessionId);
    if (views === undefined) { return; }
    const tabs = layout.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs)
      .concat(layout.floats.map((panel: DesktopDockFloat): DesktopDockTab => panel.tab));
    views.forEach((_viewport: DesktopTimelineViewport, id: string): void => {
      if (!tabs.some((tab: DesktopDockTab): boolean => tab.id === id && tab.kind === DesktopDockKind.TIMELINE)) {
        views.delete(id);
      }
    });
    if (views.size === 0) { this.timelineViewports.delete(this.sessionId); }
  }

  private launchDockTerminal(index: number, shellPath: string = '', guideId: string = ''): void {
    if (!this.pageActive || this.panel !== 'session' || !this.sessionId || this.data === undefined ||
      this.terminalCreateRequest !== undefined) { return; }
    const active = index < 0 ? undefined : desktopDockTab(this.rightDock, index);
    const guide = guideId || (active?.kind === DesktopDockKind.GUIDE ? active.id : '');
    if ((guideId && !this.dockTabShown(index, guideId)) || (!guide && this.rightDock.panes[index] === undefined)) { return; }
    const id = desktopDockResourceId(DesktopDockKind.TERMINAL, 'launch-' + randomUuid());
    const tab: DesktopDockTab = { id: id, kind: DesktopDockKind.TERMINAL,
      title: this.accessibilityLabel($r('app.string.desktop_terminal_chrome_title')), terminalLaunch: true };
    const next = guide ? desktopDockReplaceGuide(this.rightDock, index, guide, tab) :
      desktopDockOpen(this.rightDock, tab, false, index);
    if (next === this.rightDock) { return; }
    this.setDock(next);
    this.terminalCreateRequest = { sessionId: this.sessionId, tabId: id, shellPath: shellPath };
  }

  private dockGuideShortcut(command: DesktopShortcut): string {
    const binding = this.shortcutBindings.find((row: DesktopShortcutRow): boolean =>
      row.id === command && !row.occupiedBy);
    return binding === undefined ? '' : desktopShortcutLabels(binding.binding).join(' + ');
  }

  private browserOrigin(): string {
    return parseTarget(this.hostUrl)?.address.baseUrl ?? '';
  }

  private openConversationLink(href: string, pane?: number): void {
    const page = desktopBrowserAddress(href, this.browserOrigin(), false);
    if (!page.href) {
      // 拒绝要留痕：toast 是瞬时的，抓不到像素时以这一行判断「是拒绝还是没点到」。
      // 只记问题码与截断后的地址，不记 cookie 之类的整串。
      hilog.warn(DOMAIN, TAG, 'open link refused problem=%{public}s href=%{public}s',
        page.problem, href.slice(0, 120));
      this.getUIContext().getPromptAction().showToast({ message: page.problem });
      return;
    }
    if (this.data?.opensLinksInDock() !== false) {
      this.openBrowser(pane ?? this.rightDock.focus, page.href, page.title);
    } else {
      openExternalUrl(page.href).then((ok: boolean): void => {
        if (!ok) { this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_browser_open_failed') }); }
      });
    }
  }

  private openBrowserShortcut(pane?: number, target?: DesktopDockTab): void {
    const destination = pane !== undefined && pane >= 0 ? pane : this.rightDock.focus;
    const source = pane === undefined ? desktopDockTab(this.rightDock, destination) : target;
    const guide = source?.kind === DesktopDockKind.GUIDE ? source.id : '';
    this.openBrowser(pane !== undefined && guide ? pane : destination, '',
      this.accessibilityLabel($r('app.string.desktop_browser_title')), guide);
  }

  private openBrowser(index: number, address: string = '',
    title: ResourceStr = $r('app.string.desktop_browser_title'), guideId: string = ''): void {
    if (!this.sessionId || (guideId ? this.dockStoredTab(index, guideId)?.kind !== DesktopDockKind.GUIDE :
      !this.rightDock.panes[index])) { return; }
    const id = 'browser:' + Date.now() + ':' + ++this.browserTabCount;
    const tab: DesktopDockTab = { id: id, kind: DesktopDockKind.BROWSER,
      title: this.accessibilityLabel(title), browserAddress: address };
    this.setDock(guideId ? desktopDockReplaceGuide(this.rightDock, index, guideId, tab) :
      desktopDockOpen(this.rightDock, tab, true, index));
  }

  private dockBrowserNavigation(index: number, id: string): (href: string, title: string,
    history: DesktopBrowserHistory) => void {
    const owner = this.data;
    const session = this.sessionId;
    return (href: string, title: string, history: DesktopBrowserHistory): void => {
      if (!this.pageActive || owner !== this.data || session !== this.sessionId ||
        this.dockStoredTab(index, id)?.kind !== DesktopDockKind.BROWSER) { return; }
      this.setDock(desktopDockBrowserAddress(this.rightDock, id, href, title, history));
    };
  }

  private dockTabMenu(index: number, tab: DesktopDockTab): MenuElement[] {
    const session = this.sessionId;
    const data = this.data;
    const anchor = this.dockStoredTab(index, tab.id);
    if (anchor === undefined) { return []; }
    const guarded = (action: () => void): (() => void) => (): void => {
      const current = this.dockStoredTab(index, anchor.id);
      if (!this.pageActive || this.panel !== 'session' || !this.rightDock.expanded ||
        session !== this.sessionId || data !== this.data || current === undefined ||
        current.terminalId !== anchor.terminalId) { return; }
      if (this.isDockTabContext(index, tab.id)) { this.dockTabContext = undefined; }
      action();
    };
    const items: MenuElement[] = [];
    if (anchor.terminalId) {
      items.push({ value: $r('app.string.desktop_terminal_rename_action'), action: guarded((): void => {
        this.startTerminalRename(index, tab.id);
      }) });
    }
    if (this.rightDock.panes.length === 2) {
      items.push({ value: $r('app.string.desktop_frame_dock_move_other_side'), action: guarded((): void => {
        if (this.rightDock.panes.length === 2) { this.setDock(desktopDockMoveTab(this.rightDock, index, tab.id)); }
      }) });
    } else if (this.canSplitDock()) {
      items.push({ value: $r('app.string.desktop_frame_dock_split_right'), action: guarded((): void => {
        if (!this.canSplitDock()) { return; }
        const next = desktopDockMoveTab(desktopDockSplit(this.rightDock), index, tab.id);
        this.setDock(next);
      }) });
    }
    items.push({ value: $r('app.string.desktop_frame_dock_float_panel'), action: guarded((): void => {
      this.floatDockTab(index, tab.id, this.defaultFloatRect());
    }) });
    const tabs = this.rightDock.panes[index]?.tabs ?? [];
    const position = tabs.findIndex((item: DesktopDockTab): boolean => item.id === tab.id);
    const close = this.dockTabMayClose(index, anchor);
    const closeable = (item: DesktopDockTab): boolean => this.dockTabMayClose(index, item);
    const others = tabs.filter((item: DesktopDockTab): boolean => item.id !== anchor.id && closeable(item));
    if (!close && others.length === 0) { return items; }
    const right = position < 0 ? [] : tabs.slice(position + 1).filter(closeable);
    items.push({ value: $r('app.string.desktop_dock_close_tab'), icon: $r('app.media.dsh_dock_close'),
      enabled: close,
      action: guarded((): void => this.closeDockTab(index, tab.id)) });
    items.push({ value: $r('app.string.desktop_dock_close_others'), enabled: others.length > 0,
      action: guarded((): void => this.closeDockTabs(index, anchor, others)) });
    if (right.length > 0) {
      items.push({ value: $r('app.string.desktop_dock_close_right'),
        action: guarded((): void => this.closeDockTabs(index, anchor, right)) });
    }
    return items;
  }

  private closeDockTabs(pane: number, anchor: DesktopDockTab, targets: DesktopDockTab[]): void {
    for (const target of targets) {
      const currentAnchor = this.dockStoredTab(pane, anchor.id);
      if (currentAnchor === undefined || currentAnchor.terminalId !== anchor.terminalId) { return; }
      const tab = this.dockStoredTab(pane, target.id);
      if (tab !== undefined && tab.terminalId === target.terminalId && this.dockTabMayClose(pane, tab)) {
        this.closeDockTab(pane, target.id);
      }
    }
  }

  private isDockTabContext(pane: number, tab: string): boolean {
    const menu = this.dockTabContext;
    return menu !== undefined && menu.session === this.sessionId && menu.pane === pane && menu.tab === tab;
  }

  private showDockTabContext(pane: number, tab: string, offset: Position): boolean {
    if (!this.pageActive || this.panel !== 'session' || !this.rightDock.expanded ||
      this.dockStoredTab(pane, tab) === undefined) { return false; }
    if (!this.isDockTabContext(pane, tab)) {
      this.dockTabContext = { session: this.sessionId, pane: pane, tab: tab,
        serial: ++this.dockTabContextSerial, offset: offset };
    }
    return true;
  }

  private selectDockTab(pane: number, tab: string): void {
    const dock = this.rightDock;
    if (dock.expanded && dock.focus === pane && !dock.focusedFloat && dock.panes[pane]?.active === tab) { return; }
    this.setDock(desktopDockSelect(dock, pane, tab));
  }

  private dockTabPrimaryMouse(event: MouseEvent, pane: number, tab: string): void {
    if (event.action === MouseAction.Press) {
      this.dockPrimaryPress = undefined;
      if (event.button === MouseButton.Left) {
        this.dockPrimaryPress = { session: this.sessionId, pane: pane, tab: tab, x: event.windowX, y: event.windowY };
      }
      return;
    }
    const press = this.dockPrimaryPress;
    if (press === undefined) { return; }
    const dx = event.windowX - press.x;
    const dy = event.windowY - press.y;
    const area = event.target.area;
    if (press.session !== this.sessionId || press.pane !== pane || press.tab !== tab ||
      dx * dx + dy * dy >= DOCK_TAB_DRAG_DISTANCE * DOCK_TAB_DRAG_DISTANCE ||
      event.x < 0 || event.y < 0 || event.x >= Number(area.width) || event.y >= Number(area.height)) {
      this.dockPrimaryPress = undefined;
      return;
    }
    if (event.action !== MouseAction.Release) { return; }
    this.dockPrimaryPress = undefined;
    if (event.button === MouseButton.Left && (event.pressedButtons?.length ?? 0) === 0 &&
      this.pageActive && this.panel === 'session' && this.rightDock.expanded && this.dockDrag === undefined &&
      this.dockStoredTab(pane, tab) !== undefined) {
      this.selectDockTab(pane, tab);
    }
  }

  private dockTabMouse(event: MouseEvent, pane: number, tab: string): void {
    // The tab's priority gesture group can consume the Button mouse click.
    this.dockTabPrimaryMouse(event, pane, tab);
    if (event.button === MouseButton.Middle) {
      if (event.action === MouseAction.Press) {
        this.dockMiddlePress = { session: this.sessionId, pane: pane, tab: tab };
      } else if (event.action === MouseAction.Release) {
        const pressed = this.dockMiddlePress;
        this.dockMiddlePress = undefined;
        if (pressed?.session === this.sessionId && pressed.pane === pane && pressed.tab === tab &&
          (event.pressedButtons?.length ?? 0) === 0 && this.pageActive && this.panel === 'session' &&
          this.rightDock.expanded &&
          this.dockStoredTab(pane, tab) !== undefined) {
          this.closeDockTab(pane, tab);
        }
      } else { return; }
      event.stopPropagation();
      return;
    }
    if (event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press) {
      event.stopPropagation();
    } else if (event.action === MouseAction.Release && this.showDockTabContext(pane, tab,
      { x: event.x, y: event.y - DOCK_TAB_TITLE_HEIGHT })) {
      event.stopPropagation();
    }
  }

  /**
   * dockkit TabPanel.tsx:108-123 `chipToFocus`：水平页签条左右键环绕、Home/End 跳两端。
   * 只在同一窗格的页签内移动焦点（手动激活，不切换活动页签）；空窗格或找不到当前页签返回空串。
   */
  private dockTabNavTarget(pane: number, tab: string, code: number): string {
    const tabs = this.rightDock.panes[pane]?.tabs ?? [];
    const count = tabs.length;
    if (count === 0) { return ''; }
    const index = tabs.findIndex((item: DesktopDockTab): boolean => item.id === tab);
    if (index < 0) { return ''; }
    let target: number = index;
    if (code === KeyCode.KEYCODE_DPAD_LEFT) { target = (index + count - 1) % count; }
    else if (code === KeyCode.KEYCODE_DPAD_RIGHT) { target = (index + 1) % count; }
    else if (code === KeyCode.KEYCODE_MOVE_HOME) { target = 0; }
    else if (code === KeyCode.KEYCODE_MOVE_END) { target = count - 1; }
    else { return ''; }
    return tabs[target].id;
  }

  private dockTabKey(event: KeyEvent, pane: number, tab: string): boolean {
    if (this.dockOccurrenceShortcut(event, pane, tab)) { return true; }
    if (event.type !== KeyType.Down || event.metaKey === 1) { return false; }
    const key = desktopShortcutFromEvent(event);
    if (!key.ctrl && !key.alt && !key.shift) {
      const target = this.dockTabNavTarget(pane, tab, key.code);
      if (target.length > 0) {
        if (target !== tab) {
          try {
            this.getUIContext().getFocusController().requestFocus('desktopDockTab-' + pane + '-' + target);
          } catch (_) { return false; }
        }
        event.stopPropagation();
        return true;
      }
    }
    if (key.ctrl || key.alt || !(key.code === KeyCode.KEYCODE_MENU || (key.code === KeyCode.KEYCODE_F10 && key.shift))) {
      return false;
    }
    if (!this.showDockTabContext(pane, tab, { x: 0, y: 0 })) { return false; }
    event.stopPropagation();
    return true;
  }

  private dockTabContextOptions(pane: number, tab: string): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG);
    const menu = this.dockTabContext;
    if (menu === undefined || !this.isDockTabContext(pane, tab)) { return options; }
    options.offset = menu.offset;
    options.onDisappear = (): void => {
      if (this.dockTabContext?.serial === menu.serial) { this.dockTabContext = undefined; }
    };
    return options;
  }

  private dockStoredTab(index: number, id: string): DesktopDockTab | undefined {
    if (index < 0) { return this.floatingPanel(id)?.tab; }
    return this.rightDock.panes[index]?.tabs.find((tab: DesktopDockTab): boolean => tab.id === id);
  }

  private dockTabShown(index: number, id: string): boolean {
    return index < 0 ? this.floatingPanel(id) !== undefined :
      this.rightDock.expanded && this.rightDock.panes[index]?.active === id;
  }

  private floatingPanel(id: string): DesktopDockFloat | undefined {
    return this.rightDock.floats.find((panel: DesktopDockFloat): boolean => panel.tab.id === id);
  }

  private constrainFloat(rect: DesktopDockRect): DesktopDockRect {
    return desktopDockFloatRect(rect, this.workbenchWidth, this.workbenchHeight);
  }

  private defaultFloatRect(x?: number, y?: number): DesktopDockRect {
    const width = Math.min(540, this.workbenchWidth * 0.64);
    const height = Math.min(430, this.workbenchHeight * 0.68);
    const offset = 20 * (this.rightDock.floats.length % 4);
    return this.constrainFloat({ x: x ?? (this.workbenchWidth - width) / 2 + offset,
      y: y ?? (this.workbenchHeight - height) / 2 + offset, width: width, height: height });
  }

  private floatDockTab(index: number, id: string, rect: DesktopDockRect): void {
    this.dockTabBounds.delete(id);
    this.setDock(desktopDockFloat(this.rightDock, index, id, rect));
  }

  private focusFloat(id: string): void {
    if (this.rightDock.focusedFloat !== id) { this.resetShortcutChord(); }
    this.setDock(desktopDockFocusFloat(this.rightDock, id));
  }

  private floatDisplayRect(id: string): DesktopDockRect {
    return this.floatGestureTab === id && this.floatPreview !== undefined ? this.floatPreview :
      this.constrainFloat(this.floatingPanel(id)?.rect ?? this.defaultFloatRect());
  }

  private floatZOrder(id: string): number {
    return this.rightDock.floats.findIndex((panel: DesktopDockFloat): boolean => panel.tab.id === id) + 1;
  }

  private blurFloat(): void {
    if (this.rightDock.focusedFloat) { this.focusDockPane(this.rightDock.focus); }
  }

  private beginFloatGesture(id: string): void {
    this.floatPreview = undefined;
    this.floatGestureTab = id;
    this.floatOrigin = this.floatDisplayRect(id);
    this.focusFloat(id);
  }

  private updateFloatResize(dx: number, dy: number): void {
    const origin = this.floatOrigin;
    if (origin === undefined) { return; }
    const next = this.constrainFloat({ x: origin.x, y: origin.y,
      width: Math.min(origin.width + dx, this.workbenchWidth - origin.x - 6),
      height: Math.min(origin.height + dy, this.workbenchHeight - origin.y - 6) });
    const prior = this.floatPreview;
    if (prior === undefined || prior.x !== next.x || prior.y !== next.y ||
      prior.width !== next.width || prior.height !== next.height) {
      this.floatPreview = next;
    }
  }

  private finishFloatResize(commit: boolean): void {
    const preview = this.floatPreview;
    const id = this.floatGestureTab;
    if (this.floatGestureTab.length > 0) { this.floatGestureTab = ''; }
    this.floatOrigin = undefined;
    if (this.floatPreview !== undefined) { this.floatPreview = undefined; }
    if (commit && preview !== undefined) {
      this.setDock(desktopDockFloatPosition(this.rightDock, id, preview));
    }
  }

  private beginDockDrag(event: GestureEvent, index: number, tab: DesktopDockTab, moving: boolean): void {
    if (!moving && this.dockPanActive) { return; }
    this.suspendRowProjection();
    this.dockPrimaryPress = undefined;
    this.dockPanActive = moving;
    this.dockDrag = { session: this.sessionId, pane: index, tab: tab.id };
    if (index < 0) { this.beginFloatGesture(tab.id); }
    else { this.dockDragTitle = tab.title; }
    this.updateDockDrag(event);
  }

  private disarmDockDrag(): void {
    if (!this.dockPanActive) { this.endDockDrag(false); }
  }

  private endDockDrag(commit: boolean): void {
    const source = this.dockDrag;
    const drop = this.dockDrop;
    this.dockDrag = undefined;
    this.dockDrop = undefined;
    this.dockPanActive = false;
    this.dockDropCue = '';
    this.dockDragTitle = '';
    if (source?.pane === -1) {
      this.finishFloatResize(commit && source.session === this.sessionId && drop === undefined);
    }
    if (!commit || source?.session !== this.sessionId || drop === undefined) { return; }
    if (drop.pane < 0) {
      this.floatDockTab(source.pane, source.tab, this.defaultFloatRect(this.dockDragX - 16, this.dockDragY - 24));
      return;
    }
    if (drop.side && this.canSplitDock()) {
      const target = drop.side === 'left' ? 0 : 1;
      const split = desktopDockSplit(this.rightDock, target);
      this.setDock(source.pane < 0 ? desktopDockSeatFloat(split, source.tab, target) :
        desktopDockMoveTab(split, 1 - target, source.tab, target));
    } else if (source.pane < 0) {
      this.setDock(desktopDockSeatFloat(this.rightDock, source.tab, drop.pane, drop.before));
    } else {
      this.setDock(desktopDockMoveTab(this.rightDock, source.pane, source.tab, drop.pane, drop.before));
    }
  }

  private dockAreaContains(area: Area | undefined, x: number, y: number): boolean {
    if (area === undefined) { return false; }
    const left = Number(area.globalPosition.x);
    const top = Number(area.globalPosition.y);
    return x >= left && x < left + Number(area.width) && y >= top && y < top + Number(area.height);
  }

  private dockDropSide(x: number, y: number): string {
    const bounds = this.dockBounds;
    if (!this.canSplitDock() || bounds === undefined || y < Number(bounds.globalPosition.y) + 38) { return ''; }
    const width = Number(bounds.width);
    const offset = x - Number(bounds.globalPosition.x);
    const edge = Math.min(60, width * 0.2);
    return offset < edge ? 'left' : (offset >= width - edge ? 'right' : '');
  }

  private updateDockDrag(event: GestureEvent): void {
    if (this.dockDrag?.session !== this.sessionId) { return; }
    const finger = event.fingerInfos?.[0] ?? event.fingerList[0];
    if (finger === undefined) { return; }
    const x = finger.globalX;
    const y = finger.globalY;
    const nextX = Math.max(0, Math.min(this.workbenchWidth - 160, x + 12));
    const nextY = Math.max(0, Math.min(this.workbenchHeight - 28, y + 9));
    if (this.dockDragX !== nextX) { this.dockDragX = nextX; }
    if (this.dockDragY !== nextY) { this.dockDragY = nextY; }
    const source = this.dockDrag;
    const origin = this.floatOrigin;
    if (source?.pane === -1 && origin !== undefined) {
      const preview = this.constrainFloat({ x: origin.x + event.offsetX, y: origin.y + event.offsetY,
        width: origin.width, height: origin.height });
      const prior = this.floatPreview;
      if (prior === undefined || prior.x !== preview.x || prior.y !== preview.y ||
        prior.width !== preview.width || prior.height !== preview.height) {
        this.floatPreview = preview;
      }
    }
    const covered = this.rightDock.floats.some((panel: DesktopDockFloat): boolean => {
      if (panel.tab.id === source?.tab) { return false; }
      const rect = this.constrainFloat(panel.rect);
      return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
    });
    const pane = this.rightDock.expanded && !covered ?
      this.rightDock.panes.findIndex((_pane: DesktopDockPane, index: number): boolean =>
        this.dockAreaContains(this.dockPaneBounds.get(index), x, y)) : -1;
    const hit = this.rightDock.panes[pane]?.tabs.find((tab: DesktopDockTab): boolean =>
      this.dockAreaContains(this.dockTabBounds.get(tab.id), x, y));
    if (pane < 0 || hit?.id === this.dockDrag?.tab) {
      this.dockDrop = pane < 0 && source !== undefined && source.pane >= 0 &&
        x >= 0 && x < this.workbenchWidth && y >= 44 && y < this.workbenchHeight ?
        { pane: -1, before: '', side: '' } : undefined;
      this.dockDropCue = '';
      return;
    }
    const side = hit === undefined ? this.dockDropSide(x, y) : '';
    const nextDrop: DesktopDockDrop = { pane: pane, before: hit?.id ?? '', side: side };
    const priorDrop = this.dockDrop;
    if (priorDrop === undefined || priorDrop.pane !== nextDrop.pane || priorDrop.before !== nextDrop.before ||
      priorDrop.side !== nextDrop.side) {
      this.dockDrop = nextDrop;
    }
    const nextCue = hit?.id ?? (side ? 'split-' + side : 'pane-' + pane);
    if (this.dockDropCue !== nextCue) { this.dockDropCue = nextCue; }
  }

  @Builder
  private DockDragPreview(title: string) {
    Text(title).fontSize(12).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      .fontColor($r('sys.color.font_primary')).padding({ left: 9, right: 9, top: 5, bottom: 5 })
      .constraintSize({ maxWidth: 160 }).borderRadius(8).backgroundColor($r('app.color.workspace_selection'))
      .position({ x: this.dockDragX, y: this.dockDragY }).zIndex(this.rightDock.floats.length + 1)
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }

  @Builder
  private DockResizeHandle(split: boolean) {
    Stack() {
      Divider().vertical(true).height('100%').color($r('app.color.workspace_border'))
    }.key(split ? 'desktopDockSplitResize' : 'desktopDockOuterResize')
      .width(DOCK_HANDLE_WIDTH).height('100%')
      .backgroundColor(this.dockGripHover === (split ? 2 : 1) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilityText(split ? $r('app.string.desktop_dock_split_width') : $r('app.string.desktop_dock_resize_width'))
      .onHover((hover: boolean): void => {
        this.hoverTransition((): void => { this.dockGripHover = hover ? (split ? 2 : 1) : 0; });
      })
      .gesture(PanGesture({ direction: PanDirection.Horizontal, distance: 1 })
        .onActionStart((): void => { this.startDockResize(split); })
        .onActionUpdate((event: GestureEvent): void => { this.updateDockResize(split, event.offsetX); })
        .onActionEnd((): void => { this.finishDockResize(true); })
        .onActionCancel((): void => { this.finishDockResize(false); })).hoverEffect(HoverEffect.None)
  }

  private dockSettledLinkFocusOccurrence(index: number, tab: DesktopDockTab): string {
    const chat = tab.chat;
    if (index < 0 || tab.kind !== DesktopDockKind.CHAT || chat === undefined || !chat.id || chat.subagent !== undefined ||
      !this.sessionId || !this.pageActive || !this.pageVisible || this.panel !== 'session' || this.data === undefined ||
      this.settingsOpen || this.accountOnboarding.visible || this.quotaDialogToken >= 0 ||
      !this.dockTabShown(index, tab.id)) {
      return '';
    }
    return JSON.stringify([this.sessionId, index, tab.id]);
  }

  private dockChatActions(index: number, tab: DesktopDockTab, data?: DesktopWorkspaceData): DesktopDockChatActions {
    const tabId = tab.id;
    const targetSession = tab.chat?.id;
    const dockOwner = this.sessionId;
    const linkOccurrence = JSON.stringify([dockOwner, index, tabId]);
    const draftHost = this.composerDraftHost;
    const draftEpoch = this.draftFenceEpoch;
    const ownsDraft = (): boolean => this.pageActive && data !== undefined && this.data === data &&
      this.sessionId === dockOwner && this.composerDraftHost === draftHost && draftEpoch === this.draftFenceEpoch;
    const composerActionAllowed = (id: string, endpoint: string): boolean => id === targetSession &&
      draftEpoch === this.draftFenceEpoch && this.sessionId === dockOwner && this.dockTabShown(index, tabId) &&
      this.sessionActionCurrent(data, id, endpoint);
    return {
      run: (id: string, operation: (id: string) => Promise<string>): Promise<string> => this.chatAction(operation, undefined, id),
      stop: (id: string, conversation: DesktopConversation): Promise<string> => this.stopForSession(id, conversation),
      composerActionAllowed: composerActionAllowed,
      readDraft: (id: string): DesktopComposerDraft => ownsDraft() ? this.readDraft(id) : EMPTY_DESKTOP_DRAFT,
      writeDraft: (id: string, draft: DesktopComposerDraft): void => {
        if (ownsDraft()) { this.storeDraft(id, draft); }
      },
      readAttachments: (id: string): DesktopDraftAttachment[] => this.attachmentsBySession.get(id) ?? [],
      writeAttachments: (id: string, files: DesktopDraftAttachment[]): void => this.setAttachments(id, files),
      pickAttachments: (id: string, conversation: DesktopConversation): Promise<string> => data === undefined ?
        Promise.resolve(this.localized($r('app.string.desktop_workspace_r14_file_picker_unavailable'))) :
        this.pickConversationDocuments(
          data, id, conversation, (): boolean => composerActionAllowed(id, FILE_UPLOAD_ENDPOINT)),
      dropAttachments: (id: string, conversation: DesktopConversation, files: DesktopDroppedFiles): Promise<string> =>
        data === undefined ? Promise.resolve(this.localized($r('app.string.desktop_workspace_r14_add_file_failed'))) :
        this.stageDroppedDocuments(
          data, id, files, conversation, (): boolean => composerActionAllowed(id, FILE_UPLOAD_ENDPOINT)),
      pasteAttachments: (id: string, conversation: DesktopConversation): Promise<string> => data === undefined ?
        Promise.resolve(this.localized($r('app.string.desktop_workspace_r14_clipboard_read_failed'))) :
        this.stageClipboard(
          data, id, conversation, (): boolean => composerActionAllowed(id, FILE_UPLOAD_ENDPOINT)),
      openMain: (target: DesktopDockChatTarget, title: string): void => this.openRelatedSession(target.id, title, target.subagent),
      openTimeline: (target: DesktopDockChatTarget, title: string, tree: string, task: string): void => {
        if (target.id !== this.sessionId) { this.openRelatedSession(target.id, title, target.subagent); }
        this.requestTimeline(target.id, tree, task, !tree && !task);
      },
      openChild: (child: DesktopSubagentEntry, parents: DesktopSubagentEntry[], aside: boolean): void =>
        this.openSubagent(child, parents, aside),
      openParent: (child: DesktopSubagentEntry): void => this.openSubagentParent(child),
      openImage: (id: string, row: DesktopMediaAttachment): void => { this.openImagePreview(row, id); },
      openFile: (id: string, path: string, name: string): void => this.showArtifact(path, name, id),
      systemFile: (id: string, path: string, name: string, reveal: boolean): void => { this.openArtifactAction(path, name, reveal, id); },
      referenceFile: (id: string, action: DesktopReferenceAction, path: string, name: string): void => {
        this.referenceFileAction(action, path, name, id);
      },
      openPlan: (id: string, plan: DesktopPlanDocument): void => this.showPlan(plan, id),
      openPendingPlan: (id: string, plan: DesktopPlanDocument): void => {
        if (dockOwner !== this.sessionId || data !== this.data) { return; }
        const docked = this.rightDock.expanded && this.rightDock.panes.some((pane: DesktopDockPane): boolean =>
          pane.active === tabId && pane.tabs.some((tab: DesktopDockTab): boolean => tab.id === tabId && tab.chat?.id === id));
        if (docked || this.floatingPanel(tabId)?.tab.chat?.id === id) { this.autoOpenPlanReview(id, plan); }
      },
      openCompaction: (target: DesktopDockChatTarget, sequence: number, isCurrent: () => boolean):
        Promise<ResourceStr | undefined> => this.openCompaction(target, sequence, isCurrent),
      openLink: (href: string): void => this.openConversationLink(href),
      openSettledKeyboardLink: (href: string): void => {
        if (data === undefined || this.data !== data || !targetSession) { return; }
        const current = this.dockStoredTab(index, tabId);
        if (current === undefined || current.chat?.id !== targetSession ||
          this.dockSettledLinkFocusOccurrence(index, current) !== linkOccurrence) { return; }
        this.openConversationLink(href, index);
      },
      openChanges: (target: DesktopChangeTarget): void => this.showChanges(target, target.sessionId),
      openModels: (): void => { this.openSettings('settings.models'); },
      openPlugin: (name: string, title: string, description: string): void => {
        this.openPlugins(name, title, description);
      },
      openWeb: (id: string, child?: DesktopSubagentEntry, cordis?: DesktopCordisWebLocation): void => {
        if (cordis !== undefined) { this.openCordisPage(id, cordis); return; }
        this.openWeb(false, '', id, undefined, child, cordis);
      },
      copy: (id: string): void => { this.copyTranscript(id); },
      exportLog: (id: string): Promise<string> => this.exportLog(id),
      feedback: (id: string, conversation: DesktopConversation): Promise<string> =>
        this.openSessionFeedback(id, conversation.feedback, tabId),
      rate: (id: string, messageId: string, rating: DesktopRating, conversation: DesktopConversation): Promise<DesktopRatingFailure> =>
        this.chooseReplyRating(id, messageId, rating, conversation.feedback, tabId),
      fork: (id: string, sequence: number, conversation: DesktopConversation): void => {
        this.forkFrom(id, sequence, conversation);
      }
    };
  }

  private dockChatDirectory(tab: DesktopDockTab): string {
    return this.sessionSummaries.find((row: SessionListItem): boolean => row.id === tab.chat?.id)?.cwd ?? this.selectedSessionDirectory;
  }

  private dockChatPluginPageVisible(index: number, tab: DesktopDockTab): boolean {
    return this.pageActive && this.pageVisible && this.panel === 'session' && this.ready &&
      !this.settingsOpen && !this.accountOnboarding.visible && this.quotaDialogToken < 0 &&
      this.dockTabShown(index, tab.id);
  }

  private fileSearchPreferences(): DesktopFileSearchPreferenceBook | undefined {
    if (this.fileSearchBook === undefined) {
      const context = this.getUIContext().getHostContext();
      if (context !== undefined) { this.fileSearchBook = new DesktopFileSearchPreferenceBook(context); }
    }
    return this.fileSearchBook;
  }

  private fileSearchRoot(tab: DesktopDockTab): string {
    const session = tab.sourceSessionId;
    if (tab.kind === DesktopDockKind.FILES) {
      return this.sessionOpenInAppPath(session ?? this.sessionId);
    }
    return session === undefined ? this.selectedSessionDirectory :
      this.sessionSummaries.find((row: SessionListItem): boolean => row.id === session)?.cwd ?? '';
  }

  private fileNavigatorBinding(index: number, tab: DesktopDockTab): DesktopFileNavigatorLink {
    const paneId = index < 0 ? 'float:' + tab.id : 'dock:' + this.rightDock.panes[index]?.id;
    return { owner: this.sessionId, paneId: paneId, sessionId: tab.sourceSessionId ?? this.sessionId,
      root: this.fileSearchRoot(tab) };
  }

  private retainFileNavigators(layout: DesktopDockLayout): void {
    if (!this.fileNavigators.has(this.sessionId)) { return; }
    const valid = new Set<string>();
    const retain = (paneId: string, tab: DesktopDockTab): void => {
      if (tab.kind === DesktopDockKind.FILES || tab.kind === DesktopDockKind.PREVIEW) {
        valid.add(desktopFileNavigatorKey(paneId, tab.sourceSessionId ?? this.sessionId));
      }
    };
    layout.panes.forEach((pane: DesktopDockPane): void => {
      pane.tabs.forEach((tab: DesktopDockTab): void => retain('dock:' + pane.id, tab));
    });
    layout.floats.forEach((panel: DesktopDockFloat): void => retain('float:' + panel.tab.id, panel.tab));
    this.fileNavigators.retain(this.sessionId, valid);
  }

  private documentViewKey(tabId: string): string { return JSON.stringify([this.sessionId, tabId]); }

  private documentViewReader(tabId: string): () => DesktopDocumentViewState | undefined {
    const key = this.documentViewKey(tabId);
    return (): DesktopDocumentViewState | undefined => this.documentViews.get(key);
  }

  private documentViewWriter(index: number, tabId: string): (view: DesktopDocumentViewState) => void {
    const owner = this.sessionId;
    const key = this.documentViewKey(tabId);
    return (view: DesktopDocumentViewState): void => {
      if (owner === this.sessionId && this.dockTabShown(index, tabId)) { this.documentViews.set(key, view); }
    };
  }

  private timelineNotifier(session: string): (owner: string, text: string) => Promise<string> {
    const data = this.data;
    const child = this.selectedSubagent?.mode === 'continuable';
    return (owner: string, text: string): Promise<string> =>
      data !== undefined && owner === session ? data.sendTimelineNotice(owner, text, child) :
        Promise.resolve(this.localized($r('app.string.desktop_workspace_r14_switched')));
  }

  @Builder
  private DockBody(index: number, tab: DesktopDockTab) {
    if (tab.kind === DesktopDockKind.GUIDE) {
      this.DockGuide(index, tab.id)
    } else if (tab.kind === DesktopDockKind.TIMELINE) {
      DesktopTimelinePane({ host: this.data?.actions, sessionId: this.sessionId, occurrenceId: tab.id,
        location: this.timelineLocationTab === tab.id ? this.timelineLocation : undefined,
        wheelModifierHeld: this.timelineWheelModifier,
        savedBrowse: this.timelineBrowse, draftBook: this.data?.timelineDrafts, sharedView: this.timelineSharedView,
        viewportMemory: this.timelineViewportFor(tab.id),
        onBrowse: (owner: string, state: DesktopTimelineBrowseState): void => {
          if (owner === this.sessionId && this.pageActive && this.dockTabShown(index, tab.id)) {
            this.timelineBrowses.set(owner, state);
            this.timelineBrowse = state;
          }
        },
        progressDecimals: this.timelinePreferences.decimals, segmentedProgress: this.timelinePreferences.segmentedProgress,
        reportsEnabled: this.timelinePreferences.reportsEnabled,
        linkLost: this.chat?.sessionId === this.sessionId && this.chat?.timelineLinkLost === true,
        onRetry: (): void => { this.data?.conversation.retryTimeline(); },
        onTaskRoot: (owner: string, tree: string): void => {
          if (owner === this.sessionId && tree !== this.timelineRoot && this.dockTabShown(index, tab.id)) {
            this.timelineRoot = tree;
          }
        },
        opening: this.chat?.sessionId === this.sessionId ? this.chat?.timeline : undefined,
        active: this.hasTimeline() && (index < 0 || (this.rightDock.expanded && this.rightDock.panes[index]?.active === tab.id)),
        writable: this.hasTimeline() && (this.selectedSubagent === undefined || this.selectedSubagent.mode === 'continuable'),
        running: this.chat?.sessionId === this.sessionId && this.chat?.running === true,
        onNotify: this.timelineNotifier(this.sessionId),
        onWeb: (): void => { this.openWeb(false); },
        onLink: (href: string): void => this.openConversationLink(href) })
    } else if (tab.kind === DesktopDockKind.FILES || tab.kind === DesktopDockKind.PREVIEW) {
      Stack({ alignContent: Alignment.TopStart }) {
        DesktopFilesPane({ host: this.data?.actions,
          ability: this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext'),
          sessionId: tab.sourceSessionId ?? this.sessionId, requested: this.dockStoredTab(index, tab.id)?.file,
          previewOnly: tab.kind === DesktopDockKind.PREVIEW, focusScope: tab.id, viewportWidth: this.workbenchWidth,
          bindPreviewRefresh: tab.kind === DesktopDockKind.PREVIEW ? this.dockPageRefreshBinding(tab.id) : undefined,
          navigatorBook: this.fileNavigators, navigatorLink: this.fileNavigatorBinding(index, tab),
          shown: this.dockTabShown(index, tab.id),
          directoryOpenTarget: this.workspaceFilesOpenTarget(index, tab, this.workspaceOpenInAppChoice),
          fileOpenOrigin: this.browserOrigin(), fileOpenLocale: this.sessionMenuLanguage,
          codeFamily: this.typography.codeFamily, typography: this.typography,
          interactiveHtml: this.codingTools.enabled,
          preferenceBook: this.fileSearchPreferences(),
          readDocumentView: tab.kind === DesktopDockKind.PREVIEW ? this.documentViewReader(tab.id) : undefined,
          onDocumentView: tab.kind === DesktopDockKind.PREVIEW ? this.documentViewWriter(index, tab.id) : undefined,
          onHide: (): void => this.closeDockTab(index, tab.id),
          onOpenFile: (path: string, name: string): void => {
            if (tab.kind === DesktopDockKind.PREVIEW) { this.replaceArtifact(index, tab, path, name); }
            else {
              this.focusDockPane(index);
              this.showArtifact(path, name, tab.sourceSessionId ?? this.sessionId);
            }
          },
          onOpenFileIn: (path: string, name: string, floating: boolean): void => {
            this.openArtifactIn(index, tab, path, name, floating);
          },
          originalFileMenuSerial: this.originalFileMenuOwner === index + ':' + tab.id ? this.originalFileMenuSerial : -1,
          originalFileMenuRows: this.originalFileMenuOwner === index + ':' + tab.id ? this.originalFileMenuRows : [],
          onOriginalFileMenuOpen: (serial: number, session: string, path: string, root: string, isDir: boolean): void => {
            if (session === (tab.sourceSessionId ?? this.sessionId) && this.dockTabShown(index, tab.id)) {
              this.openOriginalFileActions(index + ':' + tab.id, serial, session, path, root, isDir);
            }
          },
          onOriginalFileMenuClose: (serial: number, actionId: string): void => {
            this.finishOriginalFileMenu(index + ':' + tab.id, serial, actionId);
          },
          canReferenceWorkspaceFile: this.fileMenuCanReference(tab.sourceSessionId ?? this.sessionId),
          onReferenceWorkspaceFile: (path: string): void => {
            const session = tab.sourceSessionId ?? this.sessionId;
            if (this.pageActive && this.dockTabShown(index, tab.id) && this.fileMenuCanReference(session) &&
              desktopReferenceText(path, false, true)) {
              this.referenceOffer = { sessionId: session, path: path };
            }
          } })
        if (tab.kind === DesktopDockKind.PREVIEW && this.dockTabShown(index, tab.id)) {
          DesktopOriginalFilePreview({ host: this.data?.actions, launchUrl: this.hostUrl,
            sessionId: tab.sourceSessionId ?? this.sessionId, shown: true,
            path: this.dockStoredTab(index, tab.id)?.file?.path ?? '',
            name: this.dockStoredTab(index, tab.id)?.file?.name ?? '',
            line: this.dockStoredTab(index, tab.id)?.file?.line ?? 0 })
        }
      }.width('100%').height('100%')
    } else if (tab.kind === DesktopDockKind.TERMINAL) {
      DesktopTerminalPane({ host: this.data?.actions, sessionId: this.sessionId, appearance: this.appearance,
        shown: this.dockTabShown(index, tab.id),
        focusEligible: this.rightDock.focusedFloat ? this.rightDock.focusedFloat === tab.id : index === this.rightDock.focus,
        cellFontSize: this.typography.terminalSize, cellFontFamily: this.typography.terminalFamily,
        preferredTerminal: tab.terminalId ?? '', origin: this.browserOrigin(), pendingOccurrence: tab.terminalLaunch === true,
        observeRetention: (id: string, listener: (problem: string, code?: string) => void): (() => void) => {
          return this.data?.terminalRetentions.observe(this.sessionId, id, listener) ?? (() => {});
        },
        observeRoster: (sink: DesktopTerminalRosterSink): (() => void) => {
          return this.data?.terminalRosters.watch(this.sessionId, sink) ?? (() => {});
        },
        createRequest: this.terminalCreateRequest?.tabId === tab.id ? this.terminalCreateRequest : undefined,
        onCreateShortcut: (): void => {
          if (this.terminalCreateRequest?.tabId === tab.id) { this.terminalCreateRequest = undefined; }
        },
        onRename: (): void => { this.startTerminalRename(index, tab.id); },
        onCloseTerminal: (sessionId: string, id: string): void => {
          if (sessionId === this.sessionId && this.dockStoredTab(index, tab.id)?.terminalId === id) {
            this.closeDockTerminal(sessionId, tab.id, id);
          }
        },
        hiddenTerminal: (sessionId: string, id: string): boolean => this.data?.terminalClosures.hides(sessionId, id) === true,
        openInNewTab: (row: DesktopTerminalRow): boolean => this.openDockTerminal(index, tab.id, row),
        replaceInPlace: (sessionId: string, oldId: string, row: DesktopTerminalRow): boolean => {
          return this.replaceDockTerminal(sessionId, tab.id, oldId, row);
        },
        onTerminalSelected: (sessionId: string, id: string, title: string): void => {
          if (sessionId !== this.sessionId) { return; }
          if (!id && tab.id !== DesktopDockKind.TERMINAL) { this.removeDockTab(index, tab.id); }
          else if (id || !this.closingDockTerminals.has(JSON.stringify([sessionId, this.dockStoredTab(index, tab.id)?.terminalId]))) {
            this.setDock(desktopDockBindTerminal(this.rightDock, tab.id, id, title));
          }
        },
        onShortcut: (event: KeyEvent): boolean => {
          // fromTerminal：只吞终端里真能执行的双主键前缀，其余组合原样留给 PTY。
          if (this.dockOccurrenceShortcut(event, index, tab.id, false, true)) { return true; }
          if (event.type === KeyType.Down) {
            if (index < 0) { this.focusFloat(tab.id); } else { this.focusDockPane(index); }
          }
          return this.terminalShortcut(event);
        }, onHidePanel: (): void => {
          if (index < 0) { this.collapseFloatingTerminal(tab.id); } else { this.toggleRightDock(); }
        } })
    } else if (tab.kind === DesktopDockKind.PLUGIN) {
      // 只在活动槽里建 WebView：非活动页签由 DockPane 整列跳过，避免多份沙箱页常驻。
      DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK,
        sessionId: this.sessionId, compact: this.workbenchWidth < 768,
        onClose: (): void => { this.closeDockTab(index, tab.id); } })
        .width('100%').height('100%')
    } else if (tab.kind === DesktopDockKind.PLAN) {
      DesktopPlanPreviewPane({ host: this.data?.actions, sessionId: tab.sourceSessionId ?? this.sessionId,
        child: this.planSourceChild(tab.sourceSessionId ?? this.sessionId),
        document: this.dockStoredTab(index, tab.id)?.plan, shown: this.dockTabShown(index, tab.id),
        compact: this.workbenchWidth < 768,
        keyboardLinkScope: 'desktopPlanPreviewLink-' + index + '-' + this.sessionId + '-' + tab.id,
        onRecoveredTitle: (owner: string, document: DesktopPlanDocument, title: string): void => {
          this.setDock(desktopDockResolvePlanTitle(this.rightDock, tab.id, this.sessionId, owner, document, title));
        } })
    } else if (tab.kind === DesktopDockKind.COMPACTION) {
      DesktopCompactionPreviewPane({ markdown: this.dockStoredTab(index, tab.id)?.compactionMarkdown,
        typography: this.typography,
        keyboardLinkScope: this.dockTabShown(index, tab.id) ?
          'desktopCompactionPreviewLink-' + index + '-' + this.sessionId + '-' + tab.id : '',
        onLink: (href: string): void => this.openConversationLink(href) })
    } else if (tab.kind === DesktopDockKind.CHAT) {
      DesktopDockChatPane({ data: this.data, actions: this.dockChatActions(index, tab, this.data), replyMedia: this.replyMedia,
        settledLinkFocusOccurrence: this.dockSettledLinkFocusOccurrence(index, tab),
        developerTools: this.codingTools.enabled,
        target: tab.chat,
        sessionTitleActions: this.sessionTitleActions(tab.chat?.id ?? ''),
        sessionOpenInApp: this.sessionOpenInAppMenu(tab.chat?.id ?? ''),
        title: tab.title, directory: this.dockChatDirectory(tab), shown: this.dockTabShown(index, tab.id),
        pluginLaunchUrl: this.dockChatPluginPageVisible(index, tab) ? this.hostUrl : '',
        pluginCompatible: this.compatibleClientPlugins,
        pluginEpoch: this.skinPluginManagerEpoch,
        pluginPageVisible: this.dockChatPluginPageVisible(index, tab),
        busy: this.busySessions.includes(tab.chat?.id ?? ''), forking: this.forking,
        replyForkAllowed: this.sessionRowActionAllowed(tab.chat?.id ?? '', SESSION_FORK_ENDPOINT),
        composerPromptAllowed: this.sessionRowActionAllowed(tab.chat?.id ?? '', SESSION_PROMPT_ENDPOINT),
        composerCancelAllowed: this.sessionRowActionAllowed(tab.chat?.id ?? '', SESSION_CANCEL_ENDPOINT),
        composerUploadAllowed: this.sessionRowActionAllowed(tab.chat?.id ?? '', FILE_UPLOAD_ENDPOINT),
        exportingLog: this.activeLogExports.includes(tab.chat?.id ?? ''),
        stopping: this.stoppingSessions.includes(tab.chat?.id ?? ''),
        appearance: this.appearance, typography: this.typography, locale: this.sessionMenuLanguage,
        summaries: this.sessionSummaries,
        timelineDecimals: this.timelinePreferences.decimals, timelineSegmented: this.timelinePreferences.segmentedProgress })
        .overlay(this.SessionFeedbackOverlay(tab.id), { align: Alignment.Top })
    } else if (tab.kind === DesktopDockKind.BROWSER) {
      DesktopBrowserPane({ address: tab.browserAddress ?? '', restore: tab.restoreBrowser ?? false,
        savedHistory: tab.browserHistory,
        bindRefresh: this.dockPageRefreshBinding(tab.id),
        onPageShortcut: (event: KeyEvent): boolean => this.dockOccurrenceShortcut(event, index, tab.id),
        workspaceOrigin: this.browserOrigin(), onNavigated: this.dockBrowserNavigation(index, tab.id) })
    } else {
      DesktopChangesPane({ host: this.data?.actions, sessionId: tab.sourceSessionId ?? this.sessionId,
        target: this.dockStoredTab(index, tab.id)?.changes, changeLocation: this.dockStoredTab(index, tab.id)?.changeLocation,
        shown: this.dockTabShown(index, tab.id), locale: this.sessionMenuLanguage, codeFamily: this.typography.codeFamily,
        onViewChange: (owner: string, location: DesktopChangeLocation): void => {
          if (!this.pageActive || !this.dockTabShown(index, tab.id)) { return; }
          this.setDock(desktopDockUpdateChangeLocation(this.rightDock, index, tab.id, this.sessionId, owner, location));
        },
        onClose: (): void => this.closeDockTab(index, tab.id),
        onFile: (path: string, name: string, target: DesktopChangeTarget): void => {
          this.showChanges(target, tab.sourceSessionId ?? this.sessionId);
          this.focusDockPane(index);
          this.showArtifact(path, name, tab.sourceSessionId ?? this.sessionId);
        } })
    }
  }

  @Builder
  private DockTerminalHeading(index: number, tab: DesktopDockTab, compact: boolean) {
    DesktopTerminalTitle({ title: this.terminalRename?.tabId === tab.id ? this.terminalRename?.title ?? tab.title :
      this.dockStoredTab(index, tab.id)?.title ?? tab.title,
      agentControlled: this.dockStoredTab(index, tab.id)?.agentControlled === true,
      sandboxMode: this.dockStoredTab(index, tab.id)?.terminalSandbox ?? '',
      keyPrefix: index < 0 ? 'desktopFloatTerminal-' + tab.id : 'desktopDockTerminal-' + index + '-' + tab.id,
      compact: compact, editVersion: this.terminalRename?.tabId === tab.id ? this.terminalRename?.version ?? -1 : -1,
      onRenameFinished: (version: number, value: string, save: boolean): void => {
        this.finishTerminalRename(version, value, save);
      } })
  }

  @Builder
  private DockTitleIcon(kind: DesktopDockKind, key: string, title: string) {
    if (kind === DesktopDockKind.GUIDE) {
      Image($r('app.media.dsh_right_guide_compass')).key(key).width(16).height(16).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.FILES) {
      Image($r('app.media.dsh_file_folder')).key(key).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.BROWSER) {
      Image($r('app.media.dsh_browser_globe_outline')).key(key).width(14).height(14).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.PLAN) {
      Image($r('app.media.dsh_file_type_other')).key(key).width(16).height(16).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.COMPACTION) {
      Image($r('app.media.dsh_file_markdown')).key(key).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.PREVIEW) {
      Image(desktopFileTypeIcon(title)).key(key).width(16).height(16).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
    } else if (kind === DesktopDockKind.PLUGIN) {
      Image($r('app.media.dsh_plugin_pinwheel_outline')).key(key).width(16).height(16).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
    }
  }

  private dockTabTitle(tab: DesktopDockTab): ResourceStr {
    if (tab.kind === DesktopDockKind.GUIDE) { return $r('app.string.desktop_dock_guide_title'); }
    if (tab.kind === DesktopDockKind.PLAN && tab.plan?.callId && tab.planTitleResolved !== true) {
      return $r('app.string.desktop_plan_preview_title');
    }
    if (tab.kind === DesktopDockKind.FILES) { return $r('app.string.desktop_dock_file_tab'); }
    // 改动审阅与分叉会话的标签名是固定常量（模型层 title 保持原文，用于恢复布局与判等），
    // 展示层在这里换成资源，保证英文界面不出现中文。
    if (tab.kind === DesktopDockKind.CHANGES) { return $r('app.string.desktop_frame_dock_changes_tab'); }
    if (tab.kind === DesktopDockKind.CHAT && tab.title === '分叉会话') { return $r('app.string.desktop_frame_dock_forked_tab'); }
    if (tab.kind === DesktopDockKind.TERMINAL && tab.title === '终端') { return $r('app.string.desktop_terminal_title'); }
    if (tab.kind === DesktopDockKind.BROWSER && tab.title === '浏览器') { return $r('app.string.desktop_browser_title'); }
    // 时间线 tab 的 title 是模型层常量，展示层与可读名都要跟着界面语言走。
    if (tab.kind === DesktopDockKind.TIMELINE) { return $r('app.string.desktop_timeline_title'); }
    if (tab.kind === DesktopDockKind.PLUGIN) {
      // 与 WebUI 的 page 标题一致：已打开页签带着 `TabRecord.title` 时优先显示它，
      // 只有标题为空才回退到定义标题（`plugins.bundle.config` 这类按地址解析的标题不回吐合成地址）。
      return tab.title.length > 0 ? tab.title : $r('app.string.desktop_native_plugin_dock_title');
    }
    return tab.title;
  }

  private dockTabActionWidth(index: number, tab: DesktopDockTab): number {
    let extras: number = DOCK_TAB_START_BORDER;
    if (this.dockTabMayClose(index, tab)) { extras += DOCK_TAB_CLOSE_WIDTH + DOCK_TAB_ACTION_GAP; }
    if (this.rightDock.panes[index]?.active === tab.id) { extras += DOCK_TAB_MORE_WIDTH + DOCK_TAB_ACTION_GAP; }
    return extras;
  }

  private dockTabTitleMaxWidth(index: number, tab: DesktopDockTab): number {
    const extras: number = this.dockTabActionWidth(index, tab);
    const cap: number = DOCK_TAB_TITLE_MAX_WIDTH - extras;
    if (index !== 0 || this.rightDock.panes.length !== 1 || this.dockFullscreen() ||
      tab.kind !== DesktopDockKind.CHAT || this.rightDock.panes[index]?.active !== tab.id) {
      return cap;
    }
    // Fit the active pill in the measured strip while preserving the existing action targets.
    // WebUI 的 chip 水平内边距是 10px（ConversationRoot.module.css:254-261），比原来的 7/2 多 11vp；
    // 上限按 chip 外宽计，这里把多出的 11vp 一起扣掉，保证整条 tab 条不溢出、动作靶不变。
    const chipPaddingGrowth: number = DOCK_TAB_CHIP_PADDING - DOCK_TAB_CHIP_PADDING_LEGACY;
    const available: number = this.firstDockTabViewportWidth - extras - chipPaddingGrowth;
    // Keep at least the existing title height in width before fitting the pill; narrow/unknown falls back to cap.
    return available >= DOCK_TAB_TITLE_HEIGHT ?
      Math.max(DOCK_TAB_MIN_WIDTH - extras, Math.min(cap, available)) : cap;
  }

  /**
   * DockTab 最外 Row 上的祖先悬停：Row 始终挂载，避免关闭钮显隐切换导致 hover 抖动。
   * 离场只清同一 id，防止前一个页签晚到的 leave 清掉后一个页签刚写入的悬停态。
   */
  private dockTabRowHover(index: number, tabId: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    const id: string = 'dockTab-' + index + '-' + tabId;
    if (hovered) {
      if (this.hoveredDockTabRow !== id) { this.hoveredDockTabRow = id; }
      return;
    }
    if (this.hoveredDockTabRow === id) { this.hoveredDockTabRow = ''; }
  }

  /** `.tab:hover` 覆盖页签本体或其关闭/更多子钮时都算 chip 悬停（CSS 伪类随祖先链）。 */
  private dockTabHovered(index: number, tabId: string): boolean {
    const id: string = 'dockTab-' + index + '-' + tabId;
    const hovered = this.hoveredChromeButton;
    return this.hoveredDockTabRow === id || hovered === id ||
      hovered === 'dockClose-' + index + '-' + tabId || hovered === 'dockMore-' + index + '-' + tabId;
  }

  /** 记录单个页签内部控件（标题 / 关闭 / 更多）的精确焦点，blur 只清同一元素，避免 Title→Close 晚到 blur 误清。 */
  private dockTabFocus(id: string, focused: boolean): void {
    if (focused) { this.focusedDockTabButton = id; return; }
    if (this.focusedDockTabButton === id) { this.focusedDockTabButton = ''; }
  }

  private dockTabFocused(index: number, tabId: string): boolean {
    const focused = this.focusedDockTabButton;
    return focused === 'dockTab-' + index + '-' + tabId || focused === 'dockClose-' + index + '-' + tabId ||
      focused === 'dockMore-' + index + '-' + tabId;
  }

  /**
   * WebUI `closeWithPaneFocus`（dsh-client-ui-sidebar-right/src/client/shell/close-focus.ts）原生续接：
   * 只在 removeDockTab 实际移除后调度；下一帧布局完成并握手通过才 requestFocus 目标页签标题。
   * 同一 pane.id 仍在时取该 pane 的真实 active；仅空 pane 合并使原 pane.id 消失才回退当前 active pane。
   */
  private scheduleDockTabFocusContinuation(layout: DesktopDockLayout, paneId: number, removedId: string,
    closedFocus: string, owner: DesktopWorkspaceData | undefined, host: DesktopHostActions | undefined,
    session: string): void {
    if (paneId < 0 || session.length === 0) { return; }
    const samePaneIndex: number = layout.panes.findIndex((pane: DesktopDockPane): boolean => pane.id === paneId);
    const targetIndex: number = samePaneIndex >= 0 ? samePaneIndex : layout.focus;
    const targetPane = layout.panes[targetIndex];
    const target: string = targetPane?.active ?? '';
    if (targetPane === undefined || target.length === 0 || target === removedId ||
      !targetPane.tabs.some((tab: DesktopDockTab): boolean => tab.id === target)) { return; }
    const key: string = 'desktopDockTab-' + targetIndex + '-' + target;
    const token: number = ++this.dockTabFocusContinuation;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (token !== this.dockTabFocusContinuation || !this.pageActive || !this.pageVisible ||
        this.panel !== 'session' || this.settingsOpen || this.switching || !this.readingFocused) { return; }
      if (this.data !== owner || this.data?.actions !== host || this.sessionId !== session) { return; }
      if (this.rightDock !== layout || !this.rightDock.expanded || this.rightDock.focusedFloat.length > 0) { return; }
      if (this.focusedDockTabButton.length > 0 && this.focusedDockTabButton !== closedFocus) { return; }
      if (this.focusedSessionRow.length > 0 || this.focusedWorkspaceRow.length > 0 ||
        this.focusedWorkspaceMenu.length > 0 || this.focusedPanelRow.length > 0 ||
        this.scheduleLauncherFocus || this.schedulePinFocus || this.sidebarRowContext !== undefined) { return; }
      if (this.dockTabContext !== undefined || this.terminalRename !== undefined ||
        this.pluginShellTarget.length > 0 || this.externalDirectoryVisit > 0 ||
        this.accountOnboarding.visible || this.quotaDialogToken >= 0 ||
        this.searchOpen || this.renameOpen || this.logDialog >= 0) { return; }
      const pane = this.rightDock.panes[targetIndex];
      if (pane === undefined || pane.active !== target) { return; }
      if (samePaneIndex >= 0 && pane.id !== paneId) { return; }
      if (samePaneIndex < 0 && pane.id === paneId) { return; }
      if (!pane.tabs.some((tab: DesktopDockTab): boolean => tab.id === target)) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(key);
      } catch (_) {}
    }));
  }

  /** dockkit `.tabClose` 在 active、chip 悬停或页签内部聚焦（:focus-within）时可见可点。 */
  private dockTabCloseShown(index: number, tabId: string): boolean {
    return this.dockTabHovered(index, tabId) || this.dockTabFocused(index, tabId) ||
      this.rightDock.panes[index]?.active === tabId;
  }

  /**
   * 标题渐隐层末端的不透明底色：WebUI 的 mask 只裁掉标题像素、保留 chip 底色，原生用同色渐变压回去，
   * 所以必须取 chip 当前实际落地的底。活动 chip 是 `desktop_dock_tab_active`（= `--dsw-alias-markdown-tag`），
   * 拖拽着陆提示时条底是 `workspace_selection`，其余 chip 透明、露出坞的 `start_window_background`。
   * quiet 页签（单窗格唯一 GUIDE，dockkit.module.css:535-547）无激活底，按坞底 / 拖拽提示取色。
   */
  private dockTabFadeFill(index: number, tabId: string): ResourceColor {
    if (this.dockTabQuiet(index, tabId)) {
      return this.dockDropCue === 'pane-' + index ? $r('app.color.workspace_selection') :
        $r('app.color.start_window_background');
    }
    // CSS `@media (hover:hover) .tab:hover`（0,2,0）优先于 `.tabActive`（0,1,0）：
    // 激活 chip 悬停时同样换成半透明 wash，实底回退坞底，由渐隐层叠的第二层 wash 补齐。
    if (this.rightDock.panes[index]?.active === tabId && !this.dockTabHovered(index, tabId)) {
      return $r('app.color.desktop_dock_tab_active');
    }
    if (this.dockDropCue === 'pane-' + index) { return $r('app.color.workspace_selection'); }
    return $r('app.color.start_window_background');
  }

  /**
   * dockkit `.tabTitle` 的末端渐隐：基础 16px（`mask-image: linear-gradient(to right, black calc(100% - 16px), transparent)`）。
   * WebUI 在激活/悬停时把渐隐改为从 30px 处开始、14px 处全透明，是因为 `.tabClose` 压在标题末端 14px 之上；
   * 原生关闭钮是标题外的独立命中靶，不覆盖标题，因此统一沿用基础 16px 渐隐。
   * 悬停时 chip 另叠 `desktop_surface_hover` 的半透明 wash，第二层渐变同步补上，末端与 chip 实底一致。
   * 覆盖层只负责绘制，不拦截命中也不进入无障碍树。
   */
  @Builder
  private DockTabTitleFade(index: number, tabId: string) {
    Stack() {
      Row().width('100%').height('100%')
        .linearGradient({ direction: GradientDirection.Right, colors: [
          [Color.Transparent, 0], [this.dockTabFadeFill(index, tabId), 1]
        ] })
      if (!this.dockTabQuiet(index, tabId) && this.dockTabHovered(index, tabId)) {
        Row().width('100%').height('100%')
          .linearGradient({ direction: GradientDirection.Right, colors: [
            [Color.Transparent, 0], [$r('app.color.desktop_surface_hover'), 1]
          ] })
      }
    }.width(DOCK_TAB_TITLE_FADE).height('100%').hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }

  @Builder
  private DockTab(index: number, tab: DesktopDockTab) {
    Row({ space: DOCK_TAB_ACTION_GAP }) {
      if (this.terminalRename?.tabId === tab.id) {
        Row() { this.DockTerminalHeading(index, tab, true) }
          // WebUI ConversationRoot.module.css:254-261：tab chip 的水平内边距左右各 10。
          .height(28).padding({ left: 10, right: 10 }).constraintSize({ maxWidth: 200 })
      } else {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          if (tab.kind === DesktopDockKind.TERMINAL) {
            this.DockTerminalHeading(index, tab, true)
          } else {
            Row({ space: DOCK_TAB_TITLE_GAP }) {
              this.DockTitleIcon(tab.kind, 'desktopDockTabIcon-' + index + '-' + tab.id, tab.title)
              Text(this.dockTabTitle(tab.kind === DesktopDockKind.PLAN ?
                this.dockStoredTab(index, tab.id) ?? tab : tab))
                // 页签字号取正文下一档 secondary（dockkit.module.css:413 `--dsh-content-font-size-secondary`，13px 基线）。
                // 字色静止取 `--dsw-alias-label-secondary`（:412 `.tab`），活动态取
                // `--dsw-alias-label-primary`（:527-530 `.tabActive`）；quiet 页签恒取 label-primary（:535-537 `.tab.tabQuiet`）。
                .fontSize(desktopSecondaryFontSize(this.typography.textSize)).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .fontColor(this.rightDock.panes[index]?.active === tab.id || this.dockTabQuiet(index, tab.id) ?
                  $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
            }.overlay(this.DockTabTitleFade(index, tab.id), { align: Alignment.End })
          }
        // WebUI ConversationRoot.module.css:254-261：参考注释明示 chip 的水平内边距是 10px。
        }.key('desktopDockTab-' + index + '-' + tab.id).height(DOCK_TAB_TITLE_HEIGHT).padding({ left: 10, right: 10 })
          .constraintSize({ minWidth: DOCK_TAB_MIN_WIDTH - this.dockTabActionWidth(index, tab), maxWidth: this.dockTabTitleMaxWidth(index, tab) })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onFocus((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, true); })
          .onBlur((): void => { this.dockTabFocus('dockTab-' + index + '-' + tab.id, false); })
          .accessibilitySelected(this.rightDock.panes[index]?.active === tab.id)
          .onClick((): void => { this.selectDockTab(index, tab.id); })
          .onMouse((event: MouseEvent): void => { this.dockTabMouse(event, index, tab.id); })
          .onHover((hovered: boolean): void => {
            // 非活动 chip 的 hover 铺 WebUI `interactive-bg-hover` 的半透明 wash；活动 chip 悬停时
            // `.tab:hover` 也覆盖 `.tabActive`，底色统一由外层 Row 按状态绘制；quiet 页签无悬停底。
            this.chromeHover('dockTab-' + index + '-' + tab.id, hovered);
            if (!hovered && this.dockMiddlePress?.pane === index && this.dockMiddlePress?.tab === tab.id) {
              this.dockMiddlePress = undefined;
            }
            if (!hovered && this.dockPrimaryPress?.pane === index && this.dockPrimaryPress?.tab === tab.id) {
              this.dockPrimaryPress = undefined;
            }
          })
          .onKeyEvent((event: KeyEvent): boolean => this.dockTabKey(event, index, tab.id))
          .bindMenu(this.isDockTabContext(index, tab.id), this.dockTabMenu(index, tab),
            this.dockTabContextOptions(index, tab.id))
          .priorityGesture(GestureGroup(GestureMode.Parallel,
            PanGesture({ direction: PanDirection.All, distance: DOCK_TAB_DRAG_DISTANCE })
              .onActionStart((event: GestureEvent): void => { this.beginDockDrag(event, index, tab, true); })
              .onActionUpdate((event: GestureEvent): void => { this.updateDockDrag(event); })
              .onActionEnd((event: GestureEvent): void => { this.updateDockDrag(event); this.endDockDrag(true); })
              .onActionCancel((): void => { this.endDockDrag(false); }),
            LongPressGesture({ duration: 300 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
              .onAction((event: GestureEvent): void => { this.beginDockDrag(event, index, tab, false); })
              .onActionEnd((): void => { this.disarmDockDrag(); })
              .onActionCancel((): void => { this.disarmDockDrag(); }),
            TapGesture({ count: 2, distanceThreshold: 6 }).onAction((): void => {
              if (tab.kind === DesktopDockKind.TERMINAL) { this.startTerminalRename(index, tab.id); }
            }))).hoverEffect(HoverEffect.None).borderRadius(Radius.S)
      }
      if (this.dockTabMayClose(index, tab)) {
        Stack({ alignContent: Alignment.Center }) {
          if (!this.dockTabCloseShown(index, tab.id)) {
            // WebUI 关闭钮隐藏时 pointer-events:none，点击穿透给外层页签；原生同尺寸透明区域承接该命中。
            Row()
              .key('desktopDockCloseHit-' + index + '-' + tab.id)
              .width(DOCK_TAB_CLOSE_WIDTH).height(DOCK_TAB_CLOSE_WIDTH)
              .backgroundColor(Color.Transparent)
              .accessibilityLevel('no').focusable(false)
              .onClick((): void => { this.selectDockTab(index, tab.id); })
          }
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close_fill')).width(14).height(14).supportSvg2(true)
              .colorFilter(this.hoveredChromeButton === 'dockClose-' + index + '-' + tab.id ?
                $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
              .opacity(this.dockTabCloseShown(index, tab.id) ? 1 : 0)
              .accessibilityLevel('no')
          }.key('desktopDockClose-' + index + '-' + tab.id).width(DOCK_TAB_CLOSE_WIDTH).height(DOCK_TAB_CLOSE_WIDTH).padding(0)
            // WebUI dockkit `.tabClose`：20×20 命中靶、14px close-fill、radius-sm(8)、label-tertiary，
            // 常态透明且不可点，hover/active 才显（hover 换 label-primary）；隐藏时不吃触屏点击。
            .borderRadius(8).backgroundColor(this.chromeHoverFill('dockClose-' + index + '-' + tab.id))
            .hitTestBehavior(this.dockTabCloseShown(index, tab.id) ? HitTestMode.Default : HitTestMode.None)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onFocus((): void => { this.dockTabFocus('dockClose-' + index + '-' + tab.id, true); })
            .onBlur((): void => { this.dockTabFocus('dockClose-' + index + '-' + tab.id, false); })
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.chromeHover('dockClose-' + index + '-' + tab.id, hovered); })
            .accessibilityText($r('app.string.desktop_dock_close_tab_label',
              this.accessibilityLabel(this.dockTabTitle(tab)))).onClick((): void => this.closeDockTab(index, tab.id))
        }.width(DOCK_TAB_CLOSE_WIDTH).height(DOCK_TAB_CLOSE_WIDTH)
      }
      if (this.rightDock.panes[index]?.active === tab.id) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true)
        }.width(DOCK_TAB_MORE_WIDTH).height(24).padding(0)
          .key('desktopDockTabMenu-' + index + '-' + tab.id).accessibilityText($r('app.string.desktop_dock_tab_actions',
            this.accessibilityLabel(this.dockTabTitle(tab))))
          .borderRadius(6).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onFocus((): void => { this.dockTabFocus('dockMore-' + index + '-' + tab.id, true); })
          .onBlur((): void => { this.dockTabFocus('dockMore-' + index + '-' + tab.id, false); })
          .backgroundColor(this.chromeHoverFill('dockMore-' + index + '-' + tab.id))
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.chromeHover('dockMore-' + index + '-' + tab.id, hovered); })
          .bindMenu(this.dockTabMenu(index, tab), desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG))
      }
    }.height(28).borderRadius(8).hoverEffect(HoverEffect.None)
      .border({ width: { left: DOCK_TAB_START_BORDER }, color: this.dockDropCue === tab.id ? $r('app.color.desktop_state_business_primary') : Color.Transparent })
      // `.tab.tabQuiet`（dockkit.module.css:535-547，0,2,0 优先级高于 `.tabActive`）不铺激活底、不铺悬停底。
      // @media (hover:hover) `.tab:hover`（0,2,0）优先于 `.tabActive`（0,1,0）：激活态悬停也换成 wash。
      .backgroundColor(this.dockTabQuiet(index, tab.id) ? Color.Transparent :
        this.dockTabHovered(index, tab.id) ? $r('app.color.desktop_surface_hover') :
        this.rightDock.panes[index]?.active === tab.id ? $r('app.color.desktop_dock_tab_active') : Color.Transparent)
      .onAreaChange((_, area: Area): void => { this.observeDockTabArea(index, tab.id, area); })
      .onHover((hovered: boolean): void => { this.dockTabRowHover(index, tab.id, hovered); })
  }

  @Builder
  private DockGuideEntryContent(key: string, title: Resource, artwork: Resource, description?: Resource,
    shortcut: string = '') {
    Row({ space: 14 }) {
      Stack() {
        Image(artwork).key(key + '-artwork').width(description === undefined ? 22 : 26)
          .height(description === undefined ? 22 : 26).supportSvg2(true).draggable(false).accessibilityLevel('no')
      }.width(26).height(26)
      Column({ space: 3 }) {
        Text(title).fontSize(14).lineHeight(20).fontColor($r('sys.color.font_primary')).width('100%')
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (description !== undefined) {
          Text(description).key(key + '-description').fontSize(11).lineHeight(15)
            .fontColor($r('sys.color.font_tertiary')).width('100%')
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (shortcut) {
        Text(shortcut).fontSize(11).fontColor($r('sys.color.font_tertiary')).maxLines(1)
      }
    }.width('100%')
  }

  @Builder
  private DockGuideEntry(key: string, title: Resource, artwork: Resource, description: Resource,
    shortcut: string, action: () => void) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.DockGuideEntryContent(key, title, artwork, description, shortcut)
    }.key(key).width('100%').constraintSize({ minHeight: 56, maxWidth: 380 })
      .padding({ left: 20, right: 20, top: 14, bottom: 14 })
      .border({ width: 0.5, radius: 20, color: $r('app.color.desktop_dock_guide_border') })
      .backgroundColor(this.hoveredChromeButton === key ? $r('app.color.desktop_surface_hover') :
        $r('app.color.desktop_dock_guide_fill')).focusOnTouch(false).focusBox(desktopFocusBox())
      .onHover((hovered: boolean): void => { this.chromeHover(key, hovered); })
      .accessibilityText(title).accessibilityDescription(description).onClick(action).hoverEffect(HoverEffect.None)
  }

  @Builder
  private DockGuide(index: number, guideId: string = '') {
    Scroll() {
      Column({ space: 14 }) {
        Image($r('app.media.dsh_right_guide_hero')).key('desktopDockGuideCompass-' + index)
          .width(56).height(56).supportSvg2(true)
          .margin({ bottom: 16 }).draggable(false).accessibilityLevel('no')
        this.DockGuideEntry('desktopDockGuideFiles-' + index, $r('app.string.desktop_dock_guide_files'),
          $r('app.media.dsh_right_guide_files'), $r('app.string.desktop_dock_guide_files_hint'),
          this.dockGuideShortcut(DesktopShortcut.FILES), (): void => { this.openDockFiles(index, guideId); })
        DesktopTerminalGuide({ host: this.data?.actions, sessionId: this.sessionId, origin: this.browserOrigin(),
          createKey: 'desktopDockGuideTerminal-' + index, shellKey: 'desktopDockGuideTerminalShell-' + index,
          canCreate: this.data !== undefined && this.sessionId.length > 0,
          shortcutText: this.dockGuideShortcut(DesktopShortcut.NEW_TERMINAL),
          onCreate: (): void => { this.launchDockTerminal(index, '', guideId); },
          onShellCreate: (shellPath: string): void => { this.launchDockTerminal(index, shellPath, guideId); } })
          .width('100%').constraintSize({ maxWidth: 380 })
        this.DockGuideEntry('desktopDockGuideBrowser-' + index, $r('app.string.desktop_browser_title'),
          $r('app.media.dsh_right_guide_browser'), $r('app.string.desktop_dock_guide_browser_hint'),
          this.dockGuideShortcut(DesktopShortcut.NEW_BROWSER), (): void => {
            if (!guideId || this.dockTabShown(index, guideId)) {
              this.openBrowser(index, '', this.accessibilityLabel($r('app.string.desktop_browser_title')), guideId);
            }
          })
        // 原始插件面板：插件自带设置/交互在右侧坞里开，当前会话留在左边继续可见。
        this.DockGuideEntry('desktopDockGuidePlugin-' + index, $r('app.string.desktop_native_plugin_dock_title'),
          $r('app.media.dsh_plugin_pinwheel_outline'), $r('app.string.desktop_native_plugin_dock_hint'), '',
          (): void => {
            if (!guideId || this.dockTabShown(index, guideId)) { this.openDockPlugin(index, guideId); }
          })
        if (this.hasTimeline()) {
          this.DockGuideEntry('desktopDockGuideTimeline', $r('app.string.desktop_timeline_title'),
            $r('app.media.dsh_timeline_icon'), $r('app.string.desktop_dock_guide_timeline_hint'), '',
            (): void => { this.openDockTimeline(index, guideId); })
        }
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.DockGuideEntryContent('desktopDockGuideMore-' + index, $r('app.string.desktop_plugin_entry_more_tools'),
            $r('app.media.dsh_right_more_tools'))
        }.key('desktopDockGuideMore-' + index).width('100%').constraintSize({ minHeight: 56, maxWidth: 380 })
          .padding({ left: 20, right: 20, top: 14, bottom: 14 })
          .border({ width: 0.5, radius: 20, color: $r('app.color.desktop_dock_guide_border') })
          .backgroundColor(this.hoveredChromeButton === 'dockGuideMore-' + index ? $r('app.color.desktop_surface_hover') :
            $r('app.color.desktop_dock_guide_fill')).focusOnTouch(false).focusBox(desktopFocusBox())
          .onHover((hovered: boolean): void => { this.chromeHover('dockGuideMore-' + index, hovered); })
          .accessibilityText($r('app.string.desktop_plugin_entry_more_tools'))
          .bindMenu(this.dockGuideMoreItems(index, guideId),
            desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None)
      }.width('100%').padding({ top: 14, right: 24, bottom: 14, left: 24 }).alignItems(HorizontalAlign.Center)
    }.key('desktopDockGuideScroll-' + index).width('100%').height('100%').align(Alignment.Center)
    .fadingEdge(true)
      .scrollBar(BarState.Auto)
  }

  @Builder
  private DockPane(index: number) {
    Column() {
      Row({ space: 4 }) {
        // 全屏坞隐藏侧栏，只有第一个窗格需要补回页脚的设置和账号菜单。
        if (this.dockWindowMenuVisible(index)) { this.WindowMenuButton() }
        Scroll(this.dockTabScrollers[index]) {
          Row({ space: 4 }) {
            ForEach(this.rightDock.panes[index]?.tabs ?? [], (tab: DesktopDockTab): void => {
              this.DockTab(index, tab)
            }, (tab: DesktopDockTab): string => this.sessionId + ':' + tab.id + ':' + tab.title)
          }
        }.key('desktopDockTabStrip-' + index).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(DOCK_TAB_STRIP_FADE) })
          .align(Alignment.Start)
          .onAreaChange((previous: Area, area: Area): void => { this.observeDockTabViewport(index, previous, area); })
          .enableScrollInteraction(!this.dockDragTitle).layoutWeight(1)
        if (!this.rightDock.panes[index]?.tabs.some((tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.GUIDE)) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true)
          }.key('desktopDockAdd-' + index)
            // WebUI dockkit `IconPlusOutlineRegular size={14}`：产品描边加号，28px 方靶 + hover 填充。
            .height(28).width(28).padding(0).borderRadius(8).accessibilityText($r('app.string.desktop_dock_guide_add_tab'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .backgroundColor(this.chromeHoverFill('dockAdd-' + index)).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.chromeHover('dockAdd-' + index, hovered); })
            .onClick((): void => { this.setDock(this.dockWithGuide(this.rightDock, index)); })
        }
        if (this.canSplitDock() || this.rightDock.panes.length === 2) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_right_split_pane')).width(16).height(16).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
          }.key((this.rightDock.panes.length === 2 ? 'desktopDockMerge-' : 'desktopDockSplit-') + index)
            .height(28).width(28).padding(0).borderRadius(8)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // WebUI SidebarRight.module.css:174-178：图标钮 hover 用 interactive-bg-hover 填充。
            .backgroundColor(this.chromeHoverFill('dockSplit-' + index)).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.chromeHover('dockSplit-' + index, hovered); })
            .accessibilityText(this.rightDock.panes.length === 2 ? $r('app.string.desktop_dock_guide_merge') :
              $r('app.string.desktop_dock_guide_split'))
            .onClick((): void => {
              if (this.rightDock.panes.length === 2) { this.setDock(desktopDockMerge(this.rightDock, index)); }
              else { this.splitDock(); }
            })
        }
        if (index === this.rightDock.panes.length - 1) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.dockFullscreen() ? $r('app.media.dsh_right_restore') : $r('app.media.dsh_right_fullscreen'))
              .width(16).height(16).colorFilter($r('sys.color.font_primary')).accessibilityLevel('no')
          }.key('desktopDockFullscreen').width(28).height(28).padding(0).borderRadius(8)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // WebUI SidebarRight.module.css:174-178：图标钮 hover 用 interactive-bg-hover 填充。
            .backgroundColor(this.chromeHoverFill('dockFullscreen')).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.chromeHover('dockFullscreen', hovered); })
            .accessibilityText(this.dockFullscreenLabel(this.dockFullscreen())).enabled(!this.dockAutoFullscreen())
            .onClick((): void => this.toggleDockFullscreen())
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.sidebar_toggle')).width(16).height(16).rotate({ angle: 180 })
              .colorFilter($r('sys.color.font_primary')).accessibilityLevel('no')
          }.key('desktopDockCollapse').width(28).height(28).padding(0).borderRadius(8).accessibilityText($r('app.string.desktop_dock_collapse'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .backgroundColor(this.chromeHoverFill('dockCollapse')).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.chromeHover('dockCollapse', hovered); })
            .onClick((): void => this.toggleRightDock())
        }
      }.width('100%').height(38).padding({ left: 10, right: 6, top: 10 })
        .backgroundColor(this.dockDropCue === 'pane-' + index ? $r('app.color.workspace_selection') : Color.Transparent)
      Stack() {
        if (!this.rightDock.panes[index]?.tabs.length) {
          this.DockGuide(index)
        } else {
          ForEach(this.rightDock.panes[index]?.tabs ?? [], (tab: DesktopDockTab): void => {
            // 非活动的 CHAT 标签不再挂着整棵会话面板（以前即使藏起来也照样挂在栈里）。
            // PLUGIN 更贵：一份沙箱 WebView + 同源页面；非活动时整列不建，只留页签。
            if ((tab.kind !== DesktopDockKind.CHAT && tab.kind !== DesktopDockKind.PLUGIN) ||
              this.rightDock.panes[index]?.active === tab.id) {
              Column() { this.DockBody(index, tab) }
                .width('100%').height('100%')
                .visibility(this.rightDock.panes[index]?.active === tab.id ? Visibility.Visible : Visibility.None)
                // R15 a11y F1：非活动页签常驻仅改 visibility；显式禁用、禁命中并隐藏整棵读屏子树。
                .enabled(this.rightDock.panes[index]?.active === tab.id)
                .hitTestBehavior(this.rightDock.panes[index]?.active === tab.id ? HitTestMode.Default : HitTestMode.None)
                .accessibilityLevel(this.rightDock.panes[index]?.active === tab.id ? 'auto' : 'no-hide-descendants')
            }
          }, (tab: DesktopDockTab): string => this.sessionId + ':' + tab.id)
        }
        if (this.dockDropCue === 'split-left' || this.dockDropCue === 'split-right') {
          Row() {
            if (this.dockDropCue === 'split-right') { Blank() }
            Column().width('20%').height('100%').backgroundColor($r('app.color.workspace_selection'))
          }.width('100%').height('100%').hitTestBehavior(HitTestMode.None)
        }
      }.width('100%').layoutWeight(1)
    }.key('desktopDockPane-' + index).layoutWeight(this.dockPaneWeight(index)).height('100%')
      .onKeyEvent((event: KeyEvent): boolean => this.dockOccurrenceShortcut(event, index, '', true))
      .onAreaChange((_, area: Area): void => { this.dockPaneBounds.set(index, area); })
      .onTouch((event: TouchEvent): void => { if (event.type === TouchType.Down) { this.focusDockPane(index); } })
  }

  @Builder
  private RightDock() {
    Row() {
      Row() {
        this.DockPane(0)
        if (this.rightDock.panes.length === 2) {
          this.DockResizeHandle(true)
          this.DockPane(1)
        }
      }.width('100%').height('100%')
        // 嵌入坞主机（非浮板）对齐 WebUI dockkit.module.css:170-173 `.tabHost:not(.float)`：
        // 底取 bg-base、无内边距 / 圆角 / 投影；浮动卡外壳只属于 `.float`（见 FloatingDockPane）。
        .backgroundColor($r('app.color.start_window_background'))
    }.key('desktopRightDock').width('100%').height('100%')
      .backgroundColor($r('app.color.start_window_background'))
      .onAreaChange((_, area: Area): void => { this.dockBounds = area; })
  }

  @Builder
  private FloatingDockPane(panel: DesktopDockFloat) {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Column() {
        Row({ space: 3 }) {
          if (this.terminalRename?.tabId === panel.tab.id) {
            Row() { this.DockTerminalHeading(-1, panel.tab, false) }
              .layoutWeight(1).height(36).padding({ left: 11 }).justifyContent(FlexAlign.Start)
          } else {
            Row() {
              if (panel.tab.kind === DesktopDockKind.TERMINAL) {
                this.DockTerminalHeading(-1, panel.tab, false)
              } else {
                Row({ space: 4 }) {
                  this.DockTitleIcon(panel.tab.kind, 'desktopDockFloatIcon-' + panel.tab.id, panel.tab.title)
                  Text(this.dockTabTitle(panel.tab.kind === DesktopDockKind.PLAN ?
                    this.dockStoredTab(-1, panel.tab.id) ?? panel.tab : panel.tab))
                    .fontSize(13).fontWeight(FontWeight.Medium).maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
                }
              }
            }
              .layoutWeight(1).height(36).padding({ left: 11 }).justifyContent(FlexAlign.Start)
              .key('desktopDockFloatTitle-' + panel.tab.id)
              .gesture(GestureGroup(GestureMode.Exclusive, PanGesture({ direction: PanDirection.All, distance: 3 })
                .onActionStart((event: GestureEvent): void => { this.beginDockDrag(event, -1, panel.tab, true); })
                .onActionUpdate((event: GestureEvent): void => { this.updateDockDrag(event); })
                .onActionEnd((event: GestureEvent): void => { this.updateDockDrag(event); this.endDockDrag(true); })
                .onActionCancel((): void => { this.endDockDrag(false); }),
                TapGesture({ count: 2, distanceThreshold: 2 }).onAction((): void => {
                  if (panel.tab.kind === DesktopDockKind.TERMINAL) { this.startTerminalRename(-1, panel.tab.id); }
                })))
          }
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.sidebar_toggle')).width(16).height(16).rotate({ angle: 180 })
              .colorFilter($r('sys.color.font_primary')).accessibilityLevel('no')
          }.width(31).height(30).padding(0).key('desktopDockFloatSeat-' + panel.tab.id)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.desktop_dock_return')).onClick((): void => {
              this.setDock(desktopDockSeatFloat(this.rightDock, panel.tab.id));
            }).hoverEffect(HoverEffect.Auto)
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(13).height(13)
              .accessibilityLevel('no')
          }.width(29).height(30).padding(0).key('desktopDockFloatClose-' + panel.tab.id)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.desktop_dock_close_float',
              this.accessibilityLabel(this.dockTabTitle(panel.tab)))).onClick((): void => { this.closeDockTab(-1, panel.tab.id); }).hoverEffect(HoverEffect.Auto)
        }.height(36).width('100%').padding({ right: 4 })
          .backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)
          .systemMaterial(controlMaterial())
          .border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })
        Column() { this.DockBody(-1, panel.tab) }.width('100%').layoutWeight(1)
          .backgroundColor($r('app.color.desktop_surface_layer2'))
      }.width('100%').height('100%')
      Stack() {
        Image($r('app.media.dsh_right_fullscreen')).width(11).height(11)
      }.width(21).height(21).backgroundColor($r('app.color.workspace_panel'))
        .key('desktopDockFloatResize-' + panel.tab.id).accessibilityText($r('app.string.desktop_dock_float_resize'))
        .gesture(PanGesture({ direction: PanDirection.All, distance: 1 })
          .onActionStart((): void => { this.beginFloatGesture(panel.tab.id); })
          .onActionUpdate((event: GestureEvent): void => { this.updateFloatResize(event.offsetX, event.offsetY); })
          .onActionEnd((): void => { this.finishFloatResize(true); })
          .onActionCancel((): void => { this.finishFloatResize(false); }))
    }.key('desktopDockFloat-' + panel.tab.id)
      .onKeyEvent((event: KeyEvent): boolean => this.dockOccurrenceShortcut(event, -1, panel.tab.id, true))
      .width(this.floatDisplayRect(panel.tab.id).width).height(this.floatDisplayRect(panel.tab.id).height)
      .position({ x: this.floatDisplayRect(panel.tab.id).x, y: this.floatDisplayRect(panel.tab.id).y })
      .zIndex(this.floatZOrder(panel.tab.id)).clip(true).borderRadius(DESKTOP_RADIUS_PANEL)
      // WebUI dockkit.module.css `.float`：背景 bg-layer-2、半径 --dsw-radius-panel(28)、没有独立边框，
      // 外沿由 prominent elevation 的 l2 描边给出（`--dsw-elevation-stroke-color: border-l2`），
      // 激活浮板也保持同一外壳（:767-775）。原生原先 12 圆角 + 1px 实线（聚焦时系统蓝）+ 22/25% 黑影。
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l2') })
      .shadow({ radius: 20, color: $r('app.color.desktop_surface_shadow_prominent'),
        offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y })
      .onTouch((event: TouchEvent): void => { if (event.type === TouchType.Down) { this.focusFloat(panel.tab.id); } })
      .onMouse((event: MouseEvent): void => { if (event.action === MouseAction.Press) { this.focusFloat(panel.tab.id); } })
  }

  // ConversationRoot.module.css:550-556,741-762. The landing card and lace share the live composer width.
  private landingCardWidth(): number {
    const column: number = Math.max(0, this.workbenchWidth - this.sidebarTrackWidth - this.sidebarHandleWidth);
    const clearance: Padding = this.landingInsets();
    const available = column - Number(clearance.left) - Number(clearance.right);
    return Math.min(desktopConversationIdealWidth(column, this.landingWidthPreference) + 32, Math.max(0, available));
  }

  private landingInsets(): Padding {
    // Match the live hero inside the content column, which starts after the resize grip.
    // WebUI's trailing inset includes the 2px scrollport margin and 5px stable gutter.
    return { top: 40, left: 16, right: 16 + 2 + 5, bottom: 32 };
  }

  private landingComposerBorder(): ResourceColor {
    return this.hoverPointer && this.hoveredChromeButton === 'landingComposer' && !this.creating && !this.workspaceBusy &&
      (this.ready || this.workspacePickerLoading()) ? $r('app.color.desktop_state_business_primary') :
      $r('app.color.desktop_workspace_landing_border');
  }

  @Builder
  private SessionPane($$: DesktopLandingPresentation) {
    // Title to workspace chip: empty HeroShell body gap 12 + stack gap 8 + chip margin 4.
    Column({ space: 24 }) {
      // WebBrand.ets replaces the stock fish and preview badge with a square brand mark.
      Row({ space: this.workbenchWidth <= 640 ? 15 : 17 }) {
        Image($r('app.media.logo_dark')).width(this.workbenchWidth <= 640 ? 26 : 32)
          .height(this.workbenchWidth <= 640 ? 26 : 32).objectFit(ImageFit.Contain).accessibilityLevel('no')
        Text($r('app.string.desktop_experiment_welcome')).fontFamily(this.typography.textFamily)
          .fontSize(this.workbenchWidth <= 640 ? 21 : 26).lineHeight(this.workbenchWidth <= 640 ? 26 : 32)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary'))
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
      }
      .justifyContent(FlexAlign.Center)
      Column({ space: 8 }) {
        Row({ space: 2 }) {
          DesktopWorkspacePicker({ snapshot: this.workspacePickerSnapshot(),
            selectedTitle: this.selectedWorkspaceTitle, pendingTitle: $$.title, locale: this.sessionMenuLanguage,
            openRequest: this.landingPickerRequest,
            onPick: (id: string): void => { this.newSession(id); },
            onAdd: (): void => { this.addLandingWorkspace(); } })
          if (this.landingPreset === 'cordis') {
            Row({ space: 6 }) {
              Image($r('app.media.dsh_agent_preset_outline')).width(14).height(14).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
              Text($r('app.string.desktop_agent_preset_cordis')).fontSize(13).fontColor($r('sys.color.font_secondary'))
            }.key('desktopLandingCreatorPreset').accessibilityGroup(true).padding({ left: 8, right: 8 })
          }
        }
        .width('100%').padding({ left: 4 })
        // The two disabled icons are decorative. The whole card remains a single picker trigger.
        Stack({ alignContent: Alignment.Top }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Column({ space: 12 }) {
              Column() {
                Text($r('app.string.desktop_workspace_landing_prompt')).key('desktopWorkspaceLandingPrompt')
                  .fontSize(this.typography.textSize).lineHeight(this.typography.textSize + 10)
                  .fontColor($r('app.color.desktop_surface_label_caption')).maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
              }.width('100%').constraintSize({ minHeight: 52 }).padding({ left: 6, top: 4, right: 4 })
              Row() {
                Stack() {
                  Image($r('app.media.dsh_composer_add')).width(14).height(14).supportSvg2(true)
                    .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
                }.width(32).height(32).borderRadius(16).backgroundColor($r('app.color.composer_selector_fill'))
                  .opacity(0.5).hitTestBehavior(HitTestMode.None)
                Blank().layoutWeight(1)
                Stack() {
                  Image($r('app.media.dsh_composer_send')).width(16).height(16).supportSvg2(true)
                    .colorFilter(Color.White).accessibilityLevel('no')
                }.width(32).height(32).borderRadius(16).backgroundColor($r('app.color.desktop_state_business_primary'))
                  .opacity(0.4).hitTestBehavior(HitTestMode.None)
              }.width('100%').padding({ top: 4 })
            }.width('100%').alignItems(HorizontalAlign.Start)
          }
          .key('desktopWorkspaceLandingComposer').width('100%')
          // 8 + 52 + 12 + 4 + 32 + 8. The inset dashed border consumes 1vp of each outer pad.
          .constraintSize({ minHeight: 116 }).padding(7)
          .border({ width: 1, radius: 28, style: BorderStyle.Dashed, color: this.landingComposerBorder() })
          .backgroundColor($r('app.color.desktop_workspace_landing_fill')).focusOnTouch(false).focusBox(desktopFocusBox())
          .shadow({ radius: 14, offsetY: 4, color: $r('app.color.desktop_composer_shadow'), fill: false })
          .accessibilityText($r('app.string.desktop_workspace_landing_prompt'))
          .enabled((this.ready || this.workspacePickerLoading()) && !this.creating && !this.workspaceBusy)
          .hoverEffect(HoverEffect.None).stateEffect(false)
          .onHover((hovered: boolean): void => { this.chromeHover('landingComposer', hovered); })
          .onClick((event: ClickEvent): void => {
            this.landingPickerRequest = { version: this.landingPickerRequest.version + 1,
              focusSearch: event.source !== SourceType.TouchScreen };
          })
          DesktopComposerSkinLace({ lace: this.skinArtwork().composerLace, cardWidth: this.landingCardWidth() })
        }.width('100%')
      }
      .width('100%').constraintSize({ maxWidth: this.landingCardWidth() })
      if (this.chatError.length > 0) {
        Text(this.chatError).fontSize(13).fontColor($r('app.color.desktop_state_error_primary'))
      }
    }
    .width('100%').height('100%')
    // ConversationHeader.tsx retains an empty 40vp title row before any session exists.
    .padding(this.landingInsets())
    .justifyContent(FlexAlign.Center)
    .onAppear((): void => {
      const context = this.getUIContext().getHostContext();
      this.landingWidthPreference = context === undefined ? undefined :
        desktopConversationWidthPreference(readDesktopConversationWidth(context) ?? 0);
    })
    .onDisAppear((): void => { this.chromeHover('landingComposer', false); })
  }

  /**
   * 「定时任务 → 执行位置 → 会话」的候选。侧栏的分组（this.groups）就是现成的会话来源：
   * 只取非空、未归档的会话（空会话还没落库，选它只是占位）。DesktopSchedulePane 用标题做
   * 触发器，找不到时回落到它的「选择会话」文案。
   */
  private scheduleTargetSessions(): DesktopScheduleTargetSessionChoice[] {
    const choices: DesktopScheduleTargetSessionChoice[] = [];
    this.groups.forEach((group: DesktopWorkspaceGroup): void => {
      group.sessions.forEach((session: SessionListItem): void => {
        if (session.blank || this.archivedIds.has(session.id)) { return; }
        const row: DesktopScheduleTargetSessionChoice = {
          id: session.id,
          title: session.title || $r('app.string.desktop_experiment_unnamed')
        };
        choices.push(row);
      });
    });
    return choices;
  }

  /**
   * 「定时任务 → 新建 → 工作区」的候选：同一份分组表，跳过 id/path 为空的「未分组」组
   * （WebUI 的 workspaceItems 也只列注册工作区，DesktopSchedulePane 自己补禁用的未分组末项）。
   */
  private scheduleTargetWorkspaces(): DesktopScheduleTargetWorkspaceChoice[] {
    const choices: DesktopScheduleTargetWorkspaceChoice[] = [];
    this.groups.forEach((group: DesktopWorkspaceGroup): void => {
      if (group.id.length === 0 || group.path.length === 0) { return; }
      const row: DesktopScheduleTargetWorkspaceChoice = { id: group.id, title: group.title, path: group.path };
      choices.push(row);
    });
    return choices;
  }

  /** 页脚投影的左右内缩：与侧栏 Column 的左右内边距一致（展开 8 / 收起 10）。 */
  private sidebarFooterInset(): number {
    return this.sidebarCollapsed ? 10 : 8;
  }

  /** 页脚投影的底边内缩：侧栏 6vp 底距 + Column 间距 2vp + 账号行高度。 */
  private sidebarFooterBottomInset(): number {
    const account: number = this.sidebarCollapsed ? 36 : this.accountLauncherSignedIn ? 44 : 32;
    return 8 + account;
  }

  /** 页脚投影的高度回填：只在变化时写状态，避免子组件每轮轮询把整页标脏。 */
  private applySidebarFooterHeight(height: number): void {
    const next: number = height > 0 ? Math.floor(height) : 0;
    if (this.sidebarFooterHeight !== next) { this.sidebarFooterHeight = next; }
  }

  /** 正文槽注册计数回填：names 本线不消费，计数即可驱动原版渲染入口；只在变化时写状态。 */
  private applyChatBodySlots(count: number, names: string[]): void {
    const next: number = count > 0 ? count : 0;
    if (this.chatBodySlotCount !== next) { this.chatBodySlotCount = next; }
  }

  /** 只放行九个整壳槽模式；探针报来的其它字符串一律丢弃。 */
  private shellSlotModeKnown(mode: string): boolean {
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT;
  }

  /**
   * 整壳槽位聚合探针回报：只留九个槽的模式名并去重，变化时才写状态。
   *
   * 探针本身就是「先检测、后挂载」的唯一入口：这里为空时一个槽位宿主都不存在；
   * 某个槽被第三方真实注册后才按该模式名挂上它自己那块透明 ArkWeb。
   */
  private acceptShellSlotModes(rows: DesktopNativePluginSection[]): void {
    const modes: string[] = [];
    for (const row of rows) {
      if (!this.shellSlotModeKnown(row.id) || modes.indexOf(row.id) >= 0) { continue; }
      modes.push(row.id);
    }
    const value: string = modes.join(',');
    if (value !== this.shellSlotModes) { this.shellSlotModes = value; }
    if (!modes.includes(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) { this.shellBottomMeasured = 0; }
    // R235-P3：槽位报到到达即推静默窗；窗内无新报到再收口卸载 P 面。
    this.armShellProbeSettle();
  }

  private shellBarsVisible(): boolean {
    return this.ready && this.pageVisible && !!this.hostUrl && !this.hostError && !this.settingsOpen &&
      !this.localResumeAccountRevoked && !this.accountOnboarding.visible && !this.shortcutsOpen &&
      (!this.pluginShellVisible() || this.shellStorageProfile() === 'local');
  }

  // The browser storage profile is chosen at Web construction. A change of
  // trust must replace the controller, even if the external URL is identical.
  private shellStorageProfile(): string {
    return this.startupMainWindow && this.directoryHostOrigin.length > 0 && !this.localResumeAccountRevoked &&
      this.localResumeAuthenticatedUrl === this.hostUrl && this.data?.hasAuthenticatedResumeSession() === true &&
      desktopLocalDirectoryHost(this.hostUrl) ?
      'local' : 'isolated';
  }

  // Bound the measuring viewport by the window, never by the previous content reading.
  private shellBottomViewport(): number {
    return Math.max(1, Math.floor(this.workbenchHeight * 0.45));
  }

  private shellBottomInset(): number {
    if (this.inspectorMeasured && this.inspectorHeight > 0 && this.inspectorEligible() &&
      !this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) {
      return Math.min(this.inspectorHeight, Math.ceil(this.workbenchHeight * 0.8));
    }
    return this.shellBarsVisible() && this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM) ?
      Math.min(this.shellBottomMeasured, this.shellBottomViewport()) : 0;
  }

  private inspectorEligible(): boolean {
    return this.ready && this.pageVisible && !this.settingsOpen && !this.hostError &&
      this.shellStorageProfile() === 'local' && this.data?.linkAvailable() === true;
  }

  private inspectorProfile(): string {
    if (!this.inspectorEligible()) { return 'isolated'; }
    return this.inspectorRequested ? 'inspector' : 'preflight';
  }

  private releaseShellInspector(block: boolean): void {
    this.inspectorGeneration++;
    if (this.inspectorTimer >= 0) { clearTimeout(this.inspectorTimer); this.inspectorTimer = -1; }
    this.inspectorBlocked = block;
    this.inspectorRequested = false;
    this.inspectorMeasured = false;
    this.inspectorHeight = 0;
  }

  // The incognito document can only request a new, local-only controller.
  // Neither its DOM measurements nor its permission are forwarded to the replacement.
  private acceptInspectorSurface(profile: string, available: boolean, height: number): void {
    if (this.inspectorRequested && !this.inspectorEligible()) {
      this.releaseShellInspector(true);
      return;
    }
    if (profile !== this.inspectorProfile() || profile === 'isolated') { return; }
    if (profile === 'preflight') {
      if (!available || this.inspectorBlocked || this.inspectorRequested ||
        this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) { return; }
      this.inspectorRequested = true;
      const generation = ++this.inspectorGeneration;
      this.inspectorTimer = setTimeout((): void => {
        if (generation === this.inspectorGeneration && !this.inspectorMeasured) {
          this.releaseShellInspector(true);
        }
      }, 15000);
      return;
    }
    if (!available || this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) {
      if (this.inspectorMeasured) { this.releaseShellInspector(true); }
      return;
    }
    if (!this.inspectorMeasured) {
      this.inspectorMeasured = true;
      clearTimeout(this.inspectorTimer);
      this.inspectorTimer = -1;
      return;
    }
    const valid = Number.isFinite(height) && height > 0 && height <= Math.ceil(this.workbenchHeight * 0.8);
    const next = valid ? height : 0;
    if (this.inspectorHeight !== next) { this.inspectorHeight = next; }
  }

  /** 某整壳槽当前是否有第三方真实注册（探针清单里出现才挂宿主）。 */
  private shellSlotRegistered(mode: string): boolean {
    if (this.shellSlotModes.length === 0) { return false; }
    return this.shellSlotModes.split(',').indexOf(mode) >= 0;
  }

  /** 页脚投影的宽度：侧栏轨道宽度减去左右内缩（绝不能取整窗宽）。 */
  private sidebarFooterLayerWidth(): number {
    const track: number = this.sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth;
    const width: number = track - this.sidebarFooterInset() * 2;
    return width > 1 ? width : 1;
  }

  /** 页脚投影是否上屏：宿主地址就绪、侧栏展开、且侧栏真的在布局里。 */
  private sidebarFooterVisible(): boolean {
    // R25-7：已知零第三方贡献时不挂整页页脚 ArkWeb（装 / 启用插件后门禁放开自动恢复）。
    if (!this.compatibleClientPlugins) { return false; }
    return this.hostUrl.length > 0 && !this.sidebarCollapsed &&
      !(this.panel === 'session' && this.dockFullscreen());
  }

  /**
   * 侧栏页脚投影：账号行之上的一条原版 `sidebar.footer.action`。
   *
   * 宿主挂在工作台顶层 Stack 里：侧栏 Column 会随 hover / 收展重建，把 ArkWeb 嵌进去会
   * 每轮重建都重载一次页面（2026-12-13 试做实测）。这层是一个全屏透明容器，只用内边距
   * 把投影摆到侧栏底部，宽度取侧栏轨道实际宽度 —— 上一轮把宽度取成 `'100%'`（整窗 2129 px）
   * 就是这么错的。
   */
  @Builder
  private SidebarFooterLayer() {
    Column() {
      DesktopNativePluginSurface({
        launchUrl: this.hostUrl,
        mode: DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER,
        compact: true,
        onFooterHeight: (height: number): void => { this.applySidebarFooterHeight(height); },
        sidebarFooterWidth: this.sidebarFooterLayerWidth()
      }).width('100%')
    }
    .width('100%').height('100%')
    .padding({ left: this.sidebarFooterInset(), right: this.sidebarFooterInset(),
      bottom: this.sidebarFooterBottomInset() + this.shellBottomInset() })
    .justifyContent(FlexAlign.End).alignItems(HorizontalAlign.Start)
    // 透明容器不吃命中：只有页脚投影自身（有内容时）接收点击。
    .hitTestBehavior(HitTestMode.Transparent)
  }

  @Builder
  private WorkbenchContent() {
      Stack({ alignContent: Alignment.Bottom }) {
        Column() {
          if (!this.tabletWorkbench) {
            this.TopBar()
          } else if (this.tabletDrawerLeadingVisible()) {
            // 窄平板抽屉档：opener 直接挂载，不依赖 shell.leading 第三方槽位是否注册 winner；
            // 已注册 leading 槽位时再并列 ShellLeading。
            Row() {
              this.SidebarDrawerOpener()
              if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING)) { this.ShellLeading() }
            }.width('100%').hitTestBehavior(HitTestMode.Transparent)
          } else if (this.shellLeadingVisible()) {
            // 普通平板无 PC 标题栏。仅注册了交互槽的窄窗才为其预留位置。
            Row() {
              this.ShellLeading()
            }.width('100%').hitTestBehavior(HitTestMode.Transparent)
          }
          if (this.tabletNarrowDrawer()) {
            this.SidebarDrawerContainer()
          } else {
            Row() {
            if (this.panel !== 'session' || !this.dockFullscreen()) {
              this.Sidebar()
              // 手柄常驻但宽度随轨道过渡收缩到 0；避免收起末端再摘除节点造成 7vp 跳变。
              this.SidebarResizeHandle()
            }
              this.WorkbenchContentColumn()
            }
            .width('100%').layoutWeight(1)
            .backgroundColor($r('app.color.workspace_sidebar'))
          }
        }
        .width('100%').height('100%').padding({ bottom: this.shellBottomInset() })
        .backgroundColor($r('app.color.workspace_canvas'))
        .onTouch((event: TouchEvent): void => { if (event.type === TouchType.Down) { this.blurFloat(); } })
        .onMouse((event: MouseEvent): void => { if (event.action === MouseAction.Press) { this.blurFloat(); } })
        if (this.panel === 'session' && this.sessionId && this.data !== undefined) {
          ForEach(this.rightDock.floats, (panel: DesktopDockFloat): void => {
            this.FloatingDockPane(panel)
          }, (panel: DesktopDockFloat): string => this.sessionId + ':' + panel.tab.id)
        }
        if (this.sessionDrag !== undefined && this.canDropSessionRight(this.sessionDrag)) {
          if (this.rightDock.expanded) {
            this.SessionDropZone(0, this.sessionDropRect(this.dockPaneBounds.get(0), false),
              this.rightDock.panes.length > 1)
            if (this.rightDock.panes.length > 1) {
              this.SessionDropZone(1, this.sessionDropRect(this.dockPaneBounds.get(1), false), true)
            }
          } else {
            this.SessionDropZone(this.rightDock.focus, this.sessionDropRect(this.sessionContentBounds, true), false)
          }
        }
        if (this.pageVisible && !this.shortcutsOpen && !this.settingsOpen) {
          Row() {
            ForEach(this.shortcutBindings, (row: DesktopShortcutRow): void => {
              // 双主键在这里挂不上（keyboardShortcut 只认单键），交给 onKeyEvent 里的 tracker。
              if (!row.occupiedBy && !desktopShortcutIsChord(row.binding) && row.binding.code !== 0 &&
                row.binding.code !== KeyCode.KEYCODE_ENTER &&
                row.id !== DesktopShortcut.NEW_TERMINAL && row.id !== DesktopShortcut.FILES &&
                row.id !== DesktopShortcut.OPEN_LOCAL &&
                !desktopShortcutIsDockCommand(row.id)) {
                Button().width(0).height(0).focusable(false).accessibilityLevel('no')
                  .keyboardShortcut(desktopShortcutValue(row.binding), desktopShortcutModifiers(row.binding),
                    (): void => { this.workspaceShortcut(row.id); }).hoverEffect(HoverEffect.Auto)
              }
            }, (row: DesktopShortcutRow): string => row.id + row.occupiedBy + JSON.stringify(row.binding))
          }.width(0).height(0).visibility(Visibility.Hidden).accessibilityLevel('no')
        }
        DesktopShortcutDialog({ show: this.shortcutsOpen, panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 48)),
          locale: this.sessionMenuLanguage,
          onClose: (): void => { this.shortcutsOpen = false; this.resetShortcutChord(); }, onChanged: (): void => this.reloadShortcutBindings() })
        if (this.archiveNotice !== undefined) {
          this.ArchiveNoticeContent(this.archiveNotice)
        }
        if (this.quotaToastToken >= 0 || this.accountSessionToasts.length > 0) {
          Column({ space: 8 }) {
            if (this.quotaToastToken >= 0) { DesktopQuotaToast({ fading: this.quotaToastFading }) }
            ForEach(this.accountSessionToasts, (toast: DesktopAccountSessionToast): void => {
              Column() {
                DesktopQuotaToast({ message: toast.notice === DesktopAccountSessionNotice.SESSION_EXPIRED ?
                  $r('app.string.desktop_account_session_expired') : $r('app.string.desktop_account_model_sign_in_required'),
                  fading: this.accountSessionToastFading(toast.token), showWarningIcon: false })
              }.key(toast.notice === DesktopAccountSessionNotice.SESSION_EXPIRED ?
                'desktopAccountSessionExpiredNotice' : 'desktopAccountModelSignInRequiredNotice')
            }, (toast: DesktopAccountSessionToast): string => String(toast.token))
          }.width('100%').height('100%').padding({ top: 40, left: 24, right: 24 })
            .alignItems(HorizontalAlign.Center).hitTestBehavior(HitTestMode.None)
        }
        if (this.workspaceDropCue !== undefined) { this.WorkspaceDropMarker(this.workspaceDropCue) }
        if (this.workspaceDragTitle) {
          this.DockDragPreview(this.workspaceDragTitle)
        } else if (this.sessionDrag !== undefined) {
          this.DockDragPreview(this.sessionDrag.session.title)
        } else if (this.dockDragTitle) {
          this.DockDragPreview(this.dockDragTitle)
        }
      }
      .width('100%').height('100%')
      .visibility(this.accountOnboarding.visible && !this.retainOnboardingPreview() ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.accountOnboarding.visible)
      .accessibilityLevel(this.accountOnboarding.visible ? 'no-hide-descendants' : 'auto')
  }

  /**
   * 原版插件**全局菜单**浮层：工作台顶层、铺满整个工作台视口，内部就是一份同源 ArkWeb 宿主。
   *
   * 【为什么放在顶层 Stack】浮层要盖住侧栏 / 顶栏 / 右坞这些原生骨架，但原生会话、菜单与
   * 沉浸材质一律不动；只有页面就绪后，这一层才接管指针。
   * 【为什么 `if` 包住】宿主带 WebView：关闭 / 切会话 / 页面隐藏即整棵销毁，不常驻。
   */
@Builder
private WorkbenchContentColumn() {
            Column() {
              if (this.panel === 'plugins' && this.ready && this.data !== undefined) {
                Stack({ alignContent: Alignment.TopStart }) {
                  DesktopPluginsPane({
                    host: this.data.actions, surfaceUrl: this.hostUrl,
                    viewportWidth: this.workbenchWidth,
                    viewportHeight: this.workbenchHeight,
                    installer: this.data.pluginInstall, maintenance: this.data.pluginMaintenance,
                    connectorAccounts: this.data.connectorAccounts, localePreference: this.data.accountLanguagePreference(),
                    requestedBundle: this.pluginName, requestedLocation: this.pluginLocation, requestedTitle: this.pluginTitle,
                    requestedDescription: this.pluginDescription, codeFamily: this.typography.codeFamily,
                    onRouteChange: (location: DesktopPluginLocation): void => {
                      this.rememberedPlugin = location;
                      this.rememberLocalPage();
                    },
                    onCreatePlugin: (): void => { this.startPresetCreator(); },
                    onWeb: (location: DesktopPluginLocation): void => { this.openWeb(false, 'plugins', this.sessionId, location); },
                    onStockConfig: (name: string): void => { this.pluginStockConfigBundle = name; }
                  })
                  // 原版配置：第三方配置项只注册在 stock 的 `plugins.bundle.config` 上，槽位授权只认
                  // 注册者本人，所以必须让原版插件管理器自己渲染，这一层只是把它露出来。
                  if (this.pluginStockConfigBundle.length > 0 && this.hostUrl.length > 0) {
                    DesktopNativePluginSurface({ launchUrl: this.hostUrl,
                      mode: DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG,
                      pluginConfigBundle: this.pluginStockConfigBundle,
                      compact: this.workbenchWidth < 768,
                      onClose: (): void => { this.pluginStockConfigBundle = ''; } })
                  }
                }.width('100%').height('100%')
              } else if (this.panel === 'schedule' && this.ready && this.data !== undefined) {
                DesktopSchedulePane({
                  host: this.data.actions, catalog: this.data.scheduleCatalog,
                  sessionId: this.sessionId,
                  workspacePath: this.data.workspacePath(this.workspaceId),
                  draftBusy: this.creating,
                  // 执行位置的两个菜单来源：侧栏分组里的会话与工作区（见 scheduleTargetSessions/
                  // scheduleTargetWorkspaces）。预设名单本页不持有，targetPresets 走组件默认空表，
                  // 组件据此回退成原来的 preset 输入框。
                  targetSessions: this.scheduleTargetSessions(),
                  targetWorkspaces: this.scheduleTargetWorkspaces(),
                  requestedLocation: this.scheduleRestore,
                  onRouteChange: (location: DesktopScheduleLocation): void => {
                    this.rememberedSchedule = location;
                    this.rememberLocalPage();
                  },
                  onLocationRestored: (): void => { this.scheduleRestore = undefined; },
                  onOpenSession: (id: string): void => { this.openSessionById(id); },
                  onDraft: (prompt: Resource): void => { this.newSession(undefined, this.accessibilityLabel(prompt)); },
                  onWeb: (location: DesktopScheduleLocation): void => {
                    this.openWeb(false, 'schedule', this.sessionId, undefined, undefined, undefined, undefined, location);
                  }
                })
              } else if (this.panel === 'plugin-panels' && (this.compatibleClientPlugins ||
                !this.bundledPanelSlots.some((row: DesktopNativeSidebarPanelSlot): boolean => this.sidebarPanelActive(row.panelId)) ||
                this.authenticatedLocalOwner())) {
                // 主区承载插件独立注册的 WebUI 主面板：原生标题 / 顶部操作 / 载入态 + 同源沙箱页。
                // 侧栏、顶栏与右坞仍由原生工作台承担（保持非会话面板的既有行为）。
                // `tool.view.cordis` 也走这条真实主区落点：cordis 客户端半包以 dyn/<pluginId>
                // 注册成 main 面板，`cordisPlugin` 精确定向到该面板，不并入 tool-node seat 子树。
                DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL,
                  onPickWorkspaceDirectory: (): Promise<string> => this.pickPluginWorkspaceDirectory(),
                  cordisPlugin: this.cordisPanelPlugin, requestedPanelId: this.sidebarPanelTarget,
                  onMainPanelSelected: (id: string): void => { this.panelSelected(id); },
                  pluginEpoch: this.skinPluginManagerEpoch,
                  compact: this.workbenchWidth < 768,
                  onClose: (): void => { this.panel = 'session'; } })
              } else if (this.panel === 'conversation-views' && this.ready && this.data !== undefined &&
                this.sessionId.length > 0) {
                // 当前会话的原版会话视图：与主区插件面板同一套原生外壳，会话归属精确注入。
                // 会话为空 / 宿主掉线时走下面的非会话分支，不在这里加载一份无主的页面。
                DesktopNativePluginSurface({ launchUrl: this.hostUrl,
                  mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS, sessionId: this.sessionId,
                  compact: this.workbenchWidth < 768,
                  onChatBodySlots: (count: number, names: string[]): void => {
                    this.applyChatBodySlots(count, names);
                  },
                  onClose: (): void => { this.panel = 'session'; } })
              } else if (this.panel === 'forge-review' && this.sessionId.length > 0) {
                // 原版 Forge 评审页：`conversation.plan-review...` 无关；本页只承载
                // `forge.review.conversation` 所在的原版评审主面板，注册 / main key 双闸门。
                DesktopNativePluginSurface({ launchUrl: this.hostUrl,
                  mode: DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW, sessionId: this.sessionId,
                  compact: this.workbenchWidth < 768,
                  onClose: (): void => { this.panel = 'session'; } })
              } else if (this.panel !== 'session') {
                Column() {
                  Text(this.error || this.hostError || $r('app.string.desktop_experiment_loading'))
                    .fontColor($r('sys.color.font_secondary'))
                }
                .layoutWeight(1).height('100%').justifyContent(FlexAlign.Center)
              } else {
                // 原版皮肤绘制在会话内容下方，保持原生会话的布局和命中范围。
                Stack({ alignContent: Alignment.TopStart }) {
                  if (this.previewSkin !== undefined) {
                    DesktopSkinBackground({ backdrop: this.previewSkin.backdrop, trim: this.previewSkin.trim })
                  }
                  if (this.pageVisible && (this.ready || (this.skinHostConnected && !this.error && !this.hostError)) &&
                    this.data !== undefined) {
                    DesktopOriginalSkin({
                      accountEpoch: this.skinAccountEpoch,
                      previewVisible: this.previewSkin !== undefined,
                      workspaceReady: this.ready,
                      launchUrl: this.hostUrl,
                      appearance: this.skinMode || this.appearance,
                      onVisual: (host: DesktopHostActions, mode: string, epoch: number, plugins: string,
                        assets: DesktopSkinAssets | undefined, managerEpoch: number): void => {
                        this.acceptSkinVisual(host, mode, epoch, plugins, assets, managerEpoch);
                      },
                      pluginManagerEpoch: this.skinPluginManagerEpoch,
                      host: this.data.actions,
                      onArtwork: (artwork: DesktopOriginalSkinArtwork): void => {
                        if (this.originalSkinArtwork.swag !== artwork.swag ||
                          this.originalSkinArtwork.corner !== artwork.corner ||
                          this.originalSkinArtwork.composerLace !== artwork.composerLace) {
                          this.originalSkinArtwork = artwork;
                        }
                      }
                    })
                  }
                  this.SessionContent()
                }
                .width('100%').height('100%').layoutWeight(1)
              }
            }
            .layoutWeight(1).height('100%').backgroundColor($r('app.color.workspace_canvas'))
            .borderRadius({ topLeft: this.tabletWorkbench ? 0 : 16 }).clip(true)
}

@Builder
private SidebarDrawerContainer() {
  SideBarContainer(SideBarContainerType.Overlay) {
    this.Sidebar()
    Stack({ alignContent: Alignment.TopStart }) {
      this.WorkbenchContentColumn()
      if (this.sidebarDrawerOpen && this.tabletNarrowDrawer()) {
        this.SidebarDrawerScrim()
      }
    }
    .width('100%').height('100%')
  }
  .showSideBar(this.sidebarDrawerOpen)
  .onChange((open: boolean): void => { this.sidebarDrawerOpen = open; })
  .sideBarWidth(this.sidebarWidth)
  .minSideBarWidth(SIDEBAR_MIN_WIDTH)
  .maxSideBarWidth(SIDEBAR_MAX_WIDTH)
  .sideBarPosition(SideBarPosition.Start)
  .showControlButton(false)
  .autoHide(false)
}

/**
 * 窄平板抽屉遮罩命中层：盖在主面 / ArkWeb 之上、官方侧栏之下。
 * R233 实测主面 ArkWeb 处于最上层拦截了内置 scrim 指针，源码此前无自定义遮罩；
 * 这里自绘一块全尺寸半透明遮罩消费点击并收起抽屉。关闭态不挂载遮罩，主面保持可交互。
 */
@Builder
private SidebarDrawerScrim() {
  Column()
    .width('100%').height('100%')
    .backgroundColor($r('app.color.desktop_back_native_scrim'))
    // Block：遮罩点按只收起抽屉，不把指针透给底下的 ArkWeb。
    .hitTestBehavior(HitTestMode.Block)
    .onClick((): void => { this.closeSidebarDrawer(); })
    .id('desktopSidebarDrawerScrim')
    .accessibilityText($r('app.string.desktop_experiment_collapse_sidebar'))
    .accessibilityLevel('auto')
}

  @Builder
  private SidebarDrawerOpener() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.sidebar_toggle')).width(18).height(18).supportSvg2(true)
        .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
    }
    .width(36).height(36).borderRadius(12).padding(0)
    .backgroundColor(this.chromeHoverFill('sidebarToggle')).focusOnTouch(false).focusBox(desktopFocusBox())
    .onHover((hovered: boolean): void => {
      this.chromeHover('sidebarToggle', hovered);
      this.armChromeTip('sidebarDrawerOpener', this.sidebarDrawerOpen ? $r('app.string.desktop_experiment_collapse_sidebar') :
        $r('app.string.desktop_experiment_expand_sidebar'), hovered, DesktopShortcut.LEFT_SIDEBAR);
    })
    .accessibilityText(this.sidebarDrawerOpen ? $r('app.string.desktop_experiment_collapse_sidebar') :
      $r('app.string.desktop_experiment_expand_sidebar'))
    .onClick((): void => { this.toggleSidebarDrawer(); }).hoverEffect(HoverEffect.None)
    .bindPopup(this.chromeTipVisible && this.chromeTipAnchor === 'sidebarDrawerOpener', {
      builder: this.ChromeTip(), placement: Placement.Bottom, targetSpace: 6, enableArrow: false,
      focusable: false, mask: false, autoCancel: false,
      systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
      onStateChange: (event: PopupStateChangeParam): void => { if (!event.isVisible) { this.releaseChromeTip('sidebarDrawerOpener'); } }
    })
  }

  @Builder
  private PluginShellOverlay(shellSerial: number, shellTarget: string, shellKind: string,
    shellOwner: DesktopWorkspaceData | undefined, shellHost: string, inlineSerial: number) {
    DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: this.pluginShellMode,
      sessionId: this.pluginShellSession, menuTarget: this.pluginShellTarget,
      userBeforeDismissRequest: this.userBeforeDismissRequest,
      thirdPartyMenuOnly: this.pluginShellTargetKind === 'session' || this.pluginShellTargetKind === 'workspace',
      actionMenuInline: this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS ||
        (shellKind === 'session' || shellKind === 'workspace'),
      commandMenuRowsReport: this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU &&
        this.pluginCommandInlineAction.length > 0,
      inlineMenuAction: this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ?
        this.pluginCommandInlineAction : (this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS ?
        this.originalFileMenuAction : this.sidebarInlineMenuAction),
      onInlineMenuRows: (rows: DesktopNativePluginMenuItem[]): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        if (this.pluginShellTargetKind === 'file-actions' && this.originalFileMenuAction.length === 0) {
          this.originalFileMenuRows = rows;
        } else if ((shellKind === 'session' || shellKind === 'workspace') &&
          this.pluginShellSerial === shellSerial && this.pluginShellTarget === shellTarget &&
          this.sidebarInlineMenuSerial === inlineSerial && this.sidebarRowContext?.serial === inlineSerial &&
          this.sidebarRowContext?.owner === shellOwner && this.data === shellOwner && this.hostUrl === shellHost) {
          this.sidebarInlineMenuRows = rows;
        }
      },
      onInlineMenuFailure: (message: string): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        this.getUIContext().getPromptAction().showToast({ message: message });
      },
      onInlineMenuLegacy: (): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        if (shellKind === 'session' || shellKind === 'workspace') {
          this.showOriginalSidebarRowPluginMenu(inlineSerial, shellOwner, shellHost, shellSerial);
        }
      },
      nativeShortcutRows: this.shortcutBindings,
      onUserSlotSize: (session: string, mode: string, messageId: string, width: number, height: number): void => {
        if (this.pluginShellTarget === shellTarget && this.data === shellOwner && this.hostUrl === shellHost) {
          this.acceptUserSlotSize(shellSerial, session, mode, messageId, width, height);
        }
      },
      onClose: (): void => { this.closePluginShellOverlayOwned(shellSerial, shellTarget, shellKind, shellOwner, shellHost); },
      onCommandKeyboardDismiss: (): void => {
        this.dismissOriginalCommandMenuByKeyboard(shellSerial, shellTarget, shellKind, shellOwner, shellHost);
      },
      onPickOriginalAttachment: (session: string): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        this.pickOriginalAttachmentFromCommandMenu(session);
      },
      commandLeading: this.pluginCommandLeading,
      onOriginalCommandDraft: (session: string, kind: string, text: string, keepOpen: boolean): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        this.consumeOriginalCommandDraft(session, kind, text, keepOpen);
      },
      onShowOriginalMenu: (): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        this.showOriginalPluginMenu();
      },
      onSidebarAction: (action: string, prompt: string, session: string): void => {
        if (!this.pluginShellCallbackCurrent(shellSerial, shellTarget, shellKind, shellOwner, shellHost)) { return; }
        this.consumeOriginalSidebarAction(action, prompt, session);
      } })
      // 用户四子槽按真实气泡矩形就地落位；其余浮层仍是整窗。
      .width(this.pluginShellOverlayWidth(shellKind))
      .height(this.pluginShellOverlayHeight(shellKind))
      .position(this.pluginShellOverlayPosition(shellKind))
      // 仅接管成功的气泡在实测边界内交给插件，加载中和其它浮层保持原有命中策略。
      .hitTestBehavior(this.userSlotOverlayKind(shellKind) && this.pluginShellUserProjection !== undefined ?
        HitTestMode.Default : HitTestMode.None)
  }

  /**
   * 侧栏行内投影的目标行：悬停 / 键盘焦点的那一条尚存会话行。
   *
   * 与 WebUI 的 `@media (hover:hover)` 同口径——指针真的落在行上、或真实键盘焦点在行内
   * 时才给扩展位；空行、已归档、子代理行不投影。正开着菜单的行、任何拖拽进行中、
   * 侧栏收起、工作台未就绪、设置页打开、页面不可见或原版全局浮层正开着时整层不挂。
   * 别的行出现新悬停时仍照常允许切换。宽容期内的锚点行同样算目标：指针挪到卡上时
   * 行悬停已经丢了，但卡还得留着让人点。
   */
  private rowProjectionTarget(): string {
    if (!this.pluginShellLaunchable() || this.pluginShellVisible()) { return ''; }
    if (this.sidebarCollapsed || this.rowProjectionDragging()) { return ''; }
    // R235-P3：窄窗抽屉关闭时侧栏不可见，投影目标行不可见，不挂整页宿主。
    if (this.tabletNarrowDrawer() && !this.sidebarDrawerOpen) { return ''; }
    const live: string = this.rowProjectionLiveRow();
    const id: string = live.length > 0 ? live : this.rowProjectionAnchor;
    if (id.length === 0 || this.rowProjectionMenuOpen(id) ||
      !this.pluginShellRowLive(false, id) || this.sessionRowBounds.get(id) === undefined) {
      return '';
    }
    return id;
  }

  /** 无悬停行时落在键盘焦点行，但菜单开启的行、正在被拖拽的行都不投影。 */
  private rowProjectionLiveRow(): string {
    const hovered: string = this.hoveredSessionRow;
    if (hovered.length > 0 && !this.rowProjectionMenuOpen(hovered)) { return hovered; }
    const focused: string = this.focusedSessionRow;
    if (this.keyboardModality && focused.length > 0 && !this.rowProjectionMenuOpen(focused)) {
      return focused;
    }
    return '';
  }

  /** 该会话行的菜单是否正在展开（上下文是权威状态，menuSessionRow 为同步镜像）。 */
  private rowProjectionMenuOpen(id: string): boolean {
    return id.length > 0 && (this.menuSessionRow === id || this.sidebarRowContextMatches(false, id));
  }

  /** 任何行／坞／侧栏拖拽期间都不挂行内投影，避免卡跟着被拖动的行乱跳或挡落点。 */
  private rowProjectionDragging(): boolean {
    return this.sessionDrag !== undefined || this.workspaceDragId.length > 0 || this.sidebarResizing ||
      this.dockDragTitle.length > 0 || this.dockDragWidth > 0 || this.dockDragFraction > 0;
  }

  /** 清空实测高度：换行、清空、错误、拖拽或菜单开启时绝不保留旧高度。 */
  private resetRowProjectionMeasurement(): void {
    if (this.rowProjectionMeasuredSession.length > 0 || this.rowProjectionMeasuredHeight !== 0) {
      this.rowProjectionMeasuredSession = '';
      this.rowProjectionMeasuredHeight = 0;
    }
  }

  /** 收回锚点与实测高度并取消宽容期定时器。 */
  private suspendRowProjection(): void {
    this.cancelRowProjectionHold();
    if (this.rowProjectionAnchor.length > 0) { this.rowProjectionAnchor = ''; }
    this.resetRowProjectionMeasurement();
  }

  /** 只收回正在开启菜单的那一行的投影，不影响另一行刚建立的新悬停。 */
  private suppressRowProjectionForMenu(id: string): void {
    if (this.rowProjectionMeasuredSession === id) { this.resetRowProjectionMeasurement(); }
    if (this.rowProjectionAnchor === id) {
      this.cancelRowProjectionHold();
      this.rowProjectionAnchor = '';
    }
  }

  /**
   * 行投影实测高度回填：只接受精确等于当前目标会话的回调。
   * 别的行／旧行的迟到回调直接丢弃；当前行清空或错误（<=0 / 非有限数）即归零。
   */
  private applyRowProjectionHeight(sessionId: string, height: number): void {
    if (sessionId.length === 0) {
      if (this.rowProjectionTarget().length === 0) { this.resetRowProjectionMeasurement(); }
      return;
    }
    const target: string = this.rowProjectionTarget();
    if (sessionId !== target) {
      if (target.length === 0 && sessionId === this.rowProjectionMeasuredSession) {
        this.resetRowProjectionMeasurement();
      }
      return;
    }
    if (!Number.isFinite(height) || height <= 0) {
      if (this.rowProjectionMeasuredSession === sessionId) { this.resetRowProjectionMeasurement(); }
      return;
    }
    // 父层实测必须与当前可用高度上限收敛，窗口变矮时保留同一张卡而不是整棵销毁重挂。
    const cap: number = Math.min(ROW_PROJECTION_MAX_HEIGHT, this.rowProjectionMaxCardHeight());
    const next: number = Math.min(Math.floor(height), cap);
    if (next <= 0) {
      if (this.rowProjectionMeasuredSession === sessionId) { this.resetRowProjectionMeasurement(); }
      return;
    }
    if (this.rowProjectionMeasuredSession !== sessionId || this.rowProjectionMeasuredHeight !== next) {
      this.rowProjectionMeasuredSession = sessionId;
      this.rowProjectionMeasuredHeight = next;
    }
  }

  /**
   * 行投影高度上限：默认 420vp，同时按 workbenchBounds 真实高度给上下各留 8vp。
   * 窗口变矮时组件按同一实测自然高度重新限幅并回传，卡不会被直接裁出工作台。
   */
  private rowProjectionMaxCardHeight(): number {
    const origin: Area | undefined = this.workbenchBounds;
    const boundsHeight: number = origin !== undefined ? Number(origin.height) : 0;
    const stateHeight: number = this.workbenchHeight;
    const workbenchHeight: number = Number.isFinite(boundsHeight) && boundsHeight > 0 ? boundsHeight : stateHeight;
    if (!Number.isFinite(workbenchHeight) || workbenchHeight <= 0) { return ROW_PROJECTION_MAX_HEIGHT; }
    const available: number = Math.floor(workbenchHeight - ROW_PROJECTION_EDGE_GAP * 2);
    if (!(available > 0)) { return 1; }
    return Math.max(1, Math.min(ROW_PROJECTION_MAX_HEIGHT, available));
  }

  /** 当前会话已测到的高度：会话不精确一致或数值无效一律按未测到处理。 */
  private rowProjectionMeasuredFor(id: string): number {
    if (id.length === 0 || this.rowProjectionMeasuredSession !== id) { return 0; }
    const measured: number = this.rowProjectionMeasuredHeight;
    if (!Number.isFinite(measured) || measured <= 0) { return 0; }
    const cap: number = Math.min(ROW_PROJECTION_MAX_HEIGHT, this.rowProjectionMaxCardHeight());
    return Math.max(1, Math.min(Math.floor(measured), cap));
  }

  /** 把行内投影钉在这一行上；同一次交互里重复调用不会重置宽容期。 */
  private holdRowProjection(id: string): void {
    if (this.rowProjectionDragging()) { return; }
    if (id.length === 0) {
      this.releaseRowProjectionSoon();
      return;
    }
    this.cancelRowProjectionHold();
    if (this.rowProjectionAnchor !== id) {
      this.resetRowProjectionMeasurement();
      this.rowProjectionAnchor = id;
    }
  }

  /**
   * 宽容期：指针从行挪到卡、从卡挪回行都会先触发一次「离开」，320ms 内另一侧接手就继续留。
   * 到点仍没有可用行处于悬停 / 焦点态才真正收起，并同步清掉实测高度。
   */
  private releaseRowProjectionSoon(): void {
    if (this.rowProjectionAnchor.length === 0) { return; }
    this.cancelRowProjectionHold();
    this.rowProjectionHoldTimer = setTimeout((): void => {
      this.rowProjectionHoldTimer = -1;
      if (this.rowProjectionLiveRow().length === 0) {
        this.rowProjectionAnchor = '';
        this.resetRowProjectionMeasurement();
      }
    }, ROW_PROJECTION_HOLD_MS);
  }

  private cancelRowProjectionHold(): void {
    if (this.rowProjectionHoldTimer !== -1) {
      clearTimeout(this.rowProjectionHoldTimer);
      this.rowProjectionHoldTimer = -1;
    }
  }

  /** 卡自身的悬停回执：进卡即续期，离卡重新开始宽容期。 */
  private rowProjectionHover(hovered: boolean): void {
    if (hovered) {
      this.cancelRowProjectionHold();
      return;
    }
    this.releaseRowProjectionSoon();
  }

  /**
   * 目标行的投影卡落点：贴在侧栏右缘之外、与目标行同高（原版侧栏悬浮卡也是这个位置）。
   *
   * 【为什么不压在行上】卡片宿主是一条 ArkWeb，实测即使 `HitTestMode.None` + `enabled(false)`
   * 也会吃掉下方原生行的点击（2026-12-12 真机：卡下的行点不中）。浮到侧栏右侧后，
   * 侧栏本身始终可点，卡也就能做成可交互的。
   */
  private rowProjectionRect(id: string): DesktopSidebarRowProjectionRect {
    const empty: DesktopSidebarRowProjectionRect = { x: 0, y: 0, width: 0, height: 0 };
    if (id.length === 0 || this.rowProjectionMenuOpen(id) || this.rowProjectionDragging()) { return empty; }
    const area: Area | undefined = this.sessionRowBounds.get(id);
    const origin: Area | undefined = this.workbenchBounds;
    const list: Area | undefined = this.sidebarListBounds;
    // 状态值既作兜底也作为依赖：窗口缩放时触发本层重算，真实几何优先取 workbenchBounds。
    const stateWidth: number = this.workbenchWidth;
    const stateHeight: number = this.workbenchHeight;
    const sidebarTrack: number = this.sidebarTrackWidth;
    if (area === undefined || origin === undefined || list === undefined) { return empty; }
    const boundsWidth: number = Number(origin.width);
    const boundsHeight: number = Number(origin.height);
    const workbenchWidth: number = Number.isFinite(boundsWidth) && boundsWidth > 0 ? boundsWidth : stateWidth;
    const workbenchHeight: number = Number.isFinite(boundsHeight) && boundsHeight > 0 ? boundsHeight : stateHeight;
    if (!Number.isFinite(workbenchWidth) || !Number.isFinite(workbenchHeight) ||
      workbenchWidth <= 0 || workbenchHeight <= 0) { return empty; }
    const rowHeight: number = Number(area.height);
    const rowTop: number = Number(area.globalPosition.y) - Number(origin.globalPosition.y);
    const listRight: number = Number(list.globalPosition.x) + Number(list.width) - Number(origin.globalPosition.x);
    if (!(rowHeight > 0) || !Number.isFinite(rowTop) || !Number.isFinite(listRight) || !(listRight > 0)) {
      return empty;
    }
    // 保留原位落点（列表右缘外 6vp），同时以真实侧栏轨道右缘兜底夹紧，绝不盖住侧栏。
    const sidebarRight: number = Number.isFinite(sidebarTrack) && sidebarTrack > 0 ? Math.ceil(sidebarTrack) : 0;
    const x: number = Math.max(Math.round(listRight) + ROW_PROJECTION_SIDEBAR_GAP, sidebarRight);
    const availableWidth: number = workbenchWidth - x - ROW_PROJECTION_RIGHT_GAP;
    if (!(availableWidth >= ROW_PROJECTION_MIN_WIDTH)) { return empty; }
    const width: number = Math.min(ROW_PROJECTION_MAX_WIDTH, availableWidth);
    const maxCardHeight: number = this.rowProjectionMaxCardHeight();
    const measuredHeight: number = this.rowProjectionMeasuredFor(id);
    // 未测到／已清空时宿主只保留 48vp 探测条（同样按可用上限收敛）；已测高度按当前上限收缩，
    // 窗口变矮时仍保持挂载让子组件收到新上限并按新高度滚动，放大后由子组件自然高度回填恢复。
    const probeHeight: number = Math.min(ROW_PROJECTION_PROBE_HEIGHT, maxCardHeight);
    const layoutHeight: number = measuredHeight > 0 ? measuredHeight : probeHeight;
    if (!(layoutHeight > 0) || layoutHeight > workbenchHeight - ROW_PROJECTION_EDGE_GAP * 2) { return empty; }
    const maxY: number = Math.max(ROW_PROJECTION_EDGE_GAP,
      workbenchHeight - layoutHeight - ROW_PROJECTION_EDGE_GAP);
    const y: number = Math.min(Math.max(rowTop, ROW_PROJECTION_EDGE_GAP), maxY);
    return { x: x, y: y, width: width, height: measuredHeight };
  }

  /**
   * 侧栏行内投影层：把某一条侧栏行上的原版内联扩展（leading / trailing / hover）画成
   * 一张挂在侧栏右侧、与目标行同高的原生卡，内容由同源透明 ArkWeb 承接。
   *
   * 【为什么不传值参数】`@Builder` 的值参数只在首次挂载时被捕获（同一份坑见 SidebarSectionRows），
   * 换行时光靠参数传不进去；这里每个属性都直接读 this 的状态，换行即重算。
   * 【为什么放在顶层 Stack】要盖在内容区之上但不改侧栏布局；卡片按行几何绝对定位。
   * 【为什么同一时刻只挂一份】行扩展的宿主是一条 ArkWeb，逐行各挂一份会把侧栏拖垮；
   * 这里只跟"当前那一行"走，其它行仍由原生行自己绘制。
   */
  @Builder
  private SidebarRowProjectionLayer() {
    if (this.compatibleClientPlugins && this.rowProjectionRect(this.rowProjectionTarget()).width > 0) {
      DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW,
        sessionId: this.rowProjectionTarget(), compact: true,
        rowProjectionMaxHeight: this.rowProjectionMaxCardHeight(),
        onRowProjectionHover: (hovered: boolean): void => { this.rowProjectionHover(hovered); },
        onRowProjectionHeight: (sessionId: string, height: number): void => {
          this.applyRowProjectionHeight(sessionId, height);
        } })
        .width(this.rowProjectionRect(this.rowProjectionTarget()).width)
        .position({ x: this.rowProjectionRect(this.rowProjectionTarget()).x,
          y: this.rowProjectionRect(this.rowProjectionTarget()).y })
    }
  }

  /**
   * 冷启自举：角落里的 1×1 原版设置面，只为读一份第三方 `settings.section` 目录。
   *
   * 不可见、不进命中测试、不参与无障碍；报到后还要静默 4 秒（每次报到重新计时）才卸，
   * 慢插件晚注册的分区才收得进来，另有 25 秒硬上限兜底。
   * 没有它时"第一次打开设置"看不到任何第三方分区，必须先手动进一次「插件接口 → 原版 Web UI」。
   */
  @Builder
  private PluginCatalogBootstrap() {
    // R27-1：设置打开期间共享设置面（C）在场 / 在首开宽限期内时由 C 兼任目录与预检，A 不挂载；
    // C 缺席（宽限期到点）、撤下（掉落接管）、未回报（收口超时）或非设置期冷启时恢复原自举面挂载。
    if (!this.settingsSharedCatalogCovered()) {
    // R29-1：清单 rev+release 命中（或零第三方 / 本轮已收口）且设置未开 ⇒ 稳态抑制 A，隐藏整页 0。
    if (!this.surfaceBootstrapSuppressed()) {
    Stack() {
      DesktopNativePluginSurface({
        launchUrl: this.hostUrl, compact: true, shareOriginalWebStorage: true, hiddenProbeSurface: true,
        onSections: (rows: DesktopNativePluginSection[]): void => { this.acceptBootstrapPluginSections(rows); },
        // 同一份常驻面顺带一次性预检侧栏槽位：只回报真有第三方注册的 id，不启动任何侧栏 WebView。
        onSidebarSlots: (ids: string[]): void => { this.acceptSidebarSlots(ids); },
        // 同一份快照的面板行清单：宿主逐行按 panelId 挂真实图标 / 尾部投影。
        onSidebarPanelSlots: (panels: DesktopNativeSidebarPanelSlot[]): void => {
          this.acceptSidebarPanelSlots(panels);
        },
        // Forge 评审入口预检：真实注册 + main key 双闸门；未命中时标题菜单不露出入口。
        onForgeReview: (registered: boolean): void => {
          this.forgeReviewRegistered = registered;
          if (!registered && this.panel === 'forge-review') { this.panel = 'session'; }
        },
        // R29-1：权威快照（刷新轮供数；不替代既有去重回调）。
        onProbeSnapshot: (report: DesktopSurfaceProbeReport): void => {
          this.acceptSurfaceProbeSnapshot(report);
        }
      })
    }
    .width(1).height(1).position({ x: 0, y: 0 })
    .opacity(0).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
    // R24：1vp 自举 ArkWeb 永不占 Tab 序（内部 Web 另由 hiddenProbeSurface 落 focusable(false)/tabIndex(-1)）。
    .focusable(false).tabIndex(-1)
    }
    }
  }

  /**
   * 整壳槽位注册聚合探针：一块 1×1 的隐藏同源宿主，只读九个槽的第三方注册台账。
   *
   * 【为什么先探针后挂载】九个槽位宿主各自是一条完整 ArkWeb；未注册时全部挂上
   * 等于常驻九份空页面。这里先用一份隐藏面拿到「哪些槽真实注册」的聚合清单，
   * 再按清单挂对应宿主，未注册的槽一份都不起。
   */
  @Builder
  private ShellSlotRegistryProbe() {
    if (this.ready && this.pageVisible && !this.settingsOpen && this.compatibleClientPlugins) {
      // R29-1：rev+release 命中（且清单无官方 inspector 条目）⇒ 稳态抑制整壳探针 P，隐藏整页 0。
      if (!this.surfaceShellProbeSuppressed()) {
      ForEach([this.inspectorProfile()], (profile: string) => {
        DesktopNativePluginSurface({
          launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS, compact: true,
          inspectorProfile: profile, inspectorEligible: (): boolean => this.inspectorEligible() &&
            this.inspectorProfile() === profile,
          shellBarPaused: this.pluginShellVisible() || this.accountOnboarding.visible || this.shortcutsOpen,
          onShellSlots: (slots: DesktopNativePluginSection[]): void => {
            if (profile === this.inspectorProfile()) { this.acceptShellSlotModes(slots); }
          },
          onInspectorSurface: (available: boolean, height: number): void => {
            this.acceptInspectorSurface(profile, available, height);
          },
          // R29-1：整壳槽权威快照（刷新轮 shell 份；只读九个模式名）。
          onProbeSnapshot: (report: DesktopSurfaceProbeReport): void => {
            if (profile === this.inspectorProfile()) { this.acceptSurfaceProbeSnapshot(report); }
          }
        })
          .width(this.inspectorMeasured && profile === 'inspector' ? '100%' : 1)
          .height(this.inspectorMeasured && profile === 'inspector' ? '100%' : 1)
          .position({ x: 0, y: 0 })
          .opacity(this.inspectorMeasured && profile === 'inspector' ? 1 : 0)
          .hitTestBehavior(this.inspectorMeasured && profile === 'inspector' ? HitTestMode.Transparent : HitTestMode.None)
          .accessibilityLevel(this.inspectorMeasured && profile === 'inspector' ? 'auto' : 'no-hide-descendants')
      }, (profile: string): string => profile)
      }
    }
  }

  /**
   * 整壳槽位投影层：九个槽各一块同源透明 ArkWeb，按原生对应位置挂载。
   *
   * 页面只在台账读到**第三方真实注册**且原版槽位真的上屏时才报告 `ready`；
   * 未注册 / 未上屏时 ArkWeb 透明、不接命中（见 DesktopNativePluginSurface 的
   * `shellSlotMode` 分支），因此不会遮挡原生骨架，也不给空槽占位。
   *
   * 【挂载纪律】每个槽都先问聚合探针：该模式没有第三方真实注册时**不创建宿主**，
   * 避免九份完整 ArkWeb 默认常驻；探针清单变化后按模式逐个增删。
   */
  @Builder
  private ShellSlotProjectionLayer() {
    if (this.ready && this.pageVisible && !this.settingsOpen && this.compatibleClientPlugins) {
      Stack() {
        // Leading is mounted in the workbench flow. Only measured bottom controls receive events here.
        if (this.shellBarsVisible() && this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) {
          ForEach([this.shellStorageProfile()], (profile: string) => {
            DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM,
              compact: true, shareOriginalWebStorage: profile === 'local', shellBarPaused: this.pluginShellVisible(),
              onShellBottomHeight: (height: number): void => {
                if (this.shellBottomMeasured !== height) { this.shellBottomMeasured = height; }
              } })
              .width('100%').height(this.shellBottomViewport())
              .position({ x: 0, y: Math.max(0, this.workbenchHeight - this.shellBottomViewport()) })
              .clip(true).hitTestBehavior(HitTestMode.Transparent)
          }, (profile: string): string => profile)
        }
        // quota-notice：顶部居中的额度提示位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE,
            compact: true })
            .width(420).height(120)
            .position({ x: Math.max(0, (this.workbenchWidth - 420) / 2), y: 40 })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // root：整窗根槽；只有第三方真的遮蔽原版 AppFrame 时才会就绪。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT,
            compact: true })
            .width('100%').height('100%').position({ x: 0, y: 0 })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // 工作区选择器的目录流：居中浮层位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW, compact: true })
            .width(420).height(480)
            .position({ x: Math.max(0, (this.workbenchWidth - 420) / 2), y: 96 })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // 工作区 toast：底部居中的原版通知位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST,
            compact: true })
            .width(420).height(96)
            .position({ x: Math.max(0, (this.workbenchWidth - 420) / 2),
              y: Math.max(0, this.workbenchHeight - 160) })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // 上下文菜单按钮：会话头部右上角触发位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON, compact: true })
            .width(160).height(40)
            .position({ x: Math.max(0, this.workbenchWidth - 176), y: 0 })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // 工作区选择器：与目录流同锚的列表位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER,
            compact: true })
            .width(320).height(360)
            .position({ x: Math.max(0, (this.workbenchWidth - 320) / 2), y: 120 })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
        // 工作区 toast 内容：与 toast 同锚的工厂内容位。
        if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT)) {
          DesktopNativePluginSurface({ launchUrl: this.hostUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT, compact: true })
            .width(420).height(96)
            .position({ x: Math.max(0, (this.workbenchWidth - 420) / 2),
              y: Math.max(0, this.workbenchHeight - 160) })
            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)
            .accessibilityLevel('no-hide-descendants')
        }
      }
      .width('100%').height('100%')
      .hitTestBehavior(HitTestMode.Transparent)
    }
  }

  build() {
    // The ability color mode drives the workspace and its native material surfaces.
    Stack() {
      // R31-1（K24-04/F5）：底层工作台 + 顶层兄弟槽层 / 壳层统一放进模态隔离容器；
      // 外部目录 / 账号引导模态打开期间全部移出命中与读屏（与既有 WorkbenchContent 隔离链同口径）。
      // 模态自身（引导层 / 外部目录）留在隔离容器之外，R23-17 焦点陷阱 / 还焦 / Escape 不变。
      // R37-1：页面树可见态设置 overlay 打开（含关闭动画）期间，底层整窗（含槽层 / 壳层）再加一层
      // 命中 / 读屏隔离；overlay 自身挂在隔离容器之外（最上层），关闭动画结束卸载即恢复。
      Stack() {
      Stack() {
      // 外部目录模态打开期间：底层工作台不可聚焦/不可读屏（与账号引导同样的模态隔离，关闭即恢复）。
      Stack() {
        this.WorkbenchContent()
      }.width('100%').height('100%').enabled(!this.externalDirectoryOpen())
        .accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')
      // 整壳槽位注册探针：先聚合台账，再按清单挂载，未注册不启九份 ArkWeb。
      this.ShellSlotRegistryProbe()
      // 整壳槽位：九个第三方槽各按原生位置挂一块透明宿主，未注册时不出现。
      this.ShellSlotProjectionLayer()
      // 侧栏页脚投影：账号行之上、与侧栏同宽；高度由原版槽位实测回填（0 = 没有第三方内容）。
      if (this.sidebarFooterVisible()) {
        this.SidebarFooterLayer()
      }
      // 侧栏行内投影：只跟当前悬停 / 聚焦 / 展开菜单的那一行，位置与高度都由原生给。
      // 与页脚投影同处顶层 Stack、默认 zIndex 相同，后挂者在上：必须排在页脚之后，
      // 行卡才盖得住页脚投影里的上下文按钮；同时仍早于菜单 / 弹窗等上层浮层。
      this.SidebarRowProjectionLayer()
      if (this.pluginCatalogBootstrapNeeded()) {
        this.PluginCatalogBootstrap()
      }
      if (this.pluginShellVisible()) {
        ForEach([this.pluginShellSerial], (serial: number): void => {
          this.PluginShellOverlay(serial, this.pluginShellTarget, this.pluginShellTargetKind,
            this.pluginShellSourceOwner, this.pluginShellSourceHost, this.sidebarInlineMenuSerial)
        }, (serial: number): string => serial.toString())
      }
      if (!this.settingsOpen && this.remoteFeedbackNotices.length > 0) {
        DesktopRemoteFeedbackToast({ notices: this.remoteFeedbackNotices })
      }
      /* 2026-12-07：关于浮层已退役——版本信息 / 开源组件声明改为设置里的原生分区
         （`settings.about` / `settings.licenses`，AboutPanel 以 embedded 形态挂载）。 */
      if (!this.accountOnboarding.visible && !this.settingsOpen && this.terminalCloseFailures.length > 0) {
        DesktopTerminalCleanupOverlay({ failures: this.terminalCloseFailures, viewportWidth: this.workbenchWidth,
          canRetry: this.ready && !this.hostError, onRetry: (sessionId: string, id: string): void => {
            this.data?.terminalClosures.retry(sessionId, id);
          } })
      }
      /* 深浅色过渡：盖住切换前的一帧，颜色落定后淡出（系统没有给三方应用做这件事）。
         不参与命中测试，键盘/指针事件继续落到下面的真实界面。 */
      if (this.themeFadePixel !== undefined) {
        Image(this.themeFadePixel)
          .width('100%').height('100%')
          .objectFit(ImageFit.Fill)
          .interpolation(ImageInterpolation.Medium)
          .opacity(this.themeFadeOpacity)
          .hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no-hide-descendants')
      }
      }.width('100%').height('100%')
        .enabled(!(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0))
        .accessibilityLevel(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0 ?
          'no-hide-descendants' : 'auto')
      }.width('100%').height('100%')
        .enabled(!this.settingsVisibleOverlayModalOpen())
        .accessibilityLevel(this.settingsVisibleOverlayModalOpen() ?
          'no-hide-descendants' : 'auto')
      // R37-1 / R38-1 / R39-2：页面树设置 overlay：真实第三方兼容确认 + 就绪 / 可见时先以 opacity(0) 空闲
      // 预热（保持挂载 / 布局；根层 BLOCK_DESCENDANTS 拦全部后代触摸 + 祖先 focusable(false) 拦 Tab 焦点 +
      // 读屏 no-hide-descendants，非模态隔离），首开复用同一 overlay / 同一 C 变可见；关闭后满足 R28 闸门则
      // 原位透明停放 45s 再卸载，否则立即卸载（不保留隐藏树）。
      // R39-2 z-order：挂在隔离容器之外、但位于账号引导 / 外部目录等更高模态之前（不盖过更高模态，
      // 透明预热 / 停放态与更高模态并存时后者仍在最上层；资格里也排除这些更高模态）。
      if (this.settingsOverlayMounted) {
        DesktopSettingsOverlay({
          bridge: this.settingsOverlayBridge,
          shown: this.settingsOverlayShown,
          closing: this.settingsOverlayClosing,
          paramsRevision: this.settingsOverlayParamsRevision,
          panelCompact: this.settingsOverlayCompact,
          panelWidth: this.settingsOverlayWidth,
          panelHeight: this.settingsOverlayHeight,
          onBackdropClose: (): void => { this.closeSettings(true); }
        })
      }
      // 账号引导模态层：留在隔离容器之外、设置 overlay 之上，模态自身保持可聚焦 / 可读屏（既有隔离链与焦点陷阱不变）。
      if (this.accountOnboarding.visible) {
        DesktopAccountOnboardingLayer({ view: this.accountOnboarding, contentWidth: this.workbenchWidth,
          retainPreview: this.retainOnboardingPreview(),
          controller: this.data?.onboarding, localePreference: this.data?.accountLanguagePreference() ?? 'system',
          onTopUp: (href: string): void => { this.openOnboardingTopUp(href); }
        })
      }
      if (this.securityCenterCurrent(this.securityVisit)) {
        DesktopSecurityCenter({ origin: this.directoryHostOrigin, visit: this.securityVisit,
          current: (visit: number): boolean => this.securityCenterCurrent(visit),
          close: (visit: number): void => { this.closeSecurityCenter(visit); } })
      }
      // 外部目录模态层：同上留在隔离容器之外、设置 overlay 之上（R23-17 焦点循环 / 加载期不可聚焦 / 关闭还焦原样保留）。
      if (this.externalDirectoryOpen() && this.landingDirectoryScope !== undefined) {
        this.LandingDirectoryPicker(this.externalDirectoryVisit, this.landingDirectoryScope)
      } else if (this.externalDirectoryOpen()) {
        ForEach([this.externalDirectoryVisit], (visit: number) => {
          DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: visit,
            current: (currentVisit: number): boolean => this.externalDirectoryCurrent(currentVisit),
            close: (closedVisit: number): void => {
              if (closedVisit === this.externalDirectoryVisit) { this.closeExternalDirectory(); }
            } })
        }, (visit: number): string => visit.toString())
      }
    }.width('100%').height('100%')
    .onKeyEvent((event: KeyEvent): boolean => {
      if (this.securityVisit > 0) {
        return desktopDialogEscapeClose(event, (): void => { this.closeSecurityCenter(this.securityVisit); });
      }
      if (this.externalDirectoryVisit > 0) {
        if (event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
          this.closeExternalDirectory();
          event.stopPropagation();
          return true;
        }
        return false;
      }
      if (this.tabletNarrowDrawer() && this.sidebarDrawerOpen && event.type === KeyType.Down &&
        event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        this.closeSidebarDrawer();
        event.stopPropagation();
        return true;
      }
      if (this.retainOnboardingPreview()) { event.stopPropagation(); return true; }
      this.noteKeyboardModality(event);
      if (this.desktopFontSizeShortcut(event)) { return true; }
      if (event.type === KeyType.Up) {
        this.sidebarContextKeys.delete(event.keyCode);
        observeDesktopApprovalKeyRelease(this.getUIContext(), event);
      }
      const inlineSidebarEscapePending = this.sidebarRowContext !== undefined &&
        this.sidebarInlineMenuSerial === this.sidebarRowContext.serial &&
        this.sidebarInlineSelectedSerial !== this.sidebarRowContext.serial &&
        this.pluginShellTargetKind === (this.sidebarRowContext.workspace ? 'workspace' : 'session') &&
        this.pluginShellTargetId === this.sidebarRowContext.id &&
        this.pluginShellTargetWorkspace === this.sidebarRowContext.workspace &&
        this.pluginShellMode !== DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY;
      if (this.pluginShellTarget.length > 0 && !inlineSidebarEscapePending && event.type === KeyType.Down &&
        (this.pluginShellTargetKind !== 'file-actions' || this.originalFileMenuAction.length > 0) &&
        event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        if (this.pluginShellTargetKind === 'user-before') {
          if (event.metaKey === 1 || event.getModifierKeyState?.(['Ctrl']) ||
            event.getModifierKeyState?.(['Alt']) || event.getModifierKeyState?.(['Shift'])) { return false; }
          return this.requestUserBeforeDismiss();
        }
        if (this.dismissOriginalCommandMenuByKeyboard(this.pluginShellSerial, this.pluginShellTarget,
          this.pluginShellTargetKind, this.pluginShellSourceOwner, this.pluginShellSourceHost)) {
          event.stopPropagation();
          return true;
        }
        this.closePluginShellOverlay();
        event.stopPropagation();
        return true;
      }
      if (this.sidebarRowContext !== undefined && event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        const context = this.sidebarRowContext;
        if (this.sidebarInlineMenuBranch.length > 0) {
          this.backSidebarInlineMenu(context.serial);
        } else {
          this.markSidebarRowRestore(context);
          this.finishSidebarRowDismiss(context);
        }
        event.stopPropagation();
        return true;
      }
      if (this.workspaceOpenLocalKey(event)) { return true; }
      if (this.workspaceChordShortcut(event)) { return true; }
      if (this.dockOccurrenceShortcut(event)) { return true; }
      if (this.workspaceEnterShortcut(event)) {
        event.stopPropagation();
        return true;
      }
      if (!this.settingsOpen && this.accountDialog < 0 && event.type === KeyType.Down &&
          event.keyCode === KeyCode.KEYCODE_ESCAPE && this.dismissSessionEnvironment()) {
        event.stopPropagation();
        return true;
      }
      this.updateTimelineWheelModifier(event);
      return false;
    })
    .onTouch((event: TouchEvent): void => {
      if (event.type === TouchType.Down) {
        this.notePointerModality();
        this.resetShortcutChord();
        const point = event.changedTouches[0];
        if (point !== undefined) { this.dismissOutsideUserSlot(point.windowX, point.windowY); }
      }
    })
    .onMouse((event: MouseEvent): void => {
      if (!this.hoverPointer && (event.source === SourceType.Mouse || event.sourceTool === SourceTool.MOUSE ||
        event.sourceTool === SourceTool.TOUCHPAD)) { this.hoverPointer = true; }
      if (event.action === MouseAction.Press) {
        this.notePointerModality();
        this.resetShortcutChord();
        this.dismissOutsideUserSlot(event.windowX, event.windowY);
      }
    })
    .onAreaChange((_, area: Area): void => {
      this.workbenchBounds = area;
      this.workbenchWidth = Number(area.width);
      this.workbenchHeight = Number(area.height);
      this.resizeSettingsSurface();
      this.openFirstTimelineTree();
      const areaWidth = Number(area.width);
      const nextSidebar = this.sidebarUserWidth > 0 ? this.clampSidebarWidth(this.sidebarUserWidth) :
        Math.max(160, Math.min(280, areaWidth * 0.48));
      if (this.sidebarWidth !== nextSidebar) { this.sidebarWidth = nextSidebar; }
      const nextTrack = this.sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : this.sidebarWidth;
      if (this.sidebarTrackWidth !== nextTrack) { this.sidebarTrackWidth = nextTrack; }
      const narrow: boolean = Number(area.width) > 0 && Number(area.width) < SIDEBAR_AUTO_COLLAPSE_WIDTH;
      // 普通平板窄窗走官方抽屉：侧栏不折叠成轨道，抽屉默认收起；离开窄窗档位时关闭抽屉。
      const drawerMode: boolean = this.tabletWorkbench && Number(area.width) > 0 &&
        Number(area.width) < SIDEBAR_AUTO_COLLAPSE_WIDTH;
      if (narrow !== this.sidebarAutoCollapsed) {
        this.sidebarAutoCollapsed = narrow;
        this.setSidebarCollapsedNow(drawerMode ? false : (narrow ? true : this.sidebarManualCollapsed));
      }
      if (!drawerMode && this.sidebarDrawerOpen) { this.sidebarDrawerOpen = false; }
      // 初始宽 0.45 ×（窗口 − 侧栏），对齐 columns.ts 的 RIGHTBAR_DEFAULT_RATIO；上限交给 clampDockWidth 的可用宽度。
      this.defaultDockWidth = Math.max(DOCK_MIN_WIDTH, (Number(area.width) - this.sidebarWidth) * 0.45);
    })
  }

  private cancelLandingDirectory(): void {
    if (this.landingDirectoryScope !== undefined) { this.closeExternalDirectory(); }
  }

  private advanceNativeSelection(): number {
    this.heroWorkspaceScope = undefined;
    this.cancelLandingDirectory();
    if (this.chatImportRequest) { this.closeChatImport(this.chatImportRequest); }
    return ++this.nativeSelectionVersion;
  }

  // The remote landing picker owns its result. It never opens the sidebar flow
  // or hands a remote Host path to the system picker or a plugin bridge.
  private addLandingWorkspace(heroSession: string = ''): void {
    if (this.directoryAccessGranted) { this.addWorkspace(true, undefined, heroSession); return; }
    const owner = this.data;
    if (owner === undefined || !this.readingFocused || this.externalDirectoryVisit > 0 ||
      this.panel !== 'session' || this.workbenchSessionId() !== heroSession || this.creating || this.workspaceBusy ||
      this.settingsOpen || this.workspaceFolderErrorScope !== undefined || this.pendingWorkspaceOpen !== undefined ||
      !this.externalDirectoryAvailable() || externalDirectoryOrigin(this.externalDirectoryHost) !== this.externalDirectoryHost) { return; }
    this.landingDirectoryScope = {
      owner: owner, selection: this.nativeSelectionVersion, panel: this.panel, picker: true,
      permission: this.archivedAccessGeneration, heroSession: heroSession
    };
    this.externalDirectoryReturnFocus = 'desktopWorkspaceLandingPicker';
    this.externalDirectoryVisit = ++this.externalDirectorySerial;
    if (!this.externalDirectoryCurrent(this.externalDirectoryVisit)) { this.closeExternalDirectory(); }
  }

  private landingDirectoryCurrent(visit: number, scope: DesktopWorkspaceFolderScope): boolean {
    return this.landingDirectoryScope === scope && this.externalDirectoryCurrent(visit) &&
      scope.permission === this.archivedAccessGeneration && this.workspaceFolderScopeCurrent(scope) &&
      !this.creating && !this.workspaceBusy && this.workbenchSessionId() === (scope.heroSession ?? '');
  }

  private async adoptLandingDirectory(visit: number, scope: DesktopWorkspaceFolderScope, path: string): Promise<boolean> {
    if (!this.landingDirectoryCurrent(visit, scope)) { return false; }
    const created = await scope.owner.createWorkspace(path);
    if (!this.landingDirectoryCurrent(visit, scope) || !created.id ||
      !this.groups.some((row: DesktopWorkspaceGroup): boolean => row.id === created.id)) { return false; }
    this.closeExternalDirectory();
    this.revealWorkspace(created.id);
    await this.newSession(created.id);
    return true;
  }

  @Builder
  private LandingDirectoryPicker(visit: number, scope: DesktopWorkspaceFolderScope) {
    DesktopRemoteWorkspacePicker({
      host: scope.owner.actions,
      current: (): boolean => this.landingDirectoryCurrent(visit, scope),
      close: (): void => {
        if (this.externalDirectoryVisit === visit && this.landingDirectoryScope === scope) { this.closeExternalDirectory(); }
      },
      adopt: (path: string): Promise<boolean> => this.adoptLandingDirectory(visit, scope, path)
    })
  }
}
